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
import {
  computeWalkablePath,
  hasNavGrid,
  isRadarPointWalkable,
  isTradePathFeasible,
  loadNavGrid,
  snapRadarPointToWalkable,
} from '../tactical_nav.mjs';
import { analyzeDeathSupportContext } from '../tactical_behavior.mjs';

const __filename = fileURLToPath(import.meta.url);

export function runTacticalNavTests({ quiet = false } = {}) {
  const checks = [];
  const pass = (label, detail = '') => {
    checks.push({ label, detail });
    if (!quiet) console.log(`  [PASS] ${label}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('=== Tactical Nav-Grid & A* Pathfinding Tests (All 9 CS2 Maps: Nuke..Vertigo) ===');

  // 1. Calibration availability & null-safety
  assert.equal(hasNavGrid('de_nuke'), true);
  assert.ok(loadNavGrid('nuke') !== null);
  assert.equal(hasNavGrid('de_mirage'), true);
  assert.ok(loadNavGrid('mirage') !== null);
  assert.equal(hasNavGrid('de_inferno'), true);
  assert.ok(loadNavGrid('inferno') !== null);
  assert.equal(hasNavGrid('de_dust2'), true);
  assert.ok(loadNavGrid('dust2') !== null);
  assert.equal(hasNavGrid('de_ancient'), true);
  assert.ok(loadNavGrid('ancient') !== null);
  assert.equal(hasNavGrid('de_anubis'), true);
  assert.ok(loadNavGrid('anubis') !== null);
  assert.equal(hasNavGrid('de_overpass'), true);
  assert.ok(loadNavGrid('overpass') !== null);
  assert.equal(hasNavGrid('de_train'), true);
  assert.ok(loadNavGrid('train') !== null);
  assert.equal(hasNavGrid('de_vertigo'), true);
  assert.ok(loadNavGrid('vertigo') !== null);
  assert.equal(hasNavGrid('de_custom_uncalibrated'), false);
  const uncalNull = computeWalkablePath('de_custom_uncalibrated', { x: 0, y: 0, z: 0 }, { x: 100, y: 200, z: 0 });
  assert.equal(uncalNull.available, false);
  assert.equal(uncalNull.path_m, null);
  assert.equal(uncalNull.reachable, null);
  const missingZNull = computeWalkablePath('de_nuke', { radar_x: 515, radar_y: 595 }, { radar_x: 585, radar_y: 540, level: 'upper' });
  assert.equal(missingZNull.available, false);
  assert.equal(missingZNull.reason, 'missing_z_level');
  const missingTrainZ = computeWalkablePath('de_train', { radar_x: 610, radar_y: 470 }, { radar_x: 380, radar_y: 560, level: 'upper' });
  assert.equal(missingTrainZ.available, false);
  assert.equal(missingTrainZ.reason, 'missing_z_level');
  const missingVertigoZ = computeWalkablePath('de_vertigo', { radar_x: 720, radar_y: 598 }, { radar_x: 565, radar_y: 660, level: 'lower' });
  assert.equal(missingVertigoZ.available, false);
  assert.equal(missingVertigoZ.reason, 'missing_z_level');
  pass('Nav-grid loader (all 9 CS2 maps), uncalibrated fallback & missing-Z null-safety');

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

  // 10. de_dust2 fill=#87888a walls, door slits, one-way Short A->CT drop, Xbox jump & detours (Action 7.1.3)
  const d2Nav = loadNavGrid('de_dust2');
  const d2Cell = (x, y) => d2Nav.layers[0][Math.floor(y / 4) * d2Nav.grid_size + Math.floor(x / 4)];
  for (const [label, x, y] of [
    ['Lower Tunnels jamb N', 444, 392],
    ['Lower Tunnels jamb S', 444, 432],
    ['Upper Tunnels pillar 1', 265, 502],
    ['Upper Tunnels pillar 2', 114, 502],
    ['Upper Tunnels pillar 3', 292, 442],
    ['Upper Tunnels pillar 4', 71, 267],
    ['Upper Tunnels pillar 5', 71, 209],
  ]) {
    assert.equal(d2Cell(x, y), 0, `Expected de_dust2 fill=#87888a block "${label}" (${x},${y}) to be solid`);
  }
  assert.equal(d2Cell(452, 369), 0, 'Mid Doors west leaf must be blocked');
  assert.equal(d2Cell(484, 365), 0, 'Mid Doors east leaf must be blocked');
  assert.equal(d2Cell(468, 366), 1, 'Mid Doors center slit must remain walkable');
  assert.equal(d2Cell(256, 220), 0, 'B Doors north leaf must be blocked');
  assert.equal(d2Cell(264, 244), 0, 'B Doors south leaf must be blocked');
  assert.equal(d2Cell(262, 234), 1, 'B Doors center slit must remain walkable');

  const d2LongVsCat = isTradePathFeasible(
    'de_dust2',
    { radar_x: 865, radar_y: 370 },
    { radar_x: 650, radar_y: 365 },
  );
  assert.equal(d2LongVsCat.available, true);
  assert.equal(d2LongVsCat.feasible, false);
  assert.ok(d2LongVsCat.nav.path_m >= 45.0, `Expected Long A<->Short/Cat >= 45m, got ${d2LongVsCat.nav.path_m}`);

  const d2UpperTunnelsVsMid = isTradePathFeasible(
    'de_dust2',
    { radar_x: 220, radar_y: 480 },
    { radar_x: 465, radar_y: 480 },
  );
  assert.equal(d2UpperTunnelsVsMid.feasible, false);
  assert.ok(d2UpperTunnelsVsMid.nav.path_m >= 26.0);

  const d2OutsideLongVsMid = isTradePathFeasible(
    'de_dust2',
    { radar_x: 708, radar_y: 645 },
    { radar_x: 480, radar_y: 620 },
  );
  assert.equal(d2OutsideLongVsMid.feasible, false);
  assert.ok(d2OutsideLongVsMid.nav.path_m >= 26.0);

  const d2ShortDropCt = computeWalkablePath(
    'de_dust2',
    { radar_x: 645, radar_y: 250 },
    { radar_x: 600, radar_y: 220 },
  );
  assert.equal(d2ShortDropCt.reachable, true);
  assert.ok(d2ShortDropCt.path_m <= 14.0, `Expected Short A->CT drop <= 14m, got ${d2ShortDropCt.path_m}`);
  assert.ok(d2ShortDropCt.used_portals.includes('dust2_short_a_drop_ct'));

  const d2CtToShort = computeWalkablePath(
    'de_dust2',
    { radar_x: 600, radar_y: 220 },
    { radar_x: 645, radar_y: 250 },
  );
  assert.equal(d2CtToShort.reachable, true);
  assert.ok(d2CtToShort.path_m >= 24.0, `Expected CT->Short rotation >= 24m, got ${d2CtToShort.path_m}`);
  assert.ok(!d2CtToShort.used_portals.includes('dust2_short_a_drop_ct'));

  const d2MidDoorsSlit = isTradePathFeasible(
    'de_dust2',
    { radar_x: 460, radar_y: 390 },
    { radar_x: 460, radar_y: 290 },
  );
  assert.equal(d2MidDoorsSlit.feasible, true);
  assert.ok(d2MidDoorsSlit.nav.path_m <= 14.0);

  const d2BDoorsSlit = isTradePathFeasible(
    'de_dust2',
    { radar_x: 215, radar_y: 200 },
    { radar_x: 310, radar_y: 220 },
  );
  assert.equal(d2BDoorsSlit.feasible, true);
  assert.ok(d2BDoorsSlit.nav.path_m <= 16.0);

  const d2XboxJump = computeWalkablePath(
    'de_dust2',
    { radar_x: 476, radar_y: 412 },
    { radar_x: 524, radar_y: 412 },
  );
  assert.equal(d2XboxJump.reachable, true);
  assert.ok(d2XboxJump.path_m <= 10.0);
  assert.ok(d2XboxJump.used_portals.includes('dust2_xbox_jump_catwalk'));

  const d2CtToASite = computeWalkablePath(
    'de_dust2',
    { radar_x: 600, radar_y: 220 },
    { radar_x: 820, radar_y: 150 },
  );
  assert.equal(d2CtToASite.reachable, true);
  assert.ok(d2CtToASite.path_m <= 60.0, `Expected CT Spawn->A Site via Elevator <= 60m, got ${d2CtToASite.path_m}`);
  assert.ok(d2CtToASite.used_portals.includes('dust2_ct_underpass_elevator'));
  pass('Dust2 fill=#87888a blocks, Mid/B Door slits, Short A->CT drop, Xbox jump & wall detours');

  // 11. analyzeDeathSupportContext on de_dust2 (CT Spawn mate cannot trade Short A death; open Long Doors trade works)
  const supportD2ShortCt = analyzeDeathSupportContext({
    mapName: 'de_dust2',
    deathEvent: {
      tick: 5100,
      victim_id: 'steam:400',
      victim_side: 'CT',
      victim_position: { radar_x: 645, radar_y: 250, z: 0, level: 'shared' },
      attacker_position: { radar_x: 650, radar_y: 314, z: 0, level: 'shared' },
    },
    teammates: [
      { player_id: 'steam:401', side: 'CT', alive: true, radar_x: 600, radar_y: 220, z: -120, level: 'shared' },
    ],
  });
  assert.equal(supportD2ShortCt.tradeable_window, false);
  assert.ok(supportD2ShortCt.teammate_nearest_m <= 8.0);
  assert.ok(supportD2ShortCt.teammate_nearest_path_m >= 24.0);
  assert.equal(supportD2ShortCt.path_blocked_support, true);

  const supportD2LongDoors = analyzeDeathSupportContext({
    mapName: 'de_dust2',
    deathEvent: {
      tick: 5200,
      victim_id: 'steam:402',
      victim_side: 'T',
      victim_position: { radar_x: 780, radar_y: 550, z: 0, level: 'shared' },
      attacker_position: { radar_x: 840, radar_y: 480, z: 0, level: 'shared' },
    },
    teammates: [
      { player_id: 'steam:403', side: 'T', alive: true, radar_x: 708, radar_y: 585, z: 0, level: 'shared' },
    ],
  });
  assert.equal(supportD2LongDoors.tradeable_window, true);
  assert.ok(supportD2LongDoors.teammate_nearest_path_m <= 14.0);
  assert.equal(supportD2LongDoors.path_blocked_support, false);
  pass('analyzeDeathSupportContext suppresses Dust2 CT<->Short trade & preserves open Long Doors trade');

  // 12. de_ancient solid obstacles, B Site central pillar detour, wall detours & open support paths (Action 7.1.4)
  const ancNav = loadNavGrid('de_ancient');
  const ancCell = (x, y) => ancNav.layers[0][Math.floor(y / 4) * ancNav.grid_size + Math.floor(x / 4)];
  for (const [label, x, y] of [
    ['B Site pillar', 752, 418],
    ['A Default stack', 344, 270],
    ['A West crate', 235, 252],
    ['T Spawn boxes', 490, 848],
    ['Mid/Elbow box', 524, 582],
  ]) {
    assert.equal(ancCell(x, y), 0, `Expected de_ancient obstacle "${label}" (${x},${y}) to be solid`);
  }

  const ancBPillar = computeWalkablePath(
    'de_ancient',
    { radar_x: 728, radar_y: 416 },
    { radar_x: 780, radar_y: 416 },
  );
  assert.equal(ancBPillar.available, true);
  assert.equal(ancBPillar.reachable, true);
  assert.ok(ancBPillar.path_m / ancBPillar.straight_m >= 1.2, `Expected B Site pillar detour ratio >= 1.2, got ${(ancBPillar.path_m / ancBPillar.straight_m).toFixed(2)}`);

  for (const [label, from, to, minPathM] of [
    ['Temple<->A Site', { radar_x: 380, radar_y: 156 }, { radar_x: 360, radar_y: 220 }, 24.0],
    ['Donut<->A Site', { radar_x: 488, radar_y: 268 }, { radar_x: 364, radar_y: 268 }, 26.0],
    ['Mid<->Cave', { radar_x: 532, radar_y: 480 }, { radar_x: 668, radar_y: 480 }, 32.0],
    ['A Main<->Donut', { radar_x: 312, radar_y: 340 }, { radar_x: 488, radar_y: 340 }, 35.0],
    ['Donut<->Cave', { radar_x: 488, radar_y: 380 }, { radar_x: 680, radar_y: 380 }, 45.0],
    ['Elbow<->Water', { radar_x: 476, radar_y: 520 }, { radar_x: 400, radar_y: 740 }, 35.0],
  ]) {
    const res = isTradePathFeasible('de_ancient', from, to);
    assert.equal(res.available, true, `${label} must be available`);
    assert.equal(res.feasible, false, `${label} must not be trade-feasible through wall`);
    assert.ok(res.nav.path_m >= minPathM, `Expected ${label} >= ${minPathM}m, got ${res.nav.path_m}`);
  }

  for (const [label, from, to, maxPathM] of [
    ['Cave Entry<->B Site', { radar_x: 730, radar_y: 480 }, { radar_x: 784, radar_y: 412 }, 14.0],
    ['A Main<->A Site', { radar_x: 312, radar_y: 340 }, { radar_x: 300, radar_y: 268 }, 12.0],
    ['Mid<->Elbow', { radar_x: 488, radar_y: 480 }, { radar_x: 476, radar_y: 520 }, 8.0],
  ]) {
    const res = isTradePathFeasible('de_ancient', from, to);
    assert.equal(res.feasible, true, `${label} must be trade-feasible`);
    assert.ok(res.nav.path_m <= maxPathM, `Expected ${label} <= ${maxPathM}m, got ${res.nav.path_m}`);
  }
  pass('Ancient 5 solid obstacles, B Site pillar detour, 6 wall detours & open support paths');

  // 13. analyzeDeathSupportContext on de_ancient (Temple<->A Site blocked; A Main<->A Site open)
  const supportAncTempleSite = analyzeDeathSupportContext({
    mapName: 'de_ancient',
    deathEvent: {
      tick: 6100,
      victim_id: 'steam:500',
      victim_side: 'CT',
      victim_position: { radar_x: 360, radar_y: 220, z: 0, level: 'shared' },
      attacker_position: { radar_x: 300, radar_y: 268, z: 0, level: 'shared' },
    },
    teammates: [
      { player_id: 'steam:501', side: 'CT', alive: true, radar_x: 380, radar_y: 156, z: 0, level: 'shared' },
    ],
  });
  assert.equal(supportAncTempleSite.tradeable_window, false);
  assert.ok(supportAncTempleSite.teammate_nearest_m <= 10.0);
  assert.ok(supportAncTempleSite.teammate_nearest_path_m >= 24.0);
  assert.equal(supportAncTempleSite.path_blocked_support, true);

  const supportAncAMainSite = analyzeDeathSupportContext({
    mapName: 'de_ancient',
    deathEvent: {
      tick: 6200,
      victim_id: 'steam:502',
      victim_side: 'CT',
      victim_position: { radar_x: 300, radar_y: 268, z: 0, level: 'shared' },
      attacker_position: { radar_x: 280, radar_y: 230, z: 0, level: 'shared' },
    },
    teammates: [
      { player_id: 'steam:503', side: 'CT', alive: true, radar_x: 312, radar_y: 340, z: 0, level: 'shared' },
    ],
  });
  assert.equal(supportAncAMainSite.tradeable_window, true);
  assert.ok(supportAncAMainSite.teammate_nearest_path_m <= 12.0);
  assert.equal(supportAncAMainSite.path_blocked_support, false);
  pass('analyzeDeathSupportContext suppresses Ancient Temple<->A Site trade & preserves open A Main<->A Site trade');

  // 14. de_anubis solid pillars/crates, Mid Door slit, wall detours & open support paths (Action 7.1.5)
  const anuNav = loadNavGrid('de_anubis');
  const anuCell = (x, y) => anuNav.layers[0][Math.floor(y / 4) * anuNav.grid_size + Math.floor(x / 4)];
  for (const [label, x, y] of [
    ['A Site fountain pillar', 763, 273],
    ['A Site east pillar', 848, 299],
    ['B Site central pillar', 335, 506],
    ['B Site south column', 315, 568],
    ['B/Canal column', 381, 506],
    ['Mid/Connector block', 544, 568],
    ['Mid upper block', 548, 506],
    ['A Main diamond crate', 723, 348],
    ['Connector box', 641, 613],
  ]) {
    assert.equal(anuCell(x, y), 0, `Expected de_anubis obstacle "${label}" (${x},${y}) to be solid`);
  }
  assert.equal(anuCell(566, 563), 0, 'Anubis Mid Door left leaf must be blocked');
  assert.equal(anuCell(598, 563), 0, 'Anubis Mid Door right leaf must be blocked');
  assert.equal(anuCell(583, 563), 1, 'Anubis Mid Door center slit must remain walkable');

  const anuAPillar = computeWalkablePath('de_anubis', { radar_x: 736, radar_y: 273 }, { radar_x: 792, radar_y: 273 });
  assert.equal(anuAPillar.reachable, true);
  assert.ok(anuAPillar.path_m / anuAPillar.straight_m >= 1.2, `Expected A Site pillar detour ratio >= 1.2`);

  const anuBPillar = computeWalkablePath('de_anubis', { radar_x: 300, radar_y: 506 }, { radar_x: 368, radar_y: 506 });
  assert.equal(anuBPillar.reachable, true);
  assert.ok(anuBPillar.path_m / anuBPillar.straight_m >= 1.18, `Expected B Site pillar detour ratio >= 1.18`);

  for (const [label, from, to, minPathM] of [
    ['A Main/Boat<->Mid', { radar_x: 710, radar_y: 480 }, { radar_x: 580, radar_y: 480 }, 35.0],
    ['A Main<->Mid', { radar_x: 710, radar_y: 520 }, { radar_x: 580, radar_y: 520 }, 28.0],
    ['B Main<->Canal', { radar_x: 305, radar_y: 640 }, { radar_x: 425, radar_y: 625 }, 36.0],
    ['Temple<->Mid', { radar_x: 320, radar_y: 394 }, { radar_x: 496, radar_y: 432 }, 28.0],
    ['Heaven<->CT Spawn', { radar_x: 691, radar_y: 366 }, { radar_x: 496, radar_y: 220 }, 36.0],
    ['Mid<->Mid North', { radar_x: 530, radar_y: 540 }, { radar_x: 496, radar_y: 432 }, 38.0],
  ]) {
    const res = isTradePathFeasible('de_anubis', from, to);
    assert.equal(res.available, true, `${label} must be available`);
    assert.equal(res.feasible, false, `${label} must not be trade-feasible through wall`);
    assert.ok(res.nav.path_m >= minPathM, `Expected ${label} >= ${minPathM}m, got ${res.nav.path_m}`);
  }

  for (const [label, from, to, maxPathM] of [
    ['Mid Door slit', { radar_x: 583, radar_y: 536 }, { radar_x: 583, radar_y: 592 }, 9.0],
    ['Canal<->Connector', { radar_x: 485, radar_y: 618 }, { radar_x: 595, radar_y: 615 }, 16.0],
    ['B Site<->Back B', { radar_x: 270, radar_y: 548 }, { radar_x: 188, radar_y: 548 }, 15.0],
    ['Bridge<->Canal', { radar_x: 508, radar_y: 704 }, { radar_x: 476, radar_y: 617 }, 16.0],
  ]) {
    const res = isTradePathFeasible('de_anubis', from, to);
    assert.equal(res.feasible, true, `${label} must be trade-feasible`);
    assert.ok(res.nav.path_m <= maxPathM, `Expected ${label} <= ${maxPathM}m, got ${res.nav.path_m}`);
  }
  pass('Anubis 9 solid obstacles, Mid Door slit, A/B pillar detours, 6 wall detours & open support paths');

  // 15. analyzeDeathSupportContext on de_anubis (Mid<->MidN blocked purely by nav-grid; B Site<->Back B open)
  const supportAnuMidNorth = analyzeDeathSupportContext({
    mapName: 'de_anubis',
    deathEvent: {
      tick: 7100,
      victim_id: 'steam:600',
      victim_side: 'CT',
      victim_position: { radar_x: 520, radar_y: 480, z: 0, level: 'shared' },
      attacker_position: { radar_x: 520, radar_y: 500, z: 0, level: 'shared' },
    },
    teammates: [
      { player_id: 'steam:601', side: 'CT', alive: true, radar_x: 496, radar_y: 432, z: 0, level: 'shared' },
    ],
  });
  assert.equal(supportAnuMidNorth.tradeable_window, false);
  assert.ok(supportAnuMidNorth.teammate_nearest_m <= 8.0);
  assert.ok(supportAnuMidNorth.teammate_nearest_path_m >= 38.0);
  assert.equal(supportAnuMidNorth.path_blocked_support, true);

  const supportAnuBackB = analyzeDeathSupportContext({
    mapName: 'de_anubis',
    deathEvent: {
      tick: 7200,
      victim_id: 'steam:602',
      victim_side: 'CT',
      victim_position: { radar_x: 270, radar_y: 548, z: 0, level: 'shared' },
      attacker_position: { radar_x: 310, radar_y: 580, z: 0, level: 'shared' },
    },
    teammates: [
      { player_id: 'steam:603', side: 'CT', alive: true, radar_x: 188, radar_y: 548, z: 0, level: 'shared' },
    ],
  });
  assert.equal(supportAnuBackB.tradeable_window, true);
  assert.ok(supportAnuBackB.teammate_nearest_path_m <= 15.0);
  assert.equal(supportAnuBackB.path_blocked_support, false);
  pass('analyzeDeathSupportContext suppresses Anubis Mid<->MidN trade via nav-grid & preserves open B Site<->Back B trade');

  // 16. de_overpass HD PNG raster, Heaven railing seal, z_min one-way drop, A Site Dice/Truck block & wall detours (Action 7.1.6)
  const ovpNav = loadNavGrid('de_overpass');
  const ovpCell = (x, y) => ovpNav.layers[0][Math.floor(y / 4) * ovpNav.grid_size + Math.floor(x / 4)];
  for (const [label, x, y] of [
    ['Heaven front railing center', 640, 250],
    ['Heaven front railing east', 700, 250],
    ['A Site Dice/Truck', 516, 218],
    ['B Site pillar (alpha<180)', 750, 330],
  ]) {
    assert.equal(ovpCell(x, y), 0, `Expected de_overpass obstacle "${label}" (${x},${y}) to be solid`);
  }
  assert.equal(ovpCell(620, 235), 1, 'Overpass Heaven portal source must remain walkable');
  assert.equal(ovpCell(670, 320), 1, 'Overpass B Site drop target must remain walkable');
  assert.equal(ovpCell(491, 206), 1, 'Overpass A Site checkpoint must remain walkable');

  const ovpDropHigh = computeWalkablePath(
    'de_overpass',
    { radar_x: 620, radar_y: 235, z: 320, level: 'shared' },
    { radar_x: 670, radar_y: 320, z: 70, level: 'shared' },
  );
  assert.equal(ovpDropHigh.reachable, true);
  assert.ok(ovpDropHigh.path_m <= 8.0, `Expected Heaven (z=320) drop <= 8m, got ${ovpDropHigh.path_m}`);
  assert.ok(ovpDropHigh.used_portals.includes('overpass_heaven_drop'));

  const ovpDropLow = computeWalkablePath(
    'de_overpass',
    { radar_x: 620, radar_y: 235, z: 70, level: 'shared' },
    { radar_x: 670, radar_y: 320, z: 70, level: 'shared' },
  );
  assert.equal(ovpDropLow.reachable, true);
  assert.ok(ovpDropLow.path_m >= 32.0, `Expected low-Z (z=70) Heaven gate detour >= 32m, got ${ovpDropLow.path_m}`);
  assert.ok(!ovpDropLow.used_portals.includes('overpass_heaven_drop'));

  const ovpReverse = computeWalkablePath(
    'de_overpass',
    { radar_x: 670, radar_y: 320, z: 70, level: 'shared' },
    { radar_x: 620, radar_y: 235, z: 320, level: 'shared' },
  );
  assert.equal(ovpReverse.reachable, true);
  assert.ok(ovpReverse.path_m >= 32.0, `Expected B Site -> Heaven forced CT rotation >= 32m, got ${ovpReverse.path_m}`);
  assert.ok(!ovpReverse.used_portals.includes('overpass_heaven_drop'));

  const ovpTruck = computeWalkablePath('de_overpass', { radar_x: 498, radar_y: 218 }, { radar_x: 534, radar_y: 218 });
  assert.equal(ovpTruck.reachable, true);
  assert.ok(ovpTruck.detour_ratio >= 1.3, `Expected A Site Dice/Truck detour ratio >= 1.3, got ${ovpTruck.detour_ratio}`);

  for (const [label, from, to, minPathM] of [
    ['Long A<->Bathrooms', { radar_x: 290, radar_y: 348 }, { radar_x: 427, radar_y: 370 }, 40.0],
    ['Water<->Connector Upper', { radar_x: 646, radar_y: 529 }, { radar_x: 465, radar_y: 410 }, 28.0],
    ['Monster<->B Site', { radar_x: 804, radar_y: 558 }, { radar_x: 721, radar_y: 349 }, 32.0],
    ['Monster<->ABC/CT', { radar_x: 804, radar_y: 558 }, { radar_x: 780, radar_y: 290 }, 32.0],
  ]) {
    const res = isTradePathFeasible('de_overpass', from, to);
    assert.equal(res.available, true, `${label} must be available`);
    assert.equal(res.feasible, false, `${label} must not be trade-feasible through wall`);
    assert.ok(res.nav.path_m >= minPathM, `Expected ${label} >= ${minPathM}m, got ${res.nav.path_m}`);
  }

  for (const [label, from, to, maxPathM] of [
    ['Short<->Water', { radar_x: 645, radar_y: 455 }, { radar_x: 646, radar_y: 529 }, 12.0],
    ['Graffiti<->B Site', { radar_x: 614, radar_y: 364 }, { radar_x: 721, radar_y: 349 }, 18.0],
  ]) {
    const res = isTradePathFeasible('de_overpass', from, to);
    assert.equal(res.feasible, true, `${label} must be trade-feasible`);
    assert.ok(res.nav.path_m <= maxPathM, `Expected ${label} <= ${maxPathM}m, got ${res.nav.path_m}`);
  }
  pass('Overpass HD PNG, Heaven railing seal, z_min one-way drop, A Site Dice/Truck detour & 4 wall detours');

  // 17. analyzeDeathSupportContext on de_overpass (Long A<->Bathrooms blocked via nav-grid; Short<->Water open)
  const supportOvpLongBath = analyzeDeathSupportContext({
    mapName: 'de_overpass',
    deathEvent: {
      tick: 8100,
      victim_id: 'steam:700',
      victim_side: 'CT',
      victim_position: { radar_x: 315, radar_y: 348, z: 300, level: 'shared' },
      attacker_position: { radar_x: 260, radar_y: 340, z: 300, level: 'shared' },
    },
    teammates: [
      { player_id: 'steam:701', side: 'CT', alive: true, radar_x: 375, radar_y: 356, z: 300, level: 'shared' },
    ],
  });
  assert.equal(supportOvpLongBath.tradeable_window, false);
  assert.ok(supportOvpLongBath.teammate_nearest_m <= 10.0);
  assert.ok(supportOvpLongBath.teammate_nearest_path_m >= 38.0);
  assert.equal(supportOvpLongBath.path_blocked_support, true);

  const supportOvpShortWater = analyzeDeathSupportContext({
    mapName: 'de_overpass',
    deathEvent: {
      tick: 8200,
      victim_id: 'steam:702',
      victim_side: 'T',
      victim_position: { radar_x: 645, radar_y: 455, z: 100, level: 'shared' },
      attacker_position: { radar_x: 690, radar_y: 400, z: 100, level: 'shared' },
    },
    teammates: [
      { player_id: 'steam:703', side: 'T', alive: true, radar_x: 646, radar_y: 529, z: 100, level: 'shared' },
    ],
  });
  assert.equal(supportOvpShortWater.tradeable_window, true);
  assert.ok(supportOvpShortWater.teammate_nearest_path_m <= 12.0);
  assert.equal(supportOvpShortWater.path_blocked_support, false);
  pass('analyzeDeathSupportContext suppresses Overpass Long A<->Bathrooms trade via nav-grid & preserves open Short<->Water trade');

  // 18. de_train 2-layer HD PNG (alphaMin: 245), 7 solid train cars, Popdog drop vs ladder & cross-deck portals (Action 7.1.7)
  const trnNav = loadNavGrid('de_train');
  assert.equal(trnNav.is_multi_level, true);
  const trnCell = (lvl, x, y) => trnNav.layers[trnNav.layerIdxByName.get(lvl)][Math.floor(y / 4) * trnNav.grid_size + Math.floor(x / 4)];
  for (const [label, x, y] of [
    ['A Site Red tilted train', 538, 444],
    ['A Site Yellow train', 698, 396],
    ['A Site Default train', 662, 536],
    ['B Site Blue train', 548, 764],
    ['B Site Red train', 706, 756],
    ['B Site Yellow train', 556, 826],
    ['B Site Orange train', 628, 890],
  ]) {
    assert.equal(trnCell('upper', x, y), 0, `Expected de_train upper "${label}" (${x},${y}) to be solid`);
    assert.equal(trnCell('lower', x, y), 0, `Expected de_train lower "${label}" (${x},${y}) to be solid`);
  }

  const trnARed = computeWalkablePath('de_train', { radar_x: 530, radar_y: 416, z: 40 }, { radar_x: 545, radar_y: 472, z: 40 });
  assert.equal(trnARed.reachable, true);
  assert.ok(trnARed.detour_ratio >= 2.0, `Expected A Red tilted train detour >= 2.0x, got ${trnARed.detour_ratio}`);

  const trnPopDrop = computeWalkablePath(
    'de_train',
    { radar_x: 380, radar_y: 560, z: 40, level: 'upper' },
    { radar_x: 390, radar_y: 590, z: -140, level: 'lower' },
  );
  assert.equal(trnPopDrop.reachable, true);
  assert.equal(trnPopDrop.cross_deck, true);
  assert.ok(trnPopDrop.used_portals.includes('train_popdog_drop'));
  assert.ok(trnPopDrop.path_m <= 4.5);

  const trnPopLadder = computeWalkablePath(
    'de_train',
    { radar_x: 390, radar_y: 590, z: -140, level: 'lower' },
    { radar_x: 380, radar_y: 560, z: 40, level: 'upper' },
  );
  assert.equal(trnPopLadder.reachable, true);
  assert.ok(trnPopLadder.used_portals.includes('train_popdog_ladder'));
  assert.ok(trnPopLadder.path_m > trnPopDrop.path_m * 2.0, 'Popdog ladder climb must cost more than drop');

  const trnBRamp = computeWalkablePath(
    'de_train',
    { radar_x: 630, radar_y: 610, z: 40, level: 'upper' },
    { radar_x: 320, radar_y: 760, z: -140, level: 'lower' },
  );
  assert.equal(trnBRamp.reachable, true);
  assert.equal(trnBRamp.cross_deck, true);
  assert.ok(trnBRamp.used_portals.includes('train_b_upper_lower_ramp'));

  const trnRoofBlock = computeWalkablePath(
    'de_train',
    { radar_x: 610, radar_y: 470, z: 40, level: 'upper' },
    { radar_x: 380, radar_y: 560, z: 40, level: 'upper' },
  );
  assert.equal(trnRoofBlock.reachable, true);
  assert.ok(trnRoofBlock.path_m >= 60.0, `Expected A Site->Popdog upper roof-blocked detour >= 60m, got ${trnRoofBlock.path_m}`);

  const trnAMainTAlley = computeWalkablePath(
    'de_train',
    { radar_x: 412, radar_y: 410, z: 40, level: 'upper' },
    { radar_x: 520, radar_y: 130, z: 40, level: 'upper' },
  );
  assert.ok(trnAMainTAlley.path_m >= 40.0);
  pass('Train 2-layer HD PNG (alphaMin: 245), 7 solid train cars, Popdog drop vs ladder & roof isolation');

  // 19. analyzeDeathSupportContext on de_train (solid train cars suppress false trades; Back B<->B Site open)
  const supportTrnADefault = analyzeDeathSupportContext({
    mapName: 'de_train',
    deathEvent: {
      tick: 9100,
      victim_id: 'steam:800',
      victim_side: 'CT',
      victim_position: { radar_x: 662, radar_y: 506, z: 40, level: 'upper' },
      attacker_position: { radar_x: 580, radar_y: 480, z: 40, level: 'upper' },
    },
    teammates: [
      { player_id: 'steam:801', side: 'CT', alive: true, radar_x: 662, radar_y: 566, z: 40, level: 'upper' },
    ],
  });
  assert.equal(supportTrnADefault.tradeable_window, false);
  assert.ok(supportTrnADefault.teammate_nearest_m <= 8.0);
  assert.ok(supportTrnADefault.teammate_nearest_path_m >= 16.5);
  assert.equal(supportTrnADefault.path_blocked_support, true);

  const supportTrnBackB = analyzeDeathSupportContext({
    mapName: 'de_train',
    deathEvent: {
      tick: 9200,
      victim_id: 'steam:802',
      victim_side: 'CT',
      victim_position: { radar_x: 790, radar_y: 860, z: 40, level: 'upper' },
      attacker_position: { radar_x: 680, radar_y: 830, z: 40, level: 'upper' },
    },
    teammates: [
      { player_id: 'steam:803', side: 'CT', alive: true, radar_x: 720, radar_y: 840, z: 40, level: 'upper' },
    ],
  });
  assert.equal(supportTrnBackB.tradeable_window, true);
  assert.ok(supportTrnBackB.teammate_nearest_path_m <= 10.0);
  assert.equal(supportTrnBackB.path_blocked_support, false);
  pass('analyzeDeathSupportContext suppresses Train A Default train trade via nav-grid & preserves open Back B<->B Site trade');

  // 20. de_vertigo 2-layer HD PNG (pixelMaskFn), void seals, cross-deck portals & wall/abyss detours (Action 7.1.8)
  const vtgNav = loadNavGrid('de_vertigo');
  assert.equal(vtgNav.is_multi_level, true);
  const vtgCell = (lvl, x, y) => vtgNav.layers[vtgNav.layerIdxByName.get(lvl)][Math.floor(y / 4) * vtgNav.grid_size + Math.floor(x / 4)];
  assert.equal(vtgCell('upper', 410, 740), 0, 'Upper deck must exclude lower-floor T Spawn purple drawing');
  assert.equal(vtgCell('upper', 475, 620), 0, 'Upper elevator car shaft void must be blocked');
  assert.equal(vtgCell('lower', 495, 510), 0, 'Lower pitch-black elevator shaft hole must be blocked');
  assert.equal(vtgCell('lower', 410, 740), 1, 'Lower deck T Spawn dark-purple floor must remain walkable');
  assert.equal(vtgCell('lower', 430, 490), 1, 'Lower deck Lower Mid dark-purple floor must remain walkable');

  const vtgARamp = computeWalkablePath(
    'de_vertigo',
    { radar_x: 720, radar_y: 598, z: 11800, level: 'upper' },
    { radar_x: 565, radar_y: 660, z: 11480, level: 'lower' },
  );
  assert.equal(vtgARamp.reachable, true);
  assert.equal(vtgARamp.cross_deck, true);
  assert.ok(vtgARamp.used_portals.includes('vertigo_a_ramp'));
  assert.ok(vtgARamp.path_m >= 22.0, `Expected A Site<->Lower A Ramp >= 22m, got ${vtgARamp.path_m}`);

  const vtgBStairs = computeWalkablePath(
    'de_vertigo',
    { radar_x: 227, radar_y: 243, z: 11800, level: 'upper' },
    { radar_x: 190, radar_y: 450, z: 11480, level: 'lower' },
  );
  assert.equal(vtgBStairs.reachable, true);
  assert.equal(vtgBStairs.cross_deck, true);
  assert.ok(vtgBStairs.used_portals.includes('vertigo_b_stairs'));

  const vtgAbyssGap = computeWalkablePath(
    'de_vertigo',
    { radar_x: 540, radar_y: 520, z: 11800, level: 'upper' },
    { radar_x: 420, radar_y: 520, z: 11800, level: 'upper' },
  );
  assert.equal(vtgAbyssGap.reachable, true);
  assert.ok(vtgAbyssGap.straight_m <= 14.0 && vtgAbyssGap.path_m >= 34.0);

  const vtgBMid = computeWalkablePath(
    'de_vertigo',
    { radar_x: 227, radar_y: 243, z: 11800, level: 'upper' },
    { radar_x: 420, radar_y: 380, z: 11800, level: 'upper' },
  );
  assert.ok(vtgBMid.path_m >= 28.0);

  const vtgAElev = computeWalkablePath(
    'de_vertigo',
    { radar_x: 720, radar_y: 598, z: 11800, level: 'upper' },
    { radar_x: 575, radar_y: 390, z: 11800, level: 'upper' },
  );
  assert.ok(vtgAElev.path_m >= 28.0);

  const vtgLowerMidBMain = computeWalkablePath(
    'de_vertigo',
    { radar_x: 430, radar_y: 490, z: 11480, level: 'lower' },
    { radar_x: 240, radar_y: 560, z: 11480, level: 'lower' },
  );
  assert.ok(vtgLowerMidBMain.path_m >= 22.0);
  pass('Vertigo 2-layer HD PNG (pixelMaskFn), void seals, A Ramp/B Stairs portals & wall/abyss detours');

  // 21. analyzeDeathSupportContext on de_vertigo (B Site<->Mid divider blocked via nav-grid; B Site<->B Site E open)
  const supportVtgBMid = analyzeDeathSupportContext({
    mapName: 'de_vertigo',
    deathEvent: {
      tick: 10100,
      victim_id: 'steam:900',
      victim_side: 'CT',
      victim_position: { radar_x: 240, radar_y: 350, z: 11800, level: 'upper' },
      attacker_position: { radar_x: 240, radar_y: 400, z: 11800, level: 'upper' },
    },
    teammates: [
      { player_id: 'steam:901', side: 'CT', alive: true, radar_x: 320, radar_y: 350, z: 11800, level: 'upper' },
    ],
  });
  assert.equal(supportVtgBMid.tradeable_window, false);
  assert.ok(supportVtgBMid.teammate_nearest_m <= 10.0);
  assert.ok(supportVtgBMid.teammate_nearest_path_m >= 32.0);
  assert.equal(supportVtgBMid.path_blocked_support, true);

  const supportVtgBSiteOpen = analyzeDeathSupportContext({
    mapName: 'de_vertigo',
    deathEvent: {
      tick: 10200,
      victim_id: 'steam:902',
      victim_side: 'CT',
      victim_position: { radar_x: 227, radar_y: 243, z: 11800, level: 'upper' },
      attacker_position: { radar_x: 258, radar_y: 324, z: 11800, level: 'upper' },
    },
    teammates: [
      { player_id: 'steam:903', side: 'CT', alive: true, radar_x: 330, radar_y: 240, z: 11800, level: 'upper' },
    ],
  });
  assert.equal(supportVtgBSiteOpen.tradeable_window, true);
  assert.ok(supportVtgBSiteOpen.teammate_nearest_path_m <= 12.0);
  assert.equal(supportVtgBSiteOpen.path_blocked_support, false);
  pass('analyzeDeathSupportContext suppresses Vertigo B Site<->Mid trade via nav-grid & preserves open B Site trade');

  // 22. Lightweight isRadarPointWalkable & snapRadarPointToWalkable across all 9 maps + null-safety (v8.0 Action 2.1.1)
  const missingGridCheck = isRadarPointWalkable('de_custom_uncalibrated', { x: 500, y: 500 });
  assert.equal(missingGridCheck.available, false);
  assert.equal(missingGridCheck.walkable, null);
  assert.deepEqual(snapRadarPointToWalkable('de_custom_uncalibrated', { x: 500, y: 500 }), {
    ok: false,
    reason: 'NO_NAV_GRID',
    distPx: null,
  });
  assert.equal(isRadarPointWalkable('de_mirage', null).available, false);
  assert.equal(isRadarPointWalkable('de_mirage', null).walkable, null);
  assert.equal(isRadarPointWalkable('de_mirage', { x: NaN, y: 500 }).walkable, null);
  assert.equal(snapRadarPointToWalkable('de_mirage', { x: NaN, y: 500 }).ok, false);

  const oobCheck = isRadarPointWalkable('de_mirage', { x: -10, y: 500 });
  assert.equal(oobCheck.available, true);
  assert.equal(oobCheck.walkable, false);
  assert.equal(oobCheck.byte, 0);
  const oobSnap = snapRadarPointToWalkable('de_mirage', { radarX: 1025, radarY: 500 });
  assert.equal(oobSnap.ok, false);
  assert.equal(oobSnap.reason, 'OUT_OF_MAP_BOUNDS');
  assert.equal(oobSnap.distPx, null);

  const walkSnapCases = [
    ['de_nuke', { x: 495, y: 600 }, { x: 495, y: 608 }, { x: 20, y: 20 }, 'upper'],
    ['de_mirage', { x: 498, y: 740 }, { x: 506, y: 748 }, { x: 20, y: 20 }, 'upper'],
    ['de_inferno', { x: 580, y: 350 }, { x: 620, y: 350 }, { x: 20, y: 20 }, 'upper'],
    ['de_dust2', { x: 468, y: 366 }, { x: 452, y: 369 }, { x: 20, y: 20 }, 'upper'],
    ['de_ancient', { x: 784, y: 412 }, { x: 752, y: 418 }, { x: 20, y: 20 }, 'upper'],
    ['de_anubis', { x: 583, y: 563 }, { x: 566, y: 563 }, { x: 20, y: 20 }, 'upper'],
    ['de_overpass', { x: 620, y: 235 }, { x: 516, y: 218 }, { x: 20, y: 980 }, 'upper'],
    ['de_train', { x: 538, y: 412 }, { x: 538, y: 444 }, { x: 20, y: 20 }, 'upper'],
    ['de_vertigo', { x: 720, y: 598 }, { x: 475, y: 620 }, { x: 20, y: 20 }, 'upper'],
  ];

  for (const [mapName, walkPt, wallPt, voidPt, level] of walkSnapCases) {
    const wRes = isRadarPointWalkable(mapName, walkPt, { level });
    assert.equal(wRes.available, true, `${mapName} walkable check must succeed`);
    assert.equal(wRes.walkable, true, `${mapName} (${walkPt.x},${walkPt.y}) must be walkable`);
    assert.equal(wRes.byte, 1);
    assert.equal(wRes.level, level);

    const noSnap = snapRadarPointToWalkable(mapName, { radar_x: walkPt.x, radar_y: walkPt.y }, { level });
    assert.equal(noSnap.ok, true);
    assert.equal(noSnap.snapped, false);
    assert.equal(noSnap.distPx, 0);
    assert.equal(noSnap.level, level);

    const nwRes = isRadarPointWalkable(mapName, wallPt, { level });
    assert.equal(nwRes.available, true);
    assert.equal(nwRes.walkable, false, `${mapName} (${wallPt.x},${wallPt.y}) must be non-walkable before snap`);
    assert.equal(nwRes.byte, 0);

    const snapped = snapRadarPointToWalkable(mapName, wallPt, { level, maxRadiusPx: 48 });
    assert.equal(snapped.ok, true, `${mapName} near-wall point must snap`);
    assert.equal(snapped.snapped, true);
    assert.equal(snapped.originalX, wallPt.x);
    assert.equal(snapped.originalY, wallPt.y);
    assert.equal(snapped.level, level);
    assert.ok(snapped.distPx > 0 && snapped.distPx <= 48, `${mapName} distPx out of bounds: ${snapped.distPx}`);
    const afterSnap = isRadarPointWalkable(mapName, snapped, { level });
    assert.equal(afterSnap.walkable, true, `${mapName} snapped point must be walkable`);

    const voidSnap = snapRadarPointToWalkable(mapName, voidPt, { level, maxRadiusPx: 48 });
    assert.equal(voidSnap.ok, false, `${mapName} border void must fail snap`);
    assert.equal(voidSnap.reason, 'OUT_OF_WALKABLE_AREA');
    assert.equal(voidSnap.distPx, null);
  }
  pass('v8.0 Action 2.1.1: isRadarPointWalkable & snapRadarPointToWalkable across all 9 CS2 maps, bounds & null-safety');

  // 23. Multi-level portal deck preservation, wall-snap isolation & <0.5ms perf budget (v8.0 Action 2.1.1)
  // Portal points keep exact requested deck even when stacked floors exist on lower/upper
  const nukeRampUpperSnap = snapRadarPointToWalkable('de_nuke', { x: 584, y: 412 }, { level: 'upper' });
  assert.equal(nukeRampUpperSnap.ok, true);
  assert.equal(nukeRampUpperSnap.snapped, false);
  assert.equal(nukeRampUpperSnap.level, 'upper');

  const nukeRampLowerSnap = snapRadarPointToWalkable('de_nuke', { x: 584, y: 412, level: 'lower' });
  assert.equal(nukeRampLowerSnap.ok, true);
  assert.equal(nukeRampLowerSnap.snapped, false);
  assert.equal(nukeRampLowerSnap.level, 'lower');

  // Vertigo T Spawn (410, 740) exists only on lower deck; snapping on upper never silently jumps to lower
  assert.equal(isRadarPointWalkable('de_vertigo', { x: 410, y: 740 }, { level: 'upper' }).walkable, false);
  assert.equal(isRadarPointWalkable('de_vertigo', { x: 410, y: 740 }, { level: 'lower' }).walkable, true);
  const vtgUpperPortalKeep = snapRadarPointToWalkable('de_vertigo', { x: 410, y: 740 }, { level: 'upper', maxRadiusPx: 16 });
  assert.equal(vtgUpperPortalKeep.ok, false);
  assert.equal(vtgUpperPortalKeep.reason, 'OUT_OF_WALKABLE_AREA');

  // Train Popdog portal area (390, 590) preserves lower/upper explicitly
  assert.equal(snapRadarPointToWalkable('de_train', { x: 390, y: 590 }, { level: 'lower' }).level, 'lower');

  // Performance budget DoD: < 0.5ms per call across mixed walkable checks & snaps
  const perfIterations = 1000;
  const tPerfStart = performance.now();
  for (let i = 0; i < perfIterations; i += 1) {
    isRadarPointWalkable('de_nuke', { x: 515, y: 595 }, { level: 'upper' });
    snapRadarPointToWalkable('de_dust2', { x: 452, y: 369 }, { level: 'upper', maxRadiusPx: 48 });
  }
  const perCallMs = (performance.now() - tPerfStart) / (perfIterations * 2);
  assert.ok(perCallMs < 0.5, `Expected < 0.5 ms per call, measured ${perCallMs.toFixed(4)} ms`);
  pass('v8.0 Action 2.1.1: Multi-level portal deck preservation & < 0.5ms performance budget', `${perCallMs.toFixed(4)} ms/call`);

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
