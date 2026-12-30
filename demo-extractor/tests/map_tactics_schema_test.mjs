#!/usr/bin/env node
/**
 * MatchMind CS2 — v6.0 Phase 3 Action 3.1.1 Map Tactics Schema Contract Test
 *
 * Validates:
 *   1. JSON Schema Draft 2020-12 integrity & zero broken $ref pointers
 *   2. Exact alignment of supported map slugs & multi-level flags with MAP_RADAR_META
 *   3. Positive validation of both single-level (de_inferno) and multi-level (de_nuke) docs
 *   4. Negative rejections (coords <0/>1024, bad level/site/utility enums, extra keys,
 *      bad id pattern, invalid waypoints count, duplicate ids, dangling retake choke_ids,
 *      and is_multi_level <-> z_threshold mismatch)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAP_CALLOUT_ZONES, MAP_RADAR_META, SUPPORTED_CALLOUT_MAPS } from '../map_callouts.mjs';
import { validateAgainstSchema } from './v4_metrics_harness_test.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

export const MAP_TACTICS_DIR = path.join(ROOT_DIR, 'demo-extractor', 'data', 'map_tactics');
export const MAP_TACTICS_SCHEMA_PATH = path.join(MAP_TACTICS_DIR, 'map_tactics.schema.json');

function collectBrokenRefs(schema, name = 'map_tactics.schema.json') {
  const broken = [];
  function walk(node, loc) {
    if (!node || typeof node !== 'object') return;
    if (typeof node.$ref === 'string' && node.$ref.startsWith('#/$defs/')) {
      const defKey = node.$ref.slice('#/$defs/'.length);
      if (!schema.$defs || !Object.prototype.hasOwnProperty.call(schema.$defs, defKey)) {
        broken.push(`${name}:${loc} -> ${node.$ref}`);
      }
    }
    for (const [k, v] of Object.entries(node)) {
      walk(v, `${loc}.${k}`);
    }
  }
  walk(schema, '$');
  return broken;
}

export function validateMapTacticsSemanticInvariants(doc) {
  const errs = [];
  if (!doc || typeof doc !== 'object') return ['document must be an object'];
  const meta = MAP_RADAR_META[doc.map_name];
  if (!meta) {
    errs.push(`unknown map_name: ${doc.map_name}`);
    return errs;
  }
  const expectMulti = meta.z_threshold !== null;
  if (Boolean(doc.is_multi_level) !== expectMulti) {
    errs.push(`is_multi_level (${doc.is_multi_level}) disagrees with MAP_RADAR_META z_threshold (${meta.z_threshold})`);
  }
  if ((doc.radar_meta?.z_threshold ?? null) !== meta.z_threshold) {
    errs.push(`radar_meta.z_threshold (${doc.radar_meta?.z_threshold}) != MAP_RADAR_META (${meta.z_threshold})`);
  }

  const seenIds = new Set();
  const chokeIds = new Set();
  const sections = [
    'choke_points',
    'bombsite_entrances',
    'common_holds',
    'key_sightlines',
    'retake_lanes',
  ];
  for (const sec of sections) {
    const arr = Array.isArray(doc[sec]) ? doc[sec] : [];
    for (const item of arr) {
      if (!item || typeof item !== 'object') continue;
      if (seenIds.has(item.id)) {
        errs.push(`duplicate tactical id "${item.id}" in ${sec}`);
      }
      seenIds.add(item.id);
      if (sec === 'choke_points') chokeIds.add(item.id);
      if (!expectMulti && item.level && item.level !== 'shared') {
        errs.push(`single-level map ${doc.map_name} item "${item.id}" must use level "shared", got "${item.level}"`);
      }
    }
  }

  for (const lane of (doc.retake_lanes || [])) {
    for (const cid of (lane?.choke_ids || [])) {
      if (!chokeIds.has(cid)) {
        errs.push(`retake_lane "${lane.id}" references unknown choke_id "${cid}"`);
      }
    }
  }
  for (const wall of (doc.occlusion_walls || [])) {
    if (!wall || typeof wall !== 'object') continue;
    if (seenIds.has(wall.id)) {
      errs.push(`duplicate tactical id "${wall.id}" in occlusion_walls`);
    }
    seenIds.add(wall.id);
    if (!expectMulti && wall.level && wall.level !== 'shared') {
      errs.push(`single-level map ${doc.map_name} occlusion_wall "${wall.id}" must use level "shared", got "${wall.level}"`);
    }
    if (wall.height_band && wall.height_band.z_min > wall.height_band.z_max) {
      errs.push(`occlusion_wall "${wall.id}" height_band z_min > z_max`);
    }
    if (Array.isArray(wall.z_range) && wall.z_range.length === 2 && wall.z_range[0] > wall.z_range[1]) {
      errs.push(`occlusion_wall "${wall.id}" z_range[0] > z_range[1]`);
    }
  }
  for (const rule of (doc.map_specific_rules || [])) {
    if (!rule || typeof rule !== 'object') continue;
    if (!rule.map_key) {
      errs.push(`map_specific_rule "${rule.id}" is missing required map_key`);
    } else if (rule.map_key !== doc.map_name) {
      errs.push(`map_specific_rule "${rule.id}" map_key "${rule.map_key}" != map_name "${doc.map_name}"`);
    }
  }
  return errs;
}

export function validateMapTacticsDocument(doc, schema) {
  const schemaErrors = validateAgainstSchema(schema, schema, doc, '$');
  const semanticErrors = validateMapTacticsSemanticInvariants(doc);
  return [...schemaErrors, ...semanticErrors];
}

function buildSampleInfernoDoc() {
  const meta = MAP_RADAR_META.de_inferno;
  return {
    schema_version: '1.0.0',
    map_name: 'de_inferno',
    display_name: 'Inferno',
    coordinate_space: 'radar_1024',
    is_multi_level: false,
    radar_meta: { ...meta },
    calibration_status: 'initial',
    updated_at: '2026-12-28',
    choke_points: [
      {
        id: 'inferno_banana_car',
        name: 'Banana Car',
        callout: 'Banana',
        site: 'B',
        level: 'shared',
        center: { x: 560, y: 460 },
        radius: 36,
        typical_utility: ['molotov_inc', 'smokegrenade', 'hegrenade'],
        control_side: 'BOTH',
        tags: ['rush_lane', 'early_fight'],
      },
    ],
    bombsite_entrances: [
      {
        id: 'inferno_b_ct_cross',
        name: 'B Site Banana Entry',
        callout: 'B Site',
        site: 'B',
        level: 'shared',
        from_callout: 'Banana',
        entry_point: { x: 540, y: 310 },
        width_px: 34,
        default_smoke_anchor: { x: 640, y: 270 },
        attack_side: 'T',
      },
    ],
    common_holds: [
      {
        id: 'inferno_hold_coffins',
        name: 'Coffins Anchor',
        callout: 'Coffins',
        site: 'B',
        level: 'shared',
        side: 'CT',
        position: { x: 560, y: 150 },
        watch_target: { x: 540, y: 310 },
        angle_radius_deg: 30,
      },
    ],
    key_sightlines: [
      {
        id: 'inferno_sl_mid_to_arch',
        name: 'Mid to Arch Lane',
        callout_from: 'Mid',
        callout_to: 'Arch',
        site: 'MID',
        level: 'shared',
        from: { x: 580, y: 640 },
        to: { x: 690, y: 500 },
        blocked_by_smoke_radius: 28,
        typical_weapon: 'awp',
        priority: 'high',
      },
    ],
    retake_lanes: [
      {
        id: 'inferno_retake_b_ct',
        name: 'CT Spawn to B Site',
        site: 'B',
        level: 'shared',
        from_callout: 'CT Spawn',
        waypoints: [
          { x: 830, y: 380 },
          { x: 660, y: 280 },
          { x: 550, y: 240 },
        ],
        choke_ids: ['inferno_banana_car'],
        avg_travel_sec: 7.2,
      },
    ],
  };
}

function buildSampleNukeDoc() {
  const meta = MAP_RADAR_META.de_nuke;
  return {
    schema_version: '1.0.0',
    map_name: 'de_nuke',
    display_name: 'Nuke',
    coordinate_space: 'radar_1024',
    is_multi_level: true,
    radar_meta: { ...meta },
    calibration_status: 'initial',
    updated_at: '2026-12-28',
    choke_points: [
      {
        id: 'nuke_upper_hut',
        name: 'Hut Doorway',
        callout: 'Hut',
        site: 'A',
        level: 'upper',
        center: { x: 540, y: 525 },
        radius: 28,
        typical_utility: ['flashbang', 'molotov_inc'],
        control_side: 'CT',
      },
      {
        id: 'nuke_lower_ramp_bottom',
        name: 'Lower Ramp Entry',
        callout: 'B Site',
        site: 'B',
        level: 'lower',
        center: { x: 590, y: 560 },
        radius: 32,
        typical_utility: ['smokegrenade', 'molotov_inc'],
        control_side: 'CT',
      },
    ],
    bombsite_entrances: [
      {
        id: 'nuke_a_squeaky',
        name: 'A Squeaky Entry',
        callout: 'A Site',
        site: 'A',
        level: 'upper',
        from_callout: 'Squeaky',
        entry_point: { x: 545, y: 565 },
        width_px: 22,
        default_smoke_anchor: null,
        attack_side: 'T',
      },
    ],
    common_holds: [
      {
        id: 'nuke_hold_heaven',
        name: 'Heaven A Anchor',
        callout: 'Heaven',
        site: 'A',
        level: 'upper',
        side: 'CT',
        position: { x: 645, y: 530 },
        watch_target: { x: 560, y: 535 },
        angle_radius_deg: 40,
      },
    ],
    key_sightlines: [
      {
        id: 'nuke_sl_outside_yard',
        name: 'Outside Red to Garage',
        callout_from: 'Outside',
        callout_to: 'Yard',
        site: 'MID',
        level: 'upper',
        from: { x: 470, y: 690 },
        to: { x: 660, y: 690 },
        blocked_by_smoke_radius: 30,
        typical_weapon: 'awp',
        priority: 'high',
      },
    ],
    retake_lanes: [
      {
        id: 'nuke_retake_b_secret',
        name: 'Secret to B Lower',
        site: 'B',
        level: 'lower',
        from_callout: 'Secret',
        waypoints: [
          { x: 695, y: 615 },
          { x: 610, y: 580 },
        ],
        choke_ids: ['nuke_lower_ramp_bottom'],
        avg_travel_sec: 6.5,
      },
    ],
  };
}

export function runMapTacticsSchemaTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const schema = JSON.parse(fs.readFileSync(MAP_TACTICS_SCHEMA_PATH, 'utf8'));
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('\n=== MatchMind CS2 v6.0 — Map Tactics Schema Contract Test ===');

  // 1. $ref integrity & canonical 9-map enum parity
  const brokenRefs = collectBrokenRefs(schema);
  assert.equal(brokenRefs.length, 0, `Broken schema $refs: ${brokenRefs.join(', ')}`);
  const schemaMaps = [...(schema.properties?.map_name?.enum || [])].sort();
  const calloutMaps = [...SUPPORTED_CALLOUT_MAPS].sort();
  assert.deepEqual(schemaMaps, calloutMaps, 'Schema map_name enum must match SUPPORTED_CALLOUT_MAPS');
  pass('Schema $ref integrity and 9-map enum parity with map_callouts.mjs', `${schemaMaps.length} maps, ${Object.keys(schema.$defs || {}).length} $defs`);

  // 2. Positive validation: single-level (de_inferno) & multi-level (de_nuke)
  const infErrs = validateMapTacticsDocument(buildSampleInfernoDoc(), schema);
  assert.equal(infErrs.length, 0, `Inferno sample errors: ${infErrs.join('; ')}`);
  const nukeErrs = validateMapTacticsDocument(buildSampleNukeDoc(), schema);
  assert.equal(nukeErrs.length, 0, `Nuke sample errors: ${nukeErrs.join('; ')}`);
  pass('Valid single-level (de_inferno) and multi-level (de_nuke) tactical documents pass schema & semantic checks');

  // 3. Negative rejections (bounds, enums, unknown keys, semantic invariants)
  const mutate = (fn, label) => {
    const doc = buildSampleInfernoDoc();
    fn(doc);
    const errs = validateMapTacticsDocument(doc, schema);
    assert.ok(errs.length > 0, `Expected rejection for: ${label}`);
  };
  mutate((d) => { d.choke_points[0].center.x = 1025; }, 'coord x > 1024');
  mutate((d) => { d.bombsite_entrances[0].entry_point.y = -1; }, 'coord y < 0');
  mutate((d) => { d.choke_points[0].level = 'basement'; }, 'invalid level enum');
  mutate((d) => { d.choke_points[0].level = 'upper'; }, 'non-shared level on single-level map');
  mutate((d) => { d.choke_points[0].typical_utility = ['banana_nade']; }, 'invalid utility type');
  mutate((d) => { d.map_name = 'de_cache'; }, 'unsupported map_name');
  mutate((d) => { d.extra_field = true; }, 'additionalProperties rejection');
  mutate((d) => { d.retake_lanes[0].waypoints = [{ x: 100, y: 100 }]; }, 'waypoints minItems=2');
  mutate((d) => { d.retake_lanes[0].choke_ids = ['missing_choke_id']; }, 'dangling retake choke_id');
  mutate((d) => { d.choke_points[0].id = d.common_holds[0].id; }, 'duplicate id across sections');
  mutate((d) => { d.is_multi_level = true; }, 'is_multi_level mismatch with z_threshold');
  mutate((d) => { d.map_specific_rules = [{ id: 'bad_rule_no_key', rule_type: 'coordinated_he_exec', side: 'T' }]; }, 'map_specific_rule missing map_key');
  mutate((d) => { d.map_specific_rules = [{ id: 'bad_rule_wrong_key', map_key: 'de_nuke', rule_type: 'door_break_he', side: 'T' }]; }, 'map_specific_rule mismatched map_key');
  pass('All 13 negative schema & semantic rejections enforced cleanly');

  // 4. All 9 real calibrated map tactics files under demo-extractor/data/map_tactics/<map>.json
  let totalChokes = 0;
  let totalEntrances = 0;
  let totalHolds = 0;
  let totalSightlines = 0;
  let totalRetakes = 0;
  let totalWalls = 0;
  for (const mapName of SUPPORTED_CALLOUT_MAPS) {
    const filePath = path.join(MAP_TACTICS_DIR, `${mapName}.json`);
    assert.ok(fs.existsSync(filePath), `Missing map tactics file: ${filePath}`);
    const doc = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    assert.equal(doc.map_name, mapName, `${mapName}.json has mismatched map_name=${doc.map_name}`);
    const docErrs = validateMapTacticsDocument(doc, schema);
    assert.equal(docErrs.length, 0, `${mapName}.json validation errors: ${docErrs.join('; ')}`);

    const refMeta = MAP_RADAR_META[mapName];
    assert.equal(doc.radar_meta.pos_x, refMeta.pos_x, `${mapName}: radar_meta.pos_x mismatch`);
    assert.equal(doc.radar_meta.pos_y, refMeta.pos_y, `${mapName}: radar_meta.pos_y mismatch`);
    assert.equal(doc.radar_meta.scale, refMeta.scale, `${mapName}: radar_meta.scale mismatch`);
    assert.equal(doc.radar_meta.z_threshold, refMeta.z_threshold, `${mapName}: radar_meta.z_threshold mismatch`);

    const validCallouts = new Set((MAP_CALLOUT_ZONES[mapName] || []).map((z) => z.name));
    const checkCallout = (c, ctx) => {
      assert.ok(validCallouts.has(c), `${mapName} ${ctx}: unknown callout "${c}" (not in MAP_CALLOUT_ZONES)`);
    };
    assert.ok(doc.choke_points.length >= 4, `${mapName}: expected >=4 choke_points`);
    assert.ok(doc.bombsite_entrances.length >= 3, `${mapName}: expected >=3 bombsite_entrances`);
    assert.ok(doc.common_holds.length >= 4, `${mapName}: expected >=4 common_holds`);
    assert.ok(doc.key_sightlines.length >= 3, `${mapName}: expected >=3 key_sightlines`);
    assert.ok(doc.retake_lanes.length >= 3, `${mapName}: expected >=3 retake_lanes`);

    const entSites = new Set(doc.bombsite_entrances.map((e) => e.site));
    const retSites = new Set(doc.retake_lanes.map((r) => r.site));
    assert.ok(entSites.has('A') && entSites.has('B'), `${mapName}: bombsite_entrances must cover both A and B`);
    assert.ok(retSites.has('A') && retSites.has('B'), `${mapName}: retake_lanes must cover both A and B`);

    const levelsSeen = new Set();
    for (const c of doc.choke_points) { checkCallout(c.callout, c.id); levelsSeen.add(c.level); }
    for (const e of doc.bombsite_entrances) { checkCallout(e.callout, e.id); checkCallout(e.from_callout, e.id); levelsSeen.add(e.level); }
    for (const h of doc.common_holds) { checkCallout(h.callout, h.id); levelsSeen.add(h.level); }
    for (const s of doc.key_sightlines) { checkCallout(s.callout_from, s.id); checkCallout(s.callout_to, s.id); levelsSeen.add(s.level); }
    for (const r of doc.retake_lanes) { checkCallout(r.from_callout, r.id); levelsSeen.add(r.level); }

    if (refMeta.z_threshold !== null) {
      assert.ok(levelsSeen.has('upper') && levelsSeen.has('lower'), `${mapName}: multi-level map must label both upper and lower geometry`);
    } else {
      assert.deepEqual([...levelsSeen], ['shared'], `${mapName}: single-level map must use only "shared"`);
    }

    const walls = doc.occlusion_walls || [];
    assert.ok(walls.length >= 8, `${mapName}: expected >=8 occlusion_walls, got ${walls.length}`);
    const wallLevels = new Set(walls.map((w) => w.level));
    if (refMeta.z_threshold !== null) {
      assert.ok(wallLevels.has('upper') && wallLevels.has('lower'), `${mapName}: multi-level occlusion_walls must cover both upper and lower`);
      assert.ok(walls.every((w) => Boolean(w.height_band || w.z_range)), `${mapName}: multi-level occlusion_walls must declare height_band or z_range`);
    } else {
      assert.deepEqual([...wallLevels], ['shared'], `${mapName}: single-level occlusion_walls must use only "shared"`);
    }
    for (const rule of (doc.map_specific_rules || [])) {
      assert.equal(rule.map_key, mapName, `${mapName}: map_specific_rule "${rule.id}" must lock map_key="${mapName}"`);
    }

    totalChokes += doc.choke_points.length;
    totalEntrances += doc.bombsite_entrances.length;
    totalHolds += doc.common_holds.length;
    totalSightlines += doc.key_sightlines.length;
    totalRetakes += doc.retake_lanes.length;
    totalWalls += walls.length;
  }
  pass(
    'All 9 calibrated map tactics JSON files pass schema, radar_meta, callout, occlusion_walls & multi-level checks',
    `9/9 maps · chokes=${totalChokes}, entrances=${totalEntrances}, holds=${totalHolds}, sightlines=${totalSightlines}, retakes=${totalRetakes}, walls=${totalWalls}`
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
    runMapTacticsSchemaTests();
  } catch (err) {
    console.error('map_tactics_schema_test.mjs FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  }
}
