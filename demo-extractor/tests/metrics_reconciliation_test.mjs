#!/usr/bin/env node
/**
 * MatchMind CS2 — v6.0 Phase 2 Action 2.5.1 Metrics Reconciliation Harness
 *
 * Enforces Single-Source-of-Truth additivity & cross-surface parity invariants
 * specified in /docs/archive/V6_PHASE2_METRICS_AND_WINPROB_SPEC.md:
 *   1. Team kills sum === player kills sum (without warmup, knife, TK, suicide) + side_splits sum
 *   2. Utility subtype sum === total utility across overview, deep, coaching, and public/radar-map.js
 *   3. Hitbox hit counts & damage sum === actual non-TK enemy weapon + utility real HP damage (no overkill)
 *   4. Cross-surface parity: Dashboard KPIs/Trend === Match Details === Scoreboard === Coaching === Swing Chart
 *   5. Reference fixture regression checks (inferno_regulation, mirage_ot, v4_mechanics_replay)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import {
  buildAiPairFromParsed,
  reconcileScoreboardKills,
  resolveCombatEndTickCap,
} from '../node_pipeline.mjs';
import { validateAgainstSchema } from './v4_metrics_harness_test.mjs';
import {
  buildDashboardTrendSeries,
  computeDashboardKpis,
} from '../../public/js/pages/dashboard.js';
import {
  computePlayerHsPct,
  computeScoreboardRows,
  extractMatchDetailMetrics,
  findDemoFocusPlayer,
  reconcileSilencedWeaponStats,
  sortScoreboardRows,
} from '../../public/js/pages/matches/matches-data.js';
import { renderDetailTabBody } from '../../public/js/pages/matches/matches-views.js';
import { normalizeHitboxInput } from '../../public/js/components/hitbox-svg.js';
import { normalizeSwingRounds } from '../../public/js/components/swing-chart.js';
import { computeDossierCoachingInsights } from '../../server/services/demo-insights/coaching.js';
import { detectMatchMistakes } from '../../server/services/demo-insights/mistakes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

const FIXTURES_DIR = path.join(__dirname, 'fixtures');
const INFERNO_REF_PATH = path.join(FIXTURES_DIR, 'inferno_regulation_reference.parsed.json');
const MIRAGE_OT_REF_PATH = path.join(FIXTURES_DIR, 'mirage_ot_reference.parsed.json');
const V4_REF_PATH = path.join(FIXTURES_DIR, 'v4_mechanics_replay_reference.parsed.json');
const OVERVIEW_SCHEMA_PATH = path.join(ROOT_DIR, 'demo-extractor', 'Schema for AI', 'cs2-ai-overview.schema.json');
const DEEP_SCHEMA_PATH = path.join(ROOT_DIR, 'demo-extractor', 'Schema for AI', 'cs2-ai-deep.schema.json');

function round1(v) {
  return Math.round(Number(v) * 10) / 10;
}

function round2(v) {
  return Math.round(Number(v) * 100) / 100;
}

function isKnifeRoundObj(r) {
  if (!r || typeof r !== 'object') return false;
  return Boolean(
    r.is_knife_round === true ||
    r.phase === 'knife' ||
    r?.outcome?.is_knife_round === true ||
    r?.result?.is_knife_round === true ||
    (r.half === null && /^phase:\s*knife\b/i.test(String(r.round_summary || '')))
  );
}

function loadRadarModule() {
  const radarSrc = fs.readFileSync(path.join(ROOT_DIR, 'public', 'radar-map.js'), 'utf8');
  const sandbox = { module: { exports: {} }, exports: {}, window: {}, console, Math };
  sandbox.globalThis = sandbox.window;
  vm.runInNewContext(radarSrc, sandbox, { filename: 'public/radar-map.js' });
  return sandbox.window.CS2RadarMap || sandbox.module.exports;
}

function buildParsedFromFixture(filePath) {
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  return {
    raw,
    parsed: {
      ...raw,
      roundTickSideLookup: new Map(Object.entries(raw.roundTickSideLookup || {})),
    },
  };
}

/**
 * Builds a complete, edge-case-rich synthetic match with:
 * - Knife round + live regulation rounds across halves
 * - Teamkill, world suicide, overkill (>100 HP) real damage
 * - Silenced m4a1_silencer kill + m4a1 damage reconciliation
 * - All 5 hitbox groups (head, chest, stomach, arms, legs)
 * - All 5 utility types with radar coordinates + trajectories + flash blinds (enemy/team/self)
 * - Bomb plant + bomb defuse (plus begin/abort noise)
 * - Multi-round freeze_end economy (full_buy, force, eco)
 */
function buildSyntheticReconciliationMatch() {
  const ctPlayers = [
    { steamid: '76561198000000101', name: 'AlphaCT', side: 'CT' },
    { steamid: '76561198000000102', name: 'BravoCT', side: 'CT' },
    { steamid: '76561198000000103', name: 'CharlieCT', side: 'CT' },
    { steamid: '76561198000000104', name: 'DeltaCT', side: 'CT' },
    { steamid: '76561198000000105', name: 'EchoCT', side: 'CT' },
  ];
  const tPlayers = [
    { steamid: '76561198000000201', name: 'ZuluT', side: 'T' },
    { steamid: '76561198000000202', name: 'YankeeT', side: 'T' },
    { steamid: '76561198000000203', name: 'XrayT', side: 'T' },
    { steamid: '76561198000000204', name: 'WhiskeyT', side: 'T' },
    { steamid: '76561198000000205', name: 'VictorT', side: 'T' },
  ];
  const players = [...ctPlayers, ...tPlayers];

  // Round 1 = knife round (all knife kills -> must be excluded from live rounds & player totals)
  // Rounds 2..4 = live rounds (H1 CT/T), Round 5 = H2 after halftime swap
  const rounds = [
    { round_num: 1, start_tick: 100, freeze_end_tick: 200, end_tick: 900, official_end_tick: 950, winner: 'CT', winner_side: 'CT', reason: 'ct_killed_t', reason_name: 'elimination', is_knife_round: true },
    { round_num: 2, start_tick: 1000, freeze_end_tick: 1640, end_tick: 7000, official_end_tick: 7100, winner: 'CT', winner_side: 'CT', reason: 'bomb_defused', reason_name: 'bomb_defused', is_knife_round: false },
    { round_num: 3, start_tick: 7200, freeze_end_tick: 7840, end_tick: 13000, official_end_tick: 13100, winner: 'T', winner_side: 'T', reason: 't_killed_ct', reason_name: 'elimination', is_knife_round: false },
    { round_num: 4, start_tick: 13200, freeze_end_tick: 13840, end_tick: 19000, official_end_tick: 19100, winner: 'CT', winner_side: 'CT', reason: 'ct_killed_t', reason_name: 'elimination', is_knife_round: false },
    { round_num: 5, start_tick: 19200, freeze_end_tick: 19840, end_tick: 25000, official_end_tick: 25100, winner: 'T', winner_side: 'T', reason: 'bomb_exploded', reason_name: 'bomb_exploded', is_knife_round: false },
  ];

  const roundTickSideLookup = new Map();
  for (const r of rounds) {
    const swapped = r.round_num >= 5;
    for (const p of ctPlayers) roundTickSideLookup.set(`${r.round_num}:${p.steamid}`, swapped ? 'T' : 'CT');
    for (const p of tPlayers) roundTickSideLookup.set(`${r.round_num}:${p.steamid}`, swapped ? 'CT' : 'T');
  }

  // Kills:
  // R1 (knife - excluded): 101 knife kills 201
  // R2 (live):
  //   - 101 AK headshot kills 201 (100 real dmg, reported 132 overkill -> must cap to 100)
  //   - 101 M4A1-S chest kills 202 (m4a1_silencer kill + m4a1 damages)
  //   - 102 AWPs stomach+legs kills 203
  //   - 103 TEAMKILLS 104 (same team -> MUST NOT count as enemy team kill!)
  //   - 204 WORLD/SUICIDE death (no attacker -> MUST NOT count as CT team kill!)
  // R3 (live):
  //   - 201 AK kills 101, 202 AK kills 102
  // R4 (live):
  //   - 101 USP-S headshot kills 201, 102 HE kills 202
  // R5 (live, half 2 swapped sides: ctPlayers now T, tPlayers now CT):
  //   - 101 (now T) AK headshot kills 205 (now CT)
  const kills = [
    // Knife round (ignored)
    { round_num: 1, tick: 400, attacker_steamid: '76561198000000101', attacker_side: 'CT', victim_steamid: '76561198000000201', victim_side: 'T', weapon: 'knife', headshot: false },
    // R2
    { round_num: 2, tick: 2400, attacker_steamid: '76561198000000101', attacker_side: 'CT', victim_steamid: '76561198000000201', victim_side: 'T', weapon: 'ak47', headshot: true, attacker_position: { x: 1200, y: 800, z: 10 }, victim_position: { x: 1350, y: 860, z: 10 } },
    { round_num: 2, tick: 3100, attacker_steamid: '76561198000000101', attacker_side: 'CT', victim_steamid: '76561198000000202', victim_side: 'T', weapon: 'm4a1_silencer', headshot: false, attacker_position: { x: 1100, y: 750, z: 10 }, victim_position: { x: 1250, y: 790, z: 10 } },
    { round_num: 2, tick: 3800, attacker_steamid: '76561198000000102', attacker_side: 'CT', victim_steamid: '76561198000000203', victim_side: 'T', weapon: 'awp', headshot: false, attacker_position: { x: 800, y: 600, z: 10 }, victim_position: { x: 900, y: 650, z: 10 } },
    { round_num: 2, tick: 4100, attacker_steamid: '76561198000000103', attacker_side: 'CT', victim_steamid: '76561198000000104', victim_side: 'CT', weapon: 'ak47', headshot: false }, // TK
    { round_num: 2, tick: 4300, attacker_steamid: null, attacker_side: null, victim_steamid: '76561198000000204', victim_side: 'T', weapon: 'worldspawn', headshot: false }, // Suicide
    // R3
    { round_num: 3, tick: 8800, attacker_steamid: '76561198000000201', attacker_side: 'T', victim_steamid: '76561198000000101', victim_side: 'CT', weapon: 'ak47', headshot: true, attacker_position: { x: 500, y: 400, z: 10 }, victim_position: { x: 600, y: 450, z: 10 } },
    { round_num: 3, tick: 9600, attacker_steamid: '76561198000000202', attacker_side: 'T', victim_steamid: '76561198000000102', victim_side: 'CT', weapon: 'ak47', headshot: false, attacker_position: { x: 520, y: 420, z: 10 }, victim_position: { x: 610, y: 460, z: 10 } },
    // R4
    { round_num: 4, tick: 15000, attacker_steamid: '76561198000000101', attacker_side: 'CT', victim_steamid: '76561198000000201', victim_side: 'T', weapon: 'usp_silencer', headshot: true, attacker_position: { x: 1150, y: 820, z: 10 }, victim_position: { x: 1290, y: 840, z: 10 }, victim_inventory: ['weapon_ak47', 'weapon_smokegrenade', 'weapon_flashbang'] },
    { round_num: 4, tick: 16200, attacker_steamid: '76561198000000102', attacker_side: 'CT', victim_steamid: '76561198000000202', victim_side: 'T', weapon: 'hegrenade', headshot: false, attacker_position: { x: 850, y: 620, z: 10 }, victim_position: { x: 930, y: 690, z: 10 } },
    // R5 (swapped)
    { round_num: 5, tick: 21500, attacker_steamid: '76561198000000101', attacker_side: 'T', victim_steamid: '76561198000000205', victim_side: 'CT', weapon: 'ak47', headshot: true, attacker_position: { x: 1220, y: 810, z: 10 }, victim_position: { x: 1310, y: 850, z: 10 } },
  ];

  // Damages:
  // Note: for 101 in R2:
  //  - AK headshot on 201: dmg_health=132 (raw), dmg_health_real=100 (capped!) -> hitgroup 1
  //  - m4a1 hits on 202: chest 34 (hitgroup 2), stomach 32 (hitgroup 3), arms 20 (hitgroup 4), legs 14 (hitgroup 7) -> total 100
  // R4:
  //  - hkp2000 headshot on 201: 100 dmg (hitgroup 1)
  //  - TK damage 101 -> 102 (45 dmg, team damage -> MUST BE EXCLUDED from hitgroup & ADR!)
  // R5:
  //  - AK headshot on 205: 100 dmg (hitgroup 1)
  //  - Molotov 25 dmg + HE 35 dmg from 102 to 202 in R4
  const damages = [
    // Knife round damage (ignored)
    { round_num: 1, tick: 390, attacker_steamid: '76561198000000101', victim_steamid: '76561198000000201', attacker_side: 'CT', victim_side: 'T', weapon: 'knife', dmg_health: 55, dmg_health_real: 55, health: 45, hitgroup: 2 },
    // R2 - 101
    { round_num: 2, tick: 2400, attacker_steamid: '76561198000000101', victim_steamid: '76561198000000201', attacker_side: 'CT', victim_side: 'T', weapon: 'ak47', dmg_health: 132, dmg_health_real: 100, health: 0, hitgroup: 1 },
    { round_num: 2, tick: 3000, attacker_steamid: '76561198000000101', victim_steamid: '76561198000000202', attacker_side: 'CT', victim_side: 'T', weapon: 'm4a1', dmg_health: 34, dmg_health_real: 34, health: 66, hitgroup: 2 },
    { round_num: 2, tick: 3030, attacker_steamid: '76561198000000101', victim_steamid: '76561198000000202', attacker_side: 'CT', victim_side: 'T', weapon: 'm4a1', dmg_health: 32, dmg_health_real: 32, health: 34, hitgroup: 3 },
    { round_num: 2, tick: 3060, attacker_steamid: '76561198000000101', victim_steamid: '76561198000000202', attacker_side: 'CT', victim_side: 'T', weapon: 'm4a1', dmg_health: 20, dmg_health_real: 20, health: 14, hitgroup: 4 },
    { round_num: 2, tick: 3100, attacker_steamid: '76561198000000101', victim_steamid: '76561198000000202', attacker_side: 'CT', victim_side: 'T', weapon: 'm4a1', dmg_health: 22, dmg_health_real: 14, health: 0, hitgroup: 7 },
    // R2 - 102 + 103 TK
    { round_num: 2, tick: 3800, attacker_steamid: '76561198000000102', victim_steamid: '76561198000000203', attacker_side: 'CT', victim_side: 'T', weapon: 'awp', dmg_health: 115, dmg_health_real: 100, health: 0, hitgroup: 3 },
    { round_num: 2, tick: 4100, attacker_steamid: '76561198000000103', victim_steamid: '76561198000000104', attacker_side: 'CT', victim_side: 'CT', weapon: 'ak47', dmg_health: 100, dmg_health_real: 100, health: 0, hitgroup: 2 },
    // R3 - 201, 202
    { round_num: 3, tick: 8800, attacker_steamid: '76561198000000201', victim_steamid: '76561198000000101', attacker_side: 'T', victim_side: 'CT', weapon: 'ak47', dmg_health: 108, dmg_health_real: 100, health: 0, hitgroup: 1 },
    { round_num: 3, tick: 9600, attacker_steamid: '76561198000000202', victim_steamid: '76561198000000102', attacker_side: 'T', victim_side: 'CT', weapon: 'ak47', dmg_health: 100, dmg_health_real: 100, health: 0, hitgroup: 2 },
    // R4 - 101 + TK attempt + 102 utility
    { round_num: 4, tick: 15000, attacker_steamid: '76561198000000101', victim_steamid: '76561198000000201', attacker_side: 'CT', victim_side: 'T', weapon: 'hkp2000', dmg_health: 100, dmg_health_real: 100, health: 0, hitgroup: 1 },
    { round_num: 4, tick: 15200, attacker_steamid: '76561198000000101', victim_steamid: '76561198000000102', attacker_side: 'CT', victim_side: 'CT', weapon: 'hkp2000', dmg_health: 45, dmg_health_real: 45, health: 55, hitgroup: 2 },
    { round_num: 4, tick: 16000, attacker_steamid: '76561198000000102', victim_steamid: '76561198000000202', attacker_side: 'CT', victim_side: 'T', weapon: 'incgrenade', dmg_health: 25, dmg_health_real: 25, health: 75, hitgroup: 0 },
    { round_num: 4, tick: 16200, attacker_steamid: '76561198000000102', victim_steamid: '76561198000000202', attacker_side: 'CT', victim_side: 'T', weapon: 'hegrenade', dmg_health: 75, dmg_health_real: 75, health: 0, hitgroup: 0 },
    // R5 - 101 (T side) kills 205 (CT side)
    { round_num: 5, tick: 21500, attacker_steamid: '76561198000000101', victim_steamid: '76561198000000205', attacker_side: 'T', victim_side: 'CT', weapon: 'ak47', dmg_health: 112, dmg_health_real: 100, health: 0, hitgroup: 1 },
  ];

  // Utility throws covering all 5 types across live rounds (+ 1 throw in knife round ignored)
  const grenades = [
    { round_num: 1, tick: 350, steamid: '76561198000000101', side: 'CT', grenade_type: 'flashbang', entity_id: 901, x: 100, y: 100, z: 10 }, // knife ignored
    { round_num: 2, tick: 2100, steamid: '76561198000000101', side: 'CT', grenade_type: 'smokegrenade', entity_id: 1001, x: 1180, y: 820, z: 10, start_x: 1050, start_y: 740, start_z: 10 },
    { round_num: 2, tick: 2250, steamid: '76561198000000101', side: 'CT', grenade_type: 'flashbang', entity_id: 1002, x: 1210, y: 840, z: 25, start_x: 1050, start_y: 740, start_z: 10 },
    { round_num: 3, tick: 8300, steamid: '76561198000000201', side: 'T', grenade_type: 'molotov', entity_id: 1003, x: 540, y: 460, z: 10, start_x: 420, start_y: 380, start_z: 10 },
    { round_num: 3, tick: 8450, steamid: '76561198000000101', side: 'CT', grenade_type: 'decoy', entity_id: 1004, x: 1020, y: 720, z: 10, start_x: 980, start_y: 700, start_z: 10 },
    { round_num: 4, tick: 15800, steamid: '76561198000000102', side: 'CT', grenade_type: 'incgrenade', entity_id: 1005, x: 890, y: 650, z: 10, start_x: 820, start_y: 610, start_z: 10 },
    { round_num: 4, tick: 16150, steamid: '76561198000000102', side: 'CT', grenade_type: 'hegrenade', entity_id: 1006, x: 930, y: 690, z: 10, start_x: 840, start_y: 620, start_z: 10 },
  ];

  const blinds = [
    { round_num: 2, tick: 2260, attacker_steamid: '76561198000000101', victim_steamid: '76561198000000201', attacker_side: 'CT', victim_side: 'T', duration: 2.8 },
    { round_num: 2, tick: 2260, attacker_steamid: '76561198000000101', victim_steamid: '76561198000000102', attacker_side: 'CT', victim_side: 'CT', duration: 1.1 },
    { round_num: 2, tick: 2260, attacker_steamid: '76561198000000101', victim_steamid: '76561198000000101', attacker_side: 'CT', victim_side: 'CT', duration: 0.6 },
  ];

  const bomb = [
    { round_num: 1, tick: 380, event: 'planted', steamid: '76561198000000201', side: 'T', bombsite: 'A', position: { x: 1200, y: 800, z: 10 } }, // knife ignored
    { round_num: 2, tick: 4400, event: 'bomb_beginplant', steamid: '76561198000000205', side: 'T', bombsite: 'A' }, // begin ignored
    { round_num: 2, tick: 4500, event: 'bomb_abortplant', steamid: '76561198000000205', side: 'T', bombsite: 'A' }, // abort ignored
    { round_num: 2, tick: 4700, event: 'planted', steamid: '76561198000000205', side: 'T', bombsite: 'A', position: { x: 1240, y: 820, z: 10 } },
    { round_num: 2, tick: 6500, event: 'defused', steamid: '76561198000000105', side: 'CT', bombsite: 'A', position: { x: 1240, y: 820, z: 10 } },
    { round_num: 5, tick: 22500, event: 'planted', steamid: '76561198000000105', side: 'T', bombsite: 'B', position: { x: -1100, y: 1200, z: 20 } },
  ];

  const round_economy = [
    { round_num: 2, side: 'CT', equipment_value: 22500, player_count: 5 },
    { round_num: 2, side: 'T', equipment_value: 7500, player_count: 5 },
    { round_num: 3, side: 'CT', equipment_value: 21000, player_count: 5 },
    { round_num: 3, side: 'T', equipment_value: 19500, player_count: 5 },
    { round_num: 4, side: 'CT', equipment_value: 22000, player_count: 5 },
    { round_num: 4, side: 'T', equipment_value: 11000, player_count: 5 },
    { round_num: 5, side: 'CT', equipment_value: 4000, player_count: 5 },
    { round_num: 5, side: 'T', equipment_value: 4000, player_count: 5 },
  ];

  const shots = [];
  for (let i = 0; i < 20; i += 1) {
    shots.push({ round_num: 2 + (i % 3), tick: 2350 + (i % 3) * 6000 + i * 25, steamid: '76561198000000101', weapon: 'ak47' });
  }

  return {
    schema_version: '1.0.0',
    header: { map_name: 'de_dust2', tickrate: 64, playback_ticks: 26000 },
    tickRate: 64,
    parserVersion: '0.42.3',
    nowIso: '2026-12-28T08:00:00.000Z',
    warnings: [],
    roundTickSideLookup,
    datasets: {
      rounds,
      players,
      stats: [
        // Deliberately test fallback when stats has partial values or matches live rounds:
        { steamid: '76561198000000101', name: 'AlphaCT', rounds_played: 4, kills: 4, deaths: 1, assists: 0, headshots: 3, dmg: 400, utility_damage: 0, enemies_flashed: 1 },
        { steamid: '76561198000000102', name: 'BravoCT', rounds_played: 4, kills: 2, deaths: 1, assists: 0, headshots: 0, dmg: 200, utility_damage: 100, enemies_flashed: 0 },
        { steamid: '76561198000000103', name: 'CharlieCT', rounds_played: 4, kills: 0, deaths: 0, assists: 0, headshots: 0, dmg: 0, utility_damage: 0, enemies_flashed: 0 },
        { steamid: '76561198000000104', name: 'DeltaCT', rounds_played: 4, kills: 0, deaths: 1, assists: 0, headshots: 0, dmg: 0, utility_damage: 0, enemies_flashed: 0 },
        { steamid: '76561198000000105', name: 'EchoCT', rounds_played: 4, kills: 0, deaths: 0, assists: 0, headshots: 0, dmg: 0, utility_damage: 0, enemies_flashed: 0 },
        { steamid: '76561198000000201', name: 'ZuluT', rounds_played: 4, kills: 1, deaths: 2, assists: 0, headshots: 1, dmg: 100, utility_damage: 0, enemies_flashed: 0 },
        { steamid: '76561198000000202', name: 'YankeeT', rounds_played: 4, kills: 1, deaths: 2, assists: 0, headshots: 0, dmg: 100, utility_damage: 0, enemies_flashed: 0 },
        { steamid: '76561198000000203', name: 'XrayT', rounds_played: 4, kills: 0, deaths: 1, assists: 0, headshots: 0, dmg: 0, utility_damage: 0, enemies_flashed: 0 },
        { steamid: '76561198000000204', name: 'WhiskeyT', rounds_played: 4, kills: 0, deaths: 1, assists: 0, headshots: 0, dmg: 0, utility_damage: 0, enemies_flashed: 0 },
        { steamid: '76561198000000205', name: 'VictorT', rounds_played: 4, kills: 0, deaths: 1, assists: 0, headshots: 0, dmg: 0, utility_damage: 0, enemies_flashed: 0 },
      ],
      kills,
      damages,
      grenades,
      blinds,
      bomb,
      round_economy,
      shots,
      fires: [],
    },
  };
}

function assertCheck(checks, cond, name, detail = '', log = console.log) {
  assert.ok(cond, `${name}${detail ? ` -> ${detail}` : ''}`);
  checks.push({ name, status: 'PASS', detail });
  log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
}

export function runMetricsReconciliationTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const checks = [];
  const radarMod = loadRadarModule();

  if (!quiet) {
    console.log('\n=== MatchMind CS2 v6.0 — Metrics Reconciliation Test ===');
  }

  // -------------------------------------------------------------------------
  // 1. Reference Fixtures: Regulation (Inferno 13:7) & Overtime (Mirage OT) + v4 Mechanics
  // -------------------------------------------------------------------------
  {
    const fixtures = [
      { label: 'inferno_regulation', path: INFERNO_REF_PATH, checkExpectedScore: true },
      { label: 'mirage_ot', path: MIRAGE_OT_REF_PATH, checkExpectedScore: true },
      { label: 'v4_mechanics_replay', path: V4_REF_PATH, checkExpectedScore: false },
    ];
    for (const fxSpec of fixtures) {
      const { raw, parsed } = buildParsedFromFixture(fxSpec.path);
      const { overview, deep } = buildAiPairFromParsed(parsed, {
        sourceFiles: [{ file_name: `${fxSpec.label}.json`, file_size_bytes: 2048, sha256: 'b'.repeat(64) }],
        overviewFile: `${fxSpec.label}.overview.json`,
        deepFile: `${fxSpec.label}.deep.json`,
      });

      const nonKnifeDeep = (deep.rounds || []).filter((r) => !isKnifeRoundObj(r));
      const nonKnifeOv = (overview.rounds || []).filter((r) => !isKnifeRoundObj(r));
      assert.equal(nonKnifeDeep.length, nonKnifeOv.length, `${fxSpec.label}: non-knife round count mismatch`);
      if (fxSpec.checkExpectedScore && raw._reference_expected?.score) {
        assert.deepEqual(overview.match.team_score, raw._reference_expected.score, `${fxSpec.label}: score mismatch`);
        assert.equal(nonKnifeDeep.length, raw._reference_expected.non_knife_rounds, `${fxSpec.label}: round count mismatch`);
      }

      // Check Team Score === sum of won non-knife rounds
      const wonByTeam = {};
      for (const r of nonKnifeDeep) {
        const w = r.outcome?.winner_team_id;
        if (w) wonByTeam[w] = (wonByTeam[w] || 0) + 1;
      }
      for (const tm of (overview.teams || [])) {
        assert.equal(tm.score, wonByTeam[tm.team_id] || 0, `${fxSpec.label}: ${tm.team_id} score mismatch`);
      }

      // Check Team player kills sum === Scoreboard raw stats kills sum
      // + Unconditional Team side_splits additivity vs Deep non-knife enemy kill events
      const allRoundEvents = nonKnifeDeep.flatMap((r) => r.events || []);
      const deepKillsList = allRoundEvents.filter((e) => e.type === 'kill' && e.actor_id);
      const rawStatsSum = (raw.datasets?.stats || []).reduce((acc, s) => acc + Number(s.kills || 0), 0);
      const ovKillsSum = overview.players.reduce((acc, p) => acc + Number(p.stats?.kills || 0), 0);
      assert.equal(ovKillsSum, rawStatsSum, `${fxSpec.label}: overview kills (${ovKillsSum}) vs raw stats (${rawStatsSum})`);

      const playerTeam = new Map(overview.players.map((p) => [p.player_id, p.team_id]));
      const teamKillEvents = {};
      let totalDeepEnemyKills = 0;
      for (const ev of deepKillsList) {
        const attTid = playerTeam.get(ev.actor_id);
        const vicTid = playerTeam.get(ev.target_ids?.[0]);
        if (attTid && vicTid && attTid !== vicTid) {
          teamKillEvents[attTid] = (teamKillEvents[attTid] || 0) + 1;
          totalDeepEnemyKills += 1;
        }
      }
      if (deepKillsList.length > 0) {
        for (const tm of (overview.teams || [])) {
          const teamSideKills = Number(tm.side_splits?.CT?.kills || 0) + Number(tm.side_splits?.T?.kills || 0);
          assert.equal(
            teamSideKills,
            teamKillEvents[tm.team_id] || 0,
            `${fxSpec.label}: ${tm.team_id} team.side_splits kills (${teamSideKills}) vs deep enemy kill events (${teamKillEvents[tm.team_id] || 0})`
          );
          for (const side of ['CT', 'T']) {
            const pSideSum = overview.players
              .filter((p) => p.team_id === tm.team_id)
              .reduce((acc, p) => acc + Number(p.side_splits?.[side]?.kills || 0), 0);
            assert.equal(
              Number(tm.side_splits?.[side]?.kills || 0),
              pSideSum,
              `${fxSpec.label}: ${tm.team_id} ${side} side_splits kills (${tm.side_splits?.[side]?.kills}) vs player sum (${pSideSum})`
            );
          }
        }
      }

      // When fixture scoreboard rows represent the same complete kill total as the kill event stream,
      // scoreboard per-team kill sums must also reconcile identically against deep enemy kill events.
      const hasCompleteScoreboardKills =
        totalDeepEnemyKills > 0 &&
        rawStatsSum === totalDeepEnemyKills &&
        ((raw.datasets?.stats || []).length >= overview.players.length || ovKillsSum === totalDeepEnemyKills);
      if (hasCompleteScoreboardKills) {
        for (const tm of (overview.teams || [])) {
          const sumPlayerKills = overview.players
            .filter((p) => p.team_id === tm.team_id)
            .reduce((acc, p) => acc + Number(p.stats?.kills || 0), 0);
          assert.equal(
            sumPlayerKills,
            teamKillEvents[tm.team_id] || 0,
            `${fxSpec.label}: ${tm.team_id} player kills sum (${sumPlayerKills}) vs deep enemy kill events (${teamKillEvents[tm.team_id] || 0})`
          );
        }
      }

      // When fixture utility trajectories are available, verify utility subtype & radar additivity
      const ovUtilSummary = overview.summary?.utility_summary;
      if (ovUtilSummary?.status === 'available' && ovUtilSummary.total_throws?.total != null) {
        const subKeys = ['flashbang', 'smokegrenade', 'hegrenade', 'molotov_inc', 'decoy'];
        const summarySubSum = subKeys.reduce((acc, k) => acc + Number(ovUtilSummary.total_throws[k] || 0), 0);
        assert.equal(summarySubSum, ovUtilSummary.total_throws.total, `${fxSpec.label}: summary total_throws subtype sum != total`);
        const pTotalSum = overview.players.reduce((acc, p) => acc + Number(p.utility_summary?.throws?.total || 0), 0);
        const deepTotalSum = nonKnifeDeep.reduce((acc, r) => acc + (r.utility_throws?.length || 0), 0);
        assert.equal(pTotalSum, ovUtilSummary.total_throws.total, `${fxSpec.label}: player utility throws sum != summary`);
        assert.equal(deepTotalSum, ovUtilSummary.total_throws.total, `${fxSpec.label}: deep non-knife utility throws != summary`);
        for (const tmUtil of (ovUtilSummary.by_team || [])) {
          const teamPlayers = overview.players.filter((p) => p.team_id === tmUtil.team_id);
          const teamThrowsSum = teamPlayers.reduce((acc, p) => acc + Number(p.utility_summary?.throws?.total || 0), 0);
          assert.equal(tmUtil.throws?.total ?? 0, teamThrowsSum, `${fxSpec.label}: ${tmUtil.team_id} utility by_team.throws != players sum`);
          if (tmUtil.total_unused_on_death != null) {
            const teamUnusedSum = teamPlayers.reduce((acc, p) => acc + Number(p.utility_summary?.unused_utility_on_death?.total_unused_count || 0), 0);
            assert.equal(tmUtil.total_unused_on_death, teamUnusedSum, `${fxSpec.label}: ${tmUtil.team_id} total_unused_on_death != players sum`);
          }
        }
        const fxRadar = radarMod.extractMatchRadarPoints({
          overview,
          deep,
          mapName: raw.header?.map_name || overview.match?.map_name,
          focusScope: 'match',
        });
        assert.equal(fxRadar.counts.utility, deepTotalSum, `${fxSpec.label}: radar match utility count != deep utility`);
      }

      // Check Win-Prob Swing sum(ΔP) & CT+T === 0 invariant on every round
      for (const r of nonKnifeDeep) {
        const rs = r.round_swing;
        const tl = r.win_prob_timeline;
        if (rs && Array.isArray(tl) && tl.length >= 2) {
          assert.ok(Math.abs(rs.ct_swing_total + rs.t_swing_total) <= 0.05, `${fxSpec.label} R${r.round_number}: ct+t != 0`);
          const deltaSum = round2(tl.reduce((acc, pt) => acc + Number(pt.delta_ct_pct || 0), 0));
          assert.ok(Math.abs(deltaSum - rs.ct_swing_total) <= 0.05, `${fxSpec.label} R${r.round_number}: timeline deltaSum=${deltaSum} vs ct_swing=${rs.ct_swing_total}`);
        }
      }
    }
    assertCheck(checks, true, 'Reference fixtures (Inferno Regulation 13:7, Mirage OT & v4 Mechanics) team kills, side_splits, utility & swing sum reconcile cleanly', '', log);
  }

  // -------------------------------------------------------------------------
  // 2. Synthetic Edge-Case Match: Team Kills Sum, Side Splits & Warmup/Knife/TK/Suicide Exclusion
  // -------------------------------------------------------------------------
  const parsedSyn = buildSyntheticReconciliationMatch();
  const { overview, deep } = buildAiPairFromParsed(parsedSyn, {
    sourceFiles: [{ file_name: 'recon_syn.json', file_size_bytes: 4096, sha256: 'c'.repeat(64) }],
    overviewFile: 'recon_syn.overview.json',
    deepFile: 'recon_syn.deep.json',
  });

  {
    const nonKnifeDeep = (deep.rounds || []).filter((r) => !isKnifeRoundObj(r));
    const nonKnifeOv = (overview.rounds || []).filter((r) => !isKnifeRoundObj(r));
    assert.equal(nonKnifeDeep.length, 4, 'Expected exactly 4 live non-knife rounds (R1 knife excluded)');
    assert.equal(nonKnifeOv.length, 4);
    // R2 (CT -> team:initial-ct), R3 (T -> team:initial-t), R4 (CT -> team:initial-ct), R5 swapped (T -> team:initial-ct) => 3:1
    assert.deepEqual(overview.match.team_score, { 'team:initial-ct': 3, 'team:initial-t': 1 });

    // Team kills sum:
    // team:initial-ct -> AlphaCT (4: 2 R2, 1 R4, 1 R5) + BravoCT (2: 1 R2, 1 R4) = 6 (TK by 103 & world death 204 & knife kill excluded!)
    // team:initial-t -> ZuluT (1: R3) + YankeeT (1: R3) = 2
    const playerByPid = new Map(overview.players.map((p) => [p.player_id, p]));
    const sumKillsByTeam = { 'team:initial-ct': 0, 'team:initial-t': 0 };
    for (const p of overview.players) {
      sumKillsByTeam[p.team_id] += Number(p.stats?.kills || 0);
      // Verify side_splits additivity
      const ss = p.side_splits;
      assert.equal(
        Number(ss?.CT?.rounds_played || 0) + Number(ss?.T?.rounds_played || 0),
        Number(p.stats?.rounds_played || 0),
        `${p.player_id}: CT+T rounds_played != stats.rounds_played`
      );
      if (ss?.CT?.rounds_played > 0 && ss?.T?.rounds_played > 0) {
        assert.equal(
          Number(ss.CT.kills || 0) + Number(ss.T.kills || 0),
          Number(p.stats?.kills || 0),
          `${p.player_id}: CT+T kills != stats.kills`
        );
        assert.equal(
          Number(ss.CT.deaths || 0) + Number(ss.T.deaths || 0),
          Number(p.stats?.deaths || 0),
          `${p.player_id}: CT+T deaths != stats.deaths`
        );
      }
    }
    assert.equal(sumKillsByTeam['team:initial-ct'], 6, 'team:initial-ct kills sum must be 6 (without knife/TK/world)');
    assert.equal(sumKillsByTeam['team:initial-t'], 2, 'team:initial-t kills sum must be 2');

    // Deep non-knife enemy elimination kill count must exactly match overview player kills sum per team
    const deepTeamKills = { 'team:initial-ct': 0, 'team:initial-t': 0 };
    for (const r of nonKnifeDeep) {
      for (const ev of (r.events || [])) {
        if (ev.type !== 'kill' || !ev.actor_id) continue;
        const aTid = playerByPid.get(ev.actor_id)?.team_id;
        const vTid = playerByPid.get(ev.target_ids?.[0])?.team_id;
        if (aTid && vTid && aTid !== vTid) {
          deepTeamKills[aTid] += 1;
        }
      }
    }
    assert.deepEqual(sumKillsByTeam, deepTeamKills, 'Overview player kills sum per team must match Deep enemy kill events');
    assertCheck(checks, true, 'Team kills sum & CT/T side_splits additivity pass with knife, TK, and suicide excluded', `CT_init=${sumKillsByTeam['team:initial-ct']}, T_init=${sumKillsByTeam['team:initial-t']}`, log);
  }

  // -------------------------------------------------------------------------
  // 3. Utility Subtype Reconciliation (Overview <-> Deep <-> Coaching <-> Radar)
  // -------------------------------------------------------------------------
  {
    const ovSubSums = { flashbang: 0, smokegrenade: 0, hegrenade: 0, molotov_inc: 0, decoy: 0, total: 0 };
    for (const p of overview.players) {
      const th = p.utility_summary?.throws;
      assert.ok(th && th.total != null, `${p.player_id}: throws missing`);
      const partsSum =
        Number(th.flashbang || 0) +
        Number(th.smokegrenade || 0) +
        Number(th.hegrenade || 0) +
        Number(th.molotov_inc || 0) +
        Number(th.decoy || 0);
      assert.equal(partsSum, th.total, `${p.player_id}: utility subtype sum ${partsSum} != total ${th.total}`);
      ovSubSums.flashbang += Number(th.flashbang || 0);
      ovSubSums.smokegrenade += Number(th.smokegrenade || 0);
      ovSubSums.hegrenade += Number(th.hegrenade || 0);
      ovSubSums.molotov_inc += Number(th.molotov_inc || 0);
      ovSubSums.decoy += Number(th.decoy || 0);
      ovSubSums.total += Number(th.total || 0);
    }

    const deepSubSums = { flashbang: 0, smokegrenade: 0, hegrenade: 0, molotov_inc: 0, decoy: 0, total: 0 };
    for (const r of (deep.rounds || [])) {
      if (isKnifeRoundObj(r)) continue;
      for (const ut of (r.utility_throws || [])) {
        const sub = String(ut.utility_type || ut.grenade_type || '').toLowerCase();
        const normKey = sub.includes('molotov') || sub.includes('inc') ? 'molotov_inc' : sub;
        assert.ok(normKey in deepSubSums, `Unexpected deep utility_type=${sub}`);
        deepSubSums[normKey] += 1;
        deepSubSums.total += 1;
      }
    }
    assert.deepEqual(ovSubSums, deepSubSums, 'Overview player utility subtype totals must equal Deep round utility_throws');

    // Overview match-level utility_summary & by_team breakdown must equal player sums
    const ovUtilMatch = overview.summary?.utility_summary;
    assert.equal(ovUtilMatch?.status, 'available');
    assert.deepEqual(ovUtilMatch.total_throws, ovSubSums, 'overview.summary.utility_summary.total_throws must match player subtype sums');
    let byTeamUtilSum = 0;
    let byTeamUnusedSum = 0;
    for (const tmUtil of (ovUtilMatch.by_team || [])) {
      const teamPlayers = overview.players.filter((p) => p.team_id === tmUtil.team_id);
      assert.equal(tmUtil.throws.total, teamPlayers.reduce((a, p) => a + Number(p.utility_summary?.throws?.total || 0), 0));
      assert.equal(tmUtil.he_damage, teamPlayers.reduce((a, p) => a + Number(p.utility_summary?.he_damage || 0), 0));
      assert.equal(tmUtil.molotov_damage, teamPlayers.reduce((a, p) => a + Number(p.utility_summary?.molotov_damage || 0), 0));
      assert.equal(tmUtil.total_utility_damage, teamPlayers.reduce((a, p) => a + Number(p.utility_summary?.total_utility_damage || 0), 0));
      assert.equal(tmUtil.total_unused_on_death, teamPlayers.reduce((a, p) => a + Number(p.utility_summary?.unused_utility_on_death?.total_unused_count || 0), 0));
      byTeamUtilSum += Number(tmUtil.throws.total || 0);
      byTeamUnusedSum += Number(tmUtil.total_unused_on_death || 0);
    }
    assert.equal(byTeamUtilSum, ovSubSums.total, 'utility by_team throws sum != total');
    assert.equal(byTeamUnusedSum, 2, 'ZuluT (201) R4 death with smoke+flashbang must reconcile total_unused_on_death=2');

    // Radar extraction in 'match' scope must match subtype sums, kills & plants identically
    const radarDsMatch = radarMod.extractMatchRadarPoints({ overview, deep, mapName: 'de_dust2', focusScope: 'match' });
    const radarTypeSum = Object.values(radarDsMatch.counts.utilityByType).reduce((acc, v) => acc + v, 0);
    assert.equal(radarTypeSum, radarDsMatch.counts.utility, 'Radar counts.utility must equal sum(utilityByType)');
    assert.equal(radarDsMatch.counts.utility, deepSubSums.total, 'Radar match utility count must equal Deep non-knife utility throws');
    for (const k of ['smokegrenade', 'flashbang', 'molotov_inc', 'hegrenade', 'decoy']) {
      assert.equal(radarDsMatch.counts.utilityByType[k], ovSubSums[k], `Radar utilityByType[${k}] != overview[${k}]`);
    }
    assert.equal(radarDsMatch.counts.kills, 8, 'Radar match kills count must match 8 non-knife enemy kills');
    assert.equal(radarDsMatch.counts.bomb_plants, 2, 'Radar match bomb_plants must match 2 non-knife completed plants');
    let zoneUtilSum = 0;
    for (const z of Object.values(radarDsMatch.zonesSummary)) {
      const zTypeSum = Object.values(z.utilityByType).reduce((acc, v) => acc + v, 0);
      assert.equal(zTypeSum, z.utility, `Radar zone ${z.name}: sum(utilityByType) != z.utility`);
      zoneUtilSum += z.utility;
    }
    assert.equal(zoneUtilSum, radarDsMatch.counts.utility, 'Radar sum(zone.utility) != counts.utility');

    // Radar extraction in 'player' scope for AlphaCT must equal AlphaCT throws & kills
    const alpha = overview.players.find((p) => p.player_id === 'steam:76561198000000101');
    const radarDsAlpha = radarMod.extractMatchRadarPoints({
      overview,
      deep,
      mapName: 'de_dust2',
      focusSteamId: '76561198000000101',
      focusScope: 'player',
    });
    assert.equal(radarDsAlpha.counts.utility, alpha.utility_summary.throws.total, 'Radar player utility count != Alpha total');
    for (const k of ['smokegrenade', 'flashbang', 'molotov_inc', 'hegrenade', 'decoy']) {
      assert.equal(radarDsAlpha.counts.utilityByType[k], alpha.utility_summary.throws[k], `Radar player utilityByType[${k}] != Alpha[${k}]`);
    }
    assert.equal(radarDsAlpha.counts.kills, alpha.stats.kills, 'Radar player kills != Alpha stats.kills');

    // Check AlphaCT flash durations & blind counts match exact parsed blinds
    assert.equal(alpha.utility_summary.enemy_blinds, 1);
    assert.equal(alpha.utility_summary.team_blinds, 1);
    assert.equal(alpha.utility_summary.self_blinds, 1);
    assert.equal(alpha.utility_summary.flash_metrics.enemy_blind_duration_total_sec, 2.8);
    assert.equal(alpha.utility_summary.flash_metrics.team_blind_duration_total_sec, 1.1);
    assert.equal(alpha.utility_summary.flash_metrics.self_blind_duration_total_sec, 0.6);

    assertCheck(checks, true, 'Utility subtypes sum === total utility across Overview, Deep, Player & Match Radar (incl. per-zone, unused & flash duration parity)', `total=${ovSubSums.total}, unused=${byTeamUnusedSum}`, log);
  }

    // -------------------------------------------------------------------------
  // 4. Hitbox Damage, UI Component Model & Weapon Stats Reconciliation (No Overkill, No TK, No Knife)
  // -------------------------------------------------------------------------
  {
    const alpha = overview.players.find((p) => p.player_id === 'steam:76561198000000101');
    const bravo = overview.players.find((p) => p.player_id === 'steam:76561198000000102');
    const charlie = overview.players.find((p) => p.player_id === 'steam:76561198000000103');

    const hgAlpha = alpha.tactical_metrics?.hitgroup_breakdown;
    assert.equal(hgAlpha?.status, 'available');
    assert.equal(
      hgAlpha.head + hgAlpha.chest + hgAlpha.stomach + hgAlpha.arms + hgAlpha.legs + (hgAlpha.other || 0),
      hgAlpha.total_hits,
      'Alpha hitgroup counts must sum to total_hits'
    );
    // Alpha exact enemy non-knife hits:
    //   R2 AK HS (1), R2 M4 chest/stomach/arms/legs (4), R4 HKP2000 HS (1), R5 AK HS (1) => 7 hits (3 head, 1 chest, 1 stomach, 1 arms, 1 legs), 400 real HP dmg (R1 knife & R4 TK excluded!)
    assert.equal(hgAlpha.total_hits, 7);
    assert.equal(hgAlpha.head, 3);
    assert.equal(hgAlpha.chest, 1);
    assert.equal(hgAlpha.stomach, 1);
    assert.equal(hgAlpha.arms, 1);
    assert.equal(hgAlpha.legs, 1);
    const dmgBgAlpha = hgAlpha.damage_by_hitgroup;
    assert.ok(dmgBgAlpha && dmgBgAlpha.total_damage != null, 'Alpha damage_by_hitgroup.total_damage must exist');
    const zoneDmgSumAlpha =
      Number(dmgBgAlpha.head || 0) +
      Number(dmgBgAlpha.chest || 0) +
      Number(dmgBgAlpha.stomach || 0) +
      Number(dmgBgAlpha.arms || 0) +
      Number(dmgBgAlpha.legs || 0) +
      Number(dmgBgAlpha.other || 0);
    assert.equal(zoneDmgSumAlpha, dmgBgAlpha.total_damage, 'Alpha hitgroup zone damage sum != damage_by_hitgroup.total_damage');
    assert.ok(Math.abs(dmgBgAlpha.total_damage - 400) <= 1, `Expected capped Alpha damage=400, got ${dmgBgAlpha.total_damage}`);
    assert.equal(alpha.stats.damage_dealt, 400, 'Alpha damage_dealt must cap R2 132 overkill to 100 and exclude TK/knife');

    // Hitbox UI component normalization must preserve exact counts & real HP damage
    const hbModelAlpha = normalizeHitboxInput(alpha);
    assert.equal(hbModelAlpha.available, true);
    assert.equal(hbModelAlpha.totalHits, hgAlpha.total_hits);
    assert.equal(hbModelAlpha.totalDamage, dmgBgAlpha.total_damage);
    assert.equal(
      hbModelAlpha.zones.head.damage + hbModelAlpha.zones.chest.damage + hbModelAlpha.zones.stomach.damage + hbModelAlpha.zones.arms.damage + hbModelAlpha.zones.legs.damage + hbModelAlpha.otherDamage,
      400
    );

    // Charlie only had TK damage -> hitgroup_breakdown must not count TK as hits!
    const hgCharlie = charlie.tactical_metrics?.hitgroup_breakdown;
    if (hgCharlie) {
      assert.ok((hgCharlie.total_hits || 0) === 0, 'Charlie TK damage must not count in hitgroup_breakdown');
    }

    // Bravo: 100 AWP (stomach) + 75 HE + 25 Incendiary = 200 total damage; ballistic hitbox (100) + utility (100) === 200
    assert.equal(bravo.utility_summary.he_damage, 75);
    assert.equal(bravo.utility_summary.molotov_damage, 25);
    assert.equal(bravo.utility_summary.total_utility_damage, 100);
    assert.equal(bravo.stats.damage_dealt, 200);
    assert.equal(bravo.tactical_metrics?.hitgroup_breakdown?.damage_by_hitgroup?.total_damage, 100);

    // Reconcile every player's weapon_stats (kills & damage) + ballistic hitbox damage + utility damage === damage_dealt
    for (const p of overview.players) {
      const weaponsRec = reconcileSilencedWeaponStats(p.weapon_stats?.weapons || []);
      const wKills = weaponsRec.reduce((acc, w) => acc + Number(w.kills || 0), 0);
      const wDmg = round1(weaponsRec.reduce((acc, w) => acc + Number(w.damage_dealt || 0), 0));
      assert.equal(wKills, p.stats.kills, `${p.player_id}: reconciled weapon kills (${wKills}) != stats.kills (${p.stats.kills})`);
      assert.ok(Math.abs(wDmg - Number(p.stats.damage_dealt || 0)) <= 2, `${p.player_id}: reconciled weapon damage (${wDmg}) != stats.damage_dealt (${p.stats.damage_dealt})`);
      const hgDmg = Number(p.tactical_metrics?.hitgroup_breakdown?.damage_by_hitgroup?.total_damage || 0);
      const utilDmg = Number(p.utility_summary?.total_utility_damage || 0);
      assert.ok(Math.abs((hgDmg + utilDmg) - Number(p.stats.damage_dealt || 0)) <= 2, `${p.player_id}: hitboxDmg (${hgDmg}) + utilDmg (${utilDmg}) != stats.damage_dealt (${p.stats.damage_dealt})`);
    }

    assertCheck(checks, true, 'Hitbox counts, Hitbox SVG model, capped real HP damage & reconciled weapon_stats damage reconcile cleanly across all players', `alphaHg=${hgAlpha.total_hits}/400hp, bravo=100hb+100util`, log);
  }

  // -------------------------------------------------------------------------
  // 5. Cross-Surface Parity: Dashboard <-> Match Details <-> Scoreboard <-> Coaching <-> Swing Chart
  // -------------------------------------------------------------------------
  {
    const focusOverviewPlayer = overview.players.find((p) => p.player_id === 'steam:76561198000000101');
    const focusProfile = {
      id: 'site-alpha-1',
      name: 'AlphaCT',
      steamId: '76561198000000101',
    };
    const firestoreMatch = {
      id: 'match-recon-1',
      mapName: 'de_dust2',
      mode: 'premier',
      date: '2026-12-28',
      result: 'W',
      team1Score: 3,
      team2Score: 1,
      steamId: '76561198000000101',
      steamPlayerName: 'AlphaCT',
      stats: {
        kills: focusOverviewPlayer.stats.kills,
        deaths: focusOverviewPlayer.stats.deaths,
        assists: focusOverviewPlayer.stats.assists,
        adr: focusOverviewPlayer.stats.adr,
        hs: computePlayerHsPct(focusOverviewPlayer.stats),
        ef: focusOverviewPlayer.stats.enemy_blinds,
        ud: focusOverviewPlayer.stats.utility_damage,
        mvp: 1,
      },
      matchRating: focusOverviewPlayer.match_rating,
      aimMechanics: focusOverviewPlayer.tactical_metrics?.aim_mechanics,
      demoArchive: { overviewFileId: 'ov-id-1', deepFileId: 'dp-id-1' },
    };

    // 5A. Dashboard KPIs & Trend series
    const dashKpi = computeDashboardKpis([firestoreMatch]);
    const dashTrend = buildDashboardTrendSeries([firestoreMatch]);
    assert.equal(dashKpi.wins, 1);
    assert.equal(dashKpi.losses, 0);
    assert.equal(dashKpi.killsTotal, focusOverviewPlayer.stats.kills);
    assert.equal(dashKpi.deathsTotal, focusOverviewPlayer.stats.deaths);
    assert.equal(dashKpi.adrAvg, round1(focusOverviewPlayer.stats.adr));
    assert.equal(dashKpi.hsPct, round1(computePlayerHsPct(focusOverviewPlayer.stats)));
    assert.equal(dashTrend[0].adr, round1(focusOverviewPlayer.stats.adr));
    assert.equal(dashTrend[0].kd, round2(focusOverviewPlayer.stats.kills / focusOverviewPlayer.stats.deaths));
    assert.equal(dashTrend[0].hs, round1(computePlayerHsPct(focusOverviewPlayer.stats)));
    assert.equal(dashTrend[0].matchRating, round2(focusOverviewPlayer.match_rating?.overall));

    // 5B. Match Details, Scoreboard & Hitbox SVG parity
    const fpMatched = findDemoFocusPlayer(overview, firestoreMatch, focusProfile);
    assert.equal(fpMatched?.player_id, focusOverviewPlayer.player_id);
    const detailMetrics = extractMatchDetailMetrics(firestoreMatch, overview, focusProfile);
    const scoreboardRows = computeScoreboardRows(overview.players, fpMatched, 4);
    const sbFocus = scoreboardRows.find((r) => r.isFocus);
    assert.ok(sbFocus, 'Scoreboard must locate focus player');
    assert.equal(sbFocus.kills, detailMetrics.kills);
    assert.equal(sbFocus.deaths, detailMetrics.deaths);
    assert.equal(sbFocus.assists, detailMetrics.assists);
    assert.equal(round1(sbFocus.adr), round1(detailMetrics.adr));
    assert.equal(round1(sbFocus.hs), round1(detailMetrics.hs));
    assert.equal(detailMetrics.utility?.throws?.total, focusOverviewPlayer.utility_summary.throws.total);
    assert.equal(detailMetrics.hitgroupBreakdown?.total_hits, focusOverviewPlayer.tactical_metrics.hitgroup_breakdown.total_hits);
    assert.equal(normalizeHitboxInput(detailMetrics.hitgroupBreakdown).totalDamage, 400);
    assert.equal(detailMetrics.matchRating?.overall, focusOverviewPlayer.match_rating.overall);

    // 5C. Coaching Engine (with map_tactical / demo-insights single source)
    const dataPlayers = [{ id: 'site-alpha-1', name: 'AlphaCT', steamId: '76561198000000101' }];
    const coaching = computeDossierCoachingInsights(overview, dataPlayers, [], 'steam:76561198000000101', deep, null, 'en');
    const pm = coaching.focused_player_coaching;
    assert.ok(pm, 'Coaching insights missing focused_player_coaching');
    assert.equal(coaching.round_count, 4);
    assert.equal(pm.agg.kills, detailMetrics.kills);
    assert.equal(pm.agg.deaths, detailMetrics.deaths);
    assert.equal(pm.agg.assists, detailMetrics.assists);
    assert.equal(round1(pm.agg.adr), round1(detailMetrics.adr));
    assert.equal(pm.utilityAudit.totalUtilThrown, detailMetrics.utility.throws.total);
    assert.equal(pm.utilityAudit.flashbang, detailMetrics.utility.throws.flashbang);
    assert.equal(pm.utilityAudit.smokegrenade, detailMetrics.utility.throws.smokegrenade);
    assert.equal(pm.utilityAudit.hegrenade, detailMetrics.utility.throws.hegrenade);
    assert.equal(pm.utilityAudit.molotov_inc, detailMetrics.utility.throws.molotov_inc);
    assert.equal(pm.utilityAudit.decoy, detailMetrics.utility.throws.decoy);
    assert.equal(pm.flashAudit.enemyBlinds, focusOverviewPlayer.utility_summary.enemy_blinds);
    assert.equal(pm.flashAudit.teamBlinds, focusOverviewPlayer.utility_summary.team_blinds);
    assert.equal(pm.flashAudit.selfBlinds, focusOverviewPlayer.utility_summary.self_blinds);
    assert.equal(pm.aimAndWeapons.hitgroupBreakdown.total_hits, detailMetrics.hitgroupBreakdown.total_hits);

    // Coaching utility_overview & teams_tactical_report[].utilitySummary === overview & deep sums
    const deepUtilCount = deep.rounds.filter((r) => !isKnifeRoundObj(r)).reduce((a, r) => a + (r.utility_throws?.length || 0), 0);
    assert.equal(coaching.utility_overview?.status, 'available');
    assert.deepEqual(coaching.utility_overview.total_throws, overview.summary.utility_summary.total_throws);
    assert.equal(coaching.utility_overview.total_throws.total, deepUtilCount);

    let coachTeamUtilSum = 0;
    for (const tr of (coaching.teams_tactical_report || [])) {
      const teamPlayers = overview.players.filter((p) => p.team_id === tr.teamId);
      const u = tr.utilitySummary;
      assert.equal(u.total, teamPlayers.reduce((a, p) => a + Number(p.utility_summary?.throws?.total || 0), 0));
      assert.equal(u.flashbang, teamPlayers.reduce((a, p) => a + Number(p.utility_summary?.throws?.flashbang || 0), 0));
      assert.equal(u.smokegrenade, teamPlayers.reduce((a, p) => a + Number(p.utility_summary?.throws?.smokegrenade || 0), 0));
      assert.equal(u.hegrenade, teamPlayers.reduce((a, p) => a + Number(p.utility_summary?.throws?.hegrenade || 0), 0));
      assert.equal(u.molotov_inc, teamPlayers.reduce((a, p) => a + Number(p.utility_summary?.throws?.molotov_inc || 0), 0));
      assert.equal(u.decoy, teamPlayers.reduce((a, p) => a + Number(p.utility_summary?.throws?.decoy || 0), 0));
      assert.equal(u.utilityDamage, teamPlayers.reduce((a, p) => a + Number(p.utility_summary?.total_utility_damage || 0), 0));
      assert.equal(u.heDamage, teamPlayers.reduce((a, p) => a + Number(p.utility_summary?.he_damage || 0), 0));
      assert.equal(u.molotovDamage, teamPlayers.reduce((a, p) => a + Number(p.utility_summary?.molotov_damage || 0), 0));
      assert.equal(u.unusedOnDeath, teamPlayers.reduce((a, p) => a + Number(p.utility_summary?.unused_utility_on_death?.total_unused_count || 0), 0));
      coachTeamUtilSum += Number(u.total || 0);
    }
    assert.equal(coachTeamUtilSum, deepUtilCount);

    // Coaching economy parity with match details
    const ctTeamReport = coaching.teams_tactical_report.find((tr) => tr.teamId === 'team:initial-ct');
    assert.ok(ctTeamReport, 'CT initial team tactical report missing');
    // Bomb events: R2 planted by T (205), R2 defused by CT (105), R5 planted by 105 (CT swapped to T!)
    // Non-knife bomb_beginplant / bomb_abortplant and R1 knife plant MUST NOT count!
    const totalPlantsAllTeams = coaching.teams_tactical_report.reduce((acc, t) => acc + Number(t.tSide?.bombPlants ?? t.bombPlants ?? 0), 0);
    const totalDefusesAllTeams = coaching.teams_tactical_report.reduce((acc, t) => acc + Number(t.ctSide?.defuses ?? t.ctDefuses ?? 0), 0);
    assert.equal(totalPlantsAllTeams, 2, 'Exactly 2 non-knife bomb plants (R2, R5; begin/abort/knife ignored)');
    assert.equal(totalDefusesAllTeams, 1, 'Exactly 1 non-knife bomb defuse (R2)');

    // 5D. Swing Chart component normalization parity with Deep rounds
    const swModel = normalizeSwingRounds(
      { overviewDoc: overview, deepDoc: deep, focusTeamId: 'team:initial-ct', focusPlayerId: 'steam:76561198000000101' },
      { mode: 'team' }
    );
    assert.equal(swModel.totalCount, 4);
    assert.equal(swModel.validCount, 4);
    for (let i = 0; i < swModel.rounds.length; i += 1) {
      const uiR = swModel.rounds[i];
      const dpR = deep.rounds.filter((r) => !isKnifeRoundObj(r))[i];
      assert.equal(uiR.roundNumber, dpR.round_number);
      assert.ok(Math.abs(uiR.ctSwingPct - dpR.round_swing.ct_swing_total) <= 0.1, `Swing chart R${uiR.roundNumber} mismatch`);
    }

    assertCheck(checks, true, 'Cross-surface parity (Dashboard KPIs/Trend <-> Match Details <-> Scoreboard <-> Coaching <-> Radar <-> Swing Chart) 100% aligned', `kills=${pm.agg.kills}, adr=${pm.agg.adr}, rounds=${coaching.round_count}`, log);
  }

  // -------------------------------------------------------------------------
  // 6. Action 2.5.2 Six-Demo Audit Regressions
  //    (TK/World-Suicide Scoreboard Non-Inflation, Zeus x27 Non-Ballistic Dmg,
  //     Overview quality.checks[].event_ids Schema & Nuke Upper/Lower Radar Split)
  // -------------------------------------------------------------------------
  {
    const overviewSchema = JSON.parse(fs.readFileSync(OVERVIEW_SCHEMA_PATH, 'utf8'));
    const deepSchema = JSON.parse(fs.readFileSync(DEEP_SCHEMA_PATH, 'utf8'));

    const ctPlayers = [
      { steamid: '76561198000000301', name: 'NukeCT1', side: 'CT' },
      { steamid: '76561198000000302', name: 'NukeCT2', side: 'CT' },
      { steamid: '76561198000000303', name: 'NukeCT3', side: 'CT' },
      { steamid: '76561198000000304', name: 'NukeCT4', side: 'CT' },
      { steamid: '76561198000000305', name: 'NukeCT5', side: 'CT' },
    ];
    const tPlayers = [
      { steamid: '76561198000000401', name: 'NukeT1', side: 'T' },
      { steamid: '76561198000000402', name: 'NukeT2', side: 'T' },
      { steamid: '76561198000000403', name: 'NukeT3', side: 'T' },
      { steamid: '76561198000000404', name: 'NukeT4', side: 'T' },
      { steamid: '76561198000000405', name: 'NukeT5', side: 'T' },
    ];
    const rounds = [
      { round_num: 1, start_tick: 1000, freeze_end_tick: 1640, end_tick: 6000, official_end_tick: 6100, winner: 'CT', winner_side: 'CT', reason: 'ct_killed_t', reason_name: 'elimination', is_knife_round: false },
      { round_num: 2, start_tick: 6200, freeze_end_tick: 6840, end_tick: 11200, official_end_tick: 11300, winner: 'T', winner_side: 'T', reason: 'bomb_exploded', reason_name: 'bomb_exploded', is_knife_round: false },
    ];
    const roundTickSideLookup = new Map();
    for (const r of rounds) {
      for (const p of ctPlayers) roundTickSideLookup.set(`${r.round_num}:${p.steamid}`, 'CT');
      for (const p of tPlayers) roundTickSideLookup.set(`${r.round_num}:${p.steamid}`, 'T');
    }

    const nukeAuditParsed = {
      schema_version: '1.0.0',
      header: { map_name: 'de_nuke', tickrate: 64, playback_ticks: 12000 },
      tickRate: 64,
      parserVersion: '0.42.3',
      nowIso: '2026-12-28T09:00:00.000Z',
      warnings: [],
      roundTickSideLookup,
      datasets: {
        rounds,
        players: [...ctPlayers, ...tPlayers],
        stats: [
          { steamid: '76561198000000301', name: 'NukeCT1', rounds_played: 2, kills: 2, deaths: 1, assists: 0, headshots: 1, dmg: 231, utility_damage: 35, enemies_flashed: 0 },
          { steamid: '76561198000000302', name: 'NukeCT2', rounds_played: 2, kills: 2, deaths: 0, assists: 0, headshots: 0, dmg: 200, utility_damage: 0, enemies_flashed: 0 },
          { steamid: '76561198000000303', name: 'NukeCT3', rounds_played: 2, kills: 0, deaths: 1, assists: 0, headshots: 0, dmg: 0, utility_damage: 0, enemies_flashed: 0 },
          { steamid: '76561198000000304', name: 'NukeCT4', rounds_played: 2, kills: 0, deaths: 1, assists: 0, headshots: 0, dmg: 0, utility_damage: 0, enemies_flashed: 0 },
          { steamid: '76561198000000305', name: 'NukeCT5', rounds_played: 2, kills: 0, deaths: 0, assists: 0, headshots: 0, dmg: 0, utility_damage: 0, enemies_flashed: 0 },
          { steamid: '76561198000000401', name: 'NukeT1', rounds_played: 2, kills: 0, deaths: 2, assists: 0, headshots: 0, dmg: 0, utility_damage: 0, enemies_flashed: 0 },
          { steamid: '76561198000000402', name: 'NukeT2', rounds_played: 2, kills: 0, deaths: 2, assists: 0, headshots: 0, dmg: 0, utility_damage: 0, enemies_flashed: 0 },
          { steamid: '76561198000000403', name: 'NukeT3', rounds_played: 2, kills: 0, deaths: 0, assists: 0, headshots: 0, dmg: 0, utility_damage: 0, enemies_flashed: 0 },
          { steamid: '76561198000000404', name: 'NukeT4', rounds_played: 2, kills: 0, deaths: 0, assists: 0, headshots: 0, dmg: 0, utility_damage: 0, enemies_flashed: 0 },
          { steamid: '76561198000000405', name: 'NukeT5', rounds_played: 2, kills: 0, deaths: 0, assists: 0, headshots: 0, dmg: 0, utility_damage: 0, enemies_flashed: 0 },
        ],
        kills: [
          // 301: 1 AK kill (upper, z=-150) + 1 Zeus x27 taser kill (lower, z=-640) + 1 TK on 303 + 1 world self-death
          { round_num: 1, tick: 2500, attacker_steamid: '76561198000000301', attacker_side: 'CT', victim_steamid: '76561198000000401', victim_side: 'T', weapon: 'ak47', headshot: true, attacker_position: { x: -1200, y: -900, z: -150 }, victim_position: { x: -1000, y: -850, z: -150 } },
          { round_num: 1, tick: 3200, attacker_steamid: '76561198000000301', attacker_side: 'CT', victim_steamid: '76561198000000402', victim_side: 'T', weapon: 'taser', headshot: false, attacker_position: { x: -750, y: -1150, z: -640 }, victim_position: { x: -650, y: -1100, z: -640 } },
          { round_num: 1, tick: 3600, attacker_steamid: '76561198000000301', attacker_side: 'CT', victim_steamid: '76561198000000303', victim_side: 'CT', weapon: 'ak47', headshot: false, teamkill: true, attacker_position: { x: -1100, y: -920, z: -150 }, victim_position: { x: -1050, y: -900, z: -150 } },
          // 302: 2 enemy kills (one upper, one lower) + 1 TK on 304
          { round_num: 2, tick: 7500, attacker_steamid: '76561198000000302', attacker_side: 'CT', victim_steamid: '76561198000000401', victim_side: 'T', weapon: 'm4a1', headshot: false, attacker_position: { x: -1250, y: -820, z: -160 }, victim_position: { x: -1120, y: -790, z: -160 } },
          { round_num: 2, tick: 8300, attacker_steamid: '76561198000000302', attacker_side: 'CT', victim_steamid: '76561198000000402', victim_side: 'T', weapon: 'm4a1', headshot: false, attacker_position: { x: -700, y: -1080, z: -650 }, victim_position: { x: -620, y: -1050, z: -650 } },
          { round_num: 2, tick: 8900, attacker_steamid: '76561198000000302', attacker_side: 'CT', victim_steamid: '76561198000000304', victim_side: 'CT', weapon: 'm4a1', headshot: false, teamkill: true, attacker_position: { x: -900, y: -880, z: -200 }, victim_position: { x: -860, y: -860, z: -200 } },
          // 301 environmental world self-death
          { round_num: 2, tick: 11180, attacker_steamid: '76561198000000301', attacker_side: 'CT', victim_steamid: '76561198000000301', victim_side: 'CT', weapon: 'world', headshot: false, victim_position: { x: -800, y: -900, z: -150 } },
        ],
        damages: [
          { round_num: 1, tick: 2500, attacker_steamid: '76561198000000301', victim_steamid: '76561198000000401', attacker_side: 'CT', victim_side: 'T', weapon: 'ak47', dmg_health: 108, dmg_health_real: 100, health: 0, hitgroup: 1 },
          { round_num: 1, tick: 3100, attacker_steamid: '76561198000000301', victim_steamid: '76561198000000402', attacker_side: 'CT', victim_side: 'T', weapon: 'hegrenade', dmg_health: 35, dmg_health_real: 35, health: 65, hitgroup: 0 },
          { round_num: 1, tick: 3200, attacker_steamid: '76561198000000301', victim_steamid: '76561198000000402', attacker_side: 'CT', victim_side: 'T', weapon: 'taser', dmg_health: 96, dmg_health_real: 96, health: 0, hitgroup: 2 },
          { round_num: 2, tick: 7500, attacker_steamid: '76561198000000302', victim_steamid: '76561198000000401', attacker_side: 'CT', victim_side: 'T', weapon: 'm4a1', dmg_health: 100, dmg_health_real: 100, health: 0, hitgroup: 2 },
          { round_num: 2, tick: 8300, attacker_steamid: '76561198000000302', victim_steamid: '76561198000000402', attacker_side: 'CT', victim_side: 'T', weapon: 'm4a1', dmg_health: 100, dmg_health_real: 100, health: 0, hitgroup: 2 },
        ],
        grenades: [
          { round_num: 1, tick: 2100, steamid: '76561198000000301', side: 'CT', grenade_type: 'hegrenade', entity_id: 2001, x: -720, y: -1120, z: -640, start_x: -760, start_y: -1150, start_z: -640 },
          { round_num: 1, tick: 2400, steamid: '76561198000000302', side: 'CT', grenade_type: 'smokegrenade', entity_id: 2002, x: -1100, y: -900, z: -150, start_x: -1200, start_y: -950, start_z: -150 },
        ],
        // Deliberately emit one post-round blind outside official_end_tick (6100) so event_ticks_within_round emits event_ids
        blinds: [
          { round_num: 1, tick: 6150, attacker_steamid: '76561198000000302', victim_steamid: '76561198000000401', attacker_side: 'CT', victim_side: 'T', duration: 0.4 },
        ],
        bomb: [
          { round_num: 2, tick: 9500, event: 'planted', steamid: '76561198000000403', side: 'T', bombsite: 'B', position: { x: -640, y: -1020, z: -760 } },
        ],
        round_economy: [],
        shots: [],
        fires: [],
      },
    };

    // 6A. Direct computeDemoDossierAndRaw helper checks (Anubis post-panel cap + TK/suicide compensation)
    const combatCap = resolveCombatEndTickCap({
      finalRoundEndTick: 119284,
      matchEndTickCap: 119605,
      winPanelMatchRows: [{ tick: 119477 }],
    });
    assert.equal(combatCap, 119477, 'Combat cap must stop at cs_win_panel_match before post-match celebration suicides (e.g. 119534/119562)');

    const sbUnpenalized = reconcileScoreboardKills({
      totalKills: 15,
      totalDeaths: 12,
      cappedEventDmg: 1550,
      tkAndSuicideCount: 1,
      sb: { kills: 15, deaths: 12, dmg: 1550 },
      sbSignedKills: 15,
      sbBase: null,
      hasKnifeRound: false,
      liveStartTick: 1000,
    });
    assert.equal(sbUnpenalized.tkCompensation, 0, 'Unpenalized CS2 Tab scoreboard must NOT add tkAndSuicideCount');
    assert.equal(sbUnpenalized.finalKills, 15, 'Unpenalized scoreboard kills must remain 15');

    const sbPenalized = reconcileScoreboardKills({
      totalKills: 15,
      totalDeaths: 12,
      cappedEventDmg: 1550,
      tkAndSuicideCount: 1,
      sb: { kills: 14, deaths: 12, dmg: 1550 },
      sbSignedKills: 14,
      sbBase: null,
      hasKnifeRound: false,
      liveStartTick: 1000,
    });
    assert.equal(sbPenalized.tkCompensation, 1, 'Penalized CS2 Tab scoreboard must restore exact 1-kill TK penalty');
    assert.equal(sbPenalized.finalKills, 15, 'Penalized scoreboard kills must restore cleanly to 15');

    const sbKnifeInflated = reconcileScoreboardKills({
      totalKills: 10,
      totalDeaths: 8,
      cappedEventDmg: 1000,
      tkAndSuicideCount: 0,
      sb: { kills: 12, deaths: 9, dmg: 1200 },
      sbSignedKills: 12,
      sbBase: null,
      hasKnifeRound: true,
      liveStartTick: 5000,
    });
    assert.equal(sbKnifeInflated.inflatedWithoutBaseline, true, 'Missing knife baseline with extra kills must fall back to live event kills');
    assert.equal(sbKnifeInflated.finalKills, 10);

    const { overview: nukeOv, deep: nukeDp } = buildAiPairFromParsed(nukeAuditParsed, {
      sourceFiles: [{ file_name: 'nuke_audit_252.json', file_size_bytes: 2048, sha256: 'd'.repeat(64) }],
      overviewFile: 'nuke_audit_252.overview.json',
      deepFile: 'nuke_audit_252.deep.json',
    });

    const ct1 = nukeOv.players.find((p) => p.player_id === 'steam:76561198000000301');
    const ct2 = nukeOv.players.find((p) => p.player_id === 'steam:76561198000000302');
    assert.equal(ct1?.stats?.kills, 2);
    assert.equal(ct2?.stats?.kills, 2);

    // Non-ballistic Zeus x27 (taser) reconciles cleanly alongside ballistic hitbox + utility damage
    const ct1Taser = (ct1?.weapon_stats?.weapons || []).find((w) => w.weapon_id === 'taser');
    assert.equal(ct1Taser?.display_name, 'Zeus x27');
    assert.equal(ct1Taser?.kills, 1, 'Zeus x27 (taser) kill must be tracked in weapon_stats');
    assert.equal(ct1Taser?.damage_dealt, 96, 'Zeus x27 (taser) damage must be tracked in weapon_stats');
    const ct1HgDmg = Number(ct1?.tactical_metrics?.hitgroup_breakdown?.damage_by_hitgroup?.total_damage || 0);
    const ct1UtilDmg = Number(ct1?.utility_summary?.total_utility_damage || 0);
    assert.equal(ct1HgDmg, 100);
    assert.equal(ct1UtilDmg, 35);
    assert.equal(ct1HgDmg + ct1UtilDmg + Number(ct1Taser?.damage_dealt || 0), ct1?.stats?.damage_dealt, 'CT1 ballistic + utility + taser dmg === stats.damage_dealt');

    // Overview quality.checks[].event_ids warning check must validate cleanly against cs2-ai-overview.schema.json
    const hasEventIdsWarning = (nukeOv.quality?.checks || []).some(
      (c) => c.check_id === 'event_ticks_within_round' && Array.isArray(c.event_ids) && c.event_ids.length > 0
    );
    assert.ok(hasEventIdsWarning, 'Expected quality.checks warning with event_ids');
    const ovSchemaErrs = validateAgainstSchema(overviewSchema, nukeOv, overviewSchema, '$');
    const dpSchemaErrs = validateAgainstSchema(deepSchema, nukeDp, deepSchema, '$');
    assert.equal(ovSchemaErrs.length, 0, `Overview schema rejected event_ids check: ${ovSchemaErrs.slice(0, 3).join('; ')}`);
    assert.equal(dpSchemaErrs.length, 0, `Deep schema errors: ${dpSchemaErrs.slice(0, 3).join('; ')}`);

    // Nuke two-level upper/lower split across Radar points + SVG markers
    const nukeRadarDs = radarMod.extractMatchRadarPoints({
      overview: nukeOv,
      deep: nukeDp,
      mapName: 'de_nuke',
      focusScope: 'match',
    });
    assert.equal(nukeRadarDs.isMultiLevel, true);
    const svgAll = radarMod.renderRadarSvgMarkup(nukeRadarDs, { levelFilter: 'all', layers: { kills: true, deaths: true, bomb_plants: true, utility: true } });
    const svgUp = radarMod.renderRadarSvgMarkup(nukeRadarDs, { levelFilter: 'upper', layers: { kills: true, deaths: true, bomb_plants: true, utility: true } });
    const svgLo = radarMod.renderRadarSvgMarkup(nukeRadarDs, { levelFilter: 'lower', layers: { kills: true, deaths: true, bomb_plants: true, utility: true } });
    const countMarkers = (svg) => (String(svg || '').match(/class="cs2-rm-pt\b/g) || []).length;
    const mAll = countMarkers(svgAll);
    const mUp = countMarkers(svgUp);
    const mLo = countMarkers(svgLo);
    assert.ok(mUp > 0 && mLo > 0, `Expected non-empty Nuke upper (${mUp}) and lower (${mLo}) markers`);
    assert.equal(mAll, mUp + mLo, `Nuke all markers (${mAll}) must equal upper (${mUp}) + lower (${mLo})`);
    assert.ok(svgLo.includes('de_nuke_lower'), 'Lower filter SVG must select de_nuke_lower deck asset');

    assertCheck(checks, true, 'Action 2.5.2 six-demo audit regressions (TK/world suicide non-inflation, Zeus x27 non-ballistic dmg, event_ids schema & Nuke two-level radar split)', `nuke=${mUp}up+${mLo}lo=${mAll}`, log);
  }

  // -------------------------------------------------------------------------
  // 7. Action 2.5.3 Null-Safe Legacy / Incomplete Demo Audit
  //    (scoreboard-only & overview-only — missing metrics stay null / '—',
  //     never coerced to 0, while legitimate 0 values remain intact)
  // -------------------------------------------------------------------------
  {
    const overviewSchema = JSON.parse(fs.readFileSync(OVERVIEW_SCHEMA_PATH, 'utf8'));
    const deepSchema = JSON.parse(fs.readFileSync(DEEP_SCHEMA_PATH, 'utf8'));

    // 7A. Pipeline scoreboard-only match (no kills/damages/blinds/grenades/bomb/shots/econ)
    const sbOnlyParsed = {
      schema_version: '1.0.0',
      header: { map_name: 'de_mirage', tickrate: 64, playback_ticks: 60000 },
      tickRate: 64,
      parserVersion: '0.42.3',
      nowIso: '2026-12-28T09:30:00.000Z',
      warnings: [],
      roundTickSideLookup: new Map(),
      datasets: {
        rounds: [
          { round_num: 1, start_tick: 1000, freeze_end_tick: 1640, end_tick: 5000, official_end_tick: 5100, winner_side: 'CT', is_knife_round: false },
          { round_num: 2, start_tick: 5200, freeze_end_tick: 5840, end_tick: 9000, official_end_tick: 9100, winner_side: 'T', is_knife_round: false },
        ],
        players: [
          { steamid: '76561198000000501', name: 'SbCT1', side: 'CT' },
          { steamid: '76561198000000502', name: 'SbT1', side: 'T' },
        ],
        stats: [
          { steamid: '76561198000000501', name: 'SbCT1', rounds_played: 2, kills: 3, deaths: 1, assists: 1, headshots: 2, dmg: 240, utility_damage: null, enemies_flashed: null },
          { steamid: '76561198000000502', name: 'SbT1', rounds_played: 2, kills: 1, deaths: 2, assists: 0, headshots: 0, dmg: 90, utility_damage: null, enemies_flashed: null },
        ],
        kills: [],
        damages: [],
        grenades: [],
        blinds: [],
        bomb: [],
        round_economy: [],
        shots: [],
        fires: [],
        smokes: [],
      },
    };
    const { overview: sbOv, deep: sbDp } = buildAiPairFromParsed(sbOnlyParsed, {
      sourceFiles: [{ file_name: 'scoreboard_only.dem', file_size_bytes: 1024, sha256: 'e'.repeat(64) }],
      overviewFile: 'scoreboard_only.overview.json',
      deepFile: 'scoreboard_only.deep.json',
    });
    const sbOvErrs = validateAgainstSchema(overviewSchema, sbOv, overviewSchema, '$');
    const sbDpErrs = validateAgainstSchema(deepSchema, sbDp, deepSchema, '$');
    assert.equal(sbOvErrs.length, 0, `scoreboard-only overview schema errors: ${sbOvErrs.slice(0, 3).join('; ')}`);
    assert.equal(sbDpErrs.length, 0, `scoreboard-only deep schema errors: ${sbDpErrs.slice(0, 3).join('; ')}`);
    const sbP1 = sbOv.players.find((p) => p.player_id === 'steam:76561198000000501');
    assert.equal(sbP1.stats.utility_damage, null);
    assert.equal(sbP1.stats.enemy_blinds, null);
    assert.equal(sbP1.utility_summary?.status, 'unavailable');
    assert.equal(sbP1.utility_summary?.throws?.total, null);
    assert.equal(sbP1.utility_summary?.unused_utility_on_death?.total_unused_count ?? null, null);
    assert.equal(sbP1.weapon_stats?.status, 'unavailable');
    assert.equal(sbDp.rounds[0]?.round_swing ?? null, null);

    // 7B. Dashboard & Match Details scoreboard-only (missing optional metrics stay null / '—')
    const sbOnlyMatch = {
      id: 'm-sb-only-253',
      mapName: 'de_mirage',
      mode: 'competitive',
      date: '2026-12-20',
      result: 'W',
      team1Score: 13,
      team2Score: 9,
      steamId: '76561198000000501',
      steamPlayerName: 'SbCT1',
      stats: { kills: 18, deaths: 14, assists: 5, adr: null, hs: null },
    };
    const sbOnlyEmptyStrMatch = {
      ...sbOnlyMatch,
      id: 'm-sb-empty-253',
      stats: { kills: 10, deaths: 10, assists: 2, adr: '', hs: '' },
    };
    const sbKpis = computeDashboardKpis([sbOnlyMatch, sbOnlyEmptyStrMatch]);
    assert.equal(sbKpis.adrAvg, null, 'Missing/empty ADR must stay null in dashboard KPIs');
    assert.equal(sbKpis.hsPct, null, 'Missing/empty HS% must NOT coerce to 0% in dashboard KPIs');
    const sbTrend = buildDashboardTrendSeries([sbOnlyMatch])[0];
    assert.equal(sbTrend.adr, null);
    assert.equal(sbTrend.hs, null);
    assert.equal(sbTrend.aimRating, null);
    assert.equal(sbTrend.ttdMs, null);
    assert.equal(sbTrend.matchRating, null);

    const sbMetrics = extractMatchDetailMetrics(sbOnlyMatch, null, { steamId: '76561198000000501', name: 'SbCT1' });
    assert.equal(sbMetrics.adr, null);
    assert.equal(sbMetrics.hs, null);
    assert.equal(sbMetrics.ef, null, 'Missing EF must stay null, not 0');
    assert.equal(sbMetrics.ud, null, 'Missing UD must stay null, not 0');
    assert.equal(sbMetrics.mvp, null, 'Missing MVP must stay null, not 0');
    assert.equal(sbMetrics.utility, null);
    assert.equal(sbMetrics.aimMechanics, null);
    assert.equal(sbMetrics.hitgroupBreakdown, null);
    assert.equal(sbMetrics.matchRating, null);

    // Legitimate explicit 0 values must remain 0 (never conflated with null)
    const zeroMatch = {
      ...sbOnlyMatch,
      id: 'm-zero-253',
      stats: { kills: 8, deaths: 15, assists: 1, adr: 45, hs: 0, ef: 0, ud: 0, mvp: 0 },
    };
    const zeroMetrics = extractMatchDetailMetrics(zeroMatch, null, { steamId: '76561198000000501', name: 'SbCT1' });
    assert.equal(zeroMetrics.hs, 0);
    assert.equal(zeroMetrics.ef, 0);
    assert.equal(zeroMetrics.ud, 0);
    assert.equal(zeroMetrics.mvp, 0);
    const zeroKpis = computeDashboardKpis([zeroMatch]);
    assert.equal(zeroKpis.hsPct, 0);

    for (const loc of ['en', 'fa']) {
      const st = { overviewDoc: null, deepDoc: null, driveConnected: true, demoLoading: false, mistakesLoading: false };
      const ovHtml = renderDetailTabBody({ ...st, activeTab: 'overview' }, sbOnlyMatch, sbMetrics, loc);
      assert.ok(ovHtml.includes('data-match-rating-state="scoreboard-only"'), `${loc}: scoreboard-only rating state`);
      assert.ok(ovHtml.includes('MVP — · EF — · UD —'), `${loc}: overview KPI sub must show — for null MVP/EF/UD`);

      const wHtml = renderDetailTabBody({ ...st, activeTab: 'weapons' }, sbOnlyMatch, sbMetrics, loc);
      assert.ok(wHtml.includes('data-aim-state="scoreboard-only"'), `${loc}: scoreboard-only aim state`);
      assert.ok(wHtml.includes('<b>—</b>'), `${loc}: weapons tab null EF/UD must show —`);

      const mHtml = renderDetailTabBody({ ...st, activeTab: 'mistakes' }, sbOnlyMatch, sbMetrics, loc);
      assert.ok(mHtml.includes('data-mistakes-state="scoreboard-only"'), `${loc}: scoreboard-only mistakes state`);

      const rHtml = renderDetailTabBody({ ...st, activeTab: 'recap' }, sbOnlyMatch, sbMetrics, loc);
      assert.ok(rHtml.includes('— EF') && rHtml.includes('— UD') && rHtml.includes('MVP **—**'), `${loc}: recap must print — for missing EF/UD/MVP`);
      assert.ok(rHtml.includes('ADR **—**') && rHtml.includes('HS **—**'), `${loc}: recap must print — for missing ADR/HS`);
    }

    // 7C. Legacy overview-only v1.1 (no deepDoc, no tactical_metrics, null player stats)
    const legacyOverview = {
      contract: 'cs2-ai-overview',
      contract_version: '1.1.0',
      match: { match_id: 'leg-253', map_name: 'de_dust2', team_score: { 'team:initial-ct': 13, 'team:initial-t': 11 } },
      teams: [
        { team_id: 'team:initial-ct', display_name: 'CT', score: 13, player_ids: ['steam:76561198000000501'] },
        { team_id: 'team:initial-t', display_name: 'T', score: 11, player_ids: ['steam:76561198000000502'] },
      ],
      players: [
        { player_id: 'steam:76561198000000501', name: 'SbCT1', team_id: 'team:initial-ct', stats: { kills: 18, deaths: 14, assists: 5, adr: null, rounds_played: 24, headshot_kills: null, damage_dealt: null, utility_damage: null, enemy_blinds: null, mvps: null } },
        { player_id: 'steam:76561198000000502', name: 'SbT1', team_id: 'team:initial-t', stats: { kills: 14, deaths: 18, assists: 2, adr: 0, rounds_played: 24, headshot_kills: 0, damage_dealt: 0, utility_damage: null, enemy_blinds: null, mvps: null } },
      ],
      rounds: [{ round_number: 1, winner_team_id: 'team:initial-ct' }],
      summary: { round_count: 24 },
    };
    const legSbRows = computeScoreboardRows(legacyOverview.players, legacyOverview.players[0], 24);
    assert.equal(legSbRows[0].adr, null, 'Legacy scoreboard row missing ADR must stay null');
    assert.equal(legSbRows[0].hs, null, 'Legacy scoreboard row missing HS must stay null');
    assert.equal(legSbRows[1].adr, 0, 'Explicit 0 ADR must stay 0');
    const legSortedDesc = sortScoreboardRows(legSbRows, { key: 'adr', dir: 'desc' });
    const legSortedAsc = sortScoreboardRows(legSbRows, { key: 'adr', dir: 'asc' });
    assert.equal(legSortedDesc[legSortedDesc.length - 1].adr, null, 'Null ADR must sort last (desc)');
    assert.equal(legSortedAsc[legSortedAsc.length - 1].adr, null, 'Null ADR must sort last (asc)');

    const legMetrics = extractMatchDetailMetrics(sbOnlyMatch, legacyOverview, { steamId: '76561198000000501', name: 'SbCT1' });
    assert.equal(legMetrics.adr, null);
    assert.equal(legMetrics.hs, null);
    assert.equal(legMetrics.ef, null);
    assert.equal(legMetrics.ud, null);
    assert.equal(legMetrics.mvp, null);
    assert.equal(legMetrics.utility, null);
    assert.equal(legMetrics.aimMechanics, null);
    assert.equal(legMetrics.hitgroupBreakdown, null);
    assert.equal(legMetrics.matchRating, null);

    const legCoach = computeDossierCoachingInsights(legacyOverview, [{ id: 'p1', name: 'SbCT1', steamId: '76561198000000501' }], [], 'steam:76561198000000501', null, null, 'en');
    assert.equal(legCoach.utility_overview, null);
    const legMist = detectMatchMistakes(null, legacyOverview);
    assert.equal(legMist.summary?.status, 'unavailable');
    const legSwing = normalizeSwingRounds({ overviewDoc: legacyOverview, deepDoc: null, focusTeamId: 'team:initial-ct', focusPlayerId: 'steam:76561198000000501' });
    assert.equal(legSwing.validCount, 0);
    const legHb = normalizeHitboxInput(legacyOverview.players[0]);
    assert.equal(legHb.available, false);
    const legRadar = radarMod.extractMatchRadarPoints({ overview: legacyOverview, deep: null, mapName: 'de_dust2', focusScope: 'match' });
    assert.equal(legRadar.counts.utility, 0);
    assert.equal(legRadar.counts.kills, 0);

    for (const loc of ['en', 'fa']) {
      const st = { overviewDoc: legacyOverview, deepDoc: null, driveConnected: true, demoLoading: false, mistakesLoading: false };
      const ovHtml = renderDetailTabBody({ ...st, activeTab: 'overview' }, sbOnlyMatch, legMetrics, loc);
      assert.ok(ovHtml.includes('data-match-rating-state="unavailable"'), `${loc}: overview-only legacy rating state`);
      assert.ok(ovHtml.includes('MVP — · EF — · UD —'), `${loc}: overview-only KPI sub must show —`);
      const wHtml = renderDetailTabBody({ ...st, activeTab: 'weapons' }, sbOnlyMatch, legMetrics, loc);
      assert.ok(wHtml.includes('data-aim-state="legacy-unavailable"'), `${loc}: overview-only legacy aim state`);
      const mHtml = renderDetailTabBody({ ...st, activeTab: 'mistakes' }, sbOnlyMatch, legMetrics, loc);
      assert.ok(mHtml.includes('data-mistakes-state="unavailable"'), `${loc}: overview-only unavailable mistakes state`);
    }

    assertCheck(checks, true, 'Action 2.5.3 null-safe legacy/incomplete demos (scoreboard-only & overview-only keep missing metrics strictly null/— while preserving real 0s across pipeline, dashboard, detail tabs, scoreboard, coaching, swing & hitbox)', 'en+fa verified', log);
  }

  if (!quiet) {
    console.log('=======================================================');
    console.log(`Summary: ${checks.length} passed, 0 failed.`);
    console.log('RESULT: PASSED');
  }

  return { passed: checks.length, failed: 0, checks };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  try {
    runMetricsReconciliationTests();
  } catch (err) {
    console.error('metrics_reconciliation_test.mjs FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  }
}
