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
