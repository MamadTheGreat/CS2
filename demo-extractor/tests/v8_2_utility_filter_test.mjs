#!/usr/bin/env node
/**
 * MatchMind CS2 — v8.2 Action 8.2.4 Utility Filter Tests
 *
 * Exercises all three real client modules against the Nuke R6 (tick 43196) scenario:
 *   1. public/js/pages/matches/matches-data.js  (collectSceneActiveUtility, buildMistakeSceneSnapshot)
 *   2. public/js/components/strat-board-state.js (buildStratSceneFromReplayMoment)
 *   3. public/radar-map.js                       (CS2RadarMap.buildCompactLiveSceneSnapshot)
 *
 * Verifies:
 *   - Expired smoke r6:u1 (end_tick on matched smoke event, ~7.2s before death) is excluded
 *   - Far-away Yard smoke (> 28m from Trophy/Squeaky) is excluded
 *   - Lower-deck smoke (same XY, level: 'lower') is excluded on multi-level de_nuke
 *   - Stale flash r6:u5 (~26.6s prior) and stale HE r6:u2 (~29.4s prior) are excluded
 *   - Molotov without end_tick expires after 7s (NOT 18s)
 *   - In-flight smoke (throw_tick <= tick < detonate_tick) is not stamped as active cloud
 *   - Genuinely active nearby upper-deck smoke IS kept
 *   - Missing anchorTick returns empty activeUtility (no whole-round dump)
 *   - No blind `activeWinTicks = 64 * 18` or `activeWindowTicks = Math.round(tickRate * 18)` remains
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import {
  collectSceneActiveUtility,
  buildMistakeSceneSnapshot,
} from '../../public/js/pages/matches/matches-data.js';
import { buildStratSceneFromReplayMoment } from '../../public/js/components/strat-board-state.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..', '..');

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`  [PASS] ${name}`);
}

console.log('=== v8.2 Action 8.2.4 Client Utility Filter Tests ===');

const TICK = 43196;
const VICTIM_ID = 'steam:76561199571071007';
const KILLER_ID = 'steam:76561199026709796';

function makeNukeR6Round() {
  return {
    round_number: 6,
    side_by_team: { team_t: 'T', team_ct: 'CT' },
    utility_throws: [
      // 1. Expired smoke r6:u1 (end_tick only on matched smoke event, ~7.2s before death)
      {
        throw_id: 'r6:u1',
        utility_type: 'smokegrenade',
        throw_tick: TICK - 64 * 26,
        detonate_tick: TICK - 64 * 25,
        end_radar_position: { radar_x: 490, radar_y: 520, level: 'upper' },
      },
      // 2. Far-away Yard smoke (> 28m away: on Nuke scale=7.0, 28m ~= 157.5px)
      {
        throw_id: 'r6:u_yard_smoke',
        utility_type: 'smokegrenade',
        throw_tick: TICK - 64 * 5,
        detonate_tick: TICK - 64 * 4,
        end_radar_position: { radar_x: 780, radar_y: 780, level: 'upper' },
      },
      // 3. Lower-deck smoke directly below Trophy (different deck level)
      {
        throw_id: 'r6:u_lower_smoke',
        utility_type: 'smokegrenade',
        throw_tick: TICK - 64 * 4,
        detonate_tick: TICK - 64 * 3,
        end_radar_position: { radar_x: 480, radar_y: 510, level: 'lower' },
      },
      // 4. Stale flash r6:u5 (~26.6s prior)
      {
        throw_id: 'r6:u5',
        utility_type: 'flashbang',
        throw_tick: TICK - Math.round(64 * 27.5),
        detonate_tick: TICK - Math.round(64 * 26.6),
        end_radar_position: { radar_x: 475, radar_y: 512, level: 'upper' },
      },
      // 5. Stale HE r6:u2 (~29.4s prior)
      {
        throw_id: 'r6:u2',
        utility_type: 'hegrenade',
        throw_tick: TICK - Math.round(64 * 30.2),
        detonate_tick: TICK - Math.round(64 * 29.4),
        end_radar_position: { radar_x: 482, radar_y: 518, level: 'upper' },
      },
      // 6. Expired molotov (10s old, no end_tick — CS2 molotov burns 7s, NOT 18s)
      {
        throw_id: 'r6:u_old_molly',
        utility_type: 'molotov',
        throw_tick: TICK - 64 * 11,
        detonate_tick: TICK - 64 * 10,
        end_radar_position: { radar_x: 492, radar_y: 515, level: 'upper' },
      },
      // 7. In-flight smoke (thrown before death, detonates AFTER death)
      {
        throw_id: 'r6:u_inflight_smoke',
        utility_type: 'smokegrenade',
        throw_tick: TICK - 40,
        detonate_tick: TICK + 80,
        start_radar_position: { radar_x: 460, radar_y: 495, level: 'upper' },
        end_radar_position: { radar_x: 505, radar_y: 530, level: 'upper' },
      },
      // 8. Genuinely ACTIVE nearby upper-deck smoke (MUST be kept!)
      {
        throw_id: 'r6:u_real_active',
        utility_type: 'smokegrenade',
        throw_tick: TICK - 64 * 6,
        detonate_tick: TICK - 64 * 5,
        end_tick: TICK + 64 * 12,
        end_radar_position: { radar_x: 500, radar_y: 535, level: 'upper' },
      },
    ],
    events: [
      // Matched smoke event carrying real end_tick for r6:u1 (expired ~7.2s before death)
      {
        event_id: 'r6:s_expired',
        type: 'smoke',
        tick: TICK - 64 * 25,
        data: { end_tick: TICK - Math.round(64 * 7.2) },
        radar_position: { radar_x: 490, radar_y: 520, level: 'upper' },
      },
      // Standalone expired fire event (no end_tick, started 9s ago -> > 7s default)
      {
        event_id: 'r6:f_expired',
        type: 'fire',
        tick: TICK - 64 * 9,
        radar_position: { radar_x: 488, radar_y: 508, level: 'upper' },
      },
      // Kill event r6:e77
      {
        event_id: 'r6:e77',
        type: 'kill',
        tick: TICK,
        actor_id: KILLER_ID,
        target_ids: [VICTIM_ID],
        radar_position: { radar_x: 526.3, radar_y: 560.7, level: 'upper' },
        target_radar_position: { radar_x: 471.8, radar_y: 504.7, level: 'upper' },
      },
    ],
    snapshots_by_player: [
      { player_id: VICTIM_ID, side: 'T', rows: [[TICK - 8, 471.8, 504.7, 'upper', 100, -42]] },
      { player_id: KILLER_ID, side: 'CT', rows: [[TICK - 8, 526.3, 560.7, 'upper', 100, 138]] },
    ],
  };
}

function makeNukeR6Deep() {
  return {
    match: { map: 'de_nuke', tickrate: 64 },
    player_index: [
      { player_id: VICTIM_ID, name: 'Cpt.Benny14', team_id: 'team_t', starting_side: 'T' },
      { player_id: KILLER_ID, name: 'shurdaslakt', team_id: 'team_ct', starting_side: 'CT' },
    ],
    rounds: [makeNukeR6Round()],
  };
}

const involvedPlayers = [
  { radarX: 471.8, radarY: 504.7, level: 'upper' },
  { radarX: 526.3, radarY: 560.7, level: 'upper' },
];

check('matches-data.js collectSceneActiveUtility filters expired, far, lower-deck, stale transient, molotov > 7s & in-flight', () => {
  const active = collectSceneActiveUtility({
    rawRound: makeNukeR6Round(),
    anchorTick: TICK,
    tickrate: 64,
    mapKey: 'de_nuke',
    isMultiLevel: true,
    involvedPlayers,
    sceneLevel: 'upper',
  });
  assert.equal(active.length, 1, `Expected only r6:u_real_active, got: ${JSON.stringify(active)}`);
  assert.equal(active[0].throwId, 'r6:u_real_active');
  assert.equal(active[0].kind, 'smoke');
  assert.equal(active[0].level, 'upper');
});

check('matches-data.js collectSceneActiveUtility returns [] when anchorTick is null', () => {
  const active = collectSceneActiveUtility({
    rawRound: makeNukeR6Round(),
    anchorTick: null,
    tickrate: 64,
    mapKey: 'de_nuke',
    isMultiLevel: true,
    involvedPlayers,
  });
  assert.deepEqual(active, []);
});

check('matches-data.js buildMistakeSceneSnapshot keeps only active nearby smoke', () => {
  const snap = buildMistakeSceneSnapshot(
    {
      code: 'MISSED_TRADE_OPPORTUNITY',
      round_number: 6,
      tick: TICK,
      event_ids: ['r6:e77'],
      player_id: VICTIM_ID,
      side: 'T',
      area_callout: 'Trophy',
    },
    makeNukeR6Deep(),
    null,
    { player_id: VICTIM_ID },
    { mapName: 'de_nuke' }
  );
  assert.ok(snap);
  assert.equal(snap.activeUtility.length, 1, `Unexpected activeUtility: ${JSON.stringify(snap.activeUtility)}`);
  assert.equal(snap.activeUtility[0].throwId, 'r6:u_real_active');
});

check('strat-board-state.js buildStratSceneFromReplayMoment drops expired/far/lower/stale utility', () => {
  const doc = buildStratSceneFromReplayMoment(
    makeNukeR6Deep(),
    {
      mapSlug: 'nuke',
      roundNumber: 6,
      tick: TICK,
      players: [
        { playerId: VICTIM_ID, displayName: 'Cpt.Benny14', side: 'T', alive: true, radarX: 471.8, radarY: 504.7, level: 'upper', yaw: -42 },
        { playerId: KILLER_ID, displayName: 'shurdaslakt', side: 'CT', alive: true, radarX: 526.3, radarY: 560.7, level: 'upper', yaw: 138 },
      ],
      // Stale far smoke injected from a legacy snapshot must ALSO be filtered out
      activeUtility: [
        { throwId: 'legacy_far', subtype: 'smokegrenade', state: 'active_smoke', radarPos: { radar_x: 820, radar_y: 820, level: 'upper' }, level: 'upper' },
      ],
    },
    VICTIM_ID,
    { mapName: 'de_nuke', locale: 'fa' }
  );
  assert.ok(doc);
  const actUtils = doc.layers.actual.filter((el) => el.kind === 'smoke' || el.kind === 'molotov' || el.kind === 'flash' || el.kind === 'he');
  assert.equal(actUtils.length, 1, `Expected only r6:u_real_active on actual layer, got: ${JSON.stringify(actUtils)}`);
  assert.ok(String(actUtils[0].id).includes('r6:u_real_active'), `Expected id to reference r6:u_real_active, got ${actUtils[0].id}`);
});

function loadRadarMapApi() {
  const src = fs.readFileSync(path.join(ROOT, 'public/radar-map.js'), 'utf8');
  const win = {
    location: { search: '', pathname: '/matches', href: 'https://example.test/matches' },
    document: { createElement: () => ({ getContext: () => null, style: {}, setAttribute() {} }), getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { language: 'en' },
    devicePixelRatio: 1,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
  };
  win.window = win;
  const ctx = vm.createContext({
    window: win,
    document: win.document,
    localStorage: win.localStorage,
    navigator: win.navigator,
    console,
    Math,
    Date,
    Set,
    Map,
    Array,
    Object,
    Number,
    String,
    Boolean,
    JSON,
    URLSearchParams,
    Uint8Array,
    Float32Array,
    Int16Array,
    DataView,
    ArrayBuffer,
    TextDecoder,
    TextEncoder,
    setTimeout,
    clearTimeout,
  });
  vm.runInContext(src, ctx, { filename: 'public/radar-map.js' });
  return win.CS2RadarMap;
}

check('radar-map.js buildCompactLiveSceneSnapshot drops expired/far/lower/stale utility', () => {
  const api = loadRadarMapApi();
  assert.ok(api && typeof api.buildCompactLiveSceneSnapshot === 'function');
  const snap = api.buildCompactLiveSceneSnapshot({
    mapKey: 'de_nuke',
    roundNumber: 6,
    tick: TICK,
    focusPlayerId: VICTIM_ID,
    level: 'upper',
    rawRound: makeNukeR6Round(),
    frameOrMoment: {
      players: [
        { playerId: VICTIM_ID, side: 'T', alive: true, radarX: 471.8, radarY: 504.7, level: 'upper', yaw: -42 },
        { playerId: KILLER_ID, side: 'CT', alive: true, radarX: 526.3, radarY: 560.7, level: 'upper', yaw: 138 },
      ],
      activeUtility: [
        // Far smoke from frame cache must also be rejected
        { subtype: 'smokegrenade', state: 'active_smoke', radarPos: { radar_x: 820, radar_y: 820, level: 'upper' }, level: 'upper' },
      ],
    },
  });
  assert.ok(snap);
  assert.equal(snap.activeUtility.length, 1, `Expected only active smoke at (500,535), got: ${JSON.stringify(snap.activeUtility)}`);
  assert.equal(snap.activeUtility[0].kind, 'smoke');
  assert.equal(Math.round(snap.activeUtility[0].radarX), 500);
  assert.equal(Math.round(snap.activeUtility[0].radarY), 535);
});

check('blind 18s utility constants are removed from all three client files', () => {
  for (const rel of [
    'public/js/pages/matches/matches-data.js',
    'public/js/components/strat-board-state.js',
    'public/radar-map.js',
  ]) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(!src.includes('activeWinTicks = 64 * 18'), `${rel} still contains blind activeWinTicks = 64 * 18`);
    assert.ok(!src.includes('activeWindowTicks = Math.round(tickRate * 18)'), `${rel} still contains blind activeWindowTicks = Math.round(tickRate * 18)`);
  }
});

console.log('===========================================================');
console.log(`Summary: ${passed} passed, 0 failed.`);
console.log('RESULT: PASSED');
