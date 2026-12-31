/**
 * MatchMind CS2 — Universal Walkable Nav-Grid & A* Pathfinding Engine
 *
 * Pure deterministic spatial module built on top of:
 *   - /demo-extractor/map_callouts.mjs (MAP_RADAR_META, normalizeMapName)
 *   - /demo-extractor/tactical_geometry.mjs (toRadarPointWithLevel, isSegmentBlockedByWall, UNITS_PER_METER)
 *   - /demo-extractor/data/nav_grids/<map>.json (256x256 RLE bit-grids + vertical portals)
 *
 * Strict null-safety: returns { available: false, reachable: null, path_m: null, ... }
 * for uncalibrated maps or missing coordinates/decks. Never guesses walkable access.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAP_RADAR_META, RADAR_CANVAS_SIZE, normalizeMapName } from './map_callouts.mjs';
import {
  UNITS_PER_METER,
  isSegmentBlockedByWall,
  toRadarPointWithLevel,
} from './tactical_geometry.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const NAV_GRIDS_DIR = path.join(__dirname, 'data', 'nav_grids');
export const DEFAULT_COMBAT_SPEED_U_PER_S = 225.0; // Rifle/utility combat swing speed
export const DEFAULT_TRADE_PATH_MAX_M = 16.0;
export const DEFAULT_TRADE_TRAVEL_MAX_SEC = 3.2;
export const DEFAULT_MAX_ASTAR_EXPANSIONS = 32000;
export const DEFAULT_SNAP_RADIUS_PX = 48;

const NAV_CACHE = new Map();

function finiteOrNull(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function roundTo(v, decimals = 2) {
  const n = finiteOrNull(v);
  if (n === null) return null;
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

export function clearNavGridCache() {
  NAV_CACHE.clear();
}

function decodeBitGridRle(encoded, expectedLen) {
  if (typeof encoded !== 'string' || !encoded.startsWith('rle1:')) {
    throw new Error('Unsupported nav-grid RLE encoding');
  }
  const rest = encoded.slice(5);
  const sep = rest.indexOf(':');
  if (sep < 0) throw new Error('Invalid RLE header');
  const startVal = Number(rest.slice(0, sep)) === 1 ? 1 : 0;
  const runStr = rest.slice(sep + 1);
  const grid = new Uint8Array(expectedLen);
  if (!runStr) return grid;

  let cur = startVal;
  let offset = 0;
  for (const part of runStr.split(',')) {
    const count = Number.parseInt(part, 10);
    if (!Number.isFinite(count) || count <= 0) continue;
    const end = Math.min(expectedLen, offset + count);
    if (cur === 1) {
      grid.fill(1, offset, end);
    }
    offset = end;
    cur = cur === 1 ? 0 : 1;
    if (offset >= expectedLen) break;
  }
  return grid;
}

function clampCell(v, gridSize) {
  return Math.max(0, Math.min(gridSize - 1, Math.floor(v)));
}

function prepareNavGrid(parsed) {
  const gridSize = Math.max(16, Number(parsed.grid_size) || 256);
  const cellPx = Number(parsed.cell_px) > 0 ? Number(parsed.cell_px) : (1024 / gridSize);
  const total = gridSize * gridSize;

  const layerNames = Object.keys(parsed.layers || {});
  const layerIdxByName = new Map();
  const layers = [];
  for (const name of layerNames) {
    layerIdxByName.set(name, layers.length);
    layers.push(decodeBitGridRle(parsed.layers[name], total));
  }

  // Pre-index outgoing portal edges keyed by packed node id: (layerIdx * total + cellIdx)
  const edgesByNode = new Map();
  const rawPortals = Array.isArray(parsed.portals) ? parsed.portals : [];
  const registerEdge = (fromLayerIdx, fromCellIdx, toLayerIdx, toCellIdx, portalObj) => {
    const nodeKey = fromLayerIdx * total + fromCellIdx;
    if (!edgesByNode.has(nodeKey)) edgesByNode.set(nodeKey, []);
    edgesByNode.get(nodeKey).push(portalObj);
  };

  for (const p of rawPortals) {
    if (!p || !p.from || !p.to) continue;
    const fl = layerIdxByName.get(p.from.level);
    const tl = layerIdxByName.get(p.to.level);
    if (fl === undefined || tl === undefined) continue;
    const fx = clampCell(p.from.x / cellPx, gridSize);
    const fy = clampCell(p.from.y / cellPx, gridSize);
    const tx = clampCell(p.to.x / cellPx, gridSize);
    const ty = clampCell(p.to.y / cellPx, gridSize);
    const fCell = fy * gridSize + fx;
    const tCell = ty * gridSize + tx;
    const costCells = Math.max(0.5, (finiteOrNull(p.cost_px) ?? Math.hypot(p.to.x - p.from.x, p.to.y - p.from.y)) / cellPx);

    registerEdge(fl, fCell, tl, tCell, {
      id: p.id || 'portal',
      kind: p.kind || 'portal',
      fromLayer: fl,
      fromCell: fCell,
      toLayer: tl,
      toCell: tCell,
      toX: tx,
      toY: ty,
      fromX: fx,
      fromY: fy,
      costCells,
      zMin: finiteOrNull(p.from.z_min),
      zMax: finiteOrNull(p.from.z_max),
    });

    if (p.bidirectional) {
      registerEdge(tl, tCell, fl, fCell, {
        id: p.id || 'portal',
        kind: p.kind || 'portal',
        fromLayer: tl,
        fromCell: tCell,
        toLayer: fl,
        toCell: fCell,
        toX: fx,
        toY: fy,
        fromX: tx,
        fromY: ty,
        costCells,
        zMin: finiteOrNull(p.to.z_min),
        zMax: finiteOrNull(p.to.z_max),
      });
    }
  }

  return {
    map_name: parsed.map_name,
    is_multi_level: Boolean(parsed.is_multi_level),
    grid_size: gridSize,
    cell_px: cellPx,
    total_cells: total,
    radar_scale: Number(parsed.radar_scale) || MAP_RADAR_META[parsed.map_name]?.scale || 5.0,
    layerIdxByName,
    layerNames,
    layers,
    edgesByNode,
  };
}

export function loadNavGrid(mapName) {
  const norm = normalizeMapName(mapName);
  if (!norm) return null;
  if (NAV_CACHE.has(norm)) return NAV_CACHE.get(norm);

  const filePath = path.join(NAV_GRIDS_DIR, `${norm}.json`);
  const resolved = path.resolve(filePath);
  const baseDir = `${path.resolve(NAV_GRIDS_DIR)}${path.sep}`;
  if (!resolved.startsWith(baseDir) || !fs.existsSync(resolved)) {
    NAV_CACHE.set(norm, null);
    return null;
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(resolved, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || parsed.map_name !== norm) {
      NAV_CACHE.set(norm, null);
      return null;
    }
    const prepared = prepareNavGrid(parsed);
    NAV_CACHE.set(norm, prepared);
    return prepared;
  } catch {
    NAV_CACHE.set(norm, null);
    return null;
  }
}

export function hasNavGrid(mapName) {
  return loadNavGrid(mapName) !== null;
}

function emptyNavResult(reason, straightM = null) {
  return {
    available: false,
    reason,
    reachable: null,
    path_px: null,
    path_u: null,
    path_m: null,
    straight_m: straightM,
    detour_ratio: null,
    travel_sec: null,
    cross_deck: null,
    used_portals: [],
  };
}

function resolveLayerIndex(nav, level) {
  if (level && nav.layerIdxByName.has(level)) return nav.layerIdxByName.get(level);
  if (!nav.is_multi_level && nav.layerIdxByName.has('shared')) return nav.layerIdxByName.get('shared');
  if (!nav.is_multi_level && nav.layers.length === 1) return 0;
  return null;
}

function normalizeNavLevelInput(level) {
  if (typeof level !== 'string') return null;
  const s = level.trim().toLowerCase();
  if (s === 'upper' || s === 'lower' || s === 'shared') return s;
  return null;
}

function extractRadarXY(radarPt) {
  if (!radarPt || typeof radarPt !== 'object' || Array.isArray(radarPt)) return null;
  const rx = finiteOrNull(radarPt.x ?? radarPt.radar_x ?? radarPt.radarX);
  const ry = finiteOrNull(radarPt.y ?? radarPt.radar_y ?? radarPt.radarY);
  if (rx === null || ry === null) return null;
  return { rx, ry };
}

function resolveNavLayerContext(nav, radarPt, options) {
  const hasOptLevel = options && options.level !== undefined && options.level !== null && options.level !== '';
  const hasPtLevel = radarPt && typeof radarPt === 'object' && radarPt.level !== undefined && radarPt.level !== null && radarPt.level !== '';
  const rawLevel = hasOptLevel ? options.level : (hasPtLevel ? radarPt.level : 'upper');
  const normalizedReq = normalizeNavLevelInput(rawLevel);
  if (!normalizedReq) return null;
  const layerIdx = resolveLayerIndex(nav, normalizedReq);
  if (layerIdx === null) return null;
  const gridLayerName = nav.layerNames[layerIdx];
  const canonicalLevel = nav.is_multi_level ? gridLayerName : 'upper';
  return { layerIdx, gridLayerName, canonicalLevel };
}

/**
 * Lightweight nav-grid walkability check for a [0..1024] radar point.
 * Null-safe: returns { available: false, walkable: null, ... } when map/grid/coords are unavailable.
 */
export function isRadarPointWalkable(mapName, radarPt, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const normMap = normalizeMapName(mapName);
  if (!normMap) {
    return { available: false, walkable: null, byte: null, gx: null, gy: null, level: null, reason: 'unsupported_map' };
  }
  const nav = loadNavGrid(normMap);
  if (!nav) {
    return { available: false, walkable: null, byte: null, gx: null, gy: null, level: null, reason: 'no_nav_grid' };
  }

  const layerCtx = resolveNavLayerContext(nav, radarPt, opts);
  if (!layerCtx) {
    return { available: false, walkable: null, byte: null, gx: null, gy: null, level: null, reason: 'unsupported_layer' };
  }

  const coords = extractRadarXY(radarPt);
  if (!coords) {
    return { available: false, walkable: null, byte: null, gx: null, gy: null, level: null, reason: 'invalid_coordinates' };
  }

  const { rx, ry } = coords;
  if (rx < 0 || rx > RADAR_CANVAS_SIZE || ry < 0 || ry > RADAR_CANVAS_SIZE) {
    return {
      available: true,
      walkable: false,
      byte: 0,
      gx: null,
      gy: null,
      level: layerCtx.canonicalLevel,
      reason: 'OUT_OF_MAP_BOUNDS',
    };
  }

  const gx = clampCell(rx / nav.cell_px, nav.grid_size);
  const gy = clampCell(ry / nav.cell_px, nav.grid_size);
  const byte = nav.layers[layerCtx.layerIdx][gy * nav.grid_size + gx] === 1 ? 1 : 0;

  return {
    available: true,
    walkable: byte === 1,
    byte,
    gx,
    gy,
    level: layerCtx.canonicalLevel,
  };
}

/**
 * Lightweight Euclidean circular snap on the active nav-grid layer within maxRadiusPx.
 * Preserves the caller's deck level even near vertical ramps/portals unless explicitly changed.
 */
export function snapRadarPointToWalkable(mapName, radarPt, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const normMap = normalizeMapName(mapName);
  if (!normMap) {
    return { ok: false, reason: 'UNSUPPORTED_MAP', distPx: null };
  }
  const nav = loadNavGrid(normMap);
  if (!nav) {
    return { ok: false, reason: 'NO_NAV_GRID', distPx: null };
  }

  const layerCtx = resolveNavLayerContext(nav, radarPt, opts);
  if (!layerCtx) {
    return { ok: false, reason: 'UNSUPPORTED_LAYER', distPx: null };
  }

  const coords = extractRadarXY(radarPt);
  if (!coords) {
    return { ok: false, reason: 'INVALID_COORDINATES', distPx: null };
  }

  const { rx, ry } = coords;
  if (rx < 0 || rx > RADAR_CANVAS_SIZE || ry < 0 || ry > RADAR_CANVAS_SIZE) {
    return { ok: false, reason: 'OUT_OF_MAP_BOUNDS', distPx: null };
  }

  const { grid_size: N, cell_px: cellPx, layers } = nav;
  const grid = layers[layerCtx.layerIdx];
  const gx0 = clampCell(rx / cellPx, N);
  const gy0 = clampCell(ry / cellPx, N);

  if (grid[gy0 * N + gx0] === 1) {
    return {
      ok: true,
      snapped: false,
      x: rx,
      y: ry,
      level: layerCtx.canonicalLevel,
      distPx: 0,
    };
  }

  const rawRadius = finiteOrNull(opts.maxRadiusPx);
  const maxR = rawRadius !== null ? Math.max(0, rawRadius) : DEFAULT_SNAP_RADIUS_PX;
  if (maxR <= 0) {
    return { ok: false, reason: 'OUT_OF_WALKABLE_AREA', distPx: null };
  }

  const maxR2 = maxR * maxR;
  const maxCellR = Math.ceil(maxR / cellPx);
  const minX = Math.max(0, gx0 - maxCellR);
  const maxX = Math.min(N - 1, gx0 + maxCellR);
  const minY = Math.max(0, gy0 - maxCellR);
  const maxY = Math.min(N - 1, gy0 + maxCellR);

  const candidates = [];
  for (let ny = minY; ny <= maxY; ny += 1) {
    const rowOffset = ny * N;
    const cy = ny * cellPx + cellPx / 2;
    const dy = cy - ry;
    const dy2 = dy * dy;
    if (dy2 > maxR2) continue;
    for (let nx = minX; nx <= maxX; nx += 1) {
      if (grid[rowOffset + nx] !== 1) continue;
      const cx = nx * cellPx + cellPx / 2;
      const dx = cx - rx;
      const dist2 = dx * dx + dy2;
      if (dist2 <= maxR2) {
        candidates.push({ cx, cy, dist2 });
      }
    }
  }

  if (candidates.length === 0) {
    return { ok: false, reason: 'OUT_OF_WALKABLE_AREA', distPx: null };
  }

  candidates.sort((a, b) => a.dist2 - b.dist2);

  const respectWalls = opts.respectWalls !== false;
  let chosen = null;
  if (respectWalls) {
    const rawOrigin = { radar_x: rx, radar_y: ry, level: layerCtx.gridLayerName };
    for (let i = 0; i < candidates.length; i += 1) {
      const c = candidates[i];
      const targetPt = { radar_x: c.cx, radar_y: c.cy, level: layerCtx.gridLayerName };
      if (!isSegmentBlockedByWall(normMap, rawOrigin, targetPt, { level: layerCtx.gridLayerName, kind: 'sight', space: 'radar' })) {
        chosen = c;
        break;
      }
    }
    if (!chosen) {
      chosen = candidates[0];
    }
  } else {
    chosen = candidates[0];
  }

  return {
    ok: true,
    snapped: true,
    originalX: rx,
    originalY: ry,
    x: roundTo(chosen.cx, 1),
    y: roundTo(chosen.cy, 1),
    level: layerCtx.canonicalLevel,
    distPx: roundTo(Math.sqrt(chosen.dist2), 1),
  };
}

function snapEndpointToWalkable(nav, normMap, rawPt, layerIdx, maxSnapRadius = 2) {
  const { grid_size: N, cell_px: cellPx, layers } = nav;
  const grid = layers[layerIdx];
  const levelName = nav.layerNames[layerIdx];
  const gx0 = clampCell(rawPt.radar_x / cellPx, N);
  const gy0 = clampCell(rawPt.radar_y / cellPx, N);

  if (grid[gy0 * N + gx0] === 1) {
    return { gx: gx0, gy: gy0, snapped: false };
  }

  let best = null;
  let bestDist2 = Infinity;
  for (let r = 1; r <= maxSnapRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = gx0 + dx;
        const ny = gy0 + dy;
        if (nx < 0 || nx >= N || ny < 0 || ny >= N) continue;
        if (grid[ny * N + nx] !== 1) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 >= bestDist2) continue;

        // Guard against snapping onto the opposite side of a known occlusion wall
        const snapRadarPt = {
          radar_x: nx * cellPx + cellPx / 2,
          radar_y: ny * cellPx + cellPx / 2,
          level: levelName,
        };
        if (isSegmentBlockedByWall(normMap, rawPt, snapRadarPt, { level: levelName, kind: 'sight', space: 'radar' })) {
          continue;
        }
        bestDist2 = d2;
        best = { gx: nx, gy: ny, snapped: true };
      }
    }
    if (best) return best;
  }
  return null;
}

// Fast flat-array binary min-heap storing (f, g, nodeId)
class MinHeap {
  constructor() {
    this.f = [];
    this.g = [];
    this.n = [];
  }
  get size() {
    return this.f.length;
  }
  push(fv, gv, nv) {
    this.f.push(fv);
    this.g.push(gv);
    this.n.push(nv);
    let idx = this.f.length - 1;
    while (idx > 0) {
      const p = (idx - 1) >> 1;
      if (this.f[p] <= this.f[idx]) break;
      this.#swap(p, idx);
      idx = p;
    }
  }
  pop() {
    const topF = this.f[0];
    const topG = this.g[0];
    const topN = this.n[0];
    const lastF = this.f.pop();
    const lastG = this.g.pop();
    const lastN = this.n.pop();
    if (this.f.length > 0) {
      this.f[0] = lastF;
      this.g[0] = lastG;
      this.n[0] = lastN;
      let idx = 0;
      const len = this.f.length;
      while (true) {
        const l = idx * 2 + 1;
        const r = l + 1;
        let sm = idx;
        if (l < len && this.f[l] < this.f[sm]) sm = l;
        if (r < len && this.f[r] < this.f[sm]) sm = r;
        if (sm === idx) break;
        this.#swap(idx, sm);
        idx = sm;
      }
    }
    return { f: topF, g: topG, node: topN };
  }
  #swap(i, j) {
    [this.f[i], this.f[j]] = [this.f[j], this.f[i]];
    [this.g[i], this.g[j]] = [this.g[j], this.g[i]];
    [this.n[i], this.n[j]] = [this.n[j], this.n[i]];
  }
}

const DIRS_8 = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

/**
 * Computes shortest walkable path distance (corner-safe 8-neighbor A* + multi-level portals)
 * between two points on a calibrated map nav-grid.
 */
export function computeWalkablePath(mapName, pointA, pointB, options = {}) {
  const normMap = normalizeMapName(mapName);
  if (!normMap) return emptyNavResult('unsupported_map');
  const nav = loadNavGrid(normMap);
  if (!nav) return emptyNavResult('no_nav_grid');

  const ptA = toRadarPointWithLevel(normMap, pointA, { space: options.space || 'auto' });
  const ptB = toRadarPointWithLevel(normMap, pointB, { space: options.space || 'auto' });
  if (!ptA || !ptB) return emptyNavResult('missing_coordinates');

  const straightPx = Math.hypot(ptB.radar_x - ptA.radar_x, ptB.radar_y - ptA.radar_y);
  const straightU = straightPx * nav.radar_scale;
  const straightM = roundTo(straightU / UNITS_PER_METER, 1);

  const levelOverrideA = normalizeNavLevelInput(options.levelA);
  const levelOverrideB = normalizeNavLevelInput(options.levelB);
  const effectiveLevelA = levelOverrideA || ptA.level;
  const effectiveLevelB = levelOverrideB || ptB.level;

  if (nav.is_multi_level && (effectiveLevelA === null || effectiveLevelB === null)) {
    return emptyNavResult('missing_z_level', straightM);
  }

  const layerA = resolveLayerIndex(nav, effectiveLevelA);
  const layerB = resolveLayerIndex(nav, effectiveLevelB);
  if (layerA === null || layerB === null) {
    return emptyNavResult('unsupported_layer', straightM);
  }

  const startSnap = snapEndpointToWalkable(nav, normMap, ptA, layerA, finiteOrNull(options.snapRadius) ?? 2);
  const endSnap = snapEndpointToWalkable(nav, normMap, ptB, layerB, finiteOrNull(options.snapRadius) ?? 2);
  const speedU = finiteOrNull(options.speedUPerS) ?? DEFAULT_COMBAT_SPEED_U_PER_S;

  if (!startSnap || !endSnap) {
    return {
      available: true,
      reason: !startSnap ? 'start_off_navmesh' : 'end_off_navmesh',
      reachable: false,
      path_px: null,
      path_u: null,
      path_m: null,
      straight_m: straightM,
      detour_ratio: null,
      travel_sec: null,
      cross_deck: layerA !== layerB,
      used_portals: [],
    };
  }

  const { grid_size: N, total_cells: total, cell_px: cellPx, layers, edgesByNode } = nav;
  const startNode = layerA * total + (startSnap.gy * N + startSnap.gx);
  const targetNode = layerB * total + (endSnap.gy * N + endSnap.gx);
  const startZ = finiteOrNull(ptA.z);

  const includePoints = options.includePoints === true;
  if (startNode === targetNode) {
    const sameLevelName = nav.is_multi_level ? nav.layerNames[layerA] : 'upper';
    return {
      available: true,
      reason: null,
      reachable: true,
      path_px: 0,
      path_u: 0,
      path_m: 0,
      straight_m: straightM,
      detour_ratio: 1,
      travel_sec: 0,
      cross_deck: false,
      used_portals: [],
      ...(includePoints
        ? { points: [{ x: roundTo(ptA.radar_x, 1), y: roundTo(ptA.radar_y, 1), level: sameLevelName }] }
        : {}),
    };
  }

  // Collect portals reachable from layerA if cross-layer to build an admissible multi-level heuristic
  const crossLayerPortals = [];
  if (layerA !== layerB) {
    for (const edgeList of edgesByNode.values()) {
      for (const e of edgeList) {
        if (e.fromLayer === layerA && e.toLayer === layerB) {
          crossLayerPortals.push(e);
        }
      }
    }
  }

  const tx = endSnap.gx;
  const ty = endSnap.gy;
  const heuristic = (layer, cx, cy) => {
    if (layer === layerB) {
      return Math.hypot(tx - cx, ty - cy);
    }
    if (crossLayerPortals.length === 0) return 0;
    let bestH = Infinity;
    for (let i = 0; i < crossLayerPortals.length; i++) {
      const p = crossLayerPortals[i];
      const hVia = Math.hypot(p.fromX - cx, p.fromY - cy) + p.costCells + Math.hypot(tx - p.toX, ty - p.toY);
      if (hVia < bestH) bestH = hVia;
    }
    return bestH === Infinity ? 0 : bestH;
  };

  const totalNodes = layers.length * total;
  const gScore = new Float64Array(totalNodes).fill(Infinity);
  const closed = new Uint8Array(totalNodes);
  const parentNode = new Int32Array(totalNodes).fill(-1);
  const parentPortalId = new Map();

  const maxExp = finiteOrNull(options.maxExpansions) ?? DEFAULT_MAX_ASTAR_EXPANSIONS;
  const heap = new MinHeap();
  gScore[startNode] = 0;
  heap.push(heuristic(layerA, startSnap.gx, startSnap.gy), 0, startNode);

  let foundCostCells = null;
  let expansions = 0;

  while (heap.size > 0) {
    const { g, node } = heap.pop();
    if (node === targetNode) {
      foundCostCells = g;
      break;
    }
    if (closed[node]) continue;
    closed[node] = 1;
    expansions += 1;
    if (expansions > maxExp) break;

    const layer = (node / total) | 0;
    const cellIdx = node - layer * total;
    const x = cellIdx % N;
    const y = (cellIdx / N) | 0;
    const grid = layers[layer];

    for (let d = 0; d < 8; d++) {
      const [dx, dy, stepCost] = DIRS_8[d];
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || nx >= N || ny < 0 || ny >= N) continue;
      const nCell = ny * N + nx;
      if (grid[nCell] !== 1) continue;
      // Corner-safe diagonal guard: prevent cutting across solid diagonal wall tips
      if (dx !== 0 && dy !== 0 && (grid[y * N + nx] !== 1 || grid[ny * N + x] !== 1)) {
        continue;
      }
      const nNode = layer * total + nCell;
      if (closed[nNode]) continue;
      const ng = g + stepCost;
      if (ng + 1e-9 < gScore[nNode]) {
        gScore[nNode] = ng;
        parentNode[nNode] = node;
        parentPortalId.delete(nNode);
        heap.push(ng + heuristic(layer, nx, ny), ng, nNode);
      }
    }

    // Check portal transitions (Ramp slope, Secret stairs, Vents drop, Hell ladder, Heaven drop)
    const pEdges = edgesByNode.get(node);
    if (pEdges) {
      for (let i = 0; i < pEdges.length; i++) {
        const edge = pEdges[i];
        // Enforce elevation gates on one-way high-ground drops (e.g. Heaven z >= -320 only)
        if (edge.zMin !== null && (startZ === null || startZ < edge.zMin)) continue;
        if (edge.zMax !== null && (startZ === null || startZ > edge.zMax)) continue;
        const nNode = edge.toLayer * total + edge.toCell;
        if (closed[nNode]) continue;
        const ng = g + edge.costCells;
        if (ng + 1e-9 < gScore[nNode]) {
          gScore[nNode] = ng;
          parentNode[nNode] = node;
          parentPortalId.set(nNode, edge.id);
          heap.push(ng + heuristic(edge.toLayer, edge.toX, edge.toY), ng, nNode);
        }
      }
    }
  }

  if (foundCostCells === null) {
    return {
      available: true,
      reason: expansions > maxExp ? 'search_budget_exceeded' : 'unreachable',
      reachable: false,
      path_px: null,
      path_u: null,
      path_m: null,
      straight_m: straightM,
      detour_ratio: null,
      travel_sec: null,
      cross_deck: layerA !== layerB,
      used_portals: [],
    };
  }

  // Reconstruct portal IDs (and optional radar waypoints) along shortest path
  const usedPortalsRev = [];
  const pointsRev = includePoints ? [] : null;
  const halfCell = cellPx / 2;
  let trace = targetNode;
  while (trace !== -1) {
    if (pointsRev) {
      const layerIdx = (trace / total) | 0;
      const cellIdx = trace - layerIdx * total;
      const cx = cellIdx % N;
      const cy = (cellIdx / N) | 0;
      pointsRev.push({
        x: roundTo(cx * cellPx + halfCell, 1),
        y: roundTo(cy * cellPx + halfCell, 1),
        level: nav.is_multi_level ? nav.layerNames[layerIdx] : 'upper',
      });
    }
    if (trace === startNode) break;
    const pid = parentPortalId.get(trace);
    if (pid) usedPortalsRev.push(pid);
    trace = parentNode[trace];
  }
  usedPortalsRev.reverse();
  if (pointsRev) {
    pointsRev.reverse();
  }

  const pathPx = foundCostCells * cellPx;
  const pathU = pathPx * nav.radar_scale;
  const pathM = roundTo(pathU / UNITS_PER_METER, 1);
  const detourRatio = straightM !== null && straightM > 0.5 && pathM !== null
    ? roundTo(Math.max(1.0, pathM / straightM), 2)
    : 1.0;
  const travelSec = speedU > 0 ? roundTo(pathU / speedU, 2) : null;

  return {
    available: true,
    reason: null,
    reachable: true,
    path_px: roundTo(pathPx, 1),
    path_u: roundTo(pathU, 1),
    path_m: pathM,
    straight_m: straightM,
    detour_ratio: detourRatio,
    travel_sec: travelSec,
    cross_deck: layerA !== layerB,
    used_portals: usedPortalsRev,
    ...(pointsRev ? { points: pointsRev } : {}),
  };
}

/**
 * Evaluates whether a teammate can genuinely walk & swing to trade a death within
 * the tactical trade window on a calibrated nav-grid map.
 */
export function isTradePathFeasible(mapName, matePt, victimPt, options = {}) {
  const maxPathM = finiteOrNull(options.tradePathMaxM) ?? DEFAULT_TRADE_PATH_MAX_M;
  const maxTravelSec = finiteOrNull(options.tradeTravelMaxSec) ?? DEFAULT_TRADE_TRAVEL_MAX_SEC;
  const res = computeWalkablePath(mapName, matePt, victimPt, options);
  if (!res.available) {
    return { available: false, feasible: null, nav: res };
  }
  if (!res.reachable || res.path_m === null) {
    return { available: true, feasible: false, nav: res };
  }
  const feasible = res.path_m <= maxPathM && (res.travel_sec === null || res.travel_sec <= maxTravelSec);
  return { available: true, feasible, nav: res };
}
