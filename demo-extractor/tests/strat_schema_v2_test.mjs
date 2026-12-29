#!/usr/bin/env node
/**
 * MatchMind CS2 — v6.0 Phase 5 Action 5.1.1 Strat Board Schema v2 Contract Test
 *
 * Validates:
 *   1. JSON Schema Draft 2020-12 integrity & zero broken $ref pointers
 *   2. Exact parity of map slugs, mistake codes, canvas bounds & max bytes across
 *      strat.schema.v2.json, strat_schema_v2.mjs, ACTIVE_DUTY_MAPS, MISTAKE_CODES,
 *      server/services/ai-tools/registry.js, and server/services/sheets-store/strats.js
 *   3. Positive validation of rich v2 documents: solo (single-level de_mirage with all 5 layers)
 *      and club (multi-level de_nuke with upper/lower, 5v5 roles, bomb & author)
 *   4. Backward-compatible positive validation of all 3 real v1 document shapes
 *      (strat-board.js v1 + Before/After, CS2 Data/strats.json personal v1, /api/lobby/strats club v1)
 *   5. Negative schema & semantic rejections (bounds, enums, solo/club leak, map mismatch,
 *      single-level lower, dangling timing target, duplicate IDs, token side mismatch,
 *      prototype pollution, unknown keys, oversize payload, invalid version)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_STRAT_LAYER_VISIBILITY,
  STRAT_CLUB_ROLES,
  STRAT_COMPARE_MODES_V2,
  STRAT_LAYER_KEYS,
  STRAT_LIMITS,
  STRAT_MISTAKE_CODES,
  STRAT_MULTI_LEVEL_MAP_SLUGS,
  STRAT_PHASE_DEFAULT_OFFSETS_SEC,
  STRAT_SCHEMA_V2_VERSION,
  STRAT_SCOPES,
  STRAT_SUPPORTED_MAP_SLUGS,
  STRAT_TIMING_PHASES,
  createEmptyStratLayersV2,
  detectStratSchemaVersion,
  validateStratSemanticInvariants,
} from '../strat_schema_v2.mjs';
import { ACTIVE_DUTY_MAPS } from '../../public/js/core/maps-meta.js';
import { MISTAKE_CODES } from '../../server/services/demo-insights/mistakes.js';
import { STRAT_CANVAS_MAX, STRAT_CANVAS_MIN } from '../../server/services/ai-tools/registry.js';
import { CLUB_STRAT_MAX_BYTES, CLUB_STRAT_VALID_MAPS, normalizeClubStratPayload } from '../../server/services/sheets-store/strats.js';
import { STRAT_CANVAS_SIZE, STRAT_COMPARE_MODES, normalizeStratDocument } from '../../public/js/components/strat-board.js';
import { validateAgainstSchema } from './v4_metrics_harness_test.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

export const STRAT_SCHEMA_V2_PATH = path.join(
  ROOT_DIR,
  'demo-extractor',
  'data',
  'strat_board',
  'strat.schema.v2.json'
);

function collectBrokenRefs(schema, name = 'strat.schema.v2.json') {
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

export function validateStratDocumentV2OrV1(doc, schema) {
  const schemaErrors = validateAgainstSchema(schema, schema, doc, '$');
  const semanticErrors = validateStratSemanticInvariants(doc);
  return [...schemaErrors, ...semanticErrors];
}

function buildSampleV2SoloMirageDoc() {
  return {
    schema_version: STRAT_SCHEMA_V2_VERSION,
    id: 'strat_v2_solo_mirage_a',
    scope: 'solo',
    title: 'Mirage A Default Anti-Rush',
    slug: 'mirage',
    map: 'de_mirage',
    level: 'upper',
    side: 'CT',
    source_context: {
      source_page: 'replay_2d',
      matchId: 'match_mirage_001',
      roundNumber: 14,
      tick: 84210,
      sec: 28.5,
      mistakeCode: 'UNTRADED_EARLY_DEATH',
      criticalMomentId: 'cm_r14_84210',
      focusPlayerId: '76561198000000001',
      callout: 'Connector',
      teamSide: 'CT',
    },
    compare_mode: 'overlay',
    is_coach_draft: true,
    layers: {
      actual: [
        {
          id: 'act_tok_1',
          kind: 'token',
          label: 'CT1',
          side: 'CT',
          x: 540,
          y: 520,
          level: 'upper',
          yaw_deg: -135,
          player_label: 'You',
        },
        {
          id: 'act_arr_1',
          kind: 'arrow',
          points: [
            { x: 540, y: 520 },
            { x: 460, y: 560 },
          ],
          color: '#fb7185',
          level: 'upper',
        },
      ],
      suggested: [
        {
          id: 'sug_tok_1',
          kind: 'token',
          label: 'CT1',
          side: 'CT',
          x: 585,
          y: 495,
          level: 'upper',
          yaw_deg: -160,
        },
        {
          id: 'sug_arr_1',
          kind: 'arrow',
          points: [
            { x: 585, y: 495 },
            { x: 615, y: 445 },
          ],
          color: '#38bdf8',
          level: 'upper',
          phase: 'phase_2',
          offset_sec: 3,
          label: 'Fall back',
        },
        {
          id: 'sug_smk_1',
          kind: 'smoke',
          x: 420,
          y: 620,
          level: 'upper',
          radius: 28,
          phase: 'phase_1',
          offset_sec: 0,
        },
        {
          id: 'sug_txt_1',
          kind: 'text',
          text: 'Wait for trade',
          color: '#edf2f5',
          x: 610,
          y: 410,
          level: 'upper',
        },
      ],
      utility: [
        {
          id: 'util_vec_1',
          kind: 'utility_vector',
          grenade: 'smoke',
          origin: { x: 640, y: 460 },
          landing: { x: 420, y: 620 },
          radius: 32,
          level: 'upper',
          side: 'CT',
          phase: 'phase_1',
          offset_sec: 0,
          throw_style: 'jumpthrow',
          label: 'Ramp deep smoke',
        },
      ],
      sightlines: [
        {
          id: 'fov_1',
          kind: 'sightline_cone',
          position: { x: 585, y: 495 },
          angle_deg: 210,
          fov_deg: 38,
          length_px: 190,
          opacity: 0.28,
          level: 'upper',
          side: 'CT',
          color: '#38bdf8',
          label: 'Hold Ramp',
        },
      ],
      timing: [
        {
          id: 'tm_1',
          kind: 'timing_marker',
          phase: 'phase_2',
          offset_sec: 3,
          position: { x: 615, y: 445 },
          level: 'upper',
          side: 'CT',
          target_item_id: 'sug_arr_1',
          label: '+3s Reposition',
        },
      ],
    },
    layer_visibility: { ...DEFAULT_STRAT_LAYER_VISIBILITY },
    notes: 'Avoid solo dry swing on Ramp; use smoke and fall back behind Stairs for crossfire.',
    linked_todo_id: 'todo_mirage_ramp_01',
    tags: ['a-site', 'anti-rush', 'positioning'],
    createdAt: '2026-12-29T02:00:00.000Z',
    updatedAt: '2026-12-29T02:05:00.000Z',
  };
}

function buildSampleV2ClubNukeDoc() {
  return {
    schema_version: STRAT_SCHEMA_V2_VERSION,
    id: 'strat_v2_club_nuke_b_exec',
    scope: 'club',
    title: 'Nuke Secret to B Lower Split',
    slug: 'nuke',
    map: 'de_nuke',
    level: 'lower',
    side: 'T',
    source_context: null,
    layers: {
      actual: [],
      suggested: [
        {
          id: 'c_tok_1',
          kind: 'token',
          label: 'T1',
          side: 'T',
          x: 685,
          y: 620,
          level: 'lower',
          role: 'entry',
          is_bomb_carrier: false,
        },
        {
          id: 'c_tok_2',
          kind: 'token',
          label: 'T2',
          side: 'T',
          x: 695,
          y: 645,
          level: 'lower',
          role: 'support',
          is_bomb_carrier: true,
        },
        {
          id: 'c_tok_3',
          kind: 'token',
          label: 'T3',
          side: 'T',
          x: 520,
          y: 550,
          level: 'upper',
          role: 'lurk',
        },
        {
          id: 'c_bomb_1',
          kind: 'bomb',
          x: 560,
          y: 560,
          level: 'lower',
          state: 'planted',
        },
      ],
      utility: [
        {
          id: 'c_util_1',
          kind: 'utility_vector',
          grenade: 'smoke',
          origin: { x: 470, y: 695 },
          landing: { x: 640, y: 695 },
          radius: 36,
          level: 'upper',
          side: 'T',
          phase: 'phase_1',
          offset_sec: 0,
          throw_style: 'runthrow',
          label: 'Outside wall smoke',
        },
      ],
      sightlines: [
        {
          id: 'c_fov_1',
          kind: 'sightline_cone',
          position: { x: 560, y: 560 },
          angle_deg: 90,
          fov_deg: 55,
          length_px: 150,
          opacity: 0.3,
          level: 'lower',
          side: 'T',
          label: 'Hold Ramp post-plant',
        },
      ],
      timing: [
        {
          id: 'c_tm_1',
          kind: 'timing_marker',
          phase: 'phase_3',
          offset_sec: 6,
          position: { x: 610, y: 590 },
          level: 'lower',
          side: 'T',
          target_item_id: 'c_tok_1',
          role: 'entry',
          label: '+6s Contact B',
        },
      ],
    },
    notes: 'Upper lurk fakes Hut pressure while Secret drops lower.',
    author: {
      playerId: 'p_igl_01',
      name: 'IGL',
    },
    createdAt: '2026-12-29T02:10:00.000Z',
    updatedAt: '2026-12-29T02:10:00.000Z',
  };
}

export function runStratSchemaV2Tests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const schema = JSON.parse(fs.readFileSync(STRAT_SCHEMA_V2_PATH, 'utf8'));
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('\n=== MatchMind CS2 v6.0 — Strat Board Schema v2 Contract Test ===');

  // 1. $ref integrity & canonical constants parity
  const brokenRefs = collectBrokenRefs(schema);
  assert.equal(brokenRefs.length, 0, `Broken schema $refs: ${brokenRefs.join(', ')}`);

  const activeDutySlugs = ACTIVE_DUTY_MAPS.map((m) => m.slug).sort();
  assert.deepEqual([...STRAT_SUPPORTED_MAP_SLUGS].sort(), activeDutySlugs, 'STRAT_SUPPORTED_MAP_SLUGS must match ACTIVE_DUTY_MAPS');
  assert.deepEqual([...schema.$defs.mapSlug.enum].sort(), activeDutySlugs, 'Schema mapSlug enum must match ACTIVE_DUTY_MAPS');
  assert.deepEqual([...CLUB_STRAT_VALID_MAPS].sort(), activeDutySlugs, 'CLUB_STRAT_VALID_MAPS must match ACTIVE_DUTY_MAPS');
  assert.deepEqual([...STRAT_MISTAKE_CODES].sort(), [...MISTAKE_CODES].sort(), 'STRAT_MISTAKE_CODES must match MISTAKE_CODES');
  assert.deepEqual([...schema.$defs.mistakeCode.enum].sort(), [...MISTAKE_CODES].sort(), 'Schema mistakeCode enum must match MISTAKE_CODES');
  assert.deepEqual([...STRAT_COMPARE_MODES_V2], [...STRAT_COMPARE_MODES], 'STRAT_COMPARE_MODES_V2 must match strat-board.js');
  assert.equal(STRAT_LIMITS.canvasMin, STRAT_CANVAS_MIN, 'canvasMin must match registry.js');
  assert.equal(STRAT_LIMITS.canvasMax, STRAT_CANVAS_MAX, 'canvasMax must match registry.js');
  assert.equal(STRAT_LIMITS.canvasMax, STRAT_CANVAS_SIZE, 'canvasMax must match strat-board.js');
  assert.equal(STRAT_LIMITS.maxBytes, CLUB_STRAT_MAX_BYTES, 'maxBytes must match CLUB_STRAT_MAX_BYTES');
  assert.deepEqual([...STRAT_SCOPES], ['solo', 'club']);
  assert.deepEqual([...STRAT_LAYER_KEYS], ['actual', 'suggested', 'utility', 'sightlines', 'timing']);
  assert.deepEqual([...STRAT_TIMING_PHASES], ['phase_1', 'phase_2', 'phase_3']);
  assert.equal(STRAT_PHASE_DEFAULT_OFFSETS_SEC.phase_1, 0);
  assert.equal(STRAT_PHASE_DEFAULT_OFFSETS_SEC.phase_2, 3);
  assert.equal(STRAT_PHASE_DEFAULT_OFFSETS_SEC.phase_3, 6);
  assert.deepEqual([...STRAT_CLUB_ROLES], ['entry', 'support', 'awp', 'igl', 'lurk']);
  assert.deepEqual([...STRAT_MULTI_LEVEL_MAP_SLUGS].sort(), ['nuke', 'train', 'vertigo']);
  assert.deepEqual(createEmptyStratLayersV2(), {
    actual: [],
    suggested: [],
    utility: [],
    sightlines: [],
    timing: [],
  });
  pass('Schema $ref integrity and cross-module constant parity', `${Object.keys(schema.$defs).length} $defs, ${activeDutySlugs.length} maps, ${MISTAKE_CODES.length} mistake codes`);

  // 2. Positive v2 validation (solo single-level + club multi-level)
  const soloV2 = buildSampleV2SoloMirageDoc();
  assert.equal(detectStratSchemaVersion(soloV2), 'v2');
  const soloErrs = validateStratDocumentV2OrV1(soloV2, schema);
  assert.equal(soloErrs.length, 0, `v2 solo Mirage errors: ${soloErrs.join('; ')}`);

  const clubV2 = buildSampleV2ClubNukeDoc();
  assert.equal(detectStratSchemaVersion(clubV2), 'v2');
  const clubErrs = validateStratDocumentV2OrV1(clubV2, schema);
  assert.equal(clubErrs.length, 0, `v2 club Nuke errors: ${clubErrs.join('; ')}`);
  pass('Valid v2 solo (single-level Mirage, 5 layers) and club (multi-level Nuke, roles/bomb) documents pass');

  // 3. Backward compatibility with ALL 3 real v1 formats
  const v1BoardPlain = normalizeStratDocument({
    id: 'strat_legacy_1',
    title: 'Legacy Mirage A',
    slug: 'mirage',
    side: 'T',
    items: [
      { id: 'it_1', kind: 'token', label: 'T1', side: 'T', x: 320, y: 640, level: 'upper' },
      { id: 'it_2', kind: 'smoke', x: 512, y: 420, level: 'upper' },
    ],
    notes: 'Old saved board',
    updatedAt: '2026-10-01T12:00:00.000Z',
  });
  assert.equal(detectStratSchemaVersion(v1BoardPlain), 'v1_board');
  assert.deepEqual(validateStratDocumentV2OrV1(v1BoardPlain, schema), []);

  const v1BoardBA = normalizeStratDocument({
    id: 'strat_legacy_ba',
    title: 'Coach BA Preview',
    slug: 'inferno',
    side: 'CT',
    items: [
      { id: 'aft_1', kind: 'arrow', points: [{ x: 500, y: 400 }, { x: 600, y: 350 }], color: '#38bdf8', level: 'upper' },
    ],
    beforeItems: [
      { id: 'bef_1', kind: 'token', label: 'CT1', side: 'CT', x: 500, y: 400, level: 'upper' },
    ],
    compareMode: 'overlay',
    sourceContext: { source_page: 'replay_2d', matchId: 'm_1', roundNumber: 5, tick: 12000, callout: 'Banana' },
    isCoachDraft: true,
    notes: 'Hold safer angle',
    updatedAt: '2026-12-28T10:00:00.000Z',
  });
  assert.equal(detectStratSchemaVersion(v1BoardBA), 'v1_board');
  assert.deepEqual(validateStratDocumentV2OrV1(v1BoardBA, schema), []);

  const v1Personal = {
    id: 'p_strat_1',
    version: 1,
    source: 'personal',
    slug: 'dust2',
    map: 'de_dust2',
    side: 'T',
    level: 'upper',
    title: 'Long A Default',
    items: [
      { id: 'p_it_1', kind: 'flash', x: 700, y: 500, level: 'upper' },
      { id: 'p_it_2', kind: 'text', text: 'Pop flash', color: '#edf2f5', x: 700, y: 540, level: 'upper' },
    ],
    notes: 'Drive personal strat',
    createdAt: '2026-09-01T10:00:00.000Z',
    updatedAt: '2026-09-02T10:00:00.000Z',
  };
  assert.equal(detectStratSchemaVersion(v1Personal), 'v1_personal');
  assert.deepEqual(validateStratDocumentV2OrV1(v1Personal, schema), []);

  const v1Club = normalizeClubStratPayload(
    {
      id: 'clubstrat_legacy_1',
      slug: 'anubis',
      side: 'CT',
      title: 'B Mid Setup',
      items: [
        { id: 'cl_1', kind: 'token', label: 'CT2', side: 'CT', x: 400, y: 400, level: 'upper' },
      ],
      notes: 'Sheets club strat',
    },
    { authorPlayerId: 'p_1', authorName: 'Captain' }
  );
  assert.equal(detectStratSchemaVersion(v1Club), 'v1_club');
  assert.deepEqual(validateStratDocumentV2OrV1(v1Club, schema), []);
  pass('Full backward compatibility verified for all 3 v1 formats (board, board+Before/After, personal Drive, club Sheets)');

  // 4. Negative schema & semantic rejections
  const expectRejected = (mutator, label, base = buildSampleV2SoloMirageDoc) => {
    const doc = base();
    mutator(doc);
    const errs = validateStratDocumentV2OrV1(doc, schema);
    assert.ok(errs.length > 0, `Expected rejection for: ${label}`);
  };

  expectRejected((d) => { d.layers.utility[0].origin.x = -1; }, 'utility origin x < 0');
  expectRejected((d) => { d.layers.utility[0].landing.y = 1025; }, 'utility landing y > 1024');
  expectRejected((d) => { d.layers.utility[0].radius = 2; }, 'utility radius < 6');
  expectRejected((d) => { d.scope = 'public'; }, 'invalid scope enum');
  expectRejected((d) => { d.author = { playerId: 'p_1', name: 'Leak' }; }, 'club author metadata inside solo scope');
  expectRejected((d) => { d.map = 'de_inferno'; }, 'map/slug mismatch');
  expectRejected((d) => { d.level = 'lower'; }, 'document lower level on single-level map');
  expectRejected((d) => { d.layers.actual[0].level = 'lower'; }, 'element lower level on single-level map');
  expectRejected((d) => { d.source_context.mistakeCode = 'FAKE_MISTAKE'; }, 'non-allowlisted mistakeCode');
  expectRejected((d) => { d.source_context.roundNumber = 61; }, 'roundNumber > 60');
  expectRejected((d) => { d.source_context.tick = -10; }, 'tick < 0');
  expectRejected((d) => { d.layers.timing[0].target_item_id = 'does_not_exist'; }, 'dangling timing target_item_id');
  expectRejected((d) => { d.layers.suggested[0].id = d.layers.actual[0].id; }, 'duplicate element id across layers');
  expectRejected((d) => { d.layers.actual[0].side = 'T'; }, 'token side mismatch (CT1 with T)');
  expectRejected((d) => { d.layers.sightlines[0].fov_deg = 160; }, 'sightline fov_deg > 140');
  expectRejected((d) => { d.layers.sightlines[0].opacity = 0.99; }, 'sightline opacity > 0.9');
  expectRejected((d) => { d.compare_mode = 'split'; }, 'invalid compare_mode');
  expectRejected((d) => { d.layers.suggested[0].role = 'sniper'; }, 'invalid clubRole');
  expectRejected((d) => { d.unknownField = 123; }, 'unknown top-level field (additionalProperties: false)');
  expectRejected((d) => { d.schema_version = '3.0.0'; }, 'unsupported schema_version');
  expectRejected((d) => { d.notes = 'x'.repeat(601); }, 'notes length > 600');
  expectRejected((d) => { d.tags = Array.from({ length: 11 }, (_, i) => `tag_${i}`); }, 'tags count > 10');

  // Prototype pollution check
  const protoDoc = JSON.parse(
    JSON.stringify(buildSampleV2SoloMirageDoc()).replace('"notes":', '"__proto__":{"polluted":true},"notes":')
  );
  assert.ok(validateStratSemanticInvariants(protoDoc).some((e) => e.includes('prototype')));
  assert.equal(({}).polluted, undefined, 'Object.prototype must stay clean');

  // Oversize payload check (> 150 KB)
  const hugeDoc = buildSampleV2SoloMirageDoc();
  hugeDoc.layers.suggested = Array.from({ length: 190 }, (_, i) => ({
    id: `bulk_${i}`,
    kind: 'arrow',
    color: '#c8f36b',
    level: 'upper',
    points: Array.from({ length: 150 }, (__, j) => ({ x: (j * 6) % 1024, y: (i * 5) % 1024 })),
  }));
  assert.ok(validateStratSemanticInvariants(hugeDoc).some((e) => e.includes('exceeds limit')));
  pass('All 24 negative schema, isolation, bounds & prototype-pollution rejections enforced');

  // 5. Ensure unknown version returns clean rejection
  assert.equal(detectStratSchemaVersion({ foo: 'bar' }), 'unknown');
  assert.ok(validateStratDocumentV2OrV1({ foo: 'bar' }, schema).length > 0);
  pass('Unknown / unversioned payloads rejected cleanly');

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
    runStratSchemaV2Tests();
  } catch (err) {
    console.error('strat_schema_v2_test.mjs FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  }
}
