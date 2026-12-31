#!/usr/bin/env node
/**
 * MatchMind CS2 — v6.0 Phase 3 Action 3.2.1 Tactical Behavior Window Unit Tests
 *
 * Tests:
 *   1. Anti-rush Molotov halting 2 approaching Ts (0 dmg -> enemy_halted=true, push_delayed_sec>=4s)
 *   2. Choke Smoke forcing enemy retreat (enemy_retreated=true, pushed_through_smoke=false)
 *   3. Mid Smoke forcing lateral reroute + sightline occlusion (enemy_rerouted=true)
 *   4. Aggressive enemy pushing straight through smoke (pushed_through_smoke=true)
 *   5. Enemy entering Molotov radius (entered_fire=true, pushed_through_smoke=null)
 *   6. Multi-level Nuke vertical isolation (lower enemies ignored under upper smoke)
 *   7. Empty zone with full snapshot evidence (enemy_nearby_count=0)
 *   8. Strict null-safety (no snapshots, popped_midair, missing z on Nuke, windowSec clamping)
 *   9. Batch analyzeRoundUtilityWindows using deep.json snapshots_by_player format
 */

import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  analyzeDeathSupportContext,
  analyzeRotationAndRetakeTiming,
  analyzeRoundDeathContexts,
  analyzeRoundUtilityWindows,
  analyzeUtilityBehaviorWindow,
  normalizeUtilityFamily,
  occlusionWallsBlockSegment,
} from '../tactical_behavior.mjs';

const __filename = fileURLToPath(import.meta.url);
const TICK_RATE = 64;

function makeSnapshots(frames) {
  return frames.map(([tSec, players]) => ({
    tick: 1000 + Math.round(tSec * TICK_RATE),
    players: players.map((p) => ({ alive: true, ...p })),
  }));
}

export function runTacticalBehaviorTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('\n=== MatchMind CS2 v6.0 — Tactical Behavior Window Test (3.2.1) ===');

  // 1. Inferno Banana anti-rush Molotov (0 damage!) halts 2 approaching Ts for ~4.5s
  // Banana center world ~ (671, 1600, 120)
  const moloBanana = {
    throw_id: 'ut_molo_1',
    player_id: 'steam:ct1',
    utility_type: 'incgrenade',
    side: 'CT',
    detonate_tick: 1000,
    end_position: { x: 671, y: 1600, z: 120 },
  };
  const haltSnaps = makeSnapshots([
    [-1.0, [{ steamid: 't1', side: 'T', x: 671, y: 1240, z: 120 }, { steamid: 't2', side: 'T', x: 640, y: 1200, z: 120 }]],
    [0.0,  [{ steamid: 't1', side: 'T', x: 671, y: 1360, z: 120 }, { steamid: 't2', side: 'T', x: 640, y: 1320, z: 120 }]],
    [1.0,  [{ steamid: 't1', side: 'T', x: 671, y: 1380, z: 120 }, { steamid: 't2', side: 'T', x: 640, y: 1340, z: 120 }]],
    [2.5,  [{ steamid: 't1', side: 'T', x: 671, y: 1385, z: 120 }, { steamid: 't2', side: 'T', x: 645, y: 1345, z: 120 }]],
    [4.5,  [{ steamid: 't1', side: 'T', x: 671, y: 1382, z: 120 }, { steamid: 't2', side: 'T', x: 642, y: 1342, z: 120 }]],
    [6.5,  [{ steamid: 't1', side: 'T', x: 671, y: 1390, z: 120 }, { steamid: 't2', side: 'T', x: 646, y: 1350, z: 120 }]],
  ]);
  const rHalt = analyzeUtilityBehaviorWindow({
    mapName: 'de_inferno',
    utilityThrow: moloBanana,
    snapshots: haltSnaps,
    tickRate: TICK_RATE,
    windowSec: 7,
  });
  assert.equal(rHalt.has_positional_evidence, true);
  assert.equal(rHalt.choke_id, 'inferno_banana');
  assert.equal(rHalt.enemy_nearby_count, 2);
  assert.equal(rHalt.enemy_halted, true);
  assert.equal(rHalt.entered_fire, false);
  assert.equal(rHalt.pushed_through_smoke, null);
  assert.ok(rHalt.push_delayed_sec >= 4.0, `Expected delay >= 4s, got ${rHalt.push_delayed_sec}`);
  assert.equal(rHalt.confidence, 'high');
  pass('Anti-rush Molotov halts 2 approaching Ts with 0 dmg', `delay=${rHalt.push_delayed_sec}s, choke=${rHalt.choke_id}`);

  // 2. Smoke forces enemy retreat on Mirage A Ramp
  // Radar (642, 672) -> world (-3230 + 642*5 = -20, 1713 - 672*5 = -1647)
  const smokeRamp = {
    throw_id: 'ut_smoke_retreat',
    player_id: 'steam:ct1',
    utility_type: 'smokegrenade',
    side: 'CT',
    detonate_tick: 1000,
    end_position: { x: -20, y: -1647, z: 0 },
  };
  const retreatSnaps = makeSnapshots([
    [-1.0, [{ steamid: 't1', side: 'T', x: 300, y: -1647, z: 0 }]],
    [0.0,  [{ steamid: 't1', side: 'T', x: 200, y: -1647, z: 0 }]],
    [2.0,  [{ steamid: 't1', side: 'T', x: 310, y: -1647, z: 0 }]],
    [4.0,  [{ steamid: 't1', side: 'T', x: 430, y: -1647, z: 0 }]],
    [6.0,  [{ steamid: 't1', side: 'T', x: 490, y: -1647, z: 0 }]],
  ]);
  const rRetreat = analyzeUtilityBehaviorWindow({
    mapName: 'de_mirage',
    utilityThrow: smokeRamp,
    snapshots: retreatSnaps,
    tickRate: TICK_RATE,
  });
  assert.equal(rRetreat.enemy_retreated, true);
  assert.equal(rRetreat.pushed_through_smoke, false);
  assert.equal(rRetreat.entered_fire, null);
  assert.equal(rRetreat.choke_id, 'mirage_a_ramp');
  assert.ok(rRetreat.push_delayed_sec >= 5.0);
  pass('Choke smoke forces enemy retreat away from A Ramp', `delay=${rRetreat.push_delayed_sec}s`);

  // 3. Mid smoke blocks sightline & forces lateral reroute
  // Mirage Window (435, 469) -> Top Mid (740, 447); midpoint radar ~(587, 458) -> world (-295, -577)
  const smokeMid = {
    throw_id: 'ut_smoke_reroute',
    player_id: 'steam:ct1',
    utility_type: 'smoke',
    side: 'CT',
    detonate_tick: 1000,
    end_position: { x: -295, y: -577, z: 0 },
  };
  const rerouteSnaps = makeSnapshots([
    [-1.0, [{ steamid: 't1', side: 'T', x: 220, y: -577, z: 0 }]],
    [0.0,  [{ steamid: 't1', side: 'T', x: 100, y: -577, z: 0 }]],
    [1.5,  [{ steamid: 't1', side: 'T', x: 80, y: -420, z: 0 }]],
    [3.0,  [{ steamid: 't1', side: 'T', x: 50, y: -260, z: 0 }]],
    [5.0,  [{ steamid: 't1', side: 'T', x: 20, y: -120, z: 0 }]],
  ]);
  const rReroute = analyzeUtilityBehaviorWindow({
    mapName: 'de_mirage',
    utilityThrow: smokeMid,
    snapshots: rerouteSnaps,
    tickRate: TICK_RATE,
  });
  assert.equal(rReroute.enemy_rerouted, true);
  assert.equal(rReroute.pushed_through_smoke, false);
  assert.ok(rReroute.blocked_sightline_ids.includes('mirage_sl_window_topmid'));
  pass('Mid smoke blocks sightline and detects lateral enemy reroute', `sightlines=${rReroute.blocked_sightline_ids.join(',')}`);

  // 4. Aggressive enemy pushes straight through smoke
  const pushSnaps = makeSnapshots([
    [-1.0, [{ steamid: 't1', side: 'T', x: 260, y: -1647, z: 0 }]],
    [0.0,  [{ steamid: 't1', side: 'T', x: 180, y: -1647, z: 0 }]],
    [1.0,  [{ steamid: 't1', side: 'T', x: -10, y: -1647, z: 0 }]],
    [2.0,  [{ steamid: 't1', side: 'T', x: -180, y: -1647, z: 0 }]],
    [4.0,  [{ steamid: 't1', side: 'T', x: -340, y: -1647, z: 0 }]],
  ]);
  const rPush = analyzeUtilityBehaviorWindow({
    mapName: 'de_mirage',
    utilityThrow: smokeRamp,
    snapshots: pushSnaps,
    tickRate: TICK_RATE,
  });
  assert.equal(rPush.pushed_through_smoke, true);
  assert.equal(rPush.enemy_halted, false);
  assert.equal(rPush.enemy_retreated, false);
  pass('Aggressive push straight through smoke detected accurately');

  // 5. Enemy runs through Molotov fire
  const enterFireSnaps = makeSnapshots([
    [0.0, [{ steamid: 't1', side: 'T', x: 671, y: 1340, z: 120 }]],
    [1.0, [{ steamid: 't1', side: 'T', x: 671, y: 1580, z: 120 }]],
    [2.0, [{ steamid: 't1', side: 'T', x: 671, y: 1780, z: 120 }]],
  ]);
  const rFire = analyzeUtilityBehaviorWindow({
    mapName: 'de_inferno',
    utilityThrow: moloBanana,
    snapshots: enterFireSnaps,
    tickRate: TICK_RATE,
  });
  assert.equal(rFire.entered_fire, true);
  assert.equal(rFire.pushed_through_smoke, null);
  pass('Molotov fire entry detected with pushed_through_smoke=null');

  // 6. Multi-level Nuke vertical isolation (upper smoke ignores lower enemies directly underneath)
  const nukeUpperSmoke = {
    throw_id: 'ut_nuke_upper',
    player_id: 'steam:ct1',
    utility_type: 'smokegrenade',
    side: 'CT',
    detonate_tick: 1000,
    end_position: { x: 320, y: -820, z: -400 },
  };
  const nukeLowerSnaps = makeSnapshots([
    [0.0, [{ steamid: 't1', side: 'T', x: 320, y: -820, z: -768 }]],
    [2.0, [{ steamid: 't1', side: 'T', x: 320, y: -820, z: -768 }]],
    [4.0, [{ steamid: 't1', side: 'T', x: 320, y: -820, z: -768 }]],
  ]);
  const rNuke = analyzeUtilityBehaviorWindow({
    mapName: 'de_nuke',
    utilityThrow: nukeUpperSmoke,
    snapshots: nukeLowerSnaps,
    tickRate: TICK_RATE,
  });
  assert.equal(rNuke.has_positional_evidence, true);
  assert.equal(rNuke.enemy_nearby_count, 0, 'Lower-deck T directly under upper smoke must not be counted');
  assert.equal(rNuke.enemy_halted, false);
  assert.equal(rNuke.push_delayed_sec, null);
  pass('Multi-level Nuke isolates upper smoke from lower-deck enemies');

  // 7. Strict null-safety & clamping checks
  const rNoSnap = analyzeUtilityBehaviorWindow({ mapName: 'de_inferno', utilityThrow: moloBanana, snapshots: [], tickRate: 64 });
  assert.equal(rNoSnap.has_positional_evidence, false);
  assert.equal(rNoSnap.enemy_halted, null);
  assert.equal(rNoSnap.push_delayed_sec, null);
  assert.equal(rNoSnap.confidence, 'none');

  const rMidair = analyzeUtilityBehaviorWindow({
    mapName: 'de_inferno',
    utilityThrow: { ...moloBanana, popped_midair: true },
    snapshots: haltSnaps,
    tickRate: 64,
  });
  assert.equal(rMidair.has_positional_evidence, false);
  assert.equal(rMidair.insufficient_reason, 'popped_midair');

  const rNoZ = analyzeUtilityBehaviorWindow({
    mapName: 'de_nuke',
    utilityThrow: { ...nukeUpperSmoke, end_position: { x: 320, y: -820 } },
    snapshots: nukeLowerSnaps,
    tickRate: 64,
  });
  assert.equal(rNoZ.has_positional_evidence, false);
  assert.equal(rNoZ.insufficient_reason, 'missing_z_level');

  const rFlash = analyzeUtilityBehaviorWindow({
    mapName: 'de_inferno',
    utilityThrow: { ...moloBanana, utility_type: 'flashbang' },
    snapshots: haltSnaps,
    tickRate: 64,
    windowSec: 20, // clamps to 8
  });
  assert.equal(rFlash.supported_for_window, false);
  assert.equal(rFlash.window_sec, 8);
  assert.equal(normalizeUtilityFamily('weapon_incgrenade'), 'molotov_inc');
  assert.equal(normalizeUtilityFamily('weapon_smokegrenade'), 'smokegrenade');
  pass('Strict null-safety for missing snapshots, popped_midair, missing z & windowSec [5..8] clamp');

  // 8. Batch helper with deep.json snapshots_by_player shape
  const sbp = {
    'steam:t1': [
      { tick: 936, position: { x: 671, y: 1240, z: 120 }, alive: true },
      { tick: 1000, position: { x: 671, y: 1360, z: 120 }, alive: true },
      { tick: 1128, position: { x: 671, y: 1380, z: 120 }, alive: true },
      { tick: 1256, position: { x: 671, y: 1382, z: 120 }, alive: true },
      { tick: 1384, position: { x: 671, y: 1388, z: 120 }, alive: true },
    ],
  };
  const batch = analyzeRoundUtilityWindows({
    mapName: 'de_inferno',
    utilityThrows: [moloBanana, { throw_id: 'ut_flash', utility_type: 'flashbang', side: 'CT', detonate_tick: 1000 }],
    snapshotsByPlayer: sbp,
    playerSides: { 'steam:t1': 'T', 'steam:ct1': 'CT' },
    tickRate: TICK_RATE,
    windowSec: 6,
  });
  assert.equal(batch.size, 1, 'Batch helper should process only Smoke & Molotov/Inc throws');
  assert.equal(batch.get('ut_molo_1')?.enemy_halted, true);
  assert.equal(batch.get('ut_molo_1')?.window_sec, 6);
  pass('Batch analyzeRoundUtilityWindows handles deep.json snapshots_by_player shape');

  // -------------------------------------------------------------------------
  // Action 3.2.2 — Death Teammate Support Context Tests
  // -------------------------------------------------------------------------

  // 9. Crossfire support (clear line, >=25 deg angle, within 12m trade range in walkable Mirage Mid)
  const deathBase = {
    event_id: 'kill_1',
    tick: 2000,
    victim_id: 'ct1',
    victim_side: 'CT',
    victim_position: { x: -430, y: -547, z: -160 },
    attacker_id: 't1',
    attacker_side: 'T',
    attacker_position: { x: -30, y: -547, z: -160 }, // ~10.16m east
  };
  const crossfireMate = { steamid: 'ct2', side: 'CT', alive: true, x: -330, y: -287, z: -160 }; // ~7.1m north-east (~41 deg crossfire)
  const rCross = analyzeDeathSupportContext({
    mapName: 'de_mirage',
    deathEvent: deathBase,
    teammates: [crossfireMate],
  });
  assert.equal(rCross.has_positional_evidence, true);
  assert.equal(rCross.tradeable_window, true);
  assert.equal(rCross.crossfire_support, true);
  assert.equal(rCross.smoke_blocked_support, false);
  assert.equal(rCross.support_classification, 'crossfire_supported');
  assert.deepEqual(rCross.crossfire_teammate_ids, ['ct2']);
  assert.deepEqual(rCross.nearby_teammate_ids, ['ct2']);
  assert.ok(rCross.teammate_nearest_m > 6.5 && rCross.teammate_nearest_m < 7.5);
  pass('3.2.2: Clear-line crossfire teammate detected accurately', `nearest=${rCross.teammate_nearest_m}m`);

  // 10. Same crossfire teammate EXCEPT active same-deck smoke blocks their sightline to attacker
  const blockingSmoke = { center: { x: -180, y: -417, z: -160 } };
  const rSmokeBlk = analyzeDeathSupportContext({
    mapName: 'de_mirage',
    deathEvent: deathBase,
    teammates: [crossfireMate],
    activeSmokes: [blockingSmoke],
  });
  assert.equal(rSmokeBlk.tradeable_window, true);
  assert.equal(rSmokeBlk.crossfire_support, false);
  assert.equal(rSmokeBlk.smoke_blocked_support, true);
  assert.equal(rSmokeBlk.support_classification, 'tradeable');
  pass('3.2.2: Active smoke disables crossfire_support and flags smoke_blocked_support');

  // 11. Isolated untradeable death vs forced clutch solo vs traded
  const farMate = { steamid: 'ct2', side: 'CT', alive: true, x: -1430, y: -547, z: -160 }; // ~25.4m
  const rIso = analyzeDeathSupportContext({ mapName: 'de_mirage', deathEvent: deathBase, teammates: [farMate] });
  assert.equal(rIso.tradeable_window, false);
  assert.equal(rIso.crossfire_support, false);
  assert.equal(rIso.is_clutch_forced_solo, false);
  assert.equal(rIso.support_classification, 'isolated_untradeable');
  assert.deepEqual(rIso.nearby_teammate_ids, []);

  // Max 4 nearby teammates sorted by distance ascending within 25m
  const fiveCloseMates = [
    { steamid: 'ct_far', side: 'CT', alive: true, x: -1130, y: -547, z: -160 }, // ~17.8m
    { steamid: 'ct_m1', side: 'CT', alive: true, x: -530, y: -547, z: -160 },   // ~2.5m
    { steamid: 'ct_m3', side: 'CT', alive: true, x: -780, y: -547, z: -160 },   // ~8.9m
    { steamid: 'ct_m2', side: 'CT', alive: true, x: -630, y: -547, z: -160 },   // ~5.1m
    { steamid: 'ct_m4', side: 'CT', alive: true, x: -930, y: -547, z: -160 },   // ~12.7m
  ];
  const rFive = analyzeDeathSupportContext({ mapName: 'de_mirage', deathEvent: deathBase, teammates: fiveCloseMates });
  assert.deepEqual(rFive.nearby_teammate_ids, ['ct_m1', 'ct_m2', 'ct_m3', 'ct_m4']);

  const rClutch = analyzeDeathSupportContext({ mapName: 'de_mirage', deathEvent: deathBase, teammates: [] });
  assert.equal(rClutch.is_clutch_forced_solo, true);
  assert.equal(rClutch.alive_teammates_count, 0);
  assert.equal(rClutch.support_classification, 'clutch_solo');
  assert.deepEqual(rClutch.nearby_teammate_ids, []);

  const rTraded = analyzeDeathSupportContext({ mapName: 'de_mirage', deathEvent: { ...deathBase, is_traded: true }, teammates: [farMate] });
  assert.equal(rTraded.support_classification, 'traded');
  pass('3.2.2: Cleanly distinguishes isolated_untradeable, clutch_solo & traded');

  // 12. Multi-level Nuke: teammate directly underneath on lower deck is NOT tradeable
  const nukeDeath = {
    tick: 2000,
    victim_id: 'ct1',
    victim_side: 'CT',
    victim_position: { x: 680, y: -760, z: -416 }, // Upper A
    attacker_position: { x: 400, y: -760, z: -416 },
  };
  const nukeLowerMate = { steamid: 'ct2', side: 'CT', alive: true, x: 680, y: -760, z: -768 }; // Lower B directly underneath
  const rNukeDeath = analyzeDeathSupportContext({ mapName: 'de_nuke', deathEvent: nukeDeath, teammates: [nukeLowerMate] });
  assert.equal(rNukeDeath.same_deck_teammates_count, 0);
  assert.equal(rNukeDeath.teammate_nearest_m, null);
  assert.equal(rNukeDeath.tradeable_window, false);
  assert.equal(rNukeDeath.support_classification, 'isolated_untradeable');
  assert.deepEqual(rNukeDeath.nearby_teammate_ids, []);
  pass('3.2.2: Multi-level Nuke excludes lower-deck teammate from tradeable support');

  // 13. Strict null-safety (missing attacker_position / missing snapshots)
  const rNoAtk = analyzeDeathSupportContext({
    mapName: 'de_mirage',
    deathEvent: { ...deathBase, attacker_position: null },
    teammates: [crossfireMate],
  });
  assert.equal(rNoAtk.tradeable_window, true);
  assert.equal(rNoAtk.crossfire_support, null, 'crossfire_support must stay null when attacker_position is missing');

  const rNoData = analyzeDeathSupportContext({
    mapName: 'de_mirage',
    deathEvent: { tick: 2000, victim_id: 'ct1', victim_side: 'CT', victim_position: null },
  });
  assert.equal(rNoData.has_positional_evidence, false);
  assert.equal(rNoData.support_classification, 'unknown');
  assert.equal(rNoData.tradeable_window, null);

  // Batch helper filters active smokes by bloom/expire ticks
  const batchDeaths = analyzeRoundDeathContexts({
    mapName: 'de_mirage',
    deaths: [deathBase],
    activeSmokes: [{ ...blockingSmoke, bloom_tick: 2100, expire_tick: 3200 }], // NOT active at tick 2000!
    snapshots: [{ tick: 2000, players: [{ steamid: 'ct2', side: 'CT', alive: true, x: -330, y: -287, z: -160 }] }],
    tickRate: TICK_RATE,
  });
  assert.equal(batchDeaths[0]?.crossfire_support, true, 'Future smoke must not block death at tick 2000');
  pass('3.2.2: Null-safety & batch active smoke tick-window filtering');

  // -------------------------------------------------------------------------
  // Action 3.2.3 — Rotation Lag & Retake Timing vs C4 Timer Tests
  // -------------------------------------------------------------------------

  // 14. Fast retake on Inferno B from CT Spawn (~world 1980, 1980 -> B Site 540, 2690)
  const infBSite = { x: 540, y: 2690, z: 120 };
  const fastSnaps = makeSnapshots([
    [0.0, [{ steamid: 'ct1', side: 'CT', x: 1980, y: 1980, z: 120 }]],
    [1.5, [{ steamid: 'ct1', side: 'CT', x: 1700, y: 2120, z: 120 }]],
    [4.0, [{ steamid: 'ct1', side: 'CT', x: 1180, y: 2380, z: 120 }]],
    [7.0, [{ steamid: 'ct1', side: 'CT', x: 700, y: 2600, z: 120 }]], // ~5.1m from bomb -> arrived
  ]);
  const rFast = analyzeRotationAndRetakeTiming({
    mapName: 'de_inferno',
    plantTick: 1000,
    targetSite: 'B',
    targetPosition: infBSite,
    ctHasKit: true,
    snapshots: fastSnaps,
    tickRate: TICK_RATE,
  });
  assert.equal(rFast.has_positional_evidence, true);
  assert.equal(rFast.rotators_count, 1);
  assert.equal(rFast.rotation_lag_sec, 1.5);
  assert.equal(rFast.retake_arrival_sec, 7);
  assert.equal(rFast.c4_remaining_at_arrival_sec, 33);
  assert.equal(rFast.defuse_feasible_at_arrival, true);
  assert.equal(rFast.retake_timing_label, 'fast_retake');
  assert.equal(rFast.per_defender[0]?.matched_lane_id, 'inferno_retake_b_ct');
  pass('3.2.3: Fast retake matches lane, lag=1.5s & C4 margin=33s', `lane=${rFast.per_defender[0]?.matched_lane_id}`);

  // 15. Late retake (hesitates 7s before moving)
  const lateSnaps = makeSnapshots([
    [0.0, [{ steamid: 'ct1', side: 'CT', x: 1980, y: 1980, z: 120 }]],
    [4.0, [{ steamid: 'ct1', side: 'CT', x: 1970, y: 1985, z: 120 }]],
    [7.0, [{ steamid: 'ct1', side: 'CT', x: 1620, y: 2150, z: 120 }]],
    [13.0, [{ steamid: 'ct1', side: 'CT', x: 700, y: 2600, z: 120 }]],
  ]);
  const rLate = analyzeRotationAndRetakeTiming({
    mapName: 'de_inferno',
    plantTick: 1000,
    targetSite: 'B',
    targetPosition: infBSite,
    ctHasKit: true,
    snapshots: lateSnaps,
    tickRate: TICK_RATE,
  });
  assert.equal(rLate.rotation_lag_sec, 7);
  assert.equal(rLate.retake_timing_label, 'late_retake');
  pass('3.2.3: Late retake rotation_lag_sec=7s classified properly');

  // 16. Tight C4 window (bomb spotted 26s after plant, arrives 7s later -> 7s remaining on C4)
  const spotTick = 1000 + 26 * TICK_RATE;
  const tightSnaps = [
    { tick: spotTick, players: [{ steamid: 'ct1', side: 'CT', alive: true, x: 1980, y: 1980, z: 120 }] },
    { tick: spotTick + 2 * TICK_RATE, players: [{ steamid: 'ct1', side: 'CT', alive: true, x: 1500, y: 2220, z: 120 }] },
    { tick: spotTick + 7 * TICK_RATE, players: [{ steamid: 'ct1', side: 'CT', alive: true, x: 700, y: 2600, z: 120 }] },
  ];
  const rWithKit = analyzeRotationAndRetakeTiming({
    mapName: 'de_inferno',
    plantTick: 1000,
    bombSpottedTick: spotTick,
    targetSite: 'B',
    targetPosition: infBSite,
    ctHasKit: true,
    snapshots: tightSnaps,
    tickRate: TICK_RATE,
  });
  const rNoKit = analyzeRotationAndRetakeTiming({
    mapName: 'de_inferno',
    plantTick: 1000,
    bombSpottedTick: spotTick,
    targetSite: 'B',
    targetPosition: infBSite,
    ctHasKit: false,
    snapshots: tightSnaps,
    tickRate: TICK_RATE,
  });
  assert.equal(rWithKit.trigger_kind, 'bomb_spotted');
  assert.equal(rWithKit.c4_remaining_at_arrival_sec, 7);
  assert.equal(rWithKit.defuse_feasible_at_arrival, true);
  assert.equal(rNoKit.defuse_feasible_at_arrival, false);
  assert.equal(rNoKit.retake_timing_label, 'impossible_c4_window');
  pass('3.2.3: C4 timer distinguishes 7s remaining with kit (feasible) vs no kit (impossible)');

  // 17. Save (no rotation) & already_on_site
  const saveSnaps = makeSnapshots([
    [0.0, [{ steamid: 'ct1', side: 'CT', x: 1980, y: 1980, z: 120 }]],
    [5.0, [{ steamid: 'ct1', side: 'CT', x: 2100, y: 1980, z: 120 }]],
    [10.0, [{ steamid: 'ct1', side: 'CT', x: 2250, y: 1980, z: 120 }]],
  ]);
  const rSave = analyzeRotationAndRetakeTiming({ mapName: 'de_inferno', plantTick: 1000, targetSite: 'B', targetPosition: infBSite, snapshots: saveSnaps, tickRate: TICK_RATE });
  assert.equal(rSave.rotators_count, 0);
  assert.equal(rSave.rotation_lag_sec, null);
  assert.equal(rSave.retake_timing_label, 'no_rotation_save');

  const onSiteSnaps = makeSnapshots([[0.0, [{ steamid: 'ct1', side: 'CT', x: 560, y: 2660, z: 120 }]]]);
  const rOnSite = analyzeRotationAndRetakeTiming({ mapName: 'de_inferno', plantTick: 1000, targetSite: 'B', targetPosition: infBSite, snapshots: onSiteSnaps, tickRate: TICK_RATE });
  assert.equal(rOnSite.already_on_site_count, 1);
  assert.equal(rOnSite.retake_timing_label, 'already_on_site');
  pass('3.2.3: Distinguishes no_rotation_save and already_on_site');

  // 18. Multi-level Nuke cross-deck rotation (CT directly under upper A Site is NOT already_on_site)
  const nukeASite = { x: 680, y: -760, z: -416 };
  const nukeCrossSnaps = makeSnapshots([
    [0.0, [{ steamid: 'ct1', side: 'CT', x: 680, y: -760, z: -768 }]], // lower B directly underneath!
    [4.0, [{ steamid: 'ct1', side: 'CT', x: 680, y: -400, z: -550 }]], // climbing ramp
    [9.0, [{ steamid: 'ct1', side: 'CT', x: 680, y: -740, z: -416 }]], // arrived upper A!
  ]);
  const rNukeRot = analyzeRotationAndRetakeTiming({ mapName: 'de_nuke', plantTick: 1000, targetSite: 'A', targetPosition: nukeASite, snapshots: nukeCrossSnaps, tickRate: TICK_RATE });
  assert.equal(rNukeRot.already_on_site_count, 0, 'Defender on lower B must not count as already_on_site for upper A');
  assert.equal(rNukeRot.retake_arrival_sec, 9);
  assert.equal(rNukeRot.per_defender[0]?.arrived, true);
  pass('3.2.3: Multi-level Nuke handles lower-to-upper site rotation cleanly');

  // 19. Strict null-safety
  const rRotNull = analyzeRotationAndRetakeTiming({ mapName: 'de_inferno', plantTick: null, targetSite: 'B', snapshots: fastSnaps });
  assert.equal(rRotNull.has_positional_evidence, false);
  assert.equal(rRotNull.retake_timing_label, 'unknown');
  const rRotNoSnap = analyzeRotationAndRetakeTiming({ mapName: 'de_inferno', plantTick: 1000, targetSite: 'B', snapshots: [] });
  assert.equal(rRotNoSnap.has_positional_evidence, false);
  assert.equal(rRotNoSnap.insufficient_reason, 'no_snapshots');
  pass('3.2.3: Null-safe guards for missing trigger tick and snapshots');

  // -------------------------------------------------------------------------
  // v7.0 Action 2.1.1 — Triple Verification Gates against False tactical_denial
  // -------------------------------------------------------------------------

  // 20. Gate 1: occlusionWallsBlockSegment & wall-blocked enemy exclusion (Anubis + Nuke upper/lower)
  const anubisMidPt = { x: -2796 + 610 * 5.22, y: 3328 - 520 * 5.22, z: 0 };
  const anubisAMainBehindWallPt = { x: -2796 + 685 * 5.22, y: 3328 - 520 * 5.22, z: 0 };
  assert.equal(
    occlusionWallsBlockSegment('de_anubis', anubisMidPt, anubisAMainBehindWallPt, { space: 'world' }),
    true,
    'Anubis East Mid vs A Main solid divider must block segment'
  );
  assert.equal(
    occlusionWallsBlockSegment('de_nuke', { x: 467, y: -648, z: -768 }, { x: 82, y: -648, z: -768 }, { space: 'world' }),
    true,
    'Nuke lower B vs Control Room solid divider must block segment'
  );
  assert.equal(
    occlusionWallsBlockSegment('de_nuke', { x: 467, y: -648, z: -400 }, { x: 467, y: -648, z: -768 }, { space: 'world' }),
    true,
    'Nuke upper vs lower vertical separation must be treated as blocked'
  );

  const anubisMidSmoke = {
    throw_id: 'ut_anubis_wall_smoke',
    player_id: 'steam:ct1',
    utility_type: 'smokegrenade',
    side: 'CT',
    detonate_tick: 1000,
    end_position: anubisMidPt,
  };
  const walledEnemySnaps = makeSnapshots([
    [-1.0, [{ steamid: 't1', side: 'T', x: anubisAMainBehindWallPt.x, y: anubisAMainBehindWallPt.y, z: 0 }]],
    [0.0,  [{ steamid: 't1', side: 'T', x: anubisAMainBehindWallPt.x, y: anubisAMainBehindWallPt.y, z: 0 }]],
    [2.0,  [{ steamid: 't1', side: 'T', x: anubisAMainBehindWallPt.x + 20, y: anubisAMainBehindWallPt.y, z: 0 }]],
    [4.5,  [{ steamid: 't1', side: 'T', x: anubisAMainBehindWallPt.x + 180, y: anubisAMainBehindWallPt.y, z: 0 }]],
  ]);
  const rWallBlocked = analyzeUtilityBehaviorWindow({
    mapName: 'de_anubis',
    utilityThrow: anubisMidSmoke,
    snapshots: walledEnemySnaps,
    tickRate: TICK_RATE,
  });
  assert.equal(rWallBlocked.has_positional_evidence, true);
  assert.equal(rWallBlocked.enemy_nearby_count, 0, 'Enemy across solid Anubis divider wall must be excluded');
  assert.equal(rWallBlocked.enemy_halted, false);
  assert.equal(rWallBlocked.enemy_retreated, false);
  pass('2.1.1 Gate 1: Occlusion wall & Nuke upper/lower guard block false halted/retreated');

  // 21. Gate 2a: Pre-detonation stationary defender/camper excluded from enemy_halted
  const camperSnaps = makeSnapshots([
    [-3.2, [{ steamid: 'ct_hold', side: 'CT', x: 671, y: 1320, z: 120 }]],
    [-2.0, [{ steamid: 'ct_hold', side: 'CT', x: 671, y: 1325, z: 120 }]],
    [-0.5, [{ steamid: 'ct_hold', side: 'CT', x: 671, y: 1322, z: 120 }]],
    [0.0,  [{ steamid: 'ct_hold', side: 'CT', x: 671, y: 1324, z: 120 }]],
    [2.0,  [{ steamid: 'ct_hold', side: 'CT', x: 671, y: 1326, z: 120 }]],
    [4.5,  [{ steamid: 'ct_hold', side: 'CT', x: 671, y: 1325, z: 120 }]],
  ]);
  const tMoloBanana = {
    throw_id: 'ut_t_molo_camper',
    player_id: 'steam:t1',
    utility_type: 'molotov',
    side: 'T',
    detonate_tick: 1000,
    end_position: { x: 671, y: 1600, z: 120 },
  };
  const rCamper = analyzeUtilityBehaviorWindow({
    mapName: 'de_inferno',
    utilityThrow: tMoloBanana,
    snapshots: camperSnaps,
    tickRate: TICK_RATE,
  });
  assert.equal(rCamper.has_positional_evidence, true);
  assert.equal(rCamper.enemy_nearby_count, 1);
  assert.equal(rCamper.per_enemy[0]?.was_pre_camping, true, 'Defender stationary for 3.2s pre-detonation must be flagged was_pre_camping');
  assert.equal(rCamper.enemy_halted, false, 'Stationary pre-detonation camper must NOT count as enemy_halted');
  assert.equal(rCamper.push_delayed_sec, null);
  pass('2.1.1 Gate 2a: Pre-detonation stationary camper excluded from enemy_halted');

  // 22. Gate 2b: Enemy already rotating away toward opposite bombsite excluded from enemy_retreated
  const preRotatingAwaySnaps = makeSnapshots([
    [-3.0, [{ steamid: 't1', side: 'T', x: 260, y: -1647, z: 0 }]],
    [-1.5, [{ steamid: 't1', side: 'T', x: 420, y: -1647, z: 0 }]],
    [0.0,  [{ steamid: 't1', side: 'T', x: 540, y: -1647, z: 0 }]],
    [2.5,  [{ steamid: 't1', side: 'T', x: 660, y: -1647, z: 0 }]],
    [5.0,  [{ steamid: 't1', side: 'T', x: 760, y: -1647, z: 0 }]],
  ]);
  const rPreRotate = analyzeUtilityBehaviorWindow({
    mapName: 'de_mirage',
    utilityThrow: smokeRamp,
    snapshots: preRotatingAwaySnaps,
    tickRate: TICK_RATE,
  });
  assert.equal(rPreRotate.has_positional_evidence, true);
  assert.equal(rPreRotate.enemy_retreated, false, 'Enemy already rotating away before detonation must NOT credit enemy_retreated');
  assert.equal(rPreRotate.enemy_halted, false);
  assert.equal(rPreRotate.enemy_rerouted, false);
  pass('2.1.1 Gate 2b: Pre-detonation rotating-away trajectory excluded from enemy_retreated');

  // 23. Gate 3a: throw_snapshot.is_post_wipe_noise suppresses denial signals & confidence
  const postWipeFlagThrow = {
    ...smokeRamp,
    throw_id: 'ut_post_wipe_flag',
    throw_snapshot: { is_post_wipe_noise: true },
  };
  const rWipeFlag = analyzeUtilityBehaviorWindow({
    mapName: 'de_mirage',
    utilityThrow: postWipeFlagThrow,
    snapshots: retreatSnaps,
    tickRate: TICK_RATE,
  });
  assert.equal(rWipeFlag.is_post_wipe_noise, true);
  assert.equal(rWipeFlag.suppression_reason, 'post_wipe_noise');
  assert.equal(rWipeFlag.enemy_halted, false);
  assert.equal(rWipeFlag.enemy_retreated, false);
  assert.equal(rWipeFlag.enemy_rerouted, false);
  assert.equal(rWipeFlag.push_delayed_sec, null);
  assert.notEqual(rWipeFlag.confidence, 'high');
  pass('2.1.1 Gate 3a: Explicit throw_snapshot.is_post_wipe_noise suppresses denial verdict');

  // 24. Gate 3b: Track-based thrower-team wipe + site overrun in [0..4s] suppresses denial
  const wipeOverrunSnaps = makeSnapshots([
    [-1.0, [
      { steamid: 'ct1', side: 'CT', alive: true, x: -160, y: -1647, z: 0 },
      { steamid: 'ct2', side: 'CT', alive: true, x: -200, y: -1620, z: 0 },
      { steamid: 't1',  side: 'T',  alive: true, x: 240,  y: -1647, z: 0 },
      { steamid: 't2',  side: 'T',  alive: true, x: 300,  y: -1647, z: 0 },
    ]],
    [0.0, [
      { steamid: 'ct1', side: 'CT', alive: true, x: -160, y: -1647, z: 0 },
      { steamid: 'ct2', side: 'CT', alive: true, x: -200, y: -1620, z: 0 },
      { steamid: 't1',  side: 'T',  alive: true, x: 160,  y: -1647, z: 0 },
      { steamid: 't2',  side: 'T',  alive: true, x: 240,  y: -1647, z: 0 }, // t2 waits behind initially
    ]],
    [1.2, [
      { steamid: 'ct1', side: 'CT', alive: false, x: -160, y: -1647, z: 0 },
      { steamid: 'ct2', side: 'CT', alive: true,  x: -200, y: -1620, z: 0 },
      { steamid: 't1',  side: 'T',  alive: true,  x: -20,  y: -1647, z: 0 }, // pushes through smoke
      { steamid: 't2',  side: 'T',  alive: true,  x: 245,  y: -1647, z: 0 },
    ]],
    [2.5, [
      { steamid: 'ct1', side: 'CT', alive: false, x: -160, y: -1647, z: 0 },
      { steamid: 'ct2', side: 'CT', alive: false, x: -200, y: -1620, z: 0 },
      { steamid: 't1',  side: 'T',  alive: true,  x: -260, y: -1647, z: 0 },
      { steamid: 't2',  side: 'T',  alive: true,  x: 250,  y: -1647, z: 0 },
    ]],
    [4.0, [
      { steamid: 'ct1', side: 'CT', alive: false, x: -160, y: -1647, z: 0 },
      { steamid: 'ct2', side: 'CT', alive: false, x: -200, y: -1620, z: 0 },
      { steamid: 't1',  side: 'T',  alive: true,  x: -360, y: -1647, z: 0 },
      { steamid: 't2',  side: 'T',  alive: true,  x: 255,  y: -1647, z: 0 },
    ]],
  ]);
  const rWipeTrack = analyzeUtilityBehaviorWindow({
    mapName: 'de_mirage',
    utilityThrow: smokeRamp,
    snapshots: wipeOverrunSnaps,
    tickRate: TICK_RATE,
  });
  assert.equal(rWipeTrack.is_post_wipe_noise, true);
  assert.equal(rWipeTrack.suppression_reason, 'post_wipe_noise');
  assert.equal(rWipeTrack.pushed_through_smoke, true);
  assert.equal(rWipeTrack.enemy_halted, false);
  assert.equal(rWipeTrack.enemy_retreated, false);
  assert.equal(rWipeTrack.push_delayed_sec, null);
  assert.equal(rWipeTrack.confidence, 'low');
  pass('2.1.1 Gate 3b: Track-based team wipe + push-through overrun suppresses denial signals');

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
    runTacticalBehaviorTests();
  } catch (err) {
    console.error('tactical_behavior_test.mjs FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  }
}
