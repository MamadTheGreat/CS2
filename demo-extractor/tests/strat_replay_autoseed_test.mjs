#!/usr/bin/env node
/**
 * MatchMind CS2 — v6.0 Phase 5 Action 5.3.1 Replay Moment -> Strat Board Auto-Seeding Test
 *
 * Verifies:
 *   1. Exact 9-map radar metadata parity between STRAT_MAP_RADAR_META and public/radar-map.js
 *   2. worldToStratRadarPoint (upper/lower decks + out-of-bounds) & worldYawToStratAngleDeg
 *   3. Multi-level de_nuke sampleFrame() -> valid strat.schema.v2 (tokens, bomb, smoke/molotov,
 *      in-flight utility_vector, focus sightline cone, deck isolation, dead-player filter)
 *   4. Single-level de_anubis normalization (no lower deck) + bare critical_moments fallback
 *      + includeAllPlayersSightlines option
 *   5. Security, null-safety, XSS stripping, solo/club isolation & barrel re-exports
 *   6. sw.js CACHE_NAME >= v168
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import {
  STRAT_MAP_RADAR_META,
  buildStratSceneFromReplayMoment,
  worldToStratRadarPoint,
  worldYawToStratAngleDeg,
} from '../../public/js/components/strat-board-state.js';
import * as StratBoard from '../../public/js/components/strat-board.js';
import { STRAT_SCHEMA_V2_PATH, validateStratDocumentV2OrV1 } from './strat_schema_v2_test.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

function loadRadarMapMetaFromSource() {
  const src = fs.readFileSync(path.join(ROOT_DIR, 'public/radar-map.js'), 'utf8');
  const m = src.match(/const MAP_RADAR_META = Object\.freeze\((\{[\s\S]*?\n  \})\);/);
  assert.ok(m, 'Unable to extract MAP_RADAR_META from public/radar-map.js');
  return vm.runInNewContext(`(${m[1]})`, { Object });
}

export function runStratReplayAutoseedTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const schema = JSON.parse(fs.readFileSync(STRAT_SCHEMA_V2_PATH, 'utf8'));
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('\n=== MatchMind CS2 v6.0 — Replay Moment Auto-Seeding Test (5.3.1) ===');

  // 1. Exact 9-map radar metadata parity with public/radar-map.js
  const radarMeta = loadRadarMapMetaFromSource();
  assert.deepEqual(Object.keys(STRAT_MAP_RADAR_META).sort(), Object.keys(radarMeta).sort());
  for (const key of Object.keys(radarMeta)) {
    assert.deepStrictEqual({ ...STRAT_MAP_RADAR_META[key] }, { ...radarMeta[key] }, `Radar meta mismatch for ${key}`);
  }
  assert.equal(StratBoard.buildStratSceneFromReplayMoment, buildStratSceneFromReplayMoment);
  assert.equal(StratBoard.worldToStratRadarPoint, worldToStratRadarPoint);
  assert.equal(StratBoard.worldYawToStratAngleDeg, worldYawToStratAngleDeg);
  pass('Exact 9-map radar meta parity with radar-map.js & barrel re-exports verified');

  // 2. Coordinate conversion & yaw negation parity
  const nukeUpper = worldToStratRadarPoint('de_nuke', -500, -500, -300);
  const nukeLower = worldToStratRadarPoint('de_nuke', -500, -500, -650);
  assert.equal(nukeUpper?.level, 'upper');
  assert.equal(nukeLower?.level, 'lower');
  assert.equal(nukeUpper?.x, nukeLower?.x);
  assert.equal(nukeUpper?.y, nukeLower?.y);
  assert.equal(worldToStratRadarPoint('de_train', 0, 0, -100)?.level, 'lower');
  assert.equal(worldToStratRadarPoint('de_vertigo', -1000, 0, 11800)?.level, 'upper');
  assert.equal(worldToStratRadarPoint('de_vertigo', -1000, 0, 11500)?.level, 'lower');
  assert.equal(worldToStratRadarPoint('de_anubis', -1000, 500, -900)?.level, 'upper');
  assert.equal(worldToStratRadarPoint('de_mirage', 99999, 99999, 0), null, 'Out-of-bounds world point must return null');

  assert.equal(worldYawToStratAngleDeg(0), 0);
  assert.equal(worldYawToStratAngleDeg(90), -90, 'World +Y (North) maps to radar -90 deg (up)');
  assert.equal(worldYawToStratAngleDeg(-90), 90);
  assert.equal(worldYawToStratAngleDeg(180), 180);
  assert.equal(worldYawToStratAngleDeg(270), 90);
  assert.equal(worldYawToStratAngleDeg(null), null);
  pass('World->radar conversion, deck thresholds, bounds margin & yaw negation verified');

  // 3. Multi-level de_nuke replay moment (upper + lower players, planted bomb, smoke/molly, in-flight flash)
  const nukeDeep = {
    match: { match_id: 'match_nuke_01', map: 'de_nuke', tick_rate: 64 },
    players: [
      { player_id: 'steam:76561198000000001', display_name: 'FocusCT', side: 'CT' },
      { player_id: 'steam:76561198000000002', display_name: 'UpperCT', side: 'CT' },
      { player_id: 'steam:76561198000000003', display_name: 'DeadCT', side: 'CT' },
      { player_id: 'steam:76561198000000004', display_name: 'PlanterT', side: 'T' },
    ],
  };
  const nukeFrame = {
    roundNumber: 7,
    tick: 48200,
    elapsedSec: 54.2,
    bombState: {
      status: 'planted',
      bombsite: 'B',
      position: { x: 650, y: -950, z: -760 },
    },
    players: [
      // Focus CT on lower deck looking North (+90 world yaw -> -90 radar deg)
      {
        playerId: 'steam:76561198000000001',
        displayName: 'FocusCT',
        side: 'CT',
        alive: true,
        x: 500, y: -1150, z: -740,
        yaw: 90,
      },
      // Living teammate on upper deck
      {
        playerId: 'steam:76561198000000002',
        displayName: 'UpperCT',
        side: 'CT',
        alive: true,
        x: 600, y: -800, z: -380,
        yaw: 180,
      },
      // Dead teammate (must be excluded by default)
      {
        playerId: 'steam:76561198000000003',
        displayName: 'DeadCT',
        side: 'CT',
        alive: false,
        x: 400, y: -900, z: -400,
        yaw: 0,
      },
      // Living T on lower deck
      {
        playerId: 'steam:76561198000000004',
        displayName: 'PlanterT',
        side: 'T',
        alive: true,
        x: 690, y: -940, z: -755,
        yaw: -135,
        hasBomb: true,
      },
    ],
    activeUtility: [
      {
        throwId: 'sm_main',
        subtype: 'smokegrenade',
        state: 'active_smoke',
        radarPos: { radar_x: 580, radar_y: 540, level: 'upper' },
        level: 'upper',
      },
      {
        throwId: 'ml_ramp',
        subtype: 'molotov_inc',
        state: 'active_fire',
        position: { x: 640, y: -960, z: -750 },
      },
      {
        throwId: 'fl_retake',
        subtype: 'flashbang',
        state: 'in_flight',
        radarPos: { radar_x: 560, radar_y: 560, level: 'lower' },
        trail: [{ radar_x: 520, radar_y: 610, level: 'lower' }],
        level: 'lower',
      },
    ],
    utilityThrows: [
      {
        throw_id: 'fl_retake',
        thrower_side: 'CT',
        start_radar_position: { radar_x: 520, radar_y: 610, level: 'lower' },
        end_radar_position: { radar_x: 590, radar_y: 540, level: 'lower' },
      },
    ],
  };

  const nukeDoc = buildStratSceneFromReplayMoment(
    nukeDeep,
    nukeFrame,
    'steam:76561198000000001',
    { matchId: 'match_nuke_01', nowIso: '2026-12-29T10:00:00.000Z' }
  );
  assert.deepEqual(validateStratDocumentV2OrV1(nukeDoc, schema), [], 'Nuke auto-seeded v2 doc must pass schema');
  assert.equal(nukeDoc.slug, 'nuke');
  assert.equal(nukeDoc.map, 'de_nuke');
  assert.equal(nukeDoc.scope, 'solo');
  assert.equal(nukeDoc.author, undefined);
  assert.equal(nukeDoc.is_coach_draft, false);
  assert.equal(nukeDoc.level, 'lower', 'Default deck follows focus player on lower deck');

  const tokens = nukeDoc.layers.actual.filter((it) => it.kind === 'token');
  assert.equal(tokens.length, 3, 'Dead player excluded by default');
  const ct1 = tokens.find((t) => t.label === 'CT1');
  const ct2 = tokens.find((t) => t.label === 'CT2');
  const t1 = tokens.find((t) => t.label === 'T1');
  assert.equal(ct1?.player_label, 'FocusCT', 'Focus player prioritized as CT1');
  assert.equal(ct1?.level, 'lower');
  assert.equal(ct1?.yaw_deg, -90);
  assert.equal(ct2?.level, 'upper');
  assert.equal(t1?.is_bomb_carrier, true);

  const bomb = nukeDoc.layers.actual.find((it) => it.kind === 'bomb');
  assert.equal(bomb?.state, 'planted');
  assert.equal(bomb?.level, 'lower');

  const smoke = nukeDoc.layers.actual.find((it) => it.kind === 'smoke');
  const molly = nukeDoc.layers.actual.find((it) => it.kind === 'molotov');
  assert.equal(smoke?.level, 'upper');
  assert.equal(molly?.level, 'lower');

  assert.equal(nukeDoc.layers.utility.length, 1, 'In-flight grenade creates utility_vector');
  assert.equal(nukeDoc.layers.utility[0].grenade, 'flash');
  assert.equal(nukeDoc.layers.utility[0].level, 'lower');

  assert.equal(nukeDoc.layers.sightlines.length, 1, 'Focus player gets sightline cone');
  assert.equal(nukeDoc.layers.sightlines[0].angle_deg, -90);
  assert.equal(nukeDoc.layers.sightlines[0].level, 'lower');

  assert.equal(nukeDoc.source_context?.source_page, 'replay_2d');
  assert.equal(nukeDoc.source_context?.matchId, 'match_nuke_01');
  assert.equal(nukeDoc.source_context?.roundNumber, 7);
  assert.equal(nukeDoc.source_context?.tick, 48200);
  assert.equal(nukeDoc.source_context?.sec, 54.2);

  // includeDeadPlayers: true includes DeadCT
  const nukeWithDead = buildStratSceneFromReplayMoment(
    nukeDeep,
    nukeFrame,
    'steam:76561198000000001',
    { includeDeadPlayers: true, includeAllPlayersSightlines: true }
  );
  assert.equal(nukeWithDead.layers.actual.filter((it) => it.kind === 'token').length, 4);
  assert.equal(nukeWithDead.layers.sightlines.length, 4);
  pass('Multi-level de_nuke auto-seeding (decks, bomb, utility, sightlines, schema) verified');

  // 4. Single-level de_anubis + bare critical_moments fallback + carried bomb
  const anubisDeep = {
    match: { match_id: 'match_anubis_02', map: 'de_anubis', tick_rate: 64 },
    players: [{ player_id: 'steam:999', display_name: 'EntryT', side: 'T' }],
  };
  const anubisCm = {
    id: 'cm_r12_01',
    kind: 'opening_death',
    round_number: 12,
    tick: 19200,
    time_sec: 22.5,
    actor_id: 'steam:999',
    actor_side: 'T',
    level: 'lower', // bogus on single-level map -> must clamp to upper
    location: { x: -200, y: 1200, z: -200 },
    callout: 'Mid',
  };
  const anubisDoc = buildStratSceneFromReplayMoment(anubisDeep, anubisCm, null, { level: 'lower' });
  assert.deepEqual(validateStratDocumentV2OrV1(anubisDoc, schema), [], 'Anubis critical moment v2 doc must pass schema');
  assert.equal(anubisDoc.slug, 'anubis');
  assert.equal(anubisDoc.level, 'upper', 'Single-level map forces upper deck');
  assert.equal(anubisDoc.layers.actual[0]?.kind, 'token');
  assert.equal(anubisDoc.layers.actual[0]?.level, 'upper');
  assert.equal(anubisDoc.source_context?.criticalMomentId, 'cm_r12_01');
  assert.equal(anubisDoc.source_context?.callout, 'Mid');
  pass('Single-level de_anubis deck enforcement & critical_moments fallback verified');

  // 5. Security, null-safety, XSS stripping & solo/club isolation
  const emptyDoc = buildStratSceneFromReplayMoment(null, null, null);
  assert.deepEqual(validateStratDocumentV2OrV1(emptyDoc, schema), [], 'Null inputs produce valid minimal v2 doc');
  assert.equal(emptyDoc.layers.actual.length, 0);

  const soloNoLeak = buildStratSceneFromReplayMoment(
    { map: 'de_mirage' },
    {
      roundNumber: 3,
      tick: 5000,
      players: [{ playerId: 'p1', displayName: '<b>Bad</b>', side: 'CT', x: -1000, y: -1500, yaw: 45 }],
    },
    'p1',
    { scope: 'solo', title: '<script>x</script> Title', author: { playerId: 'club_admin', name: 'Leak' } }
  );
  assert.equal(soloNoLeak.author, undefined, 'solo scope must NEVER carry club author');
  assert.ok(!soloNoLeak.title.includes('<script>'));
  assert.ok(!soloNoLeak.layers.actual[0].player_label.includes('<b>'));
  assert.deepEqual(validateStratDocumentV2OrV1(soloNoLeak, schema), []);

  const clubDoc = buildStratSceneFromReplayMoment(
    { map: 'de_mirage' },
    { roundNumber: 4, tick: 8000, players: [{ playerId: 'p2', displayName: 'IGL', side: 'T', x: -800, y: -1200 }] },
    'p2',
    { scope: 'club', author: { playerId: 'p2', name: 'IGL' } }
  );
  assert.equal(clubDoc.scope, 'club');
  assert.equal(clubDoc.author?.name, 'IGL');
  assert.deepEqual(validateStratDocumentV2OrV1(clubDoc, schema), []);
  pass('Null-safety, XSS stripping & solo/club isolation verified');

  // 6. SW version >= v168
  const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  const swVer = Number(swSrc.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/)?.[1] || 0);
  assert.ok(swVer >= 168, `sw.js CACHE_NAME must be >= v168 (got v${swVer})`);
  pass('sw.js CACHE_NAME >= v168 verified', `sw=v${swVer}`);

  if (!quiet) {
    console.log('===========================================================');
    console.log(`Summary: ${checks.length} passed, 0 failed.`);
    console.log('RESULT: PASSED');
  }
  return { passed: checks.length, failed: 0, checks };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  try {
    runStratReplayAutoseedTests();
  } catch (err) {
    console.error('strat_replay_autoseed_test.mjs FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  }
}
