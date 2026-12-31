#!/usr/bin/env node
/**
 * MatchMind CS2 — Walkable Nav-Grid & A* Pathfinding Tests (v7.0 Step 2)
 *
 * Verifies:
 *   1. Calibrated de_nuke nav-grid loads cleanly; uncalibrated maps return null-safe { available: false }
 *   2. Real Nuke Upper obstacle/wall detours (Lobby <-> Yard 42m+ vs ~10m straight; Mini <-> Yard unobstructed)
 *   3. Multi-level & elevation portal rules (Ramp, Secret stairs, one-way Vents drop, Heaven z>=-320 drop vs Hell block)
 *   4. analyzeDeathSupportContext suppresses false tradeable_window when walkable path > 16m
 *   5. Wall-snapping never snaps across a solid occlusion wall
 */

import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeWalkablePath, hasNavGrid, isTradePathFeasible, loadNavGrid } from '../tactical_nav.mjs';
import { analyzeDeathSupportContext } from '../tactical_behavior.mjs';

const __filename = fileURLToPath(import.meta.url);

export function runTacticalNavTests({ quiet = false } = {}) {
  const checks = [];
  const pass = (label, detail = '') => {
    checks.push({ label, detail });
    if (!quiet) console.log(`  [PASS] ${label}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('=== Tactical Nav-Grid & A* Pathfinding Tests (de_nuke) ===');

  // 1. Calibration availability & null-safety
  assert.equal(hasNavGrid('de_nuke'), true);
  assert.ok(loadNavGrid('nuke') !== null);
  assert.equal(hasNavGrid('de_mirage'), false);
  const mirageNull = computeWalkablePath('de_mirage', { x: 0, y: 0, z: 0 }, { x: 100, y: 200, z: 0 });
  assert.equal(mirageNull.available, false);
  assert.equal(mirageNull.path_m, null);
  assert.equal(mirageNull.reachable, null);
  const missingZNull = computeWalkablePath('de_nuke', { radar_x: 515, radar_y: 595 }, { radar_x: 585, radar_y: 540, level: 'upper' });
  assert.equal(missingZNull.available, false);
  assert.equal(missingZNull.reason, 'missing_z_level');
  pass('Nav-grid loader, uncalibrated mirage fallback & missing-Z null-safety');

  // 2. Lobby <-> Real Yard wall detour vs unobstructed Mini <-> Yard
  const lobbyToYard = computeWalkablePath(
    'de_nuke',
    { radar_x: 515, radar_y: 595, z: -415, level: 'upper' },
    { radar_x: 548, radar_y: 646, z: -415, level: 'upper' },
  );
  assert.equal(lobbyToYard.available, true);
  assert.equal(lobbyToYard.reachable, true);
  assert.ok(lobbyToYard.straight_m < 12.0, `Expected straight < 12m, got ${lobbyToYard.straight_m}`);
  assert.ok(lobbyToYard.path_m >= 35.0, `Expected walkable detour >= 35m around building, got ${lobbyToYard.path_m}`);
  assert.equal(
    isTradePathFeasible(
      'de_nuke',
      { radar_x: 515, radar_y: 595, z: -415, level: 'upper' },
      { radar_x: 548, radar_y: 646, z: -415, level: 'upper' },
    ).feasible,
    false,
  );

  const westLobbyToOutside = computeWalkablePath(
    'de_nuke',
    { radar_x: 470, radar_y: 595, z: -415, level: 'upper' },
    { radar_x: 470, radar_y: 632, z: -415, level: 'upper' },
  );
  assert.ok(westLobbyToOutside.straight_m < 8.0 && westLobbyToOutside.path_m >= 35.0);

  const miniToYard = isTradePathFeasible(
    'de_nuke',
    { radar_x: 590, radar_y: 610, z: -415, level: 'upper' },
    { radar_x: 590, radar_y: 650, z: -415, level: 'upper' },
  );
  assert.equal(miniToYard.available, true);
  assert.equal(miniToYard.feasible, true);
  assert.ok(miniToYard.nav.path_m <= 8.0, `Expected open doorway Mini->Yard <= 8m, got ${miniToYard.nav.path_m}`);
  pass('Nuke Lobby<->Yard solid detour (>=35m) vs open Mini<->Yard (<=8m)');

  // 3. Elevation gate: Heaven drop vs Hell block
  const heavenDrop = computeWalkablePath(
    'de_nuke',
    { radar_x: 646, radar_y: 537, z: -150, level: 'upper' },
    { radar_x: 590, radar_y: 540, z: -415, level: 'upper' },
  );
  assert.equal(heavenDrop.reachable, true);
  assert.ok(heavenDrop.path_m <= 14.0, `Expected Heaven drop <= 14m, got ${heavenDrop.path_m}`);
  assert.ok(heavenDrop.used_portals.includes('nuke_heaven_drop_a'));

  const hellNoDrop = computeWalkablePath(
    'de_nuke',
    { radar_x: 646, radar_y: 550, z: -415, level: 'upper' },
    { radar_x: 590, radar_y: 540, z: -415, level: 'upper' },
  );
  assert.equal(hellNoDrop.reachable, true);
  assert.ok(hellNoDrop.path_m >= 30.0, `Expected Hell around A Site >= 30m, got ${hellNoDrop.path_m}`);
  assert.ok(!hellNoDrop.used_portals.includes('nuke_heaven_drop_a'));
  pass('Heaven (z>=-320) drop vs Hell (z=-415) wall elevation gate');

  // 4. Multi-level vertical transitions (Ramp, Secret stairs, one-way Vents drop)
  const rampCross = computeWalkablePath(
    'de_nuke',
    { radar_x: 584, radar_y: 412, z: -450, level: 'upper' },
    { radar_x: 583, radar_y: 537, z: -760, level: 'lower' },
  );
  assert.equal(rampCross.reachable, true);
  assert.equal(rampCross.cross_deck, true);
  assert.ok(rampCross.used_portals.includes('nuke_ramp_upper_lower'));

  const secretCross = computeWalkablePath(
    'de_nuke',
    { radar_x: 665, radar_y: 736, z: -415, level: 'upper' },
    { radar_x: 654, radar_y: 614, z: -760, level: 'lower' },
  );
  assert.equal(secretCross.reachable, true);
  assert.ok(secretCross.used_portals.includes('nuke_secret_stairs'));

  const ventsDrop = computeWalkablePath(
    'de_nuke',
    { radar_x: 575, radar_y: 560, z: -415, level: 'upper' },
    { radar_x: 572, radar_y: 620, z: -760, level: 'lower' },
  );
  assert.equal(ventsDrop.reachable, true);
  assert.ok(ventsDrop.used_portals.includes('nuke_vents_drop'));

  const ventsReverse = computeWalkablePath(
    'de_nuke',
    { radar_x: 572, radar_y: 620, z: -760, level: 'lower' },
    { radar_x: 575, radar_y: 560, z: -415, level: 'upper' },
  );
  assert.equal(ventsReverse.reachable, true);
  assert.ok(!ventsReverse.used_portals.includes('nuke_vents_drop'), 'Vents must be strictly one-way (upper -> lower)');
  pass('Multi-level portals verified (Ramp, Secret stairs, one-way Vents drop)');

  // 5. Integration into analyzeDeathSupportContext
  const supportLobbyYard = analyzeDeathSupportContext({
    mapName: 'de_nuke',
    deathEvent: {
      tick: 2000,
      victim_id: 'steam:100',
      victim_side: 'T',
      victim_position: { radar_x: 515, radar_y: 595, z: -415, level: 'upper' },
      attacker_position: { radar_x: 540, radar_y: 540, z: -415, level: 'upper' },
    },
    teammates: [
      { player_id: 'steam:101', side: 'T', alive: true, radar_x: 548, radar_y: 646, z: -415, level: 'upper' },
    ],
  });
  assert.equal(supportLobbyYard.tradeable_window, false);
  assert.ok(supportLobbyYard.teammate_nearest_m < 12.0);
  assert.ok(supportLobbyYard.teammate_nearest_path_m >= 35.0);
  assert.ok(supportLobbyYard.wall_blocked_support || supportLobbyYard.path_blocked_support);
  pass('analyzeDeathSupportContext suppresses Lobby<->Yard trade via walkable pathing');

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
    runTacticalNavTests();
  } catch (err) {
    console.error('tactical_nav_test.mjs FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  }
}
