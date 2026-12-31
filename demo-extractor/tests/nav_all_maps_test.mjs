#!/usr/bin/env node
/**
 * MatchMind CS2 — All 9 Maps Nav-Grid & A* Matrix Test Suite (v7.1 Action 7.1.9)
 *
 * Verifies:
 *   1. All 9 calibrated /demo-extractor/data/nav_grids/*.json files exist, satisfy schema & 1-component integrity, and total < 80 KB
 *   2. Deterministic wall_detour_pairs & open_support_pairs across all 9 CS2 maps (5 checks per map = 45 path assertions)
 *   3. Multi-level deck isolation & missing-Z null-safety on de_nuke, de_train, de_vertigo + z_min gate on de_overpass
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeWalkablePath, hasNavGrid, isTradePathFeasible, loadNavGrid } from '../tactical_nav.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const NAV_DIR = path.resolve(__dirname, '..', 'data', 'nav_grids');

export const ALL_9_CS2_MAPS = Object.freeze([
  'de_nuke',
  'de_mirage',
  'de_inferno',
  'de_dust2',
  'de_ancient',
  'de_anubis',
  'de_overpass',
  'de_train',
  'de_vertigo',
]);

const MULTI_LEVEL_MAPS = new Set(['de_nuke', 'de_train', 'de_vertigo']);

const MAP_PATH_MATRIX = {
  de_nuke: [
    { label: 'Lobby<->Yard solid detour', from: { radar_x: 515, radar_y: 595, z: -415, level: 'upper' }, to: { radar_x: 548, radar_y: 646, z: -415, level: 'upper' }, minPathM: 35.0, tradeFeasible: false },
    { label: 'Mini<->Yard open doorway', from: { radar_x: 590, radar_y: 610, z: -415, level: 'upper' }, to: { radar_x: 590, radar_y: 650, z: -415, level: 'upper' }, maxPathM: 8.0, tradeFeasible: true },
    { label: 'Heaven drop (z>=-320)', from: { radar_x: 646, radar_y: 537, z: -150, level: 'upper' }, to: { radar_x: 590, radar_y: 540, z: -415, level: 'upper' }, maxPathM: 14.0, requiredPortal: 'nuke_heaven_drop_a' },
    { label: 'Hell blocked (z=-415)', from: { radar_x: 646, radar_y: 550, z: -415, level: 'upper' }, to: { radar_x: 590, radar_y: 540, z: -415, level: 'upper' }, minPathM: 30.0, forbiddenPortal: 'nuke_heaven_drop_a' },
    { label: 'Vents one-way reverse blocked', from: { radar_x: 572, radar_y: 620, z: -760, level: 'lower' }, to: { radar_x: 575, radar_y: 560, z: -415, level: 'upper' }, crossDeck: true, forbiddenPortal: 'nuke_vents_drop' },
  ],
  de_mirage: [
    { label: 'B Apts<->Catwalk solid wall', from: { radar_x: 455, radar_y: 235 }, to: { radar_x: 445, radar_y: 355 }, minPathM: 50.0, tradeFeasible: false },
    { label: 'Market<->Ladder solid wall', from: { radar_x: 272, radar_y: 461 }, to: { radar_x: 392, radar_y: 452 }, minPathM: 25.0, tradeFeasible: false },
    { label: 'Palace<->A Ramp solid wall', from: { radar_x: 752, radar_y: 772 }, to: { radar_x: 752, radar_y: 684 }, minPathM: 35.0, tradeFeasible: false },
    { label: 'A Triple Box detour', from: { radar_x: 495, radar_y: 760 }, to: { radar_x: 540, radar_y: 760 }, minDetourRatio: 1.3 },
    { label: 'Jungle<->Stairs open support', from: { radar_x: 444, radar_y: 643 }, to: { radar_x: 516, radar_y: 626 }, maxPathM: 12.0, tradeFeasible: true },
  ],
  de_inferno: [
    { label: 'Banana<->Arch solid wall', from: { radar_x: 492, radar_y: 432 }, to: { radar_x: 704, radar_y: 544 }, minPathM: 60.0, tradeFeasible: false },
    { label: 'Banana<->Mid solid wall', from: { radar_x: 492, radar_y: 432 }, to: { radar_x: 569, radar_y: 667 }, minPathM: 40.0, tradeFeasible: false },
    { label: 'Balcony->Pit one-way drop', from: { radar_x: 912, radar_y: 796 }, to: { radar_x: 944, radar_y: 735 }, maxPathM: 10.0, requiredPortal: 'inferno_balcony_drop_pit' },
    { label: 'Pit->Balcony forced rotation', from: { radar_x: 944, radar_y: 735 }, to: { radar_x: 912, radar_y: 796 }, minPathM: 24.0, forbiddenPortal: 'inferno_balcony_drop_pit' },
    { label: 'Porch<->A Site open support', from: { radar_x: 812, radar_y: 682 }, to: { radar_x: 852, radar_y: 682 }, maxPathM: 8.0, tradeFeasible: true },
  ],
  de_dust2: [
    { label: 'Long A<->Catwalk solid wall', from: { radar_x: 865, radar_y: 370 }, to: { radar_x: 650, radar_y: 365 }, minPathM: 45.0, tradeFeasible: false },
    { label: 'Upper Tunnels<->Mid wall', from: { radar_x: 220, radar_y: 480 }, to: { radar_x: 465, radar_y: 480 }, minPathM: 26.0, tradeFeasible: false },
    { label: 'Short A->CT one-way drop', from: { radar_x: 645, radar_y: 250 }, to: { radar_x: 600, radar_y: 220 }, maxPathM: 14.0, requiredPortal: 'dust2_short_a_drop_ct' },
    { label: 'CT->Short A forced rotation', from: { radar_x: 600, radar_y: 220 }, to: { radar_x: 645, radar_y: 250 }, minPathM: 24.0, forbiddenPortal: 'dust2_short_a_drop_ct' },
    { label: 'Mid Doors slit open', from: { radar_x: 460, radar_y: 390 }, to: { radar_x: 460, radar_y: 290 }, maxPathM: 14.0, tradeFeasible: true },
  ],
  de_ancient: [
    { label: 'Temple<->A Site solid wall', from: { radar_x: 380, radar_y: 156 }, to: { radar_x: 360, radar_y: 220 }, minPathM: 24.0, tradeFeasible: false },
    { label: 'Donut<->A Site solid wall', from: { radar_x: 488, radar_y: 268 }, to: { radar_x: 364, radar_y: 268 }, minPathM: 26.0, tradeFeasible: false },
    { label: 'Mid<->Cave solid wall', from: { radar_x: 532, radar_y: 480 }, to: { radar_x: 668, radar_y: 480 }, minPathM: 32.0, tradeFeasible: false },
    { label: 'B Site central pillar detour', from: { radar_x: 728, radar_y: 416 }, to: { radar_x: 780, radar_y: 416 }, minDetourRatio: 1.2 },
    { label: 'A Main<->A Site open support', from: { radar_x: 312, radar_y: 340 }, to: { radar_x: 300, radar_y: 268 }, maxPathM: 12.0, tradeFeasible: true },
  ],
  de_anubis: [
    { label: 'A Main/Boat<->Mid wall', from: { radar_x: 710, radar_y: 480 }, to: { radar_x: 580, radar_y: 480 }, minPathM: 35.0, tradeFeasible: false },
    { label: 'Mid<->Mid North wall', from: { radar_x: 530, radar_y: 540 }, to: { radar_x: 496, radar_y: 432 }, minPathM: 38.0, tradeFeasible: false },
    { label: 'B Main<->Canal wall', from: { radar_x: 305, radar_y: 640 }, to: { radar_x: 425, radar_y: 625 }, minPathM: 36.0, tradeFeasible: false },
    { label: 'Mid Door slit open', from: { radar_x: 583, radar_y: 536 }, to: { radar_x: 583, radar_y: 592 }, maxPathM: 9.0, tradeFeasible: true },
    { label: 'B Site<->Back B open support', from: { radar_x: 270, radar_y: 548 }, to: { radar_x: 188, radar_y: 548 }, maxPathM: 15.0, tradeFeasible: true },
  ],
  de_overpass: [
    { label: 'Long A<->Bathrooms wall', from: { radar_x: 290, radar_y: 348 }, to: { radar_x: 427, radar_y: 370 }, minPathM: 40.0, tradeFeasible: false },
    { label: 'Monster<->B Site wall', from: { radar_x: 804, radar_y: 558 }, to: { radar_x: 721, radar_y: 349 }, minPathM: 32.0, tradeFeasible: false },
    { label: 'Heaven (z=320)->B Site drop', from: { radar_x: 620, radar_y: 235, z: 320, level: 'shared' }, to: { radar_x: 670, radar_y: 320, z: 70, level: 'shared' }, maxPathM: 8.0, requiredPortal: 'overpass_heaven_drop' },
    { label: 'Heaven (z=70) gate blocks drop', from: { radar_x: 620, radar_y: 235, z: 70, level: 'shared' }, to: { radar_x: 670, radar_y: 320, z: 70, level: 'shared' }, minPathM: 32.0, forbiddenPortal: 'overpass_heaven_drop' },
    { label: 'Short<->Water open support', from: { radar_x: 645, radar_y: 455 }, to: { radar_x: 646, radar_y: 529 }, maxPathM: 12.0, tradeFeasible: true },
  ],
  de_train: [
    { label: 'A Default train solid detour', from: { radar_x: 662, radar_y: 506, z: 40, level: 'upper' }, to: { radar_x: 662, radar_y: 566, z: 40, level: 'upper' }, minPathM: 16.5, tradeFeasible: false },
    { label: 'A Red tilted train detour', from: { radar_x: 530, radar_y: 416, z: 40, level: 'upper' }, to: { radar_x: 545, radar_y: 472, z: 40, level: 'upper' }, minDetourRatio: 2.0 },
    { label: 'Popdog drop (upper->lower)', from: { radar_x: 380, radar_y: 560, z: 40, level: 'upper' }, to: { radar_x: 390, radar_y: 590, z: -140, level: 'lower' }, maxPathM: 4.5, crossDeck: true, requiredPortal: 'train_popdog_drop' },
    { label: 'Popdog ladder (lower->upper)', from: { radar_x: 390, radar_y: 590, z: -140, level: 'lower' }, to: { radar_x: 380, radar_y: 560, z: 40, level: 'upper' }, minPathM: 5.5, crossDeck: true, requiredPortal: 'train_popdog_ladder' },
    { label: 'Back B<->B Site East open', from: { radar_x: 790, radar_y: 860, z: 40, level: 'upper' }, to: { radar_x: 720, radar_y: 840, z: 40, level: 'upper' }, maxPathM: 10.0, tradeFeasible: true },
  ],
  de_vertigo: [
    { label: 'A Site W<->Mid S abyss gap', from: { radar_x: 540, radar_y: 520, z: 11800, level: 'upper' }, to: { radar_x: 420, radar_y: 520, z: 11800, level: 'upper' }, minPathM: 34.0, tradeFeasible: false },
    { label: 'B Site<->Mid divider wall', from: { radar_x: 240, radar_y: 350, z: 11800, level: 'upper' }, to: { radar_x: 320, radar_y: 350, z: 11800, level: 'upper' }, minPathM: 32.0, tradeFeasible: false },
    { label: 'A Site->Lower A Ramp cross-deck', from: { radar_x: 720, radar_y: 598, z: 11800, level: 'upper' }, to: { radar_x: 565, radar_y: 660, z: 11480, level: 'lower' }, minPathM: 22.0, crossDeck: true, requiredPortal: 'vertigo_a_ramp' },
    { label: 'B Site->B Stairs Bot cross-deck', from: { radar_x: 227, radar_y: 243, z: 11800, level: 'upper' }, to: { radar_x: 190, radar_y: 450, z: 11480, level: 'lower' }, crossDeck: true, requiredPortal: 'vertigo_b_stairs' },
    { label: 'B Site<->B Site East open', from: { radar_x: 227, radar_y: 243, z: 11800, level: 'upper' }, to: { radar_x: 330, radar_y: 240, z: 11800, level: 'upper' }, maxPathM: 12.0, tradeFeasible: true },
  ],
};

export function runNavAllMapsTests({ quiet = false } = {}) {
  let passed = 0;
  let totalBytes = 0;
  const pass = (label, detail = '') => {
    passed += 1;
    if (!quiet) console.log(`  [PASS] ${label}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('=== All 9 CS2 Maps Nav-Grid Matrix Test Suite (v7.1 Action 7.1.9) ===');

  // 1. Disk, schema, compactness & 1-component integrity across all 9 maps
  for (const mapName of ALL_9_CS2_MAPS) {
    const filePath = path.join(NAV_DIR, `${mapName}.json`);
    assert.equal(fs.existsSync(filePath), true, `Missing nav-grid JSON: ${filePath}`);
    const stat = fs.statSync(filePath);
    totalBytes += stat.size;
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    assert.equal(raw.schema_version, '1.0.0', `${mapName} schema_version must be 1.0.0`);
    assert.equal(raw.map_name, mapName, `${mapName} map_name mismatch`);
    assert.equal(raw.grid_size, 256, `${mapName} grid_size must be 256`);
    assert.equal(raw.cell_px, 4, `${mapName} cell_px must be 4`);
    assert.equal(raw.is_multi_level, MULTI_LEVEL_MAPS.has(mapName), `${mapName} is_multi_level mismatch`);
    for (const [lvl, st] of Object.entries(raw.layer_stats || {})) {
      assert.equal(st.components_4conn, 1, `${mapName}[${lvl}] expected 1 connected component, got ${st.components_4conn}`);
      const minCells = (mapName === 'de_nuke' && lvl === 'lower') ? 2000 : 8000;
      assert.ok(st.walkable_cells >= minCells, `${mapName}[${lvl}] unexpectedly sparse (${st.walkable_cells} cells < ${minCells})`);
    }
    assert.equal(hasNavGrid(mapName), true, `hasNavGrid('${mapName}') must be true`);
    assert.ok(loadNavGrid(mapName) !== null, `loadNavGrid('${mapName}') must succeed`);
  }
  assert.ok(totalBytes < 80 * 1024, `Expected combined 9-map nav-grid size < 80 KB, got ${totalBytes} B`);
  pass('All 9 nav-grid JSON files valid, 1-component per layer, compact total', `${totalBytes} B`);

  // 2. Run 45 deterministic path assertions (5 per map)
  let matrixCount = 0;
  for (const mapName of ALL_9_CS2_MAPS) {
    const cases = MAP_PATH_MATRIX[mapName];
    assert.ok(Array.isArray(cases) && cases.length >= 5, `${mapName} must define >= 5 matrix cases`);
    for (const c of cases) {
      const res = computeWalkablePath(mapName, c.from, c.to);
      assert.equal(res.available, true, `${mapName} / ${c.label}: available must be true`);
      assert.equal(res.reachable, true, `${mapName} / ${c.label}: reachable must be true`);
      if (c.minPathM !== undefined) {
        assert.ok(res.path_m >= c.minPathM, `${mapName} / ${c.label}: path_m=${res.path_m} < ${c.minPathM}`);
      }
      if (c.maxPathM !== undefined) {
        assert.ok(res.path_m <= c.maxPathM, `${mapName} / ${c.label}: path_m=${res.path_m} > ${c.maxPathM}`);
      }
      if (c.minDetourRatio !== undefined) {
        assert.ok(res.detour_ratio >= c.minDetourRatio, `${mapName} / ${c.label}: detour_ratio=${res.detour_ratio} < ${c.minDetourRatio}`);
      }
      if (c.crossDeck !== undefined) {
        assert.equal(res.cross_deck, c.crossDeck, `${mapName} / ${c.label}: cross_deck mismatch`);
      }
      if (c.requiredPortal) {
        assert.ok(res.used_portals.includes(c.requiredPortal), `${mapName} / ${c.label}: expected portal ${c.requiredPortal}, got [${res.used_portals}]`);
      }
      if (c.forbiddenPortal) {
        assert.ok(!res.used_portals.includes(c.forbiddenPortal), `${mapName} / ${c.label}: forbidden portal ${c.forbiddenPortal} used`);
      }
      if (c.tradeFeasible !== undefined) {
        const tf = isTradePathFeasible(mapName, c.from, c.to);
        assert.equal(tf.feasible, c.tradeFeasible, `${mapName} / ${c.label}: isTradePathFeasible expected ${c.tradeFeasible}`);
      }
      matrixCount += 1;
    }
    pass(`Matrix verified: ${mapName}`, `${cases.length} cases`);
  }

  // 3. Multi-level missing-Z null-safety (never silently guess deck on Nuke / Train / Vertigo)
  for (const ml of MULTI_LEVEL_MAPS) {
    const missing = computeWalkablePath(ml, { radar_x: 500, radar_y: 500 }, { radar_x: 520, radar_y: 520, level: 'upper' });
    assert.equal(missing.available, false, `${ml} must refuse missing Z/level`);
    assert.equal(missing.reason, 'missing_z_level', `${ml} expected missing_z_level reason`);
  }
  pass('Multi-level deck isolation & missing-Z null-safety', 'de_nuke, de_train, de_vertigo');

  if (!quiet) {
    console.log('===================================================================');
    console.log(`Summary: ${passed} checks passed (${matrixCount} path assertions across 9 maps), 0 failed.`);
    console.log('RESULT: PASSED');
  }
  return { passed, total: passed, failed: 0, maps: ALL_9_CS2_MAPS.length, pathCases: matrixCount, totalBytes };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  try {
    runNavAllMapsTests();
  } catch (err) {
    console.error('nav_all_maps_test.mjs FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  }
}
