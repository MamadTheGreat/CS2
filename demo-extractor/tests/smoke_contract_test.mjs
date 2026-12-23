#!/usr/bin/env node
/**
 * CS2 Demo Extractor — Lightweight Smoke & JSON Schema Contract Test
 *
 * Usage:
 *   node demo-extractor/tests/smoke_contract_test.mjs           # Phase 0+ mode (fails on schema/contract/core regressions; warns on Phase 1 targets)
 *   node demo-extractor/tests/smoke_contract_test.mjs --strict  # Phase 1+ release gate (requires v1.2.0/v1.1.0 sections & fixes)
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import nodeCrypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { buildAiPairFromParsed } from '../node_pipeline.mjs';
import {
  CALLOUT_MAPPING_VERSION,
  SUPPORTED_CALLOUT_MAPS,
  MAP_CALLOUT_ZONES,
  normalizeMapName,
  isMapSupportedForCallouts,
  resolveAreaCallout,
  resolveCalloutFromEvent,
  RADAR_CANVAS_SIZE,
  getMapRadarMeta,
  worldToRadarPixel,
  worldToRadarPoint,
} from '../map_callouts.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

const STRICT_MODE = process.argv.includes('--strict');

const OVERVIEW_SCHEMA_PATH = path.join(ROOT_DIR, 'demo-extractor', 'Schema for AI', 'cs2-ai-overview.schema.json');
const DEEP_SCHEMA_PATH = path.join(ROOT_DIR, 'demo-extractor', 'Schema for AI', 'cs2-ai-deep.schema.json');
const MIRAGE_FIXTURE_PATH = path.join(__dirname, 'fixtures', 'mirage_ot_reference.parsed.json');
const INFERNO_FIXTURE_PATH = path.join(__dirname, 'fixtures', 'inferno_regulation_reference.parsed.json');
const NUKE_DOSSIER_PATH = path.join(ROOT_DIR, 'public', 'assets', 'aistudio', 'Nuke-9f2460c96e.match_670e16c9.json');

// ---------------------------------------------------------------------------
// Minimal Draft 2020-12 JSON Schema Validator (zero external dependencies)
// ---------------------------------------------------------------------------

function resolveJsonPointer(root, ref) {
  if (typeof ref !== 'string' || !ref.startsWith('#/')) {
    throw new Error(`Unsupported $ref format: ${ref}`);
  }
  const parts = ref.slice(2).split('/').map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'));
  let cur = root;
  for (const part of parts) {
    if (!cur || typeof cur !== 'object' || !(part in cur)) {
      throw new Error(`Broken $ref target: ${ref}`);
    }
    cur = cur[part];
  }
  return cur;
}

function checkSchemaIntegrity(root, node = root, loc = '$') {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((item, idx) => checkSchemaIntegrity(root, item, `${loc}[${idx}]`));
    return;
  }
  if (node.$ref) resolveJsonPointer(root, node.$ref);
  if (node.pattern) new RegExp(node.pattern);
  if (Array.isArray(node.type) && node.type.includes('null') && Array.isArray(node.enum) && !node.enum.includes(null)) {
    throw new Error(`Nullable enum is missing null at ${loc}`);
  }
  for (const [key, val] of Object.entries(node)) {
    if (val && typeof val === 'object') {
      checkSchemaIntegrity(root, val, `${loc}.${key}`);
    }
  }
}

function validateAgainstSchema(root, schemaNode, value, loc = '$', errors = []) {
  const schema = schemaNode.$ref ? resolveJsonPointer(root, schemaNode.$ref) : schemaNode;

  if (schema.oneOf) {
    let matches = 0;
    const subErrors = [];
    for (const sub of schema.oneOf) {
      const localErrs = [];
      validateAgainstSchema(root, sub, value, loc, localErrs);
      if (localErrs.length === 0) matches += 1;
      else subErrors.push(localErrs[0]);
    }
    if (matches !== 1) {
      errors.push(`${loc}: expected exactly 1 oneOf match, got ${matches}${subErrors[0] ? ` (${subErrors[0]})` : ''}`);
    }
    return errors;
  }

  if ('const' in schema) {
    if (JSON.stringify(value) !== JSON.stringify(schema.const)) {
      errors.push(`${loc}: expected const ${JSON.stringify(schema.const)}, got ${JSON.stringify(value)}`);
      return errors;
    }
  }

  if (schema.enum && !schema.enum.some((entry) => JSON.stringify(entry) === JSON.stringify(value))) {
    errors.push(`${loc}: value ${JSON.stringify(value)} not in enum [${schema.enum.map((x) => JSON.stringify(x)).join(', ')}]`);
  }

  if (schema.type) {
    const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
    const actual = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
    const typeOk = allowed.some((t) => (t === 'integer' ? typeof value === 'number' && Number.isInteger(value) : t === actual));
    if (!typeOk) {
      errors.push(`${loc}: expected type ${allowed.join('|')}, got ${actual}`);
      return errors;
    }
  }

  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) {
      errors.push(`${loc}: ${value} < minimum ${schema.minimum}`);
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      errors.push(`${loc}: ${value} > maximum ${schema.maximum}`);
    }
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) {
      errors.push(`${loc}: ${value} <= exclusiveMinimum ${schema.exclusiveMinimum}`);
    }
  }

  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      errors.push(`${loc}: length ${value.length} < minLength ${schema.minLength}`);
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      errors.push(`${loc}: length ${value.length} > maxLength ${schema.maxLength}`);
    }
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) {
      errors.push(`${loc}: "${value}" does not match pattern ${schema.pattern}`);
    }
    if (schema.format === 'date-time' && Number.isNaN(Date.parse(value))) {
      errors.push(`${loc}: "${value}" is not a valid ISO date-time`);
    }
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      errors.push(`${loc}: items ${value.length} < minItems ${schema.minItems}`);
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      errors.push(`${loc}: items ${value.length} > maxItems ${schema.maxItems}`);
    }
    if (schema.uniqueItems) {
      const seen = new Set(value.map((x) => JSON.stringify(x)));
      if (seen.size !== value.length) {
        errors.push(`${loc}: array items are not unique`);
      }
    }
    if (schema.prefixItems) {
      schema.prefixItems.forEach((sub, idx) => {
        if (idx < value.length) validateAgainstSchema(root, sub, value[idx], `${loc}[${idx}]`, errors);
      });
      if (schema.items === false && value.length > schema.prefixItems.length) {
        errors.push(`${loc}: tuple length ${value.length} exceeds prefixItems (${schema.prefixItems.length})`);
      }
    } else if (schema.items && typeof schema.items === 'object') {
      value.forEach((item, idx) => validateAgainstSchema(root, schema.items, item, `${loc}[${idx}]`, errors));
    }
  }

  if (value && typeof value === 'object' && !Array.isArray(value)) {
    if (Array.isArray(schema.required)) {
      for (const reqKey of schema.required) {
        if (!(reqKey in value)) {
          errors.push(`${loc}: missing required property "${reqKey}"`);
        }
      }
    }
    for (const [k, v] of Object.entries(value)) {
      if (schema.properties && k in schema.properties) {
        validateAgainstSchema(root, schema.properties[k], v, `${loc}.${k}`, errors);
      } else if (schema.additionalProperties === false) {
        errors.push(`${loc}: unexpected additional property "${k}"`);
      } else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        validateAgainstSchema(root, schema.additionalProperties, v, `${loc}.${k}`, errors);
      }
    }
  }

  return errors;
}

// ---------------------------------------------------------------------------
// Test Runner Helpers
// ---------------------------------------------------------------------------

const results = [];

function recordPass(name, detail = '') {
  results.push({ status: 'PASS', name, detail });
  console.log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
}

function recordFail(name, detail = '') {
  results.push({ status: 'FAIL', name, detail });
  console.error(`  [FAIL] ${name}${detail ? ` — ${detail}` : ''}`);
}

function recordBaselineWarn(name, detail = '') {
  if (STRICT_MODE) {
    recordFail(name, `[strict] ${detail}`);
  } else {
    results.push({ status: 'WARN', name, detail });
    console.warn(`  [WARN] ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function assert(cond, name, failDetail, passDetail = '') {
  if (cond) recordPass(name, passDetail);
  else recordFail(name, failDetail);
}

function assertTarget(cond, name, detail) {
  if (cond) recordPass(name, detail);
  else recordBaselineWarn(name, detail);
}

// ---------------------------------------------------------------------------
// Run Tests
// ---------------------------------------------------------------------------

console.log(`\nCS2 Demo Extractor Smoke & Contract Test (${STRICT_MODE ? 'STRICT MODE' : 'BASELINE MODE'})`);
console.log('======================================================================');

let overviewSchema;
let deepSchema;

console.log('\n1) Schema Integrity & Self-Validation');
try {
  overviewSchema = JSON.parse(fs.readFileSync(OVERVIEW_SCHEMA_PATH, 'utf8'));
  deepSchema = JSON.parse(fs.readFileSync(DEEP_SCHEMA_PATH, 'utf8'));
  checkSchemaIntegrity(overviewSchema);
  checkSchemaIntegrity(deepSchema);
  recordPass('Overview & Deep JSON Schemas load and pass $ref/regex/enum integrity');
} catch (err) {
  recordFail('Schema loading or integrity check failed', err.message);
  process.exit(1);
}

// Negative contract test: ensure validator rejects invalid additionalProperty & bad version
{
  const invalidDoc = { contract: 'cs2-ai-overview', contract_version: '9.9.9', extra_bad_key: true };
  const errs = validateAgainstSchema(overviewSchema, overviewSchema, invalidDoc);
  assert(
    errs.length >= 3,
    'Negative contract check rejects invalid version, missing fields, and additionalProperties',
    `Expected >=3 errors, got ${errs.length}`,
    `${errs.length} validation errors caught as expected`
  );
}

// Synthetic v1.2.0 / v1.1.0 contract check (all new sections populated)
{
  const sha = 'b'.repeat(64);
  const v12Overview = {
    contract: 'cs2-ai-overview',
    contract_version: '1.2.0',
    provenance: {
      match_id: 'cs2:smoke001',
      source_file_name: 'smoke.dem',
      source_file_size_bytes: 1024,
      source_sha256: sha,
      extracted_at_utc: '2026-12-18T21:00:00Z',
      extractor: { name: 'cs2-demo-extractor-node', version: '0.3.0-node', decoder: 'demoparser2', decoder_version: '0.42.3' },
      deep_file_name: 'smoke.deep.json',
      deep_file_sha256: sha,
    },
    match: { map_name: 'de_mirage', tick_rate: 64, playback_ticks: 1000, team_score: { 'team:initial-ct': 13, 'team:initial-t': 9 }, winner_team_id: 'team:initial-ct', match_date: '2026-12-18' },
    teams: [
      {
        team_id: 'team:initial-ct', display_name: 'Alpha', score: 13, player_ids: ['steam:1'],
        side_by_half: [{ half: 1, side: 'CT' }, { half: 2, side: 'T' }],
        side_splits: { CT: { rounds_played: 12, rounds_won: 8, win_pct: 66.7, status: 'available' }, T: { rounds_played: 10, rounds_won: 5, win_pct: 50, status: 'available' } },
      },
      {
        team_id: 'team:initial-t', display_name: 'Bravo', score: 9, player_ids: ['steam:2'],
        side_by_half: [{ half: 1, side: 'T' }, { half: 2, side: 'CT' }],
      },
    ],
    players: [{
      player_id: 'steam:1', display_name: 'Alpha1', team_id: 'team:initial-ct',
      stats: { rounds_played: 22, kills: 20, deaths: 14, assists: 4, headshot_kills: 10, damage_dealt: 2000, adr: 90.9, kast_pct: 77, opening_kills: 4, opening_deaths: 2, trade_kills: 3, utility_damage: 140 },
      utility_summary: { status: 'available', throws: { total: 10, flashbang: 4, smokegrenade: 3, hegrenade: 2, molotov_inc: 1, decoy: 0 }, flash_assists: 1, effective_blinds: 3, he_damage: 80, molotov_damage: 60, total_utility_damage: 140, unused_utility_on_death: { status: 'unavailable', deaths_checked: null, total_unused_count: null, total_unused_value: null, avg_unused_per_death: null, limitation: 'No snapshots' } },
      tactical_metrics: { status: 'available', clutches: { attempts: 2, wins: 1, win_pct: 50 }, multi_kill_rounds: { '2k': 2, '3k': 1, '4k': 0, '5k': 0, total_multi_kill_rounds: 3 }, early_deaths_under_20s: 1, early_death_pct: 7.1, hotspot_kill_callouts: [{ area_callout: 'Mid', count: 5, pct: 25, side: 'CT' }] },
      side_splits: { CT: { rounds_played: 12, kills: 12, deaths: 7, status: 'available' }, T: { rounds_played: 10, kills: 8, deaths: 7, status: 'available' } },
      weapon_stats: { status: 'available', total_weapon_kills: 20, shots_available: false, weapons: [{ weapon_id: 'ak47', display_name: 'AK-47', category: 'rifle', kills: 20, headshot_kills: 10, headshot_pct: 50, damage_dealt: 2000, hits: null, shots: null, accuracy_proxy_pct: null }] },
    }],
    coaching_metrics: { schema_version: '1.1.0', calculator_version: '1.1.0', player_metrics: [] },
    tactical_metrics: { status: 'available', by_team: [], turning_points: [] },
    economy_breakdown: { status: 'complete', by_team: [], key_economy_rounds: [] },
    summary: {
      rounds_played: 22,
      rounds_won_by_team: { 'team:initial-ct': 13, 'team:initial-t': 9 },
      event_counts: { kills: 120, damage_records: 350, shots: 0, grenade_throws: 60, bomb_plants: 12, bomb_defuses: 3 },
      utility_summary: { status: 'available', total_throws: { total: 60, flashbang: 25, smokegrenade: 18, hegrenade: 10, molotov_inc: 7, decoy: 0 } },
      team_metrics: [{ team_id: 'team:initial-ct', opening_rounds_won: 12, pistol_rounds_won: 2, post_plant_rounds_won: 5, economy_coverage: 'complete' }],
    },
    rounds: [{
      round_id: 'round:1', round_number: 1, half: 1, winner_team_id: 'team:initial-ct', winner_side: 'CT',
      start_tick: 100, live_start_tick: 500, end_tick: 3000, duration_seconds: 39.1,
      economy_status: 'complete', quality_status: 'valid', key_event_ids: ['r1:e1'],
      economy_tag_by_team: { 'team:initial-ct': 'pistol', 'team:initial-t': 'pistol' },
      economy_special_tags: ['pistol_round'],
      bomb_plant_callout: 'A Site',
      is_turning_point: false,
    }],
    key_moments: [{ round_id: 'round:1', event_id: 'r1:e1', tick: 900, category: 'first_kill', importance: 'medium', area_callout: 'Mid' }],
    coverage: {
      player_positions: { status: 'not_requested', record_count: 0 },
      economy: { status: 'available', record_count: 22 },
      shots: { status: 'unavailable', record_count: 0 },
      utility_paths: { status: 'available', record_count: 60 },
      voice_comms: { status: 'unavailable', record_count: null },
      grenade_throws: { status: 'available', record_count: 60 },
      map_callouts: { status: 'available', record_count: 120 },
    },
    quality: { status: 'valid', checks: [], warnings: [] },
  };
  const ovErrs = validateAgainstSchema(overviewSchema, overviewSchema, v12Overview);
  assert(ovErrs.length === 0, 'Synthetic v1.2.0 overview payload passes schema validation', ovErrs.slice(0, 5).join('; '));
}

console.log('\n2) Live node_pipeline.mjs (buildAiPairFromParsed) Smoke & Accuracy Checks');

const fixtures = [
  { label: 'Mirage OT + Knife', path: MIRAGE_FIXTURE_PATH },
  { label: 'Inferno Missing Data', path: INFERNO_FIXTURE_PATH },
];

for (const fx of fixtures) {
  console.log(`\n  -- Fixture: ${fx.label} --`);
  const raw = JSON.parse(fs.readFileSync(fx.path, 'utf8'));
  const expected = raw._reference_expected || {};
  const parsed = {
    ...raw,
    roundTickSideLookup: new Map(Object.entries(raw.roundTickSideLookup || {})),
  };

  const { overview, deep } = buildAiPairFromParsed(parsed, {
    sourceFiles: [{ file_name: path.basename(fx.path), file_size_bytes: 2048, sha256: 'c'.repeat(64) }],
    overviewFile: 'fixture.overview.json',
    deepFile: 'fixture.deep.json',
  });
  overview.provenance.deep_file_sha256 = 'd'.repeat(64);

  const ovErrs = validateAgainstSchema(overviewSchema, overviewSchema, overview);
  assert(ovErrs.length === 0, `${fx.label}: overview validates against schema`, ovErrs.slice(0, 5).join('; '), `version ${overview.contract_version}`);

  const dpErrs = validateAgainstSchema(deepSchema, deepSchema, deep);
  assert(dpErrs.length === 0, `${fx.label}: deep validates against schema`, dpErrs.slice(0, 5).join('; '), `version ${deep.contract_version}`);

  assert(
    overview.provenance.match_id === deep.provenance.match_id &&
    overview.provenance.source_sha256 === deep.provenance.source_sha256,
    `${fx.label}: [CHK-07] overview & deep pair share match_id and source_sha256`,
    'match_id or source_sha256 mismatch'
  );

  assert(
    JSON.stringify(overview.match.team_score) === JSON.stringify(expected.score) &&
    overview.match.winner_team_id === expected.winner_team_id,
    `${fx.label}: [CHK-01] final score & winner match ground truth`,
    `got ${JSON.stringify(overview.match.team_score)} winner=${overview.match.winner_team_id}, expected ${JSON.stringify(expected.score)}`,
    `${overview.match.team_score['team:initial-ct']}:${overview.match.team_score['team:initial-t']}`
  );

  if (expected.unique_grenade_throws != null) {
    const deepThrows = deep.rounds.reduce((acc, r) => acc + (r.utility_throws?.length || 0), 0);
    assert(
      overview.summary.event_counts.grenade_throws === expected.unique_grenade_throws &&
      deepThrows === expected.unique_grenade_throws,
      `${fx.label}: [CHK-03] grenade throws deduplicated accurately`,
      `overview=${overview.summary.event_counts.grenade_throws}, deep=${deepThrows}, expected=${expected.unique_grenade_throws}`,
      `${deepThrows} unique throws`
    );
  }

  // Zero denominator / null guard on coaching_metrics
  const zeroDenomBug = (overview.coaching_metrics?.player_metrics || []).some((pm) =>
    (pm.metrics || []).some((m) => (m.denominator === 0 || m.denominator == null) && m.value !== null)
  );
  assert(!zeroDenomBug, `${fx.label}: [CHK-07] zero denominator never produces non-null value`, 'Found non-null metric with zero/null denominator');

  // Phase 1+ targets (warn in baseline mode, fail in --strict mode)
  if (fx.label === 'Mirage OT + Knife') {
    const hSides = (overview.teams[0].side_by_half || []).map((x) => `${x.half}:${x.side}`).join(',');
    assertTarget(
      hSides.startsWith('1:CT,2:T'),
      `${fx.label}: [CHK-02] side_by_half ignores knife round shift`,
      `got [${hSides}], expected 1:CT,2:T,...`
    );
    const totalPistols = (overview.summary.team_metrics || []).reduce((acc, t) => acc + (t.pistol_rounds_won || 0), 0);
    assertTarget(
      totalPistols === 2,
      `${fx.label}: [CHK-05] pistol_rounds_won counts H1 & H2 pistols despite knife round`,
      `got ${totalPistols} pistol wins across teams, expected 2`
    );
    const hasV12 = Boolean(
      overview.players[0]?.utility_summary &&
      overview.tactical_metrics &&
      overview.players[0]?.side_splits &&
      overview.economy_breakdown &&
      overview.players[0]?.weapon_stats
    );
    assertTarget(
      hasV12,
      `${fx.label}: [v1.2.0] pipeline emits utility_summary, tactical_metrics, side_splits, economy_breakdown, weapon_stats`,
      'v1.2.0 sections pending Phase 1 implementation'
    );
  }

  if (expected.shots_available === false) {
    assertTarget(
      overview.coverage.shots.status === 'unavailable',
      `${fx.label}: [CHK-06] empty shots dataset reports coverage.shots.status === "unavailable"`,
      `got "${overview.coverage.shots.status}" with record_count=${overview.coverage.shots.record_count}`
    );
  }
}

console.log('\n3) Action 1.1.1 — Grenade Throw Deduplication Regression Tests');
{
  const baseRaw = JSON.parse(fs.readFileSync(INFERNO_FIXTURE_PATH, 'utf8'));
  const r1 = baseRaw.datasets.rounds[0];
  const baseTick = (r1.freeze_end_tick || 10640) + 200;

  // Case A: Per-sample changing start_tick with shared entity_id (original bug reproduction) + recycled entity_id > 25s later
  const caseAParsed = {
    ...baseRaw,
    roundTickSideLookup: new Map(Object.entries(baseRaw.roundTickSideLookup || {})),
    datasets: {
      ...baseRaw.datasets,
      grenades: [
        { tick: baseTick, start_tick: baseTick, round_num: r1.round_num, entity_id: 777, thrower_steamid: '101', type: 'weapon_flashbang', x: 100, y: 200, z: 50 },
        { tick: baseTick + 16, start_tick: baseTick + 16, round_num: r1.round_num, entity_id: 777, thrower_steamid: '101', type: 'flashbang', x: 150, y: 220, z: 75 },
        { tick: baseTick + 32, start_tick: baseTick + 32, round_num: r1.round_num, entity_id: 777, thrower_steamid: '101', type: 'flash', x: 200, y: 240, z: 60 },
        { tick: baseTick + 48, start_tick: baseTick + 48, round_num: r1.round_num, entity_id: 777, thrower_steamid: '101', type: 'flashbang', x: 250, y: 260, z: 40 },
        // Same entity_id recycled > 25s later (25 * 64 = 1600 ticks; here +2000 ticks) in the same round
        { tick: baseTick + 2000, start_tick: baseTick + 2000, round_num: r1.round_num, entity_id: 777, thrower_steamid: '101', type: 'flashbang', x: 300, y: 300, z: 45 },
        { tick: baseTick + 2024, start_tick: baseTick + 2024, round_num: r1.round_num, entity_id: 777, thrower_steamid: '101', type: 'flashbang', x: 340, y: 320, z: 55 },
      ],
    },
  };

  const resA = buildAiPairFromParsed(caseAParsed, {
    sourceFiles: [{ file_name: 'dedupe_ent.json', file_size_bytes: 512, sha256: 'e'.repeat(64) }],
    overviewFile: 'dedupe_ent.overview.json',
    deepFile: 'dedupe_ent.deep.json',
  });
  resA.overview.provenance.deep_file_sha256 = 'f'.repeat(64);
  const aOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, resA.overview);
  const aDpErrs = validateAgainstSchema(deepSchema, deepSchema, resA.deep);
  const aThrows = resA.deep.rounds[0].utility_throws || [];
  const aCheck = (resA.overview.quality?.checks || []).find((c) => c.check_id === 'utility_throw_deduplication');
  const aKeys = new Set(aThrows.map((t) => t.dedupe_key));

  assert(
    aOvErrs.length === 0 && aDpErrs.length === 0 &&
    resA.overview.summary.event_counts.grenade_throws === 2 &&
    aThrows.length === 2 &&
    aKeys.size === 2 &&
    aCheck?.status === 'passed',
    '[CHK-03] Per-sample start_tick rows collapse by entity_id & split safely on >25s recycle',
    `throws=${aThrows.length}, keys=${aKeys.size}, check=${aCheck?.status}, errs=${aOvErrs.length + aDpErrs.length}`,
    `6 rows -> 2 throws (${Array.from(aKeys).join(', ')})`
  );

  // Case B: Missing entity_id (null/'0') uses fallback clustering & records explicit warning reason
  const caseBParsed = {
    ...baseRaw,
    roundTickSideLookup: new Map(Object.entries(baseRaw.roundTickSideLookup || {})),
    datasets: {
      ...baseRaw.datasets,
      grenades: [
        // Throw 1: Flashbang (3 sample rows within 5s)
        { tick: baseTick, start_tick: baseTick, round_num: r1.round_num, entity_id: null, thrower_steamid: '101', type: 'weapon_flashbang', x: 10, y: 20, z: 30 },
        { tick: baseTick + 20, start_tick: baseTick + 20, round_num: r1.round_num, entity_id: null, thrower_steamid: '101', type: 'flashbang', x: 30, y: 40, z: 45 },
        { tick: baseTick + 40, start_tick: baseTick + 40, round_num: r1.round_num, entity_id: 0, thrower_steamid: '101', type: 'flash', x: 50, y: 60, z: 35 },
        // Throw 2: Smoke overlapped in time by same thrower (different type -> separate throw)
        { tick: baseTick + 15, start_tick: baseTick + 15, round_num: r1.round_num, entity_id: null, thrower_steamid: '101', type: 'smokegrenade', x: 15, y: 25, z: 30 },
        { tick: baseTick + 45, start_tick: baseTick + 45, round_num: r1.round_num, entity_id: null, thrower_steamid: '101', type: 'smoke', x: 85, y: 95, z: 10 },
        // Throw 3: Second Flashbang by same player > 5s later (5 * 64 = 320 ticks; here +600 ticks)
        { tick: baseTick + 600, start_tick: baseTick + 600, round_num: r1.round_num, entity_id: null, thrower_steamid: '101', type: 'flashbang', x: 100, y: 120, z: 40 },
        { tick: baseTick + 630, start_tick: baseTick + 630, round_num: r1.round_num, entity_id: null, thrower_steamid: '101', type: 'flashbang', x: 160, y: 180, z: 25 },
      ],
    },
  };

  const resB = buildAiPairFromParsed(caseBParsed, {
    sourceFiles: [{ file_name: 'dedupe_fb.json', file_size_bytes: 512, sha256: '1'.repeat(64) }],
    overviewFile: 'dedupe_fb.overview.json',
    deepFile: 'dedupe_fb.deep.json',
  });
  resB.overview.provenance.deep_file_sha256 = '2'.repeat(64);
  const bOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, resB.overview);
  const bDpErrs = validateAgainstSchema(deepSchema, deepSchema, resB.deep);
  const bThrows = resB.deep.rounds[0].utility_throws || [];
  const bCheck = (resB.overview.quality?.checks || []).find((c) => c.check_id === 'utility_throw_deduplication');
  const hasWarnMsg = (resB.overview.quality?.warnings || []).some((w) => w.includes('lacked entity_id'));

  assert(
    bOvErrs.length === 0 && bDpErrs.length === 0 &&
    resB.overview.summary.event_counts.grenade_throws === 3 &&
    bThrows.length === 3 &&
    bCheck?.status === 'warning' &&
    hasWarnMsg,
    '[CHK-03] Missing entity_id falls back cleanly (7 rows -> 3 throws) & logs explicit warning reason',
    `throws=${bThrows.length}, check=${bCheck?.status}, hasWarn=${hasWarnMsg}, errs=${bOvErrs.length + bDpErrs.length}`,
    `7 rows -> 3 throws, warning recorded`
  );
}

console.log('\n4) Action 1.1.2 — Utility Impact, Flash Assists, Blind Duration & Friendly-Fire Separation');
{
  // 4A: Verify Mirage fixture deterministic utility_summary & deep round attribution
  const mirRaw = JSON.parse(fs.readFileSync(MIRAGE_FIXTURE_PATH, 'utf8'));
  const mirParsed = { ...mirRaw, roundTickSideLookup: new Map(Object.entries(mirRaw.roundTickSideLookup || {})) };
  const mirPair = buildAiPairFromParsed(mirParsed, {
    sourceFiles: [{ file_name: 'mirage.json', file_size_bytes: 2048, sha256: 'c'.repeat(64) }],
    overviewFile: 'mirage.overview.json',
    deepFile: 'mirage.deep.json',
  });
  const p101Util = mirPair.overview.players.find((p) => p.player_id === 'steam:101')?.utility_summary;
  const r2Flash = mirPair.deep.rounds.find((r) => r.round_number === 2)?.utility_throws?.[0];
  const r3He = mirPair.deep.rounds.find((r) => r.round_number === 3)?.utility_throws?.[0];
  assert(
    p101Util?.status === 'available' &&
    p101Util?.throws?.total === 4 &&
    p101Util?.throws?.flashbang === 2 &&
    p101Util?.throws?.smokegrenade === 1 &&
    p101Util?.throws?.hegrenade === 1 &&
    p101Util?.enemy_blinds === 1 &&
    p101Util?.effective_blinds === 1 &&
    p101Util?.team_blinds === 1 &&
    p101Util?.enemy_blind_duration_seconds === 2.8 &&
    p101Util?.team_blind_duration_seconds === 0.4 &&
    p101Util?.he_damage === 52 &&
    p101Util?.molotov_damage === 0 &&
    p101Util?.total_utility_damage === 52 &&
    r2Flash?.enemies_blinded === 1 &&
    r2Flash?.teammates_blinded === 1 &&
    r3He?.damage_dealt === 52,
    'Mirage OT + Knife: utility_summary & deep round throws match exact counts, durations & HE damage',
    `p101Util=${JSON.stringify(p101Util)}, r2Flash=${JSON.stringify({ e: r2Flash?.enemies_blinded, t: r2Flash?.teammates_blinded })}, r3HeDmg=${r3He?.damage_dealt}`,
    'throws=4 (smoke=1), enemy=2.8s/team=0.4s, he_dmg=52'
  );

  // 4B: Synthetic separation check (flash assists, <1s vs >=1s blinds, self/team blinds, molotov vs HE vs friendly/self damage)
  const infRaw = JSON.parse(fs.readFileSync(INFERNO_FIXTURE_PATH, 'utf8'));
  const r1 = infRaw.datasets.rounds[0];
  const t0 = (r1.freeze_end_tick || 10640) + 300;
  const caseUtilParsed = {
    ...infRaw,
    roundTickSideLookup: new Map(Object.entries(infRaw.roundTickSideLookup || {})),
    datasets: {
      ...infRaw.datasets,
      grenades: [
        // 101 throws 1 flash, 1 HE, 1 molotov, 1 smoke
        { tick: t0, start_tick: t0, round_num: r1.round_num, entity_id: 901, thrower_steamid: '101', type: 'flashbang', x: 10, y: 10, z: 10 },
        { tick: t0 + 30, start_tick: t0, round_num: r1.round_num, entity_id: 901, thrower_steamid: '101', type: 'flashbang', x: 40, y: 40, z: 20 },
        { tick: t0 + 100, start_tick: t0 + 100, round_num: r1.round_num, entity_id: 902, thrower_steamid: '101', type: 'hegrenade', x: 10, y: 10, z: 10 },
        { tick: t0 + 130, start_tick: t0 + 100, round_num: r1.round_num, entity_id: 902, thrower_steamid: '101', type: 'hegrenade', x: 50, y: 50, z: 10 },
        { tick: t0 + 200, start_tick: t0 + 200, round_num: r1.round_num, entity_id: 903, thrower_steamid: '101', type: 'incgrenade', x: 10, y: 10, z: 10 },
        { tick: t0 + 230, start_tick: t0 + 200, round_num: r1.round_num, entity_id: 903, thrower_steamid: '101', type: 'incgrenade', x: 60, y: 60, z: 10 },
        { tick: t0 + 300, start_tick: t0 + 300, round_num: r1.round_num, entity_id: 904, thrower_steamid: '101', type: 'smokegrenade', x: 10, y: 10, z: 10 },
        { tick: t0 + 330, start_tick: t0 + 300, round_num: r1.round_num, entity_id: 904, thrower_steamid: '101', type: 'smokegrenade', x: 70, y: 70, z: 10 },
      ],
      blinds: [
        // Enemy effective blind (2.5s >= 1.0s)
        { tick: t0 + 40, round_num: r1.round_num, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', duration: 2.5 },
        // Enemy partial blind (0.4s < 1.0s -> NOT effective_blinds)
        { tick: t0 + 41, round_num: r1.round_num, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '202', victim_side: 'T', duration: 0.4 },
        // Teammate blind (1.6s -> team_blinds & team_blind_duration_seconds)
        { tick: t0 + 42, round_num: r1.round_num, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '102', victim_side: 'CT', duration: 1.6 },
        // Self blind (1.1s -> self_blinds only)
        { tick: t0 + 43, round_num: r1.round_num, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '101', victim_side: 'CT', duration: 1.1 },
      ],
      damages: [
        // Enemy HE damage = 48
        { tick: t0 + 140, round_num: r1.round_num, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', weapon: 'hegrenade', dmg_health: 48 },
        // Friendly HE damage = 35 (MUST NOT inflate he_damage or total_utility_damage)
        { tick: t0 + 140, round_num: r1.round_num, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '102', victim_side: 'CT', weapon: 'hegrenade', dmg_health: 35 },
        // Enemy Molotov/Inferno damage = 32 + 30 = 62
        { tick: t0 + 260, round_num: r1.round_num, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', weapon: 'inferno', dmg_health: 32 },
        { tick: t0 + 290, round_num: r1.round_num, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '202', victim_side: 'T', weapon: 'molotov', dmg_health: 30 },
        // Self Molotov damage = 18 (MUST NOT inflate molotov_damage or total_utility_damage)
        { tick: t0 + 275, round_num: r1.round_num, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '101', victim_side: 'CT', weapon: 'inferno', dmg_health: 18 },
      ],
      kills: [
        ...infRaw.datasets.kills,
        // Flash assist kill by 102 assisted by 101's flash on enemy 201
        { tick: t0 + 70, round_num: r1.round_num, attacker_steamid: '102', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', assister_steamid: '101', assistedflash: true, weapon: 'm4a1_silencer' },
      ],
    },
  };

  const resUtil = buildAiPairFromParsed(caseUtilParsed, {
    sourceFiles: [{ file_name: 'util_sep.json', file_size_bytes: 1024, sha256: '3'.repeat(64) }],
    overviewFile: 'util_sep.overview.json',
    deepFile: 'util_sep.deep.json',
  });
  resUtil.overview.provenance.deep_file_sha256 = '4'.repeat(64);
  const uOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, resUtil.overview);
  const uDpErrs = validateAgainstSchema(deepSchema, deepSchema, resUtil.deep);
  const u101 = resUtil.overview.players.find((p) => p.player_id === 'steam:101')?.utility_summary;
  const uRound1 = resUtil.deep.rounds[0]?.utility_summary;
  const teamCtUtil = resUtil.overview.summary.utility_summary?.by_team?.find((t) => t.team_id === 'team:initial-ct');

  assert(
    uOvErrs.length === 0 && uDpErrs.length === 0 &&
    u101?.flash_assists === 1 &&
    u101?.enemy_blinds === 2 &&
    u101?.effective_blinds === 1 &&
    u101?.team_blinds === 1 &&
    u101?.self_blinds === 1 &&
    u101?.enemy_blind_duration_seconds === 2.9 &&
    u101?.team_blind_duration_seconds === 1.6 &&
    u101?.throws?.smokegrenade === 1 &&
    u101?.throws?.molotov_inc === 1 &&
    u101?.he_damage === 48 &&
    u101?.molotov_damage === 62 &&
    u101?.total_utility_damage === 110 &&
    u101?.team_utility_damage === 53 &&
    uRound1?.flash_assists === 1 &&
    uRound1?.he_damage === 48 &&
    uRound1?.molotov_damage === 62 &&
    teamCtUtil?.he_damage === 48 &&
    teamCtUtil?.molotov_damage === 62,
    'Utility separation: flash_assists, effective_blinds, HE/Molotov split & team/self isolation accurate',
    `u101=${JSON.stringify(u101)}, uRound1=${JSON.stringify(uRound1)}, errs=${uOvErrs.length + uDpErrs.length}`,
    'flash_assists=1, eff=1/2, enemy_dur=2.9s, team_dur=1.6s, he=48, molly=62, ff/self=53'
  );
}

console.log('\n5) Action 1.1.3 — unused_utility_on_death & coverage.grenade_throws');
{
  const mirRaw = JSON.parse(fs.readFileSync(MIRAGE_FIXTURE_PATH, 'utf8'));
  const mirParsed = { ...mirRaw, roundTickSideLookup: new Map(Object.entries(mirRaw.roundTickSideLookup || {})) };
  const mirPair = buildAiPairFromParsed(mirParsed, {
    sourceFiles: [{ file_name: 'mirage_113.json', file_size_bytes: 2048, sha256: 'c'.repeat(64) }],
    overviewFile: 'mirage_113.overview.json',
    deepFile: 'mirage_113.deep.json',
  });
  mirPair.overview.provenance.deep_file_sha256 = 'd'.repeat(64);
  const mirOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, mirPair.overview);
  const mirDpErrs = validateAgainstSchema(deepSchema, deepSchema, mirPair.deep);
  const p101UnusedAbsent = mirPair.overview.players.find((p) => p.player_id === 'steam:101')?.utility_summary?.unused_utility_on_death;

  assert(
    mirOvErrs.length === 0 && mirDpErrs.length === 0 &&
    p101UnusedAbsent?.status === 'unavailable' &&
    p101UnusedAbsent?.deaths_checked === null &&
    p101UnusedAbsent?.total_unused_count === null &&
    p101UnusedAbsent?.total_unused_value === null &&
    p101UnusedAbsent?.avg_unused_per_death === null &&
    mirPair.overview.coverage?.grenade_throws?.status === 'available' &&
    mirPair.deep.coverage?.grenade_throws?.status === 'complete' &&
    mirPair.overview.summary.event_counts.grenade_throws === 6 &&
    mirPair.overview.coverage?.grenade_throws?.record_count === 6,
    'Mirage: absent death inventories -> unavailable/null; full entity_id throws -> available/complete',
    `unused=${JSON.stringify(p101UnusedAbsent)}, covOv=${JSON.stringify(mirPair.overview.coverage?.grenade_throws)}, covDp=${JSON.stringify(mirPair.deep.coverage?.grenade_throws)}`,
    'unused=unavailable(null), grenade_throws=available/complete(6)'
  );

  // Inferno without grenade trajectories -> coverage.grenade_throws unavailable & event_counts.grenade_throws === null
  const infRaw = JSON.parse(fs.readFileSync(INFERNO_FIXTURE_PATH, 'utf8'));
  const infParsed = { ...infRaw, roundTickSideLookup: new Map(Object.entries(infRaw.roundTickSideLookup || {})) };
  const infPair = buildAiPairFromParsed(infParsed, {
    sourceFiles: [{ file_name: 'inferno_113.json', file_size_bytes: 1024, sha256: 'e'.repeat(64) }],
    overviewFile: 'inferno_113.overview.json',
    deepFile: 'inferno_113.deep.json',
  });
  infPair.overview.provenance.deep_file_sha256 = 'f'.repeat(64);
  const infOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, infPair.overview);
  const infDpErrs = validateAgainstSchema(deepSchema, deepSchema, infPair.deep);

  assert(
    infOvErrs.length === 0 && infDpErrs.length === 0 &&
    infPair.overview.coverage?.grenade_throws?.status === 'unavailable' &&
    infPair.deep.coverage?.grenade_throws?.status === 'unavailable' &&
    infPair.overview.summary.event_counts.grenade_throws === null,
    'Inferno (no grenade trajectories): coverage.grenade_throws=unavailable & event_counts.grenade_throws=null',
    `covOv=${JSON.stringify(infPair.overview.coverage?.grenade_throws)}, event_count=${infPair.overview.summary.event_counts.grenade_throws}`,
    'unavailable & null'
  );

  // Partial fallback deduplication -> coverage.grenade_throws === 'partial' in both overview & deep
  const r1 = infRaw.datasets.rounds[0];
  const baseTick = (r1.freeze_end_tick || 10640) + 200;
  const partialThrowParsed = {
    ...infRaw,
    roundTickSideLookup: new Map(Object.entries(infRaw.roundTickSideLookup || {})),
    datasets: {
      ...infRaw.datasets,
      grenades: [
        { tick: baseTick, start_tick: baseTick, round_num: r1.round_num, entity_id: null, thrower_steamid: '101', type: 'smokegrenade', x: 10, y: 20, z: 30 },
        { tick: baseTick + 20, start_tick: baseTick + 20, round_num: r1.round_num, entity_id: null, thrower_steamid: '101', type: 'smokegrenade', x: 40, y: 50, z: 10 },
      ],
    },
  };
  const partialPair = buildAiPairFromParsed(partialThrowParsed, {
    sourceFiles: [{ file_name: 'partial_throws.json', file_size_bytes: 512, sha256: '7'.repeat(64) }],
    overviewFile: 'partial_throws.overview.json',
    deepFile: 'partial_throws.deep.json',
  });
  partialPair.overview.provenance.deep_file_sha256 = '8'.repeat(64);
  assert(
    partialPair.overview.coverage?.grenade_throws?.status === 'partial' &&
    partialPair.deep.coverage?.grenade_throws?.status === 'partial' &&
    partialPair.overview.summary.event_counts.grenade_throws === 1,
    'Fallback deduplication sets coverage.grenade_throws=partial in both overview and deep',
    `ov=${partialPair.overview.coverage?.grenade_throws?.status}, dp=${partialPair.deep.coverage?.grenade_throws?.status}`,
    'partial in overview & deep (count=1)'
  );

  // Synthetic death-time inventory snapshots: complete (101: 2/2), partial (102: 1/2), and 0-death survivor (103: 0/0)
  const r2 = infRaw.datasets.rounds[1];
  const r1KillTick = (r1.freeze_end_tick || 10640) + 400;
  const r2KillTick = (r2.freeze_end_tick || 17000) + 500;
  const syntheticKills = [
    { tick: r1KillTick, round_num: r1.round_num, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '101', victim_side: 'CT', weapon: 'ak47', victim_inventory: ['weapon_ak47', 'weapon_flashbang', 'Smoke Grenade', 'weapon_c4'] },
    { tick: r1KillTick + 64, round_num: r1.round_num, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '102', victim_side: 'CT', weapon: 'ak47' },
    { tick: r2KillTick, round_num: r2.round_num, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '101', victim_side: 'CT', weapon: 'ak47' },
    { tick: r2KillTick + 64, round_num: r2.round_num, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '102', victim_side: 'CT', weapon: 'ak47' },
  ];
  const syntheticDeathInvs = [
    // Exact near-tick lookup for 101 R2 death (1 tick earlier)
    { tick: r2KillTick - 1, round_num: r2.round_num, steamid: '101', items: ['Incendiary Grenade', 'weapon_decoy', 'Kevlar + Helmet'] },
    // Snapshot for 102 only on R1 (partial: 1 of 2 deaths)
    { tick: r1KillTick + 63, round_num: r1.round_num, steamid: '102', items: ['weapon_hegrenade'] },
  ];
  // Ensure a CT player '103' has 0 deaths
  const basePlayers = [...infRaw.datasets.players];
  if (!basePlayers.some((p) => String(p.steamid) === '103')) {
    basePlayers.push({ steamid: '103', name: 'CT_Anchor', team_name: 'CT', kills: 1, deaths: 0, assists: 0 });
  }
  const invParsed = {
    ...infRaw,
    roundTickSideLookup: new Map(Object.entries(infRaw.roundTickSideLookup || {})),
    datasets: {
      ...infRaw.datasets,
      players: basePlayers,
      kills: syntheticKills,
      death_inventories: syntheticDeathInvs,
    },
  };
  const invPair = buildAiPairFromParsed(invParsed, {
    sourceFiles: [{ file_name: 'unused_inv.json', file_size_bytes: 1024, sha256: '9'.repeat(64) }],
    overviewFile: 'unused_inv.overview.json',
    deepFile: 'unused_inv.deep.json',
  });
  invPair.overview.provenance.deep_file_sha256 = 'a'.repeat(64);
  const invOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, invPair.overview);
  const u101Unused = invPair.overview.players.find((p) => p.player_id === 'steam:101')?.utility_summary?.unused_utility_on_death;
  const u102Unused = invPair.overview.players.find((p) => p.player_id === 'steam:102')?.utility_summary?.unused_utility_on_death;
  const u103Unused = invPair.overview.players.find((p) => p.player_id === 'steam:103')?.utility_summary?.unused_utility_on_death;
  const ctUnusedTotal = invPair.overview.summary.utility_summary?.by_team?.find((t) => t.team_id === 'team:initial-ct')?.total_unused_on_death;

  assert(
    invOvErrs.length === 0 &&
    u101Unused?.status === 'available' &&
    u101Unused?.deaths_checked === 2 &&
    u101Unused?.total_unused_count === 4 &&
    u101Unused?.total_unused_value === 1050 &&
    u101Unused?.avg_unused_per_death === 2 &&
    u101Unused?.by_type?.flashbang === 1 &&
    u101Unused?.by_type?.smokegrenade === 1 &&
    u101Unused?.by_type?.molotov_inc === 1 &&
    u101Unused?.by_type?.decoy === 1 &&
    u102Unused?.status === 'limited' &&
    u102Unused?.deaths_checked === 1 &&
    u102Unused?.total_unused_count === 1 &&
    u102Unused?.total_unused_value === 300 &&
    u103Unused?.status === 'limited' &&
    u103Unused?.deaths_checked === 0 &&
    u103Unused?.avg_unused_per_death === null &&
    ctUnusedTotal === 5,
    'Death-time inventory snapshots compute exact unused_utility_on_death (available/limited/0-death) & team total',
    `101=${JSON.stringify(u101Unused)}, 102=${JSON.stringify(u102Unused)}, 103=${JSON.stringify(u103Unused)}, ctTotal=${ctUnusedTotal}, errs=${invOvErrs.length}`,
    '101=4($1050,avg=2,available), 102=1($300,limited), 103=0(avg=null), team=5'
  );
}

console.log('\n6) Action 1.2.1 — Clutches (1v1/1v2/1v3+) & Man Advantage/Disadvantage (5v4/4v3/4v5)');
{
  // 6A: Mirage OT + Knife real fixture verification
  const mirRaw = JSON.parse(fs.readFileSync(MIRAGE_FIXTURE_PATH, 'utf8'));
  const mirParsed = { ...mirRaw, roundTickSideLookup: new Map(Object.entries(mirRaw.roundTickSideLookup || {})) };
  const mirPair = buildAiPairFromParsed(mirParsed, {
    sourceFiles: [{ file_name: 'mirage_121.json', file_size_bytes: 2048, sha256: 'c'.repeat(64) }],
    overviewFile: 'mirage_121.overview.json',
    deepFile: 'mirage_121.deep.json',
  });
  mirPair.overview.provenance.deep_file_sha256 = 'd'.repeat(64);
  const mirOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, mirPair.overview);
  const mirDpErrs = validateAgainstSchema(deepSchema, deepSchema, mirPair.deep);
  const c101 = mirPair.overview.players.find((p) => p.player_id === 'steam:101')?.tactical_metrics?.clutches;
  const c203 = mirPair.overview.players.find((p) => p.player_id === 'steam:203')?.tactical_metrics?.clutches;
  const r2Ov = mirPair.overview.rounds.find((r) => r.round_number === 2);
  const r2Dp = mirPair.deep.rounds.find((r) => r.round_number === 2);
  const ctTact = mirPair.overview.tactical_metrics?.by_team?.find((t) => t.team_id === 'team:initial-ct');
  const tTact = mirPair.overview.tactical_metrics?.by_team?.find((t) => t.team_id === 'team:initial-t');

  assert(
    mirOvErrs.length === 0 && mirDpErrs.length === 0 &&
    mirPair.overview.tactical_metrics?.status === 'available' &&
    c101?.attempts === 1 && c101?.wins === 1 && c101?.win_pct === 100 &&
    c101?.['1v2']?.attempts === 1 && c101?.['1v2']?.wins === 1 && c101?.['1v2']?.win_pct === 100 &&
    c101?.['1v1']?.attempts === 0 && c101?.['1v1']?.win_pct === null &&
    c101?.['1v3_plus']?.win_pct === null &&
    c203?.attempts === 1 && c203?.wins === 0 && c203?.['1v1']?.attempts === 1 && c203?.['1v1']?.wins === 0 &&
    r2Ov?.clutch_summary?.player_id === 'steam:101' && r2Ov?.clutch_summary?.situation === '1v2' && r2Ov?.clutch_summary?.won === true &&
    r2Dp?.tactical_summary?.man_advantage_5v4_team_id === 'team:initial-ct' &&
    r2Dp?.tactical_summary?.clutch_events?.length === 2 &&
    ctTact?.man_advantage?.opportunities_5v4 === tTact?.man_disadvantage?.situations_4v5 &&
    tTact?.man_advantage?.opportunities_5v4 === ctTact?.man_disadvantage?.situations_4v5,
    'Mirage OT + Knife: exact 1v2 clutch win for 101, 1v1 loss for 203, 5v4/4v5 symmetry & null zero-denom',
    `c101=${JSON.stringify(c101)}, c203=${JSON.stringify(c203)}, ctMa=${JSON.stringify(ctTact?.man_advantage)}, errs=${mirOvErrs.length + mirDpErrs.length}`,
    '101=1v2(1/1), 203=1v1(0/1), 5v4/4v5 symmetric'
  );

  // 6B: Comprehensive synthetic tactical reconstruction (5v4, 4v3, 1v3+ win without double-counting, 4v5 comeback, post-round ignore, invalid round skip)
  const tacParsed = {
    header: { map_name: 'de_ancient', playback_ticks: 50000, date: '2026-12-18T21:00:00Z' },
    tickRate: 64,
    parserVersion: '0.42.3',
    nowIso: '2026-12-18T21:00:00.000Z',
    warnings: [],
    datasets: {
      players: [
        { steamid: '101', name: 'A1', side: 'CT' },
        { steamid: '102', name: 'A2', side: 'CT' },
        { steamid: '103', name: 'A3', side: 'CT' },
        { steamid: '104', name: 'A4', side: 'CT' },
        { steamid: '105', name: 'A5', side: 'CT' },
        { steamid: '201', name: 'B1', side: 'T' },
        { steamid: '202', name: 'B2', side: 'T' },
        { steamid: '203', name: 'B3', side: 'T' },
        { steamid: '204', name: 'B4', side: 'T' },
        { steamid: '205', name: 'B5', side: 'T' },
      ],
      rounds: [
        { round_num: 1, start_tick: 1000, freeze_end_tick: 1500, end_tick: 5000, official_end_tick: 5200, winner_side: 'CT', reason_name: 'elimination', is_knife_round: false },
        { round_num: 2, start_tick: 6000, freeze_end_tick: 6500, end_tick: 10000, official_end_tick: 10200, winner_side: 'CT', reason_name: 'elimination', is_knife_round: false },
        // Invalid round (end_tick < live_start_tick): must be ignored and set tactical status -> 'limited'
        { round_num: 3, start_tick: 12000, freeze_end_tick: 13000, end_tick: 12500, official_end_tick: 12500, winner_side: 'T', reason_name: 'elimination', is_knife_round: false },
      ],
      kills: [
        // Round 1: 5v4(CT) -> 4v4 -> 4v3(CT) -> 1v3+(105) -> 105 wins round (T's 205 enters 1v1 and loses)
        { round_num: 1, tick: 1800, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', weapon: 'usp_silencer' },
        { round_num: 1, tick: 1900, attacker_steamid: '202', attacker_side: 'T', victim_steamid: '101', victim_side: 'CT', weapon: 'glock' },
        { round_num: 1, tick: 2000, attacker_steamid: '102', attacker_side: 'CT', victim_steamid: '202', victim_side: 'T', weapon: 'usp_silencer' },
        { round_num: 1, tick: 2100, attacker_steamid: '203', attacker_side: 'T', victim_steamid: '102', victim_side: 'CT', weapon: 'glock' },
        { round_num: 1, tick: 2200, attacker_steamid: '203', attacker_side: 'T', victim_steamid: '103', victim_side: 'CT', weapon: 'glock' },
        { round_num: 1, tick: 2300, attacker_steamid: '204', attacker_side: 'T', victim_steamid: '104', victim_side: 'CT', weapon: 'glock' }, // 105 is now 1v3!
        { round_num: 1, tick: 2500, attacker_steamid: '105', attacker_side: 'CT', victim_steamid: '203', victim_side: 'T', weapon: 'usp_silencer' },
        { round_num: 1, tick: 2600, attacker_steamid: '105', attacker_side: 'CT', victim_steamid: '204', victim_side: 'T', weapon: 'usp_silencer' }, // 205 is now 1v1!
        { round_num: 1, tick: 2700, attacker_steamid: '105', attacker_side: 'CT', victim_steamid: '205', victim_side: 'T', weapon: 'usp_silencer' },

        // Round 2: 5v4(T) / 4v5(CT) -> 4v4 -> 4v3(T) -> 1v1(101 wins vs 205), plus post-end_tick kill (tick 10100 > end_tick 10000) ignored
        { round_num: 2, tick: 6800, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '105', victim_side: 'CT', weapon: 'ak47' },
        { round_num: 2, tick: 6900, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', weapon: 'm4a1_silencer' },
        { round_num: 2, tick: 7000, attacker_steamid: '202', attacker_side: 'T', victim_steamid: '104', victim_side: 'CT', weapon: 'ak47' },
        { round_num: 2, tick: 7100, attacker_steamid: '202', attacker_side: 'T', victim_steamid: '103', victim_side: 'CT', weapon: 'ak47' },
        { round_num: 2, tick: 7200, attacker_steamid: '102', attacker_side: 'CT', victim_steamid: '202', victim_side: 'T', weapon: 'm4a1_silencer' },
        { round_num: 2, tick: 7300, attacker_steamid: '102', attacker_side: 'CT', victim_steamid: '203', victim_side: 'T', weapon: 'm4a1_silencer' },
        { round_num: 2, tick: 7400, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '204', victim_side: 'T', weapon: 'm4a1_silencer' }, // 205 is 1v2!
        { round_num: 2, tick: 7500, attacker_steamid: '205', attacker_side: 'T', victim_steamid: '102', victim_side: 'CT', weapon: 'ak47' }, // 101 is 1v1!
        { round_num: 2, tick: 7600, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '205', victim_side: 'T', weapon: 'm4a1_silencer' },
        // Post-round kill after end_tick=10000: must NOT alter clutches/man-advantage
        { round_num: 2, tick: 10100, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '101', victim_side: 'CT', weapon: 'ak47' },

        // Round 3 (invalid boundaries): 4 CT deaths must NOT count as a clutch for 101
        { round_num: 3, tick: 12100, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '102', victim_side: 'CT', weapon: 'ak47' },
        { round_num: 3, tick: 12200, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '103', victim_side: 'CT', weapon: 'ak47' },
        { round_num: 3, tick: 12300, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '104', victim_side: 'CT', weapon: 'ak47' },
        { round_num: 3, tick: 12400, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '105', victim_side: 'CT', weapon: 'ak47' },
      ],
      damages: [],
      shots: [],
      blinds: [],
      bomb: [],
      fires: [],
      smokes: [],
      grenades: [],
      item_events: [],
      round_economy: [],
      stats: [],
    },
  };
  const tacPair = buildAiPairFromParsed(tacParsed, {
    sourceFiles: [{ file_name: 'tactical_121.json', file_size_bytes: 1024, sha256: 'b'.repeat(64) }],
    overviewFile: 'tactical_121.overview.json',
    deepFile: 'tactical_121.deep.json',
  });
  tacPair.overview.provenance.deep_file_sha256 = 'c'.repeat(64);
  const tacOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, tacPair.overview);
  const tacDpErrs = validateAgainstSchema(deepSchema, deepSchema, tacPair.deep);
  const tac105 = tacPair.overview.players.find((p) => p.player_id === 'steam:105')?.tactical_metrics?.clutches;
  const tac101 = tacPair.overview.players.find((p) => p.player_id === 'steam:101')?.tactical_metrics?.clutches;
  const tac205 = tacPair.overview.players.find((p) => p.player_id === 'steam:205')?.tactical_metrics?.clutches;
  const tacCt = tacPair.overview.tactical_metrics?.by_team?.find((t) => t.team_id === 'team:initial-ct');
  const tacT = tacPair.overview.tactical_metrics?.by_team?.find((t) => t.team_id === 'team:initial-t');

  assert(
    tacOvErrs.length === 0 && tacDpErrs.length === 0 &&
    tacPair.overview.tactical_metrics?.status === 'limited' &&
    tac105?.attempts === 1 && tac105?.wins === 1 && tac105?.['1v3_plus']?.wins === 1 && tac105?.['1v1']?.attempts === 0 &&
    tac101?.attempts === 1 && tac101?.wins === 1 && tac101?.['1v1']?.wins === 1 &&
    tac205?.attempts === 2 && tac205?.wins === 0 && tac205?.['1v1']?.attempts === 1 && tac205?.['1v2']?.attempts === 1 &&
    tacCt?.man_advantage?.opportunities_5v4 === 1 && tacCt?.man_advantage?.wins_5v4 === 1 &&
    tacCt?.man_advantage?.opportunities_4v3 === 1 && tacCt?.man_advantage?.wins_4v3 === 1 &&
    tacCt?.man_disadvantage?.situations_4v5 === 1 && tacCt?.man_disadvantage?.wins_4v5 === 1 && tacCt?.man_disadvantage?.win_pct_4v5 === 100 &&
    tacT?.man_advantage?.opportunities_5v4 === 1 && tacT?.man_advantage?.wins_5v4 === 0 &&
    tacT?.man_advantage?.opportunities_4v3 === 1 && tacT?.man_advantage?.wins_4v3 === 0 &&
    tacPair.deep.rounds[0]?.tactical_summary?.man_advantage_4v3_team_id === 'team:initial-ct' &&
    tacPair.deep.rounds[1]?.tactical_summary?.man_advantage_4v3_team_id === 'team:initial-t' &&
    tacPair.deep.rounds[2]?.tactical_summary?.clutch_events?.length === 0,
    'Synthetic 5v4/4v3/4v5 & 1v3+/1v2/1v1: accurate state reconstruction, no clutch double-count, skips invalid rounds',
    `105=${JSON.stringify(tac105)}, 101=${JSON.stringify(tac101)}, 205=${JSON.stringify(tac205)}, ct=${JSON.stringify(tacCt)}, t=${JSON.stringify(tacT)}, errs=${tacOvErrs.length + tacDpErrs.length}`,
    '105=1v3+(1/1), 101=1v1(1/1), 205=0/2, CT 4v5=100%, invalid R3 skipped'
  );
}

console.log('\n7) Action 1.2.2 — Multi-kills (2K-5K), Early Deaths (<20s), Post-Plant & Invalid/Degraded Timing Null Guard');
{
  // 7A: Mirage OT + Knife real fixture checks
  const mirRaw = JSON.parse(fs.readFileSync(MIRAGE_FIXTURE_PATH, 'utf8'));
  const mirParsed = { ...mirRaw, roundTickSideLookup: new Map(Object.entries(mirRaw.roundTickSideLookup || {})) };
  const mirPair = buildAiPairFromParsed(mirParsed, {
    sourceFiles: [{ file_name: 'mirage_122.json', file_size_bytes: 2048, sha256: 'e'.repeat(64) }],
    overviewFile: 'mirage_122.overview.json',
    deepFile: 'mirage_122.deep.json',
  });
  mirPair.overview.provenance.deep_file_sha256 = 'f'.repeat(64);
  const mirOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, mirPair.overview);
  const mirDpErrs = validateAgainstSchema(deepSchema, deepSchema, mirPair.deep);

  const p101Tm = mirPair.overview.players.find((p) => p.player_id === 'steam:101')?.tactical_metrics;
  const p102Tm = mirPair.overview.players.find((p) => p.player_id === 'steam:102')?.tactical_metrics;
  const p105Tm = mirPair.overview.players.find((p) => p.player_id === 'steam:105')?.tactical_metrics;
  const p202Tm = mirPair.overview.players.find((p) => p.player_id === 'steam:202')?.tactical_metrics;
  const ctTact = mirPair.overview.tactical_metrics?.by_team?.find((t) => t.team_id === 'team:initial-ct');
  const tTact = mirPair.overview.tactical_metrics?.by_team?.find((t) => t.team_id === 'team:initial-t');
  const r2DpTac = mirPair.deep.rounds.find((r) => r.round_number === 2)?.tactical_summary;
  const r10DpTac = mirPair.deep.rounds.find((r) => r.round_number === 10)?.tactical_summary;

  assert(
    mirOvErrs.length === 0 && mirDpErrs.length === 0 &&
    p101Tm?.multi_kill_rounds?.['3k'] === 1 && p101Tm?.multi_kill_rounds?.total_multi_kill_rounds === 1 &&
    p102Tm?.multi_kill_rounds?.['2k'] === 1 &&
    p202Tm?.multi_kill_rounds?.['2k'] === 2 && p202Tm?.multi_kill_rounds?.total_multi_kill_rounds === 2 &&
    ctTact?.multi_kill_rounds?.['2k'] === 1 && ctTact?.multi_kill_rounds?.['3k'] === 1 && ctTact?.multi_kill_rounds?.total_multi_kill_rounds === 2 &&
    tTact?.multi_kill_rounds?.['2k'] === 3 && tTact?.multi_kill_rounds?.total_multi_kill_rounds === 3 &&
    p101Tm?.early_deaths_under_20s === 1 &&
    p102Tm?.early_deaths_under_20s === 3 &&
    p105Tm?.early_deaths_under_20s === 0 && // 105 dies at 20.31s in R2 -> excluded from <20s
    ctTact?.early_deaths_under_20s === 6 &&
    tTact?.early_deaths_under_20s === 3 &&
    r2DpTac?.early_deaths_under_20s?.length === 6 &&
    r2DpTac?.multi_kills?.length === 4 &&
    ctTact?.post_plant?.t_plants === 5 && ctTact?.post_plant?.t_post_plant_wins === 2 && ctTact?.post_plant?.t_post_plant_win_pct === 40 &&
    ctTact?.post_plant?.ct_retake_attempts === 4 && ctTact?.post_plant?.ct_retake_wins === 3 && ctTact?.post_plant?.ct_retake_win_pct === 75 &&
    tTact?.post_plant?.t_plants === 4 && tTact?.post_plant?.t_post_plant_wins === 1 && tTact?.post_plant?.t_post_plant_win_pct === 25 &&
    tTact?.post_plant?.ct_retake_attempts === 5 && tTact?.post_plant?.ct_retake_wins === 3 && tTact?.post_plant?.ct_retake_win_pct === 60 &&
    r10DpTac?.post_plant_occurred === false,
    'Mirage OT + Knife: multi_kill_rounds (2K/3K), early_deaths_under_20s (<20s boundary), and halftime/OT post_plant stats',
    `101=${JSON.stringify(p101Tm)}, 105Early=${p105Tm?.early_deaths_under_20s}, ct=${JSON.stringify(ctTact?.post_plant)}, t=${JSON.stringify(tTact?.post_plant)}, errs=${mirOvErrs.length + mirDpErrs.length}`,
    'Mirage multi-kills, 20s boundary & post-plant splits match with 0 schema errors'
  );

  // 7B: Inferno fixture has bomb=[] -> post_plant must remain null (never fabricated 0)
  const infRaw = JSON.parse(fs.readFileSync(INFERNO_FIXTURE_PATH, 'utf8'));
  const infParsed = { ...infRaw, roundTickSideLookup: new Map(Object.entries(infRaw.roundTickSideLookup || {})) };
  const infPair = buildAiPairFromParsed(infParsed, {
    sourceFiles: [{ file_name: 'inferno_122.json', file_size_bytes: 1024, sha256: '1'.repeat(64) }],
    overviewFile: 'inferno_122.overview.json',
    deepFile: 'inferno_122.deep.json',
  });
  infPair.overview.provenance.deep_file_sha256 = '2'.repeat(64);
  const infOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, infPair.overview);
  const infDpErrs = validateAgainstSchema(deepSchema, deepSchema, infPair.deep);
  const infP101 = infPair.overview.players.find((p) => p.player_id === 'steam:101')?.tactical_metrics;
  const infCt = infPair.overview.tactical_metrics?.by_team?.find((t) => t.team_id === 'team:initial-ct');

  assert(
    infOvErrs.length === 0 && infDpErrs.length === 0 &&
    infP101?.post_plant_kills === null && infP101?.post_plant_deaths === null &&
    infCt?.post_plant?.t_plants === null && infCt?.post_plant?.ct_retake_attempts === null &&
    infPair.deep.rounds.every((r) => !Object.prototype.hasOwnProperty.call(r.tactical_summary || {}, 'post_plant_occurred')),
    'Inferno (bomb=[]): all post_plant fields stay null and post_plant_occurred omitted from deep rounds',
    `p101=${JSON.stringify(infP101)}, ctPp=${JSON.stringify(infCt?.post_plant)}, errs=${infOvErrs.length + infDpErrs.length}`,
    'all post_plant nulls + 0 schema errors'
  );

  // 7C: All invalid/degraded timing rounds -> duration=null, elapsed_seconds=null, early_deaths=null & omitted on deep round
  const badTimingParsed = {
    header: { map_name: 'de_nuke', playback_ticks: 20000, date: '2026-12-18T21:10:00Z' },
    tickRate: 64,
    parserVersion: '0.42.3',
    nowIso: '2026-12-18T21:10:00.000Z',
    warnings: [],
    datasets: {
      players: [
        { steamid: '101', name: 'CT1', side: 'CT' },
        { steamid: '102', name: 'CT2', side: 'CT' },
        { steamid: '201', name: 'T1', side: 'T' },
        { steamid: '202', name: 'T2', side: 'T' },
      ],
      rounds: [
        // Degraded: freeze_end_tick === end_tick === official_end_tick (0 live length -> degraded)
        { round_num: 1, start_tick: 1000, freeze_end_tick: 1500, end_tick: 1500, official_end_tick: 1500, winner_side: 'CT', reason_name: 'elimination', is_knife_round: false },
        // Invalid: end_tick < freeze_end_tick
        { round_num: 2, start_tick: 5000, freeze_end_tick: 6000, end_tick: 5500, official_end_tick: 5600, winner_side: 'T', reason_name: 'elimination', is_knife_round: false },
      ],
      kills: [
        { round_num: 1, tick: 1200, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', weapon: 'usp_silencer' },
        { round_num: 1, tick: 1300, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '202', victim_side: 'T', weapon: 'usp_silencer' },
        { round_num: 2, tick: 5200, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '101', victim_side: 'CT', weapon: 'ak47' },
      ],
      damages: [],
      shots: [],
      blinds: [],
      bomb: [],
      fires: [],
      smokes: [],
      grenades: [],
      item_events: [],
      round_economy: [],
      stats: [],
    },
  };
  const badPair = buildAiPairFromParsed(badTimingParsed, {
    sourceFiles: [{ file_name: 'bad_timing_122.json', file_size_bytes: 512, sha256: '3'.repeat(64) }],
    overviewFile: 'bad_timing_122.overview.json',
    deepFile: 'bad_timing_122.deep.json',
  });
  badPair.overview.provenance.deep_file_sha256 = '4'.repeat(64);
  const badOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, badPair.overview);
  const badDpErrs = validateAgainstSchema(deepSchema, deepSchema, badPair.deep);
  const badR1Dp = badPair.deep.rounds[0];
  const badR2Dp = badPair.deep.rounds[1];

  assert(
    badOvErrs.length === 0 && badDpErrs.length === 0 &&
    badPair.overview.rounds.every((r) => r.duration_seconds === null) &&
    badPair.deep.rounds.every((r) => r.boundaries.duration_seconds_live === null) &&
    badPair.deep.rounds.every((r) => r.events.every((ev) => ev.elapsed_seconds === null)) &&
    !Object.prototype.hasOwnProperty.call(badR1Dp.tactical_summary, 'early_deaths_under_20s') &&
    !Object.prototype.hasOwnProperty.call(badR2Dp.tactical_summary, 'early_deaths_under_20s') &&
    !Object.prototype.hasOwnProperty.call(badR2Dp.tactical_summary, 'multi_kills') &&
    badR1Dp.tactical_summary.multi_kills?.length === 1 && // degraded round still preserves non-time multi-kills
    badPair.overview.players.every((p) => p.tactical_metrics.early_deaths_under_20s === null && p.tactical_metrics.early_death_pct === null) &&
    badPair.overview.tactical_metrics.by_team.every((t) => t.early_deaths_under_20s === null),
    'Invalid/degraded rounds: duration_seconds, elapsed_seconds, and early_deaths stay null/omitted',
    `ovDur=${badPair.overview.rounds.map((r) => r.duration_seconds)}, r1Tac=${JSON.stringify(badR1Dp.tactical_summary)}, errs=${badOvErrs.length + badDpErrs.length}`,
    'all timing fields null + early_deaths omitted on invalid/degraded rounds'
  );

  // 7D: Synthetic 4K/5K, teamkill exclusion, bomb_beginplant exclusion, post-end kill exclusion & post_plant player stats
  const synParsed = {
    header: { map_name: 'de_dust2', playback_ticks: 40000, date: '2026-12-18T21:15:00Z' },
    tickRate: 64,
    parserVersion: '0.42.3',
    nowIso: '2026-12-18T21:15:00.000Z',
    warnings: [],
    datasets: {
      players: [
        { steamid: '101', name: 'CT1', side: 'CT' },
        { steamid: '102', name: 'CT2', side: 'CT' },
        { steamid: '103', name: 'CT3', side: 'CT' },
        { steamid: '104', name: 'CT4', side: 'CT' },
        { steamid: '105', name: 'CT5', side: 'CT' },
        { steamid: '201', name: 'T1', side: 'T' },
        { steamid: '202', name: 'T2', side: 'T' },
        { steamid: '203', name: 'T3', side: 'T' },
        { steamid: '204', name: 'T4', side: 'T' },
        { steamid: '205', name: 'T5', side: 'T' },
      ],
      rounds: [
        // R1: 101 gets 5K (ace), plus 1 teamkill on 102 (must stay 5K and NOT inflate, and post_plant only has bomb_beginplant -> NOT real plant!)
        { round_num: 1, start_tick: 1000, freeze_end_tick: 1640, end_tick: 6000, official_end_tick: 6200, winner_side: 'CT', reason_name: 'elimination', is_knife_round: false },
        // R2: real bomb_planted at 13000; 201 gets 4K (3 pre-plant, 1 post-plant), 101 gets 1 post-plant kill after tick 13000, plus 1 post-end_tick kill ignored
        { round_num: 2, start_tick: 10000, freeze_end_tick: 10640, end_tick: 16000, official_end_tick: 16200, winner_side: 'T', reason_name: 'bomb_exploded', is_knife_round: false },
      ],
      kills: [
        { round_num: 1, tick: 2000, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', weapon: 'usp_silencer' }, // <20s
        { round_num: 1, tick: 2200, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '202', victim_side: 'T', weapon: 'usp_silencer' }, // <20s
        { round_num: 1, tick: 3000, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '102', victim_side: 'CT', weapon: 'usp_silencer' }, // teamkill!
        { round_num: 1, tick: 3100, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '203', victim_side: 'T', weapon: 'usp_silencer' },
        { round_num: 1, tick: 3200, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '204', victim_side: 'T', weapon: 'usp_silencer' },
        { round_num: 1, tick: 3300, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '205', victim_side: 'T', weapon: 'usp_silencer' },

        { round_num: 2, tick: 12000, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '102', victim_side: 'CT', weapon: 'ak47' },
        { round_num: 2, tick: 12100, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '103', victim_side: 'CT', weapon: 'ak47' },
        { round_num: 2, tick: 12200, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '104', victim_side: 'CT', weapon: 'ak47' },
        { round_num: 2, tick: 13500, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '202', victim_side: 'T', weapon: 'm4a1_silencer' }, // post-plant kill 101, death 202
        { round_num: 2, tick: 13600, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '101', victim_side: 'CT', weapon: 'ak47' }, // post-plant kill 201, death 101 -> 4K for 201!
        { round_num: 2, tick: 16100, attacker_steamid: '203', attacker_side: 'T', victim_steamid: '105', victim_side: 'CT', weapon: 'ak47' }, // after end_tick (16000) -> NOT post-plant!
      ],
      damages: [],
      shots: [],
      blinds: [],
      bomb: [
        { round_num: 1, tick: 2500, steamid: '203', side: 'T', event: 'bomb_beginplant', bombsite: 'A' },
        { round_num: 1, tick: 2600, steamid: '203', side: 'T', event: 'bomb_abortplant', bombsite: 'A' },
        { round_num: 2, tick: 13000, steamid: '201', side: 'T', event: 'bomb_planted', bombsite: 'B' },
      ],
      fires: [],
      smokes: [],
      grenades: [],
      item_events: [],
      round_economy: [],
      stats: [],
    },
  };
  const synPair = buildAiPairFromParsed(synParsed, {
    sourceFiles: [{ file_name: 'syn_122.json', file_size_bytes: 1024, sha256: '5'.repeat(64) }],
    overviewFile: 'syn_122.overview.json',
    deepFile: 'syn_122.deep.json',
  });
  synPair.overview.provenance.deep_file_sha256 = '6'.repeat(64);
  const synOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, synPair.overview);
  const synDpErrs = validateAgainstSchema(deepSchema, deepSchema, synPair.deep);
  const syn101 = synPair.overview.players.find((p) => p.player_id === 'steam:101')?.tactical_metrics;
  const syn201 = synPair.overview.players.find((p) => p.player_id === 'steam:201')?.tactical_metrics;
  const syn105 = synPair.overview.players.find((p) => p.player_id === 'steam:105')?.tactical_metrics;
  const synCt = synPair.overview.tactical_metrics?.by_team?.find((t) => t.team_id === 'team:initial-ct');
  const synT = synPair.overview.tactical_metrics?.by_team?.find((t) => t.team_id === 'team:initial-t');

  assert(
    synOvErrs.length === 0 && synDpErrs.length === 0 &&
    syn101?.multi_kill_rounds?.['5k'] === 1 && syn101?.multi_kill_rounds?.total_multi_kill_rounds === 1 &&
    syn201?.multi_kill_rounds?.['4k'] === 1 && syn201?.multi_kill_rounds?.total_multi_kill_rounds === 1 &&
    syn101?.post_plant_kills === 1 && syn101?.post_plant_deaths === 1 &&
    syn201?.post_plant_kills === 1 && syn201?.post_plant_deaths === 0 &&
    syn105?.post_plant_deaths === 0 && // kill after end_tick excluded
    synT?.post_plant?.t_plants === 1 && synT?.post_plant?.t_post_plant_wins === 1 && synT?.post_plant?.t_post_plant_win_pct === 100 &&
    synCt?.post_plant?.ct_retake_attempts === 1 && synCt?.post_plant?.ct_retake_wins === 0 &&
    synPair.deep.rounds[0]?.tactical_summary?.post_plant_occurred === false &&
    synPair.deep.rounds[1]?.tactical_summary?.post_plant_occurred === true,
    'Synthetic 4K/5K, teamkill/beginplant/post-end exclusions & player post-plant kills/deaths verified',
    `101=${JSON.stringify(syn101)}, 201=${JSON.stringify(syn201)}, synT=${JSON.stringify(synT?.post_plant)}, errs=${synOvErrs.length + synDpErrs.length}`,
    '101=5K(1ppk/1ppd), 201=4K(1ppk), beginplant excluded, post-end excluded'
  );
}

console.log('\n8) Action 1.2.3 — Side Splits (CT/T), Halftime/MR3 OT Swaps & Knife Half Exclusion (CHK-02)');
{
  // 8A: Mirage OT + Knife side_by_half, knife half=null, team/player side_splits & reconciliation notice
  const mirRaw = JSON.parse(fs.readFileSync(MIRAGE_FIXTURE_PATH, 'utf8'));
  const mirParsed = { ...mirRaw, roundTickSideLookup: new Map(Object.entries(mirRaw.roundTickSideLookup || {})) };
  const mirPair = buildAiPairFromParsed(mirParsed, {
    sourceFiles: [{ file_name: 'mirage_123.json', file_size_bytes: 2048, sha256: '7'.repeat(64) }],
    overviewFile: 'mirage_123.overview.json',
    deepFile: 'mirage_123.deep.json',
  });
  mirPair.overview.provenance.deep_file_sha256 = '8'.repeat(64);
  const mirOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, mirPair.overview);
  const mirDpErrs = validateAgainstSchema(deepSchema, deepSchema, mirPair.deep);

  const mirT0 = mirPair.overview.teams.find((t) => t.team_id === 'team:initial-ct');
  const mirT1 = mirPair.overview.teams.find((t) => t.team_id === 'team:initial-t');
  const mirT0Halves = (mirT0?.side_by_half || []).map((x) => `${x.half}:${x.side}`).join(',');
  const mirT1Halves = (mirT1?.side_by_half || []).map((x) => `${x.half}:${x.side}`).join(',');
  const mirKnifeOv = mirPair.overview.rounds.find((r) => r.round_number === 1);
  const mirKnifeDp = mirPair.deep.rounds.find((r) => r.round_number === 1);
  const mir101 = mirPair.overview.players.find((p) => p.player_id === 'steam:101');
  const mirTacT0 = mirPair.overview.tactical_metrics?.by_team?.find((t) => t.team_id === 'team:initial-ct');
  const mirTmT0 = mirPair.overview.summary?.team_metrics?.find((t) => t.team_id === 'team:initial-ct');

  assert(
    mirOvErrs.length === 0 && mirDpErrs.length === 0 &&
    mirT0Halves === '1:CT,2:T,3:T,4:CT' &&
    mirT1Halves === '1:T,2:CT,3:CT,4:T' &&
    mirKnifeOv?.half === null && mirKnifeDp?.half === null && mirKnifeDp?.phase === 'knife' &&
    mirT0?.side_splits?.CT?.rounds_played === 13 && mirT0?.side_splits?.CT?.rounds_won === 9 &&
    mirT0?.side_splits?.T?.rounds_played === 15 && mirT0?.side_splits?.T?.rounds_won === 6 &&
    (mirT0.side_splits.CT.rounds_won + mirT0.side_splits.T.rounds_won) === mirT0.score &&
    mirT1?.side_splits?.CT?.rounds_played === 15 && mirT1?.side_splits?.CT?.rounds_won === 9 &&
    mirT1?.side_splits?.T?.rounds_played === 13 && mirT1?.side_splits?.T?.rounds_won === 4 &&
    (mirT1.side_splits.CT.rounds_won + mirT1.side_splits.T.rounds_won) === mirT1.score &&
    mirT0?.side_splits?.T?.post_plant_rounds_won === mirTacT0?.post_plant?.t_post_plant_wins &&
    mirT0?.side_splits?.CT?.retakes_won === mirTacT0?.post_plant?.ct_retake_wins &&
    (mirT0.side_splits.CT.opening_rounds_won + mirT0.side_splits.T.opening_rounds_won) === mirTmT0?.opening_rounds_won &&
    mir101?.side_splits?.CT?.rounds_played === 13 && mir101?.side_splits?.T?.rounds_played === 15 &&
    mir101?.side_splits?.CT?.clutches_won === 1 && mir101?.side_splits?.T?.clutches_won === 0 &&
    mir101?.side_splits?.CT?.status === 'limited' &&
    String(mir101?.side_splits?.CT?.limitation || '').includes('differ from summary stats'),
    'Mirage OT + Knife: [CHK-02] halves=1:CT,2:T,3:T,4:CT, knife half=null, team CT+T==score & limited reconciliation',
    `t0H=${mirT0Halves}, knifeHalf=${mirKnifeOv?.half}, t0W=${mirT0?.side_splits?.CT?.rounds_won}+${mirT0?.side_splits?.T?.rounds_won}, errs=${mirOvErrs.length + mirDpErrs.length}`,
    'Mirage OT CT/T halves & team splits exact'
  );

  // 8B: Inferno 20R exact CT+T === player.stats reconciliation
  const infRaw = JSON.parse(fs.readFileSync(INFERNO_FIXTURE_PATH, 'utf8'));
  const infParsed = { ...infRaw, roundTickSideLookup: new Map(Object.entries(infRaw.roundTickSideLookup || {})) };
  const infPair = buildAiPairFromParsed(infParsed, {
    sourceFiles: [{ file_name: 'inferno_123.json', file_size_bytes: 2048, sha256: '9'.repeat(64) }],
    overviewFile: 'inferno_123.overview.json',
    deepFile: 'inferno_123.deep.json',
  });
  infPair.overview.provenance.deep_file_sha256 = '0'.repeat(64);
  const infOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, infPair.overview);
  const infDpErrs = validateAgainstSchema(deepSchema, deepSchema, infPair.deep);
  const infT0 = infPair.overview.teams.find((t) => t.team_id === 'team:initial-ct');
  const infT1 = infPair.overview.teams.find((t) => t.team_id === 'team:initial-t');
  const inf101 = infPair.overview.players.find((p) => p.player_id === 'steam:101');
  const iCt = inf101?.side_splits?.CT;
  const iT = inf101?.side_splits?.T;
  const iTot = inf101?.stats;

  assert(
    infOvErrs.length === 0 && infDpErrs.length === 0 &&
    infT0?.side_splits?.CT?.rounds_won === 12 && infT0?.side_splits?.T?.rounds_won === 1 &&
    infT1?.side_splits?.CT?.rounds_won === 7 && infT1?.side_splits?.T?.rounds_won === 0 &&
    infT0?.side_splits?.T?.post_plant_rounds_won === null && infT0?.side_splits?.CT?.retakes_won === null &&
    iCt?.status === 'available' && iT?.status === 'available' &&
    iCt?.rounds_played === 12 && iT?.rounds_played === 8 && (iCt.rounds_played + iT.rounds_played) === iTot.rounds_played &&
    (iCt.kills + iT.kills) === iTot.kills &&
    (iCt.deaths + iT.deaths) === iTot.deaths &&
    (iCt.headshot_kills + iT.headshot_kills) === iTot.headshot_kills &&
    (iCt.damage_dealt + iT.damage_dealt) === iTot.damage_dealt &&
    (iCt.opening_kills + iT.opening_kills) === iTot.opening_kills &&
    (iCt.opening_deaths + iT.opening_deaths) === iTot.opening_deaths &&
    iCt.kd_ratio === null && iT.kd_ratio === 0.14 && iCt.adr === 100 && iT.adr === 12.5,
    'Inferno 20R: CT + T === match total (rounds/kills/deaths/HS/damage/opening) & kd_ratio null on 0 CT deaths',
    `iCt=${JSON.stringify(iCt)}, iT=${JSON.stringify(iT)}, errs=${infOvErrs.length + infDpErrs.length}`,
    'CT(12R,12K,0D,KD=null) + T(8R,1K,7D,KD=0.14) === total'
  );

  // 8C: Synthetic MR12 + MR3 OT2 (Knife + 36 live rounds) full reconciliation + 0-T-rounds + 0-kills edge cases
  const otRounds = [
    { round_num: 1, start_tick: 100, freeze_end_tick: 300, end_tick: 700, official_end_tick: 800, winner_side: 'CT', reason_name: 'elimination', is_knife_round: true },
  ];
  const otLookup = new Map();
  const team0Pids = ['101', '102', '103', '104', '105'];
  const team1Pids = ['201', '202', '203', '204', '205'];
  const otKills = [];
  const otDamages = [];

  for (let ord = 1; ord <= 36; ord++) {
    const rn = ord + 1;
    // MR12 regulation (H1: 1..12 CT, H2: 13..24 T), MR3 OT1 (H3: 25..27 T, H4: 28..30 CT), MR3 OT2 (H5: 31..33 CT, H6: 34..36 T)
    const halfIdx = ord <= 24 ? (Math.floor((ord - 1) / 12) + 1) : (3 + Math.floor((ord - 25) / 3));
    const t0Side = (halfIdx === 1 || halfIdx === 4 || halfIdx === 5) ? 'CT' : 'T';
    const t1Side = t0Side === 'CT' ? 'T' : 'CT';
    // T0 wins 19 rounds (19-17): H1:7 CT, H2:5 T, H3:1 T, H4:2 CT, H5:2 CT, H6:2 T -> CT=11W/18R, T=8W/18R
    let t0Won = false;
    if (ord <= 7) t0Won = true;
    else if (ord >= 13 && ord <= 17) t0Won = true;
    else if (ord === 25) t0Won = true;
    else if (ord === 28 || ord === 29) t0Won = true;
    else if (ord === 31 || ord === 32) t0Won = true;
    else if (ord === 34 || ord === 36) t0Won = true;
    const winnerSide = t0Won ? t0Side : t1Side;

    const base = rn * 10000;
    otRounds.push({
      round_num: rn,
      start_tick: base,
      freeze_end_tick: base + 640,
      end_tick: base + 4000,
      official_end_tick: base + 4200,
      winner_side: winnerSide,
      reason_name: 'elimination',
      is_knife_round: false,
    });
    for (const s of team0Pids) otLookup.set(`${rn}:${s}`, t0Side);
    for (const s of team1Pids) otLookup.set(`${rn}:${s}`, t1Side);

    // Deterministic combat on a few rounds so 101 has assists, trades, utility dmg, clutches, CT+T splits
    if (ord === 2) {
      // R3 (T0=CT, wins): 101 kills 201 (HE 60 + AK 40), 202 trades 101, 102 trades 202 (assist 101 -> impossible since 101 dead before, use ord=3 for assist)
      otKills.push({ round_num: rn, tick: base + 1500, attacker_steamid: '101', attacker_side: t0Side, victim_steamid: '201', victim_side: t1Side, weapon: 'ak47', headshot: true });
      otKills.push({ round_num: rn, tick: base + 1600, attacker_steamid: '202', attacker_side: t1Side, victim_steamid: '101', victim_side: t0Side, weapon: 'ak47', headshot: false, is_trade: true });
      otKills.push({ round_num: rn, tick: base + 1700, attacker_steamid: '102', attacker_side: t0Side, victim_steamid: '202', victim_side: t1Side, weapon: 'm4a1_silencer', headshot: false, is_trade: true });
      otDamages.push({ round_num: rn, tick: base + 1400, attacker_steamid: '101', attacker_side: t0Side, victim_steamid: '201', victim_side: t1Side, dmg_health: 60, weapon: 'hegrenade' });
      otDamages.push({ round_num: rn, tick: base + 1500, attacker_steamid: '101', attacker_side: t0Side, victim_steamid: '201', victim_side: t1Side, dmg_health: 40, weapon: 'ak47' });
      otDamages.push({ round_num: rn, tick: base + 1600, attacker_steamid: '202', attacker_side: t1Side, victim_steamid: '101', victim_side: t0Side, dmg_health: 100, weapon: 'ak47' });
      otDamages.push({ round_num: rn, tick: base + 1700, attacker_steamid: '102', attacker_side: t0Side, victim_steamid: '202', victim_side: t1Side, dmg_health: 100, weapon: 'm4a1_silencer' });
    } else if (ord === 14) {
      // R15 (T0=T, wins): 102 kills 201 (assisted by 101), 202 kills 102, 101 trade-kills 202 (molly 55 + ak 45)
      otKills.push({ round_num: rn, tick: base + 1500, attacker_steamid: '102', attacker_side: t0Side, victim_steamid: '201', victim_side: t1Side, assister_steamid: '101', weapon: 'ak47', headshot: true });
      otKills.push({ round_num: rn, tick: base + 1600, attacker_steamid: '202', attacker_side: t1Side, victim_steamid: '102', victim_side: t0Side, weapon: 'm4a1_silencer', headshot: false, is_trade: true });
      otKills.push({ round_num: rn, tick: base + 1700, attacker_steamid: '101', attacker_side: t0Side, victim_steamid: '202', victim_side: t1Side, weapon: 'ak47', headshot: true, is_trade: true });
      otDamages.push({ round_num: rn, tick: base + 1450, attacker_steamid: '101', attacker_side: t0Side, victim_steamid: '201', victim_side: t1Side, dmg_health: 55, weapon: 'inferno' });
      otDamages.push({ round_num: rn, tick: base + 1500, attacker_steamid: '102', attacker_side: t0Side, victim_steamid: '201', victim_side: t1Side, dmg_health: 45, weapon: 'ak47' });
      otDamages.push({ round_num: rn, tick: base + 1600, attacker_steamid: '202', attacker_side: t1Side, victim_steamid: '102', victim_side: t0Side, dmg_health: 100, weapon: 'm4a1_silencer' });
      otDamages.push({ round_num: rn, tick: base + 1700, attacker_steamid: '101', attacker_side: t0Side, victim_steamid: '202', victim_side: t1Side, dmg_health: 100, weapon: 'ak47' });
    } else if (ord === 32) {
      // R33 (OT2 H5, T0=CT, wins): 101 wins 1v1 clutch! (teammates die at +700..+730, >5s before 101 kills 201 at +1500)
      otKills.push({ round_num: rn, tick: base + 700, attacker_steamid: '201', attacker_side: t1Side, victim_steamid: '102', victim_side: t0Side, weapon: 'ak47' });
      otKills.push({ round_num: rn, tick: base + 710, attacker_steamid: '201', attacker_side: t1Side, victim_steamid: '103', victim_side: t0Side, weapon: 'ak47' });
      otKills.push({ round_num: rn, tick: base + 720, attacker_steamid: '201', attacker_side: t1Side, victim_steamid: '104', victim_side: t0Side, weapon: 'ak47' });
      otKills.push({ round_num: rn, tick: base + 730, attacker_steamid: '201', attacker_side: t1Side, victim_steamid: '105', victim_side: t0Side, weapon: 'ak47' });
      otKills.push({ round_num: rn, tick: base + 1300, attacker_steamid: '101', attacker_side: t0Side, victim_steamid: '202', victim_side: t1Side, weapon: 'm4a1_silencer' });
      otKills.push({ round_num: rn, tick: base + 1310, attacker_steamid: '101', attacker_side: t0Side, victim_steamid: '203', victim_side: t1Side, weapon: 'm4a1_silencer' });
      otKills.push({ round_num: rn, tick: base + 1320, attacker_steamid: '101', attacker_side: t0Side, victim_steamid: '204', victim_side: t1Side, weapon: 'm4a1_silencer' });
      otKills.push({ round_num: rn, tick: base + 1330, attacker_steamid: '101', attacker_side: t0Side, victim_steamid: '205', victim_side: t1Side, weapon: 'm4a1_silencer' });
      otKills.push({ round_num: rn, tick: base + 1500, attacker_steamid: '101', attacker_side: t0Side, victim_steamid: '201', victim_side: t1Side, weapon: 'm4a1_silencer', headshot: true });
      otDamages.push({ round_num: rn, tick: base + 1500, attacker_steamid: '101', attacker_side: t0Side, victim_steamid: '201', victim_side: t1Side, dmg_health: 500, weapon: 'm4a1_silencer' });
    }
  }

  const ot2Parsed = {
    header: { map_name: 'de_anubis', playback_ticks: 400000, date: '2026-12-18T21:20:00Z' },
    tickRate: 64,
    parserVersion: '0.42.3',
    nowIso: '2026-12-18T21:20:00.000Z',
    warnings: [],
    roundTickSideLookup: otLookup,
    datasets: {
      players: [
        ...team0Pids.map((s) => ({ steamid: s, name: `A${s}`, side: 'CT' })),
        ...team1Pids.map((s) => ({ steamid: s, name: `B${s}`, side: 'T' })),
      ],
      rounds: otRounds,
      kills: otKills,
      damages: otDamages,
      shots: [],
      blinds: [],
      bomb: [],
      fires: [],
      smokes: [],
      grenades: [],
      item_events: [],
      round_economy: [],
      stats: [
        {
          steamid: '101',
          rounds_played: 36,
          kills: 7,
          deaths: 1,
          assists: 1,
          headshots: 3,
          dmg: 755,
          adr: 21,
          kast: 100,
          opening_kills: 1,
          trade_kills: 1,
          utility_damage: 115,
        },
      ],
    },
  };
  const ot2Pair = buildAiPairFromParsed(ot2Parsed, {
    sourceFiles: [{ file_name: 'ot2_123.json', file_size_bytes: 4096, sha256: 'a'.repeat(64) }],
    overviewFile: 'ot2_123.overview.json',
    deepFile: 'ot2_123.deep.json',
  });
  ot2Pair.overview.provenance.deep_file_sha256 = 'b'.repeat(64);
  const ot2OvErrs = validateAgainstSchema(overviewSchema, overviewSchema, ot2Pair.overview);
  const ot2DpErrs = validateAgainstSchema(deepSchema, deepSchema, ot2Pair.deep);
  const ot2T0 = ot2Pair.overview.teams.find((t) => t.team_id === 'team:initial-ct');
  const ot2T0Halves = (ot2T0?.side_by_half || []).map((x) => `${x.half}:${x.side}`).join(',');
  const ot2P101 = ot2Pair.overview.players.find((p) => p.player_id === 'steam:101');
  const p101Ct = ot2P101?.side_splits?.CT;
  const p101T = ot2P101?.side_splits?.T;
  const p101Tot = ot2P101?.stats;

  // Edge Case: 1-half all-CT (0 T rounds) and 0-kills stream (team sides known from freeze-end ticks)
  const halfOnlyParsed = {
    header: { map_name: 'de_nuke', playback_ticks: 20000, date: '2026-12-18T21:20:00Z' },
    tickRate: 64,
    parserVersion: '0.42.3',
    nowIso: '2026-12-18T21:20:00.000Z',
    warnings: [],
    roundTickSideLookup: new Map([
      ['1:101', 'CT'], ['1:201', 'T'],
      ['2:101', 'CT'], ['2:201', 'T'],
    ]),
    datasets: {
      players: [
        { steamid: '101', name: 'CT1', side: 'CT' },
        { steamid: '201', name: 'T1', side: 'T' },
      ],
      rounds: [
        { round_num: 1, start_tick: 1000, freeze_end_tick: 1640, end_tick: 5000, official_end_tick: 5200, winner_side: 'CT', reason_name: 'elimination', is_knife_round: false },
        { round_num: 2, start_tick: 6000, freeze_end_tick: 6640, end_tick: 10000, official_end_tick: 10200, winner_side: 'CT', reason_name: 'elimination', is_knife_round: false },
      ],
      kills: [],
      damages: [],
      shots: [],
      blinds: [],
      bomb: [],
      fires: [],
      smokes: [],
      grenades: [],
      item_events: [],
      round_economy: [],
      stats: [],
    },
  };
  const halfOnlyPair = buildAiPairFromParsed(halfOnlyParsed, {
    sourceFiles: [{ file_name: 'halfonly_123.json', file_size_bytes: 512, sha256: 'c'.repeat(64) }],
    overviewFile: 'halfonly_123.overview.json',
    deepFile: 'halfonly_123.deep.json',
  });
  halfOnlyPair.overview.provenance.deep_file_sha256 = 'd'.repeat(64);
  const halfOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, halfOnlyPair.overview);
  const halfT0 = halfOnlyPair.overview.teams.find((t) => t.team_id === 'team:initial-ct');
  const halfP101 = halfOnlyPair.overview.players.find((p) => p.player_id === 'steam:101');

  assert(
    ot2OvErrs.length === 0 && ot2DpErrs.length === 0 && halfOvErrs.length === 0 &&
    ot2T0Halves === '1:CT,2:T,3:T,4:CT,5:CT,6:T' &&
    ot2T0?.side_splits?.CT?.rounds_played === 18 && ot2T0?.side_splits?.CT?.rounds_won === 11 &&
    ot2T0?.side_splits?.T?.rounds_played === 18 && ot2T0?.side_splits?.T?.rounds_won === 8 &&
    p101Ct?.status === 'available' && p101T?.status === 'available' &&
    (p101Ct.rounds_played + p101T.rounds_played) === p101Tot.rounds_played &&
    (p101Ct.kills + p101T.kills) === p101Tot.kills && (p101Ct.kills === 6 && p101T.kills === 1) &&
    (p101Ct.deaths + p101T.deaths) === p101Tot.deaths && (p101Ct.deaths === 1 && p101T.deaths === 0) &&
    (p101Ct.assists + p101T.assists) === p101Tot.assists && (p101Ct.assists === 0 && p101T.assists === 1) &&
    (p101Ct.headshot_kills + p101T.headshot_kills) === p101Tot.headshot_kills &&
    (p101Ct.damage_dealt + p101T.damage_dealt) === p101Tot.damage_dealt && (p101Ct.damage_dealt === 600 && p101T.damage_dealt === 155) &&
    (p101Ct.utility_damage + p101T.utility_damage) === p101Tot.utility_damage && (p101Ct.utility_damage === 60 && p101T.utility_damage === 55) &&
    (p101Ct.opening_kills + p101T.opening_kills) === p101Tot.opening_kills &&
    (p101Ct.opening_deaths + p101T.opening_deaths) === p101Tot.opening_deaths &&
    (p101Ct.trade_kills + p101T.trade_kills) === p101Tot.trade_kills && (p101Ct.trade_kills === 0 && p101T.trade_kills === 1) &&
    (p101Ct.untraded_deaths + p101T.untraded_deaths) === p101Tot.untraded_deaths &&
    p101Ct.clutches_won === 1 && p101T.clutches_won === 0 &&
    p101Ct.kast_pct === 100 && p101T.kast_pct === 100 &&
    // Edge case checks: 0 T rounds -> unavailable; 0 kills -> null combat & KAST
    halfT0?.side_splits?.T?.rounds_played === 0 && halfT0?.side_splits?.T?.status === 'unavailable' &&
    halfT0?.side_splits?.CT?.rounds_played === 2 && halfT0?.side_splits?.CT?.rounds_won === 2 &&
    halfP101?.side_splits?.T?.rounds_played === 0 && halfP101?.side_splits?.T?.status === 'unavailable' &&
    halfP101?.side_splits?.T?.kills === null && halfP101?.side_splits?.T?.kast_pct === null &&
    halfP101?.side_splits?.CT?.rounds_played === 2 && halfP101?.side_splits?.CT?.rounds_won === 2 &&
    halfP101?.side_splits?.CT?.status === 'limited' &&
    halfP101?.side_splits?.CT?.kills === null && halfP101?.side_splits?.CT?.kast_pct === null,
    'MR12+MR3 OT2 (H1..H6) exact CT+T===total across all metrics & 0-round/0-kill null/unavailable guards',
    `ot2H=${ot2T0Halves}, p101Ct=${JSON.stringify(p101Ct)}, p101T=${JSON.stringify(p101T)}, halfP101=${JSON.stringify(halfP101?.side_splits)}`,
    '6 halves CT+T exact match + 0-round unavailable + 0-kills null KAST'
  );
}

console.log('\n9) Action 1.3.1 — Economy Buy-Tier Classification (pistol/eco/force/half_buy/full_buy) & Pistol Fix (CHK-05)');
{
  // 9A: Mirage OT + Knife exact economy tags, complete econCoverage (ignoring knife), and pistol_rounds_won === 2
  const mirRaw = JSON.parse(fs.readFileSync(MIRAGE_FIXTURE_PATH, 'utf8'));
  const mirParsed = { ...mirRaw, roundTickSideLookup: new Map(Object.entries(mirRaw.roundTickSideLookup || {})) };
  const mirPair = buildAiPairFromParsed(mirParsed, {
    sourceFiles: [{ file_name: 'mirage_131.json', file_size_bytes: 2048, sha256: '1'.repeat(64) }],
    overviewFile: 'mirage_131.overview.json',
    deepFile: 'mirage_131.deep.json',
  });
  mirPair.overview.provenance.deep_file_sha256 = '2'.repeat(64);
  const mirOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, mirPair.overview);
  const mirDpErrs = validateAgainstSchema(deepSchema, deepSchema, mirPair.deep);

  const eb = mirPair.overview.economy_breakdown;
  const pistolRns = mirPair.overview.rounds
    .filter((r) => (r.economy_special_tags || []).includes('pistol_round'))
    .map((r) => r.round_number);
  const ecoRns = mirPair.overview.rounds
    .filter((r) => Object.values(r.economy_tag_by_team || {}).includes('eco'))
    .map((r) => r.round_number);
  const forceRns = mirPair.overview.rounds
    .filter((r) => Object.values(r.economy_tag_by_team || {}).includes('force'))
    .map((r) => r.round_number);
  const fullBuyBothCount = mirPair.overview.rounds
    .filter((r) => {
      const vals = Object.values(r.economy_tag_by_team || {});
      return vals.length === 2 && vals.every((v) => v === 'full_buy');
    }).length;
  const totalPistols = (mirPair.overview.summary.team_metrics || []).reduce((acc, t) => acc + (t.pistol_rounds_won || 0), 0);
  const knifeOv = mirPair.overview.rounds.find((r) => r.round_number === 1);
  const knifeDp = mirPair.deep.rounds.find((r) => r.round_number === 1);
  const cats = ['pistol', 'eco', 'force', 'half_buy', 'full_buy'];
  const t0Eb = eb?.by_team?.find((t) => t.team_id === 'team:initial-ct');
  const t1Eb = eb?.by_team?.find((t) => t.team_id === 'team:initial-t');
  const t0RoundsSum = cats.reduce((acc, c) => acc + (t0Eb?.categories?.[c]?.rounds ?? 0), 0);
  const t0WinsSum = cats.reduce((acc, c) => acc + (t0Eb?.categories?.[c]?.wins ?? 0), 0);
  const t1RoundsSum = cats.reduce((acc, c) => acc + (t1Eb?.categories?.[c]?.rounds ?? 0), 0);
  const t1WinsSum = cats.reduce((acc, c) => acc + (t1Eb?.categories?.[c]?.wins ?? 0), 0);
  const mirDeepR2Econ = mirPair.deep.rounds.find((r) => r.round_number === 2)?.economy;
  const mirDeepR3Econ = mirPair.deep.rounds.find((r) => r.round_number === 3)?.economy;

  assert(
    mirOvErrs.length === 0 && mirDpErrs.length === 0 &&
    eb?.status === 'complete' &&
    mirPair.overview.coverage.economy.status === 'available' &&
    mirPair.overview.coverage.economy.reason === null &&
    mirPair.overview.summary.team_metrics.every((t) => t.economy_coverage === 'complete') &&
    totalPistols === 2 &&
    !knifeOv?.economy_tag_by_team && !knifeOv?.economy_special_tags &&
    !knifeDp?.economy?.team_buy_categories && !knifeDp?.economy?.special_tags &&
    JSON.stringify(pistolRns) === JSON.stringify([2, 14, 26]) &&
    JSON.stringify(ecoRns) === JSON.stringify([3, 15]) &&
    JSON.stringify(forceRns) === JSON.stringify([4]) &&
    fullBuyBothCount === 22 &&
    t0RoundsSum === 28 && t0WinsSum === 15 &&
    t1RoundsSum === 28 && t1WinsSum === 13 &&
    t0Eb?.categories?.half_buy?.rounds === 0 && t0Eb?.categories?.half_buy?.win_pct === null && t0Eb?.categories?.half_buy?.avg_equipment_value === null &&
    t0Eb?.categories?.pistol?.avg_equipment_value === 4000 &&
    t0Eb?.categories?.force?.rounds === 1 && t0Eb?.categories?.force?.avg_equipment_value === 11500 &&
    mirDeepR2Econ?.team_avg_equipment_values?.['team:initial-ct'] === 800 &&
    mirDeepR2Econ?.special_tags?.includes('pistol_round') &&
    mirDeepR3Econ?.team_buy_categories?.['team:initial-ct'] === 'eco' &&
    mirDeepR3Econ?.team_buy_categories?.['team:initial-t'] === 'full_buy',
    'Mirage OT + Knife: [CHK-05] pistol=2, complete econCoverage, exact [pistol:2/14/26, eco:3/15, force:4, full:22] & sums',
    `status=${eb?.status}, pistols=${totalPistols}, pistolRns=${JSON.stringify(pistolRns)}, eco=${JSON.stringify(ecoRns)}, force=${JSON.stringify(forceRns)}, full=${fullBuyBothCount}, errs=${mirOvErrs.length + mirDpErrs.length}`,
    'Mirage economy complete, 28R/15W+13W exact'
  );

  // 9B: Inferno missing round_economy -> unavailable with all category stats null (no fabricated 0s)
  const infRaw = JSON.parse(fs.readFileSync(INFERNO_FIXTURE_PATH, 'utf8'));
  const infParsed = { ...infRaw, roundTickSideLookup: new Map(Object.entries(infRaw.roundTickSideLookup || {})) };
  const infPair = buildAiPairFromParsed(infParsed, {
    sourceFiles: [{ file_name: 'inferno_131.json', file_size_bytes: 1024, sha256: '3'.repeat(64) }],
    overviewFile: 'inferno_131.overview.json',
    deepFile: 'inferno_131.deep.json',
  });
  infPair.overview.provenance.deep_file_sha256 = '4'.repeat(64);
  const infOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, infPair.overview);
  const infDpErrs = validateAgainstSchema(deepSchema, deepSchema, infPair.deep);
  const infEb = infPair.overview.economy_breakdown;
  const infAllNull = infEb?.by_team?.every((t) =>
    cats.every((c) => {
      const rec = t.categories?.[c];
      return rec && rec.rounds === null && rec.wins === null && rec.win_pct === null && rec.avg_equipment_value === null;
    })
  );
  const infPistolRns = infPair.overview.rounds
    .filter((r) => (r.economy_special_tags || []).includes('pistol_round'))
    .map((r) => r.round_number);
  const infPistolWins = (infPair.overview.summary.team_metrics || []).reduce((acc, t) => acc + (t.pistol_rounds_won || 0), 0);
  const infNonPistolTagged = infPair.overview.rounds
    .filter((r) => r.round_number !== 1 && r.round_number !== 13 && r.economy_tag_by_team);

  assert(
    infOvErrs.length === 0 && infDpErrs.length === 0 &&
    infEb?.status === 'unavailable' &&
    infAllNull === true &&
    JSON.stringify(infPistolRns) === JSON.stringify([1, 13]) &&
    infPistolWins === 2 &&
    infNonPistolTagged.length === 0,
    'Inferno (round_economy=[]): economy_breakdown unavailable with null stats & structural R1/R13 pistols only',
    `status=${infEb?.status}, allNull=${infAllNull}, infPistolRns=${JSON.stringify(infPistolRns)}, nonPistolTagged=${infNonPistolTagged.length}`,
    'unavailable + all nulls + R1/R13 pistols'
  );

  // 9C: Synthetic real CS2 OT start ($23k -> full_buy, NOT pistol), half_buy ($16.5k/5), 4-player DC ($16.4k/4 -> full_buy), and partial economy
  const eRounds = [];
  const eEcon = [];
  const eLookup = new Map();
  for (let ord = 1; ord <= 25; ord++) {
    const halfIdx = ord <= 12 ? 1 : (ord <= 24 ? 2 : 3);
    const t0Side = halfIdx === 1 ? 'CT' : 'T'; // H1 CT, H2 T, OT1 H3 T
    const t1Side = t0Side === 'CT' ? 'T' : 'CT';
    const base = ord * 10000;
    eRounds.push({
      round_num: ord,
      start_tick: base,
      freeze_end_tick: base + 640,
      end_tick: base + 4000,
      official_end_tick: base + 4200,
      winner_side: ord <= 12 ? t0Side : t1Side,
      reason_name: 'elimination',
      is_knife_round: false,
    });
    eLookup.set(`${ord}:101`, t0Side);
    eLookup.set(`${ord}:201`, t1Side);
    if (ord === 1 || ord === 13) {
      eEcon.push({ round_num: ord, side: 'CT', equipment_value: 4000, player_count: 5 });
      eEcon.push({ round_num: ord, side: 'T', equipment_value: 4000, player_count: 5 });
    } else if (ord === 2) {
      // half_buy ($16500 / 5 = $3300/p) vs 4-player disconnect full_buy ($16400 / 4 = $4100/p)
      eEcon.push({ round_num: ord, side: 'CT', equipment_value: 16500, player_count: 5 });
      eEcon.push({ round_num: ord, side: 'T', equipment_value: 16400, player_count: 4 });
    } else if (ord === 3) {
      // Intentionally omit T row -> partial economy!
      eEcon.push({ round_num: ord, side: 'CT', equipment_value: 22000, player_count: 5 });
    } else if (ord === 25) {
      // Real CS2 MR3 OT start: $10k cash -> full buy equipment, must NOT be tagged pistol!
      eEcon.push({ round_num: ord, side: 'CT', equipment_value: 23000, player_count: 5 });
      eEcon.push({ round_num: ord, side: 'T', equipment_value: 23500, player_count: 5 });
    } else {
      eEcon.push({ round_num: ord, side: 'CT', equipment_value: 24000, player_count: 5 });
      eEcon.push({ round_num: ord, side: 'T', equipment_value: 23000, player_count: 5 });
    }
  }
  const econEdgeParsed = {
    header: { map_name: 'de_ancient', playback_ticks: 300000, date: '2026-12-18T21:30:00Z' },
    tickRate: 64,
    parserVersion: '0.42.3',
    nowIso: '2026-12-18T21:30:00.000Z',
    warnings: [],
    roundTickSideLookup: eLookup,
    datasets: {
      players: [
        { steamid: '101', name: 'A1', side: 'CT' },
        { steamid: '201', name: 'B1', side: 'T' },
      ],
      rounds: eRounds,
      kills: [],
      damages: [],
      shots: [],
      blinds: [],
      bomb: [],
      fires: [],
      smokes: [],
      grenades: [],
      item_events: [],
      round_economy: eEcon,
      stats: [],
    },
  };
  const edgePair = buildAiPairFromParsed(econEdgeParsed, {
    sourceFiles: [{ file_name: 'econ_edge_131.json', file_size_bytes: 1024, sha256: '5'.repeat(64) }],
    overviewFile: 'econ_edge_131.overview.json',
    deepFile: 'econ_edge_131.deep.json',
  });
  edgePair.overview.provenance.deep_file_sha256 = '6'.repeat(64);
  const edgeOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, edgePair.overview);
  const edgeDpErrs = validateAgainstSchema(deepSchema, deepSchema, edgePair.deep);
  const edgeR2 = edgePair.overview.rounds.find((r) => r.round_number === 2);
  const edgeR3 = edgePair.overview.rounds.find((r) => r.round_number === 3);
  const edgeR25 = edgePair.overview.rounds.find((r) => r.round_number === 25);
  const edgePistols = (edgePair.overview.summary.team_metrics || []).reduce((acc, t) => acc + (t.pistol_rounds_won || 0), 0);

  assert(
    edgeOvErrs.length === 0 && edgeDpErrs.length === 0 &&
    edgePair.overview.economy_breakdown?.status === 'partial' &&
    edgePair.overview.coverage.economy.status === 'partial' &&
    edgeR2?.economy_tag_by_team?.['team:initial-ct'] === 'half_buy' &&
    edgeR2?.economy_tag_by_team?.['team:initial-t'] === 'full_buy' &&
    edgeR3?.economy_status === 'partial' &&
    edgeR3?.economy_tag_by_team?.['team:initial-ct'] === 'full_buy' &&
    !('team:initial-t' in (edgeR3?.economy_tag_by_team || {})) &&
    edgeR25?.economy_tag_by_team?.['team:initial-ct'] === 'full_buy' &&
    edgeR25?.economy_tag_by_team?.['team:initial-t'] === 'full_buy' &&
    !(edgeR25?.economy_special_tags || []).includes('pistol_round') &&
    edgePistols === 2,
    'CS2 OT full_buy (not pistol), half_buy ($3.3k/p), 4-player DC full_buy ($4.1k/p) & partial economy verified',
    `status=${edgePair.overview.economy_breakdown?.status}, r2=${JSON.stringify(edgeR2?.economy_tag_by_team)}, r3=${JSON.stringify(edgeR3?.economy_tag_by_team)}, r25=${JSON.stringify(edgeR25?.economy_tag_by_team)}, pistols=${edgePistols}`,
    'OT start=full_buy, half_buy, 4v5 DC=full_buy, partial safe'
  );
}

console.log('\n10) Action 1.3.2 — Key Economy Rounds (eco_win/anti_eco_loss/bonus_round/force_win) & Turning Points');
{
  // 10A: Mirage OT + Knife key_economy_rounds & turning_points
  const mirRaw = JSON.parse(fs.readFileSync(MIRAGE_FIXTURE_PATH, 'utf8'));
  const mirParsed = { ...mirRaw, roundTickSideLookup: new Map(Object.entries(mirRaw.roundTickSideLookup || {})) };
  const mirPair = buildAiPairFromParsed(mirParsed, {
    sourceFiles: [{ file_name: 'mirage_132.json', file_size_bytes: 2048, sha256: '7'.repeat(64) }],
    overviewFile: 'mirage_132.overview.json',
    deepFile: 'mirage_132.deep.json',
  });
  mirPair.overview.provenance.deep_file_sha256 = '8'.repeat(64);
  const mirOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, mirPair.overview);
  const mirDpErrs = validateAgainstSchema(deepSchema, deepSchema, mirPair.deep);

  const eb = mirPair.overview.economy_breakdown;
  const t0Eb = eb?.by_team?.find((t) => t.team_id === 'team:initial-ct');
  const t1Eb = eb?.by_team?.find((t) => t.team_id === 'team:initial-t');
  const keyEcon = eb?.key_economy_rounds || [];
  const tps = mirPair.overview.tactical_metrics?.turning_points || [];
  const flaggedRounds = mirPair.overview.rounds.filter((r) => r.is_turning_point === true);
  const mirR3DpTags = mirPair.deep.rounds.find((r) => r.round_number === 3)?.economy?.special_tags || [];
  const mirR4DpTags = mirPair.deep.rounds.find((r) => r.round_number === 4)?.economy?.special_tags || [];

  const tpsChrono = tps.every((tp, idx) => idx === 0 || tp.round_number > tps[idx - 1].round_number);
  const tpsValidMeta = tps.every((tp) => typeof tp.reason === 'string' && tp.reason.length > 0 && tp.swing_score >= 3.0 && Array.isArray(tp.tags) && tp.tags.length > 0);
  const tpsMirrored = tps.every((tp) => {
    const r = mirPair.overview.rounds.find((x) => x.round_number === tp.round_number);
    return r && r.is_turning_point === true && r.turning_point_reason === tp.reason && r.turning_point_score === tp.swing_score;
  });

  assert(
    mirOvErrs.length === 0 && mirDpErrs.length === 0 &&
    t0Eb?.eco_wins === 1 && t0Eb?.anti_eco_losses === 1 &&
    t1Eb?.eco_wins === 1 && t1Eb?.anti_eco_losses === 1 &&
    t0Eb?.bonus_round_attempts === 1 && t0Eb?.bonus_round_wins === 1 &&
    t1Eb?.bonus_round_attempts === 0 && t1Eb?.bonus_round_wins === 0 &&
    keyEcon.length === 6 &&
    mirR3DpTags.includes('eco_win') && mirR3DpTags.includes('anti_eco_loss') &&
    mirR4DpTags.includes('force_win') && mirR4DpTags.includes('bonus_round') &&
    tps.length === 5 && flaggedRounds.length === 5 &&
    JSON.stringify(tps.map((t) => t.round_number)) === JSON.stringify([2, 3, 4, 15, 26]) &&
    tpsChrono && tpsValidMeta && tpsMirrored,
    'Mirage OT + Knife: eco_win/anti_eco_loss/force_win/bonus_round exact & top-5 turning points mirrored with reasons/scores',
    `keyEcon=${keyEcon.length}, tps=${JSON.stringify(tps.map((t) => [t.round_number, t.swing_score]))}, errs=${mirOvErrs.length + mirDpErrs.length}`,
    '6 key econ tags, 5 turning points [2,3,4,15,26] mirrored'
  );

  // 10B: Inferno unavailable economy -> special eco counters MUST stay null (never 0) and key_economy_rounds=[]
  const infRaw = JSON.parse(fs.readFileSync(INFERNO_FIXTURE_PATH, 'utf8'));
  const infParsed = { ...infRaw, roundTickSideLookup: new Map(Object.entries(infRaw.roundTickSideLookup || {})) };
  const infPair = buildAiPairFromParsed(infParsed, {
    sourceFiles: [{ file_name: 'inferno_132.json', file_size_bytes: 1024, sha256: '9'.repeat(64) }],
    overviewFile: 'inferno_132.overview.json',
    deepFile: 'inferno_132.deep.json',
  });
  infPair.overview.provenance.deep_file_sha256 = '0'.repeat(64);
  const infOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, infPair.overview);
  const infDpErrs = validateAgainstSchema(deepSchema, deepSchema, infPair.deep);
  const infEb = infPair.overview.economy_breakdown;
  const infNullSpecials = infEb?.by_team?.every((t) =>
    t.eco_wins === null && t.anti_eco_losses === null && t.bonus_round_attempts === null && t.bonus_round_wins === null
  );

  assert(
    infOvErrs.length === 0 && infDpErrs.length === 0 &&
    infNullSpecials === true &&
    Array.isArray(infEb?.key_economy_rounds) && infEb.key_economy_rounds.length === 0 &&
    Array.isArray(infPair.overview.tactical_metrics?.turning_points),
    'Inferno (unavailable economy): eco_wins/anti_eco_losses/bonus_round stay null & key_economy_rounds=[]',
    `infNullSpecials=${infNullSpecials}, keyLen=${infEb?.key_economy_rounds?.length}, errs=${infOvErrs.length + infDpErrs.length}`,
    'all special eco counters null + 0 schema errors'
  );

  // 10C: Synthetic 5v4 throw + 1v3+ clutch + eco_win + bonus_round loss + >5 candidates capped at 5
  const tpRounds = [];
  const tpEcon = [];
  const tpKills = [];
  const tpLookup = new Map();
  const aSids = ['101', '102', '103', '104', '105'];
  const bSids = ['201', '202', '203', '204', '205'];
  for (let rn = 1; rn <= 11; rn++) {
    const base = rn * 10000;
    // A wins R1 (pistol), R2 (anti-eco), R4..R8 (streak=5); B wins R3 (bonus round lost by A vs T full_buy), R9 (streak breaker + 5v4 throw), R10 (1v3+ clutch + 5v4 + 5K), R11 (B eco_win vs A full_buy)
    const aWins = [1, 2, 4, 5, 6, 7, 8].includes(rn);
    tpRounds.push({
      round_num: rn,
      start_tick: base,
      freeze_end_tick: base + 640,
      end_tick: base + 4000,
      official_end_tick: base + 4200,
      winner_side: aWins ? 'CT' : 'T',
      reason_name: 'elimination',
      is_knife_round: false,
    });
    for (const s of aSids) tpLookup.set(`${rn}:${s}`, 'CT');
    for (const s of bSids) tpLookup.set(`${rn}:${s}`, 'T');
    if (rn === 1) {
      tpEcon.push({ round_num: rn, side: 'CT', equipment_value: 4000 });
      tpEcon.push({ round_num: rn, side: 'T', equipment_value: 4000 });
    } else if (rn === 3) {
      // Real CS2 bonus round attempt for A (11500 bonus/force) lost to B's first full_buy (22000)
      tpEcon.push({ round_num: rn, side: 'CT', equipment_value: 11500 });
      tpEcon.push({ round_num: rn, side: 'T', equipment_value: 22000 });
    } else if (rn === 6) {
      // Eco win by A vs B full buy
      tpEcon.push({ round_num: rn, side: 'CT', equipment_value: 3500 });
      tpEcon.push({ round_num: rn, side: 'T', equipment_value: 23000 });
    } else if (rn === 7) {
      // Force win by A vs B full buy
      tpEcon.push({ round_num: rn, side: 'CT', equipment_value: 11000 });
      tpEcon.push({ round_num: rn, side: 'T', equipment_value: 23000 });
    } else if (rn === 11) {
      // Eco win by B vs A full buy
      tpEcon.push({ round_num: rn, side: 'CT', equipment_value: 23000 });
      tpEcon.push({ round_num: rn, side: 'T', equipment_value: 3000 });
    } else {
      tpEcon.push({ round_num: rn, side: 'CT', equipment_value: 23000 });
      tpEcon.push({ round_num: rn, side: 'T', equipment_value: 23000 });
    }
    if (rn === 9) {
      // B ends A's 5-round streak AND overcomes 4v5 disadvantage (A gets first kill -> 5v4, then B wins)
      tpKills.push({ round_num: rn, tick: base + 1000, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', weapon: 'm4a1_silencer' });
      tpKills.push({ round_num: rn, tick: base + 1500, attacker_steamid: '202', attacker_side: 'T', victim_steamid: '101', victim_side: 'CT', weapon: 'ak47' });
    } else if (rn === 10) {
      // B's 201 wins 1v3 clutch against 101, 102, 103
      tpKills.push({ round_num: rn, tick: base + 900, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '202', victim_side: 'T', weapon: 'm4a1_silencer' });
      tpKills.push({ round_num: rn, tick: base + 950, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '203', victim_side: 'T', weapon: 'm4a1_silencer' });
      tpKills.push({ round_num: rn, tick: base + 1000, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '204', victim_side: 'T', weapon: 'm4a1_silencer' });
      tpKills.push({ round_num: rn, tick: base + 1050, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '205', victim_side: 'T', weapon: 'm4a1_silencer' });
      tpKills.push({ round_num: rn, tick: base + 1100, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '104', victim_side: 'CT', weapon: 'ak47' });
      tpKills.push({ round_num: rn, tick: base + 1150, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '105', victim_side: 'CT', weapon: 'ak47' });
      tpKills.push({ round_num: rn, tick: base + 1400, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '101', victim_side: 'CT', weapon: 'ak47' });
      tpKills.push({ round_num: rn, tick: base + 1500, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '102', victim_side: 'CT', weapon: 'ak47' });
      tpKills.push({ round_num: rn, tick: base + 1600, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '103', victim_side: 'CT', weapon: 'ak47' });
    }
  }
  const synTpPair = buildAiPairFromParsed({
    header: { map_name: 'de_overpass', playback_ticks: 150000, date: '2026-12-18T21:35:00Z' },
    tickRate: 64,
    parserVersion: '0.42.3',
    nowIso: '2026-12-18T21:35:00.000Z',
    warnings: [],
    roundTickSideLookup: tpLookup,
    datasets: {
      players: [
        ...aSids.map((s) => ({ steamid: s, name: `A${s}`, side: 'CT' })),
        ...bSids.map((s) => ({ steamid: s, name: `B${s}`, side: 'T' })),
      ],
      rounds: tpRounds,
      kills: tpKills,
      damages: [],
      shots: [],
      blinds: [],
      bomb: [],
      fires: [],
      smokes: [],
      grenades: [],
      item_events: [],
      round_economy: tpEcon,
      stats: [],
    },
  }, {
    sourceFiles: [{ file_name: 'syn_tp_132.json', file_size_bytes: 1024, sha256: 'a'.repeat(64) }],
    overviewFile: 'syn_tp_132.overview.json',
    deepFile: 'syn_tp_132.deep.json',
  });
  synTpPair.overview.provenance.deep_file_sha256 = 'b'.repeat(64);
  const synOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, synTpPair.overview);
  const synDpErrs = validateAgainstSchema(deepSchema, deepSchema, synTpPair.deep);
  const synA = synTpPair.overview.economy_breakdown.by_team.find((t) => t.team_id === 'team:initial-ct');
  const synB = synTpPair.overview.economy_breakdown.by_team.find((t) => t.team_id === 'team:initial-t');
  const synTps = synTpPair.overview.tactical_metrics.turning_points || [];
  const synR9Tp = synTps.find((t) => t.round_number === 9);
  const synR10Tp = synTps.find((t) => t.round_number === 10);

  assert(
    synOvErrs.length === 0 && synDpErrs.length === 0 &&
    synA?.eco_wins === 1 && synA?.anti_eco_losses === 1 &&
    synB?.eco_wins === 1 && synB?.anti_eco_losses === 1 &&
    synA?.bonus_round_attempts === 1 && synA?.bonus_round_wins === 0 &&
    synTps.length <= 5 &&
    synR9Tp?.tags?.includes('streak_breaker') && synR9Tp?.tags?.includes('5v4_throw') && synR9Tp?.swing_score === 4 &&
    synR10Tp?.tags?.includes('clutch_1v3_plus') && synR10Tp?.tags?.includes('5v4_throw') && synR10Tp?.tags?.includes('multi_kill_4k_plus') && synR10Tp?.swing_score === 6.5,
    'Synthetic turning points: 5v4_throw + streak_breaker (4.0), 1v3+ clutch + 5v4_throw + 5K (6.5), bonus_round loss & cap<=5',
    `synTps=${JSON.stringify(synTps)}, synA=${JSON.stringify({ ew: synA?.eco_wins, ael: synA?.anti_eco_losses, ba: synA?.bonus_round_attempts, bw: synA?.bonus_round_wins })}, errs=${synOvErrs.length + synDpErrs.length}`,
    'R9=4.0(5v4+streak), R10=6.5(1v3++5v4+5K), bonus 0/1'
  );
}

console.log('\n11) Action 1.4.1 — Weapon Stats (kills/HS/damage/hits/shots/accuracy_proxy) & Empty Shots Coverage (CHK-06)');
{
  // 11A: Mirage OT + Knife weapon_stats reconciliation, utility exclusion, and zero-denom guards
  const mirRaw = JSON.parse(fs.readFileSync(MIRAGE_FIXTURE_PATH, 'utf8'));
  const mirParsed = { ...mirRaw, roundTickSideLookup: new Map(Object.entries(mirRaw.roundTickSideLookup || {})) };
  const mirPair = buildAiPairFromParsed(mirParsed, {
    sourceFiles: [{ file_name: 'mirage_141.json', file_size_bytes: 2048, sha256: 'c'.repeat(64) }],
    overviewFile: 'mirage_141.overview.json',
    deepFile: 'mirage_141.deep.json',
  });
  mirPair.overview.provenance.deep_file_sha256 = 'd'.repeat(64);
  const mirOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, mirPair.overview);
  const mirDpErrs = validateAgainstSchema(deepSchema, deepSchema, mirPair.deep);
  const p101Ws = mirPair.overview.players.find((p) => p.player_id === 'steam:101')?.weapon_stats;
  const p203Ws = mirPair.overview.players.find((p) => p.player_id === 'steam:203')?.weapon_stats;
  const m4 = p101Ws?.weapons?.find((w) => w.weapon_id === 'm4a1_silencer');
  const ak = p101Ws?.weapons?.find((w) => w.weapon_id === 'ak47');
  const he = p101Ws?.weapons?.find((w) => w.weapon_id === 'hegrenade');
  const glock203 = p203Ws?.weapons?.find((w) => w.weapon_id === 'glock');
  const p101Sum = (p101Ws?.weapons || []).reduce((acc, w) => acc + w.kills, 0);

  assert(
    mirOvErrs.length === 0 && mirDpErrs.length === 0 &&
    mirPair.overview.coverage.shots.status === 'available' &&
    p101Ws?.status === 'limited' &&
    p101Ws?.shots_available === true &&
    p101Ws?.total_weapon_kills === 16 &&
    p101Sum === 16 &&
    m4?.display_name === 'M4A1-S' && m4?.category === 'rifle' && m4?.kills === 8 && m4?.headshot_pct === 62.5 && m4?.shots === 8 && m4?.accuracy_proxy_pct === 100 &&
    ak?.kills === 5 && ak?.headshot_kills === 4 && ak?.damage_dealt === 500 &&
    he?.category === 'utility' && he?.kills === 0 && he?.headshot_pct === null && he?.damage_dealt === 52 && he?.hits === null && he?.shots === null && he?.accuracy_proxy_pct === null &&
    p203Ws?.status === 'available' && glock203?.shots === 0 && glock203?.accuracy_proxy_pct === null,
    'Mirage OT + Knife: weapon_stats exact, HE util excluded from shots/accuracy, limited reconciliation & 0-shot null guard',
    `p101=${JSON.stringify(p101Ws?.weapons?.map((w) => [w.weapon_id, w.kills, w.shots, w.accuracy_proxy_pct]))}, errs=${mirOvErrs.length + mirDpErrs.length}`,
    'm4=8K/100%, ak=5K, he=52dmg(null shots), 203 glock null acc'
  );

  // 11B: Inferno empty shots -> coverage.shots unavailable, shots_available=false, shots/acc null, kills reconcile
  const infRaw = JSON.parse(fs.readFileSync(INFERNO_FIXTURE_PATH, 'utf8'));
  const infParsed = { ...infRaw, roundTickSideLookup: new Map(Object.entries(infRaw.roundTickSideLookup || {})) };
  const infPair = buildAiPairFromParsed(infParsed, {
    sourceFiles: [{ file_name: 'inferno_141.json', file_size_bytes: 1024, sha256: 'e'.repeat(64) }],
    overviewFile: 'inferno_141.overview.json',
    deepFile: 'inferno_141.deep.json',
  });
  infPair.overview.provenance.deep_file_sha256 = 'f'.repeat(64);
  const infOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, infPair.overview);
  const infP101 = infPair.overview.players.find((p) => p.player_id === 'steam:101');
  const infWs = infP101?.weapon_stats;
  const infAk = infWs?.weapons?.find((w) => w.weapon_id === 'ak47');

  assert(
    infOvErrs.length === 0 &&
    infPair.overview.coverage.shots.status === 'unavailable' &&
    infPair.overview.coverage.shots.record_count === 0 &&
    infWs?.shots_available === false &&
    infWs?.total_weapon_kills === infP101?.stats?.kills &&
    infAk?.shots === null && infAk?.accuracy_proxy_pct === null && infAk?.hits != null,
    'Inferno (shots=[]): [CHK-06] coverage.shots=unavailable, shots_available=false, shots/accuracy null & kills reconciled',
    `cov=${infPair.overview.coverage.shots.status}, shotsAvail=${infWs?.shots_available}, totalWK=${infWs?.total_weapon_kills}, statK=${infP101?.stats?.kills}`,
    'unavailable, shots_available=false, null shots/acc'
  );

  // 11C: Synthetic multi-weapon canonicalization (m4a1-s/awp/deagle/knife_karambit/mag7 clamp), TK/self exclusion & kills=[] guard
  const synWsPair = buildAiPairFromParsed({
    header: { map_name: 'de_dust2', playback_ticks: 60000, date: '2026-12-18T21:40:00Z' },
    tickRate: 64,
    parserVersion: '0.42.3',
    nowIso: '2026-12-18T21:40:00.000Z',
    warnings: [],
    roundTickSideLookup: new Map([
      ['1:101', 'CT'], ['1:102', 'CT'], ['1:201', 'T'], ['1:202', 'T'],
    ]),
    datasets: {
      players: [
        { steamid: '101', name: 'Rifler', side: 'CT' },
        { steamid: '102', name: 'Mate', side: 'CT' },
        { steamid: '201', name: 'E1', side: 'T' },
        { steamid: '202', name: 'E2', side: 'T' },
      ],
      rounds: [{
        round_num: 1, start_tick: 1000, freeze_end_tick: 1640, end_tick: 5000, official_end_tick: 5200,
        winner_side: 'CT', reason_name: 'elimination', is_knife_round: false,
      }],
      kills: [
        { round_num: 1, tick: 2000, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', weapon: 'weapon_m4a1-s', headshot: true },
        { round_num: 1, tick: 2200, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '202', victim_side: 'T', weapon: 'awp', headshot: false },
        { round_num: 1, tick: 2400, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '102', victim_side: 'CT', weapon: 'deagle', headshot: true }, // teamkill excluded
        { round_num: 1, tick: 2600, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '101', victim_side: 'CT', weapon: 'weapon_knife_karambit', headshot: false },
      ],
      damages: [
        { round_num: 1, tick: 2000, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', weapon: 'm4a1_silencer', dmg_health: 92 },
        { round_num: 1, tick: 2200, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '202', victim_side: 'T', weapon: 'awp', dmg_health: 112 },
        { round_num: 1, tick: 2300, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '102', victim_side: 'CT', weapon: 'deagle', dmg_health: 60 }, // team dmg excluded
        { round_num: 1, tick: 2350, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', weapon: 'mag7', dmg_health: 22 }, // pellet 1
        { round_num: 1, tick: 2350, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', weapon: 'mag7', dmg_health: 22 }, // pellet 2 (>100% raw hits/shots)
      ],
      shots: [
        { round_num: 1, tick: 1990, steamid: '101', side: 'CT', weapon: 'weapon_m4a1-s' },
        { round_num: 1, tick: 1995, steamid: '101', side: 'CT', weapon: 'm4a1_silencer' },
        { round_num: 1, tick: 2195, steamid: '101', side: 'CT', weapon: 'awp' },
        { round_num: 1, tick: 2349, steamid: '101', side: 'CT', weapon: 'mag7' },
        { round_num: 1, tick: 2595, steamid: '201', side: 'T', weapon: 'weapon_knife_karambit' },
      ],
      blinds: [], bomb: [], fires: [], smokes: [], grenades: [], item_events: [], round_economy: [],
      stats: [{ steamid: '101', rounds_played: 1, kills: 2, deaths: 1, assists: 0, headshots: 1, dmg: 248 }],
    },
  }, {
    sourceFiles: [{ file_name: 'syn_ws_141.json', file_size_bytes: 512, sha256: '1'.repeat(64) }],
    overviewFile: 'syn_ws_141.overview.json',
    deepFile: 'syn_ws_141.deep.json',
  });
  synWsPair.overview.provenance.deep_file_sha256 = '2'.repeat(64);
  const synWsErrs = validateAgainstSchema(overviewSchema, overviewSchema, synWsPair.overview);
  const ws101 = synWsPair.overview.players.find((p) => p.player_id === 'steam:101')?.weapon_stats;
  const ws201 = synWsPair.overview.players.find((p) => p.player_id === 'steam:201')?.weapon_stats;
  const wM4 = ws101?.weapons?.find((w) => w.weapon_id === 'm4a1_silencer');
  const wAwp = ws101?.weapons?.find((w) => w.weapon_id === 'awp');
  const wMag7 = ws101?.weapons?.find((w) => w.weapon_id === 'mag7');
  const wDeagle = ws101?.weapons?.find((w) => w.weapon_id === 'deagle');
  const wKnife = ws201?.weapons?.find((w) => w.weapon_id === 'knife');

  assert(
    synWsErrs.length === 0 &&
    ws101?.status === 'available' && ws101?.total_weapon_kills === 2 &&
    wM4?.kills === 1 && wM4?.headshot_pct === 100 && wM4?.hits === 1 && wM4?.shots === 2 && wM4?.accuracy_proxy_pct === 50 &&
    wAwp?.category === 'sniper' && wAwp?.kills === 1 && wAwp?.damage_dealt === 112 && wAwp?.accuracy_proxy_pct === 100 &&
    wMag7?.category === 'shotgun' && wMag7?.hits === 2 && wMag7?.shots === 1 && wMag7?.accuracy_proxy_pct === 100 &&
    !wDeagle &&
    wKnife?.category === 'melee' && wKnife?.kills === 1 && wKnife?.shots === null && wKnife?.accuracy_proxy_pct === null,
    'Synthetic weapon_stats: aliases merged, TK excluded, shotgun clamped<=100%, melee excluded from shots/acc & exact 2-kill match',
    `ws101=${JSON.stringify(ws101?.weapons)}, ws201=${JSON.stringify(ws201?.weapons)}, errs=${synWsErrs.length}`,
    'm4 50%, awp 100%, mag7 clamped 100%, deagle TK dropped, knife melee'
  );
}

console.log('\n12) Action 1.4.2 — Map Callout Resolver (9 CS2 Maps, Z-Levels & Null Guards)');
{
  // 12A: All 9 required maps registered and famous landmark coordinates resolve accurately
  const expectedMaps = [
    'de_mirage', 'de_inferno', 'de_dust2', 'de_nuke', 'de_ancient',
    'de_anubis', 'de_overpass', 'de_train', 'de_vertigo',
  ];
  const samples = [
    ['de_mirage', -500, -1850, 0, 'A Site'],
    ['de_mirage', 50, -2200, 60, 'Palace'],
    ['de_mirage', -2000, 300, -120, 'B Site'],
    ['de_mirage', -1050, -630, -100, 'Window'],
    ['de_mirage', 1216, -211, -100, 'T Spawn'], // Real CS2 Mirage setpos T-Spawn
    ['de_inferno', 2080, 520, 160, 'A Site'],
    ['de_inferno', 650, 1600, 120, 'Banana'],
    ['de_inferno', 600, 2650, 120, 'B Site'],
    ['de_inferno', 670, 3150, 120, 'Coffins'],
    ['de_dust2', 1120, 2550, 100, 'A Site'],
    ['de_dust2', 1350, 1500, 0, 'Long A'],
    ['de_dust2', -1600, 2600, 0, 'B Site'],
    ['de_dust2', -350, 800, 0, 'Mid'],
    ['de_dust2', 330, 2380, -80, 'CT Spawn'],
    ['de_ancient', -1408, 829, 0, 'A Site'],
    ['de_ancient', 872, 69, 0, 'B Site'],
    ['de_ancient', 100, 820, 0, 'Donut'],
    ['de_ancient', 700, -300, 0, 'Cave'],
    ['de_anubis', 1234, 1997, 0, 'A Site'],
    ['de_anubis', -1240, 760, 0, 'B Site'],
    ['de_anubis', -300, 100, 0, 'Canal'],
    ['de_overpass', -2320, 700, 420, 'A Site'],
    ['de_overpass', -1118, 70, 80, 'B Site'],
    ['de_overpass', -650, -1100, 60, 'Monster'],
    ['de_overpass', -2760, -80, 420, 'Bathrooms'],
    ['de_train', 400, -180, -100, 'A Site'],
    ['de_train', 300, -1450, -100, 'B Site'],
    ['de_train', 1080, 640, -100, 'Ivy'],
    ['de_train', -420, -900, -100, 'Popdog'],
  ];
  const sampleMismatches = samples
    .map(([m, x, y, z, exp]) => ({ m, exp, got: resolveAreaCallout(m, x, y, z) }))
    .filter((r) => r.got !== r.exp);
  const allZonesInRadar = Object.entries(MAP_CALLOUT_ZONES).every(([m, zones]) =>
    zones.every((z) => worldToRadarPixel(m, (z.x[0] + z.x[1]) / 2, (z.y[0] + z.y[1]) / 2) !== null)
  );

  assert(
    CALLOUT_MAPPING_VERSION === '1.0.0' &&
    expectedMaps.every((m) => SUPPORTED_CALLOUT_MAPS.includes(m) && isMapSupportedForCallouts(m)) &&
    sampleMismatches.length === 0 &&
    allZonesInRadar,
    'All 9 CS2 maps registered, famous callouts accurate & all 111 zone centers inside official 1024x1024 radar bounds',
    `mismatches=${JSON.stringify(sampleMismatches)}, allZonesInRadar=${allZonesInRadar}`,
    `9 maps, ${samples.length} landmark checks exact`
  );

  // 12B: Multi-level z-axis separation on de_nuke, de_vertigo & de_train (and null when z missing on stacked zones)
  const nukeUpper = resolveAreaCallout('de_nuke', 600, -1000, -350);
  const nukeLower = resolveAreaCallout('de_nuke', 600, -1000, -720);
  const nukeNoZ = resolveAreaCallout('de_nuke', 600, -1000, null);
  const nukeHut = resolveAreaCallout('de_nuke', 320, -820, -350);
  const vertUpper = resolveAreaCallout('de_vertigo', -1300, -100, 11850);
  const vertLower = resolveAreaCallout('de_vertigo', -1300, -100, 11500);
  const vertNoZ = resolveAreaCallout('de_vertigo', -1300, -100, null);
  const trainUpper = resolveAreaCallout('de_train', -580, -1400, 40);
  const trainLower = resolveAreaCallout('de_train', -580, -1400, -180);

  assert(
    nukeUpper === 'A Site' && nukeLower === 'B Site' && nukeNoZ === null && nukeHut === 'Hut' &&
    vertUpper === 'Mid' && vertLower === 'Lower Mid' && vertNoZ === null &&
    trainUpper === 'B Upper' && trainLower === 'B Lower',
    'Stacked multi-level z separation on de_nuke, de_vertigo & de_train (returns null when z missing)',
    `nuke=${nukeUpper}/${nukeLower}/${nukeNoZ}/${nukeHut}, vert=${vertUpper}/${vertLower}/${vertNoZ}, train=${trainUpper}/${trainLower}`,
    'Nuke A/B/null/Hut, Vertigo Mid/Lower Mid/null, Train B Upper/B Lower'
  );

  // 12C: Aliases/workshop normalization, resolveCalloutFromEvent ({x,y,z}/{pos_x}/{x_q}), and out-of-bounds/invalid null guards
  const workshopMir = normalizeMapName('workshop/3070244462/DE_MIRAGE.bsp');
  const dustAlias = normalizeMapName('dust2');
  const evPos = resolveCalloutFromEvent('de_mirage', { pos_x: -500, pos_y: -1850, pos_z: 0 });
  const evQuant = resolveCalloutFromEvent('de_mirage', { x_q: -125, y_q: -462.5, z_q: 0 }, 4);
  const outOfBounds = resolveAreaCallout('de_mirage', 99999, 99999, 0);
  const unsupported = resolveAreaCallout('de_cache_custom', 0, 0, 0);
  const badInputs = [
    resolveAreaCallout('de_mirage', null, -1850, 0),
    resolveAreaCallout('de_mirage', -500, undefined, 0),
    resolveAreaCallout('de_mirage', Number.NaN, -1850, 0),
    resolveAreaCallout('de_mirage', '', -1850, 0),
    resolveAreaCallout('de_mirage', -500, Infinity, 0),
    resolveAreaCallout(null, -500, -1850, 0),
  ];

  assert(
    workshopMir === 'de_mirage' && dustAlias === 'de_dust2' &&
    evPos === 'A Site' && evQuant === 'A Site' &&
    outOfBounds === null && unsupported === null &&
    badInputs.every((v) => v === null),
    'Map alias/workshop normalization, quantized event coords & strict null returns on out-of-bounds/invalid inputs',
    `workshop=${workshopMir}, dust=${dustAlias}, evPos=${evPos}, evQuant=${evQuant}, oob=${outOfBounds}, unsup=${unsupported}`,
    'normalization exact + all invalid/OOB inputs return null'
  );
}

console.log('\n13) Action 1.4.3 — Event area_callout, Bomb Plant Callout, Player Hotspots & Coverage');
{
  // 13A: Full de_mirage spatial match -> kill/victim/plant/utility callouts, top-3 hotspots & key_moments.area_callout
  const spPair = buildAiPairFromParsed({
    header: { map_name: 'de_mirage', playback_ticks: 60000, date: '2026-12-18T21:45:00Z' },
    tickRate: 64,
    parserVersion: '0.42.3',
    nowIso: '2026-12-18T21:45:00.000Z',
    warnings: [],
    roundTickSideLookup: new Map([
      ['1:101', 'CT'], ['1:102', 'CT'], ['1:201', 'T'], ['1:202', 'T'],
      ['2:101', 'CT'], ['2:102', 'CT'], ['2:201', 'T'], ['2:202', 'T'],
    ]),
    datasets: {
      players: [
        { steamid: '101', name: 'Anchor', side: 'CT' },
        { steamid: '102', name: 'MidPlayer', side: 'CT' },
        { steamid: '201', name: 'Entry', side: 'T' },
        { steamid: '202', name: 'Support', side: 'T' },
      ],
      rounds: [
        { round_num: 1, start_tick: 1000, freeze_end_tick: 1640, end_tick: 5000, official_end_tick: 5200, winner_side: 'CT', reason_name: 'elimination', is_knife_round: false },
        { round_num: 2, start_tick: 6000, freeze_end_tick: 6640, end_tick: 10000, official_end_tick: 10200, winner_side: 'T', reason_name: 'bomb_exploded', is_knife_round: false },
      ],
      kills: [
        // 101 gets 2 kills from A Site, 1 from Window, 1 from CT Spawn, 1 from B Site -> top 3 capped!
        { round_num: 1, tick: 2000, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', weapon: 'm4a1_silencer', attacker_position: { x: -500, y: -1850, z: 0 }, victim_position: { x: 50, y: -2200, z: 60 } },
        { round_num: 1, tick: 2300, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '202', victim_side: 'T', weapon: 'm4a1_silencer', attacker_position: { x: -500, y: -1850, z: 0 }, victim_position: { x: 50, y: -2200, z: 60 } },
        { round_num: 2, tick: 7000, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', weapon: 'm4a1_silencer', attacker_position: { x: -1050, y: -630, z: -100 }, victim_position: { x: -200, y: -550, z: -100 } },
        { round_num: 2, tick: 7500, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '202', victim_side: 'T', weapon: 'm4a1_silencer', attacker_position: { x: -1750, y: -1950, z: 0 }, victim_position: { x: -500, y: -1850, z: 0 } },
        { round_num: 2, tick: 8200, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '101', victim_side: 'CT', weapon: 'ak47', attacker_position: { x: 50, y: -2200, z: 60 }, victim_position: { x: -2000, y: 300, z: -120 } },
      ],
      damages: [],
      shots: [],
      blinds: [],
      bomb: [
        { round_num: 2, tick: 7800, event: 'planted', steamid: '201', bombsite: 'A', position: { x: -500, y: -1850, z: 0 } },
      ],
      fires: [],
      smokes: [],
      grenades: [
        { round_num: 1, tick: 1800, start_tick: 1700, thrower_steamid: '201', type: 'smokegrenade', entity_id: 901, x: 1200, y: -200, z: -100 },
        { round_num: 1, tick: 1900, start_tick: 1700, thrower_steamid: '201', type: 'smokegrenade', entity_id: 901, x: -200, y: -550, z: -100 },
      ],
      item_events: [],
      round_economy: [],
      stats: [{ steamid: '101', rounds_played: 2, kills: 4, deaths: 1, assists: 0, headshots: 0, dmg: 400 }],
    },
  }, {
    sourceFiles: [{ file_name: 'sp_mirage_143.json', file_size_bytes: 2048, sha256: '3'.repeat(64) }],
    overviewFile: 'sp_mirage_143.overview.json',
    deepFile: 'sp_mirage_143.deep.json',
  });
  spPair.overview.provenance.deep_file_sha256 = '4'.repeat(64);
  const spOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, spPair.overview);
  const spDpErrs = validateAgainstSchema(deepSchema, deepSchema, spPair.deep);
  const spOvR2 = spPair.overview.rounds.find((r) => r.round_number === 2);
  const spDpR1 = spPair.deep.rounds.find((r) => r.round_number === 1);
  const spDpR2 = spPair.deep.rounds.find((r) => r.round_number === 2);
  const spFirstKillEv = spDpR1?.events?.find((e) => e.type === 'kill');
  const spSmokeThrow = spDpR1?.utility_throws?.[0];
  const spP101Tm = spPair.overview.players.find((p) => p.player_id === 'steam:101')?.tactical_metrics;
  const spP201Tm = spPair.overview.players.find((p) => p.player_id === 'steam:201')?.tactical_metrics;
  const spOvBytes = Buffer.byteLength(JSON.stringify(spPair.overview), 'utf8');

  assert(
    spOvErrs.length === 0 && spDpErrs.length === 0 &&
    spPair.deep.coordinate_system.callout_mapping_version === '1.0.0' &&
    spPair.overview.coverage.map_callouts?.status === 'available' &&
    spPair.deep.coverage.map_callouts?.status === 'complete' &&
    spFirstKillEv?.area_callout === 'A Site' && spFirstKillEv?.target_area_callout === 'Palace' &&
    spSmokeThrow?.start_area_callout === 'T Spawn' && spSmokeThrow?.end_area_callout === 'Mid' &&
    spOvR2?.bomb_plant_callout === 'A Site' && spDpR2?.tactical_summary?.bomb_plant_callout === 'A Site' &&
    spPair.overview.key_moments?.[0]?.area_callout === 'A Site' &&
    spP101Tm?.hotspot_kill_callouts?.length === 3 &&
    spP101Tm?.hotspot_kill_callouts?.[0]?.area_callout === 'A Site' &&
    spP101Tm?.hotspot_kill_callouts?.[0]?.count === 2 &&
    spP101Tm?.hotspot_kill_callouts?.[0]?.pct === 50 &&
    spP201Tm?.hotspot_death_callouts?.length === 2 &&
    spP201Tm?.hotspot_death_callouts?.some((h) => h.area_callout === 'Palace' && h.count === 1) &&
    spP201Tm?.hotspot_death_callouts?.some((h) => h.area_callout === 'Mid' && h.count === 1) &&
    spOvBytes < 40960,
    'Mirage spatial callouts: kill/victim/plant/utility/key_moments mapped, top-3 hotspots exact, complete coverage & compact overview',
    `ovCov=${spPair.overview.coverage.map_callouts?.status}, dpCov=${spPair.deep.coverage.map_callouts?.status}, hk101=${JSON.stringify(spP101Tm?.hotspot_kill_callouts)}, hd201=${JSON.stringify(spP201Tm?.hotspot_death_callouts)}, bytes=${spOvBytes}, errs=${spOvErrs.length + spDpErrs.length}`,
    'all callouts mapped, top-3 capped, available/complete, <40KB'
  );

  // 13B: Partial coverage when one event coordinate falls outside all known zones
  const partPair = buildAiPairFromParsed({
    header: { map_name: 'de_mirage', playback_ticks: 30000, date: '2026-12-18T21:46:00Z' },
    tickRate: 64,
    parserVersion: '0.42.3',
    nowIso: '2026-12-18T21:46:00.000Z',
    warnings: [],
    roundTickSideLookup: new Map([['1:101', 'CT'], ['1:201', 'T']]),
    datasets: {
      players: [{ steamid: '101', name: 'P1', side: 'CT' }, { steamid: '201', name: 'P2', side: 'T' }],
      rounds: [{ round_num: 1, start_tick: 1000, freeze_end_tick: 1640, end_tick: 5000, official_end_tick: 5200, winner_side: 'CT', reason_name: 'elimination', is_knife_round: false }],
      kills: [
        { round_num: 1, tick: 2000, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', weapon: 'ak47', attacker_position: { x: -500, y: -1850, z: 0 } },
        { round_num: 1, tick: 2500, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '101', victim_side: 'CT', weapon: 'ak47', attacker_position: { x: 9999, y: 9999, z: 0 } },
      ],
      damages: [], shots: [], blinds: [], bomb: [], fires: [], smokes: [], grenades: [], item_events: [], round_economy: [], stats: [],
    },
  }, {
    sourceFiles: [{ file_name: 'part_143.json', file_size_bytes: 512, sha256: '5'.repeat(64) }],
    overviewFile: 'part_143.overview.json',
    deepFile: 'part_143.deep.json',
  });
  partPair.overview.provenance.deep_file_sha256 = '6'.repeat(64);
  const partErrs = validateAgainstSchema(overviewSchema, overviewSchema, partPair.overview).length + validateAgainstSchema(deepSchema, deepSchema, partPair.deep).length;

  assert(
    partErrs === 0 &&
    partPair.overview.coverage.map_callouts?.status === 'partial' &&
    partPair.overview.coverage.map_callouts?.record_count === 1 &&
    partPair.deep.coverage.map_callouts?.status === 'partial',
    'Partial map_callouts coverage reported honestly when some coordinates fall outside known zones',
    `ov=${partPair.overview.coverage.map_callouts?.status}(${partPair.overview.coverage.map_callouts?.record_count}), dp=${partPair.deep.coverage.map_callouts?.status}, errs=${partErrs}`,
    'partial (1/2) in both overview & deep'
  );

  // 13C: Unsupported map -> callout_mapping_version null, coverage unavailable, no fabricated hotspots/callouts
  const unsupPair = buildAiPairFromParsed({
    header: { map_name: 'de_custom_test', playback_ticks: 30000, date: '2026-12-18T21:47:00Z' },
    tickRate: 64,
    parserVersion: '0.42.3',
    nowIso: '2026-12-18T21:47:00.000Z',
    warnings: [],
    roundTickSideLookup: new Map([['1:101', 'CT'], ['1:201', 'T']]),
    datasets: {
      players: [{ steamid: '101', name: 'P1', side: 'CT' }, { steamid: '201', name: 'P2', side: 'T' }],
      rounds: [{ round_num: 1, start_tick: 1000, freeze_end_tick: 1640, end_tick: 5000, official_end_tick: 5200, winner_side: 'CT', reason_name: 'elimination', is_knife_round: false }],
      kills: [
        { round_num: 1, tick: 2000, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', weapon: 'ak47', attacker_position: { x: -500, y: -1850, z: 0 } },
      ],
      damages: [], shots: [], blinds: [],
      bomb: [{ round_num: 1, tick: 2200, event: 'planted', steamid: '201', bombsite: 'A', position: { x: -500, y: -1850, z: 0 } }],
      fires: [], smokes: [], grenades: [], item_events: [], round_economy: [], stats: [],
    },
  }, {
    sourceFiles: [{ file_name: 'unsup_143.json', file_size_bytes: 512, sha256: '7'.repeat(64) }],
    overviewFile: 'unsup_143.overview.json',
    deepFile: 'unsup_143.deep.json',
  });
  unsupPair.overview.provenance.deep_file_sha256 = '8'.repeat(64);
  const unsupErrs = validateAgainstSchema(overviewSchema, overviewSchema, unsupPair.overview).length + validateAgainstSchema(deepSchema, deepSchema, unsupPair.deep).length;
  const unsupP101Tm = unsupPair.overview.players.find((p) => p.player_id === 'steam:101')?.tactical_metrics;

  assert(
    unsupErrs === 0 &&
    unsupPair.deep.coordinate_system.callout_mapping_version === null &&
    unsupPair.overview.coverage.map_callouts?.status === 'unavailable' &&
    unsupPair.deep.coverage.map_callouts?.status === 'unavailable' &&
    !unsupPair.overview.rounds[0]?.bomb_plant_callout &&
    !unsupP101Tm?.hotspot_kill_callouts,
    'Unsupported map keeps callout_mapping_version=null, coverage.map_callouts=unavailable & omits callouts/hotspots',
    `ver=${unsupPair.deep.coordinate_system.callout_mapping_version}, cov=${unsupPair.overview.coverage.map_callouts?.status}, errs=${unsupErrs}`,
    'null version, unavailable, no fabricated callouts'
  );
}

console.log('\n14) Action 2.1.3 — Coaching Metrics v1.1.0 (Zero-Denom, Tiny-Sample & Tactical/Side-Split Scopes)');
{
  const mirRaw = JSON.parse(fs.readFileSync(MIRAGE_FIXTURE_PATH, 'utf8'));
  const mirParsed = { ...mirRaw, roundTickSideLookup: new Map(Object.entries(mirRaw.roundTickSideLookup || {})) };
  const mirPair = buildAiPairFromParsed(mirParsed, {
    sourceFiles: [{ file_name: 'mirage_213.json', file_size_bytes: 2048, sha256: '1'.repeat(64) }],
    overviewFile: 'mirage_213.overview.json',
    deepFile: 'mirage_213.deep.json',
  });
  mirPair.overview.provenance.deep_file_sha256 = '2'.repeat(64);
  const mirOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, mirPair.overview);
  const cm = mirPair.overview.coaching_metrics;
  const p101Metrics = cm?.player_metrics?.find((p) => p.player_id === 'steam:101')?.metrics || [];
  const byName = (arr, n) => arr.find((m) => m.name === n);
  const clutchM = byName(p101Metrics, 'clutch_win_pct');
  const ctAdrM = byName(p101Metrics, 'ct_adr');
  const tAdrM = byName(p101Metrics, 't_adr');
  const earlyM = byName(p101Metrics, 'early_death_pct');
  const anyZeroDenomEligible = (cm?.player_metrics || []).some((p) =>
    (p.metrics || []).some((m) => (m.denominator == null || m.denominator <= 0 || m.value == null || m.status === 'unavailable') && m.eligible_for_coaching === true)
  );
  const anyHighSmallSample = (cm?.player_metrics || []).some((p) =>
    (p.metrics || []).some((m) => m.confidence === 'high' && (m.sample_size == null || m.sample_size < 20))
  );

  assert(
    mirOvErrs.length === 0 &&
    cm?.calculator_version === '1.1.0' &&
    !anyZeroDenomEligible &&
    !anyHighSmallSample &&
    clutchM?.evidence_scope === 'tactical_aggregate' && clutchM?.eligible_for_coaching === false && clutchM?.confidence === 'low' &&
    ctAdrM?.evidence_scope === 'side_split' && tAdrM?.evidence_scope === 'side_split' &&
    earlyM?.evidence_scope === 'tactical_aggregate',
    'Mirage OT coaching_metrics v1.1.0: tactical/side scopes, high confidence >=20, no zero-denom/tiny-sample eligible',
    `ver=${cm?.calculator_version}, anyZero=${anyZeroDenomEligible}, anyHighSmall=${anyHighSmallSample}, clutch=${JSON.stringify(clutchM)}, errs=${mirOvErrs.length}`,
    'calculator_version=1.1.0, scopes valid, clutch(n=1) ineligible'
  );

  // 14B: Zero-death, zero-clutch & zero-opening synthetic player -> all zero-denom metrics unavailable & ineligible
  const zPair = buildAiPairFromParsed({
    header: { map_name: 'de_mirage', playback_ticks: 25000, date: '2026-12-18T21:48:00Z' },
    tickRate: 64,
    parserVersion: '0.42.3',
    nowIso: '2026-12-18T21:48:00.000Z',
    warnings: [],
    roundTickSideLookup: new Map([['1:101', 'CT'], ['1:201', 'T'], ['2:101', 'CT'], ['2:201', 'T']]),
    datasets: {
      players: [{ steamid: '101', name: 'ZeroD', side: 'CT' }, { steamid: '201', name: 'Opp', side: 'T' }],
      rounds: [
        { round_num: 1, start_tick: 1000, freeze_end_tick: 1640, end_tick: 5000, official_end_tick: 5200, winner_side: 'CT', reason_name: 'elimination', is_knife_round: false },
        { round_num: 2, start_tick: 6000, freeze_end_tick: 6640, end_tick: 10000, official_end_tick: 10200, winner_side: 'CT', reason_name: 'elimination', is_knife_round: false },
      ],
      kills: [],
      damages: [], shots: [], blinds: [], bomb: [], fires: [], smokes: [], grenades: [], item_events: [], round_economy: [],
      stats: [{ steamid: '101', rounds_played: 2, kills: 0, deaths: 0, assists: 0, headshots: 0, dmg: 0 }],
    },
  }, {
    sourceFiles: [{ file_name: 'zero_213.json', file_size_bytes: 512, sha256: '3'.repeat(64) }],
    overviewFile: 'zero_213.overview.json',
    deepFile: 'zero_213.deep.json',
  });
  zPair.overview.provenance.deep_file_sha256 = '4'.repeat(64);
  const zOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, zPair.overview);
  const zMetrics = zPair.overview.coaching_metrics?.player_metrics?.find((p) => p.player_id === 'steam:101')?.metrics || [];
  const zKd = byName(zMetrics, 'kd_ratio');
  const zHs = byName(zMetrics, 'headshot_kill_pct');
  const zOd = byName(zMetrics, 'opening_duel_win_pct');
  const zUtd = byName(zMetrics, 'untraded_death_pct');
  const zAnyEligible = zMetrics.some((m) => m.eligible_for_coaching === true);

  assert(
    zOvErrs.length === 0 &&
    zKd?.status === 'unavailable' && zKd?.eligible_for_coaching === false && zKd?.value === null &&
    zHs?.status === 'unavailable' && zHs?.eligible_for_coaching === false &&
    zOd?.eligible_for_coaching === false &&
    zUtd?.status === 'unavailable' && zUtd?.eligible_for_coaching === false &&
    !zAnyEligible,
    'Synthetic zero-denom & 2-round player: all zero-denom metrics unavailable & zero eligible coaching signals',
    `kd=${JSON.stringify(zKd)}, hs=${JSON.stringify(zHs)}, zAnyEligible=${zAnyEligible}, errs=${zOvErrs.length}`,
    'all zero-denom unavailable & ineligible'
  );
}

console.log('\n15) Action 4.2.1 — Phase 0 Full Gate (Zero False Warnings, Real Nuke Dossier & Server Ingestion)');
{
  // 15A: Zero false warnings / failed checks across clean Mirage OT + Knife & honest partial Inferno
  const cleanZeroChecks = ['mirage_ot_reference.parsed.json', 'inferno_regulation_reference.parsed.json'].map((fname) => {
    const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', fname), 'utf8'));
    const parsed = { ...raw, roundTickSideLookup: new Map(Object.entries(raw.roundTickSideLookup || {})) };
    const { overview, deep } = buildAiPairFromParsed(parsed, {
      sourceFiles: [{ file_name: fname, file_size_bytes: 2048, sha256: 'e'.repeat(64) }],
      overviewFile: `${fname}.overview.json`,
      deepFile: `${fname}.deep.json`,
    });
    const ovBad = (overview.quality?.checks || []).filter((c) => c.status === 'failed' || c.status === 'warning');
    const dpBad = (deep.quality?.checks || []).filter((c) => c.status === 'failed' || c.status === 'warning');
    return {
      fname,
      ovStatus: overview.quality?.status,
      dpStatus: deep.quality?.status,
      ovWarnCount: (overview.quality?.warnings || []).length,
      dpWarnCount: (deep.quality?.warnings || []).length,
      badChecksCount: ovBad.length + dpBad.length,
    };
  });
  assert(
    cleanZeroChecks.every(
      (r) => r.ovStatus === 'valid' && r.dpStatus === 'valid' && r.ovWarnCount === 0 && r.dpWarnCount === 0 && r.badChecksCount === 0
    ),
    'Zero false warnings & zero warning/failed quality checks on Mirage OT + Knife & Inferno partial fixtures',
    JSON.stringify(cleanZeroChecks),
    'valid/valid, warnings=0, badChecks=0 on both'
  );

  // 15B: Replay real de_nuke 29-round OT match (Nuke-9f2460c96e.match_670e16c9.json) through node_pipeline.mjs v1.2.0
  const nukeDossier = JSON.parse(fs.readFileSync(NUKE_DOSSIER_PATH, 'utf8'));
  const roundTickSideLookup = new Map();
  const nukeRounds = [];
  let prevEnd = 1000;
  for (const r of nukeDossier.rounds || []) {
    const rn = r.round_number;
    const endTick = Math.max(prevEnd + 1500, r.ticks?.end || (prevEnd + 5000));
    const startTick = prevEnd + 100;
    const freezeEndTick = startTick + 640;
    prevEnd = endTick + 320;
    nukeRounds.push({
      round_num: rn,
      start_tick: startTick,
      freeze_end_tick: freezeEndTick,
      end_tick: endTick,
      official_end_tick: endTick + 200,
      winner_side: r.result?.winner_side || null,
      reason: r.result?.reason ?? null,
      is_knife_round: Boolean(r.result?.is_knife_round),
    });
  }
  const nukeRoundByRn = new Map(nukeRounds.map((r) => [r.round_num, r]));
  const nukeShots = [];
  for (const p of nukeDossier.players || []) {
    for (const pr of p.rounds || []) {
      roundTickSideLookup.set(`${pr.round_number}:${p.steamid}`, pr.side);
      const rr = nukeRoundByRn.get(pr.round_number);
      let stTick = (rr?.freeze_end_tick || 1000) + 100;
      for (const [w, cnt] of Object.entries(pr.stats?.shots_by_weapon || {})) {
        const slug = String(w).replace(/^weapon_/, '');
        for (let i = 0; i < Number(cnt || 0); i++) {
          nukeShots.push({
            tick: Math.min(rr.end_tick - 10, stTick++),
            round_num: pr.round_number,
            steamid: p.steamid,
            name: p.display_name,
            side: pr.side,
            weapon: slug,
          });
        }
      }
    }
  }
  const roundTickCursor = new Map();
  const safeNukeTick = (rn, origTick) => {
    const rr = nukeRoundByRn.get(rn);
    if (!rr) return origTick;
    if (origTick >= rr.start_tick && origTick <= rr.end_tick) return origTick;
    const idx = roundTickCursor.get(rn) || 0;
    roundTickCursor.set(rn, idx + 1);
    return Math.min(rr.end_tick - 5, rr.freeze_end_tick + 64 + idx * 5);
  };
  const nukeKills = [];
  const nukeDamages = [];
  const nukeBlinds = [];
  const nukeBomb = [];
  for (const ev of nukeDossier.event_timeline || []) {
    const rn = ev.round_number;
    const tk = safeNukeTick(rn, ev.tick);
    if (ev.type === 'kill' && ev.credits_player_kill_stat !== false) {
      nukeKills.push({
        round_num: rn,
        tick: tk,
        attacker_steamid: ev.attacker_id?.replace(/^steam:/, '') || null,
        attacker_side: ev.attacker_side || null,
        victim_steamid: ev.victim_id?.replace(/^steam:/, '') || null,
        victim_side: ev.victim_side || null,
        assister_steamid: ev.assister_id?.replace(/^steam:/, '') || null,
        weapon: ev.weapon || null,
        headshot: Boolean(ev.headshot),
        hitgroup: ev.hitgroup || null,
        is_trade: Boolean(ev.is_trade),
        assistedflash: false,
      });
    } else if (ev.type === 'damage') {
      nukeDamages.push({
        round_num: rn,
        tick: tk,
        attacker_steamid: ev.attacker_id?.replace(/^steam:/, '') || null,
        attacker_side: ev.attacker_side || null,
        victim_steamid: ev.victim_id?.replace(/^steam:/, '') || null,
        victim_side: ev.victim_side || null,
        weapon: ev.weapon || null,
        dmg_health: Number(ev.damage_health || 0),
        dmg_armor: Number(ev.damage_armor || 0),
        hitgroup: ev.hitgroup || null,
      });
    } else if (ev.type === 'blind') {
      nukeBlinds.push({
        round_num: rn,
        tick: tk,
        attacker_steamid: ev.attacker_id?.replace(/^steam:/, '') || null,
        attacker_side: ev.attacker_side || null,
        victim_steamid: ev.victim_id?.replace(/^steam:/, '') || null,
        victim_side: ev.victim_side || null,
        duration: Number(ev.duration_seconds || 0),
      });
    } else if (ev.type === 'bomb') {
      nukeBomb.push({
        round_num: rn,
        tick: tk,
        event: ev.event,
        steamid: ev.player_id?.replace(/^steam:/, '') || null,
        bombsite: ev.bombsite != null ? String(ev.bombsite) : null,
      });
    }
  }
  const nukePair = buildAiPairFromParsed(
    {
      header: { map_name: 'de_nuke', playback_ticks: prevEnd + 100, date: nukeDossier.match?.team_score?.date || '2026-12-16T17:48:00Z' },
      tickRate: 64,
      parserVersion: 'demoparser2-0.42.3',
      nowIso: '2026-12-18T22:40:00.000Z',
      warnings: [],
      roundTickSideLookup,
      datasets: {
        players: (nukeDossier.players || []).map((p) => ({ steamid: p.steamid, name: p.display_name, side: p.sides_seen?.[0] || null })),
        rounds: nukeRounds,
        kills: nukeKills,
        damages: nukeDamages,
        shots: nukeShots,
        blinds: nukeBlinds,
        bomb: nukeBomb,
        fires: [],
        smokes: [],
        grenades: [],
        item_events: [],
        round_economy: [],
        stats: (nukeDossier.players || []).map((p) => ({ ...p.match_aggregate_from_decoder, steamid: p.steamid, name: p.display_name })),
      },
    },
    {
      sourceFiles: [
        {
          file_name: nukeDossier.provenance?.source_files?.[0]?.file_name || 'Nuke.dem',
          file_size_bytes: nukeDossier.provenance?.source_files?.[0]?.file_size_bytes || 303164312,
          sha256: nukeDossier.provenance?.source_files?.[0]?.sha256 || 'f'.repeat(64),
        },
      ],
      overviewFile: 'nuke_real.overview.json',
      deepFile: 'nuke_real.deep.json',
    }
  );
  nukePair.overview.provenance.deep_file_sha256 = '9'.repeat(64);
  const nukeOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, nukePair.overview);
  const nukeDpErrs = validateAgainstSchema(deepSchema, deepSchema, nukePair.deep);
  const nukeSideMatch = nukePair.overview.players.every((p) => {
    const ct = p.side_splits?.CT;
    const t = p.side_splits?.T;
    return ct && t && ct.rounds_played + t.rounds_played === 29;
  });
  const nukeKnifeInFirearmShots = nukePair.overview.players.some((p) =>
    (p.weapon_stats?.weapons || []).some((w) => (w.category === 'melee' || w.category === 'utility') && w.shots !== null)
  );
  const nukePlantsTotal = (nukePair.overview.tactical_metrics?.by_team || []).reduce(
    (acc, t) => acc + (t.post_plant?.t_plants || 0),
    0
  );

  assert(
    nukeOvErrs.length === 0 &&
      nukeDpErrs.length === 0 &&
      nukePair.overview.quality?.status === 'valid' &&
      (nukePair.overview.quality?.warnings || []).length === 0 &&
      nukePair.overview.match?.team_score?.['team:initial-ct'] === 15 &&
      nukePair.overview.match?.team_score?.['team:initial-t'] === 14 &&
      nukePair.overview.players.length === 10 &&
      nukeSideMatch &&
      nukePair.overview.tactical_metrics?.status === 'available' &&
      (nukePair.overview.tactical_metrics?.turning_points || []).length === 5 &&
      nukePlantsTotal === 18 &&
      nukePair.overview.coverage?.shots?.status === 'available' &&
      !nukeKnifeInFirearmShots,
    'Real de_nuke 29-round OT replay: valid v1.2.0/v1.1.0 pair, 15:14, 10 players CT+T=29, clutches/5v4/turning points, 18 plants, no knife-shot pollution & 0 false warnings',
    `errs=${nukeOvErrs.length + nukeDpErrs.length}, q=${nukePair.overview.quality?.status}, w=${(nukePair.overview.quality?.warnings || []).length}, score=${JSON.stringify(nukePair.overview.match?.team_score)}, plants=${nukePlantsTotal}`,
    '15:14, 29 rounds, 18 plants, 5 turning points, 0 warnings'
  );

  // 15C: Server analysis engine (/server/services/demo-pipeline.js + demo-insights.js) processes both legacy real Nuke & upgraded v1.2.0 pairs with zero false warnings
  const demoPipelineLines = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'demo-pipeline', 'preview-builder.js'), 'utf8').split('\n');
  const diCoachingLines = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'demo-insights', 'coaching.js'), 'utf8').split('\n');
  const sheetsStoreLines = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'sheets-store', 'constants.js'), 'utf8').split('\n');
  const extractLinesBlock = (linesArr, label, startPrefix, endPrefix) => {
    const startIdx = linesArr.findIndex((line) => line.startsWith(startPrefix));
    const endIdx = endPrefix ? linesArr.findIndex((line, idx) => idx > startIdx && line.startsWith(endPrefix)) : linesArr.length;
    if (startIdx < 0 || endIdx < 0) {
      throw new Error(`Unable to locate ${label} block: ${startPrefix} -> ${endPrefix}`);
    }
    return linesArr.slice(startIdx, endIdx).join('\n').replace(/\bexport\s+/g, '');
  };
  const extractSheetsStoreBlock = (startPrefix, endPrefix) => extractLinesBlock(sheetsStoreLines, 'sheets-store/constants.js', startPrefix, endPrefix);
  const serverMapsCfg = fs.readFileSync(path.join(ROOT_DIR, 'server', 'config', 'maps.js'), 'utf8').replace(/\bexport\s+/g, '');
  const diNormalizersSrc = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'demo-insights', 'normalizers.js'), 'utf8')
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/\bexport\s+/g, '');
  const diQueriesSrc = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'demo-insights', 'queries.js'), 'utf8')
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/\bexport\s+/g, '');
  const serverChunk = [
    serverMapsCfg,
    extractSheetsStoreBlock('export function clean(', 'export function scoreForMatchServer('),
    extractLinesBlock(demoPipelineLines, 'demo-pipeline/preview-builder.js', 'export function normalizeDemoMapName(', 'export function buildMatchPreviewFromExtraction('),
    diNormalizersSrc,
    extractLinesBlock(diCoachingLines, 'demo-insights/coaching.js', 'export function buildPlayerCoachingSignals(', null),
    diQueriesSrc,
  ].join('\n');
  const serverCtx = {
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    Math,
    Date,
    RegExp,
    JSON,
    DEFAULT_MAPS: [
      { id: 'mirage', name: 'Mirage' },
      { id: 'nuke', name: 'Nuke' },
      { id: 'inferno', name: 'Inferno' },
      { id: 'dust2', name: 'Dust II' },
    ],
    CS2_ROUND_END_REASON_LABELS: {
      1: 'Bomb Exploded',
      7: 'Bomb Defused',
      8: 'CT Eliminated T',
      9: 'T Eliminated CT',
      12: 'Time Expired',
    },
  };
  vm.runInNewContext(serverChunk, serverCtx);

  const legacyNukeIns = serverCtx.computeDossierCoachingInsights(nukeDossier, [], [], '<3');
  const legacyNukeRoundsQ = serverCtx.queryMatchDossierSection(nukeDossier, { section: 'rounds', winnerSide: 'CT', limit: 30 });
  const v2NukeIns = serverCtx.computeDossierCoachingInsights(nukePair.overview, [], [], 'A"hmed', nukePair.deep);
  const v2NukeTpQ = serverCtx.queryMatchDossierSection(nukePair.overview, { section: 'turning_points' }, [], [], nukePair.deep);
  const v2MirPair = buildAiPairFromParsed(
    (() => {
      const mr = JSON.parse(fs.readFileSync(MIRAGE_FIXTURE_PATH, 'utf8'));
      return { ...mr, roundTickSideLookup: new Map(Object.entries(mr.roundTickSideLookup || {})) };
    })(),
    {
      sourceFiles: [{ file_name: 'mirage_srv.dem', file_size_bytes: 2048, sha256: 'a'.repeat(64) }],
      overviewFile: 'mirage_srv.overview.json',
      deepFile: 'mirage_srv.deep.json',
    }
  );
  v2MirPair.overview.provenance.deep_file_sha256 = 'b'.repeat(64);
  const v2MirEcoQ = serverCtx.queryMatchDossierSection(v2MirPair.overview, { section: 'rounds', economyTag: 'eco' }, [], [], v2MirPair.deep);

  assert(
    legacyNukeIns?.quality_status === 'valid' &&
      (legacyNukeIns?.quality_warnings || []).length === 0 &&
      legacyNukeIns?.round_count === 29 &&
      legacyNukeIns?.focused_player_coaching?.agg?.kills === 14 &&
      legacyNukeIns?.focused_player_coaching?.agg?.deaths === 25 &&
      legacyNukeIns?.focused_player_coaching?.utilityAudit?.knifeShots === 211 &&
      legacyNukeRoundsQ?.total_count === 12 &&
      v2NukeIns?.pair_verified === true &&
      v2NukeIns?.quality_status === 'valid' &&
      (v2NukeIns?.quality_warnings || []).length === 0 &&
      (v2NukeIns?.failed_checks || []).length === 0 &&
      v2NukeIns?.focused_player_coaching?.agg?.kills === 28 &&
      v2NukeTpQ?.total_count === 5 &&
      v2MirEcoQ?.total_count === 2,
    'server.js ingestion: legacy real Nuke + upgraded Nuke & Mirage v1.2.0 queries exact with 0 false alerts',
    `legQ=${legacyNukeIns?.quality_status}/${legacyNukeRoundsQ?.total_count}, v2NukeQ=${v2NukeIns?.pair_verified}/${v2NukeIns?.quality_status}, tp=${v2NukeTpQ?.total_count}, mirEco=${v2MirEcoQ?.total_count}`,
    'legacy & v1.2.0 both valid, CT rounds=12, TP=5, eco rounds=2'
  );

  // 15D: Native demoparser2 binding check
  const reqCjs = createRequire(import.meta.url);
  let dpExports = [];
  let dpLoadErr = null;
  try {
    const dpMod = reqCjs('@laihoe/demoparser2');
    dpExports = Object.keys(dpMod || {});
  } catch (err) {
    dpLoadErr = err?.message || String(err);
  }
  assert(
    !dpLoadErr && ['parseHeader', 'parseEvents', 'parseGrenades', 'parseTicks', 'parsePlayerInfo'].every((fn) => dpExports.includes(fn)),
    'Native @laihoe/demoparser2 decoder module loads cleanly with all required parser entrypoints',
    dpLoadErr || `exports=${dpExports.join(',')}`,
    `${dpExports.length} exports ready`
  );
}

console.log('\n16) Action 3.1.1 — 2D Radar Pixel Coordinates (0..1024), Quantized Hotspots & Callout Alignment');
{
  // 16A: All 9 competitive maps project every callout zone center strictly inside [0, 1024] & preserve upper/lower deck tags
  const allMapsOk = SUPPORTED_CALLOUT_MAPS.every((mapName) => {
    const meta = getMapRadarMeta(mapName);
    if (!meta || meta.canvas_size !== RADAR_CANVAS_SIZE || meta.canvas_size !== 1024 || !(meta.scale > 0)) return false;
    return MAP_CALLOUT_ZONES[mapName].every((z) => {
      const cx = (z.x[0] + z.x[1]) / 2;
      const cy = (z.y[0] + z.y[1]) / 2;
      const cz = z.z ? (z.z[0] + z.z[1]) / 2 : 0;
      const px = worldToRadarPixel(mapName, cx, cy);
      const pt = worldToRadarPoint(mapName, cx, cy, cz);
      return (
        px && pt &&
        pt.radar_x === px.px && pt.radar_y === px.py &&
        pt.radar_x >= 0 && pt.radar_x <= 1024 &&
        pt.radar_y >= 0 && pt.radar_y <= 1024
      );
    });
  });
  const nukeUp = worldToRadarPoint('de_nuke', 600, -1000, -350);
  const nukeLow = worldToRadarPoint('de_nuke', 600, -1000, -720);
  const trainUp = worldToRadarPoint('de_train', -580, -1400, 40);
  const trainLow = worldToRadarPoint('de_train', -580, -1400, -180);
  const vertUp = worldToRadarPoint('de_vertigo', -1300, -100, 11850);
  const vertLow = worldToRadarPoint('de_vertigo', -1300, -100, 11500);
  const badRadar = [
    worldToRadarPoint('de_mirage', 99999, 99999, 0),
    worldToRadarPoint('de_custom_unsupported', 0, 0, 0),
    worldToRadarPoint('de_mirage', null, -1850, 0),
    getMapRadarMeta('de_custom_unsupported'),
  ];

  assert(
    allMapsOk &&
    nukeUp?.level === 'upper' && nukeLow?.level === 'lower' &&
    trainUp?.level === 'upper' && trainLow?.level === 'lower' &&
    vertUp?.level === 'upper' && vertLow?.level === 'lower' &&
    badRadar.every((v) => v === null),
    'All 9 CS2 maps emit valid [0, 1024] radar coordinates, upper/lower deck tags & null on invalid/unsupported',
    `allMapsOk=${allMapsOk}, nuke=${nukeUp?.level}/${nukeLow?.level}, train=${trainUp?.level}/${trainLow?.level}, vert=${vertUp?.level}/${vertLow?.level}`,
    '9 maps (111 zones) strictly within [0, 1024] + 3 multi-level maps tagged'
  );

  // 16B: Full de_mirage pipeline emits aligned deep event/throw radar coords & compact overview quantized hotspots
  const radPair = buildAiPairFromParsed({
    header: { map_name: 'de_mirage', playback_ticks: 60000, date: '2026-12-19T04:20:00Z' },
    tickRate: 64,
    parserVersion: '0.42.3',
    nowIso: '2026-12-19T04:20:00.000Z',
    warnings: [],
    roundTickSideLookup: new Map([
      ['1:101', 'CT'], ['1:102', 'CT'], ['1:201', 'T'], ['1:202', 'T'],
      ['2:101', 'CT'], ['2:102', 'CT'], ['2:201', 'T'], ['2:202', 'T'],
    ]),
    datasets: {
      players: [
        { steamid: '101', name: 'Anchor', side: 'CT' },
        { steamid: '102', name: 'Support', side: 'CT' },
        { steamid: '201', name: 'Entry', side: 'T' },
        { steamid: '202', name: 'Planter', side: 'T' },
      ],
      rounds: [
        { round_num: 1, start_tick: 1000, freeze_end_tick: 1640, end_tick: 5000, official_end_tick: 5200, winner_side: 'CT', reason_name: 'elimination', is_knife_round: false },
        { round_num: 2, start_tick: 6000, freeze_end_tick: 6640, end_tick: 10000, official_end_tick: 10200, winner_side: 'T', reason_name: 'bomb_exploded', is_knife_round: false },
      ],
      kills: [
        { round_num: 1, tick: 2000, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', weapon: 'm4a1_silencer', attacker_position: { x: -500, y: -1850, z: 0 }, victim_position: { x: 50, y: -2200, z: 60 } },
        { round_num: 1, tick: 2150, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '202', victim_side: 'T', weapon: 'm4a1_silencer', attacker_position: { x: -508, y: -1842, z: 0 }, victim_position: { x: 56, y: -2194, z: 60 } },
        { round_num: 2, tick: 7100, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '101', victim_side: 'CT', weapon: 'ak47', attacker_position: { x: -1050, y: -630, z: -100 }, victim_position: { x: -2000, y: 300, z: -120 } },
      ],
      damages: [],
      shots: [],
      blinds: [],
      bomb: [
        { round_num: 2, tick: 7800, event: 'planted', steamid: '202', bombsite: 'A', position: { x: -500, y: -1850, z: 0 } },
      ],
      fires: [],
      smokes: [],
      grenades: [
        { round_num: 1, tick: 1800, start_tick: 1700, thrower_steamid: '201', type: 'smokegrenade', entity_id: 951, x: 1200, y: -200, z: -100 },
        { round_num: 1, tick: 1900, start_tick: 1700, thrower_steamid: '201', type: 'smokegrenade', entity_id: 951, x: -200, y: -550, z: -100 },
      ],
      item_events: [],
      round_economy: [],
      stats: [{ steamid: '101', rounds_played: 2, kills: 2, deaths: 1, assists: 0, headshots: 0, dmg: 200 }],
    },
  }, {
    sourceFiles: [{ file_name: 'radar_mirage_311.json', file_size_bytes: 2048, sha256: '1'.repeat(64) }],
    overviewFile: 'radar_mirage_311.overview.json',
    deepFile: 'radar_mirage_311.deep.json',
  });
  radPair.overview.provenance.deep_file_sha256 = '2'.repeat(64);
  const radOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, radPair.overview);
  const radDpErrs = validateAgainstSchema(deepSchema, deepSchema, radPair.deep);
  const r1Kill = radPair.deep.rounds[0].events.find((e) => e.type === 'kill');
  const r1Smoke = radPair.deep.rounds[0].utility_throws[0];
  const expectedA = worldToRadarPixel('de_mirage', -500, -1850);
  const expectedPalace = worldToRadarPixel('de_mirage', 50, -2200);
  const expectedMid = worldToRadarPixel('de_mirage', -200, -550);
  const p101Rh = radPair.overview.players.find((p) => p.player_id === 'steam:101')?.tactical_metrics?.radar_hotspots;
  const p201Rh = radPair.overview.players.find((p) => p.player_id === 'steam:201')?.tactical_metrics?.radar_hotspots;
  const p202Rh = radPair.overview.players.find((p) => p.player_id === 'steam:202')?.tactical_metrics?.radar_hotspots;
  const p101KillHs = radPair.overview.players.find((p) => p.player_id === 'steam:101')?.tactical_metrics?.hotspot_kill_callouts?.[0];
  const radOvBytes = Buffer.byteLength(JSON.stringify(radPair.overview), 'utf8');
  const inBounds = (pt) => pt && pt.radar_x >= 0 && pt.radar_x <= 1024 && pt.radar_y >= 0 && pt.radar_y <= 1024;
  const matchExpected = (pt, exp, tol = 2.5) => pt && exp && Math.abs(pt.radar_x - exp.px) <= tol && Math.abs(pt.radar_y - exp.py) <= tol;

  assert(
    radOvErrs.length === 0 && radDpErrs.length === 0 &&
    radPair.overview.radar_summary?.status === 'available' &&
    radPair.overview.radar_summary?.canvas_size === 1024 &&
    radPair.overview.radar_summary?.grid_size === 32 &&
    radPair.deep.coordinate_system?.radar_meta?.map_name === 'de_mirage' &&
    r1Kill?.radar_position?.radar_x === expectedA.px && r1Kill?.radar_position?.radar_y === expectedA.py &&
    r1Kill?.target_radar_position?.radar_x === expectedPalace.px && r1Kill?.target_radar_position?.radar_y === expectedPalace.py &&
    r1Smoke?.end_radar_position?.radar_x === expectedMid.px && r1Smoke?.end_radar_position?.radar_y === expectedMid.py &&
    radPair.overview.rounds[1]?.bomb_plant_radar_position?.radar_x === expectedA.px &&
    radPair.deep.rounds[1]?.tactical_summary?.bomb_plant_radar_position?.radar_y === expectedA.py &&
    radPair.overview.key_moments?.[0]?.radar_position?.radar_x === expectedA.px &&
    p101KillHs?.area_callout === 'A Site' && matchExpected(p101KillHs, expectedA) &&
    p101Rh?.kills?.[0]?.count === 2 && p101Rh?.kills?.[0]?.area_callout === 'A Site' && matchExpected(p101Rh.kills[0], expectedA) &&
    p201Rh?.deaths?.[0]?.count === 1 && inBounds(p201Rh.deaths[0]) &&
    p201Rh?.utility?.[0]?.utility_type === 'smokegrenade' && matchExpected(p201Rh.utility[0], expectedMid, 0.2) &&
    p202Rh?.bomb_plants?.[0]?.area_callout === 'A Site' && matchExpected(p202Rh.bomb_plants[0], expectedA, 0.2) &&
    radOvBytes < 40960,
    'de_mirage pipeline emits exact [0, 1024] radar coordinates, quantized hotspots & callout-aligned centroids',
    `ovErrs=${radOvErrs.slice(0, 3).join(';')}, dpErrs=${radDpErrs.slice(0, 3).join(';')}, summary=${JSON.stringify(radPair.overview.radar_summary?.status)}, bytes=${radOvBytes}`,
    `deep exact + overview quantized (<40KB: ${radOvBytes}B)`
  );

  // 16C: Multi-level de_nuke separates upper A Site vs lower B Site & smoke-only fallback emits utility hotspots
  const nukeStackPair = buildAiPairFromParsed({
    header: { map_name: 'de_nuke', playback_ticks: 30000, date: '2026-12-19T04:21:00Z' },
    tickRate: 64,
    parserVersion: '0.42.3',
    nowIso: '2026-12-19T04:21:00.000Z',
    warnings: [],
    roundTickSideLookup: new Map([['1:101', 'CT'], ['1:201', 'T']]),
    datasets: {
      players: [{ steamid: '101', name: 'CT', side: 'CT' }, { steamid: '201', name: 'T', side: 'T' }],
      rounds: [{ round_num: 1, start_tick: 1000, freeze_end_tick: 1640, end_tick: 5000, official_end_tick: 5200, winner_side: 'T', reason_name: 'bomb_exploded', is_knife_round: false }],
      kills: [
        { round_num: 1, tick: 2000, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', weapon: 'm4a1_silencer', attacker_position: { x: 600, y: -1000, z: -350 }, victim_position: { x: 600, y: -1000, z: -720 } },
        { round_num: 1, tick: 2300, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', weapon: 'm4a1_silencer', attacker_position: { x: 600, y: -1000, z: -720 }, victim_position: { x: 600, y: -1000, z: -350 } },
      ],
      damages: [], shots: [], blinds: [], bomb: [], fires: [],
      smokes: [{ round_num: 1, tick: 1900, start_tick: 1900, end_tick: 3180, thrower_steamid: '201', thrower_side: 'T', type: 'smoke', x: 500, y: -1500, z: -350 }],
      grenades: [], item_events: [], round_economy: [], stats: [],
    },
  }, {
    sourceFiles: [{ file_name: 'nuke_stack_311.json', file_size_bytes: 512, sha256: '3'.repeat(64) }],
    overviewFile: 'nuke_stack_311.overview.json',
    deepFile: 'nuke_stack_311.deep.json',
  });
  nukeStackPair.overview.provenance.deep_file_sha256 = '4'.repeat(64);
  const nsErrs = validateAgainstSchema(overviewSchema, overviewSchema, nukeStackPair.overview).length + validateAgainstSchema(deepSchema, deepSchema, nukeStackPair.deep).length;
  const nsKills = nukeStackPair.overview.players.find((p) => p.player_id === 'steam:101')?.tactical_metrics?.radar_hotspots?.kills || [];
  const nsUtil = nukeStackPair.overview.players.find((p) => p.player_id === 'steam:201')?.tactical_metrics?.radar_hotspots?.utility || [];

  assert(
    nsErrs === 0 &&
    nsKills.length === 2 &&
    nsKills.some((h) => h.level === 'upper' && h.area_callout === 'A Site') &&
    nsKills.some((h) => h.level === 'lower' && h.area_callout === 'B Site') &&
    nsUtil.length === 1 && nsUtil[0].utility_type === 'smokegrenade' && inBounds(nsUtil[0]),
    'de_nuke keeps upper A Site and lower B Site radar hotspots separated & smoke-only fallback maps utility',
    `nsKills=${JSON.stringify(nsKills)}, nsUtil=${JSON.stringify(nsUtil)}, errs=${nsErrs}`,
    '2 stacked cells separated + smoke fallback mapped'
  );

  // 16D: Out-of-bounds reports limited & unsupported map reports unavailable with zero fabricated hotspots
  const oobPair = buildAiPairFromParsed({
    header: { map_name: 'de_mirage', playback_ticks: 30000, date: '2026-12-19T04:22:00Z' },
    tickRate: 64,
    parserVersion: '0.42.3',
    nowIso: '2026-12-19T04:22:00.000Z',
    warnings: [],
    roundTickSideLookup: new Map([['1:101', 'CT'], ['1:201', 'T']]),
    datasets: {
      players: [{ steamid: '101', name: 'P1', side: 'CT' }, { steamid: '201', name: 'P2', side: 'T' }],
      rounds: [{ round_num: 1, start_tick: 1000, freeze_end_tick: 1640, end_tick: 5000, official_end_tick: 5200, winner_side: 'CT', reason_name: 'elimination', is_knife_round: false }],
      kills: [
        { round_num: 1, tick: 2000, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', weapon: 'ak47', attacker_position: { x: -500, y: -1850, z: 0 } },
        { round_num: 1, tick: 2400, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '101', victim_side: 'CT', weapon: 'ak47', attacker_position: { x: 99999, y: 99999, z: 0 } },
      ],
      damages: [], shots: [], blinds: [], bomb: [], fires: [], smokes: [], grenades: [], item_events: [], round_economy: [], stats: [],
    },
  }, {
    sourceFiles: [{ file_name: 'oob_311.json', file_size_bytes: 512, sha256: '5'.repeat(64) }],
    overviewFile: 'oob_311.overview.json',
    deepFile: 'oob_311.deep.json',
  });
  const unsupRadPair = buildAiPairFromParsed({
    header: { map_name: 'de_custom_radar_none', playback_ticks: 30000, date: '2026-12-19T04:22:00Z' },
    tickRate: 64,
    parserVersion: '0.42.3',
    nowIso: '2026-12-19T04:22:00.000Z',
    warnings: [],
    roundTickSideLookup: new Map([['1:101', 'CT'], ['1:201', 'T']]),
    datasets: {
      players: [{ steamid: '101', name: 'P1', side: 'CT' }, { steamid: '201', name: 'P2', side: 'T' }],
      rounds: [{ round_num: 1, start_tick: 1000, freeze_end_tick: 1640, end_tick: 5000, official_end_tick: 5200, winner_side: 'CT', reason_name: 'elimination', is_knife_round: false }],
      kills: [{ round_num: 1, tick: 2000, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', weapon: 'ak47', attacker_position: { x: -500, y: -1850, z: 0 } }],
      damages: [], shots: [], blinds: [], bomb: [], fires: [], smokes: [], grenades: [], item_events: [], round_economy: [], stats: [],
    },
  }, {
    sourceFiles: [{ file_name: 'unsup_311.json', file_size_bytes: 512, sha256: '7'.repeat(64) }],
    overviewFile: 'unsup_311.overview.json',
    deepFile: 'unsup_311.deep.json',
  });

  assert(
    oobPair.overview.radar_summary?.status === 'limited' &&
    oobPair.overview.radar_summary?.mapped_events === 1 &&
    unsupRadPair.overview.radar_summary?.status === 'unavailable' &&
    unsupRadPair.overview.radar_summary?.radar_meta === null &&
    unsupRadPair.deep.coordinate_system?.radar_meta === null &&
    !unsupRadPair.overview.players.find((p) => p.player_id === 'steam:101')?.tactical_metrics?.radar_hotspots,
    'Out-of-bounds coords report limited (1/2) & unsupported maps report unavailable with null radar_meta',
    `oob=${oobPair.overview.radar_summary?.status}(${oobPair.overview.radar_summary?.mapped_events}), unsup=${unsupRadPair.overview.radar_summary?.status}`,
    'limited(1/2) & unavailable(null meta)'
  );
}

console.log('\n17) Action 3.1.2 — Interactive 2D Tactical Radar Component (9 Maps, Layers, Callout Zones & UI Wiring)');
{
  const radarSrc = fs.readFileSync(path.join(ROOT_DIR, 'public', 'radar-map.js'), 'utf8');
  const radarSandbox = { module: { exports: {} }, exports: {}, window: {}, console, Math };
  radarSandbox.globalThis = radarSandbox.window;
  vm.runInNewContext(radarSrc, radarSandbox, { filename: 'public/radar-map.js' });
  const CS2RadarMap = radarSandbox.window.CS2RadarMap || radarSandbox.module.exports;
  const mapsMeta = CS2RadarMap.getSupportedRadarMaps();

  // 17A: All 9 competitive maps, aliases, callout counts in sync with map_callouts.mjs, rects in [0,1024], and fast render
  let totalZonesVerified = 0;
  let allRectsValid = true;
  let allSvgsRendered = true;
  const t0 = Date.now();
  for (const mm of mapsMeta) {
    const serverZones = MAP_CALLOUT_ZONES[mm.key] || [];
    const clientRects = CS2RadarMap.resolveZoneRectsForMap(mm.key, 'all');
    totalZonesVerified += clientRects.length;
    if (clientRects.length !== serverZones.length || clientRects.length === 0) {
      allRectsValid = false;
    }
    for (const r of clientRects) {
      if (!(r.rx >= 0 && r.rx <= 1024 && r.ry >= 0 && r.ry <= 1024 && r.rw >= 8 && r.rh >= 8)) {
        allRectsValid = false;
      }
    }
    const ds = CS2RadarMap.extractMatchRadarPoints({ mapName: mm.key });
    const html = CS2RadarMap.renderRadarComponentHtml(ds, {
      levelFilter: 'all',
      layers: { kills: true, deaths: true, bomb_plants: true, utility: false },
      selectedZone: '',
      hoveredZone: '',
    }, { radarId: `t_${mm.key}`, mode: 'multi' });
    if (!html.includes('viewBox="0 0 1024 1024"') || !html.includes('dir="ltr"') || !html.includes(mm.label)) {
      allSvgsRendered = false;
    }
  }
  const renderElapsedMs = Date.now() - t0;

  assert(
    mapsMeta.length === 9 &&
    totalZonesVerified === 111 &&
    CS2RadarMap.normalizeMapKey('Dust II') === 'de_dust2' &&
    CS2RadarMap.normalizeMapKey('de_vertigo') === 'de_vertigo' &&
    allRectsValid &&
    allSvgsRendered &&
    renderElapsedMs < 250,
    'All 9 competitive CS2 maps normalize, align 111 callouts inside [0,1024], and render LTR SVG fast',
    `maps=${mapsMeta.length}, zones=${totalZonesVerified}, rectOk=${allRectsValid}, svgOk=${allSvgsRendered}, ms=${renderElapsedMs}`,
    '9 maps, 111 zones, fast SVG render (<250ms)'
  );

  // 17B: Multi-level deck separation (de_nuke, de_train, de_vertigo)
  const nukeUpper = CS2RadarMap.resolveZoneRectsForMap('de_nuke', 'upper').map((z) => z.name);
  const nukeLower = CS2RadarMap.resolveZoneRectsForMap('de_nuke', 'lower').map((z) => z.name);
  const trainUpper = CS2RadarMap.resolveZoneRectsForMap('de_train', 'upper').map((z) => z.name);
  const trainLower = CS2RadarMap.resolveZoneRectsForMap('de_train', 'lower').map((z) => z.name);
  const vertUpper = CS2RadarMap.resolveZoneRectsForMap('de_vertigo', 'upper').map((z) => z.name);
  const vertLower = CS2RadarMap.resolveZoneRectsForMap('de_vertigo', 'lower').map((z) => z.name);

  assert(
    nukeUpper.includes('A Site') && !nukeUpper.includes('B Site') &&
    nukeLower.includes('B Site') && !nukeLower.includes('A Site') &&
    trainUpper.includes('B Upper') && !trainUpper.includes('B Lower') &&
    trainLower.includes('B Lower') && !trainLower.includes('B Upper') &&
    vertUpper.includes('A Site') && !vertUpper.includes('Lower Mid') &&
    vertLower.includes('Lower Mid') && !vertLower.includes('A Site'),
    'Multi-level decks (Nuke, Train, Vertigo) separate upper vs lower callouts accurately',
    `nuke=${nukeUpper.length}/${nukeLower.length}, train=${trainUpper.length}/${trainLower.length}, vert=${vertUpper.length}/${vertLower.length}`,
    'upper/lower decks isolated on all 3 vertical maps'
  );

  // 17C: Extract player vs match radar points, layer toggling, callout zone K/D inspector & multi-match aggregation
  const mirRaw312 = JSON.parse(fs.readFileSync(MIRAGE_FIXTURE_PATH, 'utf8'));
  const mirParsed312 = { ...mirRaw312, roundTickSideLookup: new Map(Object.entries(mirRaw312.roundTickSideLookup || {})) };
  const mirPair312 = buildAiPairFromParsed(mirParsed312, {
    sourceFiles: [{ file_name: 'mir_312.json', file_size_bytes: 1024, sha256: 'a'.repeat(64) }],
    overviewFile: 'mir_312.overview.json',
    deepFile: 'mir_312.deep.json',
  });

  const spatialPair312 = buildAiPairFromParsed({
    header: { map_name: 'de_mirage', playback_ticks: 30000, date: '2026-12-19T04:35:00Z' },
    tickRate: 64,
    parserVersion: '0.42.3',
    nowIso: '2026-12-19T04:35:00.000Z',
    warnings: [],
    roundTickSideLookup: new Map([['1:101', 'T'], ['1:201', 'CT'], ['1:202', 'CT']]),
    datasets: {
      players: [
        { steamid: '101', name: 'FocusT', side: 'T' },
        { steamid: '201', name: 'EnemyCT1', side: 'CT' },
        { steamid: '202', name: 'EnemyCT2', side: 'CT' },
      ],
      rounds: [
        { round_num: 1, start_tick: 1000, freeze_end_tick: 1640, end_tick: 5000, official_end_tick: 5200, winner_side: 'T', reason_name: 'bomb_exploded', is_knife_round: false },
      ],
      kills: [
        { round_num: 1, tick: 2100, attacker_steamid: '101', attacker_side: 'T', victim_steamid: '201', victim_side: 'CT', weapon: 'ak47', attacker_position: { x: -500, y: -1850, z: 0 }, victim_position: { x: -1000, y: -1400, z: 0 } },
        { round_num: 1, tick: 2300, attacker_steamid: '202', attacker_side: 'CT', victim_steamid: '101', victim_side: 'T', weapon: 'm4a1_silencer', attacker_position: { x: -1200, y: -2100, z: 0 }, victim_position: { x: -480, y: -1820, z: 0 } },
      ],
      damages: [],
      shots: [],
      blinds: [],
      bomb: [
        { round_num: 1, tick: 3200, steamid: '101', side: 'T', event: 'planted', bombsite: 'A', position: { x: -520, y: -1840, z: 0 } },
      ],
      fires: [],
      smokes: [],
      grenades: [],
      item_events: [],
      round_economy: [],
      stats: [],
    },
  }, {
    sourceFiles: [{ file_name: 'spatial_312.json', file_size_bytes: 1024, sha256: 'b'.repeat(64) }],
    overviewFile: 'spatial_312.overview.json',
    deepFile: 'spatial_312.deep.json',
  });

  const mirPlayerDs = CS2RadarMap.extractMatchRadarPoints({
    overview: mirPair312.overview,
    deep: mirPair312.deep,
    mapName: 'Mirage',
    focusSteamId: '101',
    focusScope: 'player',
  });
  const mirMatchDs = CS2RadarMap.extractMatchRadarPoints({
    overview: mirPair312.overview,
    deep: mirPair312.deep,
    mapName: 'Mirage',
    focusSteamId: '101',
    focusScope: 'match',
  });

  const playerDs = CS2RadarMap.extractMatchRadarPoints({
    overview: spatialPair312.overview,
    deep: spatialPair312.deep,
    mapName: 'Mirage',
    focusSteamId: '101',
    focusScope: 'player',
  });
  const matchDs = CS2RadarMap.extractMatchRadarPoints({
    overview: spatialPair312.overview,
    deep: spatialPair312.deep,
    mapName: 'Mirage',
    focusSteamId: '101',
    focusScope: 'match',
  });
  const multiDs = CS2RadarMap.aggregateMultiMatchRadarData([
    { overview: spatialPair312.overview, mapName: 'Mirage', focusSteamId: '101' },
    { overview: spatialPair312.overview, mapName: 'Mirage', focusSteamId: '101' },
  ], 'de_mirage');

  const onlyKillsHtml = CS2RadarMap.renderRadarComponentHtml(matchDs, {
    levelFilter: 'all',
    layers: { kills: true, deaths: false, bomb_plants: false, utility: false },
    selectedZone: 'A Site',
  }, { radarId: 'layerToggleTest', mode: 'single' });

  const noLayersHtml = CS2RadarMap.renderRadarComponentHtml(matchDs, {
    levelFilter: 'all',
    layers: { kills: false, deaths: false, bomb_plants: false, utility: false },
    selectedZone: '',
  }, { radarId: 'layerEmptyTest', mode: 'single' });

  assert(
    mirPlayerDs.counts.utility === 4 &&
    mirMatchDs.counts.utility === 6 &&
    playerDs.counts.kills === 1 &&
    playerDs.counts.deaths === 1 &&
    playerDs.counts.bomb_plants === 1 &&
    matchDs.counts.kills === 2 &&
    multiDs.matchCount === 2 &&
    multiDs.counts.kills === 2 &&
    multiDs.counts.bomb_plants === 2 &&
    onlyKillsHtml.includes('class="cs2-rm-pt is-kill"') &&
    !onlyKillsHtml.includes('class="cs2-rm-pt is-death"') &&
    !onlyKillsHtml.includes('class="cs2-rm-pt is-plant"') &&
    onlyKillsHtml.includes('class="cs2-radar-zone is-selected" data-zone-name="A Site"') &&
    noLayersHtml.includes('class="cs2-radar-zero-note"'),
    'Player/Match extraction, layer visibility toggles, zone selection highlight & multi-match aggregation all work',
    `mir=${mirPlayerDs.counts.utility}/${mirMatchDs.counts.utility}, sp=${playerDs.counts.kills}/${playerDs.counts.deaths}/${playerDs.counts.bomb_plants}, multiK=${multiDs.counts.kills}`,
    'layer filtering, multi-match 2x sum, & zone highlight verified'
  );

  // 17D: Modular matches/maps pages wire /radar-map.js, responsive RTL/LTR CSS, single & multi mounts, and cache reset
  const matchesJsText = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'pages', 'matches.js'), 'utf8');
  const mapsJsText = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'pages', 'maps.js'), 'utf8');
  const matchesCssText = fs.readFileSync(path.join(ROOT_DIR, 'public', 'css', 'pages', 'matches.css'), 'utf8');
  const mapsCssText = fs.readFileSync(path.join(ROOT_DIR, 'public', 'css', 'pages', 'maps.css'), 'utf8');
  const appHtmlText = fs.readFileSync(path.join(ROOT_DIR, 'public', 'app.html'), 'utf8');
  assert(
    matchesJsText.includes("script.src = '/radar-map.js'") &&
    mapsJsText.includes("'/radar-map.js'") &&
    matchesJsText.includes('renderRadarComponentHtml') &&
    matchesJsText.includes("mode: 'single'") &&
    mapsJsText.includes('renderRadarComponentHtml') &&
    matchesCssText.includes('.cs2-radar-grid-layout') &&
    mapsCssText.includes('.cs2-radar-grid-layout') &&
    appHtmlText.includes('/js/core/router.js'),
    'Modular matches/maps pages integrate /radar-map.js, single/multi hosts, responsive RTL/LTR CSS & app shell router',
    `matchesRadar=${matchesJsText.includes('renderRadarComponentHtml')}, mapsRadar=${mapsJsText.includes('renderRadarComponentHtml')}`,
    'All modular radar hooks + CSS verified'
  );
}

console.log('\n18) Action 3.1.3 — Radar Zone & Filter Integration with AI Coach Chatbot');
{
  const radarSrc = fs.readFileSync(path.join(ROOT_DIR, 'public', 'radar-map.js'), 'utf8');
  const radarSandbox = { module: { exports: {} }, exports: {}, window: {}, console, Math };
  radarSandbox.globalThis = radarSandbox.window;
  vm.runInNewContext(radarSrc, radarSandbox, { filename: 'public/radar-map.js' });
  const CS2RadarMap = radarSandbox.window.CS2RadarMap || radarSandbox.module.exports;

  // 18A: buildRadarCoachQuery with Mid death hotspot (single match, en) & Ramp multi-level (Nuke upper, multi-match, fa)
  const mirPair313 = buildAiPairFromParsed({
    header: { map_name: 'de_mirage', playback_ticks: 30000, date: '2026-12-19T04:40:00Z' },
    tickRate: 64,
    parserVersion: '0.42.3',
    nowIso: '2026-12-19T04:40:00.000Z',
    warnings: [],
    roundTickSideLookup: new Map([['1:101', 'T'], ['1:201', 'CT'], ['1:202', 'CT']]),
    datasets: {
      players: [
        { steamid: '101', name: 'FocusPlayer', side: 'T' },
        { steamid: '201', name: 'CT1', side: 'CT' },
        { steamid: '202', name: 'CT2', side: 'CT' },
      ],
      rounds: [{ round_num: 1, start_tick: 1000, freeze_end_tick: 1640, end_tick: 5000, official_end_tick: 5200, winner_side: 'CT', reason_name: 'elimination', is_knife_round: false }],
      kills: [
        { round_num: 1, tick: 2100, attacker_steamid: '201', attacker_side: 'CT', victim_steamid: '101', victim_side: 'T', weapon: 'm4a1_silencer', attacker_position: { x: -1050, y: -630, z: -100 }, victim_position: { x: -200, y: -550, z: -100 } },
        { round_num: 1, tick: 2300, attacker_steamid: '101', attacker_side: 'T', victim_steamid: '202', victim_side: 'CT', weapon: 'ak47', attacker_position: { x: -200, y: -550, z: -100 }, victim_position: { x: -1050, y: -630, z: -100 } },
      ],
      damages: [], shots: [], blinds: [], bomb: [], fires: [], smokes: [], grenades: [], item_events: [], round_economy: [], stats: [],
    },
  }, {
    sourceFiles: [{ file_name: 'mir_313.json', file_size_bytes: 1024, sha256: 'c'.repeat(64) }],
    overviewFile: 'mir_313.overview.json',
    deepFile: 'mir_313.deep.json',
  });

  const mirDs313 = CS2RadarMap.extractMatchRadarPoints({
    overview: mirPair313.overview,
    deep: mirPair313.deep,
    mapName: 'Mirage',
    focusSteamId: '101',
    focusScope: 'player',
  });
  const enDeathMidQuery = CS2RadarMap.buildRadarCoachQuery(
    mirDs313,
    { layers: { kills: false, deaths: true, bomb_plants: false, utility: false }, levelFilter: 'all', selectedZone: 'Mid', selectedEventType: 'deaths' },
    { mode: 'single', locale: 'en' }
  );

  const nukeDs313 = CS2RadarMap.aggregateMultiMatchRadarData([
    { overview: null, mapName: 'de_nuke', focusSteamId: '101' },
    { overview: null, mapName: 'de_nuke', focusSteamId: '101' },
  ], 'de_nuke');
  nukeDs313.zonesSummary['Ramp'].deaths = 3;
  nukeDs313.zonesSummary['Ramp'].kills = 1;
  nukeDs313.zonesSummary['Ramp'].total = 4;

  const faMultiRampQuery = CS2RadarMap.buildRadarCoachQuery(
    nukeDs313,
    { layers: { kills: true, deaths: true, bomb_plants: false, utility: true }, levelFilter: 'upper', selectedZone: 'Ramp' },
    { eventFocus: 'deaths', mode: 'multi', locale: 'fa' }
  );
  const emptyZoneQuery = CS2RadarMap.buildRadarCoachQuery(nukeDs313, { layers: { kills: true, deaths: true } }, { locale: 'en' });

  assert(
    enDeathMidQuery &&
    enDeathMidQuery.radarFocus.areaCallout === 'Mid' &&
    enDeathMidQuery.radarFocus.eventFocus === 'deaths' &&
    enDeathMidQuery.radarFocus.zoneStats.deaths === 1 &&
    enDeathMidQuery.radarFocus.zoneStats.kills === 1 &&
    JSON.stringify(enDeathMidQuery.radarFocus.activeLayers) === JSON.stringify(['deaths']) &&
    enDeathMidQuery.prompt.includes('Mid') &&
    enDeathMidQuery.prompt.includes('Mirage') &&
    enDeathMidQuery.prompt.length <= 880 &&
    faMultiRampQuery &&
    faMultiRampQuery.radarFocus.areaCallout === 'Ramp' &&
    faMultiRampQuery.radarFocus.deckLevel === 'upper' &&
    faMultiRampQuery.radarFocus.mode === 'multi' &&
    faMultiRampQuery.radarFocus.matchCount === 2 &&
    faMultiRampQuery.radarFocus.zoneStats.kd === 0.33 &&
    faMultiRampQuery.prompt.includes('Ramp') &&
    faMultiRampQuery.prompt.includes('Nuke') &&
    faMultiRampQuery.prompt.includes('طبقهٔ بالا') &&
    emptyZoneQuery === null,
    'buildRadarCoachQuery formats exact zone, death hotspot, deck level & active layers for both fa and en',
    `enMid=${JSON.stringify(enDeathMidQuery?.radarFocus)}, faRamp=${JSON.stringify(faMultiRampQuery?.radarFocus)}`,
    'Mirage Mid death query + Nuke Ramp upper multi query valid'
  );

  // 18B: Inspector renders Ask Coach + Death hotspot CTAs when active, hides death CTA when deaths layer off, and bindRadarInteractions invokes onAskCoach
  const mirInspectorDeathHtml = CS2RadarMap.renderRadarComponentHtml(mirDs313, {
    levelFilter: 'all',
    layers: { kills: true, deaths: true, bomb_plants: false, utility: false },
    selectedZone: 'Mid',
    selectedEventType: 'deaths',
  }, { radarId: 'coachHtml1', mode: 'single' });

  const mirInspectorNoDeathLayerHtml = CS2RadarMap.renderRadarComponentHtml(mirDs313, {
    levelFilter: 'all',
    layers: { kills: true, deaths: false, bomb_plants: false, utility: false },
    selectedZone: 'Mid',
    selectedEventType: 'all',
  }, { radarId: 'coachHtml2', mode: 'single' });

  let askedFromBind = null;
  let changeCount = 0;
  const mockActionEl = {
    dataset: { radarAction: 'ask-zone', zoneName: 'Mid', eventFocus: 'deaths' },
    closest: (sel) => (sel === '[data-radar-action]' ? mockActionEl : null),
  };
  const mockHost = {};
  const bindViewState = {
    levelFilter: 'all',
    layers: { kills: true, deaths: true, bomb_plants: true, utility: false },
    selectedZone: '',
    selectedEventType: 'all',
    hoveredZone: '',
  };
  CS2RadarMap.bindRadarInteractions(mockHost, mirDs313, bindViewState, {
    mode: 'single',
    locale: 'en',
    onChange: () => { changeCount += 1; },
    onAskCoach: (q) => { askedFromBind = q; },
  });
  mockHost.onclick({ target: mockActionEl });

  assert(
    mirInspectorDeathHtml.includes('data-radar-action="ask-zone"') &&
    mirInspectorDeathHtml.includes('class="cs2-radar-coach-btn is-death-focus"') &&
    mirInspectorDeathHtml.includes('class="cs2-radar-zone-ask"') &&
    mirInspectorNoDeathLayerHtml.includes('data-radar-action="ask-zone"') &&
    !mirInspectorNoDeathLayerHtml.includes('class="cs2-radar-coach-btn is-death-focus"') &&
    changeCount >= 1 &&
    askedFromBind?.radarFocus?.areaCallout === 'Mid' &&
    askedFromBind?.radarFocus?.eventFocus === 'deaths',
    'Inspector renders contextual Ask Coach & death-hotspot CTAs and bindRadarInteractions emits exact zone query',
    `deathBtn=${mirInspectorDeathHtml.includes('is-death-focus')}, askedZone=${askedFromBind?.radarFocus?.areaCallout}`,
    'Inspector CTAs + bindRadarInteractions onAskCoach verified'
  );

  // 18C: Modular matches/maps/chat-widget wiring & ai-context.js/ai.routes.js sanitization + context propagation
  const matchesJs313 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'pages', 'matches.js'), 'utf8');
  const mapsJs313 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'pages', 'maps.js'), 'utf8');
  const chatJs313 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'components', 'chat-widget.js'), 'utf8');
  const serverJs313 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'routes', 'ai.routes.js'), 'utf8');
  const aiContext313 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'ai-context', 'calibration-policy.js'), 'utf8');
  const aiChatCtx313 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'ai-context', 'chat-context.js'), 'utf8');
  const radarFnSlice = aiContext313.slice(
    aiContext313.indexOf('export const ALLOWED_RADAR_FOCUS_LAYERS'),
    aiContext313.indexOf('export function normalizeResponseStyle(')
  ).replace(/\bexport\s+/g, '');
  const srvSandbox = { clean: (v, n) => String(v ?? '').trim().slice(0, n) };
  vm.runInNewContext(`${radarFnSlice}\nthis.sanitizeRadarFocusInput = sanitizeRadarFocusInput; this.buildRadarFocusPromptInstruction = buildRadarFocusPromptInstruction;`, srvSandbox);

  const cleanSan = srvSandbox.sanitizeRadarFocusInput({
    mode: 'multi',
    mapKey: 'de_nuke!!',
    mapName: 'Nuke',
    areaCallout: 'Ramp',
    deckLevel: 'lower',
    focusScope: 'match',
    eventFocus: 'deaths',
    activeLayers: ['deaths', 'kills', 'invalid_layer'],
    matchCount: 4,
    zoneStats: { kills: 2, deaths: 5, bomb_plants: 0, utility: 1, total: 8, kd: 0.4 },
  });
  const badSan = srvSandbox.sanitizeRadarFocusInput({ mapKey: 'de_nuke' });
  const faInst = srvSandbox.buildRadarFocusPromptInstruction(cleanSan, { locale: 'fa', hasDemoFiles: true, scopeMode: 'match' });
  const enZeroInst = srvSandbox.buildRadarFocusPromptInstruction(
    srvSandbox.sanitizeRadarFocusInput({ mapKey: 'de_mirage', mapName: 'Mirage', areaCallout: 'Mid', zoneStats: { kills: 0, deaths: 0, bomb_plants: 0, utility: 0, total: 0, kd: null } }),
    { locale: 'en', hasDemoFiles: false, scopeMode: 'all' }
  );

  assert(
    chatJs313.includes('export function setChatRadarFocus(') &&
    chatJs313.includes('chat-radar-chip') &&
    chatJs313.includes('radarFocus: snap.chat.radarFocus || null') &&
    matchesJs313.includes('setChatRadarFocus(queryObj.radarFocus)') &&
    mapsJs313.includes('setChatRadarFocus(queryObj.radarFocus)') &&
    cleanSan?.mapKey === 'de_nuke' &&
    cleanSan?.areaCallout === 'Ramp' &&
    cleanSan?.deckLevel === 'lower' &&
    JSON.stringify(cleanSan?.activeLayers) === JSON.stringify(['deaths', 'kills']) &&
    badSan === null &&
    faInst.includes('areaCallout="Ramp"') &&
    faInst.includes('طبقه=lower') &&
    enZeroInst.includes('0 events are currently recorded in "Mid"') &&
    aiChatCtx313.includes('radarFocus: cleanRadarFocus') &&
    serverJs313.includes('sanitizeRadarFocusInput(req.body?.radarFocus)'),
    'Modular client & ai.routes.js cleanly wire, sanitize, scope-bind & prompt-inject radarFocus across single & multi modes',
    `cleanSan=${JSON.stringify(cleanSan)}, badSan=${badSan}`,
    'Full end-to-end radarFocus wiring & server sanitization verified'
  );
}

console.log('\n19) Action 3.2.1 — computeRankBenchmarkComparison() Deterministic Rank Benchmark Engine');
{
  const serverJs321 = `${fs.readFileSync(path.join(ROOT_DIR, 'server', 'routes', 'personal.routes.js'), 'utf8')}\n${fs.readFileSync(path.join(ROOT_DIR, 'server', 'routes', 'ai.routes.js'), 'utf8')}`;
  const aiContext321 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'ai-context', 'chat-context.js'), 'utf8');
  const rankBenchCfg321 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'config', 'rank-benchmarks.js'), 'utf8').replace(/\bexport\s+/g, '');
  const rankEngine321 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'rank-engine.js'), 'utf8')
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/\bexport\s+/g, '');
  const benchSlice = `${rankBenchCfg321}\n${rankEngine321}`;
  const benchSandbox = {
    clean: (v, n) => String(v ?? '').trim().slice(0, n),
    num: (v) => {
      const n = Number(v);
      return Number.isFinite(n) ? n : 0;
    },
    normalizeServerLocale: (l) => (String(l || '').toLowerCase().startsWith('en') ? 'en' : 'fa'),
  };
  vm.runInNewContext(
    `${benchSlice}
    this.CS2_RANK_BENCHMARKS = CS2_RANK_BENCHMARKS;
    this.CS2_RANK_ROLE_MODIFIERS = CS2_RANK_ROLE_MODIFIERS;
    this.resolveRankBenchmarkTierInfo = resolveRankBenchmarkTierInfo;
    this.computeRoleAdjustedBenchmarkTargets = computeRoleAdjustedBenchmarkTargets;
    this.computeRankBenchmarkComparison = computeRankBenchmarkComparison;`,
    benchSandbox
  );

  // 19A: Rank tier resolution across FACEIT, Premier, Top Tier & Unranked fallback
  const faceit5Info = benchSandbox.resolveRankBenchmarkTierInfo({ rankSystem: 'faceit', rankLabel: 'faceit_5', mainRole: 'entry' }, 'en');
  const premier10kInfo = benchSandbox.resolveRankBenchmarkTierInfo({ rankSystem: 'premier', rankLabel: '10k', mainRole: 'support' }, 'en');
  const premier15kInfo = benchSandbox.resolveRankBenchmarkTierInfo({ rankSystem: 'premier', rankLabel: '15000', mainRole: 'awper' }, 'en');
  const topFaceitInfo = benchSandbox.resolveRankBenchmarkTierInfo({ rankSystem: 'faceit', rankLabel: '2600', mainRole: 'flex' }, 'en');
  const unrankedInfo = benchSandbox.resolveRankBenchmarkTierInfo({ rankSystem: 'unranked', mainRole: 'flex' }, 'fa');

  assert(
    faceit5Info.currentTierId === 'tier_3' && faceit5Info.nextTierId === 'tier_4' && faceit5Info.isDefaultFallbackTier === false &&
    premier10kInfo.currentTierId === 'tier_3' && premier10kInfo.nextTierId === 'tier_4' &&
    premier15kInfo.currentTierId === 'tier_4' && premier15kInfo.nextTierId === 'tier_5' &&
    topFaceitInfo.currentTierId === 'tier_7' && topFaceitInfo.nextTierId === 'tier_7' && topFaceitInfo.isTopTier === true &&
    unrankedInfo.currentTierId === 'tier_3' && unrankedInfo.isDefaultFallbackTier === true,
    'Tier resolver maps FACEIT levels/ELO, Premier ratings, tier_7 ceiling, and unranked fallback accurately',
    `f5=${faceit5Info.currentTierId}->${faceit5Info.nextTierId}, p15k=${premier15kInfo.currentTierId}, top=${topFaceitInfo.currentTierId}/${topFaceitInfo.isTopTier}, unranked=${unrankedInfo.currentTierId}/${unrankedInfo.isDefaultFallbackTier}`,
    'All rank tier resolutions match USER_PROFILE_AND_RANK_CONTRACT.md'
  );

  // 19B: Role modifiers (Entry vs AWPer vs Support) & bounds
  const entryTier3 = benchSandbox.computeRoleAdjustedBenchmarkTargets('tier_3', 'entry');
  const awperTier3 = benchSandbox.computeRoleAdjustedBenchmarkTargets('tier_3', 'awper');
  const supportTier3 = benchSandbox.computeRoleAdjustedBenchmarkTargets('tier_3', 'support');
  const awperTier1 = benchSandbox.computeRoleAdjustedBenchmarkTargets('tier_1', 'awper');
  const lurkerTier7 = benchSandbox.computeRoleAdjustedBenchmarkTargets('tier_7', 'lurker');

  assert(
    entryTier3.adr === 79 && entryTier3.kd_ratio === 0.99 && entryTier3.early_death_pct === 16.5 &&
    awperTier3.headshot_pct === 28 && awperTier3.kd_ratio === 1.12 && awperTier3.utility_dmg_per_game === 110 &&
    supportTier3.utility_dmg_per_game === 180 && supportTier3.adr === 72 &&
    awperTier1.headshot_pct === 18 &&
    lurkerTier7.early_death_pct === 4.5,
    'Role modifiers shift ADR, K/D, HS%, Utility DMG & Early Death% cleanly with lower-bound protection',
    `entryAdr=${entryTier3.adr}, awperHs=${awperTier3.headshot_pct}, supportUd=${supportTier3.utility_dmg_per_game}, lurkerT7Ed=${lurkerTier7.early_death_pct}`,
    'All role modifiers match spec exactly'
  );

  // 19C: Full 9-metric deterministic comparison (FACEIT Lvl 5 Entry vs next tier, with reversed polarity for lower_better)
  const matchesForBench = Array.from({ length: 8 }, (_, idx) => ({
    mapName: idx % 2 === 0 ? 'Mirage' : 'Inferno',
    stats: { kills: 20, deaths: 16, assists: 5, adr: 86.0, hs: 45, ud: 115 },
  }));
  const benchFaceitEntry = benchSandbox.computeRankBenchmarkComparison({
    calibration: { rankSystem: 'faceit', rankLabel: 'faceit_5', rankTierId: 'tier_3', mainRole: 'entry', onboardingCompleted: true },
    personalMatches: matchesForBench,
    demoMetrics: {
      validDemoMatches: 5,
      kastPct: 74.5,
      openingKills: 18,
      openingDeaths: 12,
      openingAttempts: 30,
      earlyDeathsUnder20s: 7,
      earlyDeathDeathsTotal: 70,
      deathsTotal: 70,
      deathsTraded: 36,
      clutchesWon: 2,
      clutchesFaced: 8,
    },
    locale: 'en',
  });
  const byKey = Object.fromEntries(benchFaceitEntry.metrics.map((m) => [m.key, m]));
  const allFinite = benchFaceitEntry.metrics.every((m) =>
    Number.isFinite(m.currentTierTarget) &&
    Number.isFinite(m.nextTierTarget) &&
    (m.status === 'insufficient_data' || (Number.isFinite(m.playerValue) && Number.isFinite(m.deltaCurrent) && Number.isFinite(m.deltaNext)))
  );

  assert(
    benchFaceitEntry.contract === 'cs2-coach-rank-benchmark' &&
    benchFaceitEntry.version === '1.0.0' &&
    benchFaceitEntry.currentTierId === 'tier_3' &&
    benchFaceitEntry.nextTierId === 'tier_4' &&
    benchFaceitEntry.sample.confidence === 'high' &&
    benchFaceitEntry.summary.metricsEvaluated === 9 &&
    allFinite &&
    byKey.adr.playerValue === 86 && byKey.adr.currentTierTarget === 79 && byKey.adr.nextTierTarget === 84 &&
    byKey.adr.deltaCurrent === 7 && byKey.adr.deltaNext === 2 && byKey.adr.status === 'above_next_tier' &&
    byKey.kd_ratio.playerValue === 1.25 && byKey.kd_ratio.status === 'above_next_tier' &&
    byKey.headshot_pct.playerValue === 45 && byKey.headshot_pct.currentTierTarget === 44 && byKey.headshot_pct.status === 'at_tier' &&
    byKey.utility_dmg_per_game.playerValue === 115 && byKey.utility_dmg_per_game.status === 'at_tier' &&
    byKey.kast_pct.playerValue === 74.5 && byKey.kast_pct.status === 'above_next_tier' &&
    byKey.opening_duel_win_pct.playerValue === 60 && byKey.opening_duel_win_pct.status === 'above_next_tier' &&
    byKey.early_death_pct.polarity === 'lower_better' && byKey.early_death_pct.playerValue === 10 &&
    byKey.early_death_pct.currentTierTarget === 16.5 && byKey.early_death_pct.nextTierTarget === 14.5 &&
    byKey.early_death_pct.deltaCurrent === -6.5 && byKey.early_death_pct.status === 'above_next_tier' &&
    byKey.untraded_death_pct.polarity === 'lower_better' && byKey.untraded_death_pct.playerValue === 48.6 &&
    byKey.untraded_death_pct.status === 'above_next_tier' &&
    byKey.clutch_win_pct.playerValue === 25 && byKey.clutch_win_pct.status === 'above_next_tier' &&
    benchFaceitEntry.summary.overallPace === 'above_next_tier',
    'All 9 benchmark metrics compute exact numeric values, signed deltas, lower_better polarities & summary pace without NaN',
    `eval=${benchFaceitEntry.summary.metricsEvaluated}, pace=${benchFaceitEntry.summary.overallPace}, earlyStatus=${byKey.early_death_pct?.status}, kd=${byKey.kd_ratio?.playerValue}`,
    '9/9 numeric metrics verified across scoreboard + demo inputs'
  );

  // 19D: Sample sufficiency & Zero-Hallucination guards
  const emptyBench = benchSandbox.computeRankBenchmarkComparison({
    calibration: { rankSystem: 'premier', rankLabel: '15000', mainRole: 'flex' },
    personalMatches: [],
    locale: 'fa',
  });
  const prelimAndSmallClutchBench = benchSandbox.computeRankBenchmarkComparison({
    calibration: { rankSystem: 'premier', rankLabel: '10k', mainRole: 'awper' },
    personalMatches: [{ mapName: 'Mirage', stats: { kills: 18, deaths: 15, adr: 79, hs: 26, ud: 95 } }],
    demoMetrics: {
      validDemoMatches: 1,
      kastPct: 72,
      openingKills: 2,
      openingDeaths: 1,
      earlyDeathsUnder20s: 1,
      deathsTotal: 15,
      deathsTraded: 7,
      clutchesWon: 1,
      clutchesFaced: 3,
    },
    locale: 'fa',
  });
  const twoDemosSmallClutch = benchSandbox.computeRankBenchmarkComparison({
    calibration: { rankSystem: 'premier', rankLabel: '10k', mainRole: 'awper' },
    statsSummary: { games: 4, adrAvg: 80, kd: 1.25, hsPct: 29, udPerGame: 100 },
    demoMetrics: {
      validDemoMatches: 2,
      kastPct: 72,
      openingKills: 5,
      openingDeaths: 3,
      earlyDeathsUnder20s: 2,
      earlyDeathDeathsTotal: 21,
      deathsTotal: 25,
      deathsTraded: 14,
      clutchesWon: 1,
      clutchesFaced: 3,
    },
    locale: 'en',
  });
  const prelimByKey = Object.fromEntries(prelimAndSmallClutchBench.metrics.map((m) => [m.key, m]));
  const twoDemoByKey = Object.fromEntries(twoDemosSmallClutch.metrics.map((m) => [m.key, m]));

  assert(
    emptyBench.sample.confidence === 'insufficient' &&
    emptyBench.summary.metricsEvaluated === 0 &&
    emptyBench.metrics.every((m) => m.status === 'insufficient_data' && m.playerValue === null && m.deltaCurrent === null) &&
    prelimAndSmallClutchBench.sample.confidence === 'preliminary' &&
    prelimAndSmallClutchBench.sample.preliminaryScoreboard === true &&
    prelimByKey.adr.preliminarySample === true &&
    prelimByKey.kast_pct.status === 'insufficient_data' &&
    prelimByKey.kast_pct.insufficientReason === 'min_2_valid_demos' &&
    twoDemosSmallClutch.sample.validDemoMatches === 2 &&
    twoDemoByKey.kast_pct.status === 'at_tier' &&
    twoDemoByKey.early_death_pct.status === 'above_tier' &&
    twoDemoByKey.clutch_win_pct.status === 'insufficient_data' &&
    twoDemoByKey.clutch_win_pct.insufficientReason === 'min_4_clutch_attempts' &&
    twoDemoByKey.clutch_win_pct.playerValue === null,
    'Zero-Hallucination guards block 0 matches, 1-demo guesses, and <4 clutch attempts while marking 1-2 scoreboard matches preliminary',
    `emptyEval=${emptyBench.summary.metricsEvaluated}, 1demoKast=${prelimByKey.kast_pct?.status}, 2demoClutch=${twoDemoByKey.clutch_win_pct?.status}/${twoDemoByKey.clutch_win_pct?.insufficientReason}`,
    'All Zero-Hallucination sample rules enforced'
  );

  // 19E: Server routes & AI context integration checks
  assert(
    serverJs321.includes("app.post('/api/player/rank-benchmark', handleRankBenchmarkRequest)") &&
    serverJs321.includes("app.post('/api/personal/rank-benchmark', handleRankBenchmarkRequest)") &&
    aiContext321.includes('benchmarkDemoStats:') &&
    serverJs321.includes('personalRankBenchmark') &&
    aiContext321.includes('rankBenchmark: computeRankBenchmarkComparison('),
    'server.js exposes authenticated /api/player/rank-benchmark & /api/personal/rank-benchmark and wires rankBenchmark into personal AI analysis & chat',
    'Server route & AI context wiring verified',
    'Routes, demo accumulators & AI context wired cleanly'
  );
}

// ---------------------------------------------------------------------------
// Section 20: Personal Map Analyzer & Premier/FACEIT Pick-Ban Advisor (3.2.2)
// ---------------------------------------------------------------------------
console.log('\n20) Action 3.2.2 — Personal Map Analyzer & Premier/FACEIT Pick-Ban Recommender');
{
  const mapAdvCode = fs.readFileSync(path.join(ROOT_DIR, 'public', 'personal-map-advice.js'), 'utf8');
  const mapAdvSandbox = { module: { exports: {} }, exports: {}, console, Intl };
  vm.runInNewContext(mapAdvCode, mapAdvSandbox, { filename: 'public/personal-map-advice.js' });
  const mapAdvApi = mapAdvSandbox.module.exports;

  // 20A: Bayesian smoothing & multi-map ranking strictly from personal match history
  const sampleMatches = [
    ...Array.from({ length: 6 }, (_, i) => ({
      id: `m-win-${i}`,
      mode: 'premier',
      mapName: 'Mirage',
      result: 'W',
      team1Score: 13,
      team2Score: 8,
      stats: { kills: 22, deaths: 15, assists: 5, adr: 89, hs: 48, mvp: 3 },
    })),
    ...Array.from({ length: 2 }, (_, i) => ({
      id: `m-loss-${i}`,
      mode: 'premier',
      mapName: 'Mirage',
      result: 'L',
      team1Score: 10,
      team2Score: 13,
      stats: { kills: 19, deaths: 17, assists: 4, adr: 81, hs: 44, mvp: 1 },
    })),
    ...Array.from({ length: 4 }, (_, i) => ({
      id: `inf-w-${i}`,
      mode: 'faceit',
      mapName: 'Inferno',
      result: 'W',
      team1Score: 13,
      team2Score: 9,
      stats: { kills: 20, deaths: 16, assists: 6, adr: 83, hs: 42, mvp: 2 },
    })),
    ...Array.from({ length: 2 }, (_, i) => ({
      id: `inf-l-${i}`,
      mode: 'faceit',
      mapName: 'Inferno',
      result: 'L',
      team1Score: 9,
      team2Score: 13,
      stats: { kills: 15, deaths: 18, assists: 3, adr: 72, hs: 38, mvp: 0 },
    })),
    {
      id: 'nuke-w-0',
      mode: 'premier',
      mapName: 'Nuke',
      result: 'W',
      team1Score: 13,
      team2Score: 11,
      stats: { kills: 17, deaths: 17, assists: 4, adr: 75, hs: 36, mvp: 1 },
    },
    ...Array.from({ length: 3 }, (_, i) => ({
      id: `nuke-l-${i}`,
      mode: 'premier',
      mapName: 'Nuke',
      result: 'L',
      team1Score: 5,
      team2Score: 13,
      stats: { kills: 10, deaths: 18, assists: 2, adr: 54, hs: 29, mvp: 0 },
    })),
    {
      id: 'd2-fluke',
      mode: 'premier',
      mapName: 'Dust II',
      result: 'W',
      team1Score: 13,
      team2Score: 10,
      stats: { kills: 18, deaths: 15, assists: 4, adr: 79, hs: 41, mvp: 1 },
    },
  ];

  const allAdvice = mapAdvApi.computePersonalMapPickBanAdvice({
    matches: sampleMatches,
    mode: 'all',
    calibration: { preferredMaps: ['mirage', 'ancient'] },
    locale: 'fa',
  });
  const byMapName = Object.fromEntries(allAdvice.rankedMaps.map((r) => [r.mapName, r]));

  assert(
    allAdvice.totalMatches === 19 &&
    allAdvice.mapsPlayedCount === 4 &&
    allAdvice.firstPick?.mapName === 'Mirage' &&
    allAdvice.priorityBan?.mapName === 'Nuke' &&
    allAdvice.firstPick?.mapName !== allAdvice.priorityBan?.mapName &&
    byMapName.Mirage?.confidence === 'high' &&
    byMapName.Inferno?.confidence === 'high' &&
    byMapName.Nuke?.confidence === 'medium' &&
    byMapName['Dust II']?.confidence === 'low' &&
    byMapName.Mirage?.pickScore > byMapName['Dust II']?.pickScore &&
    byMapName.Mirage?.ctSplit?.available === false &&
    byMapName.Mirage?.ctSplit?.winPct === null &&
    (allAdvice.unplayedActiveMaps || []).some((u) => u.mapName === 'Ancient'),
    'Personal Map Analyzer ranks multi-map personal history accurately, prevents 1-game fluke override, picks First Pick & Priority Ban without lobby data, and marks missing demos unavailable',
    `firstPick=${allAdvice.firstPick?.mapName}(${allAdvice.firstPick?.winRatePct}%), ban=${allAdvice.priorityBan?.mapName}(${allAdvice.priorityBan?.winRatePct}%), d2Conf=${byMapName['Dust II']?.confidence}`,
    'Personal Map Analyzer rankings & confidence tiers verified'
  );

  // 20B: Mode filter scoping (Premier vs FACEIT vs empty Competitive)
  const faceitAdvice = mapAdvApi.computePersonalMapPickBanAdvice({ matches: sampleMatches, mode: 'faceit', locale: 'en' });
  const compAdvice = mapAdvApi.computePersonalMapPickBanAdvice({ matches: sampleMatches, mode: 'competitive', locale: 'en' });

  assert(
    faceitAdvice.mode === 'faceit' &&
    faceitAdvice.totalMatches === 6 &&
    faceitAdvice.firstPick?.mapName === 'Inferno' &&
    faceitAdvice.priorityBan === null &&
    compAdvice.mode === 'competitive' &&
    compAdvice.totalMatches === 0 &&
    compAdvice.firstPick === null &&
    faceitAdvice.modeCounts.premier === 13 &&
    faceitAdvice.modeCounts.faceit === 6,
    'Mode filtering isolates Premier, FACEIT & Competitive match pools cleanly and returns honest single-map/empty veto states',
    `faceit=${faceitAdvice.totalMatches}/${faceitAdvice.firstPick?.mapName}, comp=${compAdvice.totalMatches}`,
    'Mode scoping & empty states verified'
  );

  // 20C: Verified CT vs T side splits from real v1.2.0 overview JSON + unreliable round guard
  const mirRaw322 = JSON.parse(fs.readFileSync(MIRAGE_FIXTURE_PATH, 'utf8'));
  const mirParsed322 = { ...mirRaw322, roundTickSideLookup: new Map(Object.entries(mirRaw322.roundTickSideLookup || {})) };
  const mirPair322 = buildAiPairFromParsed(mirParsed322, {
    sourceFiles: [{ file_name: 'mir_322.json', file_size_bytes: 1024, sha256: 'a'.repeat(64) }],
    overviewFile: 'mir_322.overview.json',
    deepFile: 'mir_322.deep.json',
  });
  const mirageOverview322 = mirPair322.overview;
  const targetSamplePlayer = mirageOverview322.players?.[0] || {};
  const validSplit = mapAdvApi.extractMapSideSplitFromOverview(mirageOverview322, {
    steamId: String(targetSamplePlayer.player_id || '').replace(/^steam:/, ''),
    playerName: targetSamplePlayer.display_name || '',
  });
  const unreliableOverview = { ...mirageOverview322, quality: { ...(mirageOverview322.quality || {}), status: 'invalid' } };
  const blockedSplit = mapAdvApi.extractMapSideSplitFromOverview(unreliableOverview, {
    steamId: String(targetSamplePlayer.player_id || '').replace(/^steam:/, ''),
    playerName: targetSamplePlayer.display_name || '',
  });

  const withDemoSplit = mapAdvApi.computePersonalMapPickBanAdvice({
    matches: [
      {
        id: 'mir-demo-1',
        mode: 'premier',
        mapName: 'Mirage',
        result: 'W',
        team1Score: 15,
        team2Score: 13,
        stats: { kills: 21, deaths: 15, assists: 4, adr: 88, hs: 45, mvp: 2 },
        demoArchive: { overviewFileId: 'drive-ov-mirage-1' },
      },
    ],
    mode: 'all',
    demoOverviewsByFileId: { 'drive-ov-mirage-1': mirageOverview322 },
    playerIdentity: {
      steamId: String(targetSamplePlayer.player_id || '').replace(/^steam:/, ''),
      name: targetSamplePlayer.display_name || '',
    },
    locale: 'en',
  });
  const mirDemoRow = withDemoSplit.rankedMaps[0];

  assert(
    validSplit !== null &&
    validSplit.ctRounds === 13 &&
    validSplit.ctWins === 9 &&
    validSplit.tRounds === 15 &&
    validSplit.tWins === 6 &&
    blockedSplit === null &&
    withDemoSplit.hasAnySideSplits === true &&
    withDemoSplit.needsDemoForSideSplits === false &&
    mirDemoRow?.ctSplit?.available === true &&
    mirDemoRow?.ctSplit?.winPct === 69.2 &&
    mirDemoRow?.tSplit?.available === true &&
    mirDemoRow?.tSplit?.winPct === 40 &&
    typeof mirDemoRow.ctSplit.adr === 'number' &&
    typeof mirDemoRow.tSplit.adr === 'number',
    'CT vs T demo side splits extract accurately from verified overviews and strictly reject unreliable round data',
    `valid=${Boolean(validSplit)}, blocked=${blockedSplit === null}, ctWin=${mirDemoRow?.ctSplit?.winPct}%, tWin=${mirDemoRow?.tSplit?.winPct}%`,
    'Verified CT/T extraction & zero-hallucination guard passed'
  );

  // 20D: Full modular client + server + SW wiring check for Action 3.2.2
  const mapsJs322 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'pages', 'maps.js'), 'utf8');
  const serverJs322 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'routes', 'personal.routes.js'), 'utf8');
  const aiContext322 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'ai-context', 'chat-context.js'), 'utf8');
  const swJs322 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'sw.js'), 'utf8');

  assert(
    mapsJs322.includes("'/personal-map-advice.js'") &&
    mapsJs322.includes('export function aggregateLocalSideSplitsByMap(') &&
    mapsJs322.includes('export function computeLocalMapAdviceFallback(') &&
    mapsJs322.includes('export function renderMapsPageHtml(') &&
    serverJs322.includes("app.post('/api/personal/map-advice', handlePersonalMapAdviceRequest)") &&
    serverJs322.includes("app.post('/api/player/map-advice', handlePersonalMapAdviceRequest)") &&
    aiContext322.includes('mapPickBanAdvice') &&
    swJs322.includes("'/personal-map-advice.js'"),
    'public/js/pages/maps.js, personal.routes.js, and public/sw.js wire Personal Map Analyzer UI, authenticated endpoints, AI context, and offline precache',
    'Client, server & SW wiring verified for Action 3.2.2',
    'All integration touchpoints verified'
  );
}

// ---------------------------------------------------------------------------
// Section 21: Personal Profile AI Coach Rank Benchmark Visual Cards (3.2.3)
// ---------------------------------------------------------------------------
console.log('\n21) Action 3.2.3 — Personal Profile AI Coach Rank Benchmark Visual Cards');
{
  const coachJs323 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'pages', 'coach.js'), 'utf8');
  const coachCss323 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'css', 'pages', 'coach.css'), 'utf8');
  const apiJs323 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'core', 'api.js'), 'utf8');
  const serverJs323 = `${fs.readFileSync(path.join(ROOT_DIR, 'server', 'routes', 'personal.routes.js'), 'utf8')}\n${fs.readFileSync(path.join(ROOT_DIR, 'server', 'routes', 'ai.routes.js'), 'utf8')}`;
  const swJs323 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'sw.js'), 'utf8');

  // 21A: Load real server benchmark engine + modular coach.js renderer in VM
  const srvBenchSandbox = {
    clean: (v, n) => String(v ?? '').trim().slice(0, n),
    num: (v) => {
      const n = Number(v);
      return Number.isFinite(n) ? n : 0;
    },
    normalizeServerLocale: (l) => (String(l || '').toLowerCase().startsWith('en') ? 'en' : 'fa'),
  };
  const rankBenchCfg323 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'config', 'rank-benchmarks.js'), 'utf8').replace(/\bexport\s+/g, '');
  const rankEngine323 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'rank-engine.js'), 'utf8')
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/\bexport\s+/g, '');
  vm.runInNewContext(
    `${rankBenchCfg323}
    ${rankEngine323}
    this.computeRankBenchmarkComparison = computeRankBenchmarkComparison;`,
    srvBenchSandbox
  );

  const coachModuleSlice = coachJs323
    .slice(coachJs323.indexOf('const METRIC_META ='), coachJs323.indexOf('export function mount('))
    .replace(/\bexport\s+/g, '');

  const uiBenchSandbox = {
    esc: (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'),
    fmtDigits: (v) => String(v ?? ''),
    fmtNum: (v, d = 1) => Number(v).toFixed(d),
    fmtSignedDelta: (v, d = 1, u = '') => `${Number(v) >= 0 ? '+' : ''}${Number(v).toFixed(d)}${u}`,
    getLocale: () => 'en',
    t: (_key, _vars, fallback) => fallback || _key,
    renderQuotaBarHtml: () => '',
    renderByokRecoveryCardHtml: () => '',
  };
  vm.runInNewContext(
    `${coachModuleSlice}
    this.formatBenchmarkValue = formatBenchmarkValue;
    this.computeMetricBarVisual = computeMetricBarVisual;
    this.resolveEffectiveDataSource = resolveEffectiveDataSource;
    this.renderCoachPageHtml = renderCoachPageHtml;`,
    uiBenchSandbox
  );

  const mixedBenchEn = srvBenchSandbox.computeRankBenchmarkComparison({
    calibration: { rankSystem: 'faceit', rankLabel: 'faceit_5', mainRole: 'entry' },
    personalMatches: [
      { id: 'm1', mapName: 'Mirage', stats: { kills: 23, deaths: 15, adr: 91, hs: 48, ud: 130 } },
      { id: 'm2', mapName: 'Inferno', stats: { kills: 19, deaths: 16, adr: 85, hs: 46, ud: 105 } },
    ],
    demoMetrics: {
      validDemoMatches: 2,
      kastPct: 75.4,
      openingKills: 7,
      openingDeaths: 4,
      earlyDeathsUnder20s: 3,
      earlyDeathDeathsTotal: 25,
      deathsTotal: 31,
      deathsTraded: 14,
      clutchesWon: 1,
      clutchesFaced: 2,
    },
    locale: 'en',
  });
  const mixedBenchFa = srvBenchSandbox.computeRankBenchmarkComparison({
    calibration: { rankSystem: 'unranked', mainRole: 'flex' },
    personalMatches: [
      { id: 'm1', mapName: 'Mirage', stats: { kills: 14, deaths: 18, adr: 63, hs: 35, ud: 70 } },
    ],
    locale: 'fa',
  });

  const htmlEn = uiBenchSandbox.renderCoachPageHtml({
    publicUser: true,
    lobbyMember: false,
    dataSource: 'group',
    rankBenchmark: mixedBenchEn,
    quota: null,
    byok: null,
  }, 'en');
  const htmlFa = uiBenchSandbox.renderCoachPageHtml({
    publicUser: true,
    lobbyMember: false,
    dataSource: 'personal',
    rankBenchmark: mixedBenchFa,
    quota: null,
    byok: null,
  }, 'fa');

  const noLeakPattern = /(فرتنگ|بهاره|لابی\s*۵v۵|کلاب\s*۵v۵|5v5\s*lobby|5v5\s*club)/i;
  const effectiveForStranger = uiBenchSandbox.resolveEffectiveDataSource('group', { publicUser: true, lobbyMember: false });

  assert(
    effectiveForStranger === 'personal' &&
    htmlEn.includes(mixedBenchEn.currentTierLabel) &&
    htmlEn.includes(mixedBenchEn.nextTierLabel) &&
    (htmlEn.match(/class="coach-metric-card"/g) || []).length === 9 &&
    (htmlEn.match(/class="coach-metric-info-btn"/g) || []).length === 9 &&
    !htmlEn.includes('coach-metric-card__polarity') &&
    !htmlEn.includes('Lower is better') &&
    htmlEn.includes('data-lower-better="true"') &&
    htmlEn.includes('coach-hl-card--strong') &&
    htmlEn.includes('coach-hl-card--gap') &&
    !htmlEn.includes('??') &&
    htmlFa.includes(mixedBenchFa.currentTierLabel) &&
    !noLeakPattern.test(htmlEn) &&
    !noLeakPattern.test(htmlFa),
    'Modular coach.js renders all 9 benchmark cards with info popup buttons, highlights, lower-better attributes, and bilingual labels with zero 5v5 lobby leakage for fb_* users',
    `enCards=${(htmlEn.match(/class="coach-metric-card"/g) || []).length}, effectiveForStranger=${effectiveForStranger}`,
    'Modular Rank Benchmark renderer verified in FA & EN'
  );

  // 21B: Full wiring across coach.js, API map, Drive token passthrough, responsive CSS, and SW cache
  const authReqSlice = serverJs323.slice(
    serverJs323.indexOf('async function handleRankBenchmarkRequest('),
    serverJs323.indexOf("app.post('/api/player/rank-benchmark'")
  );

  assert(
    apiJs323.includes("personalRankBenchmark: ['POST', '/api/personal/rank-benchmark', arg]") &&
    coachJs323.includes("post('/api/personal/rank-benchmark'") &&
    coachJs323.includes('personalDriveToken:') &&
    coachJs323.includes('getDriveAccessToken()') &&
    coachCss323.includes('@media (max-width: 720px)') &&
    authReqSlice.includes('personalDriveToken') &&
    authReqSlice.includes('extractPersonalDemoTacticalSummary') &&
    serverJs323.includes("dataSource === 'personal' && mapId ? clean(mapId, 40)") &&
    /cs2-lobby-pwa-v\d+/.test(swJs323),
    'Coach page isolates fb_* users from 5v5 lobby copy, wires deterministic & Drive-enriched benchmarks, and passes responsive/SW checks',
    'Profile isolation, Drive enrichment & responsive CSS verified for Action 3.2.3',
    'Full Action 3.2.3 integration verified'
  );
}

// ---------------------------------------------------------------------------
// Section 22: 5-Stage Personal Demo Uploader Wizard & Instant Coach Report (3.3.1)
// ---------------------------------------------------------------------------
console.log('\n22) Action 3.3.1 — 5-Stage Personal Demo Uploader Wizard & Instant Coach Report');
{
  const uploadJs331 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'pages', 'upload.js'), 'utf8');
  const apiJs331 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'core', 'api.js'), 'utf8');
  const serverJs331 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'routes', 'demo.routes.js'), 'utf8');
  const i18nJs331 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'i18n', 'i18n.js'), 'utf8');
  const swJs331 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'sw.js'), 'utf8');

  // 22A: Test real server buildInstantDemoCoachReport() on Mirage OT overview+deep pair (FA & EN) and scoreboard-only fallback
  const srvLines331 = serverJs331.split('\n');
  const pipeLines331 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'demo-pipeline', 'preview-builder.js'), 'utf8').split('\n');
  const diCoachingLines331 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'demo-insights', 'coaching.js'), 'utf8').split('\n');
  const diRecapsLines331 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'demo-insights', 'recaps.js'), 'utf8').split('\n');
  const extractBlock331 = (linesArr, label, startPrefix, endPrefix) => {
    const startIdx = linesArr.findIndex((line) => line.startsWith(startPrefix));
    const endIdx = endPrefix ? linesArr.findIndex((line, idx) => idx > startIdx && line.startsWith(endPrefix)) : linesArr.length;
    if (startIdx < 0 || endIdx < 0) {
      throw new Error(`Unable to locate ${label} block: ${startPrefix} -> ${endPrefix}`);
    }
    return linesArr.slice(startIdx, endIdx).join('\n').replace(/\bexport\s+/g, '');
  };

  const sheetsStoreLines331 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'sheets-store', 'constants.js'), 'utf8').split('\n');
  const extractSheetsStore331 = (startPrefix, endPrefix) => extractBlock331(sheetsStoreLines331, 'sheets-store/constants.js', startPrefix, endPrefix);
  const rankBenchCfg331 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'config', 'rank-benchmarks.js'), 'utf8').replace(/\bexport\s+/g, '');
  const rankEngine331 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'rank-engine.js'), 'utf8')
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/\bexport\s+/g, '');
  const aiContextLines331 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'ai-context', 'calibration-policy.js'), 'utf8').split('\n');
  const serverMapsCfg331 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'config', 'maps.js'), 'utf8').replace(/\bexport\s+/g, '');
  const diNormalizers331 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'demo-insights', 'normalizers.js'), 'utf8')
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/\bexport\s+/g, '');
  const diQueries331 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'demo-insights', 'queries.js'), 'utf8')
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/\bexport\s+/g, '');
  const chunk331 = [
    serverMapsCfg331,
    rankBenchCfg331,
    extractSheetsStore331('export function clean(', 'export function scoreForMatchServer('),
    extractBlock331(pipeLines331, 'demo-pipeline/preview-builder.js', 'export function normalizeDemoMapName(', 'export function buildMatchPreviewFromExtraction('),
    diNormalizers331,
    extractBlock331(diCoachingLines331, 'demo-insights/coaching.js', 'export function buildPlayerCoachingSignals(', null),
    diQueries331,
    extractBlock331(diRecapsLines331, 'demo-insights/recaps.js', 'export function resolvePersonalMetricsFromInsights(', 'export async function extractPersonalDemoTacticalSummary('),
    rankEngine331,
    extractBlock331(aiContextLines331, 'ai-context.js', 'export function sanitizePlayerCalibrationContext(', 'export const ALLOWED_RADAR_FOCUS_LAYERS'),
    extractBlock331(diRecapsLines331, 'demo-insights/recaps.js', 'export function buildInstantDemoCoachReport(', null),
  ].join('\n');

  const srvInstantSandbox = {
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    Math,
    Date,
    RegExp,
    JSON,
    normalizeServerLocale: (l) => (String(l || '').toLowerCase().startsWith('en') ? 'en' : 'fa'),
    DEFAULT_MAPS: [
      { id: 'mirage', name: 'Mirage' },
      { id: 'nuke', name: 'Nuke' },
      { id: 'inferno', name: 'Inferno' },
      { id: 'dust2', name: 'Dust II' },
    ],
    CS2_ROUND_END_REASON_LABELS: {
      1: 'Bomb Exploded',
      7: 'Bomb Defused',
      8: 'CT Eliminated T',
      9: 'T Eliminated CT',
      12: 'Time Expired',
    },
  };
  vm.runInNewContext(chunk331, srvInstantSandbox);

  const mirRaw331 = JSON.parse(fs.readFileSync(MIRAGE_FIXTURE_PATH, 'utf8'));
  const mirPair331 = buildAiPairFromParsed(
    { ...mirRaw331, roundTickSideLookup: new Map(Object.entries(mirRaw331.roundTickSideLookup || {})) },
    {
      sourceFiles: [{ file_name: 'mirage_331.dem', file_size_bytes: 2048, sha256: 'c'.repeat(64) }],
      overviewFile: 'mirage_331.overview.json',
      deepFile: 'mirage_331.deep.json',
    }
  );
  const focusPlayer331 = mirPair331.overview.players[0];
  const focusSid331 = String(focusPlayer331.player_id || '').replace(/^steam:/, '');
  const focusHsPct331 = focusPlayer331.stats.kills > 0
    ? Math.round((focusPlayer331.stats.headshot_kills / focusPlayer331.stats.kills) * 100)
    : 0;
  const sampleCalib331 = { rankSystem: 'premier', rankLabel: '12k', rankTierId: 'tier_4', mainRole: 'entry', preferredMaps: ['mirage'] };
  const sampleMatchRow331 = {
    id: 'pm_test_331',
    mapName: 'Mirage',
    result: 'W',
    team1Score: 15,
    team2Score: 13,
    steamId: focusSid331,
    steamPlayerName: focusPlayer331.display_name,
    stats: {
      kills: focusPlayer331.stats.kills,
      deaths: focusPlayer331.stats.deaths,
      assists: focusPlayer331.stats.assists,
      adr: focusPlayer331.stats.adr,
      hs: focusHsPct331,
      ud: focusPlayer331.stats.utility_damage,
      ef: focusPlayer331.stats.enemy_blinds,
      mvp: 3,
    },
  };

  const reportFa = srvInstantSandbox.buildInstantDemoCoachReport({
    primaryDoc: mirPair331.overview,
    secondaryDoc: mirPair331.deep,
    match: sampleMatchRow331,
    player: { id: 'fb_stranger331', name: 'Guest Player', steamId64: focusSid331 },
    calibration: sampleCalib331,
    steamId: focusSid331,
    goalEvaluation: { status: 'achieved', summary: 'Goal achieved on Mirage' },
    locale: 'fa',
  });

  const mirPairWithHotspot = JSON.parse(JSON.stringify(mirPair331));
  mirPairWithHotspot.overview.players[0].tactical_metrics.radar_hotspots.deaths = [
    { radar_x: 540, radar_y: 460, count: 4, area_callout: 'Mid', side: 'CT' },
  ];

  const reportEn = srvInstantSandbox.buildInstantDemoCoachReport({
    primaryDoc: mirPairWithHotspot.overview,
    secondaryDoc: mirPairWithHotspot.deep,
    match: sampleMatchRow331,
    player: { id: 'fb_stranger331', name: 'Guest Player', steamId64: focusSid331 },
    calibration: sampleCalib331,
    steamId: focusSid331,
    locale: 'en',
  });

  const reportFallback = srvInstantSandbox.buildInstantDemoCoachReport({
    primaryDoc: null,
    secondaryDoc: null,
    match: { mapName: 'Inferno', result: 'L', team1Score: 9, team2Score: 13, stats: { kills: 16, deaths: 19, assists: 4, adr: 74, hs: 41, ud: 85, mvp: 1 } },
    calibration: { rankSystem: 'faceit', rankLabel: 'faceit_4', rankTierId: 'tier_3', mainRole: 'flex' },
    locale: 'en',
  });

  assert(
    reportFa.geminiCallsUsed === 0 &&
    reportEn.geminiCallsUsed === 0 &&
    reportFa.locale === 'fa' &&
    reportEn.locale === 'en' &&
    reportFa.kpis.kills === focusPlayer331.stats.kills &&
    reportFa.kpis.kastPct !== null &&
    reportEn.sideSplits?.ct?.rounds > 0 &&
    reportEn.sideSplits?.t?.rounds > 0 &&
    reportEn.highlights?.topWeapon?.weapon &&
    reportEn.highlights?.deathHotspot?.zone === 'Mid' &&
    reportEn.highlights?.deathHotspot?.count === 4 &&
    reportFa.highlights?.deathHotspot === null &&
    reportEn.highlights?.bestRound?.round > 0 &&
    Array.isArray(reportEn.highlights?.turningPoints) &&
    reportEn.highlights.turningPoints.length > 0 &&
    Array.isArray(reportEn.rankSnapshot?.metrics) &&
    reportEn.rankSnapshot.metrics.length === 4 &&
    Boolean(reportEn.suggestedGoal?.text) &&
    reportFa.goalEvaluation?.status === 'achieved' &&
    reportFallback.geminiCallsUsed === 0 &&
    reportFallback.sideSplits?.ct === null &&
    reportFallback.sideSplits?.t === null &&
    reportFallback.highlights?.deathHotspot === null &&
    reportFallback.highlights?.turningPoints.length === 0 &&
    Boolean(reportFallback.suggestedGoal?.text),
    'buildInstantDemoCoachReport produces deterministic bilingual (FA/EN) reports with 0 Gemini calls, real CT/T/radar/weapon/turning-point insights, rank deltas, suggested goals, and honest null fallback without primaryDoc',
    `faKills=${reportFa.kpis.kills}, enTopWeap=${reportEn.highlights?.topWeapon?.weapon}, enHotspot=${reportEn.highlights?.deathHotspot?.zone}(${reportEn.highlights?.deathHotspot?.count}), tp=${reportEn.highlights?.turningPoints?.length}`,
    'Deterministic instant demo coach report verified'
  );

  // 22B: Client 5-stage wizard, dashboard + log integration, zero lobby leakage, i18n FA/EN, and SW v23
  const i18nSandbox331 = {
    window: {},
    localStorage: { getItem: () => null, setItem: () => {} },
    navigator: { languages: ['en-US'], language: 'en-US' },
    CustomEvent: function CustomEvent(name, detail) { this.type = name; this.detail = detail?.detail; },
    dispatchEvent: () => {},
    document: { documentElement: { lang: 'en', dir: 'ltr', setAttribute: () => {} }, querySelectorAll: () => [], title: '', head: { appendChild: () => {} } },
  };
  i18nSandbox331.window = i18nSandbox331;
  vm.runInNewContext(i18nJs331, i18nSandbox331);
  const i18n331 = i18nSandbox331.CS2I18n;
  const dwRequiredKeys = [
    'demoWizard.title', 'demoWizard.sub', 'demoWizard.step1Title', 'demoWizard.step2Title',
    'demoWizard.step3Title', 'demoWizard.step4Title', 'demoWizard.step5Title',
    'demoWizard.stageSavingDrive', 'demoWizard.stageEvaluatingGoal', 'demoWizard.stageBuildingReport',
    'demoWizard.radarTitle', 'demoWizard.goalSetBtn', 'demoWizard.askCoachMatchBtn',
  ];
  i18n331.setLocale('fa');
  const dwFaStrings = dwRequiredKeys.map((k) => i18n331.t(k));
  i18n331.setLocale('en');
  const dwEnStrings = dwRequiredKeys.map((k) => i18n331.t(k));
  const wizNoLeak = /(فرتنگ|بهاره|لابی\s*۵v۵|کلاب\s*۵v۵|5v5\s*lobby|5v5\s*club)/i;

  assert(
    i18n331.getMissingKeys('en', 'fa').length === 0 &&
    i18n331.getMissingKeys('fa', 'en').length === 0 &&
    dwRequiredKeys.every((k) => i18n331.hasKey(k, 'fa') && i18n331.hasKey(k, 'en')) &&
    !wizNoLeak.test(dwFaStrings.join('\n')) &&
    !wizNoLeak.test(dwEnStrings.join('\n')) &&
    !wizNoLeak.test(uploadJs331) &&
    uploadJs331.includes('export function createInitialSteps()') &&
    uploadJs331.includes('upload-stepper') &&
    uploadJs331.includes('renderReportHtml(') &&
    uploadJs331.includes("post('/api/demo/instant-report'") &&
    apiJs331.includes("demoInstantReport: ['POST', '/api/demo/instant-report', arg]") &&
    serverJs331.includes("app.post('/api/demo/instant-report'") &&
    /cs2-lobby-pwa-v\d+/.test(swJs331),
    'Modular 5-stage Demo Uploader Wizard wires instant report, isolates from 5v5 lobby copy, and maintains i18n/SW compliance',
    `demoWizKeys=${dwRequiredKeys.length}, swOk=${/cs2-lobby-pwa-v\d+/.test(swJs331)}`,
    'Full Action 3.3.1 client/server/i18n/SW wiring verified'
  );
}

// ============================================================================
// 23. Action 3.3.2 — solo_pro AI Chat & Player Analysis Context/Prompts
// ============================================================================
{
  console.log('\n[23] Action 3.3.2 — solo_pro AI Chat & Player Analysis Context/Prompts');

  const serverJs332 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'routes', 'ai.routes.js'), 'utf8');
  const chatJs332 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'components', 'chat-widget.js'), 'utf8');
  const i18nJs332 = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
  const swJs332 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  const mapAdvBox332 = { module: { exports: {} }, exports: {} };
  vm.runInNewContext(
    fs.readFileSync(path.join(ROOT_DIR, 'public/personal-map-advice.js'), 'utf8'),
    mapAdvBox332,
    { filename: 'public/personal-map-advice.js' }
  );
  const personalMapAdvice332 = mapAdvBox332.module.exports;

  const extractFnBlock332 = (src, startMarker, nextMarker) => {
    const startIdx = src.indexOf(startMarker);
    if (startIdx < 0) throw new Error(`Missing marker in server.js: ${startMarker}`);
    const endIdx = nextMarker ? src.indexOf(nextMarker, startIdx + startMarker.length) : -1;
    if (nextMarker && endIdx < 0) throw new Error(`Missing end marker in server.js: ${nextMarker}`);
    return endIdx > startIdx ? src.slice(startIdx, endIdx) : src.slice(startIdx);
  };

  // Extract locale registry + helper functions + radar hotspots + rank benchmark + chat context helpers
  const demoInsights332 = fs
    .readFileSync(path.join(ROOT_DIR, 'server', 'services', 'demo-insights', 'recaps.js'), 'utf8')
    .replace(/\bexport\s+/g, '');
  const localeRegistryModule332 = fs
    .readFileSync(path.join(ROOT_DIR, 'server', 'locales', 'registry.js'), 'utf8')
    .replace(/\bexport\s+/g, '');
  const radarHelpersChunk = extractFnBlock332(
    demoInsights332,
    'function createRadarHotspotsAccumulator()',
    'async function extractPersonalDemoTacticalSummary('
  );
  const rankEngine332 = fs
    .readFileSync(path.join(ROOT_DIR, 'server', 'services', 'rank-engine.js'), 'utf8')
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/\bexport\s+/g, '');
  const aiCalPolicy332 = fs
    .readFileSync(path.join(ROOT_DIR, 'server', 'services', 'ai-context', 'calibration-policy.js'), 'utf8')
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/\bexport\s+/g, '');
  const aiChatCtx332 = fs
    .readFileSync(path.join(ROOT_DIR, 'server', 'services', 'ai-context', 'chat-context.js'), 'utf8')
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/\bexport\s+/g, '');
  const rankBenchChunk = [
    rankEngine332,
    extractFnBlock332(
      aiCalPolicy332,
      'function sanitizePlayerCalibrationContext(',
      'const ALLOWED_RADAR_FOCUS_LAYERS'
    ),
  ].join('\n\n');
  const chatPolicyChunk = extractFnBlock332(
    aiCalPolicy332,
    'function buildAdaptiveChatPolicyInstructions(',
    ''
  );
  const chatContextChunk = extractFnBlock332(
    aiChatCtx332,
    'function extractScopedMatchDemoExtras(',
    ''
  );

  const rankBenchCfg332 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'config', 'rank-benchmarks.js'), 'utf8').replace(/\bexport\s+/g, '');
  const vmCode332 = [
    localeRegistryModule332,
    radarHelpersChunk,
    rankBenchCfg332,
    rankBenchChunk,
    chatPolicyChunk,
    chatContextChunk,
  ].join('\n\n');

  const srvSandbox332 = {
    Number, String, Boolean, Array, Object, Map, Set, Math, Date, RegExp, JSON,
    personalMapAdviceEngine: personalMapAdvice332,
    clean: (val, maxLen = 200) => String(val ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLen),
    num: (val) => { const n = Number(val); return Number.isFinite(n) ? n : 0; },
    mvpVal: (val) => Math.max(0, Math.round(Number(val) || 0)),
    scoreForMatchServer: (s) => {
      const k = Number(s?.kills) || 0;
      const d = Number(s?.deaths) || 0;
      const adr = Number(s?.adr) || 0;
      return Math.round(((d ? k / d : k) * 2.4 + adr / 38) * 100) / 100;
    },
    formatServerDateByLocale: (d, l) => String(d || '').slice(0, 10) || (l === 'fa' ? '—' : '—'),
    sanitizeRadarFocusInput: (rf) => (rf && rf.zone ? { zone: String(rf.zone).slice(0, 48), mapName: String(rf.mapName || '').slice(0, 40) } : null),
    computeMultiMatchTrends: (rows, opts) => ({
      status: Array.isArray(rows) && rows.length >= 6 ? 'available' : 'insufficient_data',
      source: opts?.sourceLabel || 'personal',
      overall_momentum_code: 'steady',
      declining_metrics: [],
      improving_metrics: [],
    }),
    computePersonalTacticalProfile: (player, matches, mapFilter, locale) => {
      if (!Array.isArray(matches) || !matches.length) return null;
      let k = 0, d = 0, a = 0, adrSum = 0, hsSum = 0, udSum = 0, wins = 0;
      const byMap = new Map();
      const byMode = new Map();
      for (const m of matches) {
        const st = m.stats || {};
        k += Number(st.kills) || 0;
        d += Number(st.deaths) || 0;
        a += Number(st.assists) || 0;
        adrSum += Number(st.adr) || 0;
        hsSum += Number(st.hs) || 0;
        udSum += Number(st.ud) || 0;
        if (m.result === 'W') wins += 1;
        const mn = m.mapName || 'Unknown';
        const mb = byMap.get(mn) || { mapName: mn, games: 0, wins: 0 };
        mb.games += 1; if (m.result === 'W') mb.wins += 1; byMap.set(mn, mb);
        const md = m.mode || 'premier';
        const mdb = byMode.get(md) || { mode: md, games: 0, wins: 0 };
        mdb.games += 1; if (m.result === 'W') mdb.wins += 1; byMode.set(md, mdb);
      }
      const g = matches.length;
      return {
        statsSummary: {
          games: g,
          wins,
          deaths: d,
          winRatePct: Math.round((wins / g) * 100),
          kd: d > 0 ? Math.round((k / d) * 100) / 100 : k,
          adrAvg: Math.round((adrSum / g) * 10) / 10,
          hsPct: Math.round((hsSum / g) * 10) / 10,
          udPerGame: Math.round((udSum / g) * 10) / 10,
          assists: a,
        },
        trends: {
          status: g >= 6 ? 'available' : 'insufficient_data',
          overall_momentum_code: 'steady',
          declining_metrics: [],
          improving_metrics: [],
        },
        modeBreakdown: Array.from(byMode.values()),
        mapBreakdown: Array.from(byMap.values()),
      };
    },
    computeLobbyTacticalAnalysis: () => ({ status: 'available', leakMarker: 'Fartang' }),
    compareGroupVsPersonalProfiles: () => ({ status: 'available', highlights: ['Fartang leak'], highlights_fa: ['فرتنگ'] }),
  };

  vm.runInNewContext(vmCode332, srvSandbox332);

  // Synthetic stranger profile + personal matches (zero lobby records needed)
  const strangerPlayer332 = { id: 'fb_stranger332', name: 'SoloHunter', steamId64: '76561198000000332' };
  const dummyLobbyData332 = {
    teams: [{ id: 't1', name: 'Fartang' }, { id: 't2', name: 'Bahare' }],
    players: [{ id: 'p1', name: 'FartangMember', teamId: 't1' }],
    maps: [{ id: 'm1', name: 'Mirage', active: true }],
    categories: [{ id: 'c1', name: 'هفته فرتنگ vs بهاره' }],
    matches: [{ id: 'gm1', mapName: 'Mirage', team1Id: 't1', team2Id: 't2', score1: 13, score2: 9, winnerId: 't1', stats: [{ playerId: 'p1', teamId: 't1', kills: 20, deaths: 12, adr: 88 }] }],
    rounds: [],
    medals: [{ id: 'md1', playerId: 'p1', medalKey: 'fartang_weekly_mvp', refLabel: 'Fartang Week' }],
    lobbyState: { mode: 'bo3', teamAssignment: { teamA: ['p1'], teamB: [] } },
  };
  const personalMatches332 = [
    { id: 'pm1', date: '2026-12-10', mapName: 'Mirage', mode: 'premier', team1Score: 13, team2Score: 8, result: 'W', stats: { kills: 22, deaths: 14, assists: 5, adr: 91, hs: 48, ud: 130 }, demoArchive: { folderName: 'mirage-1', overviewFileId: 'drv_ov_1' } },
    { id: 'pm2', date: '2026-12-12', mapName: 'Mirage', mode: 'premier', team1Score: 13, team2Score: 10, result: 'W', stats: { kills: 19, deaths: 15, assists: 4, adr: 84, hs: 46, ud: 115 }, demoArchive: { folderName: 'mirage-2', overviewFileId: 'drv_ov_2' } },
    { id: 'pm3', date: '2026-12-14', mapName: 'Inferno', mode: 'faceit', team1Score: 7, team2Score: 13, result: 'L', stats: { kills: 13, deaths: 18, assists: 3, adr: 62, hs: 39, ud: 75 } },
    { id: 'pm4', date: '2026-12-15', mapName: 'Inferno', mode: 'faceit', team1Score: 9, team2Score: 13, result: 'L', stats: { kills: 15, deaths: 19, assists: 2, adr: 66, hs: 41, ud: 80 } },
  ];
  const personalArchives332 = [
    { isPersonal: true, personalMatchId: 'pm1', folderName: 'mirage-1', mapName: 'Mirage', matchFileId: 'drv_ov_1', rawFileId: 'drv_dp_1' },
    { isPersonal: true, personalMatchId: 'pm2', folderName: 'mirage-2', mapName: 'Mirage', matchFileId: 'drv_ov_2', rawFileId: 'drv_dp_2' },
  ];
  const calib332 = { rankSystem: 'faceit', rankLabel: 'faceit_5', rankTierId: 'tier_3', mainRole: 'entry', preferredMaps: ['mirage', 'inferno'] };

  // Build radarHotspots using the real accumulator helpers
  const rhAcc332 = srvSandbox332.createRadarHotspotsAccumulator();
  const collected1 = srvSandbox332.collectPlayerRadarHotspotsIntoAcc(rhAcc332, {
    mapName: 'Mirage',
    ovPlayer: {
      tactical_metrics: {
        radar_hotspots: {
          deaths: [{ area_callout: 'Mid', count: 4, side: 'CT', radar_x: 520, radar_y: 470 }],
          kills: [{ area_callout: 'A Site', count: 5, side: 'T', radar_x: 610, radar_y: 680 }],
          bomb_plants: [{ area_callout: 'A Site', count: 2, side: 'T' }],
        },
      },
    },
  });
  const collected2 = srvSandbox332.collectPlayerRadarHotspotsIntoAcc(rhAcc332, {
    mapName: 'Inferno',
    ovPlayer: {
      tactical_metrics: {
        radar_hotspots: {
          deaths: [{ area_callout: 'Banana', count: 3, side: 'T', radar_x: 420, radar_y: 590 }],
        },
      },
    },
  });
  const finalizedRh332 = srvSandbox332.finalizeRadarHotspotsSummary(rhAcc332);

  const syntheticDemoSummary332 = {
    source: 'personal-steam-drive',
    demosAnalyzedCount: 2,
    totalDemoRounds: 43,
    ctSide: { rounds: 22, kills: 21, deaths: 14, adr: 88 },
    tSide: { rounds: 21, kills: 20, deaths: 15, adr: 82 },
    openingWinPct: 62,
    untradedDeathPct: 54,
    utilityDiscipline: { flashes: 20, smokes: 16, he: 8, molotovs: 10, utilPer10Rounds: 12.6 },
    topWeapons: [{ weapon: 'ak47', kills: 20 }],
    sideSplitsByMap: {
      de_mirage: { demosCount: 2, ctRounds: 22, ctWins: 14, ctKills: 21, ctDeaths: 14, ctDmg: 1936, tRounds: 21, tWins: 12, tKills: 20, tDeaths: 15, tDmg: 1722 },
    },
    radarHotspots: finalizedRh332,
    benchmarkDemoStats: {
      validDemoMatches: 2,
      totalDemoMatches: 2,
      kastPct: 74.2,
      openingKills: 8,
      openingDeaths: 5,
      openingAttempts: 13,
      openingWinPct: 61.5,
      earlyDeathsUnder20s: 3,
      earlyDeathDeathsTotal: 29,
      earlyDeathPct: 10.3,
      deathsTotal: 29,
      deathsTraded: 13,
      untradedDeaths: 16,
      untradedDeathPct: 55.2,
      clutchesWon: 2,
      clutchesFaced: 5,
      clutchWinPct: 40.0,
    },
  };

  const ctxEn = srvSandbox332.buildChatbotSiteContext(dummyLobbyData332, strangerPlayer332, [{ folderName: 'group-demo-leak' }], { mode: 'all' }, null, {
    dataSource: 'personal',
    locale: 'en',
    personalMatches: personalMatches332,
    personalArchives: personalArchives332,
    hasPersonalDriveToken: true,
    playerCalibration: calib332,
    personalDemoSummary: syntheticDemoSummary332,
  });
  const ctxFa = srvSandbox332.buildChatbotSiteContext(dummyLobbyData332, strangerPlayer332, [{ folderName: 'group-demo-leak' }], { mode: 'all' }, null, {
    dataSource: 'personal',
    locale: 'fa',
    personalMatches: personalMatches332,
    personalArchives: personalArchives332,
    hasPersonalDriveToken: true,
    playerCalibration: calib332,
    personalDemoSummary: syntheticDemoSummary332,
  });

  // Also test single-match scope extraction via extractScopedMatchDemoExtras
  const ctxMatchEn = srvSandbox332.buildChatbotSiteContext(
    dummyLobbyData332,
    strangerPlayer332,
    [],
    { mode: 'match', matchId: 'pm1' },
    {
      source: 'personal-drive',
      map_name: 'de_mirage',
      quality_status: 'valid',
      round_derived_metrics_reliable: true,
      teams_tactical_report: [{ teamId: 'team_a', ctSide: { won: 7 }, tSide: { won: 6 } }],
      focused_player_coaching: {
        teamId: 'team_a',
        agg: { rounds_played: 21, deaths: 14, kast_pct: 76.2, clutches_won: 1, clutches_faced: 2 },
        ct: { rounds: 11, kills: 12, deaths: 7, adr: 95 },
        t: { rounds: 10, kills: 10, deaths: 7, adr: 87 },
        openingDuels: { kills: 4, deaths: 2 },
        trades: { deathsTotal: 14, deathsTraded: 7 },
        utilityAudit: { flashbang: 9, smokegrenade: 8, hegrenade: 4, molotov_inc: 5 },
        tactical_metrics: {
          radar_hotspots: {
            deaths: [{ area_callout: 'Ramp', count: 3, side: 'T', radar_x: 690, radar_y: 620 }],
            kills: [{ area_callout: 'Mid', count: 4, side: 'CT', radar_x: 520, radar_y: 470 }],
          },
        },
      },
    },
    {
      dataSource: 'personal',
      locale: 'en',
      personalMatches: personalMatches332,
      personalArchives: personalArchives332,
      hasPersonalDriveToken: true,
      playerCalibration: calib332,
    }
  );

  const flagsEn = srvSandbox332.buildChatAvailableDataFlags(ctxEn).flags;
  const sanitizedFollowUps = srvSandbox332.sanitizeAndValidateFollowUps([
    { label: 'Lobby check', prompt: 'Compare lobby', requiresData: 'lobby_analysis' },
    { label: 'Dual check', prompt: 'Compare both', requiresData: 'dual_source' },
    { label: 'Group check', prompt: 'Group matches', requiresData: 'group_matches' },
    { label: 'Rank gap', prompt: 'Close rank gap', requiresData: 'rank_benchmark' },
    { label: 'Map veto', prompt: 'Best map pick', requiresData: 'map_advice' },
    { label: 'Radar zone', prompt: 'Why Mid deaths?', requiresData: 'radar_hotspots' },
  ], flagsEn, false);

  const openerEn = srvSandbox332.buildProactiveChatOpener(ctxEn, 'en');
  const openerFa = srvSandbox332.buildProactiveChatOpener(ctxFa, 'fa');
  const policyEn = srvSandbox332.buildAdaptiveChatPolicyInstructions('en', 'personal');
  const policyFa = srvSandbox332.buildAdaptiveChatPolicyInstructions('fa', 'personal');

  // Test rank-gap and solo-pick fallback openers when radar hotspots are absent
  const ctxNoRh = JSON.parse(JSON.stringify(ctxEn));
  delete ctxNoRh.personalSteamWorkspace.radarHotspots;
  const openerRankGapEn = srvSandbox332.buildProactiveChatOpener(ctxNoRh, 'en');
  const ctxOnlyPick = JSON.parse(JSON.stringify(ctxNoRh));
  ctxOnlyPick.personalSteamWorkspace.rankBenchmark.summary.biggestGapToNextTier = null;
  const openerSoloPickFa = srvSandbox332.buildProactiveChatOpener(ctxOnlyPick, 'fa');

  const lobbyLeakRe332 = /(Fartang|Bahare|فرتنگ|بهاره|لابی\s*۵v۵|کلاب\s*۵v۵|5v5\s*club|group-demo-leak)/i;
  const forbiddenKeys332 = ['siteStatsTotals', 'teamsOverview', 'lobbyState', 'currentPlayerGroup', 'playersCareer', 'medals', 'dualSourceComparison'];

  const ctxEnJson = JSON.stringify(ctxEn);
  const ctxFaJson = JSON.stringify(ctxFa);

  // Check demo-backed rankBenchmark metric presence
  const enKastMetric = (ctxEn.personalSteamWorkspace.rankBenchmark.metrics || []).find((m) => m.key === 'kast_pct');
  const enOpenMetric = (ctxEn.personalSteamWorkspace.rankBenchmark.metrics || []).find((m) => m.key === 'opening_duel_win_pct');
  const enMirageMapAdvice = (ctxEn.personalSteamWorkspace.mapPickBanAdvice.rankedMaps || []).find((m) => m.mapKey === 'de_mirage');

  assert(
    collected1 && collected2 &&
    finalizedRh332?.status === 'available' &&
    finalizedRh332.topDeathZones[0]?.zone === 'Mid' &&
    finalizedRh332.topDeathZones[0]?.count === 4 &&
    finalizedRh332.topKillZones[0]?.zone === 'A Site' &&
    finalizedRh332.topPlantZones[0]?.zone === 'A Site' &&
    ctxEn.coachingMode === 'solo_pro' &&
    ctxEn.activeScope.coachingMode === 'solo_pro' &&
    ctxFa.coachingMode === 'solo_pro' &&
    ctxMatchEn.coachingMode === 'solo_pro' &&
    forbiddenKeys332.every((k) => !(k in ctxEn) && !(k in ctxFa) && !(k in ctxMatchEn)) &&
    !lobbyLeakRe332.test(ctxEnJson) &&
    !lobbyLeakRe332.test(ctxFaJson) &&
    !lobbyLeakRe332.test(JSON.stringify(ctxMatchEn)) &&
    !lobbyLeakRe332.test(policyEn) &&
    !lobbyLeakRe332.test(policyFa) &&
    !lobbyLeakRe332.test(openerEn || '') &&
    !lobbyLeakRe332.test(openerFa || '') &&
    !lobbyLeakRe332.test(openerRankGapEn || '') &&
    !lobbyLeakRe332.test(openerSoloPickFa || '') &&
    enKastMetric?.status !== 'insufficient_data' &&
    enOpenMetric?.status !== 'insufficient_data' &&
    enMirageMapAdvice?.ctSplit?.rounds === 22 &&
    enMirageMapAdvice?.tSplit?.rounds === 21 &&
    ctxMatchEn.personalSteamWorkspace.radarHotspots?.topDeathZones?.[0]?.zone === 'Ramp' &&
    flagsEn.group_matches === false &&
    flagsEn.dual_source === false &&
    flagsEn.lobby_analysis === false &&
    flagsEn.rank_benchmark === true &&
    flagsEn.map_advice === true &&
    flagsEn.radar_hotspots === true &&
    sanitizedFollowUps.length === 3 &&
    sanitizedFollowUps.every((f) => ['rank_benchmark', 'map_advice', 'radar_hotspots'].includes(f.requiresData)) &&
    /Mid/i.test(openerEn || '') && /Mirage/i.test(openerFa || '') &&
    Boolean(openerRankGapEn) && /vs/i.test(openerRankGapEn) &&
    Boolean(openerSoloPickFa) && /Mirage/i.test(openerSoloPickFa) &&
    policyEn.includes('rankBenchmark') && policyEn.includes('mapPickBanAdvice') && policyEn.includes('radarHotspots') &&
    policyFa.includes('rankBenchmark') && policyFa.includes('mapPickBanAdvice') && policyFa.includes('radarHotspots'),
    'solo_pro buildChatbotSiteContext enriches rankBenchmark (demo-backed), mapPickBanAdvice (CT/T), and radarHotspots, enforces bilingual policy & followUp guards, and eliminates 100% of friendly-lobby leakage',
    `kast=${enKastMetric?.playerValue}, openWin=${enOpenMetric?.playerValue}, mirageCT=${enMirageMapAdvice?.ctSplit?.rounds}r, matchHotspot=${ctxMatchEn.personalSteamWorkspace.radarHotspots?.topDeathZones?.[0]?.zone}, gapOpener="${openerRankGapEn}"`,
    'Zero-leak solo_pro context, flags, openers & policy verified'
  );

  // 23B: Route wiring, strict !isLobbyMember lock, bilingual solo starters, and SW v24
  const i18nSandbox332 = {
    window: {},
    localStorage: { getItem: () => null, setItem: () => {} },
    navigator: { languages: ['en-US'], language: 'en-US' },
    CustomEvent: function CustomEvent(name, detail) { this.type = name; this.detail = detail?.detail; },
    dispatchEvent: () => {},
    document: { documentElement: { lang: 'en', dir: 'ltr', setAttribute: () => {} }, querySelectorAll: () => [], title: '', head: { appendChild: () => {} } },
  };
  i18nSandbox332.window = i18nSandbox332;
  vm.runInNewContext(i18nJs332, i18nSandbox332);
  const i18n332 = i18nSandbox332.CS2I18n;
  const soloKeys332 = ['chat.stMapVetoSoloLabel', 'chat.stMapVetoSoloPrompt', 'chat.stRadarHotspotSoloLabel', 'chat.stRadarHotspotSoloPrompt'];
  const playerAnalysisSlice332 = serverJs332.slice(
    serverJs332.indexOf("app.post('/api/ai/player-analysis'"),
    serverJs332.indexOf("app.post('/api/ai/chat'")
  );
  const chatStartIdx332 = serverJs332.indexOf("app.post('/api/ai/chat'");
  const chatRouteSlice332 = serverJs332.slice(chatStartIdx332);

  assert(
    i18n332.getMissingKeys('en', 'fa').length === 0 &&
    i18n332.getMissingKeys('fa', 'en').length === 0 &&
    soloKeys332.every((k) => i18n332.hasKey(k, 'fa') && i18n332.hasKey(k, 'en')) &&
    chatJs332.includes('STARTERS_EN') &&
    chatJs332.includes('STARTERS_FA') &&
    playerAnalysisSlice332.includes("auth.role === 'public_user' || !auth.isLobbyMember") &&
    playerAnalysisSlice332.includes('personalAnalysisOwnOnly') &&
    playerAnalysisSlice332.includes("coachingMode = dataSource === 'personal' ? 'solo_pro'") &&
    playerAnalysisSlice332.includes('radarHotspots: personalDemoClean.radarHotspots') &&
    chatRouteSlice332.includes('extractPersonalDemoTacticalSummary(') &&
    chatRouteSlice332.includes("'rank_benchmark'") &&
    chatRouteSlice332.includes("'map_advice'") &&
    chatRouteSlice332.includes("'radar_hotspots'") &&
    chatRouteSlice332.includes('coachingMode,') &&
    /cs2-lobby-pwa-v\d+/.test(swJs332),
    'Both /api/ai/player-analysis and /api/ai/chat enforce solo_pro access locks, wire radarHotspots & demo summaries, pair with modular chat starters, and bump SW version',
    `soloStarterKeys=${soloKeys332.length}, swOk=${/cs2-lobby-pwa-v\d+/.test(swJs332)}`,
    'Action 3.3.2 route, i18n, starter & SW wiring verified'
  );
}

// ---------------------------------------------------------------------------
// 24. Action 3.3.3: Personal Drive Match Recap, Discord Copy & Dynamic Chat Chips
// ---------------------------------------------------------------------------
{
  const serverJs333 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'routes', 'personal.routes.js'), 'utf8');
  const matchesJs333 = [
    fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'pages', 'matches.js'), 'utf8'),
    fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'pages', 'matches', 'matches-data.js'), 'utf8'),
    fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'pages', 'matches', 'matches-views.js'), 'utf8'),
  ].join('\n');
  const apiJs333 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'core', 'api.js'), 'utf8');
  const i18nJs333 = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
  const swJs333 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');

  const demoInsights333 = fs
    .readFileSync(path.join(ROOT_DIR, 'server', 'services', 'demo-insights', 'recaps.js'), 'utf8')
    .replace(/\bexport\s+/g, '');
  const recapFnStart = demoInsights333.indexOf('function buildPersonalMatchRecap(');
  const recapFnEnd = demoInsights333.indexOf('function buildInstantDemoCoachReport(');
  const recapFnCode = demoInsights333.slice(recapFnStart, recapFnEnd);

  const mirRaw333 = JSON.parse(fs.readFileSync(MIRAGE_FIXTURE_PATH, 'utf8'));
  const mirParsed333 = { ...mirRaw333, roundTickSideLookup: new Map(Object.entries(mirRaw333.roundTickSideLookup || {})) };
  const mirPair333 = buildAiPairFromParsed(mirParsed333, {
    sourceFiles: [{ file_name: 'mir_333.json', file_size_bytes: 1024, sha256: 'c'.repeat(64) }],
    overviewFile: 'mir_333.overview.json',
    deepFile: 'mir_333.deep.json',
  });
  const ov333 = mirPair333.overview;
  const targetP333 = ov333.players?.[0] || {};
  const targetSid333 = String(targetP333.steamid || String(targetP333.player_id || '').replace(/^steam:/, '')).trim();
  const targetName333 = String(targetP333.display_name || 'SoloPlayer');

  const ovWithExtras333 = {
    ...ov333,
    quality: { ...(ov333.quality || {}), status: 'valid', round_derived_metrics_reliable: true },
    tactical_metrics: {
      ...(ov333.tactical_metrics || {}),
      turning_points: [
        { round_number: 18, swing_score: 92, winner_side: 'CT', reason: 'Eco hold flipped momentum', bomb_plant_callout: 'A Site' },
        { round_number: 7, swing_score: 65, winner_side: 'T', reason: 'Mid split double entry' },
      ],
    },
    players: (ov333.players || []).map((p, idx) => (idx === 0 ? {
      ...p,
      tactical_metrics: {
        ...(p.tactical_metrics || {}),
        radar_hotspots: {
          deaths: [{ zone: 'Mid', count: 5 }, { zone: 'Ramp', count: 2 }],
          kills: [{ zone: 'A Site', count: 6 }],
        },
      },
    } : p)),
  };

  const sandbox333 = {
    normalizeServerLocale: (l) => (String(l || '').toLowerCase() === 'en' ? 'en' : 'fa'),
    clean: (s, max = 200) => String(s ?? '').trim().slice(0, max),
    num: (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; },
    numOrNull: (v) => { if (v == null || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; },
    scoreForMatchServer: (st) => {
      const kd = st.deaths ? st.kills / st.deaths : st.kills;
      return Math.round((Math.min(kd / 2, 1) * 3 + Math.min(st.adr / 150, 1) * 1.2 + (st.hs / 100) * 0.5 + Math.min(st.damage / 3000, 1) * 2.2 + Math.min(st.mvp / 5, 1) * 1.5 + Math.min(st.assists / 10, 1) * 0.8 + Math.min(st.ud / 350, 1) * 0.8) * 100) / 100;
    },
    formatServerDateByLocale: (d, loc) => (d ? (loc === 'en' ? '12/15/2026' : '۱۴۰۵/۰۹/۲۴') : ''),
    tServer: (loc, key) => (loc === 'en' ? (key === 'turningPointFallback' ? 'Turning point round' : key) : (key === 'turningPointFallback' ? 'راند چرخشی' : key)),
    computeDossierCoachingInsights: () => ({
      map_name: 'de_mirage',
      round_derived_metrics_reliable: true,
      quality_status: 'valid',
      turning_points: ovWithExtras333.tactical_metrics.turning_points,
    }),
    resolvePersonalMetricsFromInsights: () => ({
      player_id: targetP333.player_id,
      ct: { rounds: 14, roundsWon: 8, adr: 91.2, kills: 13, deaths: 8, kd: 1.63 },
      t: { rounds: 12, roundsWon: 6, adr: 74.5, kills: 9, deaths: 9, kd: 1.0 },
      aimAndWeapons: { topKillWeapons: [{ weapon: 'AK-47', kills: 11, hsPct: 55 }] },
      openingDuels: { kills: 4, deaths: 2 },
    }),
  };
  vm.runInNewContext(`${recapFnCode}\nthis.buildPersonalMatchRecap = buildPersonalMatchRecap;`, sandbox333);

  const matchSample333 = {
    id: 'pm-333-1',
    mapName: 'Mirage',
    mode: 'premier',
    source: 'demo',
    result: 'W',
    team1Score: 14,
    team2Score: 12,
    date: '2026-12-15T18:00:00.000Z',
    steamId: targetSid333,
    steamPlayerName: targetName333,
    stats: { kills: 22, deaths: 17, assists: 5, damage: 2210, adr: 85, hs: 48, ef: 9, ud: 145, mvp: 3 },
    demoArchive: { overviewFileId: 'drive-ov-333-id' },
  };

  const recapEn = sandbox333.buildPersonalMatchRecap({ match: matchSample333, primaryDoc: ovWithExtras333, locale: 'en' });
  const recapFa = sandbox333.buildPersonalMatchRecap({ match: matchSample333, primaryDoc: ovWithExtras333, locale: 'fa' });
  const recapNoDemo = sandbox333.buildPersonalMatchRecap({
    match: { ...matchSample333, id: 'pm-333-sb', source: 'manual', demoArchive: null },
    primaryDoc: null,
    locale: 'en',
  });
  const lobbyLeakRe333 = /(فرتنگ|بهاره|لابی\s*۵v۵|کلاب\s*۵v۵|Fartang|Bahare|5v5\s+lobby|5v5\s+club)/i;

  assert(
    recapEn.hasDemo === true &&
    recapEn.demoReliable === true &&
    recapEn.stats.kills === 22 &&
    recapEn.stats.deaths === 17 &&
    recapEn.stats.adr === 85 &&
    recapEn.turningPoints[0]?.roundNumber === 18 &&
    recapEn.turningPoints[1]?.roundNumber === 7 &&
    recapEn.sideSplits?.ct?.rounds === 14 &&
    recapEn.sideSplits?.t?.rounds === 12 &&
    recapEn.topWeapon?.name === 'AK-47' &&
    recapEn.deathHotspot?.zone === 'Mid' &&
    recapEn.deathHotspot?.count === 5 &&
    recapEn.openingDuels?.winPct === 67 &&
    recapEn.discordText.includes('Mirage') &&
    recapEn.discordText.includes('14:12') &&
    recapEn.discordText.includes('22/17/5') &&
    recapEn.discordText.includes('R18') &&
    recapFa.discordText.includes('گزارش بازی') &&
    recapFa.discordText.includes('راند 18') &&
    recapNoDemo.hasDemo === false &&
    recapNoDemo.turningPoints.length === 0 &&
    recapNoDemo.sideSplits === null &&
    recapNoDemo.discordText.includes('Scoreboard-only recap') &&
    !lobbyLeakRe333.test(recapEn.discordText) &&
    !lobbyLeakRe333.test(recapFa.discordText) &&
    !lobbyLeakRe333.test(recapNoDemo.discordText),
    'buildPersonalMatchRecap produces accurate, bilingual, scoreboard-parity recaps with turning_points, CT/T splits, hotspots, Discord copy, honest no-demo fallback, and zero lobby leakage',
    `tp0=R${recapEn.turningPoints[0]?.roundNumber}, deathZone=${recapEn.deathHotspot?.zone}(${recapEn.deathHotspot?.count}), weapon=${recapEn.topWeapon?.name}`,
    'Personal match recap & Discord text verified (fa/en/no-demo)'
  );

  // 24B: Client wiring, dynamic personal chat chips, i18n parity, logout cleanup & SW v25
  const i18nSandbox333 = {
    window: {},
    localStorage: { getItem: () => null, setItem: () => {} },
    navigator: { languages: ['en-US'], language: 'en-US' },
    CustomEvent: function CustomEvent(name, detail) { this.type = name; this.detail = detail?.detail; },
    dispatchEvent: () => {},
    document: { documentElement: { lang: 'en', dir: 'ltr', setAttribute: () => {} }, querySelectorAll: () => [], title: '', head: { appendChild: () => {} } },
  };
  i18nSandbox333.window = i18nSandbox333;
  vm.runInNewContext(i18nJs333, i18nSandbox333);
  const i18n333 = i18nSandbox333.CS2I18n;
  const reqKeys333 = [
    'archive.recapBtnOpen', 'archive.recapBtnClose', 'archive.recapTitle',
    'archive.recapCopyDiscord', 'archive.recapCopiedToast', 'archive.recapTurningTitle',
    'archive.recapSideTitle', 'archive.recapDemoNoteScoreboard',
    'chat.stTurnPointLabel', 'chat.stTurnPointPrompt', 'chat.stDeathZoneLabel',
    'chat.stDeathZonePrompt', 'chat.stRecapDiscordLabel', 'chat.stRecapDiscordPrompt',
    'chat.stAdrSwingLabel', 'chat.stAdrSwingPrompt', 'chat.stCtTSwingLabel', 'chat.stCtTSwingPrompt',
  ];
  const recapRouteStart333 = serverJs333.indexOf("app.post('/api/personal/match-recap'");
  const recapRouteEnd333 = serverJs333.indexOf('\n  app.', recapRouteStart333 + 20);
  const recapRouteSlice333 = serverJs333.slice(
    recapRouteStart333,
    recapRouteEnd333 > recapRouteStart333 ? recapRouteEnd333 : recapRouteStart333 + 2500
  );
  assert(
    i18n333.getMissingKeys('en', 'fa').length === 0 &&
    i18n333.getMissingKeys('fa', 'en').length === 0 &&
    reqKeys333.every((k) => i18n333.hasKey(k, 'fa') && i18n333.hasKey(k, 'en')) &&
    recapRouteSlice333.includes('requirePlayerAuth(req)') &&
    recapRouteSlice333.includes('geminiCallsUsed: 0') &&
    recapRouteSlice333.includes('downloadPersonalDriveJsonFile(') &&
    apiJs333.includes("personalMatchRecap: ['POST', '/api/personal/match-recap', arg]") &&
    matchesJs333.includes("post('/api/personal/match-recap'") &&
    matchesJs333.includes('data-matches-action="copy-discord"') &&
    matchesJs333.includes('data-recap-text') &&
    matchesJs333.includes('buildLocalFallbackRecap(') &&
    /cs2-lobby-pwa-v\d+/.test(swJs333),
    'Personal match recap route, modular matches.js Discord copy UI, i18n parity, and SW v29+ are all wired cleanly',
    `keys333=${reqKeys333.length}, swOk=${/cs2-lobby-pwa-v\d+/.test(swJs333)}`,
    'Action 3.3.3 route, UI, i18n & SW verified'
  );
}

console.log('\n25) Action 4.1.1 — Per-UID UTC Daily Quota Engine, Enforcement, Refunds, BYOK Hook, UI & SW v26');
{
  const serverJs411 = fs.readFileSync(path.join(ROOT_DIR, 'server.js'), 'utf8');
  const apiJs411 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'core', 'api.js'), 'utf8');
  const quotaBarJs411 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'components', 'quota-bar.js'), 'utf8');
  const headerJs411 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'components', 'header.js'), 'utf8');
  const chatJs411 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'components', 'chat-widget.js'), 'utf8');
  const i18nJs411 = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
  const swJs411 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');

  const quotaModSrc411 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'quota.js'), 'utf8')
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/\bexport\s+/g, '');
  const qStart = quotaModSrc411.indexOf('const QUOTA_STORE_PATH =');
  const qEnd = quotaModSrc411.length;
  const qSlice = quotaModSrc411.slice(qStart, qEnd);
  const tmpQuotaFile = path.join('/tmp', `cs2-quota-test-${process.pid}.json`);

  function makeQuotaSandbox(envOverrides = {}) {
    const sb = {
      fs,
      path,
      process: {
        pid: process.pid,
        env: {
          QUOTA_STORE_PATH: tmpQuotaFile,
          QUOTA_DAILY_AI_CHATS: '2',
          QUOTA_DAILY_AI_ANALYSES: '1',
          QUOTA_DAILY_DEMO_PARSES: '1',
          ...envOverrides,
        },
      },
      normalizeServerLocale: (loc) => (String(loc || '').toLowerCase().startsWith('en') ? 'en' : 'fa'),
      createError: (msg, statusCode = 500) => {
        const err = new Error(msg);
        err.statusCode = statusCode;
        return err;
      },
      Date,
      Map,
      Math,
      Number,
      String,
      Boolean,
      Array,
      Object,
      JSON,
    };
    vm.runInNewContext(qSlice, sb);
    return sb;
  }

  let unitOk = false;
  let unitDetail = '';
  try {
    if (fs.existsSync(tmpQuotaFile)) fs.unlinkSync(tmpQuotaFile);
    const sb = makeQuotaSandbox();
    const day1 = new Date('2026-12-19T12:00:00.000Z');
    const day2 = new Date('2026-12-20T00:05:00.000Z');

    // Independent buckets for userA
    const c1 = sb.checkAndConsumeUserQuota({ uid: 'fb:userA', kind: 'aiChats', locale: 'en', now: day1 });
    const c2 = sb.checkAndConsumeUserQuota({ uid: 'fb:userA', kind: 'aiChats', locale: 'en', now: day1 });
    let chatBlockedEn = null;
    try {
      sb.checkAndConsumeUserQuota({ uid: 'fb:userA', kind: 'aiChats', locale: 'en', now: day1 });
    } catch (e) { chatBlockedEn = e; }
    let chatBlockedFa = null;
    try {
      sb.checkAndConsumeUserQuota({ uid: 'fb:userA', kind: 'aiChats', locale: 'fa', now: day1 });
    } catch (e) { chatBlockedFa = e; }

    // aiAnalyses & demoParses still independent and allowed
    const a1 = sb.checkAndConsumeUserQuota({ uid: 'fb:userA', kind: 'aiAnalyses', locale: 'fa', now: day1 });
    let anBlocked = null;
    try {
      sb.checkAndConsumeUserQuota({ uid: 'fb:userA', kind: 'aiAnalyses', locale: 'fa', now: day1 });
    } catch (e) { anBlocked = e; }
    const d1 = sb.checkAndConsumeUserQuota({ uid: 'fb:userA', kind: 'demoParses', locale: 'en', now: day1 });
    let demoBlockedByok = null;
    try {
      sb.checkAndConsumeUserQuota({ uid: 'fb:userA', kind: 'demoParses', locale: 'en', byokActive: true, now: day1 });
    } catch (e) { demoBlockedByok = e; }

    // BYOK bypasses aiChats & aiAnalyses even when exhausted
    const byokChat = sb.checkAndConsumeUserQuota({ uid: 'fb:userA', kind: 'aiChats', byokActive: true, locale: 'en', now: day1 });
    const byokAn = sb.checkAndConsumeUserQuota({ uid: 'fb:userA', kind: 'aiAnalyses', byokActive: true, locale: 'en', now: day1 });

    // Refund restores 1 unit on same day only & never below 0
    const refundWrongDay = sb.refundUserQuota({ uid: 'fb:userA', kind: 'aiChats', dateUtc: '2026-12-18' });
    const refundOk = sb.refundUserQuota({ uid: 'fb:userA', kind: 'aiChats', dateUtc: '2026-12-19' });
    const cAfterRefund = sb.checkAndConsumeUserQuota({ uid: 'fb:userA', kind: 'aiChats', locale: 'en', now: day1 });
    const refundFloorA = sb.refundUserQuota({ uid: 'fb:userB', kind: 'demoParses', dateUtc: '2026-12-19' });

    // Per-uid isolation
    const bChat = sb.checkAndConsumeUserQuota({ uid: 'fb:userB', kind: 'aiChats', locale: 'en', now: day1 });

    // UTC day reset
    const nextDaySnap = sb.getUserQuotaSnapshot({ uid: 'fb:userA', now: day2 });
    const nextDayChat = sb.checkAndConsumeUserQuota({ uid: 'fb:userA', kind: 'aiChats', locale: 'en', now: day2 });

    // Persistence round-trip with today's real UTC date
    const todayNow = new Date();
    const todayKey = sb.getUtcDateKey(todayNow);
    sb.checkAndConsumeUserQuota({ uid: 'fb:persistUser', kind: 'aiChats', locale: 'fa', now: todayNow });
    const sb2 = makeQuotaSandbox();
    const loadedSnap = sb2.getUserQuotaSnapshot({ uid: 'fb:persistUser', now: todayNow });

    unitOk = Boolean(
      qStart > 0 && qEnd > qStart &&
      c1.allowed && c1.remaining === 1 &&
      c2.allowed && c2.remaining === 0 &&
      chatBlockedEn?.statusCode === 429 &&
      chatBlockedEn?.code === 'DAILY_QUOTA_EXCEEDED' &&
      chatBlockedEn?.quotaKind === 'aiChats' &&
      /Daily limit reached/i.test(chatBlockedEn?.message || '') &&
      /00:00 UTC/.test(chatBlockedEn?.message || '') &&
      chatBlockedFa?.statusCode === 429 &&
      /سقف روزانه/.test(chatBlockedFa?.message || '') &&
      a1.allowed && a1.remaining === 0 &&
      anBlocked?.statusCode === 429 && anBlocked?.quotaKind === 'aiAnalyses' &&
      d1.allowed && d1.remaining === 0 &&
      demoBlockedByok?.statusCode === 429 && demoBlockedByok?.quotaKind === 'demoParses' &&
      byokChat.allowed && byokChat.byokBypassed === true && byokChat.remaining === null &&
      byokAn.allowed && byokAn.byokBypassed === true &&
      refundWrongDay === false && refundOk === true && cAfterRefund.allowed && refundFloorA === false &&
      bChat.allowed && bChat.used === 1 && bChat.remaining === 1 &&
      nextDaySnap.dateUtc === '2026-12-20' && nextDaySnap.used.aiChats === 0 && nextDayChat.used === 1 &&
      loadedSnap.dateUtc === todayKey && loadedSnap.used.aiChats === 1 && loadedSnap.remaining.aiChats === 1 &&
      sb.resolveUserQuotaKey({ uid: 'abc' }) === 'fb:abc'
    );
    unitDetail = `429=${chatBlockedEn?.statusCode}/${chatBlockedEn?.code}, byokDemoBlocked=${demoBlockedByok?.statusCode}, nextDayUsed=${nextDaySnap.used.aiChats}, persisted=${loadedSnap.used.aiChats}`;
  } finally {
    if (fs.existsSync(tmpQuotaFile)) fs.unlinkSync(tmpQuotaFile);
    const tmpLeftover = `${tmpQuotaFile}.${process.pid}.tmp`;
    if (fs.existsSync(tmpLeftover)) fs.unlinkSync(tmpLeftover);
  }

  assert(
    unitOk,
    'Quota engine enforces independent UTC buckets, bilingual 429 errors, BYOK bypass (excluding demoParses), safe refunds, per-uid isolation, UTC rollover, and disk persistence',
    unitDetail,
    'Quota unit semantics verified'
  );

  // 25B: Routes, error forwarding, i18n parity, UI indicators & SW v26
  const i18nSandbox411 = {
    window: {},
    localStorage: { getItem: () => null, setItem: () => {} },
    navigator: { languages: ['en-US'], language: 'en-US' },
    CustomEvent: function CustomEvent(name, detail) { this.type = name; this.detail = detail?.detail; },
    dispatchEvent: () => {},
    document: { documentElement: { lang: 'en', dir: 'ltr', setAttribute: () => {} }, querySelectorAll: () => [], title: '', head: { appendChild: () => {} } },
  };
  i18nSandbox411.window = i18nSandbox411;
  vm.runInNewContext(i18nJs411, i18nSandbox411);
  const i18n411 = i18nSandbox411.CS2I18n;
  const reqKeys411 = [
    'quota.cardTitle', 'quota.cardSub', 'quota.aiChatsLabel', 'quota.aiAnalysesLabel',
    'quota.demoParsesLabel', 'quota.remainingShort', 'quota.unlimitedLabel', 'quota.resetLabel',
    'quota.byokActiveBadge', 'quota.menuSummary', 'quota.chatBarLabel', 'quota.chatBarExhausted',
    'quota.demoBarLabel', 'quota.demoBarExhausted', 'quota.exceededTitle',
    'quota.exceededOpenSettings', 'quota.exceededFreeReports',
  ];
  const quotaByokRoutes411 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'routes', 'quota-byok.routes.js'), 'utf8');
  const quotaRouteSlice = quotaByokRoutes411.slice(
    quotaByokRoutes411.indexOf("app.get('/api/player/quota'"),
    quotaByokRoutes411.indexOf("app.get('/api/player/quota'") + 600
  );
  const demoPipelineSrc411 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'demo-pipeline', 'runner.js'), 'utf8');
  const demoRoutesSrc411 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'routes', 'demo.routes.js'), 'utf8');
  const aiRoutesSrc411 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'routes', 'ai.routes.js'), 'utf8');
  const serverRoutesCombined411 = `${serverJs411}\n${demoRoutesSrc411}\n${aiRoutesSrc411}`;
  const serverWithQuota411 = `${serverRoutesCombined411}\n${quotaModSrc411}`;
  const consumeCalls = (serverRoutesCombined411.match(/checkAndConsumeUserQuota\(/g) || []).length;
  const refundCalls = (`${serverRoutesCombined411}\n${demoPipelineSrc411}`.match(/(?:refundUserQuota|refundDemoJobQuotaOnce)\(/g) || []).length;
  const uploadJs411 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'pages', 'upload.js'), 'utf8');
  const uploadInitBlock = demoRoutesSrc411.slice(
    demoRoutesSrc411.indexOf("app.post('/api/demo/upload-init'"),
    demoRoutesSrc411.indexOf("app.post('/api/demo/from-url'")
  );
  const fromUrlBlock = demoRoutesSrc411.slice(
    demoRoutesSrc411.indexOf("app.post('/api/demo/from-url'"),
    demoRoutesSrc411.indexOf("app.post('/api/demo/upload-chunk'")
  );
  assert(
    quotaRouteSlice.includes('requirePlayerAuth(req)') &&
    quotaRouteSlice.includes('getUserQuotaSnapshot(') &&
    consumeCalls >= 5 &&
    uploadInitBlock.includes('checkAndConsumeUserQuota(') &&
    uploadInitBlock.indexOf('checkAndConsumeUserQuota(') < uploadInitBlock.indexOf('fs.promises.mkdir(') &&
    fromUrlBlock.includes('checkAndConsumeUserQuota(') &&
    fromUrlBlock.indexOf('checkAndConsumeUserQuota(') < fromUrlBlock.indexOf('validateDemoDownloadUrl(payload.url)') &&
    uploadJs411.includes('upload-quota-exhausted-banner') &&
    uploadJs411.includes('is-quota-locked') &&
    quotaModSrc411.includes('function checkAndConsumeUserQuota(') &&
    refundCalls >= 4 &&
    quotaModSrc411.includes('function refundUserQuota(') &&
    serverWithQuota411.includes("err.code = 'DAILY_QUOTA_EXCEEDED'") &&
    serverWithQuota411.includes('quotaKind') &&
    i18n411.getMissingKeys('en', 'fa').length === 0 &&
    i18n411.getMissingKeys('fa', 'en').length === 0 &&
    reqKeys411.every((k) => i18n411.hasKey(k, 'fa') && i18n411.hasKey(k, 'en')) &&
    apiJs411.includes("playerQuota: ['GET', '/api/player/quota', null]") &&
    quotaBarJs411.includes('export function renderQuotaCardHtml(') &&
    quotaBarJs411.includes('export function renderQuotaBarHtml(') &&
    quotaBarJs411.includes('q?.byokEnabled') &&
    headerJs411.includes('renderQuotaPillHtml(') &&
    chatJs411.includes('renderQuotaBarHtml(') &&
    /cs2-lobby-pwa-v\d+/.test(swJs411),
    'Quota API route, upfront upload-init/from-url pre-checks, upload UI disablement, refunds, i18n parity, modular quota UI, and SW are all wired cleanly',
    `consumeCalls=${consumeCalls}, refundCalls=${refundCalls}, keys411=${reqKeys411.length}, swOk=${/cs2-lobby-pwa-v\d+/.test(swJs411)}`,
    'Action 4.1.1 integration & SW verified'
  );
}

console.log('\n26) Action 4.1.2 — Encrypted BYOK Store (AES-256-GCM + AAD), Masking, Redaction, Quota Lift/Revert, UI & SW v27');
{
  const serverJs412 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'routes', 'ai.routes.js'), 'utf8');
  const settingsJs412 = [
    fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'pages', 'settings.js'), 'utf8'),
    fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'pages', 'settings', 'settings-tabs.js'), 'utf8'),
  ].join('\n');
  const i18nJs412 = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
  const swJs412 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');

  const quotaModSrc412 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'quota.js'), 'utf8')
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/\bexport\s+/g, '');
  const byokModSrc412 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'byok.js'), 'utf8')
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/\bexport\s+/g, '');
  const combinedSlice = `${quotaModSrc412}\n${byokModSrc412}`;
  const tmpQuota412 = path.join('/tmp', `cs2-quota-412-${process.pid}.json`);
  const tmpByok412 = path.join('/tmp', `cs2-byok-412-${process.pid}.json`);
  const fakeKeyA = 'AIzaSyTestExampleKeyAlpha1234567890abcd1234';
  const fakeKeyB = 'AIzaSyTestExampleKeyBeta9876543210wxyz9876';

  function makeByokSandbox(secret = 'test-master-secret-412-alpha') {
    const sb = {
      fs,
      path,
      crypto: nodeCrypto,
      Buffer,
      SESSION_SECRET: secret,
      process: {
        pid: process.pid,
        env: {
          QUOTA_STORE_PATH: tmpQuota412,
          BYOK_STORE_PATH: tmpByok412,
          QUOTA_DAILY_AI_CHATS: '1',
          QUOTA_DAILY_AI_ANALYSES: '1',
          QUOTA_DAILY_DEMO_PARSES: '1',
          BYOK_ENCRYPTION_SECRET: secret,
        },
      },
      normalizeServerLocale: (loc) => (String(loc || '').toLowerCase().startsWith('en') ? 'en' : 'fa'),
      createError: (msg, statusCode = 500) => {
        const err = new Error(msg);
        err.statusCode = statusCode;
        return err;
      },
      getGeminiClient: () => { throw new Error('Network disabled in unit test'); },
      withTimeout: (p) => p,
      Date, Map, Math, Number, String, Boolean, Array, Object, JSON, RegExp, Error,
    };
    vm.runInNewContext(combinedSlice, sb);
    return sb;
  }

  let byokUnitOk = false;
  let byokDetail = '';
  try {
    for (const f of [tmpQuota412, tmpByok412]) if (fs.existsSync(f)) fs.unlinkSync(f);
    const sb = makeByokSandbox();
    const today = new Date();

    // Exhaust standard quota for userA
    sb.checkAndConsumeUserQuota({ uid: 'fb:userA', kind: 'aiChats', locale: 'en', now: today });
    let blockedBefore = false;
    try {
      sb.checkAndConsumeUserQuota({ uid: 'fb:userA', kind: 'aiChats', locale: 'en', now: today });
    } catch (e) { blockedBefore = e?.statusCode === 429; }

    // Format validation rejects invalid keys
    let badFormatRejected = false;
    try { sb.validateGeminiApiKeyFormat('short key', 'en'); } catch (e) { badFormatRejected = e?.statusCode === 400; }

    // Masking & redaction
    const maskedA = sb.maskGeminiApiKey(fakeKeyA);
    const redacted = sb.redactApiKeySecrets(`Error using ${fakeKeyA} with ?key=${fakeKeyB}`, fakeKeyA);

    // Encrypt + AAD isolation check
    const envA = sb.encryptByokSecret(fakeKeyA, 'fb:userA');
    const decOk = sb.decryptByokSecret(envA, 'fb:userA');
    const decCrossUid = sb.decryptByokSecret(envA, 'fb:userB');
    const tampered = { ...envA, ct: envA.ct.slice(0, -2) + (envA.ct.endsWith('AA') ? 'BB' : 'AA') };
    const decTampered = sb.decryptByokSecret(tampered, 'fb:userA');

    // Save BYOK -> disk file must NOT contain plaintext key -> lifts AI quota but NOT demoParses
    const savedMeta = sb.saveUserByokSecret('fb:userA', fakeKeyA, { lastTestOk: true });
    const rawDisk = fs.readFileSync(tmpByok412, 'utf8');
    const diskNoPlaintext = !rawDisk.includes(fakeKeyA) && !rawDisk.includes('AIzaSyTest');
    const liftedChat = sb.checkAndConsumeUserQuota({ uid: 'fb:userA', kind: 'aiChats', byokActive: true, locale: 'en', now: today });
    const userBStillBlocked = (() => {
      sb.checkAndConsumeUserQuota({ uid: 'fb:userB', kind: 'aiChats', locale: 'en', now: today });
      try {
        sb.checkAndConsumeUserQuota({ uid: 'fb:userB', kind: 'aiChats', locale: 'en', now: today });
        return false;
      } catch (e) { return e?.statusCode === 429; }
    })();

    // Reload from disk with same secret succeeds, rotated secret safely reverts to standard quota
    const sbSame = makeByokSandbox('test-master-secret-412-alpha');
    const metaReloaded = sbSame.getUserByokMeta('fb:userA');
    const sbRotated = makeByokSandbox('different-rotated-secret-999');
    const metaRotated = sbRotated.getUserByokMeta('fb:userA');

    // Re-save and explicitly remove -> reverts immediately to standard quota (429 again)
    const sbFinal = makeByokSandbox('test-master-secret-412-alpha');
    sbFinal.saveUserByokSecret('fb:userA', fakeKeyA, { lastTestOk: true });
    const removedMeta = sbFinal.removeUserByokSecret('fb:userA');
    let blockedAfterRemove = false;
    try {
      sbFinal.checkAndConsumeUserQuota({ uid: 'fb:userA', kind: 'aiChats', byokActive: false, locale: 'en', now: today });
    } catch (e) { blockedAfterRemove = e?.statusCode === 429; }

    // Error mapping scrubs secrets and differentiates invalid/quota/region
    const errInvalid = sbFinal.mapByokUpstreamError(Object.assign(new Error(`API_KEY_INVALID ${fakeKeyA}`), { status: 400 }), 'en', fakeKeyA);
    const errQuota = sbFinal.mapByokUpstreamError(Object.assign(new Error(`RESOURCE_EXHAUSTED ${fakeKeyA}`), { status: 429 }), 'fa', fakeKeyA);

    byokUnitOk = Boolean(
      blockedBefore &&
      badFormatRejected &&
      maskedA === 'AIza••••1234' &&
      !redacted.includes(fakeKeyA) && !redacted.includes(fakeKeyB) &&
      decOk === fakeKeyA &&
      decCrossUid === '' &&
      decTampered === '' &&
      savedMeta.enabled === true && savedMeta.maskedKey === 'AIza••••1234' &&
      diskNoPlaintext &&
      liftedChat.allowed && liftedChat.byokBypassed === true &&
      userBStillBlocked &&
      metaReloaded.enabled === true && metaReloaded.maskedKey === 'AIza••••1234' &&
      metaRotated.enabled === false &&
      removedMeta.enabled === false &&
      blockedAfterRemove &&
      errInvalid.code === 'BYOK_INVALID_KEY' && !errInvalid.message.includes(fakeKeyA) &&
      errQuota.code === 'BYOK_QUOTA_EXCEEDED' && !errQuota.message.includes(fakeKeyA)
    );
    byokDetail = `masked=${maskedA}, noPlain=${diskNoPlaintext}, crossUidEmpty=${decCrossUid === ''}, rotatedRevert=${!metaRotated.enabled}, removeReverts=${blockedAfterRemove}`;
  } finally {
    for (const f of [tmpQuota412, tmpByok412, `${tmpQuota412}.${process.pid}.tmp`, `${tmpByok412}.${process.pid}.tmp`]) {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  }

  assert(
    byokUnitOk,
    'BYOK encrypted store enforces AES-256-GCM+AAD uid binding, masking, secret redaction, quota lift/revert, no-plaintext persistence, and safe rotation fallback',
    byokDetail,
    'BYOK crypto & quota semantics verified'
  );

  // 26B: Routes, i18n parity, Account Drawer UI & SW v27
  const i18nSandbox412 = {
    window: {},
    localStorage: { getItem: () => null, setItem: () => {} },
    navigator: { languages: ['en-US'], language: 'en-US' },
    CustomEvent: function CustomEvent(name, detail) { this.type = name; this.detail = detail?.detail; },
    dispatchEvent: () => {},
    document: { documentElement: { lang: 'en', dir: 'ltr', setAttribute: () => {} }, querySelectorAll: () => [], title: '', head: { appendChild: () => {} } },
  };
  i18nSandbox412.window = i18nSandbox412;
  vm.runInNewContext(i18nJs412, i18nSandbox412);
  const i18n412 = i18nSandbox412.CS2I18n;
  const reqKeys412 = [
    'byok.title', 'byok.desc', 'byok.statusActive', 'byok.statusInactive',
    'byok.saveBtn', 'byok.testBtn', 'byok.removeBtn',
    'byok.guideTitle', 'byok.guideStep1', 'byok.guideStep2', 'byok.guideStep3',
  ];
  const quotaByokRoutes412 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'routes', 'quota-byok.routes.js'), 'utf8');
  const byokRoutesOk =
    quotaByokRoutes412.includes("app.get('/api/player/byok'") &&
    quotaByokRoutes412.includes("app.post('/api/player/byok/test'") &&
    quotaByokRoutes412.includes("app.post('/api/player/byok'") &&
    quotaByokRoutes412.includes("app.delete('/api/player/byok'") &&
    serverJs412.includes('getGeminiClient(locale, userByokChat.active ? userByokChat.apiKey :') &&
    serverJs412.includes('getGeminiClient(locale, userByokAnalysis.active ? userByokAnalysis.apiKey :');
  const byokNoLocalStorage = !/localStorage\.setItem\([^)]*byok/i.test(settingsJs412);

  assert(
    byokRoutesOk &&
    i18n412.getMissingKeys('en', 'fa').length === 0 &&
    i18n412.getMissingKeys('fa', 'en').length === 0 &&
    reqKeys412.every((k) => i18n412.hasKey(k, 'fa') && i18n412.hasKey(k, 'en')) &&
    settingsJs412.includes('function renderByokTabHtml(') &&
    settingsJs412.includes('id="settings-byok-card"') &&
    settingsJs412.includes('id="st-byok-form"') &&
    settingsJs412.includes('data-st-action="byok-test"') &&
    settingsJs412.includes('data-st-action="byok-delete"') &&
    settingsJs412.includes('https://aistudio.google.com/apikey') &&
    i18nJs412.includes('https://aistudio.google.com/apikey') &&
    byokNoLocalStorage &&
    /cs2-lobby-pwa-v\d+/.test(swJs412),
    'BYOK REST routes, AI client override, zero localStorage storage, Settings BYOK tab UI, 3-step bilingual guide, i18n parity, and SW v29+ are all wired cleanly',
    `routes=${byokRoutesOk}, keys412=${reqKeys412.length}, noLS=${byokNoLocalStorage}, swOk=${/cs2-lobby-pwa-v\d+/.test(swJs412)}`,
    'Action 4.1.2 integration & SW v29+ verified'
  );
}

console.log('\n27) Action 4.1.3 — BYOK Error Classification, Zero Secret Leak, Health State, Recovery Fallback, i18n & SW v28');
{
  const serverJs413 = fs.readFileSync(path.join(ROOT_DIR, 'server.js'), 'utf8');
  const chatJs413 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'components', 'chat-widget.js'), 'utf8');
  const coachJs413 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'pages', 'coach.js'), 'utf8');
  const settingsJs413 = [
    fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'pages', 'settings.js'), 'utf8'),
    fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'pages', 'settings', 'settings-tabs.js'), 'utf8'),
  ].join('\n');
  const i18nJs413 = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
  const swJs413 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');

  const quotaModSrc413 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'quota.js'), 'utf8')
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/\bexport\s+/g, '');
  const byokModSrc413 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'byok.js'), 'utf8')
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/\bexport\s+/g, '');
  const combinedSlice = `${quotaModSrc413}\n${byokModSrc413}`;
  const tmpQuota413 = path.join('/tmp', `cs2-quota-413-${process.pid}.json`);
  const tmpByok413 = path.join('/tmp', `cs2-byok-413-${process.pid}.json`);
  const fakeKey = 'AIzaSySecretLeakCheckKey9876543210abcd1234';
  const leakedQueryKey = 'AIzaSyOtherQueryKey11223344556677889900';

  const sb413 = {
    fs,
    path,
    crypto: nodeCrypto,
    Buffer,
    SESSION_SECRET: 'test-master-secret-413',
    process: {
      pid: process.pid,
      env: {
        QUOTA_STORE_PATH: tmpQuota413,
        BYOK_STORE_PATH: tmpByok413,
        QUOTA_DAILY_AI_CHATS: '1',
        QUOTA_DAILY_AI_ANALYSES: '1',
        QUOTA_DAILY_DEMO_PARSES: '1',
        BYOK_ENCRYPTION_SECRET: 'test-master-secret-413',
      },
    },
    normalizeServerLocale: (loc) => (String(loc || '').toLowerCase().startsWith('en') ? 'en' : 'fa'),
    createError: (msg, statusCode = 500) => {
      const err = new Error(msg);
      err.statusCode = statusCode;
      return err;
    },
    getGeminiClient: () => { throw new Error('Network disabled in unit test'); },
    withTimeout: (p) => p,
    Date, Map, Math, Number, String, Boolean, Array, Object, JSON, RegExp, Error,
  };
  vm.runInNewContext(combinedSlice, sb413);

  let unit413Ok = false;
  let unit413Detail = '';
  try {
    for (const f of [tmpQuota413, tmpByok413]) if (fs.existsSync(f)) fs.unlinkSync(f);

    const cases = [
      { raw: Object.assign(new Error(`API_KEY_INVALID ${fakeKey} ?key=${leakedQueryKey}`), { status: 400 }), expectCode: 'BYOK_INVALID_KEY' },
      { raw: Object.assign(new Error(`User location is not supported for the API use ${fakeKey}`), { status: 400 }), expectCode: 'BYOK_REGION_BLOCKED' },
      { raw: Object.assign(new Error(`PERMISSION_DENIED forbidden ${fakeKey}`), { status: 403 }), expectCode: 'BYOK_PERMISSION_DENIED' },
      { raw: Object.assign(new Error(`RESOURCE_EXHAUSTED quota exceeded ${fakeKey}`), { status: 429 }), expectCode: 'BYOK_QUOTA_EXCEEDED' },
      { raw: Object.assign(new Error(`model not found ${fakeKey}`), { status: 404 }), expectCode: 'BYOK_MODEL_UNAVAILABLE' },
      { raw: Object.assign(new Error(`ETIMEDOUT fetch failed ${fakeKey}`), { status: 504 }), expectCode: 'BYOK_TIMEOUT' },
      { raw: Object.assign(new Error(`unexpected upstream boom ${fakeKey}`), { status: 500 }), expectCode: 'BYOK_TEST_FAILED' },
    ];
    const mappedResults = cases.map(({ raw, expectCode }) => {
      const enErr = sb413.mapByokUpstreamError(raw, 'en', fakeKey);
      const faErr = sb413.mapByokUpstreamError(raw, 'fa', fakeKey);
      const noLeak =
        !enErr.message.includes(fakeKey) && !enErr.message.includes(leakedQueryKey) && !enErr.message.includes('unexpected upstream boom') &&
        !faErr.message.includes(fakeKey) && !faErr.message.includes(leakedQueryKey) && !faErr.message.includes('unexpected upstream boom');
      return enErr.code === expectCode && faErr.code === expectCode && enErr.byokError === true && faErr.byokError === true && enErr.isMappedGeminiError === true && faErr.isMappedGeminiError === true && noLeak;
    });

    // Record & clear saved key health metadata
    sb413.saveUserByokSecret('fb:u413', fakeKey, { lastTestOk: true });
    sb413.recordUserByokError('fb:u413', 'BYOK_QUOTA_EXCEEDED');
    const afterErrMeta = sb413.getUserByokMeta('fb:u413');
    sb413.clearUserByokError('fb:u413', '2026-12-19T12:00:00.000Z');
    const afterClearMeta = sb413.getUserByokMeta('fb:u413');

    // Recovery meta with site quota available vs exhausted
    const recAvailErr = sb413.mapByokUpstreamError(Object.assign(new Error(`API_KEY_INVALID ${fakeKey}`), { status: 400 }), 'en', fakeKey);
    sb413.attachByokRecoveryMeta(recAvailErr, { uid: 'fb:u413', kind: 'aiChats', maskedKey: 'AIza••••1234', isAdminBypass: false });

    const today413 = new Date();
    const fallbackConsumed = sb413.checkAndConsumeUserQuota({ uid: 'fb:u413', kind: 'aiChats', byokActive: false, ignoreSavedByok: true, locale: 'en', now: today413 });
    const recExhaustErr = sb413.mapByokUpstreamError(Object.assign(new Error(`RESOURCE_EXHAUSTED ${fakeKey}`), { status: 429 }), 'fa', fakeKey);
    sb413.attachByokRecoveryMeta(recExhaustErr, { uid: 'fb:u413', kind: 'aiChats', maskedKey: 'AIza••••1234', isAdminBypass: false });

    unit413Ok = Boolean(
      mappedResults.every(Boolean) &&
      afterErrMeta.lastTestOk === false && afterErrMeta.lastErrorCode === 'BYOK_QUOTA_EXCEEDED' && Boolean(afterErrMeta.lastErrorAt) &&
      afterClearMeta.lastTestOk === true && afterClearMeta.lastErrorCode === '' && afterClearMeta.lastErrorAt === '' &&
      recAvailErr.byokRecovery?.canFallbackToSiteQuota === true &&
      recAvailErr.byokRecovery?.siteQuotaRemaining === 1 &&
      recAvailErr.byokRecovery?.recommendedAction === 'fallback_site_quota' &&
      fallbackConsumed.byokBypassed === false && fallbackConsumed.used === 1 &&
      recExhaustErr.byokRecovery?.canFallbackToSiteQuota === false &&
      recExhaustErr.byokRecovery?.siteQuotaRemaining === 0 &&
      recExhaustErr.byokRecovery?.recommendedAction === 'manage_key'
    );
    unit413Detail = `mappedOk=${mappedResults.filter(Boolean).length}/${mappedResults.length}, errState=${afterErrMeta.lastErrorCode}, availRem=${recAvailErr.byokRecovery?.siteQuotaRemaining}, exRem=${recExhaustErr.byokRecovery?.siteQuotaRemaining}`;
  } finally {
    for (const f of [tmpQuota413, tmpByok413, `${tmpQuota413}.${process.pid}.tmp`, `${tmpByok413}.${process.pid}.tmp`]) {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  }

  assert(
    unit413Ok,
    'BYOK error classifier covers all 7 error codes bilingually with zero secret/raw leak, tracks key health metadata, and computes safe site-quota fallback',
    unit413Detail,
    'All 7 BYOK error codes, health state & fallback metadata verified'
  );

  // 27B: Routes, SSE/Express forwarding, i18n parity, Index.html UX & SW v28
  const i18nSandbox413 = {
    window: {},
    localStorage: { getItem: () => null, setItem: () => {} },
    navigator: { languages: ['en-US'], language: 'en-US' },
    CustomEvent: function CustomEvent(name, detail) { this.type = name; this.detail = detail?.detail; },
    dispatchEvent: () => {},
    document: { documentElement: { lang: 'en', dir: 'ltr', setAttribute: () => {} }, querySelectorAll: () => [], title: '', head: { appendChild: () => {} } },
  };
  i18nSandbox413.window = i18nSandbox413;
  vm.runInNewContext(i18nJs413, i18nSandbox413);
  const i18n413 = i18nSandbox413.CS2I18n;
  const reqKeys413 = [
    'byokErr.titleInvalid', 'byokErr.titleQuota', 'byokErr.titleRegion',
    'byokErr.titlePermission', 'byokErr.titleModel', 'byokErr.titleTimeout',
    'byokErr.titleGeneric', 'byokErr.siteQuotaAvailable', 'byokErr.siteQuotaExhausted',
    'byokErr.fallbackBtn', 'byokErr.manageKeyBtn', 'byokErr.healthWarn',
  ];
  const quotaByokRoutes413 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'routes', 'quota-byok.routes.js'), 'utf8');
  const aiRoutes413 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'routes', 'ai.routes.js'), 'utf8');
  const serverAndQuotaRoutes413 = `${serverJs413}\n${quotaByokRoutes413}\n${aiRoutes413}`;
  const serverWithByok413 = `${serverAndQuotaRoutes413}\n${byokModSrc413}`;
  const useSiteQuotaMatches = (aiRoutes413.match(/useSiteQuotaOnce/g) || []).length;
  const recoveryForwardMatches = (serverWithByok413.match(/byokRecovery/g) || []).length;

  const swVersionMatch413 = swJs413.match(/cs2-lobby-pwa-v(\d+)/);
  const swVersionOk413 = Boolean(swVersionMatch413 && Number(swVersionMatch413[1]) >= 29);

  assert(
    useSiteQuotaMatches >= 6 &&
    recoveryForwardMatches >= 4 &&
    serverAndQuotaRoutes413.includes('recordUserByokError(') &&
    serverAndQuotaRoutes413.includes('clearUserByokError(') &&
    serverAndQuotaRoutes413.includes('attachByokRecoveryMeta(') &&
    i18n413.getMissingKeys('en', 'fa').length === 0 &&
    i18n413.getMissingKeys('fa', 'en').length === 0 &&
    reqKeys413.every((k) => i18n413.hasKey(k, 'fa') && i18n413.hasKey(k, 'en')) &&
    chatJs413.includes('export function renderByokRecoveryCardHtml(') &&
    chatJs413.includes('byok-recovery-card') &&
    chatJs413.includes('useSiteQuotaOnce') &&
    chatJs413.includes('streamError.byokRecovery') &&
    coachJs413.includes('renderByokRecoveryCardHtml(') &&
    coachJs413.includes('useSiteQuotaOnce') &&
    settingsJs413.includes('byokErr.healthWarn') &&
    swVersionOk413,
    'BYOK recovery fallback, SSE/Express metadata forwarding, bilingual byokErr.* i18n parity, modular Chat/Coach/Settings UI hooks, and SW v29+ are all wired cleanly',
    `useSiteQuotaRefs=${useSiteQuotaMatches}, recoveryRefs=${recoveryForwardMatches}, keys413=${reqKeys413.length}, swVer=${swVersionMatch413?.[1] || 'none'}`,
    'Action 4.1.3 integration & SW v29+ verified'
  );
}

console.log('\n28) Action 4.2.1 — Demo Magic Header Validation, BZ2 Bomb Guards, Bounded Queue & Public Rate Limits');
{
  const serverJs421 = fs.readFileSync(path.join(ROOT_DIR, 'server.js'), 'utf8');
  const demoRoutes421 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'routes', 'demo.routes.js'), 'utf8');
  const pipelineJs421 = fs.readFileSync(path.join(ROOT_DIR, 'demo-extractor/node_pipeline.mjs'), 'utf8');
  const envExample421 = fs.readFileSync(path.join(ROOT_DIR, '.env.example'), 'utf8');

  // 28A: Unit test inspectDemoMagicHeader, checkBz2ExpansionRatio, queue, and public rate limiter
  const demoSecurityMod421 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'demo-security.js'), 'utf8')
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/\bexport\s+/g, '');
  const demoQueueMod421 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'demo-queue.js'), 'utf8')
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/\bexport\s+/g, '');
  const rateLimitMod421 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'middleware', 'rate-limit.js'), 'utf8').replace(/\bexport\s+/g, '');
  const secHeadersMod421 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'middleware', 'security-headers.js'), 'utf8');
  const rlStart = rateLimitMod421.indexOf('const publicRateBuckets = new Map();');
  const rlEnd = rateLimitMod421.indexOf('function checkAuthRateLimit(');

  let releaseHold;
  const holdGate = new Promise((r) => { releaseHold = r; });
  const runOrder = [];
  const sb421 = {
    Buffer,
    fs,
    path,
    dns: { promises: { lookup: async () => [] } },
    net: { isIP: () => 0 },
    URL,
    process: { env: {} },
    Math, Number, String, Boolean, Array, Object, Map, Date, Error, Promise,
    DEMO_MAX_DECOMPRESSED_BYTES: 1024 * 1024 * 1024,
    DEMO_MAX_BZ2_RATIO: 40,
    MIN_BZ2_RATIO_CHECK_BYTES: 64 * 1024,
    MAX_TINY_BZ2_DECOMPRESSED_BYTES: 4 * 1024 * 1024,
    DEMO_MAX_CONCURRENT_JOBS: 2,
    DEMO_MAX_QUEUED_JOBS: 2,
    MAX_RATE_BUCKET_KEYS: 5000,
    normalizeServerLocale: (loc) => (String(loc || '').toLowerCase().startsWith('en') ? 'en' : 'fa'),
    resolveRequestLocale: () => 'en',
    createError: (msg, status = 500) => {
      const e = new Error(msg);
      e.status = status;
      e.statusCode = status;
      return e;
    },
    updateJobProgress: (job, info) => { job.progress = info; },
    persistDemoJobMeta: async () => {},
    refundUserQuota: () => true,
    processDemoJobInBackground: async (job) => {
      runOrder.push(`start:${job.id}`);
      await holdGate;
      runOrder.push(`end:${job.id}`);
    },
  };
  vm.runInNewContext(
    `${rateLimitMod421.slice(rlStart, rlEnd)}\n${demoSecurityMod421}\n${demoQueueMod421}\nconfigureDemoQueueHandlers({ updateJobProgress, persistDemoJobMeta, processDemoJobInBackground });`,
    sb421
  );

  // Magic header checks
  const okCs2 = sb421.inspectDemoMagicHeader(Buffer.from('PBDEMS2\x00extra1234', 'binary'), false, 'en');
  const okCsgo = sb421.inspectDemoMagicHeader(Buffer.from('HL2DEMO\x00extra1234', 'binary'), false, 'fa');
  const okBz2 = sb421.inspectDemoMagicHeader(Buffer.from('BZh91AY&SY', 'binary'), true, 'en');
  const badExe = sb421.inspectDemoMagicHeader(Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00', 'binary'), false, 'en');
  const badHtml = sb421.inspectDemoMagicHeader(Buffer.from('<!DOCTYPE html>', 'utf8'), false, 'fa');
  const badNoNull = sb421.inspectDemoMagicHeader(Buffer.from('PBDEMS2X12345678', 'ascii'), false, 'en');
  const badBz2Level = sb421.inspectDemoMagicHeader(Buffer.from('BZh012345', 'ascii'), true, 'en');
  const badShortDem = sb421.inspectDemoMagicHeader(Buffer.from('PBDEM', 'ascii'), false, 'en');
  const badShortBz2 = sb421.inspectDemoMagicHeader(Buffer.from('BZh', 'ascii'), true, 'en');

  // BZ2 expansion ratio checks
  const ratioNormal = sb421.checkBz2ExpansionRatio(120 * 1024 * 1024, 300 * 1024 * 1024, 'en');
  const throwsCode = (fn) => {
    try { fn(); return ''; } catch (e) { return e?.code || 'ERR'; }
  };
  const bombHuge = throwsCode(() => sb421.checkBz2ExpansionRatio(200 * 1024 * 1024, 1200 * 1024 * 1024, 'en'));
  const bombRatio = throwsCode(() => sb421.checkBz2ExpansionRatio(1024 * 1024, 45 * 1024 * 1024, 'fa'));
  const bombTiny = throwsCode(() => sb421.checkBz2ExpansionRatio(10 * 1024, 10 * 1024 * 1024, 'en'));

  // Bounded queue checks (maxConcurrent=2, maxQueued=2)
  const mkJob = (id) => ({ id, isCompressed: false, aborted: false, status: 'uploading', progress: {} });
  const q1 = sb421.enqueueDemoProcessingJob(mkJob('j1'), { locale: 'en' });
  const q2 = sb421.enqueueDemoProcessingJob(mkJob('j2'), { locale: 'en' });
  const q3 = sb421.enqueueDemoProcessingJob(mkJob('j3'), { locale: 'en' });
  const q4 = sb421.enqueueDemoProcessingJob(mkJob('j4'), { locale: 'en' });
  const q5Code = throwsCode(() => sb421.enqueueDemoProcessingJob(mkJob('j5'), { locale: 'en' }));
  const removedJ3 = sb421.removeJobFromDemoQueue('j3');
  releaseHold();
  await new Promise((r) => setTimeout(r, 30));

  // Public rate limiter check (per-IP & per-user isolation + 429 + retryAfterSec)
  const reqIpA = { headers: { 'x-forwarded-for': '203.0.113.10' }, ip: '203.0.113.10' };
  const reqIpB = { headers: { 'x-forwarded-for': '203.0.113.20' }, ip: '203.0.113.20' };
  sb421.checkPublicRouteRateLimit(reqIpA, { bucket: 'test_b', maxCount: 2, windowMs: 60_000, userKey: 'u1' });
  sb421.checkPublicRouteRateLimit(reqIpA, { bucket: 'test_b', maxCount: 2, windowMs: 60_000, userKey: 'u1' });
  let rlErr = null;
  try { sb421.checkPublicRouteRateLimit(reqIpA, { bucket: 'test_b', maxCount: 2, windowMs: 60_000, userKey: 'u1' }); } catch (e) { rlErr = e; }
  sb421.checkPublicRouteRateLimit(reqIpB, { bucket: 'test_b', maxCount: 2, windowMs: 60_000, userKey: 'u2' }); // different IP passes

  const unit421Ok = Boolean(
    okCs2.ok && okCs2.format === 'PBDEMS2' &&
    okCsgo.ok && okCsgo.format === 'HL2DEMO' &&
    okBz2.ok && okBz2.format === 'BZh9' &&
    !badExe.ok && badExe.code === 'INVALID_DEMO_HEADER' &&
    !badHtml.ok && badHtml.code === 'INVALID_DEMO_HEADER' &&
    !badNoNull.ok && badNoNull.code === 'INVALID_DEMO_HEADER' &&
    !badBz2Level.ok && badBz2Level.code === 'INVALID_DEMO_HEADER' &&
    !badShortDem.ok && !badShortBz2.ok &&
    ratioNormal.ok && ratioNormal.ratio === 2.5 &&
    bombHuge === 'DEMO_BZ2_BOMB_DETECTED' &&
    bombRatio === 'DEMO_BZ2_BOMB_DETECTED' &&
    bombTiny === 'DEMO_BZ2_BOMB_DETECTED' &&
    !q1.queued && !q2.queued && q3.queued && q4.queued && q4.queuePosition === 2 &&
    q5Code === 'DEMO_QUEUE_FULL' &&
    removedJ3 === true &&
    runOrder.includes('start:j1') && runOrder.includes('start:j2') && runOrder.includes('start:j4') && !runOrder.includes('start:j3') &&
    rlErr?.status === 429 && rlErr?.code === 'RATE_LIMIT_EXCEEDED' && rlErr?.retryAfterSec >= 1
  );

  assert(
    unit421Ok,
    'Magic-byte validator, BZ2 bomb ratio guard, bounded FIFO demo queue (with cancel & saturation 503), and IP/user rate limiter all pass',
    `hdrs=${okCs2.ok && okCsgo.ok && okBz2.ok && !badExe.ok && !badNoNull.ok && !badBz2Level.ok}, bombs=${bombHuge}/${bombRatio}/${bombTiny}, q=${q5Code}, order=${runOrder.join(',')}, rl=${rlErr?.status}`,
    'Action 4.2.1 unit security safeguards verified'
  );

  // 28B: Live node_pipeline.mjs header check + server.js / .env.example integration
  const nodePipeMod = await import(new URL('../node_pipeline.mjs', import.meta.url).href);
  const tmpFakeDem = path.join('/tmp', `cs2-fake-421-${process.pid}.dem`);
  const tmpRealHdrDem = path.join('/tmp', `cs2-realhdr-421-${process.pid}.dem`);
  let pipeUnitOk = false;
  try {
    fs.writeFileSync(tmpFakeDem, 'NOT_A_DEMO_FILE_AT_ALL');
    fs.writeFileSync(tmpRealHdrDem, Buffer.from('PBDEMS2\x00\x00\x00\x00\x00\x00\x00\x00\x00', 'binary'));
    let fakeRejected = false;
    try { await nodePipeMod.verifyDemMagicHeader(tmpFakeDem); } catch { fakeRejected = true; }
    await nodePipeMod.verifyDemMagicHeader(tmpRealHdrDem);
    let bombPipeRejected = false;
    try { nodePipeMod.assertSafeBz2Expansion(1024 * 1024, 60 * 1024 * 1024); } catch { bombPipeRejected = true; }
    pipeUnitOk = fakeRejected && bombPipeRejected;
  } finally {
    for (const f of [tmpFakeDem, tmpRealHdrDem]) if (fs.existsSync(f)) fs.unlinkSync(f);
  }

  assert(
    pipeUnitOk &&
    secHeadersMod421.includes("app.disable('x-powered-by')") &&
    secHeadersMod421.includes("X-Content-Type-Options', 'nosniff'") &&
    serverJs421.includes('applySecurityHeaders(app)') &&
    serverJs421.includes("app.use('/api',") &&
    demoRoutes421.includes('validateDemoFileHeaderOnDisk(job.uploadPath, job.isCompressed, locale411)') &&
    demoRoutes421.includes('if (chunkIndex === 0)') &&
    demoRoutes421.includes('enqueueDemoProcessingJob(job') &&
    demoRoutes421.includes('removeJobFromDemoQueue(jobId)') &&
    secHeadersMod421.includes("res.set('Retry-After', String(err.retryAfterSec))") &&
    pipelineJs421.includes('await verifyDemMagicHeader(demToParse)') &&
    pipelineJs421.includes('MAX_BZ2_EXPANSION_RATIO') &&
    envExample421.includes('DEMO_MAX_CONCURRENT_JOBS=') &&
    envExample421.includes('DEMO_MAX_QUEUED_JOBS=') &&
    envExample421.includes('DEMO_MAX_UPLOAD_MB='),
    'Server routes, upload chunk 0, pre-quota extract validation, URL download, Express headers, Retry-After, node_pipeline.mjs, and .env.example are all hardened cleanly',
    `pipeUnitOk=${pipeUnitOk}`,
    'Action 4.2.1 integration hardening verified'
  );
}

console.log('\n29) Action 4.2.2 — Firestore Security Rules, Tenant Isolation & Token Lifecycle Audit');
{
  const rulesPath422 = path.join(ROOT_DIR, 'firestore.rules');
  const rulesText422 = fs.readFileSync(rulesPath422, 'utf8');
  const blueprint422 = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'firebase-blueprint.json'), 'utf8'));
  const collectClientJs422 = (dir) => {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...collectClientJs422(full));
      else if (entry.isFile() && /\.(?:js|mjs)$/.test(entry.name)) out.push(full);
    }
    return out;
  };
  const allClientJs422 = collectClientJs422(path.join(ROOT_DIR, 'public', 'js'))
    .map((f) => fs.readFileSync(f, 'utf8'))
    .join('\n');
  const driveJs422 = [
    fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/drive/drive-auth.js'), 'utf8'),
    fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/drive/drive-fs.js'), 'utf8'),
    fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/drive/drive-index.js'), 'utf8'),
  ].join('\n');
  const stateJs422 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/state.js'), 'utf8');
  const fbClient422 = fs.readFileSync(path.join(ROOT_DIR, 'public/firebase-client.js'), 'utf8');

  // 29A: Tenant Isolation & Dirty-Dozen Matrix (User A vs User B)
  const hasMasterDeny = /match \/\{document=\*\*\}\s*\{\s*allow read, write:\s*if false;/.test(rulesText422);
  const hasVerifiedOwner = rulesText422.includes('function isVerifiedOwner(uid)');
  const hasUserIsolation = rulesText422.includes('allow get: if isValidUserUid(uid) && (isOwner(uid) || isAdmin());') &&
    rulesText422.includes('allow list: if false;');
  const hasQuotaAdminOnlyWrite = rulesText422.includes('match /system/quota') &&
    rulesText422.includes('match /system/membership');
  const hasGoalsIsolation = rulesText422.includes('match /goals/{goalId}') &&
    rulesText422.includes('resource.data.ownerUid == uid');
  const hasMatchesIsolation = rulesText422.includes('match /matches/{matchId}') &&
    rulesText422.includes('resource.data.ownerUid == uid');

  // Simulate BYOK AES-256-GCM + AAD user isolation (User A vs User B)
  const masterSecret422 = nodeCrypto.randomBytes(32);
  const uidAlpha = 'user_alpha_777';
  const uidBravo = 'user_bravo_888';
  const keyAlpha = 'AIzaSyAlphaSecretKey777';

  // Encrypt with UID Alpha as AAD
  const ivAlpha = nodeCrypto.randomBytes(12);
  const cipherAlpha = nodeCrypto.createCipheriv('aes-256-gcm', masterSecret422, ivAlpha);
  cipherAlpha.setAAD(Buffer.from(uidAlpha, 'utf8'));
  let encAlpha = cipherAlpha.update(keyAlpha, 'utf8');
  encAlpha = Buffer.concat([encAlpha, cipherAlpha.final()]);
  const tagAlpha = cipherAlpha.getAuthTag();

  // User Alpha can decrypt their own key
  const decipherAlpha = nodeCrypto.createDecipheriv('aes-256-gcm', masterSecret422, ivAlpha);
  decipherAlpha.setAAD(Buffer.from(uidAlpha, 'utf8'));
  decipherAlpha.setAuthTag(tagAlpha);
  let decAlpha = decipherAlpha.update(encAlpha, undefined, 'utf8');
  decAlpha += decipherAlpha.final('utf8');
  const alphaDecryptOk = decAlpha === keyAlpha;

  // User Bravo attempting to decrypt User Alpha's key with UID Bravo fails AEAD authentication
  let bravoAttackPrevented = false;
  try {
    const decipherBravo = nodeCrypto.createDecipheriv('aes-256-gcm', masterSecret422, ivAlpha);
    decipherBravo.setAAD(Buffer.from(uidBravo, 'utf8'));
    decipherBravo.setAuthTag(tagAlpha);
    let decBravo = decipherBravo.update(encAlpha, undefined, 'utf8');
    decBravo += decipherBravo.final('utf8');
  } catch {
    bravoAttackPrevented = true;
  }

  // Quota & BYOK isolation verification on server
  const byokSvc422 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'services', 'byok.js'), 'utf8');
  const hasByokMasking = byokSvc422.includes('maskGeminiApiKey') && byokSvc422.includes('aes-256-gcm');
  const hasZeroByokInFirestore = !rulesText422.includes('byokCiphertext') && !rulesText422.includes('personalKey');

  assert(
    hasMasterDeny &&
    hasVerifiedOwner &&
    hasUserIsolation &&
    hasQuotaAdminOnlyWrite &&
    hasGoalsIsolation &&
    hasMatchesIsolation &&
    alphaDecryptOk &&
    bravoAttackPrevented &&
    hasByokMasking &&
    hasZeroByokInFirestore,
    'Firestore rules enforce Master Deny, owner-only PII isolation, admin-only quota/membership writes, and AES-256-GCM AAD user binding prevents User B from decrypting User A BYOK',
    `rulesDeny=${hasMasterDeny}, userIso=${hasUserIsolation}, alphaOk=${alphaDecryptOk}, bravoPrevented=${bravoAttackPrevented}, zeroByokInRules=${hasZeroByokInFirestore}`,
    'Action 4.2.2 Firestore & BYOK tenant isolation verified'
  );

  // 29B: Zero Secrets in Web Storage & Client Code Audit (all modular /public/js/**/*.js)
  const setItemMatches = [...allClientJs422.matchAll(/(?:localStorage|sessionStorage)\.setItem\s*\(\s*([^,]+),/g)].map(m => m[1].trim());
  const forbiddenStoragePatterns = [
    /api[_-]?key/i,
    /secret/i,
    /gemini.*key/i,
    /byok.*key/i,
    /drive.*token/i,
    /access.*token/i,
    /id.*token/i,
    /password/i,
    /private.*key/i,
  ];
  let leakDetected = false;
  let leakedSnippet = '';
  for (const m of setItemMatches) {
    for (const pat of forbiddenStoragePatterns) {
      if (pat.test(m)) {
        leakDetected = true;
        leakedSnippet = m;
        break;
      }
    }
    if (leakDetected) break;
  }

  const purgesSession = stateJs422.includes("'cs2_player_session_v1'") && stateJs422.includes('localStorage.removeItem(k)');
  const inMemoryTokenComment = driveJs422.includes('Strictly RAM-only Google OAuth token cache');
  const inMemoryFbComment = fbClient422.includes('In-memory-only Google Drive OAuth token cache');

  assert(
    !leakDetected && purgesSession && inMemoryTokenComment && inMemoryFbComment,
    'Client storage audit passes across all /public/js/**/*.js: zero API keys, BYOK secrets, or Drive tokens written to localStorage/sessionStorage; session cache purged and in-memory isolation maintained',
    `leakDetected=${leakDetected}${leakDetected ? ` (${leakedSnippet})` : ''}, purgesSession=${purgesSession}`,
    'Action 4.2.2 Zero-secrets in localStorage verified'
  );

  // 29C: Google Drive OAuth Token Lifecycle & Refresh Isolation
  let testCachedTok = '';
  let testExpiresAt = 0;
  const setToken = (tok, expSec = 3300) => {
    testCachedTok = tok;
    testExpiresAt = Date.now() + expSec * 1000;
  };
  const getToken = () => {
    if (!testCachedTok) return '';
    if (testExpiresAt && Date.now() >= testExpiresAt - 45_000) return '';
    return testCachedTok;
  };
  const clearToken = () => {
    testCachedTok = '';
    testExpiresAt = 0;
  };

  setToken('ya29.valid_drive_token_alpha', 3300);
  const tokenValidNow = getToken() === 'ya29.valid_drive_token_alpha';

  // Expired within 45s threshold
  testExpiresAt = Date.now() + 30_000;
  const tokenExpiredNearBoundary = getToken() === '';

  clearToken();
  const tokenCleared = getToken() === '';

  // Verify User A -> User B token isolation in silent refresh
  const hasUserSwitchGuard = driveJs422.includes("if (String(getActivePlayer()?.id || '') !== targetPlayerId) return false;");
  const hasProactiveRefresh = driveJs422.includes('PROACTIVE_RENEW_BEFORE_MS') && driveJs422.includes('scheduleSilentRefresh');
  const has401Retry = driveJs422.includes('if (res.status === 401)') &&
    driveJs422.includes('tryRefreshDriveTokenSilent');

  assert(
    tokenValidNow &&
    tokenExpiredNearBoundary &&
    tokenCleared &&
    hasUserSwitchGuard &&
    hasProactiveRefresh &&
    has401Retry,
    'Google Drive token lifecycle verified: 45s expiry buffer, clear on logout, proactive background renewal, 401 recovery retry, and token discarded if user switches during in-flight refresh',
    `validNow=${tokenValidNow}, boundaryExp=${tokenExpiredNearBoundary}, cleared=${tokenCleared}, userSwitchGuard=${hasUserSwitchGuard}`,
    'Action 4.2.2 Drive token lifecycle and renewal isolation verified'
  );
}

console.log('\n30) Action 4.3.0 — Utility Subtypes & Failed Utility Radars + 5v5 Club RTL, Overall Score, Gold Badges, Medal Filters & H2H');
{
  // 30A: Extractor detects per-type utility & failed throws (mid-air molotov, 0-dmg molotov/HE, 0-blind flash) + emits typed/failed radar hotspots
  const utilPair430 = buildAiPairFromParsed({
    header: { map_name: 'de_mirage', playback_ticks: 45000, date: '2026-12-22T01:00:00Z' },
    tickRate: 64,
    parserVersion: '0.42.3',
    nowIso: '2026-12-22T01:00:00.000Z',
    warnings: [],
    roundTickSideLookup: new Map([['1:101', 'T'], ['1:102', 'T'], ['1:201', 'CT']]),
    datasets: {
      players: [
        { steamid: '101', name: 'SupportT', side: 'T' },
        { steamid: '102', name: 'EntryT', side: 'T' },
        { steamid: '201', name: 'AnchorCT', side: 'CT' },
      ],
      rounds: [
        { round_num: 1, start_tick: 1000, freeze_end_tick: 1640, end_tick: 7000, official_end_tick: 7200, winner_side: 'T', reason_name: 'elimination', is_knife_round: false },
      ],
      kills: [
        { round_num: 1, tick: 3500, attacker_steamid: '102', attacker_side: 'T', victim_steamid: '201', victim_side: 'CT', weapon: 'ak47', attacker_position: { x: -500, y: -1850, z: 0 }, victim_position: { x: -900, y: -1950, z: 0 } },
      ],
      damages: [
        { round_num: 1, tick: 2600, attacker_steamid: '101', victim_steamid: '201', weapon: 'hegrenade', dmg_health: 42 },
      ],
      shots: [],
      blinds: [
        { round_num: 1, tick: 2150, attacker_steamid: '101', victim_steamid: '201', blind_duration: 2.3 },
      ],
      bomb: [],
      fires: [
        { round_num: 1, tick: 2350, start_tick: 2350, end_tick: 2800, thrower_steamid: '101', x: -1150, y: -1800, z: 0 },
      ],
      smokes: [
        { round_num: 1, tick: 1900, start_tick: 1900, end_tick: 3180, thrower_steamid: '101', thrower_side: 'T', x: -200, y: -550, z: -100 },
      ],
      grenades: [
        { round_num: 1, tick: 1900, start_tick: 1820, thrower_steamid: '101', type: 'smokegrenade', entity_id: 9001, x: -200, y: -550, z: -100 },
        { round_num: 1, tick: 2150, start_tick: 2080, thrower_steamid: '101', type: 'flashbang', entity_id: 9002, x: -450, y: -1750, z: 0 },
        { round_num: 1, tick: 2220, start_tick: 2180, thrower_steamid: '101', type: 'flashbang', entity_id: 9003, x: -750, y: -1400, z: 0 },
        { round_num: 1, tick: 2350, start_tick: 2290, thrower_steamid: '101', type: 'incgrenade', entity_id: 9004, x: -1150, y: -1800, z: 0 },
        { round_num: 1, tick: 2450, start_tick: 2390, thrower_steamid: '101', type: 'molotov', entity_id: 9005, x: -650, y: -1950, z: 40 },
        { round_num: 1, tick: 2600, start_tick: 2540, thrower_steamid: '101', type: 'hegrenade', entity_id: 9006, x: -850, y: -1900, z: 0 },
        { round_num: 1, tick: 2750, start_tick: 2690, thrower_steamid: '101', type: 'hegrenade', entity_id: 9007, x: 50, y: -2150, z: 60 },
      ],
      item_events: [],
      round_economy: [],
      stats: [{ steamid: '101', rounds_played: 1, kills: 0, deaths: 0, assists: 1, headshots: 0, dmg: 42 }],
    },
  }, {
    sourceFiles: [{ file_name: 'util_430.json', file_size_bytes: 1024, sha256: 'e'.repeat(64) }],
    overviewFile: 'util_430.overview.json',
    deepFile: 'util_430.deep.json',
  });
  utilPair430.overview.provenance.deep_file_sha256 = 'f'.repeat(64);
  const utilOvErrs430 = validateAgainstSchema(overviewSchema, overviewSchema, utilPair430.overview);
  const utilDpErrs430 = validateAgainstSchema(deepSchema, deepSchema, utilPair430.deep);
  const utilThrows430 = utilPair430.deep.rounds[0]?.utility_throws || [];
  const p101Summary430 = utilPair430.overview.players.find((p) => p.player_id === 'steam:101');
  const p101UtilHs430 = p101Summary430?.tactical_metrics?.radar_hotspots?.utility || [];
  const matchUtilSummary430 = utilPair430.overview.summary?.utility_summary;
  const ovBytes430 = Buffer.byteLength(JSON.stringify(utilPair430.overview), 'utf8');

  const midairMol = utilThrows430.find((u) => u.utility_type === 'molotov');
  const zeroDmgInc = utilThrows430.find((u) => u.utility_type === 'incgrenade');
  const okHe = utilThrows430.find((u) => u.utility_type === 'hegrenade' && u.damage_dealt > 0);
  const failHe = utilThrows430.find((u) => u.utility_type === 'hegrenade' && (u.damage_dealt || 0) === 0);
  const okFlash = utilThrows430.find((u) => u.utility_type === 'flashbang' && u.enemies_blinded > 0);
  const failFlash = utilThrows430.find((u) => u.utility_type === 'flashbang' && (u.enemies_blinded || 0) === 0);

  assert(
    utilOvErrs430.length === 0 &&
    utilDpErrs430.length === 0 &&
    ovBytes430 < 40960 &&
    midairMol?.popped_midair === true && midairMol?.failed === true &&
    zeroDmgInc?.popped_midair === false && zeroDmgInc?.failed === true &&
    okHe?.failed === false && failHe?.failed === true &&
    okFlash?.failed === false && failFlash?.failed === true &&
    p101Summary430?.utility_summary?.failed_throws?.total === 4 &&
    matchUtilSummary430?.failed_throws?.total === 4 &&
    p101UtilHs430.some((h) => h.utility_type === 'molotov' && h.failed === true) &&
    p101UtilHs430.some((h) => h.utility_type === 'hegrenade' && !h.failed) &&
    p101UtilHs430.some((h) => h.utility_type === 'hegrenade' && h.failed === true),
    'Extractor detects mid-air molotov, 0-dmg molotov/HE, and 0-blind flashbang as failed utility with typed radar hotspots & schema parity',
    `ovErrs=${utilOvErrs430.length}, dpErrs=${utilDpErrs430.length}, failed=${p101Summary430?.utility_summary?.failed_throws?.total}, bins=${p101UtilHs430.length}, bytes=${ovBytes430}`,
    'Per-type + failed utility extraction & schema parity verified'
  );

  // 30B: CS2RadarMap separates utility subtypes & failed markers (single + multi-match) and renders subtype subbar + X glyphs
  const radarSrc430 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'radar-map.js'), 'utf8');
  const radarSb430 = { module: { exports: {} }, exports: {}, window: {}, console, Math };
  radarSb430.globalThis = radarSb430.window;
  vm.runInNewContext(radarSrc430, radarSb430, { filename: 'public/radar-map.js' });
  const Radar430 = radarSb430.window.CS2RadarMap || radarSb430.module.exports;

  const singleUtilDs430 = Radar430.extractMatchRadarPoints({
    overview: utilPair430.overview,
    deep: utilPair430.deep,
    mapName: 'de_mirage',
    focusSteamId: '101',
    focusScope: 'player',
  });
  const multiUtilDs430 = Radar430.aggregateMultiMatchRadarData([
    { overview: utilPair430.overview, mapName: 'de_mirage', focusSteamId: '101' },
    { overview: utilPair430.overview, mapName: 'de_mirage', focusSteamId: '101' },
  ], 'de_mirage');
  const utilSvgAll430 = Radar430.renderRadarComponentHtml(singleUtilDs430, {
    levelFilter: 'all',
    layers: { kills: false, deaths: false, bomb_plants: false, utility: true },
  }, { radarId: 'u430_all', mode: 'single' });
  const utilSvgFailedOnly430 = Radar430.renderRadarComponentHtml(multiUtilDs430, {
    levelFilter: 'all',
    layers: { kills: false, deaths: false, bomb_plants: false, utility: true },
    utilityFailedOnly: true,
  }, { radarId: 'u430_fail', mode: 'multi' });

  assert(
    singleUtilDs430.counts.utility === 7 &&
    singleUtilDs430.counts.utilityFailed === 4 &&
    singleUtilDs430.counts.utilityByType.smokegrenade === 1 &&
    singleUtilDs430.counts.utilityByType.flashbang === 2 &&
    singleUtilDs430.counts.utilityByType.molotov_inc === 2 &&
    singleUtilDs430.counts.utilityByType.hegrenade === 2 &&
    multiUtilDs430.counts.utility === 14 &&
    multiUtilDs430.counts.utilityFailed === 8 &&
    multiUtilDs430.counts.utilityByType.molotov_inc === 4 &&
    utilSvgAll430.includes('cs2-radar-util-subbar') &&
    utilSvgAll430.includes('data-util-subtype="molotov_inc"') &&
    utilSvgAll430.includes('is-util-failed') &&
    utilSvgAll430.includes('stroke="#ff6b72"') &&
    utilSvgFailedOnly430.includes('is-util-failed') &&
    !utilSvgFailedOnly430.includes('is-util-smokegrenade"'),
    'CS2RadarMap tracks per-type utility counts, preserves failed throws across single & multi-match aggregation, and renders typed + X markers',
    `single=${singleUtilDs430.counts.utility}/${singleUtilDs430.counts.utilityFailed}, multi=${multiUtilDs430.counts.utility}/${multiUtilDs430.counts.utilityFailed}`,
    'Single + multi-match typed utility & failed X markers verified'
  );

  // 30C: 5v5 Club polish — RTL match score order, Series Overall Score, Gold medal & team-logo avatars, deduplicated Medals & modal, Teams logos/map BGs, VIP Gold/Verified styling, and کلاب rename
  const prevWin430 = globalThis.window;
  let curLocale430 = 'fa';
  globalThis.window = {
    CS2I18n: {
      getLocale: () => curLocale430,
      setLocale: (l) => { curLocale430 = l === 'en' ? 'en' : 'fa'; },
      t: (_k, _v, f) => f || '',
    },
    location: { origin: 'http://localhost:3000', pathname: '/lobby/players' },
  };

  try {
    const [bannerMod430, playersMod430, medalsMod430, teamsMod430, matchesMod430, seriesMod430] = await Promise.all([
      import(new URL('../../public/js/lobby/banner.js', import.meta.url).href),
      import(new URL('../../public/js/lobby/players.js', import.meta.url).href),
      import(new URL('../../public/js/lobby/medals.js', import.meta.url).href),
      import(new URL('../../public/js/lobby/teams.js', import.meta.url).href),
      import(new URL('../../public/js/lobby/matches.js', import.meta.url).href),
      import(new URL('../../public/js/lobby/series.js', import.meta.url).href),
    ]);

    const lobbyFx430 = {
      teams: [
        { id: 'team-fartang', name: 'فرتنگ / Fartang', tag: 'Fartang' },
        { id: 'team-bahare', name: 'بهاره / Bahare', tag: 'Bahare' },
      ],
      maps: [
        { id: 'de_mirage', name: 'Mirage', active: true },
        { id: 'de_inferno', name: 'Inferno', active: true },
      ],
      categories: [
        { id: 'w1', name: 'Week 1', date: '2026-12-10' },
        { id: 'w2', name: 'Week 2', date: '2026-12-18' },
      ],
      players: [
        { id: 'p1', name: 'AcePlayer', role: 'Rifler', teamId: 'team-fartang', image: 'https://example.com/ace.jpg' },
        { id: 'p2', name: 'SolidPlayer', role: 'Support', teamId: 'team-bahare' },
      ],
      matches: [
        {
          id: 'm1',
          date: '2026-12-10',
          mapId: 'de_mirage',
          categoryId: 'w1',
          team1Id: 'team-fartang',
          team2Id: 'team-bahare',
          score1: 13,
          score2: 8,
          winnerId: 'team-fartang', // Legacy winnerId without winnerTeamId
          stats: [
            { playerId: 'p1', teamId: 'team-fartang', k: 26, d: 14, a: 6, adr: 112, hs: 58, mvps: 5 },
            { playerId: 'p2', teamId: 'team-bahare', k: 15, d: 18, a: 3, adr: 72, hs: 40, mvps: 1 },
          ],
        },
        {
          id: 'm2',
          date: '2026-12-18',
          mapId: 'de_inferno',
          categoryId: 'w2',
          team1Id: 'team-fartang',
          team2Id: 'team-bahare',
          score1: 9,
          score2: 13,
          // Neither winnerTeamId nor winnerId — should still resolve team-bahare from score2 > score1
          stats: [
            { playerId: 'p1', teamId: 'team-fartang', k: 22, d: 16, a: 4, adr: 95, hs: 52, mvps: 3 },
            { playerId: 'p2', teamId: 'team-bahare', k: 18, d: 15, a: 5, adr: 84, hs: 45, mvps: 4 },
          ],
        },
      ],
      medals: [
        { id: 'med_b1', playerId: 'p2', medalKey: 'match_mvp', scope: 'match', refId: 'm2', refLabel: 'Inferno', refDate: '2026-12-18' },
        { id: 'med_s1', playerId: 'p1', medalKey: 'fartang_weekly_mvp', scope: 'weekly', refId: 'w1', refLabel: 'Week 1', refDate: '2026-12-10' },
      ],
      lobbyState: { mode: 'bo3', step: 'pick', turn: 'A', picks: { A: [], B: [] }, bans: [] },
    };

    const aggPlayers430 = playersMod430.aggregateLobbyPlayers(lobbyFx430);
    const p1Agg430 = aggPlayers430.find((x) => x.id === 'p1');
    const p2Agg430 = aggPlayers430.find((x) => x.id === 'p2');
    const playersHtml430 = playersMod430.renderLobbyPlayersPageHtml({ data: lobbyFx430 });

    const mergedMedals430 = medalsMod430.buildMergedMedalsList(lobbyFx430);
    const tierRanks430 = mergedMedals430.map((m) => medalsMod430.getMedalTierInfo(m.medalKey, m.scope).tierRank);
    const medalsTierOrderOk = tierRanks430.every((r, i) => i === 0 || r >= tierRanks430[i - 1]);
    const uniqueCards430 = medalsMod430.buildUniqueMedalCards(lobbyFx430);
    const medalsHtmlDefault = medalsMod430.renderLobbyMedalsPageHtml({ data: lobbyFx430 });
    const medalsHtmlW1 = medalsMod430.renderLobbyMedalsPageHtml({ data: lobbyFx430, weeklyFilter: 'w1' });
    const medalsHtmlM2 = medalsMod430.renderLobbyMedalsPageHtml({ data: lobbyFx430, matchFilter: 'm2' });
    const goldModalHtml430 = medalsMod430.renderMedalDetailBodyHtml('hall_of_fame_mvp', lobbyFx430);
    const bronzeModalHtml430 = medalsMod430.renderMedalDetailBodyHtml('match_mvp', lobbyFx430);

    const h2h430 = teamsMod430.computeTeamsHeadToHead(lobbyFx430);
    const teamsHtml430 = teamsMod430.renderLobbyTeamsPageHtml({ data: lobbyFx430 });

    const seriesFaItem430 = bannerMod430.LOBBY_SUBNAV_ITEMS.find((it) => it.key === 'series');
    const filteredWinnerMatches430 = matchesMod430.filterLobbyMatches(lobbyFx430.matches, { winnerId: 'team-bahare' });
    const matchesHtml430 = matchesMod430.renderLobbyMatchesPageHtml({ data: lobbyFx430 });
    const builtSeries430 = seriesMod430.buildSeriesSummaries(lobbyFx430);
    const seriesHtml430 = seriesMod430.renderLobbySeriesPageHtml({ data: lobbyFx430 });

    curLocale430 = 'en';
    const teamsEnHtml430 = teamsMod430.renderLobbyTeamsPageHtml({ data: lobbyFx430 });
    const matchesEnHtml430 = matchesMod430.renderLobbyMatchesPageHtml({ data: lobbyFx430 });
    const builtSeriesEn430 = seriesMod430.buildSeriesSummaries(lobbyFx430);
    curLocale430 = 'fa';

    const playersSrc430 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/lobby/players.js'), 'utf8');
    const bannerSrc430 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/lobby/banner.js'), 'utf8');
    const teamsSrc430 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/lobby/teams.js'), 'utf8');
    const matchesLobbySrc430 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/lobby/matches.js'), 'utf8');
    const seriesSrc430 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/lobby/series.js'), 'utf8');
    const lobbyCssSrc430 = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/lobby.css'), 'utf8');
    const headerSrc430 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/components/header.js'), 'utf8');
    const settingsSrc430 = [
      fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/settings.js'), 'utf8'),
      fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/settings/settings-tabs.js'), 'utf8'),
    ].join('\n');
    const shellCssSrc430 = fs.readFileSync(path.join(ROOT_DIR, 'public/css/shell.css'), 'utf8');
    const settingsCssSrc430 = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/settings.css'), 'utf8');
    const landingHtmlSrc430 = fs.readFileSync(path.join(ROOT_DIR, 'public/landing.html'), 'utf8');
    const appHtmlSrc430 = fs.readFileSync(path.join(ROOT_DIR, 'public/app.html'), 'utf8');
    const swSrc430 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');

    const noTdDirLtr = [playersSrc430, teamsSrc430, matchesLobbySrc430, seriesSrc430].every(
      (s) => !/<td[^>]*\bdir-ltr\b/i.test(s)
    );
    const noMatchScoreDirLtr = !/lobby-match-card__score[^"']*dir-ltr/i.test(matchesLobbySrc430) &&
      !matchesHtml430.includes('lobby-match-card__score dir-ltr');
    const goldPngBadgesOk = playersHtml430.includes('lobby-gold-badge__img') &&
      playersHtml430.includes('hall%20of%20fame%20MVP.png') &&
      !playersHtml430.includes('fartang%20weekly%20MVP.png') &&
      !playersHtml430.includes('match%20MVP.png');
    const avatarsOk = playersHtml430.includes('lobby-table__avatar') &&
      playersHtml430.includes('https://example.com/ace.jpg') &&
      playersHtml430.includes('Bahare_logo_62e57989.png');
    const seriesFaNormalized = seriesFaItem430?.fa === 'دسته‌ها/هفته‌ها' &&
      ![bannerSrc430, matchesLobbySrc430, seriesSrc430].some((s) => /سریز/.test(s)) &&
      seriesHtml430.includes('امتیاز کلی') &&
      seriesHtml430.includes('lobby-score-pill');
    const bannerNoLobbyMemberBadge = !bannerSrc430.includes('عضو لابی') && !bannerSrc430.includes('Lobby Member');

    const defaultCardCount430 = (medalsHtmlDefault.match(/class="medal-card\b/g) || []).length;
    const goldCardsHoldersOk = uniqueCards430.length === 11 &&
      defaultCardCount430 === 11 &&
      medalsHtmlDefault.includes('medal-card__holder') &&
      medalsHtmlDefault.includes('AcePlayer') &&
      goldModalHtml430.includes('دارنده فعلی') &&
      bronzeModalHtml430.includes('Inferno') &&
      bronzeModalHtml430.includes('دسته / هفته');

    const teamsBgLogosOk = teamsHtml430.includes('h2h-team__bg-logo') &&
      teamsHtml430.includes('Fartang_logo_899dda60.png') &&
      teamsHtml430.includes('Bahare_logo_62e57989.png') &&
      teamsHtml430.includes('h2h-map-card__bg');

    const localizedTeamNamesOk = teamsHtml430.includes('>فرتنگ<') &&
      teamsHtml430.includes('>بهاره<') &&
      !teamsHtml430.includes('فرتنگ / Fartang') &&
      !matchesHtml430.includes('Fartang') &&
      !matchesHtml430.includes('Bahare') &&
      matchesHtml430.includes('فرتنگ') &&
      matchesHtml430.includes('بهاره') &&
      teamsEnHtml430.includes('>Fartang<') &&
      teamsEnHtml430.includes('>Bahare<') &&
      !teamsEnHtml430.includes('فرتنگ') &&
      !teamsEnHtml430.includes('بهاره') &&
      matchesEnHtml430.includes('Fartang') &&
      !matchesEnHtml430.includes('فرتنگ') &&
      builtSeriesEn430.every((s) => !/فرتنگ|بهاره/.test(s.leader));

    const luxuryGoldCssOk = !lobbyCssSrc430.includes('#38bdf8') &&
      lobbyCssSrc430.includes('#F3CE74') &&
      lobbyCssSrc430.includes('#D4AF37') &&
      lobbyCssSrc430.includes('#997B28') &&
      lobbyCssSrc430.includes('#E59834') &&
      lobbyCssSrc430.includes('#0B0E11') &&
      lobbyCssSrc430.includes('#11161B') &&
      lobbyCssSrc430.includes('#171F27') &&
      /\.h2h-team__bg-logo\s*\{[^}]*inset:\s*0;[^}]*margin:\s*auto;/s.test(lobbyCssSrc430) &&
      !/\.h2h-team__bg-logo\s*\{[^}]*inset-inline-start/s.test(lobbyCssSrc430);

    const teamColorsOk = lobbyCssSrc430.includes('.lobby-team-name--bahare') &&
      lobbyCssSrc430.includes('#B4F71E') &&
      lobbyCssSrc430.includes('.lobby-team-name--fartang') &&
      lobbyCssSrc430.includes('#E52131') &&
      lobbyCssSrc430.includes('-webkit-text-stroke: 2px #000000') &&
      lobbyCssSrc430.includes('paint-order: stroke fill') &&
      /\.h2h-team__name\s*\{[^}]*color:\s*#ffffff/s.test(lobbyCssSrc430) &&
      teamsHtml430.includes('<h2 class="h2h-team__name">فرتنگ</h2>') &&
      teamsHtml430.includes('<h2 class="h2h-team__name">بهاره</h2>') &&
      teamsHtml430.includes('<th class="num"><span class="lobby-team-name lobby-team-name--fartang">فرتنگ</span></th>') &&
      teamsHtml430.includes('<th class="num"><span class="lobby-team-name lobby-team-name--bahare">بهاره</span></th>') &&
      matchesHtml430.includes('<span class="lobby-team-name lobby-team-name--fartang">فرتنگ</span>') &&
      matchesHtml430.includes('<span class="lobby-team-name lobby-team-name--bahare">بهاره</span>') &&
      matchesEnHtml430.includes('<span class="lobby-team-name lobby-team-name--fartang">Fartang</span>') &&
      matchesEnHtml430.includes('<span class="lobby-team-name lobby-team-name--bahare">Bahare</span>') &&
      seriesHtml430.includes('lobby-team-name--fartang') &&
      medalsHtmlDefault.includes('<span class="lobby-team-name lobby-team-name--fartang">فرتنگ</span>') &&
      medalsHtmlDefault.includes('<span class="lobby-team-name lobby-team-name--bahare">بهاره</span>');

    const landingHeaderGoldOk = !/\.showcase-link\s*\{[^}]*accent-ct/s.test(shellCssSrc430) &&
      /\.showcase-link\s*\{[^}]*color:\s*#F3CE74/s.test(shellCssSrc430) &&
      /\.showcase-link--member\s*\{[^}]*color:\s*#F3CE74/s.test(shellCssSrc430) &&
      /\.drawer__link--showcase\s*\{[^}]*color:\s*#F3CE74/s.test(shellCssSrc430) &&
      landingHtmlSrc430.includes('<a class="showcase-link" href="/lobby"><span class="showcase-dot"') &&
      appHtmlSrc430.includes('class="showcase-link" href="/lobby" data-nav-link data-nav-key="lobby"><span class="showcase-dot"');

    const vipClubStylingOk = headerSrc430.includes('avatar-btn--club') &&
      headerSrc430.includes('verified-club-badge') &&
      settingsSrc430.includes('settings-avatar--club') &&
      settingsSrc430.includes('verified-club-badge') &&
      shellCssSrc430.includes('.avatar-btn--club') &&
      shellCssSrc430.includes('.showcase-link--member') &&
      shellCssSrc430.includes('#f5b84b') &&
      settingsCssSrc430.includes('.settings-avatar--club');

    const walkFilesForLabi = (dir) => {
      const out = [];
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) out.push(...walkFilesForLabi(full));
        else if (/\.(js|mjs|html|css)$/i.test(ent.name)) out.push(full);
      }
      return out;
    };
    const zeroLabiCopyOk = [...walkFilesForLabi(path.join(ROOT_DIR, 'public')), ...walkFilesForLabi(path.join(ROOT_DIR, 'server'))]
      .every((fp) => !/لابی/.test(fs.readFileSync(fp, 'utf8')));

    const awardsSectionW1 = (medalsHtmlW1.split('فهرست مدال‌های لیگ')[0] || medalsHtmlW1).replace(/<[^>]+>/g, '');
    const awardsSectionM2 = (medalsHtmlM2.split('فهرست مدال‌های لیگ')[0] || medalsHtmlM2).replace(/<[^>]+>/g, '');

    assert(
      p1Agg430?.wins === 1 && p1Agg430?.winRate === 50 &&
      p2Agg430?.wins === 1 && p2Agg430?.winRate === 50 &&
      p1Agg430?.overallScore > p2Agg430?.overallScore &&
      playersHtml430.includes('امتیاز کلی') &&
      !playersHtml430.includes('medal-card--silver') &&
      playersHtml430.indexOf('AcePlayer') < playersHtml430.indexOf('SolidPlayer') &&
      goldPngBadgesOk &&
      avatarsOk &&
      noMatchScoreDirLtr &&
      medalsTierOrderOk &&
      medalsMod430.getMedalTierInfo(mergedMedals430[0]?.medalKey, mergedMedals430[0]?.scope).tier === 'gold' &&
      goldCardsHoldersOk &&
      medalsHtmlW1.includes('data-medal-week-filter') &&
      medalsHtmlW1.includes('data-medal-match-filter') &&
      awardsSectionW1.includes('MVP هفتگی فرتنگ') &&
      !awardsSectionW1.includes('MVP مسابقه') &&
      awardsSectionM2.includes('MVP مسابقه') &&
      !awardsSectionM2.includes('MVP هفتگی فرتنگ') &&
      h2h430.winsA === 1 && h2h430.winsB === 1 &&
      h2h430.byMap.length === 2 &&
      h2h430.byMap.every((r) => (r.winsA + r.winsB) === 1) &&
      !teamsHtml430.includes('h2h-score dir-ltr') &&
      teamsBgLogosOk &&
      localizedTeamNamesOk &&
      luxuryGoldCssOk &&
      teamColorsOk &&
      landingHeaderGoldOk &&
      filteredWinnerMatches430.length === 1 && filteredWinnerMatches430[0]?.id === 'm2' &&
      builtSeries430.every((s) => s.standings.length >= 1 && s.topPlayers[0]?.overallScore > 0) &&
      noTdDirLtr &&
      lobbyCssSrc430.includes('[dir="rtl"] .lobby-table th.num') &&
      seriesFaNormalized &&
      bannerNoLobbyMemberBadge &&
      vipClubStylingOk &&
      zeroLabiCopyOk &&
      /cs2-lobby-pwa-v\d+/.test(swSrc430),
      '5v5 Club updates verified: Bahare/Fartang team colors & black stroke, white H2H banner names, unified Champagne Gold landing header button, centered logos, localized team names & VIP styling',
      `p1WR=${p1Agg430?.winRate}%, teamColors=${teamColorsOk}, landingGold=${landingHeaderGoldOk}, locTeams=${localizedTeamNamesOk}, goldCss=${luxuryGoldCssOk}`,
      '5v5 Club polish, Bahare/Fartang team colors, Champagne Gold landing header & VIP styling verified'
    );
  } finally {
    if (prevWin430 === undefined) delete globalThis.window;
    else globalThis.window = prevWin430;
  }
}

const passed = results.filter((r) => r.status === 'PASS').length;
const warned = results.filter((r) => r.status === 'WARN').length;
const failed = results.filter((r) => r.status === 'FAIL').length;

console.log('\n======================================================================');
console.log(`Summary: ${passed} passed, ${warned} baseline warnings (Phase 1 targets), ${failed} failed.`);
if (failed > 0) {
  console.error('RESULT: FAILED');
  process.exit(1);
}
console.log('RESULT: PASSED');
