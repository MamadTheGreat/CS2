/* MatchMind CS2 — Server-Side Spatial Validator Core (v8.0 Phase 2 · Action 2.1.2)
 * (/server/services/ai-tools/spatial-validator.js)
 *
 * Deterministic geometry & nav-grid validator built on top of:
 *   - /demo-extractor/tactical_nav.mjs (snapRadarPointToWalkable, isRadarPointWalkable)
 *   - /demo-extractor/map_callouts.mjs (normalizeMapName)
 *   - /demo-extractor/tactical_geometry.mjs (isMultiLevelMap)
 *
 * Action 2.1.2 + 2.1.3 scope:
 *   1. Strict [0..1024] finite radar bounds validation (`OUT_OF_MAP_BOUNDS`, never silently clamped)
 *   2. Walkable check & circular snap (`maxRadiusPx: 52`) for `token` and `move_player` (origin & destination)
 *   3. Reject off-map void points with `OFF_MAP_VOID`
 *   4. `utility_vector` validation (`origin <= 52px`, `smoke`/`molotov <= 64px`, `flash <= 80px`, `UTILITY_OUT_OF_MAP`)
 *      plus multi-level `CROSS_DECK_UTILITY_REVIEW` portal guard on Nuke/Train/Vertigo
 *   5. `sightline_cone` length clamping `[30..360]` and ray-wall clipping against `occlusion_walls`
 *      (`SIGHTLINE_BLOCKED_BY_WALL` when hit distance `< 24px`)
 *   6. `A*` path routing for `move_player` with deck-preserving RDP smoothing (`epsilon: 6px`, `<= 24` points),
 *      `path_m` / `est_travel_sec` calculation, and `UNREACHABLE_PATH` rejection
 *   7. `Inventory Feasibility Guard` for `utility_vector` (`UTILITY_NOT_IN_INVENTORY` / `template_requires_buy` / `unverified` / `verified`)
 *   8. Physical feasibility guards (Action 2.2.2): `LONG_ROTATION_DURATION` (`> 18s`),
 *      `IMPLAUSIBLE_THROW_DISTANCE` (`> 680px`, or `> 760px` for `smoke` `jumpthrow` on Dust2/Mirage/Nuke),
 *      and `DEAD_PLAYER_CANNOT_THROW` (`hp === 0` in `Before`)
 *   9. Record snapped adjustments with `distPx` in `grounding_report.snappedItems[]`
 */

import { normalizeMapName } from '../../../demo-extractor/map_callouts.mjs';
import {
  UNITS_PER_METER,
  areLevelsCompatible,
  isMultiLevelMap,
  loadMapTactics,
} from '../../../demo-extractor/tactical_geometry.mjs';
import {
  DEFAULT_COMBAT_SPEED_U_PER_S,
  computeWalkablePath,
  loadNavGrid,
  snapRadarPointToWalkable,
} from '../../../demo-extractor/tactical_nav.mjs';

export const SPATIAL_VALIDATOR_VERSION = '1.4.0';
export const RADAR_MIN = 0;
export const RADAR_MAX = 1024;
export const DEFAULT_TOKEN_SNAP_RADIUS_PX = 52;
export const UTILITY_ORIGIN_SNAP_RADIUS_PX = 52;
export const UTILITY_LANDING_SNAP_RADIUS_PX = 64;
export const FLASH_LANDING_SNAP_RADIUS_PX = 80;
export const CROSS_DECK_PORTAL_PROXIMITY_PX = 64;
export const SIGHTLINE_MIN_LENGTH_PX = 30;
export const SIGHTLINE_MAX_LENGTH_PX = 360;
export const SIGHTLINE_IMMEDIATE_BLOCK_PX = 24;
export const ASTAR_MAX_EXPANSIONS = 16000;
export const ASTAR_RDP_EPSILON_PX = 6;
export const ASTAR_MAX_ARROW_POINTS = 24;
export const MAX_ROTATION_DURATION_SEC = 18;
export const MAX_UTILITY_THROW_DISTANCE_PX = 680;
export const MAX_OPEN_MAP_SMOKE_THROW_DISTANCE_PX = 760;
export const OPEN_MAP_SMOKE_JUMPTHROW_MAPS = Object.freeze(['de_dust2', 'de_mirage', 'de_nuke']);
export const COMBAT_RUN_SPEED_M_PER_S = DEFAULT_COMBAT_SPEED_U_PER_S / UNITS_PER_METER;
export const MAX_GROUNDING_WARNINGS = 8;

export const SPATIAL_ERROR_CODES = Object.freeze({
  OUT_OF_MAP_BOUNDS: 'OUT_OF_MAP_BOUNDS',
  OFF_MAP_VOID: 'OFF_MAP_VOID',
  UTILITY_OUT_OF_MAP: 'UTILITY_OUT_OF_MAP',
  UTILITY_NOT_IN_INVENTORY: 'UTILITY_NOT_IN_INVENTORY',
  UTILITY_INVENTORY_UNVERIFIED_BLOCKED: 'UTILITY_INVENTORY_UNVERIFIED_BLOCKED',
  HOLD_ANGLE_TARGET_REQUIRED: 'HOLD_ANGLE_TARGET_REQUIRED',
  HOLD_ANGLE_BLOCKED_BY_WALL: 'HOLD_ANGLE_BLOCKED_BY_WALL',
  DEAD_PLAYER_CANNOT_THROW: 'DEAD_PLAYER_CANNOT_THROW',
  UNREACHABLE_PATH: 'UNREACHABLE_PATH',
  PATH_BLOCKED_BY_WALL: 'PATH_BLOCKED_BY_WALL',
  LOCKED_OPPONENT_VIOLATION: 'LOCKED_OPPONENT_VIOLATION',
  LOCKED_WORLD_STATE_VIOLATION: 'LOCKED_WORLD_STATE_VIOLATION',
  INVALID_COORDINATE: 'INVALID_COORDINATE',
  INVALID_ELEMENT: 'INVALID_ELEMENT',
  FORBIDDEN_KEY: 'FORBIDDEN_KEY',
});

export const SPATIAL_WARNING_CODES = Object.freeze({
  NAV_GRID_UNAVAILABLE: 'NAV_GRID_UNAVAILABLE',
  CROSS_DECK_UTILITY_REVIEW: 'CROSS_DECK_UTILITY_REVIEW',
  SIGHTLINE_BLOCKED_BY_WALL: 'SIGHTLINE_BLOCKED_BY_WALL',
  HOLD_ANGLE_REDIRECTED_TO_OPENING: 'HOLD_ANGLE_REDIRECTED_TO_OPENING',
  TEMPLATE_REQUIRES_BUY: 'TEMPLATE_REQUIRES_BUY',
  LONG_ROTATION_DURATION: 'LONG_ROTATION_DURATION',
  IMPLAUSIBLE_THROW_DISTANCE: 'IMPLAUSIBLE_THROW_DISTANCE',
});

export const INVENTORY_CHECK_STATES = Object.freeze({
  VERIFIED: 'verified',
  TEMPLATE_REQUIRES_BUY: 'template_requires_buy',
  UNVERIFIED: 'unverified',
  REJECTED: 'rejected',
});

export const UTILITY_MODES = Object.freeze({
  STRICT_CURRENT_MOMENT: 'strict_current_moment',
  NEXT_ROUND_TEMPLATE: 'next_round_template',
});

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function round1(value) {
  return Math.round(value * 10) / 10;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function isStrictFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function hasForbiddenOwnKeys(obj) {
  if (!obj || typeof obj !== 'object') return false;
  const keys = Object.getOwnPropertyNames(obj);
  for (let i = 0; i < keys.length; i += 1) {
    if (FORBIDDEN_KEYS.has(keys[i])) return true;
  }
  return false;
}

function isPlainObjectOrNull(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  const proto = Object.getPrototypeOf(obj);
  return proto === Object.prototype || proto === null;
}

function normalizeLevelForMap(mapName, rawLevel, fallbackLevel = 'upper') {
  const isMulti = mapName ? isMultiLevelMap(mapName) : false;
  if (!isMulti) return 'upper';
  const cand = typeof rawLevel === 'string' ? rawLevel.trim().toLowerCase() : '';
  if (cand === 'upper' || cand === 'lower') return cand;
  const fb = typeof fallbackLevel === 'string' ? fallbackLevel.trim().toLowerCase() : '';
  if (fb === 'upper' || fb === 'lower') return fb;
  return 'upper';
}

function safeElementId(rawId, fallbackPrefix = 'el', index = 0) {
  if (typeof rawId === 'string' && rawId.trim()) {
    return rawId.trim().slice(0, 64);
  }
  return `${fallbackPrefix}_${index}`;
}

function appendUniqueWarning(report, code) {
  if (!report || !Array.isArray(report.warnings) || !code) return;
  const clean = String(code).trim().slice(0, 64);
  if (!clean) return;
  if (!report.warnings.includes(clean) && report.warnings.length < MAX_GROUNDING_WARNINGS) {
    report.warnings.push(clean);
  }
}

export function createEmptyGroundingReport() {
  return {
    snapped_count: 0,
    rejected_count: 0,
    astar_routed_count: 0,
    inventory_checks: {
      verified: 0,
      template_requires_buy: 0,
      unverified: 0,
      rejected: 0,
    },
    snappedItems: [],
    rejectedItems: [],
    warnings: [],
  };
}

/**
 * Validates that a radar point contains finite numeric coordinates strictly within [0..1024].
 * Never clamps silently; rejects NaN, Infinity, non-numeric values, and out-of-range values
 * with `OUT_OF_MAP_BOUNDS`.
 */
export function validateRadarBounds(rawPoint, field = 'point') {
  if (!isPlainObjectOrNull(rawPoint)) {
    return {
      ok: false,
      code: SPATIAL_ERROR_CODES.OUT_OF_MAP_BOUNDS,
      reason: `${field} must be a plain {x, y} object within [${RADAR_MIN}..${RADAR_MAX}]`,
      field,
    };
  }
  if (hasForbiddenOwnKeys(rawPoint)) {
    return {
      ok: false,
      code: SPATIAL_ERROR_CODES.FORBIDDEN_KEY,
      reason: `Forbidden prototype key in ${field}`,
      field,
    };
  }

  const rawX = rawPoint.x !== undefined
    ? rawPoint.x
    : (rawPoint.radar_x !== undefined ? rawPoint.radar_x : rawPoint.radarX);
  const rawY = rawPoint.y !== undefined
    ? rawPoint.y
    : (rawPoint.radar_y !== undefined ? rawPoint.radar_y : rawPoint.radarY);

  if (!isStrictFiniteNumber(rawX) || !isStrictFiniteNumber(rawY)) {
    return {
      ok: false,
      code: SPATIAL_ERROR_CODES.OUT_OF_MAP_BOUNDS,
      reason: `${field} coordinates must be finite numbers within [${RADAR_MIN}..${RADAR_MAX}]`,
      field,
      received: { x: rawX, y: rawY },
    };
  }

  if (rawX < RADAR_MIN || rawX > RADAR_MAX || rawY < RADAR_MIN || rawY > RADAR_MAX) {
    return {
      ok: false,
      code: SPATIAL_ERROR_CODES.OUT_OF_MAP_BOUNDS,
      reason: `${field} (${rawX}, ${rawY}) is outside [${RADAR_MIN}..${RADAR_MAX}]`,
      field,
      received: { x: rawX, y: rawY },
    };
  }

  return {
    ok: true,
    point: {
      x: round1(rawX),
      y: round1(rawY),
    },
  };
}

/**
 * Validates [0..1024] bounds and snaps a point onto the walkable nav-grid within maxRadiusPx.
 * Rejects points in unwalkable off-map void with `OFF_MAP_VOID`.
 * Null-safe: if a map has no nav-grid, returns `{ ok: true, snapped: false, navAvailable: false }`.
 */
export function validateWalkablePoint(mapName, rawPoint, options = {}) {
  const opts = isPlainObjectOrNull(options) ? options : {};
  const field = typeof opts.field === 'string' && opts.field ? opts.field : 'point';
  const bounds = validateRadarBounds(rawPoint, field);
  if (!bounds.ok) {
    return {
      ok: false,
      code: bounds.code,
      reason: bounds.reason,
      field,
      snapped: false,
      distPx: null,
      navAvailable: null,
      ...(bounds.received ? { received: bounds.received } : {}),
    };
  }

  const normMap = normalizeMapName(mapName);
  const level = normalizeLevelForMap(normMap, rawPoint.level ?? opts.level, opts.defaultLevel || 'upper');
  const maxRadiusPx = isStrictFiniteNumber(opts.maxRadiusPx) && opts.maxRadiusPx >= 0
    ? opts.maxRadiusPx
    : DEFAULT_TOKEN_SNAP_RADIUS_PX;

  if (!normMap) {
    return {
      ok: true,
      snapped: false,
      navAvailable: false,
      x: bounds.point.x,
      y: bounds.point.y,
      level,
      distPx: 0,
      warning: 'NAV_GRID_UNAVAILABLE',
    };
  }

  const snapRes = snapRadarPointToWalkable(normMap, bounds.point, {
    level,
    maxRadiusPx,
    respectWalls: opts.respectWalls !== false,
  });

  if (!snapRes.ok) {
    if (snapRes.reason === 'NO_NAV_GRID' || snapRes.reason === 'UNSUPPORTED_MAP' || snapRes.reason === 'UNSUPPORTED_LAYER') {
      return {
        ok: true,
        snapped: false,
        navAvailable: false,
        x: bounds.point.x,
        y: bounds.point.y,
        level,
        distPx: 0,
        warning: 'NAV_GRID_UNAVAILABLE',
      };
    }
    if (snapRes.reason === 'OUT_OF_MAP_BOUNDS') {
      return {
        ok: false,
        code: SPATIAL_ERROR_CODES.OUT_OF_MAP_BOUNDS,
        reason: `${field} (${bounds.point.x}, ${bounds.point.y}) is outside [${RADAR_MIN}..${RADAR_MAX}]`,
        field,
        snapped: false,
        distPx: null,
        navAvailable: true,
        level,
      };
    }
    return {
      ok: false,
      code: SPATIAL_ERROR_CODES.OFF_MAP_VOID,
      reason: `${field} (${bounds.point.x}, ${bounds.point.y}) on ${normMap}[${level}] lies outside walkable area (>${maxRadiusPx}px)`,
      field,
      snapped: false,
      distPx: null,
      navAvailable: true,
      level,
    };
  }

  if (snapRes.snapped) {
    return {
      ok: true,
      snapped: true,
      navAvailable: true,
      originalX: bounds.point.x,
      originalY: bounds.point.y,
      x: round1(snapRes.x),
      y: round1(snapRes.y),
      level: snapRes.level || level,
      distPx: round1(snapRes.distPx),
    };
  }

  return {
    ok: true,
    snapped: false,
    navAvailable: true,
    x: bounds.point.x,
    y: bounds.point.y,
    level: snapRes.level || level,
    distPx: 0,
  };
}

function recordSnap(report, meta, res) {
  if (!report || !res?.snapped) return;
  report.snapped_count += 1;
  report.snappedItems.push({
    id: meta.id,
    kind: meta.kind,
    field: meta.field,
    originalX: res.originalX,
    originalY: res.originalY,
    x: res.x,
    y: res.y,
    level: res.level,
    distPx: res.distPx,
  });
}

function recordRejection(report, meta, res) {
  if (!report) return;
  report.rejected_count += 1;
  report.rejectedItems.push({
    id: meta.id,
    kind: meta.kind,
    field: meta.field,
    code: res.code,
    reason: res.reason,
    ...(res.level ? { level: res.level } : {}),
  });
}

function extractTokenRawPoint(el) {
  if (isPlainObjectOrNull(el.position)) {
    return {
      ...el.position,
      level: el.level ?? el.position.level,
    };
  }
  return {
    x: el.x !== undefined ? el.x : (el.radar_x !== undefined ? el.radar_x : el.radarX),
    y: el.y !== undefined ? el.y : (el.radar_y !== undefined ? el.radar_y : el.radarY),
    level: el.level,
  };
}

function extractMovePlayerEndpoints(el) {
  let fromPt;
  if (isPlainObjectOrNull(el.from)) {
    fromPt = { ...el.from, level: el.from.level ?? el.level };
  } else {
    fromPt = {
      x: el.fromX !== undefined ? el.fromX : el.x,
      y: el.fromY !== undefined ? el.fromY : el.y,
      level: el.fromLevel ?? el.level,
    };
  }

  let toPt;
  if (isPlainObjectOrNull(el.to)) {
    toPt = { ...el.to, level: el.to.level ?? el.level };
  } else {
    toPt = {
      x: el.toX !== undefined ? el.toX : el.x2,
      y: el.toY !== undefined ? el.toY : el.y2,
      level: el.toLevel ?? el.targetLevel ?? el.level,
    };
  }

  return { fromPt, toPt };
}

/**
 * Validates and optionally snaps a `token` (or legacy `player`) element.
 * Returns a fresh cloned element without mutating the input.
 */
export function validateTokenElement(mapName, element, options = {}) {
  const opts = isPlainObjectOrNull(options) ? options : {};
  const report = opts.report || null;
  const idx = isStrictFiniteNumber(opts.index) ? opts.index : 0;

  if (!isPlainObjectOrNull(element) || hasForbiddenOwnKeys(element)) {
    const err = {
      ok: false,
      code: hasForbiddenOwnKeys(element) ? SPATIAL_ERROR_CODES.FORBIDDEN_KEY : SPATIAL_ERROR_CODES.INVALID_ELEMENT,
      reason: 'token element must be a safe plain object',
      field: `token[${idx}]`,
    };
    recordRejection(report, { id: `token_${idx}`, kind: 'token', field: err.field }, err);
    return err;
  }

  const id = safeElementId(element.id, 'token', idx);
  const kind = element.kind || element.type || 'token';
  const rawPt = extractTokenRawPoint(element);
  if (hasForbiddenOwnKeys(rawPt)) {
    const err = {
      ok: false,
      code: SPATIAL_ERROR_CODES.FORBIDDEN_KEY,
      reason: 'Forbidden prototype key in token coordinates',
      field: `${id}.position`,
    };
    recordRejection(report, { id, kind, field: err.field }, err);
    return err;
  }

  const ptRes = validateWalkablePoint(mapName, rawPt, {
    level: rawPt.level ?? opts.level,
    defaultLevel: opts.defaultLevel || 'upper',
    maxRadiusPx: opts.maxRadiusPx ?? DEFAULT_TOKEN_SNAP_RADIUS_PX,
    respectWalls: opts.respectWalls !== false,
    field: `${id}.position`,
  });

  if (!ptRes.ok) {
    recordRejection(report, { id, kind, field: `${id}.position` }, ptRes);
    return {
      ok: false,
      code: ptRes.code,
      reason: ptRes.reason,
      field: ptRes.field,
      level: ptRes.level || null,
    };
  }

  if (ptRes.warning) {
    appendUniqueWarning(report, ptRes.warning);
  }
  recordSnap(report, { id, kind, field: 'position' }, ptRes);

  const out = {
    ...element,
    level: ptRes.level,
  };
  if (isPlainObjectOrNull(element.position)) {
    out.position = { ...element.position, x: ptRes.x, y: ptRes.y };
    if ('radar_x' in out) out.radar_x = ptRes.x;
    if ('radar_y' in out) out.radar_y = ptRes.y;
    if ('x' in out) out.x = ptRes.x;
    if ('y' in out) out.y = ptRes.y;
  } else {
    out.x = ptRes.x;
    out.y = ptRes.y;
    if ('radar_x' in out) out.radar_x = ptRes.x;
    if ('radar_y' in out) out.radar_y = ptRes.y;
    if ('radarX' in out) out.radarX = ptRes.x;
    if ('radarY' in out) out.radarY = ptRes.y;
  }

  return {
    ok: true,
    element: out,
    snapped: ptRes.snapped,
    distPx: ptRes.distPx,
    navAvailable: ptRes.navAvailable,
  };
}

/**
 * Validates and optionally snaps both origin (`from`) and destination (`to`) of a `move_player` element.
 * Returns a fresh cloned element without mutating the input.
 */
export function validateMovePlayerElement(mapName, element, options = {}) {
  const opts = isPlainObjectOrNull(options) ? options : {};
  const report = opts.report || null;
  const idx = isStrictFiniteNumber(opts.index) ? opts.index : 0;

  if (!isPlainObjectOrNull(element) || hasForbiddenOwnKeys(element)) {
    const err = {
      ok: false,
      code: hasForbiddenOwnKeys(element) ? SPATIAL_ERROR_CODES.FORBIDDEN_KEY : SPATIAL_ERROR_CODES.INVALID_ELEMENT,
      reason: 'move_player element must be a safe plain object',
      field: `move_player[${idx}]`,
    };
    recordRejection(report, { id: `move_${idx}`, kind: 'move_player', field: err.field }, err);
    return err;
  }

  const id = safeElementId(element.id, 'move_player', idx);
  const kind = element.kind || 'move_player';
  const { fromPt, toPt } = extractMovePlayerEndpoints(element);

  if (hasForbiddenOwnKeys(fromPt) || hasForbiddenOwnKeys(toPt)) {
    const err = {
      ok: false,
      code: SPATIAL_ERROR_CODES.FORBIDDEN_KEY,
      reason: 'Forbidden prototype key in move_player coordinates',
      field: `${id}.from`,
    };
    recordRejection(report, { id, kind, field: err.field }, err);
    return err;
  }

  const maxRadiusPx = isStrictFiniteNumber(opts.maxRadiusPx) && opts.maxRadiusPx >= 0
    ? opts.maxRadiusPx
    : DEFAULT_TOKEN_SNAP_RADIUS_PX;

  const fromRes = validateWalkablePoint(mapName, fromPt, {
    level: fromPt.level ?? opts.level,
    defaultLevel: opts.defaultLevel || 'upper',
    maxRadiusPx,
    respectWalls: opts.respectWalls !== false,
    field: `${id}.from`,
  });

  if (!fromRes.ok) {
    recordRejection(report, { id, kind, field: 'from' }, fromRes);
    return {
      ok: false,
      code: fromRes.code,
      reason: fromRes.reason,
      field: fromRes.field,
      level: fromRes.level || null,
    };
  }

  const toRes = validateWalkablePoint(mapName, toPt, {
    level: toPt.level ?? fromRes.level ?? opts.level,
    defaultLevel: fromRes.level || opts.defaultLevel || 'upper',
    maxRadiusPx,
    respectWalls: opts.respectWalls !== false,
    field: `${id}.to`,
  });

  if (!toRes.ok) {
    recordRejection(report, { id, kind, field: 'to' }, toRes);
    return {
      ok: false,
      code: toRes.code,
      reason: toRes.reason,
      field: toRes.field,
      level: toRes.level || null,
    };
  }

  if (fromRes.warning || toRes.warning) {
    appendUniqueWarning(report, fromRes.warning || toRes.warning);
  }

  const out = {
    ...element,
    level: fromRes.level,
  };
  if (isPlainObjectOrNull(element.from)) {
    out.from = { ...element.from, x: fromRes.x, y: fromRes.y, level: fromRes.level };
  }
  if ('fromX' in out || 'fromY' in out) {
    out.fromX = fromRes.x;
    out.fromY = fromRes.y;
  }
  if ('x' in out || 'y' in out) {
    out.x = fromRes.x;
    out.y = fromRes.y;
  }

  if (isPlainObjectOrNull(element.to)) {
    out.to = { ...element.to, x: toRes.x, y: toRes.y, level: toRes.level };
  }
  if ('toX' in out || 'toY' in out) {
    out.toX = toRes.x;
    out.toY = toRes.y;
  }
  if ('x2' in out || 'y2' in out) {
    out.x2 = toRes.x;
    out.y2 = toRes.y;
  }

  let astarRouted = false;
  let pathM = null;
  let estTravelSec = null;
  let crossDeck = fromRes.level !== toRes.level;
  let usedPortals = [];
  let routePoints = null;

  const shouldRoute = opts.routeAStar !== false && fromRes.navAvailable && toRes.navAvailable;
  if (shouldRoute) {
    const normMap = normalizeMapName(mapName);
    const navRes = computeWalkablePath(
      normMap,
      {
        radar_x: fromRes.x,
        radar_y: fromRes.y,
        level: fromRes.level,
        ...(isStrictFiniteNumber(fromPt.z) ? { z: fromPt.z } : {}),
      },
      {
        radar_x: toRes.x,
        radar_y: toRes.y,
        level: toRes.level,
        ...(isStrictFiniteNumber(toPt.z) ? { z: toPt.z } : {}),
      },
      {
        space: 'radar',
        levelA: fromRes.level,
        levelB: toRes.level,
        maxExpansions: isStrictFiniteNumber(opts.maxExpansions) ? opts.maxExpansions : ASTAR_MAX_EXPANSIONS,
        includePoints: true,
      },
    );

    if (navRes.available && navRes.reachable === false) {
      const err = {
        ok: false,
        code: SPATIAL_ERROR_CODES.UNREACHABLE_PATH,
        reason: `${id} cannot walk from (${fromRes.x}, ${fromRes.y}) [${fromRes.level}] to (${toRes.x}, ${toRes.y}) [${toRes.level}] (${navRes.reason || 'unreachable'})`,
        field: `${id}.to`,
        level: toRes.level,
        navReason: navRes.reason || 'unreachable',
      };
      recordRejection(report, { id, kind, field: 'path' }, err);
      return err;
    }

    if (navRes.available && navRes.reachable) {
      pathM = navRes.path_m;
      estTravelSec = pathM !== null ? round2(pathM / COMBAT_RUN_SPEED_M_PER_S) : null;
      crossDeck = Boolean(navRes.cross_deck);
      usedPortals = Array.isArray(navRes.used_portals) ? [...navRes.used_portals] : [];

      if (Array.isArray(navRes.points) && navRes.points.length >= 2) {
        const anchored = navRes.points.map((pt, i, arr) => {
          if (i === 0) return { x: fromRes.x, y: fromRes.y, level: pt.level };
          if (i === arr.length - 1) return { x: toRes.x, y: toRes.y, level: pt.level };
          return { x: pt.x, y: pt.y, level: pt.level };
        });
        const eps = isStrictFiniteNumber(opts.rdpEpsilonPx) && opts.rdpEpsilonPx >= 0
          ? opts.rdpEpsilonPx
          : ASTAR_RDP_EPSILON_PX;
        const maxPts = isStrictFiniteNumber(opts.maxArrowPoints) && opts.maxArrowPoints >= 2
          ? Math.floor(opts.maxArrowPoints)
          : ASTAR_MAX_ARROW_POINTS;
        // Action 8.1.9: prevent RDP simplification from cutting across occlusion_walls when raw A* path is clear
        let simplified = simplifyPolylineRdp(anchored, eps, maxPts);
        const rawHasWallCross = doesPolylineCrossBlockingWall(normMap, anchored, { forSight: false });
        if (!rawHasWallCross && doesPolylineCrossBlockingWall(normMap, simplified, { forSight: false })) {
          const tighterEps = [eps * 0.5, eps * 0.25, 1.5, 0];
          for (let t = 0; t < tighterEps.length; t += 1) {
            const candidate = simplifyPolylineRdp(anchored, tighterEps[t], maxPts);
            if (!doesPolylineCrossBlockingWall(normMap, candidate, { forSight: false })) {
              simplified = candidate;
              break;
            }
          }
          if (doesPolylineCrossBlockingWall(normMap, simplified, { forSight: false })) {
            simplified = pickWallSafeSubpath(normMap, anchored, maxPts);
          }
        }
        if (simplified.length >= 2) {
          routePoints = simplified;
          astarRouted = true;
          if (report) {
            report.astar_routed_count += 1;
          }
        }
      } else {
        routePoints = [{ x: fromRes.x, y: fromRes.y, level: fromRes.level }];
      }

      out.path_m = pathM;
      out.est_travel_sec = estTravelSec;
      out.cross_deck = crossDeck;
      out.used_portals = usedPortals;
      if (routePoints) {
        out.points = routePoints;
      }
    }
  }

  const warnings = [];
  if (isStrictFiniteNumber(estTravelSec) && estTravelSec > MAX_ROTATION_DURATION_SEC) {
    warnings.push(SPATIAL_WARNING_CODES.LONG_ROTATION_DURATION);
    appendUniqueWarning(report, SPATIAL_WARNING_CODES.LONG_ROTATION_DURATION);
  }

  recordSnap(report, { id, kind, field: 'from' }, fromRes);
  recordSnap(report, { id, kind, field: 'to' }, toRes);

  return {
    ok: true,
    element: out,
    fromSnapped: fromRes.snapped,
    toSnapped: toRes.snapped,
    snapped: fromRes.snapped || toRes.snapped,
    fromDistPx: fromRes.distPx,
    toDistPx: toRes.distPx,
    distPx: Math.max(fromRes.distPx || 0, toRes.distPx || 0),
    navAvailable: Boolean(fromRes.navAvailable && toRes.navAvailable),
    astarRouted,
    path_m: pathM,
    est_travel_sec: estTravelSec,
    cross_deck: crossDeck,
    used_portals: usedPortals,
    points: routePoints,
    warnings,
  };
}

function perpendicularDistancePx(pt, segStart, segEnd) {
  const dx = segEnd.x - segStart.x;
  const dy = segEnd.y - segStart.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) {
    return Math.hypot(pt.x - segStart.x, pt.y - segStart.y);
  }
  const t = Math.max(0, Math.min(1, ((pt.x - segStart.x) * dx + (pt.y - segStart.y) * dy) / lenSq));
  return Math.hypot(pt.x - (segStart.x + t * dx), pt.y - (segStart.y + t * dy));
}

function rdpSegmentIterative(segment, epsilon) {
  const n = segment.length;
  if (n <= 2) return segment.slice();
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;

  const stack = [[0, n - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop();
    if (end - start <= 1) continue;
    let maxDist = -1;
    let splitIdx = -1;
    const a = segment[start];
    const b = segment[end];
    for (let i = start + 1; i < end; i += 1) {
      const d = perpendicularDistancePx(segment[i], a, b);
      if (d > maxDist) {
        maxDist = d;
        splitIdx = i;
      }
    }
    if (maxDist > epsilon && splitIdx > start && splitIdx < end) {
      keep[splitIdx] = 1;
      stack.push([start, splitIdx]);
      stack.push([splitIdx, end]);
    }
  }

  const out = [];
  for (let i = 0; i < n; i += 1) {
    if (keep[i]) out.push(segment[i]);
  }
  return out;
}

/**
 * Deterministic deck-preserving Ramer-Douglas-Peucker polyline simplifier.
 * Preserves start, end, and vertical deck transition vertices while capping length <= maxPoints.
 */
export function simplifyPolylineRdp(points, epsilon = ASTAR_RDP_EPSILON_PX, maxPoints = ASTAR_MAX_ARROW_POINTS) {
  if (!Array.isArray(points) || points.length === 0) return [];
  const cap = Math.max(2, Math.floor(isStrictFiniteNumber(maxPoints) ? maxPoints : ASTAR_MAX_ARROW_POINTS));
  const clean = points
    .filter((p) => p && isStrictFiniteNumber(p.x) && isStrictFiniteNumber(p.y))
    .map((p) => ({
      x: round1(p.x),
      y: round1(p.y),
      ...(typeof p.level === 'string' && p.level ? { level: p.level } : {}),
    }));
  if (clean.length <= 2) return clean;

  // Split into contiguous same-deck runs so multi-level transitions (e.g. Ramp/Secret/Vents) are preserved
  const runs = [];
  let runStart = 0;
  for (let i = 1; i < clean.length; i += 1) {
    if (clean[i].level !== clean[i - 1].level) {
      runs.push(clean.slice(runStart, i));
      runStart = i;
    }
  }
  runs.push(clean.slice(runStart));

  const runSimplify = (eps) => {
    const merged = [];
    for (let r = 0; r < runs.length; r += 1) {
      const seg = rdpSegmentIterative(runs[r], eps);
      for (let j = 0; j < seg.length; j += 1) {
        merged.push(seg[j]);
      }
    }
    return merged;
  };

  let eps = isStrictFiniteNumber(epsilon) && epsilon >= 0 ? epsilon : ASTAR_RDP_EPSILON_PX;
  let simplified = runSimplify(eps);
  let attempts = 0;
  while (simplified.length > cap && attempts < 8) {
    eps = eps <= 0 ? 4 : eps * 1.45;
    simplified = runSimplify(eps);
    attempts += 1;
  }

  // Final deterministic hard-cap preserving first, last, and deck transition anchors
  if (simplified.length > cap) {
    const anchorIndices = new Set([0, simplified.length - 1]);
    for (let i = 1; i < simplified.length; i += 1) {
      if (simplified[i].level !== simplified[i - 1].level) {
        anchorIndices.add(i - 1);
        anchorIndices.add(i);
      }
    }
    const anchors = Array.from(anchorIndices).sort((a, b) => a - b);
    if (anchors.length >= cap) {
      const picked = [simplified[0]];
      const step = (anchors.length - 1) / (cap - 1);
      for (let i = 1; i < cap - 1; i += 1) {
        picked.push(simplified[anchors[Math.round(i * step)]]);
      }
      picked.push(simplified[simplified.length - 1]);
      return picked;
    }
    const chosen = new Set(anchors);
    const remainingSlots = cap - anchors.length;
    const step = (simplified.length - 1) / (remainingSlots + 1);
    for (let k = 1; k <= remainingSlots; k += 1) {
      chosen.add(Math.min(simplified.length - 1, Math.max(0, Math.round(k * step))));
    }
    return Array.from(chosen).sort((a, b) => a - b).map((idx) => simplified[idx]);
  }

  return simplified;
}

function classifyUtilityGrenadeKind(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('flash')) return 'flash';
  if (s.includes('smoke')) return 'smoke';
  if (s.includes('molotov') || s.includes('incgrenade') || s.includes('incendiary') || s === 'fire') return 'molotov';
  if (s === 'he' || s.includes('hegrenade')) return 'he';
  if (s.includes('decoy')) return 'decoy';
  return 'smoke';
}

function resolveUtilityLandingMaxRadius(grenadeKind) {
  return grenadeKind === 'flash' ? FLASH_LANDING_SNAP_RADIUS_PX : UTILITY_LANDING_SNAP_RADIUS_PX;
}

const TRACKED_INVENTORY_GRENADES = new Set(['smoke', 'flash', 'molotov', 'he']);
const VERIFIED_INVENTORY_SOURCES = new Set(['snapshot', 'kill_snapshot']);

function normalizeActorKey(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim().toLowerCase();
}

function recordInventoryCheck(report, state) {
  if (!report || !state) return;
  if (!isPlainObjectOrNull(report.inventory_checks)) {
    report.inventory_checks = {
      verified: 0,
      template_requires_buy: 0,
      unverified: 0,
      rejected: 0,
    };
  }
  if (state in report.inventory_checks) {
    report.inventory_checks[state] += 1;
  }
}

function resolveUtilityMode(element, opts) {
  const raw = element?.mode ?? opts.mode ?? opts.groundedBefore?.mode;
  return String(raw || '').trim().toLowerCase() === UTILITY_MODES.NEXT_ROUND_TEMPLATE
    ? UTILITY_MODES.NEXT_ROUND_TEMPLATE
    : UTILITY_MODES.STRICT_CURRENT_MOMENT;
}

function resolveVerifiedFocusInventory(opts) {
  const rawInv = opts.focusInventory !== undefined
    ? opts.focusInventory
    : (opts.groundedBefore?.focusInventory ?? null);
  if (!isPlainObjectOrNull(rawInv) || hasForbiddenOwnKeys(rawInv)) return null;
  const source = normalizeActorKey(rawInv.source);
  if (!VERIFIED_INVENTORY_SOURCES.has(source)) return null;
  return { inventory: rawInv, source };
}

function extractInventoryGrenadeCapacity(inventory, grenadeKind) {
  let raw;
  if (grenadeKind === 'smoke') {
    raw = inventory.has_smoke ?? inventory.smoke ?? inventory.smokegrenade;
  } else if (grenadeKind === 'flash') {
    raw = inventory.has_flash ?? inventory.flash ?? inventory.flashbang;
  } else if (grenadeKind === 'molotov') {
    raw = inventory.has_molotov ?? inventory.molotov ?? inventory.molotov_inc ?? inventory.incgrenade;
  } else if (grenadeKind === 'he') {
    raw = inventory.has_he ?? inventory.he ?? inventory.hegrenade;
  } else {
    return null;
  }
  if (typeof raw === 'boolean') return raw ? 1 : 0;
  if (isStrictFiniteNumber(raw) && raw >= 0) return Math.round(raw);
  return null;
}

function resolveFocusIdentityKeys(opts) {
  const keys = new Set();
  const gb = isPlainObjectOrNull(opts.groundedBefore) ? opts.groundedBefore : null;
  const focusPlayer = isPlainObjectOrNull(gb?.focusPlayer) ? gb.focusPlayer : null;
  const candidates = [
    opts.focusPlayerId,
    opts.focusSlot,
    gb?.focusPlayerId,
    gb?.focusSlot,
    focusPlayer?.id,
    focusPlayer?.playerId,
    focusPlayer?.player_id,
    focusPlayer?.slot,
    focusPlayer?.slotLabel,
    focusPlayer?.slot_label,
    focusPlayer?.label,
    focusPlayer?.name,
    focusPlayer?.displayName,
  ];
  for (let i = 0; i < candidates.length; i += 1) {
    const k = normalizeActorKey(candidates[i]);
    if (k) keys.add(k);
  }
  return keys;
}

function extractUtilityActorRaw(element) {
  return element?.actor_id
    ?? element?.actorId
    ?? element?.actorSlot
    ?? element?.actor_slot
    ?? element?.playerSlot
    ?? element?.player_slot
    ?? element?.actorLabel
    ?? element?.actor_label
    ?? element?.actor
    ?? element?.playerId
    ?? element?.player_id
    ?? element?.throwerId
    ?? element?.thrower_id
    ?? element?.ownerId
    ?? element?.owner_id
    ?? null;
}

function collectGroundedPlayersForUtility(opts) {
  const gb = isPlainObjectOrNull(opts.groundedBefore) ? opts.groundedBefore : null;
  if (!gb) return [];
  const out = [];
  if (Array.isArray(gb.players)) {
    for (let i = 0; i < gb.players.length; i += 1) {
      if (isPlainObjectOrNull(gb.players[i])) out.push(gb.players[i]);
    }
  }
  if (isPlainObjectOrNull(gb.focusPlayer)) {
    out.push(gb.focusPlayer);
  }
  const actualLayers = [gb.layers?.actual, gb.layers?.before];
  for (const list of actualLayers) {
    if (!Array.isArray(list)) continue;
    for (let i = 0; i < list.length; i += 1) {
      const item = list[i];
      if (isPlainObjectOrNull(item) && (item.kind === 'token' || item.type === 'token' || item.kind === 'player')) {
        out.push(item);
      }
    }
  }
  return out;
}

function playerIdentityKeys(p) {
  if (!p || typeof p !== 'object') return [];
  return [
    p.actor_id,
    p.actorId,
    p.slotLabel,
    p.slot_label,
    p.slot,
    p.label,
    p.playerId,
    p.player_id,
    p.id,
    p.displayName,
    p.display_name,
    p.player_label,
    p.name,
  ]
    .map(normalizeActorKey)
    .filter(Boolean);
}

function resolveActorForUtilityThrow(element, opts) {
  const gb = isPlainObjectOrNull(opts.groundedBefore) ? opts.groundedBefore : null;
  const candidates = collectGroundedPlayersForUtility(opts);
  const focusKeys = resolveFocusIdentityKeys(opts);
  const rawActor = extractUtilityActorRaw(element);
  const actorKey = normalizeActorKey(rawActor);
  const elSide = normalizeSideUpper(element?.side);

  if (actorKey) {
    // Direct identity match in grounded players/tokens (prefer entries carrying real inventory)
    let fallbackMatch = null;
    for (let i = 0; i < candidates.length; i += 1) {
      const p = candidates[i];
      const pKeys = playerIdentityKeys(p);
      if (!pKeys.includes(actorKey)) continue;
      const pSide = normalizeSideUpper(p.side);
      if (elSide && pSide && elSide !== pSide) continue;
      if (isPlainObjectOrNull(p.inventory)) {
        return { matched: p, actorKey, isFocus: Boolean(p.isFocus || pKeys.some((k) => focusKeys.has(k))) };
      }
      if (!fallbackMatch) fallbackMatch = p;
    }
    if (fallbackMatch) {
      const fKeys = playerIdentityKeys(fallbackMatch);
      return {
        matched: fallbackMatch,
        actorKey,
        isFocus: Boolean(fallbackMatch.isFocus || fKeys.some((k) => focusKeys.has(k))),
      };
    }
    const isFocusKey = element?.isFocus === true || element?.is_focus === true || focusKeys.has(actorKey);
    return { matched: null, actorKey, isFocus: isFocusKey };
  }

  // Omitted actor defaults to focus player
  const focusPlayer = isPlainObjectOrNull(gb?.focusPlayer)
    ? gb.focusPlayer
    : candidates.find((p) => p.isFocus === true) || null;
  const focusSlotKey = normalizeActorKey(
    focusPlayer?.actor_id || focusPlayer?.slotLabel || focusPlayer?.slot || focusPlayer?.playerId || focusPlayer?.id || ''
  );
  return {
    matched: focusPlayer,
    actorKey: focusSlotKey || '',
    isFocus: element?.isFocus !== false && element?.is_focus !== false,
  };
}

function resolveActorInventoryForThrow(element, opts, actorInfo) {
  const actorInv = actorInfo?.matched && isPlainObjectOrNull(actorInfo.matched.inventory) && !hasForbiddenOwnKeys(actorInfo.matched.inventory)
    ? actorInfo.matched.inventory
    : null;
  if (actorInv) {
    const source = normalizeActorKey(actorInv.source);
    return {
      inventory: actorInv,
      source: source || null,
      verified: VERIFIED_INVENTORY_SOURCES.has(source),
      fromActorRecord: true,
    };
  }
  if (actorInfo?.isFocus) {
    const rawFocusInv = opts.focusInventory !== undefined
      ? opts.focusInventory
      : (opts.groundedBefore?.focusInventory ?? null);
    if (isPlainObjectOrNull(rawFocusInv) && !hasForbiddenOwnKeys(rawFocusInv)) {
      const source = normalizeActorKey(rawFocusInv.source);
      return {
        inventory: rawFocusInv,
        source: source || null,
        verified: VERIFIED_INVENTORY_SOURCES.has(source),
        fromActorRecord: false,
      };
    }
  }
  return { inventory: null, source: null, verified: false, fromActorRecord: false };
}

function buildActorUsageKey(actorInfo, grenade) {
  const k = actorInfo?.actorKey
    || normalizeActorKey(actorInfo?.matched?.actor_id || actorInfo?.matched?.slotLabel || actorInfo?.matched?.playerId || '');
  return k ? `${k}::${grenade}` : grenade;
}

/**
 * Action 2.2.1 + v8.1 Action 8.1.8 — Strict Actual-Inventory-Only Guard:
 * Checks whether a proposed `After` utility throw is backed by the exact throwing actor's
 * real verified inventory (`source: 'snapshot' | 'kill_snapshot'`).
 * - In strict current-moment mode (`strictActualInventoryOnly === true`, or default
 *   `strict_current_moment` on a grounded moment):
 *     * `template_requires_buy` is DISABLED.
 *     * Missing/unverified actor inventory, or non-focus teammate on a `victim_only`/`unavailable`
 *       demo, is REJECTED with `UTILITY_INVENTORY_UNVERIFIED_BLOCKED`.
 *     * Verified inventory lacking the requested grenade is REJECTED with `UTILITY_NOT_IN_INVENTORY`.
 * - Tracks grenade counts per actor (`actorKey::grenade`).
 */
export function checkUtilityInventoryFeasibility(element, options = {}) {
  const opts = isPlainObjectOrNull(options) ? options : {};
  const grenade = opts.grenade
    ? classifyUtilityGrenadeKind(opts.grenade)
    : classifyUtilityGrenadeKind(element?.grenade || element?.utility_type || element?.utilityType || element?.type);
  const mode = resolveUtilityMode(element, opts);
  const isGroundedScene = Boolean(opts.groundedBefore?.available === true);
  const strictActualInventoryOnly = opts.strictActualInventoryOnly === true || isGroundedScene;
  const allowTemplateRequiresBuy = opts.allowTemplateRequiresBuy === false
    ? false
    : (strictActualInventoryOnly ? false : mode === UTILITY_MODES.NEXT_ROUND_TEMPLATE);

  if (!TRACKED_INVENTORY_GRENADES.has(grenade)) {
    if (strictActualInventoryOnly) {
      return {
        ok: false,
        inventory_check: INVENTORY_CHECK_STATES.REJECTED,
        code: SPATIAL_ERROR_CODES.UTILITY_INVENTORY_UNVERIFIED_BLOCKED,
        reason: `Grenade "${grenade}" cannot be verified against actual inventory in strict current-moment mode.`,
        grenade,
        mode,
        source: null,
        appliesToFocus: false,
      };
    }
    return { ok: true, inventory_check: INVENTORY_CHECK_STATES.UNVERIFIED, grenade, mode, source: null };
  }

  const actorInfo = resolveActorForUtilityThrow(element, opts);
  const actorLabelForMsg = actorInfo?.matched?.slotLabel
    || actorInfo?.matched?.actor_id
    || actorInfo?.matched?.displayName
    || actorInfo?.actorKey
    || 'player';
  const inventoryScope = typeof opts.groundedBefore?.inventory_scope === 'string'
    ? opts.groundedBefore.inventory_scope.trim().toLowerCase()
    : null;
  const invRecord = resolveActorInventoryForThrow(element, opts, actorInfo);

  // Strict v8.1 guard when inventory_scope is not 'all_alive' (legacy victim_only / unavailable demo)
  if (strictActualInventoryOnly && inventoryScope && inventoryScope !== 'all_alive') {
    const allowedVictimVerified = inventoryScope === 'victim_only' && actorInfo.isFocus && invRecord.verified;
    if (!allowedVictimVerified) {
      return {
        ok: false,
        inventory_check: INVENTORY_CHECK_STATES.REJECTED,
        code: SPATIAL_ERROR_CODES.UTILITY_INVENTORY_UNVERIFIED_BLOCKED,
        reason: `Blocked ${grenade} for ${actorLabelForMsg}: demo inventory_scope is "${inventoryScope}" and verified grenade inventory is unavailable for this player.`,
        grenade,
        mode,
        source: invRecord.source,
        actorId: actorLabelForMsg,
        inventoryScope,
        appliesToFocus: actorInfo.isFocus,
      };
    }
  }

  if (!invRecord.inventory || !invRecord.verified) {
    if (strictActualInventoryOnly) {
      return {
        ok: false,
        inventory_check: INVENTORY_CHECK_STATES.REJECTED,
        code: SPATIAL_ERROR_CODES.UTILITY_INVENTORY_UNVERIFIED_BLOCKED,
        reason: `Blocked ${grenade} for ${actorLabelForMsg}: no verified actual inventory (${invRecord.source || 'missing'}) in Before scene.`,
        grenade,
        mode,
        source: invRecord.source,
        actorId: actorLabelForMsg,
        inventoryScope,
        appliesToFocus: actorInfo.isFocus,
      };
    }
    if (!actorInfo.isFocus && resolveVerifiedFocusInventory(opts)) {
      return { ok: true, inventory_check: INVENTORY_CHECK_STATES.UNVERIFIED, grenade, mode, source: resolveVerifiedFocusInventory(opts).source, appliesToFocus: false };
    }
    return { ok: true, inventory_check: INVENTORY_CHECK_STATES.UNVERIFIED, grenade, mode, source: null };
  }

  const available = extractInventoryGrenadeCapacity(invRecord.inventory, grenade);
  if (available === null) {
    if (strictActualInventoryOnly) {
      return {
        ok: false,
        inventory_check: INVENTORY_CHECK_STATES.REJECTED,
        code: SPATIAL_ERROR_CODES.UTILITY_INVENTORY_UNVERIFIED_BLOCKED,
        reason: `Blocked ${grenade} for ${actorLabelForMsg}: ${grenade} count is missing from verified ${invRecord.source} inventory.`,
        grenade,
        mode,
        source: invRecord.source,
        actorId: actorLabelForMsg,
        inventoryScope,
        appliesToFocus: actorInfo.isFocus,
      };
    }
    return { ok: true, inventory_check: INVENTORY_CHECK_STATES.UNVERIFIED, grenade, mode, source: invRecord.source };
  }

  const usageMap = isPlainObjectOrNull(opts.inventoryUsage) ? opts.inventoryUsage : null;
  const usageKey = buildActorUsageKey(actorInfo, grenade);
  const alreadyUsed = usageMap && isStrictFiniteNumber(usageMap[usageKey]) && usageMap[usageKey] >= 0
    ? Math.floor(usageMap[usageKey])
    : 0;
  const requested = alreadyUsed + 1;

  if (requested > available) {
    if (mode === UTILITY_MODES.NEXT_ROUND_TEMPLATE && allowTemplateRequiresBuy) {
      if (usageMap) usageMap[usageKey] = requested;
      return {
        ok: true,
        inventory_check: INVENTORY_CHECK_STATES.TEMPLATE_REQUIRES_BUY,
        grenade,
        mode,
        source: invRecord.source,
        requested,
        available,
        actorId: actorLabelForMsg,
        appliesToFocus: actorInfo.isFocus,
        warning: SPATIAL_WARNING_CODES.TEMPLATE_REQUIRES_BUY,
      };
    }

    return {
      ok: false,
      inventory_check: INVENTORY_CHECK_STATES.REJECTED,
      code: SPATIAL_ERROR_CODES.UTILITY_NOT_IN_INVENTORY,
      reason: `Actor ${actorLabelForMsg} has ${available} ${grenade} in ${invRecord.source} inventory (requested #${requested}). Remove throw_utility and focus on verified positioning/angles.`,
      grenade,
      mode,
      source: invRecord.source,
      requested,
      available,
      actorId: actorLabelForMsg,
      appliesToFocus: actorInfo.isFocus,
    };
  }

  if (usageMap) usageMap[usageKey] = requested;
  return {
    ok: true,
    inventory_check: INVENTORY_CHECK_STATES.VERIFIED,
    grenade,
    mode,
    source: invRecord.source,
    requested,
    available,
    actorId: actorLabelForMsg,
    appliesToFocus: actorInfo.isFocus,
  };
}

const OPEN_MAP_SMOKE_JUMPTHROW_SET = new Set(OPEN_MAP_SMOKE_JUMPTHROW_MAPS);

function normalizeSideUpper(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'CT' || s === 'T') return s;
  return null;
}

function isJumpthrowUtility(element) {
  if (!element || typeof element !== 'object') return false;
  if (element.jumpthrow === true || element.is_jumpthrow === true || element.isJumpthrow === true) return true;
  const tech = String(element.throw_technique || element.throwTechnique || element.technique || element.throw_type || element.throwType || '').trim().toLowerCase();
  return tech === 'jumpthrow' || tech === 'jump_throw' || tech === 'jump';
}

function resolveBeforePlayerForThrow(element, opts) {
  const gb = isPlainObjectOrNull(opts.groundedBefore) ? opts.groundedBefore : null;
  if (!gb) return null;

  const actorRaw = element?.actorSlot
    ?? element?.actor_slot
    ?? element?.playerSlot
    ?? element?.player_slot
    ?? element?.actor
    ?? element?.playerId
    ?? element?.player_id
    ?? element?.throwerId
    ?? element?.thrower_id
    ?? element?.ownerId
    ?? element?.owner_id;
  const actorKey = normalizeActorKey(actorRaw);
  const elSide = normalizeSideUpper(element?.side);

  const candidates = [];
  if (Array.isArray(gb.players)) {
    for (let i = 0; i < gb.players.length; i += 1) {
      if (isPlainObjectOrNull(gb.players[i])) candidates.push(gb.players[i]);
    }
  }
  if (isPlainObjectOrNull(gb.focusPlayer)) {
    candidates.push(gb.focusPlayer);
  }
  if (Array.isArray(gb.layers?.before)) {
    for (let i = 0; i < gb.layers.before.length; i += 1) {
      const item = gb.layers.before[i];
      if (isPlainObjectOrNull(item) && (item.kind === 'token' || item.type === 'token' || item.kind === 'player')) {
        candidates.push(item);
      }
    }
  }

  if (actorKey) {
    for (let i = 0; i < candidates.length; i += 1) {
      const p = candidates[i];
      const pKeys = [p.slot, p.label, p.playerId, p.player_id, p.id, p.name]
        .map(normalizeActorKey)
        .filter(Boolean);
      if (pKeys.includes(actorKey)) return p;
    }
    return null;
  }

  const focus = isPlainObjectOrNull(gb.focusPlayer)
    ? gb.focusPlayer
    : candidates.find((p) => p.isFocus === true) || null;
  if (!focus) return null;
  const focusSide = normalizeSideUpper(focus.side);
  if (elSide && focusSide && elSide !== focusSide) {
    return null;
  }
  return focus;
}

function checkActorAliveForThrow(element, opts) {
  if (element?.hp === 0 || element?.alive === false || opts.actorHp === 0) {
    return {
      ok: false,
      code: SPATIAL_ERROR_CODES.DEAD_PLAYER_CANNOT_THROW,
      reason: 'Dead player (hp === 0 in Before) cannot throw utility.',
    };
  }
  const matched = resolveBeforePlayerForThrow(element, opts);
  if (matched && (matched.hp === 0 || matched.alive === false)) {
    const label = matched.slot || matched.label || matched.playerId || 'focus player';
    return {
      ok: false,
      code: SPATIAL_ERROR_CODES.DEAD_PLAYER_CANNOT_THROW,
      reason: `Dead player ${label} (hp === 0 in Before) cannot throw utility.`,
    };
  }
  return { ok: true };
}

function extractUtilityEndpoints(el) {
  let originPt;
  if (isPlainObjectOrNull(el.origin)) {
    originPt = { ...el.origin, level: el.origin.level ?? el.fromLevel ?? el.level };
  } else if (isPlainObjectOrNull(el.from)) {
    originPt = { ...el.from, level: el.from.level ?? el.fromLevel ?? el.level };
  } else {
    originPt = {
      x: el.fromX !== undefined ? el.fromX : el.x,
      y: el.fromY !== undefined ? el.fromY : el.y,
      level: el.fromLevel ?? el.level,
    };
  }

  let landingPt;
  if (isPlainObjectOrNull(el.landing)) {
    landingPt = { ...el.landing, level: el.landing.level ?? el.toLevel ?? el.level };
  } else if (isPlainObjectOrNull(el.to)) {
    landingPt = { ...el.to, level: el.to.level ?? el.toLevel ?? el.level };
  } else {
    landingPt = {
      x: el.toX !== undefined ? el.toX : el.x2,
      y: el.toY !== undefined ? el.toY : el.y2,
      level: el.toLevel ?? el.landingLevel ?? el.level,
    };
  }

  return { originPt, landingPt };
}

function hasNearbyCrossDeckPortal(normMap, originPt, landingPt, proximityPx = CROSS_DECK_PORTAL_PROXIMITY_PX) {
  if (!normMap || !isMultiLevelMap(normMap)) return true;
  if (originPt.level === landingPt.level) return true;
  const nav = loadNavGrid(normMap);
  if (!nav) return false;

  const fromLayer = nav.layerIdxByName.get(originPt.level);
  const toLayer = nav.layerIdxByName.get(landingPt.level);
  if (fromLayer === undefined || toLayer === undefined) return false;

  const cellPx = nav.cell_px;
  const half = cellPx / 2;
  for (const edgeList of nav.edgesByNode.values()) {
    for (let i = 0; i < edgeList.length; i += 1) {
      const e = edgeList[i];
      if (e.fromLayer !== fromLayer || e.toLayer !== toLayer) continue;
      const fx = e.fromX * cellPx + half;
      const fy = e.fromY * cellPx + half;
      const tx = e.toX * cellPx + half;
      const ty = e.toY * cellPx + half;
      const dOrigin = Math.hypot(originPt.x - fx, originPt.y - fy);
      const dLanding = Math.hypot(landingPt.x - tx, landingPt.y - ty);
      if (dOrigin <= proximityPx && dLanding <= proximityPx) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Validates a `utility_vector` (or `throw_utility`) element:
 *   - Origin must be inside [0..1024] and walkable (snap <= 52px)
 *   - Landing must be inside [0..1024] and walkable (smoke/molotov/he/decoy <= 64px, flash <= 80px)
 *   - Off-map origin/landing fails with `UTILITY_OUT_OF_MAP`
 *   - Cross-deck throw without nearby ramp/stairs/vents portal warns `CROSS_DECK_UTILITY_REVIEW`
 */
export function validateUtilityVectorElement(mapName, element, options = {}) {
  const opts = isPlainObjectOrNull(options) ? options : {};
  const report = opts.report || null;
  const idx = isStrictFiniteNumber(opts.index) ? opts.index : 0;

  if (!isPlainObjectOrNull(element) || hasForbiddenOwnKeys(element)) {
    const err = {
      ok: false,
      code: hasForbiddenOwnKeys(element) ? SPATIAL_ERROR_CODES.FORBIDDEN_KEY : SPATIAL_ERROR_CODES.INVALID_ELEMENT,
      reason: 'utility_vector element must be a safe plain object',
      field: `utility_vector[${idx}]`,
    };
    recordRejection(report, { id: `uvec_${idx}`, kind: 'utility_vector', field: err.field }, err);
    return err;
  }

  const id = safeElementId(element.id, 'utility_vector', idx);
  const kind = element.kind || 'utility_vector';
  const grenade = classifyUtilityGrenadeKind(element.grenade || element.utility_type || element.utilityType || element.type);
  const { originPt, landingPt } = extractUtilityEndpoints(element);

  if (hasForbiddenOwnKeys(originPt) || hasForbiddenOwnKeys(landingPt)) {
    const err = {
      ok: false,
      code: SPATIAL_ERROR_CODES.FORBIDDEN_KEY,
      reason: 'Forbidden prototype key in utility_vector coordinates',
      field: `${id}.origin`,
    };
    recordRejection(report, { id, kind, field: err.field }, err);
    return err;
  }

  const originRes = validateWalkablePoint(mapName, originPt, {
    level: originPt.level ?? opts.level,
    defaultLevel: opts.defaultLevel || 'upper',
    maxRadiusPx: UTILITY_ORIGIN_SNAP_RADIUS_PX,
    respectWalls: opts.respectWalls !== false,
    field: `${id}.origin`,
  });
  if (!originRes.ok) {
    const code = originRes.code === SPATIAL_ERROR_CODES.OFF_MAP_VOID
      ? SPATIAL_ERROR_CODES.UTILITY_OUT_OF_MAP
      : originRes.code;
    const err = { ok: false, code, reason: originRes.reason, field: originRes.field, level: originRes.level || null };
    recordRejection(report, { id, kind, field: 'origin' }, err);
    return err;
  }

  const landingMaxRadiusPx = resolveUtilityLandingMaxRadius(grenade);
  const landingRes = validateWalkablePoint(mapName, landingPt, {
    level: landingPt.level ?? originRes.level ?? opts.level,
    defaultLevel: originRes.level || opts.defaultLevel || 'upper',
    maxRadiusPx: landingMaxRadiusPx,
    respectWalls: opts.respectWalls !== false,
    field: `${id}.landing`,
  });
  if (!landingRes.ok) {
    const code = landingRes.code === SPATIAL_ERROR_CODES.OFF_MAP_VOID
      ? SPATIAL_ERROR_CODES.UTILITY_OUT_OF_MAP
      : landingRes.code;
    const err = { ok: false, code, reason: landingRes.reason, field: landingRes.field, level: landingRes.level || null };
    recordRejection(report, { id, kind, field: 'landing' }, err);
    return err;
  }

  const aliveRes = checkActorAliveForThrow(element, opts);
  if (!aliveRes.ok) {
    const err = {
      ok: false,
      code: aliveRes.code,
      reason: aliveRes.reason,
      field: `${id}.actor`,
      grenade,
    };
    recordRejection(report, { id, kind, field: 'actor' }, err);
    return err;
  }

  const invRes = checkUtilityInventoryFeasibility(element, {
    grenade,
    focusInventory: opts.focusInventory,
    groundedBefore: opts.groundedBefore,
    focusPlayerId: opts.focusPlayerId,
    focusSlot: opts.focusSlot,
    mode: opts.mode,
    strictActualInventoryOnly: opts.strictActualInventoryOnly,
    allowTemplateRequiresBuy: opts.allowTemplateRequiresBuy,
    inventoryUsage: opts.inventoryUsage,
  });

  if (!invRes.ok) {
    recordInventoryCheck(report, INVENTORY_CHECK_STATES.REJECTED);
    const err = {
      ok: false,
      code: invRes.code,
      reason: invRes.reason,
      field: `${id}.grenade`,
      grenade,
      requested: invRes.requested,
      available: invRes.available,
      inventory_check: INVENTORY_CHECK_STATES.REJECTED,
    };
    recordRejection(report, { id, kind, field: 'inventory' }, err);
    return err;
  }

  recordInventoryCheck(report, invRes.inventory_check);

  const warnings = [];
  if (originRes.warning || landingRes.warning) {
    const w = originRes.warning || landingRes.warning;
    warnings.push(w);
    appendUniqueWarning(report, w);
  }
  if (invRes.warning) {
    warnings.push(invRes.warning);
    appendUniqueWarning(report, invRes.warning);
  }

  const normMap = normalizeMapName(mapName);
  const crossDeck = Boolean(normMap && isMultiLevelMap(normMap) && originRes.level !== landingRes.level);
  if (crossDeck && !hasNearbyCrossDeckPortal(normMap, originRes, landingRes)) {
    warnings.push(SPATIAL_WARNING_CODES.CROSS_DECK_UTILITY_REVIEW);
    appendUniqueWarning(report, SPATIAL_WARNING_CODES.CROSS_DECK_UTILITY_REVIEW);
  }

  const throwDistPx = round1(Math.hypot(landingRes.x - originRes.x, landingRes.y - originRes.y));
  const maxThrowDistPx = (grenade === 'smoke' && OPEN_MAP_SMOKE_JUMPTHROW_SET.has(normMap) && isJumpthrowUtility(element))
    ? MAX_OPEN_MAP_SMOKE_THROW_DISTANCE_PX
    : MAX_UTILITY_THROW_DISTANCE_PX;
  if (throwDistPx > maxThrowDistPx) {
    warnings.push(SPATIAL_WARNING_CODES.IMPLAUSIBLE_THROW_DISTANCE);
    appendUniqueWarning(report, SPATIAL_WARNING_CODES.IMPLAUSIBLE_THROW_DISTANCE);
  }

  recordSnap(report, { id, kind, field: 'origin' }, originRes);
  recordSnap(report, { id, kind, field: 'landing' }, landingRes);

  const out = {
    ...element,
    level: originRes.level,
    inventory_check: invRes.inventory_check,
  };
  if (isPlainObjectOrNull(element.origin)) {
    out.origin = { ...element.origin, x: originRes.x, y: originRes.y };
  }
  if (isPlainObjectOrNull(element.from)) {
    out.from = { ...element.from, x: originRes.x, y: originRes.y, level: originRes.level };
  }
  if ('fromX' in out || 'fromY' in out) {
    out.fromX = originRes.x;
    out.fromY = originRes.y;
  }
  if ('x' in out || 'y' in out) {
    out.x = originRes.x;
    out.y = originRes.y;
  }

  if (isPlainObjectOrNull(element.landing)) {
    out.landing = { ...element.landing, x: landingRes.x, y: landingRes.y };
  }
  if (isPlainObjectOrNull(element.to)) {
    out.to = { ...element.to, x: landingRes.x, y: landingRes.y, level: landingRes.level };
  }
  if ('toX' in out || 'toY' in out) {
    out.toX = landingRes.x;
    out.toY = landingRes.y;
  }
  if ('x2' in out || 'y2' in out) {
    out.x2 = landingRes.x;
    out.y2 = landingRes.y;
  }

  return {
    ok: true,
    element: out,
    grenade,
    inventory_check: invRes.inventory_check,
    throwDistPx,
    originSnapped: originRes.snapped,
    landingSnapped: landingRes.snapped,
    snapped: originRes.snapped || landingRes.snapped,
    originDistPx: originRes.distPx,
    landingDistPx: landingRes.distPx,
    crossDeck,
    warnings,
    navAvailable: Boolean(originRes.navAvailable && landingRes.navAvailable),
  };
}

export function findNearestBlockingWallAlongRay(normMap, originPt, angleDeg, maxLen, level, { forSight = true } = {}) {
  if (!normMap) return null;
  const tactics = loadMapTactics(normMap);
  const walls = Array.isArray(tactics?.occlusion_walls) ? tactics.occlusion_walls : [];
  if (walls.length === 0) return null;

  const isMulti = isMultiLevelMap(normMap);
  const rad = (angleDeg * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);

  let nearestHit = null;
  for (let i = 0; i < walls.length; i += 1) {
    const w = walls[i];
    if (!w || !w.from || !w.to) continue;
    if (forSight ? w.blocks_sight === false : w.blocks_sight === false && w.blocks_utility === false) continue;
    if (!areLevelsCompatible(level, w.level, { isMultiLevel: isMulti, allowUnknownLevel: true })) {
      continue;
    }
    const qx = Number(w.from.x);
    const qy = Number(w.from.y);
    const sx = Number(w.to.x) - qx;
    const sy = Number(w.to.y) - qy;
    if (!Number.isFinite(qx) || !Number.isFinite(qy) || !Number.isFinite(sx) || !Number.isFinite(sy)) {
      continue;
    }

    const denom = dx * sy - dy * sx;
    if (Math.abs(denom) <= 1e-9) continue;

    const qpx = qx - originPt.x;
    const qpy = qy - originPt.y;
    const t = (qpx * sy - qpy * sx) / denom;
    const u = (qpx * dy - qpy * dx) / denom;

    if (t >= 0 && t <= maxLen && u >= 0 && u <= 1) {
      if (!nearestHit || t < nearestHit.distPx) {
        nearestHit = {
          distPx: t,
          wallId: w.id || `wall_${i}`,
          hitPoint: {
            x: round1(originPt.x + dx * t),
            y: round1(originPt.y + dy * t),
          },
        };
      }
    }
  }
  return nearestHit;
}

export function doesSegmentCrossBlockingWall(normMap, ptA, ptB, level = 'upper', { forSight = true, marginPx = 0.5 } = {}) {
  if (!normMap || !ptA || !ptB) return null;
  const dx = Number(ptB.x) - Number(ptA.x);
  const dy = Number(ptB.y) - Number(ptA.y);
  const dist = Math.hypot(dx, dy);
  if (!Number.isFinite(dist) || dist <= marginPx * 2) return null;
  const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const startPt = {
    x: Number(ptA.x) + (dx / dist) * marginPx,
    y: Number(ptA.y) + (dy / dist) * marginPx,
  };
  return findNearestBlockingWallAlongRay(normMap, startPt, angleDeg, Math.max(0, dist - marginPx * 2), level, { forSight });
}

function doesPolylineCrossBlockingWall(normMap, points, { forSight = false } = {}) {
  if (!normMap || !Array.isArray(points) || points.length < 2) return false;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    if (!a || !b) continue;
    if (a.level && b.level && a.level !== b.level) continue;
    if (doesSegmentCrossBlockingWall(normMap, a, b, a.level || b.level || 'upper', { forSight })) {
      return true;
    }
  }
  return false;
}

function pickWallSafeSubpath(normMap, anchored, maxPts) {
  if (!Array.isArray(anchored) || anchored.length <= maxPts) return anchored;
  const cap = Math.max(2, maxPts);
  const picked = [anchored[0]];
  let lastIdx = 0;
  while (lastIdx < anchored.length - 1 && picked.length < cap - 1) {
    let best = lastIdx + 1;
    for (let j = anchored.length - 1; j > lastIdx + 1; j -= 1) {
      const a = anchored[lastIdx];
      const b = anchored[j];
      if (a.level !== b.level) continue;
      if (!doesSegmentCrossBlockingWall(normMap, a, b, a.level || 'upper', { forSight: false })) {
        best = j;
        break;
      }
    }
    picked.push(anchored[best]);
    lastIdx = best;
  }
  const endPt = anchored[anchored.length - 1];
  const lastPicked = picked[picked.length - 1];
  if (!lastPicked || lastPicked.x !== endPt.x || lastPicked.y !== endPt.y || lastPicked.level !== endPt.level) {
    picked.push(endPt);
  }
  return picked;
}

/**
 * Action 8.1.9: Resolves a map `choke_points` entry by exact `id` (or case-insensitive `id` / `name`).
 */
export function resolveChokePointById(mapName, chokePointId, preferredLevel = null) {
  const normMap = normalizeMapName(mapName);
  const rawId = String(chokePointId || '').trim();
  if (!normMap || !rawId) return null;
  const tactics = loadMapTactics(normMap);
  const list = Array.isArray(tactics?.choke_points) ? tactics.choke_points : [];
  if (list.length === 0) return null;

  const key = rawId.toLowerCase();
  const isMulti = isMultiLevelMap(normMap);
  const exact = list.find((c) => c && String(c.id || '').trim().toLowerCase() === key);
  const match = exact || list.find((c) => {
    if (!c) return false;
    if (isMulti && preferredLevel && c.level && c.level !== preferredLevel) return false;
    return String(c.name || '').trim().toLowerCase() === key || String(c.callout || '').trim().toLowerCase() === key;
  });
  if (!match || !match.center || !isStrictFiniteNumber(match.center.x) || !isStrictFiniteNumber(match.center.y)) {
    return null;
  }
  return {
    id: String(match.id),
    name: String(match.name || match.id),
    callout: match.callout ? String(match.callout) : null,
    level: isMulti ? (match.level === 'lower' ? 'lower' : 'upper') : 'upper',
    center: { x: round1(match.center.x), y: round1(match.center.y) },
    radius: isStrictFiniteNumber(match.radius) ? match.radius : 28,
  };
}

/**
 * Action 8.1.9: When a blocking wall sits between `originPt` and `targetPt`, routes `A*`
 * via `computeWalkablePath` and returns the furthest unobstructed opening/corner waypoint
 * along the route (or nearest choke point on the route) so `hold_angle` aims at the real
 * opening instead of staring straight into a wall or a static bombsite center.
 */
export function findFirstClearWaypointAlongPath(mapName, originPt, targetPt, level = 'upper', { maxExpansions = ASTAR_MAX_EXPANSIONS } = {}) {
  const normMap = normalizeMapName(mapName);
  if (!normMap || !originPt || !targetPt) return null;
  const effLevel = normalizeLevelForMap(normMap, level, 'upper');
  const targetLevel = normalizeLevelForMap(normMap, targetPt.level ?? effLevel, effLevel);
  const navRes = computeWalkablePath(
    normMap,
    { radar_x: Number(originPt.x), radar_y: Number(originPt.y), level: effLevel },
    { radar_x: Number(targetPt.x), radar_y: Number(targetPt.y), level: targetLevel },
    { space: 'radar', levelA: effLevel, levelB: targetLevel, maxExpansions, includePoints: true }
  );
  if (!navRes?.available || !navRes.reachable || !Array.isArray(navRes.points) || navRes.points.length < 2) {
    return null;
  }

  const sameDeckPts = [];
  for (let i = 1; i < navRes.points.length; i += 1) {
    const pt = navRes.points[i];
    if (!pt || !isStrictFiniteNumber(pt.x) || !isStrictFiniteNumber(pt.y)) continue;
    if (pt.level && pt.level !== effLevel) break;
    sameDeckPts.push({ x: round1(pt.x), y: round1(pt.y), level: effLevel });
  }
  if (sameDeckPts.length === 0) return null;

  const tactics = loadMapTactics(normMap);
  const chokes = Array.isArray(tactics?.choke_points) ? tactics.choke_points : [];
  let bestPt = null;
  let bestDist = 0;

  for (let i = 0; i < sameDeckPts.length; i += 1) {
    const pt = sameDeckPts[i];
    const dist = Math.hypot(pt.x - originPt.x, pt.y - originPt.y);
    if (dist < 10) continue;
    const hit = doesSegmentCrossBlockingWall(normMap, originPt, pt, effLevel, { forSight: true, marginPx: 1 });
    if (hit) break;
    bestPt = pt;
    bestDist = dist;
  }

  if (!bestPt) return null;

  const matchedChoke = chokes.find((c) => {
    if (!c || !c.center || (isMultiLevelMap(normMap) && c.level && c.level !== effLevel)) return false;
    const rad = isStrictFiniteNumber(c.radius) ? Math.max(c.radius, 30) : 34;
    return Math.hypot(c.center.x - bestPt.x, c.center.y - bestPt.y) <= rad;
  }) || null;

  const angleDeg = round1((Math.atan2(bestPt.y - originPt.y, bestPt.x - originPt.x) * 180) / Math.PI);
  return {
    point: bestPt,
    angleDeg,
    distPx: round1(bestDist),
    chokeId: matchedChoke ? String(matchedChoke.id) : null,
    chokeCallout: matchedChoke?.callout ? String(matchedChoke.callout) : null,
    viaAStar: true,
    path_m: navRes.path_m ?? null,
  };
}

/**
 * v8.2 Action 8.2.7: Verifies that every locked active world element (active smoke,
 * molotov/fire, bomb) from the frozen Before scene remains present and unmoved in a
 * candidate After world-elements list.
 */
export function verifyWorldStateElementsPreserved(lockedWorldElements = [], candidateWorldElements = [], { tolerancePx = 2.0 } = {}) {
  const lockedList = Array.isArray(lockedWorldElements) ? lockedWorldElements : [];
  const candidateList = Array.isArray(candidateWorldElements) ? candidateWorldElements : [];
  const tol = isStrictFiniteNumber(tolerancePx) && tolerancePx >= 0 ? tolerancePx : 2.0;
  const violations = [];

  for (let i = 0; i < lockedList.length; i += 1) {
    const lk = lockedList[i];
    if (!lk || typeof lk !== 'object') continue;
    const lkKind = String(lk.kind || '').trim().toLowerCase();
    const lkX = Number(lk.radar_x ?? lk.x);
    const lkY = Number(lk.radar_y ?? lk.y);
    const lkLevel = typeof lk.level === 'string' && lk.level ? lk.level.toLowerCase() : 'upper';
    if (!lkKind || !Number.isFinite(lkX) || !Number.isFinite(lkY)) continue;

    const matched = candidateList.find((c) => {
      if (!c || typeof c !== 'object') return false;
      const cKind = String(c.kind || '').trim().toLowerCase();
      if (cKind !== lkKind) return false;
      const cLevel = typeof c.level === 'string' && c.level ? c.level.toLowerCase() : 'upper';
      if (cLevel !== lkLevel) return false;
      const cX = Number(c.radar_x ?? c.x);
      const cY = Number(c.radar_y ?? c.y);
      if (!Number.isFinite(cX) || !Number.isFinite(cY)) return false;
      if (lkKind === 'bomb' && lk.state && c.state && String(c.state).toLowerCase() !== String(lk.state).toLowerCase()) {
        return false;
      }
      return Math.hypot(cX - lkX, cY - lkY) <= tol;
    });

    if (!matched) {
      violations.push({
        code: SPATIAL_ERROR_CODES.LOCKED_WORLD_STATE_VIOLATION,
        id: lk.id || `world_${i}`,
        kind: lkKind,
        reason: `Locked world element "${lk.id || lkKind}" (${lkKind} at ${lkX}, ${lkY} [${lkLevel}]) was removed or moved`,
      });
    }
  }

  return {
    ok: violations.length === 0,
    violations,
  };
}

/**
 * Validates and clips a `sightline_cone` (or `hold_angle`) element:
 *   - Origin must be strictly inside [0..1024] (`OUT_OF_MAP_BOUNDS`)
 *   - `length_px` is bounded to [30..360]
 *   - Ray-casts centerline against `tactical_geometry.mjs` `occlusion_walls`:
 *     clips rendered length at the nearest wall intersection, and emits
 *     `SIGHTLINE_BLOCKED_BY_WALL` when hit distance `< 24px`.
 */
export function validateSightlineConeElement(mapName, element, options = {}) {
  const opts = isPlainObjectOrNull(options) ? options : {};
  const report = opts.report || null;
  const idx = isStrictFiniteNumber(opts.index) ? opts.index : 0;

  if (!isPlainObjectOrNull(element) || hasForbiddenOwnKeys(element)) {
    const err = {
      ok: false,
      code: hasForbiddenOwnKeys(element) ? SPATIAL_ERROR_CODES.FORBIDDEN_KEY : SPATIAL_ERROR_CODES.INVALID_ELEMENT,
      reason: 'sightline_cone element must be a safe plain object',
      field: `sightline_cone[${idx}]`,
    };
    recordRejection(report, { id: `sight_${idx}`, kind: 'sightline_cone', field: err.field }, err);
    return err;
  }

  const id = safeElementId(element.id, 'sightline_cone', idx);
  const kind = element.kind || 'sightline_cone';
  const rawPos = isPlainObjectOrNull(element.position)
    ? { ...element.position, level: element.level ?? element.position.level }
    : (isPlainObjectOrNull(element.at)
      ? { ...element.at, level: element.level ?? element.at.level }
      : {
          x: element.atX !== undefined ? element.atX : element.x,
          y: element.atY !== undefined ? element.atY : element.y,
          level: element.level,
        });

  const bounds = validateRadarBounds(rawPos, `${id}.position`);
  if (!bounds.ok) {
    recordRejection(report, { id, kind, field: 'position' }, bounds);
    return { ok: false, code: bounds.code, reason: bounds.reason, field: bounds.field };
  }

  const normMap = normalizeMapName(mapName);
  const level = normalizeLevelForMap(normMap, rawPos.level ?? opts.level, opts.defaultLevel || 'upper');

  // Resolve centerline angle_deg (explicit or derived from aimAt target)
  let angleDeg = isStrictFiniteNumber(element.angle_deg)
    ? element.angle_deg
    : (isStrictFiniteNumber(element.angleDeg) ? element.angleDeg : null);
  if (angleDeg === null && isPlainObjectOrNull(element.aimAt)) {
    const aimBounds = validateRadarBounds(element.aimAt, `${id}.aimAt`);
    if (aimBounds.ok) {
      const adx = aimBounds.point.x - bounds.point.x;
      const ady = aimBounds.point.y - bounds.point.y;
      if (Math.hypot(adx, ady) >= 1e-6) {
        angleDeg = round1((Math.atan2(ady, adx) * 180) / Math.PI);
      }
    }
  }
  if (angleDeg === null) {
    angleDeg = 0;
  }
  while (angleDeg > 180) angleDeg -= 360;
  while (angleDeg < -180) angleDeg += 360;
  angleDeg = round1(angleDeg);

  const rawLength = isStrictFiniteNumber(element.length_px)
    ? element.length_px
    : (isStrictFiniteNumber(element.lengthPx) ? element.lengthPx : 140);
  const clampedLength = round1(Math.max(SIGHTLINE_MIN_LENGTH_PX, Math.min(SIGHTLINE_MAX_LENGTH_PX, rawLength)));

  const wallHit = findNearestBlockingWallAlongRay(normMap, bounds.point, angleDeg, clampedLength, level);
  const warnings = [];
  let finalLength = clampedLength;
  let clipped = false;
  let blockedImmediately = false;
  let blockedByWallId = null;

  if (wallHit) {
    finalLength = round1(Math.max(0, wallHit.distPx));
    clipped = finalLength < clampedLength;
    blockedByWallId = wallHit.wallId;
    if (wallHit.distPx < SIGHTLINE_IMMEDIATE_BLOCK_PX) {
      blockedImmediately = true;
      warnings.push(SPATIAL_WARNING_CODES.SIGHTLINE_BLOCKED_BY_WALL);
      appendUniqueWarning(report, SPATIAL_WARNING_CODES.SIGHTLINE_BLOCKED_BY_WALL);
    }
  }

  const out = {
    ...element,
    level,
    angle_deg: angleDeg,
    length_px: finalLength,
  };
  if (isPlainObjectOrNull(element.position)) {
    out.position = { ...element.position, x: bounds.point.x, y: bounds.point.y };
  }
  if ('x' in out || 'y' in out) {
    out.x = bounds.point.x;
    out.y = bounds.point.y;
  }

  return {
    ok: true,
    element: out,
    originalLengthPx: clampedLength,
    lengthPx: finalLength,
    clipped,
    blockedImmediately,
    blockedByWallId,
    hitPoint: wallHit ? wallHit.hitPoint : null,
    warnings,
  };
}

/**
 * Batch spatial validator for Action 2.1.2 + 2.1.3:
 * (`token`/`player`, `move_player`, `utility_vector`/`throw_utility`, `sightline_cone`/`hold_angle`).
 * Produces `{ accepted, rejected, grounding_report }` cleanly without mutating inputs.
 */
export function validateSpatialElements(mapName, elements = [], options = {}) {
  const opts = isPlainObjectOrNull(options) ? options : {};
  const report = opts.report || createEmptyGroundingReport();
  const accepted = [];
  const rejected = [];

  if (!Array.isArray(elements)) {
    return { accepted, rejected, grounding_report: report };
  }

  const inventoryUsage = isPlainObjectOrNull(opts.inventoryUsage)
    ? opts.inventoryUsage
    : { smoke: 0, flash: 0, molotov: 0, he: 0 };

  for (let i = 0; i < elements.length; i += 1) {
    const raw = elements[i];
    if (!isPlainObjectOrNull(raw) || hasForbiddenOwnKeys(raw)) {
      const code = hasForbiddenOwnKeys(raw) ? SPATIAL_ERROR_CODES.FORBIDDEN_KEY : SPATIAL_ERROR_CODES.INVALID_ELEMENT;
      const err = { ok: false, code, reason: 'Element must be a safe plain object', field: `elements[${i}]` };
      recordRejection(report, { id: `el_${i}`, kind: 'unknown', field: err.field }, err);
      rejected.push({ index: i, ...err });
      continue;
    }

    const kind = String(raw.kind || raw.type || '').trim().toLowerCase();
    if (kind === 'token' || kind === 'player') {
      const res = validateTokenElement(mapName, raw, { ...opts, report, index: i });
      if (res.ok) accepted.push(res.element);
      else rejected.push({ index: i, id: safeElementId(raw.id, 'token', i), kind, ...res });
      continue;
    }

    if (kind === 'move_player') {
      const res = validateMovePlayerElement(mapName, raw, { ...opts, report, index: i });
      if (res.ok) accepted.push(res.element);
      else rejected.push({ index: i, id: safeElementId(raw.id, 'move_player', i), kind, ...res });
      continue;
    }

    if (kind === 'utility_vector' || kind === 'throw_utility') {
      const res = validateUtilityVectorElement(mapName, raw, { ...opts, report, inventoryUsage, index: i });
      if (res.ok) accepted.push(res.element);
      else rejected.push({ index: i, id: safeElementId(raw.id, 'utility_vector', i), kind, ...res });
      continue;
    }

    if (kind === 'sightline_cone' || kind === 'hold_angle') {
      const res = validateSightlineConeElement(mapName, raw, { ...opts, report, index: i });
      if (res.ok) accepted.push(res.element);
      else rejected.push({ index: i, id: safeElementId(raw.id, 'sightline_cone', i), kind, ...res });
      continue;
    }

    // Other element kinds pass through until subsequent actions
    accepted.push({ ...raw });
  }

  return {
    accepted,
    rejected,
    grounding_report: report,
  };
}
