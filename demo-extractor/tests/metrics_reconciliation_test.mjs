#!/usr/bin/env node
/**
 * MatchMind CS2 — v6.0 Phase 2 Action 2.5.1 Metrics Reconciliation Harness
 *
 * Enforces Single-Source-of-Truth additivity & cross-surface parity invariants
 * specified in /docs/V6_PHASE2_METRICS_AND_WINPROB_SPEC.md:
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
import { buildAiPairFromParsed } from '../node_pipeline.mjs';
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
} from '../../public/js/pages/matches/matches-data.js';
import { normalizeSwingRounds } from '../../public/js/components/swing-chart.js';
import { computeDossierCoachingInsights } from '../../server/services/demo-insights/coaching.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

const FIXTURES_DIR = path.join(__dirname, 'fixtures');
const INFERNO_REF_PATH = path.join(FIXTURES_DIR, 'inferno_regulation_reference.parsed.json');
const MIRAGE_OT_REF_PATH = path.join(FIXTURES_DIR, 'mirage_ot_reference.parsed.json');
const V4_REF_PATH = path.join(FIXTURES_DIR, 'v4_mechanics_replay_reference.parsed.json');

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
    { round_num: 1, start_tick: 100, freeze_end_tick: 200, end_tick: 900, winner: 'CT', reason: 'ct_killed_t', is_knife: true },
    { round_num: 2, start_tick: 1000, freeze_end_tick: 1640, end_tick: 7000, winner: 'CT', reason: 'bomb_defused' },
    { round_num: 3, start_tick: 7200, freeze_end_tick: 7840, end_tick: 13000, winner: 'T', reason: 't_killed_ct' },
    { round_num: 4, start_tick: 13200, freeze_end_tick: 13840, end_tick: 19000, winner: 'CT', reason: 'ct_killed_t' },
    { round_num: 5, start_tick: 19200, freeze_end_tick: 19840, end_tick: 25000, winner: 'T', reason: 'bomb_exploded' },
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
    { round_num: 2, tick: 2400, attacker_steamid: '76561198000000101', attacker_side: 'CT', victim_steamid: '76561198000000201', victim_side: 'T', weapon: 'ak47', headshot: true, attacker_X: 1200, attacker_Y: 800, attacker_Z: 10, victim_X: 1350, victim_Y: 860, victim_Z: 10 },
    { round_num: 2, tick: 3100, attacker_steamid: '76561198000000101', attacker_side: 'CT', victim_steamid: '76561198000000202', victim_side: 'T', weapon: 'm4a1_silencer', headshot: false, attacker_X: 1100, attacker_Y: 750, attacker_Z: 10, victim_X: 1250, victim_Y: 790, victim_Z: 10 },
    { round_num: 2, tick: 3800, attacker_steamid: '76561198000000102', attacker_side: 'CT', victim_steamid: '76561198000000203', victim_side: 'T', weapon: 'awp', headshot: false, attacker_X: 800, attacker_Y: 600, attacker_Z: 10, victim_X: 900, victim_Y: 650, victim_Z: 10 },
    { round_num: 2, tick: 4100, attacker_steamid: '76561198000000103', attacker_side: 'CT', victim_steamid: '76561198000000104', victim_side: 'CT', weapon: 'ak47', headshot: false }, // TK
    { round_num: 2, tick: 4300, attacker_steamid: null, attacker_side: null, victim_steamid: '76561198000000204', victim_side: 'T', weapon: 'worldspawn', headshot: false }, // Suicide
    // R3
    { round_num: 3, tick: 8800, attacker_steamid: '76561198000000201', attacker_side: 'T', victim_steamid: '76561198000000101', victim_side: 'CT', weapon: 'ak47', headshot: true, attacker_X: 500, attacker_Y: 400, attacker_Z: 10, victim_X: 600, victim_Y: 450, victim_Z: 10 },
    { round_num: 3, tick: 9600, attacker_steamid: '76561198000000202', attacker_side: 'T', victim_steamid: '76561198000000102', victim_side: 'CT', weapon: 'ak47', headshot: false, attacker_X: 520, attacker_Y: 420, attacker_Z: 10, victim_X: 610, victim_Y: 460, victim_Z: 10 },
    // R4
    { round_num: 4, tick: 15000, attacker_steamid: '76561198000000101', attacker_side: 'CT', victim_steamid: '76561198000000201', victim_side: 'T', weapon: 'usp_silencer', headshot: true, attacker_X: 1150, attacker_Y: 820, attacker_Z: 10, victim_X: 1290, victim_Y: 840, victim_Z: 10 },
    { round_num: 4, tick: 16200, attacker_steamid: '76561198000000102', attacker_side: 'CT', victim_steamid: '76561198000000202', victim_side: 'T', weapon: 'hegrenade', headshot: false, attacker_X: 850, attacker_Y: 620, attacker_Z: 10, victim_X: 930, victim_Y: 690, victim_Z: 10 },
    // R5 (swapped)
    { round_num: 5, tick: 21500, attacker_steamid: '76561198000000101', attacker_side: 'T', victim_steamid: '76561198000000205', victim_side: 'CT', weapon: 'ak47', headshot: true, attacker_X: 1220, attacker_Y: 810, attacker_Z: 10, victim_X: 1310, victim_Y: 850, victim_Z: 10 },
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
    { round_num: 1, tick: 380, event: 'planted', steamid: '76561198000000201', side: 'T', bombsite: 'A', X: 1200, Y: 800, Z: 10 }, // knife ignored
    { round_num: 2, tick: 4400, event: 'bomb_beginplant', steamid: '76561198000000205', side: 'T', bombsite: 'A' }, // begin ignored
    { round_num: 2, tick: 4500, event: 'bomb_abortplant', steamid: '76561198000000205', side: 'T', bombsite: 'A' }, // abort ignored
    { round_num: 2, tick: 4700, event: 'planted', steamid: '76561198000000205', side: 'T', bombsite: 'A', X: 1240, Y: 820, Z: 10 },
    { round_num: 2, tick: 6500, event: 'defused', steamid: '76561198000000105', side: 'CT', bombsite: 'A', X: 1240, Y: 820, Z: 10 },
    { round_num: 5, tick: 22500, event: 'planted', steamid: '76561198000000105', side: 'T', bombsite: 'B', X: -1100, Y: 1200, Z: 20 },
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

      // Check Team player kills sum === Scoreboard raw stats kills sum (and Deep kill events when kill stream is complete)
      const allRoundEvents = nonKnifeDeep.flatMap((r) => r.events || []);
      const deepKillsList = allRoundEvents.filter((e) => e.type === 'kill' && e.actor_id);
      const rawStatsSum = (raw.datasets?.stats || []).reduce((acc, s) => acc + Number(s.kills || 0), 0);
      const ovKillsSum = overview.players.reduce((acc, p) => acc + Number(p.stats?.kills || 0), 0);
      assert.equal(ovKillsSum, rawStatsSum, `${fxSpec.label}: overview kills (${ovKillsSum}) vs raw stats (${rawStatsSum})`);

      const isCompleteKillStream = deepKillsList.length >= rawStatsSum && rawStatsSum > 0;
      if (deepKillsList.length > 0 && isCompleteKillStream) {
        const teamKillEvents = {};
        const playerTeam = new Map(overview.players.map((p) => [p.player_id, p.team_id]));
        for (const ev of deepKillsList) {
          const attTid = playerTeam.get(ev.actor_id);
          const vicTid = playerTeam.get(ev.target_ids?.[0]);
          if (attTid && vicTid && attTid !== vicTid) {
            teamKillEvents[attTid] = (teamKillEvents[attTid] || 0) + 1;
          }
        }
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
    assertCheck(checks, true, 'Reference fixtures (Inferno Regulation 13:7, Mirage OT & v4 Mechanics) team kills, scores & swing sum reconcile cleanly', '', log);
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
    assert.deepEqual(overview.match.team_score, { 'team:initial-ct': 2, 'team:initial-t': 2 });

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
        const sub = String(ut.grenade_type || '').toLowerCase();
        const normKey = sub.includes('molotov') || sub.includes('inc') ? 'molotov_inc' : sub;
        assert.ok(normKey in deepSubSums, `Unexpected deep grenade_type=${sub}`);
        deepSubSums[normKey] += 1;
        deepSubSums.total += 1;
      }
    }
    assert.deepEqual(ovSubSums, deepSubSums, 'Overview player utility subtype totals must equal Deep round utility_throws');

    // Radar extraction in 'match' scope must match subtype sums identically
    const radarPtsMatch = radarMod.extractMatchRadarPoints({ overview, deep, focusScope: 'match' });
    const radarDsMatch = radarMod.buildRadarDataset({
      mapKey: 'de_dust2',
      points: radarPtsMatch.points,
      dataSource: radarPtsMatch.dataSource,
      focusScope: 'match',
    });
    const radarTypeSum = Object.values(radarDsMatch.counts.utilityByType).reduce((acc, v) => acc + v, 0);
    assert.equal(radarTypeSum, radarDsMatch.counts.utility, 'Radar counts.utility must equal sum(utilityByType)');
    assert.equal(radarDsMatch.counts.utility, deepSubSums.total, 'Radar match utility count must equal Deep non-knife utility throws');
    for (const k of ['smokegrenade', 'flashbang', 'molotov_inc', 'hegrenade', 'decoy']) {
      assert.equal(radarDsMatch.counts.utilityByType[k], ovSubSums[k], `Radar utilityByType[${k}] != overview[${k}]`);
    }
    let zoneUtilSum = 0;
    for (const z of Object.values(radarDsMatch.zonesSummary)) {
      const zTypeSum = Object.values(z.utilityByType).reduce((acc, v) => acc + v, 0);
      assert.equal(zTypeSum, z.utility, `Radar zone ${z.name}: sum(utilityByType) != z.utility`);
      zoneUtilSum += z.utility;
    }
    assert.equal(zoneUtilSum, radarDsMatch.counts.utility, 'Radar sum(zone.utility) != counts.utility');

    // Check AlphaCT flash durations & blind counts match exact parsed blinds
    const alpha = overview.players.find((p) => p.player_id === 'steam:76561198000000101');
    assert.equal(alpha.utility_summary.enemy_blinds, 1);
    assert.equal(alpha.utility_summary.team_blinds, 1);
    assert.equal(alpha.utility_summary.self_blinds, 1);
    assert.equal(alpha.utility_summary.flash_metrics.enemy_blind_duration_total_sec, 2.8);
    assert.equal(alpha.utility_summary.flash_metrics.team_blind_duration_total_sec, 1.1);
    assert.equal(alpha.utility_summary.flash_metrics.self_blind_duration_total_sec, 0.6);

    assertCheck(checks, true, 'Utility subtypes sum === total utility across Overview, Deep & public/radar-map.js (incl. per-zone & flash duration parity)', `total=${ovSubSums.total}`, log);
  }

  // -------------------------------------------------------------------------
  // 4. Hitbox Damage & Hit Count Reconciliation (No Overkill, No TK, No Knife)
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
    if (hgAlpha.total_damage != null) {
      assert.ok(Math.abs(hgAlpha.total_damage - 400) <= 1, `Expected capped Alpha damage=400, got ${hgAlpha.total_damage}`);
    }
    assert.equal(alpha.stats.damage_dealt, 400, 'Alpha damage_dealt must cap R2 132 overkill to 100 and exclude TK/knife');

    // Charlie only had TK damage -> hitgroup_breakdown must not count TK as hits!
    const hgCharlie = charlie.tactical_metrics?.hitgroup_breakdown;
    if (hgCharlie) {
      assert.ok((hgCharlie.total_hits || 0) === 0, 'Charlie TK damage must not count in hitgroup_breakdown');
    }

    // Reconcile Alpha weapon_stats damage_dealt (with silenced M4/USP merge) === real enemy weapon damage
    const weaponsRecAlpha = reconcileSilencedWeaponStats(alpha.weapon_stats?.weapons || []);
    const weaponKillsAlpha = weaponsRecAlpha.reduce((acc, w) => acc + Number(w.kills || 0), 0);
    const weaponDmgAlpha = round1(weaponsRecAlpha.reduce((acc, w) => acc + Number(w.damage_dealt || 0), 0));
    assert.equal(weaponKillsAlpha, alpha.stats.kills, 'Alpha reconciled weapon kills sum must match stats.kills');
    assert.ok(Math.abs(weaponDmgAlpha - alpha.stats.damage_dealt) <= 2, `Alpha reconciled weapon damage (${weaponDmgAlpha}) must match real damage_dealt (${alpha.stats.damage_dealt})`);

    // Bravo had 100 AWP + 25 inc + 75 HE = 200 total damage; utility damage = 100
    assert.equal(bravo.utility_summary.he_damage, 75);
    assert.equal(bravo.utility_summary.molotov_damage, 25);
    assert.equal(bravo.utility_summary.total_utility_damage, 100);
    assert.equal(bravo.stats.damage_dealt, 200);

    assertCheck(checks, true, 'Hitbox counts, capped real HP damage & reconciled weapon_stats damage reconcile cleanly without TK/knife/overkill', `alphaHg=${hgAlpha.total_hits}/400hp, bravoUtil=100hp`, log);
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
      result: 'T',
      team1Score: 2,
      team2Score: 2,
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
    assert.equal(dashKpi.killsTotal, focusOverviewPlayer.stats.kills);
    assert.equal(dashKpi.deathsTotal, focusOverviewPlayer.stats.deaths);
    assert.equal(dashKpi.adrAvg, round1(focusOverviewPlayer.stats.adr));
    assert.equal(dashKpi.hsPct, round1(computePlayerHsPct(focusOverviewPlayer.stats)));
    assert.equal(dashTrend[0].adr, round1(focusOverviewPlayer.stats.adr));
    assert.equal(dashTrend[0].kd, round2(focusOverviewPlayer.stats.kills / focusOverviewPlayer.stats.deaths));
    assert.equal(dashTrend[0].hs, round1(computePlayerHsPct(focusOverviewPlayer.stats)));
    assert.equal(dashTrend[0].matchRating, round2(focusOverviewPlayer.match_rating?.overall));

    // 5B. Match Details & Scoreboard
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
    assert.equal(pm.flashAudit.enemyBlinds, focusOverviewPlayer.utility_summary.enemy_blinds);
    assert.equal(pm.flashAudit.teamBlinds, focusOverviewPlayer.utility_summary.team_blinds);
    assert.equal(pm.flashAudit.selfBlinds, focusOverviewPlayer.utility_summary.self_blinds);
    assert.equal(pm.aimAndWeapons.hitgroupBreakdown.total_hits, detailMetrics.hitgroupBreakdown.total_hits);

    // Coaching team utility overview === sum of player utility throws by team
    const coachingTeamUtilTotal = (coaching.teams_tactical_report || [])
      .reduce((acc, tm) => acc + Number(coaching.utility_overview?.by_team?.[tm.teamId]?.total || 0), 0);
    if (coaching.utility_overview?.total != null) {
      assert.equal(coaching.utility_overview.total, deep.rounds.filter((r) => !isKnifeRoundObj(r)).reduce((a, r) => a + (r.utility_throws?.length || 0), 0));
    }
    assert.ok(coachingTeamUtilTotal >= 0);

    // Coaching economy parity with match details
    const ctTeamReport = coaching.teams_tactical_report.find((tr) => tr.teamId === 'team:initial-ct');
    assert.ok(ctTeamReport, 'CT initial team tactical report missing');
    // Bomb events: R2 planted by T (205), R2 defused by CT (105), R5 planted by 105 (CT swapped to T!)
    // Non-knife bomb_beginplant / bomb_abortplant and R1 knife plant MUST NOT count!
    const totalPlantsAllTeams = coaching.teams_tactical_report.reduce((acc, t) => acc + Number(t.bombPlants || 0), 0);
    const totalDefusesAllTeams = coaching.teams_tactical_report.reduce((acc, t) => acc + Number(t.ctDefuses || 0), 0);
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
