#!/usr/bin/env node
/**
 * MatchMind CS2 v8.0 — Phase 2 Contractual Test (Action 2.2.3)
 * File: /demo-extractor/tests/v8_spatial_validator_test.mjs
 *
 * Verifies all Phase 2 Nav-Grid, A*, Sightline, Inventory & Feasibility contracts:
 *   1. isRadarPointWalkable & snapRadarPointToWalkable across all 9 CS2 maps
 *   2. Reject off-map void coordinates (`OFF_MAP_VOID`) & OOB (`OUT_OF_MAP_BOUNDS`)
 *   3. Snap point next to wall with explicit `distPx` in `grounding_report.snappedItems[]`
 *   4. A* routing & RDP smoothing (`<= 24` pts) avoiding walls on `de_mirage` & `de_inferno`
 *   5. Multi-level portal transit (`Ramp`) on `de_nuke` & `UNREACHABLE_PATH` rejection
 *   6. `sightline_cone` clipping against `occlusion_walls` & immediate block warning
 *   7. `UTILITY_NOT_IN_INVENTORY` rejection when focus player has 0 smoke (`strict_current_moment`)
 *   8. `template_requires_buy` acceptance with explicit label under `mode: 'next_round_template'`
 *   9. `inventory_check: 'unverified'` when inventory telemetry is absent (`null`-safe)
 *  10. `utility_vector` off-map (`UTILITY_OUT_OF_MAP`), flash pop-flash (`80px`), and `CROSS_DECK_UTILITY_REVIEW`
 *  11. Physical feasibility guards: `LONG_ROTATION_DURATION`, `IMPLAUSIBLE_THROW_DISTANCE` (`jumpthrow`), & `DEAD_PLAYER_CANNOT_THROW`
 */

import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import {
  DEFAULT_SNAP_RADIUS_PX,
  computeWalkablePath,
  isRadarPointWalkable,
  loadNavGrid,
  snapRadarPointToWalkable,
} from '../tactical_nav.mjs';
import {
  SPATIAL_VALIDATOR_VERSION,
  ASTAR_MAX_ARROW_POINTS,
  COMBAT_RUN_SPEED_M_PER_S,
  DEFAULT_TOKEN_SNAP_RADIUS_PX,
  FLASH_LANDING_SNAP_RADIUS_PX,
  MAX_OPEN_MAP_SMOKE_THROW_DISTANCE_PX,
  MAX_ROTATION_DURATION_SEC,
  MAX_UTILITY_THROW_DISTANCE_PX,
  SIGHTLINE_MAX_LENGTH_PX,
  SIGHTLINE_MIN_LENGTH_PX,
  SPATIAL_ERROR_CODES,
  SPATIAL_WARNING_CODES,
  UTILITY_LANDING_SNAP_RADIUS_PX,
  checkUtilityInventoryFeasibility,
  createEmptyGroundingReport,
  doesSegmentCrossBlockingWall,
  findFirstClearWaypointAlongPath,
  resolveChokePointById,
  simplifyPolylineRdp,
  validateMovePlayerElement,
  validateSightlineConeElement,
  validateSpatialElements,
  validateTokenElement,
  validateUtilityVectorElement,
} from '../../server/services/ai-tools/spatial-validator.js';

const ALL_CS2_MAPS = [
  'de_ancient',
  'de_anubis',
  'de_dust2',
  'de_inferno',
  'de_mirage',
  'de_nuke',
  'de_overpass',
  'de_train',
  'de_vertigo',
];

const round2 = (n) => Math.round(n * 100) / 100;

function findWalkableInBox(mapName, x0, y0, x1, y1, level = 'upper', step = 8) {
  for (let y = y0; y <= y1; y += step) {
    for (let x = x0; x <= x1; x += step) {
      if (isRadarPointWalkable(mapName, { x, y }, { level }).walkable === true) {
        return { x, y };
      }
    }
  }
  return null;
}

function findWallAdjacentPoint(mapName, level = 'upper', minDist = 4, maxDist = 28) {
  const nav = loadNavGrid(mapName);
  assert.ok(nav, `nav grid required for ${mapName}`);
  for (let y = 120; y <= 900; y += 8) {
    for (let x = 120; x <= 900; x += 8) {
      if (isRadarPointWalkable(mapName, { x, y }, { level }).walkable !== false) continue;
      const snap = snapRadarPointToWalkable(mapName, { x, y }, { level, maxRadiusPx: maxDist });
      if (snap.ok && snap.snapped && snap.distPx >= minDist && snap.distPx <= maxDist) {
        return { raw: { x, y }, expected: snap };
      }
    }
  }
  return null;
}

function findPairInDist(mapName, minDist, maxDist, level = 'upper', step = 24) {
  const pts = [];
  for (let y = 120; y <= 900; y += step) {
    for (let x = 120; x <= 900; x += step) {
      if (isRadarPointWalkable(mapName, { x, y }, { level }).walkable === true) {
        pts.push({ x, y });
      }
    }
  }
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    for (let j = i + 1; j < pts.length; j += 1) {
      const b = pts[j];
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      if (d >= minDist && d <= maxDist) return { a, b, distPx: round2(d) };
    }
  }
  return null;
}

function findVoidPoint(mapName, level = 'upper', minVoidRadius = 90) {
  const candidates = [
    { x: 16, y: 16 },
    { x: 1008, y: 16 },
    { x: 16, y: 1008 },
    { x: 1008, y: 1008 },
    { x: 32, y: 512 },
    { x: 992, y: 512 },
  ];
  for (const pt of candidates) {
    const snap = snapRadarPointToWalkable(mapName, pt, { level, maxRadiusPx: minVoidRadius });
    if (!snap.ok && snap.reason === 'OUT_OF_WALKABLE_AREA') return pt;
  }
  for (let y = 8; y <= 1016; y += 16) {
    for (let x = 8; x <= 1016; x += 16) {
      const snap = snapRadarPointToWalkable(mapName, { x, y }, { level, maxRadiusPx: minVoidRadius });
      if (!snap.ok && snap.reason === 'OUT_OF_WALKABLE_AREA') return { x, y };
    }
  }
  return null;
}

export function runV8SpatialValidatorTests() {
  const results = [];
  const check = (name, fn) => {
    try {
      const detail = fn();
      results.push({ name, ok: true, detail: detail || '' });
      console.log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
    } catch (err) {
      results.push({ name, ok: false, detail: err?.message || String(err) });
      console.error(`  [FAIL] ${name} — ${err?.message || err}`);
      throw err;
    }
  };

  console.log(`=== MatchMind CS2 v8.0 — Phase 2 Spatial Validator Test (2.2.3 · v${SPATIAL_VALIDATOR_VERSION}) ===`);

  // 1. isRadarPointWalkable & snapRadarPointToWalkable across all 9 CS2 maps
  check('1. isRadarPointWalkable & snapRadarPointToWalkable across all 9 CS2 maps', () => {
    assert.equal(DEFAULT_SNAP_RADIUS_PX, 48);
    assert.equal(DEFAULT_TOKEN_SNAP_RADIUS_PX, 52);

    const samplePts = ALL_CS2_MAPS.map((map) => {
      const wPt = findWalkableInBox(map, 160, 160, 880, 880, 'upper', 16);
      assert.ok(wPt, `expected walkable point on ${map}`);
      return { map, wPt };
    });

    const t0 = performance.now();
    let calls = 0;
    for (const { map, wPt } of samplePts) {
      const wRes = isRadarPointWalkable(map, wPt, { level: 'upper' });
      assert.equal(wRes.available, true, `${map} nav should be available`);
      assert.equal(wRes.walkable, true, `${map} sample point should be walkable`);
      const sRes = snapRadarPointToWalkable(map, wPt, { level: 'upper', maxRadiusPx: DEFAULT_SNAP_RADIUS_PX });
      assert.equal(sRes.ok, true, `${map} walkable snap should succeed`);
      assert.equal(sRes.snapped, false, `${map} walkable point should not snap`);
      assert.equal(sRes.distPx, 0);
      calls += 2;
    }
    const avgMs = (performance.now() - t0) / Math.max(1, calls);

    // Unknown map is null-safe
    const unknownCheck = isRadarPointWalkable('de_nonexistent_v8', { x: 512, y: 512 });
    assert.equal(unknownCheck.available, false);
    assert.equal(unknownCheck.walkable, null);
    const unknownSnap = snapRadarPointToWalkable('de_nonexistent_v8', { x: 512, y: 512 });
    assert.equal(unknownSnap.ok, false);
    assert.equal(unknownSnap.distPx, null);

    // Out-of-bounds is rejected cleanly
    const oob = snapRadarPointToWalkable('de_mirage', { x: -120, y: 500 });
    assert.equal(oob.ok, false);
    assert.equal(oob.reason, 'OUT_OF_MAP_BOUNDS');

    assert.ok(avgMs < 0.5, `expected <0.5ms/call, got ${avgMs.toFixed(4)}ms`);
    return `${ALL_CS2_MAPS.length} maps, ${round2(avgMs * 1000) / 1000} ms/call`;
  });

  // 2. Reject off-map void (`OFF_MAP_VOID`) & OOB (`OUT_OF_MAP_BOUNDS`) + prototype safety
  check('2. Reject OFF_MAP_VOID, OUT_OF_MAP_BOUNDS & forbidden prototype keys', () => {
    const voidPt = findVoidPoint('de_mirage', 'upper', 64);
    assert.ok(voidPt, 'expected off-map void point on de_mirage');

    const report = createEmptyGroundingReport();
    const resVoid = validateTokenElement('de_mirage', { id: 'tok_void', kind: 'token', position: voidPt, level: 'upper' }, { report });
    assert.equal(resVoid.ok, false);
    assert.equal(resVoid.code, SPATIAL_ERROR_CODES.OFF_MAP_VOID);
    assert.equal(report.rejected_count, 1);
    assert.equal(report.rejectedItems[0].code, 'OFF_MAP_VOID');

    const resOob = validateTokenElement('de_mirage', { id: 'tok_oob', kind: 'token', position: { x: -1240, y: 450 } }, { report });
    assert.equal(resOob.ok, false);
    assert.equal(resOob.code, SPATIAL_ERROR_CODES.OUT_OF_MAP_BOUNDS);

    const protoToken = Object.create(null);
    protoToken.id = 'tok_proto';
    protoToken.kind = 'token';
    protoToken.position = { x: 500, y: 500 };
    protoToken.__proto__ = {};
    const resProto = validateTokenElement('de_mirage', protoToken, { report });
    assert.equal(resProto.ok, false);
    assert.equal(resProto.code, SPATIAL_ERROR_CODES.FORBIDDEN_KEY);

    return `void=(${voidPt.x},${voidPt.y}), rejected=${report.rejected_count}`;
  });

  // 3. Snap point next to wall with explicit distPx in grounding_report.snappedItems[]
  check('3. Snap wall-adjacent point with distPx recorded in grounding_report', () => {
    const adj = findWallAdjacentPoint('de_inferno', 'upper', 4, 28);
    assert.ok(adj, 'expected wall-adjacent unwalkable point on de_inferno');

    const report = createEmptyGroundingReport();
    const rawToken = Object.freeze({ id: 'tok_wall', kind: 'token', x: adj.raw.x, y: adj.raw.y, level: 'upper' });
    const res = validateTokenElement('de_inferno', rawToken, { report });
    assert.equal(res.ok, true);
    assert.equal(res.snapped, true);
    assert.ok(res.distPx > 0 && res.distPx <= DEFAULT_TOKEN_SNAP_RADIUS_PX);
    assert.equal(isRadarPointWalkable('de_inferno', res.element, { level: 'upper' }).walkable, true);
    assert.equal(report.snapped_count, 1);
    assert.equal(report.snappedItems.length, 1);
    assert.equal(report.snappedItems[0].id, 'tok_wall');
    assert.equal(report.snappedItems[0].distPx, res.distPx);
    return `distPx=${res.distPx}`;
  });

  // 4. A* routing & RDP smoothing (<= 24 pts) avoiding walls on de_mirage & de_inferno
  check('4. A* routing & RDP smoothing (<= 24 pts) on de_inferno & de_mirage', () => {
    const report = createEmptyGroundingReport();

    // Default computeWalkablePath omits points unless includePoints: true
    const defRes = computeWalkablePath('de_inferno', { x: 492, y: 432 }, { x: 704, y: 544 }, { space: 'radar' });
    assert.equal(defRes.reachable, true);
    assert.equal('points' in defRes, false);

    const t0 = performance.now();
    const infRes = validateMovePlayerElement(
      'de_inferno',
      { id: 'mv_inf', kind: 'move_player', from: { x: 492, y: 432 }, to: { x: 704, y: 544 }, level: 'upper' },
      { report }
    );
    const dtInf = performance.now() - t0;
    assert.equal(infRes.ok, true);
    assert.equal(infRes.astarRouted, true);
    assert.ok(infRes.points.length >= 2 && infRes.points.length <= ASTAR_MAX_ARROW_POINTS);
    assert.equal(infRes.est_travel_sec, round2(infRes.path_m / COMBAT_RUN_SPEED_M_PER_S));
    const infStraight = Math.hypot(704 - 492, 544 - 432);
    const infPoly = infRes.points.reduce((s, p, i, a) => (i === 0 ? 0 : s + Math.hypot(p.x - a[i - 1].x, p.y - a[i - 1].y)), 0);
    assert.ok(infPoly > infStraight, 'de_inferno Banana->CT must detour around walls');
    for (const pt of infRes.points) {
      assert.equal(isRadarPointWalkable('de_inferno', pt, { level: pt.level }).walkable, true);
    }

    const mirRes = validateMovePlayerElement(
      'de_mirage',
      { id: 'mv_mir', kind: 'move_player', from: { x: 460, y: 260 }, to: { x: 460, y: 330 }, level: 'upper' },
      { report }
    );
    assert.equal(mirRes.ok, true);
    assert.equal(mirRes.astarRouted, true);
    assert.ok(mirRes.points.length >= 2 && mirRes.points.length <= ASTAR_MAX_ARROW_POINTS);
    const mirPoly = mirRes.points.reduce((s, p, i, a) => (i === 0 ? 0 : s + Math.hypot(p.x - a[i - 1].x, p.y - a[i - 1].y)), 0);
    assert.ok(mirPoly > 70, 'de_mirage B Apts->Catwalk must detour around wall');
    for (const pt of mirRes.points) {
      assert.equal(isRadarPointWalkable('de_mirage', pt, { level: pt.level }).walkable, true);
    }

    // RDP hard cap & deck transition preservation
    const noisy = Array.from({ length: 120 }, (_, i) => ({
      x: i * 4,
      y: 100 + Math.sin(i * 0.45) * 40 + (i % 2 === 0 ? 3 : -3),
      level: i < 60 ? 'upper' : 'lower',
    }));
    const simp = simplifyPolylineRdp(noisy, 6, ASTAR_MAX_ARROW_POINTS);
    assert.ok(simp.length <= ASTAR_MAX_ARROW_POINTS);
    assert.ok(simp.some((p) => p.level === 'upper') && simp.some((p) => p.level === 'lower'));
    assert.equal(report.astar_routed_count, 2);

    return `inf=${infRes.points.length}pts/${round2(dtInf)}ms, mir=${mirRes.points.length}pts, rdp=${simp.length}pts`;
  });

  // 5. Multi-level Ramp transit on de_nuke & UNREACHABLE_PATH rejection
  check('5. Multi-level Ramp portal transit on de_nuke & UNREACHABLE_PATH rejection', () => {
    const report = createEmptyGroundingReport();
    const nukeRes = validateMovePlayerElement(
      'de_nuke',
      { id: 'mv_nuke', kind: 'move_player', from: { x: 584, y: 412, level: 'upper' }, to: { x: 572, y: 620, level: 'lower' } },
      { report }
    );
    assert.equal(nukeRes.ok, true);
    assert.equal(nukeRes.astarRouted, true);
    assert.equal(nukeRes.cross_deck, true);
    assert.ok(nukeRes.used_portals.includes('nuke_ramp_upper_lower'));
    assert.ok(nukeRes.points.length <= ASTAR_MAX_ARROW_POINTS);
    assert.ok(nukeRes.points.some((p) => p.level === 'upper'));
    assert.ok(nukeRes.points.some((p) => p.level === 'lower'));
    for (const pt of nukeRes.points) {
      assert.equal(isRadarPointWalkable('de_nuke', pt, { level: pt.level }).walkable, true);
    }

    // Unreachable (exhausted budget across concrete roof / walls) rejects without bumping snapped_count
    const snappedBefore = report.snapped_count;
    const rejRes = validateMovePlayerElement(
      'de_nuke',
      { id: 'mv_blocked', kind: 'move_player', from: { x: 584, y: 412, level: 'upper' }, to: { x: 572, y: 620, level: 'lower' } },
      { report, maxExpansions: 5 }
    );
    assert.equal(rejRes.ok, false);
    assert.equal(rejRes.code, SPATIAL_ERROR_CODES.UNREACHABLE_PATH);
    assert.equal(report.snapped_count, snappedBefore);
    assert.equal(report.rejectedItems.some((r) => r.code === 'UNREACHABLE_PATH'), true);

    return `portals=${nukeRes.used_portals.join(',')}, pts=${nukeRes.points.length}`;
  });

  // 6. Sightline cone clipping against occlusion_walls & bounds enforcement
  check('6. Sightline cone length clamping & clipping against occlusion_walls', () => {
    const report = createEmptyGroundingReport();
    // de_mirage wall `mirage_wall_b_apts_catwalk` lies at y=290, x=[425..510]
    const blockedRes = validateSightlineConeElement(
      'de_mirage',
      { id: 'sc_block', kind: 'sightline_cone', position: { x: 465, y: 274 }, angle_deg: 90, length_px: 180, level: 'upper' },
      { report }
    );
    assert.equal(blockedRes.ok, true);
    assert.equal(blockedRes.clipped, true);
    assert.equal(blockedRes.blockedImmediately, true);
    assert.ok(blockedRes.lengthPx < 24 && blockedRes.lengthPx >= 14, `expected ~16px hit, got ${blockedRes.lengthPx}`);
    assert.ok(blockedRes.warnings.includes(SPATIAL_WARNING_CODES.SIGHTLINE_BLOCKED_BY_WALL));

    // Clamp overly short / overly long sightlines to [30..360]
    const minRes = validateSightlineConeElement(
      'de_dust2',
      { id: 'sc_min', kind: 'sightline_cone', position: { x: 500, y: 500 }, angle_deg: 0, length_px: 5, level: 'upper' },
      { report }
    );
    assert.equal(minRes.originalLengthPx, SIGHTLINE_MIN_LENGTH_PX);

    const maxRes = validateSightlineConeElement(
      'de_dust2',
      { id: 'sc_max', kind: 'sightline_cone', position: { x: 500, y: 500 }, angle_deg: 0, length_px: 900, level: 'upper' },
      { report }
    );
    assert.equal(maxRes.originalLengthPx, SIGHTLINE_MAX_LENGTH_PX);

    return `clippedTo=${blockedRes.lengthPx}px, bounds=[${SIGHTLINE_MIN_LENGTH_PX}..${SIGHTLINE_MAX_LENGTH_PX}]`;
  });

  // 7. Reject UTILITY_NOT_IN_INVENTORY when player has 0 smoke (strict_current_moment)
  check('7. Reject UTILITY_NOT_IN_INVENTORY when focus player has 0 smoke', () => {
    const report = createEmptyGroundingReport();
    const zeroSmokeInv = { has_smoke: false, has_flash: 1, has_molotov: false, has_he: false, source: 'snapshot' };
    const batch = validateSpatialElements(
      'de_inferno',
      [
        { id: 'sm_bad', kind: 'utility_vector', grenade: 'smoke', origin: { x: 492, y: 432 }, landing: { x: 560, y: 400 }, level: 'upper' },
        { id: 'fl_ok', kind: 'utility_vector', grenade: 'flash', origin: { x: 492, y: 432 }, landing: { x: 540, y: 410 }, level: 'upper' },
        { id: 'fl_extra', kind: 'utility_vector', grenade: 'flash', origin: { x: 492, y: 432 }, landing: { x: 540, y: 410 }, level: 'upper' },
      ],
      { report, groundedBefore: { focusSlot: 'T1', focusInventory: zeroSmokeInv } }
    );
    assert.equal(batch.accepted.length, 1);
    assert.equal(batch.accepted[0].id, 'fl_ok');
    assert.equal(batch.accepted[0].inventory_check, 'verified');
    assert.equal(batch.rejected.length, 2);
    assert.equal(batch.rejected[0].code, SPATIAL_ERROR_CODES.UTILITY_NOT_IN_INVENTORY);
    assert.equal(batch.rejected[1].code, SPATIAL_ERROR_CODES.UTILITY_NOT_IN_INVENTORY);
    assert.equal(report.inventory_checks.verified, 1);
    assert.equal(report.inventory_checks.rejected, 2);
    return `rejected=2 (${SPATIAL_ERROR_CODES.UTILITY_NOT_IN_INVENTORY})`;
  });

  // 8. Accept mode: next_round_template with explicit template_requires_buy label
  check('8. Accept template_requires_buy in next_round_template mode', () => {
    const report = createEmptyGroundingReport();
    const zeroSmokeInv = { has_smoke: false, has_flash: 0, has_molotov: false, has_he: false, source: 'kill_snapshot' };
    const res = validateUtilityVectorElement(
      'de_inferno',
      {
        id: 'sm_tpl',
        kind: 'utility_vector',
        grenade: 'smoke',
        mode: 'next_round_template',
        origin: { x: 492, y: 432 },
        landing: { x: 560, y: 400 },
        level: 'upper',
      },
      { report, focusInventory: zeroSmokeInv }
    );
    assert.equal(res.ok, true);
    assert.equal(res.inventory_check, 'template_requires_buy');
    assert.equal(res.element.inventory_check, 'template_requires_buy');
    assert.ok(report.warnings.includes(SPATIAL_WARNING_CODES.TEMPLATE_REQUIRES_BUY));
    assert.equal(report.inventory_checks.template_requires_buy, 1);
    return `inventory_check=${res.inventory_check}`;
  });

  // 9. inventory_check: 'unverified' when focusInventory is null or unsupported source
  check('9. Null-safe inventory_check: unverified when inventory telemetry missing', () => {
    const report = createEmptyGroundingReport();
    const resNull = validateUtilityVectorElement(
      'de_inferno',
      { id: 'sm_null', kind: 'utility_vector', grenade: 'smoke', origin: { x: 492, y: 432 }, landing: { x: 560, y: 400 }, level: 'upper' },
      { report, groundedBefore: { focusInventory: null } }
    );
    assert.equal(resNull.ok, true);
    assert.equal(resNull.inventory_check, 'unverified');
    assert.equal(resNull.element.inventory_check, 'unverified');

    const resUnsupported = checkUtilityInventoryFeasibility(
      { id: 'sm_ev', kind: 'utility_vector', grenade: 'smoke' },
      { focusInventory: { has_smoke: false, has_flash: 0, has_molotov: false, has_he: false, source: 'event_death_inventory' } }
    );
    assert.equal(resUnsupported.ok, true);
    assert.equal(resUnsupported.inventory_check, 'unverified');
    assert.equal(report.inventory_checks.unverified, 1);
    return 'null & event_death_inventory -> unverified';
  });

  // 10. utility_vector bounds (UTILITY_OUT_OF_MAP), flash 80px pop-flash & CROSS_DECK_UTILITY_REVIEW
  check('10. utility_vector UTILITY_OUT_OF_MAP, flash 80px margin & CROSS_DECK_UTILITY_REVIEW', () => {
    const voidPt = findVoidPoint('de_inferno', 'upper', Math.max(UTILITY_LANDING_SNAP_RADIUS_PX, FLASH_LANDING_SNAP_RADIUS_PX) + 12);
    assert.ok(voidPt, 'expected void point far from walkable tiles on de_inferno');

    const report = createEmptyGroundingReport();
    const offRes = validateUtilityVectorElement(
      'de_inferno',
      { id: 'sm_off', kind: 'utility_vector', grenade: 'smoke', origin: { x: 492, y: 432 }, landing: voidPt, level: 'upper' },
      { report }
    );
    assert.equal(offRes.ok, false);
    assert.equal(offRes.code, SPATIAL_ERROR_CODES.UTILITY_OUT_OF_MAP);

    // Find a point between 68px and 76px from walkable tile -> smoke rejects, flash accepts
    let popPt = null;
    for (let y = 64; y <= 960 && !popPt; y += 8) {
      for (let x = 64; x <= 960 && !popPt; x += 8) {
        const s64 = snapRadarPointToWalkable('de_inferno', { x, y }, { level: 'upper', maxRadiusPx: UTILITY_LANDING_SNAP_RADIUS_PX });
        const s80 = snapRadarPointToWalkable('de_inferno', { x, y }, { level: 'upper', maxRadiusPx: FLASH_LANDING_SNAP_RADIUS_PX });
        if (!s64.ok && s80.ok && s80.snapped) popPt = { x, y };
      }
    }
    assert.ok(popPt, 'expected pop-flash margin point (64..80px) on de_inferno');
    assert.equal(
      validateUtilityVectorElement('de_inferno', { id: 'sm_pop', kind: 'utility_vector', grenade: 'smoke', origin: { x: 492, y: 432 }, landing: popPt, level: 'upper' }).ok,
      false
    );
    assert.equal(
      validateUtilityVectorElement('de_inferno', { id: 'fl_pop', kind: 'utility_vector', grenade: 'flash', origin: { x: 492, y: 432 }, landing: popPt, level: 'upper' }).ok,
      true
    );

    // Cross-deck Nuke throw far from any vertical portal warns CROSS_DECK_UTILITY_REVIEW
    const upperA = findWalkableInBox('de_nuke', 480, 480, 680, 660, 'upper', 16)
      || findWalkableInBox('de_nuke', 240, 240, 760, 760, 'upper', 16);
    const lowerB = findWalkableInBox('de_nuke', 440, 560, 640, 740, 'lower', 16)
      || findWalkableInBox('de_nuke', 240, 240, 760, 760, 'lower', 16);
    assert.ok(upperA && lowerB, 'expected walkable upper & lower points on de_nuke');
    const crossRes = validateUtilityVectorElement(
      'de_nuke',
      { id: 'sm_cross', kind: 'utility_vector', grenade: 'smoke', origin: { ...upperA, level: 'upper' }, landing: { ...lowerB, level: 'lower' } },
      { report }
    );
    assert.equal(crossRes.ok, true);
    assert.equal(crossRes.crossDeck, true);
    assert.ok(crossRes.warnings.includes(SPATIAL_WARNING_CODES.CROSS_DECK_UTILITY_REVIEW));
    return `popFlash=(${popPt.x},${popPt.y}), crossDeckWarning=true`;
  });

  // 11. Physical feasibility guards (Action 2.2.2)
  check('11. LONG_ROTATION_DURATION, IMPLAUSIBLE_THROW_DISTANCE & DEAD_PLAYER_CANNOT_THROW', () => {
    const report = createEmptyGroundingReport();

    // Long rotation (> 18s)
    const tSpawn = findWalkableInBox('de_inferno', 120, 620, 260, 780, 'upper', 8);
    const pit = findWalkableInBox('de_inferno', 760, 620, 920, 780, 'upper', 8);
    assert.ok(tSpawn && pit);
    const longMove = validateMovePlayerElement('de_inferno', { id: 'rot_long', kind: 'move_player', from: tSpawn, to: pit, level: 'upper' }, { report });
    assert.equal(longMove.ok, true);
    assert.ok(longMove.est_travel_sec > MAX_ROTATION_DURATION_SEC);
    assert.ok(longMove.warnings.includes(SPATIAL_WARNING_CODES.LONG_ROTATION_DURATION));

    // Mirage jumpthrow smoke exception (680..760px) vs standing smoke & >760px
    const mirPair = findPairInDist('de_mirage', MAX_UTILITY_THROW_DISTANCE_PX + 15, MAX_OPEN_MAP_SMOKE_THROW_DISTANCE_PX - 15);
    assert.ok(mirPair);
    const jtOk = validateUtilityVectorElement(
      'de_mirage',
      { id: 'jt_ok', kind: 'utility_vector', grenade: 'smoke', jumpthrow: true, origin: mirPair.a, landing: mirPair.b, level: 'upper' },
      { report }
    );
    assert.equal(jtOk.warnings.includes(SPATIAL_WARNING_CODES.IMPLAUSIBLE_THROW_DISTANCE), false);

    const noJtWarn = validateUtilityVectorElement(
      'de_mirage',
      { id: 'jt_warn', kind: 'utility_vector', grenade: 'smoke', origin: mirPair.a, landing: mirPair.b, level: 'upper' },
      { report }
    );
    assert.ok(noJtWarn.warnings.includes(SPATIAL_WARNING_CODES.IMPLAUSIBLE_THROW_DISTANCE));

    // Dead player blocked (hp === 0 in Before), null hp allowed
    const deadRes = validateUtilityVectorElement(
      'de_inferno',
      { id: 'dead_fl', kind: 'utility_vector', grenade: 'flash', origin: { x: 492, y: 432 }, landing: { x: 540, y: 410 }, level: 'upper' },
      { report, groundedBefore: { focusPlayer: { slot: 'T1', side: 'T', hp: 0, alive: false } } }
    );
    assert.equal(deadRes.ok, false);
    assert.equal(deadRes.code, SPATIAL_ERROR_CODES.DEAD_PLAYER_CANNOT_THROW);

    const nullHpRes = validateUtilityVectorElement(
      'de_inferno',
      { id: 'null_hp_fl', kind: 'utility_vector', grenade: 'flash', origin: { x: 492, y: 432 }, landing: { x: 540, y: 410 }, level: 'upper' },
      { report, groundedBefore: { focusPlayer: { slot: 'T1', side: 'T', hp: null } } }
    );
    assert.equal(nullHpRes.ok, true);

    return `rot=${longMove.est_travel_sec}s, mirDist=${mirPair.distPx}px, warnings=${report.warnings.length}`;
  });

  // 12. v8.1 Action 8.1.8 — Strict Actual-Inventory-Only Guard (per-actor, victim_only & grounded template block)
  check('12. v8.1 Strict Actual-Inventory-Only: per-actor, victim_only & grounded template block', () => {
    const report = createEmptyGroundingReport();
    const groundedAllAlive = {
      available: true,
      inventory_scope: 'all_alive',
      focusPlayerId: 'p_t1',
      focusSlot: 'T1',
      focusInventory: { has_smoke: 1, has_flash: 0, has_molotov: 0, has_he: 0, source: 'snapshot' },
      focusPlayer: { actor_id: 'p_t1', slotLabel: 'T1', side: 'T', hp: 100, isFocus: true, inventory: { has_smoke: 1, has_flash: 0, has_molotov: 0, has_he: 0, source: 'snapshot' } },
      players: [
        { actor_id: 'p_t1', slotLabel: 'T1', side: 'T', hp: 100, isFocus: true, inventory: { has_smoke: 1, has_flash: 0, has_molotov: 0, has_he: 0, source: 'snapshot' } },
        { actor_id: 'p_t2', slotLabel: 'T2', side: 'T', hp: 100, isFocus: false, inventory: { has_smoke: 0, has_flash: 1, has_molotov: 0, has_he: 0, source: 'snapshot' } },
      ],
    };

    const batch = validateSpatialElements(
      'de_inferno',
      [
        { id: 't1_fl_no', kind: 'utility_vector', grenade: 'flash', actor_id: 'p_t1', actorLabel: 'T1', side: 'T', origin: { x: 492, y: 432 }, landing: { x: 540, y: 410 }, level: 'upper' },
        { id: 't2_fl_1', kind: 'utility_vector', grenade: 'flash', actor_id: 'p_t2', actorLabel: 'T2', side: 'T', origin: { x: 492, y: 432 }, landing: { x: 540, y: 410 }, level: 'upper' },
        { id: 't2_fl_2', kind: 'utility_vector', grenade: 'flash', actor_id: 'p_t2', actorLabel: 'T2', side: 'T', origin: { x: 492, y: 432 }, landing: { x: 540, y: 410 }, level: 'upper' },
        { id: 't1_sm_tpl', kind: 'utility_vector', grenade: 'flash', mode: 'next_round_template', actor_id: 'p_t1', actorLabel: 'T1', side: 'T', origin: { x: 492, y: 432 }, landing: { x: 540, y: 410 }, level: 'upper' },
      ],
      { report, groundedBefore: groundedAllAlive }
    );
    assert.equal(batch.accepted.length, 1);
    assert.equal(batch.accepted[0].id, 't2_fl_1');
    assert.equal(batch.accepted[0].inventory_check, 'verified');
    assert.equal(batch.rejected.length, 3);
    assert.equal(batch.rejected.every((r) => r.code === SPATIAL_ERROR_CODES.UTILITY_NOT_IN_INVENTORY), true);

    // Legacy victim_only demo: teammate T2 MUST be rejected with UTILITY_INVENTORY_UNVERIFIED_BLOCKED; victim T1 checked against kill_snapshot
    const groundedVictimOnly = {
      available: true,
      inventory_scope: 'victim_only',
      focusPlayerId: 'p_v',
      focusSlot: 'T1',
      focusInventory: { has_smoke: 0, has_flash: 1, has_molotov: 0, has_he: 0, source: 'kill_snapshot' },
      focusPlayer: { actor_id: 'p_v', slotLabel: 'T1', side: 'T', hp: 100, isFocus: true, inventory: { has_smoke: 0, has_flash: 1, has_molotov: 0, has_he: 0, source: 'kill_snapshot' } },
      players: [
        { actor_id: 'p_v', slotLabel: 'T1', side: 'T', hp: 100, isFocus: true, inventory: { has_smoke: 0, has_flash: 1, has_molotov: 0, has_he: 0, source: 'kill_snapshot' } },
        { actor_id: 'p_mate', slotLabel: 'T2', side: 'T', hp: 100, isFocus: false, inventory: null },
      ],
    };
    const vBatch = validateSpatialElements(
      'de_inferno',
      [
        { id: 'mate_fl', kind: 'utility_vector', grenade: 'flash', actor_id: 'p_mate', actorLabel: 'T2', side: 'T', origin: { x: 492, y: 432 }, landing: { x: 540, y: 410 }, level: 'upper' },
        { id: 'v_sm', kind: 'utility_vector', grenade: 'smoke', actor_id: 'p_v', actorLabel: 'T1', side: 'T', origin: { x: 492, y: 432 }, landing: { x: 560, y: 400 }, level: 'upper' },
        { id: 'v_fl', kind: 'utility_vector', grenade: 'flash', actor_id: 'p_v', actorLabel: 'T1', side: 'T', origin: { x: 492, y: 432 }, landing: { x: 540, y: 410 }, level: 'upper' },
      ],
      { report: createEmptyGroundingReport(), groundedBefore: groundedVictimOnly }
    );
    assert.equal(vBatch.accepted.length, 1);
    assert.equal(vBatch.accepted[0].id, 'v_fl');
    const mateRej = vBatch.rejected.find((r) => r.id === 'mate_fl');
    const vSmRej = vBatch.rejected.find((r) => r.id === 'v_sm');
    assert.equal(mateRej?.code, SPATIAL_ERROR_CODES.UTILITY_INVENTORY_UNVERIFIED_BLOCKED);
    assert.equal(vSmRej?.code, SPATIAL_ERROR_CODES.UTILITY_NOT_IN_INVENTORY);

    return 'per-actor + victim_only + grounded template blocked';
  });

  // 13. v8.1 Action 8.1.9 — Choke lookup, blocking wall check & A* opening redirection
  check('13. v8.1 Action 8.1.9: resolveChokePointById, occlusion wall check & A* opening waypoint', () => {
    const sq = resolveChokePointById('de_nuke', 'nuke_upper_squeaky', 'upper');
    assert.ok(sq && sq.id === 'nuke_upper_squeaky' && sq.level === 'upper');
    assert.equal(resolveChokePointById('de_nuke', 'does_not_exist'), null);

    const wallHit = doesSegmentCrossBlockingWall('de_nuke', { x: 530, y: 486 }, { x: 530, y: 520 }, 'upper', { forSight: true });
    assert.ok(wallHit && wallHit.wallId === 'nuke_wall_hut_lobby_north');

    const opening = findFirstClearWaypointAlongPath('de_nuke', { x: 530, y: 486 }, { x: 530, y: 520 }, 'upper');
    assert.ok(opening && opening.viaAStar && opening.point);
    assert.equal(
      doesSegmentCrossBlockingWall('de_nuke', { x: 530, y: 486 }, opening.point, 'upper', { forSight: true, marginPx: 1 }),
      null,
      'A* opening waypoint must have clear line-of-sight'
    );
    return `wall=${wallHit.wallId}, opening=(${opening.point.x},${opening.point.y})`;
  });

  console.log(`RESULT: PASSED (${results.length} passed, 0 failed)`);
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runV8SpatialValidatorTests();
}
