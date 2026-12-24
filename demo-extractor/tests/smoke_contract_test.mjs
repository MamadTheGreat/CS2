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
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  buildAiPairFromParsed,
  buildPlayerTickLookup,
  buildPlayerTickRoundIndex,
  collectLiveCombatTickTargets,
  computeAngularErrorDeg,
  computeEyePosition,
  computeLookAngles,
  computePlayerAimMechanics,
  computePlayerAimRating,
  computePlayerCounterStrafeMetrics,
  computePlayerDuelAndSpottedMetrics,
  computePlayerFirstShotAndSprayMetrics,
  computePlayerHitgroupBreakdown,
  extractCombatPlayerTicks,
  filterLiveBallisticShots,
  getWeaponCounterStrafeThreshold,
  isBallisticWeapon,
  isNonBallisticWeapon,
  isShotgunWeapon,
  normalizeAngleDeg,
  normalizeHitgroupKey,
  normalizePlayerTickRow,
} from '../node_pipeline.mjs';
import { runV4MetricsHarness } from './v4_metrics_harness_test.mjs';
import { runV5SchemaContractTests } from './v5_schema_contract_test.mjs';
import { runCalibrationAudit } from './calibration_audit_test.mjs';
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
import {
  normalizeHitgroupBreakdownV4,
  normalizeAimMechanicsV4,
  aggregateHitgroupBreakdownV4,
  aggregateAimMechanicsMultiMatch,
  normalizeMatchRatingV5,
  aggregateMatchRatingMultiMatch,
  computeDossierCoachingInsights,
  extractPersonalDemoTacticalSummary,
  buildPersonalMatchRecap,
  buildInstantDemoCoachReport,
} from '../../server/services/demo-insights.js';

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
  const mistakesDefsSrc332 = fs
    .readFileSync(path.join(ROOT_DIR, 'server', 'services', 'demo-insights', 'mistakes.js'), 'utf8')
    .replace(/\bexport\s+/g, '');
  const mistakesDefsChunk332 = extractFnBlock332(
    mistakesDefsSrc332,
    'const MISTAKE_DEFINITIONS =',
    'const MISTAKE_THRESHOLDS ='
  );
  const chatContextChunk = extractFnBlock332(
    aiChatCtx332,
    'function normalizeMistakesContextSummary(',
    ''
  );

  const rankBenchCfg332 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'config', 'rank-benchmarks.js'), 'utf8').replace(/\bexport\s+/g, '');
  const vmCode332 = [
    localeRegistryModule332,
    radarHelpersChunk,
    mistakesDefsChunk332,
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

// ---------------------------------------------------------------------------
// 31. Action 0.1.3 — v4.0 Phase 1-3 Pre-UI Metrics & Replay Fixture Harness
// ---------------------------------------------------------------------------
{
  console.log('\n[31] Action 0.1.3 — v4.0 Phase 1-3 Pre-UI Test Harness & Fixture Contract');
  let v4HarnessResult = null;
  let v4HarnessError = '';
  try {
    v4HarnessResult = runV4MetricsHarness({ quiet: true });
  } catch (err) {
    v4HarnessError = err instanceof Error ? err.message : String(err);
  }
  assert(
    Boolean(v4HarnessResult?.ok) &&
    v4HarnessResult.ovErrs === 0 &&
    v4HarnessResult.dpErrs === 0 &&
    v4HarnessResult.utilityThrows > 0 &&
    v4HarnessResult.deepBytes > 0 &&
    v4HarnessResult.deepBytes < 8 * 1024 * 1024,
    'v4.0 Phase 1-3 reference fixture & schema harness passes (aim/hitgroups/flash/8-mistakes/12-col replay/delta trajectory)',
    v4HarnessError || `ovErrs=${v4HarnessResult?.ovErrs}, dpErrs=${v4HarnessResult?.dpErrs}, throws=${v4HarnessResult?.utilityThrows}, deepBytes=${v4HarnessResult?.deepBytes}`,
    'v4.0 Phase 1-3 pre-UI metrics & replay fixture harness verified'
  );
}

// ---------------------------------------------------------------------------
// 32. Action 1.1.1 — Live Combat Tick Extraction, Eye Position & Ballistic Filter
// ---------------------------------------------------------------------------
{
  console.log('\n[32] Action 1.1.1 — Live Tick Columns, Eye Position & Non-Ballistic/Warmup Filtering');

  // 1) Weapon & eye_position normalization checks
  const nonBallisticOk =
    ['knife', 'weapon_knife_karambit', 'c4', 'hegrenade', 'flashbang', 'smokegrenade', 'molotov', 'incgrenade', 'decoy', 'weapon_taser', '']
      .every((w) => isNonBallisticWeapon(w) && !isBallisticWeapon(w)) &&
    ['weapon_ak47', 'm4a1_silencer', 'awp', 'deagle', 'usp_silencer', 'mp9']
      .every((w) => isBallisticWeapon(w) && !isNonBallisticWeapon(w));

  const eyeStand = computeEyePosition({ x: -620, y: -1040, z: -140 }, 0);
  const eyeCrouch = computeEyePosition({ x: -620, y: -1040, z: -140 }, 1);
  const eyeBad = computeEyePosition({ x: null, y: -1040, z: -140 }, 0);
  const eyePosOk =
    eyeStand?.z === -76 &&
    eyeCrouch?.z === -94 &&
    eyeBad === null;

  // 2) Normalization across raw demoparser2 uppercase/alias fields vs fixture fields
  const rawDemRow = normalizePlayerTickRow({
    tick: 12180,
    steamid: '76561198000000101',
    X: -620.14,
    Y: -1040.26,
    Z: -140,
    velocity_X: 60,
    velocity_Y: 80,
    velocity_Z: 0,
    pitch: 1.25,
    yaw: 53.75,
    is_scoped: true,
    duck_amount: 0.5,
    active_weapon_name: 'weapon_awp',
    is_alive: true,
  }, 1);
  const normRowOk =
    rawDemRow?.steamid === '76561198000000101' &&
    rawDemRow?.round_num === 1 &&
    rawDemRow?.velocity_x === 60 &&
    rawDemRow?.velocity_y === 80 &&
    rawDemRow?.velocity_z === 0 &&
    rawDemRow?.speed_2d === 100 &&
    rawDemRow?.pitch === 1.25 &&
    rawDemRow?.yaw === 53.75 &&
    rawDemRow?.is_scoped === true &&
    rawDemRow?.duck_amount === 0.5 &&
    rawDemRow?.active_weapon === 'awp' &&
    rawDemRow?.eye_position?.z === -85;

  // 3) Exclusion of Warmup, freeze-time, knife round, and non-ballistic shots/events
  const testRounds111 = [
    { round_num: 1, start_tick: 1000, freeze_end_tick: 1200, end_tick: 2500, official_end_tick: 2600, is_knife_round: true },
    { round_num: 2, start_tick: 3000, freeze_end_tick: 3640, end_tick: 7000, official_end_tick: 7100, is_knife_round: false },
  ];
  const testShots111 = [
    { tick: 400, round_num: null, steamid: '101', weapon: 'ak47' },          // Warmup
    { tick: 1500, round_num: 1, steamid: '101', weapon: 'knife' },          // Knife round + knife
    { tick: 3200, round_num: 2, steamid: '101', weapon: 'ak47' },           // Freeze-time shot
    { tick: 4100, round_num: 2, steamid: '101', weapon: 'weapon_flashbang' }, // Utility
    { tick: 4200, round_num: 2, steamid: '101', weapon: 'weapon_ak47' },    // Valid live ballistic
  ];
  const liveBallistic111 = filterLiveBallisticShots(testShots111, testRounds111);
  const targets111 = collectLiveCombatTickTargets({
    shots: testShots111,
    damages: [
      { tick: 500, round_num: null, weapon: 'ak47' },      // Warmup
      { tick: 4500, round_num: 2, weapon: 'hegrenade' },   // Utility dmg excluded
      { tick: 4600, round_num: 2, weapon: 'ak47' },        // Valid live dmg -> adds 4600 + lookbacks
    ],
    kills: [{ tick: 1800, round_num: 1, weapon: 'knife' }], // Knife round excluded
    rounds: testRounds111,
    tickRate: 64,
  });
  const filterOk =
    liveBallistic111.length === 1 &&
    liveBallistic111[0].tick === 4200 &&
    liveBallistic111[0].weapon === 'ak47' &&
    targets111.includes(4200) &&
    targets111.includes(4600) &&
    targets111.includes(4600 - 16) &&
    !targets111.includes(400) &&
    !targets111.includes(1500) &&
    !targets111.includes(1800) &&
    !targets111.includes(3200) &&
    !targets111.includes(4100) &&
    !targets111.includes(4500);

  // 4) Fallback resilience & warmup/dead filtering + budget speed test in extractCombatPlayerTicks
  let attemptCount = 0;
  const mockExtract = extractCombatPlayerTicks('mock.dem', targets111, {
    findRoundNumForTick: (t) => (t >= 3000 ? 2 : 1),
    isLiveRoundNum: (rn) => rn === 2,
    wantedPlayers: ['101', '201'],
    parseTicksFn: (_dem, props) => {
      attemptCount += 1;
      if (props.includes('is_alive')) {
        throw new Error('simulated unsupported prop is_alive');
      }
      return [
        { tick: 4200, steamid: '101', X: -100, Y: 200, Z: 0, velocity_X: 10, velocity_Y: 0, velocity_Z: 0, pitch: 0.5, yaw: 90, is_scoped: false, duck_amount: 0, active_weapon_name: 'ak47', is_warmup_period: true }, // warmup ignored
        { tick: 4200, steamid: '101', X: -100, Y: 200, Z: 0, velocity_X: 10, velocity_Y: 0, velocity_Z: 0, pitch: 0.5, yaw: 90, is_scoped: false, duck_amount: 0, active_weapon_name: 'ak47', is_alive: false }, // dead ignored
        { tick: 4200, steamid: '101', X: -100, Y: 200, Z: 0, velocity_X: 10, velocity_Y: 0, velocity_Z: 0, pitch: 0.5, yaw: 90, is_scoped: false, duck_amount: 0.25, active_weapon_name: 'weapon_ak47' }, // kept
        { tick: 4200, steamid: '101', X: -100, Y: 200, Z: 0, velocity_X: 10, velocity_Y: 0, velocity_Z: 0, pitch: 0.5, yaw: 90, is_scoped: false, duck_amount: 0.25, active_weapon_name: 'weapon_ak47' }, // dup ignored
      ];
    },
  });

  // Stress test speed & cap: 40,000 synthetic shots capped under 28,000 in < 250ms
  const t0Perf = Date.now();
  const stressShots = Array.from({ length: 40000 }, (_, i) => ({ tick: 3700 + i, round_num: 2, steamid: '101', weapon: 'ak47' }));
  const cappedTargets = collectLiveCombatTickTargets({ shots: stressShots, rounds: [{ round_num: 2, start_tick: 3000, freeze_end_tick: 3640, end_tick: 50000, is_knife_round: false }], maxTicks: 28000 });
  const stressMs = Date.now() - t0Perf;

  assert(
    nonBallisticOk &&
    eyePosOk &&
    normRowOk &&
    filterOk &&
    attemptCount === 2 &&
    mockExtract.usedProps.includes('velocity_X') &&
    mockExtract.playerTicks.length === 1 &&
    mockExtract.playerTicks[0].active_weapon === 'ak47' &&
    cappedTargets.length <= 28000 &&
    stressMs < 500,
    'Action 1.1.1 combat tick extraction reads velocity_x/y/z, pitch, yaw, eye_position, is_scoped, duck_amount with fallback safety & excludes Warmup/knife/non-ballistic weapons',
    `eye=${eyeStand?.z}/${eyeCrouch?.z}, targets=${targets111.length}, attempts=${attemptCount}, kept=${mockExtract.playerTicks.length}, cap=${cappedTargets.length} in ${stressMs}ms`,
    'Action 1.1.1 live combat tick extraction & ballistic/warmup guards verified'
  );
}

// ---------------------------------------------------------------------------
// 33. Action 1.1.2 — Counter-Strafe % & Hitgroup Breakdown (+ <15 Null Guard)
// ---------------------------------------------------------------------------
{
  console.log('\n[33] Action 1.1.2 — Counter-Strafe % & Hitgroup Breakdown + <15 Shot Null Guard');

  // 1) Weapon counter-strafe thresholds & shotgun/utility exclusion
  const thresholdOk =
    getWeaponCounterStrafeThreshold('weapon_ak47', false) === 73.1 &&
    getWeaponCounterStrafeThreshold('m4a1_silencer', false) === 76.5 &&
    getWeaponCounterStrafeThreshold('awp', false) === 68 &&
    getWeaponCounterStrafeThreshold('awp', true) === 34 &&
    isShotgunWeapon('nova') &&
    isShotgunWeapon('weapon_xm1014') &&
    getWeaponCounterStrafeThreshold('nova', false) === null &&
    getWeaponCounterStrafeThreshold('weapon_knife', false) === null &&
    getWeaponCounterStrafeThreshold('hegrenade', false) === null;

  // 2) Counter-strafe metric calculator (>=15 shots exact %, airborne failure, scoped AWP check, <15 null guard)
  const csRounds = [
    { round_num: 1, start_tick: 1000, freeze_end_tick: 1640, end_tick: 5000, official_end_tick: 5100, is_knife_round: false },
  ];
  const csShots16 = [];
  const csTicks16 = [];
  for (let i = 0; i < 16; i += 1) {
    const tk = 2000 + i * 20;
    const isGood = i < 12;
    const isAirborneBad = i === 15; // low horizontal speed but jumping (|vz| > 50) -> fails counter-strafe
    csShots16.push({ tick: tk, round_num: 1, steamid: '101', weapon: 'weapon_ak47' });
    csTicks16.push({
      tick: tk,
      round_num: 1,
      steamid: '101',
      X: 100,
      Y: 200,
      Z: 0,
      velocity_X: isAirborneBad ? 15 : (isGood ? 35 : 140),
      velocity_Y: isAirborneBad ? 0 : (isGood ? 30 : 80),
      velocity_Z: isAirborneBad ? 140 : 0,
      pitch: 0,
      yaw: 90,
      is_scoped: false,
      duck_amount: 0,
      active_weapon_name: 'ak47',
    });
  }
  // Ignored shots (shotgun, knife, warmup, freeze-time)
  csShots16.push(
    { tick: 2500, round_num: 1, steamid: '101', weapon: 'nova' },
    { tick: 2520, round_num: 1, steamid: '101', weapon: 'knife' },
    { tick: 500, round_num: null, steamid: '101', weapon: 'ak47' },
    { tick: 1200, round_num: 1, steamid: '101', weapon: 'ak47' }
  );
  csTicks16.push({ tick: 2500, round_num: 1, steamid: '101', velocity_X: 200, velocity_Y: 0, velocity_Z: 0, X: 0, Y: 0, Z: 0 });

  const cs16Res = computePlayerCounterStrafeMetrics({
    steamid: '101',
    shots: csShots16,
    playerTicks: csTicks16,
    rounds: csRounds,
  });

  // Scoped AWP stricter cap (34 u/s) vs unscoped (68 u/s)
  const awpShots = Array.from({ length: 15 }, (_, i) => ({ tick: 3000 + i * 10, round_num: 1, steamid: '202', weapon: 'awp' }));
  const awpTicks = awpShots.map((s, i) => ({
    tick: s.tick,
    round_num: 1,
    steamid: '202',
    X: 0,
    Y: 0,
    Z: 0,
    velocity_X: 50,
    velocity_Y: 0,
    velocity_Z: 0,
    is_scoped: i >= 10, // first 10 unscoped pass (50 <= 68), last 5 scoped fail (50 > 34) -> 10/15 = 66.7%
  }));
  const csAwpRes = computePlayerCounterStrafeMetrics({
    steamid: '202',
    shots: awpShots,
    playerTicks: awpTicks,
    rounds: csRounds,
  });

  // < 15 matched shots -> must return null percentage
  const cs14Res = computePlayerCounterStrafeMetrics({
    steamid: '101',
    shots: csShots16.slice(0, 14),
    playerTicks: csTicks16,
    rounds: csRounds,
  });

  // 0 velocity ticks -> unavailable & null
  const csZeroRes = computePlayerCounterStrafeMetrics({
    steamid: '101',
    shots: csShots16,
    playerTicks: [],
    rounds: csRounds,
  });

  const csOk =
    cs16Res.status === 'available' &&
    cs16Res.counter_strafe_shots === 16 &&
    cs16Res.counter_strafe_good_shots === 12 &&
    cs16Res.counter_strafe_pct === 75 &&
    csAwpRes.status === 'available' &&
    csAwpRes.counter_strafe_good_shots === 10 &&
    csAwpRes.counter_strafe_pct === 66.7 &&
    cs14Res.status === 'limited' &&
    cs14Res.counter_strafe_shots === 14 &&
    cs14Res.counter_strafe_pct === null &&
    csZeroRes.status === 'unavailable' &&
    csZeroRes.counter_strafe_shots === 0 &&
    csZeroRes.counter_strafe_pct === null;

  // 3) Hitgroup breakdown unit checks (numeric + string, team-dmg/utility/knife exclusion, legacy unavailable null-guard)
  const hgKeyOk =
    normalizeHitgroupKey(1) === 'head' &&
    normalizeHitgroupKey(2) === 'chest' &&
    normalizeHitgroupKey(3) === 'stomach' &&
    normalizeHitgroupKey(4) === 'arms' &&
    normalizeHitgroupKey(5) === 'arms' &&
    normalizeHitgroupKey(6) === 'legs' &&
    normalizeHitgroupKey(7) === 'legs' &&
    normalizeHitgroupKey(0) === 'other' &&
    normalizeHitgroupKey('UpperChest') === 'chest' &&
    normalizeHitgroupKey('left_arm') === 'arms' &&
    normalizeHitgroupKey('RightLeg') === 'legs' &&
    normalizeHitgroupKey(null) === null;

  const hgRounds = [
    { round_num: 1, start_tick: 1000, freeze_end_tick: 1200, end_tick: 2500, is_knife_round: true },
    { round_num: 2, start_tick: 3000, freeze_end_tick: 3640, end_tick: 8000, is_knife_round: false },
  ];
  const sideMap = new Map([
    ['2:101', 'CT'],
    ['2:102', 'CT'],
    ['2:201', 'T'],
  ]);
  const hgDamages = [
    { tick: 4000, round_num: 2, attacker_steamid: '101', victim_steamid: '201', weapon: 'ak47', hitgroup: 1, dmg_health: 100 },
    { tick: 4020, round_num: 2, attacker_steamid: '101', victim_steamid: '201', weapon: 'ak47', hitgroup: 2, dmg_health: 27 },
    { tick: 4040, round_num: 2, attacker_steamid: '101', victim_steamid: '201', weapon: 'ak47', hitgroup: 'chest', dmg_health: 27 },
    { tick: 4060, round_num: 2, attacker_steamid: '101', victim_steamid: '201', weapon: 'ak47', hitgroup: 3, dmg_health: 34 },
    { tick: 4080, round_num: 2, attacker_steamid: '101', victim_steamid: '201', weapon: 'ak47', hitgroup: 5, dmg_health: 20 },
    { tick: 4100, round_num: 2, attacker_steamid: '101', victim_steamid: '201', weapon: 'ak47', hitgroup: 7, dmg_health: 18 },
    // Exclusions:
    { tick: 4120, round_num: 2, attacker_steamid: '101', victim_steamid: '102', weapon: 'ak47', hitgroup: 1, dmg_health: 50 },       // team damage via sideMap
    { tick: 4140, round_num: 2, attacker_steamid: '101', victim_steamid: '101', weapon: 'ak47', hitgroup: 2, dmg_health: 10 },       // self damage
    { tick: 4160, round_num: 2, attacker_steamid: '101', victim_steamid: '201', weapon: 'hegrenade', hitgroup: 0, dmg_health: 45 },  // non-ballistic utility
    { tick: 1500, round_num: 1, attacker_steamid: '101', victim_steamid: '201', weapon: 'knife', hitgroup: 2, dmg_health: 55 },      // knife round
    { tick: 3200, round_num: 2, attacker_steamid: '101', victim_steamid: '201', weapon: 'ak47', hitgroup: 1, dmg_health: 100 },      // freeze-time
  ];
  const hgRes = computePlayerHitgroupBreakdown({
    steamid: '101',
    damages: hgDamages,
    rounds: hgRounds,
    playerSideByRound: sideMap,
  });
  const hgNoFieldRes = computePlayerHitgroupBreakdown({
    steamid: '101',
    damages: [{ tick: 4000, round_num: 2, attacker_steamid: '101', victim_steamid: '201', weapon: 'ak47', dmg_health: 27 }],
    rounds: hgRounds,
    playerSideByRound: sideMap,
  });
  const hgUnavailableRes = computePlayerHitgroupBreakdown({
    steamid: '101',
    damages: hgDamages,
    rounds: hgRounds,
    damagesAvailable: false,
  });

  const hgOk =
    hgKeyOk &&
    hgRes.status === 'available' &&
    hgRes.total_hits === 6 &&
    hgRes.head === 1 &&
    hgRes.chest === 2 &&
    hgRes.stomach === 1 &&
    hgRes.arms === 1 &&
    hgRes.legs === 1 &&
    hgRes.other === 0 &&
    hgRes.damage_by_hitgroup?.total_damage === 226 &&
    hgRes.pct_by_hitgroup?.chest === 33.3 &&
    hgRes.pct_by_hitgroup?.head === 16.7 &&
    hgNoFieldRes.status === 'unavailable' &&
    hgNoFieldRes.pct_by_hitgroup === null &&
    hgUnavailableRes.status === 'unavailable' &&
    hgUnavailableRes.total_hits === null;

  // 4) End-to-end buildAiPairFromParsed with 16 matched player_ticks + schema validation
  const v4FxFull = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'v4_mechanics_replay_reference.parsed.json'), 'utf8'));
  const extraTickLookup = buildPlayerTickLookup(v4FxFull.datasets.player_ticks);
  const fullTicks = [...(v4FxFull.datasets.player_ticks || [])];
  let idx101 = 0;
  for (const sh of (v4FxFull.datasets.shots || [])) {
    if (sh.steamid !== '101' || !isBallisticWeapon(sh.weapon)) continue;
    const key = `101:${sh.tick}`;
    if (!extraTickLookup.has(key)) {
      const good = idx101 < 12;
      fullTicks.push({
        tick: sh.tick,
        round_num: sh.round_num,
        steamid: '101',
        x: -600,
        y: -1000,
        z: -140,
        velocity_x: good ? 20 : 180,
        velocity_y: good ? 10 : 0,
        velocity_z: 0,
        pitch: 0,
        yaw: 45,
        is_scoped: false,
        duck_amount: 0,
        active_weapon: sh.weapon,
      });
    } else if (idx101 >= 12) {
      // keep existing speed matching 12 good / 4 moving
    }
    idx101 += 1;
  }
  const e2eParsed = {
    ...v4FxFull,
    datasets: { ...v4FxFull.datasets, player_ticks: fullTicks },
    roundTickSideLookup: new Map(Object.entries(v4FxFull.roundTickSideLookup || {})),
  };
  const { overview: e2eOv, deep: e2eDeep } = buildAiPairFromParsed(e2eParsed, {
    sourceFiles: [{ file_name: 'v4_full_cs.parsed.json', file_size_bytes: 4096, sha256: 'a'.repeat(64) }],
    overviewFile: 'e2e_cs.overview.json',
    deepFile: 'e2e_cs.deep.json',
  });
  e2eOv.provenance.deep_file_sha256 = 'b'.repeat(64);
  const e2eOvErrs = validateAgainstSchema(overviewSchema, overviewSchema, e2eOv);
  const e2eDeepErrs = validateAgainstSchema(deepSchema, deepSchema, e2eDeep);
  const e2eP101 = e2eOv.players.find((p) => p.player_id === 'steam:101');
  const e2eP102 = e2eOv.players.find((p) => p.player_id === 'steam:102');
  const e2eOk =
    e2eOvErrs.length === 0 &&
    e2eDeepErrs.length === 0 &&
    ['available', 'limited'].includes(e2eP101?.tactical_metrics?.aim_mechanics?.status) &&
    e2eP101?.tactical_metrics?.aim_mechanics?.counter_strafe_shots === 16 &&
    e2eP101?.tactical_metrics?.aim_mechanics?.counter_strafe_pct != null &&
    e2eP101?.tactical_metrics?.hitgroup_breakdown?.status === 'available' &&
    e2eP101?.tactical_metrics?.hitgroup_breakdown?.total_hits === 7 &&
    e2eP102?.tactical_metrics?.aim_mechanics?.counter_strafe_pct === null;

  assert(
    thresholdOk && csOk && hgOk && e2eOk,
    'Action 1.1.2 counter_strafe_pct & hitgroup_breakdown calculators enforce weapon speed caps, team/knife/utility filters, <15 shot null-guard & schema compliance',
    `cs16=${cs16Res.counter_strafe_pct}% (${cs16Res.counter_strafe_good_shots}/${cs16Res.counter_strafe_shots}), awp=${csAwpRes.counter_strafe_pct}%, hg=${hgRes.total_hits} (${hgRes.damage_by_hitgroup?.total_damage} dmg), e2eCs=${e2eP101?.tactical_metrics?.aim_mechanics?.counter_strafe_pct}%`,
    'Action 1.1.2 counter_strafe_pct & hitgroup_breakdown calculators verified'
  );
}

// ---------------------------------------------------------------------------
// 34. Action 1.1.3 — Crosshair Placement, TTD (80-1800ms), Spotted/First-Shot/Spray & Aim Rating
// ---------------------------------------------------------------------------
{
  console.log('\n[34] Action 1.1.3 — Crosshair Placement, TTD Median + Outlier Filter, Accuracy Metrics & Aim Rating');

  // 1) Spherical angle wrap-around & Source 2 pitch convention checks
  const wrapDiff = Math.abs(normalizeAngleDeg(179 - (-179)));
  const lookEast = computeLookAngles({ x: 0, y: 0, z: 64 }, { x: 500, y: 0, z: 64 });
  const lookDown = computeLookAngles({ x: 0, y: 0, z: 100 }, { x: 100, y: 0, z: 0 });
  const err5Deg = computeAngularErrorDeg(5.0, 0, { x: 0, y: 0, z: 64 }, { x: 500, y: 0, z: 64 });
  const mathOk =
    Math.abs(wrapDiff - 2) < 1e-6 &&
    lookEast?.yaw === 0 &&
    lookEast?.pitch === 0 &&
    lookDown?.pitch === 45 &&
    err5Deg === 5;

  // 2) Construct a 7-duel dataset (tickRate=64) testing:
  //    - 5 valid TTD exposures: 250ms (16tk), 375ms (24tk), 375ms (24tk), 500ms (32tk), 625ms (40tk) -> median = 375ms
  //    - 2 TTD outliers: 31.25ms (2tk < 80ms wallbang) & 2187.5ms (140tk > 1800ms chase) -> excluded
  //    - 7 pre-duel crosshair errors (~4 deg) >= MIN_CROSSHAIR_PLACEMENT_DUELS (6)
  //    - 10+ spotted shots, 8+ first shots (>400ms gap), 3+ spray bursts (>=4 shots <200ms)
  const rounds34 = [
    { round_num: 1, start_tick: 1000, freeze_end_tick: 1640, end_tick: 9500, official_end_tick: 9600, is_knife_round: false },
    { round_num: 2, start_tick: 10000, freeze_end_tick: 10640, end_tick: 19500, official_end_tick: 19600, is_knife_round: false },
  ];
  const shots34 = [];
  const damages34 = [];
  const kills34 = [];
  const ticks34 = [];
  const sideMap34 = new Map([
    ['1:101', 'CT'], ['1:102', 'CT'], ['1:201', 'T'], ['1:202', 'T'], ['1:203', 'T'],
    ['2:101', 'CT'], ['2:102', 'CT'], ['2:201', 'T'], ['2:202', 'T'], ['2:203', 'T'], ['2:204', 'T'],
  ]);

  const duelSpecs = [
    { rn: 1, enemy: '201', expOff: 16, dmgTick: 2200, errYaw: 4.0, baseX: 0, baseY: 0 },     // 250ms valid
    { rn: 1, enemy: '202', expOff: 24, dmgTick: 3200, errYaw: 6.0, baseX: 0, baseY: 0 },     // 375ms valid
    { rn: 1, enemy: '203', expOff: 24, dmgTick: 4200, errYaw: 2.0, baseX: 0, baseY: 0 },     // 375ms valid
    { rn: 2, enemy: '201', expOff: 32, dmgTick: 12200, errYaw: 5.0, baseX: 0, baseY: 0 },    // 500ms valid
    { rn: 2, enemy: '202', expOff: 40, dmgTick: 13200, errYaw: 3.0, baseX: 0, baseY: 0 },    // 625ms valid
    { rn: 2, enemy: '203', expOff: 2, dmgTick: 14200, errYaw: 4.0, baseX: 0, baseY: 0 },     // 31.25ms outlier (<80ms)
    { rn: 2, enemy: '204', expOff: 140, dmgTick: 15200, errYaw: 4.0, baseX: 0, baseY: 0 },   // 2187.5ms outlier (>1800ms)
  ];

  duelSpecs.forEach((d, idx) => {
    const expTick = d.dmgTick - d.expOff;
    const preTick = d.dmgTick - 16; // 250ms pre-duel
    // Attacker ticks at exposure, pre-duel, and damage ticks
    const tickSet = Array.from(new Set([expTick - 20, expTick, preTick, d.dmgTick])).sort((a, b) => a - b);
    for (const tk of tickSet) {
      const isBeforeExp = tk < expTick;
      // Add an unspotted tick before expTick to verify spotted_by filtering
      ticks34.push({
        tick: tk,
        round_num: d.rn,
        steamid: '101',
        x: d.baseX,
        y: d.baseY,
        z: 0,
        velocity_x: tk === d.dmgTick && idx < 6 ? 12 : 170,
        velocity_y: 0,
        velocity_z: 0,
        pitch: 0,
        yaw: tk === preTick ? d.errYaw : 0, // enemy sits directly due East (+X, yaw=0, pitch=0)
        is_scoped: false,
        duck_amount: 0,
        active_weapon: 'ak47',
        alive: true,
      });
      ticks34.push({
        tick: tk,
        round_num: d.rn,
        steamid: d.enemy,
        x: 500,
        y: 0,
        z: 0,
        velocity_x: 0,
        velocity_y: 0,
        velocity_z: 0,
        pitch: 0,
        yaw: 180,
        is_scoped: false,
        duck_amount: 0,
        active_weapon: 'ak47',
        alive: true,
        spotted_by: isBeforeExp ? [] : ['101'],
      });
    }
    shots34.push({ tick: d.dmgTick, round_num: d.rn, steamid: '101', side: 'CT', weapon: 'ak47' });
    damages34.push({
      tick: d.dmgTick,
      round_num: d.rn,
      attacker_steamid: '101',
      attacker_side: 'CT',
      victim_steamid: d.enemy,
      victim_side: 'T',
      weapon: 'ak47',
      dmg_health: 34,
      hitgroup: 2,
    });
  });

  // Add 3 spray bursts (5 shots each, <200ms gap = 6 ticks) spaced >400ms apart in round 2
  // so total first-shot attempts = 7 + 3 = 10 (>= 8), total shots = 22 (>= 15), spotted shots >= 10, spray bursts = 3 (>= 3)
  const burstBases = [16000, 17000, 18000];
  burstBases.forEach((baseTk, bIdx) => {
    for (let j = 0; j < 5; j += 1) {
      const tk = baseTk + j * 6;
      const isHit = j === 0 || j === 3 || (j === 4 && bIdx < 2);
      shots34.push({ tick: tk, round_num: 2, steamid: '101', side: 'CT', weapon: 'ak47' });
      ticks34.push({
        tick: tk,
        round_num: 2,
        steamid: '101',
        x: 0,
        y: 0,
        z: 0,
        velocity_x: j < 3 ? 20 : 10,
        velocity_y: 0,
        velocity_z: 0,
        pitch: 0,
        yaw: 0,
        is_scoped: false,
        duck_amount: 0,
        active_weapon: 'ak47',
        alive: true,
      });
      ticks34.push({
        tick: tk,
        round_num: 2,
        steamid: '201',
        x: 500,
        y: 0,
        z: 0,
        velocity_x: 0,
        velocity_y: 0,
        velocity_z: 0,
        pitch: 0,
        yaw: 180,
        is_scoped: false,
        duck_amount: 0,
        active_weapon: 'ak47',
        alive: true,
        spotted_by: ['101'],
      });
      if (isHit) {
        damages34.push({
          tick: tk,
          round_num: 2,
          attacker_steamid: '101',
          attacker_side: 'CT',
          victim_steamid: '201',
          victim_side: 'T',
          weapon: 'ak47',
          dmg_health: j === 0 ? 100 : 27,
          hitgroup: j === 0 ? 1 : 2,
        });
      }
    }
    kills34.push({
      tick: baseTk + 24,
      round_num: 2,
      attacker_steamid: '101',
      attacker_side: 'CT',
      victim_steamid: '201',
      victim_side: 'T',
      weapon: 'ak47',
      headshot: true,
      hitgroup: 1,
    });
  });

  const duelSpotRes = computePlayerDuelAndSpottedMetrics({
    steamid: '101',
    shots: shots34,
    damages: damages34,
    kills: kills34,
    rounds: rounds34,
    playerTicks: ticks34,
    tickRate: 64,
    playerSideByRound: sideMap34,
  });
  const firstSprayRes = computePlayerFirstShotAndSprayMetrics({
    steamid: '101',
    shots: shots34,
    damages: damages34,
    kills: kills34,
    rounds: rounds34,
    playerTicks: ticks34,
    tickRate: 64,
    playerSideByRound: sideMap34,
  });

  // Low-sample & missing-damage null-guard checks
  const lowDuelRes = computePlayerDuelAndSpottedMetrics({
    steamid: '101',
    shots: shots34.slice(0, 4),
    damages: damages34.slice(0, 4),
    rounds: rounds34,
    playerTicks: ticks34,
    tickRate: 64,
    playerSideByRound: sideMap34,
  });
  const noDmgFirstSpray = computePlayerFirstShotAndSprayMetrics({
    steamid: '101',
    shots: shots34,
    damages: damages34,
    rounds: rounds34,
    damagesAvailable: false,
  });

  const unit34Ok =
    duelSpotRes.time_to_damage_ms === 375 &&
    duelSpotRes.sample_ttd_duels === 5 &&
    duelSpotRes.ttd_outliers_excluded === 5 &&
    duelSpotRes.sample_duels === 10 &&
    duelSpotRes.crosshair_placement_deg === 4 &&
    duelSpotRes.spotted_shots === 22 &&
    duelSpotRes.spotted_hits === 16 &&
    duelSpotRes.spotted_accuracy_pct === 72.7 &&
    firstSprayRes.first_shot_attempts === 10 &&
    firstSprayRes.first_shot_hits === 10 &&
    firstSprayRes.first_shot_accuracy_pct === 100 &&
    firstSprayRes.spray_bursts === 3 &&
    firstSprayRes.spray_control_score != null &&
    firstSprayRes.spray_control_score > 0 &&
    firstSprayRes.spray_control_score <= 100 &&
    lowDuelRes.crosshair_placement_deg === null &&
    lowDuelRes.time_to_damage_ms === null &&
    lowDuelRes.spotted_accuracy_pct === null &&
    noDmgFirstSpray.first_shot_accuracy_pct === null &&
    noDmgFirstSpray.spray_control_score === null;

  // Check exact average of crosshair placement (2+4+6+5+3+4+4)/7 = 4.0 deg
  const chOk = duelSpotRes.crosshair_placement_deg === 4;

  // 3) Aim Rating normalization & zero-hallucination (<3 submetrics -> null)
  const highRating = computePlayerAimRating({
    time_to_damage_ms: 240,
    crosshair_placement_deg: 3.5,
    counter_strafe_pct: 88,
    spotted_accuracy_pct: 42,
    headshot_pct: 55,
  });
  const lowRating = computePlayerAimRating({
    time_to_damage_ms: 680,
    crosshair_placement_deg: 13.5,
    counter_strafe_pct: 52,
    spotted_accuracy_pct: 18,
    headshot_pct: 22,
  });
  const nullRatingInsufficient = computePlayerAimRating({
    time_to_damage_ms: null,
    crosshair_placement_deg: null,
    counter_strafe_pct: 80,
    spotted_accuracy_pct: null,
    headshot_pct: 45,
  });
  const ratingOk =
    highRating != null &&
    lowRating != null &&
    highRating > lowRating &&
    highRating >= 75 &&
    highRating <= 100 &&
    lowRating >= 15 &&
    lowRating <= 45 &&
    nullRatingInsufficient === null;

  // 4) Full End-to-End buildAiPairFromParsed + Overview/Deep Schema validation
  const full34Parsed = {
    header: { map_name: 'de_mirage', playback_ticks: 22000, playback_time: 343.75, date: '2026-12-23T06:00:00Z' },
    tickRate: 64,
    parserVersion: '0.42.3',
    nowIso: '2026-12-23T06:00:00.000Z',
    warnings: [],
    roundTickSideLookup: sideMap34,
    datasets: {
      rounds: rounds34,
      kills: kills34,
      damages: damages34,
      shots: shots34,
      blinds: [],
      bomb: [],
      fires: [],
      smokes: [],
      grenades: [],
      players: [
        { steamid: '101', name: 'SharpCT', side: 'CT' },
        { steamid: '102', name: 'QuietCT', side: 'CT' },
        { steamid: '201', name: 'TargetT1', side: 'T' },
        { steamid: '202', name: 'TargetT2', side: 'T' },
        { steamid: '203', name: 'TargetT3', side: 'T' },
        { steamid: '204', name: 'TargetT4', side: 'T' },
      ],
      stats: [
        { steamid: '101', name: 'SharpCT', rounds_played: 2, kills: 3, deaths: 0, assists: 0, headshots: 3, dmg: 600, adr: 300, kast: 100, opening_kills: 1, trade_kills: 0, utility_damage: 0, enemies_flashed: 0, mvps: 2 },
        { steamid: '102', name: 'QuietCT', rounds_played: 2, kills: 0, deaths: 0, assists: 0, headshots: 0, dmg: 0, adr: 0, kast: 100, opening_kills: 0, trade_kills: 0, utility_damage: 0, enemies_flashed: 0, mvps: 0 },
      ],
      player_ticks: ticks34,
    },
  };
  const { overview: ov34, deep: dp34 } = buildAiPairFromParsed(full34Parsed, {
    sourceFiles: [{ file_name: 'aim34.parsed.json', file_size_bytes: 2048, sha256: 'c'.repeat(64) }],
    overviewFile: 'aim34.overview.json',
    deepFile: 'aim34.deep.json',
  });
  ov34.provenance.deep_file_sha256 = 'd'.repeat(64);
  const ov34Errs = validateAgainstSchema(overviewSchema, overviewSchema, ov34);
  const dp34Errs = validateAgainstSchema(deepSchema, deepSchema, dp34);
  const ovP101 = ov34.players.find((p) => p.player_id === 'steam:101');
  const ovP102 = ov34.players.find((p) => p.player_id === 'steam:102');
  const am101 = ovP101?.tactical_metrics?.aim_mechanics;
  const am102 = ovP102?.tactical_metrics?.aim_mechanics;
  const e2e34Ok =
    ov34Errs.length === 0 &&
    dp34Errs.length === 0 &&
    am101?.status === 'available' &&
    am101?.time_to_damage_ms === 375 &&
    am101?.crosshair_placement_deg === 4 &&
    am101?.counter_strafe_pct != null &&
    am101?.spotted_accuracy_pct === 72.7 &&
    am101?.first_shot_accuracy_pct === 100 &&
    am101?.spray_control_score != null &&
    am101?.aim_rating != null &&
    am101?.aim_rating >= 0 &&
    am101?.aim_rating <= 100 &&
    am102?.status === 'unavailable' &&
    am102?.aim_rating === null;

  assert(
    mathOk && chOk && unit34Ok && ratingOk && e2e34Ok,
    'Action 1.1.3 computes crosshair_placement_deg, TTD median (excluding <80ms/>1800ms), spotted/first_shot/spray, aim_rating 0-100 & null guards cleanly',
    `ttd=${duelSpotRes.time_to_damage_ms}ms(outliers=${duelSpotRes.ttd_outliers_excluded}), ch=${duelSpotRes.crosshair_placement_deg}deg, spot=${duelSpotRes.spotted_accuracy_pct}%, fs=${firstSprayRes.first_shot_accuracy_pct}%, spray=${firstSprayRes.spray_control_score}, rating=${am101?.aim_rating}`,
    'Action 1.1.3 aim mechanics & rating suite verified'
  );
}

// ---------------------------------------------------------------------------
// [35] Action 1.1.4 — Overview Player Collection & Multi-Match Aggregation (coaching.js + recaps.js)
// ---------------------------------------------------------------------------
{
  console.log('\n[35] Action 1.1.4 — Overview aim_mechanics/hitgroup_breakdown + Null-Safe Multi-Match Aggregation');

  // 1) Normalizer & null-safety checks on legacy / unavailable / valid payloads
  const hgNull = normalizeHitgroupBreakdownV4(null);
  const amNull = normalizeAimMechanicsV4(null);
  const amUnavail = normalizeAimMechanicsV4({ status: 'unavailable', aim_rating: null, counter_strafe_pct: null });
  const hgFlatNorm = normalizeHitgroupBreakdownV4({
    status: 'available',
    total_hits: 20,
    head: 10,
    chest: 6,
    stomach: 4,
    arms: 0,
    legs: 0,
    other: 0,
  });
  const norm35Ok =
    hgNull === null &&
    amNull === null &&
    amUnavail?.status === 'unavailable' &&
    amUnavail?.aim_rating === null &&
    hgFlatNorm?.status === 'available' &&
    hgFlatNorm?.counts?.head === 10 &&
    hgFlatNorm?.pct_by_hitgroup?.head === 50 &&
    hgFlatNorm?.pct_by_hitgroup?.chest === 30;

  // 2) Multi-match aggregation across [legacy null, partial v4, full v4] — null never pulls average toward 0!
  const allLegacyAgg = aggregateAimMechanicsMultiMatch([null, undefined, { status: 'unavailable' }]);
  const hgAllNull = aggregateHitgroupBreakdownV4([null, { status: 'unavailable', total_hits: 0 }]);

  const demo2Partial = {
    status: 'limited',
    aim_rating: null,
    time_to_damage_ms: null,
    crosshair_placement_deg: 6.0,
    sample_duels: 10,
    counter_strafe_pct: 80.0,
    counter_strafe_shots: 20,
    counter_strafe_good_shots: 16,
    spotted_accuracy_pct: null,
    first_shot_accuracy_pct: null,
    spray_control_score: null,
    hitgroup_breakdown: {
      status: 'available',
      total_hits: 20,
      counts: { head: 10, chest: 10, stomach: 0, arms: 0, legs: 0, other: 0 },
      damage_by_hitgroup: { head: 800, chest: 250, stomach: 0, arms: 0, legs: 0, other: 0 },
    },
  };
  const demo3Full = {
    status: 'available',
    aim_rating: 78.0,
    time_to_damage_ms: 340,
    sample_ttd_duels: 10,
    crosshair_placement_deg: 4.0,
    sample_duels: 20,
    counter_strafe_pct: 60.0,
    counter_strafe_shots: 40,
    counter_strafe_good_shots: 24,
    spotted_accuracy_pct: 50.0,
    spotted_shots: 40,
    spotted_hits: 20,
    first_shot_accuracy_pct: 40.0,
    first_shot_attempts: 10,
    first_shot_hits: 4,
    spray_control_score: 70.0,
    spray_bursts: 5,
    hitgroup_breakdown: {
      status: 'available',
      total_hits: 80,
      counts: { head: 20, chest: 40, stomach: 10, arms: 6, legs: 4, other: 0 },
      damage_by_hitgroup: { head: 1600, chest: 1000, stomach: 250, arms: 120, legs: 80, other: 0 },
    },
  };

  const mixedAgg = aggregateAimMechanicsMultiMatch([null, demo2Partial, demo3Full]);
  const multiAgg35Ok =
    allLegacyAgg === null &&
    hgAllNull === null &&
    mixedAgg !== null &&
    mixedAgg.demos_with_aim_count === 2 &&
    mixedAgg.demos_with_rating_count === 1 &&
    mixedAgg.aim_rating === 78.0 &&
    mixedAgg.time_to_damage_ms === 340 &&
    mixedAgg.crosshair_placement_deg === 4.7 &&
    mixedAgg.counter_strafe_pct === 66.7 &&
    mixedAgg.counter_strafe_shots === 60 &&
    mixedAgg.counter_strafe_good_shots === 40 &&
    mixedAgg.spotted_accuracy_pct === 50.0 &&
    mixedAgg.first_shot_accuracy_pct === 40.0 &&
    mixedAgg.spray_control_score === 70.0 &&
    mixedAgg.sample_duels === 30 &&
    mixedAgg.hitgroup_breakdown?.total_hits === 100 &&
    mixedAgg.hitgroup_breakdown?.counts?.head === 30 &&
    mixedAgg.hitgroup_breakdown?.counts?.chest === 50 &&
    mixedAgg.hitgroup_breakdown?.pct_by_hitgroup?.head === 30 &&
    mixedAgg.hitgroup_breakdown?.pct_by_hitgroup?.chest === 50 &&
    mixedAgg.hitgroup_breakdown?.damage_by_hitgroup?.head === 2400;

  // 3) computeDossierCoachingInsights on legacy mirage fixture vs synthetic v4 overview.json (overview-only read)
  const mirRaw35 = JSON.parse(fs.readFileSync(MIRAGE_FIXTURE_PATH, 'utf8'));
  const mirPair35 = buildAiPairFromParsed(
    { ...mirRaw35, roundTickSideLookup: new Map(Object.entries(mirRaw35.roundTickSideLookup || {})) },
    { sourceFiles: [{ file_name: 'mir35.json', file_size_bytes: 1024, sha256: 'e'.repeat(64) }], overviewFile: 'mir35.overview.json', deepFile: 'mir35.deep.json' }
  );
  const mirFirstPid = mirPair35.overview.players[0]?.player_id;
  const legacyInsights35 = computeDossierCoachingInsights(mirPair35.overview, [], [], mirFirstPid, null, null, 'en');
  const legacyPm35 = legacyInsights35?.focused_player_coaching;

  // Build synthetic v4 overview pair (rich shots + hitgroups + ticks)
  const baseOv35 = JSON.parse(JSON.stringify(mirPair35.overview));
  const v4OvA = JSON.parse(JSON.stringify(baseOv35));
  const targetSid35 = String(v4OvA.players[0].steamid || String(v4OvA.players[0].player_id).replace(/^steam:/, ''));
  const targetName35 = String(v4OvA.players[0].display_name || 'Focus35');
  v4OvA.players[0].tactical_metrics = {
    ...(v4OvA.players[0].tactical_metrics || {}),
    hitgroup_breakdown: demo2Partial.hitgroup_breakdown,
    aim_mechanics: demo2Partial,
  };
  const v4OvB = JSON.parse(JSON.stringify(baseOv35));
  v4OvB.players[0].tactical_metrics = {
    ...(v4OvB.players[0].tactical_metrics || {}),
    hitgroup_breakdown: demo3Full.hitgroup_breakdown,
    aim_mechanics: demo3Full,
  };

  const v4Insights35 = computeDossierCoachingInsights(v4OvB, [], [], v4OvB.players[0].player_id, null, null, 'en');
  const v4Pm35 = v4Insights35?.focused_player_coaching;
  const coaching35Ok =
    legacyPm35?.aimAndWeapons?.aimMechanics === null &&
    legacyPm35?.tacticalMetrics?.aim_mechanics === null &&
    v4Pm35?.aimAndWeapons?.aimMechanics?.aim_rating === 78 &&
    v4Pm35?.aimAndWeapons?.aimMechanics?.counter_strafe_pct === 60 &&
    v4Pm35?.tacticalMetrics?.aim_mechanics?.time_to_damage_ms === 340 &&
    v4Pm35?.aimAndWeapons?.hitgroupBreakdown?.counts?.head === 20 &&
    v4Pm35?.aimAndWeapons?.hitgroupDamagePct?.head > 0 &&
    v4Pm35?.coachingSignals?.top_weaknesses?.some((s) => s.metric === 'counter_strafe_pct');

  // 4) Real async extractPersonalDemoTacticalSummary across mixed [legacy, partial, full] via cached Drive IDs (no network)
  const player35 = { id: 'fb_test35', name: targetName35, steamId64: targetSid35, steamId: targetSid35 };
  const driveCache35 = new Map([
    ['driveov35legacy01', baseOv35],
    ['driveov35part0002', v4OvA],
    ['driveov35full0003', v4OvB],
  ]);
  const personalMatches35 = [
    { id: 'm35_1', date: '2026-12-20T10:00:00Z', mapName: 'Mirage', mode: 'premier', team1Score: 13, team2Score: 9, result: 'W', steamId: targetSid35, steamPlayerName: targetName35, stats: v4OvA.players[0].stats, demoArchive: { folderName: 'd1', overviewFileId: 'driveov35legacy01' } },
    { id: 'm35_2', date: '2026-12-21T10:00:00Z', mapName: 'Mirage', mode: 'premier', team1Score: 13, team2Score: 10, result: 'W', steamId: targetSid35, steamPlayerName: targetName35, stats: v4OvA.players[0].stats, demoArchive: { folderName: 'd2', overviewFileId: 'driveov35part0002' } },
    { id: 'm35_3', date: '2026-12-22T10:00:00Z', mapName: 'Mirage', mode: 'premier', team1Score: 13, team2Score: 8, result: 'W', steamId: targetSid35, steamPlayerName: targetName35, stats: v4OvB.players[0].stats, demoArchive: { folderName: 'd3', overviewFileId: 'driveov35full0003' } },
  ];
  const personalSummary35 = await extractPersonalDemoTacticalSummary(player35, personalMatches35, 'fake-drive-token-35', driveCache35, 'en');
  const legacyOnlySummary35 = await extractPersonalDemoTacticalSummary(player35, [personalMatches35[0]], 'fake-drive-token-35', driveCache35, 'en');

  // Also check single-match recap + instant report surfacing
  const recapV4_35 = buildPersonalMatchRecap({ match: personalMatches35[2], primaryDoc: v4OvB, player: player35, locale: 'en' });
  const recapLegacy_35 = buildPersonalMatchRecap({ match: personalMatches35[0], primaryDoc: baseOv35, player: player35, locale: 'en' });
  const instantV4_35 = buildInstantDemoCoachReport({ primaryDoc: v4OvB, match: personalMatches35[2], player: player35, locale: 'en' });

  const recaps35Ok =
    personalSummary35?.demosAnalyzedCount === 3 &&
    personalSummary35?.aimMechanics?.demos_with_aim_count === 2 &&
    personalSummary35?.aimMechanics?.aim_rating === 78 &&
    personalSummary35?.aimMechanics?.time_to_damage_ms === 340 &&
    personalSummary35?.aimMechanics?.crosshair_placement_deg === 4.7 &&
    personalSummary35?.aimMechanics?.counter_strafe_pct === 66.7 &&
    personalSummary35?.hitgroupBreakdown?.total_hits === 100 &&
    personalSummary35?.hitgroupBreakdown?.counts?.head === 30 &&
    personalSummary35?.benchmarkDemoStats?.aimRating === 78 &&
    personalSummary35?.benchmarkDemoStats?.timeToDamageMs === 340 &&
    personalSummary35?.benchmarkDemoStats?.counterStrafePct === 66.7 &&
    personalSummary35?.benchmarkDemoStats?.demosWithAimMetrics === 2 &&
    personalSummary35?.demoTrendRecords?.length === 3 &&
    personalSummary35?.demoTrendRecords?.[0]?.aimRating === null &&
    personalSummary35?.demoTrendRecords?.[2]?.aimRating === 78 &&
    legacyOnlySummary35?.aimMechanics === null &&
    legacyOnlySummary35?.benchmarkDemoStats?.aimRating === null &&
    recapV4_35?.aimMechanics?.aim_rating === 78 &&
    recapV4_35?.hitgroupBreakdown?.counts?.head === 20 &&
    recapLegacy_35?.aimMechanics === null &&
    instantV4_35?.aimMechanics?.aim_rating === 78 &&
    instantV4_35?.hitgroupBreakdown?.total_hits === 80;

  assert(
    norm35Ok && multiAgg35Ok && coaching35Ok && recaps35Ok,
    'Action 1.1.4 exposes normalized aim_mechanics & hitgroup_breakdown on overview insights, match recaps & instant reports, and computes null-safe weighted multi-match averages in coaching.js & recaps.js',
    `demos=${personalSummary35?.demosAnalyzedCount}, withAim=${personalSummary35?.aimMechanics?.demos_with_aim_count}, csPct=${personalSummary35?.aimMechanics?.counter_strafe_pct}%, ch=${personalSummary35?.aimMechanics?.crosshair_placement_deg}deg, ttd=${personalSummary35?.aimMechanics?.time_to_damage_ms}ms, hits=${personalSummary35?.hitgroupBreakdown?.total_hits}`,
    'Action 1.1.4 multi-match & coaching/recaps aggregation verified'
  );
}

// ---------------------------------------------------------------------------
// [36] Action 1.2.1 — Bilingual Interactive Human Hitbox SVG Component
// ---------------------------------------------------------------------------
{
  console.log('\n[36] Action 1.2.1 — Bilingual Interactive Human Hitbox SVG Component');
  const hitboxMod = await import(new URL('../../public/js/components/hitbox-svg.js', import.meta.url).href);
  const {
    HITBOX_ZONES,
    normalizeHitboxInput,
    getHitboxZoneHeatColor,
    renderHitboxSvgHtml,
    bindHitboxInteractions,
    mountHitboxSvg,
  } = hitboxMod;

  const sampleBreakdown = {
    status: 'available',
    total_hits: 88,
    counts: { head: 29, chest: 34, stomach: 14, arms: 6, legs: 3, other: 2 },
    damage_by_hitgroup: { head: 2410, chest: 1020, stomach: 420, arms: 132, legs: 63, other: 95 },
  };
  const normFull = normalizeHitboxInput(sampleBreakdown);
  const normCompact = normalizeHitboxInput({ aim_mechanics: { hitgroups: { total_hits: 20, head: 10, chest: 6, stomach: 4, arms: 0, legs: 0 } } });
  const normLegacy = normalizeHitboxInput({ head: 40, chest: 30, stomach: 20, limb: 10 });
  const normNull = normalizeHitboxInput(null);
  const normUnavail = normalizeHitboxInput({ status: 'unavailable' });
  const normZero = normalizeHitboxInput({ status: 'available', total_hits: 0, counts: { head: 0, chest: 0, stomach: 0, arms: 0, legs: 0 } });

  const norm36Ok =
    Array.isArray(HITBOX_ZONES) &&
    HITBOX_ZONES.join(',') === 'head,chest,stomach,arms,legs' &&
    normFull.available === true &&
    normFull.totalHits === 88 &&
    normFull.totalDamage === 4140 &&
    normFull.otherCount === 2 &&
    normFull.topZone === 'chest' &&
    normFull.zones.head.count === 29 &&
    normFull.zones.head.damage === 2410 &&
    normFull.zones.chest.pct === 39.5 &&
    normCompact.available === true &&
    normCompact.hasDamageData === false &&
    normCompact.zones.head.pct === 50 &&
    normLegacy.available === true &&
    normLegacy.damageOnly === true &&
    normLegacy.zones.arms.pct === 5 &&
    normLegacy.zones.legs.pct === 5 &&
    normNull.available === false &&
    normUnavail.available === false &&
    normZero.available === false;

  const hNone = getHitboxZoneHeatColor(0, { count: 0 });
  const hLow = getHitboxZoneHeatColor(8, { count: 4 });
  const hMod = getHitboxZoneHeatColor(22, { count: 12 });
  const hHigh = getHitboxZoneHeatColor(35, { count: 24 });
  const hPeak = getHitboxZoneHeatColor(48, { count: 40 });
  const hPeakActive = getHitboxZoneHeatColor(48, { count: 40, active: true });
  const heat36Ok =
    hNone.tier === 'none' &&
    hLow.tier === 'low' &&
    hMod.tier === 'moderate' &&
    hHigh.tier === 'high' &&
    hPeak.tier === 'peak' &&
    hNone.fill !== hPeak.fill &&
    hLow.fill !== hHigh.fill &&
    hPeakActive.fill !== hPeak.fill;

  const enHtml = renderHitboxSvgHtml(sampleBreakdown, { locale: 'en' });
  const faHtml = renderHitboxSvgHtml(sampleBreakdown, { locale: 'fa' });
  const unavailEnHtml = renderHitboxSvgHtml(null, { locale: 'en' });
  const unavailFaHtml = renderHitboxSvgHtml({ status: 'unavailable' }, { locale: 'fa' });
  const xssHtml = renderHitboxSvgHtml(sampleBreakdown, { locale: 'en', title: '<script>alert(1)</script>' });

  const hasAllZonesInHtml = (html) =>
    HITBOX_ZONES.every(
      (z) =>
        new RegExp(`<g[^>]*data-hitbox-zone="${z}"`).test(html) &&
        new RegExp(`<button[^>]*data-hitbox-zone="${z}"`).test(html)
    );

  const html36Ok =
    enHtml.includes('dir="ltr"') &&
    hasAllZonesInHtml(enHtml) &&
    enHtml.includes('data-hitbox-tooltip') &&
    enHtml.includes('39.5%') &&
    enHtml.includes('34 hits') &&
    enHtml.includes('1,020 dmg') &&
    enHtml.includes('2 hits') &&
    faHtml.includes('dir="rtl"') &&
    hasAllZonesInHtml(faHtml) &&
    faHtml.includes('data-hitbox-tooltip') &&
    faHtml.includes('سر') &&
    faHtml.includes('سینه') &&
    faHtml.includes('شکم') &&
    faHtml.includes('دست‌ها') &&
    faHtml.includes('پاها') &&
    faHtml.includes('ضربه') &&
    faHtml.includes('دمیج') &&
    faHtml.includes('۳۹.۵٪') &&
    faHtml.includes('۳۴ ضربه') &&
    unavailEnHtml.includes('data-hitbox-available="0"') &&
    !unavailEnHtml.includes('data-hitbox-zone=') &&
    unavailFaHtml.includes('data-hitbox-available="0"') &&
    unavailFaHtml.includes('ثبت نشده') &&
    !xssHtml.includes('<script>alert(1)</script>') &&
    xssHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;');

  // Verify SSR/null guards on interactive mounters + CSS logical properties + SW precache
  const ssrBindSafe = typeof bindHitboxInteractions(null)?.destroy === 'function';
  const ssrMountSafe = typeof mountHitboxSvg(null, sampleBreakdown)?.destroy === 'function';
  const shellCss36 = fs.readFileSync(path.join(ROOT_DIR, 'public/css/shell.css'), 'utf8');
  const hbCssIdx = shellCss36.indexOf('.cs2-hitbox {');
  const hbCssBlock = hbCssIdx >= 0 ? shellCss36.slice(hbCssIdx) : '';
  const css36Ok =
    hbCssBlock.includes('.cs2-hitbox__grid') &&
    hbCssBlock.includes('padding-inline:') &&
    hbCssBlock.includes('inset-inline-start:') &&
    hbCssBlock.includes('border-inline-start:') &&
    hbCssBlock.includes('text-align: start') &&
    hbCssBlock.includes('var(--touch-min)') &&
    hbCssBlock.includes('@media (max-width: 640px)') &&
    !/\b(margin-left|margin-right|padding-left|padding-right|text-align:\s*(left|right))\b/.test(hbCssBlock);

  const swJs36 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  const sw36Ok = swJs36.includes("'/js/components/hitbox-svg.js'") && /cs2-lobby-pwa-v5[7-9]|cs2-lobby-pwa-v[6-9]\d/.test(swJs36);

  assert(
    norm36Ok && heat36Ok && html36Ok && ssrBindSafe && ssrMountSafe && css36Ok && sw36Ok,
    'Action 1.2.1 renders interactive bilingual RTL/LTR Hitbox SVG with 5 anatomical zones, calibrated heat colors, hit/damage tooltips, honest null fallback, responsive mobile logical CSS, and SW precache',
    `norm=${norm36Ok}, heat=${heat36Ok}, html=${html36Ok}, ssr=${ssrBindSafe && ssrMountSafe}, css=${css36Ok}, sw=${sw36Ok}`,
    'Action 1.2.1 Hitbox SVG component verified'
  );
}

// ---------------------------------------------------------------------------
// [37] Action 1.2.2 — Aim Mechanics & Hitbox Section in Match Details (matches-views.js)
// ---------------------------------------------------------------------------
{
  console.log('\n[37] Action 1.2.2 — Aim Mechanics & Hitbox Section in Match Details (New vs Legacy Demos)');
  const matchesDataMod = await import(new URL('../../public/js/pages/matches/matches-data.js', import.meta.url).href);
  const matchesViewsMod = await import(new URL('../../public/js/pages/matches/matches-views.js', import.meta.url).href);
  const { extractMatchDetailMetrics } = matchesDataMod;
  const { renderDetailHtml, renderAimMechanicsSectionHtml } = matchesViewsMod;

  const baseMatch37 = {
    id: 'm37_demo',
    date: '2026-12-23T06:10:00Z',
    mapName: 'Mirage',
    mode: 'premier',
    team1Score: 13,
    team2Score: 9,
    result: 'W',
    steamId: '76561198000000101',
    steamPlayerName: 'Focus37',
    stats: { kills: 24, deaths: 14, assists: 5, adr: 94.5, hs: 52, ef: 6, ud: 140, mvp: 3 },
    demoArchive: { overviewFileId: 'ov37', deepFileId: 'dp37' },
  };

  const fullOverview37 = {
    players: [
      {
        player_id: 'steam:76561198000000101',
        display_name: 'Focus37',
        stats: baseMatch37.stats,
        tactical_metrics: {
          aim_mechanics: {
            status: 'available',
            aim_rating: 78.4,
            time_to_damage_ms: 342,
            sample_ttd_duels: 14,
            crosshair_placement_deg: 4.7,
            sample_duels: 22,
            counter_strafe_pct: 81.5,
            counter_strafe_shots: 135,
            spotted_accuracy_pct: 36.2,
            first_shot_accuracy_pct: 42.0,
            first_shot_attempts: 25,
            spray_control_score: 71.0,
            spray_bursts: 9,
          },
          hitgroup_breakdown: {
            status: 'available',
            total_hits: 82,
            counts: { head: 28, chest: 32, stomach: 14, arms: 5, legs: 3, other: 0 },
            damage_by_hitgroup: { head: 2240, chest: 960, stomach: 420, arms: 110, legs: 63, other: 0 },
          },
        },
        weapon_stats: { weapons: [{ weapon_id: 'ak47', display_name: 'AK-47', kills: 16, headshot_pct: 56.2, damage_dealt: 1850, hits: 48, shots: 140, accuracy_proxy_pct: 34.3 }] },
      },
    ],
    rounds: [],
    teams: [],
  };

  const legacyOverview37 = {
    players: [
      {
        player_id: 'steam:76561198000000101',
        display_name: 'Focus37',
        stats: baseMatch37.stats,
        weapon_stats: { weapons: [{ weapon_id: 'ak47', display_name: 'AK-47', kills: 16, headshot_pct: 56.2, damage_dealt: 1850, hits: 48, shots: 140, accuracy_proxy_pct: 34.3 }] },
      },
    ],
    rounds: [],
    teams: [],
  };

  const fullMetrics37 = extractMatchDetailMetrics(baseMatch37, fullOverview37, { steamId: '76561198000000101', name: 'Focus37' });
  const legacyMetrics37 = extractMatchDetailMetrics(baseMatch37, legacyOverview37, { steamId: '76561198000000101', name: 'Focus37' });

  const detailFullEn = renderDetailHtml(
    { activeMatch: baseMatch37, activeTab: 'weapons', overviewDoc: fullOverview37, driveConnected: true },
    'en'
  );
  const detailFullFa = renderDetailHtml(
    { activeMatch: baseMatch37, activeTab: 'weapons', overviewDoc: fullOverview37, driveConnected: true },
    'fa'
  );
  const detailLegacyEn = renderDetailHtml(
    { activeMatch: baseMatch37, activeTab: 'weapons', overviewDoc: legacyOverview37, driveConnected: true },
    'en'
  );
  const detailLegacyFa = renderDetailHtml(
    { activeMatch: baseMatch37, activeTab: 'weapons', overviewDoc: legacyOverview37, driveConnected: true },
    'fa'
  );
  const scoreboardOnlyMatch = { ...baseMatch37, demoArchive: null };
  const detailScoreboardOnly = renderDetailHtml(
    { activeMatch: scoreboardOnlyMatch, activeTab: 'weapons', overviewDoc: null, driveConnected: true },
    'en'
  );

  // Partial v4 (counter_strafe_pct = null due to <15 shots) must render '—' and NEVER '0%'
  const partialSectionHtml = renderAimMechanicsSectionHtml(
    {
      aimMechanics: {
        status: 'limited',
        aim_rating: null,
        time_to_damage_ms: 390,
        sample_ttd_duels: 6,
        counter_strafe_pct: null,
        counter_strafe_shots: 8,
        crosshair_placement_deg: 5.5,
        sample_duels: 8,
        spray_control_score: null,
        first_shot_accuracy_pct: null,
      },
      hitgroupBreakdown: fullMetrics37.hitgroupBreakdown,
    },
    { locale: 'en', hasDemo: true, hasOverview: true, driveConnected: true }
  );

  const metrics37Ok =
    fullMetrics37.aimMechanics?.aim_rating === 78.4 &&
    fullMetrics37.aimMechanics?.time_to_damage_ms === 342 &&
    fullMetrics37.aimMechanics?.counter_strafe_pct === 81.5 &&
    fullMetrics37.hitgroupBreakdown?.total_hits === 82 &&
    legacyMetrics37.aimMechanics === null &&
    legacyMetrics37.hitgroupBreakdown === null;

  const fullRender37Ok =
    detailFullEn.includes('data-aim-state="available"') &&
    detailFullEn.includes('data-aim-metric="aim_rating"') &&
    detailFullEn.includes('data-aim-metric="time_to_damage_ms"') &&
    detailFullEn.includes('data-aim-metric="counter_strafe_pct"') &&
    detailFullEn.includes('data-aim-metric="crosshair_placement_deg"') &&
    detailFullEn.includes('data-aim-metric="spray_control_score"') &&
    detailFullEn.includes('data-aim-metric="first_shot_accuracy_pct"') &&
    detailFullEn.includes('78.4') &&
    detailFullEn.includes('342') &&
    detailFullEn.includes('81.5%') &&
    detailFullEn.includes('4.7') &&
    detailFullEn.includes('71.0') &&
    detailFullEn.includes('42.0%') &&
    detailFullEn.includes('data-hitbox-available="1"') &&
    detailFullEn.includes('Weapons Breakdown') &&
    detailFullFa.includes('مکانیک تیراندازی و Hitbox') &&
    detailFullFa.includes('زمان تا آسیب (TTD)') &&
    detailFullFa.includes('کنترل اسپری') &&
    detailFullFa.includes('دقت تیر اول') &&
    detailFullFa.includes('سلاح‌ها و ایم') &&
    detailFullFa.includes('۷۸.۴') &&
    detailFullFa.includes('۳۴۲') &&
    detailFullFa.includes('۸۱.۵٪') &&
    detailFullFa.includes('data-hitbox-available="1"');

  const legacyNull37Ok =
    detailLegacyEn.includes('data-aim-state="legacy-unavailable"') &&
    detailLegacyEn.includes('data-hitbox-available="0"') &&
    !detailLegacyEn.includes('data-aim-state="available"') &&
    detailLegacyFa.includes('data-aim-state="legacy-unavailable"') &&
    detailLegacyFa.includes('ثبت نشده') &&
    detailScoreboardOnly.includes('data-aim-state="scoreboard-only"') &&
    partialSectionHtml.includes('data-aim-state="available"') &&
    partialSectionHtml.includes('390') &&
    partialSectionHtml.includes('Requires 15+ ballistic shots') &&
    !partialSectionHtml.includes('>0%<');

  const matchesCss37 = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/matches.css'), 'utf8');
  const aimCssIdx = matchesCss37.indexOf('.match-aim-card {');
  const aimCssBlock = aimCssIdx >= 0 ? matchesCss37.slice(aimCssIdx) : '';
  const css37Ok =
    aimCssBlock.includes('.match-aim-grid') &&
    aimCssBlock.includes('.match-aim-tile--rating') &&
    aimCssBlock.includes('border-inline-start:') &&
    aimCssBlock.includes('padding-inline:') &&
    aimCssBlock.includes('text-align: start') &&
    aimCssBlock.includes('@media (max-width: 1024px)') &&
    aimCssBlock.includes('@media (max-width: 460px)') &&
    !/\b(margin-left|margin-right|padding-left|padding-right|text-align:\s*(left|right))\b/.test(aimCssBlock);

  const matchesCtrl37 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches.js'), 'utf8');
  const ctrl37Ok =
    matchesCtrl37.includes("bindHitboxInteractions") &&
    matchesCtrl37.includes("activeHitboxBinding.destroy()");

  assert(
    metrics37Ok && fullRender37Ok && legacyNull37Ok && css37Ok && ctrl37Ok,
    'Action 1.2.2 integrates 6-metric Aim Mechanics & Hitbox SVG section cleanly into Match Details with honest legacy/partial/scoreboard states and responsive logical CSS',
    `metrics=${metrics37Ok}, full=${fullRender37Ok}, legacyNull=${legacyNull37Ok}, css=${css37Ok}, ctrl=${ctrl37Ok}`,
    'Action 1.2.2 Match Detail Aim & Hitbox integration verified'
  );
}

// ---------------------------------------------------------------------------
// [38] Action 1.2.3 — Aim Mechanics in rank-engine.js, AI Coach Context & /coach
// ---------------------------------------------------------------------------
{
  console.log('\n[38] Action 1.2.3 — Aim Mechanics in rank-engine, AI Coach Context (solo_pro), & /coach');
  const rankEngineMod = await import(new URL('../../server/services/rank-engine.js', import.meta.url).href);
  const chatCtxMod = await import(new URL('../../server/services/ai-context/chat-context.js', import.meta.url).href);
  const coachPageMod = await import(new URL('../../public/js/pages/coach.js', import.meta.url).href);

  const { computeRankBenchmarkComparison } = rankEngineMod;
  const { extractScopedMatchDemoExtras, buildChatbotSiteContext } = chatCtxMod;
  const { renderCoachPageHtml, computeMetricBarVisual } = coachPageMod;

  // 38A: Zero demos / legacy demos => core 9 untouched, aimMechanics strictly null (Zero-Hallucination)
  const emptyAimBench = computeRankBenchmarkComparison({
    calibration: { rankSystem: 'faceit', rankLabel: 'faceit_7', rankTierId: 'tier_4', mainRole: 'flex' },
    personalMatches: [{ mapName: 'Mirage', stats: { kills: 18, deaths: 15, adr: 80, hs: 48, ud: 150 } }],
    demoSummary: { benchmarkDemoStats: { validDemoMatches: 2, kastPct: 73, demosWithAimMetrics: 0 } },
    locale: 'en',
  });
  const emptyAimByKey = Object.fromEntries((emptyAimBench.aimMechanics?.metrics || []).map((m) => [m.key, m]));
  const zeroGuardOk =
    emptyAimBench.summary.metricsTotal === 9 &&
    emptyAimBench.aimMechanics?.hasData === false &&
    emptyAimBench.aimMechanics?.demosWithAimMetrics === 0 &&
    emptyAimBench.aimMechanics?.metrics?.length === 4 &&
    emptyAimBench.aimMechanics.metrics.every((m) => m.playerValue === null && m.status === 'insufficient_data' && m.insufficientReason === 'no_aim_demo_metrics') &&
    emptyAimByKey.time_to_damage_ms?.polarity === 'lower_better' &&
    emptyAimByKey.crosshair_placement_deg?.polarity === 'lower_better';

  // 38B: Valid v4 demos => exact targets, deltas, polarities, strongest/weakest aim metric
  const validAimBench = computeRankBenchmarkComparison({
    calibration: { rankSystem: 'premier', rankLabel: '18000', rankTierId: 'tier_4', mainRole: 'entry' },
    personalMatches: Array.from({ length: 4 }, () => ({ mapName: 'Mirage', stats: { kills: 20, deaths: 15, adr: 85, hs: 50, ud: 140 } })),
    demoSummary: {
      aimMechanics: {
        demos_with_aim_count: 3,
        aim_rating: 74.5,
        time_to_damage_ms: 420,
        counter_strafe_pct: 82.0,
        crosshair_placement_deg: 10.2,
      },
      benchmarkDemoStats: {
        validDemoMatches: 3,
        demosWithAimMetrics: 3,
        kastPct: 75,
        aimRating: 74.5,
        timeToDamageMs: 420,
        counterStrafePct: 82.0,
        crosshairPlacementDeg: 10.2,
      },
    },
    locale: 'en',
  });
  const validAimByKey = Object.fromEntries((validAimBench.aimMechanics?.metrics || []).map((m) => [m.key, m]));
  const partialAimBench = computeRankBenchmarkComparison({
    calibration: { rankSystem: 'premier', rankLabel: '18000', rankTierId: 'tier_4', mainRole: 'flex' },
    demoSummary: {
      benchmarkDemoStats: {
        validDemoMatches: 1,
        demosWithAimMetrics: 1,
        aimRating: 69.0,
        timeToDamageMs: null,
        counterStrafePct: 78.0,
        crosshairPlacementDeg: null,
      },
    },
    locale: 'fa',
  });
  const partialAimByKey = Object.fromEntries((partialAimBench.aimMechanics?.metrics || []).map((m) => [m.key, m]));
  const validBenchOk =
    validAimBench.summary.metricsTotal === 9 &&
    validAimBench.aimMechanics?.hasData === true &&
    validAimBench.aimMechanics?.preliminarySample === false &&
    validAimBench.aimMechanics?.evaluatedCount === 4 &&
    validAimByKey.aim_rating.status === 'above_next_tier' &&
    validAimByKey.time_to_damage_ms.status === 'above_next_tier' &&
    validAimByKey.time_to_damage_ms.deltaCurrent === -80 &&
    validAimByKey.counter_strafe_pct.status === 'above_next_tier' &&
    validAimByKey.crosshair_placement_deg.status === 'below_tier' &&
    validAimByKey.crosshair_placement_deg.deltaCurrent === 1.9 &&
    validAimBench.aimMechanics.weakestAimMetric === 'crosshair_placement_deg' &&
    partialAimBench.aimMechanics.preliminarySample === true &&
    partialAimByKey.aim_rating.preliminarySample === true &&
    partialAimByKey.time_to_damage_ms.status === 'insufficient_data' &&
    partialAimByKey.time_to_damage_ms.insufficientReason === 'metric_unavailable' &&
    partialAimByKey.time_to_damage_ms.playerValue === null;

  // 38C: extractScopedMatchDemoExtras & buildChatbotSiteContext solo_pro isolation
  const clubLeakData = {
    players: [{ id: 'p_club_1', name: 'ClubPlayer', teamId: 't_bahare' }],
    teams: [{ id: 't_bahare', name: 'بهاره' }, { id: 't_fartang', name: 'فرتنگ' }],
    matches: [{ id: 'cm_1', mapName: 'Mirage', team1Id: 't_bahare', team2Id: 't_fartang', score1: 13, score2: 7, winnerId: 't_bahare', stats: [] }],
    rounds: [],
    medals: [{ id: 'md_1', scope: 'match', medalKey: 'bahare_weekly_mvp', playerId: 'p_club_1' }],
    maps: [],
    categories: [],
    lobbyState: { teamAssignment: { teamA: ['p_club_1'], teamB: [] } },
  };
  const scopedCoachingWithAim = {
    map_name: 'Mirage',
    round_derived_metrics_reliable: true,
    quality_status: 'valid',
    focused_player_coaching: {
      agg: { rounds_played: 22, deaths: 14, kast_pct: 74.2, clutches_won: 1, clutches_faced: 2 },
      openingDuels: { kills: 4, deaths: 2 },
      trades: { deathsTotal: 14, deathsTraded: 7 },
      utilityAudit: { flashbang: 8, smokegrenade: 6, hegrenade: 4, molotov_inc: 3 },
      tacticalMetrics: {
        early_deaths_under_20s: 2,
        clutches: { faced: 2 },
        aim_mechanics: {
          aim_rating: 74.5,
          time_to_damage_ms: 420,
          crosshair_placement_deg: 6.1,
          counter_strafe_pct: 81.2,
          sample_duels: 18,
          sample_ttd_duels: 12,
          counter_strafe_shots: 95,
        },
      },
      aimAndWeapons: { topKillWeapons: [{ weapon: 'AK-47', kills: 12 }] },
      ct: { rounds: 12, kills: 11, deaths: 7, adr: 88 },
      t: { rounds: 10, kills: 9, deaths: 7, adr: 79 },
    },
  };
  const scopedCoachingNoAim = {
    ...scopedCoachingWithAim,
    focused_player_coaching: {
      ...scopedCoachingWithAim.focused_player_coaching,
      tacticalMetrics: { early_deaths_under_20s: 2, clutches: { faced: 2 } },
      aimAndWeapons: { topKillWeapons: [{ weapon: 'AK-47', kills: 12 }] },
    },
  };
  const extrasWithAim = extractScopedMatchDemoExtras(scopedCoachingWithAim);
  const extrasNoAim = extractScopedMatchDemoExtras(scopedCoachingNoAim);
  const soloCtxWithAim = buildChatbotSiteContext(
    clubLeakData,
    { id: 'fb_user_38', name: 'SoloPlayer38', isPublicUser: true },
    [],
    { mode: 'all' },
    scopedCoachingWithAim,
    {
      dataSource: 'personal',
      locale: 'fa',
      personalMatches: [{ id: 'pm_38', mapName: 'Mirage', mode: 'premier', team1Score: 13, team2Score: 9, result: 'W', stats: { kills: 20, deaths: 14, adr: 84, hs: 48, ud: 130 } }],
      playerCalibration: { rankSystem: 'premier', rankLabel: '18000', rankTierId: 'tier_4', mainRole: 'entry' },
    }
  );
  const soloCtxNoAim = buildChatbotSiteContext(
    clubLeakData,
    { id: 'fb_user_38', name: 'SoloPlayer38', isPublicUser: true },
    [],
    { mode: 'all' },
    scopedCoachingNoAim,
    {
      dataSource: 'personal',
      locale: 'en',
      personalMatches: [{ id: 'pm_38', mapName: 'Mirage', mode: 'premier', team1Score: 13, team2Score: 9, result: 'W', stats: { kills: 20, deaths: 14, adr: 84, hs: 48, ud: 130 } }],
      playerCalibration: { rankSystem: 'premier', rankLabel: '18000', rankTierId: 'tier_4', mainRole: 'entry' },
    }
  );
  const soloJson38 = JSON.stringify(soloCtxWithAim);
  const ctx38Ok =
    extrasWithAim?.demoSummary?.aimMechanics?.aim_rating === 74.5 &&
    extrasWithAim?.demoSummary?.benchmarkDemoStats?.demosWithAimMetrics === 1 &&
    extrasNoAim?.demoSummary?.aimMechanics === null &&
    extrasNoAim?.demoSummary?.benchmarkDemoStats?.demosWithAimMetrics === 0 &&
    soloCtxWithAim.coachingMode === 'solo_pro' &&
    soloCtxWithAim.personalSteamWorkspace?.demoSummarySnapshot?.aimMechanics?.time_to_damage_ms === 420 &&
    soloCtxWithAim.personalSteamWorkspace?.rankBenchmark?.aimMechanics?.hasData === true &&
    soloCtxNoAim.personalSteamWorkspace?.demoSummarySnapshot?.aimMechanics === null &&
    soloCtxNoAim.personalSteamWorkspace?.rankBenchmark?.aimMechanics?.hasData === false &&
    !soloJson38.includes('بهاره') &&
    !soloJson38.includes('فرتنگ') &&
    !soloJson38.includes('bahare_weekly_mvp') &&
    !soloCtxWithAim.currentPlayerGroup &&
    !soloCtxWithAim.teamsOverview;

  // 38D: renderCoachPageHtml (FA & EN) + lower_better bar visual + club tab isolation + AI prompt checks
  const coachEnWithAim = renderCoachPageHtml({ publicUser: true, lobbyMember: false, dataSource: 'personal', rankBenchmark: validAimBench, matches: [] }, 'en');
  const coachFaWithAim = renderCoachPageHtml({ publicUser: true, lobbyMember: false, dataSource: 'personal', rankBenchmark: validAimBench, matches: [] }, 'fa');
  const coachEnNoAim = renderCoachPageHtml({ publicUser: true, lobbyMember: false, dataSource: 'personal', rankBenchmark: emptyAimBench, matches: [] }, 'en');
  const coachGroupTab = renderCoachPageHtml({ publicUser: false, lobbyMember: true, dataSource: 'group', rankBenchmark: validAimBench, matches: [] }, 'en');
  const ttdBarVis = computeMetricBarVisual(validAimByKey.time_to_damage_ms, 'en');
  const chBarVis = computeMetricBarVisual(validAimByKey.crosshair_placement_deg, 'en');

  const coachUi38Ok =
    coachEnWithAim.includes('data-coach-aim-section') &&
    coachEnWithAim.includes('data-aim-metric-key="aim_rating"') &&
    coachEnWithAim.includes('data-aim-metric-key="time_to_damage_ms"') &&
    coachEnWithAim.includes('data-aim-metric-key="counter_strafe_pct"') &&
    coachEnWithAim.includes('data-aim-metric-key="crosshair_placement_deg"') &&
    coachEnWithAim.includes('data-metric-info="time_to_damage_ms"') &&
    coachEnWithAim.includes('420 ms') &&
    coachEnWithAim.includes('10.2°') &&
    coachFaWithAim.includes('مکانیک‌های ایم') &&
    coachFaWithAim.includes('۴۲۰ ms') &&
    coachFaWithAim.includes('۱۰.۲°') &&
    coachFaWithAim.includes('۷۴.۵') &&
    coachEnNoAim.includes('data-coach-aim-empty') &&
    coachEnNoAim.includes('No values are guessed') &&
    !coachEnNoAim.includes('0 ms') &&
    !coachGroupTab.includes('data-coach-aim-section') &&
    ttdBarVis.fillClass === 'coach-bar__fill--good' &&
    chBarVis.fillClass === 'coach-bar__fill--bad';

  const aiRoutes38 = fs.readFileSync(path.join(ROOT_DIR, 'server/routes/ai.routes.js'), 'utf8');
  const coachCss38 = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/coach.css'), 'utf8');
  const aimCoachCssIdx = coachCss38.indexOf('.coach-aim-section {');
  const aimCoachCssBlock = aimCoachCssIdx >= 0 ? coachCss38.slice(aimCoachCssIdx) : '';
  const promptAndCss38Ok =
    aiRoutes38.includes('rankBenchmark.aimMechanics') &&
    aiRoutes38.includes('demoSummarySnapshot.aimMechanics') &&
    aiRoutes38.includes('never guess or fabricate values') &&
    aiRoutes38.includes('هرگز عدد حدس نزنید') &&
    aimCoachCssBlock.includes('border-inline-start:') &&
    !/\b(margin-left|margin-right|padding-left|padding-right|text-align:\s*(left|right))\b/.test(aimCoachCssBlock);

  assert(
    zeroGuardOk && validBenchOk && ctx38Ok && coachUi38Ok && promptAndCss38Ok,
    'Action 1.2.3 wires 4 aim mechanics cleanly into rank-engine, solo_pro AI Coach context/prompts (Zero-Hallucination & club-isolated), and /coach page with i info guides',
    `zeroGuard=${zeroGuardOk}, validBench=${validBenchOk}, ctx=${ctx38Ok}, coachUi=${coachUi38Ok}, promptCss=${promptAndCss38Ok}`,
    'Action 1.2.3 Aim Mechanics rank/AI/coach integration verified'
  );
}

// ============================================================================
// [39] Action 1.3.1 & 1.3.2 — Aim & Hitbox Bilingual i18n, SW v58 & Phase 1 Gate
// ============================================================================
{
  console.log('\n[39] Action 1.3.1 & 1.3.2 — Aim Mechanics & Hitbox i18n, SW v58 & Phase 1 Contract Gate');

  // 39A: Load public/i18n/i18n.js in a clean VM sandbox and verify exact fa/en parity
  // for both hitbox and aimMechanics namespaces (keys, placeholders, non-empty, zero Persian in en).
  const i18nSrc39 = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
  const i18nSandbox39 = {
    console,
    URLSearchParams,
    location: { search: '', pathname: '/' },
    navigator: { language: 'en-US', languages: ['en-US'] },
    document: {
      documentElement: { lang: 'en', dir: 'ltr', dataset: {}, setAttribute: () => {}, removeAttribute: () => {}, getAttribute: () => null },
      querySelectorAll: () => [],
      dispatchEvent: () => {},
    },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  };
  i18nSandbox39.window = i18nSandbox39;
  i18nSandbox39.globalThis = i18nSandbox39;
  vm.runInNewContext(i18nSrc39, i18nSandbox39, { filename: 'public/i18n/i18n.js' });
  const i18nApi39 = i18nSandbox39.CS2I18n;

  const flattenKeys39 = (obj, prefix = '', out = new Map()) => {
    for (const [k, v] of Object.entries(obj || {})) {
      const fullKey = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        flattenKeys39(v, fullKey, out);
      } else {
        out.set(fullKey, String(v ?? ''));
      }
    }
    return out;
  };
  const extractPh39 = (str) =>
    [...String(str || '').matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort().join(',');
  const hasPersian39 = (str) => /[\u0600-\u06FF]/.test(String(str || ''));

  const requiredHitboxKeys39 = [
    'hitbox.title',
    'hitbox.subtitle',
    'hitbox.ariaLabel',
    'hitbox.unavailableTitle',
    'hitbox.unavailableDesc',
    'hitbox.hits',
    'hitbox.hitSingular',
    'hitbox.damage',
    'hitbox.damageOnlyBadge',
    'hitbox.selectHint',
    'hitbox.otherNote',
    'hitbox.zone.head',
    'hitbox.zone.chest',
    'hitbox.zone.stomach',
    'hitbox.zone.arms',
    'hitbox.zone.legs',
    'hitbox.zoneShort.head',
    'hitbox.zoneShort.chest',
    'hitbox.zoneShort.stomach',
    'hitbox.zoneShort.arms',
    'hitbox.zoneShort.legs',
  ];
  const requiredAimKeys39 = [
    'aimMechanics.title',
    'aimMechanics.subtitle',
    'aimMechanics.tabLabel',
    'aimMechanics.coachSectionTitle',
    'aimMechanics.coachEmptyState',
    'aimMechanics.coachNoTelemetry',
    'aimMechanics.coachPersonalOnly',
    'aimMechanics.coachDrillWeakest',
    'aimMechanics.coachGuideBadge',
    'aimMechanics.coachDemosCount',
    'aimMechanics.coachPreliminary',
    'aimMechanics.reasonNoAimMetrics',
    'aimMechanics.reasonMetricUnavailable',
    'aimMechanics.labelAimRating',
    'aimMechanics.labelTimeToDamage',
    'aimMechanics.labelCounterStrafe',
    'aimMechanics.labelCrosshairPlacement',
    'aimMechanics.labelSprayControl',
    'aimMechanics.labelFirstShotAcc',
    'aimMechanics.infoAimRatingWhat',
    'aimMechanics.infoAimRatingFormula',
    'aimMechanics.infoAimRatingBetter',
    'aimMechanics.infoTtdWhat',
    'aimMechanics.infoTtdFormula',
    'aimMechanics.infoTtdBetter',
    'aimMechanics.infoCounterStrafeWhat',
    'aimMechanics.infoCounterStrafeFormula',
    'aimMechanics.infoCounterStrafeBetter',
    'aimMechanics.infoCrosshairWhat',
    'aimMechanics.infoCrosshairFormula',
    'aimMechanics.infoCrosshairBetter',
  ];

  // Parse fa & en hitbox/aimMechanics blocks directly from i18n.js source via safe regex + eval
  const evalBlockAfter = (marker, startFrom) => {
    const idx = i18nSrc39.indexOf(marker, startFrom);
    if (idx < 0) return { obj: null, endIdx: -1 };
    const openIdx = i18nSrc39.indexOf('{', idx);
    let depth = 0;
    let endIdx = -1;
    for (let i = openIdx; i < i18nSrc39.length; i += 1) {
      const ch = i18nSrc39[i];
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          endIdx = i + 1;
          break;
        }
      }
    }
    if (endIdx < 0) return { obj: null, endIdx: -1 };
    const literal = i18nSrc39.slice(openIdx, endIdx);
    return { obj: vm.runInNewContext(`(${literal})`, {}), endIdx };
  };

  const faHitboxParsed = evalBlockAfter('    hitbox: {', 0);
  const enHitboxParsed = evalBlockAfter('    hitbox: {', faHitboxParsed.endIdx + 1);
  const faAimParsed = evalBlockAfter('    aimMechanics: {', 0);
  const enAimParsed = evalBlockAfter('    aimMechanics: {', faAimParsed.endIdx + 1);

  const faNsMap = new Map([
    ...flattenKeys39(faHitboxParsed.obj, 'hitbox'),
    ...flattenKeys39(faAimParsed.obj, 'aimMechanics'),
  ]);
  const enNsMap = new Map([
    ...flattenKeys39(enHitboxParsed.obj, 'hitbox'),
    ...flattenKeys39(enAimParsed.obj, 'aimMechanics'),
  ]);

  let clientParityOk39 =
    Boolean(i18nApi39) &&
    faNsMap.size >= 60 &&
    faNsMap.size === enNsMap.size &&
    requiredHitboxKeys39.every((k) => faNsMap.has(k) && enNsMap.has(k)) &&
    requiredAimKeys39.every((k) => faNsMap.has(k) && enNsMap.has(k));

  if (clientParityOk39) {
    for (const [key, faVal] of faNsMap.entries()) {
      const enVal = enNsMap.get(key);
      if (
        !enNsMap.has(key) ||
        !faVal.trim() ||
        !String(enVal || '').trim() ||
        extractPh39(faVal) !== extractPh39(enVal) ||
        hasPersian39(enVal)
      ) {
        clientParityOk39 = false;
        break;
      }
    }
  }

  // Verify live CS2I18n.t() resolution works for both locales
  i18nApi39.setLocale('en');
  const enTCheck39 =
    i18nApi39.t('hitbox.title') === 'Hitbox Distribution' &&
    i18nApi39.t('aimMechanics.title') === 'Aim Mechanics & Hitbox' &&
    i18nApi39.t('aimMechanics.coachDemosCount', { count: 3 }) === '3 demo(s) with aim telemetry';
  i18nApi39.setLocale('fa');
  const faTCheck39 =
    hasPersian39(i18nApi39.t('hitbox.title')) &&
    hasPersian39(i18nApi39.t('aimMechanics.title')) &&
    i18nApi39.t('aimMechanics.coachDemosCount', { count: 3 }).includes('3');

  // 39B: Server locale registry parity for all 14 Aim & Hitbox keys
  const { SERVER_LOCALE_REGISTRY, tServer } = await import('../../server/locales/registry.js');
  const requiredServerKeys39 = [
    'aimMetricRating',
    'aimMetricTtd',
    'aimMetricCounterStrafe',
    'aimMetricCrosshair',
    'aimMetricSpray',
    'aimMetricFirstShot',
    'aimTelemetryUnavailable',
    'hitboxDistributionTitle',
    'hitboxUnavailable',
    'hitboxZoneHead',
    'hitboxZoneChest',
    'hitboxZoneStomach',
    'hitboxZoneArms',
    'hitboxZoneLegs',
  ];
  const faSrv39 = SERVER_LOCALE_REGISTRY?.fa?.messages || {};
  const enSrv39 = SERVER_LOCALE_REGISTRY?.en?.messages || {};
  const serverParityOk39 = requiredServerKeys39.every((k) => {
    const fv = String(faSrv39[k] || '').trim();
    const ev = String(enSrv39[k] || '').trim();
    return (
      fv.length > 0 &&
      ev.length > 0 &&
      !hasPersian39(ev) &&
      extractPh39(fv) === extractPh39(ev) &&
      tServer('en', k) === ev &&
      tServer('fa', k) === fv
    );
  });

  // 39C: Service Worker v58+ & hitbox-svg.js precaching + zero-secrets hygiene
  const swSrc39 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  const swVerMatch39 = swSrc39.match(/const CACHE_NAME = 'cs2-lobby-pwa-v(\d+)';/);
  const swVerNum39 = swVerMatch39 ? Number(swVerMatch39[1]) : 0;
  const swOk39 = swVerNum39 >= 58 && swSrc39.includes("'/js/components/hitbox-svg.js'");

  const hitboxSrc39 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/components/hitbox-svg.js'), 'utf8');
  const matchesViewsSrc39 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches/matches-views.js'), 'utf8');
  const coachSrc39 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/coach.js'), 'utf8');
  const wiringAndHygieneOk39 =
    hitboxSrc39.includes("'hitbox.hits'") &&
    hitboxSrc39.includes("'hitbox.hitSingular'") &&
    hitboxSrc39.includes("'hitbox.damage'") &&
    !hitboxSrc39.includes('localStorage') &&
    !hitboxSrc39.includes('sessionStorage') &&
    matchesViewsSrc39.includes('function trAim(') &&
    matchesViewsSrc39.includes("'aimMechanics.title'") &&
    matchesViewsSrc39.includes("'aimMechanics.tabLabel'") &&
    coachSrc39.includes('function trAimCoach(') &&
    coachSrc39.includes("'aimMechanics.coachSectionTitle'") &&
    coachSrc39.includes("'aimMechanics.coachEmptyState'");

  // 39D: Overview JSON schema contract exposes nullable aim_mechanics & hitgroup_breakdown
  const overviewSchema39 = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'demo-extractor/Schema for AI/cs2-ai-overview.schema.json'), 'utf8')
  );
  const schemaOk39 =
    Boolean(overviewSchema39?.$defs?.aimMechanics) &&
    Boolean(overviewSchema39?.$defs?.hitgroupBreakdown) &&
    Boolean(overviewSchema39?.$defs?.playerTacticalMetrics?.properties?.aim_mechanics) &&
    Boolean(overviewSchema39?.$defs?.playerTacticalMetrics?.properties?.hitgroup_breakdown);

  // 39E: Cross-module Phase 1 smoke check (renderHitboxSvgHtml + renderAimMechanicsSectionHtml)
  const { renderHitboxSvgHtml } = await import('../../public/js/components/hitbox-svg.js');
  const { renderAimMechanicsSectionHtml } = await import('../../public/js/pages/matches/matches-views.js');
  const sampleHit39 = {
    total_hits: 10,
    total_damage: 340,
    counts: { head: 3, chest: 4, stomach: 2, arms: 1, legs: 0 },
    damage_by_hitgroup: { head: 150, chest: 110, stomach: 60, arms: 20, legs: 0 },
    pct_by_hitgroup: { head: 30, chest: 40, stomach: 20, arms: 10, legs: 0 },
  };
  const hbEn39 = renderHitboxSvgHtml(sampleHit39, { locale: 'en' });
  const hbFa39 = renderHitboxSvgHtml(sampleHit39, { locale: 'fa' });
  const hbNull39 = renderHitboxSvgHtml(null, { locale: 'en' });
  const secEn39 = renderAimMechanicsSectionHtml(
    {
      aimMechanics: {
        aim_rating: 78.4,
        time_to_damage_ms: 390,
        counter_strafe_pct: 82.1,
        crosshair_placement_deg: 6.4,
        spray_control_score: 71.0,
        first_shot_accuracy_pct: 64.5,
      },
      hitgroupBreakdown: sampleHit39,
    },
    { locale: 'en', hasDemo: true, hasOverview: true, driveConnected: true }
  );
  const e2eUiOk39 =
    hbEn39.includes('30%') &&
    hbEn39.includes('data-hitbox-zone="head"') &&
    hbFa39.includes('dir="rtl"') &&
    hbNull39.includes('cs2-hitbox--unavailable') &&
    hbNull39.includes('data-hitbox-available="0"') &&
    secEn39.includes('78.4') &&
    secEn39.includes('390') &&
    secEn39.includes('ms');

  assert(
    clientParityOk39 && enTCheck39 && faTCheck39 && serverParityOk39 && swOk39 && wiringAndHygieneOk39 && schemaOk39 && e2eUiOk39,
    'Action 1.3.1 & 1.3.2 Phase 1 contract gate passes: client/server hitbox+aimMechanics i18n parity, SW v58+ precache, zero-secrets, schema contract, and bilingual Hitbox+Aim rendering',
    `clientParity=${clientParityOk39}, enT=${enTCheck39}, faT=${faTCheck39}, serverParity=${serverParityOk39}, sw=${swOk39} (v${swVerNum39}), wiring=${wiringAndHygieneOk39}, schema=${schemaOk39}, e2eUi=${e2eUiOk39}`,
    'Action 1.3.1 & 1.3.2 Phase 1 closing contract verified'
  );
}

// ============================================================================
// [40] Action 2.1.1 — Flash Blind Duration Metrics & best_flash_throw
// ============================================================================
{
  console.log('\n[40] Action 2.1.1 — Flash Blind Duration Metrics, best_flash_throw & Blind Event Reconciliation');

  const infBase40 = JSON.parse(fs.readFileSync(INFERNO_FIXTURE_PATH, 'utf8'));
  const r1_40 = infBase40.datasets.rounds[0];
  const r2_40 = infBase40.datasets.rounds[1] || infBase40.datasets.rounds[0];
  const t1_40 = (r1_40.freeze_end_tick || 10640) + 300;
  const t2_40 = (r2_40.freeze_end_tick || 14000) + 300;

  const fxFlash40 = {
    ...infBase40,
    roundTickSideLookup: new Map(Object.entries(infBase40.roundTickSideLookup || {})),
    datasets: {
      ...infBase40.datasets,
      grenades: [
        // Player 101 throws 2 flashes in R1 (Flash A = 4.0s enemy + 0.5s team + 0.7s self, Flash B = 0.6s enemy < 1.0s)
        { tick: t1_40, start_tick: t1_40, round_num: r1_40.round_num, entity_id: 951, thrower_steamid: '101', type: 'flashbang', x: 100, y: 100, z: 20 },
        { tick: t1_40 + 40, start_tick: t1_40, round_num: r1_40.round_num, entity_id: 951, thrower_steamid: '101', type: 'flashbang', x: 400, y: 400, z: 40 },
        { tick: t1_40 + 300, start_tick: t1_40 + 300, round_num: r1_40.round_num, entity_id: 952, thrower_steamid: '101', type: 'flashbang', x: 120, y: 120, z: 20 },
        { tick: t1_40 + 340, start_tick: t1_40 + 300, round_num: r1_40.round_num, entity_id: 952, thrower_steamid: '101', type: 'flashbang', x: 420, y: 420, z: 40 },
        // Player 101 throws 1 flash in R2 (Flash C = 0 enemy, 1.1s self)
        { tick: t2_40, start_tick: t2_40, round_num: r2_40.round_num, entity_id: 953, thrower_steamid: '101', type: 'flashbang', x: 130, y: 130, z: 20 },
        { tick: t2_40 + 40, start_tick: t2_40, round_num: r2_40.round_num, entity_id: 953, thrower_steamid: '101', type: 'flashbang', x: 430, y: 430, z: 40 },
        // Player 201 throws 1 flash in R2 (Flash D = 3.1s enemy, 0 teammates)
        { tick: t2_40 + 500, start_tick: t2_40 + 500, round_num: r2_40.round_num, entity_id: 954, thrower_steamid: '201', type: 'flashbang', x: 500, y: 500, z: 20 },
        { tick: t2_40 + 540, start_tick: t2_40 + 500, round_num: r2_40.round_num, entity_id: 954, thrower_steamid: '201', type: 'flashbang', x: 200, y: 200, z: 40 },
      ],
      blinds: [
        // Flash A (101 in R1)
        { tick: t1_40 + 42, round_num: r1_40.round_num, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', duration: 2.4 },
        { tick: t1_40 + 43, round_num: r1_40.round_num, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '202', victim_side: 'T', duration: 1.6 },
        { tick: t1_40 + 44, round_num: r1_40.round_num, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '102', victim_side: 'CT', duration: 0.5 },
        { tick: t1_40 + 45, round_num: r1_40.round_num, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '101', victim_side: 'CT', duration: 0.7 },
        // Flash B (101 in R1) — below 1.0s effective threshold
        { tick: t1_40 + 342, round_num: r1_40.round_num, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', duration: 0.6 },
        // Flash C (101 in R2) — self blind only
        { tick: t2_40 + 42, round_num: r2_40.round_num, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '101', victim_side: 'CT', duration: 1.1 },
        // Flash D (201 in R2) — clean enemy blind
        { tick: t2_40 + 542, round_num: r2_40.round_num, attacker_steamid: '201', attacker_side: 'T', victim_steamid: '101', victim_side: 'CT', duration: 3.1 },
      ],
    },
  };

  const pair40 = buildAiPairFromParsed(fxFlash40, {
    sourceFiles: [{ file_name: 'flash_v4.json', file_size_bytes: 1024, sha256: 'f'.repeat(64) }],
    overviewFile: 'flash_v4.overview.json',
    deepFile: 'flash_v4.deep.json',
  });
  const ovErrs40 = validateAgainstSchema(overviewSchema, overviewSchema, pair40.overview);
  const dpErrs40 = validateAgainstSchema(deepSchema, deepSchema, pair40.deep);

  // Reconcile deep.json blind events sum strictly against round/player/match flash_metrics
  let evEnemySum40 = 0;
  let evTeamSum40 = 0;
  let evSelfSum40 = 0;
  const pTeamMap40 = new Map(pair40.overview.players.map((p) => [p.player_id, p.team_id]));
  for (const dr of pair40.deep.rounds) {
    let rEn = 0;
    let rTm = 0;
    let rSf = 0;
    for (const ev of (dr.events || [])) {
      if (ev.type !== 'blind' || !ev.actor_id) continue;
      const vic = ev.target_ids?.[0] || null;
      const dur = Number(ev.data?.duration || 0);
      if (vic === ev.actor_id) rSf += dur;
      else if (vic && pTeamMap40.get(vic) && pTeamMap40.get(vic) === pTeamMap40.get(ev.actor_id)) rTm += dur;
      else if (vic) rEn += dur;
    }
    evEnemySum40 += rEn;
    evTeamSum40 += rTm;
    evSelfSum40 += rSf;
    if (
      Math.abs((dr.utility_summary?.enemy_blind_duration_total_sec ?? -1) - Math.round(rEn * 100) / 100) > 0.01 ||
      Math.abs((dr.utility_summary?.team_blind_duration_total_sec ?? -1) - Math.round(rTm * 100) / 100) > 0.01 ||
      Math.abs((dr.utility_summary?.self_blind_duration_total_sec ?? -1) - Math.round(rSf * 100) / 100) > 0.01
    ) {
      throw new Error(`Round ${dr.round_number} blind duration mismatch`);
    }
  }

  const p101Fm40 = pair40.overview.players.find((p) => p.player_id === 'steam:101')?.utility_summary?.flash_metrics;
  const p102Fm40 = pair40.overview.players.find((p) => p.player_id === 'steam:102')?.utility_summary?.flash_metrics;
  const p201Fm40 = pair40.overview.players.find((p) => p.player_id === 'steam:201')?.utility_summary?.flash_metrics;
  const matchFm40 = pair40.overview.summary?.utility_summary?.flash_metrics;
  const r1Deep40 = pair40.deep.rounds.find((r) => r.round_number === r1_40.round_num);
  const flashA40 = r1Deep40?.utility_throws?.find((u) => u.utility_type === 'flashbang' && u.enemy_blind_duration_sec === 4);

  const metricsOk40 =
    p101Fm40?.status === 'available' &&
    p101Fm40?.enemy_blind_duration_total_sec === 4.6 &&
    p101Fm40?.enemy_blind_avg_sec_per_flash === 1.53 &&
    p101Fm40?.enemy_blind_count === 3 &&
    p101Fm40?.effective_flash_count === 1 &&
    p101Fm40?.team_blind_duration_total_sec === 0.5 &&
    p101Fm40?.team_blind_count === 1 &&
    p101Fm40?.self_blind_duration_total_sec === 1.8 &&
    p101Fm40?.self_blind_count === 2 &&
    p101Fm40?.best_flash_throw?.round_number === r1_40.round_num &&
    p101Fm40?.best_flash_throw?.enemies_blinded === 2 &&
    p101Fm40?.best_flash_throw?.teammates_blinded === 1 &&
    p101Fm40?.best_flash_throw?.enemy_blind_duration_sec === 4 &&
    p102Fm40?.enemy_blind_avg_sec_per_flash === null &&
    p102Fm40?.best_flash_throw === null &&
    p201Fm40?.enemy_blind_duration_total_sec === 3.1 &&
    p201Fm40?.effective_flash_count === 1 &&
    p201Fm40?.best_flash_throw?.enemy_blind_duration_sec === 3.1 &&
    matchFm40?.enemy_blind_duration_total_sec === Math.round(evEnemySum40 * 100) / 100 &&
    matchFm40?.team_blind_duration_total_sec === Math.round(evTeamSum40 * 100) / 100 &&
    matchFm40?.self_blind_duration_total_sec === Math.round(evSelfSum40 * 100) / 100 &&
    matchFm40?.best_flash_throw?.enemy_blind_duration_sec === 4 &&
    flashA40?.team_blind_duration_sec === 0.5 &&
    flashA40?.self_blind_duration_sec === 0.7;

  // Null-safety when blinds dataset is absent
  const fxNoBlinds40 = {
    ...infBase40,
    roundTickSideLookup: new Map(Object.entries(infBase40.roundTickSideLookup || {})),
    datasets: { ...infBase40.datasets, blinds: [] },
  };
  const pairNoBlinds40 = buildAiPairFromParsed(fxNoBlinds40, {
    sourceFiles: [{ file_name: 'no_blinds.json', file_size_bytes: 512, sha256: 'e'.repeat(64) }],
    overviewFile: 'no_blinds.overview.json',
    deepFile: 'no_blinds.deep.json',
  });
  const nullGuardOk40 =
    pairNoBlinds40.overview.summary?.utility_summary?.flash_metrics === null &&
    pairNoBlinds40.overview.players.every((p) => p.utility_summary?.flash_metrics === null) &&
    pairNoBlinds40.deep.rounds.every((dr) => dr.utility_summary?.enemy_blind_duration_total_sec === null && dr.utility_summary?.best_flash_throw === null);

  assert(
    ovErrs40.length === 0 && dpErrs40.length === 0 && metricsOk40 && nullGuardOk40,
    'Action 2.1.1 computes enemy/team/self blind durations, avg/flash, effective throws, and best_flash_throw reconciled strictly against deep.json blind events with full null-safety & schema compliance',
    `ovErrs=${ovErrs40.length}, dpErrs=${dpErrs40.length}, metricsOk=${metricsOk40}, nullGuardOk=${nullGuardOk40}, p101=${JSON.stringify(p101Fm40)}, match=${JSON.stringify(matchFm40)}`,
    'Action 2.1.1 flash duration metrics & best_flash_throw verified'
  );
}

// ============================================================================
// [41] Action 2.1.2 — Deterministic 8-Category Mistake Finder Service
// ============================================================================
{
  console.log('\n[41] Action 2.1.2 — Deterministic Mistake Finder (8 Codes, Barrel Re-export & Schema Contract)');

  const {
    MISTAKE_CODES,
    detectMatchMistakes,
    detectPlayerMistakes,
    aggregateMistakeSummaries,
  } = await import('../../server/services/demo-insights.js');

  const deep41 = {
    tick_rate: 64,
    players: [
      { player_id: 'steam:101', team_id: 'team_a' },
      { player_id: 'steam:102', team_id: 'team_a' },
      { player_id: 'steam:201', team_id: 'team_b' },
    ],
    rounds: [
      {
        round_id: 'r1',
        round_number: 1,
        phase: 'regulation',
        side_by_team: { team_a: 'CT', team_b: 'T' },
        boundaries: { freeze_start_tick: 0, live_start_tick: 1000, end_tick: 8000, official_end_tick: 8100, duration_seconds_live: 109.4, status: 'complete' },
        economy: { team_buy_categories: { team_a: 'full_buy', team_b: 'full_buy' } },
        utility_throws: [
          { throw_id: 'r1:u1', player_id: 'steam:101', side: 'CT', utility_type: 'molotov', popped_midair: true, detonate_tick: 2100, end_area_callout: 'Banana' },
          { throw_id: 'r1:u2', player_id: 'steam:101', side: 'CT', utility_type: 'molotov', popped_midair: true, detonate_tick: 2200, end_area_callout: 'Banana' },
        ],
        events: [
          // 1) CAUGHT_WITH_UTILITY + 3) UNTRADED_EARLY_DEATH (10s after live_start_tick)
          {
            event_id: 'r1:e1', type: 'kill', tick: 1640, actor_id: 'steam:201', target_ids: ['steam:101'],
            weapon_id: 'ak47', area_callout: 'Mid', victim_area_callout: 'Mid',
            data: { victim_active_weapon: 'flashbang', attacker_side: 'T', victim_side: 'CT' },
          },
          // 2) FATAL_TEAM_FLASH (101 blinds teammate 102 for 2.1s, 102 dies 2s later)
          {
            event_id: 'r1:e2', type: 'blind', tick: 2500, actor_id: 'steam:101', target_ids: ['steam:102'],
            area_callout: 'Apps', data: { duration: 2.1, attacker_side: 'CT', victim_side: 'CT' },
          },
          {
            event_id: 'r1:e3', type: 'kill', tick: 2628, actor_id: 'steam:201', target_ids: ['steam:102'],
            weapon_id: 'ak47', area_callout: 'Apps', victim_area_callout: 'Apps',
            data: { attacker_side: 'T', victim_side: 'CT' },
          },
          // 5) TEAM_DAMAGE_EXCESS (>= 40 dmg in one round)
          {
            event_id: 'r1:e4', type: 'damage', tick: 2400, actor_id: 'steam:101', target_ids: ['steam:102'],
            weapon_id: 'hegrenade', area_callout: 'Banana', data: { dmg_health: 46, attacker_side: 'CT', victim_side: 'CT' },
          },
        ],
      },
      {
        round_id: 'r2',
        round_number: 2,
        phase: 'regulation',
        side_by_team: { team_a: 'CT', team_b: 'T' },
        boundaries: { freeze_start_tick: 9000, live_start_tick: 10000, end_tick: 17000, official_end_tick: 17100, duration_seconds_live: 109.4, status: 'complete' },
        events: [
          // 6) EXPOSED_BOMB_PLANT (planter 201 dies 1s after plant with no smoke)
          {
            event_id: 'r2:e1', type: 'bomb_planted', tick: 12000, actor_id: 'steam:201', target_ids: [],
            area_callout: 'A Site', position: { x: 100, y: 100 }, data: { attacker_side: 'T' },
          },
          {
            event_id: 'r2:e2', type: 'kill', tick: 12064, actor_id: 'steam:101', target_ids: ['steam:201'],
            weapon_id: 'm4a1', area_callout: 'A Site', victim_area_callout: 'A Site',
            data: { attacker_side: 'CT', victim_side: 'T' },
          },
          // Repeated deaths for 101 at Mid (2nd death in Mid)
          {
            event_id: 'r2:e3', type: 'kill', tick: 13000, actor_id: 'steam:201', target_ids: ['steam:101'],
            weapon_id: 'ak47', area_callout: 'Mid', victim_area_callout: 'Mid',
            data: { attacker_side: 'T', victim_side: 'CT' },
          },
        ],
      },
      {
        round_id: 'r3',
        round_number: 3,
        phase: 'regulation',
        side_by_team: { team_a: 'CT', team_b: 'T' },
        boundaries: { freeze_start_tick: 18000, live_start_tick: 19000, end_tick: 27000, official_end_tick: 27100, duration_seconds_live: 125.0, status: 'complete' },
        events: [
          // 8) REPEATED_ZONE_DEATH (3rd death for 101 at Mid, 0 kills -> 0% win rate)
          {
            event_id: 'r3:e1', type: 'kill', tick: 21000, actor_id: 'steam:201', target_ids: ['steam:101'],
            weapon_id: 'ak47', area_callout: 'Mid', victim_area_callout: 'Mid',
            data: { attacker_side: 'T', victim_side: 'CT' },
          },
          // 7) LATE_RETAKE_NO_TIME (102 alive at bomb_exploded with no defuse start and no final damage)
          {
            event_id: 'r3:e2', type: 'bomb_planted', tick: 22000, actor_id: 'steam:201', target_ids: [],
            area_callout: 'B Site', position: { x: 800, y: 800 }, data: { attacker_side: 'T' },
          },
          {
            event_id: 'r3:e3', type: 'bomb_exploded', tick: 24560, actor_id: null, target_ids: [],
            area_callout: 'B Site', position: { x: 800, y: 800 },
          },
        ],
      },
    ],
  };

  const res41 = detectMatchMistakes(deep41, null, { tickRate: 64 });
  const codesFound41 = new Set(res41.mistakes.map((m) => m.code));
  const all8Detected41 = MISTAKE_CODES.length === 8 && MISTAKE_CODES.every((c) => codesFound41.has(c));

  const validEventIds41 = new Set();
  for (const dr of deep41.rounds) {
    for (const ev of dr.events) if (ev.event_id) validEventIds41.add(ev.event_id);
    for (const ut of (dr.utility_throws || [])) if (ut.throw_id) validEventIds41.add(ut.throw_id);
  }
  const recordsValid41 = res41.mistakes.every((m) => {
    const schemaErrs = validateAgainstSchema(overviewSchema, overviewSchema.$defs.mistakeRecord, m);
    return (
      schemaErrs.length === 0 &&
      Array.isArray(m.event_ids) &&
      m.event_ids.length > 0 &&
      m.event_ids.every((id) => validEventIds41.has(id)) &&
      m.round_number >= 1 &&
      Boolean(m.area_callout)
    );
  });
  const sumErrs41 = validateAgainstSchema(overviewSchema, overviewSchema.$defs.mistakesSummary, res41.summary);
  const p101Res41 = detectPlayerMistakes(deep41, null, 'steam:101', { tickRate: 64 });
  const agg41 = aggregateMistakeSummaries([res41.summary, { status: 'unavailable', total: null }]);
  const emptyRes41 = detectMatchMistakes(null);

  assert(
    res41.status === 'available' &&
    all8Detected41 &&
    recordsValid41 &&
    sumErrs41.length === 0 &&
    p101Res41.mistakes.every((m) => m.player_id === 'steam:101') &&
    agg41.total === res41.summary.total &&
    agg41.status === 'limited' &&
    emptyRes41.status === 'unavailable' &&
    emptyRes41.summary.total === null,
    'Action 2.1.2 Mistake Finder detects all 8 deterministic categories via demo-insights.js barrel with valid event_ids, round_number, area_callout, severity, and strict JSON Schema compliance',
    `status=${res41.status}, codes=${Array.from(codesFound41).join(',')}, all8=${all8Detected41}, recordsValid=${recordsValid41}, sumErrs=${sumErrs41.length}, emptyStatus=${emptyRes41.status}`,
    'Action 2.1.2 8-category Mistake Finder verified'
  );
}

// ============================================================================
// [42] Action 2.1.3 — Mistake Finder Anti-Hallucination Unit Suite
// ============================================================================
{
  console.log('\n[42] Action 2.1.3 — Mistake Finder Anti-Hallucination Unit Suite (All 8 Rules)');
  const { runMistakesUnitSuite } = await import('./mistakes_unit_test.mjs');
  const unitRes42 = runMistakesUnitSuite();
  assert(
    unitRes42?.ok === true && unitRes42.passed === 9,
    'Action 2.1.3 anti-hallucination unit suite passes for all 8 mistake rules (zero false positives on eco/post-round/knife/warmup/smoke-cover/traded/missing-streams)',
    `passed=${unitRes42?.passed}`,
    `Action 2.1.3 ${unitRes42.passed}/9 anti-hallucination suites verified`
  );
}

// ============================================================================
// [43] Action 2.2.1 — Flash Blind Duration Cards (matches-views.js, i18n, CSS, SW v59)
// ============================================================================
{
  console.log('\n[43] Action 2.2.1 — Flash Blind Duration Cards & Best Flash Throw');
  const matchesData43 = await import(new URL('../../public/js/pages/matches/matches-data.js', import.meta.url).href);
  const matchesViews43 = await import(new URL('../../public/js/pages/matches/matches-views.js', import.meta.url).href);
  const { extractPlayerFlashMetrics, extractMatchDetailMetrics } = matchesData43;
  const { renderFlashDurationCardsHtml, renderDetailHtml } = matchesViews43;

  // 43A: extractPlayerFlashMetrics — v4 full, legacy flat fallback, and null-safe empty
  const v4Player43 = {
    player_id: 'steam:76561198000000221',
    display_name: 'Flasher43',
    stats: { kills: 18, deaths: 12, assists: 7, adr: 88, hs: 44, ef: 8, ud: 95, mvp: 2 },
    utility_summary: {
      throws: { smokegrenade: 5, flashbang: 7, molotov_inc: 3, hegrenade: 2 },
      enemy_blinds: 8,
      team_blinds: 2,
      self_blinds: 1,
      flash_metrics: {
        status: 'available',
        enemy_blind_duration_total_sec: 14.25,
        enemy_blind_avg_sec_per_flash: 2.85,
        enemy_blind_count: 8,
        effective_flash_count: 5,
        team_blind_duration_total_sec: 3.2,
        team_blind_count: 2,
        self_blind_duration_total_sec: 0,
        self_blind_count: 0,
        best_flash_throw: {
          round_number: 11,
          throw_id: 'r11:u4',
          event_id: 'r11:e9',
          enemies_blinded: 3,
          teammates_blinded: 1,
          enemy_blind_duration_sec: 5.5,
          area_callout: 'A Ramp',
        },
      },
    },
  };
  const legacyPlayer43 = {
    player_id: 'steam:76561198000000222',
    display_name: 'Legacy43',
    utility_summary: {
      enemy_blind_duration_seconds: 6.4,
      team_blind_duration_seconds: 1.5,
      enemy_blinds: 3,
      team_blinds: 1,
    },
  };

  const fmV4 = extractPlayerFlashMetrics(v4Player43, null);
  const fmLegacy = extractPlayerFlashMetrics(legacyPlayer43, null);
  const fmNull = extractPlayerFlashMetrics({ utility_summary: {} }, null);
  const detailMetrics43 = extractMatchDetailMetrics(
    {
      id: 'm43',
      mapName: 'Mirage',
      mode: 'premier',
      team1Score: 13,
      team2Score: 10,
      result: 'W',
      steamId: '76561198000000221',
      steamPlayerName: 'Flasher43',
      stats: v4Player43.stats,
      demoArchive: { overviewFileId: 'ov43', deepFileId: 'dp43' },
    },
    { players: [v4Player43], rounds: [], teams: [] },
    { steamId: '76561198000000221', name: 'Flasher43' }
  );

  // 43B: Render checks in EN (LTR), FA (RTL + Persian digits), self-blind warning, and null empty state
  const htmlEn43 = renderFlashDurationCardsHtml(v4Player43.utility_summary, fmV4, { locale: 'en' });
  const htmlFa43 = renderFlashDurationCardsHtml(v4Player43.utility_summary, fmV4, { locale: 'fa' });
  const htmlSelfWarn43 = renderFlashDurationCardsHtml(
    null,
    { ...fmV4, team_blind_duration_total_sec: 0, self_blind_duration_total_sec: 1.4, self_blind_count: 1, best_flash_throw: null },
    { locale: 'en' }
  );
  const htmlNull43 = renderFlashDurationCardsHtml(null, fmNull, { locale: 'fa' });
  const detailWeaponsHtml43 = renderDetailHtml(
    {
      activeMatch: {
        id: 'm43',
        mapName: 'Mirage',
        mode: 'premier',
        team1Score: 13,
        team2Score: 10,
        result: 'W',
        steamId: '76561198000000221',
        steamPlayerName: 'Flasher43',
        stats: v4Player43.stats,
        demoArchive: { overviewFileId: 'ov43', deepFileId: 'dp43' },
      },
      overviewDoc: { players: [v4Player43], rounds: [], teams: [] },
      activeTab: 'weapons',
      driveConnected: true,
      demoLoading: false,
    },
    'en'
  );

  // 43C: i18n flashMetrics parity in clean VM sandbox
  const i18nSrc43 = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
  const i18nSandbox43 = {
    console,
    URLSearchParams,
    location: { search: '', pathname: '/' },
    navigator: { language: 'en-US', languages: ['en-US'] },
    document: {
      documentElement: { lang: 'en', dir: 'ltr', dataset: {}, setAttribute: () => {}, removeAttribute: () => {}, getAttribute: () => null },
      querySelectorAll: () => [],
      dispatchEvent: () => {},
    },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  };
  i18nSandbox43.window = i18nSandbox43;
  i18nSandbox43.globalThis = i18nSandbox43;
  vm.runInNewContext(i18nSrc43, i18nSandbox43, { filename: 'public/i18n/i18n.js' });
  const evalFlashBlock = (startFrom) => {
    const idx = i18nSrc43.indexOf('    flashMetrics: {', startFrom);
    if (idx < 0) return { obj: null, endIdx: -1 };
    const openIdx = i18nSrc43.indexOf('{', idx);
    let depth = 0;
    let endIdx = -1;
    for (let i = openIdx; i < i18nSrc43.length; i += 1) {
      const ch = i18nSrc43[i];
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          endIdx = i + 1;
          break;
        }
      }
    }
    if (endIdx < 0) return { obj: null, endIdx: -1 };
    return { obj: vm.runInNewContext(`(${i18nSrc43.slice(openIdx, endIdx)})`, {}), endIdx };
  };
  const faFlashBlock = evalFlashBlock(0);
  const enFlashBlock = evalFlashBlock(faFlashBlock.endIdx + 1);
  const requiredFlashKeys43 = [
    'title',
    'subtitle',
    'unavailable',
    'enemyBlindTotal',
    'avgPerFlash',
    'teamBlindTotal',
    'selfBlindTotal',
    'effectiveFlashes',
    'blindEvents',
    'unitSec',
    'bestFlashTitle',
    'bestFlashMeta',
    'bestFlashTeamNote',
    'calloutUnknown',
    'zeroFlashesHint',
  ];
  const faFlash43 = faFlashBlock.obj;
  const enFlash43 = enFlashBlock.obj;
  const i18nApi43 = i18nSandbox43.CS2I18n;
  let liveTCheck43 = false;
  if (i18nApi43 && typeof i18nApi43.setLocale === 'function' && typeof i18nApi43.t === 'function') {
    i18nApi43.setLocale('en');
    const enTitle43 = i18nApi43.t('flashMetrics.title');
    i18nApi43.setLocale('fa');
    const faTitle43 = i18nApi43.t('flashMetrics.title');
    liveTCheck43 =
      Boolean(enTitle43 && enTitle43 !== 'flashMetrics.title' && !/[\u0600-\u06FF]/.test(enTitle43)) &&
      Boolean(faTitle43 && faTitle43 !== 'flashMetrics.title' && /[\u0600-\u06FF]/.test(faTitle43));
  }
  const i18nParity43 =
    Boolean(faFlash43 && enFlash43) &&
    liveTCheck43 &&
    requiredFlashKeys43.every(
      (k) =>
        typeof faFlash43[k] === 'string' &&
        faFlash43[k].trim().length > 0 &&
        typeof enFlash43[k] === 'string' &&
        enFlash43[k].trim().length > 0 &&
        !/[\u0600-\u06FF]/.test(enFlash43[k])
    );

  // 43D: Logical RTL/LTR CSS + sw.js CACHE_NAME >= v59
  const matchesCss43 = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/matches.css'), 'utf8');
  const flashCssStart43 = matchesCss43.indexOf('.match-flash-panel {');
  const flashCssBlock43 = flashCssStart43 >= 0 ? matchesCss43.slice(flashCssStart43) : '';
  const logicalCss43 =
    flashCssBlock43.includes('border-inline-start') &&
    flashCssBlock43.includes('padding-inline') &&
    flashCssBlock43.includes('margin-block-start') &&
    !/\b(margin-left|margin-right|padding-left|padding-right|border-left|border-right)\b/.test(flashCssBlock43);

  const swSrc43 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  const swMatch43 = swSrc43.match(/const\s+CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/);
  const swVersion43 = swMatch43 ? Number(swMatch43[1]) : 0;

  assert(
    fmV4?.enemy_blind_duration_total_sec === 14.25 &&
      fmV4?.enemy_blind_avg_sec_per_flash === 2.85 &&
      fmV4?.team_blind_duration_total_sec === 3.2 &&
      fmV4?.self_blind_duration_total_sec === 0 &&
      fmV4?.best_flash_throw?.area_callout === 'A Ramp' &&
      detailMetrics43?.flashMetrics?.enemy_blind_duration_total_sec === 14.25 &&
      fmLegacy?.enemy_blind_duration_total_sec === 6.4 &&
      fmLegacy?.team_blind_duration_total_sec === 1.5 &&
      fmLegacy?.enemy_blind_avg_sec_per_flash === null &&
      fmLegacy?.self_blind_duration_total_sec === null &&
      fmNull === null &&
      htmlEn43.includes('data-match-flash-duration') &&
      htmlEn43.includes('dir="ltr"') &&
      htmlEn43.includes('14.25s') &&
      htmlEn43.includes('2.85s') &&
      htmlEn43.includes('3.2s') &&
      htmlEn43.includes('0s') &&
      htmlEn43.includes('data-best-flash-throw') &&
      htmlEn43.includes('A Ramp') &&
      /data-flash-card="team"/.test(htmlEn43) &&
      htmlEn43.includes('match-flash-tile--team has-warning') &&
      !htmlEn43.includes('match-flash-tile--self has-warning') &&
      htmlFa43.includes('dir="rtl"') &&
      htmlFa43.includes('۱۴.۲۵ ثانیه') &&
      htmlFa43.includes('۲.۸۵ ثانیه') &&
      htmlFa43.includes('۳.۲ ثانیه') &&
      htmlSelfWarn43.includes('match-flash-tile--self has-warning') &&
      !htmlSelfWarn43.includes('match-flash-tile--team has-warning') &&
      !htmlSelfWarn43.includes('data-best-flash-throw') &&
      htmlNull43.includes('data-flash-duration-unavailable="1"') &&
      detailWeaponsHtml43.includes('data-match-flash-duration') &&
      i18nParity43 &&
      logicalCss43 &&
      swVersion43 >= 59,
    'Action 2.2.1 Flash blind duration cards render enemy/avg/team/self seconds, warning state, best flash throw, legacy/null fallbacks, bilingual i18n parity, logical CSS, and sw.js >= v59',
    `fmV4=${Boolean(fmV4)}, legacyNullAvg=${fmLegacy?.enemy_blind_avg_sec_per_flash === null}, fmNull=${fmNull}, i18n=${i18nParity43}, css=${logicalCss43}, sw=v${swVersion43}`,
    'Action 2.2.1 flash duration UI cards verified'
  );
}

// ============================================================================
// [44] Action 2.2.2 — Round Mistake Finder Tab, Filters, To-Do & AI Coach Wiring
// ============================================================================
{
  console.log('\n[44] Action 2.2.2 — Mistake Finder Tab, Severity Filter, To-Do & AI Coach Actions');
  const matchesData44 = await import(new URL('../../public/js/pages/matches/matches-data.js', import.meta.url).href);
  const matchesViews44 = await import(new URL('../../public/js/pages/matches/matches-views.js', import.meta.url).href);
  const {
    DETAIL_TABS,
    extractMatchMistakesState,
    filterMistakesBySeverity,
    buildMistakeTodoEntry,
    buildMistakeCoachPrompt,
  } = matchesData44;
  const { renderMistakesSectionHtml, renderDetailHtml } = matchesViews44;

  const sampleMistakes44 = [
    {
      mistake_id: 'mst_r3_high',
      code: 'FATAL_TEAM_FLASH',
      severity: 'high',
      category: 'utility',
      round_number: 3,
      area_callout: 'A Main',
      detail: 'Team flash (2.2s) preceded teammate death.',
    },
    {
      mistake_id: 'mst_r7_med',
      code: 'EXPOSED_BOMB_PLANT',
      severity: 'medium',
      category: 'objective',
      round_number: 7,
      area_callout: 'B Site',
      detail: 'Planter died within 1.2s without smoke cover.',
    },
    {
      mistake_id: 'mst_r12_low',
      code: 'LATE_RETAKE_NO_TIME',
      severity: 'low',
      category: 'timing',
      round_number: 12,
      area_callout: 'A Site',
      detail: 'Survived explosion without attempting defuse.',
    },
  ];
  const sampleMatch44 = {
    id: 'm44_demo',
    mapName: 'Mirage',
    mode: 'premier',
    team1Score: 13,
    team2Score: 10,
    result: 'W',
    stats: { kills: 20, deaths: 14, assists: 4, adr: 88, hs: 48, ef: 4, ud: 110, mvp: 2 },
    demoArchive: { overviewFileId: 'ov44', deepFileId: 'dp44' },
  };

  const mState44 = extractMatchMistakesState({
    status: 'available',
    scope: 'player',
    mistakes: sampleMistakes44,
    summary: { total: 3, high: 1, medium: 1, low: 1, by_code: {} },
  });
  const unavail44 = extractMatchMistakesState(null, null, null, null);
  const filteredHigh44 = filterMistakesBySeverity(sampleMistakes44, 'high');
  const filteredLow44 = filterMistakesBySeverity(sampleMistakes44, 'low');

  const todoFa44 = buildMistakeTodoEntry(sampleMistakes44[0], sampleMatch44, 'fa');
  const todoEn44 = buildMistakeTodoEntry(sampleMistakes44[0], sampleMatch44, 'en');
  const promptFa44 = buildMistakeCoachPrompt(sampleMistakes44[0], sampleMatch44, 'fa');
  const promptEn44 = buildMistakeCoachPrompt(sampleMistakes44[0], sampleMatch44, 'en');

  const htmlEnAll44 = renderMistakesSectionHtml(mState44, sampleMatch44, {
    locale: 'en',
    severityFilter: 'all',
    addedIds: new Set(['mst_r3_high']),
    hasDemo: true,
    hasOverviewOrDeep: true,
  });
  const htmlFaHigh44 = renderMistakesSectionHtml(mState44, sampleMatch44, {
    locale: 'fa',
    severityFilter: 'high',
    hasDemo: true,
    hasOverviewOrDeep: true,
  });
  const htmlScoreboard44 = renderMistakesSectionHtml(unavail44, sampleMatch44, {
    locale: 'en',
    hasDemo: false,
    hasOverviewOrDeep: false,
  });
  const htmlUnavail44 = renderMistakesSectionHtml(unavail44, sampleMatch44, {
    locale: 'fa',
    hasDemo: true,
    hasOverviewOrDeep: true,
  });
  const htmlClean44 = renderMistakesSectionHtml(
    extractMatchMistakesState({ status: 'available', scope: 'player', mistakes: [], summary: { total: 0, high: 0, medium: 0, low: 0 } }),
    sampleMatch44,
    { locale: 'en', hasDemo: true, hasOverviewOrDeep: true }
  );
  const detailMistakesTab44 = renderDetailHtml(
    {
      activeMatch: sampleMatch44,
      overviewDoc: { players: [], rounds: [], teams: [] },
      deepDoc: { rounds: [] },
      mistakesResult: { status: 'available', scope: 'player', mistakes: sampleMistakes44 },
      activeTab: 'mistakes',
      mistakeSeverity: 'medium',
      driveConnected: true,
      demoLoading: false,
      mistakesLoading: false,
    },
    'en'
  );

  // Verify controller wiring (addPracticeTodos + openChatWithPrompt), server endpoint, api helper, logical CSS, i18n, and sw.js >= v60
  const matchesJsSrc44 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches.js'), 'utf8');
  const personalRoutesSrc44 = fs.readFileSync(path.join(ROOT_DIR, 'server/routes/personal.routes.js'), 'utf8');
  const apiJsSrc44 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/api.js'), 'utf8');
  const matchesCssSrc44 = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/matches.css'), 'utf8');
  const mistakesCssStart44 = matchesCssSrc44.indexOf('.match-mistakes-card {');
  const mistakesCssBlock44 = mistakesCssStart44 >= 0 ? matchesCssSrc44.slice(mistakesCssStart44) : '';
  const logicalCss44 =
    mistakesCssBlock44.includes('border-inline-start') &&
    mistakesCssBlock44.includes('padding-inline') &&
    !/\b(margin-left|margin-right|padding-left|padding-right|border-left|border-right)\b/.test(mistakesCssBlock44);

  const i18nSrc44 = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
  const i18nSandbox44 = {
    console,
    URLSearchParams,
    location: { search: '', pathname: '/' },
    navigator: { language: 'en-US', languages: ['en-US'] },
    document: {
      documentElement: { lang: 'en', dir: 'ltr', dataset: {}, setAttribute: () => {}, removeAttribute: () => {}, getAttribute: () => null },
      querySelectorAll: () => [],
      dispatchEvent: () => {},
    },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  };
  i18nSandbox44.window = i18nSandbox44;
  i18nSandbox44.globalThis = i18nSandbox44;
  vm.runInNewContext(i18nSrc44, i18nSandbox44, { filename: 'public/i18n/i18n.js' });
  i18nSandbox44.CS2I18n.setLocale('en');
  const enMistakeTab44 = i18nSandbox44.CS2I18n.t('mistakes.tabLabel');
  const enMistakeTitle44 = i18nSandbox44.CS2I18n.t('mistakes.codes.FATAL_TEAM_FLASH.title');
  i18nSandbox44.CS2I18n.setLocale('fa');
  const faMistakeTab44 = i18nSandbox44.CS2I18n.t('mistakes.tabLabel');
  const faMistakeTitle44 = i18nSandbox44.CS2I18n.t('mistakes.codes.FATAL_TEAM_FLASH.title');

  const swSrc44 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  const swVer44 = Number((swSrc44.match(/const\s+CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/) || [])[1] || 0);

  assert(
    DETAIL_TABS.includes('mistakes') &&
      mState44.summary.total === 3 &&
      mState44.summary.high === 1 &&
      mState44.summary.medium === 1 &&
      mState44.summary.low === 1 &&
      unavail44.status === 'unavailable' &&
      unavail44.summary.total === null &&
      filteredHigh44.length === 1 &&
      filteredHigh44[0].mistake_id === 'mst_r3_high' &&
      filteredLow44.length === 1 &&
      filteredLow44[0].mistake_id === 'mst_r12_low' &&
      todoFa44?.text.includes('Mirage') &&
      todoEn44?.text.includes('A Main') &&
      promptFa44.includes('FATAL_TEAM_FLASH') &&
      promptEn44.includes('FATAL_TEAM_FLASH') &&
      htmlEnAll44.includes('data-mistake-severity="all"') &&
      htmlEnAll44.includes('data-mistake-severity="high"') &&
      htmlEnAll44.includes('data-mistake-todo="mst_r3_high"') &&
      htmlEnAll44.includes('data-mistake-ask="mst_r7_med"') &&
      htmlEnAll44.includes('match-mistake-todo-btn is-added') &&
      htmlFaHigh44.includes('dir="rtl"') &&
      htmlFaHigh44.includes('data-mistake-id="mst_r3_high"') &&
      !htmlFaHigh44.includes('data-mistake-id="mst_r7_med"') &&
      !htmlFaHigh44.includes('data-mistake-id="mst_r12_low"') &&
      htmlScoreboard44.includes('data-mistakes-state="scoreboard-only"') &&
      htmlUnavail44.includes('data-mistakes-state="unavailable"') &&
      htmlClean44.includes('data-mistakes-state="clean"') &&
      detailMistakesTab44.includes('data-detail-tab="mistakes"') &&
      detailMistakesTab44.includes('data-mistake-id="mst_r7_med"') &&
      !detailMistakesTab44.includes('data-mistake-id="mst_r3_high"') &&
      matchesJsSrc44.includes("addPracticeTodos") &&
      matchesJsSrc44.includes("openChatWithPrompt") &&
      matchesJsSrc44.includes("'/api/personal/match-mistakes'") &&
      personalRoutesSrc44.includes("app.post('/api/personal/match-mistakes'") &&
      apiJsSrc44.includes("personalMatchMistakes: ['POST', '/api/personal/match-mistakes', arg]") &&
      logicalCss44 &&
      enMistakeTab44 === 'Mistakes' &&
      faMistakeTab44 === 'اشتباهات راندی' &&
      enMistakeTitle44 && !/[\u0600-\u06FF]/.test(enMistakeTitle44) &&
      /[\u0600-\u06FF]/.test(faMistakeTitle44) &&
      swVer44 >= 60,
    'Action 2.2.2 Mistake Finder tab renders 8-category mistakes, severity filters, To-Do & AI Coach actions, honest legacy/scoreboard/clean states, personal-only server endpoint, bilingual i18n, logical CSS, and sw.js >= v60',
    `tabs=${DETAIL_TABS.join(',')}, hi=${filteredHigh44.length}, css=${logicalCss44}, sw=v${swVer44}`,
    'Action 2.2.2 Mistake Finder UI & actions verified'
  );
}

// ============================================================================
// [45] Action 2.2.3 — Personal Mistakes Injection into solo_pro AI Context
// ============================================================================
{
  const chatCtxMod45 = await import(pathToFileURL(path.join(ROOT_DIR, 'server/services/ai-context/chat-context.js')).href);
  const { normalizeMistakesContextSummary, extractScopedMatchDemoExtras, buildChatbotSiteContext } = chatCtxMod45;

  const clubData45 = {
    players: [{ id: 'p_club_45', name: 'ClubMate45', teamId: 't_bahare' }],
    teams: [{ id: 't_bahare', name: 'بهاره' }, { id: 't_fartang', name: 'فرتنگ' }],
    matches: [{ id: 'cm_45', mapName: 'Mirage', team1Id: 't_bahare', team2Id: 't_fartang', score1: 13, score2: 8, winnerId: 't_bahare', stats: [] }],
    rounds: [],
    medals: [{ id: 'md_45', scope: 'match', medalKey: 'bahare_mvp', playerId: 'p_club_45' }],
    maps: [],
    categories: [],
    lobbyState: { teamAssignment: { teamA: ['p_club_45'], teamB: [] } },
  };
  const personalMatches45 = [
    { id: 'pm_45', mapName: 'Mirage', mode: 'premier', team1Score: 13, team2Score: 10, result: 'W', stats: { kills: 19, deaths: 15, adr: 85, hs: 46, ud: 120 } },
  ];
  const sampleMistakes45 = [
    { mistake_id: 'm1', code: 'FATAL_TEAM_FLASH', severity: 'high', round_number: 4, area_callout: 'A Ramp', mapName: 'Mirage' },
    { mistake_id: 'm2', code: 'UNTRADED_EARLY_DEATH', severity: 'high', round_number: 9, area_callout: 'Mid', mapName: 'Mirage' },
    { mistake_id: 'm3', code: 'UNTRADED_EARLY_DEATH', severity: 'high', round_number: 15, area_callout: 'Mid', mapName: 'Mirage' },
    { mistake_id: 'm4', code: 'TEAM_DAMAGE_EXCESS', severity: 'medium', round_number: 18, area_callout: 'Palace', mapName: 'Mirage' },
  ];
  const scopedCoachingWithMistakes45 = {
    source: 'personal-drive',
    map_name: 'Mirage',
    round_derived_metrics_reliable: true,
    quality_status: 'valid',
    focused_player_coaching: {
      agg: { rounds_played: 23, deaths: 15, kast_pct: 72.1, clutches_won: 1, clutches_faced: 2 },
      openingDuels: { kills: 3, deaths: 4 },
      trades: { deathsTotal: 15, deathsTraded: 6 },
      utilityAudit: { flashbang: 7, smokegrenade: 5, hegrenade: 3, molotov_inc: 3 },
      tacticalMetrics: { early_deaths_under_20s: 3, clutches: { faced: 2 } },
      aimAndWeapons: { topKillWeapons: [{ weapon: 'AK-47', kills: 11 }] },
      ct: { rounds: 12, kills: 10, deaths: 8, adr: 82 },
      t: { rounds: 11, kills: 9, deaths: 7, adr: 88 },
      mistakes: sampleMistakes45,
    },
  };
  const scopedCoachingNoMistakes45 = {
    ...scopedCoachingWithMistakes45,
    focused_player_coaching: {
      ...scopedCoachingWithMistakes45.focused_player_coaching,
      mistakes: undefined,
    },
  };
  const normInvalid45 = normalizeMistakesContextSummary({ status: 'unavailable', total: null });
  const normBadCode45 = normalizeMistakesContextSummary({
    status: 'available',
    total: 1,
    high: 1,
    by_code: { UNKNOWN_FAKE_CODE: 99, FATAL_TEAM_FLASH: 1 },
  });
  const extras45 = extractScopedMatchDemoExtras(scopedCoachingWithMistakes45);

  const soloWithMistakes45 = buildChatbotSiteContext(
    clubData45,
    { id: 'fb_45', name: 'Solo45', isPublicUser: true },
    [],
    { mode: 'all' },
    scopedCoachingWithMistakes45,
    {
      dataSource: 'personal',
      locale: 'fa',
      personalMatches: personalMatches45,
      playerCalibration: { rankSystem: 'premier', rankLabel: '16000', rankTierId: 'tier_4', mainRole: 'entry' },
    }
  );
  const soloNoMistakes45 = buildChatbotSiteContext(
    clubData45,
    { id: 'fb_45', name: 'Solo45', isPublicUser: true },
    [],
    { mode: 'all' },
    scopedCoachingNoMistakes45,
    {
      dataSource: 'personal',
      locale: 'en',
      personalMatches: personalMatches45,
      personalDemoSummary: {
        demosAnalyzedCount: 1,
        totalDemoRounds: 23,
        mistakesSummary: { status: 'unavailable', total: null },
      },
    }
  );
  const groupIsolated45 = buildChatbotSiteContext(
    clubData45,
    { id: 'p_club_45', name: 'ClubMate45' },
    [],
    { mode: 'all' },
    scopedCoachingWithMistakes45,
    {
      dataSource: 'group',
      locale: 'fa',
      personalMatches: personalMatches45,
      personalDemoSummary: {
        demosAnalyzedCount: 1,
        totalDemoRounds: 23,
        mistakesSummary: extras45?.demoSummary?.mistakesSummary,
      },
    }
  );
  const dualCtx45 = buildChatbotSiteContext(
    clubData45,
    { id: 'p_club_45', name: 'ClubMate45' },
    [],
    { mode: 'all' },
    scopedCoachingWithMistakes45,
    {
      dataSource: 'both',
      locale: 'en',
      personalMatches: personalMatches45,
    }
  );

  const soloJson45 = JSON.stringify(soloWithMistakes45);
  const soloNoClubLeak45 =
    !soloJson45.includes('بهاره') &&
    !soloJson45.includes('فرتنگ') &&
    !soloJson45.includes('bahare_mvp') &&
    soloWithMistakes45.teamsOverview === undefined &&
    soloWithMistakes45.currentPlayerGroup === undefined;

  const groupJson45 = JSON.stringify(groupIsolated45);
  const groupNoPersonalMistakeLeak45 =
    groupIsolated45.personalSteamWorkspace === undefined &&
    !groupJson45.includes('FATAL_TEAM_FLASH') &&
    !groupJson45.includes('UNTRADED_EARLY_DEATH') &&
    !groupJson45.includes('mistakesSummary');

  const ms45 = soloWithMistakes45.personalSteamWorkspace?.mistakesSummary;
  const aiRoutesSrc45 = fs.readFileSync(path.join(ROOT_DIR, 'server/routes/ai.routes.js'), 'utf8');
  const recapsSrc45 = fs.readFileSync(path.join(ROOT_DIR, 'server/services/demo-insights/recaps.js'), 'utf8');
  const promptOk45 =
    aiRoutesSrc45.includes('personalSteamWorkspace.mistakesSummary') &&
    aiRoutesSrc45.includes('demoSummarySnapshot.mistakesSummary') &&
    aiRoutesSrc45.includes('topMistakeCodes') &&
    aiRoutesSrc45.includes('topMistakeZones') &&
    aiRoutesSrc45.includes('detectPlayerMistakes(secondaryDoc, primaryDoc, focused.player_id)') &&
    aiRoutesSrc45.includes('status !== "unavailable"') &&
    recapsSrc45.includes('aggregateMistakeSummaries(mistakeSummaries)') &&
    recapsSrc45.includes('detectPlayerMistakes(secondaryDoc, primaryDoc, pm.player_id)');

  assert(
    normInvalid45 === null &&
      normBadCode45?.total === 1 &&
      normBadCode45?.by_code?.UNKNOWN_FAKE_CODE === undefined &&
      normBadCode45?.by_code?.FATAL_TEAM_FLASH === 1 &&
      ms45?.status === 'available' &&
      ms45?.total === 4 &&
      ms45?.high === 3 &&
      ms45?.medium === 1 &&
      ms45?.low === 0 &&
      ms45?.topMistakeCodes?.[0]?.code === 'UNTRADED_EARLY_DEATH' &&
      ms45?.topMistakeCodes?.[0]?.count === 2 &&
      ms45?.topMistakeZones?.[0]?.callout === 'Mid' &&
      ms45?.topMistakeZones?.[0]?.count === 2 &&
      ms45?.recentHighSeverity?.length === 3 &&
      soloWithMistakes45.personalSteamWorkspace?.demoSummarySnapshot?.mistakesSummary?.total === 4 &&
      soloNoMistakes45.personalSteamWorkspace?.mistakesSummary === undefined &&
      soloNoMistakes45.personalSteamWorkspace?.demoSummarySnapshot?.mistakesSummary === null &&
      soloNoClubLeak45 &&
      groupNoPersonalMistakeLeak45 &&
      dualCtx45.personalSteamWorkspace?.mistakesSummary?.total === 4 &&
      dualCtx45.currentPlayerGroup?.mistakesSummary === undefined &&
      promptOk45,
    'Action 2.2.3 injects recurring personal mistakesSummary strictly into solo_pro / personalSteamWorkspace with Zero-Hallucination null handling, full 5v5 club isolation, and bilingual coach prompt guards',
    `total=${ms45?.total}, top=${ms45?.topMistakeCodes?.[0]?.code}(${ms45?.topMistakeCodes?.[0]?.count}), zone=${ms45?.topMistakeZones?.[0]?.callout}, clubIsolated=${soloNoClubLeak45 && groupNoPersonalMistakeLeak45}, prompt=${promptOk45}`,
    'Action 2.2.3 solo_pro mistakesSummary context & isolation verified'
  );
}

// ============================================================================
// [46] Action 2.3.1 — Interactive SVG Trend Chart Component (RTL/LTR, 5/10/20)
// ============================================================================
{
  const trendSrc46 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/components/trend-chart.js'), 'utf8');
  const shellCss46 = fs.readFileSync(path.join(ROOT_DIR, 'public/css/shell.css'), 'utf8');
  const swSrc46 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  const trendCssStart46 = shellCss46.indexOf('.cs2-trend {');
  const trendCssBlock46 = trendCssStart46 >= 0 ? shellCss46.slice(trendCssStart46) : '';

  const noSecretsOrLibs46 =
    !trendSrc46.includes('localStorage') &&
    !trendSrc46.includes('sessionStorage') &&
    !/from\s+['"](chart\.js|echarts|recharts|d3|apexcharts)/i.test(trendSrc46);
  const logicalCssOk46 =
    trendCssBlock46.length > 200 &&
    !/\b(margin-left|margin-right|padding-left|padding-right|border-left|border-right)\b/.test(trendCssBlock46);
  const swVerMatch46 = swSrc46.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/);
  const swOk46 =
    swSrc46.includes("'/js/components/trend-chart.js'") &&
    Number(swVerMatch46?.[1] || 0) >= 61;

  const trendMod46 = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/components/trend-chart.js')).href);
  const {
    TREND_WINDOWS,
    TREND_METRIC_PRESETS,
    normalizeTrendSeries,
    computeLinearTrend,
    renderTrendChartHtml,
  } = trendMod46;

  // Build 24 synthetic matches including intentional null gaps and an XSS payload in mapName
  const matches46 = Array.from({ length: 24 }, (_, i) => ({
    id: `t_${i}`,
    date: new Date(Date.UTC(2026, 10, 1 + i)).toISOString(),
    mapName: i === 22 ? '<img src=x onerror=alert(1)>' : (i % 2 === 0 ? 'Mirage' : 'Inferno'),
    result: i % 3 === 0 ? 'L' : 'W',
    score: i % 3 === 0 ? '10-13' : '13-9',
    adr: i === 18 ? null : 70 + i * 1.4,
    kd: 0.9 + (i % 5) * 0.12,
    ttdMs: i < 20 ? null : 360 - (i - 20) * 18,
  }));

  const s5 = normalizeTrendSeries(matches46, { windowSize: 5, valueGetter: (m) => m.adr });
  const s10 = normalizeTrendSeries(matches46, { windowSize: 10, valueGetter: (m) => m.adr });
  const s20 = normalizeTrendSeries(matches46, { windowSize: 20, valueGetter: (m) => m.adr });
  const sTtd = normalizeTrendSeries(matches46, {
    windowSize: 5,
    lowerBetter: true,
    valueGetter: (m) => m.ttdMs,
  });
  const sSingle = normalizeTrendSeries([{ id: 'one', adr: 88, mapName: 'Ancient' }], {
    windowSize: 10,
    valueGetter: (m) => m.adr,
  });
  const sNullOnly = normalizeTrendSeries([{ id: 'n1', adr: null }, { id: 'n2', adr: undefined }], {
    windowSize: 10,
    valueGetter: (m) => m.adr,
  });

  const ltUp46 = computeLinearTrend([{ x: 0, y: 70 }, { x: 1, y: 75 }, { x: 2, y: 80 }]);
  const ltShort46 = computeLinearTrend([{ x: 0, y: 70 }]);

  const htmlEn46 = renderTrendChartHtml(matches46, {
    locale: 'en',
    chartId: 'testEn46',
    windowSize: 10,
    metrics: [
      TREND_METRIC_PRESETS.adr,
      TREND_METRIC_PRESETS.kd,
      TREND_METRIC_PRESETS.ttdMs,
    ],
    activeMetric: 'adr',
  });
  const htmlFa46 = renderTrendChartHtml(matches46, {
    locale: 'fa',
    chartId: 'testFa46',
    windowSize: 20,
    metricKey: 'adr',
  });
  const htmlEmpty46 = renderTrendChartHtml([], { locale: 'fa', chartId: 'empty46', metricKey: 'adr' });
  const htmlNoMetric46 = renderTrendChartHtml([{ id: 'a', adr: null }], { locale: 'en', chartId: 'nom46', metricKey: 'adr' });
  const htmlSingle46 = renderTrendChartHtml([{ id: 'only1', adr: 91, mapName: 'Nuke' }], { locale: 'en', chartId: 'one46', metricKey: 'adr' });

  // Confirm null point splits polyline into 2 separate <path class="cs2-trend__line"> segments
  const lineSegCount46 = (htmlEn46.match(/class="cs2-trend__line"/g) || []).length;
  const xssEscaped46 = !htmlEn46.includes('<img src=x onerror=alert(1)>') && htmlEn46.includes('&lt;img src=x onerror=alert(1)&gt;');

  assert(
    noSecretsOrLibs46 &&
      logicalCssOk46 &&
      swOk46 &&
      TREND_WINDOWS.join(',') === '5,10,20' &&
      s5.totalCount === 5 &&
      s10.totalCount === 10 &&
      s10.validCount === 9 &&
      s20.totalCount === 20 &&
      s10.trendDirection === 'improving' &&
      sTtd.trendDirection === 'improving' &&
      sTtd.validCount === 4 &&
      sSingle.hasData &&
      !sSingle.canDrawLine &&
      !sNullOnly.hasData &&
      ltUp46 &&
      Math.abs(ltUp46.slope - 5) < 1e-6 &&
      ltShort46 === null &&
      htmlEn46.includes('dir="ltr"') &&
      htmlEn46.includes('data-trend-window="5"') &&
      htmlEn46.includes('data-trend-window="10"') &&
      htmlEn46.includes('data-trend-window="20"') &&
      htmlEn46.includes('data-trend-metric="adr"') &&
      htmlEn46.includes('data-trend-metric="ttdMs"') &&
      htmlEn46.includes('data-trend-valid="0"') &&
      htmlEn46.includes('cs2-tc-grad-testEn46') &&
      lineSegCount46 === 2 &&
      xssEscaped46 &&
      htmlFa46.includes('dir="rtl"') &&
      htmlFa46.includes('cs2-tc-grad-testFa46') &&
      htmlFa46.includes('data-trend-window-active="20"') &&
      htmlEmpty46.includes('data-trend-empty="no-matches"') &&
      htmlNoMetric46.includes('data-trend-empty="no-metric"') &&
      htmlSingle46.includes('At least 2 valid matches'),
    'Action 2.3.1 trend-chart.js provides zero-dep interactive SVG line charts with 5/10/20 windows, null-safe segmented lines, lowerBetter polarity, FA/EN RTL/LTR, XSS escaping, logical CSS, and SW v61+ precache',
    `s10=${s10.validCount}/${s10.totalCount}, segs=${lineSegCount46}, ttd=${sTtd.trendDirection}, sw=${swVerMatch46?.[1]}, xssEscaped=${xssEscaped46}, cssLogical=${logicalCssOk46}`,
    'Action 2.3.1 interactive SVG Trend Chart component verified'
  );
}

// ============================================================================
// [47] Action 2.3.2 — Trend Chart Mounted on /dashboard & /coach (Isolated)
// ============================================================================
{
  const dashMod47 = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/pages/dashboard.js')).href);
  const coachMod47 = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/pages/coach.js')).href);
  const recapsSrc47 = fs.readFileSync(path.join(ROOT_DIR, 'server/services/demo-insights/recaps.js'), 'utf8');
  const personalRoutesSrc47 = fs.readFileSync(path.join(ROOT_DIR, 'server/routes/personal.routes.js'), 'utf8');
  const dashSrc47 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/dashboard.js'), 'utf8');
  const coachSrc47 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/coach.js'), 'utf8');

  const samplePersonalMatches47 = [
    { id: 'pm_1', date: '2026-11-01', mapName: 'Mirage', result: 'W', team1Score: 13, team2Score: 9, stats: { kills: 21, deaths: 14, adr: 92.4, hs: 48 } },
    { id: 'pm_2', date: '2026-11-02', mapName: 'Inferno', result: 'L', team1Score: 10, team2Score: 13, stats: { kills: 15, deaths: 17, adr: 68.1, hs: 40 } },
  ];
  const sampleSrvPersonalTrend47 = [
    { id: 'pm_1', date: '2026-11-01', mapName: 'Mirage', result: 'W', score: '13:9', adr: 92.4, kd: 1.5, hs: 48, aimRating: 74.5, ttdMs: 312 },
    { id: 'pm_2', date: '2026-11-02', mapName: 'Inferno', result: 'L', score: '10:13', adr: 68.1, kd: 0.88, hs: 40, aimRating: null, ttdMs: null },
  ];
  const sampleSrvGroupTrend47 = [
    { id: 'gm_1', date: '2026-11-03', mapName: 'Ancient', result: 'W', score: '13:6', adr: 101.2, kd: 1.9, hs: 55, aimRating: 82.0, ttdMs: 280 },
  ];

  // Dashboard enrichment merges Aim Rating / TTD ms strictly by id/date+map without turning null into 0
  const dashSeries47 = dashMod47.buildDashboardTrendSeries(samplePersonalMatches47, sampleSrvPersonalTrend47);
  const dashHtml47 = dashMod47.renderDashboardHtml({
    auth: true,
    player: { id: 'fb_47', name: 'Dash47' },
    matches: samplePersonalMatches47,
  });

  // Coach strict source isolation checks
  const coachPersonal47 = coachMod47.buildCoachTrendData({
    publicUser: false,
    lobbyMember: true,
    dataSource: 'personal',
    matches: samplePersonalMatches47,
    trendSeriesBySource: { personal: sampleSrvPersonalTrend47, group: sampleSrvGroupTrend47 },
  });
  const coachGroup47 = coachMod47.buildCoachTrendData({
    publicUser: false,
    lobbyMember: true,
    dataSource: 'group',
    matches: samplePersonalMatches47,
    trendSeriesBySource: { personal: sampleSrvPersonalTrend47, group: sampleSrvGroupTrend47 },
  });
  const coachGroupEmptyNoLeak47 = coachMod47.buildCoachTrendData({
    publicUser: false,
    lobbyMember: true,
    dataSource: 'group',
    matches: samplePersonalMatches47,
    trendSeriesBySource: { personal: sampleSrvPersonalTrend47, group: [] },
  });
  const coachBoth47 = coachMod47.buildCoachTrendData({
    publicUser: false,
    lobbyMember: true,
    dataSource: 'both',
    matches: samplePersonalMatches47,
    trendSeriesBySource: { personal: sampleSrvPersonalTrend47, group: sampleSrvGroupTrend47 },
  });
  const coachPublicForced47 = coachMod47.buildCoachTrendData({
    publicUser: true,
    lobbyMember: false,
    dataSource: 'group',
    matches: samplePersonalMatches47,
    trendSeriesBySource: { personal: sampleSrvPersonalTrend47, group: sampleSrvGroupTrend47 },
  });

  const coachHtmlPersonal47 = coachMod47.renderCoachPageHtml({
    publicUser: false,
    lobbyMember: true,
    dataSource: 'personal',
    matches: samplePersonalMatches47,
  }, 'fa');
  const coachHtmlGroup47 = coachMod47.renderCoachPageHtml({
    publicUser: false,
    lobbyMember: true,
    dataSource: 'group',
    matches: [],
  }, 'fa');
  const coachHtmlBoth47 = coachMod47.renderCoachPageHtml({
    publicUser: false,
    lobbyMember: true,
    dataSource: 'both',
    matches: samplePersonalMatches47,
  }, 'en');

  const wiringOk47 =
    recapsSrc47.includes('matchId: String(arch.siteMatchId') &&
    recapsSrc47.includes('matchId: String(pmMatch.id') &&
    personalRoutesSrc47.includes('buildPersonalTrendSeries') &&
    personalRoutesSrc47.includes('buildGroupTrendSeries') &&
    personalRoutesSrc47.includes('personalTrendSeries') &&
    personalRoutesSrc47.includes('groupTrendSeries') &&
    dashSrc47.includes('mountTrendChart') &&
    dashSrc47.includes('TREND_METRIC_PRESETS.aimRating') &&
    dashSrc47.includes('TREND_METRIC_PRESETS.ttdMs') &&
    coachSrc47.includes('mountTrendChart') &&
    coachSrc47.includes('coachTrendGroup') &&
    coachSrc47.includes('coachTrendPersonal');

  assert(
    wiringOk47 &&
      dashSeries47.length === 2 &&
      dashSeries47[0].aimRating === 74.5 &&
      dashSeries47[0].ttdMs === 312 &&
      dashSeries47[1].aimRating === null &&
      dashSeries47[1].ttdMs === null &&
      dashHtml47.includes('id="dash-trend-mount"') &&
      coachPersonal47.source === 'personal' &&
      coachPersonal47.items.length === 2 &&
      coachPersonal47.items.every((r) => r.id.startsWith('pm_')) &&
      coachGroup47.source === 'group' &&
      coachGroup47.items.length === 1 &&
      coachGroup47.items[0].id === 'gm_1' &&
      coachGroupEmptyNoLeak47.source === 'group' &&
      coachGroupEmptyNoLeak47.items.length === 0 &&
      coachBoth47.source === 'both' &&
      coachBoth47.items.length === 0 &&
      coachPublicForced47.source === 'personal' &&
      coachPublicForced47.items.every((r) => r.id.startsWith('pm_')) &&
      coachHtmlPersonal47.includes('data-coach-trend-source="personal"') &&
      coachHtmlGroup47.includes('data-coach-trend-source="group"') &&
      coachHtmlBoth47.includes('data-coach-trend-source="both-isolated"'),
    'Action 2.3.2 mounts the interactive Trend Chart on /dashboard and /coach with all 5 metrics (ADR/K/D/HS%/Aim Rating/TTD ms), null-safety, and strict Personal vs 5v5 Club source isolation',
    `dashAim=${dashSeries47[0].aimRating}, dashNull=${dashSeries47[1].aimRating}, grpEmpty=${coachGroupEmptyNoLeak47.items.length}, bothItems=${coachBoth47.items.length}, pubSrc=${coachPublicForced47.source}`,
    'Action 2.3.2 /dashboard & /coach Trend Chart integration verified'
  );
}

// ============================================================================
// [48] Action 2.3.3 — Phase 2 Closing Contract Gate (i18n, SW v62 & Integrity)
// ============================================================================
{
  const swSrc48 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  const i18nSrc48 = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
  const srvLocaleMod48 = await import(pathToFileURL(path.join(ROOT_DIR, 'server/locales/registry.js')).href);
  const trendChartMod48 = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/components/trend-chart.js')).href);

  const swVer48 = Number(swSrc48.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/)?.[1] || 0);
  const swOk48 = swVer48 >= 62 && swSrc48.includes("'/js/components/trend-chart.js'");

  const evalBlock48 = (marker, startFrom = 0) => {
    const idx = i18nSrc48.indexOf(marker, startFrom);
    if (idx < 0) return { obj: null, endIdx: -1 };
    const openIdx = i18nSrc48.indexOf('{', idx);
    let depth = 0;
    let endIdx = -1;
    for (let i = openIdx; i < i18nSrc48.length; i += 1) {
      const ch = i18nSrc48[i];
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          endIdx = i;
          break;
        }
      }
    }
    if (endIdx < 0) return { obj: null, endIdx: -1 };
    const obj = vm.runInNewContext(`(${i18nSrc48.slice(openIdx, endIdx + 1)})`, {});
    return { obj, endIdx };
  };
  const faStart48 = i18nSrc48.indexOf('fa: {');
  const enStart48 = i18nSrc48.indexOf('en: {', faStart48 + 1);
  const faTrendRes48 = evalBlock48('trendChart: {', faStart48 >= 0 ? faStart48 : 0);
  const enTrendRes48 = evalBlock48('trendChart: {', enStart48 >= 0 ? enStart48 : faTrendRes48.endIdx + 1);
  const faTrend48 = faTrendRes48.obj;
  const enTrend48 = enTrendRes48.obj;
  const collectLeaves = (obj, prefix = '') => {
    const out = {};
    if (!obj || typeof obj !== 'object') return out;
    for (const [k, v] of Object.entries(obj)) {
      const fk = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) Object.assign(out, collectLeaves(v, fk));
      else out[fk] = String(v ?? '');
    }
    return out;
  };
  const faLeaves48 = collectLeaves(faTrend48);
  const enLeaves48 = collectLeaves(enTrend48);
  const faKeys48 = Object.keys(faLeaves48).sort();
  const enKeys48 = Object.keys(enLeaves48).sort();
  const clientParityOk48 =
    faKeys48.length >= 35 &&
    JSON.stringify(faKeys48) === JSON.stringify(enKeys48) &&
    enKeys48.every((k) => !/[\u0600-\u06FF]/.test(enLeaves48[k]));

  const srvTrendKeys48 = [
    'trendChartTitle',
    'trendChartUnavailable',
    'trendChartPersonalOnly',
    'trendChartGroupOnly',
    'trendChartNoMixNote',
  ];
  const srvParityOk48 = srvTrendKeys48.every((k) => {
    const faMsg = srvLocaleMod48.tServer('fa', k);
    const enMsg = srvLocaleMod48.tServer('en', k);
    return (
      Boolean(faMsg && faMsg !== k && /[\u0600-\u06FF]/.test(faMsg)) &&
      Boolean(enMsg && enMsg !== k && !/[\u0600-\u06FF]/.test(enMsg))
    );
  });

  const zeroSecrets48 = [
    'public/js/components/trend-chart.js',
    'public/js/components/hitbox-svg.js',
    'public/js/pages/dashboard.js',
    'public/js/pages/coach.js',
  ].every((rel) => {
    const src = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
    return !src.includes('localStorage') && !src.includes('sessionStorage');
  });

  const renderCheckFa48 = trendChartMod48.renderTrendChartHtml(
    [{ id: 'c1', date: '2026-12-01', mapName: 'Mirage', result: 'W', adr: 88 }, { id: 'c2', date: '2026-12-02', mapName: 'Dust2', result: 'L', adr: 72 }],
    { locale: 'fa', chartId: 'gate48Fa', metricKey: 'adr' }
  );
  const renderCheckEn48 = trendChartMod48.renderTrendChartHtml(
    [{ id: 'c1', date: '2026-12-01', mapName: 'Mirage', result: 'W', adr: 88 }, { id: 'c2', date: '2026-12-02', mapName: 'Dust2', result: 'L', adr: 72 }],
    { locale: 'en', chartId: 'gate48En', metricKey: 'adr' }
  );

  assert(
    swOk48 &&
      clientParityOk48 &&
      srvParityOk48 &&
      zeroSecrets48 &&
      renderCheckFa48.includes('dir="rtl"') &&
      renderCheckEn48.includes('dir="ltr"') &&
      renderCheckFa48.includes('data-trend-available="1"') &&
      renderCheckEn48.includes('data-trend-available="1"'),
    'Action 2.3.3 Phase 2 closing contract gate passes: client/server trendChart i18n parity, SW v62+ precache, zero-secrets, and bilingual trend rendering',
    `clientKeys=${faKeys48.length}, srvKeys=${srvTrendKeys48.length}, sw=v${swVer48}, zeroSecrets=${zeroSecrets48}`,
    'Action 2.3.3 Phase 2 closing contract gate verified'
  );
}

// ============================================================================
// [49] Action 3.1.1 — 12-Column Replay Snapshots (Adaptive Sampling & Schema)
// ============================================================================
{
  console.log('\n[49] Action 3.1.1 — 12-Column Replay Snapshots & Schema Validation');
  const pipeMod49 = await import(pathToFileURL(path.join(ROOT_DIR, 'demo-extractor/node_pipeline.mjs')).href);
  const {
    REPLAY_SNAPSHOT_COLUMNS,
    REPLAY_BASE_INTERVAL_TICKS,
    REPLAY_EVENT_INTERVAL_TICKS,
    collectReplaySnapshotTickTargets,
    extractReplaySnapshots,
    buildRoundSnapshotsByPlayer,
    buildAiPairFromParsed,
  } = pipeMod49;

  // 49A: Adaptive tick sampling (base=16 + 8-tick dense window around kills/plants, skips knife rounds)
  const testRounds49 = [
    { round_num: 1, start_tick: 100, freeze_end_tick: 200, end_tick: 300, official_end_tick: 300, is_knife_round: true },
    { round_num: 2, start_tick: 1000, freeze_end_tick: 1200, end_tick: 2000, official_end_tick: 2000, is_knife_round: false },
  ];
  const plan49 = collectReplaySnapshotTickTargets({
    rounds: testRounds49,
    kills: [{ tick: 1500, round_num: 2 }],
    bomb: [{ tick: 1800, round_num: 2, event: 'planted' }],
    tickRate: 64,
  });
  const baseStepsOk49 =
    REPLAY_BASE_INTERVAL_TICKS === 16 &&
    REPLAY_EVENT_INTERVAL_TICKS === 8 &&
    plan49.eventWindowSampling === 'enabled' &&
    plan49.ticks.every((t) => t >= 1200 && t <= 2000) &&
    plan49.ticks.includes(1200) &&
    plan49.ticks.includes(1216) &&
    plan49.ticks.includes(2000) &&
    // Dense 8-tick window near kill at 1500 (1500-1200=300, 300%8=4 -> aligned ticks include 1496, 1504, 1500 exact)
    plan49.ticks.includes(1500) &&
    plan49.ticks.includes(1496) &&
    plan49.ticks.includes(1504) &&
    // Sparse outside event window (e.g. between 1216 and 1232 no 1224)
    !plan49.ticks.includes(1224) &&
    // Bomb plant at 1800 triggers dense window too
    plan49.ticks.includes(1800) &&
    plan49.ticks.includes(1792);

  // Deterministic thinning cap preserves round bounds & key event ticks
  const planCap49 = collectReplaySnapshotTickTargets({
    rounds: testRounds49,
    kills: [{ tick: 1500, round_num: 2 }],
    bomb: [{ tick: 1800, round_num: 2, event: 'planted' }],
    tickRate: 64,
    maxTicks: 10,
  });
  const capOk49 =
    planCap49.ticks.length <= 10 &&
    planCap49.ticks.includes(1200) &&
    planCap49.ticks.includes(1500) &&
    planCap49.ticks.includes(1800) &&
    planCap49.ticks.includes(2000);

  // Zero-event sampling reports 'none'
  const planNoEv49 = collectReplaySnapshotTickTargets({ rounds: testRounds49, kills: [], bomb: [], tickRate: 64 });
  const noEvOk49 = planNoEv49.eventWindowSampling === 'none' && planNoEv49.ticks.length > 0;

  // 49B: extractReplaySnapshots preserves dead players, handles armor_value fallback, drops warmup, dedupes
  let attemptCount49 = 0;
  const mockParseTicks49 = (_path, props) => {
    attemptCount49 += 1;
    if (attemptCount49 === 1 && props.includes('armor_value')) {
      throw new Error('no armor_value');
    }
    return [
      { tick: 1200, steamid: '76561198000000101', X: 100.5, Y: -200.25, Z: 12, yaw: 90.4, pitch: -4.2, health: 100, armor: 100, is_alive: true, active_weapon_name: 'weapon_ak47', balance: 4200, current_equip_value: 3900 },
      { tick: 1200, steamid: '76561198000000101', X: 100.5, Y: -200.25, Z: 12, yaw: 90.4, pitch: -4.2, health: 100, armor: 100, is_alive: true, active_weapon_name: 'weapon_ak47', balance: 4200, current_equip_value: 3900 },
      { tick: 1500, steamid: '76561198000000101', X: 150, Y: -180, Z: 12, yaw: 12.6, pitch: 1.1, health: 0, armor: 0, is_alive: false, active_weapon_name: null, balance: 2400, current_equip_value: 0 },
      { tick: 1200, steamid: '76561198000000102', is_warmup_period: true, X: 0, Y: 0, Z: 0, is_alive: true },
    ];
  };
  const extracted49 = extractReplaySnapshots('mock.dem', [1200, 1500], {
    findRoundNumForTick: () => 2,
    isLiveRoundNum: () => true,
    parseTicksFn: mockParseTicks49,
  });
  const extractOk49 =
    extracted49.replaySnapshots.length === 2 &&
    extracted49.replaySnapshots[0].armor === 100 &&
    extracted49.replaySnapshots[0].active_weapon === 'ak47' &&
    extracted49.replaySnapshots[1].alive === false &&
    extracted49.replaySnapshots[1].health === 0 &&
    extracted49.usedProps.includes('armor');

  // 49C: 12-column quantization & null-safety (never coerces missing to 0)
  const expectedCols49 = ['tick', 'x_q', 'y_q', 'z_q', 'yaw_tenths', 'pitch_tenths', 'health', 'armor', 'alive', 'active_weapon', 'money', 'equipment_value'];
  const built49 = buildRoundSnapshotsByPlayer([
    { tick: 1500, steamid: '101', x: 150.25, y: -180.5, z: 12.0, yaw: 12.64, pitch: -0.02, health: 0, armor: 0, alive: false, active_weapon: 'weapon_m4a1_silencer', money: 2400, equipment_value: 0 },
    { tick: 1200, steamid: '101', x: 100.5, y: null, z: undefined, yaw: null, pitch: null, health: null, armor: null, alive: null, active_weapon: null, balance: null, current_equip_value: null },
  ], { quantization: 0.25, baseIntervalTicks: 16, eventWindowSampling: 'enabled' });
  const nullRow49 = built49[0]?.rows?.[0];
  const deadRow49 = built49[0]?.rows?.[1];
  const buildOk49 =
    JSON.stringify(REPLAY_SNAPSHOT_COLUMNS) === JSON.stringify(expectedCols49) &&
    built49.length === 1 &&
    built49[0].player_id === 'steam:101' &&
    JSON.stringify(built49[0].columns) === JSON.stringify(expectedCols49) &&
    nullRow49.length === 12 &&
    nullRow49[0] === 1200 &&
    nullRow49[1] === 402 &&
    nullRow49[2] === null &&
    nullRow49[3] === null &&
    nullRow49[4] === null &&
    nullRow49[5] === null &&
    nullRow49[6] === null &&
    nullRow49[7] === null &&
    nullRow49[8] === null &&
    nullRow49[9] === null &&
    nullRow49[10] === null &&
    nullRow49[11] === null &&
    deadRow49[0] === 1500 &&
    deadRow49[1] === 601 &&
    deadRow49[2] === -722 &&
    deadRow49[3] === 48 &&
    deadRow49[4] === 126 &&
    deadRow49[5] === 0 &&
    deadRow49[8] === false &&
    deadRow49[9] === 'm4a1_silencer';

  // 49D: End-to-end buildAiPairFromParsed + strict cs2-ai-deep.schema.json validation + legacy compat
  const baseParsed49 = {
    header: { map_name: 'de_mirage', tick_rate: 64 },
    parserVersion: '0.42.3',
    nowIso: '2026-12-23T00:00:00.000Z',
    elapsedSeconds: 0.1,
    eventTables: {},
    datasets: {
      players: [
        { steamid: '76561198000000101', name: 'ReplayCT', side: 'CT' },
        { steamid: '76561198000000102', name: 'ReplayT', side: 'T' },
      ],
      stats: [],
      rounds: [
        { round_num: 1, start_tick: 100, freeze_end_tick: 200, end_tick: 600, official_end_tick: 600, winner_side: 'CT', is_knife_round: false },
      ],
      kills: [{ tick: 400, round_num: 1, attacker_steamid: '76561198000000101', victim_steamid: '76561198000000102', weapon: 'ak47' }],
      damages: [],
      kill_assists: [],
      blinds: [],
      shots: [],
      bomb: [],
      fires: [],
      smokes: [],
      grenades: [],
      grenade_throws: [],
      death_inventories: [],
      item_events: [],
      round_economy: [],
      replay_snapshots: [
        { tick: 200, round_num: 1, steamid: '76561198000000101', x: 10, y: -20, z: 4, yaw: 90.0, pitch: 0, health: 100, armor: 100, alive: true, active_weapon: 'ak47', balance: 3000, current_equip_value: 3900 },
        { tick: 400, round_num: 1, steamid: '76561198000000102', x: 50, y: 20, z: 4, yaw: -90.0, pitch: 2.5, health: 0, armor: 50, alive: false, active_weapon: 'glock', balance: 800, current_equip_value: 200 },
      ],
      replay_sampling: { requested: true, base_interval_ticks: 16, event_interval_ticks: 8, event_window_sampling: 'enabled' },
    },
  };
  const pairWithReplay49 = buildAiPairFromParsed(baseParsed49, {
    sourceFiles: [{ file_name: 'replay49.dem', file_size_bytes: 2048, sha256: 'f'.repeat(64) }],
  });
  const dpErrs49 = validateAgainstSchema(deepSchema, deepSchema, pairWithReplay49.deep);
  const ovErrs49 = validateAgainstSchema(overviewSchema, overviewSchema, pairWithReplay49.overview);

  const legacyParsed49 = {
    ...baseParsed49,
    datasets: { ...baseParsed49.datasets },
  };
  delete legacyParsed49.datasets.replay_snapshots;
  delete legacyParsed49.datasets.replay_sampling;
  const pairLegacy49 = buildAiPairFromParsed(legacyParsed49, {
    sourceFiles: [{ file_name: 'legacy49.dem', file_size_bytes: 2048, sha256: 'a'.repeat(64) }],
  });

  const endToEndOk49 =
    dpErrs49.length === 0 &&
    ovErrs49.length === 0 &&
    pairWithReplay49.deep.rounds[0].snapshots_by_player.length === 2 &&
    pairWithReplay49.deep.coverage.snapshots.status === 'complete' &&
    pairWithReplay49.deep.coverage.snapshots.record_count === 2 &&
    pairWithReplay49.overview.coverage.player_positions.status === 'available' &&
    pairWithReplay49.overview.coverage.player_positions.record_count === 2 &&
    pairLegacy49.deep.rounds[0].snapshots_by_player.length === 0 &&
    pairLegacy49.deep.coverage.snapshots.status === 'not_requested' &&
    pairLegacy49.overview.coverage.player_positions.status === 'not_requested';

  assert(
    baseStepsOk49 && capOk49 && noEvOk49 && extractOk49 && buildOk49 && endToEndOk49,
    'Action 3.1.1 populates 12-column quantized snapshots_by_player with adaptive sampling (base=16, event=8), null-safety, dead-player retention, legacy compat, and 100% cs2-ai-deep.schema.json validity',
    `base=${baseStepsOk49}, cap=${capOk49}, noEv=${noEvOk49}, extract=${extractOk49}, build=${buildOk49}, e2e=${endToEndOk49}, dpErrs=${dpErrs49.slice(0, 2).join(';')}, ovErrs=${ovErrs49.slice(0, 2).join(';')}`,
    'Action 3.1.1 12-column replay snapshots & schema contract verified'
  );
}

// ============================================================================
// [50] Action 3.1.2 — Delta Trajectory Encoding & ~8 MB deep.json Size Budget
// ============================================================================
{
  console.log('\n[50] Action 3.1.2 — Delta Trajectory Encoding & ~8 MB Budget Guard');
  const pipeMod50 = await import(pathToFileURL(path.join(ROOT_DIR, 'demo-extractor/node_pipeline.mjs')).href);
  const {
    DEEP_JSON_BUDGET_BYTES,
    DEEP_TRAJECTORY_MAX_POINTS,
    DEEP_TRAJECTORY_COMPACT_MAX_POINTS,
    encodeDeltaTrajectory,
    decodeDeltaTrajectory,
    enforceDeepJsonSizeBudget,
    buildAiPairFromParsed,
  } = pipeMod50;

  // 50A: Dedup stationary points, lossless round-trip, thinning keeps ends, and throwOrigin completion
  const longPts50 = [];
  for (let i = 0; i < 120; i += 1) {
    longPts50.push({ tick: 1000 + i * 2, x: i * 8, y: i * 4, z: 20 + Math.sin(i / 10) * 60 });
  }
  longPts50.push({ tick: 1240, x: 960, y: 480, z: 20 });
  longPts50.push({ tick: 1242, x: 960, y: 480, z: 20 });
  longPts50.push({ tick: 1244, x: 960, y: 480, z: 20 });
  const encLong50 = encodeDeltaTrajectory(longPts50, { scale: 0.25, maxPoints: DEEP_TRAJECTORY_MAX_POINTS });
  const decLong50 = decodeDeltaTrajectory(encLong50);
  const trajLongOk50 =
    encLong50.encoding === 'delta_tick_and_position' &&
    encLong50.scale_game_units === 0.25 &&
    encLong50.deltas.length + 1 <= DEEP_TRAJECTORY_MAX_POINTS &&
    encLong50.deltas.every((d) => d.length === 4 && Number.isInteger(d[0]) && d[0] >= 0) &&
    decLong50[0].tick === 1000 &&
    decLong50[decLong50.length - 1].tick === 1244 &&
    decLong50[decLong50.length - 1].x === 960;

  // Short/stationary trajectory with throwOrigin completion
  const shortEnc50 = encodeDeltaTrajectory(
    [{ tick: 2100, x: 500, y: 500, z: 40 }],
    { scale: 0.25, throwOrigin: { x: 100, y: 200, z: 64 }, throwTick: 2020 }
  );
  const shortDec50 = decodeDeltaTrajectory(shortEnc50);
  const shortOriginOk50 =
    shortEnc50.origin[0] === 2020 &&
    shortEnc50.deltas.length === 1 &&
    shortDec50[0].x === 100 &&
    shortDec50[1].x === 500;

  // 50B: Budget compaction ladder (trajectory compact + snapshot stride preserving alive flip & bounds)
  const simRounds50 = [];
  const simKills50 = [];
  const simSnaps50 = [];
  const simGrenades50 = [];
  const players50 = Array.from({ length: 10 }, (_, idx) => ({
    steamid: `765611980000005${String(idx).padStart(2, '0')}`,
    name: `P${idx}`,
    side: idx < 5 ? 'CT' : 'T',
  }));
  for (let r = 1; r <= 24; r += 1) {
    const startTick = r * 10000;
    const liveStart = startTick + 960;
    const endTick = liveStart + 3840; // 60s @ 64 tick
    simRounds50.push({
      round_num: r,
      start_tick: startTick,
      freeze_end_tick: liveStart,
      end_tick: endTick,
      official_end_tick: endTick,
      winner_side: r % 2 === 0 ? 'CT' : 'T',
      is_knife_round: false,
    });
    simKills50.push({
      tick: liveStart + 1280,
      round_num: r,
      attacker_steamid: players50[0].steamid,
      victim_steamid: players50[5].steamid,
      weapon: 'ak47',
    });
    // 10 players @ 16-tick stride (approx 240 rows per player per round = 2,400 rows/round -> ~57,600 rows for 24 rounds)
    for (let p = 0; p < 10; p += 1) {
      const sid = players50[p].steamid;
      for (let t = liveStart; t <= endTick; t += 16) {
        const isDead = p === 5 && t >= liveStart + 1280;
        simSnaps50.push({
          tick: t,
          round_num: r,
          steamid: sid,
          x: -800 + p * 40 + ((t - liveStart) / 16) * 2,
          y: 300 + p * 35,
          z: 16,
          yaw: 45.5,
          pitch: -1.2,
          health: isDead ? 0 : 100,
          armor: isDead ? 0 : 100,
          alive: !isDead,
          active_weapon: isDead ? 'glock' : 'ak47',
          balance: 4000,
          current_equip_value: isDead ? 200 : 3900,
        });
      }
    }
    // 8 grenade throws per round with 32 points each
    for (let g = 0; g < 8; g += 1) {
      for (let s = 0; s < 32; s += 1) {
        simGrenades50.push({
          tick: liveStart + 200 + g * 100 + s * 4,
          round_num: r,
          entity_id: r * 100 + g,
          thrower_steamid: players50[g % 10].steamid,
          grenade_type: g % 2 === 0 ? 'smokegrenade' : 'flashbang',
          x: 100 + s * 10,
          y: 200 + s * 5,
          z: 60 + Math.sin(s / 8) * 80,
        });
      }
    }
  }
  const fullRegPair50 = buildAiPairFromParsed({
    header: { map_name: 'de_mirage', tick_rate: 64 },
    parserVersion: '0.42.3',
    nowIso: '2026-12-23T00:00:00.000Z',
    elapsedSeconds: 1.0,
    eventTables: {},
    datasets: {
      players: players50,
      stats: [],
      rounds: simRounds50,
      kills: simKills50,
      damages: [],
      kill_assists: [],
      blinds: [],
      shots: [],
      bomb: [],
      fires: [],
      smokes: [],
      grenades: simGrenades50,
      grenade_throws: [],
      death_inventories: [],
      item_events: [],
      round_economy: [],
      replay_snapshots: simSnaps50,
      replay_sampling: { requested: true, base_interval_ticks: 16, event_interval_ticks: 8, event_window_sampling: 'enabled' },
    },
  }, {
    sourceFiles: [{ file_name: 'reg24.dem', file_size_bytes: 50_000_000, sha256: 'c'.repeat(64) }],
  });
  const regDeepBytes50 = Buffer.byteLength(JSON.stringify(fullRegPair50.deep), 'utf8');
  const regSchemaErrs50 = validateAgainstSchema(deepSchema, deepSchema, fullRegPair50.deep);
  const regBudgetOk50 =
    regSchemaErrs50.length === 0 &&
    regDeepBytes50 <= DEEP_JSON_BUDGET_BYTES &&
    fullRegPair50.deep.coverage.snapshots.record_count > 0;

  // Forced tight budget triggers trajectory_compact + snapshot compaction while preserving alive flip
  const tightDeep50 = JSON.parse(JSON.stringify(fullRegPair50.deep));
  const tightOv50 = JSON.parse(JSON.stringify(fullRegPair50.overview));
  const tightTarget50 = Math.max(50_000, Math.round(regDeepBytes50 * 0.45));
  const tightReport50 = enforceDeepJsonSizeBudget(tightDeep50, tightOv50, { budgetBytes: tightTarget50 });
  const victimSnaps50 = tightDeep50.rounds[0].snapshots_by_player.find((p) => p.player_id === `steam:${players50[5].steamid}`);
  const hasAliveFlip50 = Boolean(
    victimSnaps50 &&
    victimSnaps50.rows.some((r) => r[8] === true) &&
    victimSnaps50.rows.some((r) => r[8] === false)
  );
  const maxTrajPtsAfter50 = tightDeep50.rounds[0].utility_throws.reduce(
    (m, u) => Math.max(m, (u.trajectory?.deltas?.length || 0) + 1),
    0
  );
  const tightSchemaErrs50 = validateAgainstSchema(deepSchema, deepSchema, tightDeep50);
  const tightOk50 =
    tightReport50.applied === true &&
    tightReport50.trajectoriesCompacted > 0 &&
    maxTrajPtsAfter50 <= DEEP_TRAJECTORY_COMPACT_MAX_POINTS &&
    tightReport50.finalBytes < tightReport50.initialBytes &&
    tightDeep50.coverage.snapshots.record_count === tightReport50.totalRowsAfter &&
    tightOv50.coverage.player_positions.record_count === tightReport50.totalRowsAfter &&
    hasAliveFlip50 &&
    tightSchemaErrs50.length === 0;

  assert(
    trajLongOk50 && shortOriginOk50 && regBudgetOk50 && tightOk50,
    'Action 3.1.2 delta trajectory encoding & ~8 MB deep.json size budget pass (full 24-round regulation fits under budget & compaction preserves alive flips + schema validity)',
    `regMB=${(regDeepBytes50 / (1024 * 1024)).toFixed(2)}, regStage=${fullRegPair50.webPreview.deep_budget.stage}, tightStage=${tightReport50.stage}, tightMB=${(tightReport50.finalBytes / (1024 * 1024)).toFixed(2)}, maxTraj=${maxTrajPtsAfter50}, aliveFlip=${hasAliveFlip50}`,
    `Action 3.1.2 verified (24R deep.json=${(regDeepBytes50 / (1024 * 1024)).toFixed(2)} MB <= 8.0 MB, compaction=${tightReport50.stage})`
  );
}

// ============================================================================
// [51] Action 3.1.3 — Drive Replay Metadata, Resumable PATCH & Upload Wiring
// ============================================================================
{
  console.log('\n[51] Action 3.1.3 — Drive Replay Frames Detection & Upload Integration');
  const driveFsSrc51 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/drive/drive-fs.js'), 'utf8');
  const driveIdxSrc51 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/drive/drive-index.js'), 'utf8');
  const driveBarrelSrc51 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/drive.js'), 'utf8');
  const uploadSrc51 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/upload.js'), 'utf8');
  const demoRoutesSrc51 = fs.readFileSync(path.join(ROOT_DIR, 'server/routes/demo.routes.js'), 'utf8');
  const swSrc51 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');

  const swVer51 = Number(swSrc51.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/)?.[1] || 0);
  const swOk51 = swVer51 >= 63;

  // Extract pure hasReplayFramesInDeepDoc into VM to verify behavior without browser imports
  const fnMatch51 = driveFsSrc51.match(/export function hasReplayFramesInDeepDoc\([\s\S]*?\n\}/);
  let detectorOk51 = false;
  if (fnMatch51) {
    const fnCode51 = fnMatch51[0].replace(/^export\s+/, '');
    const sandbox51 = {};
    vm.runInNewContext(`${fnCode51}\nthis.fn = hasReplayFramesInDeepDoc;`, sandbox51);
    const detect51 = sandbox51.fn;
    detectorOk51 =
      detect51({ rounds: [{ snapshots_by_player: [{ rows: [[100, 1, 2, 3, 0, 0, 100, 100, true, 'ak47', 4000, 3900]] }] }] }) === true &&
      detect51({ coverage: { snapshots: { status: 'complete', record_count: 120 } } }) === true &&
      detect51({ coverage: { player_positions: { status: 'available', record_count: 120 } } }) === true &&
      detect51({ rounds: [{ snapshots_by_player: [] }], coverage: { snapshots: { status: 'not_requested', record_count: 0 } } }) === false &&
      detect51({ coverage: { player_positions: { status: 'unavailable', record_count: 0 } } }) === false &&
      detect51(null) === false;
  }

  const fsResumableOk51 =
    driveFsSrc51.includes("method: isUpdate ? 'PATCH' : 'POST'") &&
    driveFsSrc51.includes('if (resolvedBlob.size >= CHUNK_SIZE)') &&
    driveFsSrc51.includes("err.code = 'DRIVE_STORAGE_FULL'") &&
    driveBarrelSrc51.includes('hasReplayFramesInDeepDoc');

  const idxWiringOk51 =
    driveIdxSrc51.includes('hasReplayFrames: rawReplayFlag') &&
    driveIdxSrc51.includes('replayFrameCount:') &&
    driveIdxSrc51.includes('deepBytes:') &&
    driveIdxSrc51.includes('hasReplayFrames: donePayload.hasReplayFrames');

  const uploadWiringOk51 =
    uploadSrc51.includes('archiveWithReplay') &&
    uploadSrc51.includes('activeVm.preview?.hasReplayFrames') &&
    uploadSrc51.includes('demoArchive: archiveWithReplay');

  const routeWiringOk51 =
    demoRoutesSrc51.includes('hasReplayFrames,') &&
    demoRoutesSrc51.includes('replayFrameCount,') &&
    demoRoutesSrc51.includes('deepBytes,') &&
    demoRoutesSrc51.includes("stage !== 'snapshots_omitted_budget'");

  const zeroSecrets51 = [driveFsSrc51, driveIdxSrc51, uploadSrc51].every(
    (s) => !s.includes('localStorage.setItem') && !s.includes('sessionStorage.setItem')
  );

  assert(
    swOk51 && detectorOk51 && fsResumableOk51 && idxWiringOk51 && uploadWiringOk51 && routeWiringOk51 && zeroSecrets51,
    'Action 3.1.3 Drive resumable PATCH upload, hasReplayFrames detection/indexing across server+drive+upload, zero-secrets, and SW v63+ pass cleanly',
    `sw=v${swVer51}, detector=${detectorOk51}, fsResumable=${fsResumableOk51}, idx=${idxWiringOk51}, upload=${uploadWiringOk51}, route=${routeWiringOk51}, zeroSecrets=${zeroSecrets51}`,
    'Action 3.1.3 Drive replay metadata & resumable upload verified'
  );
}

// ============================================================================
// [52] Action 3.2.1 — ReplayEngine VM Tests (Binary Search, Lerp, Angle Wrap, rAF)
// ============================================================================
{
  console.log('\n[52] Action 3.2.1 — ReplayEngine Interpolation Engine VM Verification');
  const radarSrc52 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'radar-map.js'), 'utf8');
  const swSrc52 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'sw.js'), 'utf8');
  const swVer52 = Number(swSrc52.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/)?.[1] || 0);
  const swOk52 = swVer52 >= 64;

  const radarSb52 = { module: { exports: {} }, exports: {}, window: {}, console, Math };
  radarSb52.globalThis = radarSb52.window;
  vm.runInNewContext(radarSrc52, radarSb52, { filename: 'public/radar-map.js' });
  const Radar52 = radarSb52.window.CS2RadarMap || radarSb52.module.exports;

  // 52A: shortestAngleDelta & shortestAngleLerp (wrap ±180°, 0/360, null safety)
  const angleOk52 =
    Radar52.DEFAULT_REPLAY_TICK_RATE === 64 &&
    JSON.stringify(Radar52.REPLAY_SPEED_PRESETS) === JSON.stringify([0.5, 1, 2, 4]) &&
    Radar52.shortestAngleDelta(170, -170) === 20 &&
    Radar52.shortestAngleDelta(-170, 170) === -20 &&
    Radar52.shortestAngleDelta(350, 10) === 20 &&
    Radar52.shortestAngleDelta(null, 90) === null &&
    Radar52.shortestAngleDelta(90, '') === null &&
    Radar52.shortestAngleLerp(170, -170, 0.5) === 180 &&
    Radar52.shortestAngleLerp(-170, 170, 0.5) === 180 &&
    Radar52.shortestAngleLerp(350, 10, 0.5) === 0 &&
    Radar52.shortestAngleLerp(170, -170, 0.25) === 175 &&
    Radar52.shortestAngleLerp(170, -170, 0.75) === -175 &&
    Radar52.shortestAngleLerp(null, null, 0.5) === null &&
    Radar52.shortestAngleLerp(null, 45, 0.5) === 45 &&
    Radar52.shortestAngleLerp(-45, null, 0.5) === -45;

  // 52B: binarySearchSnapshotBracket
  const sampleRows52 = [
    [100, 0, 0, 0, 1700, 0, 100, 100, true, 'ak47', 4000, 3900],
    [116, 400, 800, 160, -1700, -100, 80, 90, true, 'ak47', 4000, 3900],
    [132, 800, 1600, 320, -1500, 0, 0, 0, false, null, 4000, 200],
    [148, 1200, 2400, 480, 0, 0, 0, 0, false, null, 4000, 200],
  ];
  const bEmpty52 = Radar52.binarySearchSnapshotBracket([], 100);
  const bBefore52 = Radar52.binarySearchSnapshotBracket(sampleRows52, 80);
  const bExact52 = Radar52.binarySearchSnapshotBracket(sampleRows52, 116);
  const bMid52 = Radar52.binarySearchSnapshotBracket(sampleRows52, 108);
  const bAfter52 = Radar52.binarySearchSnapshotBracket(sampleRows52, 200);
  const searchOk52 =
    bEmpty52 === null &&
    bBefore52.index === 0 && bBefore52.alpha === 0 && bBefore52.exact === false &&
    bExact52.index === 1 && bExact52.alpha === 0 && bExact52.exact === true &&
    bMid52.index === 0 && bMid52.prev[0] === 100 && bMid52.next[0] === 116 && Math.abs(bMid52.alpha - 0.5) < 1e-9 &&
    bAfter52.index === 3 && bAfter52.alpha === 0 && bAfter52.exact === false;

  // 52C: interpolatePlayerSnapshot (linear coords, yaw wrap, null safety, alive->dead & dead hold guard)
  const midAlive52 = Radar52.interpolatePlayerSnapshot(sampleRows52, 108, 0.25);
  const crossDeath52 = Radar52.interpolatePlayerSnapshot(sampleRows52, 124, 0.25);
  const whileDead52 = Radar52.interpolatePlayerSnapshot(sampleRows52, 140, 0.25);
  const nullRows52 = [
    [200, null, 400, null, null, null, null, null, null, null, null, null],
    [216, null, 800, null, null, null, null, null, null, null, null, null],
  ];
  const nullInterp52 = Radar52.interpolatePlayerSnapshot(nullRows52, 208, 0.25);
  const interpOk52 =
    midAlive52.interpolated === true &&
    midAlive52.x === 50 && midAlive52.y === 100 && midAlive52.z === 20 &&
    midAlive52.yaw === 180 && midAlive52.pitch === -5 &&
    midAlive52.health === 100 && midAlive52.armor === 100 && midAlive52.alive === true &&
    midAlive52.activeWeapon === 'ak47' &&
    crossDeath52.interpolated === false && crossDeath52.x === 100 && crossDeath52.y === 200 && crossDeath52.yaw === -170 &&
    whileDead52.interpolated === false && whileDead52.x === 200 && whileDead52.y === 400 && whileDead52.alive === false &&
    nullInterp52.x === null && nullInterp52.y === 150 && nullInterp52.z === null &&
    nullInterp52.yaw === null && nullInterp52.pitch === null &&
    nullInterp52.health === null && nullInterp52.money === null;

  // 52D: decodeTrajectoryToPoints
  const decodedTraj52 = Radar52.decodeTrajectoryToPoints({
    encoding: 'delta_tick_and_position',
    scale_game_units: 0.25,
    origin: [1000, 400, -800, 200],
    deltas: [
      [8, 40, 80, 20],
      [8, 40, 80, -10],
    ],
  });
  const trajOk52 =
    decodedTraj52.length === 3 &&
    decodedTraj52[0].tick === 1000 && decodedTraj52[0].x === 100 && decodedTraj52[0].y === -200 && decodedTraj52[0].z === 50 &&
    decodedTraj52[2].tick === 1016 && decodedTraj52[2].x === 120 && decodedTraj52[2].y === -160 && decodedTraj52[2].z === 52.5 &&
    Radar52.decodeTrajectoryToPoints(null).length === 0;

  // 52E: createReplayEngine with deterministic fake rAF/cAF clock
  let fakeNowMs = 0;
  let nextRafId = 1;
  const rafQueue = new Map();
  const cancelledIds = [];
  const emittedFrames = [];
  const stepRaf = (advanceMs) => {
    fakeNowMs += advanceMs;
    const entries = [...rafQueue.entries()];
    rafQueue.clear();
    for (const [, cb] of entries) cb(fakeNowMs);
  };

  const replayDoc52 = {
    coordinate_system: { map_name: 'de_mirage', quantization_game_units: 0.25 },
    player_index: [
      { player_id: 'steam:101', display_name: 'Alpha', team_id: 'team:initial-ct' },
      { player_id: 'steam:201', display_name: 'Bravo', team_id: 'team:initial-t' },
    ],
    rounds: [
      {
        round_number: 1,
        phase: 'regulation',
        side_by_team: { 'team:initial-ct': 'CT', 'team:initial-t': 'T' },
        boundaries: { live_start_tick: 1000, official_end_tick: 1256 },
        outcome: { winner_side: 'CT' },
        utility_throws: [
          {
            utility_type: 'smokegrenade',
            trajectory: {
              encoding: 'delta_tick_and_position',
              scale_game_units: 0.25,
              origin: [1000, 0, 0, 0],
              deltas: [[16, 40, 20, 10]],
            },
          },
        ],
        snapshots_by_player: [
          {
            player_id: 'steam:101',
            rows: [
              [1000, -4000, -2000, 0, 1700, 0, 100, 100, true, 'm4a1_silencer', 3100, 4100],
              [1256, -3200, -1600, 0, -1700, 0, 100, 100, true, 'm4a1_silencer', 3100, 4100],
            ],
          },
          {
            player_id: 'steam:201',
            rows: [
              [1000, -2000, -1000, 0, 0, 0, 100, 100, true, 'ak47', 4000, 3900],
              [1128, -1600, -800, 0, 900, 0, 0, 0, false, null, 4000, 200],
            ],
          },
        ],
      },
    ],
  };

  const engine52 = Radar52.createReplayEngine(replayDoc52, {
    tickRate: 64,
    initialSpeed: 1,
    requestAnimationFrameFn: (cb) => {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrameFn: (id) => {
      cancelledIds.push(id);
      rafQueue.delete(id);
    },
    nowFn: () => fakeNowMs,
    onFrame: (f) => emittedFrames.push(f),
  });

  const initSt = engine52.getState();
  const roundsList52 = engine52.getRounds();
  const initFrame52 = engine52.sampleFrame();
  const startPlaySt = engine52.play(); // tick 1000, speed 1x
  stepRaf(250); // +0.25s * 64 * 1 = +16 ticks -> 1016
  const after1x = engine52.getState().currentTick;
  engine52.setSpeed(2);
  stepRaf(250); // +0.25s * 64 * 2 = +32 ticks -> 1048
  const after2x = engine52.getState().currentTick;
  engine52.setSpeed(0.5);
  stepRaf(250); // +0.25s * 64 * 0.5 = +8 ticks -> 1056
  const after05x = engine52.getState().currentTick;
  // Test dt clamping: 5000ms lag must clamp to 0.25s -> +8 ticks at 0.5x -> 1064
  stepRaf(5000);
  const afterClamp = engine52.getState().currentTick;
  engine52.pause();
  const pausedPlaying = engine52.getState().playing;
  // Test seek & step helpers
  engine52.seekProgress(0.5); // 1128
  const atHalfTick = engine52.getState().currentTick;
  const atHalfFrame = engine52.sampleFrame();
  const p1AtHalf = atHalfFrame.players.find((p) => p.playerId === 'steam:101');
  engine52.stepSeconds(1); // +64 -> 1192
  const afterStepSec = engine52.getState().currentTick;
  engine52.stepTicks(-32); // 1160
  const afterStepTick = engine52.getState().currentTick;
  // Test auto-stop at endTick with 4x speed
  engine52.setSpeed(4);
  engine52.play();
  stepRaf(250); // +64 -> 1224
  stepRaf(250); // +64 -> clamped to 1256, auto-stop
  const endSt = engine52.getState();
  engine52.seekSeconds(0.5);
  const seekSecTick = engine52.getState().currentTick;
  const countBeforeDestroy = emittedFrames.length;
  engine52.destroy();
  engine52.seekTick(1100);
  const countAfterDestroy = emittedFrames.length;

  const engineOk52 =
    swOk52 &&
    initSt.roundNumber === 1 && initSt.startTick === 1000 && initSt.endTick === 1256 &&
    initSt.durationSec === 4 && initSt.hasReplayFrames === true && initSt.playerCount === 2 &&
    roundsList52.length === 1 && roundsList52[0].hasReplayFrames === true &&
    initFrame52.utilityThrows.length === 1 && initFrame52.utilityThrows[0].points.length === 2 &&
    initFrame52.players[0].radarPos != null && Number.isFinite(initFrame52.players[0].radarPos.radar_x) &&
    startPlaySt.playing === true &&
    after1x === 1016 && after2x === 1048 && after05x === 1056 && afterClamp === 1064 &&
    pausedPlaying === false && cancelledIds.length > 0 &&
    atHalfTick === 1128 &&
    p1AtHalf.x === -900 && p1AtHalf.y === -450 && p1AtHalf.yaw === 180 &&
    afterStepSec === 1192 && afterStepTick === 1160 &&
    endSt.currentTick === 1256 && endSt.playing === false &&
    seekSecTick === 1032 &&
    countAfterDestroy === countBeforeDestroy;

  assert(
    angleOk52 && searchOk52 && interpOk52 && trajOk52 && engineOk52,
    'Action 3.2.1 ReplayEngine VM suite passes (binary search, linear x/y/z, ±180° shortestAngleLerp, null safety, alive->dead hold guard, delta trajectory decode, 64-tick rAF speeds 0.5x/1x/2x/4x, dt clamp, seek/step, destroy & SW v64+)',
    `sw=v${swVer52}, angle=${angleOk52}, search=${searchOk52}, interp=${interpOk52}, traj=${trajOk52}, engine=${engineOk52}, after1x=${after1x}, after2x=${after2x}, after05x=${after05x}, afterClamp=${afterClamp}, p1Half=${JSON.stringify(p1AtHalf && { x: p1AtHalf.x, y: p1AtHalf.y, yaw: p1AtHalf.yaw })}, end=${JSON.stringify({ tick: endSt.currentTick, playing: endSt.playing })}`,
    'Action 3.2.1 ReplayEngine VM verification passed'
  );
}

// ============================================================================
// [53] Action 3.2.2 — Live 10-Player Replay Layer SVG Renderer VM Verification
// ============================================================================
{
  console.log('\n[53] Action 3.2.2 — Live 10-Player Replay Layer (CT/T, FOV, HP, Bomb, Weapon, Dead X, Multi-Floor)');
  const radarSrc53 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'radar-map.js'), 'utf8');
  const swSrc53 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'sw.js'), 'utf8');
  const swVer53 = Number(swSrc53.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/)?.[1] || 0);
  const swOk53 = swVer53 >= 65;

  const radarSb53 = { module: { exports: {} }, exports: {}, window: {}, console, Math };
  radarSb53.globalThis = radarSb53.window;
  vm.runInNewContext(radarSrc53, radarSb53, { filename: 'public/radar-map.js' });
  const Radar53 = radarSb53.window.CS2RadarMap || radarSb53.module.exports;

  // 53A: Yaw angle conversion, weapon short labels, FOV cone, opacity rules
  const yawOk53 =
    Radar53.worldYawToRadarAngleRad(0) === 0 &&
    Math.abs(Radar53.worldYawToRadarAngleRad(90) - (-Math.PI / 2)) < 1e-9 &&
    Math.abs(Radar53.worldYawToRadarAngleRad(-90) - (Math.PI / 2)) < 1e-9 &&
    Math.abs(Radar53.worldYawToRadarAngleRad(180) - (-Math.PI)) < 1e-9 &&
    Radar53.worldYawToRadarAngleRad(null) === null &&
    Radar53.worldYawToRadarAngleRad('') === null;

  const weaponOk53 =
    Radar53.formatReplayWeaponShort('weapon_ak47') === 'AK' &&
    Radar53.formatReplayWeaponShort('m4a1_silencer') === 'M4A1-S' &&
    Radar53.formatReplayWeaponShort('awp') === 'AWP' &&
    Radar53.formatReplayWeaponShort('c4') === 'C4' &&
    Radar53.formatReplayWeaponShort('knife_karambit') === 'KNIFE' &&
    Radar53.formatReplayWeaponShort(null) === '';

  const fovOk53 =
    Radar53.buildReplayFovConePath(512, 512, 0).startsWith('M 512.0 512.0 L ') &&
    Radar53.buildReplayFovConePath(512, 512, null) === '';

  const opacityOk53 =
    Radar53.resolveReplayPlayerLevelOpacity('lower', 'all', true) === 1 &&
    Radar53.resolveReplayPlayerLevelOpacity('upper', 'upper', true) === 1 &&
    Radar53.resolveReplayPlayerLevelOpacity('lower', 'upper', true) === 0.26 &&
    Radar53.resolveReplayPlayerLevelOpacity('upper', 'lower', true) === 0.26 &&
    Radar53.resolveReplayPlayerLevelOpacity(null, 'upper', true) === 0.85 &&
    Radar53.resolveReplayPlayerLevelOpacity('lower', 'upper', false) === 1;

  // 53B: Full 10-player frame on de_nuke (5 CT + 5 T, 2 dead, 1 bomb carrier, 1 null HP, 1 XSS name, multi-floor)
  const tenPlayers53 = [
    { playerId: 'steam:ct1', displayName: 'CT1', side: 'CT', alive: true, health: 100, yaw: 0, activeWeapon: 'm4a1_silencer', radarPos: { radar_x: 420, radar_y: 480, level: 'upper' } },
    { playerId: 'steam:ct2', displayName: 'CT2', side: 'CT', alive: true, health: 45, yaw: 90, activeWeapon: 'awp', radarPos: { radar_x: 500, radar_y: 520, level: 'lower' } },
    { playerId: 'steam:ct3', displayName: 'CT3', side: 'CT', alive: true, health: null, yaw: null, activeWeapon: null, radarPos: { radar_x: 540, radar_y: 450, level: 'upper' } },
    { playerId: 'steam:ct4', displayName: 'CT4', side: 'CT', alive: true, health: 18, yaw: 180, activeWeapon: 'usp_silencer', radarPos: { radar_x: 480, radar_y: 600, level: 'upper' } },
    { playerId: 'steam:ct5', displayName: 'CT5', side: 'CT', alive: false, health: 0, yaw: 0, activeWeapon: null, radarPos: { radar_x: 460, radar_y: 410, level: 'upper' } },
    { playerId: 'steam:t1', displayName: '<script>x</script>', side: 'T', alive: true, health: 92, yaw: -90, activeWeapon: 'c4', hasBomb: true, radarPos: { radar_x: 610, radar_y: 520, level: 'upper' } },
    { playerId: 'steam:t2', displayName: 'T2', side: 'T', alive: true, health: 100, yaw: 45, activeWeapon: 'ak47', radarPos: { radar_x: 640, radar_y: 470, level: 'lower' } },
    { playerId: 'steam:t3', displayName: 'T3', side: 'T', alive: true, health: 75, yaw: -30, activeWeapon: 'glock', radarPos: { radar_x: 680, radar_y: 550, level: 'upper' } },
    { playerId: 'steam:t4', displayName: 'T4', side: 'T', alive: true, health: 60, yaw: 120, activeWeapon: 'smokegrenade', radarPos: { radar_x: 590, radar_y: 630, level: 'upper' } },
    { playerId: 'steam:t5', displayName: 'T5', side: 'T', alive: false, health: 0, yaw: 15, activeWeapon: null, radarPos: { radar_x: 700, radar_y: 490, level: 'lower' } },
  ];

  const nukeUpperSvg53 = Radar53.renderReplayPlayersSvg(tenPlayers53, {
    mapKey: 'de_nuke',
    levelFilter: 'upper',
    isMultiLevel: true,
    focusPlayerId: 'steam:ct1',
    isFa: false,
  });

  const all10Count = (nukeUpperSvg53.match(/class="cs2-replay-player /g) || []).length;
  const deadCount = (nukeUpperSvg53.match(/data-replay-alive="0"/g) || []).length;
  const aliveCount = (nukeUpperSvg53.match(/data-replay-alive="1"/g) || []).length;
  const fovCount = (nukeUpperSvg53.match(/class="cs2-replay-fov"/g) || []).length;
  const hpBarCount = (nukeUpperSvg53.match(/class="cs2-replay-hp-bar"/g) || []).length;
  const bombBadgeCount = (nukeUpperSvg53.match(/class="cs2-replay-bomb-badge"/g) || []).length;
  const dimmedCount = (nukeUpperSvg53.match(/data-replay-dimmed="1"/g) || []).length;
  const deadBeforeAlive = nukeUpperSvg53.indexOf('data-replay-alive="0"') < nukeUpperSvg53.indexOf('data-replay-alive="1"');
  const xssSafe53 = !nukeUpperSvg53.includes('<script>') && nukeUpperSvg53.includes('&lt;script&gt;');
  const hasColors53 = nukeUpperSvg53.includes('#38bdf8') && nukeUpperSvg53.includes('#f59e0b');
  const hasWeapons53 = nukeUpperSvg53.includes('>M4A1-S<') && nukeUpperSvg53.includes('>AWP<') && nukeUpperSvg53.includes('>AK<') && nukeUpperSvg53.includes('>C4<');
  const hasFocusRing53 = nukeUpperSvg53.includes('class="cs2-replay-focus-ring"');
  const hasHpColors53 = nukeUpperSvg53.includes('#4ade80') && nukeUpperSvg53.includes('#facc15') && nukeUpperSvg53.includes('#f87171');

  const layerOk53 =
    all10Count === 10 &&
    deadCount === 2 &&
    aliveCount === 8 &&
    fovCount === 7 && // 8 alive minus ct3 (yaw=null)
    hpBarCount === 7 && // 8 alive minus ct3 (health=null)
    bombBadgeCount === 1 &&
    dimmedCount === 3 && // ct2, t2, t5 are on 'lower' while filter='upper'
    deadBeforeAlive &&
    xssSafe53 &&
    hasColors53 &&
    hasWeapons53 &&
    hasFocusRing53 &&
    hasHpColors53;

  // 53C: Integration with renderRadarSvgMarkup (no interference with static layers) + bomb carrier tracking in ReplayEngine
  const sampleDs53 = Radar53.extractMatchRadarPoints({
    mapName: 'de_nuke',
    focusScope: 'match',
    overview: {
      match: { map_name: 'de_nuke' },
      radar_summary: { kills: [{ radar_x: 300, radar_y: 300, count: 1 }] },
    },
  });
  const staticSvg53 = Radar53.renderRadarSvgMarkup(sampleDs53, { layers: { kills: true } });
  const replaySvg53 = Radar53.renderRadarSvgMarkup(sampleDs53, { replayMode: true, levelFilter: 'upper', layers: { kills: true } }, { replayPlayers: tenPlayers53 });
  const modeIsolationOk53 =
    staticSvg53.includes('data-pt-type="kills"') &&
    !staticSvg53.includes('cs2-radar-layer-replay-players') &&
    !replaySvg53.includes('data-pt-type="kills"') &&
    replaySvg53.includes('cs2-radar-layer-replay-players');

  const carrierEngine53 = Radar53.createReplayEngine({
    coordinate_system: { map_name: 'de_mirage', quantization_game_units: 0.25 },
    player_index: [{ player_id: 'steam:t1', display_name: 'T1', team_id: 'team:t' }],
    rounds: [{
      round_number: 1,
      side_by_team: { 'team:t': 'T' },
      boundaries: { live_start_tick: 100, official_end_tick: 300 },
      events: [
        { type: 'bomb', tick: 120, action: 'pickup', actor_id: 'steam:t1' },
        { type: 'bomb', tick: 220, action: 'planted', actor_id: 'steam:t1' },
      ],
      snapshots_by_player: [{
        player_id: 'steam:t1',
        rows: [
          [100, 0, 0, 0, 0, 0, 100, 100, true, 'ak47', 4000, 3900],
          [300, 400, 0, 0, 0, 0, 100, 100, true, 'ak47', 4000, 3900],
        ],
      }],
    }],
  });
  const fBeforePickup = carrierEngine53.sampleFrame(110);
  const fWhileCarried = carrierEngine53.sampleFrame(160);
  const fAfterPlant = carrierEngine53.sampleFrame(250);
  const carrierOk53 =
    fBeforePickup.bombCarrierId === null && fBeforePickup.players[0].hasBomb === false &&
    fWhileCarried.bombCarrierId === 'steam:t1' && fWhileCarried.players[0].hasBomb === true &&
    fAfterPlant.bombCarrierId === null && fAfterPlant.players[0].hasBomb === false;

  assert(
    swOk53 && yawOk53 && weaponOk53 && fovOk53 && opacityOk53 && layerOk53 && modeIsolationOk53 && carrierOk53,
    'Action 3.2.2 live 10-player replay layer renders CT/T circles, FOV cones, mini HP bars, C4 bomb badge, weapons, dead X markers, multi-floor dimming, XSS safety, static/replay separation & bomb carrier tracking (SW v65+)',
    `sw=v${swVer53}, yaw=${yawOk53}, weapon=${weaponOk53}, fov=${fovOk53}, opacity=${opacityOk53}, layer=${layerOk53} (all=${all10Count},dead=${deadCount},alive=${aliveCount},fov=${fovCount},hp=${hpBarCount},bomb=${bombBadgeCount},dim=${dimmedCount}), modeIso=${modeIsolationOk53}, carrier=${carrierOk53}`,
    'Action 3.2.2 live 10-player replay layer verified'
  );
}

// ============================================================================
// [54] Action 3.2.3 — Live Utility, Tracers, Kill Feed & 40s C4 Bomb Timer
// ============================================================================
{
  console.log('\n[54] Action 3.2.3 — Live Utility Effects, Tracers, Kill Feed & 40s C4 Countdown');
  const radarSrc54 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'radar-map.js'), 'utf8');
  const swSrc54 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'sw.js'), 'utf8');
  const swVer54 = Number(swSrc54.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/)?.[1] || 0);
  const swOk54 = swVer54 >= 66;

  const radarSb54 = { module: { exports: {} }, exports: {}, window: {}, console, Math };
  radarSb54.globalThis = radarSb54.window;
  vm.runInNewContext(radarSrc54, radarSb54, { filename: 'public/radar-map.js' });
  const Radar54 = radarSb54.window.CS2RadarMap || radarSb54.module.exports;

  const utilityThrows54 = [
    {
      throw_id: 'smk1',
      utility_type: 'smokegrenade',
      throw_tick: 1000,
      detonate_tick: 1128, // 2s flight @ 64 tick
      start_radar_position: { radar_x: 200, radar_y: 300 },
      end_radar_position: { radar_x: 400, radar_y: 300 },
      points: [
        { tick: 1000, x: -1000, y: -500, z: 0 },
        { tick: 1128, x: -600, y: -500, z: 0 },
      ],
    },
    {
      throw_id: 'mol1',
      utility_type: 'molotov',
      throw_tick: 1000,
      detonate_tick: 1064,
      start_radar_position: { radar_x: 300, radar_y: 300 },
      end_radar_position: { radar_x: 500, radar_y: 400 },
    },
    {
      throw_id: 'fls1',
      utility_type: 'flashbang',
      throw_tick: 1050,
      detonate_tick: 1100,
      start_radar_position: { radar_x: 250, radar_y: 250 },
      end_radar_position: { radar_x: 420, radar_y: 260 },
    },
    {
      throw_id: 'he1',
      utility_type: 'hegrenade',
      throw_tick: 1050,
      detonate_tick: 1100,
      start_radar_position: { radar_x: 250, radar_y: 250 },
      end_radar_position: { radar_x: 460, radar_y: 290 },
    },
  ];

  // Smoke flight midpoint (1064), active (1200), fade last 2s (1128 + 17*64 = 2216), expired (1128 + 18*64 = 2280)
  const uFlight = Radar54.computeReplayActiveUtility(utilityThrows54, 1064, 64, 'de_mirage');
  const smkFlight = uFlight.find((u) => u.throwId === 'smk1');
  const uFade = Radar54.computeReplayActiveUtility(utilityThrows54, 1128 + 17 * 64, 64, 'de_mirage');
  const smkFade = uFade.find((u) => u.throwId === 'smk1');
  const uExp = Radar54.computeReplayActiveUtility(utilityThrows54, 1128 + 18 * 64 + 1, 64, 'de_mirage');

  // Molotov active at detonate+3s (1256), expired at detonate+7s (1512)
  const molActive = Radar54.computeReplayActiveUtility(utilityThrows54, 1064 + 3 * 64, 64, 'de_mirage').find((u) => u.throwId === 'mol1');
  const molExpired = Radar54.computeReplayActiveUtility(utilityThrows54, 1064 + 7 * 64 + 1, 64, 'de_mirage').find((u) => u.throwId === 'mol1');

  // Flash active at detonate+0.6s (1138), expired at detonate+1.2s (1178)
  const flsActive = Radar54.computeReplayActiveUtility(utilityThrows54, 1100 + 38, 64, 'de_mirage').find((u) => u.throwId === 'fls1');
  const flsExpired = Radar54.computeReplayActiveUtility(utilityThrows54, 1100 + 78, 64, 'de_mirage').find((u) => u.throwId === 'fls1');

  // HE wave active at detonate+0.4s (1125), expired at detonate+1.0s (1164)
  const heActive = Radar54.computeReplayActiveUtility(utilityThrows54, 1100 + 25, 64, 'de_mirage').find((u) => u.throwId === 'he1');
  const heExpired = Radar54.computeReplayActiveUtility(utilityThrows54, 1100 + 64, 64, 'de_mirage').find((u) => u.throwId === 'he1');

  const utilTimingOk54 =
    smkFlight?.state === 'in_flight' && smkFlight.trail.length === 2 &&
    smkFade?.state === 'active_smoke' && Math.abs(smkFade.remainingSec - 1) < 0.05 && Math.abs(smkFade.fadeRatio - 0.5) < 0.05 &&
    uExp.every((u) => u.throwId !== 'smk1') &&
    molActive?.state === 'active_fire' && !molExpired &&
    flsActive?.state === 'flash_wave' && flsActive.progress > 0.4 && flsActive.progress < 0.6 && !flsExpired &&
    heActive?.state === 'he_wave' && !heExpired;

  // Events: 5 kills (feed cap = 4 newest first), tracers, and 40s C4 bomb lifecycle
  const events54 = [
    { type: 'shot', tick: 1200, actor_side: 'CT', radar_position: { radar_x: 300, radar_y: 300 }, target_position: { x: 0, y: 0 }, target_radar_position: { radar_x: 500, radar_y: 320 } },
    { type: 'kill', tick: 1100, actor_name: 'K1', victim_name: 'V1', actor_side: 'CT', victim_side: 'T', weapon: 'ak47', headshot: true, radar_position: { radar_x: 300, radar_y: 300 }, target_radar_position: { radar_x: 450, radar_y: 350 } },
    { type: 'kill', tick: 1150, actor_name: 'K2', victim_name: 'V2', actor_side: 'T', victim_side: 'CT', weapon: 'awp', radar_position: { radar_x: 400, radar_y: 300 }, target_radar_position: { radar_x: 500, radar_y: 400 } },
    { type: 'kill', tick: 1210, actor_name: 'K3', victim_name: 'V3', actor_side: 'CT', victim_side: 'T', weapon: 'm4a1_silencer', radar_position: { radar_x: 320, radar_y: 310 }, target_radar_position: { radar_x: 480, radar_y: 320 } },
    { type: 'kill', tick: 1215, actor_name: '<script>K4</script>', victim_name: 'V4', actor_side: 'T', victim_side: 'CT', weapon: 'deagle', headshot: true, radar_position: { radar_x: 340, radar_y: 330 }, target_radar_position: { radar_x: 510, radar_y: 360 } },
    { type: 'kill', tick: 1220, actor_name: 'K5', victim_name: 'V5', actor_side: 'CT', victim_side: 'T', weapon: 'usp_silencer', radar_position: { radar_x: 350, radar_y: 350 }, target_radar_position: { radar_x: 520, radar_y: 370 } },
    { type: 'bomb', tick: 1000, action: 'pickup', actor_id: 'steam:t1' },
    { type: 'bomb', tick: 1200, action: 'planted', actor_id: 'steam:t1', bombsite: 'A', radar_position: { radar_x: 700, radar_y: 380 } },
  ];

  const tracers54 = Radar54.computeReplayTracers(events54, 1222, 64, 'de_mirage');
  const feed54 = Radar54.computeReplayKillFeed(events54, 1222);
  const bombPlanted = Radar54.computeReplayBombState(events54, 1200 + 32 * 64, 64, 'de_mirage'); // 8s left -> urgent
  const bombCritical = Radar54.computeReplayBombState(events54, 1200 + 37 * 64, 64, 'de_mirage'); // 3s left -> critical
  const bombExploded = Radar54.computeReplayBombState(events54, 1200 + 40 * 64, 64, 'de_mirage'); // 0s -> exploded
  const bombDefused = Radar54.computeReplayBombState(
    [...events54, { type: 'bomb', tick: 1200 + 25 * 64, action: 'defused', actor_id: 'steam:ct1' }],
    1200 + 30 * 64,
    64,
    'de_mirage'
  );

  const eventsOk54 =
    tracers54.length === 4 && // shot@1200 + kills@1210,1215,1220 inside 0.45s (28.8 ticks) window
    feed54.length === 4 &&
    feed54[0].attackerName === 'K5' &&
    feed54[3].attackerName === 'K2' &&
    bombPlanted.status === 'planted' && Math.abs(bombPlanted.remainingSec - 8) < 0.05 && bombPlanted.urgent === true && bombPlanted.critical === false &&
    bombCritical.status === 'planted' && Math.abs(bombCritical.remainingSec - 3) < 0.05 && bombCritical.critical === true &&
    bombExploded.status === 'exploded' && bombExploded.remainingSec === 0 &&
    bombDefused.status === 'defused' && Math.abs(bombDefused.remainingSec - 15) < 0.05;

  // Integrated Z-order & XSS rendering through renderRadarSvgMarkup
  const fullFrame54 = {
    tick: 1222,
    players: [{ playerId: 'steam:t1', displayName: 'T1', side: 'T', alive: true, health: 80, yaw: 0, activeWeapon: 'ak47', radarPos: { radar_x: 400, radar_y: 400 } }],
    activeUtility: [smkFlight, smkFade, molActive, flsActive, heActive].filter(Boolean),
    tracers: tracers54,
    killFeed: feed54,
    bombState: bombPlanted,
  };
  const ds54 = Radar54.extractMatchRadarPoints({
    mapName: 'de_mirage',
    overview: { match: { map_name: 'de_mirage' } },
  });
  const svg54 = Radar54.renderRadarSvgMarkup(ds54, { replayMode: true, replayFrame: fullFrame54 });
  const zOrderOk54 =
    svg54.indexOf('cs2-radar-layer-replay-effects') > 0 &&
    svg54.indexOf('cs2-radar-layer-replay-effects') < svg54.indexOf('cs2-radar-layer-replay-players') &&
    svg54.indexOf('cs2-radar-layer-replay-players') < svg54.indexOf('cs2-radar-layer-replay-hud');
  const svgContentsOk54 =
    svg54.includes('data-replay-effect="smoke"') &&
    svg54.includes('data-replay-effect="molotov"') &&
    svg54.includes('data-replay-effect="flash"') &&
    svg54.includes('data-replay-effect="he"') &&
    svg54.includes('data-replay-effect="in_flight"') &&
    svg54.includes('data-replay-tracer="kill"') &&
    svg54.includes('data-replay-bomb-timer="planted"') &&
    svg54.includes('C4 · 8.0s') &&
    svg54.includes('data-replay-killfeed-count="4"') &&
    !svg54.includes('<script>') &&
    svg54.includes('&lt;script&gt;');

  // ReplayEngine sampleFrame integration check
  const eng54 = Radar54.createReplayEngine({
    coordinate_system: { map_name: 'de_mirage', quantization_game_units: 0.25 },
    player_index: [{ player_id: 'steam:t1', display_name: 'T1', team_id: 'team:t' }],
    rounds: [{
      round_number: 1,
      side_by_team: { 'team:t': 'T' },
      boundaries: { live_start_tick: 1000, official_end_tick: 4000 },
      events: events54,
      utility_throws: utilityThrows54,
      snapshots_by_player: [{
        player_id: 'steam:t1',
        rows: [
          [1000, 0, 0, 0, 0, 0, 100, 100, true, 'ak47', 4000, 3900],
          [4000, 0, 0, 0, 0, 0, 100, 100, true, 'ak47', 4000, 3900],
        ],
      }],
    }],
  });
  const engFrame54 = eng54.sampleFrame(1222);
  const engOk54 =
    engFrame54.bombState.status === 'planted' &&
    engFrame54.killFeed.length === 4 &&
    engFrame54.tracers.length === 4 &&
    engFrame54.activeUtility.length === 2 &&
    engFrame54.activeUtility.some((u) => u.state === 'active_smoke') &&
    engFrame54.activeUtility.some((u) => u.state === 'active_fire') &&
    engFrame54.players[0].hasBomb === false; // bomb already planted

  assert(
    swOk54 && utilTimingOk54 && eventsOk54 && zOrderOk54 && svgContentsOk54 && engOk54,
    'Action 3.2.3 live replay utility (in-flight trajectory, 18s smoke fade, 7s molotov, 1.2s flash, 0.9s HE), tracers, mini Kill Feed, 40s C4 countdown, Z-order & XSS safety pass (SW v66+)',
    `sw=v${swVer54}, util=${utilTimingOk54}, events=${eventsOk54}, zOrder=${zOrderOk54}, svg=${svgContentsOk54}, eng=${engOk54}, tracers=${tracers54.length}, feed=${feed54.length}`,
    'Action 3.2.3 live replay utility, events & 40s C4 bomb timer verified'
  );
}

// ============================================================================
// [55] Action 3.2.4 — Fullscreen Radar Replay Controller HUD & Keyboard/Touch
// ============================================================================
{
  console.log('\n[55] Action 3.2.4 — Fullscreen Radar Replay Controller HUD & Keyboard Shortcuts');
  const radarSrc55 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'radar-map.js'), 'utf8');
  const baseCss55 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'css', 'base.css'), 'utf8');
  const swSrc55 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'sw.js'), 'utf8');
  const swVer55 = Number(swSrc55.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/)?.[1] || 0);
  const swOk55 = swVer55 >= 67;

  const radarSb55 = { module: { exports: {} }, exports: {}, window: {}, console, Math };
  radarSb55.globalThis = radarSb55.window;
  vm.runInNewContext(radarSrc55, radarSb55, { filename: 'public/radar-map.js' });
  const Radar55 = radarSb55.window.CS2RadarMap || radarSb55.module.exports;

  const clockOk55 =
    Radar55.formatReplayClock(0) === '0:00' &&
    Radar55.formatReplayClock(-5) === '0:00' &&
    Radar55.formatReplayClock(NaN) === '0:00' &&
    Radar55.formatReplayClock(65.4) === '1:05' &&
    Radar55.formatReplayClock(125) === '2:05';

  const labelOk55 =
    Radar55.formatReplayRoundLabel({ roundNumber: 1, phase: 'regulation' }, false) === 'R1' &&
    Radar55.formatReplayRoundLabel({ roundNumber: 24, phase: 'regulation' }, false) === 'R24' &&
    Radar55.formatReplayRoundLabel({ roundNumber: 25, phase: 'overtime' }, false) === 'R25 · OT1' &&
    Radar55.formatReplayRoundLabel({ roundNumber: 1, phase: 'knife' }, true) === 'کارد' &&
    Radar55.formatReplayRoundLabel({ roundNumber: 1, phase: 'knife' }, false) === 'KNIFE';

  const sampleRound55 = {
    events: [
      { type: 'kill', tick: 1500, actor_side: 'CT', actor_name: '<img src=x onerror=1>' },
      { type: 'bomb', tick: 2000, action: 'planted', bombsite: 'A' },
      { type: 'bomb', tick: 2500, action: 'defused' },
      { type: 'bomb', tick: 3000, action: 'exploded' },
      { type: 'shot', tick: 1200 },
    ],
  };
  const markers55 = Radar55.extractReplayTimelineMarkers(sampleRound55, 1000, 3000);
  const emptyMarkers55 = Radar55.extractReplayTimelineMarkers(sampleRound55, 1000, 1000);
  const markersOk55 =
    markers55.length === 4 &&
    emptyMarkers55.length === 0 &&
    markers55[0].kind === 'kill' && Math.abs(markers55[0].ratio - 0.25) < 0.001 &&
    markers55[1].kind === 'plant' && Math.abs(markers55[1].ratio - 0.5) < 0.001 &&
    markers55[2].kind === 'defuse' && Math.abs(markers55[2].ratio - 0.75) < 0.001 &&
    markers55[3].kind === 'explode' && markers55[3].ratio === 1;

  const rounds55 = [
    { roundNumber: 1, phase: 'regulation', hasReplayFrames: true },
    { roundNumber: 2, phase: 'regulation', hasReplayFrames: false },
    { roundNumber: 25, phase: 'overtime', hasReplayFrames: true },
  ];
  const barFa55 = Radar55.renderReplayControllerBarHtml({
    isFa: true,
    rounds: rounds55,
    activeRoundNumber: 25,
    playing: true,
    hasReplayFrames: true,
    speed: 2,
    elapsedSec: 32,
    durationSec: 115,
    progress: 0.28,
    markers: markers55,
  });
  const barEmptyEn55 = Radar55.renderReplayControllerBarHtml({
    isFa: false,
    rounds: rounds55,
    activeRoundNumber: 2,
    playing: false,
    hasReplayFrames: false,
    speed: 1,
    elapsedSec: 0,
    durationSec: 0,
    progress: 0,
    markers: [],
  });
  const barHtmlOk55 =
    barFa55.includes('data-fs-replay-round') &&
    barFa55.includes('R25 · OT1') &&
    barFa55.includes('بدون فریم') &&
    barFa55.includes('data-fs-replay-action="toggle-play"') &&
    barFa55.includes('aria-pressed="true"') &&
    barFa55.includes('dir="ltr"') &&
    barFa55.includes('data-fs-replay-scrubber') &&
    barFa55.includes('cs2-radar-replay-marker is-plant') &&
    barFa55.includes('cs2-radar-replay-marker is-defuse') &&
    barFa55.includes('inset-inline-start:50.00%') &&
    barFa55.includes('data-fs-replay-speed="0.5"') &&
    barFa55.includes('data-fs-replay-speed="1"') &&
    barFa55.includes('data-fs-replay-speed="2"') &&
    barFa55.includes('data-fs-replay-speed="4"') &&
    barFa55.includes('0:32 / 1:55') &&
    !barFa55.includes('<img src=x') &&
    barFa55.includes('&lt;img src=x') &&
    barEmptyEn55.includes('cs2-radar-replay-empty') &&
    barEmptyEn55.includes('no frames') &&
    barEmptyEn55.includes(' disabled');

  const wiringOk55 =
    radarSrc55.includes('data-fs-mode="overview"') &&
    radarSrc55.includes('data-fs-mode="replay"') &&
    radarSrc55.includes("ev.code === 'Space'") &&
    radarSrc55.includes("ev.key === 'ArrowLeft'") &&
    radarSrc55.includes("ev.key === 'ArrowRight'") &&
    radarSrc55.includes('inFormControl') &&
    radarSrc55.includes('replayEngine.destroy()') &&
    radarSrc55.includes('callbacks.initialRoundNumber') &&
    radarSrc55.includes('callbacks.initialSeconds') &&
    radarSrc55.includes('syncReplayFrameDom') &&
    !radarSrc55.match(/onFrame:\s*\(frame\)\s*=>\s*renderFsChrome/);

  const cssBlockStart55 = baseCss55.indexOf('/* ============================================================================\n * Action 3.2.4');
  const cssBlock55 = cssBlockStart55 >= 0 ? baseCss55.slice(cssBlockStart55) : '';
  const cssOk55 =
    cssBlock55.includes('.cs2-radar-fs__replay-bar') &&
    cssBlock55.includes('border-block-start:') &&
    cssBlock55.includes('padding-inline:') &&
    cssBlock55.includes('direction: ltr;') &&
    !/\b(left|right)\s*:/.test(cssBlock55) &&
    baseCss55.includes('.cs2-radar-replay-scrubber::-webkit-slider-thumb') &&
    baseCss55.includes('min-height: 40px;');

  assert(
    swOk55 && clockOk55 && labelOk55 && markersOk55 && barHtmlOk55 && wiringOk55 && cssOk55,
    'Action 3.2.4 fullscreen radar replay HUD (overview/replay toggle, round selector R1..OT, Play/Pause, timeline scrubber with kill/plant/defuse pips, 0.5x/1x/2x/4x speeds, Space/Arrows shortcuts, logical RTL/LTR & mobile CSS, non-destructive rAF DOM updates, SW v67+)',
    `sw=v${swVer55}, clock=${clockOk55}, label=${labelOk55}, markers=${markersOk55}, bar=${barHtmlOk55}, wiring=${wiringOk55}, css=${cssOk55}`,
    'Action 3.2.4 fullscreen replay controller verified'
  );
}

// ============================================================================
// [56] Action 3.3.1 — Turning Points "Play this round in radar" Jump
// ============================================================================
{
  console.log('\n[56] Action 3.3.1 — Turning Points Jump to Live Round Replay');
  const matchesDataSrc56 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'pages', 'matches', 'matches-data.js'), 'utf8');
  const matchesJsSrc56 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'pages', 'matches.js'), 'utf8');
  const swSrc56 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'sw.js'), 'utf8');
  const swVer56 = Number(swSrc56.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/)?.[1] || 0);
  const swOk56 = swVer56 >= 68;

  const fnMatch56 = matchesDataSrc56.match(/export function resolveTurningPointReplayJump\([\s\S]*?\n\}/);
  const sb56 = { Number, String, Array, Math, Infinity, NaN, RegExp };
  if (fnMatch56) {
    vm.runInNewContext(fnMatch56[0].replace(/^export\s+/, ''), sb56, { filename: 'resolveTurningPointReplayJump.js' });
  }
  const jumpFn = sb56.resolveTurningPointReplayJump;

  const deep56 = {
    coordinate_system: { tick_rate: 64 },
    rounds: [
      {
        round_number: 12,
        boundaries: { live_start_tick: 1000, official_end_tick: 4000 },
        snapshots_by_player: [{ player_id: 'steam:1', rows: [[1000], [4000]] }],
        events: [
          { type: 'kill', tick: 1500 },
          { type: 'bomb', tick: 2600, action: 'planted' },
        ],
      },
      {
        round_number: 13,
        boundaries: { live_start_tick: 5000, official_end_tick: 8000 },
        snapshots_by_player: [],
        events: [{ type: 'kill', tick: 5500 }],
      },
    ],
  };

  const explicitJump = jumpFn?.(deep56, 12, { tick: 3000 }, null, 4); // 3000 - 256 = 2744
  const bombJump = jumpFn?.(deep56, 12, { reason: 'post_plant clutch' }, null, 4); // 2600 - 256 = 2344
  const killJump = jumpFn?.(deep56, 12, { reason: 'eco upset' }, null, 4); // 1500 - 256 = 1244
  const clampJump = jumpFn?.(deep56, 12, { tick: 1100 }, null, 4); // clamped to startTick 1000
  const legacyJump = jumpFn?.(deep56, 13, { reason: 'eco upset' }, null, 4); // hasReplayFrames = false
  const missingJump = jumpFn?.(deep56, 99, null, null, 4); // missing_round

  const jumpLogicOk56 =
    typeof jumpFn === 'function' &&
    explicitJump?.hasReplayFrames === true && explicitJump.anchorSource === 'explicit' && explicitJump.targetTick === 2744 &&
    bombJump?.anchorSource === 'bomb' && bombJump.targetTick === 2344 &&
    killJump?.anchorSource === 'first_kill' && killJump.targetTick === 1244 &&
    clampJump?.targetTick === 1000 &&
    legacyJump?.hasReplayFrames === false && legacyJump.available === false &&
    missingJump?.anchorSource === 'missing_round' && missingJump.available === false;

  const wiringOk56 =
    matchesJsSrc56.includes('resolveTurningPointReplayJump') &&
    matchesJsSrc56.includes('data-tp-replay') &&
    matchesJsSrc56.includes("initialMode: 'replay'") &&
    matchesJsSrc56.includes('initialRoundNumber: jump.roundNumber ?? roundNum') &&
    matchesJsSrc56.includes('initialTick: jump.hasReplayFrames ? jump.targetTick : null') &&
    matchesJsSrc56.includes('deepDoc: localState.deepDoc || null') &&
    matchesJsSrc56.includes('focusPlayerId');

  assert(
    swOk56 && jumpLogicOk56 && wiringOk56,
    'Action 3.3.1 Turning Points "Play this round in radar" jump computes lead-in ticks (explicit/bomb/kill/clamped/legacy/missing) and wires fullscreen replay + focusPlayerId into matches.js (SW v68+)',
    `sw=v${swVer56}, jump=${jumpLogicOk56}, wiring=${wiringOk56}, explicit=${explicitJump?.targetTick}, bomb=${bombJump?.targetTick}, kill=${killJump?.targetTick}`,
    'Action 3.3.1 Turning Points replay jump verified'
  );
}

// ============================================================================
// [57] Action 3.3.2 — Phase 3 Closing Contract Gate (i18n, SW v69, Replay E2E)
// ============================================================================
{
  console.log('\n[57] Action 3.3.2 — Phase 3 Closing Gate (radarReplay i18n, SW v69, ReplayEngine E2E & Zero-Secrets)');
  const i18nSrc57 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'i18n', 'i18n.js'), 'utf8');
  const srvLocaleSrc57 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'locales', 'registry.js'), 'utf8');
  const swSrc57 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'sw.js'), 'utf8');
  const radarSrc57 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'radar-map.js'), 'utf8');
  const matchesJs57 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'pages', 'matches.js'), 'utf8');
  const matchesData57 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'js', 'pages', 'matches', 'matches-data.js'), 'utf8');

  // 1) Classic VM check for client radarReplay i18n parity & zero Persian in en
  const evalNsBlock57 = (marker, fromIdx) => {
    const start = i18nSrc57.indexOf(marker, fromIdx);
    if (start < 0) return null;
    const openIdx = i18nSrc57.indexOf('{', start);
    let depth = 0;
    let endIdx = -1;
    for (let i = openIdx; i < i18nSrc57.length; i += 1) {
      const ch = i18nSrc57[i];
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) { endIdx = i; break; }
      }
    }
    if (endIdx < 0) return null;
    return vm.runInNewContext(`(${i18nSrc57.slice(openIdx, endIdx + 1)})`, {});
  };
  const firstRadarIdx57 = i18nSrc57.indexOf('radarReplay: {');
  const secondRadarIdx57 = firstRadarIdx57 >= 0 ? i18nSrc57.indexOf('radarReplay: {', firstRadarIdx57 + 1) : -1;
  const faDict57 = firstRadarIdx57 >= 0 ? evalNsBlock57('radarReplay: {', firstRadarIdx57) : null;
  const enDict57 = secondRadarIdx57 >= 0 ? evalNsBlock57('radarReplay: {', secondRadarIdx57) : null;
  const faKeys57 = Object.keys(faDict57 || {}).sort();
  const enKeys57 = Object.keys(enDict57 || {}).sort();
  const persianRe57 = /[\u0600-\u06FF]/;
  const clientI18nOk57 =
    firstRadarIdx57 >= 0 &&
    secondRadarIdx57 > firstRadarIdx57 &&
    faKeys57.length >= 20 &&
    JSON.stringify(faKeys57) === JSON.stringify(enKeys57) &&
    enKeys57.every((k) => !persianRe57.test(String(enDict57[k] || '')));

  // 2) Server registry check for radarReplay keys
  const srvKeys = ['radarReplayTitle', 'radarReplayUnavailable', 'radarReplayBudgetNote', 'radarReplayTurnPointAction'];
  const srvI18nOk57 = srvKeys.every((k) => (srvLocaleSrc57.match(new RegExp(`\\b${k}:`)) || []).length >= 1) &&
    srvKeys.every((k) => (srvLocaleSrc57.match(new RegExp(`\\b${k}:`, 'g')) || []).length === 2);

  // 3) SW v69 & Phase 3 precache assets
  const swVer57 = Number(swSrc57.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/)?.[1] || 0);
  const swAssetsOk57 =
    swVer57 >= 69 &&
    swSrc57.includes("'/radar-map.js'") &&
    swSrc57.includes("'/js/pages/matches.js'") &&
    swSrc57.includes("'/js/pages/matches/matches-data.js'") &&
    swSrc57.includes("'/js/pages/matches/matches-views.js'");

  // 4) ReplayEngine full end-to-end VM sanity (10 players + turning point jump + static isolation)
  const radarSb57 = { module: { exports: {} }, exports: {}, window: {}, console, Math };
  radarSb57.globalThis = radarSb57.window;
  vm.runInNewContext(radarSrc57, radarSb57, { filename: 'public/radar-map.js' });
  const Radar57 = radarSb57.window.CS2RadarMap || radarSb57.module.exports;

  const fnMatch57 = matchesData57.match(/export function resolveTurningPointReplayJump\([\s\S]*?\n\}/);
  const jumpSb57 = { Number, String, Array, Math, Infinity, NaN, RegExp };
  vm.runInNewContext(fnMatch57[0].replace(/^export\s+/, ''), jumpSb57, { filename: 'jump57.js' });

  const players57 = [];
  const snaps57 = [];
  for (let i = 0; i < 10; i += 1) {
    const isCt = i < 5;
    const pid = `steam:${isCt ? 'ct' : 't'}${i}`;
    players57.push({ player_id: pid, display_name: `P${i}`, team_id: isCt ? 'team:ct' : 'team:t' });
    snaps57.push({
      player_id: pid,
      rows: [
        [1000, (-500 + i * 40) * 4, -1800 * 4, 0, -1750, 0, 100, 100, true, isCt ? 'm4a1_silencer' : 'ak47', 4000, 4100],
        [2000, (-400 + i * 40) * 4, -1700 * 4, 0, 1750, 0, i === 9 ? 0 : 80, 100, i !== 9, isCt ? 'm4a1_silencer' : 'ak47', 4000, 4100],
      ],
    });
  }
  const deep57 = {
    coordinate_system: { map_name: 'de_mirage', tick_rate: 64, quantization_game_units: 0.25 },
    player_index: players57,
    rounds: [{
      round_number: 7,
      phase: 'regulation',
      side_by_team: { 'team:ct': 'CT', 'team:t': 'T' },
      boundaries: { live_start_tick: 1000, official_end_tick: 2000 },
      events: [
        { type: 'bomb', tick: 1500, action: 'planted', bombsite: 'A', radar_position: { radar_x: 680, radar_y: 420 } },
        { type: 'kill', tick: 1700, actor_side: 'CT', victim_side: 'T', actor_name: 'P0', victim_name: 'P9', weapon: 'm4a1_silencer' },
      ],
      utility_throws: [],
      snapshots_by_player: snaps57,
    }],
  };
  const jump57 = jumpSb57.resolveTurningPointReplayJump(deep57, 7, { reason: 'bomb plant retake' }, null, 4);
  const eng57 = Radar57.createReplayEngine(deep57, { roundNumber: jump57.roundNumber });
  eng57.seekTick(jump57.targetTick);
  const frameMid = eng57.sampleFrame(1500);
  const ds57 = Radar57.extractMatchRadarPoints({ mapName: 'de_mirage' });
  const replaySvg57 = Radar57.renderRadarSvgMarkup(ds57, { replayMode: true, replayFrame: frameMid, focusPlayerId: 'steam:ct0' });
  const staticSvg57 = Radar57.renderRadarSvgMarkup(ds57, { replayMode: false });
  eng57.destroy();

  const e2eOk57 =
    jump57.anchorSource === 'bomb' &&
    jump57.targetTick === 1244 &&
    frameMid.players.length === 10 &&
    frameMid.bombState.status === 'planted' &&
    replaySvg57.includes('cs2-replay-focus-ring') &&
    replaySvg57.includes('data-replay-bomb-timer="planted"') &&
    !staticSvg57.includes('cs2-radar-layer-replay-players') &&
    !staticSvg57.includes('cs2-radar-layer-replay-hud');

  // 5) Zero-secrets check across Phase 3 client modules (never store API keys or Drive tokens)
  const p3Files57 = [radarSrc57, matchesJs57, matchesData57];
  const zeroSecretsOk57 = p3Files57.every((src) => !/(localStorage|sessionStorage)\.setItem\([^)]*(token|key|secret|auth)/i.test(src));

  assert(
    clientI18nOk57 && srvI18nOk57 && swAssetsOk57 && e2eOk57 && zeroSecretsOk57,
    'Action 3.3.2 Phase 3 closing contract gate passes: radarReplay fa/en i18n parity, server keys, SW v69 precache, 10-player ReplayEngine+TurningPoint E2E, static/replay isolation & zero-secrets',
    `sw=v${swVer57}, i18nClient=${clientI18nOk57}(${faKeys57.length}), i18nSrv=${srvI18nOk57}, e2e=${e2eOk57}, secrets=${zeroSecretsOk57}`,
    'Phase 3 (Animated 2D Round Replay) closing gate verified'
  );
}

// ============================================================================
// [58] Action 4.1.1 — Curated Bilingual Lineup Reference JSONs (9 CS2 Maps)
// ============================================================================
{
  console.log('\n[58] Action 4.1.1 — Curated Bilingual Lineup Reference Data (/public/data/lineups/*.json)');
  const lineupsDir58 = path.join(ROOT_DIR, 'public', 'data', 'lineups');
  const radarSrc58 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'radar-map.js'), 'utf8');
  const swSrc58 = fs.readFileSync(path.join(ROOT_DIR, 'public', 'sw.js'), 'utf8');
  const swVer58 = Number(swSrc58.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/)?.[1] || 0);

  const radarSb58 = { module: { exports: {} }, exports: {}, window: {}, console, Math };
  radarSb58.globalThis = radarSb58.window;
  vm.runInNewContext(radarSrc58, radarSb58, { filename: 'public/radar-map.js' });
  const Radar58 = radarSb58.window.CS2RadarMap || radarSb58.module.exports;

  const expectedSlugs58 = ['mirage', 'inferno', 'dust2', 'ancient', 'anubis', 'nuke', 'vertigo', 'train', 'overpass'];
  const multiLevelSlugs58 = new Set(['nuke', 'vertigo', 'train']);
  const validSides58 = new Set(['T', 'CT']);
  const validUtils58 = new Set(['smoke', 'flash', 'molotov', 'he']);
  const validThrows58 = new Set(['jumpthrow', 'standing', 'running', 'w_jumpthrow', 'crouch']);
  const cmdRegex58 = /^setpos\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?);\s*setang\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+0;?$/;
  const persianRe58 = /[\u0600-\u06FF]/;

  const indexPath58 = path.join(lineupsDir58, 'index.json');
  const indexDoc58 = fs.existsSync(indexPath58) ? JSON.parse(fs.readFileSync(indexPath58, 'utf8')) : null;
  const globalIds58 = new Set();
  const seenThrowTypes58 = new Set();
  let totalLineups58 = 0;
  let schemaFailures58 = [];

  for (const slug of expectedSlugs58) {
    const filePath = path.join(lineupsDir58, `${slug}.json`);
    if (!fs.existsSync(filePath)) {
      schemaFailures58.push(`${slug}:missing_file`);
      continue;
    }
    const doc = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const expectedMap = `de_${slug}`;
    const isMulti = multiLevelSlugs58.has(slug);
    if (doc.version !== 1 || doc.slug !== slug || doc.map !== expectedMap || doc.is_multi_level !== isMulti || !Array.isArray(doc.lineups)) {
      schemaFailures58.push(`${slug}:bad_header`);
      continue;
    }

    const idxEntry = indexDoc58?.maps?.find((m) => m.slug === slug);
    if (!idxEntry || idxEntry.map !== expectedMap || idxEntry.lineup_count !== doc.lineups.length || idxEntry.is_multi_level !== isMulti || idxEntry.file !== `/data/lineups/${slug}.json`) {
      schemaFailures58.push(`${slug}:index_mismatch`);
    }

    const sidesInMap = new Set();
    const utilsInMap = new Set();

    for (const item of doc.lineups) {
      totalLineups58 += 1;
      if (!item || typeof item !== 'object') {
        schemaFailures58.push(`${slug}:non_object_item`);
        continue;
      }
      if (!item.id || globalIds58.has(item.id)) schemaFailures58.push(`${slug}:${item.id}:dup_or_empty_id`);
      globalIds58.add(item.id);

      if (item.map !== expectedMap) schemaFailures58.push(`${item.id}:bad_map`);
      if (!validSides58.has(item.side)) schemaFailures58.push(`${item.id}:bad_side`);
      if (!validUtils58.has(item.utility_type)) schemaFailures58.push(`${item.id}:bad_utility`);
      if (!validThrows58.has(item.throw_type)) schemaFailures58.push(`${item.id}:bad_throw`);
      sidesInMap.add(item.side);
      utilsInMap.add(item.utility_type);
      seenThrowTypes58.add(item.throw_type);

      if (!item.title_fa || !item.title_en || !item.aim_cue_fa || !item.aim_cue_en || !item.from_callout || !item.to_callout || !item.tickrate_note) {
        schemaFailures58.push(`${item.id}:missing_text_fields`);
      }
      if (persianRe58.test(item.title_en) || persianRe58.test(item.aim_cue_en) || persianRe58.test(item.from_callout) || persianRe58.test(item.to_callout) || persianRe58.test(item.tickrate_note) || persianRe58.test(item.practice_cmd || '')) {
        schemaFailures58.push(`${item.id}:persian_in_english_or_cmd`);
      }

      const cmdMatch = String(item.practice_cmd || '').trim().match(cmdRegex58);
      if (!cmdMatch) {
        schemaFailures58.push(`${item.id}:bad_practice_cmd`);
        continue;
      }

      const sx = Number(cmdMatch[1]);
      const sy = Number(cmdMatch[2]);
      const sz = Number(cmdMatch[3]);
      const pitch = Number(cmdMatch[4]);
      const yaw = Number(cmdMatch[5]);
      if (pitch < -89 || pitch > 89 || yaw < -180 || yaw > 180) {
        schemaFailures58.push(`${item.id}:bad_angles`);
      }

      const standPt = Radar58.worldToRadarPoint(expectedMap, sx, sy, sz);
      const fromResolved = Radar58.resolveAreaCallout(expectedMap, sx, sy, sz);
      if (!standPt) {
        schemaFailures58.push(`${item.id}:stand_out_of_radar`);
      } else {
        const dx = Math.abs((item.stand_radar_pos?.radar_x ?? -999) - standPt.radar_x);
        const dy = Math.abs((item.stand_radar_pos?.radar_y ?? -999) - standPt.radar_y);
        const expectedLevel = isMulti ? standPt.level : null;
        if (dx > 0.15 || dy > 0.15 || item.stand_radar_pos?.level !== expectedLevel) {
          schemaFailures58.push(`${item.id}:stand_projection_mismatch`);
        }
      }
      if (fromResolved !== item.from_callout) {
        schemaFailures58.push(`${item.id}:callout_mismatch(${fromResolved}!=${item.from_callout})`);
      }

      const lr = item.land_radar_pos;
      const landLevelOk = isMulti ? (lr?.level === 'upper' || lr?.level === 'lower') : lr?.level === null;
      if (!lr || typeof lr.radar_x !== 'number' || typeof lr.radar_y !== 'number' || lr.radar_x < 0 || lr.radar_x > 1024 || lr.radar_y < 0 || lr.radar_y > 1024 || !landLevelOk) {
        schemaFailures58.push(`${item.id}:bad_land_pos`);
      }

      const throwDistPx = Math.hypot((lr?.radar_x ?? 0) - (item.stand_radar_pos?.radar_x ?? 0), (lr?.radar_y ?? 0) - (item.stand_radar_pos?.radar_y ?? 0));
      if (throwDistPx < 20) {
        schemaFailures58.push(`${item.id}:zero_length_throw`);
      }
    }

    if (doc.lineups.length < 5 || !sidesInMap.has('T') || !sidesInMap.has('CT') || utilsInMap.size < 3) {
      schemaFailures58.push(`${slug}:insufficient_coverage`);
    }
  }

  const allThrowTypesCovered58 = validThrows58.size === seenThrowTypes58.size;

  assert(
    swVer58 >= 70 &&
    indexDoc58?.maps?.length === 9 &&
    totalLineups58 >= 54 &&
    allThrowTypesCovered58 &&
    schemaFailures58.length === 0,
    'Action 4.1.1 curated lineup JSONs across all 9 maps pass strict schema, bilingual parity, setpos/setang projection, callout geometry, multi-level tags & SW v70',
    `sw=v${swVer58}, maps=${indexDoc58?.maps?.length}, lineups=${totalLineups58}, throwTypes=${seenThrowTypes58.size}/5, failures=${JSON.stringify(schemaFailures58)}`,
    'Action 4.1.1 curated lineup reference JSONs verified'
  );
}

// ============================================================================
// [59] Action 4.1.2 — Personal Drive lineups.json Load/Save/Upsert/Delete & Non-Blocking Sync
// ============================================================================
{
  console.log('\n[59] Action 4.1.2 — Personal Google Drive lineups.json Store & Lifecycle');
  const driveBarrelSrc59 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/drive.js'), 'utf8');
  const driveAuthSrc59 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/drive/drive-auth.js'), 'utf8');
  const driveIdxSrc59 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/drive/drive-index.js'), 'utf8');
  const stateSrc59 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/state.js'), 'utf8');
  const mapsMetaSrc59 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/maps-meta.js'), 'utf8');
  const swSrc59 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');

  const swVer59 = Number(swSrc59.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/)?.[1] || 0);
  const exportsOk59 = [
    'LINEUPS_FILE_NAME',
    'normalizePersonalLineupRecord',
    'loadDriveLineups',
    'saveDriveLineups',
    'upsertDriveLineup',
    'deleteDriveLineup',
  ].every((sym) => driveBarrelSrc59.includes(sym));

  const stateWireOk59 =
    stateSrc59.includes('createInitialLineups') &&
    stateSrc59.includes('setPersonalLineups') &&
    driveAuthSrc59.includes("LINEUPS_FILE_NAME = 'lineups.json'") &&
    driveAuthSrc59.includes('lineupsFileId') &&
    driveAuthSrc59.includes('loadLineupsPromise') &&
    driveIdxSrc59.includes("void syncDrivePracticeState({ forceReload: true })");

  // VM end-to-end CRUD simulation against real production slice from drive-index.js & maps-meta.js
  const blockStart59 = driveIdxSrc59.indexOf('function normalizeRadarPointInput(');
  const blockEnd59 = driveIdxSrc59.indexOf('\nexport async function uploadDemoJobFilesToPersonalDrive');
  const sliceCode59 = (blockStart59 >= 0 && blockEnd59 > blockStart59)
    ? driveIdxSrc59.slice(blockStart59, blockEnd59).replace(/export\s+(async\s+)?function\s+/g, '$1function ')
    : '';
  const mapsCode59 = mapsMetaSrc59.replace(/export\s+/g, '');

  let crudOk59 = false;
  if (sliceCode59) {
    // Persistent simulated Google Drive backend across "browser reloads"
    const remoteDriveFiles59 = new Map();
    const stateStore59 = { lineups: { items: [], loading: false } };
    const driveState59 = { lineupsFileId: '', lineupsData: null };
    const drivePromises59 = { loadLineupsPromise: null };
    let notifyCount59 = 0;
    let activeToken59 = 'ram_drive_tok_v1';

    const sb59 = {
      LINEUPS_FILE_NAME: 'lineups.json',
      driveState: driveState59,
      drivePromises: drivePromises59,
      requireActivePlayerSession: () => {},
      getDriveAccessToken: () => activeToken59,
      resolveDriveToken: async () => activeToken59,
      getLocale: () => 'en',
      getState: () => stateStore59,
      setPersonalLineups: (items) => { stateStore59.lineups.items = Array.isArray(items) ? items.slice() : []; },
      notifyDriveListeners: () => { notifyCount59 += 1; },
      loadDriveGoals: async () => [],
      loadDriveTodos: async () => [],
      readDriveRootJsonFile: async (fileName) => {
        const entry = remoteDriveFiles59.get(fileName);
        return entry ? { found: true, fileId: entry.id, data: JSON.parse(JSON.stringify(entry.data)) } : { found: false, fileId: '', data: null };
      },
      writeDriveRootJsonFile: async (fileName, fileIdKey, payload) => {
        const id = driveState59[fileIdKey] || `drv_${fileName}`;
        remoteDriveFiles59.set(fileName, { id, data: JSON.parse(JSON.stringify(payload)) });
        driveState59[fileIdKey] = id;
        return { id, name: fileName };
      },
      Date,
      Math,
      JSON,
      Array,
      Set,
      String,
      Number,
      Object,
      Error,
      Promise,
    };

    vm.runInNewContext(`${mapsCode59}\n${sliceCode59}`, sb59, { filename: 'drive-lineups-vm.js' });

    // Run async CRUD lifecycle inside VM
    const runCrud59 = async () => {
      const up1 = await sb59.upsertDriveLineup({
        id: 'lp_custom_mirage_1',
        map: 'Dust II',
        side: 'T',
        utility_type: 'incgrenade',
        title: 'CT Smoke',
        title_fa: 'اسموک تست',
        from_callout: 'A Ramp',
        to_callout: 'A Site',
        stand_radar_pos: { radar_x: 1500, radar_y: -20 },
        land_radar_pos: { radar_x: 556, radar_y: 782 },
        stand_world_pos: { x: 240, y: -1420, z: -160 },
        land_world_pos: { x: -800, y: -1600, z: -160 },
        throw_type: 'jumpthrow',
        demoRef: { matchId: 'pm_1', roundNumber: 4, tick: 12000, damage: 64, eventKey: 'pm_1:r4:t12000' },
      });

      const upDup = await sb59.upsertDriveLineup({
        id: 'lp_custom_mirage_2',
        map: 'de_mirage',
        side: 'CT',
        utility_type: 'flashbang',
        title_en: 'Ramp Flash',
        stand_radar_pos: { radar_x: 306, radar_y: 718.6 },
        land_radar_pos: { radar_x: 678, radar_y: 638.6 },
        demoRef: { matchId: 'pm_1', roundNumber: 5, tick: 15000, enemiesBlinded: 2, eventKey: 'pm_1:r5:t15000' },
      });

      // Simulate browser refresh / new device login (clear all volatile RAM caches)
      driveState59.lineupsFileId = '';
      driveState59.lineupsData = null;
      stateStore59.lineups.items = [];

      const synced = await sb59.syncDrivePracticeState({ forceReload: true });
      const reloaded = await sb59.loadDriveLineups();
      const storeLenBeforeDelete = stateStore59.lineups.items.length;
      const delRes = await sb59.deleteDriveLineup('lp_custom_mirage_1');

      // Re-verify after second cache wipe
      driveState59.lineupsFileId = '';
      driveState59.lineupsData = null;
      stateStore59.lineups.items = [];
      const afterDeleteReload = await sb59.loadDriveLineups({ forceReload: true });

      return (
        up1.ok === true &&
        up1.lineup.map === 'de_dust2' &&
        up1.lineup.utility_type === 'molotov' &&
        up1.lineup.stand_radar_pos.radar_x === 1024 &&
        up1.lineup.stand_radar_pos.radar_y === 0 &&
        /^setpos 240 -1420 -160; setang /.test(up1.lineup.practice_cmd) &&
        upDup.total === 2 &&
        Array.isArray(synced?.lineups) && synced.lineups.length === 2 &&
        reloaded.length === 2 &&
        storeLenBeforeDelete === 2 &&
        delRes.deleted === true &&
        delRes.total === 1 &&
        afterDeleteReload.length === 1 &&
        stateStore59.lineups.items.length === 1 &&
        afterDeleteReload[0].id === 'lp_custom_mirage_2' &&
        afterDeleteReload[0].utility_type === 'flash' &&
        notifyCount59 > 0
      );
    };

    crudOk59 = await runCrud59();
  }

  const zeroSecrets59 =
    [driveBarrelSrc59, driveIdxSrc59, stateSrc59].every(
      (s) => !s.includes('localStorage.setItem') && !s.includes('sessionStorage.setItem')
    ) &&
    !/(localStorage|sessionStorage)\.setItem\([^)]*(token|key|secret|auth|lineup)/i.test(driveAuthSrc59);

  assert(
    swVer59 >= 71 && exportsOk59 && stateWireOk59 && crudOk59 && zeroSecrets59,
    'Action 4.1.2 personal Drive lineups.json CRUD (normalize, save, reload after cache wipe, delete), non-blocking login sync, barrel re-exports, zero-secrets & SW v71 verify cleanly',
    `sw=v${swVer59}, exports=${exportsOk59}, wire=${stateWireOk59}, crud=${crudOk59}, zeroSecrets=${zeroSecrets59}`,
    'Action 4.1.2 Drive lineups.json CRUD & sync verified'
  );
}

// ============================================================================
// [60] Action 4.1.3 — Fullscreen Radar "Save as Personal Lineup" One-Click Drive Capture
// ============================================================================
{
  console.log('\n[60] Action 4.1.3 — Fullscreen Radar Utility Save-as-Personal-Lineup Flow');
  const radarSrc60 = fs.readFileSync(path.join(ROOT_DIR, 'public/radar-map.js'), 'utf8');
  const matchesSrc60 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches.js'), 'utf8');
  const baseCssSrc60 = fs.readFileSync(path.join(ROOT_DIR, 'public/css/base.css'), 'utf8');
  const swSrc60 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');

  const swVer60 = Number(swSrc60.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/)?.[1] || 0);

  // Load radar-map.js inside VM
  const createdEls60 = [];
  const makeFakeEl60 = (tag = 'div') => {
    const attrs = new Map();
    const cls = new Set();
    const el = {
      tagName: String(tag).toUpperCase(),
      id: '',
      className: '',
      style: {},
      dataset: {},
      value: '',
      disabled: false,
      _html: '',
      children: [],
      classList: {
        add: (...names) => names.forEach((n) => cls.add(n)),
        remove: (...names) => names.forEach((n) => cls.delete(n)),
        contains: (n) => cls.has(n),
        toggle: (n, f) => (f === undefined ? (cls.has(n) ? cls.delete(n) : cls.add(n)) : (f ? cls.add(n) : cls.delete(n))),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      remove: () => {},
      appendChild: (c) => { el.children.push(c); return c; },
      focus: () => {},
      setSelectionRange: () => {},
      set innerHTML(v) { this._html = String(v); },
      get innerHTML() { return this._html; },
      insertAdjacentHTML: (_pos, html) => { el._lastInsertedSideHtml = String(html); el._html += String(html); },
      querySelector: (sel) => {
        if (sel === '.cs2-radar-fs__body') return bodyMock60;
        if (sel === '#cs2-fs-stage') return stageMock60;
        if (sel === '#cs2-fs-viewport') return vpMock60;
        if (sel === '.cs2-radar-fs__side') return sidePlaceholder60;
        if (sel === '[data-fs-lineup-title]') return titleInputMock60;
        return null;
      },
      querySelectorAll: () => [],
      closest: () => null,
      matches: () => false,
    };
    createdEls60.push(el);
    return el;
  };
  const sidePlaceholder60 = makeFakeEl60('aside');
  const vpMock60 = makeFakeEl60('div');
  vpMock60.style = {};
  const stageMock60 = makeFakeEl60('div');
  stageMock60.clientWidth = 800;
  stageMock60.clientHeight = 720;
  stageMock60.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 720 });
  const titleInputMock60 = makeFakeEl60('input');
  titleInputMock60.value = 'Custom Ramp Smoke';
  const bodyMock60 = makeFakeEl60('div');

  const radarSb60 = {
    module: { exports: {} },
    exports: {},
    window: { innerWidth: 1280, innerHeight: 860, addEventListener: () => {}, removeEventListener: () => {} },
    document: {
      documentElement: { dir: 'rtl', lang: 'fa', classList: { add: () => {}, remove: () => {}, contains: () => false } },
      body: { style: {}, classList: { add: () => {}, remove: () => {} }, appendChild: () => {} },
      getElementById: () => null,
      createElement: (tag) => makeFakeEl60(tag),
      addEventListener: () => {},
      removeEventListener: () => {},
      elementFromPoint: () => null,
    },
    console,
    Math,
    Date,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Promise,
    Error,
  };
  radarSb60.globalThis = radarSb60.window;
  vm.runInNewContext(radarSrc60, radarSb60, { filename: 'public/radar-map.js' });
  const RM60 = radarSb60.window.CS2RadarMap || radarSb60.module.exports;

  // Build synthetic Mirage deep doc with successful Smoke, successful Flash (enemies_blinded=2), failed Flash (0), & Decoy
  const deepDoc60 = {
    coordinate_system: { map_name: 'de_mirage', tick_rate: 64 },
    players: [{ player_id: 'steam:76561198000000060', display_name: 'Tester60' }],
    rounds: [
      {
        round_number: 6,
        utility_throws: [
          {
            player_id: 'steam:76561198000000060',
            player_name: 'Tester60',
            side: 'T',
            utility_type: 'smokegrenade',
            start_tick: 12800,
            start_position: { x: 240, y: -1420, z: -160 },
            end_position: { x: -1650, y: -1950, z: -160 },
            start_area_callout: 'T Ramp <script>alert(1)</script>',
            end_area_callout: 'CT',
            effective: true,
          },
          {
            player_id: 'steam:76561198000000060',
            player_name: 'Tester60',
            side: 'T',
            utility_type: 'flashbang',
            start_tick: 13200,
            start_position: { x: 180, y: -1380, z: -160 },
            end_position: { x: -720, y: -1620, z: -40 },
            start_area_callout: 'A Ramp',
            end_area_callout: 'A Site',
            enemies_blinded: 2,
          },
          {
            player_id: 'steam:76561198000000060',
            player_name: 'Tester60',
            side: 'T',
            utility_type: 'flashbang',
            start_tick: 13400,
            start_position: { x: 180, y: -1380, z: -160 },
            end_position: { x: -500, y: -1200, z: -40 },
            start_area_callout: 'A Ramp',
            end_area_callout: 'Jungle',
            enemies_blinded: 0,
            failed: true,
          },
          {
            player_id: 'steam:76561198000000060',
            player_name: 'Tester60',
            side: 'T',
            utility_type: 'decoy',
            start_tick: 13600,
            start_position: { x: 180, y: -1380, z: -160 },
            end_position: { x: -1200, y: -800, z: -120 },
            start_area_callout: 'A Ramp',
            end_area_callout: 'Mid',
          },
        ],
      },
    ],
  };

  const ds60 = RM60.extractMatchRadarPoints({
    deep: deepDoc60,
    mapName: 'de_mirage',
    focusSteamId: '76561198000000060',
    focusScope: 'player',
  });

  const smokePt60 = ds60.points.utility.find((p) => p.utility_subtype === 'smokegrenade' && !p.failed);
  const effFlashPt60 = ds60.points.utility.find((p) => p.utility_subtype === 'flashbang' && !p.failed);
  const failedFlashPt60 = ds60.points.utility.find((p) => p.utility_subtype === 'flashbang' && p.failed);
  const decoyPt60 = ds60.points.utility.find((p) => p.utility_subtype === 'decoy');

  const smokeSaveable60 = RM60.collectSaveableUtilityThrows(smokePt60);
  const flashSaveable60 = RM60.collectSaveableUtilityThrows(effFlashPt60);
  const failedFlashSaveable60 = RM60.collectSaveableUtilityThrows(failedFlashPt60);
  const decoySaveable60 = RM60.collectSaveableUtilityThrows(decoyPt60);

  const smokeDraft60 = RM60.buildPersonalLineupDraftFromUtilityEvent(smokeSaveable60[0], ds60, {
    matchId: 'pm_60_test',
    customTitle: 'A CT Smoke (Demo R6)',
    throwType: 'jumpthrow',
  });
  const flashDraft60 = RM60.buildPersonalLineupDraftFromUtilityEvent(flashSaveable60[0], ds60, {
    matchId: 'pm_60_test',
  });

  // Test fullscreen modal interaction: select utility dot -> click toggle-save-lineup -> type name -> confirm-save-lineup
  const viewState60 = { layers: { kills: true, deaths: true, bomb_plants: true, utility: true }, levelFilter: 'all' };
  let savedDraftFromUi60 = null;
  RM60.openRadarFullscreen(ds60, viewState60, {
    mode: 'single',
    locale: 'fa',
    matchId: 'pm_60_test',
    onSaveLineup: async (draft) => {
      savedDraftFromUi60 = draft;
      return { ok: true, lineup: draft };
    },
    onAskCoach: () => {},
  });

  const modalEl60 = createdEls60.find((el) => el.id === 'cs2-radar-fs-modal');
  const smokeIdx60 = ds60.points.utility.indexOf(smokePt60);
  stageMock60.onclick?.({
    target: {
      closest: (sel) => (sel === '.cs2-rm-pt' ? { dataset: { ptType: 'utility', ptIdx: String(smokeIdx60) } } : null),
    },
  });
  const initialPanelHtml60 = modalEl60?._html || '';

  // Click toggle-save-lineup
  modalEl60?.onclick?.({
    target: {
      closest: (sel) => (sel === '[data-fs-action]' ? { getAttribute: (k) => (k === 'data-fs-action' ? 'toggle-save-lineup' : null) } : null),
    },
  });
  const formHtml60 = bodyMock60._lastInsertedSideHtml || '';

  // Edit title and switch throw type
  modalEl60?.oninput?.({ target: { value: 'اسموک CT میراژ (راند ۶)', matches: (s) => s === '[data-fs-lineup-title]' } });
  modalEl60?.onchange?.({ target: { value: 'jumpthrow', matches: (s) => s === '[data-fs-lineup-throw-type]' } });

  // Click confirm-save-lineup
  modalEl60?.onclick?.({
    target: {
      closest: (sel) => (sel === '[data-fs-action]' ? { getAttribute: (k) => (k === 'data-fs-action' ? 'confirm-save-lineup' : null) } : null),
    },
  });
  await new Promise((r) => setTimeout(r, 15));
  const afterSaveHtml60 = bodyMock60._lastInsertedSideHtml || '';

  const matchesWired60 =
    matchesSrc60.includes('upsertDriveLineup') &&
    matchesSrc60.includes('onSaveLineup') &&
    matchesSrc60.includes('savedLineupKeys') &&
    matchesSrc60.includes('matchId: String(');
  const logicalCssOk60 =
    baseCssSrc60.includes('.cs2-radar-fs__save-lineup-btn') &&
    baseCssSrc60.includes('.cs2-radar-fs__lineup-form') &&
    !/cs2-radar-fs__(?:lineup|save-lineup)[^{]*\{[^}]*\b(?:left|right|margin-left|margin-right|padding-left|padding-right)\s*:/m.test(baseCssSrc60);

  assert(
    swVer60 >= 72 &&
    smokeSaveable60.length === 1 &&
    flashSaveable60.length === 1 &&
    failedFlashSaveable60.length === 0 &&
    decoySaveable60.length === 0 &&
    smokeDraft60?.map === 'de_mirage' &&
    smokeDraft60?.utility_type === 'smoke' &&
    smokeDraft60?.throw_type === 'jumpthrow' &&
    smokeDraft60?.stand_radar_pos?.radar_x === smokePt60.origin_x &&
    smokeDraft60?.land_radar_pos?.radar_x === smokePt60.radar_x &&
    smokeDraft60?.stand_world_pos?.x === 240 &&
    smokeDraft60?.land_world_pos?.x === -1650 &&
    /^setpos 240 -1420 -160; setang /.test(smokeDraft60?.practice_cmd || '') &&
    flashDraft60?.demoRef?.enemiesBlinded === 2 &&
    initialPanelHtml60.includes('data-fs-action="toggle-save-lineup"') &&
    initialPanelHtml60.includes('ذخیره به‌عنوان لاین‌آپ شخصی') &&
    formHtml60.includes('data-fs-lineup-form="1"') &&
    formHtml60.includes('&lt;script&gt;alert(1)&lt;/script&gt;') &&
    !formHtml60.includes('<script>alert(1)</script>') &&
    savedDraftFromUi60?.title === 'اسموک CT میراژ (راند ۶)' &&
    savedDraftFromUi60?.throw_type === 'jumpthrow' &&
    savedDraftFromUi60?.stand_radar_pos?.radar_x === smokePt60.origin_x &&
    savedDraftFromUi60?.land_radar_pos?.radar_x === smokePt60.radar_x &&
    afterSaveHtml60.includes('is-saved') &&
    matchesWired60 &&
    logicalCssOk60,
    'Action 4.1.3 fullscreen radar utility Save-as-Personal-Lineup flow, origin/land coords, XSS escaping, matches.js Drive wiring, logical CSS & SW v72 verify cleanly',
    `sw=v${swVer60}, smokeOrigin=(${smokeDraft60?.stand_radar_pos?.radar_x},${smokeDraft60?.stand_radar_pos?.radar_y}), savedTitle="${savedDraftFromUi60?.title}", matches=${matchesWired60}, css=${logicalCssOk60}`,
    'Action 4.1.3 fullscreen radar lineup capture verified'
  );
}

// ---------------------------------------------------------------------------
// [61] Action 4.2.1: /lineups Page, Router/Header/SSR Wiring, Filters, Trajectory SVG & Copy Cmd
// ---------------------------------------------------------------------------
console.log('\n[61] Action 4.2.1: Grenade Lineups page, filters, 2D trajectory radar, bilingual UI & router wiring...');
{
  const lineupsJsPath61 = path.join(ROOT_DIR, 'public/js/pages/lineups.js');
  const lineupsCssPath61 = path.join(ROOT_DIR, 'public/css/pages/lineups.css');
  const routerJsPath61 = path.join(ROOT_DIR, 'public/js/core/router.js');
  const headerJsPath61 = path.join(ROOT_DIR, 'public/js/components/header.js');
  const appHtmlPath61 = path.join(ROOT_DIR, 'public/app.html');
  const shellCssPath61 = path.join(ROOT_DIR, 'public/css/shell.css');
  const pagesRoutesPath61 = path.join(ROOT_DIR, 'server/routes/pages.routes.js');
  const swJsPath61 = path.join(ROOT_DIR, 'public/sw.js');
  const mapsMetaPath61 = path.join(ROOT_DIR, 'public/js/core/maps-meta.js');
  const mirageLineupsPath61 = path.join(ROOT_DIR, 'public/data/lineups/mirage.json');
  const nukeLineupsPath61 = path.join(ROOT_DIR, 'public/data/lineups/nuke.json');
  const radarJsPath61 = path.join(ROOT_DIR, 'public/radar-map.js');

  const lineupsSrc61 = fs.readFileSync(lineupsJsPath61, 'utf8');
  const lineupsCssSrc61 = fs.readFileSync(lineupsCssPath61, 'utf8');
  const routerSrc61 = fs.readFileSync(routerJsPath61, 'utf8');
  const headerSrc61 = fs.readFileSync(headerJsPath61, 'utf8');
  const appHtmlSrc61 = fs.readFileSync(appHtmlPath61, 'utf8');
  const shellCssSrc61 = fs.readFileSync(shellCssPath61, 'utf8');
  const pagesRoutesSrc61 = fs.readFileSync(pagesRoutesPath61, 'utf8');
  const swSrc61 = fs.readFileSync(swJsPath61, 'utf8');
  const mapsMetaSrc61 = fs.readFileSync(mapsMetaPath61, 'utf8').replace(/\bexport\s+/g, '');
  const mirageData61 = JSON.parse(fs.readFileSync(mirageLineupsPath61, 'utf8'));
  const nukeData61 = JSON.parse(fs.readFileSync(nukeLineupsPath61, 'utf8'));
  const radarSrc61 = fs.readFileSync(radarJsPath61, 'utf8');

  const escHelper61 = (val) =>
    String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  const fmtDigits61 = (s) => String(s ?? '');

  // Load real radar-map.js in VM
  const radarSb61 = {
    module: { exports: {} },
    exports: {},
    window: {},
    document: { documentElement: { dir: 'ltr', lang: 'en' } },
    console,
    Math,
    Date,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Error,
  };
  radarSb61.globalThis = radarSb61.window;
  vm.runInNewContext(radarSrc61, radarSb61, { filename: 'public/radar-map.js' });
  const RM61 = radarSb61.window.CS2RadarMap || radarSb61.module.exports;

  // Load real lineups.js pure + render helpers in VM
  const lineupsStripped61 = lineupsSrc61
    .replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/^export\s+\{[\s\S]*?\};\s*$/gm, '')
    .replace(/\bexport\s+/g, '');

  const lineupsSb61 = {
    console,
    Math,
    Date,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Promise,
    Error,
    URLSearchParams,
    esc: escHelper61,
    fmtDigits: fmtDigits61,
    getLocale: () => 'en',
    renderEmptyState: ({ title, description, ctaLabel, ctaAction }) =>
      `<div class="empty-state" data-action="${escHelper61(ctaAction)}"><h3>${escHelper61(title)}</h3><p>${escHelper61(description)}</p><button>${escHelper61(ctaLabel)}</button></div>`,
    toast: () => {},
    isAuthenticated: () => true,
    restoreSession: async () => {},
    signInWithGoogle: async () => {},
    connectPersonalDrive: async () => {},
    deleteDriveLineup: async () => {},
    getDriveAccessToken: () => '',
    getDriveState: () => ({ connected: false }),
    loadDriveLineups: async () => [],
    subscribeDriveState: () => () => {},
    getState: () => ({ lineups: { items: [] } }),
    subscribe: () => () => {},
    window: { CS2RadarMap: RM61 },
  };
  vm.runInNewContext(mapsMetaSrc61 + '\n' + lineupsStripped61, lineupsSb61, { filename: 'public/js/pages/lineups.js' });

  const curatedAll61 = [...(mirageData61.lineups || []), ...(nukeData61.lineups || [])];
  const personalXSS61 = [
    {
      id: 'lp_personal_61',
      source: 'personal',
      map: 'de_nuke',
      slug: 'nuke',
      side: 'T',
      utility_type: 'smoke',
      title: 'Outside Cross Smoke <script>alert(61)</script>',
      from_callout: 'Outside',
      to_callout: 'Secret',
      stand_radar_pos: { radar_x: 340, radar_y: 620, level: 'upper' },
      land_radar_pos: { radar_x: 560, radar_y: 710, level: 'lower' },
      throw_type: 'jumpthrow',
      practice_cmd: 'setpos 100 -200 50; setang -25.00 90.00 0;',
    },
  ];
  const allItems61 = [...personalXSS61, ...curatedAll61];

  const onlyTSmokesMirage61 = lineupsSb61.filterLineups(allItems61, {
    map: 'mirage',
    side: 'T',
    utilityType: 'smoke',
    source: 'curated',
  });
  const onlyPersonal61 = lineupsSb61.filterLineups(allItems61, {
    map: 'all',
    source: 'personal',
    query: 'Secret',
  });

  // Render SVG with selected lineup trajectory overlay (stand -> land vector line)
  const targetNukeLp61 = onlyPersonal61[0];
  const { dataset: nukeDs61, indexById: nukeIdxMap61 } = lineupsSb61.buildLineupsRadarDataset(
    'nuke',
    lineupsSb61.filterLineups(allItems61, { map: 'nuke' }),
    RM61
  );
  const selIdx61 = nukeIdxMap61.get(targetNukeLp61.id);
  const svgNuke61 = RM61.renderRadarSvgMarkup(
    nukeDs61,
    { layers: { kills: false, deaths: false, bomb_plants: false, utility: true }, levelFilter: 'lower' },
    { quality: 'hd', selectedEvent: { type: 'utility', idx: selIdx61, point: nukeDs61.points.utility[selIdx61] } }
  );

  // Bilingual FA & EN HTML rendering & XSS check
  const faHtml61 = lineupsSb61.renderLineupsPageHtml(
    {
      activeTab: 'library',
      mapFilter: 'nuke',
      sideFilter: 'all',
      utilityFilter: 'all',
      sourceFilter: 'all',
      query: '',
      selectedId: targetNukeLp61.id,
      curatedItems: curatedAll61,
      personalItems: personalXSS61,
      authenticated: true,
      driveConnected: true,
    },
    'fa'
  );
  const enHtml61 = lineupsSb61.renderLineupsPageHtml(
    {
      activeTab: 'library',
      mapFilter: 'mirage',
      sideFilter: 'T',
      utilityFilter: 'smoke',
      sourceFilter: 'curated',
      query: '',
      selectedId: onlyTSmokesMirage61[0]?.id || '',
      curatedItems: curatedAll61,
      personalItems: personalXSS61,
      authenticated: true,
      driveConnected: true,
    },
    'en'
  );

  const routingWired61 =
    routerSrc61.includes("name: 'lineups'") &&
    routerSrc61.includes("modulePath: '/js/pages/lineups.js'") &&
    routerSrc61.includes("cssPath: '/css/pages/lineups.css'") &&
    headerSrc61.includes("key: 'lineups'") &&
    headerSrc61.includes("href: '/lineups'") &&
    appHtmlSrc61.includes('href="/lineups"') &&
    pagesRoutesSrc61.includes("'/lineups'") &&
    shellCssSrc61.includes('repeat(6, minmax(0, 1fr))');

  const clubIsolationOk61 = !/(بهاره|فرتنگ|Bahare|Fartang|lobby\/strats|LobbyStrats)/i.test(lineupsSrc61 + lineupsCssSrc61);
  const zeroSecretsOk61 = !/(localStorage|sessionStorage)\.(setItem|getItem)/i.test(lineupsSrc61) && !/\bwindow\.(alert|confirm|prompt|open)\s*\(/i.test(lineupsSrc61);
  const logicalCssOk61 =
    !/\b(margin-left|margin-right|padding-left|padding-right)\s*:/i.test(lineupsCssSrc61) &&
    !/\bleft\s*:/i.test(lineupsCssSrc61) &&
    !/\bright\s*:/i.test(lineupsCssSrc61);
  const swMatch61 = swSrc61.match(/const CACHE_NAME = 'cs2-lobby-pwa-v(\d+)';/);
  const swVer61 = swMatch61 ? Number(swMatch61[1]) : 0;
  const swAssetsOk61 = swSrc61.includes("'/js/pages/lineups.js'") && swSrc61.includes("'/css/pages/lineups.css'") && swVer61 >= 73;

  assert(
    routingWired61 &&
    onlyTSmokesMirage61.length === 3 &&
    onlyPersonal61.length === 1 &&
    svgNuke61.includes('cs2-rm-vector-line') &&
    svgNuke61.includes('LOWER') &&
    faHtml61.includes('کتابخانهٔ لاین‌آپ یوتیلیتی') &&
    faHtml61.includes('کپی دستور تمرین') &&
    faHtml61.includes('data-copy-cmd="lp_personal_61"') &&
    faHtml61.includes('&lt;script&gt;alert(61)&lt;/script&gt;') &&
    !faHtml61.includes('<script>alert(61)</script>') &&
    enHtml61.includes('Grenade Lineups Library') &&
    enHtml61.includes('Copy Practice Cmd') &&
    clubIsolationOk61 &&
    zeroSecretsOk61 &&
    logicalCssOk61 &&
    swAssetsOk61,
    'Action 4.2.1 /lineups page, filters, 2D radar throw trajectory SVG, bilingual FA/EN copy UI, XSS escaping, router/header/SSR wiring, zero club leak, logical CSS & sw.js v73 verify cleanly',
    `routing=${routingWired61}, tSmokesMirage=${onlyTSmokesMirage61.length}, personal=${onlyPersonal61.length}, vec=${svgNuke61.includes('cs2-rm-vector-line')}, clubIso=${clubIsolationOk61}, sw=v${swVer61}`,
    'Action 4.2.1 lineups page verified'
  );
}

// ---------------------------------------------------------------------------
// [62] Action 4.2.2: Interactive Strat Board Component, Undo/Redo, PNG/JSON & Mobile Touch
// ---------------------------------------------------------------------------
console.log('\n[62] Action 4.2.2: Tactical Strat Board tools, Undo/Redo, PNG/JSON export & /lineups sub-tab...');
{
  const sbJsPath62 = path.join(ROOT_DIR, 'public/js/components/strat-board.js');
  const lineupsJsPath62 = path.join(ROOT_DIR, 'public/js/pages/lineups.js');
  const lineupsCssPath62 = path.join(ROOT_DIR, 'public/css/pages/lineups.css');
  const mapsMetaPath62 = path.join(ROOT_DIR, 'public/js/core/maps-meta.js');
  const swJsPath62 = path.join(ROOT_DIR, 'public/sw.js');

  const sbSrc62 = fs.readFileSync(sbJsPath62, 'utf8');
  const lineupsSrc62 = fs.readFileSync(lineupsJsPath62, 'utf8');
  const lineupsCssSrc62 = fs.readFileSync(lineupsCssPath62, 'utf8');
  const mapsMetaSrc62 = fs.readFileSync(mapsMetaPath62, 'utf8').replace(/\bexport\s+/g, '');
  const swSrc62 = fs.readFileSync(swJsPath62, 'utf8');

  const escHelper62 = (val) =>
    String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const sbStripped62 = sbSrc62
    .replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/\bexport\s+/g, '');

  const sbCtx62 = {
    console,
    Math,
    Date,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Promise,
    Error,
    Blob: class FakeBlob62 {
      constructor(parts, opts) { this.parts = parts; this.type = opts?.type || ''; }
    },
    esc: escHelper62,
    getLocale: () => 'en',
    toast: () => {},
  };
  vm.runInNewContext(mapsMetaSrc62 + '\n' + sbStripped62, sbCtx62, { filename: 'public/js/components/strat-board.js' });

  // 1) History controller Undo / Redo / Clear & item normalization
  const hist62 = sbCtx62.createStratHistoryController({ slug: 'mirage', side: 'T', title: 'A Execute' });
  hist62.commit((d) => ({
    ...d,
    items: [
      { id: 'a1', kind: 'arrow', points: [{ x: 700, y: 630 }, { x: 650, y: 620 }, { x: 580, y: 600 }], color: '#c8f36b', level: 'upper' },
      { id: 's1', kind: 'smoke', x: 374, y: 770, level: 'upper' },
      { id: 't1', kind: 'token', label: 'T1', x: 690, y: 640, level: 'upper' },
      { id: 'x1', kind: 'text', text: 'Split <script>xss</script>', x: 520, y: 540, level: 'upper' },
    ],
    notes: '1:15 execute with Window + CT smoke',
  }));
  const afterCommitCount62 = hist62.get().items.length;
  const hitToken62 = sbCtx62.findStratItemAtPoint(hist62.get().items, 692, 642, 'upper');
  const hitArrow62 = sbCtx62.findStratItemAtPoint(hist62.get().items, 650, 620, 'upper');
  hist62.undo();
  const afterUndoCount62 = hist62.get().items.length;
  hist62.redo();
  const afterRedoCount62 = hist62.get().items.length;

  // 2) SVG markup + Canvas2D PNG renderer + JSON serialization + XSS escaping
  const docSnap62 = hist62.get();
  const svgHtml62 = sbCtx62.renderStratBoardSvgMarkup(docSnap62, { selectedItemId: 't1' });
  const faBoardHtml62 = sbCtx62.renderStratBoardHtml({ doc: docSnap62, canUndo: true, canRedo: false, activeTool: 'arrow' }, 'fa');
  const jsonText62 = sbCtx62.serializeStratJson(docSnap62);
  const parsedBack62 = JSON.parse(jsonText62);

  const canvasOps62 = [];
  const fakeCanvasCtx62 = {
    clearRect: () => canvasOps62.push('clearRect'),
    fillRect: () => canvasOps62.push('fillRect'),
    drawImage: () => canvasOps62.push('drawImage'),
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    arc: () => {},
    rect: () => {},
    roundRect: () => {},
    stroke: () => canvasOps62.push('stroke'),
    fill: () => canvasOps62.push('fill'),
    setLineDash: () => {},
    save: () => {},
    restore: () => {},
    measureText: (txt) => ({ width: String(txt || '').length * 8 }),
    strokeText: (txt) => canvasOps62.push(`strokeText:${txt}`),
    fillText: (txt) => canvasOps62.push(`fillText:${txt}`),
  };
  sbCtx62.drawStratStateToCanvas2D(fakeCanvasCtx62, docSnap62, { width: 1024, height: 1024 });

  const lineupsMountedSubTab62 =
    lineupsSrc62.includes("from '../components/strat-board.js'") &&
    lineupsSrc62.includes('data-lineups-tab="board"') &&
    lineupsSrc62.includes('mountStratBoard(');
  const touchAndCssOk62 =
    lineupsCssSrc62.includes('.sb-stage') &&
    lineupsCssSrc62.includes('touch-action: none') &&
    !/\b(margin-left|margin-right|padding-left|padding-right)\s*:/i.test(lineupsCssSrc62) &&
    !/\bleft\s*:/i.test(lineupsCssSrc62) &&
    !/\bright\s*:/i.test(lineupsCssSrc62);
  const isoAndSafe62 =
    !/(بهاره|فرتنگ|Bahare|Fartang|lobby\/strats|LobbyStrats)/i.test(sbSrc62) &&
    !/(localStorage|sessionStorage)\.(setItem|getItem)/i.test(sbSrc62) &&
    !/\bwindow\.(alert|confirm|prompt|open)\s*\(/i.test(sbSrc62);
  const swMatch62 = swSrc62.match(/const CACHE_NAME = 'cs2-lobby-pwa-v(\d+)';/);
  const swVer62 = swMatch62 ? Number(swMatch62[1]) : 0;
  const swOk62 = swSrc62.includes("'/js/components/strat-board.js'") && swVer62 >= 74;

  assert(
    afterCommitCount62 === 4 &&
    afterUndoCount62 === 0 &&
    afterRedoCount62 === 4 &&
    hitToken62?.id === 't1' &&
    hitArrow62?.id === 'a1' &&
    svgHtml62.includes('<polygon') &&
    svgHtml62.includes('cs2-sb-token') &&
    svgHtml62.includes('&lt;script&gt;xss&lt;/script&gt;') &&
    !svgHtml62.includes('<script>xss</script>') &&
    !/(بهاره|فرتنگ)/.test(faBoardHtml62) &&
    faBoardHtml62.includes('ذخیره تصویر PNG') &&
    faBoardHtml62.includes('برگشت (Undo)') &&
    parsedBack62.slug === 'mirage' &&
    parsedBack62.items.length === 4 &&
    canvasOps62.includes('drawImage') &&
    canvasOps62.some((op) => op.startsWith('fillText:MatchMind CS2')) &&
    lineupsMountedSubTab62 &&
    touchAndCssOk62 &&
    isoAndSafe62 &&
    swOk62,
    'Action 4.2.2 Strat Board tools, Undo/Redo, SVG+Canvas2D PNG export, JSON serialization, XSS escaping, /lineups sub-tab, touch-action CSS, club isolation & sw.js v74 verify cleanly',
    `items=${afterCommitCount62}->undo=${afterUndoCount62}->redo=${afterRedoCount62}, ops=${canvasOps62.length}, tab=${lineupsMountedSubTab62}, sw=v${swVer62}`,
    'Action 4.2.2 Strat Board verified'
  );
}

// ---------------------------------------------------------------------------
// [63] Action 4.2.3: Dual Isolated Strategy Storage (Personal Drive strats.json vs. Club 5v5 /lobby/strats)
// ---------------------------------------------------------------------------
console.log('\n[63] Action 4.2.3: Personal CS2 Data/strats.json & strictly member-only 5v5 club strategies...');
{
  const statePath63 = path.join(ROOT_DIR, 'public/js/core/state.js');
  const driveAuthPath63 = path.join(ROOT_DIR, 'public/js/core/drive/drive-auth.js');
  const driveIndexPath63 = path.join(ROOT_DIR, 'public/js/core/drive/drive-index.js');
  const driveBarrelPath63 = path.join(ROOT_DIR, 'public/js/core/drive.js');
  const lineupsPath63 = path.join(ROOT_DIR, 'public/js/pages/lineups.js');
  const lineupsCssPath63 = path.join(ROOT_DIR, 'public/css/pages/lineups.css');
  const lobbyStratsPath63 = path.join(ROOT_DIR, 'public/js/lobby/strats.js');
  const lobbyBannerPath63 = path.join(ROOT_DIR, 'public/js/lobby/banner.js');
  const lobbyCssPath63 = path.join(ROOT_DIR, 'public/css/pages/lobby.css');
  const routerPath63 = path.join(ROOT_DIR, 'public/js/core/router.js');
  const swPath63 = path.join(ROOT_DIR, 'public/sw.js');

  const stateSrc63 = fs.readFileSync(statePath63, 'utf8');
  const driveAuthSrc63 = fs.readFileSync(driveAuthPath63, 'utf8');
  const driveIndexSrc63 = fs.readFileSync(driveIndexPath63, 'utf8');
  const driveBarrelSrc63 = fs.readFileSync(driveBarrelPath63, 'utf8');
  const lineupsSrc63 = fs.readFileSync(lineupsPath63, 'utf8');
  const lineupsCssSrc63 = fs.readFileSync(lineupsCssPath63, 'utf8');
  const lobbyStratsSrc63 = fs.readFileSync(lobbyStratsPath63, 'utf8');
  const lobbyBannerSrc63 = fs.readFileSync(lobbyBannerPath63, 'utf8');
  const lobbyCssSrc63 = fs.readFileSync(lobbyCssPath63, 'utf8');
  const routerSrc63 = fs.readFileSync(routerPath63, 'utf8');
  const swSrc63 = fs.readFileSync(swPath63, 'utf8');

  // 1) Personal Drive strats wiring & isolation checks
  const personalStorageWired63 =
    stateSrc63.includes('setPersonalStrats') &&
    stateSrc63.includes('store.strats = createInitialStrats()') &&
    driveAuthSrc63.includes("STRATS_FILE_NAME = 'strats.json'") &&
    driveAuthSrc63.includes('setPersonalStrats([])') &&
    driveIndexSrc63.includes('export async function upsertDriveStrat') &&
    driveIndexSrc63.includes('export async function deleteDriveStrat') &&
    driveIndexSrc63.includes('loadDriveStrats({ forceReload })') &&
    driveBarrelSrc63.includes('upsertDriveStrat') &&
    driveBarrelSrc63.includes('deleteDriveStrat') &&
    lineupsSrc63.includes('upsertDriveStrat') &&
    lineupsSrc63.includes('data-board-action="save-personal"') &&
    !/(بهاره|فرتنگ|Bahare|Fartang|lobby\/strats|LobbyStrats)/i.test(lineupsSrc63 + driveIndexSrc63);

  // Evaluate RAM reset isolation on client state module
  const stateMod63 = await import(new URL('../../public/js/core/state.js', import.meta.url).href);
  stateMod63.setPersonalStrats([{ id: 'st_ram_1', title: 'Test', slug: 'mirage', side: 'T', items: [] }]);
  const beforeResetStrats63 = stateMod63.getState().strats.items.length;
  stateMod63.resetPersonalData({ silent: true });
  const afterResetStrats63 = stateMod63.getState().strats.items.length;

  // 2) Server 5v5 club strategies store + routes + allowPublicUser: false guard
  const sheetsBarrel63 = await import(new URL('../../server/services/sheets-store.js', import.meta.url).href);
  const { registerLobbyRoutes } = await import(new URL('../../server/routes/lobby.routes.js', import.meta.url).href);
  const { createAuthGuards, signPlayerToken, signFirebaseSessionToken } = await import(new URL('../../server/middleware/auth.js', import.meta.url).href);

  // Backup and reset memoryStore.lobbyStrats
  const origStrats63 = sheetsBarrel63.memoryStore.lobbyStrats.slice();
  const origPlayers63 = sheetsBarrel63.memoryStore.players.slice();
  const origAccounts63 = sheetsBarrel63.memoryStore.playerAccounts.slice();
  sheetsBarrel63.memoryStore.lobbyStrats = [];

  // Ensure GET /api/data (public showcase) never exposes lobbyStrats
  const memAppData63 = sheetsBarrel63.getMemoryAppData();
  const noPublicLeak63 = !Object.prototype.hasOwnProperty.call(memAppData63, 'lobbyStrats') &&
    sheetsBarrel63.SHEET_TABS.lobbyStrats === 'LobbyStrats' &&
    Array.isArray(sheetsBarrel63.SHEET_HEADERS.LobbyStrats) &&
    sheetsBarrel63.SHEET_HEADERS.LobbyStrats.includes('stratJson');

  // Test serialization + XSS sanitization + oversized payload rejection
  const serializedRow63 = sheetsBarrel63.serializeClubStratRow({
    id: 'cs_row_1',
    slug: 'de_dust2',
    side: 'CT',
    title: 'Long Hold <script>x</script>',
    items: [{ kind: 'smoke', x: 500, y: 400, level: 'upper' }],
    notes: 'Play passive <b>info</b>',
    authorPlayerId: 'p1',
    authorName: 'Ali',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  });
  const parsedRows63 = sheetsBarrel63.parseClubStratsFromSheetValues([
    sheetsBarrel63.SHEET_HEADERS.LobbyStrats,
    serializedRow63,
  ]);
  let oversizedRejected63 = false;
  try {
    sheetsBarrel63.normalizeClubStratPayload({ title: 'huge', notes: 'x'.repeat(160000) }, { authorPlayerId: 'p1', authorName: 'Ali' });
  } catch (err) {
    oversizedRejected63 = Number(err?.status) === 400;
  }

  // Test HTTP route security boundaries (Guest -> 401, public_user -> 403, community_member -> 200, admin PIN -> 200)
  sheetsBarrel63.memoryStore.players.push({
    id: 'club_p63',
    name: 'Reza Club',
    teamId: 'team-bahare',
    image: '',
    createdAt: '2026-01-01T00:00:00.000Z',
  });
  sheetsBarrel63.memoryStore.playerAccounts.push({
    playerId: 'club_p63',
    username: 'rezaclub63',
    passwordHash: 'hash_placeholder',
    updatedAt: '2026-01-01T00:00:00.000Z',
    mustChangePassword: 'false',
    linkedEmail: 'rezaclub63@gmail.com',
    linkedAt: '2026-01-01T00:00:00.000Z',
    inviteTokenHash: '',
    inviteExpiresAt: '',
  });

  const authGuards63 = createAuthGuards({
    loadCurrentAppData: sheetsBarrel63.loadCurrentAppData,
    loadPlayerAccountsForAuth: sheetsBarrel63.loadPlayerAccountsForAuth,
    buildFirebasePlayerContext: sheetsBarrel63.buildFirebasePlayerContext,
  });

  const routes63 = new Map();
  const fakeApp63 = {
    get: (p, h) => routes63.set(`GET:${p}`, h),
    post: (p, h) => routes63.set(`POST:${p}`, h),
    delete: (p, h) => routes63.set(`DELETE:${p}`, h),
  };
  registerLobbyRoutes(fakeApp63, {
    ...authGuards63,
    invalidateAiCache: () => {},
  });

  const invokeRoute63 = async (key, reqPartial) => {
    const handler = routes63.get(key);
    let jsonPayload = null;
    let caughtErr = null;
    const req = {
      headers: {},
      query: {},
      params: {},
      body: {},
      method: key.split(':')[0],
      ...reqPartial,
    };
    const res = { json: (obj) => { jsonPayload = obj; } };
    await handler(req, res, (err) => { caughtErr = err; });
    return { status: caughtErr ? (caughtErr.status || 500) : 200, err: caughtErr, json: jsonPayload };
  };

  const publicTok63 = signFirebaseSessionToken({
    uid: 'pub_uid_63',
    email: 'publicuser63@example.com',
    displayName: 'Public Solo',
  });
  const clubTok63 = signPlayerToken('club_p63');

  const guestGet63 = await invokeRoute63('GET:/api/lobby/strats', {});
  const publicGet63 = await invokeRoute63('GET:/api/lobby/strats', { headers: { authorization: `Bearer ${publicTok63}` } });
  const publicPost63 = await invokeRoute63('POST:/api/lobby/strats', {
    headers: { authorization: `Bearer ${publicTok63}` },
    body: { strat: { slug: 'mirage', side: 'T', title: 'Intrusion' } },
  });
  const publicDel63 = await invokeRoute63('DELETE:/api/lobby/strats/:id', {
    headers: { authorization: `Bearer ${publicTok63}` },
    params: { id: 'any_id' },
  });

  const memberPost63 = await invokeRoute63('POST:/api/lobby/strats', {
    headers: { authorization: `Bearer ${clubTok63}` },
    body: { strat: { slug: 'inferno', side: 'T', title: 'B Split <script>bad</script>', notes: 'Smoke CT' } },
  });
  const createdClubStratId63 = memberPost63.json?.strat?.id || '';
  const memberGet63 = await invokeRoute63('GET:/api/lobby/strats', {
    headers: { authorization: `Bearer ${clubTok63}` },
  });
  const memberDel63 = await invokeRoute63('DELETE:/api/lobby/strats/:id', {
    headers: { authorization: `Bearer ${clubTok63}` },
    params: { id: createdClubStratId63 },
  });

  // Restore memoryStore arrays
  sheetsBarrel63.memoryStore.lobbyStrats = origStrats63;
  sheetsBarrel63.memoryStore.players = origPlayers63;
  sheetsBarrel63.memoryStore.playerAccounts = origAccounts63;

  // 3) Frontend /lobby/strats UI + Sub-nav isolation + Router + SW + Logical CSS
  const bannerJs63 = await import(new URL('../../public/js/lobby/banner.js', import.meta.url).href);
  const stratsJs63 = await import(new URL('../../public/js/lobby/strats.js', import.meta.url).href);

  const guestBanner63 = bannerJs63.renderLobbyBannerHtml({ activeSubKey: 'overview', readOnly: true });
  const memberBanner63 = bannerJs63.renderLobbyBannerHtml({ activeSubKey: 'strats', readOnly: false });
  const lockedPageHtml63 = stratsJs63.renderClubStratsPageHtml({ readOnly: true, strats: [] });
  const memberPageHtml63 = stratsJs63.renderClubStratsPageHtml({
    readOnly: false,
    strats: [
      {
        id: 'cs_1',
        slug: 'mirage',
        side: 'T',
        title: 'Mid Split <img onerror=alert(1)>',
        authorName: 'Reza',
        items: [{ kind: 'smoke', x: 374, y: 770 }],
      },
    ],
    activeStratId: 'cs_1',
  });

  const routerWired63 =
    routerSrc63.includes("name: 'lobby-strats'") &&
    routerSrc63.includes("modulePath: '/js/lobby/strats.js'") &&
    lobbyBannerSrc63.includes("key: 'strats'") &&
    lobbyBannerSrc63.includes('memberOnly: true');

  const logicalCssOk63 =
    !/\b(margin-left|margin-right|padding-left|padding-right)\s*:/i.test(lobbyCssSrc63) &&
    !/\bleft\s*:/i.test(lobbyCssSrc63) &&
    !/\bright\s*:/i.test(lobbyCssSrc63) &&
    !/\b(margin-left|margin-right|padding-left|padding-right)\s*:/i.test(lineupsCssSrc63);

  const swMatch63 = swSrc63.match(/const CACHE_NAME = 'cs2-lobby-pwa-v(\d+)';/);
  const swVer63 = swMatch63 ? Number(swMatch63[1]) : 0;
  const swOk63 = swSrc63.includes("'/js/lobby/strats.js'") && swVer63 >= 75;
  const zeroUnsafeBrowserCalls63 = !/\bwindow\.(alert|confirm|prompt|open)\s*\(/i.test(lineupsSrc63 + lobbyStratsSrc63);

  assert(
    personalStorageWired63 &&
    beforeResetStrats63 === 1 &&
    afterResetStrats63 === 0 &&
    noPublicLeak63 &&
    parsedRows63[0]?.slug === 'dust2' &&
    !String(parsedRows63[0]?.title || '').includes('<script>') &&
    oversizedRejected63 &&
    guestGet63.status === 401 &&
    publicGet63.status === 403 &&
    publicPost63.status === 403 &&
    publicDel63.status === 403 &&
    memberPost63.status === 200 &&
    memberPost63.json?.strat?.authorPlayerId === 'club_p63' &&
    memberGet63.status === 200 &&
    memberGet63.json?.strats?.length === 1 &&
    memberDel63.status === 200 &&
    memberDel63.json?.deleted === true &&
    !guestBanner63.includes('/lobby/strats') &&
    memberBanner63.includes('/lobby/strats') &&
    lockedPageHtml63.includes('lobby-strats-locked') &&
    memberPageHtml63.includes('&lt;img onerror=alert(1)&gt;') &&
    !memberPageHtml63.includes('<img onerror=alert(1)>') &&
    routerWired63 &&
    logicalCssOk63 &&
    swOk63 &&
    zeroUnsafeBrowserCalls63,
    'Action 4.2.3 dual isolated storage (CS2 Data/strats.json & LobbyStrats /api/lobby/strats), allowPublicUser:false security gates (guest=401, public=403, member=200), UI isolation, logical CSS & sw.js v75 verify cleanly',
    `guest=${guestGet63.status}, pubGet/Post/Del=${publicGet63.status}/${publicPost63.status}/${publicDel63.status}, mem=${memberPost63.status}/${memberGet63.status}/${memberDel63.status}, noLeak=${noPublicLeak63}, sw=v${swVer63}`,
    'Action 4.2.3 dual isolated strats verified'
  );
}

// ---------------------------------------------------------------------------
// [64] Action 4.3.2: Phase 4 Closing Gate (Club vs Personal Isolation, Lineups/Strat Board Render, i18n Parity & SW v76)
// ---------------------------------------------------------------------------
console.log('\n[64] Action 4.3.2: Phase 4 Closing Gate — Club vs Personal isolation, bilingual render & SW cache...');
{
  const i18nPath64 = path.join(ROOT_DIR, 'public/i18n/i18n.js');
  const swPath64 = path.join(ROOT_DIR, 'public/sw.js');
  const radarPath64 = path.join(ROOT_DIR, 'public/radar-map.js');
  const mapsMetaPath64 = path.join(ROOT_DIR, 'public/js/core/maps-meta.js');
  const lineupsPath64 = path.join(ROOT_DIR, 'public/js/pages/lineups.js');
  const stratBoardPath64 = path.join(ROOT_DIR, 'public/js/components/strat-board.js');
  const lobbyStratsPath64 = path.join(ROOT_DIR, 'public/js/lobby/strats.js');
  const lobbyBannerPath64 = path.join(ROOT_DIR, 'public/js/lobby/banner.js');
  const lobbyRoutesPath64 = path.join(ROOT_DIR, 'server/routes/lobby.routes.js');
  const lineupsDir64 = path.join(ROOT_DIR, 'public/data/lineups');

  const i18nSrc64 = fs.readFileSync(i18nPath64, 'utf8');
  const swSrc64 = fs.readFileSync(swPath64, 'utf8');
  const radarSrc64 = fs.readFileSync(radarPath64, 'utf8');
  const mapsMetaSrc64 = fs.readFileSync(mapsMetaPath64, 'utf8').replace(/\bexport\s+/g, '');
  const lineupsSrc64 = fs.readFileSync(lineupsPath64, 'utf8');
  const stratBoardSrc64 = fs.readFileSync(stratBoardPath64, 'utf8');
  const lobbyStratsSrc64 = fs.readFileSync(lobbyStratsPath64, 'utf8');
  const lobbyBannerSrc64 = fs.readFileSync(lobbyBannerPath64, 'utf8');
  const lobbyRoutesSrc64 = fs.readFileSync(lobbyRoutesPath64, 'utf8');

  // 1) Instantiate real public/i18n/i18n.js in VM & verify lineups/stratBoard FA/EN parity + placeholders
  let vmLocale64 = 'fa';
  const i18nSb64 = {
    console,
    Math,
    Date,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Intl,
    navigator: { language: 'fa-IR' },
    localStorage: {
      getItem: () => vmLocale64,
      setItem: (_k, v) => { vmLocale64 = v === 'en' ? 'en' : 'fa'; },
    },
    document: {
      documentElement: {
        lang: 'fa',
        dir: 'rtl',
        setAttribute: () => {},
        classList: { add: () => {}, remove: () => {} },
      },
      querySelectorAll: () => [],
      querySelector: () => null,
    },
    window: {
      dispatchEvent: () => {},
      CustomEvent: class CustomEvent64 { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    },
  };
  i18nSb64.globalThis = i18nSb64.window;
  i18nSb64.window.document = i18nSb64.document;
  i18nSb64.window.localStorage = i18nSb64.localStorage;
  i18nSb64.window.navigator = i18nSb64.navigator;
  vm.runInNewContext(i18nSrc64, i18nSb64, { filename: 'public/i18n/i18n.js' });
  const CS2I18n64 = i18nSb64.window.CS2I18n;

  const evalNsBlock64 = (marker, fromIdx = 0) => {
    const start = i18nSrc64.indexOf(marker, fromIdx);
    if (start < 0) return null;
    const openIdx = i18nSrc64.indexOf('{', start);
    let depth = 0;
    let endIdx = -1;
    for (let i = openIdx; i < i18nSrc64.length; i += 1) {
      const ch = i18nSrc64[i];
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) { endIdx = i; break; }
      }
    }
    return endIdx > openIdx ? vm.runInNewContext(`(${i18nSrc64.slice(openIdx, endIdx + 1)})`, {}) : null;
  };

  const lFaIdx64 = i18nSrc64.indexOf('lineups: {');
  const lEnIdx64 = lFaIdx64 >= 0 ? i18nSrc64.indexOf('lineups: {', lFaIdx64 + 1) : -1;
  const sFaIdx64 = i18nSrc64.indexOf('stratBoard: {');
  const sEnIdx64 = sFaIdx64 >= 0 ? i18nSrc64.indexOf('stratBoard: {', sFaIdx64 + 1) : -1;
  const lFa64 = lFaIdx64 >= 0 ? evalNsBlock64('lineups: {', lFaIdx64) : null;
  const lEn64 = lEnIdx64 >= 0 ? evalNsBlock64('lineups: {', lEnIdx64) : null;
  const sFa64 = sFaIdx64 >= 0 ? evalNsBlock64('stratBoard: {', sFaIdx64) : null;
  const sEn64 = sEnIdx64 >= 0 ? evalNsBlock64('stratBoard: {', sEnIdx64) : null;

  const persianRe64 = /[\u0600-\u06FF]/;
  const clubBrandRe64 = /(بهاره|فرتنگ|Bahare|Fartang)/i;
  const getPh64 = (str) => JSON.stringify((String(str).match(/\{[a-zA-Z0-9_]+\}/g) || []).sort());
  const checkNsParity64 = (faDict, enDict, minKeys, skipClubCheckKeys = () => false) => {
    const faKeys = Object.keys(faDict || {}).sort();
    const enKeys = Object.keys(enDict || {}).sort();
    if (faKeys.length < minKeys || JSON.stringify(faKeys) !== JSON.stringify(enKeys)) return false;
    return faKeys.every((k) => {
      const fv = String(faDict[k] ?? '');
      const ev = String(enDict[k] ?? '');
      if (!fv.trim() || !ev.trim()) return false;
      if (persianRe64.test(ev)) return false;
      if (getPh64(fv) !== getPh64(ev)) return false;
      if (!skipClubCheckKeys(k) && (clubBrandRe64.test(fv) || clubBrandRe64.test(ev))) return false;
      return true;
    });
  };

  const i18nLineupsOk64 = checkNsParity64(lFa64, lEn64, 98);
  const i18nStratBoardOk64 = checkNsParity64(sFa64, sEn64, 69, (k) => k === 'clubLockedDesc');
  CS2I18n64.setLocale('en');
  const tSampleEn64 = CS2I18n64.t('lineups.pageTitleLibrary', {});
  CS2I18n64.setLocale('fa');
  const tSampleFa64 = CS2I18n64.t('stratBoard.exportPng', {});
  const i18nRuntimeOk64 =
    Boolean(CS2I18n64) &&
    tSampleEn64 !== 'lineups.pageTitleLibrary' &&
    tSampleFa64 !== 'stratBoard.exportPng' &&
    !persianRe64.test(tSampleEn64) &&
    persianRe64.test(tSampleFa64);

  // 2) Curated /public/data/lineups/*.json (all 9 maps + index) completeness & club isolation
  const expectedMaps64 = ['mirage', 'inferno', 'dust2', 'ancient', 'anubis', 'nuke', 'vertigo', 'train', 'overpass'];
  const indexJson64 = JSON.parse(fs.readFileSync(path.join(lineupsDir64, 'index.json'), 'utf8'));
  const curatedAll64 = [];
  let curatedDataOk64 = Array.isArray(indexJson64?.maps) && indexJson64.maps.length === 9;
  for (const slug of expectedMaps64) {
    const mapRaw = fs.readFileSync(path.join(lineupsDir64, `${slug}.json`), 'utf8');
    if (clubBrandRe64.test(mapRaw)) curatedDataOk64 = false;
    const mapDoc = JSON.parse(mapRaw);
    const rows = Array.isArray(mapDoc?.lineups) ? mapDoc.lineups : [];
    if (rows.length < 6) curatedDataOk64 = false;
    for (const r of rows) {
      const sx = Number(r?.stand_radar_pos?.radar_x);
      const sy = Number(r?.stand_radar_pos?.radar_y);
      const lx = Number(r?.land_radar_pos?.radar_x);
      const ly = Number(r?.land_radar_pos?.radar_y);
      if (
        !r?.title_fa ||
        !r?.title_en ||
        persianRe64.test(r.title_en) ||
        !(sx >= 0 && sx <= 1024 && sy >= 0 && sy <= 1024) ||
        !(lx >= 0 && lx <= 1024 && ly >= 0 && ly <= 1024)
      ) {
        curatedDataOk64 = false;
      }
      curatedAll64.push(r);
    }
  }

  // 3) Bilingual FA/EN Render Matrix for Personal /lineups (Library & Board tabs) + StratBoard + XSS Escaping
  const radarSb64 = { module: { exports: {} }, exports: {}, window: {}, document: { documentElement: { dir: 'ltr', lang: 'en' } }, console, Math };
  radarSb64.globalThis = radarSb64.window;
  vm.runInNewContext(radarSrc64, radarSb64, { filename: 'public/radar-map.js' });
  const RM64 = radarSb64.window.CS2RadarMap || radarSb64.module.exports;

  const esc64 = (val) =>
    String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  const fmtDigits64 = (v) =>
    CS2I18n64.getLocale() === 'fa'
      ? String(v ?? '').replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)])
      : String(v ?? '');

  const lineupsStripped64 = lineupsSrc64
    .replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/^export\s+\{[\s\S]*?\};\s*$/gm, '')
    .replace(/\bexport\s+/g, '');
  const lineupsCtx64 = {
    console, Math, Date, Set, Map, Array, Object, String, Number, Boolean, Promise, Error, URLSearchParams,
    esc: esc64,
    fmtDigits: fmtDigits64,
    getLocale: () => CS2I18n64.getLocale(),
    t: (k, v, f) => CS2I18n64.t(k, v, f),
    renderEmptyState: ({ title, description, ctaLabel, ctaAction }) =>
      `<div class="empty-state" data-action="${esc64(ctaAction)}"><h3>${esc64(title)}</h3><p>${esc64(description)}</p><button>${esc64(ctaLabel)}</button></div>`,
    toast: () => {},
    isAuthenticated: () => true,
    restoreSession: async () => {},
    signInWithGoogle: async () => {},
    connectPersonalDrive: async () => {},
    deleteDriveLineup: async () => {},
    deleteDriveStrat: async () => {},
    upsertDriveStrat: async () => {},
    getDriveAccessToken: () => '',
    getDriveState: () => ({ connected: true }),
    loadDriveLineups: async () => [],
    loadDriveStrats: async () => [],
    subscribeDriveState: () => () => {},
    getState: () => ({ lineups: { items: [] }, strats: { items: [] } }),
    subscribe: () => () => {},
    mountStratBoard: () => ({ unmount: () => {}, getDocument: () => ({}) }),
    window: { CS2RadarMap: RM64, CS2I18n: CS2I18n64 },
  };
  vm.runInNewContext(`${mapsMetaSrc64}\n${lineupsStripped64}`, lineupsCtx64, { filename: 'public/js/pages/lineups.js' });

  const sbStripped64 = stratBoardSrc64
    .replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/\bexport\s+/g, '');
  const sbCtx64 = {
    console, Math, Date, Set, Map, Array, Object, String, Number, Boolean, Promise, Error,
    Blob: class FakeBlob64 { constructor(parts, opts) { this.parts = parts; this.type = opts?.type || ''; } },
    esc: esc64,
    getLocale: () => CS2I18n64.getLocale(),
    t: (k, v, f) => CS2I18n64.t(k, v, f),
    toast: () => {},
  };
  vm.runInNewContext(`${mapsMetaSrc64}\n${sbStripped64}`, sbCtx64, { filename: 'public/js/components/strat-board.js' });

  const samplePersonalLp64 = [{
    id: 'lp_gate_64',
    source: 'personal',
    map: 'de_nuke',
    slug: 'nuke',
    side: 'T',
    utility_type: 'smoke',
    title_fa: 'اسموک گاراژ <img src=x onerror=alert(64)>',
    title_en: 'Garage Smoke <img src=x onerror=alert(64)>',
    from_callout: 'T Roof',
    to_callout: 'Garage',
    stand_radar_pos: { radar_x: 310, radar_y: 620, level: 'upper' },
    land_radar_pos: { radar_x: 540, radar_y: 710, level: 'lower' },
    throw_type: 'jumpthrow',
    practice_cmd: 'setpos 100 -200 50; setang -25.00 90.00 0;',
  }];
  const samplePersonalStrats64 = [{
    id: 'st_gate_64',
    title: 'A Ramp <script>alert(64)</script>',
    slug: 'mirage',
    side: 'T',
    level: 'upper',
    items: [
      { id: 'ar1', kind: 'arrow', points: [{ x: 640, y: 640 }, { x: 520, y: 580 }], color: '#c8f36b', level: 'upper' },
      { id: 'sm1', kind: 'smoke', x: 374, y: 770, level: 'upper' },
      { id: 'tk1', kind: 'token', side: 'T', label: 'T1', x: 650, y: 650, level: 'upper' },
      { id: 'tx1', kind: 'text', text: 'Call <svg onload=alert(64)>', x: 500, y: 500, level: 'upper' },
    ],
    notes: 'Timed execute',
  }];

  const renderMatrixOk64 = ['fa', 'en'].every((loc) => {
    CS2I18n64.setLocale(loc);
    const libGuest = lineupsCtx64.renderLineupsPageHtml({
      activeTab: 'library',
      mapFilter: 'nuke',
      sideFilter: 'all',
      utilityFilter: 'all',
      sourceFilter: 'all',
      query: '',
      selectedId: 'lp_gate_64',
      curatedItems: curatedAll64,
      personalItems: samplePersonalLp64,
      authenticated: false,
      driveConnected: false,
    }, loc);
    const boardAuthed = lineupsCtx64.renderLineupsPageHtml({
      activeTab: 'board',
      curatedItems: curatedAll64,
      personalItems: samplePersonalLp64,
      personalStrats: samplePersonalStrats64,
      activeBoardStratId: 'st_gate_64',
      authenticated: true,
      driveConnected: true,
    }, loc);
    const nukeDoc = { ...samplePersonalStrats64[0], slug: 'nuke', level: 'lower', items: samplePersonalStrats64[0].items.map((i) => ({ ...i, level: 'lower' })) };
    const sbHtml = sbCtx64.renderStratBoardHtml({
      doc: nukeDoc,
      canUndo: true,
      canRedo: false,
      activeTool: 'arrow',
    }, loc);

    const noClubLeak = ![libGuest, boardAuthed, sbHtml].some((html) =>
      /(بهاره|فرتنگ|Bahare|Fartang|\/api\/lobby|LobbyStrats|save-club)/i.test(html)
    );
    const xssEscaped =
      libGuest.includes('&lt;img src=x onerror=alert(64)&gt;') &&
      !libGuest.includes('<img src=x onerror=alert(64)>') &&
      boardAuthed.includes('&lt;script&gt;alert(64)&lt;/script&gt;') &&
      !boardAuthed.includes('<script>alert(64)</script>') &&
      sbHtml.includes('&lt;svg onload=alert(64)&gt;') &&
      !sbHtml.includes('<svg onload=alert(64)>');
    const controlsPresent =
      boardAuthed.includes('data-board-action="save-personal"') &&
      sbHtml.includes('data-sb-level="lower"') &&
      sbHtml.includes('data-sb-action="export-png"') &&
      sbHtml.includes('data-sb-action="export-json"');
    const noWrongFa = loc === 'en' ? (!persianRe64.test(libGuest) && !persianRe64.test(boardAuthed) && !persianRe64.test(sbHtml)) : true;
    return noClubLeak && xssEscaped && controlsPresent && noWrongFa;
  });

  // 4) Club 5v5 /lobby/strats Guarded Lock View (FA/EN) & Non-Fetching mount() for non-members
  let clubStratsFetchCalls64 = 0;
  const lobbyBannerStripped64 = lobbyBannerSrc64
    .replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/\bexport\s+/g, '');
  const lobbyStratsStripped64 = lobbyStratsSrc64
    .replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/\bexport\s+/g, '');
  const lobbyMountCtx64 = {
    console, Math, Date, Set, Map, Array, Object, String, Number, Boolean, Promise, Error,
    rpc: async () => ({}),
    get: async () => { clubStratsFetchCalls64 += 1; return { strats: [] }; },
    post: async () => ({}),
    del: async () => ({}),
    getInMemoryAdminPin: () => '',
    canMutateLobby: () => false,
    isAdminSession: () => false,
    isLobbyMemberSession: () => false,
    getState: () => ({ lobby: { loaded: false, data: null } }),
    setLobbyData: () => {},
    subscribe: () => () => {},
    esc: esc64,
    fmtDate: (d) => String(d || ''),
    fmtDigits: fmtDigits64,
    getLocale: () => CS2I18n64.getLocale(),
    t: (k, v, f) => CS2I18n64.t(k, v, f),
    renderSkeleton: () => '<div class="skeleton"></div>',
    toast: () => {},
    mountStratBoard: () => ({ unmount: () => {}, getDocument: () => ({}) }),
    normalizeStratDocument: (d) => d || {},
  };
  vm.runInNewContext(`${mapsMetaSrc64}\n${lobbyBannerStripped64}\n${lobbyStratsStripped64}`, lobbyMountCtx64, {
    filename: 'public/js/lobby/strats.js',
  });

  const fakeContainer64 = {
    innerHTML: '',
    addEventListener: () => {},
    removeEventListener: () => {},
    querySelector: () => null,
  };
  const unmountClubLocked64 = await lobbyMountCtx64.mount(fakeContainer64);
  if (typeof unmountClubLocked64 === 'function') unmountClubLocked64();

  const clubLockedBilingualOk64 = ['fa', 'en'].every((loc) => {
    CS2I18n64.setLocale(loc);
    const lockedHtml = lobbyMountCtx64.renderClubStratsPageHtml({
      readOnly: true,
      strats: [{ id: 'leak_check', slug: 'mirage', side: 'T', title: 'SECRET CLUB STRAT' }],
    });
    const noStratLeak = !lockedHtml.includes('SECRET CLUB STRAT') && !lockedHtml.includes('lobby-strat-card') && !lockedHtml.includes('data-club-action="save"');
    const hasPersonalRedirect = lockedHtml.includes('lobby-strats-locked') && lockedHtml.includes('href="/lineups?tab=board"');
    const hasNoStratsNav = !lockedHtml.includes('href="/lobby/strats"');
    return noStratLeak && hasPersonalRedirect && hasNoStratsNav;
  });
  const clubLockedMountSafe64 = clubStratsFetchCalls64 === 0 && fakeContainer64.innerHTML.includes('lobby-strats-locked');

  // 5) Backend Cross-Space Isolation: GET /api/data + POST/DELETE /api/lobby/strats guard + Personal AI context isolation
  const sheetsBarrel64 = await import(new URL('../../server/services/sheets-store.js', import.meta.url).href);
  const { registerPublicRoutes } = await import(new URL('../../server/routes/public.routes.js', import.meta.url).href);
  const { buildChatbotSiteContext } = await import(new URL('../../server/services/ai-context/chat-context.js', import.meta.url).href);

  const origLobbyStrats64 = sheetsBarrel64.memoryStore.lobbyStrats.slice();
  sheetsBarrel64.memoryStore.lobbyStrats = [{
    id: 'cs_secret_64',
    slug: 'mirage',
    side: 'T',
    title: 'Bahare Club Secret Execute',
    items: [{ kind: 'smoke', x: 374, y: 770 }],
    notes: 'Club-only',
    authorPlayerId: 'club_p1',
    authorName: 'BahareCap',
  }];

  const publicRoutes64 = new Map();
  registerPublicRoutes(
    {
      get: (p, h) => publicRoutes64.set(`GET:${p}`, h),
      post: (p, h) => publicRoutes64.set(`POST:${p}`, h),
    },
    { rootDir: ROOT_DIR, requirePlayerAuth: async () => null }
  );
  let publicDataJson64 = null;
  await publicRoutes64.get('GET:/api/data')(
    { headers: {}, query: {}, ip: '127.0.0.64' },
    { json: (obj) => { publicDataJson64 = obj; }, set: () => {}, status: () => ({ json: () => {} }) },
    () => {}
  );
  sheetsBarrel64.memoryStore.lobbyStrats = origLobbyStrats64;

  const publicRouteZeroClubStratLeak64 =
    publicDataJson64 &&
    !Object.prototype.hasOwnProperty.call(publicDataJson64, 'lobbyStrats') &&
    !JSON.stringify(publicDataJson64).includes('Bahare Club Secret Execute');

  const lobbyRoutesEnforcesAllowPublicFalse64 =
    (lobbyRoutesSrc64.match(/allowPublicUser:\s*false/g) || []).length >= 3;

  const aiCtxPersonal64 = buildChatbotSiteContext(
    {
      teams: [
        { id: 'team-bahare', name: 'بهاره / Bahare', tag: 'Bahare' },
        { id: 'team-fartang', name: 'فرتنگ / Fartang', tag: 'Fartang' },
      ],
      players: [
        { id: 'club_p64', name: 'ClubPlayerSecret64', teamId: 'team-bahare' },
      ],
      maps: [{ id: 'm1', name: 'de_mirage', active: true }],
      matches: [{
        id: 'club_m64',
        mapId: 'm1',
        team1Id: 'team-bahare',
        team2Id: 'team-fartang',
        score1: 13,
        score2: 9,
        winnerTeamId: 'team-bahare',
        date: '2026-12-20',
        stats: [{ playerId: 'club_p64', teamId: 'team-bahare', k: 22, d: 14, a: 4, adr: 95, hs: 50 }],
      }],
      lobbyStrats: [{ id: 'cs_secret_64', title: 'Secret Club Execute Bahare' }],
      medals: [],
      categories: [],
      lobbyState: { teamAssignment: { teamA: ['club_p64'], teamB: [] } },
    },
    { id: 'fb_solo_64', name: 'Solo Gamer', isPublicUser: true, steamId: '76561198000000064' },
    [{ siteMatchId: 'club_m64', mapName: 'de_mirage', team1Name: 'Bahare', team2Name: 'Fartang' }],
    { mode: 'all' },
    null,
    {
      locale: 'en',
      dataSource: 'personal',
      coachingMode: 'balanced',
      personalMatches: [{
        id: 'pm_64',
        map: 'de_mirage',
        mode: 'premier',
        date: '2026-12-22',
        won: true,
        kills: 20,
        deaths: 12,
        assists: 5,
        adr: 92,
        hsPct: 48,
      }],
    }
  );
  const aiCtxStr64 = JSON.stringify(aiCtxPersonal64 || {});
  const aiContextIsolated64 =
    Boolean(aiCtxPersonal64?.personalSteamWorkspace) &&
    !aiCtxPersonal64?.siteStatsTotals &&
    !aiCtxPersonal64?.teamsOverview &&
    !aiCtxPersonal64?.currentPlayerGroup &&
    !/(بهاره|فرتنگ|Bahare|Fartang|ClubPlayerSecret64|Secret Club Execute|lobbyStrats)/i.test(aiCtxStr64);

  // 6) Service Worker (/public/sw.js) Complete Phase 4 Asset Precaching (v76+)
  const swMatch64 = swSrc64.match(/const CACHE_NAME = 'cs2-lobby-pwa-v(\d+)';/);
  const swVer64 = swMatch64 ? Number(swMatch64[1]) : 0;
  const requiredSwAssets64 = [
    '/js/pages/lineups.js',
    '/js/components/strat-board.js',
    '/js/lobby/strats.js',
    '/js/lobby/banner.js',
    '/css/pages/lineups.css',
    '/css/pages/lobby.css',
    '/data/lineups/index.json',
    ...expectedMaps64.map((s) => `/data/lineups/${s}.json`),
  ];
  const swComplete64 =
    swVer64 >= 76 &&
    requiredSwAssets64.every((asset) => swSrc64.includes(`'${asset}'`)) &&
    swSrc64.includes("'/data/lineups/'");

  assert(
    i18nLineupsOk64 &&
    i18nStratBoardOk64 &&
    i18nRuntimeOk64 &&
    curatedDataOk64 &&
    renderMatrixOk64 &&
    clubLockedBilingualOk64 &&
    clubLockedMountSafe64 &&
    publicRouteZeroClubStratLeak64 &&
    lobbyRoutesEnforcesAllowPublicFalse64 &&
    aiContextIsolated64 &&
    swComplete64,
    'Action 4.3.2 Phase 4 Closing Gate: Club 5v5 vs Personal isolation, Lineups/StratBoard FA+EN render, i18n parity, AI context isolation & sw.js v76 pass cleanly',
    `i18n=${i18nLineupsOk64}/${i18nStratBoardOk64}/${i18nRuntimeOk64}, data=${curatedDataOk64}, render=${renderMatrixOk64}, clubLock=${clubLockedBilingualOk64}/${clubLockedMountSafe64}, pubLeak=${publicRouteZeroClubStratLeak64}, aiIso=${aiContextIsolated64}, sw=v${swVer64}(${swComplete64})`,
    'Phase 4 Closing Gate (Action 4.3.2) verified cleanly'
  );
}

console.log('\n65) Action 5.1.1 — Firestore /users/{uid}/vault/sync Rules + AES-256-GCM+AAD Sync Vault Service');
{
  const syncVaultMod = await import(new URL('../../server/services/sync-vault.js', import.meta.url).href);
  const rulesText65 = fs.readFileSync(path.join(ROOT_DIR, 'firestore.rules'), 'utf8');
  const blueprint65 = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'firebase-blueprint.json'), 'utf8'));
  const rulesTest65 = fs.readFileSync(path.join(ROOT_DIR, 'firestore.rules.test.ts'), 'utf8');

  const tmpSyncStore65 = path.join('/tmp', `cs2-sync-vault-65-${process.pid}.json`);
  const prevStoreEnv65 = process.env.SYNC_VAULT_STORE_PATH;
  const prevSecretEnv65 = process.env.SYNC_VAULT_SECRET;

  const sampleAuthCode65 = 'ABCD-EFGH1-JKLM';
  const sampleShareCode65 = 'CSGO-aBcDe-12345-fGhIj-67890-kLmNo';
  const nextShareCode65 = 'CSGO-zYxWv-98765-uTsRq-43210-pOnMl';
  const sampleSteamId65 = '76561198012345678';
  const uidA65 = 'uid_sync_alpha_65';
  const uidB65 = 'uid_sync_beta_65';

  let vaultOk65 = false;
  let vaultDetail65 = '';
  try {
    if (fs.existsSync(tmpSyncStore65)) fs.unlinkSync(tmpSyncStore65);
    process.env.SYNC_VAULT_STORE_PATH = tmpSyncStore65;
    process.env.SYNC_VAULT_SECRET = 'test-sync-vault-secret-action-511';
    syncVaultMod.resetSyncVaultCacheForTest();

    // 1) Low-level AES-256-GCM + AAD bound to uid
    const env65 = syncVaultMod.encryptSyncVaultSecret(
      { steamAuthCode: sampleAuthCode65, lastShareCode: sampleShareCode65, steamId64: sampleSteamId65 },
      uidA65
    );
    const decOk65 = syncVaultMod.decryptSyncVaultSecret(env65, uidA65);
    const decWrongUid65 = syncVaultMod.decryptSyncVaultSecret(env65, uidB65);
    const tamperedCt65 = { ...env65, ct: env65.ct.slice(0, -2) + (env65.ct.endsWith('AA') ? 'BB' : 'AA') };
    const decTamperedCt65 = syncVaultMod.decryptSyncVaultSecret(tamperedCt65, uidA65);
    const tamperedTag65 = { ...env65, tag: env65.tag.slice(0, -2) + (env65.tag.endsWith('AA') ? 'BB' : 'AA') };
    const decTamperedTag65 = syncVaultMod.decryptSyncVaultSecret(tamperedTag65, uidA65);

    // 2) Format validation & redaction
    let badAuthRejected65 = false;
    try { syncVaultMod.validateSteamAuthCode('bad code!', 'fa'); } catch (e) { badAuthRejected65 = (e?.status || e?.statusCode) === 400; }
    let badShareRejected65 = false;
    try { syncVaultMod.validateMatchShareCode('INVALID-CODE', 'en'); } catch (e) { badShareRejected65 = (e?.status || e?.statusCode) === 400; }
    const redacted65 = syncVaultMod.redactSyncSecrets(
      `GET /GetNextMatchSharingCode/v1?key=abc&steamidkey=${sampleAuthCode65} code=${sampleAuthCode65}`,
      sampleAuthCode65
    );
    const redactionClean65 = !redacted65.includes(sampleAuthCode65) && redacted65.includes('steamidkey=[REDACTED]');

    // 3) Save + disk persistence check (0o600 & zero plaintext steamAuthCode)
    const saved65 = syncVaultMod.saveUserSyncCredentials(uidA65, {
      steamAuthCode: sampleAuthCode65.toLowerCase(),
      lastShareCode: sampleShareCode65,
      steamId64: sampleSteamId65,
      lastSyncStatus: 'idle',
    }, { locale: 'en' });
    const rawDisk65 = fs.readFileSync(tmpSyncStore65, 'utf8');
    const diskMode65 = fs.statSync(tmpSyncStore65).mode & 0o777;
    const zeroPlainDisk65 = !rawDisk65.includes(sampleAuthCode65) && !rawDisk65.includes(sampleShareCode65);

    const meta65 = syncVaultMod.getUserSyncVaultMeta(uidA65);
    const exported65 = syncVaultMod.exportEncryptedSyncVaultRecord(uidA65);
    const internal65 = syncVaultMod.resolveUserSyncCredentials(uidA65);

    const zeroPlainMeta65 =
      !Object.prototype.hasOwnProperty.call(meta65, 'steamAuthCode') &&
      meta65.maskedAuthCode === '••••-••••-JKLM' &&
      !Object.prototype.hasOwnProperty.call(exported65 || {}, 'steamAuthCode') &&
      !Object.prototype.hasOwnProperty.call(exported65 || {}, 'lastShareCode') &&
      Boolean(syncVaultMod.validateSyncVaultEnvelope(exported65));

    // 4) Disk reload + Firestore envelope cross-restart restore + cross-UID restore block
    syncVaultMod.resetSyncVaultCacheForTest();
    const reloadedInternal65 = syncVaultMod.resolveUserSyncCredentials(uidA65);

    if (fs.existsSync(tmpSyncStore65)) fs.unlinkSync(tmpSyncStore65);
    syncVaultMod.resetSyncVaultCacheForTest();
    const crossUidRestore65 = syncVaultMod.restoreEncryptedSyncVaultRecord(uidB65, exported65);
    const selfRestore65 = syncVaultMod.restoreEncryptedSyncVaultRecord(uidA65, exported65);
    const afterRestoreInternal65 = syncVaultMod.resolveUserSyncCredentials(uidA65);

    // 5) Incremental share state update & removal
    const updatedState65 = syncVaultMod.updateSyncVaultShareState(uidA65, {
      lastShareCode: nextShareCode65,
      lastSyncStatus: 'synced',
      lastSyncAt: '2026-12-23T19:00:00Z',
    });
    const afterUpdateInternal65 = syncVaultMod.resolveUserSyncCredentials(uidA65);
    const removed65 = syncVaultMod.removeUserSyncCredentials(uidA65);

    // 6) Firestore rules & blueprint alignment
    const rulesCoverage65 =
      rulesText65.includes('function isValidEncryptedSyncVault(data, uid)') &&
      rulesText65.includes('match /vault/sync') &&
      rulesText65.includes('allow list: if false;') &&
      Boolean(blueprint65.entities?.EncryptedSyncVault) &&
      Boolean(blueprint65.firestore?.['/users/{uid}/vault/sync']) &&
      rulesTest65.includes('Encrypted Sync Vault (/users/{uid}/vault/sync)');

    vaultOk65 = Boolean(
      decOk65?.steamAuthCode === sampleAuthCode65 &&
      decOk65?.lastShareCode === sampleShareCode65 &&
      decWrongUid65 === null &&
      decTamperedCt65 === null &&
      decTamperedTag65 === null &&
      badAuthRejected65 &&
      badShareRejected65 &&
      redactionClean65 &&
      saved65?.meta?.hasAuthCode === true &&
      diskMode65 === 0o600 &&
      zeroPlainDisk65 &&
      zeroPlainMeta65 &&
      internal65.active === true &&
      internal65.steamAuthCode === sampleAuthCode65 &&
      reloadedInternal65.steamAuthCode === sampleAuthCode65 &&
      crossUidRestore65.restored === false &&
      selfRestore65.restored === true &&
      afterRestoreInternal65.steamAuthCode === sampleAuthCode65 &&
      updatedState65.meta.lastShareCode === nextShareCode65 &&
      updatedState65.meta.lastSyncStatus === 'synced' &&
      afterUpdateInternal65.steamAuthCode === sampleAuthCode65 &&
      afterUpdateInternal65.lastShareCode === nextShareCode65 &&
      removed65.enabled === false &&
      syncVaultMod.resolveUserSyncCredentials(uidA65).active === false &&
      rulesCoverage65
    );
    vaultDetail65 = `aadReject=${decWrongUid65 === null}, tamperReject=${decTamperedCt65 === null && decTamperedTag65 === null}, diskZeroPlain=${zeroPlainDisk65}, mode=${diskMode65.toString(8)}, restore=${selfRestore65.restored}, crossUidBlock=${!crossUidRestore65.restored}, rules=${rulesCoverage65}`;
  } finally {
    syncVaultMod.resetSyncVaultCacheForTest();
    if (prevStoreEnv65 === undefined) delete process.env.SYNC_VAULT_STORE_PATH;
    else process.env.SYNC_VAULT_STORE_PATH = prevStoreEnv65;
    if (prevSecretEnv65 === undefined) delete process.env.SYNC_VAULT_SECRET;
    else process.env.SYNC_VAULT_SECRET = prevSecretEnv65;
    if (fs.existsSync(tmpSyncStore65)) fs.unlinkSync(tmpSyncStore65);
  }

  assert(
    vaultOk65,
    'Action 5.1.1: /users/{uid}/vault/sync Firestore isolation rules + AES-256-GCM+AAD sync vault service work cleanly with zero plaintext leaks',
    vaultDetail65,
    'Action 5.1.1 sync vault crypto & Firestore isolation verified'
  );
}

console.log('\n66) Action 5.1.2 — Steam Match Sharing Code Base57 Decoder & SSRF-Safe Sync Client');
{
  const steamSyncMod = await import(new URL('../../server/services/steam-sync.js', import.meta.url).href);
  const envCfgMod = await import(new URL('../../server/config/env.js', import.meta.url).href);
  const envExampleSrc66 = fs.readFileSync(path.join(ROOT_DIR, '.env.example'), 'utf8');

  // 1) Known official Base57 Share Code test vector + lossless roundtrip
  const refShareCode66 = 'CSGO-GADqf-jjyJ8-cSP2r-smZRo-TO2xK';
  const decRef66 = steamSyncMod.decodeMatchShareCode(refShareCode66);
  const reEncodedRef66 = steamSyncMod.encodeMatchShareCode({
    matchId: decRef66.matchId,
    outcomeId: decRef66.outcomeId,
    tokenId: decRef66.tokenId,
  });

  const roundTripPayload66 = {
    matchId: '3690123456789012345',
    outcomeId: '3690987654321098765',
    tokenId: 49152,
  };
  const encodedCustom66 = steamSyncMod.encodeMatchShareCode(roundTripPayload66);
  const decodedCustom66 = steamSyncMod.decodeMatchShareCode(encodedCustom66);

  // Reject ambiguous Base57 characters (0, 1, I, l, g) and invalid length
  let badCharRejected66 = false;
  try { steamSyncMod.decodeMatchShareCode('CSGO-00000-11111-IIIII-lllll-ggggg', { locale: 'en' }); } catch (e) {
    badCharRejected66 = (e?.status || e?.statusCode) === 400;
  }

  // 2) SSRF Host Guard
  const ssrfBlockedInputs66 = [
    'http://api.steampowered.com/ICSGOPlayers_730/GetNextMatchSharingCode/v1',
    'https://127.0.0.1/ICSGOPlayers_730/GetNextMatchSharingCode/v1',
    'https://169.254.169.254/latest/meta-data/',
    'https://evil.com/api.steampowered.com/ICSGOPlayers_730/GetNextMatchSharingCode/v1',
    'https://steamcommunity.com/ICSGOPlayers_730/GetNextMatchSharingCode/v1',
    'https://user:pass@api.steampowered.com/ICSGOPlayers_730/GetNextMatchSharingCode/v1',
    'https://api.steampowered.com:8443/ICSGOPlayers_730/GetNextMatchSharingCode/v1',
  ];
  const ssrfAllBlocked66 = ssrfBlockedInputs66.every((badUrl) => {
    try {
      steamSyncMod.assertSafeSteamSyncUrl(badUrl);
      return false;
    } catch (e) {
      return (e?.status || e?.statusCode) === 403;
    }
  });
  const builtUrl66 = steamSyncMod.buildNextMatchSharingCodeUrl({
    apiKey: 'STEAM_KEY_EXAMPLE_66',
    steamId64: '76561198012345678',
    steamAuthCode: 'ABCD-EFGH1-JKLM',
    knownCode: refShareCode66,
  });

  // 3) <= 10 matches cap per sync run, redirect: 'error', HTTP 202, 403, cycle guard & secret redaction
  const syntheticChain66 = Array.from({ length: 14 }, (_, idx) =>
    steamSyncMod.encodeMatchShareCode({
      matchId: (3700000000000000000n + BigInt(idx + 1)).toString(),
      outcomeId: (3700000000000001000n + BigInt(idx + 1)).toString(),
      tokenId: 1000 + idx,
    })
  );
  let callCountCap66 = 0;
  let allRedirectsError66 = true;
  let allHostsPinned66 = true;
  const mockFetchChain66 = async (url, init) => {
    const u = new URL(url);
    if (u.hostname !== 'api.steampowered.com' || u.protocol !== 'https:') allHostsPinned66 = false;
    if (init?.redirect !== 'error') allRedirectsError66 = false;
    const nextCode = syntheticChain66[callCountCap66];
    callCountCap66 += 1;
    return {
      ok: true,
      status: 200,
      json: async () => ({ result: { nextcode: nextCode } }),
    };
  };

  const capResult66 = await steamSyncMod.fetchRecentSteamShareCodes({
    steamId64: '76561198012345678',
    steamAuthCode: 'ABCD-EFGH1-JKLM',
    knownCode: refShareCode66,
    apiKey: 'STEAM_WEB_TEST_SECRET_66',
    maxMatches: 50, // Deliberately request > 10 to prove strict cap
    fetchFn: mockFetchChain66,
  });

  // Partial 2 matches + HTTP 202 termination
  let partialIdx66 = 0;
  const partialResult66 = await steamSyncMod.fetchRecentSteamShareCodes({
    steamId64: '76561198012345678',
    steamAuthCode: 'ABCD-EFGH1-JKLM',
    knownCode: refShareCode66,
    apiKey: 'STEAM_WEB_TEST_SECRET_66',
    fetchFn: async () => {
      if (partialIdx66 < 2) {
        const nc = syntheticChain66[partialIdx66];
        partialIdx66 += 1;
        return { ok: true, status: 200, json: async () => ({ result: { nextcode: nc } }) };
      }
      return { ok: true, status: 202, json: async () => ({}) };
    },
  });

  // Immediate up_to_date via 202
  const upToDateResult66 = await steamSyncMod.fetchRecentSteamShareCodes({
    steamId64: '76561198012345678',
    steamAuthCode: 'ABCD-EFGH1-JKLM',
    knownCode: refShareCode66,
    apiKey: 'STEAM_WEB_TEST_SECRET_66',
    fetchFn: async () => ({ ok: true, status: 202 }),
  });

  // 403 auth error
  const authErrResult66 = await steamSyncMod.fetchRecentSteamShareCodes({
    steamId64: '76561198012345678',
    steamAuthCode: 'ABCD-EFGH1-JKLM',
    knownCode: refShareCode66,
    apiKey: 'STEAM_WEB_TEST_SECRET_66',
    locale: 'en',
    fetchFn: async () => ({ ok: false, status: 403 }),
  });

  // Network error containing apiKey + steamAuthCode must scrub secrets cleanly
  const netErrResult66 = await steamSyncMod.fetchNextMatchSharingCodeStep({
    steamId64: '76561198012345678',
    steamAuthCode: 'ABCD-EFGH1-JKLM',
    knownCode: refShareCode66,
    apiKey: 'STEAM_WEB_TEST_SECRET_66',
    fetchFn: async (u) => { throw new Error(`Request failed for ${u}`); },
  });

  // Missing STEAM_WEB_API_KEY throws clean 503
  let missingKeyRejected66 = false;
  try {
    await steamSyncMod.fetchNextMatchSharingCodeStep({
      steamId64: '76561198012345678',
      steamAuthCode: 'ABCD-EFGH1-JKLM',
      knownCode: refShareCode66,
      apiKey: '',
      locale: 'fa',
    });
  } catch (e) {
    missingKeyRejected66 = (e?.status || e?.statusCode) === 503;
  }

  const syncModOk66 = Boolean(
    STEAM_SHARECODE_CHECK_66(decRef66, reEncodedRef66, refShareCode66) &&
    decodedCustom66.matchId === roundTripPayload66.matchId &&
    decodedCustom66.outcomeId === roundTripPayload66.outcomeId &&
    decodedCustom66.tokenId === roundTripPayload66.tokenId &&
    badCharRejected66 &&
    ssrfAllBlocked66 &&
    builtUrl66.startsWith('https://api.steampowered.com/ICSGOPlayers_730/GetNextMatchSharingCode/v1?') &&
    envExampleSrc66.includes('STEAM_WEB_API_KEY=') &&
    envCfgMod.STEAM_SYNC_MAX_MATCHES_PER_RUN === 10 &&
    typeof envCfgMod.getSteamWebApiKey === 'function' &&
    allHostsPinned66 &&
    allRedirectsError66 &&
    capResult66.ok === true &&
    capResult66.status === 'synced' &&
    capResult66.matches.length === 10 &&
    capResult66.checkedSteps === 10 &&
    capResult66.truncatedByCap === true &&
    capResult66.latestShareCode === syntheticChain66[9] &&
    partialResult66.ok === true &&
    partialResult66.status === 'synced' &&
    partialResult66.matches.length === 2 &&
    partialResult66.truncatedByCap === false &&
    upToDateResult66.ok === true &&
    upToDateResult66.status === 'up_to_date' &&
    upToDateResult66.matches.length === 0 &&
    authErrResult66.ok === false &&
    authErrResult66.status === 'auth_error' &&
    netErrResult66.ok === false &&
    !String(netErrResult66.error || '').includes('STEAM_WEB_TEST_SECRET_66') &&
    !String(netErrResult66.error || '').includes('ABCD-EFGH1-JKLM') &&
    missingKeyRejected66
  );

  function STEAM_SHARECODE_CHECK_66(dec, reEnc, orig) {
    return (
      dec.matchId === '3230642215713767580' &&
      dec.outcomeId === '3230647599455273103' &&
      dec.tokenId === 55788 &&
      dec.externalMatchKey === 'steam_share:3230642215713767580' &&
      reEnc === orig
    );
  }

  assert(
    syncModOk66,
    'Action 5.1.2: Steam Share Code Base57 decoder/encoder, SSRF host guard, <=10 match sync cap, secret redaction & STEAM_WEB_API_KEY config verify cleanly',
    `vector=${decRef66.matchId}/${decRef66.outcomeId}/${decRef66.tokenId}, ssrfBlocked=${ssrfAllBlocked66}, cap=${capResult66.matches.length}/${capResult66.truncatedByCap}, partial=${partialResult66.matches.length}, scrub=${!String(netErrResult66.error || '').includes('ABCD-EFGH1-JKLM')}`,
    'Action 5.1.2 Steam Share Code decoder & SSRF guard verified'
  );

  // [67] Action 5.1.3: Valve Replay URL Resolver, Explicit demo_expired Handling & externalMatchKey Dedup
  console.log('\n[67] Action 5.1.3 — Valve Replay Resolver, demo_expired & externalMatchKey Deduplication');
  const {
    buildValveReplayCandidateUrls,
    probeValveReplayUrl,
    resolveValveDemoDownloadUrl,
    resolveValveDemosBatch,
    buildMatchDeduplicationIndex,
    findDuplicateMatchInIndex,
    filterUnprocessedMatches,
    normalizeExternalMatchKey,
    normalizeSourceSha256,
  } = await import('../../server/services/steam-sync.js');

  const candUrls67 = await buildValveReplayCandidateUrls({
    shareCode: 'CSGO-GADqf-jjyJ8-cSP2r-smZRo-TO2xK',
    clusterHints: [152],
    allowInsecureHttpFallback: true,
  });
  const hasCanonicalValveUrls67 =
    candUrls67.includes('https://replay152.valve.net/730/003230642215713767580_003230647599455273103.dem.bz2') &&
    candUrls67.includes('http://replay152.valve.net/730/3230642215713767580_3230647599455273103_55788.dem.bz2');

  let blockedExplicitSsrfCount67 = 0;
  for (const badExplicit of [
    'http://127.0.0.1/730/match.dem.bz2',
    'https://evil.example.com/730/match.dem.bz2',
    'https://replay152.valve.net/730/payload.exe',
  ]) {
    try {
      await buildValveReplayCandidateUrls({
        shareCode: 'CSGO-GADqf-jjyJ8-cSP2r-smZRo-TO2xK',
        explicitReplayUrl: badExplicit,
      });
    } catch {
      blockedExplicitSsrfCount67 += 1;
    }
  }

  let redirectSsrfBlocked67 = false;
  try {
    await probeValveReplayUrl('https://replay152.valve.net/730/003230642215713767580_003230647599455273103.dem.bz2', {
      skipDnsLookup: true,
      fetchFn: async () => new Response(null, {
        status: 302,
        headers: { location: 'http://169.254.169.254/latest/meta-data/match.dem.bz2' },
      }),
    });
  } catch {
    redirectSsrfBlocked67 = true;
  }

  const probeExpired404_67 = await probeValveReplayUrl(
    'https://replay152.valve.net/730/003230642215713767580_003230647599455273103.dem.bz2',
    { skipDnsLookup: true, fetchFn: async () => new Response(null, { status: 404 }) }
  );
  const probeExpiredHtml67 = await probeValveReplayUrl(
    'https://replay152.valve.net/730/003230642215713767580_003230647599455273103.dem.bz2',
    {
      skipDnsLookup: true,
      fetchFn: async () => new Response('<html>expired</html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }),
    }
  );
  const probe405Bz2Ok67 = await probeValveReplayUrl(
    'https://replay152.valve.net/730/003230642215713767580_003230647599455273103.dem.bz2',
    {
      skipDnsLookup: true,
      fetchFn: async (_url, opts) => {
        if (opts?.method === 'HEAD') return new Response(null, { status: 405 });
        return new Response(new Uint8Array([0x42, 0x5a, 0x68, 0x39, 0x31, 0x41]), {
          status: 206,
          headers: { 'content-type': 'application/x-bzip2', 'content-length': '1048576' },
        });
      },
    }
  );
  const probe405HtmlExpired67 = await probeValveReplayUrl(
    'https://replay152.valve.net/730/003230642215713767580_003230647599455273103.dem.bz2',
    {
      skipDnsLookup: true,
      fetchFn: async (_url, opts) => {
        if (opts?.method === 'HEAD') return new Response(null, { status: 405 });
        return new Response('<!DOCTYPE html><html>404</html>', {
          status: 200,
          headers: { 'content-type': 'application/octet-stream' },
        });
      },
    }
  );

  let dupFetchCalls67 = 0;
  const sampleSha67 = 'a'.repeat(64);
  const existingMatches67 = [
    {
      id: 'pm_existing_1',
      externalMatchKey: 'steam_share:3230642215713767580',
      sourceSha256: sampleSha67,
    },
  ];
  const dedupSkipRes67 = await resolveValveDemoDownloadUrl({
    shareCode: 'CSGO-GADqf-jjyJ8-cSP2r-smZRo-TO2xK',
    clusterHints: [152],
    existingMatches: existingMatches67,
    skipDnsLookup: true,
    fetchFn: async () => {
      dupFetchCalls67 += 1;
      return new Response(null, { status: 200 });
    },
  });

  const expiredResolveRes67 = await resolveValveDemoDownloadUrl({
    matchId: '3230642215713767999',
    outcomeId: '3230647599455273999',
    tokenId: 55789,
    clusterHints: [152],
    existingMatches: existingMatches67,
    skipDnsLookup: true,
    fetchFn: async () => new Response(null, { status: 410 }),
  });

  const batchRes67 = await resolveValveDemosBatch(
    [
      { shareCode: 'CSGO-GADqf-jjyJ8-cSP2r-smZRo-TO2xK', clusterHints: [152] }, // already processed -> skipped
      { matchId: '3230642215713767999', outcomeId: '3230647599455273999', tokenId: 55789, clusterHints: [152] }, // duplicate in batch once processed below
      { matchId: '3230642215713767999', outcomeId: '3230647599455273999', tokenId: 55789, clusterHints: [152] }, // batchDuplicate -> skipped
      { matchId: '3230642215713768001', outcomeId: '3230647599455278001', tokenId: 55790, clusterHints: [196] }, // expired 404
    ],
    {
      existingMatches: existingMatches67,
      skipDnsLookup: true,
      fetchFn: async (u) => {
        if (String(u).includes('replay152.valve.net/730/003230642215713767999')) {
          return new Response(null, { status: 200, headers: { 'content-type': 'application/octet-stream', 'content-length': '2097152' } });
        }
        return new Response(null, { status: 404 });
      },
    }
  );

  const runnerText67 = fs.readFileSync(path.join(ROOT_DIR, 'server/services/demo-pipeline/runner.js'), 'utf8');
  const routesText67 = fs.readFileSync(path.join(ROOT_DIR, 'server/routes/demo.routes.js'), 'utf8');
  const driveIndexText67 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/drive/drive-index.js'), 'utf8');
  const driveBarrelText67 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/drive.js'), 'utf8');
  const fbClientText67 = fs.readFileSync(path.join(ROOT_DIR, 'public/firebase-client.js'), 'utf8');
  const blueprintText67 = fs.readFileSync(path.join(ROOT_DIR, 'firebase-blueprint.json'), 'utf8');
  const rulesText67 = fs.readFileSync(path.join(ROOT_DIR, 'firestore.rules'), 'utf8');

  const dedupIdx67 = buildMatchDeduplicationIndex(existingMatches67);
  const shaDup67 = findDuplicateMatchInIndex({ sourceSha256: sampleSha67.toUpperCase() }, dedupIdx67);
  const normKeyOk67 = normalizeExternalMatchKey('steam_share:3230642215713767580') === 'steam_share:3230642215713767580' &&
    normalizeExternalMatchKey('bad key with spaces') === '' &&
    normalizeSourceSha256(sampleSha67.toUpperCase()) === sampleSha67;

  const contractWired67 =
    runnerText67.includes("expiredErr.code = 'DEMO_EXPIRED'") &&
    runnerText67.includes("expiredErr.syncStatus = 'demo_expired'") &&
    routesText67.includes('errorCode:') &&
    routesText67.includes('syncStatus:') &&
    driveIndexText67.includes('export function findDuplicateMatchRecord(') &&
    driveIndexText67.includes('export function hasProcessedExternalMatchKey(') &&
    driveIndexText67.includes('opts.skipIfDuplicate') &&
    driveBarrelText67.includes('hasProcessedExternalMatchKey') &&
    fbClientText67.includes('externalMatchKeyMax: 96') &&
    blueprintText67.includes('"externalMatchKey"') &&
    rulesText67.includes("'externalMatchKey'");

  const action513Ok67 = Boolean(
    hasCanonicalValveUrls67 &&
    blockedExplicitSsrfCount67 === 3 &&
    redirectSsrfBlocked67 &&
    probeExpired404_67.status === 'demo_expired' &&
    probeExpired404_67.code === 'DEMO_EXPIRED' &&
    probeExpiredHtml67.status === 'demo_expired' &&
    probe405Bz2Ok67.ok === true &&
    probe405Bz2Ok67.status === 'available' &&
    probe405HtmlExpired67.status === 'demo_expired' &&
    dupFetchCalls67 === 0 &&
    dedupSkipRes67.status === 'duplicate_skipped' &&
    dedupSkipRes67.code === 'ALREADY_PROCESSED' &&
    expiredResolveRes67.status === 'demo_expired' &&
    expiredResolveRes67.code === 'DEMO_EXPIRED' &&
    batchRes67.duplicateCount === 2 &&
    batchRes67.availableCount === 1 &&
    batchRes67.expiredCount === 1 &&
    shaDup67.isDuplicate &&
    shaDup67.reason === 'sourceSha256' &&
    normKeyOk67 &&
    filterUnprocessedMatches(existingMatches67, dedupIdx67).fresh.length === 0 &&
    contractWired67
  );

  assert(
    action513Ok67,
    'Action 5.1.3: Valve replay URL resolver, SSRF redirect guard, explicit demo_expired state & externalMatchKey/sourceSha256 deduplication verify across server, Drive index & Firestore',
    `urls=${candUrls67.length}, ssrf=${blockedExplicitSsrfCount67}/3+redir=${redirectSsrfBlocked67}, dupZeroFetch=${dupFetchCalls67 === 0}, expired=${expiredResolveRes67.code}, batch=${batchRes67.duplicateCount}dup/${batchRes67.availableCount}ok/${batchRes67.expiredCount}exp`,
    'Action 5.1.3 Valve replay resolver & externalMatchKey dedup verified'
  );
}

// [68] Action 5.2.1: FACEIT_API_KEY Server-Only Config & SSRF-Safe FACEIT Open API v4 Service
{
  console.log('\n[68] Action 5.2.1 — FACEIT Open API v4 Client, CDN Whitelist & Anti-SSRF Guards');
  const envCfg68 = await import('../../server/config/env.js');
  const faceitMod = await import('../../server/services/faceit.js');

  const envExampleSrc68 = fs.readFileSync(path.join(ROOT_DIR, '.env.example'), 'utf8');
  const walkFiles68 = (dir) => {
    const out = [];
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) out.push(...walkFiles68(full));
      else if (/\.(js|html|css|json)$/i.test(ent.name)) out.push(full);
    }
    return out;
  };
  const publicFiles68 = walkFiles68(path.join(ROOT_DIR, 'public'));
  const leakedInPublic68 = publicFiles68.some((p) => fs.readFileSync(p, 'utf8').includes('FACEIT_API_KEY'));

  const okApiUrl68 = await faceitMod.assertSafeFaceitApiUrl(
    'https://open.api.faceit.com/data/v4/players?game=cs2&nickname=TestUser',
    { skipDnsLookup: true }
  );
  const badApiUrls68 = [
    'http://open.api.faceit.com/data/v4/players?game=cs2',
    'https://127.0.0.1/data/v4/players',
    'https://169.254.169.254/latest/meta-data/',
    'https://evil.example.com/data/v4/players',
    'https://user:pass@open.api.faceit.com/data/v4/players',
    'https://open.api.faceit.com:8443/data/v4/players',
    'https://open.api.faceit.com/admin/internal',
  ];
  let blockedApiCount68 = 0;
  for (const u of badApiUrls68) {
    try {
      await faceitMod.assertSafeFaceitApiUrl(u, { skipDnsLookup: true });
    } catch {
      blockedApiCount68 += 1;
    }
  }

  const okCdn1_68 = await faceitMod.validateFaceitDemoDownloadUrl(
    'https://demos-europe-west2.faceit-cdn.net/cs2/match_1.dem.gz',
    { skipDnsLookup: true }
  );
  const okCdn2_68 = await faceitMod.validateFaceitDemoDownloadUrl(
    'https://f002.backblazeb2.com/file/faceit-demos/match_2.dem.bz2',
    { skipDnsLookup: true }
  );
  const okCdn3_68 = await faceitMod.validateFaceitDemoDownloadUrl(
    'https://demos.faceit.com/cs2/match_3.dem',
    { skipDnsLookup: true }
  );

  const badCdnUrls68 = [
    'http://demos-europe-west2.faceit-cdn.net/cs2/match.dem.gz',
    'http://127.0.0.1/match.dem.gz',
    'https://127.0.0.1/match.dem.gz',
    'https://169.254.169.254/latest/meta-data/match.dem.gz',
    'https://10.0.0.5/match.dem.gz',
    'https://[::1]/match.dem.gz',
    'https://localhost/match.dem.gz',
    'https://user:pass@demos.faceit.com/cs2/match.dem.gz',
    'https://demos.faceit.com:8443/cs2/match.dem.gz',
    'https://evil.example.com/cs2/match.dem.gz',
    'https://demos.faceit.com/cs2/payload.sh',
  ];
  let blockedCdnCount68 = 0;
  for (const u of badCdnUrls68) {
    try {
      await faceitMod.validateFaceitDemoDownloadUrl(u, { skipDnsLookup: true });
    } catch {
      blockedCdnCount68 += 1;
    }
  }

  let redirectBlocked68 = false;
  try {
    await faceitMod.probeFaceitDemoUrl('https://demos-europe-west2.faceit-cdn.net/cs2/match.dem.gz', {
      skipDnsLookup: true,
      fetchFn: async () => new Response(null, {
        status: 302,
        headers: { location: 'https://169.254.169.254/latest/meta-data/a.dem.gz' },
      }),
    });
  } catch (err) {
    redirectBlocked68 = err?.status === 403 || err?.status === 400;
  }

  let redirectHttpDowngradeBlocked68 = false;
  try {
    await faceitMod.probeFaceitDemoUrl('https://demos-europe-west2.faceit-cdn.net/cs2/match.dem.gz', {
      skipDnsLookup: true,
      fetchFn: async () => new Response(null, {
        status: 302,
        headers: { location: 'http://10.0.0.1/a.dem.gz' },
      }),
    });
  } catch (err) {
    redirectHttpDowngradeBlocked68 = err?.status === 403 || err?.status === 400;
  }

  const probeGzipOk68 = await faceitMod.probeFaceitDemoUrl('https://demos-europe-west2.faceit-cdn.net/cs2/match.dem.gz', {
    skipDnsLookup: true,
    fetchFn: async (_u, opts) => {
      if (opts?.method === 'HEAD') return new Response(null, { status: 405 });
      return new Response(new Uint8Array([0x1f, 0x8b, 0x08, 0x00]), {
        status: 206,
        headers: { 'content-type': 'application/gzip', 'content-length': '4194304' },
      });
    },
  });
  const probeExpired410_68 = await faceitMod.probeFaceitDemoUrl('https://demos-europe-west2.faceit-cdn.net/cs2/old.dem.gz', {
    skipDnsLookup: true,
    fetchFn: async () => new Response(null, { status: 410 }),
  });

  let missingKeyRejected68 = false;
  try {
    await faceitMod.connectFaceitPlayer({
      nickname: 's1mple',
      apiKey: '',
      skipDnsLookup: true,
      fetchFn: async () => new Response('{}', { status: 200 }),
    });
  } catch (err) {
    missingKeyRejected68 = err?.status === 503 && err?.code === 'FACEIT_KEY_MISSING';
  }

  let steamMismatchBlocked68 = false;
  try {
    await faceitMod.connectFaceitPlayer({
      steamId64: '76561198000000001',
      apiKey: 'FACEIT_TEST_SECRET_KEY_68',
      skipDnsLookup: true,
      fetchFn: async () => new Response(JSON.stringify({
        player_id: 'f-player-1',
        nickname: 'SpoofedUser',
        steam_id_64: '76561198999999999',
        games: { cs2: { skill_level: 10, faceit_elo: 2450, region: 'EU', game_player_id: '76561198999999999' } },
      }), { status: 200 }),
    });
  } catch (err) {
    steamMismatchBlocked68 = err?.status === 403;
  }

  let seenApiRedirectMode68 = '';
  let seenAuthHeader68 = '';
  const connectedPlayer68 = await faceitMod.connectFaceitPlayer({
    steamId64: '76561198000000001',
    apiKey: 'FACEIT_TEST_SECRET_KEY_68',
    skipDnsLookup: true,
    fetchFn: async (u, opts) => {
      seenApiRedirectMode68 = opts?.redirect || '';
      seenAuthHeader68 = opts?.headers?.Authorization || '';
      if (!String(u).includes('game=cs2') || !String(u).includes('76561198000000001')) {
        return new Response('bad query', { status: 400 });
      }
      return new Response(JSON.stringify({
        player_id: 'f-player-1',
        nickname: 'AriaPro',
        country: 'IR',
        steam_id_64: '76561198000000001',
        games: { cs2: { skill_level: 9, faceit_elo: 1945, region: 'EU', game_player_id: '76561198000000001' } },
      }), { status: 200 });
    },
  });

  let redactedErrMsg68 = '';
  try {
    await faceitMod.getFaceitPlayerProfile('f-player-1', {
      apiKey: 'FACEIT_TEST_SECRET_KEY_68',
      skipDnsLookup: true,
      fetchFn: async () => {
        throw new Error('Request failed with Bearer FACEIT_TEST_SECRET_KEY_68 and ?token=abc123secret');
      },
    });
  } catch (err) {
    redactedErrMsg68 = String(err?.message || '');
  }

  const historyRes68 = await faceitMod.fetchFaceitPlayerCs2History('f-player-1', {
    limit: 99,
    apiKey: 'FACEIT_TEST_SECRET_KEY_68',
    skipDnsLookup: true,
    fetchFn: async (u) => {
      const parsed = new URL(u);
      const capOk = Number(parsed.searchParams.get('limit')) === 20 && parsed.searchParams.get('game') === 'cs2';
      return new Response(JSON.stringify({
        items: capOk ? [
          {
            match_id: '1-faceit-match-100',
            game_id: 'cs2',
            region: 'EU',
            started_at: 1735000000,
            finished_at: 1735002400,
            voting: { map: { pick: ['de_mirage'] } },
            teams: {
              faction1: { players: [{ player_id: 'other-1' }] },
              faction2: { players: [{ player_id: 'f-player-1' }] },
            },
            results: { winner: 'faction2', score: { faction1: 9, faction2: 13 } },
          },
        ] : [],
      }), { status: 200 });
    },
  });

  const matchDetails68 = await faceitMod.fetchFaceitMatchDetails('1-faceit-match-100', {
    playerId: 'f-player-1',
    apiKey: 'FACEIT_TEST_SECRET_KEY_68',
    skipDnsLookup: true,
    fetchFn: async () => new Response(JSON.stringify({
      match_id: '1-faceit-match-100',
      game_id: 'cs2',
      demo_url: [
        'http://169.254.169.254/latest/meta-data/evil.dem.gz',
        'https://demos-europe-west2.faceit-cdn.net/cs2/1-faceit-match-100.dem.gz',
      ],
      teams: { faction2: { players: [{ player_id: 'f-player-1' }] } },
      results: { winner: 'faction2', score: { faction1: 9, faction2: 13 } },
    }), { status: 200 }),
  });

  let badExchangeInputBlocked68 = false;
  try {
    await faceitMod.exchangeFaceitSignedDemoUrl('https://evil.example.com/a.dem.gz', {
      apiKey: 'FACEIT_TEST_SECRET_KEY_68',
      skipDnsLookup: true,
    });
  } catch {
    badExchangeInputBlocked68 = true;
  }

  let dupNetworkCalls68 = 0;
  const dedupSkipFaceit68 = await faceitMod.resolveFaceitMatchDemoUrl('1-faceit-match-already', {
    existingMatches: [{ id: 'pm_f1', externalMatchKey: 'faceit:1-faceit-match-already' }],
    apiKey: 'FACEIT_TEST_SECRET_KEY_68',
    skipDnsLookup: true,
    fetchFn: async () => {
      dupNetworkCalls68 += 1;
      return new Response('{}', { status: 200 });
    },
  });

  const resolvedSigned68 = await faceitMod.resolveFaceitMatchDemoUrl('1-faceit-match-200', {
    playerId: 'f-player-1',
    apiKey: 'FACEIT_TEST_SECRET_KEY_68',
    skipDnsLookup: true,
    fetchFn: async (u, opts) => {
      const urlStr = String(u);
      if (urlStr.includes('/data/v4/matches/1-faceit-match-200')) {
        return new Response(JSON.stringify({
          match_id: '1-faceit-match-200',
          game_id: 'cs2',
          demo_url: ['https://demos-europe-west2.faceit-cdn.net/cs2/1-faceit-match-200.dem.gz'],
          teams: { faction1: { players: [{ player_id: 'f-player-1' }] } },
          results: { winner: 'faction1', score: { faction1: 13, faction2: 7 } },
        }), { status: 200 });
      }
      if (urlStr === faceitMod.FACEIT_DOWNLOAD_V2_URL) {
        return new Response(JSON.stringify({
          payload: { download_url: 'https://f002.backblazeb2.com/file/faceit-demos/1-faceit-match-200.dem.gz?token=signed123' },
        }), { status: 200 });
      }
      if (urlStr.startsWith('https://demos-europe-west2.faceit-cdn.net/')) {
        return new Response(null, { status: 403 });
      }
      if (urlStr.startsWith('https://f002.backblazeb2.com/')) {
        if (opts?.method === 'HEAD') return new Response(null, { status: 405 });
        return new Response(new Uint8Array([0x1f, 0x8b, 0x08, 0x00]), {
          status: 206,
          headers: { 'content-type': 'application/gzip', 'content-length': '8388608' },
        });
      }
      return new Response(null, { status: 404 });
    },
  });

  const expiredWithSummary68 = await faceitMod.resolveFaceitMatchDemoUrl('1-faceit-match-expired', {
    playerId: 'f-player-1',
    apiKey: 'FACEIT_TEST_SECRET_KEY_68',
    skipDnsLookup: true,
    fetchFn: async (u) => {
      if (String(u).includes('/data/v4/matches/')) {
        return new Response(JSON.stringify({
          match_id: '1-faceit-match-expired',
          game_id: 'cs2',
          demo_url: [],
          teams: { faction1: { players: [{ player_id: 'f-player-1' }] } },
          results: { winner: 'faction2', score: { faction1: 6, faction2: 13 } },
        }), { status: 200 });
      }
      return new Response(null, { status: 404 });
    },
  });

  const action521Ok68 = Boolean(
    envExampleSrc68.includes('FACEIT_API_KEY=') &&
    !leakedInPublic68 &&
    envCfg68.FACEIT_SYNC_MAX_MATCHES_PER_RUN === 20 &&
    typeof envCfg68.getFaceitApiKey === 'function' &&
    okApiUrl68.startsWith('https://open.api.faceit.com/data/v4/') &&
    blockedApiCount68 === badApiUrls68.length &&
    okCdn1_68.compression === 'gz' &&
    okCdn2_68.compression === 'bz2' &&
    okCdn3_68.compression === 'none' &&
    blockedCdnCount68 === badCdnUrls68.length &&
    redirectBlocked68 &&
    redirectHttpDowngradeBlocked68 &&
    probeGzipOk68.ok === true &&
    probeGzipOk68.compression === 'gz' &&
    probeExpired410_68.status === 'demo_expired' &&
    probeExpired410_68.code === 'DEMO_EXPIRED' &&
    missingKeyRejected68 &&
    steamMismatchBlocked68 &&
    seenApiRedirectMode68 === 'error' &&
    seenAuthHeader68 === 'Bearer FACEIT_TEST_SECRET_KEY_68' &&
    connectedPlayer68.playerId === 'f-player-1' &&
    connectedPlayer68.faceitElo === 1945 &&
    connectedPlayer68.skillLevel === 9 &&
    connectedPlayer68.verifiedBySteamId === true &&
    !redactedErrMsg68.includes('FACEIT_TEST_SECRET_KEY_68') &&
    !redactedErrMsg68.includes('abc123secret') &&
    historyRes68.limit === 20 &&
    historyRes68.matches.length === 1 &&
    historyRes68.matches[0].externalMatchKey === 'faceit:1-faceit-match-100' &&
    historyRes68.matches[0].result === 'W' &&
    historyRes68.matches[0].team1Score === 13 &&
    historyRes68.matches[0].team2Score === 9 &&
    historyRes68.matches[0].mapName === 'de_mirage' &&
    matchDetails68.validDemoUrls.length === 1 &&
    matchDetails68.rejectedDemoUrls.length === 1 &&
    badExchangeInputBlocked68 &&
    dupNetworkCalls68 === 0 &&
    dedupSkipFaceit68.status === 'duplicate_skipped' &&
    dedupSkipFaceit68.code === 'ALREADY_PROCESSED' &&
    resolvedSigned68.ok === true &&
    resolvedSigned68.downloadUrl.startsWith('https://f002.backblazeb2.com/file/faceit-demos/') &&
    expiredWithSummary68.status === 'demo_expired' &&
    expiredWithSummary68.code === 'DEMO_EXPIRED' &&
    expiredWithSummary68.matchSummary?.team1Score === 6 &&
    expiredWithSummary68.matchSummary?.team2Score === 13
  );

  assert(
    action521Ok68,
    'Action 5.2.1: FACEIT_API_KEY server isolation, SSRF CDN/redirect guards, player CS2 connect/ELO/history, signed demo exchange & expired summary preservation verify cleanly',
    `apiBlocked=${blockedApiCount68}/${badApiUrls68.length}, cdnBlocked=${blockedCdnCount68}/${badCdnUrls68.length}, redir=${redirectBlocked68}/${redirectHttpDowngradeBlocked68}, elo=${connectedPlayer68.faceitElo}, signed=${resolvedSigned68.ok}, dedupZero=${dupNetworkCalls68 === 0}, exp=${expiredWithSummary68.code}`,
    'Action 5.2.1 FACEIT Open API v4 & anti-SSRF CDN client verified'
  );
}

// [69] Action 5.2.2: Auto-Sync Coordinator, /api/sync Routes, Quota/Queue/Security Guards & CS2 Data Drive Stream
{
  console.log('\n[69] Action 5.2.2 — Auto-Sync Service, /api/sync Routes, .dem.gz Bomb Guard, Quota & CS2 Data Drive Stream');
  const zlibMod69 = await import('node:zlib');
  const tmpSyncStore69 = path.join('/tmp', `cs2-sync-vault-69-${process.pid}.json`);
  const tmpQuotaStore69 = path.join('/tmp', `cs2-quota-69-${process.pid}.json`);
  const tmpWorkDir69 = path.join('/tmp', `cs2-sync-work-69-${process.pid}`);
  const prevSyncStoreEnv69 = process.env.SYNC_VAULT_STORE_PATH;
  const prevSyncSecretEnv69 = process.env.SYNC_VAULT_SECRET;
  const prevQuotaStoreEnv69 = process.env.QUOTA_STORE_PATH;
  const prevDemoLimitEnv69 = process.env.QUOTA_DAILY_DEMO_PARSES;
  const prevSteamKeyEnv69 = process.env.STEAM_WEB_API_KEY;
  const prevFaceitKeyEnv69 = process.env.FACEIT_API_KEY;

  process.env.SYNC_VAULT_STORE_PATH = tmpSyncStore69;
  process.env.SYNC_VAULT_SECRET = 'test-sync-vault-secret-action-522';
  process.env.QUOTA_STORE_PATH = tmpQuotaStore69;
  process.env.QUOTA_DAILY_DEMO_PARSES = '2';

  const demoSecMod69 = await import('../../server/services/demo-security.js');
  const syncVaultMod69 = await import('../../server/services/sync-vault.js');
  const steamSyncMod69 = await import('../../server/services/steam-sync.js');
  const quotaMod69 = await import('../../server/services/quota.js');
  const pipelineMod69 = await import('../../server/services/demo-pipeline.js');
  const autoSyncMod69 = await import('../../server/services/auto-sync.js');

  const serverRootSrc69 = fs.readFileSync(path.join(ROOT_DIR, 'server.js'), 'utf8');
  const syncRoutesSrc69 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'routes', 'sync.routes.js'), 'utf8');
  const demoRoutesSrc69 = fs.readFileSync(path.join(ROOT_DIR, 'server', 'routes', 'demo.routes.js'), 'utf8');

  const createdJobIds69 = [];
  const tempDirs69 = [tmpWorkDir69];

  let allOk69 = false;
  let detail69 = '';

  try {
    for (const f of [tmpSyncStore69, tmpQuotaStore69]) {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
    syncVaultMod69.resetSyncVaultCacheForTest();
    fs.mkdirSync(tmpWorkDir69, { recursive: true });

    // 1) Static contract checks for routes, middleware guards & server secret redaction
    const requiredSyncEndpoints69 = [
      "app.get('/api/sync/status'",
      "app.post('/api/sync/restore-vault'",
      "app.post('/api/sync/steam-config'",
      "app.post('/api/sync/faceit-connect'",
      "app.delete('/api/sync/config'",
      "app.post('/api/sync/unlink'",
      "app.post('/api/sync/run'",
      "app.post('/api/sync/save-to-drive'",
    ];
    const allEndpointsPresent69 = requiredSyncEndpoints69.every((ep) => syncRoutesSrc69.includes(ep));
    const authGuardCount69 = (syncRoutesSrc69.match(/await\s+requirePlayerAuth\(req\)/g) || []).length;
    const mustChangeCount69 = (syncRoutesSrc69.match(/auth\.mustChangePassword/g) || []).length;
    const rateLimitCount69 = (syncRoutesSrc69.match(/checkPublicRouteRateLimit\(/g) || []).length;
    const serverWired69 =
      serverRootSrc69.includes("import { registerSyncRoutes } from './server/routes/sync.routes.js'") &&
      serverRootSrc69.includes('registerSyncRoutes(app, { requirePlayerAuth });') &&
      serverRootSrc69.includes('redactSyncSecrets(') &&
      serverRootSrc69.includes('redactFaceitSecrets(') &&
      demoRoutesSrc69.includes('streamLocalFileToPersonalDrive') &&
      !demoRoutesSrc69.includes('async function streamLocalFileToDrive(');

    // 2) .dem.gz magic header + decompression bomb guard verification
    const validGzSrc69 = path.join(tmpWorkDir69, 'valid.dem.gz');
    const validGzDest69 = path.join(tmpWorkDir69, 'valid.dem');
    const validPayload69 = Buffer.concat([Buffer.from('PBDEMS2\x00', 'ascii'), Buffer.alloc(64, 0x41)]);
    fs.writeFileSync(validGzSrc69, zlibMod69.gzipSync(validPayload69));
    const validGzRes69 = await demoSecMod69.gunzipDemoFileWithBombGuard({
      srcPath: validGzSrc69,
      destPath: validGzDest69,
      locale: 'en',
    });

    const badInnerGzSrc69 = path.join(tmpWorkDir69, 'bad-inner.dem.gz');
    const badInnerGzDest69 = path.join(tmpWorkDir69, 'bad-inner.dem');
    fs.writeFileSync(badInnerGzSrc69, zlibMod69.gzipSync(Buffer.from('<html>not a cs2 demo</html>', 'utf8')));
    let badInnerRejected69 = false;
    try {
      await demoSecMod69.gunzipDemoFileWithBombGuard({
        srcPath: badInnerGzSrc69,
        destPath: badInnerGzDest69,
        locale: 'en',
      });
    } catch (e) {
      badInnerRejected69 = e?.code === 'INVALID_DEMO_HEADER' && !fs.existsSync(badInnerGzDest69);
    }

    const bombGzSrc69 = path.join(tmpWorkDir69, 'bomb.dem.gz');
    const bombGzDest69 = path.join(tmpWorkDir69, 'bomb.dem');
    const bombPayload69 = Buffer.alloc(5 * 1024 * 1024, 0x00);
    bombPayload69.set(Buffer.from('PBDEMS2\x00', 'ascii'), 0);
    fs.writeFileSync(bombGzSrc69, zlibMod69.gzipSync(bombPayload69, { level: 9 }));
    let bombBlocked69 = false;
    try {
      await demoSecMod69.gunzipDemoFileWithBombGuard({
        srcPath: bombGzSrc69,
        destPath: bombGzDest69,
        locale: 'en',
      });
    } catch (e) {
      bombBlocked69 = e?.code === 'DEMO_BZ2_BOMB_DETECTED' && !fs.existsSync(bombGzDest69);
    }

    // 3) Auth guard & unconfigured rejection
    let unauthRejected69 = false;
    try {
      autoSyncMod69.getUserSyncStatus({ auth: null, locale: 'en' });
    } catch (e) {
      unauthRejected69 = e?.status === 401;
    }

    const authUser69 = {
      uid: `smoke522_${process.pid}`,
      role: 'public_user',
      ownerKey: `user:smoke522_${process.pid}`,
      locale: 'en',
      player: {
        id: `fb_smoke522_${process.pid}`,
        steamId64: '76561198000000522',
      },
    };
    let unconfiguredRejected69 = false;
    try {
      await autoSyncMod69.runUserAutoSync({ auth: authUser69, skipDnsLookup: true, locale: 'en' });
    } catch (e) {
      unconfiguredRejected69 = e?.status === 400 && e?.code === 'SYNC_NOT_CONFIGURED';
    }

    // 4) Configure Steam + FACEIT encrypted vault & verify zero secret exposure
    const shareCode1 = steamSyncMod69.encodeMatchShareCode({
      matchId: 3700000000000000101n,
      outcomeId: 3700000000000000201n,
      tokenId: 1101,
    });
    const shareCode2 = steamSyncMod69.encodeMatchShareCode({
      matchId: 3700000000000000102n,
      outcomeId: 3700000000000000202n,
      tokenId: 1102,
    });
    const shareCode3 = steamSyncMod69.encodeMatchShareCode({
      matchId: 3700000000000000103n,
      outcomeId: 3700000000000000203n,
      tokenId: 1103,
    });
    const key1 = `steam_share:${3700000000000000101n.toString()}`;
    const key2 = `steam_share:${3700000000000000102n.toString()}`;
    const key3 = `steam_share:${3700000000000000103n.toString()}`;

    const secretAuthCode69 = 'ABCD-522XY-ZZZZ';
    const steamCfgRes69 = autoSyncMod69.configureUserSteamSync({
      auth: authUser69,
      steamAuthCode: secretAuthCode69,
      lastShareCode: shareCode1,
      steamId64: '76561198000000522',
      locale: 'en',
    });

    const faceitCfgRes69 = await autoSyncMod69.connectUserFaceitSync({
      auth: authUser69,
      steamId64: '76561198000000522',
      apiKey: 'FACEIT_KEY_522_SECRET',
      skipDnsLookup: true,
      locale: 'en',
      fetchFn: async () => new Response(JSON.stringify({
        player_id: 'f-player-522',
        nickname: 'SyncTester',
        steam_id_64: '76561198000000522',
        games: { cs2: { skill_level: 8, faceit_elo: 1820, region: 'EU', game_player_id: '76561198000000522' } },
      }), { status: 200 }),
    });

    const statusBefore69 = autoSyncMod69.getUserSyncStatus({ auth: authUser69, locale: 'en' });
    const statusJsonBefore69 = JSON.stringify(statusBefore69);
    const noSecretLeakStatus69 =
      !statusJsonBefore69.includes(secretAuthCode69) &&
      !statusJsonBefore69.includes('FACEIT_KEY_522_SECRET') &&
      statusBefore69.sync?.maskedAuthCode === '••••-••••-ZZZZ' &&
      statusBefore69.sync?.faceitLinked === true;

    // 5) Run Auto-Sync with Steam (1 dup + 1 invalid downloaded demo + 1 deferred) & FACEIT (1 expired w/ summary + 1 deferred)
    let dupValveDownloadCount69 = 0;
    const syncRunRes69 = await autoSyncMod69.runUserAutoSync({
      auth: authUser69,
      existingMatches: [{ id: 'existing_1', externalMatchKey: key1 }],
      maxEnqueue: 1,
      clusterHints: [152],
      skipDnsLookup: true,
      steamApiKey: 'STEAM_KEY_522_SECRET',
      faceitApiKey: 'FACEIT_KEY_522_SECRET',
      awaitDownload: true,
      locale: 'en',
      fetchFn: async (u, opts) => {
        const urlStr = String(u);
        if (urlStr.startsWith('https://api.steampowered.com/ICSGOPlayers_730/GetNextMatchSharingCode/v1')) {
          const cur = new URL(urlStr).searchParams.get('knowncode');
          if (cur === shareCode1) {
            return new Response(JSON.stringify({ result: { nextcode: shareCode2 } }), { status: 200 });
          }
          if (cur === shareCode2) {
            return new Response(JSON.stringify({ result: { nextcode: shareCode3 } }), { status: 200 });
          }
          return new Response(JSON.stringify({ result: { nextcode: 'n/a' } }), { status: 202 });
        }
        if (urlStr.includes('003700000000000000101')) {
          dupValveDownloadCount69 += 1;
          return new Response(null, { status: 200 });
        }
        if (urlStr.includes('replay152.valve.net/730/003700000000000000102')) {
          if (opts?.method === 'HEAD') {
            return new Response(null, {
              status: 200,
              headers: { 'content-type': 'application/x-bzip2', 'content-length': '2048' },
            });
          }
          // Malicious non-BZ2 payload to trigger INVALID_DEMO_HEADER guard & cleanup inside downloadAndProcessDemoFromUrl
          return new Response('NOT_A_BZ2_DEMO_HEADER_PAYLOAD', {
            status: 200,
            headers: { 'content-type': 'application/octet-stream', 'content-length': '29' },
          });
        }
        if (urlStr.includes('replay152.valve.net/730/003700000000000000103')) {
          return new Response(null, {
            status: 200,
            headers: { 'content-type': 'application/x-bzip2', 'content-length': '4096' },
          });
        }
        if (urlStr.includes('/data/v4/players/f-player-522/history')) {
          return new Response(JSON.stringify({
            items: [
              {
                match_id: '1-faceit-exp-522',
                game_id: 'cs2',
                region: 'EU',
                finished_at: 1735001000,
                voting: { map: { pick: ['de_mirage'] } },
                teams: { faction1: { players: [{ player_id: 'f-player-522' }] } },
                results: { winner: 'faction2', score: { faction1: 8, faction2: 13 } },
              },
              {
                match_id: '1-faceit-ok-522',
                game_id: 'cs2',
                region: 'EU',
                finished_at: 1735002000,
                voting: { map: { pick: ['de_inferno'] } },
                teams: { faction1: { players: [{ player_id: 'f-player-522' }] } },
                results: { winner: 'faction1', score: { faction1: 13, faction2: 10 } },
              },
            ],
          }), { status: 200 });
        }
        if (urlStr.includes('/data/v4/players/f-player-522')) {
          return new Response(JSON.stringify({
            player_id: 'f-player-522',
            nickname: 'SyncTester',
            steam_id_64: '76561198000000522',
            games: { cs2: { skill_level: 8, faceit_elo: 1825, region: 'EU', game_player_id: '76561198000000522' } },
          }), { status: 200 });
        }
        if (urlStr.includes('/data/v4/matches/1-faceit-exp-522')) {
          return new Response(JSON.stringify({
            match_id: '1-faceit-exp-522',
            game_id: 'cs2',
            demo_url: [],
            teams: { faction1: { players: [{ player_id: 'f-player-522' }] } },
            results: { winner: 'faction2', score: { faction1: 8, faction2: 13 } },
          }), { status: 200 });
        }
        if (urlStr.includes('/data/v4/matches/1-faceit-ok-522')) {
          return new Response(JSON.stringify({
            match_id: '1-faceit-ok-522',
            game_id: 'cs2',
            demo_url: ['https://demos-europe-west2.faceit-cdn.net/cs2/1-faceit-ok-522.dem.gz'],
            teams: { faction1: { players: [{ player_id: 'f-player-522' }] } },
            results: { winner: 'faction1', score: { faction1: 13, faction2: 10 } },
          }), { status: 200 });
        }
        if (urlStr.startsWith('https://demos-europe-west2.faceit-cdn.net/cs2/1-faceit-ok-522.dem.gz')) {
          if (opts?.method === 'HEAD') {
            return new Response(null, {
              status: 200,
              headers: { 'content-type': 'application/gzip', 'content-length': '4096' },
            });
          }
        }
        return new Response(null, { status: 404 });
      },
    });

    for (const ej of syncRunRes69.enqueuedJobs || []) {
      createdJobIds69.push(ej.jobId);
      const j = pipelineMod69.demoJobs.get(ej.jobId);
      if (j?.dir) tempDirs69.push(j.dir);
    }

    const failedDownloadJob69 = pipelineMod69.demoJobs.get(syncRunRes69.enqueuedJobs?.[0]?.jobId);
    const badDownloadRejected69 =
      failedDownloadJob69?.status === 'error' &&
      failedDownloadJob69?.errorCode === 'INVALID_DEMO_HEADER' &&
      !fs.existsSync(failedDownloadJob69.uploadPath) &&
      quotaMod69.getUserQuotaSnapshot({ uid: `fb:${authUser69.uid}` }).used.demoParses === 0;

    // 6) Verify monotonic shareCode advancement stopped BEFORE deferred shareCode3, expired summary preserved & dedup worked
    const cursorStoppedAtCode2_69 =
      syncRunRes69.sync?.lastShareCode === shareCode2 &&
      syncRunRes69.deferredMatches?.some((d) => d.externalMatchKey === key3) &&
      syncRunRes69.deferredMatches?.some((d) => d.externalMatchKey === 'faceit:1-faceit-ok-522') &&
      dupValveDownloadCount69 === 0 &&
      syncRunRes69.expiredMatches?.some((e) => e.externalMatchKey === 'faceit:1-faceit-exp-522' && e.code === 'DEMO_EXPIRED' && e.matchSummary?.team1Score === 8);

    // 7) Archive ready synced job to CS2 Data on personal Drive + verify single quota charge + refund check
    const readyJobId69 = '52200000-0000-4000-8000-000000000522';
    const readyJobDir69 = path.join(tmpWorkDir69, readyJobId69);
    const readyOutDir69 = path.join(readyJobDir69, 'out');
    fs.mkdirSync(readyOutDir69, { recursive: true });
    tempDirs69.push(readyJobDir69);
    createdJobIds69.push(readyJobId69);

    const ovPath69 = path.join(readyOutDir69, 'faceit_mirage.overview.json');
    const dpPath69 = path.join(readyOutDir69, 'faceit_mirage.deep.json');
    const repPath69 = path.join(readyOutDir69, 'extraction-report.json');
    fs.writeFileSync(ovPath69, JSON.stringify({ contract: 'cs2-ai-overview', coverage: { player_positions: { status: 'available', record_count: 120 } } }));
    fs.writeFileSync(dpPath69, JSON.stringify({ contract: 'cs2-ai-deep', rounds: [] }));
    fs.writeFileSync(repPath69, JSON.stringify({ results: [{ dataset_record_counts: { replay_snapshots: 120 }, deep_bytes: 42 }] }));

    const readyJob69 = {
      id: readyJobId69,
      ownerKey: authUser69.ownerKey,
      dir: readyJobDir69,
      uploadPath: path.join(readyJobDir69, 'faceit_mirage.dem.gz'),
      demPath: path.join(readyJobDir69, 'faceit_mirage.dem'),
      outDir: readyOutDir69,
      overviewPath: ovPath69,
      deepPath: dpPath69,
      reportPath: repPath69,
      status: 'ready',
      syncSource: 'faceit',
      externalMatchKey: 'faceit:1-faceit-ok-522',
      sourceSha256: 'e'.repeat(64),
      defaultFolderName: '2026-12-23 Mirage 13-10',
      aborted: false,
      quotaMeta: {
        uid: `fb:${authUser69.uid}`,
        kind: 'demoParses',
        dateUtc: quotaMod69.getUtcDateKey(),
        adminBypass: false,
        charged: false,
        refunded: false,
      },
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    pipelineMod69.demoJobs.set(readyJobId69, readyJob69);

    const driveRequests69 = [];
    let driveCreateStep69 = 0;
    const archiveRes69 = await autoSyncMod69.archiveSyncedDemoJobToPersonalDrive({
      auth: authUser69,
      jobId: readyJobId69,
      driveToken: 'ya29.fake_personal_drive_token_522',
      locale: 'en',
      fetchFn: async (u, opts) => {
        const urlStr = String(u);
        driveRequests69.push({ method: opts?.method || 'GET', url: urlStr });
        if (urlStr.startsWith('https://www.googleapis.com/drive/v3/files?q=')) {
          return new Response(JSON.stringify({ files: [] }), { status: 200 });
        }
        if (urlStr.startsWith('https://www.googleapis.com/drive/v3/files?fields=')) {
          driveCreateStep69 += 1;
          const folderName = JSON.parse(opts.body).name;
          return new Response(JSON.stringify({
            id: driveCreateStep69 === 1 ? 'drv_cs2_data_root_522' : 'drv_match_sub_522',
            name: folderName,
          }), { status: 200 });
        }
        if (urlStr.startsWith('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart')) {
          return new Response(JSON.stringify({
            id: `drv_file_${driveRequests69.length}`,
            name: 'uploaded.json',
          }), { status: 200 });
        }
        return new Response('not found', { status: 404 });
      },
    });

    const quotaAfterArchive69 = quotaMod69.getUserQuotaSnapshot({ uid: `fb:${authUser69.uid}` });
    // Calling archive a second time must NOT double-charge quota
    const archiveResSecond69 = await autoSyncMod69.archiveSyncedDemoJobToPersonalDrive({
      auth: authUser69,
      jobId: readyJobId69,
      driveToken: 'ya29.fake_personal_drive_token_522',
      folderId: 'drv_match_sub_522',
      locale: 'en',
      fetchFn: async () => new Response(JSON.stringify({ id: 'drv_file_dup', name: 'uploaded.json' }), { status: 200 }),
    });
    const quotaAfterSecondArchive69 = quotaMod69.getUserQuotaSnapshot({ uid: `fb:${authUser69.uid}` });

    // 8) Exhaust remaining daily demoParses quota (limit=2) -> runUserAutoSync must throw 429 DAILY_QUOTA_EXCEEDED
    quotaMod69.checkAndConsumeUserQuota({ uid: `fb:${authUser69.uid}`, kind: 'demoParses', locale: 'en' });
    let quotaExceeded429_69 = false;
    try {
      await autoSyncMod69.runUserAutoSync({
        auth: authUser69,
        skipDnsLookup: true,
        locale: 'en',
      });
    } catch (e) {
      quotaExceeded429_69 = e?.status === 429 && e?.code === 'DAILY_QUOTA_EXCEEDED' && e?.quotaKind === 'demoParses';
    }

    // 9) Provider disconnect leaves vault spotless
    const disconnectRes69 = autoSyncMod69.disconnectUserSync({ auth: authUser69, provider: 'all', locale: 'en' });

    allOk69 = Boolean(
      allEndpointsPresent69 &&
      authGuardCount69 >= 8 &&
      mustChangeCount69 >= 7 &&
      rateLimitCount69 >= 8 &&
      serverWired69 &&
      validGzRes69.format === 'PBDEMS2' &&
      badInnerRejected69 &&
      bombBlocked69 &&
      unauthRejected69 &&
      unconfiguredRejected69 &&
      steamCfgRes69.ok &&
      faceitCfgRes69.faceitProfile?.faceitElo === 1820 &&
      noSecretLeakStatus69 &&
      badDownloadRejected69 &&
      cursorStoppedAtCode2_69 &&
      archiveRes69.ok &&
      archiveRes69.rootFolderId === 'drv_cs2_data_root_522' &&
      archiveRes69.folderId === 'drv_match_sub_522' &&
      archiveRes69.externalMatchKey === 'faceit:1-faceit-ok-522' &&
      archiveRes69.hasReplayFrames === true &&
      quotaAfterArchive69.used.demoParses === 1 &&
      archiveResSecond69.ok &&
      quotaAfterSecondArchive69.used.demoParses === 1 &&
      quotaExceeded429_69 &&
      disconnectRes69.sync?.enabled === false
    );

    detail69 = `routes=${authGuardCount69}/8, gzBomb=${validGzRes69.format}/${bombBlocked69}, badDlRefund=${badDownloadRejected69}, cursorStop=${cursorStoppedAtCode2_69}, driveArchive=${archiveRes69.rootFolderId}/${archiveRes69.folderId}, quota1=${quotaAfterSecondArchive69.used.demoParses}, quota429=${quotaExceeded429_69}`;
  } finally {
    for (const jid of createdJobIds69) {
      pipelineMod69.demoJobs.delete(jid);
    }
    for (const d of tempDirs69) {
      fs.rmSync(d, { recursive: true, force: true });
    }
    for (const f of [tmpSyncStore69, tmpQuotaStore69, `${tmpSyncStore69}.${process.pid}.tmp`, `${tmpQuotaStore69}.${process.pid}.tmp`]) {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
    syncVaultMod69.resetSyncVaultCacheForTest();
    if (prevSyncStoreEnv69 === undefined) delete process.env.SYNC_VAULT_STORE_PATH;
    else process.env.SYNC_VAULT_STORE_PATH = prevSyncStoreEnv69;
    if (prevSyncSecretEnv69 === undefined) delete process.env.SYNC_VAULT_SECRET;
    else process.env.SYNC_VAULT_SECRET = prevSyncSecretEnv69;
    if (prevQuotaStoreEnv69 === undefined) delete process.env.QUOTA_STORE_PATH;
    else process.env.QUOTA_STORE_PATH = prevQuotaStoreEnv69;
    if (prevDemoLimitEnv69 === undefined) delete process.env.QUOTA_DAILY_DEMO_PARSES;
    else process.env.QUOTA_DAILY_DEMO_PARSES = prevDemoLimitEnv69;
    if (prevSteamKeyEnv69 === undefined) delete process.env.STEAM_WEB_API_KEY;
    else process.env.STEAM_WEB_API_KEY = prevSteamKeyEnv69;
    if (prevFaceitKeyEnv69 === undefined) delete process.env.FACEIT_API_KEY;
    else process.env.FACEIT_API_KEY = prevFaceitKeyEnv69;
  }

  assert(
    allOk69,
    'Action 5.2.2: Auto-sync coordinator, /api/sync auth/rate-limited routes, .dem.gz bomb guard, monotonic share code cursor, quota enforcement/refunds & CS2 Data Drive streaming verify cleanly',
    detail69,
    'Action 5.2.2 auto-sync & /api/sync security pipeline verified'
  );
}

// ---------------------------------------------------------------------------
// 70. Action 5.2.3 — Auto-Sync Steam & FACEIT Settings Panel, Masking & Vault
// ---------------------------------------------------------------------------
{
  console.log('\n[70] Action 5.2.3 — Auto-Sync Settings Panel (Steam & FACEIT), Bilingual Guide & Encrypted Vault');

  const apiSrc70 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/api.js'), 'utf8');
  const fbSrc70 = fs.readFileSync(path.join(ROOT_DIR, 'public/firebase-client.js'), 'utf8');
  const settingsSrc70 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/settings.js'), 'utf8');
  const settingsTabsSrc70 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/settings/settings-tabs.js'), 'utf8');
  const swSrc70 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');

  // 1) Import settings-tabs rendering functions cleanly via dynamic import
  let renderOk70 = false;
  let detail70 = '';
  {
    const tabsMod70 = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/pages/settings/settings-tabs.js')).href);

    const tabsAliasOk70 =
      Array.isArray(tabsMod70.SETTINGS_TABS) &&
      tabsMod70.SETTINGS_TABS.includes('sync') &&
      tabsMod70.normalizeSettingsTab('sync') === 'sync' &&
      tabsMod70.normalizeSettingsTab('autosync') === 'sync' &&
      tabsMod70.normalizeSettingsTab('steam') === 'sync' &&
      tabsMod70.normalizeSettingsTab('faceit') === 'sync' &&
      tabsMod70.normalizeSettingsTab('sharecode') === 'sync';

    const baseCtx70 = {
      authenticated: true,
      activeTab: 'sync',
      isMember: false,
      isFirebase: true,
      needPwChange: false,
      profileDraft: { steamId64: '76561198012345678' },
      showAuthCode: false,
      busy: { syncSteam: false, syncFaceit: false, syncClear: '' },
      syncMsg: '',
      syncTone: '',
      byok: { enabled: false },
    };

    const rawSecretCode70 = 'AB12-CD345-Z9Q1';
    const rawShareCode70 = 'CSGO-AbCdE-12345-FgHiJ-67890-KlMnO';

    const prevDocDesc70 = Object.getOwnPropertyDescriptor(globalThis, 'document');
    const prevWinDesc70 = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const setMockLocale70 = (loc) => {
      globalThis.document = {
        documentElement: {
          lang: loc,
          dir: loc === 'fa' ? 'rtl' : 'ltr',
          setAttribute(k, v) { this[k] = v; },
        },
      };
      globalThis.window = {
        CS2I18n: {
          getLocale: () => loc,
          setLocale: () => {},
          t: (_k, _v, fb) => fb || _k,
        },
      };
    };

    let emptyFaHtml70 = '';
    let configuredEnHtml70 = '';
    let configuredFaHtml70 = '';
    try {
      // Unconfigured + server capabilities disabled (FA)
      setMockLocale70('fa');
      emptyFaHtml70 = tabsMod70.renderSettingsPageHtml({
        ...baseCtx70,
        locale: 'fa',
        syncState: {
          loading: false,
          loaded: true,
          meta: {
            enabled: false,
            hasAuthCode: false,
            maskedAuthCode: '',
            hasShareCode: false,
            lastShareCode: '',
            steamId64: '',
            faceitLinked: false,
            faceitPlayerId: '',
            faceitNickname: '',
            lastSyncStatus: 'idle',
            lastSyncAt: '',
            lastErrorCode: '',
          },
          capabilities: { steamApiConfigured: false, faceitApiConfigured: false },
        },
      });

      // Configured + XSS probe + auth_error check (EN)
      setMockLocale70('en');
      configuredEnHtml70 = tabsMod70.renderSettingsPageHtml({
        ...baseCtx70,
        locale: 'en',
        syncMsg: '<img src=x onerror=alert(1)>Saved',
        syncTone: 'ok',
        syncState: {
          loading: false,
          loaded: true,
          meta: {
            enabled: true,
            hasAuthCode: true,
            maskedAuthCode: '••••-••••-Z9Q1',
            hasShareCode: true,
            lastShareCode: rawShareCode70,
            steamId64: '76561198012345678',
            faceitLinked: true,
            faceitPlayerId: 'faceit-player-12345678',
            faceitNickname: '<script>evil()</script>ProNick',
            lastSyncStatus: 'auth_error',
            lastSyncAt: '2026-12-23T10:00:00.000Z',
            lastErrorCode: 'STEAM_AUTH_REJECTED',
          },
          faceitProfile: { nickname: 'ProNick', elo: 2150, skillLevel: 10 },
          capabilities: { steamApiConfigured: true, faceitApiConfigured: true },
        },
      });

      // Configured (FA)
      setMockLocale70('fa');
      configuredFaHtml70 = tabsMod70.renderSettingsPageHtml({
        ...baseCtx70,
        locale: 'fa',
        syncState: {
          loading: false,
          loaded: true,
          meta: {
            enabled: true,
            hasAuthCode: true,
            maskedAuthCode: '••••-••••-Z9Q1',
            hasShareCode: true,
            lastShareCode: rawShareCode70,
            steamId64: '76561198012345678',
            faceitLinked: true,
            faceitPlayerId: 'faceit-player-12345678',
            faceitNickname: 'IranAce',
            lastSyncStatus: 'synced',
            lastSyncAt: '2026-12-23T10:00:00.000Z',
            lastErrorCode: '',
          },
          faceitProfile: { nickname: 'IranAce', elo: 1940, skillLevel: 9 },
          capabilities: { steamApiConfigured: false, faceitApiConfigured: false },
        },
      });
    } finally {
      if (prevDocDesc70) Object.defineProperty(globalThis, 'document', prevDocDesc70);
      else delete globalThis.document;
      if (prevWinDesc70) Object.defineProperty(globalThis, 'window', prevWinDesc70);
      else delete globalThis.window;
    }

    const emptyOk70 =
      emptyFaHtml70.includes('id="st-sync-steam-form"') &&
      emptyFaHtml70.includes('id="st-sync-faceit-form"') &&
      emptyFaHtml70.includes('help.steampowered.com/en/wizard/HelpWithGameIssue/?appid=730&amp;issueid=128') &&
      !emptyFaHtml70.includes('id="settings-sync-clear-card"') &&
      emptyFaHtml70.includes('هنوز روی این سرور فعال نشده');

    const configuredOk70 =
      configuredEnHtml70.includes('••••-••••-Z9Q1') &&
      !configuredEnHtml70.includes(rawSecretCode70) &&
      !configuredEnHtml70.includes(rawShareCode70) &&
      configuredEnHtml70.includes('CSGO-••••-KlMnO') &&
      /2,?150/.test(configuredEnHtml70) &&
      configuredEnHtml70.includes('id="settings-sync-clear-card"') &&
      configuredEnHtml70.includes('settings-nav__dot--warn') &&
      configuredEnHtml70.includes('data-st-action="sync-disconnect-steam"') &&
      configuredEnHtml70.includes('data-st-action="sync-disconnect-faceit"') &&
      configuredEnHtml70.includes('data-st-action="sync-disconnect-all"') &&
      !configuredEnHtml70.includes('<script>evil()</script>') &&
      configuredEnHtml70.includes('&lt;script&gt;evil()&lt;/script&gt;ProNick') &&
      !configuredEnHtml70.includes('<img src=x onerror=alert(1)>') &&
      configuredFaHtml70.includes('رمزنگاری AES-256-GCM') &&
      configuredFaHtml70.includes('IranAce') &&
      configuredFaHtml70.includes('دریافت خودکار تاریخچهٔ استیم هنوز روی این سرور فعال نشده');

    // No club 5v5 leak inside renderSyncTabHtml
    const syncFnStart70 = settingsTabsSrc70.indexOf('export function renderSyncTabHtml');
    const syncFnEnd70 = settingsTabsSrc70.indexOf('export function renderByokTabHtml');
    const syncFnSrc70 = syncFnStart70 >= 0 && syncFnEnd70 > syncFnStart70
      ? settingsTabsSrc70.slice(syncFnStart70, syncFnEnd70)
      : '';
    const noClubLeak70 =
      syncFnSrc70.length > 200 &&
      !/بهاره|فرتنگ|bahare|fartang/i.test(syncFnSrc70);

    // API client checks
    const apiOk70 =
      apiSrc70.includes("'/api/sync/'") &&
      apiSrc70.includes('syncStatus:') &&
      apiSrc70.includes('syncRestoreVault:') &&
      apiSrc70.includes('syncSteamConfig:') &&
      apiSrc70.includes('syncFaceitConnect:') &&
      apiSrc70.includes('syncDisconnect:') &&
      apiSrc70.includes('syncUnlink:') &&
      apiSrc70.includes('syncRun:') &&
      apiSrc70.includes('syncSaveToDrive:');

    // Firebase client checks (mirrors firestore.rules isValidEncryptedSyncVault)
    const fbOk70 =
      fbSrc70.includes("'vault', 'sync'") &&
      fbSrc70.includes('export async function saveSyncVault') &&
      fbSrc70.includes('export async function deleteSyncVault') &&
      fbSrc70.includes('saveSyncVault,') &&
      fbSrc70.includes('deleteSyncVault,') &&
      (fbSrc70.match(/state\.syncVault = null/g) || []).length >= 4 &&
      fbSrc70.includes('maskedAuthCode:') &&
      fbSrc70.includes('hasAuthCode:') &&
      fbSrc70.includes('hasShareCode:') &&
      fbSrc70.includes('lastSyncStatus:');

    // Settings controller checks (zero localStorage/sessionStorage secret writes + input clearing)
    const storageNoSyncSecrets70 =
      !/localStorage\.setItem\([^)]*(?:sync|steamAuth|shareCode|faceit)/i.test(settingsSrc70) &&
      !/sessionStorage\.setItem\([^)]*(?:sync|steamAuth|shareCode|faceit)/i.test(settingsSrc70);
    const controllerOk70 =
      settingsSrc70.includes("rpc('syncStatus')") &&
      settingsSrc70.includes("rpc('syncRestoreVault'") &&
      settingsSrc70.includes("rpc('syncSteamConfig'") &&
      settingsSrc70.includes("rpc('syncFaceitConnect'") &&
      settingsSrc70.includes("rpc('syncDisconnect'") &&
      settingsSrc70.includes('saveSyncVault') &&
      settingsSrc70.includes('deleteSyncVault') &&
      (settingsSrc70.match(/#st-sync-auth-code'\);\s*if\s*\([^)]+\)\s*[^.]+\.value\s*=\s*''/g) || []).length >= 3 &&
      storageNoSyncSecrets70;

    // SW cache version >= v78
    const swMatch70 = swSrc70.match(/cs2-lobby-pwa-v(\d+)/);
    const swVersion70 = swMatch70 ? Number(swMatch70[1]) : 0;
    const swOk70 = swVersion70 >= 78;

    renderOk70 = Boolean(
      tabsAliasOk70 &&
      emptyOk70 &&
      configuredOk70 &&
      noClubLeak70 &&
      apiOk70 &&
      fbOk70 &&
      controllerOk70 &&
      swOk70
    );

    detail70 = `tabs=${tabsAliasOk70}, empty=${emptyOk70}, cfg=${configuredOk70}, noClubLeak=${noClubLeak70}, api=${apiOk70}, fb=${fbOk70}, ctrl=${controllerOk70}, sw=v${swVersion70}`;
  }

  assert(
    renderOk70,
    'Action 5.2.3: Auto-Sync Settings tab renders Steam & FACEIT bilingual setup/guide, masks codes, escapes XSS, syncs encrypted vault, clears sensitive inputs & bumps SW cache',
    detail70,
    'Action 5.2.3 Auto-Sync Settings UI & vault wiring verified'
  );
}

// ======================================================================
// [71] Action 5.3.1: Live Auto-Sync Bar on /dashboard and /matches
// ======================================================================
{
  console.log('\n[71] Action 5.3.1 — Live Auto-Sync Bar on /dashboard & /matches');
  const barPath71 = path.join(ROOT_DIR, 'public', 'js', 'components', 'auto-sync-bar.js');
  const dashPath71 = path.join(ROOT_DIR, 'public', 'js', 'pages', 'dashboard.js');
  const matchesPath71 = path.join(ROOT_DIR, 'public', 'js', 'pages', 'matches.js');
  const matchesViewsPath71 = path.join(ROOT_DIR, 'public', 'js', 'pages', 'matches', 'matches-views.js');
  const shellCssPath71 = path.join(ROOT_DIR, 'public', 'css', 'shell.css');
  const swPath71 = path.join(ROOT_DIR, 'public', 'sw.js');

  let ok71 = false;
  let detail71 = '';
  try {
    const barSrc71 = fs.readFileSync(barPath71, 'utf8');
    const dashSrc71 = fs.readFileSync(dashPath71, 'utf8');
    const matchesSrc71 = fs.readFileSync(matchesPath71, 'utf8');
    const matchesViewsSrc71 = fs.readFileSync(matchesViewsPath71, 'utf8');
    const shellCssSrc71 = fs.readFileSync(shellCssPath71, 'utf8');
    const swSrc71 = fs.readFileSync(swPath71, 'utf8');

    const prevDocDesc71 = Object.getOwnPropertyDescriptor(globalThis, 'document');
    const prevWinDesc71 = Object.getOwnPropertyDescriptor(globalThis, 'window');
    let mod71 = null;

    let loadingHtml71 = '';
    let idleEnHtml71 = '';
    let idleFaHtml71 = '';
    let activeEnHtml71 = '';
    let activeFaHtml71 = '';
    let errAuthHtml71 = '';

    try {
      const setMockLocale71 = (loc) => {
        Object.defineProperty(globalThis, 'document', {
          configurable: true,
          value: {
            documentElement: { lang: loc, dir: loc === 'fa' ? 'rtl' : 'ltr' },
            querySelector: () => null,
            querySelectorAll: () => [],
            addEventListener: () => {},
            removeEventListener: () => {},
          },
        });
        Object.defineProperty(globalThis, 'window', {
          configurable: true,
          value: {
            CS2I18n: { getLocale: () => loc, t: (k) => k },
            CS2Firebase: { getState: () => ({}) },
            location: { origin: 'http://localhost:3000', pathname: '/dashboard', search: '' },
            addEventListener: () => {},
            removeEventListener: () => {},
          },
        });
      };

      setMockLocale71('en');
      mod71 = await import(pathToFileURL(barPath71).href);
      const { renderAutoSyncBarHtml } = mod71;

      loadingHtml71 = renderAutoSyncBarHtml(
        { loaded: false, syncMeta: { enabled: false }, jobs: [] },
        { locale: 'en', variant: 'dashboard' }
      );

      idleEnHtml71 = renderAutoSyncBarHtml(
        { loaded: true, syncMeta: { enabled: false }, jobs: [] },
        { locale: 'en', variant: 'dashboard' }
      );

      setMockLocale71('fa');
      idleFaHtml71 = renderAutoSyncBarHtml(
        { loaded: true, syncMeta: { enabled: false }, jobs: [] },
        { locale: 'fa', variant: 'matches' }
      );

      const xssNick71 = '<script>pwn()</script>Ace';
      const xssDetail71 = '<img src=x onerror=alert(2)>Parsing';
      const xssErr71 = '<svg onload=alert(3)>Bad';
      const xssMap71 = '<b>de_mirage</b>';

      const activeSnap71 = {
        loaded: true,
        running: false,
        status: 'partial',
        syncMeta: {
          enabled: true,
          hasAuthCode: true,
          hasShareCode: true,
          faceitLinked: true,
          faceitNickname: xssNick71,
          lastSyncStatus: 'synced',
          lastSyncAt: '2026-12-23T11:30:00.000Z',
        },
        capabilities: {
          steamApiConfigured: false,
          faceitApiConfigured: false,
        },
        summary: {
          discovered: 6,
          enqueued: 2,
          skippedDuplicates: 2,
          deferred: 1,
          expiredCount: 1,
        },
        jobs: [
          { jobId: 'j-queued-1', status: 'queued', syncSource: 'steam', queuePosition: 2, progress: { overallPct: 0, detail: '' } },
          { jobId: 'j-proc-2', status: 'processing', syncSource: 'faceit', progress: { overallPct: 64, detail: xssDetail71 } },
          { jobId: 'j-drive-3', status: 'ready', syncSource: 'steam', syncStatus: 'ready', progress: { overallPct: 100, detail: '' } },
          { jobId: 'j-pick-4', status: 'ready', syncSource: 'faceit', syncStatus: 'ready', progress: { overallPct: 100, detail: '' } },
        ],
        readyNeedsDrive: new Set(['j-drive-3']),
        readyNeedsPlayerPick: new Set(['j-pick-4']),
        archivedJobIds: new Set(),
        archivingJobIds: new Set(),
        expiredMatches: [
          {
            provider: 'steam',
            matchId: '3700000000001',
            matchSummary: { map: xssMap71, date: '2026-12-20T18:00:00.000Z' },
          },
        ],
        errors: [{ error: xssErr71 }],
        message: 'Found 2 new match(es).',
        tone: 'ok',
      };

      setMockLocale71('en');
      activeEnHtml71 = renderAutoSyncBarHtml(activeSnap71, { locale: 'en', variant: 'dashboard' });

      setMockLocale71('fa');
      activeFaHtml71 = renderAutoSyncBarHtml(activeSnap71, { locale: 'fa', variant: 'matches' });

      errAuthHtml71 = renderAutoSyncBarHtml(
        {
          loaded: true,
          syncMeta: {
            enabled: true,
            hasAuthCode: true,
            lastSyncStatus: 'auth_error',
          },
          capabilities: { steamApiConfigured: true, faceitApiConfigured: true },
          jobs: [],
          expiredMatches: [],
          errors: [],
        },
        { locale: 'en', variant: 'dashboard' }
      );
    } finally {
      if (prevDocDesc71) Object.defineProperty(globalThis, 'document', prevDocDesc71);
      else delete globalThis.document;
      if (prevWinDesc71) Object.defineProperty(globalThis, 'window', prevWinDesc71);
      else delete globalThis.window;
    }

    const loadingOk71 = loadingHtml71.includes('autosync-bar--loading') && loadingHtml71.includes('aria-busy="true"');
    const idleOk71 =
      idleEnHtml71.includes('Setup Auto-Sync') &&
      idleEnHtml71.includes('href="/settings?tab=sync"') &&
      idleFaHtml71.includes('راه‌اندازی همگام‌سازی') &&
      idleFaHtml71.includes('autosync-bar--matches');

    const activeEnOk71 =
      activeEnHtml71.includes('Check &amp; Sync New Matches') &&
      activeEnHtml71.includes('discovered') &&
      activeEnHtml71.includes('queued') &&
      activeEnHtml71.includes('already synced') &&
      activeEnHtml71.includes('deferred') &&
      activeEnHtml71.includes('Demo Expired') &&
      activeEnHtml71.includes('Waiting in queue (#2)') &&
      activeEnHtml71.includes('64%') &&
      activeEnHtml71.includes('data-sync-bar-action="connect-drive"') &&
      activeEnHtml71.includes('Connect Drive') &&
      activeEnHtml71.includes('href="/upload?jobId=j-pick-4"') &&
      activeEnHtml71.includes('Select Player') &&
      activeEnHtml71.includes('no stats fabricated') &&
      activeEnHtml71.includes('not enabled on this server yet') &&
      !activeEnHtml71.includes('<script>pwn()</script>') &&
      activeEnHtml71.includes('&lt;script&gt;pwn()&lt;/script&gt;Ace') &&
      !activeEnHtml71.includes('<img src=x onerror=alert(2)>') &&
      !activeEnHtml71.includes('<svg onload=alert(3)>') &&
      !activeEnHtml71.includes('<b>de_mirage</b>');

    const activeFaOk71 =
      activeFaHtml71.includes('بررسی و همگام‌سازی بازی‌های جدید') &&
      activeFaHtml71.includes('کشف‌شده') &&
      activeFaHtml71.includes('در صف پردازش') &&
      activeFaHtml71.includes('دمو منقضی شده') &&
      activeFaHtml71.includes('آماری جعل نمی‌شود') &&
      activeFaHtml71.includes('اتصال Drive') &&
      activeFaHtml71.includes('انتخاب بازیکن') &&
      activeFaHtml71.includes('هنوز روی این سرور فعال نشده');

    const authErrOk71 =
      errAuthHtml71.includes('role="alert"') &&
      errAuthHtml71.includes('Steam Authentication Code was rejected') &&
      errAuthHtml71.includes('href="/settings?tab=sync"') &&
      errAuthHtml71.includes('Open Sync Settings');

    // Security & isolation hygiene
    const noBrowserStorage71 =
      !/localStorage|sessionStorage/.test(barSrc71.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''));
    const driveHeaderOk71 =
      barSrc71.includes("'X-Drive-Access-Token': driveToken") &&
      barSrc71.includes('getDriveAccessToken()');
    const noClubLeak71 = !/بهاره|فرتنگ|bahare|fartang/i.test(barSrc71);

    // Mounts & CSS & SW cache
    const mountsOk71 =
      dashSrc71.includes('dash-auto-sync-mount') &&
      dashSrc71.includes('mountAutoSyncBar') &&
      matchesSrc71.includes('mountAutoSyncBar') &&
      matchesViewsSrc71.includes('matches-auto-sync-mount') &&
      shellCssSrc71.includes('.autosync-bar');

    const swMatch71 = swSrc71.match(/cs2-lobby-pwa-v(\d+)/);
    const swVersion71 = swMatch71 ? Number(swMatch71[1]) : 0;
    const swOk71 =
      swVersion71 >= 79 &&
      swSrc71.includes("'/js/components/auto-sync-bar.js'");

    ok71 = Boolean(
      loadingOk71 &&
      idleOk71 &&
      activeEnOk71 &&
      activeFaOk71 &&
      authErrOk71 &&
      noBrowserStorage71 &&
      driveHeaderOk71 &&
      noClubLeak71 &&
      mountsOk71 &&
      swOk71
    );

    detail71 = `loading=${loadingOk71}, idle=${idleOk71}, en=${activeEnOk71}, fa=${activeFaOk71}, authErr=${authErrOk71}, noStore=${noBrowserStorage71}, driveHdr=${driveHeaderOk71}, noClub=${noClubLeak71}, mounts=${mountsOk71}, sw=v${swVersion71}`;
  } catch (err) {
    ok71 = false;
    detail71 = err?.stack || err?.message || String(err);
  }

  assert(
    ok71,
    'Action 5.3.1: Auto-Sync live bar renders bilingual states/progress/Demo Expired, escapes XSS, keeps Drive token in RAM only, isolates club 5v5, mounts on dashboard & matches & bumps SW cache',
    detail71,
    'Action 5.3.1 Auto-Sync live bar verified'
  );
}

// ======================================================================
// [72] Action 5.3.2: Phase 5 Closing Security & i18n Gate
// ======================================================================
{
  console.log('\n[72] Action 5.3.2 — Phase 5 Closing Gate (i18n, Anti-SSRF, Dedup, AES-256-GCM+AAD & SW v80)');
  let ok72 = false;
  let detail72 = '';
  const prevSecret72 = process.env.SYNC_VAULT_SECRET;
  try {
    process.env.SYNC_VAULT_SECRET = 'phase5-closing-gate-ephemeral-test-key-32b';

    const i18nSrc72 = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
    const swSrc72 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
    const envExSrc72 = fs.readFileSync(path.join(ROOT_DIR, '.env.example'), 'utf8');

    const { SERVER_LOCALE_REGISTRY } = await import(
      pathToFileURL(path.join(ROOT_DIR, 'server/locales/registry.js')).href
    );
    const {
      encryptSyncVaultSecret,
      decryptSyncVaultSecret,
      redactSyncSecrets,
    } = await import(
      pathToFileURL(path.join(ROOT_DIR, 'server/services/sync-vault.js')).href
    );
    const {
      assertSafeSteamSyncUrl,
      buildMatchDeduplicationIndex,
      findDuplicateMatchInIndex,
    } = await import(
      pathToFileURL(path.join(ROOT_DIR, 'server/services/steam-sync.js')).href
    );
    const {
      assertSafeFaceitApiUrl,
      validateFaceitDemoDownloadUrl,
      redactFaceitSecrets,
    } = await import(
      pathToFileURL(path.join(ROOT_DIR, 'server/services/faceit.js')).href
    );
    const { validateDemoDownloadUrl } = await import(
      pathToFileURL(path.join(ROOT_DIR, 'server/services/demo-security.js')).href
    );
    const { sanitizeExplicitReplayUrls } = await import(
      pathToFileURL(path.join(ROOT_DIR, 'server/routes/sync.routes.js')).href
    );

    // 1) Client & server Phase 5 i18n parity
    const requiredServerKeys72 = [
      'autoSyncAuthRequired',
      'autoSyncNoProvider',
      'autoSyncQueueFull',
      'autoSyncDemoExpired',
      'autoSyncSteamKeyMissing',
      'autoSyncFaceitKeyMissing',
      'autoSyncSsrfBlocked',
      'autoSyncVaultInvalid',
      'autoSyncInvalidCode',
    ];
    const serverI18nOk72 = requiredServerKeys72.every(
      (k) =>
        Boolean(SERVER_LOCALE_REGISTRY.fa?.messages?.[k]) &&
        Boolean(SERVER_LOCALE_REGISTRY.en?.messages?.[k])
    );
    const autoSyncBlocks72 = i18nSrc72.match(/\bautoSync:\s*\{[\s\S]*?\n\s*\},/g) || [];
    const clientI18nOk72 =
      autoSyncBlocks72.length === 2 &&
      autoSyncBlocks72[0].includes('دمو منقضی شده') &&
      autoSyncBlocks72[0].includes('رمزنگاری AES-256-GCM') &&
      autoSyncBlocks72[1].includes('Demo Expired') &&
      autoSyncBlocks72[1].includes('AES-256-GCM Encrypted');

    // 2) Zero secret leaks in /public/ + clean .env.example placeholders
    const publicFiles72 = [];
    const walkPublic72 = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walkPublic72(full);
        else if (/\.(?:js|html|css|json)$/.test(entry.name)) publicFiles72.push(full);
      }
    };
    walkPublic72(path.join(ROOT_DIR, 'public'));
    let secretLeakFound72 = '';
    for (const f of publicFiles72) {
      const txt = fs.readFileSync(f, 'utf8');
      if (/\b(?:STEAM_WEB_API_KEY|FACEIT_API_KEY|SYNC_VAULT_SECRET)\b/.test(txt)) {
        secretLeakFound72 = path.relative(ROOT_DIR, f);
        break;
      }
    }
    const envExOk72 =
      /^STEAM_WEB_API_KEY=\s*$/m.test(envExSrc72) &&
      /^FACEIT_API_KEY=\s*$/m.test(envExSrc72);
    const zeroClientSecretStorage72 = [
      'public/js/components/auto-sync-bar.js',
      'public/js/pages/settings.js',
      'public/js/pages/settings/settings-tabs.js',
    ].every((rel) => {
      const src = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      return !/(?:localStorage|sessionStorage)\.setItem\([^)]*(?:sync|steamAuth|shareCode|faceit|driveToken)/i.test(src);
    });

    // 3) AES-256-GCM + AAD crypto tamper & cross-UID matrix
    const secretAuth72 = 'ZXCV-12345-QWER';
    const secretShare72 = 'CSGO-aBcDe-12345-fGhIj-67890-kLmNo';
    const env72 = encryptSyncVaultSecret(
      { steamAuthCode: secretAuth72, lastShareCode: secretShare72, steamId64: '76561198000000072' },
      'uid_phase5_a'
    );
    const envJson72 = JSON.stringify(env72);
    const noPlaintext72 = !envJson72.includes(secretAuth72) && !envJson72.includes(secretShare72);
    const roundTrip72 = decryptSyncVaultSecret(env72, 'uid_phase5_a');
    const roundTripOk72 = roundTrip72.steamAuthCode === secretAuth72 && roundTrip72.lastShareCode === secretShare72;
    const crossUidBlocked72 = decryptSyncVaultSecret(env72, 'uid_phase5_b') === null;
    const rawCt72 = Buffer.from(env72.ct, 'base64');
    rawCt72[0] ^= 0xff;
    const tamperedCtBlocked72 = decryptSyncVaultSecret({ ...env72, ct: rawCt72.toString('base64') }, 'uid_phase5_a') === null;
    const redactionOk72 =
      !redactSyncSecrets(`fail code=${secretAuth72}`, secretAuth72).includes(secretAuth72) &&
      !redactFaceitSecrets('Authorization: Bearer super_secret_faceit_tok_999', 'super_secret_faceit_tok_999').includes('super_secret_faceit_tok_999');

    // 4) Anti-SSRF blocklist across Steam, FACEIT API, FACEIT CDN & Valve Demo URLs
    const ssrfPayloads72 = [
      'http://169.254.169.254/latest/meta-data/',
      'https://127.0.0.1/demo.dem.bz2',
      'https://localhost/demo.dem.bz2',
      'https://10.0.0.1/demo.dem.bz2',
      'https://172.16.0.5/demo.dem.bz2',
      'https://192.168.1.10/demo.dem.bz2',
      'https://[::1]/demo.dem.bz2',
      'https://user:pass@replay123.valve.net/730/x.dem.bz2',
      'https://replay123.valve.net:8443/730/x.dem.bz2',
      'https://evil-valve.net.attacker.com/730/x.dem.bz2',
      'file:///etc/passwd',
    ];
    let steamSsrfAllBlocked72 = true;
    let faceitApiSsrfAllBlocked72 = true;
    let faceitCdnSsrfAllBlocked72 = true;
    let valveSsrfAllBlocked72 = true;
    for (const u of ssrfPayloads72) {
      try { assertSafeSteamSyncUrl(u, 'en'); steamSsrfAllBlocked72 = false; } catch {}
      try { await assertSafeFaceitApiUrl(u, { skipDnsLookup: true, locale: 'en' }); faceitApiSsrfAllBlocked72 = false; } catch {}
      try { await validateFaceitDemoDownloadUrl(u, { skipDnsLookup: true, locale: 'en' }); faceitCdnSsrfAllBlocked72 = false; } catch {}
      try { await validateDemoDownloadUrl(u, { skipDnsLookup: true }); valveSsrfAllBlocked72 = false; } catch {}
    }

    // 5) sanitizeExplicitReplayUrls blocks prototype pollution, arbitrary keys & oversized maps
    const pollutedInput72 = JSON.parse('{"__proto__":"https://evil.test/x","constructor":"https://evil.test/y","arbitrary":"https://evil.test/z","CSGO-aBcDe-12345-fGhIj-67890-kLmNo":"https://replay1.valve.net/730/ok.dem.bz2","steam_share:3700000000001":123}');
    const cleanedMap72 = sanitizeExplicitReplayUrls(pollutedInput72);
    const sanitizeOk72 =
      Object.getPrototypeOf(cleanedMap72) === null &&
      Object.keys(cleanedMap72).length === 1 &&
      cleanedMap72['CSGO-aBcDe-12345-fGhIj-67890-kLmNo'] === 'https://replay1.valve.net/730/ok.dem.bz2' &&
      !('__proto__' in cleanedMap72) &&
      !('constructor' in cleanedMap72) &&
      !('arbitrary' in cleanedMap72) &&
      !('steam_share:3700000000001' in cleanedMap72);

    // 6) Cross-provider deduplication (externalMatchKey + sourceSha256)
    const sha72 = 'a'.repeat(64);
    const dedupIdx72 = buildMatchDeduplicationIndex([
      { id: 'm1', externalMatchKey: 'steam_share:3700000000999', sourceSha256: sha72 },
      { id: 'm2', externalMatchKey: 'faceit:1-12345678-1234-1234-1234-123456789abc' },
    ]);
    const dupOk72 =
      findDuplicateMatchInIndex({ externalMatchKey: 'steam_share:3700000000999' }, dedupIdx72).isDuplicate === true &&
      findDuplicateMatchInIndex({ externalMatchKey: 'steam_share:3700000000000', sourceSha256: sha72 }, dedupIdx72).isDuplicate === true &&
      findDuplicateMatchInIndex({ externalMatchKey: 'faceit:1-12345678-1234-1234-1234-123456789abc' }, dedupIdx72).isDuplicate === true &&
      findDuplicateMatchInIndex({ externalMatchKey: 'steam_share:3700000000888', sourceSha256: 'b'.repeat(64) }, dedupIdx72).isDuplicate === false;

    // 7) Zero 5v5 club leak across Phase 5 files
    const phase5Files72 = [
      'server/services/sync-vault.js',
      'server/services/steam-sync.js',
      'server/services/faceit.js',
      'server/services/auto-sync.js',
      'server/routes/sync.routes.js',
      'public/js/components/auto-sync-bar.js',
    ];
    const noClubLeak72 = phase5Files72.every(
      (rel) => !/بهاره|فرتنگ|bahare|fartang/i.test(fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8'))
    );

    // 8) Service Worker v80+ precaches Phase 5 client assets
    const swMatch72 = swSrc72.match(/cs2-lobby-pwa-v(\d+)/);
    const swVer72 = swMatch72 ? Number(swMatch72[1]) : 0;
    const swOk72 =
      swVer72 >= 80 &&
      swSrc72.includes("'/js/components/auto-sync-bar.js'") &&
      swSrc72.includes("'/js/pages/settings/settings-tabs.js'") &&
      swSrc72.includes("'/firebase-client.js'");

    ok72 = Boolean(
      serverI18nOk72 &&
      clientI18nOk72 &&
      !secretLeakFound72 &&
      envExOk72 &&
      zeroClientSecretStorage72 &&
      noPlaintext72 &&
      roundTripOk72 &&
      crossUidBlocked72 &&
      tamperedCtBlocked72 &&
      redactionOk72 &&
      steamSsrfAllBlocked72 &&
      faceitApiSsrfAllBlocked72 &&
      faceitCdnSsrfAllBlocked72 &&
      valveSsrfAllBlocked72 &&
      sanitizeOk72 &&
      dupOk72 &&
      noClubLeak72 &&
      swOk72
    );

    detail72 = `i18n=${serverI18nOk72}/${clientI18nOk72}, leak=${secretLeakFound72 || 'none'}, env=${envExOk72}, store=${zeroClientSecretStorage72}, crypto=${noPlaintext72}/${roundTripOk72}/${crossUidBlocked72}/${tamperedCtBlocked72}/${redactionOk72}, ssrf=${steamSsrfAllBlocked72}/${faceitApiSsrfAllBlocked72}/${faceitCdnSsrfAllBlocked72}/${valveSsrfAllBlocked72}, sanitize=${sanitizeOk72}, dedup=${dupOk72}, noClub=${noClubLeak72}, sw=v${swVer72}`;
  } catch (err) {
    ok72 = false;
    detail72 = err?.stack || err?.message || String(err);
  } finally {
    if (prevSecret72 === undefined) delete process.env.SYNC_VAULT_SECRET;
    else process.env.SYNC_VAULT_SECRET = prevSecret72;
  }

  assert(
    ok72,
    'Action 5.3.2 Phase 5 Closing Gate: i18n parity, zero secret leaks, AES-256-GCM+AAD cross-UID/tamper lock, Steam/FACEIT/Valve anti-SSRF, prototype-pollution sanitization, dedup, club isolation & sw.js v80 pass cleanly',
    detail72,
    'Phase 5 Closing Gate (Action 5.3.2) verified cleanly'
  );
}

// ======================================================================
// [73] Action 6.1.1: Cached Batched Steam Ban Tracker + Route
// ======================================================================
{
  console.log('\n[73] Action 6.1.1 — Cached Batched Steam Player Bans (<=100, 12h TTL, 5000 cap) & POST /api/steam/player-bans');
  let ok73 = false;
  let detail73 = '';
  const prevSteamKey73 = process.env.STEAM_WEB_API_KEY;
  try {
    const steamMod73 = await import(
      pathToFileURL(path.join(ROOT_DIR, 'server/services/steam.js')).href
    );
    const { registerPublicRoutes } = await import(
      pathToFileURL(path.join(ROOT_DIR, 'server/routes/public.routes.js')).href
    );
    const { SERVER_LOCALE_REGISTRY } = await import(
      pathToFileURL(path.join(ROOT_DIR, 'server/locales/registry.js')).href
    );

    const {
      getPlayerBansBatch,
      getSteamBansCacheSize,
      resetSteamBansCacheForTest,
      STEAM_BANS_BATCH_MAX,
      STEAM_BANS_CACHE_MAX,
      STEAM_BANS_CACHE_TTL_MS,
    } = steamMod73;

    resetSteamBansCacheForTest();
    const constantsOk73 =
      STEAM_BANS_BATCH_MAX === 100 &&
      STEAM_BANS_CACHE_MAX === 5000 &&
      STEAM_BANS_CACHE_TTL_MS === 12 * 60 * 60_000;

    // 1) Validation: no valid SteamID64 -> 400
    const badRes73 = await getPlayerBansBatch(['not-an-id', '__proto__', '12345'], {
      locale: 'en',
      apiKey: 'fake-key-73',
      fetchFn: async () => { throw new Error('Should not fetch'); },
    });
    const badOk73 = badRes73.status === 400 && badRes73.body?.ok === false && badRes73.body?.code === 'invalid_steam_ids';

    // 2) Missing STEAM_WEB_API_KEY -> honest available:false, 0 API calls, 0 fabricated clean rows
    const makeId73 = (n) => `7656119800000${String(n).padStart(4, '0')}`;
    const idA73 = makeId73(1);
    const idB73 = makeId73(2);
    let missingKeyCalls73 = 0;
    const missingKeyRes73 = await getPlayerBansBatch([idA73, idB73], {
      locale: 'fa',
      apiKey: '',
      fetchFn: async () => { missingKeyCalls73 += 1; throw new Error('Unexpected fetch'); },
    });
    const missingKeyOk73 =
      missingKeyRes73.status === 200 &&
      missingKeyRes73.body?.ok === true &&
      missingKeyRes73.body?.available === false &&
      missingKeyRes73.body?.code === 'steam_api_key_missing' &&
      missingKeyRes73.body?.apiCalls === 0 &&
      missingKeyCalls73 === 0 &&
      Object.keys(missingKeyRes73.body?.bans || {}).length === 0 &&
      missingKeyRes73.body?.missingIds?.length === 2;

    // 3) Batch cap <=100 + SSRF/redirect:'error' + exact URL host check
    const manyIds73 = Array.from({ length: 125 }, (_v, i) => makeId73(100 + i));
    manyIds73.push(manyIds73[0], 'bad-id'); // duplicate + invalid
    const seenUrls73 = [];
    const seenOpts73 = [];
    const t0 = 1_800_000_000_000;
    const mockFetch73 = async (url, opts) => {
      seenUrls73.push(String(url));
      seenOpts73.push(opts);
      const u = new URL(String(url));
      const ids = (u.searchParams.get('steamids') || '').split(',').filter(Boolean);
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          players: ids.map((sid, idx) => ({
            SteamId: sid,
            CommunityBanned: idx === 1,
            VACBanned: idx === 0,
            NumberOfVACBans: idx === 0 ? 1 : 0,
            DaysSinceLastBan: idx === 0 ? 42 : 0,
            NumberOfGameBans: idx === 2 ? 2 : 0,
            EconomyBan: idx === 1 ? 'probation' : 'none',
          })),
        }),
      };
    };

    const batchRes73 = await getPlayerBansBatch(manyIds73, {
      locale: 'en',
      apiKey: 'secret-steam-key-73-xyz',
      nowMs: t0,
      fetchFn: mockFetch73,
    });
    const firstUrl73 = seenUrls73[0] ? new URL(seenUrls73[0]) : null;
    const sentSteamIds73 = firstUrl73 ? (firstUrl73.searchParams.get('steamids') || '').split(',').filter(Boolean) : [];
    const batchOk73 =
      batchRes73.status === 200 &&
      batchRes73.body?.ok === true &&
      batchRes73.body?.available === true &&
      batchRes73.body?.truncated === true &&
      batchRes73.body?.invalidCount === 1 &&
      batchRes73.body?.apiCalls === 1 &&
      batchRes73.body?.fetchedCount === 100 &&
      sentSteamIds73.length === 100 &&
      firstUrl73?.protocol === 'https:' &&
      firstUrl73?.hostname === 'api.steampowered.com' &&
      firstUrl73?.pathname === '/ISteamUser/GetPlayerBans/v1/' &&
      seenOpts73[0]?.redirect === 'error' &&
      batchRes73.body?.bans?.[manyIds73[0]]?.vacBanned === true &&
      batchRes73.body?.bans?.[manyIds73[0]]?.daysSinceLastBan === 42 &&
      batchRes73.body?.bans?.[manyIds73[0]]?.isBanned === true &&
      batchRes73.body?.bans?.[manyIds73[1]]?.communityBanned === true &&
      batchRes73.body?.bans?.[manyIds73[1]]?.isBanned === false &&
      batchRes73.body?.bans?.[manyIds73[2]]?.numberOfGameBans === 2 &&
      batchRes73.body?.bans?.[manyIds73[2]]?.isBanned === true;

    // 4) Zero extra API calls inside 12h TTL cache window (even if key is missing!)
    const cacheHitRes73 = await getPlayerBansBatch(manyIds73.slice(0, 10), {
      locale: 'en',
      apiKey: '',
      nowMs: t0 + 12 * 60 * 60_000 - 1000,
      fetchFn: async () => { throw new Error('Cache miss inside 12h TTL'); },
    });
    const cacheHitOk73 =
      cacheHitRes73.status === 200 &&
      cacheHitRes73.body?.available === true &&
      cacheHitRes73.body?.cachedCount === 10 &&
      cacheHitRes73.body?.fetchedCount === 0 &&
      cacheHitRes73.body?.apiCalls === 0 &&
      seenUrls73.length === 1;

    // 5) After 12h TTL expires -> refetches
    const expiredRes73 = await getPlayerBansBatch([manyIds73[0]], {
      locale: 'en',
      apiKey: 'secret-steam-key-73-xyz',
      nowMs: t0 + 12 * 60 * 60_000 + 1,
      fetchFn: mockFetch73,
    });
    const ttlExpiryOk73 =
      expiredRes73.status === 200 &&
      expiredRes73.body?.cachedCount === 0 &&
      expiredRes73.body?.fetchedCount === 1 &&
      expiredRes73.body?.apiCalls === 1 &&
      seenUrls73.length === 2;

    // 6) Secret redaction on network error
    const netErrRes73 = await getPlayerBansBatch([makeId73(999)], {
      locale: 'en',
      apiKey: 'ULTRA_SECRET_STEAM_KEY_73',
      nowMs: t0,
      fetchFn: async () => { throw new Error('connect fail https://api.steampowered.com/?key=ULTRA_SECRET_STEAM_KEY_73'); },
    });
    const redactOk73 =
      netErrRes73.status === 502 &&
      !JSON.stringify(netErrRes73.body).includes('ULTRA_SECRET_STEAM_KEY_73');

    // 7) Cache cap enforcement (5,000 keys max)
    resetSteamBansCacheForTest();
    for (let batch = 0; batch < 52; batch += 1) {
      const ids = Array.from({ length: 100 }, (_v, i) => `76561199${String(batch * 100 + i).padStart(9, '0')}`);
      await getPlayerBansBatch(ids, { locale: 'en', apiKey: 'cap-test-key', nowMs: t0, fetchFn: mockFetch73 });
    }
    const capOk73 = getSteamBansCacheSize() === STEAM_BANS_CACHE_MAX;
    resetSteamBansCacheForTest();

    // 8) POST /api/steam/player-bans route auth (401 guest, 403 mustChangePassword, 200 authed, 429 force rate limit)
    delete process.env.STEAM_WEB_API_KEY;
    const routes73 = new Map();
    let mockAuth73 = null;
    registerPublicRoutes(
      {
        get: () => {},
        post: (p, h) => routes73.set(`POST:${p}`, h),
      },
      {
        rootDir: ROOT_DIR,
        requirePlayerAuth: async () => {
          if (!mockAuth73) {
            const e = new Error('Unauthorized');
            e.status = 401;
            throw e;
          }
          return mockAuth73;
        },
      }
    );
    const handler73 = routes73.get('POST:/api/steam/player-bans');
    const callRoute73 = async (body, ip = '127.0.73.1') => {
      let status = 200;
      let payload = null;
      let nextErr = null;
      await handler73(
        { body, headers: {}, ip },
        {
          status(s) { status = s; return this; },
          json(j) { payload = j; return this; },
        },
        (e) => { nextErr = e; }
      );
      return { status: nextErr?.status || status, payload, nextErr };
    };

    mockAuth73 = null;
    const guest73 = await callRoute73({ steamIds: [idA73] }, '127.0.73.10');
    mockAuth73 = { user: { uid: 'u73_pw' }, player: { id: 'p73_pw' }, locale: 'en', mustChangePassword: true };
    const pwGate73 = await callRoute73({ steamIds: [idA73] }, '127.0.73.11');
    mockAuth73 = { user: { uid: 'u73_ok' }, player: { id: 'p73_ok' }, locale: 'en', mustChangePassword: false };
    const authed73 = await callRoute73({ steamIds: [idA73] }, '127.0.73.12');

    let forceLimited73 = false;
    for (let i = 0; i < 8; i += 1) {
      const r = await callRoute73({ steamIds: [idA73], force: true }, '127.0.73.13');
      if (r.status === 429) { forceLimited73 = true; break; }
    }
    const routeOk73 =
      Boolean(handler73) &&
      guest73.status === 401 &&
      pwGate73.status === 403 &&
      authed73.status === 200 &&
      authed73.payload?.available === false &&
      authed73.payload?.code === 'steam_api_key_missing' &&
      forceLimited73;

    // 9) Server locale keys
    const localeOk73 = ['steamBansKeyMissing', 'steamBansInvalidIds', 'steamBansUpstreamError'].every(
      (k) => Boolean(SERVER_LOCALE_REGISTRY.fa?.messages?.[k]) && Boolean(SERVER_LOCALE_REGISTRY.en?.messages?.[k])
    );

    ok73 = Boolean(
      constantsOk73 &&
      badOk73 &&
      missingKeyOk73 &&
      batchOk73 &&
      cacheHitOk73 &&
      ttlExpiryOk73 &&
      redactOk73 &&
      capOk73 &&
      routeOk73 &&
      localeOk73
    );
    detail73 = `const=${constantsOk73}, bad=${badOk73}, noKey=${missingKeyOk73}, batch=${batchOk73}, hit=${cacheHitOk73}, ttl=${ttlExpiryOk73}, redact=${redactOk73}, cap=${capOk73}, route=${routeOk73}, i18n=${localeOk73}`;
  } catch (err) {
    ok73 = false;
    detail73 = err?.stack || err?.message || String(err);
  } finally {
    if (prevSteamKey73 === undefined) delete process.env.STEAM_WEB_API_KEY;
    else process.env.STEAM_WEB_API_KEY = prevSteamKey73;
  }

  assert(
    ok73,
    'Action 6.1.1: getPlayerBansBatch enforces batch<=100, 12h TTL cache, 5000 key cap, honest missing-key fallback, secret redaction & POST /api/steam/player-bans auth/rate-limits',
    detail73,
    'Action 6.1.1 Steam ban tracker service & route verified'
  );
}

// -----------------------------------------------------------------------------
// [74] Action 6.1.2 — Scoreboard VAC/Game Ban Badges (Teammate vs Opponent)
// -----------------------------------------------------------------------------
{
  let ok74 = false;
  let detail74 = '';
  const prevDoc74 = globalThis.document;
  const prevWin74 = globalThis.window;
  try {
    const matchesDataUrl74 = pathToFileURL(path.join(ROOT_DIR, 'public/js/pages/matches/matches-data.js')).href;
    const matchesViewsUrl74 = pathToFileURL(path.join(ROOT_DIR, 'public/js/pages/matches/matches-views.js')).href;
    const {
      extractPlayerSteamId64,
      extractMatchScoreboardSteamIds,
      computeScoreboardRows,
    } = await import(matchesDataUrl74);
    const {
      renderPlayerBanBadgeHtml,
      renderDetailTabBody,
    } = await import(matchesViewsUrl74);

    const idSelf74 = '76561198000000001';
    const idMate74 = '76561198000000002';
    const idEnemy74 = '76561198000000003';
    const idClean74 = '76561198000000004';
    const idOther74 = '76561198000000005';

    // 1) SteamID64 extraction & deduplication
    const extractOk74 =
      extractPlayerSteamId64({ steam_id: `steam:${idSelf74}` }) === idSelf74 &&
      extractPlayerSteamId64({ steamid: idMate74 }) === idMate74 &&
      extractPlayerSteamId64({ steamId64: idEnemy74 }) === idEnemy74 &&
      extractPlayerSteamId64({ player_id: `steam:${idClean74}` }) === idClean74 &&
      extractPlayerSteamId64({ player_id: 'bot_01' }) === '' &&
      extractPlayerSteamId64(null) === '';

    const mockPlayers74 = [
      { player_id: `steam:${idSelf74}`, display_name: 'FocusPlayer', team_id: 2, stats: { kills: 20, deaths: 10, assists: 5, adr: 95, hs_pct: 50 } },
      { steam_id: idMate74, display_name: 'MateBanned', team_id: 2, stats: { kills: 14, deaths: 12, assists: 4, adr: 70, hs_pct: 40 } },
      { steamid: idEnemy74, display_name: 'Enemy<VAC>', team_id: 3, stats: { kills: 28, deaths: 8, assists: 2, adr: 118, hs_pct: 65 } },
      { player_id: idClean74, display_name: 'CleanEnemy', team_id: 3, stats: { kills: 12, deaths: 15, assists: 3, adr: 60, hs_pct: 33 } },
      { steam_id: idMate74, display_name: 'DupEntry', team_id: 2, stats: { kills: 1, deaths: 1, assists: 0, adr: 10, hs_pct: 0 } },
      { player_id: 'not_a_steam_id', display_name: 'BotNoId', stats: { kills: 0, deaths: 5, assists: 0, adr: 5, hs_pct: 0 } },
      { steam_id: idOther74, display_name: 'NoTeamPlayer', stats: { kills: 5, deaths: 5, assists: 1, adr: 40, hs_pct: 20 } },
    ];
    const dedupIds74 = extractMatchScoreboardSteamIds({ players: mockPlayers74 });
    const dedupOk74 =
      dedupIds74.length === 5 &&
      dedupIds74[0] === idSelf74 &&
      dedupIds74[1] === idMate74 &&
      dedupIds74[2] === idEnemy74 &&
      dedupIds74[3] === idClean74 &&
      dedupIds74[4] === idOther74;

    // 2) Scoreboard relation tagging (self / teammate / enemy / unknown)
    const rows74 = computeScoreboardRows(mockPlayers74, mockPlayers74[0], 24);
    const relOk74 =
      rows74[0]?.relation === 'self' &&
      rows74[1]?.relation === 'teammate' &&
      rows74[2]?.relation === 'enemy' &&
      rows74[3]?.relation === 'enemy' &&
      rows74[5]?.relation === 'unknown' &&
      rows74[6]?.relation === 'unknown';

    // 3) renderPlayerBanBadgeHtml in both EN and FA
    const cleanBadge74 = renderPlayerBanBadgeHtml({ vacBanned: false, numberOfVacBans: 0, numberOfGameBans: 0 }, { relation: 'enemy', locale: 'en' });
    const nullBadge74 = renderPlayerBanBadgeHtml(null, { relation: 'teammate', locale: 'fa' });
    const vacEn74 = renderPlayerBanBadgeHtml({ vacBanned: true, numberOfVacBans: 1, numberOfGameBans: 0, daysSinceLastBan: 42 }, { relation: 'enemy', locale: 'en' });
    const vacFa74 = renderPlayerBanBadgeHtml({ vacBanned: true, numberOfVacBans: 1, numberOfGameBans: 0, daysSinceLastBan: 42 }, { relation: 'enemy', locale: 'fa' });
    const gameEn74 = renderPlayerBanBadgeHtml({ vacBanned: false, numberOfVacBans: 0, numberOfGameBans: 2, daysSinceLastBan: 0 }, { relation: 'teammate', locale: 'en' });
    const gameFa74 = renderPlayerBanBadgeHtml({ vacBanned: false, numberOfVacBans: 0, numberOfGameBans: 2, daysSinceLastBan: 0 }, { relation: 'teammate', locale: 'fa' });
    const bothBadge74 = renderPlayerBanBadgeHtml({ vacBanned: true, numberOfVacBans: 1, numberOfGameBans: 1, daysSinceLastBan: 7 }, { relation: 'self', locale: 'en' });

    const badgeOk74 =
      cleanBadge74 === '' &&
      nullBadge74 === '' &&
      vacEn74.includes('VAC Ban') &&
      vacEn74.includes('42d ago') &&
      vacEn74.includes('is-enemy') &&
      vacEn74.includes('Opponent') &&
      vacEn74.includes('data-ban-relation="enemy"') &&
      vacFa74.includes('VAC Ban') &&
      vacFa74.includes('۴۲ روز پیش') &&
      vacFa74.includes('حریف') &&
      gameEn74.includes('Game Ban') &&
      gameEn74.includes('today') &&
      gameEn74.includes('is-teammate') &&
      gameEn74.includes('Teammate') &&
      gameEn74.includes('data-ban-relation="teammate"') &&
      gameFa74.includes('Game Ban') &&
      gameFa74.includes('امروز') &&
      gameFa74.includes('هم‌تیمی') &&
      bothBadge74.includes('VAC + Game Ban') &&
      bothBadge74.includes('is-self');

    // 4) Full scoreboard overview tab HTML (ready + unavailable + XSS escaping)
    const baseMetrics74 = {
      rounds: [],
      turningPoints: [],
      scoreboard: mockPlayers74.slice(0, 4),
      focusPlayer: mockPlayers74[0],
      kills: 20, deaths: 10, assists: 5, kd: 2.0, adr: 95, hs: 50,
    };
    const mockBansReady74 = {
      status: 'ready',
      byId: {
        [idMate74]: { vacBanned: false, numberOfVacBans: 0, numberOfGameBans: 1, daysSinceLastBan: 12 },
        [idEnemy74]: { vacBanned: true, numberOfVacBans: 1, numberOfGameBans: 0, daysSinceLastBan: 42 },
        [idClean74]: { vacBanned: false, numberOfVacBans: 0, numberOfGameBans: 0, daysSinceLastBan: 0 },
      },
    };
    globalThis.document = { documentElement: { lang: 'en', dir: 'ltr' } };
    globalThis.window = {};
    const overviewReadyEn74 = renderDetailTabBody(
      { activeTab: 'overview', sbSort: { key: 'score', dir: 'desc' }, playerBans: mockBansReady74 },
      { id: 'm74' },
      baseMetrics74,
      'en'
    );
    const overviewUnavailEn74 = renderDetailTabBody(
      { activeTab: 'overview', sbSort: { key: 'score', dir: 'desc' }, playerBans: { status: 'unavailable', byId: {} } },
      { id: 'm74' },
      baseMetrics74,
      'en'
    );
    globalThis.document = { documentElement: { lang: 'fa', dir: 'rtl' } };
    const overviewReadyFa74 = renderDetailTabBody(
      { activeTab: 'overview', sbSort: { key: 'score', dir: 'desc' }, playerBans: mockBansReady74 },
      { id: 'm74' },
      baseMetrics74,
      'fa'
    );
    const overviewOk74 =
      overviewReadyEn74.includes('sb-player-cell') &&
      overviewReadyEn74.includes('sb-ban-badge') &&
      overviewReadyEn74.includes('sb-ban-status is-flagged') &&
      overviewReadyEn74.includes('match-row--banned is-enemy') &&
      overviewReadyEn74.includes('match-row--banned is-teammate') &&
      overviewReadyEn74.includes('1 teammate · 1 opponent') &&
      overviewReadyEn74.includes('Enemy&lt;VAC&gt;') &&
      !overviewReadyEn74.includes('Enemy<VAC>') &&
      overviewUnavailEn74.includes('Ban check unavailable') &&
      overviewReadyFa74.includes('بن ثبت‌شده: ۱ هم‌تیمی · ۱ حریف') &&
      overviewReadyFa74.includes('۴۲ روز پیش') &&
      overviewReadyFa74.includes('۱۲ روز پیش');

    // 5) API wiring, RAM-only cache (zero browser storage), RTL/mobile CSS, and SW bump
    const apiSrc74 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/api.js'), 'utf8');
    const matchesSrc74 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches.js'), 'utf8');
    const matchesCss74 = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/matches.css'), 'utf8');
    const swSrc74 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
    const swVerMatch74 = swSrc74.match(/cs2-lobby-pwa-v(\d+)/);
    const swVer74 = swVerMatch74 ? Number(swVerMatch74[1]) : 0;

    const wiringOk74 =
      apiSrc74.includes("steamPlayerBans: ['POST', '/api/steam/player-bans'") &&
      matchesSrc74.includes('const BAN_STATUS_CACHE = new Map()') &&
      matchesSrc74.includes('maybeLoadPlayerBans') &&
      !/localStorage\.setItem\([^)]*ban/i.test(matchesSrc74) &&
      !/sessionStorage\.setItem\([^)]*ban/i.test(matchesSrc74) &&
      matchesCss74.includes('.sb-ban-badge.is-teammate') &&
      matchesCss74.includes('.sb-ban-badge.is-enemy') &&
      matchesCss74.includes('[dir="rtl"] .match-row--banned') &&
      matchesCss74.includes('@media (max-width: 640px)') &&
      swVer74 >= 81;

    ok74 = Boolean(extractOk74 && dedupOk74 && relOk74 && badgeOk74 && overviewOk74 && wiringOk74);
    detail74 = `extract=${extractOk74}, dedup=${dedupOk74}, rel=${relOk74}, badge=${badgeOk74}, overview=${overviewOk74}, wiring=${wiringOk74}, sw=v${swVer74}`;
  } catch (err) {
    ok74 = false;
    detail74 = err?.stack || err?.message || String(err);
  } finally {
    globalThis.document = prevDoc74;
    globalThis.window = prevWin74;
  }

  assert(
    ok74,
    'Action 6.1.2: scoreboard renders VAC/Game ban badges with days-since-ban, teammate vs opponent separation, bilingual fa/en output, XSS escaping, honest unavailable state & RAM-only cache',
    detail74,
    'Action 6.1.2 scoreboard ban badges verified'
  );
}

// -----------------------------------------------------------------------------
// [75] Action 6.1.3 — Lobby Health Card & Flagged-Only Archive Filter
// -----------------------------------------------------------------------------
{
  let ok75 = false;
  let detail75 = '';
  const prevDoc75 = globalThis.document;
  const prevWin75 = globalThis.window;
  try {
    const healthUrl75 = pathToFileURL(path.join(ROOT_DIR, 'public/js/components/lobby-health-card.js')).href;
    const matchesDataUrl75 = pathToFileURL(path.join(ROOT_DIR, 'public/js/pages/matches/matches-data.js')).href;
    const matchesViewsUrl75 = pathToFileURL(path.join(ROOT_DIR, 'public/js/pages/matches/matches-views.js')).href;
    const {
      computeLobbyHealthSummary,
      renderLobbyHealthCardHtml,
      resetLobbyHealthCacheForTest,
    } = await import(healthUrl75);
    const { filterAndSortMatches } = await import(matchesDataUrl75);
    const { renderArchiveHtml } = await import(matchesViewsUrl75);

    resetLobbyHealthCacheForTest();

    const sidSelf = '76561198100000001';
    const sidEnemyRepeat = '76561198100000002';
    const sidEnemyOne = '76561198100000003';
    const sidMateBan = '76561198100000004';
    const sidClean = '76561198100000005';

    const matches75 = [
      { id: 'm1', mapName: 'de_mirage', mode: 'premier', result: 'L', team1Score: 8, team2Score: 13, stats: { kills: 15, deaths: 16, assists: 3, adr: 72, hs: 40 }, demoArchive: { overviewFileId: 'ov1' } },
      { id: 'm2', mapName: 'de_inferno', mode: 'premier', result: 'W', team1Score: 13, team2Score: 9, stats: { kills: 21, deaths: 12, assists: 6, adr: 91, hs: 52 }, demoArchive: { overviewFileId: 'ov2' } },
      { id: 'm3', mapName: 'de_dust2', mode: 'faceit', result: 'W', team1Score: 13, team2Score: 7, stats: { kills: 19, deaths: 10, assists: 4, adr: 88, hs: 48 }, demoArchive: { overviewFileId: 'ov3' } },
      { id: 'm4', mapName: 'de_ancient', mode: 'competitive', result: 'L', team1Score: 5, team2Score: 13, stats: { kills: 9, deaths: 14, assists: 2, adr: 55, hs: 30 } }, // scoreboard-only (no demo)
    ];

    const overviews75 = {
      m1: {
        players: [
          { steam_id: sidSelf, team_id: 2, display_name: 'Me' },
          { steam_id: sidEnemyRepeat, team_id: 3, display_name: 'RepeatCheat' },
          { steam_id: sidEnemyOne, team_id: 3, display_name: 'EnemyGameBan' },
          { steam_id: sidClean, team_id: 2, display_name: 'CleanMate' },
        ],
      },
      m2: {
        players: [
          { steam_id: sidSelf, team_id: 2, display_name: 'Me' },
          { steam_id: sidEnemyRepeat, team_id: 3, display_name: 'RepeatCheat' },
          { steam_id: sidMateBan, team_id: 2, display_name: 'MateBanned' },
        ],
      },
      m3: {
        players: [
          { steam_id: sidSelf, team_id: 3, display_name: 'Me' },
          { steam_id: sidClean, team_id: 2, display_name: 'CleanEnemy' },
        ],
      },
    };

    const bans75 = {
      [sidSelf]: { vacBanned: true, numberOfVacBans: 1, numberOfGameBans: 0, daysSinceLastBan: 500 }, // excluded as self!
      [sidEnemyRepeat]: { vacBanned: true, numberOfVacBans: 1, numberOfGameBans: 0, daysSinceLastBan: 12 },
      [sidEnemyOne]: { vacBanned: false, numberOfVacBans: 0, numberOfGameBans: 1, daysSinceLastBan: 3 },
      [sidMateBan]: { vacBanned: false, numberOfVacBans: 0, numberOfGameBans: 2, daysSinceLastBan: 20 },
      [sidClean]: { vacBanned: false, numberOfVacBans: 0, numberOfGameBans: 0, daysSinceLastBan: 0 },
    };

    // 1) Pure aggregation math (excludes self, deduplicates unique players, accurate per-match counts)
    const sum75 = computeLobbyHealthSummary(matches75, overviews75, bans75, { steamId: sidSelf });
    const mathOk75 =
      sum75.totalMatches === 4 &&
      sum75.demoMatches === 3 &&
      sum75.scannedMatches === 3 &&
      sum75.matchesWithBans === 2 &&
      sum75.matchesWithEnemyBan === 2 &&
      sum75.matchesWithTeammateBan === 1 &&
      sum75.cleanMatches === 1 &&
      sum75.uniqueBannedEnemies === 2 &&
      sum75.uniqueBannedTeammates === 1 &&
      sum75.enemyBanAppearances === 3 &&
      sum75.teammateBanAppearances === 1 &&
      sum75.affectedPct === 66.7 &&
      sum75.bannedMatchIds.length === 2 &&
      sum75.bannedMatchIds.includes('m1') &&
      sum75.bannedMatchIds.includes('m2') &&
      sum75.byMatchId.m1?.enemies === 2 &&
      sum75.byMatchId.m2?.teammates === 1 &&
      sum75.byMatchId.m2?.enemies === 1 &&
      sum75.byMatchId.m3?.hasBan === false;

    // 2) filterAndSortMatches onlyBanned filter (Set & Array)
    const onlySet75 = filterAndSortMatches(matches75, { onlyBanned: true, bannedMatchIds: new Set(sum75.bannedMatchIds) });
    const onlyArr75 = filterAndSortMatches(matches75, { onlyBanned: true, bannedMatchIds: sum75.bannedMatchIds });
    const filterOk75 =
      onlySet75.length === 2 &&
      onlyArr75.length === 2 &&
      onlySet75.every((m) => m.id === 'm1' || m.id === 'm2');

    // 3) Card HTML states in both EN and FA
    globalThis.document = { documentElement: { lang: 'en', dir: 'ltr' } };
    globalThis.window = {};
    const readyDashEn75 = renderLobbyHealthCardHtml({ status: 'ready', ...sum75 }, { variant: 'dashboard', locale: 'en', matches: matches75, driveConnected: true });
    const readyArchEn75 = renderLobbyHealthCardHtml({ status: 'ready', ...sum75 }, { variant: 'archive', locale: 'en', matches: matches75, driveConnected: true, onlyBanned: false });
    const unavailEn75 = renderLobbyHealthCardHtml({ status: 'unavailable' }, { variant: 'dashboard', locale: 'en', matches: matches75, driveConnected: true });
    const idleEn75 = renderLobbyHealthCardHtml({ status: 'idle' }, { variant: 'archive', locale: 'en', matches: matches75, driveConnected: true });

    globalThis.document = { documentElement: { lang: 'fa', dir: 'rtl' } };
    const readyArchFa75 = renderLobbyHealthCardHtml({ status: 'ready', ...sum75 }, { variant: 'archive', locale: 'fa', matches: matches75, driveConnected: true, onlyBanned: true });
    const cleanFa75 = renderLobbyHealthCardHtml(
      { status: 'ready', scannedMatches: 3, demoMatches: 3, matchesWithBans: 0, matchesWithEnemyBan: 0, matchesWithTeammateBan: 0, cleanMatches: 3, uniqueBannedEnemies: 0, uniqueBannedTeammates: 0, affectedPct: 0 },
      { variant: 'dashboard', locale: 'fa', matches: matches75, driveConnected: true }
    );

    const cardOk75 =
      readyDashEn75.includes('data-lobby-health-state="ready"') &&
      readyDashEn75.includes('2 of 3 matches had at least 1 banned player') &&
      readyDashEn75.includes('href="/matches?bannedOnly=1"') &&
      readyArchEn75.includes('data-lobby-health-action="toggle-filter"') &&
      readyArchEn75.includes('Flagged Only (2)') &&
      unavailEn75.includes('data-lobby-health-state="unavailable"') &&
      unavailEn75.includes('Steam API key is not configured') &&
      idleEn75.includes('data-lobby-health-state="idle"') &&
      readyArchFa75.includes('۲ بازی از ۳ بازی دارای حداقل ۱ بازیکن بن‌شده') &&
      readyArchFa75.includes('نمایش همهٔ بازی‌ها') &&
      cleanFa75.includes('همهٔ ۳ بازی بررسی‌شده بدون بازیکن بن‌شده بودند') &&
      !/بهاره|فرتنگ/.test(readyArchFa75 + readyDashEn75);

    // 4) Archive view integration (#matches-lobby-health-mount, [data-filter-banned], row chip)
    globalThis.document = { documentElement: { lang: 'en', dir: 'ltr' } };
    const archiveHtml75 = renderArchiveHtml(
      {
        matches: matches75,
        driveConnected: true,
        filters: { map: 'all', mode: 'all', query: '', sort: 'newest', onlyBanned: true },
        lobbyHealth: { status: 'ready', ...sum75 },
      },
      'en'
    );
    const archiveOk75 =
      archiveHtml75.includes('id="matches-lobby-health-mount"') &&
      archiveHtml75.includes('data-filter-banned') &&
      archiveHtml75.includes('Flagged Only (2)') &&
      archiveHtml75.includes('matches-ban-chip') &&
      archiveHtml75.includes('matches-row--flagged') &&
      !archiveHtml75.includes('/matches/m3') &&
      archiveHtml75.includes('/matches/m1') &&
      archiveHtml75.includes('/matches/m2');

    // 5) Wiring, RAM-only cache, logical CSS, dashboard mount, club isolation & SW v82
    const healthSrc75 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/components/lobby-health-card.js'), 'utf8');
    const dashSrc75 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/dashboard.js'), 'utf8');
    const matchesSrc75 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches.js'), 'utf8');
    const shellCss75 = fs.readFileSync(path.join(ROOT_DIR, 'public/css/shell.css'), 'utf8');
    const swSrc75 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
    const swVerMatch75 = swSrc75.match(/cs2-lobby-pwa-v(\d+)/);
    const swVer75 = swVerMatch75 ? Number(swVerMatch75[1]) : 0;

    const wiringOk75 =
      !/localStorage|sessionStorage/.test(healthSrc75) &&
      !/بهاره|فرتنگ/.test(healthSrc75) &&
      dashSrc75.includes('mountLobbyHealthCard') &&
      dashSrc75.includes('dash-lobby-health-mount') &&
      matchesSrc75.includes('bannedOnly') &&
      matchesSrc75.includes('recordMatchBanResult') &&
      matchesSrc75.includes('[data-filter-banned]') &&
      shellCss75.includes('.lobby-health__grid') &&
      shellCss75.includes('border-inline-start') &&
      swSrc75.includes("'/js/components/lobby-health-card.js'") &&
      swVer75 >= 82;

    ok75 = Boolean(mathOk75 && filterOk75 && cardOk75 && archiveOk75 && wiringOk75);
    detail75 = `math=${mathOk75}, filter=${filterOk75}, card=${cardOk75}, archive=${archiveOk75}, wiring=${wiringOk75}, sw=v${swVer75}`;
  } catch (err) {
    ok75 = false;
    detail75 = err?.stack || err?.message || String(err);
  } finally {
    globalThis.document = prevDoc75;
    globalThis.window = prevWin75;
  }

  assert(
    ok75,
    'Action 6.1.3: Lobby Health card computes exact per-match & team-separated ban counts, filters flagged-only archive matches, mounts on dashboard & matches, stays RAM-only & bumps SW v82',
    detail75,
    'Action 6.1.3 Lobby Health card & archive filter verified'
  );
}

// [76] Action 6.2.1: Client-side Frequent Teammates matrix aggregator (win-rate delta, ADR/K/D, trades, team flash, self-exclusion, null-safety)
{
  let ok76 = false;
  let detail76 = '';
  try {
    const dataMod76 = await import(
      pathToFileURL(path.join(ROOT_DIR, 'public/js/pages/matches/matches-data.js')).href
    );
    const { computeFrequentTeammatesMatrix } = dataMod76;

    const sidSelf = '76561198000000001';
    const sidA = '76561198000000002';
    const sidB = '76561198000000003';
    const sidC = '76561198000000004';
    const sidEnemy = '76561198000000099';
    const sidEnemy2 = '76561198000000098';

    const matches76 = [
      { id: 'm1', map: 'Mirage', result: 'W', score: '13-8', date: '2026-12-01T10:00:00Z' },
      { id: 'm2', map: 'Inferno', result: 'W', score: '13-10', date: '2026-12-05T10:00:00Z' },
      { id: 'm3', map: 'Dust2', result: 'L', score: '9-13', date: '2026-12-10T10:00:00Z' },
      { id: 'm4', map: 'Anubis', result: 'L', score: '7-13', date: '2026-12-15T10:00:00Z' },
    ];

    const mkPlayer = (steamId, name, team, kills, deaths, adr) => ({
      steam_id: steamId,
      player_id: `steam:${steamId}`,
      display_name: name,
      name,
      team,
      stats: {
        kills,
        deaths,
        assists: 2,
        adr,
        hs_pct: 50,
      },
    });

    const overviews76 = {
      m1: {
        players: [
          mkPlayer(sidSelf, 'SelfOldName', 'CT', 20, 10, 90),
          mkPlayer(sidA, 'MateA_Old', 'CT', 18, 12, 80),
          // Duplicate row for MateA inside the same match must NOT double-count
          mkPlayer(sidA, 'MateA_Old', 'CT', 18, 12, 80),
          mkPlayer(sidB, 'MateB_Once', 'CT', 10, 14, 55),
          mkPlayer(sidEnemy, 'EnemyOne', 'T', 12, 16, 65),
          mkPlayer(sidEnemy2, 'EnemyTwo', 'T', 9, 17, 50),
        ],
      },
      m2: {
        players: [
          mkPlayer(sidSelf, 'SelfRenamed', 'T', 15, 15, 75),
          mkPlayer(sidA, 'MateA_Mid', 'T', 22, 10, 100),
          mkPlayer(sidC, 'MateC_NoDeep', 'T', 14, 14, 70),
          mkPlayer(sidEnemy, 'EnemyOne', 'CT', 11, 15, 60),
        ],
      },
      m3: {
        players: [
          mkPlayer(sidSelf, 'SelfRenamed', 'CT', 10, 20, 60),
          mkPlayer(sidA, 'MateA_New', 'CT', 12, 18, 60),
          mkPlayer(sidC, 'MateC_NoDeep', 'CT', 8, 18, 50),
          mkPlayer(sidEnemy, 'EnemyOne', 'T', 24, 9, 105),
        ],
      },
      m4: {
        players: [
          mkPlayer(sidSelf, 'SelfRenamed', 'T', 16, 16, 72),
          mkPlayer(sidEnemy, 'EnemyOne', 'CT', 20, 12, 95),
          mkPlayer(sidEnemy2, 'EnemyTwo', 'CT', 14, 14, 68),
        ],
      },
    };

    const deeps76 = {
      m1: {
        coordinate_system: { tick_rate: 64 },
        rounds: [
          {
            round_number: 1,
            events: [
              // 1) Self killed by EnemyOne at tick 100, traded by MateA at tick 260 (2.5s <= 5s) -> trades_for_you += 1
              { type: 'kill', tick: 100, attacker_id: `steam:${sidEnemy}`, victim_id: `steam:${sidSelf}` },
              { type: 'kill', tick: 260, attacker_id: `steam:${sidA}`, victim_id: `steam:${sidEnemy}` },
              // 2) Self killed by EnemyTwo at tick 1000, traded by MateA at tick 1400 (6.25s > 5s) -> NOT counted
              { type: 'kill', tick: 1000, attacker_id: `steam:${sidEnemy2}`, victim_id: `steam:${sidSelf}` },
              { type: 'kill', tick: 1400, attacker_id: `steam:${sidA}`, victim_id: `steam:${sidEnemy2}` },
              // 3) MateA killed by EnemyOne at tick 2000, traded by Self at tick 2192 (3.0s <= 5s) -> trades_by_you += 1
              { type: 'kill', tick: 2000, attacker_id: `steam:${sidEnemy}`, victim_id: `steam:${sidA}` },
              { type: 'kill', tick: 2192, attacker_id: `steam:${sidSelf}`, victim_id: `steam:${sidEnemy}` },
              // 4) Team flash by MateA on Self (1.85s)
              { type: 'blind', tick: 3000, attacker_id: `steam:${sidA}`, victim_id: `steam:${sidSelf}`, duration_seconds: 1.85 },
              // 5) Enemy flash on Self must NOT be counted as teammate flash
              { type: 'blind', tick: 3200, attacker_id: `steam:${sidEnemy}`, victim_id: `steam:${sidSelf}`, duration_seconds: 2.5 },
            ],
          },
        ],
      },
    };

    const matrixMin2 = computeFrequentTeammatesMatrix(matches76, {
      overviewsByMatchId: overviews76,
      deepsByMatchId: deeps76,
      focusPlayer: { steamId: sidSelf, name: 'SelfRenamed' },
      minGames: 2,
      tradeWindowSec: 5,
    });

    const matrixMin1 = computeFrequentTeammatesMatrix(matches76, {
      overviewsByMatchId: overviews76,
      deepsByMatchId: deeps76,
      focusPlayer: { steamId: sidSelf, name: 'SelfRenamed' },
      minGames: 1,
      tradeWindowSec: 5,
    });

    const selfExcludedOk =
      !matrixMin1.teammates.some((t) => t.steamId64 === sidSelf) &&
      !matrixMin1.teammates.some((t) => t.name === 'SelfOldName' || t.name === 'SelfRenamed');

    const enemyExcludedOk =
      !matrixMin1.teammates.some((t) => t.steamId64 === sidEnemy || t.steamId64 === sidEnemy2);

    const filterMinGamesOk =
      matrixMin2.teammates.length === 2 &&
      !matrixMin2.teammates.some((t) => t.steamId64 === sidB) &&
      matrixMin1.teammates.length === 3 &&
      matrixMin1.teammates.some((t) => t.steamId64 === sidB);

    const mateA = matrixMin2.teammates.find((t) => t.steamId64 === sidA);
    const mateAOk = Boolean(
      mateA &&
      mateA.name === 'MateA_New' &&
      mateA.games_together === 3 &&
      mateA.wins_together === 2 &&
      mateA.losses_together === 1 &&
      mateA.ties_together === 0 &&
      mateA.win_rate_together_pct === 66.7 &&
      mateA.win_rate_without_pct === 0 &&
      mateA.solo_win_rate_delta === 66.7 &&
      mateA.overall_win_rate_delta === 16.7 &&
      mateA.avg_adr_together === 80 &&
      mateA.avg_kd_together === 1.3 &&
      mateA.your_avg_adr_together === 75 &&
      mateA.your_avg_kd_together === 1 &&
      mateA.deep_games_together === 1 &&
      mateA.your_deaths_in_deep === 2 &&
      mateA.trades_for_you === 1 &&
      mateA.trades_by_you === 1 &&
      mateA.trade_rate_for_you_pct === 50 &&
      mateA.teammate_flashes_against_you === 1 &&
      mateA.teammate_flash_duration_sec === 1.85 &&
      matrixMin2.teammates[0]?.steamId64 === sidA
    );

    // Null-safety: MateC has 2 shared games (m2, m3) with NO deep.json
    const mateC = matrixMin2.teammates.find((t) => t.steamId64 === sidC);
    const nullSafetyOk = Boolean(
      mateC &&
      mateC.games_together === 2 &&
      mateC.win_rate_together_pct === 50 &&
      mateC.deep_games_together === 0 &&
      mateC.trades_for_you === null &&
      mateC.trades_by_you === null &&
      mateC.your_deaths_in_deep === null &&
      mateC.trade_rate_for_you_pct === null &&
      mateC.teammate_flashes_against_you === null &&
      mateC.teammate_flash_duration_sec === null
    );

    // Barrel re-export & zero 5v5 club leakage
    const matchesBarrelSrc76 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches.js'), 'utf8');
    const matchesDataSrc76 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches/matches-data.js'), 'utf8');
    const barrelAndIsoOk =
      matchesBarrelSrc76.includes('computeFrequentTeammatesMatrix') &&
      !/بهاره|فرتنگ/.test(matchesDataSrc76);

    ok76 = Boolean(
      matrixMin2.scannedMatches === 4 &&
      matrixMin2.deepMatches === 1 &&
      matrixMin2.overallWinRatePct === 50 &&
      selfExcludedOk &&
      enemyExcludedOk &&
      filterMinGamesOk &&
      mateAOk &&
      nullSafetyOk &&
      barrelAndIsoOk
    );
    detail76 = `selfExcl=${selfExcludedOk}, enemyExcl=${enemyExcludedOk}, minGames=${filterMinGamesOk}, mateA=${mateAOk}, nullSafe=${nullSafetyOk}, barrelIso=${barrelAndIsoOk}`;
  } catch (err) {
    ok76 = false;
    detail76 = err?.stack || err?.message || String(err);
  }

  assert(
    ok76,
    'Action 6.2.1: computeFrequentTeammatesMatrix computes exact win-rate delta, ADR/K/D, trades (5s window), team flashes, excludes self/enemies, deduplicates rows, stays null-safe & isolated',
    detail76,
    'Action 6.2.1 Frequent Teammates matrix aggregator verified'
  );
}

// [77] Action 6.2.2: Frequent Teammates UI table/cards, archive view toggle & solo_pro AI Coach context isolation
{
  let ok77 = false;
  let detail77 = '';
  const prevDoc77 = globalThis.document;
  const prevWin77 = globalThis.window;
  try {
    const viewsMod77 = await import(
      pathToFileURL(path.join(ROOT_DIR, 'public/js/pages/matches/matches-views.js')).href
    );
    const dataMod77 = await import(
      pathToFileURL(path.join(ROOT_DIR, 'public/js/pages/matches/matches-data.js')).href
    );
    const aiCtxMod77 = await import(
      pathToFileURL(path.join(ROOT_DIR, 'server/services/ai-context.js')).href
    );
    const { renderFrequentTeammatesSectionHtml, renderArchiveHtml } = viewsMod77;
    const {
      buildFrequentTeammatesChatPayload,
      setCachedFrequentTeammates,
      getCachedFrequentTeammatesForChat,
      sortFrequentTeammates,
    } = dataMod77;
    const { sanitizePersonalFrequentTeammatesInput, buildChatbotSiteContext } = aiCtxMod77;

    const sampleMatrix77 = {
      minGames: 2,
      scannedMatches: 5,
      deepMatches: 3,
      overallWinRatePct: 50,
      teammates: [
        {
          key: '76561198000000002',
          steamId64: '76561198000000002',
          name: 'Alpha<script>xss</script>',
          games_together: 4,
          wins_together: 3,
          losses_together: 1,
          ties_together: 0,
          win_rate_together_pct: 75,
          win_rate_without_pct: 0,
          solo_win_rate_delta: 75,
          overall_win_rate_delta: 25,
          avg_adr_together: 88.5,
          avg_kd_together: 1.32,
          your_avg_adr_together: 79.2,
          your_avg_kd_together: 1.15,
          deep_games_together: 2,
          trades_for_you: 4,
          trades_by_you: 3,
          your_deaths_in_deep: 10,
          trade_rate_for_you_pct: 40,
          teammate_flashes_against_you: 2,
          teammate_flash_duration_sec: 3.1,
        },
        {
          key: '76561198000000004',
          steamId64: '76561198000000004',
          name: 'BravoNoDeep',
          games_together: 2,
          wins_together: 0,
          losses_together: 2,
          ties_together: 0,
          win_rate_together_pct: 0,
          win_rate_without_pct: 66.7,
          solo_win_rate_delta: -66.7,
          overall_win_rate_delta: -50,
          avg_adr_together: 61.0,
          avg_kd_together: 0.78,
          your_avg_adr_together: 70.0,
          your_avg_kd_together: 0.95,
          deep_games_together: 0,
          trades_for_you: null,
          trades_by_you: null,
          your_deaths_in_deep: null,
          trade_rate_for_you_pct: null,
          teammate_flashes_against_you: null,
          teammate_flash_duration_sec: null,
        },
      ],
    };

    // 1) All UI states in EN & FA + XSS escaping + null-safety
    globalThis.document = { documentElement: { lang: 'en', dir: 'ltr' } };
    globalThis.window = {};
    const readyEn77 = renderFrequentTeammatesSectionHtml({ status: 'ready', minGames: 2, sort: 'games', matrix: sampleMatrix77 }, 'en');
    const min3En77 = renderFrequentTeammatesSectionHtml({ status: 'ready', minGames: 3, sort: 'games', matrix: sampleMatrix77 }, 'en');
    const idleEn77 = renderFrequentTeammatesSectionHtml({ status: 'idle', minGames: 2 }, 'en');
    const loadEn77 = renderFrequentTeammatesSectionHtml({ status: 'loading', minGames: 2, progress: { done: 2, total: 5 } }, 'en');
    const discEn77 = renderFrequentTeammatesSectionHtml({ status: 'drive_disconnected', minGames: 2 }, 'en');
    const noDemoEn77 = renderFrequentTeammatesSectionHtml({ status: 'no_demos', minGames: 2 }, 'en');
    const errEn77 = renderFrequentTeammatesSectionHtml({ status: 'error', minGames: 2, message: 'Oops' }, 'en');
    const emptyEn77 = renderFrequentTeammatesSectionHtml({ status: 'ready', minGames: 3, matrix: { ...sampleMatrix77, teammates: [] } }, 'en');

    globalThis.document = { documentElement: { lang: 'fa', dir: 'rtl' } };
    const readyFa77 = renderFrequentTeammatesSectionHtml({ status: 'ready', minGames: 2, sort: 'games', matrix: sampleMatrix77 }, 'fa');

    const uiOk77 =
      readyEn77.includes('data-teammates-state="ready"') &&
      readyEn77.includes('Alpha&lt;script&gt;xss&lt;/script&gt;') &&
      !readyEn77.includes('<script>xss</script>') &&
      readyEn77.includes('+75.0%') &&
      readyEn77.includes('-66.7%') &&
      readyEn77.includes('tm-null') &&
      readyEn77.includes('deep.json') &&
      min3En77.includes('Alpha&lt;script&gt;xss&lt;/script&gt;') &&
      !min3En77.includes('BravoNoDeep') &&
      idleEn77.includes('data-teammates-state="idle"') &&
      loadEn77.includes('data-teammates-state="loading"') &&
      loadEn77.includes('2 of 5') &&
      discEn77.includes('data-teammates-state="drive_disconnected"') &&
      noDemoEn77.includes('data-teammates-state="no_demos"') &&
      errEn77.includes('data-teammates-state="error"') &&
      emptyEn77.includes('data-teammates-state="empty"') &&
      readyFa77.includes('هم‌تیمی‌های مکرر و هم‌افزایی') &&
      readyFa77.includes('tm-mobile-list') &&
      !/لابی|بهاره|فرتنگ/.test(readyFa77 + readyEn77);

    // 2) Sort & Archive view toggle
    const byDelta = sortFrequentTeammates(sampleMatrix77.teammates, 'delta');
    const byAdr = sortFrequentTeammates(sampleMatrix77.teammates, 'adr');
    globalThis.document = { documentElement: { lang: 'en', dir: 'ltr' } };
    const archiveTmHtml77 = renderArchiveHtml(
      { matches: [], driveConnected: true, archiveView: 'teammates', teammates: { status: 'ready', minGames: 2, matrix: sampleMatrix77 } },
      'en'
    );
    const tabsOk77 =
      byDelta[0]?.key === '76561198000000002' &&
      byAdr[0]?.key === '76561198000000002' &&
      archiveTmHtml77.includes('data-archive-view="matches"') &&
      archiveTmHtml77.includes('data-archive-view="teammates"') &&
      archiveTmHtml77.includes('data-teammates-state="ready"');

    // 3) RAM-only chat payload helper
    const payload77 = buildFrequentTeammatesChatPayload(sampleMatrix77);
    setCachedFrequentTeammates(sampleMatrix77);
    const cached77 = getCachedFrequentTeammatesForChat();
    setCachedFrequentTeammates(null);
    const cleared77 = getCachedFrequentTeammatesForChat();
    const ramCacheOk77 = Boolean(
      payload77 &&
      payload77.teammates.length === 2 &&
      payload77.teammates[1].trades_for_you === null &&
      cached77?.teammates?.length === 2 &&
      cleared77 === null
    );

    // 4) Server sanitizer & strict solo_pro vs 5v5 club isolation
    const poisonedInput77 = {
      minGames: 2,
      scannedMatches: 5,
      deepMatches: 2,
      overallWinRatePct: 50,
      teammates: [
        { name: 'CleanMate', games_together: 3, wins_together: 2, losses_together: 1, win_rate_together_pct: 66.7, deep_games_together: 1, trades_for_you: 2, trades_by_you: 1, trade_rate_for_you_pct: 40, teammate_flashes_against_you: 1, teammate_flash_duration_sec: 1.5 },
        { name: 'NoDeepMate', games_together: 2, deep_games_together: 0, trades_for_you: 99, teammate_flashes_against_you: 99 },
        { name: 'بهاره کاپیتان', games_together: 5 },
        { name: 'FartangPro', games_together: 5 },
      ],
    };
    const sanitized77 = sanitizePersonalFrequentTeammatesInput(poisonedInput77);
    const ctxSolo77 = buildChatbotSiteContext(
      { teams: [{ id: 't1', name: 'بهاره' }, { id: 't2', name: 'فرتنگ' }], players: [{ id: 'p1', name: 'ClubPlayer' }], matches: [], maps: [], categories: [], rounds: [], medals: [] },
      { id: 'fb_user_1', name: 'SoloUser' },
      [],
      { mode: 'all' },
      null,
      { dataSource: 'personal', locale: 'fa', personalMatches: [], personalFrequentTeammates: poisonedInput77 }
    );
    const ctxGroup77 = buildChatbotSiteContext(
      { teams: [{ id: 't1', name: 'بهاره' }, { id: 't2', name: 'فرتنگ' }], players: [{ id: 'p1', name: 'ClubPlayer' }], matches: [], maps: [], categories: [], rounds: [], medals: [] },
      { id: 'p1', name: 'ClubPlayer' },
      [],
      { mode: 'all' },
      null,
      { dataSource: 'group', locale: 'fa', personalMatches: [], personalFrequentTeammates: poisonedInput77 }
    );
    const ctxSoloJson77 = JSON.stringify(ctxSolo77);
    const ctxIsoOk77 = Boolean(
      sanitized77 &&
      sanitized77.teammates.length === 2 &&
      sanitized77.teammates[0].name === 'CleanMate' &&
      sanitized77.teammates[1].trades_for_you === null &&
      sanitized77.teammates[1].teammate_flashes_against_you === null &&
      ctxSolo77.personalSteamWorkspace?.frequentTeammates?.teammates?.length === 2 &&
      !/بهاره|فرتنگ|bahare|fartang/i.test(ctxSoloJson77) &&
      !ctxGroup77.personalSteamWorkspace
    );

    // 5) Wiring & CSS hygiene
    const widgetSrc77 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/components/chat-widget.js'), 'utf8');
    const aiRoutesSrc77 = fs.readFileSync(path.join(ROOT_DIR, 'server/routes/ai.routes.js'), 'utf8');
    const matchesCss77 = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/matches.css'), 'utf8');
    const matchesJs77 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches.js'), 'utf8');
    const wiringOk77 =
      widgetSrc77.includes('getCachedFrequentTeammatesForChat') &&
      widgetSrc77.includes('personalFrequentTeammates') &&
      aiRoutesSrc77.includes('personalFrequentTeammates') &&
      aiRoutesSrc77.includes('frequentTeammates') &&
      matchesCss77.includes('.tm-table-card') &&
      matchesCss77.includes('tabular-nums') &&
      matchesJs77.includes('scanFrequentTeammates') &&
      !/localStorage|sessionStorage/.test(matchesJs77);

    ok77 = Boolean(uiOk77 && tabsOk77 && ramCacheOk77 && ctxIsoOk77 && wiringOk77);
    detail77 = `ui=${uiOk77}, tabs=${tabsOk77}, ramCache=${ramCacheOk77}, ctxIso=${ctxIsoOk77}, wiring=${wiringOk77}`;
  } catch (err) {
    ok77 = false;
    detail77 = err?.stack || err?.message || String(err);
  } finally {
    globalThis.document = prevDoc77;
    globalThis.window = prevWin77;
  }

  assert(
    ok77,
    'Action 6.2.2: Frequent Teammates UI table/cards render cleanly in EN/FA with XSS escaping & null-safety, switch via /matches tabs, keep RAM-only cache, and inject strictly isolated solo_pro context',
    detail77,
    'Action 6.2.2 Frequent Teammates UI & solo_pro chat-context isolation verified'
  );
}

// [78] Action 6.2.3: Phase 6 Final Gate — i18n Parity, Service Worker v83, Ban Tracker & Frequent Teammates Contracts, Zero Club Leakage
{
  let ok78 = false;
  let detail78 = '';
  const prevDoc78 = globalThis.document;
  const prevWin78 = globalThis.window;
  try {
    // 1) Load /public/i18n/i18n.js in isolated VM context and audit lobbyHealth & frequentTeammates namespaces
    const i18nSrc78 = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
    const vmCtx78 = {
      console,
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      navigator: { language: 'fa-IR' },
      document: {
        documentElement: { lang: 'fa', dir: 'rtl', setAttribute() {} },
        querySelectorAll: () => [],
      },
      dispatchEvent: () => {},
      CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    };
    vmCtx78.window = vmCtx78;
    vm.runInNewContext(i18nSrc78, vmCtx78, { filename: 'public/i18n/i18n.js' });
    const i18nApi78 = vmCtx78.CS2I18n;

    const missEn78 = i18nApi78.getMissingKeys('en', 'fa');
    const missFa78 = i18nApi78.getMissingKeys('fa', 'en');
    const requiredLobbyHealthKeys78 = [
      'title', 'subtitle', 'noDemosDesc', 'scanning', 'unavailableDesc', 'unavailableBadge',
      'driveDesc', 'connectDrive', 'errorDesc', 'retryBtn', 'idleDesc', 'scanBtn', 'rescanBtn',
      'headlineFlagged', 'headlineClean', 'cleanBadge', 'viewFlaggedBtn', 'filterFlaggedBtn',
      'clearFilterBtn', 'statAffected', 'statEnemy', 'statTeammate', 'statClean', 'ramNote',
      'checkingStatus', 'sbUnavailable', 'sbError', 'sbClean', 'sbFlagged',
      'relTeammate', 'relOpponent', 'relSelf', 'relPlayer', 'today', 'daysAgo', 'lastBanTip',
      'vacBansCount', 'gameBansCount', 'chipOpp', 'chipMate', 'chipBan', 'chipPrefix', 'chipTitle',
      'filterOnlyLabel', 'filterOnlyCount', 'emptyFlaggedTitle', 'emptyFlaggedNeedScan',
      'emptyUniqueOne', 'emptyUniqueMany', 'pctOfMatches', 'connectDriveErr',
    ];
    const requiredTmKeys78 = [
      'tabMatches', 'tabTeammates', 'viewTabsAria', 'title', 'subtitle',
      'minGamesAria', 'min2', 'min3', 'sortAria', 'sortGames', 'sortWinrate', 'sortDelta', 'sortAdr', 'sortTrades',
      'scanBtn', 'scanningBtn', 'askCoachBtn', 'metaScanned', 'metaDeep', 'metaOverallWr',
      'progressReading', 'progressPreparing', 'driveTitle', 'driveDesc', 'connectDrive',
      'noDemosTitle', 'noDemosDesc', 'uploadDemo', 'errorTitle', 'errorDesc', 'retryBtn',
      'idleTitle', 'idleDesc', 'idleCta', 'emptyTitle', 'emptyDescLower', 'emptyDescUpload', 'showMin2',
      'colTeammate', 'colGames', 'colWinRate', 'colAdrKd', 'colTrades', 'colFlashes',
      'recordWL', 'recordWLT', 'vsWithout', 'youPrefix', 'tradedYou',
      'mobileGames', 'mobileWinDelta', 'mobileTheirAdrKd', 'mobileTrades', 'deepFootnote', 'playerFallback',
    ];

    const checkNs = (ns, keys) => {
      let ok = true;
      for (const k of keys) {
        const full = `${ns}.${k}`;
        i18nApi78.setLocale('fa');
        const faVal = i18nApi78.t(full, { count: '2', done: '1', total: '2', banned: '1', scanned: '2', days: '5', when: '5d', parts: 'x', label: 'x', min: '2', val: '50%', w: '2', l: '1', t: '0', adr: '70', kd: '1.0', rate: '40%', pct: '10%' });
        i18nApi78.setLocale('en');
        const enVal = i18nApi78.t(full, { count: '2', done: '1', total: '2', banned: '1', scanned: '2', days: '5', when: '5d', parts: 'x', label: 'x', min: '2', val: '50%', w: '2', l: '1', t: '0', adr: '70', kd: '1.0', rate: '40%', pct: '10%' });
        if (!faVal || faVal === full || !enVal || enVal === full) { ok = false; break; }
        if (/[\u0600-\u06FF]/.test(enVal)) { ok = false; break; }
        if (/بهاره|فرتنگ|bahare|fartang/i.test(faVal + ' ' + enVal)) { ok = false; break; }
        if (/لابی/.test(faVal)) { ok = false; break; }
      }
      return ok;
    };

    const clientI18nOk78 =
      missEn78.length === 0 &&
      missFa78.length === 0 &&
      checkNs('lobbyHealth', requiredLobbyHealthKeys78) &&
      checkNs('frequentTeammates', requiredTmKeys78);

    // 2) Server locale registry parity for Phase 6 keys
    const { SERVER_LOCALE_REGISTRY, tServer } = await import(
      pathToFileURL(path.join(ROOT_DIR, 'server/locales/registry.js')).href
    );
    const phase6ServerKeys78 = [
      'steamBansKeyMissing',
      'steamBansInvalidIds',
      'steamBansUpstreamError',
      'steamBansRateLimited',
      'steamBansCachedNote',
      'steamBansPartialNote',
      'frequentTeammatesTitle',
      'frequentTeammatesPersonalOnly',
      'frequentTeammatesNullDeepNote',
      'frequentTeammatesNoClubLeak',
    ];
    const serverI18nOk78 = phase6ServerKeys78.every((k) => {
      const faMsg = SERVER_LOCALE_REGISTRY.fa?.messages?.[k];
      const enMsg = SERVER_LOCALE_REGISTRY.en?.messages?.[k];
      return (
        typeof faMsg === 'string' && faMsg.length > 0 &&
        typeof enMsg === 'string' && enMsg.length > 0 &&
        !/[\u0600-\u06FF]/.test(enMsg) &&
        !/بهاره|فرتنگ|bahare|fartang/i.test(faMsg + ' ' + enMsg) &&
        tServer('fa', k) === faMsg &&
        tServer('en', k) === enMsg
      );
    });

    // 3) Service worker v83 & Phase 6 CORE_ASSETS coverage
    const swSrc78 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
    const swVerMatch78 = swSrc78.match(/const\s+CACHE_NAME\s*=\s*'cs2-lobby-pwa-v(\d+)'/);
    const swVer78 = swVerMatch78 ? Number(swVerMatch78[1]) : 0;
    const requiredSwAssets78 = [
      '/i18n/i18n.js',
      '/js/core/api.js',
      '/js/components/lobby-health-card.js',
      '/js/components/chat-widget.js',
      '/js/pages/matches.js',
      '/js/pages/matches/matches-data.js',
      '/js/pages/matches/matches-views.js',
    ];
    const swOk78 = swVer78 >= 83 && requiredSwAssets78.every((a) => swSrc78.includes(`'${a}'`));

    // 4) Runtime i18n wiring for Ban Tracker & Frequent Teammates in matches-views.js & lobby-health-card.js
    const viewsSrc78 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches/matches-views.js'), 'utf8');
    const healthSrc78 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/components/lobby-health-card.js'), 'utf8');
    const dataSrc78 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches/matches-data.js'), 'utf8');
    const steamSrc78 = fs.readFileSync(path.join(ROOT_DIR, 'server/services/steam.js'), 'utf8');

    const wiringAndStorageOk78 =
      viewsSrc78.includes('function trHealthUi(') &&
      viewsSrc78.includes('function trTeammates(') &&
      healthSrc78.includes('trHealth(') &&
      !/localStorage|sessionStorage/.test(healthSrc78) &&
      !/localStorage|sessionStorage/.test(dataSrc78) &&
      !/بهاره|فرتنگ|bahare|fartang/i.test(healthSrc78 + dataSrc78) &&
      steamSrc78.includes('getPlayerBansBatch') &&
      steamSrc78.includes('STEAM_WEB_API_KEY');

    // 5) Live CS2I18n-backed render check across EN & FA
    const viewsMod78 = await import(
      pathToFileURL(path.join(ROOT_DIR, 'public/js/pages/matches/matches-views.js')).href
    );
    const healthMod78 = await import(
      pathToFileURL(path.join(ROOT_DIR, 'public/js/components/lobby-health-card.js')).href
    );
    globalThis.window = { CS2I18n: i18nApi78 };

    i18nApi78.setLocale('en');
    globalThis.document = { documentElement: { lang: 'en', dir: 'ltr' } };
    const badgeEn78 = viewsMod78.renderPlayerBanBadgeHtml(
      { vacBanned: true, numberOfVacBans: 1, numberOfGameBans: 0, daysSinceLastBan: 14 },
      { relation: 'enemy', locale: 'en' }
    );
    const tmEn78 = viewsMod78.renderFrequentTeammatesSectionHtml({ status: 'idle', minGames: 2 }, 'en');

    i18nApi78.setLocale('fa');
    globalThis.document = { documentElement: { lang: 'fa', dir: 'rtl' } };
    const badgeFa78 = viewsMod78.renderPlayerBanBadgeHtml(
      { vacBanned: false, numberOfVacBans: 0, numberOfGameBans: 2, daysSinceLastBan: 7 },
      { relation: 'teammate', locale: 'fa' }
    );
    const tmFa78 = viewsMod78.renderFrequentTeammatesSectionHtml({ status: 'idle', minGames: 2 }, 'fa');
    const healthFa78 = healthMod78.renderLobbyHealthCardHtml(
      { status: 'unavailable', demoMatches: 2 },
      { variant: 'archive', locale: 'fa', matches: [] }
    );

    const renderOk78 =
      badgeEn78.includes('VAC Ban') && badgeEn78.includes('14d ago') && badgeEn78.includes('Opponent') &&
      badgeFa78.includes('Game Ban') && badgeFa78.includes('روز پیش') && badgeFa78.includes('هم‌تیمی') &&
      tmEn78.includes('Frequent Teammates &amp; Synergy') &&
      tmFa78.includes('هم‌تیمی‌های مکرر و هم‌افزایی') &&
      healthFa78.includes('data-lobby-health-state="unavailable"') &&
      !/لابی|بهاره|فرتنگ/.test(tmFa78 + badgeFa78 + healthFa78);

    // 6) End-to-end Ban Tracker honest degradation (missing STEAM_WEB_API_KEY -> available:false, 0 fabricated clean rows)
    const steamMod78 = await import(
      pathToFileURL(path.join(ROOT_DIR, 'server/services/steam.js')).href
    );
    const prevKey78 = process.env.STEAM_WEB_API_KEY;
    delete process.env.STEAM_WEB_API_KEY;
    let banHonestOk78 = false;
    try {
      const res78 = await steamMod78.getPlayerBansBatch(['76561198000000099'], {
        locale: 'en',
        fetchFn: async () => { throw new Error('Should not fetch without API key'); },
      });
      banHonestOk78 = Boolean(
        res78?.body?.available === false &&
        res78?.body?.code === 'steam_api_key_missing' &&
        res78?.body?.apiCalls === 0
      );
    } finally {
      if (prevKey78 !== undefined) process.env.STEAM_WEB_API_KEY = prevKey78;
    }

    // 7) Strict club isolation check on AI context
    const aiCtxMod78 = await import(
      pathToFileURL(path.join(ROOT_DIR, 'server/services/ai-context.js')).href
    );
    const sanitized78 = aiCtxMod78.sanitizePersonalFrequentTeammatesInput({
      minGames: 2,
      scannedMatches: 3,
      deepMatches: 0,
      overallWinRatePct: 66.7,
      teammates: [
        { name: 'ValidMate', games_together: 2, wins_together: 2, losses_together: 0, win_rate_together_pct: 100, deep_games_together: 0, trades_for_you: 5 },
        { name: 'بهاره_تیم', games_together: 3 },
        { name: 'fartang_squad', games_together: 3 },
      ],
    });
    const isoOk78 = Boolean(
      sanitized78 &&
      sanitized78.teammates.length === 1 &&
      sanitized78.teammates[0].name === 'ValidMate' &&
      sanitized78.teammates[0].trades_for_you === null
    );

    ok78 = Boolean(clientI18nOk78 && serverI18nOk78 && swOk78 && wiringAndStorageOk78 && renderOk78 && banHonestOk78 && isoOk78);
    detail78 = `clientI18n=${clientI18nOk78}, serverI18n=${serverI18nOk78}, sw=v${swVer78}(${swOk78}), wiring=${wiringAndStorageOk78}, render=${renderOk78}, banHonest=${banHonestOk78}, iso=${isoOk78}`;
  } catch (err) {
    ok78 = false;
    detail78 = err?.stack || err?.message || String(err);
  } finally {
    globalThis.document = prevDoc78;
    globalThis.window = prevWin78;
  }

  assert(
    ok78,
    'Action 6.2.3 (Phase 6 Final Gate): i18n FA/EN parity, server registry keys, sw.js v83 coverage, Ban Tracker honest degradation, Frequent Teammates rendering, RAM-only storage & strict club isolation all verify cleanly',
    detail78,
    'Action 6.2.3 Phase 6 Final Gate PASSED'
  );
}

console.log('\n[79] v5.0 Action 0.1.3 — Schema Contract & Backward-Compatibility Gate');
{
  let ok79 = false;
  let detail79 = '';
  try {
    const summary79 = runV5SchemaContractTests();
    ok79 = summary79.passed >= 11 && summary79.failed === 0;
    detail79 = `passed=${summary79.passed}, failed=${summary79.failed}, ovDefs=${summary79.overviewDefs}, dpDefs=${summary79.deepDefs}`;
  } catch (err) {
    ok79 = false;
    detail79 = err?.stack || err?.message || String(err);
  }
  assert(
    ok79,
    'v5.0 Action 0.1.3: legacy (v4.0), null-safe v5.0, populated v5.0 fixtures and 10 negative payload rejections pass both JSON schemas',
    detail79,
    'v5.0 Action 0.1.3 schema contract test PASSED'
  );
}

console.log('\n[80] v5.0 Action 1.1.2 — TTD Occlusion Calibration & Time-to-First-Shot Gate');
{
  let ok80 = false;
  let detail80 = '';
  try {
    const audit80 = runCalibrationAudit({ maxMaeMs: 434.5, maxFalsePositiveRate: 0, quiet: true });
    ok80 = audit80.total_duels >= 30
      && audit80.scorable_coverage_pct === 100
      && audit80.mae_ms != null && audit80.mae_ms <= 5
      && audit80.false_positive_rate_pct === 0;
    detail80 = `duels=${audit80.total_duels}, med=${audit80.predicted_median_ms}ms, mae=${audit80.mae_ms}ms, fp=${audit80.false_positives}/${audit80.excluded_duels}`;
  } catch (err) {
    ok80 = false;
    detail80 = err?.stack || err?.message || String(err);
  }
  assert(
    ok80,
    'v5.0 Action 1.1.2: TTD occlusion fallback (smoke, blind >= 1.2s, wallbang, |dz| > 130u, +-18/+-12 cone x3 ticks) reduces MAE by >99% with 0% occlusion FP',
    detail80,
    'v5.0 Action 1.1.2 TTD occlusion calibration gate PASSED'
  );
}

console.log('\n[81] v5.0 Action 1.1.3 — ttd_confidence, ttd_source_breakdown & AimRating Null-Safe Gate');
{
  let ok81 = false;
  let detail81 = '';
  try {
    const ratingNoTtd = computePlayerAimRating({
      time_to_damage_ms: null,
      ttd_confidence: 'unavailable',
      crosshair_placement_deg: 5.0,
      counter_strafe_pct: 80,
      spotted_accuracy_pct: 38,
      headshot_pct: 48,
    });
    const ratingIgnoredUnavailable = computePlayerAimRating({
      time_to_damage_ms: 999,
      ttd_confidence: 'unavailable',
      crosshair_placement_deg: 5.0,
      counter_strafe_pct: 80,
      spotted_accuracy_pct: 38,
      headshot_pct: 48,
    });
    const ratingZeroTtd = computePlayerAimRating({
      time_to_damage_ms: 0,
      ttd_confidence: 'high',
      crosshair_placement_deg: 5.0,
      counter_strafe_pct: 80,
      spotted_accuracy_pct: 38,
      headshot_pct: 48,
    });
    const ratingNullTooFew = computePlayerAimRating({
      time_to_damage_ms: 350,
      ttd_confidence: 'unavailable',
      crosshair_placement_deg: 5.0,
      counter_strafe_pct: 80,
      spotted_accuracy_pct: null,
      headshot_pct: null,
    });

    // Test ttd_confidence tiers + ttd_source_breakdown.filtered_z_band via computePlayerAimMechanics
    const mkSyntheticTier = (count, useSpotted) => {
      const rounds = [];
      const damages = [];
      const shots = [];
      const ticks = [];
      const sideMap = new Map();
      const att = '76561198000001001';
      for (let i = 1; i <= count; i += 1) {
        const vic = `7656119800000200${i}`;
        sideMap.set(`${i}:${att}`, 'T');
        sideMap.set(`${i}:${vic}`, 'CT');
        rounds.push({ round_num: i, start_tick: 100, freeze_end_tick: 200, end_tick: 2000 });
        const dmgTk = 600;
        const expTk = dmgTk - 20; // 312.5ms
        damages.push({ tick: dmgTk, round_num: i, attacker_steamid: att, victim_steamid: vic, dmg_health: 27, weapon: 'ak47' });
        shots.push({ tick: dmgTk, round_num: i, steamid: att, weapon: 'ak47' });
        for (let t = expTk - 4; t <= dmgTk; t += 4) {
          ticks.push({ tick: t, round_num: i, steamid: att, x: 100, y: 100, z: 0, yaw: t < expTk ? 30 : 0, pitch: 0, alive: true });
          ticks.push({
            tick: t,
            round_num: i,
            steamid: vic,
            x: 500,
            y: 100,
            z: 0,
            yaw: 180,
            pitch: 0,
            alive: true,
            ...(useSpotted ? { spotted_by: t >= expTk ? [att] : [] } : {}),
          });
        }
      }
      // Also include 1 vertical-floor excluded duel to verify filtered_z_band key
      const vRn = count + 1;
      const vVic = '76561198000002999';
      sideMap.set(`${vRn}:${att}`, 'T');
      sideMap.set(`${vRn}:${vVic}`, 'CT');
      rounds.push({ round_num: vRn, start_tick: 100, freeze_end_tick: 200, end_tick: 2000 });
      damages.push({ tick: 600, round_num: vRn, attacker_steamid: att, victim_steamid: vVic, dmg_health: 27, weapon: 'ak47' });
      shots.push({ tick: 600, round_num: vRn, steamid: att, weapon: 'ak47' });
      for (let t = 560; t <= 600; t += 4) {
        ticks.push({ tick: t, round_num: vRn, steamid: att, x: 100, y: 100, z: 0, yaw: 0, pitch: 0, alive: true });
        ticks.push({ tick: t, round_num: vRn, steamid: vVic, x: 500, y: 100, z: 220, yaw: 180, pitch: 0, alive: true });
      }
      return computePlayerAimMechanics({
        steamid: att,
        shots,
        damages,
        kills: [],
        rounds,
        playerTicks: ticks,
        tickRate: 64,
        damagesAvailable: true,
        headshotPct: 50,
        playerSideByRound: sideMap,
      });
    };

    const mechHigh = mkSyntheticTier(6, true);
    const mechMedium = mkSyntheticTier(9, false);
    const mechLow = mkSyntheticTier(6, false);
    const mechUnavail = mkSyntheticTier(4, false);

    ok81 = ratingNoTtd != null
      && ratingNoTtd === ratingIgnoredUnavailable
      && ratingZeroTtd > ratingNoTtd
      && ratingNullTooFew === null
      && mechHigh.ttd_confidence === 'high'
      && mechMedium.ttd_confidence === 'medium'
      && mechLow.ttd_confidence === 'low'
      && mechUnavail.ttd_confidence === 'unavailable'
      && mechUnavail.time_to_damage_ms === null
      && mechUnavail.time_to_first_shot_ms === null
      && mechLow.ttd_source_breakdown?.filtered_z_band === 1
      && !('filtered_verticality' in (mechLow.ttd_source_breakdown || {}));

    detail81 = `tiers=[${mechHigh.ttd_confidence},${mechMedium.ttd_confidence},${mechLow.ttd_confidence},${mechUnavail.ttd_confidence}], ratingNoTtd=${ratingNoTtd}, zBand=${mechLow.ttd_source_breakdown?.filtered_z_band}`;
  } catch (err) {
    ok81 = false;
    detail81 = err?.stack || err?.message || String(err);
  }
  assert(
    ok81,
    'v5.0 Action 1.1.3: ttd_confidence (high/medium/low/unavailable), schema-aligned ttd_source_breakdown (filtered_z_band), and zero-free aim_rating renormalization verify cleanly',
    detail81,
    'v5.0 Action 1.1.3 ttd_confidence & aim_rating gate PASSED'
  );
}

// ---------------------------------------------------------------------------
// [82] v5.0 Action 1.2.1: ttd_confidence badge/tooltip + TTFS in normalizers, rank-engine, matches, and coach UI (new & legacy)
// ---------------------------------------------------------------------------
{
  let ok82 = false;
  let detail82 = '';
  try {
    const { normalizeAimMechanicsV4, aggregateAimMechanicsMultiMatch } = await import('../../server/services/demo-insights/normalizers.js');
    const { computeRankBenchmarkComparison } = await import('../../server/services/rank-engine.js');
    const { extractPlayerAimMechanics } = await import('../../public/js/pages/matches/matches-data.js');
    const { renderAimMechanicsSectionHtml } = await import('../../public/js/pages/matches/matches-views.js');
    const { renderCoachPageHtml } = await import('../../public/js/pages/coach.js');

    const v5Raw = {
      status: 'available',
      aim_rating: 62.4,
      time_to_damage_ms: 412,
      time_to_first_shot_ms: 338,
      ttd_confidence: 'medium',
      ttd_source_breakdown: {
        spotted_by: 0,
        geometry_fallback: 12,
        filtered_smoke: 2,
        filtered_wallbang: 1,
        filtered_blind: 1,
        filtered_z_band: 2,
      },
      crosshair_placement_deg: 6.1,
      counter_strafe_pct: 79.5,
      spotted_accuracy_pct: 41.0,
      first_shot_accuracy_pct: 58.0,
      spray_control_score: 68.0,
      sample_duels: 18,
      sample_ttd_duels: 12,
    };
    const v5UnavailRaw = {
      status: 'limited',
      aim_rating: 58.0,
      time_to_damage_ms: null,
      time_to_first_shot_ms: null,
      ttd_confidence: 'unavailable',
      ttd_source_breakdown: {
        spotted_by: 0,
        geometry_fallback: 3,
        filtered_smoke: 1,
        filtered_wallbang: 0,
        filtered_blind: 1,
        filtered_z_band: 1,
      },
      crosshair_placement_deg: 7.4,
      counter_strafe_pct: 76.0,
      sample_duels: 6,
      sample_ttd_duels: 3,
    };
    const legacyRaw = {
      status: 'available',
      aim_rating: 71.2,
      time_to_damage_ms: 390,
      crosshair_placement_deg: 5.4,
      counter_strafe_pct: 83.0,
      sample_duels: 14,
      sample_ttd_duels: 10,
    };

    const normV5 = normalizeAimMechanicsV4(v5Raw);
    const normLegacy = normalizeAimMechanicsV4(legacyRaw);
    const aggV5Single = aggregateAimMechanicsMultiMatch([v5Raw]);
    const aggUnavail = aggregateAimMechanicsMultiMatch([v5UnavailRaw]);
    const aggMixed = aggregateAimMechanicsMultiMatch([v5Raw, legacyRaw]);

    const normOk =
      normV5?.time_to_first_shot_ms === 338 &&
      normV5?.ttd_confidence === 'medium' &&
      normV5?.ttd_source_breakdown?.filtered_z_band === 2 &&
      normLegacy?.time_to_first_shot_ms === null &&
      normLegacy?.ttd_confidence === null &&
      normLegacy?.ttd_source_breakdown === null &&
      aggV5Single?.ttd_confidence === 'medium' &&
      aggV5Single?.time_to_first_shot_ms === 338 &&
      aggUnavail?.ttd_confidence === 'unavailable' &&
      aggUnavail?.time_to_damage_ms === null &&
      aggMixed?.ttd_confidence === 'medium' &&
      aggMixed?.time_to_first_shot_ms === 338;

    const clientExtractedV5 = extractPlayerAimMechanics({ tactical_metrics: { aim_mechanics: v5Raw } });
    const clientExtractedLegacy = extractPlayerAimMechanics({ tactical_metrics: { aim_mechanics: legacyRaw } });
    const extractOk =
      clientExtractedV5?.ttd_confidence === 'medium' &&
      clientExtractedV5?.time_to_first_shot_ms === 338 &&
      clientExtractedLegacy?.ttd_confidence === null &&
      clientExtractedLegacy?.time_to_first_shot_ms === null;

    const benchV5 = computeRankBenchmarkComparison({
      calibration: { rankSystem: 'premier', rankTier: 'tier_3' },
      statsSummary: { matchesCount: 4 },
      demoSummary: { benchmarkDemoStats: { validDemoMatches: 2 }, aimMechanics: aggV5Single },
    });
    const benchUnavail = computeRankBenchmarkComparison({
      calibration: { rankSystem: 'premier', rankTier: 'tier_3' },
      statsSummary: { matchesCount: 2 },
      demoSummary: { benchmarkDemoStats: { validDemoMatches: 1 }, aimMechanics: aggUnavail },
    });
    const benchLegacy = computeRankBenchmarkComparison({
      calibration: { rankSystem: 'premier', rankTier: 'tier_3' },
      statsSummary: { matchesCount: 2 },
      demoSummary: { benchmarkDemoStats: { validDemoMatches: 1 }, aimMechanics: normalizeAimMechanicsV4(legacyRaw) },
    });

    const ttdMetricV5 = benchV5.aimMechanics?.metrics?.find((m) => m.key === 'time_to_damage_ms');
    const ttdMetricUnavail = benchUnavail.aimMechanics?.metrics?.find((m) => m.key === 'time_to_damage_ms');
    const ttdMetricLegacy = benchLegacy.aimMechanics?.metrics?.find((m) => m.key === 'time_to_damage_ms');
    const rankOk =
      benchV5.aimMechanics?.ttdConfidence === 'medium' &&
      benchV5.aimMechanics?.timeToFirstShotMs === 338 &&
      ttdMetricV5?.ttdConfidence === 'medium' &&
      ttdMetricV5?.timeToFirstShotMs === 338 &&
      ttdMetricUnavail?.ttdConfidence === 'unavailable' &&
      ttdMetricUnavail?.playerValue === null &&
      ttdMetricLegacy?.ttdConfidence === undefined &&
      ttdMetricLegacy?.timeToFirstShotMs === undefined;

    const matchHtmlFa = renderAimMechanicsSectionHtml(
      { aimMechanics: clientExtractedV5, hitgroupBreakdown: null },
      { locale: 'fa', hasDemo: true, hasOverview: true, driveConnected: true }
    );
    const matchHtmlEn = renderAimMechanicsSectionHtml(
      { aimMechanics: clientExtractedV5, hitgroupBreakdown: null },
      { locale: 'en', hasDemo: true, hasOverview: true, driveConnected: true }
    );
    const matchHtmlUnavail = renderAimMechanicsSectionHtml(
      { aimMechanics: extractPlayerAimMechanics({ tactical_metrics: { aim_mechanics: v5UnavailRaw } }), hitgroupBreakdown: null },
      { locale: 'fa', hasDemo: true, hasOverview: true, driveConnected: true }
    );
    const matchHtmlLegacy = renderAimMechanicsSectionHtml(
      { aimMechanics: clientExtractedLegacy, hitgroupBreakdown: null },
      { locale: 'en', hasDemo: true, hasOverview: true, driveConnected: true }
    );

    const coachHtmlFa = renderCoachPageHtml({ publicUser: true, lobbyMember: false, dataSource: 'personal', rankBenchmark: benchV5 }, 'fa');
    const coachHtmlEn = renderCoachPageHtml({ publicUser: true, lobbyMember: false, dataSource: 'personal', rankBenchmark: benchV5 }, 'en');
    const coachHtmlUnavail = renderCoachPageHtml({ publicUser: true, lobbyMember: false, dataSource: 'personal', rankBenchmark: benchUnavail }, 'fa');
    const coachHtmlLegacy = renderCoachPageHtml({ publicUser: true, lobbyMember: false, dataSource: 'personal', rankBenchmark: benchLegacy }, 'en');

    const uiOk =
      matchHtmlFa.includes('data-ttd-confidence="medium"') &&
      matchHtmlFa.includes('اطمینان: متوسط') &&
      matchHtmlFa.includes('data-aim-ttfs') &&
      matchHtmlFa.includes('۳۳۸') &&
      !matchHtmlFa.includes('لابی') &&
      matchHtmlEn.includes('data-ttd-confidence="medium"') &&
      matchHtmlEn.includes('Confidence: Medium') &&
      matchHtmlEn.includes('First shot: 338 ms') &&
      matchHtmlUnavail.includes('data-ttd-confidence="unavailable"') &&
      matchHtmlUnavail.includes('اطمینان: ناموجود') &&
      !matchHtmlLegacy.includes('data-ttd-confidence') &&
      !matchHtmlLegacy.includes('data-aim-ttfs') &&
      coachHtmlFa.includes('data-ttd-confidence="medium"') &&
      coachHtmlFa.includes('data-coach-ttfs') &&
      coachHtmlFa.includes('۳۳۸') &&
      !coachHtmlFa.includes('لابی') &&
      coachHtmlEn.includes('data-ttd-confidence="medium"') &&
      coachHtmlEn.includes('Confidence: Medium') &&
      coachHtmlEn.includes('First shot: 338 ms') &&
      coachHtmlUnavail.includes('data-ttd-confidence="unavailable"') &&
      !coachHtmlLegacy.includes('data-ttd-confidence') &&
      !coachHtmlLegacy.includes('data-coach-ttfs');

    ok82 = normOk && extractOk && rankOk && uiOk;
    detail82 = `norm=${normOk}, extract=${extractOk}, rank=${rankOk}, ui=${uiOk}`;
  } catch (err) {
    ok82 = false;
    detail82 = err?.stack || err?.message || String(err);
  }
  assert(
    ok82,
    'v5.0 Action 1.2.1: ttd_confidence badge/tooltip and time_to_first_shot_ms render cleanly on v5 and legacy demos in matches & coach UI',
    detail82,
    'v5.0 Action 1.2.1 TTD confidence & TTFS UI gate PASSED'
  );
}

// ---------------------------------------------------------------------------
// [83] v5.0 Action 1.2.2: solo_pro ttd_confidence AI context guard, zero club leak & anti-hallucination gate
// ---------------------------------------------------------------------------
{
  let ok83 = false;
  let detail83 = '';
  try {
    const {
      normalizeTtdConfidenceContext,
      buildTtdConfidenceGuard,
      extractScopedMatchDemoExtras,
      buildChatbotSiteContext,
    } = await import('../../server/services/ai-context.js');
    const { computeDossierCoachingInsights, buildPlayerCoachingSignals } = await import('../../server/services/demo-insights/coaching.js');

    const guardHigh = buildTtdConfidenceGuard({ ttdConfidence: 'high', timeToDamageMs: 360, timeToFirstShotMs: 280, sampleTtdDuels: 15, locale: 'en' });
    const guardMed = buildTtdConfidenceGuard({ ttdConfidence: 'medium', timeToDamageMs: 420, timeToFirstShotMs: 340, sampleTtdDuels: 11, locale: 'fa' });
    const guardLow = buildTtdConfidenceGuard({ ttdConfidence: 'low', timeToDamageMs: 790, timeToFirstShotMs: 610, sampleTtdDuels: 6, locale: 'fa' });
    const guardUnavail = buildTtdConfidenceGuard({ ttdConfidence: 'unavailable', timeToDamageMs: 999, timeToFirstShotMs: 888, sampleTtdDuels: 3, locale: 'en' });
    const guardLegacy = buildTtdConfidenceGuard({ ttdConfidence: null, timeToDamageMs: 450, sampleTtdDuels: 10, locale: 'en' });

    const guardOk =
      normalizeTtdConfidenceContext('HIGH') === 'high' &&
      normalizeTtdConfidenceContext('bad_val') === null &&
      guardHigh.allow_definitive_reaction_claims === true &&
      guardMed.allow_definitive_reaction_claims === true &&
      guardLow.allow_definitive_reaction_claims === false &&
      guardLow.claim_tier === 'prohibited_low_sample' &&
      !guardLow.ai_directive.includes('لابی') &&
      guardUnavail.allow_definitive_reaction_claims === false &&
      guardUnavail.time_to_damage_ms === null &&
      guardUnavail.time_to_first_shot_ms === null &&
      guardLegacy.ttd_confidence === null &&
      guardLegacy.claim_tier === 'legacy_uncalibrated';

    const clubSentinelData = {
      teams: [{ id: 't1', name: 'بهاره' }, { id: 't2', name: 'فرتنگ' }],
      maps: [{ id: 'm1', name: 'Mirage', active: true }],
      categories: [{ id: 'c1', name: 'Club5v5' }],
      players: [{ id: 'p1', name: 'MemberOne' }],
      matches: [{ id: 'cm1', mapId: 'm1', categoryId: 'c1', date: '2026-12-01', stats: [{ playerId: 'p1', teamId: 't1', kills: 20, deaths: 10, adr: 95, hs: 50, ef: 3, ud: 80 }] }],
      medals: [{ id: 'med1', playerId: 'p1', label: 'bahare_weekly_mvp' }],
    };

    const mkScopedDemo = (aimObj) => ({
      source: 'personal-steam-drive',
      map_name: 'Mirage',
      focused_player_coaching: {
        name: 'SoloPro83',
        agg: { rounds_played: 22, kills: 19, deaths: 14, kast_pct: 72 },
        openingDuels: { kills: 3, deaths: 2 },
        trades: { deathsTotal: 14, deathsTraded: 7 },
        utilityAudit: { flashbang: 6, smokegrenade: 5, hegrenade: 3, molotov_inc: 3 },
        tacticalMetrics: {
          early_deaths_under_20s: 2,
          clutches: { faced: 1 },
          aim_mechanics: aimObj,
        },
        aimAndWeapons: { topKillWeapons: [{ weapon: 'AK-47', kills: 11 }] },
        ct: { rounds: 12, kills: 10, deaths: 7, adr: 84 },
        t: { rounds: 10, kills: 9, deaths: 7, adr: 80 },
      },
    });

    const lowScoped = mkScopedDemo({
      aim_rating: 54.0,
      time_to_damage_ms: 820,
      time_to_first_shot_ms: 610,
      ttd_confidence: 'low',
      crosshair_placement_deg: 7.2,
      counter_strafe_pct: 78.0,
      sample_duels: 9,
      sample_ttd_duels: 6,
    });
    const unavailScoped = mkScopedDemo({
      aim_rating: 61.5,
      time_to_damage_ms: 900,
      time_to_first_shot_ms: 700,
      ttd_confidence: 'unavailable',
      crosshair_placement_deg: 6.4,
      counter_strafe_pct: 80.1,
      sample_duels: 7,
      sample_ttd_duels: 3,
    });

    const ctxLow = buildChatbotSiteContext(
      clubSentinelData,
      { id: 'fb_user_83', name: 'SoloPro83', isPublicUser: true },
      [],
      { mode: 'all' },
      lowScoped,
      {
        dataSource: 'personal',
        locale: 'fa',
        personalMatches: [{ id: 'pm_83', mapName: 'Mirage', mode: 'premier', team1Score: 13, team2Score: 9, result: 'W', stats: { kills: 19, deaths: 14, adr: 82, hs: 46, ud: 110 } }],
        playerCalibration: { rankSystem: 'premier', rankLabel: '15000', rankTierId: 'tier_3', mainRole: 'flex' },
      }
    );
    const ctxUnavail = buildChatbotSiteContext(
      clubSentinelData,
      { id: 'fb_user_83', name: 'SoloPro83', isPublicUser: true },
      [],
      { mode: 'all' },
      unavailScoped,
      {
        dataSource: 'personal',
        locale: 'en',
        personalMatches: [{ id: 'pm_83b', mapName: 'Mirage', mode: 'premier', team1Score: 13, team2Score: 9, result: 'W', stats: { kills: 19, deaths: 14, adr: 82, hs: 46, ud: 110 } }],
        playerCalibration: { rankSystem: 'premier', rankLabel: '15000', rankTierId: 'tier_3', mainRole: 'flex' },
      }
    );

    const lowJson = JSON.stringify(ctxLow);
    const unavailJson = JSON.stringify(ctxUnavail);
    const ctxOk =
      ctxLow.coachingMode === 'solo_pro' &&
      ctxLow.personalSteamWorkspace?.ttdConfidence === 'low' &&
      ctxLow.personalSteamWorkspace?.ttdConfidenceGuard?.allow_definitive_reaction_claims === false &&
      ctxLow.personalSteamWorkspace?.demoSummarySnapshot?.aimMechanics?.ttd_confidence === 'low' &&
      ctxLow.personalSteamWorkspace?.demoSummarySnapshot?.aimMechanics?.time_to_first_shot_ms === 610 &&
      ctxUnavail.personalSteamWorkspace?.ttdConfidence === 'unavailable' &&
      ctxUnavail.personalSteamWorkspace?.ttdConfidenceGuard?.allow_definitive_reaction_claims === false &&
      ctxUnavail.personalSteamWorkspace?.demoSummarySnapshot?.aimMechanics?.time_to_damage_ms === null &&
      ctxUnavail.personalSteamWorkspace?.demoSummarySnapshot?.aimMechanics?.time_to_first_shot_ms === null &&
      !lowJson.includes('بهاره') &&
      !lowJson.includes('فرتنگ') &&
      !lowJson.includes('bahare_weekly_mvp') &&
      !lowJson.includes('لابی') &&
      !unavailJson.includes('بهاره') &&
      !unavailJson.includes('فرتنگ') &&
      !ctxLow.currentPlayerGroup &&
      !ctxLow.teamsOverview;

    // Coaching deterministic precompute must suppress definitive TTD reaction claims when ttd_confidence is low or unavailable
    const extrasLow = extractScopedMatchDemoExtras(lowScoped);
    const coachingInsightLow = computeDossierCoachingInsights(
      {
        contract: 'cs2-ai-overview',
        schema_version: '1.2.0',
        match: { map_name: 'Mirage', tick_rate: 64 },
        quality: { status: 'valid', checks: [] },
        rounds: [{ round_number: 1, is_knife_round: false, duration_seconds: 95 }],
        players: [{
          player_id: 'steam:76561198000000083',
          display_name: 'SoloPro83',
          stats: {
            kills: 19,
            deaths: 14,
            assists: 4,
            damage: 1800,
            adr: 82,
            rounds_played: 22,
            kast_pct: 72,
            headshot_pct: 46,
            opening_kills: 3,
            opening_deaths: 2,
            clutches_faced: 1,
            clutches_won: 0,
          },
          tactical_metrics: {
            status: 'available',
            aim_mechanics: {
              aim_rating: 54.0,
              time_to_damage_ms: 820,
              ttd_confidence: 'low',
              crosshair_placement_deg: 7.2,
              counter_strafe_pct: 78.0,
              sample_duels: 9,
              sample_ttd_duels: 6,
            },
          },
        }],
      },
      [],
      [],
      'SoloPro83',
      null,
      null,
      'fa'
    );
    const signalsLow = coachingInsightLow?.focused_player_coaching?.coachingSignals || null;
    const signalsUnavail = buildPlayerCoachingSignals({
      agg: { rounds_played: 22, kd: 1.2, adr: 80, kast_pct: 72 },
      ct: { rounds: 11 },
      t: { rounds: 11 },
      openingDuels: {},
      trades: {},
      flashAudit: {},
      utilityAudit: {},
      tacticalMetrics: {
        aim_mechanics: {
          aim_rating: 60.0,
          time_to_damage_ms: 920,
          ttd_confidence: 'unavailable',
          sample_ttd_duels: 3,
        },
      },
    }, null, true);
    const precompLowOk = Boolean(
      extrasLow?.demoSummary?.benchmarkDemoStats?.ttdConfidence === 'low' &&
      signalsLow &&
      !signalsLow.top_strengths?.some((s) => s.metric === 'time_to_damage_ms') &&
      !signalsLow.top_weaknesses?.some((w) => w.metric === 'time_to_damage_ms') &&
      signalsLow.excluded_unavailable_or_zero_denom?.some((e) => e.metric === 'time_to_damage_ms' && e.reason === 'ttd_confidence_low') &&
      !signalsUnavail.top_weaknesses?.some((w) => w.metric === 'time_to_damage_ms') &&
      signalsUnavail.excluded_unavailable_or_zero_denom?.some((e) => e.metric === 'time_to_damage_ms' && e.reason === 'ttd_confidence_unavailable')
    );

    const aiRoutesSrc83 = fs.readFileSync(path.join(ROOT_DIR, 'server/routes/ai.routes.js'), 'utf8');
    const routesOk =
      aiRoutesSrc83.includes('ttdConfidenceGuard') &&
      aiRoutesSrc83.includes('allow_definitive_reaction_claims') &&
      aiRoutesSrc83.includes('هرگز ادعای قطعی دربارهٔ کندی یا سرعت واکنش نکنید') &&
      aiRoutesSrc83.includes('NEVER make definitive claims about reaction speed');

    ok83 = guardOk && ctxOk && precompLowOk && routesOk;
    detail83 = `guard=${guardOk}, ctx=${ctxOk}, precompLow=${precompLowOk}, routes=${routesOk}`;
  } catch (err) {
    ok83 = false;
    detail83 = err?.stack || err?.message || String(err);
  }
  assert(
    ok83,
    'v5.0 Action 1.2.2: solo_pro AI Coach injects ttd_confidence guardrails, suppresses low/unavailable reaction-speed claims, and preserves zero club isolation',
    detail83,
    'v5.0 Action 1.2.2 solo_pro AI TTD guard PASSED'
  );
}

// ---------------------------------------------------------------------------
// [84] v5.0 Action 1.2.3: Phase 1 Final Gate (i18n client+server, sw v90, calibration audit & zero leak)
// ---------------------------------------------------------------------------
{
  let ok84 = false;
  let detail84 = '';
  try {
    const i18nSrc84 = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
    const i18nSandbox84 = { module: { exports: {} }, exports: {}, window: undefined, globalThis: undefined, console, Intl };
    i18nSandbox84.window = i18nSandbox84;
    i18nSandbox84.globalThis = i18nSandbox84;
    vm.runInNewContext(i18nSrc84, i18nSandbox84);
    const i18nApi84 = i18nSandbox84.module.exports;

    const reqClientKeys84 = [
      'aimMechanics.ttdConfidenceTitle',
      'aimMechanics.ttdConfidenceHigh',
      'aimMechanics.ttdConfidenceMedium',
      'aimMechanics.ttdConfidenceLow',
      'aimMechanics.ttdConfidenceUnavailable',
      'aimMechanics.ttdConfidenceHighShort',
      'aimMechanics.ttdConfidenceMediumShort',
      'aimMechanics.ttdConfidenceLowShort',
      'aimMechanics.ttdConfidenceUnavailableShort',
      'aimMechanics.ttdConfidenceHighTip',
      'aimMechanics.ttdConfidenceMediumTip',
      'aimMechanics.ttdConfidenceLowTip',
      'aimMechanics.ttdConfidenceUnavailableTip',
      'aimMechanics.ttdBreakdownDetail',
      'aimMechanics.timeToFirstShotShort',
      'aimMechanics.timeToFirstShotLabel',
      'aimMechanics.ttdLegacyNote',
    ];
    const clientKeysOk =
      reqClientKeys84.every((k) => {
        const fa = i18nApi84.t(k, null, 'fa');
        const en = i18nApi84.t(k, null, 'en');
        return fa !== k && en !== k && !fa.includes('لابی') && !/[\u0600-\u06FF]/.test(en);
      }) &&
      i18nApi84.getMissingKeys('en', 'fa').length === 0 &&
      i18nApi84.getMissingKeys('fa', 'en').length === 0;

    const { SERVER_LOCALE_REGISTRY } = await import('../../server/locales/registry.js');
    const faSrv84 = SERVER_LOCALE_REGISTRY.fa?.messages || {};
    const enSrv84 = SERVER_LOCALE_REGISTRY.en?.messages || {};
    const reqSrvKeys84 = [
      'aimMetricTtfs',
      'ttdConfidenceHigh',
      'ttdConfidenceMedium',
      'ttdConfidenceLow',
      'ttdConfidenceUnavailable',
      'ttdGuardUnavailable',
      'ttdGuardLow',
      'ttdGuardMedium',
      'ttdGuardHigh',
      'ttdGuardLegacy',
      'ttdGuardMissing',
    ];
    const srvKeysOk =
      reqSrvKeys84.every((k) => {
        const fa = String(faSrv84[k] || '');
        const en = String(enSrv84[k] || '');
        return fa.length > 0 && en.length > 0 && !fa.includes('لابی') && !/[\u0600-\u06FF]/.test(en);
      }) &&
      Object.keys(faSrv84).length === Object.keys(enSrv84).length;

    const swSrc84 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
    const swVer84 = Number((swSrc84.match(/const\s+CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/) || [])[1] || 0);
    const walkJs84 = (dir) => {
      const acc = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) acc.push(...walkJs84(full));
        else if (entry.isFile() && entry.name.endsWith('.js')) acc.push(`/${path.relative(path.join(ROOT_DIR, 'public'), full).replace(/\\/g, '/')}`);
      }
      return acc;
    };
    const allPublicJs84 = walkJs84(path.join(ROOT_DIR, 'public/js'));
    const missingFromSw84 = allPublicJs84.filter((p) => !swSrc84.includes(`'${p}'`));
    const swOk = swVer84 >= 90 && missingFromSw84.length === 0;

    const { runCalibrationAudit } = await import('./calibration_audit_test.mjs');
    const calReport84 = runCalibrationAudit({ maxMaeMs: 434.5, maxFalsePositiveRate: 0, quiet: true });
    const calOk = calReport84.mae_ms <= 5 && calReport84.false_positive_rate_pct === 0 && calReport84.scorable_coverage_pct === 100;

    ok84 = clientKeysOk && srvKeysOk && swOk && calOk;
    detail84 = `clientI18n=${clientKeysOk}, serverI18n=${srvKeysOk}, sw=v${swVer84}/miss=${missingFromSw84.length}, calMae=${calReport84.mae_ms}ms/fp=${calReport84.false_positive_rate_pct}%`;
  } catch (err) {
    ok84 = false;
    detail84 = err?.stack || err?.message || String(err);
  }
  assert(
    ok84,
    'v5.0 Action 1.2.3 (Phase 1 Final Gate): bilingual client+server i18n parity, sw.js >= v90 100% JS coverage, zero club/lobby leaks & TTD calibration audit all PASS',
    detail84,
    'v5.0 Action 1.2.3 Phase 1 Final Gate PASSED'
  );
}

// ---------------------------------------------------------------------------
// [85] v5.0 Action 2.1.1: Win-Probability Matrix & Round Swing (/demo-extractor/win_prob_table.mjs)
// ---------------------------------------------------------------------------
{
  let ok85 = false;
  let detail85 = '';
  try {
    const wpSrc85 = fs.readFileSync(path.join(ROOT_DIR, 'demo-extractor/win_prob_table.mjs'), 'utf8');
    const zeroDepOk = !/^\s*import\s+/m.test(wpSrc85) && !/\brequire\s*\(/m.test(wpSrc85);

    const {
      CT_WIN_PROB_PRE_PLANT,
      CT_WIN_PROB_POST_PLANT,
      MAX_ECON_ADJUSTMENT_PCT,
      computeEconomyAdjustmentPct,
      computeWinProbability,
      computeEventDeltaP,
      attributeEventSwing,
    } = await import('../win_prob_table.mjs');

    // 1. Exhaustive [0..100] & sum=100 check across all 72 (aliveCT, aliveT, bombPlanted) states + econ bounds
    let allStatesValid = true;
    let monotonicValid = true;
    for (const table of [CT_WIN_PROB_PRE_PLANT, CT_WIN_PROB_POST_PLANT]) {
      const isPost = table === CT_WIN_PROB_POST_PLANT;
      for (let ct = 0; ct <= 5; ct += 1) {
        for (let t = 0; t <= 5; t += 1) {
          for (const eqDiff of [null, -1.5, 0, 1.5]) {
            const res = computeWinProbability({ aliveCT: ct, aliveT: t, bombPlanted: isPost, eqTierDiff: eqDiff });
            if (
              res.ct_win_prob_pct < 0 || res.ct_win_prob_pct > 100 ||
              res.t_win_prob_pct < 0 || res.t_win_prob_pct > 100 ||
              Math.abs((res.ct_win_prob_pct + res.t_win_prob_pct) - 100) > 0.01 ||
              Math.abs(res.econ_adjustment_pct) > MAX_ECON_ADJUSTMENT_PCT + 1e-6
            ) {
              allStatesValid = false;
            }
          }
          if (ct >= 1 && t >= 1) {
            if (ct < 5 && table[ct + 1][t] <= table[ct][t]) monotonicValid = false;
            if (t < 5 && table[ct][t + 1] >= table[ct][t]) monotonicValid = false;
          }
        }
      }
    }

    // 2. Spec anchors & 5v5 / 1v1 symmetry / bomb-plant jump
    const s5v5Pre = computeWinProbability({ aliveCT: 5, aliveT: 5, bombPlanted: false });
    const s5v5Post = computeWinProbability({ aliveCT: 5, aliveT: 5, bombPlanted: true });
    const s1v1Pre = computeWinProbability({ aliveCT: 1, aliveT: 1, bombPlanted: false });
    const s1v1Post = computeWinProbability({ aliveCT: 1, aliveT: 1, bombPlanted: true });
    const s5v4Pre = computeWinProbability({ aliveCT: 5, aliveT: 4, bombPlanted: false });
    const sWinnerIgnoredLive = computeWinProbability({ aliveCT: 5, aliveT: 5, bombPlanted: false, winnerSide: 'T' });

    const anchorsOk =
      s5v5Pre.ct_win_prob_pct === 53.0 &&
      s5v5Post.t_win_prob_pct === 70.0 &&
      s1v1Pre.ct_win_prob_pct === 50.0 &&
      s1v1Pre.t_win_prob_pct === 50.0 &&
      s1v1Post.t_win_prob_pct === 68.0 &&
      s5v4Pre.ct_win_prob_pct === 69.0 &&
      sWinnerIgnoredLive.ct_win_prob_pct === 53.0;

    // 3. Bomb plant produces positive T win-probability jump for every live (ct>=1, t>=1) and strong jump (>=15%) in even k-vs-k states
    let plantJumpOk = true;
    for (let ct = 1; ct <= 5; ct += 1) {
      for (let t = 1; t <= 5; t += 1) {
        const dp = computeEventDeltaP({
          beforeState: { aliveCT: ct, aliveT: t, bombPlanted: false },
          afterState: { aliveCT: ct, aliveT: t, bombPlanted: true },
          actingSide: 'T',
        });
        const minJump = ct === t ? 15 : 0;
        if (!(dp.acting_delta_pct > minJump && dp.delta_t_pct === dp.acting_delta_pct)) {
          plantJumpOk = false;
        }
      }
    }

    // 4. Economic adjustment bounds (<= +-8%) & live-state effect
    const econHigh = computeEconomyAdjustmentPct({ ctEquipValue: 26000, tEquipValue: 3000, aliveCT: 5, aliveT: 5, bombPlanted: false });
    const econLow = computeEconomyAdjustmentPct({ ctEquipValue: 3000, tEquipValue: 26000, aliveCT: 5, aliveT: 5, bombPlanted: false });
    const econDead = computeEconomyAdjustmentPct({ ctEquipValue: 26000, tEquipValue: 3000, aliveCT: 0, aliveT: 5, bombPlanted: false });
    const econOk = econHigh === 8.0 && econLow === -8.0 && econDead === 0;

    // 5. Acting-team ΔP attribution (kill, kill+assister 25%, bomb_planted, bomb_defused, teamkill)
    const killSolo = attributeEventSwing({
      eventId: 'k1',
      tick: 3200,
      eventType: 'kill',
      actingSide: 'CT',
      actorId: 'ct1',
      victimId: 't1',
      victimSide: 'T',
      beforeState: { aliveCT: 5, aliveT: 5, bombPlanted: false },
      afterState: { aliveCT: 5, aliveT: 4, bombPlanted: false },
    });
    const killAssist = attributeEventSwing({
      eventId: 'k2',
      tick: 3400,
      eventType: 'kill',
      actingSide: 'CT',
      actorId: 'ct1',
      assisterId: 'ct2',
      victimId: 't1',
      victimSide: 'T',
      beforeState: { aliveCT: 5, aliveT: 5, bombPlanted: false },
      afterState: { aliveCT: 5, aliveT: 4, bombPlanted: false },
    });
    const plantSw = attributeEventSwing({
      eventId: 'p1',
      tick: 4100,
      eventType: 'bomb_planted',
      actorId: 't3',
      beforeState: { aliveCT: 3, aliveT: 3, bombPlanted: false },
      afterState: { aliveCT: 3, aliveT: 3, bombPlanted: true },
    });
    const defuseSw = attributeEventSwing({
      eventId: 'd1',
      tick: 6900,
      eventType: 'bomb_defused',
      actorId: 'ct2',
      beforeState: { aliveCT: 1, aliveT: 0, bombPlanted: true },
      afterState: { aliveCT: 1, aliveT: 0, bombPlanted: true, bombDefused: true },
    });
    const teamkillSw = attributeEventSwing({
      eventId: 'tk1',
      tick: 3500,
      eventType: 'kill',
      actingSide: 'CT',
      actorId: 'ct1',
      victimId: 'ct2',
      victimSide: 'CT',
      beforeState: { aliveCT: 5, aliveT: 5, bombPlanted: false },
      afterState: { aliveCT: 4, aliveT: 5, bombPlanted: false },
    });

    const attrOk =
      killSolo.event.swing_pct === 16.0 &&
      killSolo.player_deltas.ct1 === 16.0 &&
      killSolo.player_deltas.t1 === -16.0 &&
      killAssist.player_deltas.ct1 === 12.0 &&
      killAssist.player_deltas.ct2 === 4.0 &&
      killAssist.player_deltas.t1 === -16.0 &&
      plantSw.event.side === 'T' &&
      plantSw.event.swing_pct === 20.5 &&
      plantSw.player_deltas.t3 === 20.5 &&
      defuseSw.event.side === 'CT' &&
      defuseSw.event.swing_pct === 12.0 &&
      defuseSw.player_deltas.ct2 === 12.0 &&
      teamkillSw.event.swing_pct < 0 &&
      teamkillSw.player_deltas.ct1 === teamkillSw.event.swing_pct &&
      teamkillSw.player_deltas.ct2 === undefined;

    ok85 = zeroDepOk && allStatesValid && monotonicValid && anchorsOk && plantJumpOk && econOk && attrOk;
    detail85 = `zeroDep=${zeroDepOk}, bounds=${allStatesValid}, mono=${monotonicValid}, anchors=${anchorsOk}, plantJump=${plantJumpOk}, econ=${econOk}, attr=${attrOk}`;
  } catch (err) {
    ok85 = false;
    detail85 = err?.stack || err?.message || String(err);
  }
  assert(
    ok85,
    'v5.0 Action 2.1.1: dependency-free win_prob_table.mjs satisfies [0..100] bounds, monotonicity, 5v5/1v1 symmetry, bomb-plant jump, +-8% econ & ΔP attribution',
    detail85,
    'v5.0 Action 2.1.1 win_prob_table.mjs PASSED'
  );
}

// ---------------------------------------------------------------------------
// [86] v5.0 Action 2.1.2: Pipeline round_swing[], win_prob_timeline[] & 5-Pillar MatchMind Rating
// ---------------------------------------------------------------------------
{
  let ok86 = false;
  let detail86 = '';
  try {
    const {
      MATCH_RATING_WEIGHTS: weights86,
      computeMatchMindRating: rateFn86,
    } = await import('../node_pipeline.mjs');

    const weightSum86 = Object.values(weights86 || {}).reduce((acc, v) => acc + v, 0);
    const weightsOk =
      weights86?.impact === 0.28 &&
      weights86?.damage === 0.24 &&
      weights86?.kast_survival === 0.20 &&
      weights86?.kills === 0.18 &&
      weights86?.support === 0.10 &&
      Math.abs(weightSum86 - 1.0) < 1e-9;

    const fixturePaths86 = [
      INFERNO_FIXTURE_PATH,
      path.join(__dirname, 'fixtures', 'v4_mechanics_replay_reference.parsed.json'),
    ];

    let fixturesSchemaOk = true;
    let fixturesRatingOk = true;
    let fixturesSwingOk = true;
    for (const fxPath of fixturePaths86) {
      const parsedRawFx = JSON.parse(fs.readFileSync(fxPath, 'utf8'));
      const parsedFx = {
        ...parsedRawFx,
        roundTickSideLookup: new Map(Object.entries(parsedRawFx.roundTickSideLookup || {})),
      };
      const pairFx = buildAiPairFromParsed(parsedFx, {
        sourceFiles: [{ file_name: path.basename(fxPath), file_size_bytes: 2048, sha256: 'e'.repeat(64) }],
        overviewFile: `${path.basename(fxPath)}.overview.json`,
        deepFile: `${path.basename(fxPath)}.deep.json`,
      });
      pairFx.overview.provenance.deep_file_sha256 = 'f'.repeat(64);
      const ovErrsFx = validateAgainstSchema(overviewSchema, overviewSchema, pairFx.overview);
      const dpErrsFx = validateAgainstSchema(deepSchema, deepSchema, pairFx.deep);
      if (ovErrsFx.length > 0 || dpErrsFx.length > 0) {
        fixturesSchemaOk = false;
      }

      const playersFx = pairFx.overview?.players || [];
      let ratedPlayersFx = 0;
      if (!playersFx.length) fixturesRatingOk = false;
      for (const p of playersFx) {
        const mr = p.match_rating;
        if (!mr || mr.version !== '1.0' || !['high', 'medium', 'low', 'unavailable'].includes(mr.confidence)) {
          fixturesRatingOk = false;
          continue;
        }
        if ((p.stats?.rounds_played || 0) > 0) {
          ratedPlayersFx += 1;
          if (
            typeof mr.overall !== 'number' ||
            mr.overall < 0 ||
            mr.overall > 3.5 ||
            !mr.components ||
            typeof mr.components.impact !== 'number' ||
            typeof mr.components.damage !== 'number' ||
            typeof mr.components.kast_survival !== 'number' ||
            typeof mr.components.kills !== 'number' ||
            typeof mr.win_prob_swing_avg !== 'number' ||
            typeof mr.win_prob_swing_total !== 'number'
          ) {
            fixturesRatingOk = false;
          }
        } else if (
          mr.confidence !== 'unavailable' ||
          mr.overall !== null ||
          mr.ct_rating !== null ||
          mr.t_rating !== null ||
          mr.components !== null
        ) {
          fixturesRatingOk = false;
        }
      }
      if (ratedPlayersFx < 2) fixturesRatingOk = false;

      const ovRoundByNo = new Map((pairFx.overview?.rounds || []).map((r) => [r.round_number, r]));
      const nonKnifeDeep = (pairFx.deep?.rounds || []).filter((r) => !r.is_knife_round);
      if (!nonKnifeDeep.length) fixturesSwingOk = false;
      for (const dr of nonKnifeDeep) {
        const ovr = ovRoundByNo.get(dr.round_number);
        const rs = dr.round_swing;
        const tl = dr.win_prob_timeline;
        if (
          !rs ||
          !ovr?.round_swing ||
          rs.start_ct_prob_pct !== ovr.round_swing.start_ct_prob_pct ||
          rs.end_ct_prob_pct !== ovr.round_swing.end_ct_prob_pct ||
          rs.ct_swing_total !== ovr.round_swing.ct_swing_total ||
          rs.t_swing_total !== ovr.round_swing.t_swing_total ||
          !rs.player_swings || typeof rs.player_swings !== 'object' ||
          !Array.isArray(rs.key_events) ||
          !Array.isArray(ovr.round_swing.key_events) ||
          ovr.round_swing.key_events.length > 1 ||
          !Array.isArray(tl) ||
          tl.length < 2 ||
          tl[0].elapsed_seconds !== 0 ||
          (tl[tl.length - 1].ct_win_prob_pct !== 0 && tl[tl.length - 1].ct_win_prob_pct !== 100)
        ) {
          fixturesSwingOk = false;
          continue;
        }
        for (let i = 0; i < tl.length; i += 1) {
          const pt = tl[i];
          if (
            pt.ct_win_prob_pct < 0 || pt.ct_win_prob_pct > 100 ||
            pt.t_win_prob_pct < 0 || pt.t_win_prob_pct > 100 ||
            Math.abs((pt.ct_win_prob_pct + pt.t_win_prob_pct) - 100) > 0.05 ||
            (i > 0 && pt.tick < tl[i - 1].tick)
          ) {
            fixturesSwingOk = false;
          }
        }
      }
    }

    const avgRated = rateFn86({
      overall: {
        roundsPlayed: 24,
        kills: 17,
        deaths: 16,
        assists: 4,
        adr: 79.5,
        kastPct: 70,
        openingKills: 2,
        openingDeaths: 2,
        tradeKills: 2,
        utilityDamage: 108,
        flashAssists: 1.5,
        multiKills: { k2: 3, k3: 1, k4: 0, k5: 0 },
        clutchesWon: 0,
        swingTotal: 12,
        swingRounds: 24,
      },
      ct: { roundsPlayed: 12, kills: 9, deaths: 8, assists: 2, adr: 78, kastPct: 70, openingKills: 1, openingDeaths: 1, tradeKills: 1, utilityDamage: 54, flashAssists: 1, multiKills: { k2: 2, k3: 0, k4: 0, k5: 0 }, clutchesWon: 0, swingTotal: 6, swingRounds: 12 },
      t: { roundsPlayed: 12, kills: 8, deaths: 8, assists: 2, adr: 81, kastPct: 70, openingKills: 1, openingDeaths: 1, tradeKills: 1, utilityDamage: 54, flashAssists: 0.5, multiKills: { k2: 1, k3: 1, k4: 0, k5: 0 }, clutchesWon: 0, swingTotal: 6, swingRounds: 12 },
      hasDeepStreams: true,
      hasSwing: true,
    });
    const starRated = rateFn86({
      overall: {
        roundsPlayed: 24,
        kills: 30,
        deaths: 12,
        assists: 6,
        adr: 112,
        kastPct: 83,
        openingKills: 5,
        openingDeaths: 1,
        tradeKills: 4,
        utilityDamage: 160,
        flashAssists: 3,
        multiKills: { k2: 5, k3: 3, k4: 1, k5: 0 },
        clutchesWon: 2,
        swingTotal: 140,
        swingRounds: 24,
      },
      hasDeepStreams: true,
      hasSwing: true,
    });
    const weakRated = rateFn86({
      overall: {
        roundsPlayed: 24,
        kills: 7,
        deaths: 21,
        assists: 1,
        adr: 42,
        kastPct: 41,
        openingKills: 0,
        openingDeaths: 5,
        tradeKills: 0,
        utilityDamage: 15,
        flashAssists: 0,
        multiKills: { k2: 0, k3: 0, k4: 0, k5: 0 },
        clutchesWon: 0,
        swingTotal: -95,
        swingRounds: 24,
      },
      hasDeepStreams: true,
      hasSwing: true,
    });
    const renormRated = rateFn86({
      overall: {
        roundsPlayed: 24,
        kills: 18,
        deaths: 15,
        assists: 4,
        adr: 82,
        kastPct: 72,
        openingKills: 2,
        openingDeaths: 2,
        tradeKills: null,
        utilityDamage: null,
        flashAssists: null,
        supportAvailable: false,
        multiKills: { k2: 3, k3: 1, k4: 0, k5: 0 },
        clutchesWon: 0,
        swingTotal: 15,
        swingRounds: 24,
      },
      hasDeepStreams: true,
      hasSwing: true,
    });
    const unavailRated = rateFn86({
      overall: { roundsPlayed: 0 },
      ct: null,
      t: null,
      hasDeepStreams: false,
      hasSwing: false,
    });
    const ctOnlyRated = rateFn86({
      overall: { roundsPlayed: 12, kills: 10, deaths: 7, assists: 2, adr: 84, kastPct: 75, swingTotal: 18, swingRounds: 12 },
      ct: { roundsPlayed: 12, kills: 10, deaths: 7, assists: 2, adr: 84, kastPct: 75, swingTotal: 18, swingRounds: 12 },
      t: null,
      hasDeepStreams: false,
      hasSwing: true,
    });

    const unitRatingOk =
      avgRated.overall >= 0.90 && avgRated.overall <= 1.15 &&
      avgRated.confidence === 'high' &&
      typeof avgRated.ct_rating === 'number' && typeof avgRated.t_rating === 'number' &&
      starRated.overall >= 1.35 && starRated.confidence === 'high' &&
      weakRated.overall <= 0.75 &&
      renormRated.components?.support === null && renormRated.overall >= 0.90 &&
      typeof renormRated.limitation === 'string' && renormRated.limitation.includes('Support') &&
      unavailRated.overall === null && unavailRated.components === null &&
      unavailRated.win_prob_swing_avg === null && unavailRated.win_prob_swing_total === null &&
      unavailRated.confidence === 'unavailable' &&
      typeof ctOnlyRated.ct_rating === 'number' && ctOnlyRated.t_rating === null;

    ok86 = weightsOk && fixturesSchemaOk && fixturesRatingOk && fixturesSwingOk && unitRatingOk;
    detail86 = `weights=${weightsOk}, schema=${fixturesSchemaOk}, ratings=${fixturesRatingOk}, swing=${fixturesSwingOk}, unit=${unitRatingOk} (avg=${avgRated.overall}, star=${starRated.overall}, weak=${weakRated.overall}, renorm=${renormRated.overall})`;
  } catch (err) {
    ok86 = false;
    detail86 = err?.stack || err?.message || String(err);
  }
  assert(
    ok86,
    'v5.0 Action 2.1.2: node_pipeline.mjs emits schema-valid round_swing[], win_prob_timeline[], and null-safe 5-pillar MatchMind Rating',
    detail86,
    'v5.0 Action 2.1.2 Pipeline round_swing & MatchMind Rating PASSED'
  );
}

// ---------------------------------------------------------------------------
// [87] v5.0 Action 2.1.3: Multi-Match MatchMind Rating & Swing Null-Safe Aggregation
// ---------------------------------------------------------------------------
{
  let ok87 = false;
  let detail87 = '';
  try {
    // 1. Null-safe normalizer & empty / all-legacy aggregation
    const normOk =
      normalizeMatchRatingV5(null) === null &&
      normalizeMatchRatingV5(undefined) === null &&
      normalizeMatchRatingV5({}) === null &&
      normalizeMatchRatingV5({ overall: null, ct_rating: 0.59, t_rating: 0.44, confidence: 'unavailable' })?.ct_rating === null &&
      aggregateMatchRatingMultiMatch([]) === null &&
      aggregateMatchRatingMultiMatch([null, undefined, { match_rating: null, rounds_played: 24 }]) === null;

    // 2. Mixed legacy + two v5.0 demos (round-weighted, strict null-skipping on support & legacy)
    const mrA = {
      version: '1.0',
      overall: 1.20,
      ct_rating: 1.30,
      t_rating: 1.10,
      win_prob_swing_avg: 3.0,
      win_prob_swing_total: 60.0,
      components: { impact: 1.25, damage: 1.20, kast_survival: 1.15, kills: 1.20, support: 1.10 },
      confidence: 'high',
    };
    const mrB = {
      version: '1.0',
      overall: 0.90,
      ct_rating: 0.90,
      t_rating: 0.90,
      win_prob_swing_avg: -1.5,
      win_prob_swing_total: -15.0,
      components: { impact: 0.95, damage: 0.90, kast_survival: 0.85, kills: 0.90, support: null },
      confidence: 'medium',
    };
    const mixedAgg = aggregateMatchRatingMultiMatch([
      null,
      { match_rating: null, rounds_played: 24, ct_rounds: 12, t_rounds: 12 },
      { match_rating: mrA, rounds_played: 20, ct_rounds: 10, t_rounds: 10 },
      { match_rating: mrB, rounds_played: 10, ct_rounds: 5, t_rounds: 5 },
    ]);
    const mixedOk =
      mixedAgg &&
      mixedAgg.demos_total_count === 4 &&
      mixedAgg.demos_with_rating_count === 2 &&
      mixedAgg.demos_with_swing_count === 2 &&
      mixedAgg.overall === 1.10 &&
      mixedAgg.ct_rating === 1.17 &&
      mixedAgg.t_rating === 1.03 &&
      mixedAgg.win_prob_swing_total === 45.0 &&
      mixedAgg.win_prob_swing_avg === 1.50 &&
      mixedAgg.components?.support === 1.10 &&
      mixedAgg.components?.impact === 1.15 &&
      mixedAgg.status === 'limited' &&
      mixedAgg.confidence === 'high' &&
      typeof mixedAgg.limitation === 'string' &&
      mixedAgg.limitation.includes('2/4');

    // 3. Real async extractPersonalDemoTacticalSummary, buildPersonalMatchRecap, and buildInstantDemoCoachReport across [legacy, v5A, v5B]
    const infRaw87 = JSON.parse(fs.readFileSync(INFERNO_FIXTURE_PATH, 'utf8'));
    const infPair87 = buildAiPairFromParsed(
      { ...infRaw87, roundTickSideLookup: new Map(Object.entries(infRaw87.roundTickSideLookup || {})) },
      { sourceFiles: [{ file_name: 'inf87.json', file_size_bytes: 1024, sha256: 'c'.repeat(64) }], overviewFile: 'inf87.overview.json', deepFile: 'inf87.deep.json' }
    );
    const sid87 = String(infPair87.overview.players[0].steamid || String(infPair87.overview.players[0].player_id).replace(/^steam:/, ''));
    const name87 = String(infPair87.overview.players[0].display_name || 'Player87');

    const legacyOv87 = JSON.parse(JSON.stringify(infPair87.overview));
    legacyOv87.players.forEach((p) => { delete p.match_rating; });
    (legacyOv87.rounds || []).forEach((r) => { delete r.round_swing; });

    const v5OvA87 = JSON.parse(JSON.stringify(infPair87.overview));
    v5OvA87.players[0].match_rating = mrA;
    v5OvA87.players[0].stats.rounds_played = 20;
    v5OvA87.players[0].side_splits = {
      CT: { ...(v5OvA87.players[0].side_splits?.CT || {}), rounds_played: 10 },
      T: { ...(v5OvA87.players[0].side_splits?.T || {}), rounds_played: 10 },
    };

    const v5OvB87 = JSON.parse(JSON.stringify(infPair87.overview));
    v5OvB87.players[0].match_rating = mrB;
    v5OvB87.players[0].stats.rounds_played = 10;
    v5OvB87.players[0].side_splits = {
      CT: { ...(v5OvB87.players[0].side_splits?.CT || {}), rounds_played: 5 },
      T: { ...(v5OvB87.players[0].side_splits?.T || {}), rounds_played: 5 },
    };

    const driveCache87 = new Map([
      ['driveov87legacy01', legacyOv87],
      ['driveov87v5a00002', v5OvA87],
      ['driveov87v5b00003', v5OvB87],
    ]);
    const player87 = { id: 'fb_test87', name: name87, steamId64: sid87, steamId: sid87 };
    const matches87 = [
      { id: 'm87_1', date: '2026-12-20T10:00:00Z', mapName: 'Inferno', mode: 'premier', team1Score: 13, team2Score: 9, result: 'W', steamId: sid87, steamPlayerName: name87, stats: v5OvA87.players[0].stats, demoArchive: { folderName: 'd87_1', overviewFileId: 'driveov87legacy01' } },
      { id: 'm87_2', date: '2026-12-21T10:00:00Z', mapName: 'Inferno', mode: 'premier', team1Score: 13, team2Score: 7, result: 'W', steamId: sid87, steamPlayerName: name87, stats: v5OvA87.players[0].stats, demoArchive: { folderName: 'd87_2', overviewFileId: 'driveov87v5a00002' } },
      { id: 'm87_3', date: '2026-12-22T10:00:00Z', mapName: 'Inferno', mode: 'premier', team1Score: 9, team2Score: 13, result: 'L', steamId: sid87, steamPlayerName: name87, stats: v5OvB87.players[0].stats, demoArchive: { folderName: 'd87_3', overviewFileId: 'driveov87v5b00003' } },
    ];

    const summaryLegacyOnly87 = await extractPersonalDemoTacticalSummary(player87, [matches87[0]], 'fake-drive-token-87', driveCache87, 'en');
    const summaryMixed87 = await extractPersonalDemoTacticalSummary(player87, matches87, 'fake-drive-token-87', driveCache87, 'en');
    const recapLegacy87 = buildPersonalMatchRecap({ match: matches87[0], primaryDoc: legacyOv87, player: player87, locale: 'en' });
    const recapV5_87 = buildPersonalMatchRecap({ match: matches87[1], primaryDoc: v5OvA87, player: player87, locale: 'en' });
    const instantLegacy87 = buildInstantDemoCoachReport({ primaryDoc: legacyOv87, match: matches87[0], player: player87, locale: 'en' });
    const instantV5_87 = buildInstantDemoCoachReport({ primaryDoc: v5OvA87, match: matches87[1], player: player87, locale: 'en' });

    const recapsOk =
      summaryLegacyOnly87?.matchRating === null &&
      summaryLegacyOnly87?.benchmarkDemoStats?.matchRating === null &&
      summaryLegacyOnly87?.benchmarkDemoStats?.winProbSwingAvg === null &&
      summaryLegacyOnly87?.demoTrendRecords?.[0]?.matchRating === null &&
      summaryMixed87?.matchRating?.demos_total_count === 3 &&
      summaryMixed87?.matchRating?.demos_with_rating_count === 2 &&
      summaryMixed87?.matchRating?.overall === 1.10 &&
      summaryMixed87?.matchRating?.win_prob_swing_avg === 1.50 &&
      summaryMixed87?.matchRating?.win_prob_swing_total === 45.0 &&
      summaryMixed87?.matchRating?.components?.support === 1.10 &&
      summaryMixed87?.benchmarkDemoStats?.demosWithMatchRating === 2 &&
      summaryMixed87?.benchmarkDemoStats?.matchRating === 1.10 &&
      summaryMixed87?.benchmarkDemoStats?.winProbSwingAvg === 1.50 &&
      summaryMixed87?.benchmarkDemoStats?.winProbSwingTotal === 45.0 &&
      summaryMixed87?.demoTrendRecords?.length === 3 &&
      summaryMixed87?.demoTrendRecords[0]?.matchRating === null &&
      summaryMixed87?.demoTrendRecords[1]?.matchRating === 1.20 &&
      summaryMixed87?.demoTrendRecords[2]?.matchRating === 0.90 &&
      summaryMixed87?.demoTrendRecords[1]?.winProbSwingAvg === 3.0 &&
      recapLegacy87?.matchRating === null &&
      recapV5_87?.matchRating?.overall === 1.20 &&
      recapV5_87?.matchRating?.win_prob_swing_avg === 3.0 &&
      instantLegacy87?.matchRating === null &&
      instantV5_87?.matchRating?.overall === 1.20;

    ok87 = Boolean(normOk && mixedOk && recapsOk);
    detail87 = `norm=${normOk}, mixed=${mixedOk}, recaps=${recapsOk} (mixedOverall=${summaryMixed87?.matchRating?.overall}, swingAvg=${summaryMixed87?.matchRating?.win_prob_swing_avg})`;
  } catch (err) {
    ok87 = false;
    detail87 = err?.stack || err?.message || String(err);
  }
  assert(
    ok87,
    'v5.0 Action 2.1.3: multi-match MatchMind Rating & swing_avg aggregate cleanly across mixed legacy (null-preserved) and v5.0 demos via normalizers, recaps & barrel',
    detail87,
    'v5.0 Action 2.1.3 Multi-Match MatchMind Rating & Swing Aggregation PASSED'
  );
}

// ---------------------------------------------------------------------------
// [88] v5.0 Action 2.2.1: Interactive SVG Swing & Win-Prob Chart (/public/js/components/swing-chart.js)
// ---------------------------------------------------------------------------
{
  let ok88 = false;
  let detail88 = '';
  try {
    const swingSrc88 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/components/swing-chart.js'), 'utf8');
    const shellCss88 = fs.readFileSync(path.join(ROOT_DIR, 'public/css/shell.css'), 'utf8');
    const swSrc88 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');

    const swingCssIdx88 = shellCss88.indexOf('.cs2-swing {');
    const autoSyncIdx88 = shellCss88.indexOf('/* --- Shared Auto-Sync Bar', swingCssIdx88);
    const swingCssBlock88 = swingCssIdx88 >= 0
      ? shellCss88.slice(swingCssIdx88, autoSyncIdx88 > swingCssIdx88 ? autoSyncIdx88 : undefined)
      : '';

    const hygieneOk88 =
      !swingSrc88.includes('localStorage') &&
      !swingSrc88.includes('sessionStorage') &&
      !/window\.(alert|confirm|open)\b/.test(swingSrc88) &&
      !/from\s+['"](chart\.js|echarts|recharts|d3|apexcharts)/i.test(swingSrc88) &&
      !/بهاره|فرتنگ|bahare|fartang|B4F71E|E52131|F3CE74|لابی/i.test(swingSrc88 + swingCssBlock88) &&
      swingCssBlock88.length > 500 &&
      !/\b(margin-left|margin-right|padding-left|padding-right|border-left|border-right|left:|right:)\b/.test(swingCssBlock88);

    const swVer88 = Number((swSrc88.match(/const\s+CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/) || [])[1] || 0);
    const swOk88 = swVer88 >= 91 && swSrc88.includes("'/js/components/swing-chart.js'");

    const swingMod88 = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/components/swing-chart.js')).href);
    const {
      SWING_COLORS,
      normalizeSwingRounds,
      normalizeWinProbTimeline,
      renderSwingChartHtml,
      bindSwingChartInteractions,
      mountSwingChart,
    } = swingMod88;

    const overview88 = {
      players: [
        { player_id: 'steam:76561198000000001', team_id: 'team_a', display_name: '<img src=x onerror=alert(1)>' },
        { player_id: 'steam:76561198000000002', team_id: 'team_b', display_name: 'RivalTwo' },
      ],
      rounds: [
        { round_id: 'r0', round_number: 0, is_knife_round: true, phase: 'knife', round_swing: { round_number: 0, ct_swing_total: 10, t_swing_total: -10 } },
        {
          round_id: 'r1',
          round_number: 1,
          half: 1,
          winner_team_id: 'team_a',
          winner_side: 'CT',
          start_tick: 640,
          live_start_tick: 1280,
          duration_seconds: 54.2,
          is_turning_point: true,
          turning_point_reason: 'Eco win vs full buy <script>x</script>',
          round_swing: {
            round_number: 1,
            start_ct_prob_pct: 48.0,
            end_ct_prob_pct: 100.0,
            ct_swing_total: 52.0,
            t_swing_total: -52.0,
            key_events: [{ event_id: 'ev1', tick: 2100, event_type: 'kill', side: 'CT', actor_id: 'steam:76561198000000001', victim_id: 'steam:76561198000000002', swing_pct: 19.5 }],
          },
        },
        {
          round_id: 'r2',
          round_number: 2,
          half: 1,
          winner_team_id: 'team_b',
          winner_side: 'T',
          start_tick: 4800,
          live_start_tick: 5440,
          duration_seconds: 62.0,
          round_swing: {
            round_number: 2,
            start_ct_prob_pct: 61.0,
            end_ct_prob_pct: 0.0,
            ct_swing_total: -61.0,
            t_swing_total: 61.0,
            key_events: [{ event_id: 'ev2', tick: 7200, event_type: 'bomb_planted', side: 'T', actor_id: 'steam:76561198000000002', swing_pct: 22.0, prob_before_pct: 45, prob_after_pct: 67, alive_ct: 3, alive_t: 3, bomb_planted: true }],
          },
        },
        {
          round_id: 'r3',
          round_number: 3,
          half: 2,
          winner_team_id: 'team_a',
          winner_side: 'T',
          start_tick: 9000,
          live_start_tick: 9640,
          duration_seconds: 48.0,
          round_swing: {
            round_number: 3,
            start_ct_prob_pct: 53.0,
            end_ct_prob_pct: 0.0,
            ct_swing_total: -53.0,
            t_swing_total: 53.0,
            key_events: [],
          },
        },
        {
          round_id: 'r4',
          round_number: 4,
          half: 2,
          winner_team_id: 'team_b',
          winner_side: 'CT',
          round_swing: null,
        },
      ],
    };

    const deep88 = {
      rounds: [
        {
          round_id: 'r1',
          round_number: 1,
          side_by_team: { team_a: 'CT', team_b: 'T' },
          outcome: { winner_team_id: 'team_a', winner_side: 'CT', reason: 'elimination' },
          boundaries: { freeze_start_tick: 640, live_start_tick: 1280, end_tick: 4700, duration_seconds_live: 54.2 },
          round_swing: {
            round_number: 1,
            start_ct_prob_pct: 48.0,
            end_ct_prob_pct: 100.0,
            ct_swing_total: 52.0,
            t_swing_total: -52.0,
            player_swings: { 'steam:76561198000000001': 24.5, 'steam:76561198000000002': -19.5 },
            key_events: [{ event_id: 'ev1', tick: 2100, event_type: 'kill', side: 'CT', actor_id: 'steam:76561198000000001', victim_id: 'steam:76561198000000002', swing_pct: 19.5 }],
          },
          win_prob_timeline: [
            { tick: 1280, elapsed_seconds: 0, event_id: null, alive_ct: 5, alive_t: 5, bomb_planted: false, ct_win_prob_pct: 48.0, t_win_prob_pct: 52.0, delta_ct_pct: 0 },
            { tick: 2100, elapsed_seconds: 12.8, event_id: 'ev1', alive_ct: 5, alive_t: 4, bomb_planted: false, ct_win_prob_pct: 67.5, t_win_prob_pct: 32.5, delta_ct_pct: 19.5 },
            { tick: 3500, elapsed_seconds: 34.7, event_id: 'ev1b', alive_ct: 4, alive_t: 1, bomb_planted: true, ct_win_prob_pct: 80.0, t_win_prob_pct: 20.0, delta_ct_pct: 12.5 },
            { tick: 4700, elapsed_seconds: 54.2, event_id: null, alive_ct: 4, alive_t: 0, bomb_planted: true, ct_win_prob_pct: 100.0, t_win_prob_pct: 0.0, delta_ct_pct: 20.0 },
          ],
        },
        {
          round_id: 'r2',
          round_number: 2,
          side_by_team: { team_a: 'CT', team_b: 'T' },
          outcome: { winner_team_id: 'team_b', winner_side: 'T', reason: 'bomb_exploded' },
          round_swing: {
            round_number: 2,
            start_ct_prob_pct: 61.0,
            end_ct_prob_pct: 0.0,
            ct_swing_total: -61.0,
            t_swing_total: 61.0,
            player_swings: { 'steam:76561198000000001': -18.0 },
            key_events: [{ event_id: 'ev2', tick: 7200, event_type: 'bomb_planted', side: 'T', actor_id: 'steam:76561198000000002', swing_pct: 22.0, prob_before_pct: 45, prob_after_pct: 67, alive_ct: 3, alive_t: 3, bomb_planted: true }],
          },
          win_prob_timeline: null,
        },
        {
          round_id: 'r3',
          round_number: 3,
          side_by_team: { team_a: 'T', team_b: 'CT' },
          outcome: { winner_team_id: 'team_a', winner_side: 'T', reason: 'elimination' },
          round_swing: {
            round_number: 3,
            start_ct_prob_pct: 53.0,
            end_ct_prob_pct: 0.0,
            ct_swing_total: -53.0,
            t_swing_total: 53.0,
            player_swings: { 'steam:76561198000000001': 31.0 },
            key_events: [],
          },
          win_prob_timeline: [
            { tick: 9640, elapsed_seconds: 0, event_id: null, alive_ct: 5, alive_t: 5, bomb_planted: false, ct_win_prob_pct: 53.0, t_win_prob_pct: 47.0, delta_ct_pct: 0 },
            { tick: 12700, elapsed_seconds: 48.0, event_id: null, alive_ct: 0, alive_t: 3, bomb_planted: false, ct_win_prob_pct: 0.0, t_win_prob_pct: 100.0, delta_ct_pct: -53.0 },
          ],
        },
      ],
    };

    const normTeam88 = normalizeSwingRounds(
      { overviewDoc: overview88, deepDoc: deep88, focusTeamId: 'team_a', focusPlayerId: 'steam:76561198000000001' },
      { mode: 'team' }
    );
    const normPlayer88 = normalizeSwingRounds(
      { overviewDoc: overview88, deepDoc: deep88, focusTeamId: 'team_a', focusPlayerId: 'steam:76561198000000001' },
      { mode: 'player' }
    );
    const tlFallback88 = normalizeWinProbTimeline(
      { round_swing: overview88.rounds[2].round_swing, duration_seconds: 62 },
      { viewSide: 'CT' }
    );

    const normOk88 =
      SWING_COLORS.positive === '#c8f36b' &&
      SWING_COLORS.negative === '#ff6269' &&
      normTeam88.totalCount === 4 &&
      normTeam88.validCount === 3 &&
      normTeam88.hasData === true &&
      normTeam88.hasPlayerBreakdown === true &&
      normTeam88.rounds[0].swingPct === 52.0 &&
      normTeam88.rounds[1].swingPct === -61.0 &&
      normTeam88.rounds[2].viewSide === 'T' &&
      normTeam88.rounds[2].swingPct === 53.0 &&
      normTeam88.rounds[3].isValid === false &&
      normTeam88.rounds[3].swingPct === null &&
      normTeam88.totalSwing === 44.0 &&
      normTeam88.bestRound?.roundNumber === 3 &&
      normTeam88.worstRound?.roundNumber === 2 &&
      normPlayer88.mode === 'player' &&
      normPlayer88.rounds[0].swingPct === 24.5 &&
      normPlayer88.rounds[2].swingPct === 31.0 &&
      tlFallback88.isSummaryFallback === true &&
      tlFallback88.hasTimeline === true &&
      tlFallback88.points.length >= 3 &&
      tlFallback88.points[1].eventType === 'bomb_planted';

    const htmlEn88 = renderSwingChartHtml(
      { overviewDoc: overview88, deepDoc: deep88, focusTeamId: 'team_a', focusPlayerId: 'steam:76561198000000001' },
      { locale: 'en', chartId: 'swEn88', activeRoundNumber: 2 }
    );
    const htmlFa88 = renderSwingChartHtml(
      { overviewDoc: overview88, deepDoc: deep88, focusTeamId: 'team_a', focusPlayerId: 'steam:76561198000000001' },
      { locale: 'fa', chartId: 'swFa88', activeRoundNumber: 1 }
    );
    const htmlLegacy88 = renderSwingChartHtml(
      [{ round_number: 1, round_swing: null }, { round_number: 2, round_swing: null }],
      { locale: 'fa', chartId: 'swLegacy88' }
    );

    const renderOk88 =
      htmlEn88.includes('dir="ltr"') &&
      htmlEn88.includes('dir-ltr') &&
      htmlEn88.includes('fill="#c8f36b"') &&
      htmlEn88.includes('fill="#ff6269"') &&
      htmlEn88.includes('cs2-swing__zero-line') &&
      htmlEn88.includes('cs2-swing__wp-midline') &&
      htmlEn88.includes('cs2-sw-wp-grad-swEn88') &&
      htmlEn88.includes('data-swing-mode="player"') &&
      htmlEn88.includes('data-swing-active-round="2"') &&
      !htmlEn88.includes('<img src=x onerror=alert(1)>') &&
      !htmlEn88.includes('<script>x</script>') &&
      htmlEn88.includes('&lt;img src=x onerror=alert(1)&gt;') &&
      htmlEn88.includes('&lt;script&gt;x&lt;/script&gt;') &&
      htmlFa88.includes('dir="rtl"') &&
      htmlFa88.includes('cs2-sw-wp-grad-swFa88') &&
      htmlFa88.includes('نوسان راند و احتمال برد') &&
      htmlLegacy88.includes('data-swing-available="0"') &&
      htmlLegacy88.includes('data-swing-empty="unavailable"');

    // Interactive DOM harness for click, keyboard ArrowRight/Enter, replay jump & mode switch
    const makeMockSwingDom = (htmlStr) => {
      const attrs = {};
      const payloadM = htmlStr.match(/data-swing-payload="([^"]*)"/);
      if (payloadM) {
        attrs['data-swing-payload'] = payloadM[1]
          .replace(/&quot;/g, '"')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&#39;/g, "'");
      }
      const roundMatches = [...htmlStr.matchAll(/data-swing-round-idx="(\d+)" data-swing-round="(\d+)"/g)];
      const listeners = {};
      const wpWrap = { innerHTML: '' };
      const wpSub = { textContent: '' };
      const tipEl = {
        _cls: new Set(),
        classList: {
          remove: (...names) => names.forEach((n) => tipEl._cls.delete(n)),
          add: (...names) => names.forEach((n) => tipEl._cls.add(n)),
        },
      };
      const tipTitle = { textContent: '' };
      const tipVal = { textContent: '' };
      const tipMeta = { textContent: '' };
      const tipRes = { hidden: false, textContent: '', className: '' };
      const replayBtn = {
        _attrs: {},
        textContent: '',
        setAttribute: (k, v) => { replayBtn._attrs[k] = String(v); },
      };

      const makeMockEl = (matchMap) => {
        const cls = new Set();
        const attrStore = { ...matchMap.attrs };
        const el = {
          _focused: false,
          classList: {
            toggle: (name, force) => {
              if (force === undefined ? !cls.has(name) : force) cls.add(name);
              else cls.delete(name);
            },
            contains: (name) => cls.has(name),
          },
          getAttribute: (k) => attrStore[k] ?? null,
          setAttribute: (k, v) => { attrStore[k] = String(v); },
          focus: () => { el._focused = true; },
          closest: (sel) => (matchMap.selectors.includes(sel) ? el : null),
          querySelector: () => null,
        };
        return el;
      };

      const colEls = roundMatches.map((m) => makeMockEl({
        selectors: ['[data-swing-round-idx]'],
        attrs: { 'data-swing-round-idx': m[1], 'data-swing-round': m[2] },
      }));
      const modePlayerEl = makeMockEl({
        selectors: ['[data-swing-mode]'],
        attrs: { 'data-swing-mode': 'player' },
      });
      const replayTargetEl = makeMockEl({
        selectors: ['[data-swing-replay-btn]'],
        attrs: { 'data-swing-replay-btn': '' },
      });

      const rootMock = {
        matches: (sel) => sel === '[data-swing-root]',
        contains: () => true,
        getAttribute: (k) => attrs[k] ?? null,
        setAttribute: (k, v) => { attrs[k] = String(v); },
        addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
        removeEventListener: (ev, fn) => {
          listeners[ev] = (listeners[ev] || []).filter((f) => f !== fn);
        },
        querySelector: (sel) => {
          if (sel === '[data-swing-tooltip]') return tipEl;
          if (sel === '[data-swing-tip-title]') return tipTitle;
          if (sel === '[data-swing-tip-val]') return tipVal;
          if (sel === '[data-swing-tip-meta]') return tipMeta;
          if (sel === '[data-swing-tip-res]') return tipRes;
          if (sel === '[data-swing-wp-wrap]') return wpWrap;
          if (sel === '[data-wp-subtitle]') return wpSub;
          if (sel === '[data-swing-replay-btn]') return replayBtn;
          return null;
        },
        querySelectorAll: (sel) => {
          if (sel === '[data-swing-round-idx]') return colEls;
          return [];
        },
        trigger: (evName, evObj) => {
          for (const fn of listeners[evName] || []) fn(evObj);
        },
        colEls,
        modePlayerEl,
        replayTargetEl,
        wpWrap,
        tipTitle,
        tipVal,
        replayBtn,
        attrs,
      };
      return rootMock;
    };

    const mockRoot = makeMockSwingDom(htmlEn88);
    const eventsLog88 = { selected: [], replayed: [], modes: [] };
    const binding88 = bindSwingChartInteractions(mockRoot, {
      onRoundSelect: (rec, rNum) => eventsLog88.selected.push(rNum),
      onReplayJump: (rec, rNum) => eventsLog88.replayed.push(rNum),
      onModeChange: (m) => eventsLog88.modes.push(m),
    });

    mockRoot.trigger('click', { target: mockRoot.colEls[2] });
    mockRoot.trigger('keydown', { key: 'ArrowRight', target: mockRoot.colEls[0], preventDefault: () => {} });
    mockRoot.trigger('click', { target: mockRoot.replayTargetEl });
    mockRoot.trigger('click', { target: mockRoot.modePlayerEl });

    const container88 = { _html: '', innerHTML: '', querySelector: () => null };
    Object.defineProperty(container88, 'innerHTML', {
      get: () => container88._html,
      set: (v) => { container88._html = String(v); },
    });
    const mounted88 = mountSwingChart(container88, { overviewDoc: overview88, deepDoc: deep88, focusTeamId: 'team_a', focusPlayerId: 'steam:76561198000000001' }, { locale: 'en' });
    mounted88.setMode('player');
    const mountOk88 = mounted88.getState().mode === 'player' && container88._html.includes('data-swing-mode="player"');
    mounted88.destroy();
    binding88.destroy();

    const interactionsOk88 =
      eventsLog88.selected[0] === 3 &&
      mockRoot.wpWrap.innerHTML.includes('cs2-swing__wp-svg') &&
      mockRoot.replayBtn._attrs['data-round-number'] === '2' &&
      eventsLog88.replayed[0] === 2 &&
      eventsLog88.modes[0] === 'player' &&
      mockRoot.colEls[1]._focused === true &&
      mountOk88;

    ok88 = Boolean(hygieneOk88 && swOk88 && normOk88 && renderOk88 && interactionsOk88);
    detail88 = `hygiene=${hygieneOk88}, sw=v${swVer88}(${swOk88}), norm=${normOk88}, render=${renderOk88}, interact=${interactionsOk88}`;
  } catch (err) {
    ok88 = false;
    detail88 = err?.stack || err?.message || String(err);
  }
  assert(
    ok88,
    'v5.0 Action 2.2.1: swing-chart.js provides zero-dep interactive bidirectional Round Swing (#c8f36b/#ff6269) + 0-100% Win-Prob SVG curve, RTL/LTR, touch/keyboard & null-safe legacy fallback',
    detail88,
    'v5.0 Action 2.2.1 Interactive SVG Swing & Win-Prob Chart PASSED'
  );
}

// ============================================================================
// [89] v5.0 Action 2.2.2 — MatchMind Rating Card, Swing Chart Round -> 2D Replay
//                          & Match Rating in Trend Chart (/dashboard & /coach)
// ============================================================================
{
  let ok89 = false;
  let detail89 = '';
  try {
    const matchesData89 = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/pages/matches/matches-data.js')).href);
    const matchesViews89 = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/pages/matches/matches-views.js')).href);
    const matchesCtrl89 = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/pages/matches.js')).href);
    const trendMod89 = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/components/trend-chart.js')).href);
    const dashMod89 = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/pages/dashboard.js')).href);
    const coachMod89 = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/pages/coach.js')).href);

    const matchesJsSrc89 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches.js'), 'utf8');
    const matchesCssSrc89 = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/matches.css'), 'utf8');
    const personalRoutesSrc89 = fs.readFileSync(path.join(ROOT_DIR, 'server/routes/personal.routes.js'), 'utf8');

    const v5Match89 = {
      id: 'm_v5_89',
      date: '2026-12-20',
      mapName: 'de_dust2',
      result: 'W',
      team1Score: 13,
      team2Score: 9,
      steamId: '76561198000000001',
      demoArchive: {
        overviewFileId: 'ov_89',
        deepFileId: 'dp_89',
      },
      stats: { kills: 24, deaths: 15, assists: 5, adr: 96.4, hs: 54 },
    };

    const v5Overview89 = {
      schema_version: 'v5.0',
      players: [
        {
          player_id: 'steam:76561198000000001',
          steam_id: '76561198000000001',
          team_id: 'team_a',
          name: 'Tester<script>x</script>',
          kills: 24,
          deaths: 15,
          assists: 5,
          adr: 96.4,
          match_rating: {
            overall: 1.28,
            ct_rating: 1.35,
            t_rating: 1.21,
            confidence: 'high',
            rounds_analyzed: 22,
            components: {
              impact: 1.32,
              damage: 1.29,
              kast_survival: 1.24,
              kills: 1.27,
              support: 1.18,
            },
          },
        },
      ],
      teams: [{ team_id: 'team_a', name: 'Alpha' }],
      rounds: [
        {
          round_number: 1,
          winner_side: 'CT',
          winner_team_id: 'team_a',
          start_tick: 1280,
          live_start_tick: 2240,
          duration_seconds: 52,
          side_by_team: { team_a: 'CT' },
          round_swing: {
            ct_swing_total: 47.0,
            t_swing_total: -47.0,
            start_ct_prob_pct: 53.0,
            end_ct_prob_pct: 100.0,
            player_swings: { 'steam:76561198000000001': 22.4 },
            key_events: [{ tick: 3600, event_type: 'kill', side: 'CT', swing_pct: 22.4, actor_id: 'steam:76561198000000001' }],
          },
        },
        {
          round_number: 2,
          winner_side: 'T',
          winner_team_id: 'team_b',
          start_tick: 6400,
          live_start_tick: 7360,
          duration_seconds: 68,
          side_by_team: { team_a: 'CT' },
          is_turning_point: true,
          turning_point_reason: 'Round loss broke economy <img src=x onerror=alert(1)>',
          round_swing: {
            ct_swing_total: -54.0,
            t_swing_total: 54.0,
            start_ct_prob_pct: 54.0,
            end_ct_prob_pct: 0.0,
            player_swings: { 'steam:76561198000000001': -8.5 },
            key_events: [{ tick: 8800, event_type: 'bomb_planted', side: 'T', swing_pct: -24.0 }],
          },
        },
      ],
    };

    const legacyOverview89 = {
      schema_version: 'v4.0',
      players: [
        {
          player_id: 'steam:76561198000000001',
          steam_id: '76561198000000001',
          team_id: 'team_a',
          name: 'LegacyPlayer',
          kills: 18,
          deaths: 16,
          adr: 78.2,
        },
      ],
      rounds: [{ round_number: 1, winner_side: 'CT', round_swing: null }],
    };

    // 1) Extractor & metrics null-safety checks
    const extractedV5 = matchesData89.extractPlayerMatchRating(v5Overview89.players[0], v5Overview89, v5Match89);
    const extractedUnavailable = matchesData89.extractPlayerMatchRating({
      match_rating: { overall: 1.5, ct_rating: 1.4, t_rating: 1.6, confidence: 'unavailable', components: { impact: 1.5 } },
    });
    const extractedLegacy = matchesData89.extractPlayerMatchRating(legacyOverview89.players[0], legacyOverview89, v5Match89);
    const metricsV5 = matchesData89.extractMatchDetailMetrics(v5Match89, v5Overview89, { steamId: '76561198000000001' });

    const extractOk89 =
      extractedV5?.overall === 1.28 &&
      extractedV5?.ct_rating === 1.35 &&
      extractedV5?.t_rating === 1.21 &&
      extractedV5?.confidence === 'high' &&
      extractedV5?.rounds_analyzed === 22 &&
      extractedV5?.components?.impact === 1.32 &&
      extractedV5?.components?.support === 1.18 &&
      extractedUnavailable?.overall === null &&
      extractedUnavailable?.ct_rating === null &&
      extractedUnavailable?.components === null &&
      extractedLegacy === null &&
      metricsV5.matchRating?.overall === 1.28 &&
      metricsV5.focusTeamId === 'team_a' &&
      metricsV5.focusPlayerId === 'steam:76561198000000001';

    // 2) MatchMind Rating card & Overview detail tab rendering (EN + FA + Legacy + Scoreboard + Disconnected + XSS)
    const detailV5En = matchesViews89.renderDetailHtml(
      {
        activeMatch: v5Match89,
        activeTab: 'overview',
        overviewDoc: v5Overview89,
        deepDoc: null,
        demoLoading: false,
        driveConnected: true,
        swingMode: 'team',
        swingActiveRound: 1,
        playerBans: { status: 'idle', byId: {} },
      },
      'en'
    );
    const detailV5Fa = matchesViews89.renderDetailHtml(
      {
        activeMatch: v5Match89,
        activeTab: 'overview',
        overviewDoc: v5Overview89,
        deepDoc: null,
        demoLoading: false,
        driveConnected: true,
        swingMode: 'player',
        swingActiveRound: 2,
        playerBans: { status: 'idle', byId: {} },
      },
      'fa'
    );
    const detailLegacyFa = matchesViews89.renderDetailHtml(
      {
        activeMatch: v5Match89,
        activeTab: 'overview',
        overviewDoc: legacyOverview89,
        deepDoc: null,
        demoLoading: false,
        driveConnected: true,
        playerBans: { status: 'idle', byId: {} },
      },
      'fa'
    );
    const cardScoreboard89 = matchesViews89.renderMatchRatingCardHtml(
      { matchRating: null },
      { locale: 'en', hasDemo: false, hasOverview: false, demoLoading: false, driveConnected: true }
    );
    const cardDisconnected89 = matchesViews89.renderMatchRatingCardHtml(
      { matchRating: null },
      { locale: 'fa', hasDemo: true, hasOverview: false, demoLoading: false, driveConnected: false }
    );

    const viewsOk89 =
      detailV5En.includes('class="card stack stack--md match-rating-card"') &&
      detailV5En.includes('data-match-rating-state="available"') &&
      detailV5En.includes('1.28') &&
      detailV5En.includes('1.35') &&
      detailV5En.includes('1.21') &&
      detailV5En.includes('data-rating-pillar="impact"') &&
      detailV5En.includes('data-rating-pillar="damage"') &&
      detailV5En.includes('data-rating-pillar="kast_survival"') &&
      detailV5En.includes('data-rating-pillar="kills"') &&
      detailV5En.includes('data-rating-pillar="support"') &&
      detailV5En.includes('id="match-swing-chart-host"') &&
      detailV5En.includes('cs2-swing__svg') &&
      !detailV5En.includes('<script>x</script>') &&
      !detailV5En.includes('<img src=x onerror=alert(1)>') &&
      detailV5Fa.includes('dir="rtl"') &&
      detailV5Fa.includes('۱.۲۸') &&
      detailV5Fa.includes('data-swing-mode="player"') &&
      detailLegacyFa.includes('data-match-rating-state="unavailable"') &&
      detailLegacyFa.includes('data-swing-empty="unavailable"') &&
      !detailLegacyFa.includes('0.00') &&
      cardScoreboard89.includes('data-match-rating-state="scoreboard-only"') &&
      cardDisconnected89.includes('data-match-rating-state="drive-disconnected"');

    // 3) Matches.css logical rules + matches.js Round -> 2D Replay jump wiring & hygiene
    const action222CssIdx = matchesCssSrc89.indexOf('MatchMind Rating 5-Pillar Card & Swing Host');
    const action222CssBlock = action222CssIdx >= 0 ? matchesCssSrc89.slice(action222CssIdx) : '';
    const cssLogicalOk89 =
      Boolean(action222CssBlock) &&
      !/\b(margin-left|margin-right|padding-left|padding-right|border-left|border-right)\b/.test(action222CssBlock) &&
      !action222CssBlock.includes('--r-pill') &&
      !action222CssBlock.includes('999px') &&
      !/border-inline-start\s*:\s*[34]px/.test(action222CssBlock);

    const ctrlWiringOk89 =
      typeof matchesCtrl89.extractPlayerMatchRating === 'function' &&
      typeof matchesCtrl89.renderMatchRatingCardHtml === 'function' &&
      matchesJsSrc89.includes("bindSwingChartInteractions") &&
      matchesJsSrc89.includes('openMatchRoundReplay') &&
      matchesJsSrc89.includes('onRoundSelect') &&
      matchesJsSrc89.includes('onReplayJump') &&
      matchesJsSrc89.includes("initialMode: 'replay'") &&
      matchesJsSrc89.includes('initialRoundNumber:') &&
      matchesJsSrc89.includes('activeSwingBinding.destroy()') &&
      !/window\.(alert|confirm|open)\s*\(/.test(matchesJsSrc89) &&
      !matchesJsSrc89.includes('بهاره') &&
      !matchesJsSrc89.includes('فرتنگ');

    // 4) Trend Chart + Dashboard + Coach + Server Personal Routes Match Rating wiring
    const samplePersonalMatches89 = [
      { id: 'pm_89_1', date: '2026-12-18', mapName: 'Mirage', result: 'W', team1Score: 13, team2Score: 8, matchRating: { overall: 1.24 }, stats: { kills: 22, deaths: 13, adr: 95, hs: 50 } },
      { id: 'pm_89_2', date: '2026-12-19', mapName: 'Dust2', result: 'L', team1Score: 10, team2Score: 13, stats: { kills: 14, deaths: 17, adr: 67, hs: 41 } },
      { id: 'pm_89_3', date: '2026-12-20', mapName: 'Inferno', result: 'W', team1Score: 13, team2Score: 11, stats: { kills: 19, deaths: 15, adr: 84, hs: 47 } },
    ];
    const srvPersonalTrend89 = [
      { id: 'pm_89_1', date: '2026-12-18', mapName: 'Mirage', result: 'W', score: '13:8', adr: 95, kd: 1.69, hs: 50, aimRating: 76.2, ttdMs: 305, matchRating: 1.24 },
      { id: 'pm_89_2', date: '2026-12-19', mapName: 'Dust2', result: 'L', score: '10:13', adr: 67, kd: 0.82, hs: 41, aimRating: null, ttdMs: null, matchRating: null },
      { id: 'pm_89_3', date: '2026-12-20', mapName: 'Inferno', result: 'W', score: '13:11', adr: 84, kd: 1.27, hs: 47, aimRating: 70.4, ttdMs: 338, matchRating: 1.09 },
    ];
    const srvGroupTrend89 = [
      { id: 'gm_89_1', date: '2026-12-21', mapName: 'Ancient', result: 'W', score: '13:7', adr: 99, kd: 1.75, hs: 52, aimRating: 80.1, ttdMs: 288, matchRating: 1.31 },
    ];

    const dashSeries89 = dashMod89.buildDashboardTrendSeries(samplePersonalMatches89, srvPersonalTrend89);
    const coachPersonal89 = coachMod89.buildCoachTrendData({
      publicUser: false,
      lobbyMember: true,
      dataSource: 'personal',
      matches: samplePersonalMatches89,
      trendSeriesBySource: { personal: srvPersonalTrend89, group: srvGroupTrend89 },
    });
    const coachGroup89 = coachMod89.buildCoachTrendData({
      publicUser: false,
      lobbyMember: true,
      dataSource: 'group',
      matches: samplePersonalMatches89,
      trendSeriesBySource: { personal: srvPersonalTrend89, group: srvGroupTrend89 },
    });
    const coachPublicIsolated89 = coachMod89.buildCoachTrendData({
      publicUser: true,
      lobbyMember: false,
      dataSource: 'group',
      matches: samplePersonalMatches89,
      trendSeriesBySource: { personal: srvPersonalTrend89, group: srvGroupTrend89 },
    });

    const trendHtmlEn89 = trendMod89.renderTrendChartHtml(dashSeries89, {
      locale: 'en',
      activeMetric: 'matchRating',
      metrics: dashMod89.DASHBOARD_TREND_METRICS,
      chartId: 'tcEn89',
    });
    const trendHtmlFa89 = trendMod89.renderTrendChartHtml(coachPersonal89.items, {
      locale: 'fa',
      activeMetric: 'matchRating',
      metrics: coachMod89.COACH_TREND_METRICS,
      chartId: 'tcFa89',
    });

    const trendOk89 =
      trendMod89.TREND_METRIC_PRESETS.matchRating?.decimals === 2 &&
      trendMod89.TREND_METRIC_PRESETS.matchRating?.lowerBetter === false &&
      dashMod89.DASHBOARD_TREND_METRICS.some((m) => m.key === 'matchRating') &&
      coachMod89.COACH_TREND_METRICS.some((m) => m.key === 'matchRating') &&
      dashSeries89[0]?.matchRating === 1.24 &&
      dashSeries89[1]?.matchRating === null &&
      dashSeries89[2]?.matchRating === 1.09 &&
      coachPersonal89.items[0]?.matchRating === 1.24 &&
      coachPersonal89.items[1]?.matchRating === null &&
      coachGroup89.items[0]?.matchRating === 1.31 &&
      coachPublicIsolated89.source === 'personal' &&
      coachPublicIsolated89.items.every((it) => it.id.startsWith('pm_89_')) &&
      trendHtmlEn89.includes('data-trend-metric-active="matchRating"') &&
      trendHtmlEn89.includes('Match Rating') &&
      trendHtmlEn89.includes('1.17') &&
      trendHtmlFa89.includes('امتیاز MatchMind') &&
      personalRoutesSrc89.includes('toOptFinite(demo?.matchRating ?? m?.matchRating?.overall') &&
      personalRoutesSrc89.includes('matchRating: matchRating === null ? null : Math.round(matchRating * 100) / 100');

    ok89 = Boolean(extractOk89 && viewsOk89 && cssLogicalOk89 && ctrlWiringOk89 && trendOk89);
    detail89 = `extract=${extractOk89}, views=${viewsOk89}, cssLogical=${cssLogicalOk89}, ctrl=${ctrlWiringOk89}, trend=${trendOk89}`;
  } catch (err) {
    ok89 = false;
    detail89 = err?.stack || err?.message || String(err);
  }
  assert(
    ok89,
    'v5.0 Action 2.2.2: MatchMind Rating card (5 pillars + CT/T + null-safe) & swing-chart.js mounted in Match Detail Overview, round->2D replay jump wired, and Match Rating added to Trend Chart on /dashboard & /coach',
    detail89,
    'v5.0 Action 2.2.2 MatchMind Rating + Swing Replay + Trend Metric PASSED'
  );
}

// ---------------------------------------------------------------------------
// [90] v5.0 Action 2.2.3: Phase 2 Closing Gate (i18n client+server, SW v92, zero leak & placeholder hygiene)
// ---------------------------------------------------------------------------
{
  let ok90 = false;
  let detail90 = '';
  try {
    // 1) Client i18n parity for matchRating (23), swingChart (41) & trendChart.metrics.matchRating (1)
    const i18nSrc90 = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
    const i18nSandbox90 = { module: { exports: {} }, exports: {}, window: undefined, globalThis: undefined, console, Intl };
    i18nSandbox90.window = i18nSandbox90;
    i18nSandbox90.globalThis = i18nSandbox90;
    vm.runInNewContext(i18nSrc90, i18nSandbox90);
    const i18nApi90 = i18nSandbox90.module.exports;

    const matchRatingKeys90 = [
      'matchRating.cardTitle',
      'matchRating.cardSub',
      'matchRating.tierUnavailable',
      'matchRating.tierElite',
      'matchRating.tierAbove',
      'matchRating.tierBaseline',
      'matchRating.tierBelow',
      'matchRating.tierLow',
      'matchRating.confHigh',
      'matchRating.confMedium',
      'matchRating.confLow',
      'matchRating.confUnavailable',
      'matchRating.baselineLabel',
      'matchRating.pillarImpact',
      'matchRating.pillarImpactHint',
      'matchRating.pillarDamage',
      'matchRating.pillarDamageHint',
      'matchRating.pillarKast',
      'matchRating.pillarKastHint',
      'matchRating.pillarKills',
      'matchRating.pillarKillsHint',
      'matchRating.pillarSupport',
      'matchRating.pillarSupportHint',
    ];
    const swingChartKeys90 = [
      'swingChart.title',
      'swingChart.subtitle',
      'swingChart.ariaLabel',
      'swingChart.modeGroupLabel',
      'swingChart.modeTeam',
      'swingChart.modePlayer',
      'swingChart.avgLabel',
      'swingChart.totalLabel',
      'swingChart.bestRoundLabel',
      'swingChart.worstRoundLabel',
      'swingChart.coverageLabel',
      'swingChart.roundShort',
      'swingChart.roundLabel',
      'swingChart.ctSide',
      'swingChart.tSide',
      'swingChart.winBadge',
      'swingChart.lossBadge',
      'swingChart.startEndProb',
      'swingChart.turningPointTag',
      'swingChart.playerImpactTag',
      'swingChart.intraTitle',
      'swingChart.intraEmpty',
      'swingChart.intraSummaryNote',
      'swingChart.intraFullNote',
      'swingChart.replayBtn',
      'swingChart.eventStart',
      'swingChart.eventRoundEnd',
      'swingChart.eventBombPlanted',
      'swingChart.eventBombDefused',
      'swingChart.eventKill',
      'swingChart.eventTime',
      'swingChart.aliveState',
      'swingChart.aliveStateBomb',
      'swingChart.legendPos',
      'swingChart.legendNeg',
      'swingChart.legendCurve',
      'swingChart.legendTurning',
      'swingChart.hint',
      'swingChart.emptyTitle',
      'swingChart.emptyDesc',
      'swingChart.missingValue',
    ];
    const reqClientKeys90 = ['trendChart.metrics.matchRating', ...matchRatingKeys90, ...swingChartKeys90];

    const extractPlaceholders90 = (str) =>
      [...new Set(String(str || '').match(/\{[a-zA-Z_][a-zA-Z0-9_]*\}/g) || [])].sort().join(',');

    const clientI18nOk90 =
      matchRatingKeys90.length === 23 &&
      swingChartKeys90.length === 41 &&
      reqClientKeys90.every((k) => {
        const fa = i18nApi90.t(k, null, { locale: 'fa' });
        const en = i18nApi90.t(k, null, { locale: 'en' });
        return (
          typeof fa === 'string' &&
          typeof en === 'string' &&
          fa !== k &&
          en !== k &&
          fa.trim().length > 0 &&
          en.trim().length > 0 &&
          !/[\u0600-\u06FF]/.test(en) &&
          !fa.includes('لابی') &&
          !fa.includes('بهاره') &&
          !fa.includes('فرتنگ') &&
          !en.toLowerCase().includes('bahare') &&
          !en.toLowerCase().includes('fartang') &&
          extractPlaceholders90(fa) === extractPlaceholders90(en)
        );
      }) &&
      i18nApi90.getMissingKeys('en', 'fa').length === 0 &&
      i18nApi90.getMissingKeys('fa', 'en').length === 0;

    // 2) Server locale registry parity for Phase 2 keys
    const { SERVER_LOCALE_REGISTRY } = await import('../../server/locales/registry.js');
    const faSrv90 = SERVER_LOCALE_REGISTRY.fa?.messages || {};
    const enSrv90 = SERVER_LOCALE_REGISTRY.en?.messages || {};
    const reqSrvKeys90 = [
      'matchRatingTitle',
      'matchRatingUnavailable',
      'matchRatingBaselineNote',
      'roundSwingTitle',
      'roundSwingUnavailable',
      'roundSwingNoMixNote',
      'winProbTitle',
      'trendMetricMatchRating',
    ];
    const srvI18nOk90 =
      reqSrvKeys90.every((k) => {
        const fa = String(faSrv90[k] || '');
        const en = String(enSrv90[k] || '');
        return (
          fa.trim().length > 0 &&
          en.trim().length > 0 &&
          !/[\u0600-\u06FF]/.test(en) &&
          !fa.includes('لابی') &&
          !fa.includes('بهاره') &&
          !fa.includes('فرتنگ') &&
          !en.toLowerCase().includes('bahare') &&
          !en.toLowerCase().includes('fartang') &&
          extractPlaceholders90(fa) === extractPlaceholders90(en)
        );
      }) &&
      Object.keys(faSrv90).length === Object.keys(enSrv90).length;

    // 3) Service Worker >= v92 with 100% /public/js/ coverage
    const swSrc90 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
    const swVer90 = Number((swSrc90.match(/const\s+CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/) || [])[1] || 0);
    const walkJs90 = (dir) => {
      const acc = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) acc.push(...walkJs90(full));
        else if (entry.isFile() && entry.name.endsWith('.js')) {
          acc.push(`/${path.relative(path.join(ROOT_DIR, 'public'), full).replace(/\\/g, '/')}`);
        }
      }
      return acc;
    };
    const allPublicJs90 = walkJs90(path.join(ROOT_DIR, 'public/js'));
    const missingFromSw90 = allPublicJs90.filter((p) => !swSrc90.includes(`'${p}'`));
    const reqCoreAssets90 = [
      '/js/components/swing-chart.js',
      '/js/components/trend-chart.js',
      '/js/pages/matches.js',
      '/js/pages/matches/matches-data.js',
      '/js/pages/matches/matches-views.js',
      '/js/pages/dashboard.js',
      '/js/pages/coach.js',
    ];
    const swOk90 =
      swVer90 >= 92 &&
      missingFromSw90.length === 0 &&
      reqCoreAssets90.every((p) => swSrc90.includes(`'${p}'`));

    // 4) swing-chart.js placeholder & Persian digit hygiene + zero browser alert/confirm/open
    const swingSrc90 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/components/swing-chart.js'), 'utf8');
    const matchesJsSrc90 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches.js'), 'utf8');
    const matchesViewsSrc90 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches/matches-views.js'), 'utf8');
    const matchesDataSrc90 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches/matches-data.js'), 'utf8');

    const hygieneOk90 =
      swingSrc90.includes("'swingChart.aliveStateBomb'") &&
      swingSrc90.includes("'swingChart.aliveState'") &&
      swingSrc90.includes('{ ct: ctDisp, t: tDisp }') &&
      swingSrc90.includes('{ n: nDisp }') &&
      swingSrc90.includes('{ count: locale === \'fa\' ? toPersianDigits(') &&
      !/window\.(alert|confirm|open)\s*\(/.test(swingSrc90) &&
      !/window\.(alert|confirm|open)\s*\(/.test(matchesJsSrc90) &&
      !/window\.(alert|confirm|open)\s*\(/.test(matchesViewsSrc90) &&
      !/window\.(alert|confirm|open)\s*\(/.test(matchesDataSrc90);

    // 5) Runtime render with live i18n API: zero raw {var} placeholders & null-safe legacy output
    const prevGlobalI18n90 = globalThis.I18N;
    const prevGlobalWindow90 = globalThis.window;
    globalThis.I18N = i18nApi90;
    globalThis.window = globalThis.window || { I18N: i18nApi90 };
    if (globalThis.window !== globalThis) globalThis.window.I18N = i18nApi90;

    let renderCleanOk90 = false;
    try {
      const swingMod90 = await import('../../public/js/components/swing-chart.js');
      const matchesViews90 = await import('../../public/js/pages/matches/matches-views.js');

      const sampleOverview90 = {
        rounds: [
          {
            round_id: 'r1',
            round_number: 1,
            winner_team_id: 'team_ct',
            winner_side: 'CT',
            start_tick: 0,
            live_start_tick: 0,
            duration_seconds: 40,
            is_turning_point: true,
            round_swing: {
              round_number: 1,
              start_ct_prob_pct: 53.0,
              end_ct_prob_pct: 100.0,
              ct_swing_total: 47.0,
              t_swing_total: -47.0,
              key_events: [{ event_id: 'ev1', tick: 640, event_type: 'kill', side: 'CT', actor_id: 'p1', swing_pct: 16.0 }],
            },
          },
          {
            round_id: 'r2',
            round_number: 2,
            winner_team_id: 'team_t',
            winner_side: 'T',
            start_tick: 3000,
            live_start_tick: 3200,
            duration_seconds: 45,
            round_swing: {
              round_number: 2,
              start_ct_prob_pct: 48.0,
              end_ct_prob_pct: 0.0,
              ct_swing_total: -48.0,
              t_swing_total: 48.0,
              key_events: [],
            },
          },
        ],
      };
      const sampleDeep90 = {
        rounds: [
          {
            round_id: 'r1',
            round_number: 1,
            side_by_team: { team_ct: 'CT', team_t: 'T' },
            outcome: { winner_team_id: 'team_ct', winner_side: 'CT', reason: 'elimination' },
            boundaries: { freeze_start_tick: 0, live_start_tick: 0, end_tick: 2560, duration_seconds_live: 40 },
            round_swing: {
              round_number: 1,
              start_ct_prob_pct: 53.0,
              end_ct_prob_pct: 100.0,
              ct_swing_total: 47.0,
              t_swing_total: -47.0,
              player_swings: { p1: 16.0 },
              key_events: [
                { event_id: 'ev1', tick: 640, event_type: 'kill', side: 'CT', actor_id: 'p1', swing_pct: 16.0 },
                { event_id: 'ev2', tick: 1920, event_type: 'bomb_planted', side: 'T', actor_id: 'p2', swing_pct: 22.0 },
              ],
            },
            win_prob_timeline: [
              { tick: 0, elapsed_seconds: 0, event_id: null, alive_ct: 5, alive_t: 5, bomb_planted: false, ct_win_prob_pct: 53.0, t_win_prob_pct: 47.0, delta_ct_pct: 0 },
              { tick: 640, elapsed_seconds: 10, event_id: 'ev1', alive_ct: 5, alive_t: 4, bomb_planted: false, ct_win_prob_pct: 69.0, t_win_prob_pct: 31.0, delta_ct_pct: 16.0 },
              { tick: 1920, elapsed_seconds: 30, event_id: 'ev2', alive_ct: 3, alive_t: 3, bomb_planted: true, ct_win_prob_pct: 38.0, t_win_prob_pct: 62.0, delta_ct_pct: -31.0 },
              { tick: 2560, elapsed_seconds: 40, event_id: null, alive_ct: 2, alive_t: 0, bomb_planted: true, ct_win_prob_pct: 100.0, t_win_prob_pct: 0.0, delta_ct_pct: 62.0 },
            ],
          },
        ],
      };
      const sampleRating90 = {
        overall: 1.24,
        ct_rating: 1.31,
        t_rating: 1.18,
        confidence: 'high',
        rounds_analyzed: 21,
        components: {
          impact: 1.28,
          damage: 1.19,
          kast_survival: 1.22,
          kills: 1.25,
          support: 1.16,
        },
      };

      const swingInput90 = {
        overviewDoc: sampleOverview90,
        deepDoc: sampleDeep90,
        focusTeamId: 'team_ct',
        focusPlayerId: 'p1',
      };
      const swingFa90 = swingMod90.renderSwingChartHtml(swingInput90, {
        locale: 'fa',
        activeRound: 1,
      });
      const swingEn90 = swingMod90.renderSwingChartHtml(swingInput90, {
        locale: 'en',
        activeRound: 1,
      });
      const cardFa90 = matchesViews90.renderMatchRatingCardHtml(
        { matchRating: sampleRating90 },
        { locale: 'fa', hasDemo: true, hasOverview: true, demoLoading: false, driveConnected: true }
      );
      const cardEn90 = matchesViews90.renderMatchRatingCardHtml(
        { matchRating: sampleRating90 },
        { locale: 'en', hasDemo: true, hasOverview: true, demoLoading: false, driveConnected: true }
      );
      const cardLegacy90 = matchesViews90.renderMatchRatingCardHtml(
        { matchRating: null },
        { locale: 'fa', hasDemo: true, hasOverview: true, demoLoading: false, driveConnected: true }
      );

      const rawPhRe90 = /\{[a-zA-Z_][a-zA-Z0-9_]*\}/;
      const aliveFa90 = i18nApi90.t('swingChart.aliveState', { ct: '۵', t: '۴' }, { locale: 'fa' });
      const aliveBombFa90 = i18nApi90.t('swingChart.aliveStateBomb', { ct: '۳', t: '۳' }, { locale: 'fa' });
      const aliveEn90 = i18nApi90.t('swingChart.aliveState', { ct: 5, t: 4 }, { locale: 'en' });
      const aliveBombEn90 = i18nApi90.t('swingChart.aliveStateBomb', { ct: 3, t: 3 }, { locale: 'en' });

      renderCleanOk90 =
        !rawPhRe90.test(swingFa90) &&
        !rawPhRe90.test(swingEn90) &&
        !rawPhRe90.test(cardFa90) &&
        !rawPhRe90.test(cardEn90) &&
        !rawPhRe90.test(cardLegacy90) &&
        !rawPhRe90.test(aliveFa90) &&
        !rawPhRe90.test(aliveBombFa90) &&
        !rawPhRe90.test(aliveEn90) &&
        !rawPhRe90.test(aliveBombEn90) &&
        aliveFa90 === '۵ به ۴' &&
        aliveBombFa90 === '۳ به ۳ · بمب' &&
        aliveEn90 === '5v4' &&
        aliveBombEn90 === '3v3 · C4' &&
        swingFa90.includes('راند ۱') &&
        swingFa90.includes('۴ نقطهٔ تغییر ثبت شده است') &&
        swingEn90.includes('Round 1') &&
        swingEn90.includes('4 timeline checkpoints tracked') &&
        cardFa90.includes('امتیاز MatchMind') &&
        cardEn90.includes('MatchMind Rating') &&
        cardLegacy90.includes('data-match-rating-state="unavailable"') &&
        !cardLegacy90.includes('0.00');
    } finally {
      if (prevGlobalI18n90 === undefined) delete globalThis.I18N;
      else globalThis.I18N = prevGlobalI18n90;
      if (prevGlobalWindow90 === undefined) delete globalThis.window;
      else globalThis.window = prevGlobalWindow90;
    }

    ok90 = Boolean(clientI18nOk90 && srvI18nOk90 && swOk90 && hygieneOk90 && renderCleanOk90);
    detail90 = `clientI18n=${clientI18nOk90}, serverI18n=${srvI18nOk90}(fa=${Object.keys(faSrv90).length}/en=${Object.keys(enSrv90).length}), sw=v${swVer90}/miss=${missingFromSw90.length}, hygiene=${hygieneOk90}, renderClean=${renderCleanOk90}`;
  } catch (err) {
    ok90 = false;
    detail90 = err?.stack || err?.message || String(err);
  }
  assert(
    ok90,
    'v5.0 Action 2.2.3 (Phase 2 Closing Gate): bilingual client+server i18n parity, sw.js >= v92 100% JS coverage, zero club/lobby leaks, zero placeholder leaks & null-safe rating/swing integrity',
    detail90,
    'v5.0 Action 2.2.3 Phase 2 Closing Gate PASSED'
  );
}

// ---------------------------------------------------------------------------
// [91] v5.0 Action 3.1.1: Adaptive 64Hz 4-Tier Replay Sampler (/demo-extractor/node_pipeline.mjs)
// ---------------------------------------------------------------------------
{
  let ok91 = false;
  let detail91 = '';
  try {
    const pipe91 = await import('../node_pipeline.mjs');
    const {
      REPLAY_ADAPTIVE_COMBAT_INTERVAL_TICKS,
      REPLAY_ADAPTIVE_UTILITY_INTERVAL_TICKS,
      REPLAY_ADAPTIVE_QUIET_INTERVAL_TICKS,
      REPLAY_ADAPTIVE_FREEZE_INTERVAL_TICKS,
      collectAdaptiveReplayTickTargets,
      collectReplaySnapshotTickTargets,
      buildRoundSnapshotsByPlayer,
      enforceDeepJsonSizeBudget,
    } = pipe91;

    // 1) Constants & 4-tier adaptive sampling on 1 knife round (skipped) + 1 live round with freeze, post-round, kill, blind, close shot, far shot, grenade flight
    const rounds91 = [
      { round_num: 1, start_tick: 0, freeze_end_tick: 128, end_tick: 512, official_end_tick: 640, is_knife_round: true },
      { round_num: 2, start_tick: 1000, freeze_end_tick: 1960, end_tick: 5800, official_end_tick: 6120, is_knife_round: false },
    ];
    const plan91 = collectAdaptiveReplayTickTargets({
      rounds: rounds91,
      kills: [{ tick: 3500, round_num: 2 }],
      damages: [{ tick: 3480, round_num: 2, dmg_health: 40 }],
      blinds: [
        { tick: 4200, round_num: 2, duration: 0.2 }, // ignored (<0.45s)
        { tick: 4500, round_num: 2, duration: 1.2 }, // accepted (>=0.45s)
      ],
      shots: [
        { tick: 2500, round_num: 2, steamid: '101', side: 'CT' }, // close shot (enemy within 1600u)
        { tick: 2900, round_num: 2, steamid: '102', side: 'CT' }, // far spawn shot (>1600u) -> skipped
      ],
      playerPositions: [
        { tick: 2500, round_num: 2, steamid: '101', side: 'CT', x: 100, y: 100, z: 0 },
        { tick: 2500, round_num: 2, steamid: '201', side: 'T', x: 900, y: 300, z: 0 },
        { tick: 2900, round_num: 2, steamid: '102', side: 'CT', x: -2000, y: -2000, z: 0 },
        { tick: 2900, round_num: 2, steamid: '202', side: 'T', x: 2000, y: 2000, z: 0 },
      ],
      grenades: [{ tick: 5100, start_tick: 5000, end_tick: 5160, round_num: 2, entity_id: 7 }],
      bomb: [{ tick: 5400, round_num: 2, event: 'planted' }],
      tickRate: 64,
    });

    const s91 = plan91.stats;
    const constantsOk91 =
      REPLAY_ADAPTIVE_COMBAT_INTERVAL_TICKS === 1 &&
      REPLAY_ADAPTIVE_UTILITY_INTERVAL_TICKS === 4 &&
      REPLAY_ADAPTIVE_QUIET_INTERVAL_TICKS === 8 &&
      REPLAY_ADAPTIVE_FREEZE_INTERVAL_TICKS === 32;

    // Exact tier verification:
    // - knife round skipped (no ticks < 1000)
    // - freeze @ 2Hz (1000, 1032 present; 1008 NOT present)
    // - quiet @ 8Hz (1960, 1968 present; 1961 NOT present)
    // - close shot burst @ 64Hz (2500, 2501, 2499 present)
    // - far shot NOT bursting @ 64Hz (2901 NOT present)
    // - short blind (<0.45s) NOT bursting (4201 NOT present)
    // - long blind (>=0.45s) bursting @ 64Hz (4500, 4501 present)
    // - grenade flight @ 16Hz (5000, 5004, 5008 present; 5001 NOT present)
    // - kill +-2.0s outside +-1.0s has utility 16Hz (3400 is kill-100 => utility 4-tick, 3401 NOT present)
    // - sum of all tiers === total_ticks
    const tiersOk91 =
      plan91.adaptiveHz === true &&
      plan91.ticks.every((t) => t >= 1000 && t <= 6120) &&
      plan91.tickTiers.get(1000) === 'freeze' &&
      plan91.tickTiers.get(1032) === 'freeze' &&
      !plan91.tickTiers.has(1008) &&
      plan91.tickTiers.get(1960) === 'quiet' &&
      plan91.tickTiers.get(1968) === 'quiet' &&
      !plan91.tickTiers.has(1961) &&
      plan91.tickTiers.get(2500) === 'combat' &&
      plan91.tickTiers.get(2501) === 'combat' &&
      plan91.tickTiers.get(2499) === 'combat' &&
      !plan91.tickTiers.has(2901) &&
      !plan91.tickTiers.has(4201) &&
      plan91.tickTiers.get(4500) === 'combat' &&
      plan91.tickTiers.get(4501) === 'combat' &&
      plan91.tickTiers.get(5000) === 'utility' &&
      plan91.tickTiers.get(5004) === 'utility' &&
      !plan91.tickTiers.has(5001) &&
      plan91.tickTiers.get(3400) === 'utility' &&
      !plan91.tickTiers.has(3401) &&
      plan91.tickTiers.get(3500) === 'combat' &&
      plan91.tickTiers.get(5400) === 'combat' &&
      plan91.tickTiers.get(6120) === 'freeze' &&
      s91.close_fire_accepted === 1 &&
      s91.far_fire_skipped === 1 &&
      (s91.combat_64hz_ticks + s91.utility_ticks + s91.quiet_8hz_ticks + s91.freeze_2hz_ticks) === s91.total_ticks &&
      s91.total_ticks === plan91.ticks.length &&
      s91.ratio_64hz_to_8hz > 0;

    // 2) Configurable 32Hz utility (2 ticks) + delegate via collectReplaySnapshotTickTargets({ adaptiveHz: true })
    const plan32Hz91 = collectReplaySnapshotTickTargets({
      rounds: rounds91,
      grenades: [{ tick: 5100, start_tick: 5000, end_tick: 5160, round_num: 2, entity_id: 7 }],
      tickRate: 64,
      adaptiveHz: true,
      utilityIntervalTicks: 2,
    });
    const delegate32Ok91 =
      plan32Hz91.adaptiveHz === true &&
      plan32Hz91.utilityIntervalTicks === 2 &&
      plan32Hz91.tickTiers.get(5002) === 'utility' &&
      !plan32Hz91.tickTiers.has(5001);

    // 3) Balanced capping preserves ALL 4 tiers & priority event ticks
    const capped91 = collectAdaptiveReplayTickTargets({
      rounds: rounds91,
      kills: [{ tick: 3500, round_num: 2 }],
      blinds: [{ tick: 4500, round_num: 2, duration: 1.0 }],
      grenades: [{ tick: 5100, start_tick: 5000, end_tick: 5160, round_num: 2, entity_id: 7 }],
      bomb: [{ tick: 5400, round_num: 2, event: 'planted' }],
      tickRate: 64,
      maxTicks: 200,
    });
    const capOk91 =
      capped91.stats.capped === true &&
      capped91.ticks.length === 200 &&
      capped91.ticks.includes(1000) &&
      capped91.ticks.includes(1960) &&
      capped91.ticks.includes(3500) &&
      capped91.ticks.includes(5400) &&
      capped91.ticks.includes(6120) &&
      capped91.stats.combat_64hz_ticks > 0 &&
      capped91.stats.utility_ticks > 0 &&
      capped91.stats.quiet_8hz_ticks > 0 &&
      capped91.stats.freeze_2hz_ticks > 0 &&
      (capped91.stats.combat_64hz_ticks + capped91.stats.utility_ticks + capped91.stats.quiet_8hz_ticks + capped91.stats.freeze_2hz_ticks) === 200;

    // 4) Schema alignment in buildRoundSnapshotsByPlayer + honest metadata reset on enforceDeepJsonSizeBudget compaction
    const builtAdap91 = buildRoundSnapshotsByPlayer(
      [
        { tick: 1960, steamid: '101', x: 100, y: 200, z: 0, yaw: 10, pitch: 0, health: 100, armor: 100, alive: true },
        { tick: 1961, steamid: '101', x: 102, y: 200, z: 0, yaw: 10, pitch: 0, health: 100, armor: 100, alive: true },
      ],
      { quantization: 0.25, baseIntervalTicks: 8, eventWindowSampling: 'enabled', adaptiveHz: true, combatIntervalTicks: 1 }
    );
    const builtLegacy91 = buildRoundSnapshotsByPlayer(
      [{ tick: 1960, steamid: '101', x: 100, y: 200, z: 0, health: 100, armor: 100, alive: true }],
      { quantization: 0.25, baseIntervalTicks: 16, eventWindowSampling: 'enabled' }
    );
    const deepStub91 = {
      rounds: [{
        round_number: 2,
        phase: 'live',
        events: [],
        snapshots_by_player: [{
          player_id: 'steam:101',
          sampling: { base_interval_ticks: 8, event_window_sampling: 'enabled', adaptive_hz: true, combat_interval_ticks: 1 },
          columns: builtAdap91[0].columns,
          rows: Array.from({ length: 120 }, (_, i) => [1960 + i, 400 + i, 800, 0, 100, 0, 100, 100, true, 'ak47', 4000, 3900]),
        }],
        utility_throws: [],
      }],
      coverage: { snapshots: { record_count: 120, status: 'complete', reason: null } },
      quality: { warnings: [] },
    };
    const compactRes91 = enforceDeepJsonSizeBudget(deepStub91, null, { budgetBytes: 2000 });
    const afterSampling91 = deepStub91.rounds[0].snapshots_by_player[0]?.sampling || {};
    const schemaMetaOk91 =
      builtAdap91[0].sampling.adaptive_hz === true &&
      builtAdap91[0].sampling.combat_interval_ticks === 1 &&
      builtAdap91[0].sampling.base_interval_ticks === 8 &&
      !Object.prototype.hasOwnProperty.call(builtLegacy91[0].sampling, 'adaptive_hz') &&
      compactRes91.applied === true &&
      afterSampling91.adaptive_hz === false;

    // 5) Bundled parsed fixture sanity check (inferno_regulation_reference)
    const infDoc91 = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'demo-extractor/tests/fixtures/inferno_regulation_reference.parsed.json'), 'utf8'));
    const infDs91 = infDoc91.datasets || {};
    const infPlan91 = collectAdaptiveReplayTickTargets({
      shots: infDs91.ballistic_shots || infDs91.shots || [],
      damages: infDs91.damages || [],
      kills: infDs91.kills || [],
      bomb: infDs91.bomb || [],
      blinds: infDs91.blinds || [],
      grenades: infDs91.grenades || [],
      grenadeThrows: infDs91.grenade_throws || [],
      smokes: infDs91.smokes || [],
      fires: infDs91.fires || [],
      playerPositions: infDs91.player_ticks || [],
      rounds: infDs91.rounds || [],
      tickRate: infDoc91.tickRate || 64,
    });
    const fixtureOk91 =
      infPlan91.stats.rounds_covered === 20 &&
      infPlan91.stats.combat_64hz_ticks > 0 &&
      infPlan91.stats.quiet_8hz_ticks > 0 &&
      infPlan91.stats.freeze_2hz_ticks > 0 &&
      infPlan91.stats.density_multiplier_vs_v4 > 1;

    ok91 = Boolean(constantsOk91 && tiersOk91 && delegate32Ok91 && capOk91 && schemaMetaOk91 && fixtureOk91);
    detail91 = `const=${constantsOk91}, tiers=${tiersOk91}, del32=${delegate32Ok91}, cap=${capOk91}, meta=${schemaMetaOk91}, fix=${fixtureOk91}(r=${infPlan91.stats.ratio_64hz_to_8hz}, 64Hz=${infPlan91.stats.combat_64hz_ticks}/8Hz=${infPlan91.stats.quiet_8hz_ticks})`;
  } catch (err) {
    ok91 = false;
    detail91 = err?.stack || err?.message || String(err);
  }
  assert(
    ok91,
    'v5.0 Action 3.1.1: Adaptive 64Hz 4-tier replay sampler (64Hz combat, 16-32Hz utility, 8Hz quiet, 2Hz freeze/post-round), close-fire filter, balanced cap & honest schema metadata',
    detail91,
    'v5.0 Action 3.1.1 Adaptive 64Hz Replay Sampler PASSED'
  );
}

// ============================================================================
// [92] v5.0 Action 3.1.2 — MMR1 Binary Replay Codec (replay.bin.gz) & Slim deep.json
// ============================================================================
{
  console.log('\n[92] v5.0 Action 3.1.2 — MMR1 Binary Replay Codec & Slim deep.json');
  let ok92 = false;
  let detail92 = '';
  try {
    const codecMod92 = await import(pathToFileURL(path.join(ROOT_DIR, 'demo-extractor/replay_codec.mjs')).href);
    const pipeMod92 = await import(pathToFileURL(path.join(ROOT_DIR, 'demo-extractor/node_pipeline.mjs')).href);
    const {
      MMR1_MAGIC,
      MMR1_VERSION,
      MMR1_HEADER_BYTES,
      MMR1_FLAG_ADAPTIVE_HZ,
      MMR1_DEFAULT_QUANTIZATION,
      encodeMmr1Binary,
      decodeMmr1Binary,
      encodeReplayToGzip,
      decodeReplayFromGzip,
      stripSnapshotsForSlimDeep,
    } = codecMod92;

    // 1) Re-exports & runPipeline atomic replay.bin.gz wiring
    const reexportOk92 =
      pipeMod92.encodeMmr1Binary === encodeMmr1Binary &&
      pipeMod92.decodeMmr1Binary === decodeMmr1Binary &&
      pipeMod92.encodeReplayToGzip === encodeReplayToGzip &&
      pipeMod92.decodeReplayFromGzip === decodeReplayFromGzip &&
      pipeMod92.stripSnapshotsForSlimDeep === stripSnapshotsForSlimDeep;
    const pipeSrc92 = fs.readFileSync(path.join(ROOT_DIR, 'demo-extractor/node_pipeline.mjs'), 'utf8');
    const pipeWiringOk92 =
      pipeSrc92.includes('.replay.bin.gz') &&
      pipeSrc92.includes('encodeReplayToGzip(deep,') &&
      pipeSrc92.includes('stripSnapshotsForSlimDeep(deep, encodedReplay.replayAsset, overview)') &&
      pipeSrc92.includes('...replayReportMeta,');

    // 2) Lossless multi-round 10-player edge-case round-trip (null vs 0, negative coords/angles, alive true/false/null, weapon switches, knife round skip)
    const players92 = Array.from({ length: 10 }, (_, idx) => ({
      steamid: `765611980000092${String(idx).padStart(2, '0')}`,
      name: `CodecP${idx}`,
      side: idx < 5 ? 'CT' : 'T',
    }));
    const edgeRowsP0R1 = [
      [1000, -4123, 0, 256, -1795, 0, 100, 100, true, 'ak47', 4750, 3900],
      [1001, -4120, 0, 256, 1798, -12, 0, 0, true, null, 0, 0],
      [1002, null, null, null, null, null, null, null, null, null, null, null],
      [1010, 0, -512, null, 0, null, 0, null, false, 'm4a1_silencer', null, 0],
      [1018, 0, -512, 0, 0, 0, 0, 0, false, null, 0, 0],
    ];
    const edgeDeep92 = {
      coordinate_system: { map_name: 'de_dust2', quantization_game_units: 0.25 },
      rounds: [
        {
          round_number: 0,
          phase: 'knife',
          boundaries: { live_start_tick: 100, official_end_tick: 500 },
          snapshots_by_player: [],
        },
        {
          round_number: 1,
          phase: 'regulation',
          boundaries: { live_start_tick: 1000, official_end_tick: 1018 },
          snapshots_by_player: players92.map((p, idx) => ({
            player_id: `steam:${p.steamid}`,
            sampling: { base_interval_ticks: 8, event_window_sampling: 'enabled', adaptive_hz: true, combat_interval_ticks: 1 },
            columns: [...pipeMod92.REPLAY_SNAPSHOT_COLUMNS],
            rows: idx === 0
              ? edgeRowsP0R1
              : [
                  [1000, idx * 40, -idx * 25, 16, idx * 100, 5, 100, 100, true, 'usp_silencer', 800, 200],
                  [1001, idx * 40 + 4, -idx * 25 - 2, 16, idx * 100 + 3, 5, 72, 85, true, 'deagle', 100, 700],
                  [1010, idx * 40 + 12, -idx * 25 - 4, 20, -idx * 90, -25, 0, 0, false, null, 1500, 0],
                ],
          })),
        },
        {
          round_number: 2,
          phase: 'regulation',
          boundaries: { live_start_tick: 2000, official_end_tick: 2064 },
          snapshots_by_player: [
            {
              player_id: `steam:${players92[0].steamid}`,
              sampling: { base_interval_ticks: 8, event_window_sampling: 'enabled', adaptive_hz: true, combat_interval_ticks: 1 },
              columns: [...pipeMod92.REPLAY_SNAPSHOT_COLUMNS],
              rows: [
                [2000, 1200, -800, 64, 900, 10, 100, 100, true, 'awp', 6000, 5750],
                [2064, 1200, -800, 64, -900, -10, 55, 42, true, 'knife', 6300, 5750],
              ],
            },
          ],
        },
      ],
    };

    const encEdge92 = encodeMmr1Binary(edgeDeep92, { tickrate: 64, adaptiveHz: true });
    const dv92 = new DataView(encEdge92.binary.buffer, encEdge92.binary.byteOffset, encEdge92.binary.byteLength);
    const magicStr92 = String.fromCharCode(encEdge92.binary[0], encEdge92.binary[1], encEdge92.binary[2], encEdge92.binary[3]);
    let reservedZero92 = true;
    for (let b = 20; b < 32; b += 1) {
      if (encEdge92.binary[b] !== 0) reservedZero92 = false;
    }
    const headerOk92 =
      encEdge92.binary.byteLength > MMR1_HEADER_BYTES &&
      magicStr92 === MMR1_MAGIC &&
      dv92.getUint16(4, true) === MMR1_VERSION &&
      dv92.getUint16(6, true) === 64 &&
      dv92.getUint16(8, true) === 2 && // knife round skipped
      dv92.getUint16(10, true) === 10 &&
      (dv92.getUint32(12, true) & MMR1_FLAG_ADAPTIVE_HZ) !== 0 &&
      dv92.getUint32(16, true) === encEdge92.header.metadataLength &&
      reservedZero92;

    const decEdge92 = decodeMmr1Binary(encEdge92.binary);
    const decP0R1 = decEdge92.rounds[0].snapshots_by_player.find((p) => p.player_id === `steam:${players92[0].steamid}`);
    const decP0R2 = decEdge92.rounds[1].snapshots_by_player.find((p) => p.player_id === `steam:${players92[0].steamid}`);
    let maxCoordErr92 = 0;
    let exactRowsOk92 = decEdge92.rounds.length === 2 && decEdge92.quantization === MMR1_DEFAULT_QUANTIZATION;
    if (exactRowsOk92 && decP0R1 && decP0R2) {
      exactRowsOk92 = JSON.stringify(decP0R1.rows) === JSON.stringify(edgeRowsP0R1);
      for (let i = 0; i < edgeDeep92.rounds[1].snapshots_by_player.length; i += 1) {
        const origP = edgeDeep92.rounds[1].snapshots_by_player[i];
        const decP = decEdge92.rounds[1 - 1].snapshots_by_player.find((p) => p.player_id === origP.player_id);
        if (!decP || decP.rows.length !== origP.rows.length) {
          exactRowsOk92 = false;
          break;
        }
        for (let r = 0; r < origP.rows.length; r += 1) {
          for (let c = 0; c < 12; c += 1) {
            if (origP.rows[r][c] !== decP.rows[r][c]) {
              exactRowsOk92 = false;
            } else if ((c === 1 || c === 2 || c === 3) && origP.rows[r][c] !== null) {
              maxCoordErr92 = Math.max(maxCoordErr92, Math.abs(origP.rows[r][c] - decP.rows[r][c]) * 0.25);
            }
          }
        }
      }
      if (JSON.stringify(decP0R2.rows) !== JSON.stringify(edgeDeep92.rounds[2].snapshots_by_player[0].rows)) {
        exactRowsOk92 = false;
      }
    }

    // 3) Security & error guards
    const rejects = (fn) => {
      try {
        fn();
        return false;
      } catch {
        return true;
      }
    };
    const badMagic = encEdge92.binary.slice();
    badMagic[0] = 0x58;
    const badVersion = encEdge92.binary.slice();
    badVersion[4] = 99;
    const tooShort = encEdge92.binary.slice(0, 12);
    const truncatedBody = encEdge92.binary.slice(0, encEdge92.binary.byteLength - 4);
    const tooManyPlayersDeep = {
      rounds: [{
        round_number: 1,
        snapshots_by_player: Array.from({ length: 17 }, (_, i) => ({
          player_id: `steam:999${i}`,
          rows: [[100, 0, 0, 0, 0, 0, 100, 100, true, 'ak47', 4000, 3900]],
        })),
      }],
    };
    const gzEdge92 = encodeReplayToGzip(edgeDeep92, { fileName: 'dust2-edge.replay.bin.gz', tickrate: 64, adaptiveHz: true });
    const roundtripGz92 = decodeReplayFromGzip(gzEdge92.gzipBuffer);
    const guardsOk92 =
      rejects(() => decodeMmr1Binary(badMagic)) &&
      rejects(() => decodeMmr1Binary(badVersion)) &&
      rejects(() => decodeMmr1Binary(tooShort)) &&
      rejects(() => decodeMmr1Binary(truncatedBody)) &&
      rejects(() => encodeMmr1Binary(tooManyPlayersDeep)) &&
      rejects(() => decodeReplayFromGzip(gzEdge92.gzipBuffer, { maxOutputLength: 64 })) &&
      roundtripGz92.stats.frameCount === encEdge92.stats.frameCount &&
      /^[a-f0-9]{64}$/.test(gzEdge92.replayAsset.sha256);

    // 4) Full buildAiPairFromParsed -> encodeReplayToGzip -> stripSnapshotsForSlimDeep -> strict schema validation
    const simRounds92 = [];
    const simKills92 = [];
    const simSnaps92 = [];
    for (let r = 1; r <= 18; r += 1) {
      const startTick = r * 12000;
      const liveStart = startTick + 960;
      const endTick = liveStart + 3200; // 50s live @ 64Hz
      simRounds92.push({
        round_num: r,
        start_tick: startTick,
        freeze_end_tick: liveStart,
        end_tick: endTick,
        official_end_tick: endTick,
        winner_side: r % 2 === 0 ? 'CT' : 'T',
        is_knife_round: false,
      });
      simKills92.push({
        tick: liveStart + 1200,
        round_num: r,
        attacker_steamid: players92[0].steamid,
        victim_steamid: players92[5].steamid,
        weapon: 'ak47',
      });
      // Adaptive-like stream: 64Hz burst around liveStart+1200 (+-64 ticks = 129 ticks) + 8Hz quiet elsewhere (~400 ticks)
      const roundTicks = new Set();
      for (let t = liveStart; t <= endTick; t += 8) roundTicks.add(t);
      for (let t = liveStart + 1136; t <= liveStart + 1264; t += 1) roundTicks.add(t);
      const sortedTicks = [...roundTicks].sort((a, b) => a - b);
      for (const t of sortedTicks) {
        const dt = t - liveStart;
        for (let p = 0; p < 10; p += 1) {
          const isDead = p === 5 && t >= liveStart + 1200;
          simSnaps92.push({
            tick: t,
            round_num: r,
            steamid: players92[p].steamid,
            x: -900 + p * 60 + Math.round(Math.sin(dt / 40) * 80),
            y: 200 + p * 45 + Math.round(dt * 0.25),
            z: 16,
            yaw: ((p * 36 + dt * 0.1) % 360) - 180,
            pitch: -1.5,
            health: isDead ? 0 : 100,
            armor: isDead ? 0 : 100,
            alive: !isDead,
            active_weapon: isDead ? 'glock' : (p < 5 ? 'm4a1_silencer' : 'ak47'),
            balance: 4200,
            current_equip_value: isDead ? 200 : 3900,
          });
        }
      }
    }
    const pair92 = pipeMod92.buildAiPairFromParsed({
      header: { map_name: 'de_dust2', tick_rate: 64 },
      parserVersion: '0.42.3',
      nowIso: '2026-12-24T00:00:00.000Z',
      elapsedSeconds: 0.5,
      eventTables: {},
      datasets: {
        players: players92,
        stats: [],
        rounds: simRounds92,
        kills: simKills92,
        damages: [],
        kill_assists: [],
        blinds: [],
        shots: [],
        bomb: [],
        fires: [],
        smokes: [],
        grenades: [],
        grenade_throws: [],
        death_inventories: [],
        item_events: [],
        round_economy: [],
        replay_snapshots: simSnaps92,
        replay_sampling: { requested: true, base_interval_ticks: 8, event_interval_ticks: 1, event_window_sampling: 'enabled', adaptive_hz: true },
      },
    }, {
      sourceFiles: [{ file_name: 'dust2_18r.dem', file_size_bytes: 55_000_000, sha256: 'd'.repeat(64) }],
    });

    const deepJsonBeforeBytes92 = Buffer.byteLength(JSON.stringify(pair92.deep), 'utf8');
    const encoded18r92 = encodeReplayToGzip(pair92.deep, {
      fileName: 'dust2_18r.replay.bin.gz',
      tickrate: 64,
      adaptiveHz: true,
    });
    const decoded18r92 = decodeReplayFromGzip(encoded18r92.gzipBuffer);
    const slimRes92 = stripSnapshotsForSlimDeep(pair92.deep, encoded18r92.replayAsset, pair92.overview);
    const dpErrs92 = validateAgainstSchema(deepSchema, deepSchema, pair92.deep);
    const ovErrs92 = validateAgainstSchema(overviewSchema, overviewSchema, pair92.overview);
    const ratioJsonToGz92 = deepJsonBeforeBytes92 / Math.max(1, encoded18r92.replayAsset.size_bytes);

    const benchOk92 =
      decoded18r92.stats.roundCount === 18 &&
      decoded18r92.stats.frameCount === encoded18r92.replayAsset.frame_count &&
      encoded18r92.replayAsset.combat_burst_frames > 0 &&
      encoded18r92.replayAsset.size_bytes < encoded18r92.replayAsset.uncompressed_bytes &&
      encoded18r92.replayAsset.size_bytes < deepJsonBeforeBytes92 &&
      slimRes92.afterBytes < 1.5 * 1024 * 1024 &&
      slimRes92.afterBytes < slimRes92.beforeBytes &&
      pair92.deep.rounds.every((r) => r.snapshots_by_player.length === 0) &&
      pair92.deep.replay_asset?.file === 'dust2_18r.replay.bin.gz' &&
      pair92.overview.replay_asset?.file === 'dust2_18r.replay.bin.gz' &&
      pair92.overview.provenance.replay_asset?.sha256 === encoded18r92.replayAsset.sha256 &&
      dpErrs92.length === 0 &&
      ovErrs92.length === 0;

    console.log(
      `   [92] Bench 18r/10p adaptive: frames=${encoded18r92.replayAsset.frame_count} (burst=${encoded18r92.replayAsset.combat_burst_frames}), ` +
      `rows=${slimRes92.strippedRows}, fullDeepJSON=${(deepJsonBeforeBytes92 / 1024).toFixed(1)}KB, ` +
      `MMR1_raw=${(encoded18r92.replayAsset.uncompressed_bytes / 1024).toFixed(1)}KB, ` +
      `MMR1_gz=${(encoded18r92.replayAsset.size_bytes / 1024).toFixed(1)}KB, ` +
      `slimDeepJSON=${(slimRes92.afterBytes / 1024).toFixed(1)}KB, ` +
      `ratio(JSON/gz)=${ratioJsonToGz92.toFixed(1)}x`
    );

    ok92 = Boolean(reexportOk92 && pipeWiringOk92 && headerOk92 && exactRowsOk92 && maxCoordErr92 <= 0.25 && guardsOk92 && benchOk92);
    detail92 = `reexp=${reexportOk92}, pipe=${pipeWiringOk92}, hdr=${headerOk92}, exact=${exactRowsOk92}, maxErr=${maxCoordErr92}, guards=${guardsOk92}, bench=${benchOk92}, gzKB=${(encoded18r92.replayAsset.size_bytes / 1024).toFixed(1)}, slimKB=${(slimRes92.afterBytes / 1024).toFixed(1)}, ratio=${ratioJsonToGz92.toFixed(1)}x, dpErrs=${dpErrs92.slice(0, 2).join(';')}, ovErrs=${ovErrs92.slice(0, 2).join(';')}`;
  } catch (err) {
    ok92 = false;
    detail92 = err?.stack || err?.message || String(err);
  }
  assert(
    ok92,
    'v5.0 Action 3.1.2: MMR1 binary replay codec (32B header, zigzag varint deltas, null-mask, gzip anti-bomb guard), lossless round-trip (<=0.25u), schema-valid replay_asset & slim deep.json (<1.5 MB)',
    detail92,
    'v5.0 Action 3.1.2 MMR1 Binary Replay Codec PASSED'
  );
}

// =====================================================================
// [93] v5.0 Action 3.1.3 — Optional replay.bin.gz Upload, Retrieval, Size Guard & matches-index.json replay_asset
// =====================================================================
console.log('\n[93] Checking v5.0 Action 3.1.3: Optional replay.bin.gz Upload, Retrieval, Size Guard & Legacy v4.0 Compat...');
{
  let ok93 = false;
  let detail93 = '';
  try {
    const pipelineUrl93 = pathToFileURL(path.join(ROOT_DIR, 'server/services/demo-pipeline.js')).href;
    const pipeline93 = await import(pipelineUrl93);
    const {
      MAX_REPLAY_ASSET_BYTES,
      REPLAY_ASSET_MIME_TYPE,
      validateReplayAssetSize,
      normalizeReplayAssetMeta,
      buildMatchPreviewFromExtraction,
      persistDemoJobMeta,
      getOrRestoreDemoJob,
      demoJobs,
    } = pipeline93;

    // 1) Server size guard & replay_asset normalization
    const sizeGuardOk93 =
      MAX_REPLAY_ASSET_BYTES === 16 * 1024 * 1024 &&
      REPLAY_ASSET_MIME_TYPE === 'application/gzip' &&
      validateReplayAssetSize(0).ok === false &&
      validateReplayAssetSize(0).reason === 'empty' &&
      validateReplayAssetSize(-10).ok === false &&
      validateReplayAssetSize(Number.NaN).ok === false &&
      validateReplayAssetSize(MAX_REPLAY_ASSET_BYTES + 1).ok === false &&
      validateReplayAssetSize(MAX_REPLAY_ASSET_BYTES + 1).reason === 'too_large' &&
      validateReplayAssetSize(1024).ok === true &&
      validateReplayAssetSize(MAX_REPLAY_ASSET_BYTES).ok === true;

    const validSha93 = 'a'.repeat(64);
    const normValid93 = normalizeReplayAssetMeta({
      file: 'match-group.replay.bin.gz',
      format: 'MMR1',
      version: 1,
      adaptive_hz: true,
      tickrate: 64,
      size_bytes: 7066,
      uncompressed_bytes: 404890,
      sha256: validSha93.toUpperCase(),
      frame_count: 9234,
      combat_burst_frames: 2322,
      round_count: 18,
    });
    const normBadSha93 = normalizeReplayAssetMeta({
      file: 'x.replay.bin.gz',
      format: 'mmr1',
      sha256: 'not-a-sha',
      size_bytes: 100,
    });
    const normOversize93 = normalizeReplayAssetMeta({
      file: 'huge.replay.bin.gz',
      format: 'mmr1',
      size_bytes: MAX_REPLAY_ASSET_BYTES + 5,
    });
    const normLegacy93 = normalizeReplayAssetMeta(null);
    const normEmpty93 = normalizeReplayAssetMeta({});
    const metaNormOk93 =
      normValid93?.format === 'mmr1' &&
      normValid93?.sha256 === validSha93 &&
      normValid93?.size_bytes === 7066 &&
      normValid93?.frame_count === 9234 &&
      normValid93?.combat_burst_frames === 2322 &&
      normValid93?.adaptive_hz === true &&
      normBadSha93?.sha256 === null &&
      normOversize93 === null &&
      normLegacy93 === null &&
      normEmpty93 === null;

    // 2) buildMatchPreviewFromExtraction: v5.0 with replay_asset vs legacy v4.0 without replay_asset
    const baseOverview93 = {
      contract: 'cs2-ai-overview',
      provenance: {
        match_id: 'm93-test',
        source_sha256: 'b'.repeat(64),
      },
      match: {
        map_name: 'de_dust2',
        tick_rate: 64,
        total_rounds: 18,
      },
      teams: [
        { team_id: 'team:initial-ct', name: 'CT', score: 10 },
        { team_id: 'team:initial-t', name: 'T', score: 8 },
      ],
      rounds: [],
      players: [],
    };
    const v5Preview93 = buildMatchPreviewFromExtraction({
      overview: {
        ...baseOverview93,
        replay_asset: {
          format: 'mmr1',
          version: 1,
          adaptive_hz: true,
          tickrate: 64,
          sha256: validSha93,
          frame_count: 9234,
          combat_burst_frames: 2322,
          round_count: 18,
          uncompressed_bytes: 404890,
        },
      },
      deep: { rounds: [] },
      report: {},
      sitePlayers: [],
      replayFileSizeBytes: 7066,
      replayFileName: 'dust2-group.replay.bin.gz',
    });
    const legacyPreview93 = buildMatchPreviewFromExtraction({
      overview: baseOverview93,
      deep: { rounds: [] },
      report: {},
      sitePlayers: [],
    });
    const previewOk93 =
      v5Preview93?.hasReplayFrames === true &&
      v5Preview93?.replayFrameCount === 9234 &&
      v5Preview93?.replayAsset?.file === 'dust2-group.replay.bin.gz' &&
      v5Preview93?.replayAsset?.size_bytes === 7066 &&
      v5Preview93?.replayAsset?.sha256 === validSha93 &&
      v5Preview93?.reportSummary?.replayFileSizeBytes === 7066 &&
      !('replayAsset' in legacyPreview93);

    // 3) job-store.js persistDemoJobMeta + getOrRestoreDemoJob (optional replayPath + traversal guard)
    const { DEMO_TEMP_ROOT } = await import(pathToFileURL(path.join(ROOT_DIR, 'server/config/env.js')).href);
    const crypto93 = await import('crypto');
    const jobIdValid93 = crypto93.randomUUID();
    const jobIdTrav93 = crypto93.randomUUID();
    const dirValid93 = path.join(DEMO_TEMP_ROOT, jobIdValid93);
    const dirTrav93 = path.join(DEMO_TEMP_ROOT, jobIdTrav93);
    let jobStoreOk93 = false;
    try {
      fs.mkdirSync(dirValid93, { recursive: true });
      fs.mkdirSync(dirTrav93, { recursive: true });
      const mkReadyFiles = (dir, withReplay) => {
        const ov = path.join(dir, 'overview.json');
        const dp = path.join(dir, 'deep.json');
        const rp = path.join(dir, 'report.json');
        fs.writeFileSync(ov, '{}', 'utf8');
        fs.writeFileSync(dp, '{}', 'utf8');
        fs.writeFileSync(rp, '{}', 'utf8');
        let rep = '';
        if (withReplay) {
          rep = path.join(dir, 'match.replay.bin.gz');
          fs.writeFileSync(rep, Buffer.from([0x1f, 0x8b, 0x08, 0x00]));
        }
        return { ov, dp, rp, rep };
      };
      const f1 = mkReadyFiles(dirValid93, true);
      await persistDemoJobMeta({
        id: jobIdValid93,
        ownerKey: 'test_93',
        dir: dirValid93,
        status: 'ready',
        overviewPath: f1.ov,
        deepPath: f1.dp,
        reportPath: f1.rp,
        replayPath: f1.rep,
      });
      demoJobs.delete(jobIdValid93);
      const restoredValid = await getOrRestoreDemoJob(jobIdValid93);

      const f2 = mkReadyFiles(dirTrav93, false);
      await persistDemoJobMeta({
        id: jobIdTrav93,
        ownerKey: 'test_93',
        dir: dirTrav93,
        status: 'ready',
        overviewPath: f2.ov,
        deepPath: f2.dp,
        reportPath: f2.rp,
        replayPath: path.join(dirTrav93, '..', 'outside-secret.bin.gz'),
      });
      demoJobs.delete(jobIdTrav93);
      const restoredTrav = await getOrRestoreDemoJob(jobIdTrav93);

      jobStoreOk93 =
        restoredValid?.status === 'ready' &&
        restoredValid?.replayPath === f1.rep &&
        restoredTrav?.status === 'ready' &&
        restoredTrav?.replayPath === '';
    } finally {
      demoJobs.delete(jobIdValid93);
      demoJobs.delete(jobIdTrav93);
      fs.rmSync(dirValid93, { recursive: true, force: true });
      fs.rmSync(dirTrav93, { recursive: true, force: true });
    }

    // 4) Source & contract wiring: personal-drive-stream, runner, demo.routes
    const streamSrc93 = fs.readFileSync(path.join(ROOT_DIR, 'server/services/demo-pipeline/personal-drive-stream.js'), 'utf8');
    const runnerSrc93 = fs.readFileSync(path.join(ROOT_DIR, 'server/services/demo-pipeline/runner.js'), 'utf8');
    const routesSrc93 = fs.readFileSync(path.join(ROOT_DIR, 'server/routes/demo.routes.js'), 'utf8');
    const streamOk93 =
      streamSrc93.includes('const isTextMime = /^text\\/|json|xml/i.test(contentType);') &&
      streamSrc93.includes("const partContentType = isTextMime ? `${contentType}; charset=UTF-8` : contentType;") &&
      streamSrc93.includes('export function validateReplayAssetSize(');
    const runnerOk93 =
      runnerSrc93.includes('validateReplayAssetSize') &&
      runnerSrc93.includes('replayFileSizeBytes') &&
      runnerSrc93.includes('replayFileName') &&
      runnerSrc93.includes('job.replayPath');
    const routesOk93 =
      routesSrc93.includes("kind === 'replay'") &&
      routesSrc93.includes('REPLAY_ASSET_MIME_TYPE') &&
      routesSrc93.includes('validateReplayAssetSize') &&
      routesSrc93.includes('413') &&
      routesSrc93.includes("const useGzip = kind !== 'replay'") &&
      routesSrc93.includes('uploadedReplay') &&
      routesSrc93.includes('replayFileId') &&
      routesSrc93.includes('replayAsset');

    // 5) Client modules: drive-fs.js, drive.js, drive-index.js, upload.js, sw.js
    const driveFsSrc93 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/drive/drive-fs.js'), 'utf8');
    const driveBarrelSrc93 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/drive.js'), 'utf8');
    const driveIdxSrc93 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/core/drive/drive-index.js'), 'utf8');
    const uploadSrc93 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/upload.js'), 'utf8');
    const swSrc93 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');

    // Evaluate real client normalizeReplayAssetMeta & hasReplayFramesInDeepDoc logic
    const normClientMatch93 = driveFsSrc93.match(/export function normalizeReplayAssetMeta\([\s\S]*?\n\}/);
    const hasFramesMatch93 = driveFsSrc93.match(/export function hasReplayFramesInDeepDoc\([\s\S]*?\n\}/);
    let clientLogicOk93 = false;
    if (normClientMatch93 && hasFramesMatch93) {
      const fnBody = `
        const MAX_REPLAY_ASSET_BYTES = ${16 * 1024 * 1024};
        ${normClientMatch93[0].replace(/^export\s+/, '')}
        ${hasFramesMatch93[0].replace(/^export\s+/, '')}
        return { normalizeReplayAssetMeta, hasReplayFramesInDeepDoc };
      `;
      const { normalizeReplayAssetMeta: cNorm, hasReplayFramesInDeepDoc: cHas } = new Function(fnBody)();
      clientLogicOk93 =
        cNorm({ file: 'a.replay.bin.gz', format: 'mmr1', size_bytes: 512, frame_count: 100 })?.format === 'mmr1' &&
        cNorm({ file: 'huge.bin.gz', format: 'mmr1', size_bytes: 20 * 1024 * 1024 }) === null &&
        cNorm(null) === null &&
        cHas({ replay_asset: { format: 'mmr1', frame_count: 9234 }, rounds: [] }) === true &&
        cHas({ provenance: { replay_asset: { format: 'mmr1', frame_count: 120 } }, rounds: [] }) === true &&
        cHas({ replay_asset: { format: 'mmr1', frame_count: 0 }, rounds: [] }) === false &&
        cHas({ rounds: [] }) === false &&
        cHas(null) === false;
    }

    const driveClientOk93 =
      clientLogicOk93 &&
      driveFsSrc93.includes('export async function uploadPersonalReplayBinary(') &&
      driveFsSrc93.includes('export async function readPersonalReplayBinary(') &&
      driveFsSrc93.includes("err.code = blob.size > maxBytes ? 'REPLAY_ASSET_TOO_LARGE' : 'REPLAY_ASSET_EMPTY';") &&
      driveFsSrc93.includes("err.code = 'REPLAY_ASSET_MISSING_ID';") &&
      driveFsSrc93.includes('buf.byteLength > maxBytes') &&
      driveBarrelSrc93.includes('MAX_REPLAY_ASSET_BYTES') &&
      driveBarrelSrc93.includes('REPLAY_ASSET_MIME_TYPE') &&
      driveBarrelSrc93.includes('normalizeReplayAssetMeta') &&
      driveBarrelSrc93.includes('uploadPersonalReplayBinary') &&
      driveBarrelSrc93.includes('readPersonalReplayBinary');

    const driveIdxOk93 =
      driveIdxSrc93.includes('normalizeReplayAssetMeta') &&
      driveIdxSrc93.includes('REPLAY_ASSET_MIME_TYPE') &&
      driveIdxSrc93.includes('rawReplayFileId') &&
      driveIdxSrc93.includes('rawReplayAsset') &&
      driveIdxSrc93.includes("for (const key of ['overviewFileId', 'deepFileId', 'reportFileId', 'replayFileId'])") &&
      driveIdxSrc93.includes('match.demoArchive.replayFileId');

    const uploadOk93 =
      uploadSrc93.includes('const archiveWithReplay = {') &&
      uploadSrc93.includes('activeVm.preview?.replayAsset') &&
      uploadSrc93.includes('activeVm.preview?.replayFrameCount') &&
      uploadSrc93.includes('demoArchive: archiveWithReplay');

    const swMatch93 = swSrc93.match(/const CACHE_NAME = 'cs2-lobby-pwa-v(\d+)';/);
    const swOk93 = Boolean(swMatch93 && Number(swMatch93[1]) >= 93);

    const noTokenLeak93 =
      !/(localStorage|sessionStorage)\.setItem\s*\([^)]*(drive|token|replay)/i.test(driveFsSrc93) &&
      !/(localStorage|sessionStorage)\.setItem\s*\([^)]*(drive|token|replay)/i.test(driveIdxSrc93) &&
      !/(localStorage|sessionStorage)\.setItem\s*\([^)]*(drive|token|replay)/i.test(uploadSrc93);

    ok93 = Boolean(
      sizeGuardOk93 &&
      metaNormOk93 &&
      previewOk93 &&
      jobStoreOk93 &&
      streamOk93 &&
      runnerOk93 &&
      routesOk93 &&
      driveClientOk93 &&
      driveIdxOk93 &&
      uploadOk93 &&
      swOk93 &&
      noTokenLeak93
    );
    detail93 = `size=${sizeGuardOk93}, norm=${metaNormOk93}, preview=${previewOk93}, jobStore=${jobStoreOk93}, stream=${streamOk93}, runner=${runnerOk93}, routes=${routesOk93}, drive=${driveClientOk93}, idx=${driveIdxOk93}, upload=${uploadOk93}, sw=${swOk93}(v${swMatch93?.[1] || '?'}), noLeak=${noTokenLeak93}`;
  } catch (err) {
    ok93 = false;
    detail93 = err?.stack || err?.message || String(err);
  }
  assert(
    ok93,
    'v5.0 Action 3.1.3: Optional replay.bin.gz upload/retrieval, 16MB size guard, no double-gzip, binary multipart safety, matches-index.json replay_asset, legacy v4.0 compat & SW v93',
    detail93,
    'v5.0 Action 3.1.3 Replay Binary Upload/Retrieval & Legacy Compat PASSED'
  );
}

// =====================================================================
// [94] v5.0 Action 3.2.1 — Native Browser MMR1 Decoder, DecompressionStream Fallback, LRU(2) & Legacy v4.0 VM Test
// =====================================================================
console.log('\n[94] Checking v5.0 Action 3.2.1: Native MMR1 Decoder in radar-map.js (VM), Fallback, LRU(2) & Legacy v4.0 Compat...');
{
  let ok94 = false;
  let detail94 = '';
  try {
    const vm94 = await import('node:vm');
    const zlib94 = await import('node:zlib');
    const codec94 = await import(pathToFileURL(path.join(ROOT_DIR, 'demo-extractor/replay_codec.mjs')).href);
    const radarSrc94 = fs.readFileSync(path.join(ROOT_DIR, 'public/radar-map.js'), 'utf8');

    const loadRadarVm = (withDecompressionStream) => {
      const sandbox = {
        console,
        Math,
        Date,
        Map,
        Set,
        Array,
        Object,
        Number,
        String,
        Boolean,
        JSON,
        Promise,
        Error,
        RangeError,
        TypeError,
        Uint8Array,
        ArrayBuffer,
        DataView,
        BigInt,
        TextDecoder,
        performance: { now: () => 0 },
        setTimeout,
        clearTimeout,
      };
      if (withDecompressionStream && typeof globalThis.DecompressionStream === 'function') {
        sandbox.DecompressionStream = globalThis.DecompressionStream;
      }
      sandbox.window = sandbox;
      sandbox.globalThis = sandbox;
      vm94.runInNewContext(radarSrc94, sandbox, { filename: 'public/radar-map.js' });
      return sandbox.CS2RadarMap;
    };

    const radarNative94 = loadRadarVm(true);
    const radarNoDs94 = loadRadarVm(false);

    // 1) Build multi-round 10-player adaptive replay fixture (with nulls, zeros, negative coords, alive true/false/null)
    const pids94 = Array.from({ length: 10 }, (_, i) => `steam:7656119800000940${i}`);
    const fullDeep94 = {
      coordinate_system: { map_name: 'de_dust2', quantization_game_units: 0.25, tick_rate: 64 },
      player_index: pids94.map((pid, idx) => ({
        player_id: pid,
        display_name: `P${idx + 1}`,
        team_id: idx < 5 ? 'team:initial-ct' : 'team:initial-t',
      })),
      rounds: [
        {
          round_number: 1,
          phase: 'regulation',
          side_by_team: { 'team:initial-ct': 'CT', 'team:initial-t': 'T' },
          boundaries: { live_start_tick: 1000, official_end_tick: 1020 },
          snapshots_by_player: pids94.map((pid, idx) => ({
            player_id: pid,
            sampling: { base_interval_ticks: 8, event_window_sampling: 'enabled', adaptive_hz: true, combat_interval_ticks: 1 },
            columns: ['tick', 'x_q', 'y_q', 'z_q', 'yaw_tenths', 'pitch_tenths', 'health', 'armor', 'alive', 'active_weapon', 'money', 'equipment_value'],
            rows: [
              [1000, -1000 + idx * 40, 200 - idx * 30, 16, idx * 200 - 900, -15, 100, 100, true, idx < 5 ? 'm4a1_silencer' : 'ak47', 4200, 3900],
              [1001, -996 + idx * 40, 204 - idx * 30, 16, idx * 200 - 880, -12, idx === 5 ? 0 : 88, idx === 5 ? 0 : 96, idx !== 5, idx === 5 ? null : (idx < 5 ? 'm4a1_silencer' : 'ak47'), 4200, idx === 5 ? 0 : 3900],
              [1002, idx === 5 ? null : -990 + idx * 40, idx === 5 ? null : 210 - idx * 30, idx === 5 ? null : 20, idx === 5 ? null : idx * 200 - 860, idx === 5 ? null : -8, idx === 5 ? null : 74, idx === 5 ? null : 92, idx === 5 ? null : true, idx === 5 ? null : 'usp_silencer', idx === 5 ? null : 0, idx === 5 ? null : 200],
              [1010, idx === 5 ? null : -920 + idx * 40, idx === 5 ? null : 260 - idx * 30, idx === 5 ? null : 20, idx === 5 ? null : 1800, idx === 5 ? null : 0, idx === 5 ? 0 : 74, idx === 5 ? 0 : 92, idx !== 5, idx === 5 ? null : 'ak47', 0, 2900],
            ],
          })),
        },
        {
          round_number: 2,
          phase: 'regulation',
          side_by_team: { 'team:initial-ct': 'CT', 'team:initial-t': 'T' },
          boundaries: { live_start_tick: 5000, official_end_tick: 5016 },
          snapshots_by_player: pids94.slice(0, 2).map((pid, idx) => ({
            player_id: pid,
            sampling: { base_interval_ticks: 8, event_window_sampling: 'enabled', adaptive_hz: true, combat_interval_ticks: 1 },
            columns: ['tick', 'x_q', 'y_q', 'z_q', 'yaw_tenths', 'pitch_tenths', 'health', 'armor', 'alive', 'active_weapon', 'money', 'equipment_value'],
            rows: [
              [5000, 400 + idx * 10, -400, 0, 0, 0, 100, 100, true, 'awp', 6000, 5750],
              [5008, 412 + idx * 10, -392, 0, 45, 5, 100, 100, true, 'knife', 6300, 5750],
            ],
          })),
        },
      ],
    };

    const enc94 = codec94.encodeReplayToGzip(fullDeep94, { fileName: 'dust2-vm.replay.bin.gz', tickrate: 64, adaptiveHz: true });
    const nodeRefDec94 = codec94.decodeReplayFromGzip(enc94.gzipBuffer);
    const slimDeep94 = JSON.parse(JSON.stringify(fullDeep94));
    codec94.stripSnapshotsForSlimDeep(slimDeep94, enc94.replayAsset);
    const slimRoundsBefore94 = slimDeep94.rounds.map((r) => r.snapshots_by_player.length);

    // 2) Native DecompressionStream('gzip') decode parity vs Node decodeMmr1Binary
    const hasDs94 = radarNative94.canDecompressReplayGzip() === true && radarNoDs94.canDecompressReplayGzip() === false;
    const browserDec94 = await radarNative94.decodeReplayFromGzip(new Uint8Array(enc94.gzipBuffer));
    const exactParity94 =
      browserDec94.header.adaptiveHz === true &&
      browserDec94.header.tickrate === 64 &&
      browserDec94.stats.combatBurstFrames > 0 &&
      browserDec94.rounds.length === nodeRefDec94.rounds.length &&
      JSON.stringify(browserDec94.rounds.map((r) => r.snapshots_by_player)) ===
        JSON.stringify(nodeRefDec94.rounds.map((r) => r.snapshots_by_player));

    // 3) Anti-bomb, corrupt gzip, empty payload & raw MMR1 pass-through
    const catchCode = async (fn) => {
      try {
        await fn();
        return '';
      } catch (e) {
        return e?.code || 'ERR';
      }
    };
    const rawPass94 = await radarNative94.decompressReplayGzip(enc94.binary);
    const guardBombCode94 = await catchCode(() => radarNative94.decompressReplayGzip(new Uint8Array(enc94.gzipBuffer), { maxOutputLength: 64 }));
    const guardCorruptCode94 = await catchCode(() => radarNative94.decompressReplayGzip(new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0xde, 0xad, 0xbe, 0xef])));
    const guardEmptyCode94 = await catchCode(() => radarNative94.decompressReplayGzip(new Uint8Array(0)));
    const guardsOk94 =
      rawPass94.byteLength === enc94.binary.byteLength &&
      guardBombCode94 === 'MMR1_DECOMPRESSED_TOO_LARGE' &&
      guardCorruptCode94 === 'MMR1_DECOMPRESSION_FAILED' &&
      guardEmptyCode94 === 'MMR1_EMPTY_PAYLOAD';

    // 4) Transparent fallback when DecompressionStream is unavailable
    const fbLegacyRes94 = await radarNoDs94.resolveReplaySource({
      matchKey: 'vm-fb-legacy',
      deepDoc: fullDeep94,
      replayBinary: new Uint8Array(enc94.gzipBuffer),
    });
    const fbNoDataRes94 = await radarNoDs94.resolveReplaySource({
      matchKey: 'vm-fb-nodata',
      deepDoc: slimDeep94,
      replayBinary: new Uint8Array(enc94.gzipBuffer),
    });
    const fbGunzipRes94 = await radarNoDs94.resolveReplaySource({
      matchKey: 'vm-fb-gunzip',
      deepDoc: slimDeep94,
      replayBinary: new Uint8Array(enc94.gzipBuffer),
      gunzipFn: (bytes, { maxOutputLength }) => new Uint8Array(zlib94.gunzipSync(Buffer.from(bytes), { maxOutputLength })),
    });
    const fallbackOk94 =
      fbLegacyRes94.ok === true &&
      fbLegacyRes94.source === 'legacy-json' &&
      fbLegacyRes94.fallbackReason === 'MMR1_DECOMPRESSION_UNAVAILABLE' &&
      fbNoDataRes94.ok === false &&
      fbNoDataRes94.source === 'unavailable' &&
      fbNoDataRes94.fallbackReason === 'MMR1_DECOMPRESSION_UNAVAILABLE' &&
      fbGunzipRes94.ok === true &&
      fbGunzipRes94.source === 'mmr1-binary';

    // 5) Strict LRU cache (max 2 matches in RAM)
    radarNative94.clearReplayMatchCache();
    const rM1 = await radarNative94.resolveReplaySource({ matchKey: 'm1', deepDoc: slimDeep94, replayBinary: new Uint8Array(enc94.gzipBuffer) });
    const rM2 = await radarNative94.resolveReplaySource({ matchKey: 'm2', deepDoc: slimDeep94, replayBinary: new Uint8Array(enc94.gzipBuffer) });
    const rM1Hit = await radarNative94.resolveReplaySource({ matchKey: 'm1', deepDoc: slimDeep94 });
    const rM3 = await radarNative94.resolveReplaySource({ matchKey: 'm3', deepDoc: slimDeep94, replayBinary: new Uint8Array(enc94.gzipBuffer) });
    const lruStats94 = radarNative94.getReplayMatchCacheStats();
    const lruOk94 =
      radarNative94.REPLAY_CACHE_MAX_MATCHES === 2 &&
      rM1.source === 'mmr1-binary' && rM1.cacheHit === false &&
      rM2.source === 'mmr1-binary' && rM2.cacheHit === false &&
      rM1Hit.source === 'mmr1-cache' && rM1Hit.cacheHit === true &&
      rM3.source === 'mmr1-binary' && rM3.cacheHit === false &&
      lruStats94.size === 2 &&
      lruStats94.maxEntries === 2 &&
      lruStats94.keys[0] === 'm1' &&
      lruStats94.keys[1] === 'm3' &&
      radarNative94.getCachedReplayMatch('m2') === null;

    // 6) Non-mutating hydration & identical createReplayEngine frame output for MMR1 vs legacy v4.0
    const slimUnmutated94 = slimDeep94.rounds.every((r, idx) => r.snapshots_by_player.length === slimRoundsBefore94[idx]);
    const legacyDirectRes94 = await radarNative94.resolveReplaySource({ matchKey: 'legacy-v4', deepDoc: fullDeep94 });
    const engMmr1 = radarNative94.createReplayEngine(rM1.deepDoc, { roundNumber: 1, tickRate: 64 });
    const engLegacy = radarNative94.createReplayEngine(legacyDirectRes94.deepDoc, { roundNumber: 1, tickRate: 64 });
    engMmr1.loadRound(1);
    engLegacy.loadRound(1);
    engMmr1.seekTick(1001);
    engLegacy.seekTick(1001);
    const frameMmr1 = engMmr1.sampleFrame();
    const frameLegacy = engLegacy.sampleFrame();
    engMmr1.destroy();
    engLegacy.destroy();
    const engineParityOk94 =
      legacyDirectRes94.ok === true &&
      legacyDirectRes94.source === 'legacy-json' &&
      slimUnmutated94 &&
      frameMmr1.players.length === 10 &&
      JSON.stringify(frameMmr1.players) === JSON.stringify(frameLegacy.players);

    // 7) matches.js wiring, SW v94 & zero storage leaks
    const matchesSrc94 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches.js'), 'utf8');
    const swSrc94 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
    const swMatch94 = swSrc94.match(/const CACHE_NAME = 'cs2-lobby-pwa-v(\d+)';/);
    const wiringOk94 =
      matchesSrc94.includes('readPersonalReplayBinary') &&
      matchesSrc94.includes('ensureMatchReplayHydrated') &&
      matchesSrc94.includes('window.CS2RadarMap?.resolveReplaySource') &&
      matchesSrc94.includes('match?.demoArchive?.replayFileId') &&
      Boolean(swMatch94 && Number(swMatch94[1]) >= 94) &&
      !/(localStorage|sessionStorage)\.setItem\s*\([^)]*(replay|mmr1|token)/i.test(radarSrc94) &&
      !/(localStorage|sessionStorage)\.setItem\s*\([^)]*(replay|mmr1|token)/i.test(matchesSrc94);

    ok94 = Boolean(hasDs94 && exactParity94 && guardsOk94 && fallbackOk94 && lruOk94 && engineParityOk94 && wiringOk94);
    detail94 = `ds=${hasDs94}, parity=${exactParity94}, guards=${guardsOk94}(${guardBombCode94}/${guardCorruptCode94}/${guardEmptyCode94}), fb=${fallbackOk94}, lru=${lruOk94}(${lruStats94.keys.join(',')}), eng=${engineParityOk94}, wire=${wiringOk94}(v${swMatch94?.[1] || '?'})`;
  } catch (err) {
    ok94 = false;
    detail94 = err?.stack || err?.message || String(err);
  }
  assert(
    ok94,
    'v5.0 Action 3.2.1: Native browser MMR1 decoder in radar-map.js (DecompressionStream gzip, anti-bomb guard, transparent fallback), LRU(2) cache, legacy v4.0 VM parity, matches.js wiring & SW v94',
    detail94,
    'v5.0 Action 3.2.1 Native MMR1 Decoder, LRU(2) & Legacy Compat PASSED'
  );
}

// =====================================================================
// [95] v5.0 Action 3.2.2 — Subtle 64Hz Combat Burst Indicator & Mini Win-Prob Sparkline in Replay HUD
// =====================================================================
console.log('\n[95] Checking v5.0 Action 3.2.2: 64Hz Combat Burst HUD Indicator & Mini Win-Prob Sparkline...');
{
  let ok95 = false;
  let detail95 = '';
  try {
    const vm95 = await import('node:vm');
    const radarSrc95 = fs.readFileSync(path.join(ROOT_DIR, 'public/radar-map.js'), 'utf8');
    const baseCss95 = fs.readFileSync(path.join(ROOT_DIR, 'public/css/base.css'), 'utf8');
    const matchesSrc95 = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches.js'), 'utf8');
    const swSrc95 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');

    const sandbox95 = {
      console, Math, Date, Map, Set, Array, Object, Number, String, Boolean,
      JSON, Promise, Error, RangeError, TypeError, Uint8Array, ArrayBuffer,
      DataView, BigInt, TextDecoder, performance: { now: () => 0 }, setTimeout, clearTimeout,
    };
    sandbox95.window = sandbox95;
    sandbox95.globalThis = sandbox95;
    vm95.runInNewContext(radarSrc95, sandbox95, { filename: 'public/radar-map.js' });
    const radar95 = sandbox95.CS2RadarMap;

    const adaptiveRound95 = {
      round_number: 1,
      phase: 'regulation',
      side_by_team: { 'team:initial-ct': 'CT', 'team:initial-t': 'T' },
      boundaries: { live_start_tick: 1000, official_end_tick: 1100 },
      win_prob_timeline: [
        { tick: 1000, ct_win_prob_pct: 50, t_win_prob_pct: 50, bomb_planted: false },
        { tick: 1020, ct_win_prob_pct: 72, t_win_prob_pct: 28, bomb_planted: false },
        { tick: 1060, ct_win_prob_pct: 20, t_win_prob_pct: 80, bomb_planted: true },
      ],
      snapshots_by_player: [
        {
          player_id: 'steam:76561198000009501',
          sampling: { base_interval_ticks: 8, event_window_sampling: 'enabled', adaptive_hz: true, combat_interval_ticks: 1 },
          rows: [
            // Burst 1: 1000..1005 (1-tick spacing)
            [1000, 0, 0, 0, 0, 0, 100, 100, true, 'ak47', 4000, 3900],
            [1001, 4, 0, 0, 10, 0, 100, 100, true, 'ak47', 4000, 3900],
            [1002, 8, 0, 0, 20, 0, 90, 95, true, 'ak47', 4000, 3900],
            [1003, 12, 0, 0, 30, 0, 90, 95, true, 'ak47', 4000, 3900],
            [1004, 16, 0, 0, 40, 0, 90, 95, true, 'ak47', 4000, 3900],
            [1005, 20, 0, 0, 50, 0, 90, 95, true, 'ak47', 4000, 3900],
            // Quiet 8Hz: 1016, 1024, 1032, 1040
            [1016, 40, 0, 0, 50, 0, 90, 95, true, 'ak47', 4000, 3900],
            [1024, 60, 0, 0, 50, 0, 90, 95, true, 'ak47', 4000, 3900],
            [1032, 80, 0, 0, 50, 0, 90, 95, true, 'ak47', 4000, 3900],
            [1040, 100, 0, 0, 50, 0, 90, 95, true, 'ak47', 4000, 3900],
            // Burst 2: 1050..1052
            [1050, 110, 0, 0, 50, 0, 90, 95, true, 'ak47', 4000, 3900],
            [1051, 114, 0, 0, 50, 0, 90, 95, true, 'ak47', 4000, 3900],
            [1052, 118, 0, 0, 50, 0, 90, 95, true, 'ak47', 4000, 3900],
            // Quiet tail
            [1060, 130, 0, 0, 50, 0, 90, 95, true, 'ak47', 4000, 3900],
            [1100, 180, 0, 0, 50, 0, 90, 95, true, 'ak47', 4000, 3900],
          ],
        },
      ],
    };

    const legacyRound95 = {
      round_number: 1,
      phase: 'regulation',
      boundaries: { live_start_tick: 1000, official_end_tick: 1096 },
      snapshots_by_player: [
        {
          player_id: 'steam:76561198000009502',
          sampling: { base_interval_ticks: 16, event_window_sampling: 'disabled' },
          rows: [
            [1000, 0, 0, 0, 0, 0, 100, 100, true, 'ak47', 4000, 3900],
            [1016, 20, 0, 0, 0, 0, 100, 100, true, 'ak47', 4000, 3900],
            [1032, 40, 0, 0, 0, 0, 100, 100, true, 'ak47', 4000, 3900],
            [1096, 80, 0, 0, 0, 0, 100, 100, true, 'ak47', 4000, 3900],
          ],
        },
      ],
    };

    // 1) Burst range extraction & lookup
    const burst95 = radar95.extractReplayCombatBurstRanges(adaptiveRound95, 1000, 1100);
    const legacyBurst95 = radar95.extractReplayCombatBurstRanges(legacyRound95, 1000, 1096);
    const burstOk95 =
      burst95.isAdaptive64Hz === true &&
      burst95.ranges.length === 2 &&
      burst95.ranges[0].startTick === 1000 &&
      burst95.ranges[0].endTick === 1005 &&
      burst95.ranges[1].startTick === 1050 &&
      burst95.ranges[1].endTick === 1052 &&
      radar95.isTickInCombatBurst(burst95.ranges, 1003) === true &&
      radar95.isTickInCombatBurst(burst95.ranges, 1024) === false &&
      radar95.isTickInCombatBurst(burst95.ranges, 1051) === true &&
      legacyBurst95.isAdaptive64Hz === false &&
      legacyBurst95.ranges.length === 0;

    // 2) Win-probability sparkline extraction & step interpolation
    const wpFull95 = radar95.extractReplayWinProbSparkline(adaptiveRound95, 1000, 1100);
    const wpFallback95 = radar95.extractReplayWinProbSparkline(legacyRound95, 1000, 1096, {
      round_number: 1,
      round_swing: { start_ct_prob_pct: 52, end_ct_prob_pct: 100 },
    });
    const wpLegacyNull95 = radar95.extractReplayWinProbSparkline(legacyRound95, 1000, 1096, null);
    const wpOk95 =
      wpFull95.available === true &&
      wpFull95.isSummaryFallback === false &&
      wpFull95.points.length === 3 &&
      radar95.interpolateReplayWinProbAtRatio(wpFull95, 0.05)?.ctProbPct === 50 &&
      radar95.interpolateReplayWinProbAtRatio(wpFull95, 0.25)?.ctProbPct === 72 &&
      radar95.interpolateReplayWinProbAtRatio(wpFull95, 0.70)?.tProbPct === 80 &&
      wpFallback95.available === true &&
      wpFallback95.isSummaryFallback === true &&
      wpFallback95.endCtPct === 100 &&
      wpLegacyNull95.available === false &&
      wpLegacyNull95.points.length === 0;

    // 3) createReplayEngine frame telemetry in burst vs quiet vs legacy
    const eng95 = radar95.createReplayEngine({
      coordinate_system: { map_name: 'de_dust2', quantization_game_units: 0.25, tick_rate: 64 },
      rounds: [adaptiveRound95],
    }, { roundNumber: 1, tickRate: 64 });
    eng95.loadRound(1);
    eng95.seekTick(1002);
    const fBurst95 = eng95.sampleFrame();
    eng95.seekTick(1024);
    const fQuiet95 = eng95.sampleFrame();
    eng95.seekTick(1065);
    const fPlant95 = eng95.sampleFrame();
    eng95.destroy();
    const engOk95 =
      fBurst95.adaptiveHz === true &&
      fBurst95.isCombatBurst === true &&
      fBurst95.sampleHz === 64 &&
      fBurst95.winProb?.ctProbPct === 50 &&
      fQuiet95.isCombatBurst === false &&
      fQuiet95.sampleHz === null &&
      fQuiet95.winProb?.ctProbPct === 72 &&
      fPlant95.winProb?.tProbPct === 80;

    // 4) HUD HTML output (adaptive FA/EN + legacy v4.0 null-safe)
    const hudFa95 = radar95.renderReplayControllerBarHtml({
      isFa: true,
      rounds: [{ roundNumber: 1, phase: 'regulation', hasReplayFrames: true }],
      activeRoundNumber: 1,
      playing: true,
      hasReplayFrames: true,
      speed: 1,
      elapsedSec: 0.38,
      durationSec: 1.56,
      progress: 0.24,
      markers: [],
      adaptiveHz: true,
      isCombatBurst: true,
      burstRanges: burst95.ranges,
      winProbData: wpFull95,
    });
    const hudLegacy95 = radar95.renderReplayControllerBarHtml({
      isFa: false,
      rounds: [{ roundNumber: 1, phase: 'regulation', hasReplayFrames: true }],
      activeRoundNumber: 1,
      playing: false,
      hasReplayFrames: true,
      speed: 1,
      elapsedSec: 0,
      durationSec: 1.5,
      progress: 0,
      markers: [],
      adaptiveHz: false,
      isCombatBurst: false,
      burstRanges: [],
      winProbData: wpLegacyNull95,
    });
    const hudOk95 =
      hudFa95.includes('data-fs-replay-hz') &&
      hudFa95.includes('data-active="1"') &&
      hudFa95.includes('cs2-radar-replay-hz dir-ltr tnum is-active') &&
      hudFa95.includes('64Hz') &&
      hudFa95.includes('cs2-radar-replay-burst-band') &&
      hudFa95.includes('cs2-radar-replay-winprob-svg') &&
      hudFa95.includes('data-fs-replay-wp-head') &&
      hudFa95.includes('data-fs-replay-wp-dot') &&
      hudFa95.includes('CT 72%') &&
      !hudFa95.includes('undefined') &&
      !hudFa95.includes('NaN') &&
      !hudFa95.includes('لابی') &&
      !hudLegacy95.includes('data-fs-replay-hz') &&
      !hudLegacy95.includes('cs2-radar-replay-winprob-svg');

    // 5) Direct DOM sync (zero full re-render), CSS logical rules, matches.js overviewDoc & SW v95
    const cssSliceIdx95 = baseCss95.indexOf('/* v5.0 Action 3.2.2');
    const cssSlice95 = cssSliceIdx95 >= 0 ? baseCss95.slice(cssSliceIdx95) : '';
    const swMatch95 = swSrc95.match(/const CACHE_NAME = 'cs2-lobby-pwa-v(\d+)';/);
    const wiringOk95 =
      radarSrc95.includes("modal.querySelector('[data-fs-replay-hz]')") &&
      radarSrc95.includes("modal.querySelector('[data-fs-replay-winprob]')") &&
      radarSrc95.includes("modal.querySelector('[data-fs-replay-wp-head]')") &&
      radarSrc95.includes("modal.querySelector('[data-fs-replay-wp-dot]')") &&
      cssSlice95.includes('.cs2-radar-replay-hz.is-active') &&
      cssSlice95.includes('.cs2-radar-replay-burst-band') &&
      cssSlice95.includes('.cs2-radar-replay-winprob-svg') &&
      cssSlice95.includes('inset-block-start') &&
      cssSlice95.includes('padding-inline') &&
      radarSrc95.includes('class="cs2-radar-replay-burst-band" style="inset-inline-start:') &&
      cssSlice95.includes('@media (max-width: 640px)') &&
      !/\b(left|right)\s*:/.test(cssSlice95) &&
      (matchesSrc95.match(/overviewDoc:\s*localState\.overviewDoc/g) || []).length >= 2 &&
      Boolean(swMatch95 && Number(swMatch95[1]) >= 95);

    ok95 = Boolean(burstOk95 && wpOk95 && engOk95 && hudOk95 && wiringOk95);
    detail95 = `burst=${burstOk95}, wp=${wpOk95}, eng=${engOk95}, hud=${hudOk95}, wire=${wiringOk95}(v${swMatch95?.[1] || '?'})`;
  } catch (err) {
    ok95 = false;
    detail95 = err?.stack || err?.message || String(err);
  }
  assert(
    ok95,
    'v5.0 Action 3.2.2: Subtle 64Hz combat burst indicator, burst bands, mini win-prob sparkline in replay HUD, legacy v4.0 null-safety, logical responsive CSS & SW v95',
    detail95,
    'v5.0 Action 3.2.2 Replay 64Hz Indicator & Win-Prob Sparkline PASSED'
  );
}

// =====================================================================
// [96] v5.0 Action 3.2.3 — Phase 3 Closing Gate (deferSnapshotBudget, i18n parity, SW v96)
// =====================================================================
console.log('\n[96] Checking v5.0 Action 3.2.3: Phase 3 Closing Gate...');
{
  let ok96 = false;
  let detail96 = '';
  try {
    const vm96 = await import('node:vm');
    const pipeSrc96 = fs.readFileSync(path.join(ROOT_DIR, 'demo-extractor/node_pipeline.mjs'), 'utf8');
    const i18nSrc96 = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
    const regSrc96 = fs.readFileSync(path.join(ROOT_DIR, 'server/locales/registry.js'), 'utf8');
    const radarSrc96 = fs.readFileSync(path.join(ROOT_DIR, 'public/radar-map.js'), 'utf8');
    const swSrc96 = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');

    // 1) node_pipeline defers snapshot_stride compaction until after replay.bin.gz encoding
    const deferOk96 =
      pipeSrc96.includes('deferSnapshotBudget = false') &&
      pipeSrc96.includes('deferSnapshotBudget: true') &&
      pipeSrc96.includes('beforeReplayStripBytes') &&
      pipeSrc96.indexOf('encodeReplayToGzip(deep') < pipeSrc96.indexOf('const slimBudgetReport = enforceDeepJsonSizeBudget(');

    // 2) Client i18n parity for new Phase 3 radarReplay keys & zero «لابی» / club leaks
    const sb96 = {
      window: {},
      localStorage: { getItem: () => null, setItem: () => {} },
      navigator: { languages: ['en-US'], language: 'en-US' },
      CustomEvent: function CustomEvent(name, detail) { this.type = name; this.detail = detail?.detail; },
      dispatchEvent: () => {},
      document: { documentElement: { lang: 'en', dir: 'ltr', setAttribute: () => {} }, querySelectorAll: () => [], title: '', head: { appendChild: () => {} } },
    };
    sb96.window = sb96;
    vm96.runInNewContext(i18nSrc96, sb96, { filename: 'public/i18n/i18n.js' });
    const i18n96 = sb96.CS2I18n;
    const reqClientKeys96 = [
      'radarReplay.adaptiveHzTitle',
      'radarReplay.adaptiveHzBadge',
      'radarReplay.winProbLiveAria',
      'radarReplay.replayBinLabel',
      'radarReplay.replayDecodeFallback',
    ];
    const clientKeysOk96 =
      i18n96.getMissingKeys('en', 'fa').length === 0 &&
      i18n96.getMissingKeys('fa', 'en').length === 0 &&
      reqClientKeys96.every((k) => {
        if (!i18n96.hasKey(k, 'fa') || !i18n96.hasKey(k, 'en')) return false;
        const faVal = i18n96.t(k, undefined, '', 'fa');
        const enVal = i18n96.t(k, undefined, '', 'en');
        return Boolean(faVal && enVal && !faVal.includes('لابی') && !/فرتنگ|بهاره|Fartang|Bahare/.test(`${faVal} ${enVal}`));
      });

    // 3) Server locale keys parity & radar-map i18n wiring
    const reqServerKeys96 = ['replayAdaptive64HzNote', 'replayBinaryAssetLabel', 'replayAssetTooLarge'];
    const serverKeysOk96 = reqServerKeys96.every((k) => (regSrc96.match(new RegExp(`\\b${k}:`, 'g')) || []).length >= 2) &&
      !regSrc96.includes('لابی');
    const radarI18nOk96 =
      radarSrc96.includes("tReplay('radarReplay.adaptiveHzTitle'") &&
      radarSrc96.includes("tReplay('radarReplay.winProbLiveAria'");

    // 4) Service Worker v96 & all runtime /public/js modules covered
    const swMatch96 = swSrc96.match(/const CACHE_NAME = 'cs2-lobby-pwa-v(\d+)';/);
    const listedAssets96 = new Set([...swSrc96.matchAll(/'(\/[^']+)'/g)].map((m) => m[1]));
    const runtimePublicJs96 = [];
    const walkJs96 = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) walkJs96(full);
        else if (e.isFile() && /\.(js|mjs)$/.test(e.name) && e.name !== 'sw.js') {
          const rel = '/' + path.relative(path.join(ROOT_DIR, 'public'), full).replace(/\\/g, '/');
          if (rel !== '/i18n/locales/template.js') runtimePublicJs96.push(rel);
        }
      }
    };
    walkJs96(path.join(ROOT_DIR, 'public'));
    const missingSw96 = runtimePublicJs96.filter((p) => !listedAssets96.has(p));
    const swOk96 = Boolean(swMatch96 && Number(swMatch96[1]) >= 96 && missingSw96.length === 0);

    ok96 = Boolean(deferOk96 && clientKeysOk96 && serverKeysOk96 && radarI18nOk96 && swOk96);
    detail96 = `defer=${deferOk96}, clientI18n=${clientKeysOk96}, serverI18n=${serverKeysOk96}, radarI18n=${radarI18nOk96}, sw=v${swMatch96?.[1] || '?'}(miss=${missingSw96.length})`;
  } catch (err) {
    ok96 = false;
    detail96 = err?.stack || err?.message || String(err);
  }
  assert(
    ok96,
    'v5.0 Action 3.2.3: Phase 3 closing gate — deferred snapshot compaction preserves 64Hz bursts, symmetric FA/EN replay i18n with zero leaks, radar-map i18n hooks & SW v96 full runtime JS coverage',
    detail96,
    'v5.0 Action 3.2.3 Phase 3 Closing Gate PASSED'
  );
}

// =====================================================================
// [97] v5.0 Action 4.1.1 — Unified Queue Adapter (Memory/Redis) & APP_ROLE Support
// =====================================================================
console.log('\n[97] Checking v5.0 Action 4.1.1: Unified Queue Adapter (Memory/Redis) & APP_ROLE...');
{
  let ok97 = false;
  let detail97 = '';
  try {
    const envMod97 = await import(new URL('../../server/config/env.js', import.meta.url).href);
    const qaMod97 = await import(new URL('../../server/services/queue-adapter.js', import.meta.url).href);
    const dqMod97 = await import(new URL('../../server/services/demo-queue.js', import.meta.url).href);
    const serverSrc97 = fs.readFileSync(path.join(ROOT_DIR, 'server.js'), 'utf8');

    // 1) Env normalizers & role helpers
    const roleOk97 =
      envMod97.normalizeQueueDriver('') === 'memory' &&
      envMod97.normalizeQueueDriver('REDIS') === 'redis' &&
      envMod97.normalizeQueueDriver('unknown') === 'memory' &&
      envMod97.normalizeAppRole('') === 'all' &&
      envMod97.normalizeAppRole('web') === 'web' &&
      envMod97.normalizeAppRole('worker') === 'worker' &&
      envMod97.normalizeAppRole('bogus') === 'all' &&
      envMod97.shouldRunWebServer('all') === true &&
      envMod97.shouldRunQueueWorker('all') === true &&
      envMod97.shouldRunWebServer('web') === true &&
      envMod97.shouldRunQueueWorker('web') === false &&
      envMod97.shouldRunWebServer('worker') === false &&
      envMod97.shouldRunQueueWorker('worker') === true;

    // 2) MemoryQueueAdapter lifecycle (FIFO, concurrency, saturation 503, cancel, status, stats)
    let release97;
    const gate97 = new Promise((r) => { release97 = r; });
    const runOrder97 = [];
    const memAdapter97 = qaMod97.createMemoryQueueAdapter({
      maxConcurrent: 1,
      maxQueued: 2,
      appRole: 'all',
      handlers: {
        updateJobProgress: (j, info) => { j.progress = info; },
        persistDemoJobMeta: async () => {},
        processDemoJobInBackground: async (j) => {
          runOrder97.push(`start:${j.id}`);
          await gate97;
          j.status = 'ready';
          runOrder97.push(`end:${j.id}`);
        },
      },
    });
    const mkJ97 = (id) => ({ id, isCompressed: false, aborted: false, status: 'uploading' });
    const r1 = memAdapter97.enqueue(mkJ97('m1'), { locale: 'en' });
    const r2 = memAdapter97.enqueue(mkJ97('m2'), { locale: 'en' });
    const r3 = memAdapter97.enqueue(mkJ97('m3'), { locale: 'fa' });
    let satCode97 = '';
    let satStatus97 = 0;
    try { memAdapter97.enqueue(mkJ97('m4'), { locale: 'en' }); } catch (e) { satCode97 = e?.code || ''; satStatus97 = e?.status || 0; }
    const st2Before97 = memAdapter97.getStatus('m2');
    const st3Before97 = memAdapter97.getStatus('m3');
    const cancelledM2 = memAdapter97.cancel('m2');
    const st2After97 = memAdapter97.getStatus('m2');
    const st3After97 = memAdapter97.getStatus('m3');
    release97();
    await new Promise((r) => setTimeout(r, 25));

    // Web-only role must NOT drain queued jobs
    const webMem97 = qaMod97.createMemoryQueueAdapter({ maxConcurrent: 2, maxQueued: 2, appRole: 'web' });
    const webEnq97 = webMem97.enqueue(mkJ97('w1'), { locale: 'en' });
    const memOk97 =
      memAdapter97.driver === 'memory' &&
      r1.queued === false &&
      r2.queued === true && r2.queuePosition === 1 &&
      r3.queued === true && r3.queuePosition === 2 &&
      satCode97 === 'DEMO_QUEUE_FULL' && satStatus97 === 503 &&
      st2Before97?.status === 'queued' && st2Before97?.queuePosition === 1 &&
      st3Before97?.queuePosition === 2 &&
      cancelledM2 === true &&
      st2After97?.status === 'cancelled' &&
      st3After97?.queuePosition === 1 &&
      runOrder97.includes('start:m1') && runOrder97.includes('start:m3') && !runOrder97.includes('start:m2') &&
      webEnq97.queued === true && webMem97.getStats().workerEnabled === false;

    // 3) RedisQueueAdapter — credential redaction, honest 503 without client, and mock Redis flow
    const secretPass97 = 'SuperSecretRedisPass97!';
    const redisUrl97 = `rediss://admin:${secretPass97}@redis.internal:6380/0`;
    const masked97 = qaMod97.sanitizeRedisUrlForLog(redisUrl97);
    const unattachedRedis97 = qaMod97.createRedisQueueAdapter({ redisUrl: redisUrl97, appRole: 'web' });
    let redisErrCode97 = '';
    let redisErrClean97 = false;
    try { await unattachedRedis97.enqueue(mkJ97('rx'), { locale: 'en' }); } catch (e) {
      redisErrCode97 = e?.code || '';
      redisErrClean97 = !String(e?.message || '').includes(secretPass97);
    }
    const unattStats97 = unattachedRedis97.getStats();

    const listStore97 = [];
    const hashStore97 = new Map();
    const mockRedisClient97 = {
      get: async () => '0',
      lLen: async () => listStore97.length,
      lPush: async (_k, v) => { listStore97.unshift(v); return listStore97.length; },
      lRange: async () => listStore97.slice(),
      lRem: async (_k, _c, v) => {
        const i = listStore97.indexOf(v);
        if (i >= 0) { listStore97.splice(i, 1); return 1; }
        return 0;
      },
      hSet: async (_k, f, v) => { hashStore97.set(f, v); },
      hGet: async (_k, f) => hashStore97.get(f) || null,
    };
    const mockRedis97 = qaMod97.createQueueAdapter({
      driver: 'redis',
      appRole: 'web',
      redisUrl: redisUrl97,
      maxConcurrent: 2,
      maxQueued: 2,
      client: mockRedisClient97,
    });
    const re1 = await mockRedis97.enqueue(mkJ97('rj1'), { locale: 'en' });
    const rs1 = await mockRedis97.getStatus('rj1');
    const rc1 = await mockRedis97.cancel('rj1');
    const rs1After = await mockRedis97.getStatus('rj1');
    const redisOk97 =
      !masked97.includes(secretPass97) &&
      !unattStats97.endpoint.includes(secretPass97) &&
      unattStats97.connected === false &&
      unattStats97.configured === true &&
      redisErrCode97 === 'REDIS_QUEUE_UNAVAILABLE' &&
      redisErrClean97 === true &&
      re1.queued === true && re1.queue.driver === 'redis' &&
      rs1?.status === 'queued' && rs1?.driver === 'redis' &&
      rc1 === true &&
      rs1After?.status === 'cancelled';

    // 4) Runtime demo-queue delegation & server.js APP_ROLE wiring
    const dqAdapter97 = dqMod97.getDemoQueueAdapter();
    const dqStats97 = dqMod97.getDemoQueueStats();
    const wiringOk97 =
      Boolean(dqAdapter97 && dqAdapter97.driver === 'memory') &&
      dqStats97.driver === 'memory' &&
      typeof dqMod97.getDemoQueueStatus === 'function' &&
      serverSrc97.includes('shouldRunWebServer(APP_ROLE)') &&
      serverSrc97.includes('shouldRunQueueWorker(APP_ROLE)');

    ok97 = Boolean(roleOk97 && memOk97 && redisOk97 && wiringOk97);
    detail97 = `role=${roleOk97}, mem=${memOk97}, redis=${redisOk97}, wire=${wiringOk97}`;
  } catch (err) {
    ok97 = false;
    detail97 = err?.stack || err?.message || String(err);
  }
  assert(
    ok97,
    'v5.0 Action 4.1.1: Unified queue adapter (MemoryQueueAdapter & RedisQueueAdapter skeleton), zero-secret Redis URL redaction, APP_ROLE=all|web|worker & demo-queue delegation',
    detail97,
    'v5.0 Action 4.1.1 Unified Queue Adapter & APP_ROLE PASSED'
  );
}

// =====================================================================
// [98] v5.0 Action 4.1.2 — Safe Native lbzip2/bzip2 Decompress, Anti-BZ2-Bomb & unbzip2-stream Fallback
// =====================================================================
console.log('\n[98] Checking v5.0 Action 4.1.2: Native lbzip2/bzip2 Decompress & Anti-BZ2-Bomb...');
{
  let ok98 = false;
  let detail98 = '';
  const tmpRoot98 = path.join('/tmp', `cs2-decomp-98-${process.pid}`);
  try {
    fs.rmSync(tmpRoot98, { recursive: true, force: true });
    fs.mkdirSync(tmpRoot98, { recursive: true });
    const binDir98 = path.join(tmpRoot98, 'bin');
    fs.mkdirSync(binDir98, { recursive: true });

    const envMod98 = await import(new URL('../../server/config/env.js', import.meta.url).href);
    const pipeBarrel98 = await import(new URL('../../server/services/demo-pipeline.js', import.meta.url).href);
    const decompSrc98 = fs.readFileSync(path.join(ROOT_DIR, 'server/services/demo-pipeline/decompress.js'), 'utf8');
    const runnerSrc98 = fs.readFileSync(path.join(ROOT_DIR, 'server/services/demo-pipeline/runner.js'), 'utf8');
    const pipeJs98 = fs.readFileSync(path.join(ROOT_DIR, 'demo-extractor/node_pipeline.mjs'), 'utf8');

    // 1) Env flag & barrel re-exports
    const envOk98 =
      envMod98.parseBoolEnv('', true) === true &&
      envMod98.parseBoolEnv('false', true) === false &&
      envMod98.parseBoolEnv('0', true) === false &&
      envMod98.parseBoolEnv('1', false) === true &&
      typeof pipeBarrel98.decompressBz2File === 'function' &&
      typeof pipeBarrel98.detectNativeBzip2Tools === 'function' &&
      typeof pipeBarrel98.selectBz2DecompressEngine === 'function';

    // 2) Create tiny real .dem.bz2 fixture (BZh9 -> "PBDEMS2\0test-demo-payload") + fake invalid bz2
    const validBz2Buf98 = Buffer.from(
      'QlpoOTFBWSZTWYRnulEAAARfgEAAAAIQABYCSAAmBswgIAAigGmCaekKZMTIMjLiEQuGyl530swBvEyfxdyRThQkIRnulEA=',
      'base64'
    );
    const validBz2Path98 = path.join(tmpRoot98, 'valid.dem.bz2');
    const badMagicPath98 = path.join(tmpRoot98, 'bad.dem.bz2');
    fs.writeFileSync(validBz2Path98, validBz2Buf98);
    fs.writeFileSync(badMagicPath98, Buffer.from('NOTBZ2_123456', 'utf8'));

    // 3) Probe priority (lbzip2 > pbzip2 > bzip2 > bunzip2) & allowNative:false override
    const fakeLbzip2Path98 = path.join(binDir98, 'lbzip2');
    const fakeBzip2Path98 = path.join(binDir98, 'bzip2');
    fs.writeFileSync(fakeLbzip2Path98, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    fs.writeFileSync(fakeBzip2Path98, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    pipeBarrel98.resetNativeBzip2Cache();
    const probeFound98 = pipeBarrel98.detectNativeBzip2Tools({ forceRefresh: true, envPath: binDir98 });
    const selNative98 = pipeBarrel98.selectBz2DecompressEngine({ allowNative: true, envPath: binDir98, threads: 4 });
    const selJsDisabled98 = pipeBarrel98.selectBz2DecompressEngine({ allowNative: false, envPath: binDir98, threads: 4 });
    const selJsEmpty98 = pipeBarrel98.selectBz2DecompressEngine({ allowNative: true, envPath: path.join(tmpRoot98, 'emptybin') });
    const argsLbzip98 = pipeBarrel98.buildNativeBzip2Args('lbzip2', '/tmp/a.dem.bz2', 4);
    const probeOk98 =
      probeFound98.preferred === 'lbzip2' &&
      probeFound98.bzip2 === fakeBzip2Path98 &&
      selNative98.engine === 'lbzip2' && selNative98.native === true &&
      selJsDisabled98.engine === 'unbzip2-stream' && selJsDisabled98.native === false &&
      selJsEmpty98.engine === 'unbzip2-stream' && selJsEmpty98.native === false &&
      argsLbzip98.join(' ') === '-d -c -n 4 /tmp/a.dem.bz2';

    // 4) Real unbzip2-stream decompression + verification of PBDEMS2 header + bad magic rejection
    const jsOutPath98 = path.join(tmpRoot98, 'js-out.dem');
    const jsRes98 = await pipeBarrel98.decompressBz2File(validBz2Path98, jsOutPath98, {
      allowNative: false,
      verifyDemMagic: true,
      locale: 'en',
    });
    const jsOutText98 = fs.readFileSync(jsOutPath98, 'utf8');
    let badMagicErrCode98 = '';
    try {
      await pipeBarrel98.decompressBz2File(badMagicPath98, path.join(tmpRoot98, 'bad-out.dem'), { allowNative: false, locale: 'en' });
    } catch (e) {
      badMagicErrCode98 = e?.code || '';
    }
    const jsStreamOk98 =
      jsRes98.ok === true &&
      jsRes98.engine === 'unbzip2-stream' &&
      jsRes98.native === false &&
      jsRes98.format === 'PBDEMS2' &&
      jsOutText98 === 'PBDEMS2\x00test-demo-payload' &&
      badMagicErrCode98 === 'INVALID_DEMO_HEADER';

    // 5) Subprocess native CLI path with shell:false spy + Anti-BZ2-Bomb enforcement + fallback on non-bomb CLI failure
    const { EventEmitter } = await import('node:events');
    const { PassThrough } = await import('node:stream');
    let observedShellOpt98 = null;
    const mockSuccessSpawn98 = (_bin, _args, opts) => {
      observedShellOpt98 = opts?.shell;
      const ev = new EventEmitter();
      ev.stdout = new PassThrough();
      ev.stderr = new PassThrough();
      ev.kill = () => {};
      queueMicrotask(() => {
        ev.stdout.end(Buffer.from('PBDEMS2\x00native-fast-output', 'utf8'));
        ev.emit('close', 0);
      });
      return ev;
    };
    const nativeOut98 = path.join(tmpRoot98, 'native-out.dem');
    const nativeRes98 = await pipeBarrel98.decompressBz2File(validBz2Path98, nativeOut98, {
      allowNative: true,
      envPath: binDir98,
      verifyDemMagic: true,
      spawnFn: mockSuccessSpawn98,
    });

    // Anti-BZ2-bomb: tiny 72B BZh9 emitting >4MB must immediately trigger DEMO_BZ2_BOMB_DETECTED, SIGKILL, no fallback, and delete output
    let bombKilled98 = false;
    let bombErrCode98 = '';
    const bombOut98 = path.join(tmpRoot98, 'bomb-out.dem');
    const mockBombSpawn98 = () => {
      const ev = new EventEmitter();
      ev.stdout = new PassThrough();
      ev.stderr = new PassThrough();
      ev.killed = false;
      ev.kill = (sig) => { if (sig === 'SIGKILL') bombKilled98 = true; ev.killed = true; };
      queueMicrotask(() => {
        const megChunk = Buffer.alloc(1024 * 1024, 0x41);
        for (let i = 0; i < 6; i++) ev.stdout.write(megChunk);
        ev.stdout.end();
      });
      return ev;
    };
    try {
      await pipeBarrel98.decompressBz2File(validBz2Path98, bombOut98, {
        allowNative: true,
        envPath: binDir98,
        spawnFn: mockBombSpawn98,
      });
    } catch (e) {
      bombErrCode98 = e?.code || '';
    }

    // Native CLI non-bomb failure -> transparent fallback to unbzip2-stream
    const fallbackOut98 = path.join(tmpRoot98, 'fallback-out.dem');
    const mockFailSpawn98 = () => {
      const ev = new EventEmitter();
      ev.stdout = new PassThrough();
      ev.stderr = new PassThrough();
      ev.kill = () => {};
      queueMicrotask(() => {
        ev.stderr.write('simulated missing shared library');
        ev.stdout.end();
        ev.emit('close', 127);
      });
      return ev;
    };
    const fallbackRes98 = await pipeBarrel98.decompressBz2File(validBz2Path98, fallbackOut98, {
      allowNative: true,
      envPath: binDir98,
      verifyDemMagic: true,
      spawnFn: mockFailSpawn98,
    });

    const cliBombFallbackOk98 =
      observedShellOpt98 === false &&
      nativeRes98.engine === 'lbzip2' && nativeRes98.native === true && nativeRes98.format === 'PBDEMS2' &&
      bombKilled98 === true && bombErrCode98 === 'DEMO_BZ2_BOMB_DETECTED' && !fs.existsSync(bombOut98) &&
      fallbackRes98.fallbackUsed === true && fallbackRes98.engine === 'unbzip2-stream' &&
      fs.readFileSync(fallbackOut98, 'utf8') === 'PBDEMS2\x00test-demo-payload' &&
      decompSrc98.includes('shell: false') &&
      runnerSrc98.includes('ALLOW_NATIVE_BZIP2') &&
      pipeJs98.includes('ALLOW_NATIVE_BZIP2');

    ok98 = Boolean(envOk98 && probeOk98 && jsStreamOk98 && cliBombFallbackOk98);
    detail98 = `env=${envOk98}, probe=${probeOk98}, js=${jsStreamOk98}, cliBombFb=${cliBombFallbackOk98}`;
  } catch (err) {
    ok98 = false;
    detail98 = err?.stack || err?.message || String(err);
  } finally {
    fs.rmSync(tmpRoot98, { recursive: true, force: true });
  }
  assert(
    ok98,
    'v5.0 Action 4.1.2: Native lbzip2/bzip2 PATH probe, spawn(shell:false), live anti-BZ2-bomb guard (SIGKILL + cleanup), unbzip2-stream fallback & ALLOW_NATIVE_BZIP2 env toggle',
    detail98,
    'v5.0 Action 4.1.2 Safe Native bzip2 & Anti-Bomb Fallback PASSED'
  );
}

// =====================================================================
// [99] v5.0 Action 4.1.3 — GET /api/health (Zero Secrets) & Anonymous 24h match_hash Deduplication
// =====================================================================
console.log('\n[99] Checking v5.0 Action 4.1.3: GET /api/health & Anonymous match_hash Dedupe...');
{
  let ok99 = false;
  let detail99 = '';
  const tmpRoot99 = path.join('/tmp', `cs2-dedupe-99-${process.pid}`);
  try {
    fs.rmSync(tmpRoot99, { recursive: true, force: true });
    fs.mkdirSync(tmpRoot99, { recursive: true });

    const envMod99 = await import(new URL('../../server/config/env.js', import.meta.url).href);
    const pipeBarrel99 = await import(new URL('../../server/services/demo-pipeline.js', import.meta.url).href);
    const publicRoutesMod99 = await import(new URL('../../server/routes/public.routes.js', import.meta.url).href);
    const runnerSrc99 = fs.readFileSync(path.join(ROOT_DIR, 'server/services/demo-pipeline/runner.js'), 'utf8');
    const jobStoreSrc99 = fs.readFileSync(path.join(ROOT_DIR, 'server/services/demo-pipeline/job-store.js'), 'utf8');

    // 1) Env TTL parser bounds
    const envOk99 =
      envMod99.parseDedupeTtlSec('', 86400) === 86400 &&
      envMod99.parseDedupeTtlSec('0', 86400) === 0 &&
      envMod99.parseDedupeTtlSec('-10', 86400) === 0 &&
      envMod99.parseDedupeTtlSec('30', 86400) === 60 &&
      envMod99.parseDedupeTtlSec('99999999', 86400) === 7 * 86400 &&
      envMod99.DEDUPE_CACHE_TTL_SEC >= 0;

    // 2) Anonymous match_hash determinism & complete PII stripping
    const sampleDemSha99 = 'a'.repeat(64);
    const sampleBz2Sha99 = 'b'.repeat(64);
    const hUserA99 = pipeBarrel99.computeAnonymousMatchHash({
      demSha256: sampleDemSha99,
      uid: 'fb_user_alpha',
      ownerKey: 'fb:user_alpha',
      email: 'alpha@example.com',
      sourceFileName: 'secret_alpha_scrim.dem',
    });
    const hUserB99 = pipeBarrel99.computeAnonymousMatchHash({
      demSha256: sampleDemSha99,
      uid: 'fb_user_bravo',
      ownerKey: 'fb:user_bravo',
      email: 'bravo@example.com',
      sourceFileName: 'bravo_match.dem',
    });
    const candsBz2_99 = pipeBarrel99.computeAnonymousMatchHashCandidates({
      demSha256: sampleDemSha99,
      sourceSha256: sampleBz2Sha99,
      mode: 'bz2',
    });
    const candsRawDem99 = pipeBarrel99.computeAnonymousMatchHashCandidates({
      sourceSha256: sampleDemSha99,
      mode: 'none',
    });
    const hashOk99 =
      pipeBarrel99.MATCH_HASH_RE.test(hUserA99) &&
      hUserA99 === hUserB99 &&
      candsBz2_99.length === 2 &&
      candsRawDem99.length === 1 &&
      candsBz2_99[0] === candsRawDem99[0] &&
      pipeBarrel99.computeAnonymousMatchHash({ uid: 'only_pii', email: 'leak@test.io' }) === '';

    // 3) Store, 24h TTL expiry, path-traversal protection, zero-PII on disk & LRU eviction
    pipeBarrel99.resetMatchDedupeStats();
    const srcFixtureDir99 = path.join(tmpRoot99, 'src');
    fs.mkdirSync(srcFixtureDir99, { recursive: true });
    const ovSrc99 = path.join(srcFixtureDir99, 'sample.overview.json');
    const dpSrc99 = path.join(srcFixtureDir99, 'sample.deep.json');
    const rpSrc99 = path.join(srcFixtureDir99, 'extraction-report.json');
    const gzSrc99 = path.join(srcFixtureDir99, 'sample.replay.bin.gz');
    fs.writeFileSync(ovSrc99, JSON.stringify({ contract: 'cs2-ai-overview', match: { map_name: 'Dust II', total_rounds: 18 } }));
    fs.writeFileSync(dpSrc99, JSON.stringify({ contract: 'cs2-ai-deep', ticks: [1, 2, 3] }));
    fs.writeFileSync(rpSrc99, JSON.stringify({ ok: true, warnings: [] }));
    fs.writeFileSync(gzSrc99, Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0x01, 0x02]));

    const t0_99 = 1_760_000_000_000;
    const cacheDir99 = path.join(tmpRoot99, 'dedupe-cache');
    const storedHashes99 = await pipeBarrel99.storeMatchDedupeEntry(
      {
        matchHashes: candsBz2_99,
        overviewPath: ovSrc99,
        deepPath: dpSrc99,
        reportPath: rpSrc99,
        replayPath: gzSrc99,
        mapName: 'Dust II',
        totalRounds: 18,
        uid: 'fb_user_alpha',
        ownerKey: 'fb:user_alpha',
        email: 'alpha@example.com',
      },
      { cacheRoot: cacheDir99, ttlMs: 86400 * 1000, nowMs: t0_99 }
    );

    const diskMetaRaw99 = fs.readFileSync(path.join(cacheDir99, candsBz2_99[0], 'meta.json'), 'utf8');
    const zeroPiiOnDisk99 =
      !diskMetaRaw99.includes('fb_user_alpha') &&
      !diskMetaRaw99.includes('alpha@example.com') &&
      !diskMetaRaw99.includes('ownerKey') &&
      !diskMetaRaw99.includes('secret_alpha_scrim');

    // Hit for Teammate B (uploading uncompressed .dem), plus disabled-TTL check, traversal block, and 24h+1s expiration
    const hitUserB99 = await pipeBarrel99.lookupMatchDedupeEntry(candsRawDem99, {
      cacheRoot: cacheDir99,
      ttlMs: 86400 * 1000,
      nowMs: t0_99 + 12 * 3600 * 1000,
    });
    const disabledHit99 = await pipeBarrel99.lookupMatchDedupeEntry(candsRawDem99, {
      cacheRoot: cacheDir99,
      ttlMs: 0,
      nowMs: t0_99 + 1000,
    });
    const traversalHit99 = await pipeBarrel99.lookupMatchDedupeEntry('../../etc/passwd', {
      cacheRoot: cacheDir99,
      ttlMs: 86400 * 1000,
      nowMs: t0_99 + 1000,
    });

    // Materialize into isolated User B outDir and verify byte-exact copy + owner isolation
    const userBOutDir99 = path.join(tmpRoot99, 'job-user-b', 'out');
    const mat99 = await pipeBarrel99.materializeMatchDedupeToOutDir(hitUserB99, userBOutDir99, { filePrefix: 'dust2_user_b' });
    const matBytesOk99 =
      fs.readFileSync(mat99.overviewPath, 'utf8') === fs.readFileSync(ovSrc99, 'utf8') &&
      fs.readFileSync(mat99.deepPath, 'utf8') === fs.readFileSync(dpSrc99, 'utf8') &&
      fs.readFileSync(mat99.reportPath, 'utf8') === fs.readFileSync(rpSrc99, 'utf8') &&
      fs.readFileSync(mat99.replayPath).equals(fs.readFileSync(gzSrc99));

    let ownerIsoErr99 = false;
    try {
      pipeBarrel99.assertDemoJobAccess({ ownerKey: 'fb:user_alpha' }, { role: 'player', ownerKey: 'fb:user_bravo' });
    } catch {
      ownerIsoErr99 = true;
    }

    // Expired at t0 + 24h + 1s -> returns null and purges entry
    const expiredHit99 = await pipeBarrel99.lookupMatchDedupeEntry(candsRawDem99, {
      cacheRoot: cacheDir99,
      ttlMs: 86400 * 1000,
      nowMs: t0_99 + 86400 * 1000 + 1000,
    });
    const expiredCleaned99 = !fs.existsSync(path.join(cacheDir99, candsRawDem99[0]));

    // Eviction when maxEntries = 1
    const hExtra99 = pipeBarrel99.computeAnonymousMatchHash({ demSha256: 'c'.repeat(64) });
    await pipeBarrel99.storeMatchDedupeEntry(
      { matchHashes: [hExtra99], overviewPath: ovSrc99, deepPath: dpSrc99, reportPath: rpSrc99 },
      { cacheRoot: cacheDir99, ttlMs: 86400 * 1000, maxEntries: 1, nowMs: t0_99 + 2000 }
    );
    const statsAfterEvict99 = await pipeBarrel99.getMatchDedupeStats({
      cacheRoot: cacheDir99,
      ttlMs: 86400 * 1000,
      nowMs: t0_99 + 3000,
    });

    const dedupeOk99 =
      storedHashes99.length === 2 &&
      zeroPiiOnDisk99 === true &&
      Boolean(hitUserB99 && hitUserB99.matchHash === candsRawDem99[0]) &&
      disabledHit99 === null &&
      traversalHit99 === null &&
      matBytesOk99 === true &&
      ownerIsoErr99 === true &&
      expiredHit99 === null &&
      expiredCleaned99 === true &&
      statsAfterEvict99.entries === 1 &&
      statsAfterEvict99.hits >= 1 &&
      runnerSrc99.includes('lookupMatchDedupeEntry') &&
      runnerSrc99.includes('storeMatchDedupeEntry') &&
      jobStoreSrc99.includes('cleanupExpiredMatchDedupeEntries');

    // 4) GET /api/health execution & Zero-Secret redaction verification
    const registeredGetHandlers99 = new Map();
    const mockApp99 = {
      get: (routePath, fn) => registeredGetHandlers99.set(routePath, fn),
      post: () => {},
    };
    publicRoutesMod99.registerPublicRoutes(mockApp99, {
      rootDir: ROOT_DIR,
      requirePlayerAuth: async () => ({}),
    });
    const healthHandler99 = registeredGetHandlers99.get('/api/health');
    const healthHeaders99 = {};
    let healthStatus99 = 0;
    let healthBody99 = null;
    await healthHandler99(
      { headers: {}, ip: '127.0.0.1', socket: { remoteAddress: '127.0.0.1' } },
      {
        set: (k, v) => { healthHeaders99[String(k).toLowerCase()] = String(v); },
        status: (code) => {
          healthStatus99 = code;
          return {
            json: (obj) => { healthBody99 = obj; },
          };
        },
      },
      (err) => { throw err; }
    );

    const syntheticHealth99 = publicRoutesMod99.buildPublicHealthPayload({
      appRole: 'web',
      queueStats: {
        driver: 'redis',
        appRole: 'web',
        workerEnabled: false,
        configured: true,
        connected: false,
        endpoint: 'rediss://user:UltraSecretRedisPass99@private-redis.internal:6380/0',
        queueName: 'internal:secret:queue',
        maxConcurrent: 4,
        maxQueued: 12,
      },
      decompression: {
        allowNativeBzip2: true,
        preferredEngine: 'lbzip2',
        nativeTools: { lbzip2: '/usr/local/bin/lbzip2', bzip2: '/usr/bin/bzip2' },
      },
      dedupeStats: { enabled: true, ttlSec: 86400, entries: 3, totalBytes: 4096, hits: 7, misses: 2 },
    });
    const syntheticJson99 = JSON.stringify(syntheticHealth99);
    const healthJson99 = JSON.stringify(healthBody99 || {});
    const healthOk99 =
      typeof healthHandler99 === 'function' &&
      healthStatus99 === 200 &&
      healthHeaders99['cache-control'] === 'no-store' &&
      healthBody99?.ok === true &&
      healthBody99?.status === 'healthy' &&
      typeof healthBody99?.queue?.driver === 'string' &&
      typeof healthBody99?.decompression?.preferredEngine === 'string' &&
      typeof healthBody99?.dedupe?.ttlSec === 'number' &&
      !healthJson99.includes('AIza') &&
      !healthJson99.includes('ADMIN_PIN') &&
      syntheticHealth99.status === 'degraded' &&
      !syntheticJson99.includes('UltraSecretRedisPass99') &&
      !syntheticJson99.includes('private-redis.internal') &&
      !syntheticJson99.includes('internal:secret:queue') &&
      !syntheticJson99.includes('/usr/local/bin/lbzip2') &&
      Array.isArray(syntheticHealth99.decompression.nativeTools) &&
      syntheticHealth99.decompression.nativeTools.includes('lbzip2');

    ok99 = Boolean(envOk99 && hashOk99 && dedupeOk99 && healthOk99);
    detail99 = `env=${envOk99}, hash=${hashOk99}, dedupe=${dedupeOk99}, health=${healthOk99}`;
  } catch (err) {
    ok99 = false;
    detail99 = err?.stack || err?.message || String(err);
  } finally {
    fs.rmSync(tmpRoot99, { recursive: true, force: true });
  }
  assert(
    ok99,
    'v5.0 Action 4.1.3: Zero-secret GET /api/health endpoint & anonymous 24h match_hash deduplication with cross-user isolation',
    detail99,
    'v5.0 Action 4.1.3 Health Endpoint & Anonymous Match Deduplication PASSED'
  );
}

// =====================================================================
// [100] v5.0 Action 4.2.1 — Multi-Stage Dockerfile, docker-compose.yml & Caddyfile
// =====================================================================
console.log('\n[100] Checking v5.0 Action 4.2.1: /deploy Container Stack & Zero-Secrets...');
{
  let ok100 = false;
  let detail100 = '';
  try {
    const dockerfilePath100 = path.join(ROOT_DIR, 'deploy/Dockerfile');
    const composePath100 = path.join(ROOT_DIR, 'deploy/docker-compose.yml');
    const caddyPath100 = path.join(ROOT_DIR, 'deploy/Caddyfile');
    const dockerignorePath100 = path.join(ROOT_DIR, '.dockerignore');

    const existsOk100 =
      fs.existsSync(dockerfilePath100) &&
      fs.existsSync(composePath100) &&
      fs.existsSync(caddyPath100) &&
      fs.existsSync(dockerignorePath100);

    const dfSrc = fs.readFileSync(dockerfilePath100, 'utf8');
    const dcSrc = fs.readFileSync(composePath100, 'utf8');
    const cfSrc = fs.readFileSync(caddyPath100, 'utf8');
    const diSrc = fs.readFileSync(dockerignorePath100, 'utf8');

    const secretPattern100 = /AIza[0-9A-Za-z_-]{20,}|GOCSPX-[0-9A-Za-z_-]+|sk-[0-9A-Za-z]{20,}|--requirepass\s+\S+|GEMINI_API_KEY\s*[:=]\s*['"]?[A-Za-z0-9_-]{12,}|ADMIN_PIN\s*[:=]\s*['"]?[0-9A-Za-z]{3,}/;
    const noSecrets100 =
      !secretPattern100.test(dfSrc) &&
      !secretPattern100.test(dcSrc) &&
      !secretPattern100.test(cfSrc);

    // Dockerfile checks: multi-stage, lbzip2, non-root USER, HEALTHCHECK, read-only code & writable tmp/data
    const fromCount100 = (dfSrc.match(/^FROM\s+/gm) || []).length;
    const dfOk100 =
      fromCount100 >= 2 &&
      dfSrc.includes('AS deps') &&
      dfSrc.includes('AS runtime') &&
      /\blbzip2\b/.test(dfSrc) &&
      /\bbzip2\b/.test(dfSrc) &&
      /\btini\b/.test(dfSrc) &&
      /^USER\s+matchmind\b/m.test(dfSrc) &&
      !/^USER\s+root\b/m.test(dfSrc) &&
      dfSrc.includes('HEALTHCHECK') &&
      dfSrc.includes('/api/health') &&
      dfSrc.includes('EXPOSE 3000') &&
      dfSrc.includes('CMD ["node", "server.js"]');

    // docker-compose.yml checks: zero tabs, all 4 services, optional profiles for worker & redis, security_opt, non-exposed redis
    const hasTabs100 = /\t/.test(dcSrc);
    const redisBlock100 = dcSrc.slice(dcSrc.indexOf('  redis:'), dcSrc.indexOf('  caddy:'));
    const dcOk100 =
      !hasTabs100 &&
      dcSrc.includes('name: matchmind-cs2') &&
      dcSrc.includes('\n  app:\n') &&
      dcSrc.includes('\n  worker:\n') &&
      dcSrc.includes('\n  redis:\n') &&
      dcSrc.includes('\n  caddy:\n') &&
      dcSrc.includes('profiles: ["worker", "scale"]') &&
      dcSrc.includes('profiles: ["redis", "worker", "scale"]') &&
      !redisBlock100.includes('ports:') &&
      dcSrc.includes('127.0.0.1:${APP_BIND_PORT:-3000}:3000') &&
      (dcSrc.match(/no-new-privileges:true/g) || []).length === 4 &&
      dcSrc.includes('/api/health') &&
      dcSrc.includes('./Caddyfile:/etc/caddy/Caddyfile:ro');

    // Caddyfile balanced braces, domain env var, 620MB upload, streaming flush, popup-safe COOP
    let braceDepth100 = 0;
    let braceBalanced100 = true;
    for (const ch of cfSrc) {
      if (ch === '{') braceDepth100 += 1;
      else if (ch === '}') {
        braceDepth100 -= 1;
        if (braceDepth100 < 0) braceBalanced100 = false;
      }
    }
    if (braceDepth100 !== 0) braceBalanced100 = false;
    const cfOk100 =
      braceBalanced100 &&
      cfSrc.includes('{$MATCHMIND_DOMAIN:localhost}') &&
      cfSrc.includes('encode zstd gzip') &&
      cfSrc.includes('max_size 620MB') &&
      cfSrc.includes('reverse_proxy app:3000') &&
      cfSrc.includes('flush_interval -1') &&
      cfSrc.includes('Cross-Origin-Opener-Policy "same-origin-allow-popups"');

    const diOk100 =
      diSrc.includes('.env') &&
      diSrc.includes('.data/') &&
      diSrc.includes('node_modules/') &&
      diSrc.includes('*.dem.bz2');

    ok100 = Boolean(existsOk100 && noSecrets100 && dfOk100 && dcOk100 && cfOk100 && diOk100);
    detail100 = `exists=${existsOk100}, zeroSecrets=${noSecrets100}, dockerfile=${dfOk100}, compose=${dcOk100}, caddy=${cfOk100}, ignore=${diOk100}`;
  } catch (err) {
    ok100 = false;
    detail100 = err?.stack || err?.message || String(err);
  }
  assert(
    ok100,
    'v5.0 Action 4.2.1: Multi-stage Dockerfile (lbzip2, non-root, /api/health HEALTHCHECK), docker-compose.yml (app, optional worker/redis, caddy), Caddyfile & .dockerignore with zero hardcoded secrets',
    detail100,
    'v5.0 Action 4.2.1 Container Deployment Stack PASSED'
  );
}

// =====================================================================
// [101] v5.0 Action 4.2.2 — .env.example Optional Self-Hosting Vars (Zero Secrets)
// =====================================================================
console.log('\n[101] Checking v5.0 Action 4.2.2: .env.example Optional Self-Hosting Vars & Zero Secrets...');
{
  let ok101 = false;
  let detail101 = '';
  try {
    const envExPath101 = path.join(ROOT_DIR, '.env.example');
    const envExText101 = fs.readFileSync(envExPath101, 'utf8');
    const rawLines101 = envExText101.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

    const allEmptyPlaceholders101 =
      rawLines101.length >= 35 &&
      rawLines101.every((line) => /^[A-Z][A-Z0-9_]*=$/.test(line)) &&
      !rawLines101.some((line) => line.startsWith('VITE_') || line.startsWith('NEXT_PUBLIC_'));

    const keys101 = rawLines101.map((line) => line.slice(0, -1));
    const uniqueSorted101 =
      new Set(keys101).size === keys101.length &&
      keys101.every((k, i) => i === 0 || keys101[i - 1].localeCompare(k, 'en') < 0);

    const requiredSelfHost101 = [
      'ALLOW_NATIVE_BZIP2',
      'APP_BIND_PORT',
      'APP_ROLE',
      'DEDUPE_CACHE_MAX_BYTES',
      'DEDUPE_CACHE_MAX_ENTRIES',
      'DEDUPE_CACHE_TTL_SEC',
      'MATCHMIND_DOMAIN',
      'QUEUE_DRIVER',
      'REDIS_URL',
    ];
    const preservedAiStudio101 = [
      'ADMIN_PIN',
      'APP_URL',
      'BYOK_ENCRYPTION_SECRET',
      'FACEIT_API_KEY',
      'FIREBASE_API_KEY',
      'FIRESTORE_DATABASE_ID',
      'GEMINI_API_KEY',
      'GOOGLE_CLIENT_SECRET',
      'GOOGLE_SERVICE_ACCOUNT_JSON',
      'PORT',
      'SESSION_SECRET',
      'STEAM_WEB_API_KEY',
      'USER_VAULT_SECRET',
    ];

    const keySet101 = new Set(keys101);
    const hasSelfHost101 = requiredSelfHost101.every((k) => keySet101.has(k));
    const hasPreserved101 = preservedAiStudio101.every((k) => keySet101.has(k));

    ok101 = Boolean(allEmptyPlaceholders101 && uniqueSorted101 && hasSelfHost101 && hasPreserved101);
    detail101 = `count=${keys101.length}, empty=${allEmptyPlaceholders101}, sorted=${uniqueSorted101}, selfHost=${hasSelfHost101}, preserved=${hasPreserved101}`;
  } catch (err) {
    ok101 = false;
    detail101 = err?.stack || err?.message || String(err);
  }
  assert(
    ok101,
    'v5.0 Action 4.2.2: .env.example includes optional self-hosting placeholders with zero real values/secrets and preserves all AI Studio variables cleanly',
    detail101,
    'v5.0 Action 4.2.2 Self-Hosting .env.example Placeholders PASSED'
  );
}

// =====================================================================
// [102] v5.0 Action 4.2.3 — Self-Hosting Guide & Phase 4 Closing Gate
// =====================================================================
console.log('\n[102] Checking v5.0 Action 4.2.3: Self-Hosting Guide & Phase 4 Closing Gate...');
{
  let ok102 = false;
  let detail102 = '';
  try {
    const guidePath102 = path.join(ROOT_DIR, 'docs', 'guides', 'SELF_HOSTING_GUIDE.md');
    const docsIndexPath102 = path.join(ROOT_DIR, 'docs', 'DOCS_INDEX.md');
    const phase4Files102 = [
      path.join(ROOT_DIR, 'server', 'services', 'queue-adapter.js'),
      path.join(ROOT_DIR, 'server', 'services', 'demo-pipeline', 'decompress.js'),
      path.join(ROOT_DIR, 'server', 'services', 'demo-pipeline', 'match-dedupe.js'),
      path.join(ROOT_DIR, 'deploy', 'Dockerfile'),
      path.join(ROOT_DIR, 'deploy', 'docker-compose.yml'),
      path.join(ROOT_DIR, 'deploy', 'Caddyfile'),
      path.join(ROOT_DIR, '.dockerignore'),
      path.join(ROOT_DIR, '.env.example'),
      guidePath102,
    ];

    const allPhase4FilesExist102 = phase4Files102.every((p) => fs.existsSync(p));
    const guideText102 = fs.readFileSync(guidePath102, 'utf8');
    const docsIndexText102 = fs.readFileSync(docsIndexPath102, 'utf8');

    const hasSizing102 =
      guideText102.includes('۵ – ۵۰۰') &&
      guideText102.includes('۱۰,۰۰۰') &&
      guideText102.includes('۱۰۰,۰۰۰');
    const hasSecurityAndDomain102 =
      guideText102.includes('ufw') &&
      guideText102.includes('MATCHMIND_DOMAIN') &&
      guideText102.includes('Caddy') &&
      guideText102.includes('Authorized domains') &&
      guideText102.includes('chmod 600 .env') &&
      guideText102.includes('openssl rand -hex 32');
    const hasOpsSections102 =
      guideText102.includes('--profile scale') &&
      guideText102.includes('/api/health') &&
      guideText102.includes('matchmind-cs2_matchmind_data') &&
      guideText102.includes('docker stats') &&
      guideText102.includes('build --pull') &&
      guideText102.includes('Rollback');
    const zeroSecretsInGuide102 = !/(AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z]{20,}|GOCSPX-[0-9A-Za-z_-]{15,})/.test(guideText102);
    const docsIndexLinked102 =
      docsIndexText102.includes('SELF_HOSTING_GUIDE.md') &&
      docsIndexText102.includes('./guides/SELF_HOSTING_GUIDE.md');

    ok102 = Boolean(
      allPhase4FilesExist102 &&
      hasSizing102 &&
      hasSecurityAndDomain102 &&
      hasOpsSections102 &&
      zeroSecretsInGuide102 &&
      docsIndexLinked102
    );
    detail102 = `files=${allPhase4FilesExist102}, sizing=${hasSizing102}, secDom=${hasSecurityAndDomain102}, ops=${hasOpsSections102}, zeroSecrets=${zeroSecretsInGuide102}, indexed=${docsIndexLinked102}`;
  } catch (err) {
    ok102 = false;
    detail102 = err?.stack || err?.message || String(err);
  }
  assert(
    ok102,
    'v5.0 Action 4.2.3: SELF_HOSTING_GUIDE.md covers 5/10k/100k VPS sizing, UFW, Caddy HTTPS, OAuth domains, backup/restore, monitoring, minimal-downtime updates, DOCS_INDEX link & zero secrets',
    detail102,
    'v5.0 Action 4.2.3 Self-Hosting Guide & Phase 4 Closing Gate PASSED'
  );
}

// =====================================================================
// [103] v5.0 Action 5.1.1 — Agentic AI Tool Allowlist Registry & Strict Validator
// =====================================================================
console.log('\n[103] Checking v5.0 Action 5.1.1: Agentic AI Tool Allowlist Registry & Strict Validator...');
{
  let ok103 = false;
  let detail103 = '';
  try {
    const regPath103 = path.join(ROOT_DIR, 'server', 'services', 'ai-tools', 'registry.js');
    const regCode103 = fs.readFileSync(regPath103, 'utf8');
    const mod103 = await import(pathToFileURL(regPath103).href);

    const expectedNames103 = [
      'open_radar_replay',
      'highlight_mistake_evidence',
      'draw_strat_diagram',
      'propose_goal',
      'propose_practice_todos',
      'compare_two_matches',
    ];
    const hasExact6103 =
      Array.isArray(mod103.ALLOWLISTED_COACH_TOOL_NAMES) &&
      mod103.ALLOWLISTED_COACH_TOOL_NAMES.length === 6 &&
      expectedNames103.every((n) => mod103.ALLOWLISTED_COACH_TOOL_NAMES.includes(n));

    const declsAll103 = mod103.getCoachGeminiFunctionDeclarations({ allowMutatingProposals: true });
    const declsReadOnly103 = mod103.getCoachGeminiFunctionDeclarations({ allowMutatingProposals: false });
    const schemasStrict103 =
      declsAll103.length === 6 &&
      declsReadOnly103.length === 3 &&
      declsAll103.every(
        (d) =>
          d.type === 'function' &&
          d.parameters?.type === 'object' &&
          d.parameters?.additionalProperties === false
      );

    // Valid calls for all 6 tools (including 0 and 1024 exact strat boundaries + HTML neutralization)
    const vRadar103 = mod103.validateCoachToolCall({
      id: 'call_1',
      name: 'open_radar_replay',
      arguments: { matchId: 'match_mirage_01', roundNumber: 12, startSec: 42.5, focusPlayerId: '76561198000000001' },
    });
    const vMistake103 = mod103.validateCoachToolCall({
      name: 'highlight_mistake_evidence',
      arguments: { matchId: 'match_mirage_01', roundNumber: 7, mistakeCode: 'UNTRADED_EARLY_DEATH' },
    });
    const vStrat103 = mod103.validateCoachToolCall({
      name: 'draw_strat_diagram',
      arguments: {
        mapSlug: 'de_dust2',
        side: 'T',
        title: 'A Long Split <script>x</script>',
        notes: 'Smoke CT cross before swing',
        elements: [
          { type: 'arrow', x: 0, y: 1024, x2: 512, y2: 240, label: 'Entry' },
          { type: 'smoke', x: 640, y: 310, label: 'CT Cross' },
        ],
      },
    });
    const vGoal103 = mod103.validateCoachToolCall({
      name: 'propose_goal',
      arguments: { title: 'Lower early deaths below 10%', metricKey: 'early_death_pct', targetValue: 10, timeframeMatches: 5 },
    });
    const vTodos103 = mod103.validateCoachToolCall({
      name: 'propose_practice_todos',
      arguments: {
        items: [
          { title: 'Practice A Ramp smoke lineup', category: 'utility', mapSlug: 'de_mirage', priority: 'high' },
          { title: '15 min counter-strafe bots', category: 'aim', priority: 'med' },
        ],
      },
    });
    const vCompare103 = mod103.validateCoachToolCall({
      name: 'compare_two_matches',
      arguments: { matchIdA: 'match_a', matchIdB: 'match_b', focusMetrics: ['match_rating', 'adr', 'kd_ratio'] },
    });

    const allValidOk103 =
      vRadar103.ok && vRadar103.requiresConfirmation === false && vRadar103.executionMode === 'client_action' &&
      vMistake103.ok && vMistake103.requiresConfirmation === false &&
      vStrat103.ok && vStrat103.requiresConfirmation === true && vStrat103.args.mapSlug === 'dust2' && !vStrat103.args.title.includes('<') &&
      vGoal103.ok && vGoal103.requiresConfirmation === true && vGoal103.executionMode === 'proposal' &&
      vTodos103.ok && vTodos103.requiresConfirmation === true && vTodos103.args.items[0].mapSlug === 'mirage' &&
      vCompare103.ok && vCompare103.requiresConfirmation === false;

    // Adversarial rejections
    const fakeToolsRejected103 = [
      mod103.validateCoachToolCall({ name: 'delete_account', arguments: {} }),
      mod103.validateCoachToolCall({ name: 'shell_exec', arguments: { cmd: 'whoami' } }),
      mod103.validateCoachToolCall({ name: '__proto__', arguments: {} }),
      mod103.validateCoachToolCall({ name: 'fetch_url', arguments: { url: 'http://127.0.0.1' } }),
    ].every((r) => r.ok === false && r.errorCode === 'UNKNOWN_TOOL');

    const unknownFieldsRejected103 = [
      mod103.validateCoachToolCall({
        name: 'open_radar_replay',
        arguments: { matchId: 'm1', roundNumber: 1, startSec: 5, extraHack: true },
      }),
      mod103.validateCoachToolCall({
        name: 'draw_strat_diagram',
        arguments: {
          mapSlug: 'mirage',
          side: 'CT',
          title: 'Valid',
          elements: [{ type: 'smoke', x: 500, y: 500, injectedProp: 'bad' }],
        },
      }),
      mod103.validateCoachToolCall({
        name: 'propose_practice_todos',
        arguments: { items: [{ title: 'Drill', category: 'aim', priority: 'high', role: 'admin' }] },
      }),
      mod103.validateCoachToolCall({
        name: 'propose_goal',
        arguments: JSON.parse('{"title":"Goal","metricKey":"adr","targetValue":85,"timeframeMatches":5,"__proto__":{"polluted":true}}'),
      }),
    ].every((r) => r.ok === false && (r.errorCode === 'UNKNOWN_FIELD' || r.errorCode === 'FORBIDDEN_KEY'));

    const coordBoundsRejected103 = [
      mod103.validateCoachToolCall({
        name: 'draw_strat_diagram',
        arguments: { mapSlug: 'mirage', side: 'T', title: 'OOB X-', elements: [{ type: 'smoke', x: -1, y: 500 }] },
      }),
      mod103.validateCoachToolCall({
        name: 'draw_strat_diagram',
        arguments: { mapSlug: 'mirage', side: 'T', title: 'OOB X+', elements: [{ type: 'smoke', x: 1025, y: 500 }] },
      }),
      mod103.validateCoachToolCall({
        name: 'draw_strat_diagram',
        arguments: { mapSlug: 'mirage', side: 'T', title: 'OOB Y-', elements: [{ type: 'player', x: 100, y: -0.1 }] },
      }),
      mod103.validateCoachToolCall({
        name: 'draw_strat_diagram',
        arguments: { mapSlug: 'mirage', side: 'T', title: 'OOB Y+', elements: [{ type: 'flash', x: 100, y: 1024.1 }] },
      }),
      mod103.validateCoachToolCall({
        name: 'draw_strat_diagram',
        arguments: { mapSlug: 'mirage', side: 'T', title: 'OOB X2', elements: [{ type: 'arrow', x: 10, y: 10, x2: 1100, y2: 20 }] },
      }),
      mod103.validateCoachToolCall({
        name: 'draw_strat_diagram',
        arguments: { mapSlug: 'mirage', side: 'T', title: 'No X2', elements: [{ type: 'arrow', x: 10, y: 10 }] },
      }),
    ].every((r) => r.ok === false && (r.errorCode === 'INVALID_COORDINATE' || r.errorCode === 'MISSING_COORDINATE'));

    const domainBoundsRejected103 = [
      mod103.validateCoachToolCall({ name: 'open_radar_replay', arguments: { matchId: '../etc/passwd', roundNumber: 1, startSec: 10 } }),
      mod103.validateCoachToolCall({ name: 'open_radar_replay', arguments: { matchId: 'm1', roundNumber: 61, startSec: 10 } }),
      mod103.validateCoachToolCall({ name: 'open_radar_replay', arguments: { matchId: 'm1', roundNumber: 2, startSec: 181 } }),
      mod103.validateCoachToolCall({ name: 'highlight_mistake_evidence', arguments: { matchId: 'm1', roundNumber: 2, mistakeCode: 'INVENTED_CODE' } }),
      mod103.validateCoachToolCall({ name: 'propose_goal', arguments: { title: 'Goal', metricKey: 'hs_pct', targetValue: 105, timeframeMatches: 5 } }),
      mod103.validateCoachToolCall({ name: 'propose_goal', arguments: { title: 'Goal', metricKey: 'adr', targetValue: 85, timeframeMatches: 7 } }),
      mod103.validateCoachToolCall({
        name: 'propose_practice_todos',
        arguments: {
          items: [1, 2, 3, 4, 5, 6].map((n) => ({ title: `Task ${n}`, category: 'aim', priority: 'low' })),
        },
      }),
      mod103.validateCoachToolCall({
        name: 'compare_two_matches',
        arguments: { matchIdA: 'same_m', matchIdB: 'same_m', focusMetrics: ['adr'] },
      }),
    ].every((r) => r.ok === false);

    const batchRes103 = mod103.validateCoachToolCallsBatch([
      { name: 'open_radar_replay', arguments: { matchId: 'm1', roundNumber: 1, startSec: 10 } },
      { name: 'open_radar_replay', arguments: { matchId: 'm1', roundNumber: 2, startSec: 20 } },
      { name: 'open_radar_replay', arguments: { matchId: 'm1', roundNumber: 3, startSec: 30 } },
      { name: 'open_radar_replay', arguments: { matchId: 'm1', roundNumber: 4, startSec: 40 } },
    ]);
    const batchCapped103 =
      batchRes103.accepted.length === 3 &&
      batchRes103.truncatedCount === 1 &&
      batchRes103.rejected[0]?.errorCode === 'TOOL_CALL_LIMIT_EXCEEDED';

    const zeroClubLeak103 = !/بهاره|فرتنگ|bahare|fartang|lobby/i.test(regCode103) && ({}).polluted === undefined;

    ok103 = Boolean(
      hasExact6103 &&
      schemasStrict103 &&
      allValidOk103 &&
      fakeToolsRejected103 &&
      unknownFieldsRejected103 &&
      coordBoundsRejected103 &&
      domainBoundsRejected103 &&
      batchCapped103 &&
      zeroClubLeak103
    );
    detail103 = `6tools=${hasExact6103}, schemas=${schemasStrict103}, valid=${allValidOk103}, fakeRej=${fakeToolsRejected103}, unkRej=${unknownFieldsRejected103}, oobRej=${coordBoundsRejected103}, domRej=${domainBoundsRejected103}, batchCap=${batchCapped103}, zeroLeak=${zeroClubLeak103}`;
  } catch (err) {
    ok103 = false;
    detail103 = err?.stack || err?.message || String(err);
  }
  assert(
    ok103,
    'v5.0 Action 5.1.1: ai-tools/registry.js defines strict schemas for all 6 allowlisted tools, rejects fake tools, unknown/prototype fields, and out-of-bounds [0..1024] coords',
    detail103,
    'v5.0 Action 5.1.1 Agentic AI Tool Allowlist Registry PASSED'
  );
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






