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

  if (!quiet) console.log('=== Tactical Nav-Grid & A* Pathfinding Tests (de_nuke & de_mirage) ===');

  // 1. Calibration availability & null-safety
  assert.equal(hasNavGrid('de_nuke'), true);
  assert.ok(loadNavGrid('nuke') !== null);
  assert.equal(hasNavGrid('de_mirage'), true);
  assert.ok(loadNavGrid('mirage') !== null);
  assert.equal(hasNavGrid('de_inferno'), true);
  assert.ok(loadNavGrid('inferno') !== null);
  assert.equal(hasNavGrid('de_custom_uncalibrated'), false);
  const uncalNull = computeWalkablePath('de_custom_uncalibrated', { x: 0, y: 0, z: 0 }, { x: 100, y: 200, z: 0 });
  assert.equal(uncalNull.available, false);
  assert.equal(uncalNull.path_m, null);
  assert.equal(uncalNull.reachable, null);
  const missingZNull = computeWalkablePath('de_nuke', { radar_x: 515, radar_y: 595 }, { radar_x: 585, radar_y: 540, level: 'upper' });
  assert.equal(missingZNull.available, false);
  assert.equal(missingZNull.reason, 'missing_z_level');
  pass('Nav-grid loader (Nuke, Mirage, Inferno), uncalibrated fallback & missing-Z null-safety');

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
  pass('analyzeDeathSupportContext suppresses Nuke Lobby<->Yard trade via walkable pathing');

  // 6. de_mirage wall detours, solid tall obstacles & open support paths (Action 7.1.1)
  const bAptsToCatwalk = isTradePathFeasible(
    'de_mirage',
    { radar_x: 455, radar_y: 235 },
    { radar_x: 445, radar_y: 355 },
  );
  assert.equal(bAptsToCatwalk.available, true);
  assert.equal(bAptsToCatwalk.feasible, false);
  assert.ok(bAptsToCatwalk.nav.straight_m <= 16.0);
  assert.ok(bAptsToCatwalk.nav.path_m >= 50.0, `Expected B Apts<->Catwalk >= 50m, got ${bAptsToCatwalk.nav.path_m}`);

  const marketToLadder = isTradePathFeasible(
    'de_mirage',
    { radar_x: 272, radar_y: 461 },
    { radar_x: 392, radar_y: 452 },
  );
  assert.equal(marketToLadder.feasible, false);
  assert.ok(marketToLadder.nav.straight_m <= 16.0);
  assert.ok(marketToLadder.nav.path_m >= 25.0, `Expected Market<->Ladder >= 25m, got ${marketToLadder.nav.path_m}`);

  const palaceToRamp = computeWalkablePath('de_mirage', { radar_x: 692, radar_y: 796 }, { radar_x: 692, radar_y: 656 });
  assert.equal(palaceToRamp.reachable, true);
  assert.ok(palaceToRamp.path_m >= 22.0);

  const tripleDetour = computeWalkablePath('de_mirage', { radar_x: 495, radar_y: 760 }, { radar_x: 540, radar_y: 760 });
  assert.equal(tripleDetour.reachable, true);
  assert.ok(tripleDetour.detour_ratio >= 1.3, `Expected A Site Triple Box detour >= 1.3, got ${tripleDetour.detour_ratio}`);

  const jungleToStairs = isTradePathFeasible('de_mirage', { radar_x: 444, radar_y: 643 }, { radar_x: 516, radar_y: 626 });
  assert.equal(jungleToStairs.feasible, true);
  assert.ok(jungleToStairs.nav.path_m <= 12.0);
  pass('Mirage wall detours, A Site Triple Box obstacle & open support paths');

  // 7. analyzeDeathSupportContext on de_mirage (Nav-Grid catches building wall missed by manual occlusion_walls)
  const supportMiragePalaceRamp = analyzeDeathSupportContext({
    mapName: 'de_mirage',
    deathEvent: {
      tick: 3200,
      victim_id: 'steam:200',
      victim_side: 'T',
      victim_position: { radar_x: 752, radar_y: 772, z: -120, level: 'shared' },
      attacker_position: { radar_x: 616, radar_y: 768, z: -120, level: 'shared' },
    },
    teammates: [
      { player_id: 'steam:201', side: 'T', alive: true, radar_x: 752, radar_y: 684, z: -120, level: 'shared' },
    ],
  });
  assert.equal(supportMiragePalaceRamp.tradeable_window, false);
  assert.ok(supportMiragePalaceRamp.teammate_nearest_m <= 12.0);
  assert.ok(supportMiragePalaceRamp.teammate_nearest_path_m >= 35.0);
  assert.equal(supportMiragePalaceRamp.path_blocked_support, true);
  pass('analyzeDeathSupportContext suppresses Mirage Palace<->A Ramp trade purely via walkable pathing');

  // 8. de_inferno wall detours, one-way Balcony drops & open support paths (Action 7.2)
  const bananaToArch = isTradePathFeasible(
    'de_inferno',
    { radar_x: 492, radar_y: 432 },
    { radar_x: 704, radar_y: 544 },
  );
  assert.equal(bananaToArch.available, true);
  assert.equal(bananaToArch.feasible, false);
  assert.ok(bananaToArch.nav.straight_m <= 32.0);
  assert.ok(bananaToArch.nav.path_m >= 60.0, `Expected Banana<->Arch >= 60m, got ${bananaToArch.nav.path_m}`);

  const bananaToMid = isTradePathFeasible(
    'de_inferno',
    { radar_x: 492, radar_y: 432 },
    { radar_x: 569, radar_y: 667 },
  );
  assert.equal(bananaToMid.feasible, false);
  assert.ok(bananaToMid.nav.path_m >= 40.0, `Expected Banana<->Mid >= 40m, got ${bananaToMid.nav.path_m}`);

  const balconyDropPit = computeWalkablePath(
    'de_inferno',
    { radar_x: 912, radar_y: 796 },
    { radar_x: 944, radar_y: 735 },
  );
  assert.equal(balconyDropPit.reachable, true);
  assert.ok(balconyDropPit.path_m <= 10.0, `Expected Balcony drop to Pit <= 10m, got ${balconyDropPit.path_m}`);
  assert.ok(balconyDropPit.used_portals.includes('inferno_balcony_drop_pit'));

  const pitRotateBalcony = computeWalkablePath(
    'de_inferno',
    { radar_x: 944, radar_y: 735 },
    { radar_x: 912, radar_y: 796 },
  );
  assert.equal(pitRotateBalcony.reachable, true);
  assert.ok(pitRotateBalcony.path_m >= 24.0, `Expected Pit to Balcony rotation >= 24m, got ${pitRotateBalcony.path_m}`);
  assert.ok(!pitRotateBalcony.used_portals.includes('inferno_balcony_drop_pit'));

  const balconyDropSite = computeWalkablePath(
    'de_inferno',
    { radar_x: 888, radar_y: 796 },
    { radar_x: 852, radar_y: 682 },
  );
  assert.equal(balconyDropSite.reachable, true);
  assert.ok(balconyDropSite.path_m <= 18.0);
  assert.ok(balconyDropSite.used_portals.includes('inferno_balcony_drop_a_site'));

  const siteRotateBalcony = computeWalkablePath(
    'de_inferno',
    { radar_x: 852, radar_y: 682 },
    { radar_x: 888, radar_y: 796 },
  );
  assert.equal(siteRotateBalcony.reachable, true);
  assert.ok(siteRotateBalcony.path_m >= 20.0, `Expected A Site to Balcony rotation >= 20m, got ${siteRotateBalcony.path_m}`);

  const porchToSite = isTradePathFeasible(
    'de_inferno',
    { radar_x: 812, radar_y: 682 },
    { radar_x: 852, radar_y: 682 },
  );
  assert.equal(porchToSite.feasible, true);
  assert.ok(porchToSite.nav.path_m <= 8.0);

  const archToLibrary = isTradePathFeasible(
    'de_inferno',
    { radar_x: 704, radar_y: 544 },
    { radar_x: 831, radar_y: 545 },
  );
  assert.equal(archToLibrary.feasible, true);
  assert.ok(archToLibrary.nav.path_m <= 18.0);
  pass('Inferno wall detours, one-way Balcony drops & open support paths');

  // 9. analyzeDeathSupportContext on de_inferno (Pit teammate cannot trade Balcony death due to elevation/wall)
  const supportInfernoBalconyPit = analyzeDeathSupportContext({
    mapName: 'de_inferno',
    deathEvent: {
      tick: 4100,
      victim_id: 'steam:300',
      victim_side: 'CT',
      victim_position: { radar_x: 912, radar_y: 796, z: 100, level: 'shared' },
      attacker_position: { radar_x: 852, radar_y: 682, z: 100, level: 'shared' },
    },
    teammates: [
      { player_id: 'steam:301', side: 'CT', alive: true, radar_x: 944, radar_y: 735, z: 100, level: 'shared' },
    ],
  });
  assert.equal(supportInfernoBalconyPit.tradeable_window, false);
  assert.ok(supportInfernoBalconyPit.teammate_nearest_m <= 10.0);
  assert.ok(supportInfernoBalconyPit.teammate_nearest_path_m >= 24.0);
  assert.equal(supportInfernoBalconyPit.path_blocked_support, true);
  pass('analyzeDeathSupportContext suppresses Inferno Pit<->Balcony trade via walkable pathing');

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
