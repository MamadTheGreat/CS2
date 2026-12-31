#!/usr/bin/env node
/**
 * MatchMind CS2 v7.0 — Actions 5.3.1 & 5.3.2 Live Verdict Calibration Suite
 *
 * Verifies real parsed outputs of BOTH reference Prime demos against
 * `docs/AUDIT_NUKE_ANUBIS.md` and `docs/archive/V7_PHASE5_UI_AUDIT_AND_REGRESSION_SPEC.md` §4:
 *
 *   Part A — Anubis.prime.dem.bz2 (19R, 6–13 loss, Dr. Goebbels):
 *     1. area_callout === null rate < 5% across kills and utility throws
 *     2. expire_as_detonate bug (detonate_tick - throw_tick > 12s) === 0 (was 29/77)
 *     3. victim_active_weapon & trade_window_status populated on all combat kills
 *        (and is_legacy_demo === false / has_death_snapshots === true)
 *     4. No tactical_denial flood: AU24 & AU43 NOT high tactical_denial; AU32 direct_impact high;
 *        critical_moments obeys quotas and includes mistake + swing + good_play
 *     5. Focus player does NOT get false 0 mistakes; MAN_ADVANTAGE_THROWN (R3) and
 *        MULTI_DEATH_CLUSTER (R16) fire; high-only vs uncertain filter; legacy v5/v6
 *        minimal recomputation; 0 club leaks (RT-9/RT-10)
 *
 *   Part B — Nuke.prime.dem.bz2 (15R, 2–13 loss, Dr. Goebbels):
 *     1. area_callout === null rate < 5% AND 0 vertical upper/lower leaks (A Site <-> B Site + all deck callouts)
 *     2. expire_as_detonate bug === 0 (was 24/51, incl. long T Spawn -> Yard smokes)
 *     3. victim_active_weapon & trade_window_status populated on all combat kills (legacy=false)
 *     4. No tactical_denial flood: NC2 & NU42 are wasted_failed; NU28 is not high-conf;
 *        critical_moments has 0 tactical_denial flood and includes mistake + swing + good_play
 *     5. Focus player NOT limited to 4 early (<20s) mistakes; map-specific rule isolation
 *        (nuke_door_break ONLY in Nuke, coordinated_he_exec ONLY in Anubis); 0 club leaks
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluateMatchVerdicts } from '../verdict_engine.mjs';
import { filterVerdicts } from '../../public/js/pages/matches/matches-data.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const PIPELINE_PATH = path.join(ROOT_DIR, 'demo-extractor', 'node_pipeline.mjs');
const ANUBIS_BZ2_PATH = path.join(__dirname, 'fixtures', 'raw', 'Anubis.prime.dem.bz2');
const NUKE_BZ2_PATH = path.join(__dirname, 'fixtures', 'raw', 'Nuke.prime.dem.bz2');

const FOCUS_PLAYER_ID = 'steam:76561199878083403'; // Dr. Goebbels
const CLUB_LEAK_RE = /بهاره|فرتنگ|Bahareh|Fartang|CS2L-|کلاب دوستانه/i;

const NUKE_Z_THRESHOLD = -495;
const NUKE_UPPER_ONLY = new Set([
  'A Site', 'Hut', 'Squeaky', 'Heaven', 'Lobby', 'Radio', 'Trophy',
  'Yard', 'Outside', 'Garage', 'Mini', 'Main', 'Red', 'Silo', 'T Roof', 'Hell', 'CT Spawn', 'T Spawn',
]);
const NUKE_LOWER_ONLY = new Set([
  'B Site', 'Decon', 'Control Room', 'Dark', 'Secret', 'Tunnels', 'Toxic',
  'Single Door', 'Double Door', 'B Ramp', 'Back B',
]);

function runPipelineToTemp(bz2Path, label) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `mm_v7_cal_${label}_`));
  const demOut = path.join(tmpDir, `${label}.dem`);
  const outDir = path.join(tmpDir, 'out');
  fs.mkdirSync(outDir, { recursive: true });
  execFileSync(process.execPath, [PIPELINE_PATH, bz2Path, '--bz2', '--dem-out', demOut, '--out', outDir], {
    cwd: ROOT_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 32 * 1024 * 1024,
  });
  const files = fs.readdirSync(outDir);
  const overviewFile = files.find((f) => f.includes('overview') && f.endsWith('.json'));
  const deepFile = files.find((f) => f.includes('deep') && f.endsWith('.json'));
  assert.ok(overviewFile && deepFile, `Expected overview/deep JSON in ${outDir}`);
  const overview = JSON.parse(fs.readFileSync(path.join(outDir, overviewFile), 'utf8'));
  const deep = JSON.parse(fs.readFileSync(path.join(outDir, deepFile), 'utf8'));
  return { tmpDir, overview, deep };
}

function buildPlayerNameMap(overview) {
  return new Map((overview?.players || []).map((p) => [p.player_id, p.name || p.display_name || '']));
}

function collectRoundAuditMetrics(rounds, tickRate) {
  let killTotal = 0;
  let killNullAtt = 0;
  let killNullVic = 0;
  let utilTotal = 0;
  let utilNullStart = 0;
  let utilNullEnd = 0;
  let expireAsDetonateCount = 0;
  let combatKillsTotal = 0;
  let combatKillsWithWeapon = 0;
  let combatKillsWithTradeStatus = 0;
  let nukeDoorBreakTags = 0;
  let coordinatedHeTags = 0;

  for (const r of rounds) {
    for (const e of (r.events || [])) {
      if (e.type !== 'kill') continue;
      killTotal++;
      if (!e.area_callout) killNullAtt++;
      if (!e.target_area_callout) killNullVic++;
      const isCombatKill = e.data?.elimination_kind !== 'self_elimination'
        && e.data?.elimination_kind !== 'disconnect'
        && e.data?.credits_player_kill_stat !== false
        && String(e.weapon_id || '').toLowerCase() !== 'world'
        && e.actor_id !== e.target_ids?.[0];
      if (isCombatKill) {
        combatKillsTotal++;
        if (typeof e.data?.victim_active_weapon === 'string' && e.data.victim_active_weapon.trim() !== '') {
          combatKillsWithWeapon++;
        }
        if (typeof e.data?.trade_window_status === 'string' && e.data.trade_window_status.trim() !== '') {
          combatKillsWithTradeStatus++;
        }
      }
    }
    for (const ut of (r.utility_throws || [])) {
      utilTotal++;
      if (!ut.start_area_callout) utilNullStart++;
      if (!ut.end_area_callout) utilNullEnd++;
      if (ut.detonate_tick != null && ut.throw_tick != null && (ut.detonate_tick - ut.throw_tick) / tickRate > 12.0) {
        expireAsDetonateCount++;
      }
      if (Array.isArray(ut.reason_tags)) {
        if (ut.reason_tags.includes('nuke_door_break')) nukeDoorBreakTags++;
        if (ut.reason_tags.includes('coordinated_he_exec')) coordinatedHeTags++;
      }
    }
  }

  const combinedNullPct = ((killNullAtt + killNullVic + utilNullStart + utilNullEnd) / Math.max(1, (killTotal + utilTotal) * 2)) * 100;
  const killNullAttPct = (killNullAtt / Math.max(1, killTotal)) * 100;
  const killNullVicPct = (killNullVic / Math.max(1, killTotal)) * 100;
  const utilNullEndPct = (utilNullEnd / Math.max(1, utilTotal)) * 100;

  return {
    killTotal,
    killNullAttPct,
    killNullVicPct,
    utilTotal,
    utilNullEndPct,
    combinedNullPct,
    expireAsDetonateCount,
    combatKillsTotal,
    combatKillsWithWeapon,
    combatKillsWithTradeStatus,
    nukeDoorBreakTags,
    coordinatedHeTags,
  };
}

function stripV7SignalsForLegacySimulation(deep) {
  return {
    tick_rate: deep.tick_rate || 64,
    players: deep.players || [],
    rounds: (deep.rounds || []).map((r) => ({
      round_id: r.round_id,
      round_number: r.round_number,
      phase: r.phase,
      side_by_team: r.side_by_team,
      boundaries: r.boundaries,
      economy: r.economy,
      outcome: r.outcome,
      clutch_events: r.clutch_events || [],
      utility_throws: (r.utility_throws || []).map((ut) => ({
        throw_id: ut.throw_id,
        player_id: ut.player_id,
        utility_type: ut.utility_type,
        throw_tick: ut.throw_tick,
        detonate_tick: ut.detonate_tick,
        failed: ut.failed,
        effective: ut.effective,
        damage_dealt: ut.damage_dealt,
      })),
      events: (r.events || []).map((ev) => {
        if (ev.type !== 'kill') return ev;
        const cleanData = { ...(ev.data || {}) };
        delete cleanData.victim_active_weapon;
        delete cleanData.victim_active_weapon_category;
        delete cleanData.victim_utility_items;
        delete cleanData.victim_utility_count;
        delete cleanData.victim_utility_value;
        delete cleanData.victim_speed_2d;
        delete cleanData.trade_window_status;
        delete cleanData.support_teammate_ids;
        delete cleanData.teammate_nearest_m;
        return {
          ...ev,
          data: cleanData,
        };
      }),
    })),
  };
}

function assertNoClubLeaks(obj, label) {
  const serialized = JSON.stringify(obj);
  const match = serialized.match(CLUB_LEAK_RE);
  assert.equal(match, null, `Club leak detected in ${label}: ${match?.[0]}`);
}

export function runV7AnubisCalibrationSuite({ quiet = false } = {}) {
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    if (!quiet) console.log(`  [PASS] ${name}${detail ? ` (${detail})` : ''}`);
  };

  if (!fs.existsSync(ANUBIS_BZ2_PATH)) {
    if (!quiet) console.log(`  [SKIP] Raw fixture not found at ${ANUBIS_BZ2_PATH} (run \`npm run demos:fetch -- --only=Anubis\`)`);
    return { ok: true, skipped: true, passed: 0, checks };
  }

  let tmpDir = '';
  try {
    const parsed = runPipelineToTemp(ANUBIS_BZ2_PATH, 'anubis_prime');
    tmpDir = parsed.tmpDir;
    const { overview, deep } = parsed;
    const pName = buildPlayerNameMap(overview);
    const tickRate = deep.tick_rate || 64;
    const rounds = Array.isArray(deep.rounds) ? deep.rounds : [];

    // Baseline match identity
    assert.equal(rounds.length, 19, 'Expected 19 rounds in Anubis.prime.dem.bz2');
    const scores = (overview.teams || []).map((t) => t.score).sort((a, b) => a - b);
    assert.deepEqual(scores, [6, 13], `Expected 6-13 score, got ${scores.join('-')}`);
    assert.equal(deep.verdict_engine_version, '7.0.0');
    assert.equal(deep.verdicts?.is_legacy_demo, false, 'Fresh v7.0 Anubis parse must NOT be flagged legacy');
    assert.equal(deep.verdicts?.recommend_reupload, false, 'Fresh v7.0 Anubis parse must NOT recommend reupload');
    assert.equal(deep.verdicts?.summary?.data_availability?.has_death_snapshots, true);
    pass('Anubis baseline identity & v7.0 full-capability flags', '19R, 6-13, legacy=false');

    const m = collectRoundAuditMetrics(rounds, tickRate);
    assert.ok(m.combinedNullPct < 5.0, `Expected combined null callout < 5%, got ${m.combinedNullPct.toFixed(2)}%`);
    assert.ok(m.killNullAttPct < 5.0 && m.killNullVicPct < 5.0 && m.utilNullEndPct < 5.0, 'All Anubis per-field null rates must be < 5%');
    pass('Anubis Scenario 1: area_callout null rate < 5%', `combined=${m.combinedNullPct.toFixed(2)}%`);

    assert.equal(m.expireAsDetonateCount, 0, `Expected 0 Anubis expire_as_detonate anomalies (>12s), got ${m.expireAsDetonateCount}`);
    pass('Anubis Scenario 2: expire_as_detonate anomalies === 0', `0/${m.utilTotal} throws >12s`);

    assert.ok(m.combatKillsTotal > 100, `Expected >100 Anubis combat kills, got ${m.combatKillsTotal}`);
    assert.equal(m.combatKillsWithWeapon, m.combatKillsTotal, `Expected victim_active_weapon on all ${m.combatKillsTotal} Anubis combat kills`);
    assert.equal(m.combatKillsWithTradeStatus, m.combatKillsTotal, `Expected trade_window_status on all ${m.combatKillsTotal} Anubis combat kills`);
    assert.equal(m.nukeDoorBreakTags, 0, 'nuke_door_break must NEVER leak into de_anubis');
    pass('Anubis Scenario 3: Death snapshots & map-rule isolation', `${m.combatKillsWithWeapon}/${m.combatKillsTotal}, nukeDoor=0`);

    // Scenario 4: AU24, AU43, AU32, critical_moments quotas
    const r8 = rounds.find((r) => r.round_number === 8);
    const au24 = (r8?.utility_throws || []).find((u) => u.utility_type === 'smokegrenade' && pName.get(u.player_id) === 'General_Yuri');
    assert.ok(au24, 'Expected AU24 (R8 General_Yuri Canal smoke)');
    assert.notEqual(au24.utility_confidence, 'high', `AU24 must NOT be high-confidence tactical_denial`);
    assert.ok((au24.utility_score ?? 0) <= 60, `AU24 score should be <= 60 (got ${au24.utility_score})`);

    const r11 = rounds.find((r) => r.round_number === 11);
    const au43 = (r11?.utility_throws || []).find((u) => u.utility_type === 'smokegrenade' && pName.get(u.player_id) === 'Alpha');
    assert.ok(au43, 'Expected AU43 (R11 Alpha B Main smoke)');
    assert.notEqual(au43.utility_confidence, 'high', `AU43 must NOT be high-confidence tactical_denial`);
    assert.ok(Array.isArray(au43.reason_tags) && au43.reason_tags.includes('pushed_through_smoke'));

    const r9 = rounds.find((r) => r.round_number === 9);
    const au32 = (r9?.utility_throws || []).find((u) => u.utility_type === 'hegrenade' && pName.get(u.player_id) === 'A"hmed');
    assert.ok(au32, 'Expected AU32 (R9 A"hmed Bridge HE)');
    assert.equal(au32.utility_impact_tier, 'direct_impact');
    assert.equal(au32.utility_confidence, 'high');
    assert.equal(au32.good_play_reason, 'he_heavy_damage');

    const cms = Array.isArray(deep.critical_moments) ? deep.critical_moments : [];
    assert.ok(cms.length >= 6 && cms.length <= 18, `Expected 6..18 Anubis critical_moments, got ${cms.length}`);
    const cmByKind = {};
    const cmByRound = {};
    for (const cm of cms) {
      cmByKind[cm.kind] = (cmByKind[cm.kind] || 0) + 1;
      cmByRound[cm.round_number] = (cmByRound[cm.round_number] || 0) + 1;
    }
    assert.ok((cmByKind.tactical_denial || 0) <= 3, `Expected Anubis tactical_denial <= 3`);
    assert.ok((cmByKind.mistake || 0) >= 1 && (cmByKind.swing || 0) >= 1 && (cmByKind.good_play || 0) >= 1);
    assert.ok(Math.max(...Object.values(cmByRound)) <= 3);
    pass('Anubis Scenario 4: Model C v2 calibration & critical_moments quotas', `AU24=${au24.utility_confidence}/${au24.utility_score}, AU43=${au43.utility_confidence}/${au43.utility_score}, cm=${cms.length}`);

    // Scenario 5: Verdicts, R3/R16, filterVerdicts, legacy fallback, zero club leaks
    const allVerdicts = Array.isArray(deep.verdicts?.verdicts) ? deep.verdicts.verdicts : [];
    const focusMistakes = allVerdicts.filter((v) => v.polarity === 'mistake' && v.player_id === FOCUS_PLAYER_ID);
    assert.ok(focusMistakes.length >= 4, `Expected >=4 real mistakes for Dr. Goebbels in Anubis loss, got ${focusMistakes.length}`);

    const matR3 = allVerdicts.find((v) => v.code === 'MAN_ADVANTAGE_THROWN' && v.round_number === 3);
    assert.ok(matR3 && matR3.scope === 'team' && matR3.confidence === 'high' && matR3.team_id === 'team:initial-ct');

    const mdcR16 = allVerdicts.find((v) => v.code === 'MULTI_DEATH_CLUSTER' && v.round_number === 16);
    assert.ok(mdcR16 && mdcR16.scope === 'team' && mdcR16.confidence === 'high' && mdcR16.team_id === 'team:initial-ct');
    assert.ok((mdcR16.evidence?.victim_count || 0) >= 4);

    const highOnly = filterVerdicts(allVerdicts, { includeUncertain: false, hasExplicitConfidence: true });
    const withUncertain = filterVerdicts(allVerdicts, { includeUncertain: true, hasExplicitConfidence: true });
    assert.ok(highOnly.length > 0 && highOnly.every((v) => v.confidence === 'high'));
    assert.ok(withUncertain.length > highOnly.length);

    const legacyOverview = {
      players: overview.players || [],
      teams: overview.teams || [],
      rounds: (overview.rounds || []).map((r) => ({
        round_number: r.round_number,
        winner_team_id: r.winner_team_id,
        winner_side: r.winner_side,
        round_outcome_reason: r.round_outcome_reason,
        economy_tag_by_team: r.economy_tag_by_team,
      })),
    };
    const legacyRes = evaluateMatchVerdicts(stripV7SignalsForLegacySimulation(deep), legacyOverview);
    assert.equal(legacyRes.is_legacy_demo, true);
    assert.equal(legacyRes.recommend_reupload, true);
    assert.ok(legacyRes.verdicts.some((v) => v.code === 'MAN_ADVANTAGE_THROWN' && v.round_number === 3));
    assert.ok(legacyRes.verdicts.some((v) => v.code === 'MULTI_DEATH_CLUSTER' && v.round_number === 16));

    assertNoClubLeaks(deep.verdicts, 'Anubis deep.verdicts');
    assertNoClubLeaks(deep.critical_moments, 'Anubis deep.critical_moments');
    assertNoClubLeaks(overview.summary?.verdicts_summary || {}, 'Anubis overview.verdicts_summary');
    pass('Anubis Scenario 5: Verdicts, R3/R16, filters, legacy fallback & zero club leaks', `focusMistakes=${focusMistakes.length}, highOnly=${highOnly.length}/${withUncertain.length}`);

    return { ok: true, skipped: false, passed: checks.length, checks };
  } finally {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
}

export function runV7NukeCalibrationSuite({ quiet = false } = {}) {
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    if (!quiet) console.log(`  [PASS] ${name}${detail ? ` (${detail})` : ''}`);
  };

  if (!fs.existsSync(NUKE_BZ2_PATH)) {
    if (!quiet) console.log(`  [SKIP] Raw fixture not found at ${NUKE_BZ2_PATH} (run \`npm run demos:fetch -- --only=Nuke\`)`);
    return { ok: true, skipped: true, passed: 0, checks };
  }

  let tmpDir = '';
  try {
    const parsed = runPipelineToTemp(NUKE_BZ2_PATH, 'nuke_prime');
    tmpDir = parsed.tmpDir;
    const { overview, deep } = parsed;
    const pName = buildPlayerNameMap(overview);
    const tickRate = deep.tick_rate || 64;
    const rounds = Array.isArray(deep.rounds) ? deep.rounds : [];

    // Baseline match identity
    assert.equal(rounds.length, 15, 'Expected 15 rounds in Nuke.prime.dem.bz2');
    const scores = (overview.teams || []).map((t) => t.score).sort((a, b) => a - b);
    assert.deepEqual(scores, [2, 13], `Expected 2-13 score, got ${scores.join('-')}`);
    assert.equal(deep.verdict_engine_version, '7.0.0');
    assert.equal(deep.verdicts?.is_legacy_demo, false, 'Fresh v7.0 Nuke parse must NOT be flagged legacy');
    assert.equal(deep.verdicts?.recommend_reupload, false, 'Fresh v7.0 Nuke parse must NOT recommend reupload');
    assert.equal(deep.verdicts?.summary?.data_availability?.has_death_snapshots, true);
    pass('Nuke baseline identity & v7.0 full-capability flags', '15R, 2-13, legacy=false');

    // Scenario 1: area_callout === null rate < 5% AND 0 vertical upper/lower leaks
    const m = collectRoundAuditMetrics(rounds, tickRate);
    assert.ok(m.combinedNullPct < 5.0, `Expected Nuke combined null callout < 5%, got ${m.combinedNullPct.toFixed(2)}%`);
    assert.ok(m.killNullAttPct < 5.0 && m.killNullVicPct < 5.0 && m.utilNullEndPct < 5.0, 'All Nuke per-field null rates must be < 5%');

    const deckLeaks = [];
    const checkDeckPoint = (rn, where, call, z) => {
      if (!call || typeof z !== 'number') return;
      if (z < NUKE_Z_THRESHOLD && NUKE_UPPER_ONLY.has(call)) deckLeaks.push({ rn, where, call, z, expected: 'lower' });
      if (z >= NUKE_Z_THRESHOLD && NUKE_LOWER_ONLY.has(call)) deckLeaks.push({ rn, where, call, z, expected: 'upper' });
    };
    for (const r of rounds) {
      for (const e of (r.events || [])) {
        if (e.type !== 'kill') continue;
        checkDeckPoint(r.round_number, 'kill_att', e.area_callout, e.position?.z);
        checkDeckPoint(r.round_number, 'kill_vic', e.target_area_callout, e.target_position?.z);
      }
      for (const ut of (r.utility_throws || [])) {
        checkDeckPoint(r.round_number, 'util_start', ut.start_area_callout, ut.start_position?.z);
        checkDeckPoint(r.round_number, 'util_end', ut.end_area_callout, ut.end_position?.z);
      }
    }
    assert.equal(deckLeaks.length, 0, `Expected 0 upper/lower vertical leaks in Nuke, got ${JSON.stringify(deckLeaks.slice(0, 5))}`);
    pass('Nuke Scenario 1: area_callout null rate < 5% & 0 upper/lower leaks', `combined=${m.combinedNullPct.toFixed(2)}%, deckLeaks=0`);

    // Scenario 2: expire_as_detonate === 0 (incl. long T Spawn -> Yard smokes)
    assert.equal(m.expireAsDetonateCount, 0, `Expected 0 Nuke expire_as_detonate anomalies (>12s), got ${m.expireAsDetonateCount}`);
    const r7 = rounds.find((r) => r.round_number === 7);
    const yardLongSmokes = (r7?.utility_throws || []).filter((u) => u.utility_type === 'smokegrenade' && u.start_area_callout === 'T Spawn' && u.end_area_callout === 'Yard');
    assert.ok(yardLongSmokes.length >= 1, 'Expected at least 1 T Spawn -> Yard smoke in R7');
    assert.ok(yardLongSmokes.every((u) => (u.detonate_tick - u.throw_tick) / tickRate <= 10.5), 'Long Yard smokes must detonate within <= 10.5s');
    pass('Nuke Scenario 2: expire_as_detonate === 0 (incl. T Spawn -> Yard)', `0/${m.utilTotal} throws >12s`);

    // Scenario 3: No tactical_denial flood (NC2, NU42, NU28, critical_moments quotas)
    const r3 = rounds.find((r) => r.round_number === 3);
    const nc2 = (r3?.utility_throws || []).find((u) => u.utility_type === 'smokegrenade' && pName.get(u.player_id) === 'Cpt.Benny14');
    assert.ok(nc2, 'Expected NC2 (R3 Cpt.Benny14 Decon smoke)');
    assert.equal(nc2.utility_impact_tier, 'wasted_failed', `NC2 must be wasted_failed (got ${nc2.utility_impact_tier})`);

    const r12 = rounds.find((r) => r.round_number === 12);
    const nu42 = (r12?.utility_throws || []).find((u) => u.utility_type === 'smokegrenade' && pName.get(u.player_id) === 'A"hmed');
    assert.ok(nu42, 'Expected NU42 (R12 A"hmed Mini smoke)');
    assert.equal(nu42.utility_impact_tier, 'wasted_failed', `NU42 must be wasted_failed (got ${nu42.utility_impact_tier})`);

    const r8 = rounds.find((r) => r.round_number === 8);
    const nu28 = (r8?.utility_throws || [])
      .filter((u) => u.utility_type === 'smokegrenade' && pName.get(u.player_id) === 'Dr. Goebbels' && u.end_area_callout === 'Yard')
      .find((u) => !u.evidence?.enemy_halted && !u.evidence?.enemy_retreated && !u.evidence?.enemy_rerouted);
    assert.ok(nu28, 'Expected NU28 (R8 Dr. Goebbels no-reaction Yard chain smoke)');
    assert.notEqual(nu28.utility_confidence, 'high', `NU28 (no reaction, far at detonate) must NOT be high confidence (got ${nu28.utility_confidence})`);

    const cms = Array.isArray(deep.critical_moments) ? deep.critical_moments : [];
    assert.ok(cms.length >= 6 && cms.length <= 18, `Expected 6..18 Nuke critical_moments, got ${cms.length}`);
    const cmByKind = {};
    const cmByRound = {};
    for (const cm of cms) {
      cmByKind[cm.kind] = (cmByKind[cm.kind] || 0) + 1;
      cmByRound[cm.round_number] = (cmByRound[cm.round_number] || 0) + 1;
    }
    assert.ok((cmByKind.tactical_denial || 0) <= 3, `Expected Nuke tactical_denial <= 3, got ${cmByKind.tactical_denial}`);
    assert.ok((cmByKind.mistake || 0) >= 1 && (cmByKind.swing || 0) >= 1 && (cmByKind.good_play || 0) >= 1);
    assert.ok(Math.max(...Object.values(cmByRound)) <= 3);
    pass('Nuke Scenario 3: No tactical_denial flood & critical_moments diversity', `NC2=${nc2.utility_impact_tier}, NU42=${nu42.utility_impact_tier}, NU28=${nu28.utility_confidence}, td=${cmByKind.tactical_denial || 0}, cm=${cms.length}`);

    // Scenario 4: Focus player verdicts (>4 non-early), death snapshots, map-rule isolation, zero club leaks
    assert.equal(m.combatKillsWithWeapon, m.combatKillsTotal, `Expected victim_active_weapon on all ${m.combatKillsTotal} Nuke combat kills`);
    assert.equal(m.combatKillsWithTradeStatus, m.combatKillsTotal, `Expected trade_window_status on all ${m.combatKillsTotal} Nuke combat kills`);
    assert.ok(m.nukeDoorBreakTags >= 1, `Expected nuke_door_break tag to fire on de_nuke Squeaky HEs, got ${m.nukeDoorBreakTags}`);
    assert.equal(m.coordinatedHeTags, 0, 'coordinated_he_exec (Anubis-only) must NEVER leak into de_nuke');

    // Cross-verify tactics JSON map_key isolation directly
    const nukeTactics = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'demo-extractor/data/map_tactics/de_nuke.json'), 'utf8'));
    const anubisTactics = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'demo-extractor/data/map_tactics/de_anubis.json'), 'utf8'));
    assert.ok((nukeTactics.map_specific_rules || []).every((r) => r.map_key === 'de_nuke'));
    assert.ok((anubisTactics.map_specific_rules || []).every((r) => r.map_key === 'de_anubis'));

    const allVerdicts = Array.isArray(deep.verdicts?.verdicts) ? deep.verdicts.verdicts : [];
    const focusMistakes = allVerdicts.filter((v) => v.polarity === 'mistake' && v.player_id === FOCUS_PLAYER_ID);
    const nonEarlyFocusMistakes = focusMistakes.filter((v) => v.code !== 'UNTRADED_EARLY_DEATH');
    assert.ok(focusMistakes.length > 4, `Expected >4 mistakes for Dr. Goebbels in 2-13 Nuke loss, got ${focusMistakes.length}`);
    assert.ok(nonEarlyFocusMistakes.length >= 3, `Focus mistakes must not be limited to <20s early deaths (nonEarly=${nonEarlyFocusMistakes.length})`);

    assertNoClubLeaks(deep.verdicts, 'Nuke deep.verdicts');
    assertNoClubLeaks(deep.critical_moments, 'Nuke deep.critical_moments');
    assertNoClubLeaks(overview.summary?.verdicts_summary || {}, 'Nuke overview.verdicts_summary');
    pass('Nuke Scenario 4: Focus verdicts, map-rule isolation & zero club leaks', `focusMistakes=${focusMistakes.length} (nonEarly=${nonEarlyFocusMistakes.length}), nukeDoor=${m.nukeDoorBreakTags}, coordHe=0`);

    return { ok: true, skipped: false, passed: checks.length, checks };
  } finally {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
}

export function runV7VerdictCalibrationSuite({ quiet = false } = {}) {
  const anubis = runV7AnubisCalibrationSuite({ quiet });
  const nuke = runV7NukeCalibrationSuite({ quiet });
  return {
    ok: anubis.ok && nuke.ok,
    skipped: anubis.skipped && nuke.skipped,
    anubis,
    nuke,
    passed: (anubis.passed || 0) + (nuke.passed || 0),
    total: (anubis.checks?.length || 0) + (nuke.checks?.length || 0),
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  console.log('\nMatchMind CS2 v7.0 — Live Verdict Calibration Suite (Anubis + Nuke, Actions 5.3.1 & 5.3.2)');
  const res = runV7VerdictCalibrationSuite();
  if (res.skipped) {
    console.log('\nV7_VERDICT_CALIBRATION_SKIPPED (raw Anubis/Nuke fixtures missing).');
  } else {
    console.log(`\nV7_VERDICT_CALIBRATION_TEST_OK: ${res.passed}/${res.total} passed (Anubis=${res.anubis.passed}${res.anubis.skipped ? ' [SKIP]' : ''}, Nuke=${res.nuke.passed}${res.nuke.skipped ? ' [SKIP]' : ''}).`);
  }
}
