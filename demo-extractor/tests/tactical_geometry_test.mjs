#!/usr/bin/env node
/**
 * MatchMind CS2 — v6.0 Phase 3 Action 3.1.3 Tactical Geometry Unit Tests
 *
 * Verifies:
 *   1. Traversal-safe loading, caching & normalization for all 9 core maps
 *   2. Choke point, entrance, hold & sightline matching (world & radar spaces)
 *   3. Deck-aware smoke occlusion (inside/outside 144u radius, Nuke upper vs lower)
 *   4. Same-deck teammate & radius distance (Nuke A vs B separation, missing z null-safe, ramp dz)
 *   5. Null-safety for missing/invalid/unsupported inputs
 *   6. Self-consistency across all 9 calibrated map_tactics/<map>.json files
 */

import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SUPPORTED_CALLOUT_MAPS } from '../map_callouts.mjs';
import {
  DEFAULT_SMOKE_RADIUS_U,
  UNITS_PER_METER,
  classifyPointTacticalContext,
  clearMapTacticsCache,
  computeSameDeckDistance,
  findBlockingSmokes,
  findMatchingChokePoints,
  findNearestBombsiteEntrance,
  findNearestChokePoint,
  findNearestCommonHold,
  findNearestSameDeckTeammate,
  findSameDeckPlayersWithinRadius,
  isMultiLevelMap,
  isSegmentBlockedByWall,
  isSegmentObscuredBySmoke,
  isSightlineObscuredBySmoke,
  isSmokeBlockingSightline,
  loadMapTactics,
  pointToSegmentDistance,
  resolveDeckLevel,
  toRadarPointWithLevel,
  unitsToMeters,
} from '../tactical_geometry.mjs';

const __filename = fileURLToPath(import.meta.url);

export function runTacticalGeometryTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('\n=== MatchMind CS2 v6.0 — Tactical Geometry Unit Test ===');

  // 1. Safe loading, alias normalization & cache behavior
  clearMapTacticsCache();
  assert.equal(loadMapTactics('../../etc/passwd'), null);
  assert.equal(loadMapTactics('de_cache'), null);
  assert.equal(loadMapTactics(null), null);
  const mir1 = loadMapTactics('mirage');
  const mir2 = loadMapTactics('de_mirage');
  assert.ok(mir1 && mir1 === mir2, 'loadMapTactics should normalize aliases and cache');
  assert.equal(isMultiLevelMap('de_nuke'), true);
  assert.equal(isMultiLevelMap('de_train'), true);
  assert.equal(isMultiLevelMap('de_vertigo'), true);
  assert.equal(isMultiLevelMap('de_inferno'), false);
  assert.equal(isMultiLevelMap('de_anubis'), false);
  pass('Traversal-safe map loading, alias normalization, caching & multi-level flags');

  // 2. Choke, entrance, hold & sightline lookup (world + radar spaces)
  // de_inferno Banana center ~ world (670, 1600) -> radar (562.7, 463.3)
  const infBananaWorld = { x: 670, y: 1600, z: 120 };
  const chokeInf = findNearestChokePoint('de_inferno', infBananaWorld);
  assert.ok(chokeInf && chokeInf.id === 'inferno_banana' && chokeInf.inside_radius === true, `Unexpected choke: ${JSON.stringify(chokeInf)}`);
  assert.equal(findMatchingChokePoints('de_inferno', infBananaWorld).length, 1);

  const farCorner = findNearestChokePoint('de_inferno', { x: 100, y: 900 }, { space: 'radar' });
  assert.equal(farCorner, null, 'strictRadius default must reject points outside choke radius');

  const entMir = findNearestBombsiteEntrance('de_mirage', { x: 620, y: 686 }, { space: 'radar' });
  assert.equal(entMir?.id, 'mirage_ent_a_ramp');

  const holdMirCt = findNearestCommonHold('de_mirage', { x: 386, y: 766 }, { space: 'radar', side: 'CT' });
  assert.equal(holdMirCt?.id, 'mirage_hold_ticket');
  assert.equal(findNearestCommonHold('de_mirage', { x: 386, y: 766 }, { space: 'radar', side: 'T' }), null);

  // World-to-radar conversion for de_nuke upper vs lower
  const nukeUpperPt = toRadarPointWithLevel('de_nuke', { x: 680, y: -760, z: -416 });
  const nukeLowerPt = toRadarPointWithLevel('de_nuke', { x: 680, y: -760, z: -768 });
  const nukeNoZPt = toRadarPointWithLevel('de_nuke', { x: 680, y: -760 });
  assert.equal(nukeUpperPt?.level, 'upper');
  assert.equal(nukeLowerPt?.level, 'lower');
  assert.equal(nukeNoZPt?.level, null);
  assert.equal(resolveDeckLevel('de_nuke', -495), 'upper');
  assert.equal(resolveDeckLevel('de_nuke', -496), 'lower');
  assert.equal(resolveDeckLevel('de_vertigo', 11700), 'upper');
  assert.equal(resolveDeckLevel('de_vertigo', 11699), 'lower');
  assert.equal(resolveDeckLevel('de_train', -50), 'upper');
  assert.equal(resolveDeckLevel('de_train', -51), 'lower');

  // Nuke Hut choke should ONLY match upper deck, never lower deck at same x,y
  const hutUpper = { x: 539, y: 530, level: 'upper' };
  const hutLower = { x: 539, y: 530, level: 'lower' };
  const hutUnknown = { x: 539, y: 530 };
  assert.equal(findNearestChokePoint('de_nuke', hutUpper, { space: 'radar' })?.id, 'nuke_upper_hut');
  assert.notEqual(findNearestChokePoint('de_nuke', hutLower, { space: 'radar' })?.id, 'nuke_upper_hut');
  assert.equal(findNearestChokePoint('de_nuke', hutUnknown, { space: 'radar' }), null);
  pass('Choke/entrance/hold lookups & strict deck filtering (world + radar spaces)');

  // 3. Smoke occlusion (segment-to-circle, sightline matching & Nuke vertical isolation)
  const seg = pointToSegmentDistance({ x: 50, y: 10 }, { x: 0, y: 0 }, { x: 100, y: 0 });
  assert.ok(seg && Math.abs(seg.distance - 10) < 1e-6 && Math.abs(seg.t - 0.5) < 1e-6);

  // Mirage Window (435, 469) -> Top Mid (740, 447)
  const midSmokeBlocking = { radar_x: 580, radar_y: 458 };
  const midSmokeClear = { radar_x: 580, radar_y: 350 };
  assert.equal(
    isSegmentObscuredBySmoke('de_mirage', { x: 435, y: 469 }, { x: 740, y: 447 }, midSmokeBlocking, { space: 'radar', smokeSpace: 'radar' }),
    true
  );
  assert.equal(
    isSegmentObscuredBySmoke('de_mirage', { x: 435, y: 469 }, { x: 740, y: 447 }, midSmokeClear, { space: 'radar', smokeSpace: 'radar' }),
    false
  );
  // Exact world-unit boundary check: DEFAULT_SMOKE_RADIUS_U = 144
  assert.equal(
    isSegmentObscuredBySmoke('de_inferno', { x: 0, y: 0, z: 100 }, { x: 1000, y: 0, z: 100 }, { x: 500, y: DEFAULT_SMOKE_RADIUS_U - 2, z: 100 }),
    true
  );
  assert.equal(
    isSegmentObscuredBySmoke('de_inferno', { x: 0, y: 0, z: 100 }, { x: 1000, y: 0, z: 100 }, { x: 500, y: DEFAULT_SMOKE_RADIUS_U + 15, z: 100 }),
    false
  );
  assert.equal(isSightlineObscuredBySmoke('de_mirage', 'mirage_sl_window_topmid', [midSmokeBlocking]), true);
  assert.equal(isSightlineObscuredBySmoke('de_mirage', 'mirage_sl_window_topmid', [midSmokeClear]), false);
  const blockedList = isSmokeBlockingSightline('de_mirage', midSmokeBlocking, { space: 'radar' });
  assert.ok(blockedList.some((s) => s.id === 'mirage_sl_window_topmid'));

  // Multi-level Nuke: smoke on LOWER deck must NEVER obscure UPPER deck sightline even at exact same x,y
  const nukeLowerSmoke = { radar_x: 590, radar_y: 533, level: 'lower' };
  const nukeUpperSmoke = { radar_x: 590, radar_y: 533, level: 'upper' };
  assert.equal(isSightlineObscuredBySmoke('de_nuke', 'nuke_sl_heaven_a', [nukeLowerSmoke]), false);
  assert.equal(isSightlineObscuredBySmoke('de_nuke', 'nuke_sl_heaven_a', [nukeUpperSmoke]), true);
  assert.equal(
    findBlockingSmokes(
      'de_nuke',
      { x: 1050, y: -870, z: -300 },
      { x: 320, y: -820, z: -350 },
      [
        { id: 'lower_b', position: { x: 680, y: -840, z: -768 } },
        { id: 'upper_a', position: { x: 680, y: -840, z: -350 } },
      ]
    ).map((s) => s.id).join(','),
    'upper_a'
  );
  pass('Smoke occlusion checks (144u radius boundary, sightline matching & Nuke upper/lower isolation)');

  // 4. Same-deck teammate & player distances
  assert.equal(unitsToMeters(UNITS_PER_METER * 10), 10);
  assert.equal(unitsToMeters(-5), null);
  assert.equal(unitsToMeters(null), null);

  const playerUpperA = { steamid: '101', x: 680, y: -760, z: -416 };
  const mateLowerB = { steamid: '102', x: 680, y: -760, z: -768 }; // 0m horizontally, different deck!
  const mateUpperHut = { steamid: '103', x: 300, y: -760, z: -416 }; // 380u (~9.65m) same deck!
  const mateNoZ = { steamid: '104', x: 600, y: -760 }; // missing z on multi-level map

  const dDiff = computeSameDeckDistance('de_nuke', playerUpperA, mateLowerB);
  assert.equal(dDiff.same_deck, false);
  assert.equal(dDiff.distance_m, null);
  assert.equal(dDiff.reason, 'different_deck');
  assert.ok(dDiff.dz_u >= 350);

  const dNoZ = computeSameDeckDistance('de_nuke', playerUpperA, mateNoZ);
  assert.equal(dNoZ.same_deck, false);
  assert.equal(dNoZ.reason, 'missing_z_level');

  // Ramp straddling z_threshold (-495) with close |dz| = 80u allowed when allowRampDz=true
  const rampHigh = { steamid: '201', x: 750, y: -200, z: -460 };
  const rampLow = { steamid: '202', x: 850, y: -200, z: -540 };
  assert.equal(computeSameDeckDistance('de_nuke', rampHigh, rampLow).same_deck, false);
  assert.equal(computeSameDeckDistance('de_nuke', rampHigh, rampLow, { allowRampDz: true }).same_deck, true);

  const nearestMate = findNearestSameDeckTeammate('de_nuke', playerUpperA, [playerUpperA, mateLowerB, mateNoZ, mateUpperHut]);
  assert.equal(nearestMate?.player_id, '103', 'Must pick same-deck teammate, skipping self, lower deck & missing z');
  assert.ok(nearestMate && Math.abs(nearestMate.distance_m - 9.65) < 0.1);

  const nearby = findSameDeckPlayersWithinRadius('de_nuke', playerUpperA, [mateLowerB, mateUpperHut, mateNoZ], 12);
  assert.deepEqual(nearby.map((p) => p.player_id), ['103']);
  pass('Same-deck teammate distances (Nuke A vs B isolated, missing z null-safe, ramp dz tolerance)');

  // 5. Null-safety & invalid input handling
  const badCtx = classifyPointTacticalContext('de_inferno', { x: NaN, y: 100 });
  assert.equal(badCtx.radar_point, null);
  assert.equal(badCtx.choke, null);
  assert.deepEqual(badCtx.sightlines, []);
  assert.equal(toRadarPointWithLevel('de_mirage', { x: 5000, y: 5000 }, { space: 'radar' }), null);
  assert.equal(computeSameDeckDistance('de_cache', playerUpperA, mateUpperHut).reason, 'unsupported_map');
  pass('Null-safe guards on NaN, out-of-bounds radar coords & unsupported maps');

  // 6. Self-consistency across all 9 calibrated map JSON files
  let verifiedChokes = 0;
  let verifiedEntrances = 0;
  let verifiedHolds = 0;
  for (const mapName of SUPPORTED_CALLOUT_MAPS) {
    const doc = loadMapTactics(mapName);
    assert.ok(doc, `Missing tactics doc for ${mapName}`);
    for (const choke of doc.choke_points) {
      const hit = findNearestChokePoint(mapName, { x: choke.center.x, y: choke.center.y, level: choke.level }, { space: 'radar' });
      assert.ok(hit && hit.inside_radius === true, `${mapName}/${choke.id} center did not resolve inside a choke`);
      verifiedChokes += 1;
    }
    for (const ent of doc.bombsite_entrances) {
      const hit = findNearestBombsiteEntrance(mapName, { x: ent.entry_point.x, y: ent.entry_point.y, level: ent.level }, { space: 'radar' });
      assert.ok(hit, `${mapName}/${ent.id} entry_point did not resolve an entrance`);
      verifiedEntrances += 1;
    }
    for (const hold of doc.common_holds) {
      const ctx = classifyPointTacticalContext(mapName, { x: hold.position.x, y: hold.position.y, level: hold.level }, { space: 'radar', side: hold.side });
      assert.ok(ctx.hold && ctx.hold.id === hold.id, `${mapName}/${hold.id} position resolved to ${ctx.hold?.id}`);
      verifiedHolds += 1;
    }
  }
  pass(
    'All 9 calibrated map JSON files self-resolve consistently through tactical_geometry.mjs',
    `chokes=${verifiedChokes}, entrances=${verifiedEntrances}, holds=${verifiedHolds}`
  );

  // 7. v7.0 Action 1.1.3: concrete inter-floor guard, height_band/z_range, Anubis/Nuke walls & map_key scoping
  // 7a. Hard inter-floor concrete slab guard on de_nuke (upper A vs lower B)
  const nukeSlabA = { x: 680, y: -760, z: -416 };
  const nukeSlabB = { x: 680, y: -760, z: -768 };
  assert.equal(isSegmentBlockedByWall('de_nuke', nukeSlabA, nukeSlabB, { kind: 'sight' }), true);
  assert.equal(isSegmentBlockedByWall('de_nuke', nukeSlabA, nukeSlabB, { kind: 'utility' }), true);
  assert.equal(isSegmentBlockedByWall('de_nuke', nukeSlabA, nukeSlabB, { kind: 'sight', allowRampDz: true }), true, 'allowRampDz must still block |dz|=352 > 130');
  assert.equal(computeSameDeckDistance('de_nuke', nukeSlabA, nukeSlabB).same_deck, false);

  // Ramp straddling z_threshold (-495) with close |dz|=80 allowed only when allowRampDz=true
  const rampA = { x: 750, y: -200, z: -460 };
  const rampB = { x: 780, y: -200, z: -540 };
  assert.equal(isSegmentBlockedByWall('de_nuke', rampA, rampB, { kind: 'sight' }), true);
  assert.equal(isSegmentBlockedByWall('de_nuke', rampA, rampB, { kind: 'sight', allowRampDz: true }), false);

  // 7b. height_band & z_range filtering on occlusion_walls
  const syntheticBandTactics = {
    occlusion_walls: [
      {
        id: 'syn_hb_wall',
        level: 'upper',
        from: { x: 500, y: 500 },
        to: { x: 500, y: 600 },
        blocks_sight: true,
        blocks_utility: true,
        height_band: { z_min: -495, z_max: -300 },
      },
      {
        id: 'syn_zr_wall',
        level: 'lower',
        from: { x: 520, y: 500 },
        to: { x: 520, y: 600 },
        blocks_sight: true,
        blocks_utility: true,
        z_range: [-850, -650],
      },
    ],
  };
  assert.equal(
    isSegmentBlockedByWall('de_nuke', { radar_x: 480, radar_y: 550, z: -400 }, { radar_x: 510, radar_y: 550, z: -400 }, { tactics: syntheticBandTactics }),
    true
  );
  assert.equal(
    isSegmentBlockedByWall('de_nuke', { radar_x: 480, radar_y: 550, z: -200 }, { radar_x: 510, radar_y: 550, z: -200 }, { tactics: syntheticBandTactics }),
    false
  );
  assert.equal(
    isSegmentBlockedByWall('de_nuke', { radar_x: 510, radar_y: 550, z: -720 }, { radar_x: 530, radar_y: 550, z: -720 }, { tactics: syntheticBandTactics }),
    true
  );
  assert.equal(
    isSegmentBlockedByWall('de_nuke', { radar_x: 510, radar_y: 550, z: -550 }, { radar_x: 530, radar_y: 550, z: -550 }, { tactics: syntheticBandTactics }),
    false
  );

  // 7c. de_anubis occlusion walls (16) block key solid walls without blocking any sightlines or retake lanes
  const anubisDoc = loadMapTactics('de_anubis');
  assert.ok(anubisDoc.occlusion_walls.length >= 12 && anubisDoc.occlusion_walls.length <= 16, `Unexpected de_anubis wall count: ${anubisDoc.occlusion_walls.length}`);
  assert.equal(isSegmentBlockedByWall('de_anubis', { x: 630, y: 520 }, { x: 690, y: 520 }, { space: 'radar' }), true, 'Mid vs A Main wall must block');
  assert.equal(isSegmentBlockedByWall('de_anubis', { x: 330, y: 620 }, { x: 380, y: 620 }, { space: 'radar' }), true, 'B Main vs Canal wall must block');
  assert.equal(isSegmentBlockedByWall('de_anubis', { x: 570, y: 490 }, { x: 615, y: 490 }, { space: 'radar' }), true, 'Mid vs Connector wall must block');
  assert.equal(isSegmentBlockedByWall('de_anubis', { x: 220, y: 490 }, { x: 270, y: 490 }, { space: 'radar' }), true, 'B Site vs Back B wall must block');
  for (const sl of anubisDoc.key_sightlines) {
    assert.equal(isSegmentBlockedByWall('de_anubis', sl.from, sl.to, { space: 'radar', kind: 'sight' }), false, `Anubis sightline ${sl.id} falsely blocked`);
  }
  for (const rl of anubisDoc.retake_lanes) {
    for (let i = 0; i < rl.waypoints.length - 1; i += 1) {
      assert.equal(isSegmentBlockedByWall('de_anubis', rl.waypoints[i], rl.waypoints[i + 1], { space: 'radar', kind: 'sight' }), false, `Anubis retake ${rl.id}[${i}] falsely blocked`);
    }
  }

  // 7d. de_nuke occlusion walls: >=8 lower walls, upper/lower isolation, key_sightlines unblocked
  const nukeDoc = loadMapTactics('de_nuke');
  const nukeUpperWalls = nukeDoc.occlusion_walls.filter((w) => w.level === 'upper');
  const nukeLowerWalls = nukeDoc.occlusion_walls.filter((w) => w.level === 'lower');
  assert.ok(nukeUpperWalls.length >= 6, `Expected >=6 upper walls on de_nuke, got ${nukeUpperWalls.length}`);
  assert.ok(nukeLowerWalls.length >= 8, `Expected >=8 lower walls on de_nuke, got ${nukeLowerWalls.length}`);
  assert.equal(isSegmentBlockedByWall('de_nuke', { x: 520, y: 505, level: 'lower' }, { x: 560, y: 505, level: 'lower' }, { space: 'radar' }), true, 'Lower B vs Control north wall must block');
  assert.equal(isSegmentBlockedByWall('de_nuke', { x: 520, y: 585, level: 'lower' }, { x: 560, y: 585, level: 'lower' }, { space: 'radar' }), true, 'Lower B vs Control south wall must block');
  assert.equal(isSegmentBlockedByWall('de_nuke', { x: 605, y: 530, level: 'lower' }, { x: 645, y: 530, level: 'lower' }, { space: 'radar' }), true, 'Lower B vs Dark east wall must block');
  assert.equal(isSegmentBlockedByWall('de_nuke', { x: 550, y: 605, level: 'lower' }, { x: 550, y: 635, level: 'lower' }, { space: 'radar' }), true, 'Lower Decon vs B south wall must block');
  assert.equal(isSegmentBlockedByWall('de_nuke', { x: 625, y: 645, level: 'lower' }, { x: 660, y: 645, level: 'lower' }, { space: 'radar' }), true, 'Lower Secret west wall must block');
  // Upper-deck segment across lower-only wall at (550,605)-(550,635) must NOT trigger lower wall
  assert.equal(isSegmentBlockedByWall('de_nuke', { x: 550, y: 605, level: 'upper' }, { x: 550, y: 618, level: 'upper' }, { space: 'radar' }), false);
  for (const sl of nukeDoc.key_sightlines) {
    assert.equal(
      isSegmentBlockedByWall('de_nuke', { ...sl.from, level: sl.level }, { ...sl.to, level: sl.level }, { space: 'radar', kind: 'sight' }),
      false,
      `Nuke sightline ${sl.id} falsely blocked`
    );
  }
  assert.equal(
    isSegmentBlockedByWall('de_nuke', { x: 832, y: 462, level: 'upper' }, { x: 643, y: 537, level: 'upper' }, { space: 'radar', kind: 'sight' }),
    false,
    'Nuke retake CT Spawn -> Heaven must stay unblocked'
  );

  // 7e. Mandatory map_key scoping on Anubis & Nuke map_specific_rules
  assert.ok(anubisDoc.map_specific_rules.length > 0 && anubisDoc.map_specific_rules.every((r) => r.map_key === 'de_anubis'));
  assert.ok(nukeDoc.map_specific_rules.length > 0 && nukeDoc.map_specific_rules.every((r) => r.map_key === 'de_nuke'));
  pass(
    'v7.0 1.1.3 concrete inter-floor guard, height_band/z_range, Anubis/Nuke occlusion walls & map_key scoping',
    `anubis_walls=${anubisDoc.occlusion_walls.length}, nuke_walls=${nukeUpperWalls.length}u+${nukeLowerWalls.length}l`
  );

  // 8. v7.0 Action 1.1.4: all 9 maps occlusion_walls, height_band, 3D slab isolation & map_key scoping
  let totalAllWalls = 0;
  let totalAllSightlines = 0;
  for (const mapName of SUPPORTED_CALLOUT_MAPS) {
    const doc = loadMapTactics(mapName);
    const walls = doc?.occlusion_walls || [];
    assert.ok(walls.length >= 8, `${mapName}: expected >=8 occlusion_walls, got ${walls.length}`);
    totalAllWalls += walls.length;
    for (const sl of doc.key_sightlines) {
      assert.equal(
        isSegmentBlockedByWall(mapName, { ...sl.from, level: sl.level }, { ...sl.to, level: sl.level }, { space: 'radar', kind: 'sight' }),
        false,
        `${mapName} sightline ${sl.id} falsely blocked by occlusion_walls`
      );
      totalAllSightlines += 1;
    }
    for (const rule of (doc.map_specific_rules || [])) {
      assert.equal(rule.map_key, mapName, `${mapName}: rule ${rule.id} must have map_key=${mapName}`);
      if (rule.rule_type === 'door_break_he') assert.equal(mapName, 'de_nuke');
      if (rule.rule_type === 'coordinated_he_exec') assert.equal(mapName, 'de_anubis');
    }
  }

  // Representative solid wall blocking on each of the 7 remaining maps
  assert.equal(isSegmentBlockedByWall('de_dust2', { x: 550, y: 520 }, { x: 620, y: 520 }, { space: 'radar' }), true, 'dust2 Long Doors vs Mid');
  assert.equal(isSegmentBlockedByWall('de_inferno', { x: 575, y: 400 }, { x: 635, y: 400 }, { space: 'radar' }), true, 'inferno Banana vs Mid');
  assert.equal(isSegmentBlockedByWall('de_mirage', { x: 650, y: 520 }, { x: 650, y: 590 }, { space: 'radar' }), true, 'mirage A Ramp vs Top Mid');
  assert.equal(isSegmentBlockedByWall('de_ancient', { x: 470, y: 375 }, { x: 525, y: 375 }, { space: 'radar' }), true, 'ancient A Main vs Donut');
  assert.equal(isSegmentBlockedByWall('de_overpass', { x: 330, y: 350, z: 350 }, { x: 330, y: 420, z: 350 }, { space: 'radar' }), true, 'overpass Long A vs Bathrooms at z=350');
  assert.equal(isSegmentBlockedByWall('de_overpass', { x: 330, y: 350, z: -50 }, { x: 330, y: 420, z: -50 }, { space: 'radar' }), false, 'overpass Long A vs Bathrooms skipped below z=180');

  // Multi-level Train & Vertigo: slab isolation + deck-scoped wall isolation
  assert.equal(isSegmentBlockedByWall('de_train', { radar_x: 360, radar_y: 840, z: 20 }, { radar_x: 360, radar_y: 840, z: -180 }), true, 'train upper vs lower slab must block');
  assert.equal(isSegmentBlockedByWall('de_train', { radar_x: 280, radar_y: 780, z: -150 }, { radar_x: 340, radar_y: 780, z: -150 }), true, 'train B Lower vs Brown Halls Lower');
  assert.equal(isSegmentBlockedByWall('de_train', { radar_x: 400, radar_y: 720, z: -150 }, { radar_x: 400, radar_y: 760, z: -150 }), true, 'train B Lower vs Popdog Lower');
  assert.equal(isSegmentBlockedByWall('de_train', { radar_x: 400, radar_y: 720, z: 40 }, { radar_x: 400, radar_y: 760, z: 40 }), false, 'train lower-only wall must not block upper');

  assert.equal(isSegmentBlockedByWall('de_vertigo', { radar_x: 450, radar_y: 500, z: 11850 }, { radar_x: 450, radar_y: 500, z: 11520 }), true, 'vertigo upper vs lower slab must block');
  assert.equal(isSegmentBlockedByWall('de_vertigo', { radar_x: 460, radar_y: 600, z: 11520 }, { radar_x: 460, radar_y: 650, z: 11520 }), true, 'vertigo Lower Mid vs T Spawn');
  assert.equal(isSegmentBlockedByWall('de_vertigo', { radar_x: 460, radar_y: 600, z: 11850 }, { radar_x: 460, radar_y: 650, z: 11850 }), false, 'vertigo lower-only wall must not block upper');
  pass(
    'v7.0 1.1.4 all-9-map occlusion_walls, Overpass/Train/Vertigo height_band, 3D slab & map_key isolation',
    `maps=9, walls=${totalAllWalls}, unblocked_sightlines=${totalAllSightlines}`
  );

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
    runTacticalGeometryTests();
  } catch (err) {
    console.error('tactical_geometry_test.mjs FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  }
}
