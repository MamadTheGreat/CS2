#!/usr/bin/env node
/**
 * MatchMind CS2 — Nav-Grid Compiler (v7.0 Step 2)
 *
 * Compiles compact RLE-encoded 256x256 (cell_px = 4 in 1024 radar space) walkable
 * navigation grids from:
 *   - /public/assets/radars/svg/<map>.svg (<clipPath id="paint-1"> + stroke="#87888a" walls)
 *   - /public/assets/radars/hd/<map>_lower.png (or <map>.png for PNG-only layers)
 *
 * Usage:
 *   node scripts/build-nav-grid.mjs --map=de_nuke
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { MAP_RADAR_META, normalizeMapName } from '../demo-extractor/map_callouts.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const GRID_SIZE = 256;
const CELL_PX = 4; // 256 * 4 = 1024 radar px
const UNITS_PER_METER = 39.3701;

// Per-map calibrated solid obstacles & multi-level portals
const MAP_NAV_PRESETS = {
  de_nuke: {
    svg: 'public/assets/radars/svg/de_nuke.svg',
    lowerPng: 'public/assets/radars/hd/de_nuke_lower.png',
    wallTolPx: 2.0,
    lowerAlphaMin: 150,
    // Tall impassable obstacles in upper deck radar coordinates
    upperCircles: [
      { id: 'silo_yard', x: 504.5, y: 650.5, r: 24 },
      { id: 'a_reactor_west', x: 584.5, y: 512.5, r: 8 },
      { id: 'a_reactor_east', x: 602.5, y: 512.5, r: 8 },
    ],
    portals: [
      {
        id: 'nuke_ramp_upper_lower',
        kind: 'ramp',
        from: { level: 'upper', x: 584, y: 412 },
        to: { level: 'lower', x: 584, y: 412 },
        bidirectional: true,
        cost_px: 4,
      },
      {
        id: 'nuke_secret_stairs',
        kind: 'stairs',
        from: { level: 'upper', x: 690, y: 740 },
        to: { level: 'lower', x: 708, y: 752 },
        bidirectional: true,
        cost_px: 14,
      },
      {
        id: 'nuke_vents_drop',
        kind: 'drop',
        from: { level: 'upper', x: 566, y: 582 },
        to: { level: 'lower', x: 572, y: 620 },
        bidirectional: false,
        cost_px: 44,
      },
      {
        id: 'nuke_heaven_drop_a',
        kind: 'drop',
        from: { level: 'upper', x: 646, y: 537, z_min: -320 },
        to: { level: 'upper', x: 624, y: 537 },
        bidirectional: false,
        cost_px: 24,
      },
      {
        id: 'nuke_hell_heaven_ladder',
        kind: 'ladder',
        from: { level: 'upper', x: 686, y: 536 },
        to: { level: 'upper', x: 686, y: 516 },
        bidirectional: true,
        cost_px: 22,
      },
    ],
    verifyCheckpoints: [
      { name: 'T Spawn', level: 'upper', x: 240, y: 560 },
      { name: 'Outside West', level: 'upper', x: 455, y: 645 },
      { name: 'Lobby', level: 'upper', x: 515, y: 595 },
      { name: 'Trophy', level: 'upper', x: 480, y: 495 },
      { name: 'Radio', level: 'upper', x: 515, y: 440 },
      { name: 'Ramp Upper', level: 'upper', x: 608, y: 432 },
      { name: 'Hut', level: 'upper', x: 548, y: 530 },
      { name: 'Squeaky', level: 'upper', x: 548, y: 595 },
      { name: 'A Site', level: 'upper', x: 588, y: 548 },
      { name: 'Mini', level: 'upper', x: 600, y: 600 },
      { name: 'Yard', level: 'upper', x: 618, y: 681 },
      { name: 'Garage', level: 'upper', x: 755, y: 675 },
      { name: 'Hell', level: 'upper', x: 660, y: 550 },
      { name: 'Heaven', level: 'upper', x: 660, y: 512, z: -150 },
      { name: 'CT Spawn', level: 'upper', x: 832, y: 462 },
      { name: 'Ramp Lower', level: 'lower', x: 608, y: 472 },
      { name: 'B Site', level: 'lower', x: 583, y: 537 },
      { name: 'Decon / Vents', level: 'lower', x: 572, y: 620 },
      { name: 'Control / Window', level: 'lower', x: 520, y: 602 },
      { name: 'Dark', level: 'lower', x: 664, y: 484 },
      { name: 'Secret', level: 'lower', x: 654, y: 614 },
    ],
  },
};

function sampleArc(x0, y0, rx, ry, xAxisRotDeg, largeArc, sweep, x1, y1) {
  const rad = (xAxisRotDeg * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);
  const dx2 = (x0 - x1) / 2;
  const dy2 = (y0 - y1) / 2;
  const x1p = cosR * dx2 + sinR * dy2;
  const y1p = -sinR * dx2 + cosR * dy2;
  let arx = Math.abs(rx);
  let ary = Math.abs(ry);
  if (arx === 0 || ary === 0) return [[x1, y1]];
  const lambda = (x1p * x1p) / (arx * arx) + (y1p * y1p) / (ary * ary);
  if (lambda > 1) {
    const s = Math.sqrt(lambda);
    arx *= s;
    ary *= s;
  }
  const sign = largeArc === sweep ? -1 : 1;
  const num = Math.max(0, arx * arx * ary * ary - arx * arx * y1p * y1p - ary * ary * x1p * x1p);
  const den = arx * arx * y1p * y1p + ary * ary * x1p * x1p;
  const factor = den > 0 ? sign * Math.sqrt(num / den) : 0;
  const cxp = factor * ((arx * y1p) / ary);
  const cyp = factor * (-(ary * x1p) / arx);
  const cx = cosR * cxp - sinR * cyp + (x0 + x1) / 2;
  const cy = sinR * cxp + cosR * cyp + (y0 + y1) / 2;
  const vecAngle = (ux, uy, vx, vy) => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    let ang = len > 0 ? Math.acos(Math.max(-1, Math.min(1, dot / len))) : 0;
    if (ux * vy - uy * vx < 0) ang = -ang;
    return ang;
  };
  const theta1 = vecAngle(1, 0, (x1p - cxp) / arx, (y1p - cyp) / ary);
  let dTheta = vecAngle((x1p - cxp) / arx, (y1p - cyp) / ary, (-x1p - cxp) / arx, (-y1p - cyp) / ary);
  if (!sweep && dTheta > 0) dTheta -= 2 * Math.PI;
  if (sweep && dTheta < 0) dTheta += 2 * Math.PI;
  const steps = Math.max(8, Math.ceil(Math.abs(dTheta) / (Math.PI / 16)));
  const pts = [];
  for (let i = 1; i <= steps; i++) {
    const t = theta1 + (dTheta * i) / steps;
    const xr = arx * Math.cos(t);
    const yr = ary * Math.sin(t);
    pts.push([cosR * xr - sinR * yr + cx, sinR * xr + cosR * yr + cy]);
  }
  return pts;
}

function parseSvgSubpaths(d) {
  const tokens = String(d || '').match(/[A-Za-z]|-?\d*\.?\d+(?:e[+-]?\d+)?/gi) || [];
  const subpaths = [];
  let cur = [];
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let cmd = '';
  let i = 0;
  const num = () => Number.parseFloat(tokens[i++]);
  while (i < tokens.length) {
    if (/^[A-Za-z]$/.test(tokens[i])) cmd = tokens[i++];
    switch (cmd) {
      case 'M': {
        if (cur.length) subpaths.push(cur);
        cx = num();
        cy = num();
        sx = cx;
        sy = cy;
        cur = [[cx, cy]];
        cmd = 'L';
        break;
      }
      case 'm': {
        if (cur.length) subpaths.push(cur);
        cx += num();
        cy += num();
        sx = cx;
        sy = cy;
        cur = [[cx, cy]];
        cmd = 'l';
        break;
      }
      case 'L': {
        cx = num();
        cy = num();
        cur.push([cx, cy]);
        break;
      }
      case 'l': {
        cx += num();
        cy += num();
        cur.push([cx, cy]);
        break;
      }
      case 'H': {
        cx = num();
        cur.push([cx, cy]);
        break;
      }
      case 'h': {
        cx += num();
        cur.push([cx, cy]);
        break;
      }
      case 'V': {
        cy = num();
        cur.push([cx, cy]);
        break;
      }
      case 'v': {
        cy += num();
        cur.push([cx, cy]);
        break;
      }
      case 'A': {
        const rx = num();
        const ry = num();
        const rot = num();
        const la = num();
        const sw = num();
        const nx = num();
        const ny = num();
        for (const p of sampleArc(cx, cy, rx, ry, rot, la, sw, nx, ny)) cur.push(p);
        cx = nx;
        cy = ny;
        break;
      }
      case 'C': {
        const x1 = num();
        const y1 = num();
        const x2 = num();
        const y2 = num();
        const x3 = num();
        const y3 = num();
        for (let s = 1; s <= 8; s++) {
          const t = s / 8;
          const mt = 1 - t;
          cur.push([
            mt * mt * mt * cx + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x3,
            mt * mt * mt * cy + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y3,
          ]);
        }
        cx = x3;
        cy = y3;
        break;
      }
      case 'Q': {
        const x1 = num();
        const y1 = num();
        const x2 = num();
        const y2 = num();
        for (let s = 1; s <= 6; s++) {
          const t = s / 6;
          const mt = 1 - t;
          cur.push([mt * mt * cx + 2 * mt * t * x1 + t * t * x2, mt * mt * cy + 2 * mt * t * y1 + t * t * y2]);
        }
        cx = x2;
        cy = y2;
        break;
      }
      case 'Z':
      case 'z': {
        if (cur.length) cur.push([sx, sy]);
        cx = sx;
        cy = sy;
        break;
      }
      default: {
        i += 1;
        break;
      }
    }
  }
  if (cur.length) subpaths.push(cur);
  return subpaths;
}

function pointInPolyEvenOdd(x, y, polys) {
  let inside = false;
  for (const poly of polys) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0];
      const yi = poly[i][1];
      const xj = poly[j][0];
      const yj = poly[j][1];
      if (((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)) {
        inside = !inside;
      }
    }
  }
  return inside;
}

function distToSegSq(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return (px - ax) ** 2 + (py - ay) ** 2;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return (px - (ax + t * dx)) ** 2 + (py - (ay + t * dy)) ** 2;
}

function decodePngRgba(filePath) {
  const buf = fs.readFileSync(filePath);
  let pos = 8;
  let width = 0;
  let height = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = 4;
  const stride = width * bpp + 1;
  const px = Buffer.alloc(width * height * bpp);
  for (let y = 0; y < height; y++) {
    const f = raw[y * stride];
    const rowIn = y * stride + 1;
    const rowOut = y * width * bpp;
    for (let x = 0; x < width * bpp; x++) {
      const a = x >= bpp ? px[rowOut + x - bpp] : 0;
      const b = y > 0 ? px[rowOut - width * bpp + x] : 0;
      const c = (x >= bpp && y > 0) ? px[rowOut - width * bpp + x - bpp] : 0;
      let val = raw[rowIn + x];
      if (f === 1) val = (val + a) & 0xff;
      else if (f === 2) val = (val + b) & 0xff;
      else if (f === 3) val = (val + ((a + b) >> 1)) & 0xff;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        val = (val + (pa <= pb && pa <= pc ? a : (pb <= pc ? b : c))) & 0xff;
      }
      px[rowOut + x] = val;
    }
  }
  return { width, height, px };
}

function rasterizeSvgGrid(svgPath, { wallTolPx = 2.0, blockCircles = [] } = {}) {
  const svg = fs.readFileSync(svgPath, 'utf8');
  const clipMatch = svg.match(/<clipPath id="paint-1">\s*<path[^>]*d="([^"]+)"/);
  if (!clipMatch) {
    throw new Error(`Missing <clipPath id="paint-1"> in ${svgPath}`);
  }
  const clipPolys = parseSvgSubpaths(clipMatch[1]);
  const wallDs = [...svg.matchAll(/<path d="([^"]+)"[^>]*stroke="#87888a"[^>]*>/g)].map((m) => m[1]);
  const wallPolys = wallDs.flatMap((d) => parseSvgSubpaths(d));
  const wallTolSq = wallTolPx * wallTolPx;

  const grid = new Uint8Array(GRID_SIZE * GRID_SIZE);
  for (let gy = 0; gy < GRID_SIZE; gy++) {
    const ry = gy * CELL_PX + CELL_PX / 2;
    for (let gx = 0; gx < GRID_SIZE; gx++) {
      const rx = gx * CELL_PX + CELL_PX / 2;
      if (!pointInPolyEvenOdd(rx, ry, clipPolys)) continue;

      let blocked = false;
      for (const poly of wallPolys) {
        for (let i = 1; i < poly.length; i++) {
          if (distToSegSq(rx, ry, poly[i - 1][0], poly[i - 1][1], poly[i][0], poly[i][1]) <= wallTolSq) {
            blocked = true;
            break;
          }
        }
        if (blocked) break;
      }
      if (!blocked && blockCircles.length > 0) {
        for (const c of blockCircles) {
          const d2 = (rx - c.x) ** 2 + (ry - c.y) ** 2;
          if (d2 <= c.r * c.r) {
            blocked = true;
            break;
          }
        }
      }
      if (!blocked) {
        grid[gy * GRID_SIZE + gx] = 1;
      }
    }
  }
  return grid;
}

function rasterizePngGrid(pngPath, { alphaMin = 150 } = {}) {
  const png = decodePngRgba(pngPath);
  const scaleX = png.width / 1024;
  const scaleY = png.height / 1024;
  const grid = new Uint8Array(GRID_SIZE * GRID_SIZE);
  for (let gy = 0; gy < GRID_SIZE; gy++) {
    const py = Math.min(png.height - 1, Math.floor((gy * CELL_PX + CELL_PX / 2) * scaleY));
    for (let gx = 0; gx < GRID_SIZE; gx++) {
      const px = Math.min(png.width - 1, Math.floor((gx * CELL_PX + CELL_PX / 2) * scaleX));
      const idx = (py * png.width + px) * 4;
      const a = png.px[idx + 3];
      if (a >= alphaMin) {
        grid[gy * GRID_SIZE + gx] = 1;
      }
    }
  }
  return grid;
}

function encodeBitGridRle(grid) {
  if (!grid.length) return 'rle1:0:';
  const startVal = grid[0] ? 1 : 0;
  const runs = [];
  let cur = startVal;
  let count = 0;
  for (let i = 0; i < grid.length; i++) {
    const v = grid[i] ? 1 : 0;
    if (v === cur) {
      count += 1;
    } else {
      runs.push(count);
      cur = v;
      count = 1;
    }
  }
  if (count > 0) runs.push(count);
  return `rle1:${startVal}:${runs.join(',')}`;
}

function countWalkable(grid) {
  let c = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i]) c += 1;
  return c;
}

function isWalkableAtRadar(grid, rx, ry) {
  const gx = Math.max(0, Math.min(GRID_SIZE - 1, Math.floor(rx / CELL_PX)));
  const gy = Math.max(0, Math.min(GRID_SIZE - 1, Math.floor(ry / CELL_PX)));
  return grid[gy * GRID_SIZE + gx] === 1;
}

function buildMapNavGrid(mapName) {
  const norm = normalizeMapName(mapName);
  if (!norm || !MAP_NAV_PRESETS[norm]) {
    throw new Error(`No nav preset configured for "${mapName}". Configured: ${Object.keys(MAP_NAV_PRESETS).join(', ')}`);
  }
  const preset = MAP_NAV_PRESETS[norm];
  const meta = MAP_RADAR_META[norm];
  if (!meta) throw new Error(`Missing radar meta for ${norm}`);

  const layers = {};
  if (preset.svg) {
    const upperGrid = rasterizeSvgGrid(path.join(ROOT, preset.svg), {
      wallTolPx: preset.wallTolPx ?? 2.0,
      blockCircles: preset.upperCircles || [],
    });
    layers[meta.z_threshold !== null ? 'upper' : 'shared'] = upperGrid;
  }
  if (preset.lowerPng) {
    layers.lower = rasterizePngGrid(path.join(ROOT, preset.lowerPng), {
      alphaMin: preset.lowerAlphaMin ?? 150,
    });
  }

  for (const portal of (preset.portals || [])) {
    const fromLayer = layers[portal.from.level];
    const toLayer = layers[portal.to.level];
    if (!fromLayer || !toLayer) {
      throw new Error(`Portal ${portal.id} references missing layer (${portal.from.level} -> ${portal.to.level})`);
    }
    if (!isWalkableAtRadar(fromLayer, portal.from.x, portal.from.y)) {
      throw new Error(`Portal ${portal.id} source (${portal.from.level} [${portal.from.x},${portal.from.y}]) is NOT walkable!`);
    }
    if (!isWalkableAtRadar(toLayer, portal.to.x, portal.to.y)) {
      throw new Error(`Portal ${portal.id} target (${portal.to.level} [${portal.to.x},${portal.to.y}]) is NOT walkable!`);
    }
  }

  for (const cp of (preset.verifyCheckpoints || [])) {
    const layer = layers[cp.level];
    if (!layer || !isWalkableAtRadar(layer, cp.x, cp.y)) {
      throw new Error(`Checkpoint "${cp.name}" (${cp.level} [${cp.x},${cp.y}]) is NOT walkable!`);
    }
  }

  const cellUnits = CELL_PX * meta.scale;
  const cellM = Math.round((cellUnits / UNITS_PER_METER) * 1000) / 1000;
  const encodedLayers = {};
  const stats = {};
  for (const [k, g] of Object.entries(layers)) {
    encodedLayers[k] = encodeBitGridRle(g);
    stats[k] = { walkable_cells: countWalkable(g), total_cells: GRID_SIZE * GRID_SIZE };
  }

  return {
    schema_version: '1.0.0',
    map_name: norm,
    is_multi_level: meta.z_threshold !== null,
    grid_size: GRID_SIZE,
    cell_px: CELL_PX,
    radar_scale: meta.scale,
    cell_u: Math.round(cellUnits * 100) / 100,
    cell_m: cellM,
    layers: encodedLayers,
    portals: preset.portals || [],
    layer_stats: stats,
    generated_at: new Date().toISOString().slice(0, 10),
  };
}

const mapArg = process.argv.find((a) => a.startsWith('--map='))?.slice(6) || 'de_nuke';
const targets = mapArg === 'all' ? Object.keys(MAP_NAV_PRESETS) : [mapArg];
const outDir = path.join(ROOT, 'demo-extractor', 'data', 'nav_grids');
fs.mkdirSync(outDir, { recursive: true });

for (const t of targets) {
  const doc = buildMapNavGrid(t);
  const outPath = path.join(outDir, `${doc.map_name}.json`);
  fs.writeFileSync(outPath, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  const bytes = Buffer.byteLength(JSON.stringify(doc), 'utf8');
  console.log(`Built ${path.relative(ROOT, outPath)} (${bytes} B):`, JSON.stringify(doc.layer_stats));
}
