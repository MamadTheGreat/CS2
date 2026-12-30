/**
 * MatchMind CS2 — v6.0 Phase 3 Tactical Geometry Helper (Action 3.1.3)
 *
 * Pure, deterministic spatial helper aligned with:
 *   - /demo-extractor/map_callouts.mjs (MAP_RADAR_META, worldToRadarPixel, normalizeMapName)
 *   - /demo-extractor/data/map_tactics/<map>.json (Schema v1.0.0, [0..1024] radar space)
 *   - /demo-extractor/node_pipeline.mjs (TTD_SMOKE_RADIUS_U = 144, TTD_OCCLUSION_MAX_DZ_U = 130)
 *
 * Provides:
 *   1. Cached, traversal-safe loading of calibrated map tactics JSON files
 *   2. Point-in-choke, bombsite entrance, common hold & sightline matching
 *   3. Deck-aware segment-to-circle smoke occlusion checks (smoke_obscured)
 *   4. Same-deck teammate & player distance calculation in Source 2 units and meters
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MAP_RADAR_META,
  RADAR_CANVAS_SIZE,
  SUPPORTED_CALLOUT_MAPS,
  normalizeMapName,
  worldToRadarPixel,
} from './map_callouts.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const MAP_TACTICS_DIR = path.join(__dirname, 'data', 'map_tactics');
export const UNITS_PER_METER = 39.3701;
export const DEFAULT_SMOKE_RADIUS_U = 144;
export const DEFAULT_SMOKE_BLOOM_SEC = 1.5;
export const DEFAULT_SMOKE_EXPIRE_SEC = 18.0;
export const SAME_DECK_MAX_DZ_U = 130;
export const DEFAULT_SIGHTLINE_BUFFER_PX = 18;

const SUPPORTED_SET = new Set(SUPPORTED_CALLOUT_MAPS);
const TACTICS_CACHE = new Map();

function finiteOrNull(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function roundTo(value, decimals = 2) {
  const n = finiteOrNull(value);
  if (n === null) return null;
  const factor = 10 ** decimals;
  return Math.round(n * factor) / factor;
}

function normalizeExplicitLevel(level) {
  if (typeof level !== 'string') return null;
  const s = level.trim().toLowerCase();
  if (s === 'upper' || s === 'lower' || s === 'shared') return s;
  return null;
}

export function clearMapTacticsCache() {
  TACTICS_CACHE.clear();
}

export function isMultiLevelMap(mapName) {
  const norm = normalizeMapName(mapName);
  if (!norm || !SUPPORTED_SET.has(norm)) return false;
  return MAP_RADAR_META[norm]?.z_threshold !== null;
}

export function loadMapTactics(mapName) {
  const norm = normalizeMapName(mapName);
  if (!norm || !SUPPORTED_SET.has(norm)) return null;
  if (TACTICS_CACHE.has(norm)) return TACTICS_CACHE.get(norm);

  const filePath = path.join(MAP_TACTICS_DIR, `${norm}.json`);
  const resolved = path.resolve(filePath);
  const baseDir = path.resolve(MAP_TACTICS_DIR) + path.sep;
  if (!resolved.startsWith(baseDir) || !fs.existsSync(resolved)) {
    TACTICS_CACHE.set(norm, null);
    return null;
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(resolved, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || parsed.map_name !== norm) {
      TACTICS_CACHE.set(norm, null);
      return null;
    }
    TACTICS_CACHE.set(norm, parsed);
    return parsed;
  } catch {
    TACTICS_CACHE.set(norm, null);
    return null;
  }
}

export function unitsToMeters(units) {
  const n = finiteOrNull(units);
  if (n === null || n < 0) return null;
  return roundTo(n / UNITS_PER_METER, 2);
}

export function radarDistancePx(a, b) {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return null;
  const ax = finiteOrNull(a.radar_x ?? a.x);
  const ay = finiteOrNull(a.radar_y ?? a.y);
  const bx = finiteOrNull(b.radar_x ?? b.x);
  const by = finiteOrNull(b.radar_y ?? b.y);
  if (ax === null || ay === null || bx === null || by === null) return null;
  return Math.hypot(bx - ax, by - ay);
}

export function worldDistance2D(a, b) {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return null;
  const ax = finiteOrNull(a.x ?? a.pos_x);
  const ay = finiteOrNull(a.y ?? a.pos_y);
  const bx = finiteOrNull(b.x ?? b.pos_x);
  const by = finiteOrNull(b.y ?? b.pos_y);
  if (ax === null || ay === null || bx === null || by === null) return null;
  return Math.hypot(bx - ax, by - ay);
}

export function pointToSegmentDistance(point, segStart, segEnd) {
  const px = finiteOrNull(point?.radar_x ?? point?.x);
  const py = finiteOrNull(point?.radar_y ?? point?.y);
  const ax = finiteOrNull(segStart?.radar_x ?? segStart?.x);
  const ay = finiteOrNull(segStart?.radar_y ?? segStart?.y);
  const bx = finiteOrNull(segEnd?.radar_x ?? segEnd?.x);
  const by = finiteOrNull(segEnd?.radar_y ?? segEnd?.y);
  if (px === null || py === null || ax === null || ay === null || bx === null || by === null) {
    return null;
  }

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) {
    return {
      distance: Math.hypot(px - ax, py - ay),
      t: 0,
      closest: { x: ax, y: ay },
    };
  }

  const rawT = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  const t = Math.max(0, Math.min(1, rawT));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return {
    distance: Math.hypot(px - cx, py - cy),
    t,
    closest: { x: roundTo(cx, 2), y: roundTo(cy, 2) },
  };
}

export function resolveDeckLevel(mapName, zOrLevel) {
  const norm = normalizeMapName(mapName);
  if (!norm || !SUPPORTED_SET.has(norm)) return null;
  const meta = MAP_RADAR_META[norm];
  const explicit = normalizeExplicitLevel(zOrLevel);
  if (meta.z_threshold === null) {
    return 'shared';
  }
  if (explicit === 'upper' || explicit === 'lower') return explicit;
  const nz = finiteOrNull(zOrLevel);
  if (nz === null) return null;
  return nz >= meta.z_threshold ? 'upper' : 'lower';
}

export function areLevelsCompatible(levelA, levelB, options = {}) {
  const isMulti = Boolean(options.isMultiLevel);
  const allowUnknown = Boolean(options.allowUnknownLevel);
  const a = normalizeExplicitLevel(levelA);
  const b = normalizeExplicitLevel(levelB);
  const zA = finiteOrNull(options.zA);
  const zB = finiteOrNull(options.zB);
  const maxDz = finiteOrNull(options.maxDz) ?? SAME_DECK_MAX_DZ_U;

  if (!isMulti) {
    if (options.enforceDz && zA !== null && zB !== null && Math.abs(zA - zB) > maxDz) {
      return false;
    }
    return true;
  }

  if (a === null || b === null) return allowUnknown;
  if (a === b) return true;
  if (a === 'shared' || b === 'shared') return true;
  // Different decks (upper vs lower) on a multi-level map: strictly separated unless
  // caller explicitly enables ramp transition tolerance with both z values close together.
  if (options.allowRampDz && zA !== null && zB !== null && Math.abs(zA - zB) <= maxDz) {
    return true;
  }
  return false;
}

function extractRawCoords(point, quantizationUnits = 1) {
  if (!point || typeof point !== 'object') return null;
  const q = finiteOrNull(quantizationUnits) ?? 1;

  // Nested position property commonly present on parsed event objects
  if (point.position && typeof point.position === 'object') {
    return extractRawCoords({ ...point.position, level: point.level ?? point.position.level }, q);
  }

  const explicitLevel = normalizeExplicitLevel(point.level);
  const rx = finiteOrNull(point.radar_x);
  const ry = finiteOrNull(point.radar_y);
  if (rx !== null && ry !== null) {
    return {
      isRadar: true,
      x: null,
      y: null,
      z: finiteOrNull(point.z ?? point.pos_z),
      radar_x: rx,
      radar_y: ry,
      level: explicitLevel,
    };
  }

  const wx = finiteOrNull(point.x ?? point.pos_x);
  const wy = finiteOrNull(point.y ?? point.pos_y);
  if (wx !== null && wy !== null) {
    return {
      isRadar: false,
      x: wx,
      y: wy,
      z: finiteOrNull(point.z ?? point.pos_z),
      radar_x: null,
      radar_y: null,
      level: explicitLevel,
    };
  }

  const xq = finiteOrNull(point.x_q);
  const yq = finiteOrNull(point.y_q);
  if (xq !== null && yq !== null) {
    const zq = finiteOrNull(point.z_q);
    return {
      isRadar: false,
      x: xq * q,
      y: yq * q,
      z: zq !== null ? zq * q : null,
      radar_x: null,
      radar_y: null,
      level: explicitLevel,
    };
  }
  return null;
}

export function toRadarPointWithLevel(mapName, point, options = {}) {
  const norm = normalizeMapName(mapName);
  if (!norm || !SUPPORTED_SET.has(norm)) return null;
  const meta = MAP_RADAR_META[norm];
  const raw = extractRawCoords(point, options.quantizationUnits ?? 1);
  if (!raw) return null;

  const space = options.space || 'auto';
  const treatAsRadar = space === 'radar' || (space === 'auto' && raw.isRadar);
  let radarX = null;
  let radarY = null;
  let worldX = raw.x;
  let worldY = raw.y;
  const worldZ = raw.z;

  if (treatAsRadar) {
    const rx = raw.isRadar ? raw.radar_x : raw.x;
    const ry = raw.isRadar ? raw.radar_y : raw.y;
    if (rx === null || ry === null) return null;
    if (rx < 0 || rx > RADAR_CANVAS_SIZE || ry < 0 || ry > RADAR_CANVAS_SIZE) return null;
    radarX = roundTo(rx, 1);
    radarY = roundTo(ry, 1);
    worldX = roundTo(meta.pos_x + radarX * meta.scale, 1);
    worldY = roundTo(meta.pos_y - radarY * meta.scale, 1);
  } else {
    const pixel = worldToRadarPixel(norm, raw.x, raw.y);
    if (!pixel) return null;
    radarX = pixel.px;
    radarY = pixel.py;
  }

  const level = meta.z_threshold === null
    ? 'shared'
    : (raw.level === 'upper' || raw.level === 'lower'
      ? raw.level
      : resolveDeckLevel(norm, worldZ));

  return {
    x: worldX,
    y: worldY,
    z: worldZ,
    radar_x: radarX,
    radar_y: radarY,
    level,
    source_space: treatAsRadar ? 'radar' : 'world',
  };
}

function getTacticsAndMeta(mapName, options = {}) {
  const norm = normalizeMapName(mapName);
  if (!norm || !SUPPORTED_SET.has(norm)) return null;
  const tactics = options.tactics || loadMapTactics(norm);
  if (!tactics) return null;
  const meta = MAP_RADAR_META[norm];
  return {
    mapName: norm,
    tactics,
    meta,
    isMultiLevel: meta.z_threshold !== null,
  };
}

export function findMatchingChokePoints(mapName, point, options = {}) {
  const ctx = getTacticsAndMeta(mapName, options);
  if (!ctx) return [];
  const p = toRadarPointWithLevel(ctx.mapName, point, options);
  if (!p) return [];

  const extraPx = finiteOrNull(options.maxExtraPx) ?? 0;
  const matches = [];
  for (const choke of (ctx.tactics.choke_points || [])) {
    if (!areLevelsCompatible(p.level, choke.level, {
      isMultiLevel: ctx.isMultiLevel,
      allowUnknownLevel: options.allowUnknownLevel,
    })) continue;

    const distPx = radarDistancePx(p, choke.center);
    if (distPx === null) continue;
    const effectiveRadius = Number(choke.radius || 0) + extraPx;
    if (distPx <= effectiveRadius) {
      matches.push({
        ...choke,
        distance_px: roundTo(distPx, 1),
        distance_m: unitsToMeters(distPx * ctx.meta.scale),
        inside_radius: distPx <= Number(choke.radius || 0),
      });
    }
  }
  matches.sort((a, b) => a.distance_px - b.distance_px);
  return matches;
}

export function findNearestChokePoint(mapName, point, options = {}) {
  const ctx = getTacticsAndMeta(mapName, options);
  if (!ctx) return null;
  const p = toRadarPointWithLevel(ctx.mapName, point, options);
  if (!p) return null;

  const maxExtraPx = finiteOrNull(options.maxExtraPx);
  const strictRadius = options.strictRadius !== false;
  let best = null;

  for (const choke of (ctx.tactics.choke_points || [])) {
    if (!areLevelsCompatible(p.level, choke.level, {
      isMultiLevel: ctx.isMultiLevel,
      allowUnknownLevel: options.allowUnknownLevel,
    })) continue;

    const distPx = radarDistancePx(p, choke.center);
    if (distPx === null) continue;
    const radius = Number(choke.radius || 0);
    const limit = maxExtraPx !== null ? radius + maxExtraPx : (strictRadius ? radius : Infinity);
    if (distPx > limit) continue;

    if (!best || distPx < best.distance_px) {
      best = {
        ...choke,
        distance_px: roundTo(distPx, 1),
        distance_m: unitsToMeters(distPx * ctx.meta.scale),
        inside_radius: distPx <= radius,
      };
    }
  }
  return best;
}

export function findNearestBombsiteEntrance(mapName, point, options = {}) {
  const ctx = getTacticsAndMeta(mapName, options);
  if (!ctx) return null;
  const p = toRadarPointWithLevel(ctx.mapName, point, options);
  if (!p) return null;

  const maxDistPx = finiteOrNull(options.maxDistancePx) ?? 64;
  let best = null;
  for (const ent of (ctx.tactics.bombsite_entrances || [])) {
    if (!areLevelsCompatible(p.level, ent.level, {
      isMultiLevel: ctx.isMultiLevel,
      allowUnknownLevel: options.allowUnknownLevel,
    })) continue;

    const distPx = radarDistancePx(p, ent.entry_point);
    if (distPx === null || distPx > maxDistPx) continue;
    if (!best || distPx < best.distance_px) {
      best = {
        ...ent,
        distance_px: roundTo(distPx, 1),
        distance_m: unitsToMeters(distPx * ctx.meta.scale),
      };
    }
  }
  return best;
}

export function findNearestCommonHold(mapName, point, options = {}) {
  const ctx = getTacticsAndMeta(mapName, options);
  if (!ctx) return null;
  const p = toRadarPointWithLevel(ctx.mapName, point, options);
  if (!p) return null;

  const sideFilter = typeof options.side === 'string' ? options.side.trim().toUpperCase() : null;
  const maxDistPx = finiteOrNull(options.maxDistancePx) ?? 64;
  let best = null;
  for (const hold of (ctx.tactics.common_holds || [])) {
    if (sideFilter && hold.side !== sideFilter) continue;
    if (!areLevelsCompatible(p.level, hold.level, {
      isMultiLevel: ctx.isMultiLevel,
      allowUnknownLevel: options.allowUnknownLevel,
    })) continue;

    const distPx = radarDistancePx(p, hold.position);
    if (distPx === null || distPx > maxDistPx) continue;
    if (!best || distPx < best.distance_px) {
      best = {
        ...hold,
        distance_px: roundTo(distPx, 1),
        distance_m: unitsToMeters(distPx * ctx.meta.scale),
      };
    }
  }
  return best;
}

export function findMatchingSightlines(mapName, point, options = {}) {
  const ctx = getTacticsAndMeta(mapName, options);
  if (!ctx) return [];
  const p = toRadarPointWithLevel(ctx.mapName, point, options);
  if (!p) return [];

  const bufferPx = finiteOrNull(options.bufferPx) ?? DEFAULT_SIGHTLINE_BUFFER_PX;
  const matches = [];
  for (const sl of (ctx.tactics.key_sightlines || [])) {
    if (!areLevelsCompatible(p.level, sl.level, {
      isMultiLevel: ctx.isMultiLevel,
      allowUnknownLevel: options.allowUnknownLevel,
    })) continue;

    const seg = pointToSegmentDistance(p, sl.from, sl.to);
    if (!seg) continue;
    if (seg.distance <= bufferPx) {
      matches.push({
        ...sl,
        distance_px: roundTo(seg.distance, 1),
        segment_t: roundTo(seg.t, 3),
      });
    }
  }
  matches.sort((a, b) => a.distance_px - b.distance_px);
  return matches;
}

export function isSegmentObscuredBySmoke(mapName, pointA, pointB, smokeCenter, options = {}) {
  const norm = normalizeMapName(mapName);
  if (!norm || !SUPPORTED_SET.has(norm)) return false;
  const meta = MAP_RADAR_META[norm];
  const isMulti = meta.z_threshold !== null;

  const a = toRadarPointWithLevel(norm, pointA, { ...options, space: options.space || 'auto' });
  const b = toRadarPointWithLevel(norm, pointB, { ...options, space: options.space || 'auto' });
  const s = toRadarPointWithLevel(norm, smokeCenter, {
    ...options,
    space: options.smokeSpace || options.space || 'auto',
  });
  if (!a || !b || !s) return false;

  // Players on incompatible decks cannot share a smoke-blocked horizontal line of sight
  if (!areLevelsCompatible(a.level, b.level, {
    isMultiLevel: isMulti,
    allowUnknownLevel: options.allowUnknownLevel,
    allowRampDz: options.allowRampDz,
    zA: a.z,
    zB: b.z,
  })) return false;

  // Smoke on a different vertical deck must never falsely obscure this segment
  if (!areLevelsCompatible(a.level, s.level, {
    isMultiLevel: isMulti,
    allowUnknownLevel: options.allowUnknownLevel,
    allowRampDz: options.allowRampDz,
    zA: a.z,
    zB: s.z,
  })) return false;
  if (!areLevelsCompatible(b.level, s.level, {
    isMultiLevel: isMulti,
    allowUnknownLevel: options.allowUnknownLevel,
    allowRampDz: options.allowRampDz,
    zA: b.z,
    zB: s.z,
  })) return false;

  let radiusPx = finiteOrNull(options.radiusPx);
  if (radiusPx === null) {
    const radiusUnits = finiteOrNull(options.radiusUnits ?? smokeCenter?.radius) ?? DEFAULT_SMOKE_RADIUS_U;
    radiusPx = radiusUnits / meta.scale;
  }
  if (radiusPx <= 0) return false;

  const seg = pointToSegmentDistance(s, a, b);
  return Boolean(seg && seg.distance <= radiusPx);
}

export function findBlockingSmokes(mapName, pointA, pointB, activeSmokes = [], options = {}) {
  if (!Array.isArray(activeSmokes) || activeSmokes.length === 0) return [];
  const norm = normalizeMapName(mapName);
  if (!norm || !SUPPORTED_SET.has(norm)) return [];

  const blockers = [];
  for (const smoke of activeSmokes) {
    if (!smoke || typeof smoke !== 'object') continue;
    const smokeCenter = smoke.center || smoke.position || smoke;
    if (isSegmentObscuredBySmoke(norm, pointA, pointB, smokeCenter, options)) {
      blockers.push(smoke);
    }
  }
  return blockers;
}

export function isSightlineObscuredBySmoke(mapName, sightlineOrId, activeSmokes = [], options = {}) {
  const ctx = getTacticsAndMeta(mapName, options);
  if (!ctx || !Array.isArray(activeSmokes) || activeSmokes.length === 0) return false;

  const sl = typeof sightlineOrId === 'string'
    ? (ctx.tactics.key_sightlines || []).find((s) => s.id === sightlineOrId)
    : sightlineOrId;
  if (!sl || !sl.from || !sl.to) return false;

  const fromPt = { radar_x: sl.from.x, radar_y: sl.from.y, level: sl.level };
  const toPt = { radar_x: sl.to.x, radar_y: sl.to.y, level: sl.level };
  const radiusPx = finiteOrNull(options.radiusPx) ?? finiteOrNull(sl.blocked_by_smoke_radius) ?? (DEFAULT_SMOKE_RADIUS_U / ctx.meta.scale);

  return findBlockingSmokes(ctx.mapName, fromPt, toPt, activeSmokes, {
    ...options,
    space: 'radar',
    smokeSpace: options.smokeSpace || options.space || 'auto',
    radiusPx,
  }).length > 0;
}

export function isSmokeBlockingSightline(mapName, smokeCenter, options = {}) {
  const ctx = getTacticsAndMeta(mapName, options);
  if (!ctx) return [];
  const s = toRadarPointWithLevel(ctx.mapName, smokeCenter, {
    ...options,
    space: options.smokeSpace || options.space || 'auto',
  });
  if (!s) return [];

  const blocked = [];
  for (const sl of (ctx.tactics.key_sightlines || [])) {
    if (!areLevelsCompatible(s.level, sl.level, {
      isMultiLevel: ctx.isMultiLevel,
      allowUnknownLevel: options.allowUnknownLevel,
    })) continue;

    const seg = pointToSegmentDistance(s, sl.from, sl.to);
    if (!seg) continue;
    const thresholdPx = finiteOrNull(options.radiusPx) ?? Number(sl.blocked_by_smoke_radius || 0);
    if (seg.distance <= thresholdPx) {
      blocked.push({
        ...sl,
        smoke_offset_px: roundTo(seg.distance, 1),
        segment_t: roundTo(seg.t, 3),
      });
    }
  }
  blocked.sort((a, b) => a.smoke_offset_px - b.smoke_offset_px);
  return blocked;
}

export function computeSameDeckDistance(mapName, playerA, playerB, options = {}) {
  const norm = normalizeMapName(mapName);
  if (!norm || !SUPPORTED_SET.has(norm)) {
    return { same_deck: false, level_a: null, level_b: null, distance_u: null, distance_m: null, distance_px: null, dz_u: null, reason: 'unsupported_map' };
  }
  const meta = MAP_RADAR_META[norm];
  const isMulti = meta.z_threshold !== null;

  const a = toRadarPointWithLevel(norm, playerA, options);
  const b = toRadarPointWithLevel(norm, playerB, options);
  if (!a || !b) {
    return { same_deck: false, level_a: a?.level ?? null, level_b: b?.level ?? null, distance_u: null, distance_m: null, distance_px: null, dz_u: null, reason: 'missing_coords' };
  }

  const dz = (a.z !== null && b.z !== null) ? roundTo(Math.abs(a.z - b.z), 1) : null;
  const compatible = areLevelsCompatible(a.level, b.level, {
    isMultiLevel: isMulti,
    allowUnknownLevel: options.allowUnknownLevel,
    allowRampDz: options.allowRampDz,
    enforceDz: options.enforceDz,
    maxDz: options.maxDz,
    zA: a.z,
    zB: b.z,
  });

  if (!compatible) {
    const reason = (isMulti && (a.level === null || b.level === null)) ? 'missing_z_level' : 'different_deck';
    return {
      same_deck: false,
      level_a: a.level,
      level_b: b.level,
      distance_u: null,
      distance_m: null,
      distance_px: null,
      dz_u: dz,
      reason,
    };
  }

  const distPx = radarDistancePx(a, b);
  const distU = (a.source_space === 'world' && b.source_space === 'world')
    ? worldDistance2D(a, b)
    : (distPx !== null ? distPx * meta.scale : null);

  return {
    same_deck: true,
    level_a: a.level,
    level_b: b.level,
    distance_u: roundTo(distU, 1),
    distance_m: unitsToMeters(distU),
    distance_px: roundTo(distPx, 1),
    dz_u: dz,
    reason: null,
  };
}

export function findNearestSameDeckTeammate(mapName, targetPlayer, candidates = [], options = {}) {
  if (!targetPlayer || !Array.isArray(candidates) || candidates.length === 0) return null;
  const targetId = targetPlayer.player_id ?? targetPlayer.steamid ?? null;
  const maxMeters = finiteOrNull(options.maxMeters);
  let best = null;

  for (const cand of candidates) {
    if (!cand || typeof cand !== 'object') continue;
    const candId = cand.player_id ?? cand.steamid ?? null;
    if (targetId !== null && candId !== null && String(targetId) === String(candId)) continue;
    if (options.requireAlive && cand.alive === false) continue;

    const d = computeSameDeckDistance(mapName, targetPlayer, cand, options);
    if (!d.same_deck || d.distance_m === null) continue;
    if (maxMeters !== null && d.distance_m > maxMeters) continue;

    if (!best || d.distance_m < best.distance_m) {
      best = {
        teammate: cand,
        player_id: candId,
        ...d,
      };
    }
  }
  return best;
}

export function findSameDeckPlayersWithinRadius(mapName, centerPoint, players = [], radiusMeters, options = {}) {
  const maxM = finiteOrNull(radiusMeters);
  if (maxM === null || maxM < 0 || !Array.isArray(players) || players.length === 0) return [];
  const results = [];

  for (const pl of players) {
    if (!pl || typeof pl !== 'object') continue;
    if (options.requireAlive && pl.alive === false) continue;
    const d = computeSameDeckDistance(mapName, centerPoint, pl, options);
    if (!d.same_deck || d.distance_m === null || d.distance_m > maxM) continue;
    results.push({
      player: pl,
      player_id: pl.player_id ?? pl.steamid ?? null,
      ...d,
    });
  }
  results.sort((a, b) => a.distance_m - b.distance_m);
  return results;
}

export function classifyPointTacticalContext(mapName, point, options = {}) {
  const ctx = getTacticsAndMeta(mapName, options);
  if (!ctx) {
    return { map_name: normalizeMapName(mapName), level: null, radar_point: null, choke: null, entrance: null, hold: null, sightlines: [] };
  }
  const rp = toRadarPointWithLevel(ctx.mapName, point, options);
  if (!rp) {
    return { map_name: ctx.mapName, level: null, radar_point: null, choke: null, entrance: null, hold: null, sightlines: [] };
  }
  return {
    map_name: ctx.mapName,
    level: rp.level,
    radar_point: { x: rp.radar_x, y: rp.radar_y, level: rp.level },
    choke: findNearestChokePoint(ctx.mapName, rp, { ...options, space: 'radar', tactics: ctx.tactics }),
    entrance: findNearestBombsiteEntrance(ctx.mapName, rp, { ...options, space: 'radar', tactics: ctx.tactics }),
    hold: findNearestCommonHold(ctx.mapName, rp, { ...options, space: 'radar', tactics: ctx.tactics }),
    sightlines: findMatchingSightlines(ctx.mapName, rp, { ...options, space: 'radar', tactics: ctx.tactics }),
  };
}

function orientation2D(ax, ay, bx, by, cx, cy) {
  return (by - ay) * (cx - bx) - (bx - ax) * (cy - by);
}

export function segmentsIntersect2D(a1, a2, b1, b2) {
  const ax = finiteOrNull(a1?.radar_x ?? a1?.x);
  const ay = finiteOrNull(a1?.radar_y ?? a1?.y);
  const bx = finiteOrNull(a2?.radar_x ?? a2?.x);
  const by = finiteOrNull(a2?.radar_y ?? a2?.y);
  const cx = finiteOrNull(b1?.radar_x ?? b1?.x);
  const cy = finiteOrNull(b1?.radar_y ?? b1?.y);
  const dx = finiteOrNull(b2?.radar_x ?? b2?.x);
  const dy = finiteOrNull(b2?.radar_y ?? b2?.y);
  if (
    ax === null || ay === null || bx === null || by === null ||
    cx === null || cy === null || dx === null || dy === null
  ) {
    return false;
  }
  const o1 = orientation2D(ax, ay, bx, by, cx, cy);
  const o2 = orientation2D(ax, ay, bx, by, dx, dy);
  const o3 = orientation2D(cx, cy, dx, dy, ax, ay);
  const o4 = orientation2D(cx, cy, dx, dy, bx, by);
  const eps = 1e-6;
  if (((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) &&
      ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps))) {
    return true;
  }
  return false;
}

function extractWallZBand(wall) {
  if (!wall || typeof wall !== 'object') return null;
  if (wall.height_band && typeof wall.height_band === 'object') {
    const zMin = finiteOrNull(wall.height_band.z_min);
    const zMax = finiteOrNull(wall.height_band.z_max);
    if (zMin !== null && zMax !== null) {
      return zMin <= zMax ? [zMin, zMax] : [zMax, zMin];
    }
  }
  if (Array.isArray(wall.z_range) && wall.z_range.length === 2) {
    const a = finiteOrNull(wall.z_range[0]);
    const b = finiteOrNull(wall.z_range[1]);
    if (a !== null && b !== null) {
      return a <= b ? [a, b] : [b, a];
    }
  }
  return null;
}

function segmentOverlapsZBand(zA, zB, band) {
  if (!band) return true;
  if (zA === null && zB === null) return true;
  const [minZ, maxZ] = band;
  if (zA !== null && zB !== null) {
    const segMin = Math.min(zA, zB);
    const segMax = Math.max(zA, zB);
    return segMax >= minZ && segMin <= maxZ;
  }
  const singleZ = zA !== null ? zA : zB;
  return singleZ >= minZ && singleZ <= maxZ;
}

export function isSegmentBlockedByWall(mapName, pointA, pointB, options = {}) {
  const ctx = getTacticsAndMeta(mapName, options);
  if (!ctx) return false;
  const rpA = toRadarPointWithLevel(ctx.mapName, pointA, { space: options.space || 'auto' });
  const rpB = toRadarPointWithLevel(ctx.mapName, pointB, { space: options.space || 'auto' });
  if (!rpA || !rpB) return false;

  const isMulti = ctx.isMultiLevel;
  const explicitLevel = normalizeExplicitLevel(options.level);
  const levelA = rpA.level || explicitLevel;
  const levelB = rpB.level || explicitLevel;
  const maxDz = finiteOrNull(options.maxDz) ?? SAME_DECK_MAX_DZ_U;

  // Hard inter-floor concrete slab guard on multi-level maps:
  // Upper vs lower segments are strictly blocked for both sight and utility unless
  // caller explicitly enables ramp transition tolerance and |dz| <= maxDz.
  if (isMulti && levelA && levelB && levelA !== 'shared' && levelB !== 'shared' && levelA !== levelB) {
    const withinRampTolerance = Boolean(
      options.allowRampDz && rpA.z !== null && rpB.z !== null && Math.abs(rpA.z - rpB.z) <= maxDz
    );
    if (!withinRampTolerance) {
      return true;
    }
  }

  const walls = Array.isArray(ctx.tactics?.occlusion_walls) ? ctx.tactics.occlusion_walls : [];
  if (walls.length === 0) return false;

  const kind = options.kind === 'utility' ? 'utility' : 'sight';
  const refLevel = (levelA && levelB && levelA === levelB) ? levelA : (explicitLevel || levelA || levelB);

  for (const w of walls) {
    if (!w || !w.from || !w.to) continue;
    if (kind === 'utility' && w.blocks_utility === false) continue;
    if (kind === 'sight' && w.blocks_sight === false) continue;
    if (!areLevelsCompatible(refLevel, w.level, { isMultiLevel: isMulti, allowUnknownLevel: true })) {
      continue;
    }
    const zBand = extractWallZBand(w);
    if (zBand && !segmentOverlapsZBand(rpA.z, rpB.z, zBand)) {
      continue;
    }
    if (segmentsIntersect2D(rpA, rpB, w.from, w.to)) {
      return true;
    }
  }
  return false;
}
