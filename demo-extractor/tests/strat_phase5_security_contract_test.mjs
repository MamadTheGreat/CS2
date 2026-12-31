#!/usr/bin/env node
/**
 * MatchMind CS2 — v6.0 Phase 5 Action 5.6.2
 * Dedicated Strat Board Security & Contract Suite:
 *   1. v1 -> v2 conversion & multi-layer migration integrity (idempotency, schema compliance, cleanup)
 *   2. [0..1024] coordinate, payload size, layer cap & prototype-pollution parity across Client/AI/Drive/Club
 *   3. Auto-Seeding end-to-end fidelity (real parsed fixture + multi-floor Nuke/Vertigo + XSS/OOB omission + return URL)
 *   4. Strict solo <-> club zero-leak isolation across Drive, Coach AI, Practice To-Do, Canvas PNG/SVG & server RBAC
 *   5. Service Worker >= v177 & zero object-prototype mutation
 *
 * Run standalone: node demo-extractor/tests/strat_phase5_security_contract_test.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildAiPairFromParsed } from '../node_pipeline.mjs';
import {
  STRAT_LIMITS as SCHEMA_LIMITS,
  STRAT_SCHEMA_V2_VERSION,
  detectStratSchemaVersion,
  validateStratSemanticInvariants,
} from '../strat_schema_v2.mjs';
import { validateStratDocumentV2OrV1, STRAT_SCHEMA_V2_PATH } from './strat_schema_v2_test.mjs';
import {
  STRAT_CANVAS_MAX,
  STRAT_CANVAS_MIN,
  applyCoachDraftToSuggestedLayer,
  buildPracticeTodoFromStrat,
  buildStratReplayReturnUrl,
  buildStratSceneFromReplayMoment,
  convertStratV1ToV2,
  createStratV2StateController,
  detectStratVersion,
  hasForbiddenStratKey,
  normalizeSourceContextV2,
  validateStratCoordinate,
  worldToStratRadarPoint,
} from '../../public/js/components/strat-board-state.js';
import {
  STRAT_LIMITS as BOARD_LIMITS,
  drawStratStateToCanvas2D,
  renderStratBoardSvgMarkup,
  validateStratImportPayload,
} from '../../public/js/components/strat-board.js';
import { normalizePersonalStratRecord } from '../../public/js/core/drive/drive-index.js';
import {
  CLUB_STRAT_MAX_ARROW_POINTS,
  CLUB_STRAT_MAX_BEFORE_ITEMS,
  CLUB_STRAT_MAX_BYTES,
  CLUB_STRAT_MAX_ITEMS,
  CLUB_STRAT_MAX_SIGHTLINE_ITEMS,
  CLUB_STRAT_MAX_TIMING_ITEMS,
  CLUB_STRAT_MAX_UTILITY_ITEMS,
  normalizeClubStratPayload,
  parseClubStratsFromSheetValues,
  serializeClubStratRow,
} from '../../server/services/sheets-store/strats.js';
import {
  MAX_STRAT_ELEMENTS,
  validateCoachToolCall,
} from '../../server/services/ai-tools/registry.js';
import {
  containsClubNameLeak,
  resolveCoachSpacePolicy,
  scrubClubLeaksInValue,
  validateCoachActionOwnershipAndScope,
} from '../../server/services/ai-tools/ownership-guard.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

function createRecorderCanvas2d() {
  const ops = [];
  const state = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    font: '12px sans-serif',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    dash: [],
  };
  const ctx = {
    get fillStyle() { return state.fillStyle; },
    set fillStyle(v) { state.fillStyle = v; },
    get strokeStyle() { return state.strokeStyle; },
    set strokeStyle(v) { state.strokeStyle = v; },
    get lineWidth() { return state.lineWidth; },
    set lineWidth(v) { state.lineWidth = v; },
    get lineCap() { return state.lineCap; },
    set lineCap(v) { state.lineCap = v; },
    get lineJoin() { return state.lineJoin; },
    set lineJoin(v) { state.lineJoin = v; },
    get globalAlpha() { return state.globalAlpha; },
    set globalAlpha(v) { state.globalAlpha = v; },
    get font() { return state.font; },
    set font(v) { state.font = v; },
    get textAlign() { return state.textAlign; },
    set textAlign(v) { state.textAlign = v; },
    get textBaseline() { return state.textBaseline; },
    set textBaseline(v) { state.textBaseline = v; },
    clearRect: () => {},
    fillRect: () => {},
    strokeRect: () => {},
    rect: () => {},
    roundRect: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    arc: () => {},
    arcTo: () => {},
    quadraticCurveTo: () => {},
    bezierCurveTo: () => {},
    clip: () => {},
    drawImage: () => {},
    fill: () => {},
    stroke: () => {},
    save: () => {},
    restore: () => {},
    translate: () => {},
    rotate: () => {},
    setLineDash: (d) => { state.dash = Array.isArray(d) ? [...d] : []; },
    fillText: (text, x, y) => ops.push({ op: 'fillText', text: String(text), x, y }),
    measureText: (txt) => ({ width: String(txt || '').length * 7 }),
  };
  return { ctx, ops };
}

function loadV4Fixture() {
  const raw = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'fixtures', 'v4_mechanics_replay_reference.parsed.json'), 'utf8')
  );
  if (raw.roundTickSideLookup && !(raw.roundTickSideLookup instanceof Map)) {
    raw.roundTickSideLookup = new Map(Object.entries(raw.roundTickSideLookup));
  }
  if (raw.roundTeamStartValues && !(raw.roundTeamStartValues instanceof Map)) {
    raw.roundTeamStartValues = new Map(Object.entries(raw.roundTeamStartValues));
  }
  return raw;
}

export async function runStratPhase5SecurityContractTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const schema = JSON.parse(fs.readFileSync(STRAT_SCHEMA_V2_PATH, 'utf8'));
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('\n=== MatchMind CS2 v6.0 — Phase 5 Security & Contract Suite (5.6.2) ===');

  // -------------------------------------------------------------------------
  // 1. v1 -> v2 Migration Integrity, Idempotency & Multi-Layer Club Sheets Round-Trip
  // -------------------------------------------------------------------------
  {
    const legacyV1BoardBeforeAfter = {
      schemaVersion: 1,
      id: 'legacy_ba_01',
      title: '<b>Mirage A Split</b>',
      slug: 'de_mirage',
      level: 'lower', // single-level map must coerce to upper
      side: 'T',
      compareMode: 'overlay',
      isCoachDraft: true,
      sourceContext: {
        source_page: 'replay_2d',
        matchId: 'match_mir_99',
        roundNumber: 8,
        tick: 24500,
        sec: 31.4,
        mistakeCode: 'UNTRADED_EARLY_DEATH',
        callout: 'A Ramp',
      },
      beforeItems: [
        { id: 'dup_1', kind: 'token', label: 'T1', side: 'CT', x: 300, y: 650, level: 'lower' }, // wrong side + lower deck
        { id: 'bef_smoke', kind: 'smoke', x: 410, y: 580, level: 'upper' },
      ],
      items: [
        { id: 'dup_1', kind: 'arrow', points: [{ x: 300, y: 650 }, { x: 420, y: 520 }], color: '#c8f36b', level: 'lower' },
        { id: 'sug_bomb', kind: 'bomb', state: 'planted', x: 480, y: 490, level: 'upper' },
      ],
      utilityItems: [
        { id: 'uv_1', kind: 'utility_vector', grenade: 'smoke', origin: { x: 250, y: 720 }, landing: { x: 430, y: 510 }, phase: 'phase_1', level: 'lower' },
      ],
      sightlineItems: [
        { id: 'sl_1', kind: 'sightline_cone', position: { x: 420, y: 520 }, angle_deg: -45, fov_deg: 40, length_px: 150, level: 'lower' },
      ],
      timingItems: [
        { id: 'tm_ok', kind: 'timing_marker', phase: 'phase_2', position: { x: 420, y: 520 }, target_item_id: 'bef_smoke', level: 'lower' },
        { id: 'tm_dangling', kind: 'timing_marker', phase: 'phase_3', position: { x: 480, y: 490 }, target_item_id: 'missing_target_id' },
      ],
      notes: '<script>alert(1)</script>Take CT spawn smoke first.',
      author: { playerId: 'p_club_admin', name: 'LeakName' },
      updatedAt: '2026-12-28T12:00:00.000Z',
    };

    assert.equal(detectStratVersion(legacyV1BoardBeforeAfter), 'v1_board');
    const v2FromBoard = convertStratV1ToV2(legacyV1BoardBeforeAfter, { defaultScope: 'solo' });
    assert.equal(v2FromBoard.schema_version, STRAT_SCHEMA_V2_VERSION);
    assert.equal(v2FromBoard.scope, 'solo');
    assert.equal(v2FromBoard.author, undefined, 'solo v1 -> v2 must never carry author');
    assert.equal(v2FromBoard.level, 'upper', 'single-level map must coerce document level to upper');
    assert.ok(!v2FromBoard.title.includes('<') && !v2FromBoard.notes.includes('<script>'));
    assert.equal(v2FromBoard.layers.actual[0].side, 'T', 'token side synced to T1');
    assert.equal(v2FromBoard.layers.actual[0].level, 'upper');
    assert.notEqual(v2FromBoard.layers.actual[0].id, v2FromBoard.layers.suggested[0].id, 'duplicate ID across layers must be deduped');
    assert.equal(v2FromBoard.layers.timing[0].target_item_id, 'bef_smoke');
    assert.equal(v2FromBoard.layers.timing[1].target_item_id, undefined, 'dangling target_item_id must be stripped');
    assert.deepEqual(validateStratDocumentV2OrV1(v2FromBoard, schema), []);

    // Idempotency: converting v2 -> v2 must preserve identical layers, metadata & schema validity
    const v2Twice = convertStratV1ToV2(v2FromBoard, { defaultScope: 'solo' });
    assert.deepEqual(v2Twice.layers, v2FromBoard.layers);
    assert.deepEqual(v2Twice.source_context, v2FromBoard.source_context);
    assert.equal(v2Twice.compare_mode, v2FromBoard.compare_mode);
    assert.deepEqual(validateStratDocumentV2OrV1(v2Twice, schema), []);

    // All remaining v1 formats: personal Drive v1 + club Sheets v1
    const v1Personal = {
      version: 1,
      source: 'personal',
      id: 'drive_v1_1',
      slug: 'nuke',
      level: 'lower',
      side: 'CT',
      title: 'B Lower Retake',
      items: [{ id: 'ct_1', kind: 'token', label: 'CT1', side: 'CT', x: 520, y: 610, level: 'lower' }],
      notes: 'Hold double doors',
    };
    assert.equal(detectStratSchemaVersion(v1Personal), 'v1_personal');
    const v2FromPersonal = convertStratV1ToV2(v1Personal);
    assert.equal(v2FromPersonal.level, 'lower', 'multi-level Nuke preserves lower deck');
    assert.equal(v2FromPersonal.layers.suggested[0].level, 'lower');
    assert.deepEqual(validateStratDocumentV2OrV1(v2FromPersonal, schema), []);

    // Club v1 -> v2 round-trip via Sheets serialization
    const clubV1 = normalizeClubStratPayload(
      {
        id: 'club_legacy_1',
        slug: 'vertigo',
        level: 'lower',
        side: 'T',
        title: 'B Stairs Split',
        items: [{ id: 't_1', kind: 'token', label: 'T1', side: 'T', x: 240, y: 780, level: 'lower', role: 'entry' }],
        beforeItems: [{ id: 'act_1', kind: 'token', label: 'T1', side: 'T', x: 200, y: 810, level: 'lower' }],
        utilityItems: [{ id: 'uv_c', grenade: 'smoke', origin: { x: 210, y: 790 }, landing: { x: 350, y: 610 }, level: 'lower', role: 'support', phase: 'phase_1' }],
        sightlineItems: [{ id: 'sl_c', position: { x: 350, y: 610 }, angle_deg: -60, fov_deg: 35, length_px: 140, level: 'lower', role: 'entry' }],
        timingItems: [{ id: 'tm_c', phase: 'phase_2', offset_sec: 3, position: { x: 310, y: 650 }, level: 'lower', role: 'entry' }],
        compare_mode: 'overlay',
      },
      { authorPlayerId: 'p_igl', authorName: 'Captain' }
    );
    const parsedClubRows = parseClubStratsFromSheetValues([
      ['id', 'map', 'side', 'title', 'json', 'authorId', 'authorName', 'created', 'updated'],
      serializeClubStratRow(clubV1),
    ]);
    assert.equal(parsedClubRows.length, 1);
    const v2FromClub = convertStratV1ToV2(parsedClubRows[0], { defaultScope: 'club' });
    assert.equal(v2FromClub.scope, 'club');
    assert.equal(v2FromClub.author?.name, 'Captain');
    assert.equal(v2FromClub.layers.utility[0].level, 'lower');
    assert.equal(v2FromClub.layers.suggested[0].role, 'entry');
    assert.deepEqual(validateStratDocumentV2OrV1(v2FromClub, schema), []);

    // Null/malformed fallback never crashes
    for (const weird of [null, undefined, [], 42, 'bad']) {
      const safeDoc = convertStratV1ToV2(weird);
      assert.equal(safeDoc.schema_version, STRAT_SCHEMA_V2_VERSION);
      assert.deepEqual(validateStratDocumentV2OrV1(safeDoc, schema), []);
    }
    pass('1. v1 -> v2 migration across all 3 formats, idempotency, multi-level & Sheet round-trip verified');
  }

  // -------------------------------------------------------------------------
  // 2. [0..1024] Coordinate Bounds, Caps & Prototype-Pollution Security Parity
  // -------------------------------------------------------------------------
  {
    const badCoords = [-0.001, -1, 1024.001, 1025, Number.NaN, Infinity, -Infinity, '512', null, undefined, '512<script>'];
    for (const bad of badCoords) {
      assert.equal(validateStratCoordinate(bad, 'coord').ok, false, `validateStratCoordinate must reject ${String(bad)}`);
    }
    assert.equal(validateStratCoordinate(0, 'min').ok, true);
    assert.equal(validateStratCoordinate(1024, 'max').ok, true);

    // Verify out-of-bounds rejection across ALL 5 v2 layers in validateStratImportPayload
    const oobImportCases = [
      { items: [{ kind: 'smoke', x: -0.1, y: 100 }] },
      { items: [{ kind: 'smoke', x: 100, y: 1024.1 }] },
      { beforeItems: [{ kind: 'token', label: 'T1', x: 2000, y: 100 }] },
      { schema_version: '2.0.0', layers: { actual: [{ kind: 'bomb', x: 10, y: -5 }] } },
      { schema_version: '2.0.0', layers: { suggested: [{ kind: 'arrow', points: [{ x: 10, y: 10 }, { x: 1025, y: 10 }] }] } },
      { schema_version: '2.0.0', layers: { utility: [{ origin: { x: 1025, y: 100 }, landing: { x: 200, y: 200 } }] } },
      { schema_version: '2.0.0', layers: { sightlines: [{ position: { x: 100, y: -2 } }] } },
      { schema_version: '2.0.0', layers: { timing: [{ position: { x: Number.NaN, y: 100 } }] } },
    ];
    for (const badImport of oobImportCases) {
      assert.equal(
        validateStratImportPayload(badImport, 256).errorCode,
        'INVALID_COORDINATE',
        `validateStratImportPayload must reject out-of-bounds ${JSON.stringify(badImport)}`
      );
    }

    // Total elements > 320 rejected across combined layers
    const totalOverflow = {
      schema_version: '2.0.0',
      layers: {
        actual: Array.from({ length: 120 }, (_, i) => ({ id: `a${i}`, kind: 'smoke', x: 100, y: 100 })),
        suggested: Array.from({ length: 200 }, (_, i) => ({ id: `s${i}`, kind: 'smoke', x: 200, y: 200 })),
        utility: [{ id: 'u1', origin: { x: 10, y: 10 }, landing: { x: 20, y: 20 } }],
      },
    };
    assert.equal(validateStratImportPayload(totalOverflow, 1024).errorCode, 'TOO_MANY_ITEMS');

    // AI Coach registry draw_strat_diagram strict [0..1024] & arrow endpoints
    const aiValidEdge = validateCoachToolCall({
      name: 'draw_strat_diagram',
      arguments: {
        mapSlug: 'dust2',
        side: 'T',
        title: 'Edge Boundary Smoke',
        elements: [{ type: 'arrow', x: 0, y: 1024, x2: 1024, y2: 0 }],
        beforeElements: [{ type: 'player', x: 0, y: 0 }],
      },
    });
    assert.equal(aiValidEdge.ok, true);

    for (const badEl of [
      { type: 'smoke', x: -0.5, y: 500 },
      { type: 'smoke', x: 500, y: 1024.5 },
      { type: 'arrow', x: 100, y: 100, x2: 1025, y2: 200 },
      { type: 'arrow', x: 100, y: 100, x2: 200, y2: -1 },
    ]) {
      const res = validateCoachToolCall({
        name: 'draw_strat_diagram',
        arguments: { mapSlug: 'mirage', side: 'T', title: 'Bad Bounds', elements: [badEl] },
      });
      assert.equal(res.ok, false);
      assert.equal(res.errorCode, 'INVALID_COORDINATE');
    }
    const aiTooMany = validateCoachToolCall({
      name: 'draw_strat_diagram',
      arguments: {
        mapSlug: 'mirage',
        side: 'T',
        title: 'Cap Check',
        elements: Array.from({ length: MAX_STRAT_ELEMENTS + 1 }, () => ({ type: 'smoke', x: 100, y: 100 })),
      },
    });
    assert.equal(aiTooMany.errorCode, 'INVALID_ELEMENTS_COUNT');

    // Club server normalizeClubStratPayload bounds parity across all 5 layers
    assert.equal(CLUB_STRAT_MAX_BYTES, SCHEMA_LIMITS.maxBytes);
    assert.equal(BOARD_LIMITS.maxBytes, SCHEMA_LIMITS.maxBytes);
    assert.equal(STRAT_CANVAS_MIN, 0);
    assert.equal(STRAT_CANVAS_MAX, 1024);

    const clubBadBodies = [
      { slug: 'mirage', side: 'T', items: [{ kind: 'smoke', x: -0.5, y: 500 }] },
      { slug: 'mirage', side: 'T', beforeItems: [{ kind: 'smoke', x: 1025, y: 500 }] },
      { slug: 'mirage', side: 'T', utilityItems: [{ origin: { x: 1025, y: 10 }, landing: { x: 10, y: 10 } }] },
      { slug: 'mirage', side: 'T', sightlineItems: [{ position: { x: 10, y: -1 } }] },
      { slug: 'mirage', side: 'T', timingItems: [{ position: { x: 10, y: 1024.2 } }] },
      { slug: 'mirage', side: 'T', items: [{ kind: 'arrow', points: Array.from({ length: CLUB_STRAT_MAX_ARROW_POINTS + 1 }, () => ({ x: 50, y: 50 })) }] },
      { slug: 'mirage', side: 'T', items: Array.from({ length: CLUB_STRAT_MAX_ITEMS + 1 }, () => ({ kind: 'smoke', x: 50, y: 50 })) },
      { slug: 'mirage', side: 'T', beforeItems: Array.from({ length: CLUB_STRAT_MAX_BEFORE_ITEMS + 1 }, () => ({ kind: 'smoke', x: 50, y: 50 })) },
      { slug: 'mirage', side: 'T', utilityItems: Array.from({ length: CLUB_STRAT_MAX_UTILITY_ITEMS + 1 }, () => ({ origin: { x: 50, y: 50 }, landing: { x: 60, y: 60 } })) },
      { slug: 'mirage', side: 'T', sightlineItems: Array.from({ length: CLUB_STRAT_MAX_SIGHTLINE_ITEMS + 1 }, () => ({ position: { x: 50, y: 50 } })) },
      { slug: 'mirage', side: 'T', timingItems: Array.from({ length: CLUB_STRAT_MAX_TIMING_ITEMS + 1 }, () => ({ position: { x: 50, y: 50 } })) },
      { slug: 'mirage', side: 'T', notes: 'n'.repeat(CLUB_STRAT_MAX_BYTES + 10) },
    ];
    for (const badBody of clubBadBodies) {
      assert.throws(() => normalizeClubStratPayload(badBody, { authorPlayerId: 'p1', authorName: 'A' }, { locale: 'en' }));
    }

    // Prototype pollution payloads across ALL entrypoints
    const evilClientJson = JSON.parse('{"schema_version":"2.0.0","layers":{"suggested":[]},"__proto__":{"polluted562":true}}');
    const evilNestedJson = JSON.parse('{"slug":"mirage","side":"T","items":[{"kind":"smoke","x":100,"y":100,"constructor":{"prototype":{"polluted562":true}}}]}');
    assert.equal(hasForbiddenStratKey(evilClientJson), true);
    assert.equal(hasForbiddenStratKey(evilNestedJson), true);
    assert.equal(validateStratImportPayload(evilClientJson, 128).errorCode, 'FORBIDDEN_KEY');
    assert.equal(validateStratImportPayload(evilNestedJson, 128).errorCode, 'FORBIDDEN_KEY');
    assert.ok(validateStratSemanticInvariants(evilClientJson).some((e) => e.includes('prototype')));
    const evilAiPayload = JSON.parse(
      '{"mapSlug":"mirage","side":"T","title":"Bad","elements":[{"type":"smoke","x":100,"y":100}],"__proto__":{"polluted562":true}}'
    );
    const evilAiElement = JSON.parse(
      '{"mapSlug":"mirage","side":"T","title":"BadEl","elements":[{"type":"smoke","x":100,"y":100,"constructor":{"prototype":{"polluted562":true}}}]}'
    );
    assert.equal(
      validateCoachToolCall({ name: 'draw_strat_diagram', arguments: evilAiPayload }).errorCode,
      'FORBIDDEN_KEY'
    );
    assert.equal(
      validateCoachToolCall({ name: 'draw_strat_diagram', arguments: evilAiElement }).errorCode,
      'FORBIDDEN_KEY'
    );
    assert.throws(() => normalizeClubStratPayload(evilClientJson, {}, { locale: 'en' }));
    assert.throws(() => normalizeClubStratPayload(evilNestedJson, {}, { locale: 'en' }));
    assert.equal(({}).polluted562, undefined, 'Object.prototype must remain clean');

    pass('2. [0..1024] bounds, caps & prototype-pollution parity enforced across Client, AI, Server & Schema');
  }

  // -------------------------------------------------------------------------
  // 3. Auto-Seeding Fidelity (Real Parsed Fixture + Multi-Floor + Sanitization + Return Link)
  // -------------------------------------------------------------------------
  {
    const parsedFx = loadV4Fixture();
    const { deep } = buildAiPairFromParsed(parsedFx, {
      sourceSha256: 'c'.repeat(64),
      sourceFileName: 'v4_mechanics_replay_reference.parsed.json',
    });
    const round1 = deep.rounds.find((r) => Number(r.round_number) === 1);
    assert.ok(round1, 'v4 fixture round 1 missing');

    // Reconstruct replay frame from fixture round 1 events/ticks
    const frameFromFx = {
      roundNumber: round1.round_number,
      tick: 12180,
      elapsedSec: 24.1,
      players: [
        { playerId: 'steam:101', displayName: 'Alpha1', side: 'CT', alive: true, x: -620, y: -1040, z: -140, yaw: 53.1 },
        { playerId: 'steam:201', displayName: 'Bravo1', side: 'T', alive: true, x: -240, y: -520, z: -160, yaw: -127.0, hasBomb: true },
        // Out-of-bounds stray position must be cleanly dropped (never produce NaN or >1024)
        { playerId: 'steam:999', displayName: 'StrayOOB', side: 'T', alive: true, x: 999999, y: -999999, z: 0, yaw: 0 },
        { playerId: 'steam:998', displayName: 'NaNPlayer', side: 'CT', alive: true, x: Number.NaN, y: 100, z: 0, yaw: 0 },
      ],
      activeUtility: [
        { throwId: 'r1_smoke', subtype: 'smokegrenade', state: 'active_smoke', position: { x: -350, y: -750, z: -160 } },
        { throwId: 'r1_fire', subtype: 'incgrenade', state: 'active_fire', position: { x: -500, y: -1850, z: -120 } },
        {
          throwId: 'r1:g1',
          subtype: 'flashbang',
          state: 'in_flight',
          origin: { x: -620, y: -1040, z: -80 },
          end_position: { x: -300, y: -600, z: -100 },
        },
      ],
      bombState: { status: 'carried', carrierId: 'steam:201' },
    };

    const fxSeeded = buildStratSceneFromReplayMoment(
      deep,
      frameFromFx,
      'steam:101',
      { matchId: 'fx_mirage_v4_r1', nowIso: '2026-12-29T12:00:00.000Z' }
    );
    assert.deepEqual(validateStratDocumentV2OrV1(fxSeeded, schema), [], 'Real fixture auto-seeded v2 doc must pass schema');
    assert.equal(fxSeeded.slug, 'mirage');
    assert.equal(fxSeeded.scope, 'solo');
    assert.equal(fxSeeded.author, undefined);

    const seededTokens = fxSeeded.layers.actual.filter((it) => it.kind === 'token');
    assert.equal(seededTokens.length, 2, 'OOB and NaN players must be omitted cleanly');
    assert.equal(seededTokens[0].player_label, 'Alpha1', 'Focus player prioritized as slot #1');

    // Every generated element coordinate in [0..1024]
    for (const el of fxSeeded.layers.actual) {
      assert.equal(validateStratCoordinate(el.x, 'x').ok, true);
      assert.equal(validateStratCoordinate(el.y, 'y').ok, true);
    }
    for (const uv of fxSeeded.layers.utility) {
      assert.equal(validateStratCoordinate(uv.origin.x, 'ox').ok, true);
      assert.equal(validateStratCoordinate(uv.origin.y, 'oy').ok, true);
      assert.equal(validateStratCoordinate(uv.landing.x, 'lx').ok, true);
      assert.equal(validateStratCoordinate(uv.landing.y, 'ly').ok, true);
    }
    for (const sl of fxSeeded.layers.sightlines) {
      assert.equal(validateStratCoordinate(sl.position.x, 'sx').ok, true);
      assert.equal(validateStratCoordinate(sl.position.y, 'sy').ok, true);
    }

    // Valid safe replay return deep link
    const returnUrl = buildStratReplayReturnUrl(fxSeeded);
    assert.ok(returnUrl.startsWith('/matches/fx_mirage_v4_r1?tab=radar&replay=1&round=1&tick=12180'), `Unexpected return URL: ${returnUrl}`);

    // Malicious XSS, BiDi overrides & bad return links blocked cleanly
    const xssSeeded = buildStratSceneFromReplayMoment(
      { map: 'de_nuke' },
      {
        roundNumber: 4,
        tick: 9100,
        callout: 'Ramp\u202E<img src=x onerror=alert(1)>',
        players: [
          {
            playerId: 'p1',
            displayName: '<script>evil</script>\u202EBob',
            side: 'CT',
            x: -500,
            y: -500,
            z: -700, // lower deck on Nuke
            yaw: 135,
          },
        ],
      },
      'p1',
      {
        scope: 'solo',
        title: '<svg onload=alert(1)>Defense',
        notes: '<b>Watch vent</b>',
        author: { playerId: 'club_p1', name: 'بهاره' },
      }
    );
    assert.equal(xssSeeded.level, 'lower');
    assert.equal(xssSeeded.author, undefined, 'solo auto-seed must strip author');
    assert.ok(!xssSeeded.title.includes('<'));
    assert.ok(!xssSeeded.notes.includes('<'));
    assert.ok(!xssSeeded.source_context?.callout?.includes('<'));
    assert.ok(!xssSeeded.source_context?.callout?.includes('\u202E'));
    assert.ok(!xssSeeded.layers.actual[0].player_label.includes('<'));
    assert.ok(!xssSeeded.layers.actual[0].player_label.includes('\u202E'));
    assert.deepEqual(validateStratDocumentV2OrV1(xssSeeded, schema), []);

    assert.equal(worldToStratRadarPoint('de_vertigo', -1000, 0, 11400)?.level, 'lower');
    assert.equal(worldToStratRadarPoint('de_vertigo', -1000, 0, 11900)?.level, 'upper');
    assert.equal(worldToStratRadarPoint('de_mirage', 999999, 999999, 0), null);

    // Return URL guard against traversal, javascript:/data: schemes & out-of-range round
    assert.equal(buildStratReplayReturnUrl({ matchId: '../etc/passwd', roundNumber: 5 }), '');
    assert.equal(buildStratReplayReturnUrl({ matchId: 'javascript:alert(1)', roundNumber: 5 }), '');
    assert.equal(buildStratReplayReturnUrl({ matchId: 'data:text/html,hi', roundNumber: 5 }), '');
    assert.equal(buildStratReplayReturnUrl({ matchId: 'm_1', roundNumber: 0 }), '');
    assert.equal(buildStratReplayReturnUrl({ matchId: 'm_1', roundNumber: 61 }), '');
    assert.equal(normalizeSourceContextV2({ source_page: 'evil_page', mistakeCode: 'NOT_A_CODE' }), null);

    pass('3. Real fixture Auto-Seeding, multi-floor deck split, XSS/OOB omission & return URL guard verified');
  }

  // -------------------------------------------------------------------------
  // 4. Strict solo <-> club Zero-Leak Isolation & RBAC Enforcement
  // -------------------------------------------------------------------------
  {
    // Drive personal normalizer must force scope='solo' and strip any club author metadata
    const taintedPersonal = normalizePersonalStratRecord({
      id: 'taint_p_1',
      scope: 'club',
      source: 'club',
      slug: 'mirage',
      side: 'T',
      title: 'A Default',
      author: { playerId: 'p_igl', name: 'بهاره' },
      authorPlayerId: 'p_igl',
      authorName: 'فرتنگ',
      layers: {
        actual: [],
        suggested: [{ id: 's1', kind: 'token', label: 'T1', side: 'T', x: 300, y: 500, level: 'upper', role: 'entry' }],
        utility: [],
        sightlines: [],
        timing: [],
      },
    });
    assert.equal(taintedPersonal.scope, 'solo');
    assert.equal(taintedPersonal.source, 'personal');
    assert.equal(taintedPersonal.author, undefined);
    assert.equal(taintedPersonal.authorPlayerId, undefined);
    assert.equal(taintedPersonal.authorName, undefined);

    // Coach Draft HITL merge in solo scope never accepts club author
    const mergedSolo = applyCoachDraftToSuggestedLayer(
      { scope: 'solo', slug: 'inferno', side: 'CT', title: 'Base', author: { playerId: 'p1', name: 'Leak' } },
      { scope: 'club', slug: 'inferno', side: 'CT', title: 'Draft', items: [{ kind: 'smoke', x: 400, y: 400 }] },
      { scope: 'solo' }
    );
    assert.equal(mergedSolo.scope, 'solo');
    assert.equal(mergedSolo.author, undefined);
    assert.deepEqual(validateStratDocumentV2OrV1(mergedSolo, schema), []);

    // buildPracticeTodoFromStrat always forces solo & clean URL under /lineups
    const todo = buildPracticeTodoFromStrat({
      scope: 'club',
      source: 'club',
      id: 'strat_solo_drill_1',
      slug: 'ancient',
      side: 'T',
      title: '<b>B Lane</b> Smoke Execute',
      author: { playerId: 'c1', name: 'ClubCaptain' },
      layers: { suggested: [{ id: 'sm1', kind: 'smoke', x: 410, y: 310 }] },
    }, { locale: 'en', stratId: 'strat_solo_drill_1' });
    assert.ok(todo);
    assert.ok(!todo.text.includes('<b>'));
    assert.ok(todo.stratUrl.startsWith('/lineups?tab=board&map=ancient&stratId=strat_solo_drill_1'));

    // AI Ownership Guard & space policy for public_user requesting club_lobby strat storage
    const pubAuth = { role: 'public_user', isLobbyMember: false, player: { id: 'fb_user_562', name: 'Solo' } };
    const pubPolicy = resolveCoachSpacePolicy(pubAuth, 'group', 'club_lobby');
    assert.equal(pubPolicy.coachingMode, 'solo_pro');
    assert.equal(pubPolicy.allowClubStrats, false);
    assert.equal(pubPolicy.allowPublicUser, false);
    assert.equal(pubPolicy.explicitClubTargetRejected, true);
    assert.equal(pubPolicy.stratStorageTarget.mode, 'personal_drive');
    assert.equal(pubPolicy.stratStorageTarget.allowPublicUser, false);

    // Block club team / /api/lobby/strats leaks inside solo_pro draw_strat_diagram
    const leakyCoachStrat = validateCoachToolCall({
      name: 'draw_strat_diagram',
      arguments: {
        mapSlug: 'mirage',
        side: 'T',
        title: 'استراتژی تیم بهاره در برابر فرتنگ (/api/lobby/strats)',
        elements: [{ type: 'smoke', x: 420, y: 500, label: 'Mid' }],
      },
    });
    assert.equal(leakyCoachStrat.ok, true);
    const guardLeakRes = validateCoachActionOwnershipAndScope(leakyCoachStrat, { spacePolicy: pubPolicy });
    assert.equal(guardLeakRes.ok, false);
    assert.equal(guardLeakRes.errorCode, 'CLUB_LEAK_BLOCKED');

    const cleanCoachStrat = validateCoachToolCall({
      name: 'draw_strat_diagram',
      arguments: {
        mapSlug: 'mirage',
        side: 'T',
        title: 'A Ramp Jungle Smoke',
        elements: [{ type: 'smoke', x: 420, y: 500, label: 'Jungle' }],
      },
    });
    const guardCleanRes = validateCoachActionOwnershipAndScope(cleanCoachStrat, { spacePolicy: pubPolicy });
    assert.equal(guardCleanRes.ok, true);
    assert.equal(guardCleanRes.storageMeta.storageTarget, 'personal_drive');
    assert.equal(guardCleanRes.storageMeta.clubAccessAllowed, false);

    // scrubClubLeaksInValue neutralizes club strings & /api/lobby/strats
    const scrubbedObj = scrubClubLeaksInValue(
      { title: 'بهاره Execute via /api/lobby/strats', notes: 'فرتنگ retake' },
      { includeClubCopy: true }
    );
    assert.equal(containsClubNameLeak(scrubbedObj.title, { includeClubCopy: true }), false);
    assert.equal(containsClubNameLeak(scrubbedObj.notes, { includeClubCopy: true }), false);

    // Static isolation guarantees across personal page & club routes
    const lineupsSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/lineups.js'), 'utf8');
    assert.ok(!/\/api\/lobby\/strats/.test(lineupsSrc), 'Personal lineups.js must NEVER call /api/lobby/strats');

    const lobbyRoutesSrc = fs.readFileSync(path.join(ROOT_DIR, 'server/routes/lobby.routes.js'), 'utf8');
    assert.ok(!/allowPublicUser\s*:\s*true/.test(lobbyRoutesSrc), 'lobby.routes.js must never enable allowPublicUser: true');
    assert.ok(lobbyRoutesSrc.includes('/api/lobby/strats/insights'), 'Club insights route must exist in lobby.routes.js');

    pass('4. Strict solo <-> club zero-leak isolation & RBAC boundaries verified');
  }

  // -------------------------------------------------------------------------
  // 5. Undo/Redo History Isolation & Safe SVG/Canvas PNG Output
  // -------------------------------------------------------------------------
  {
    const ctrl = createStratV2StateController({
      schemaVersion: 1,
      slug: 'mirage',
      side: 'T',
      items: [{ id: 's_1', kind: 'smoke', x: 350, y: 420 }],
    });
    ctrl.addLayerItem('utility', {
      id: 'uv_1',
      kind: 'utility_vector',
      grenade: 'flash',
      origin: { x: 200, y: 700 },
      landing: { x: 340, y: 500 },
    });
    ctrl.toggleLayer('utility', false);
    assert.equal(ctrl.stats().past, 1, 'toggleLayer must NOT pollute Undo history stack');
    const undone = ctrl.undo();
    assert.equal(undone.layers.utility.length, 0);
    assert.equal(undone.layer_visibility.utility, false, 'layer visibility preserved across Undo');
    const redone = ctrl.redo();
    assert.equal(redone.layers.utility.length, 1);

    // SVG & Canvas PNG footer isolation: solo omits club Roles strip & escapes XSS
    const xssDoc = convertStratV1ToV2({
      schemaVersion: 1,
      slug: 'mirage',
      side: 'T',
      title: '<script>alert(1)</script>A Exec',
      beforeItems: [{ id: 'b1', kind: 'token', label: 'T1', side: 'T', x: 200, y: 700 }],
      items: [
        { id: 't1', kind: 'token', label: 'T1', side: 'T', x: 320, y: 540, role: 'entry' },
        { id: 'x1', kind: 'text', text: '<img onerror=alert(1)>Wait', x: 360, y: 520 },
      ],
    }, { defaultScope: 'solo' });

    const svgSolo = renderStratBoardSvgMarkup(
      {
        slug: xssDoc.slug,
        level: xssDoc.level,
        items: xssDoc.layers.suggested,
        beforeItems: xssDoc.layers.actual,
        compareMode: 'overlay',
        layerVisibility: xssDoc.layer_visibility,
      },
      { showRadarBg: false, clubMode: false }
    );
    assert.ok(!svgSolo.includes('<img onerror') && !svgSolo.includes('<script>'));

    const soloRecorder = createRecorderCanvas2d();
    drawStratStateToCanvas2D(
      soloRecorder.ctx,
      {
        slug: 'mirage',
        side: 'T',
        level: 'upper',
        title: '<script>xss</script>SoloExec',
        beforeItems: xssDoc.layers.actual,
        items: xssDoc.layers.suggested,
        utilityItems: xssDoc.layers.utility,
        sightlineItems: xssDoc.layers.sightlines,
        timingItems: xssDoc.layers.timing,
        compareMode: 'overlay',
        layerVisibility: xssDoc.layer_visibility,
        notes: 'Notes',
      },
      { width: STRAT_CANVAS_MAX, height: STRAT_CANVAS_MAX + 96, clubMode: false, locale: 'en' }
    );
    const soloTexts = soloRecorder.ops.filter((o) => o.op === 'fillText').map((o) => o.text);
    assert.ok(!soloTexts.some((txt) => txt.includes('<script>')));
    assert.ok(!soloTexts.some((txt) => txt.includes('Roles:')), 'Solo PNG footer must NEVER show club Roles legend');

    pass('5. Undo/Redo visibility isolation, SVG escaping & solo Canvas PNG role isolation verified');
  }

  // -------------------------------------------------------------------------
  // 6. Service Worker Bump Gate (>= v177)
  // -------------------------------------------------------------------------
  {
    const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
    const swVer = Number(swSrc.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/)?.[1] || 0);
    assert.ok(swVer >= 177, `sw.js CACHE_NAME must be >= v177 (got v${swVer})`);
    pass('6. Service Worker CACHE_NAME >= v177 verified', `v${swVer}`);
  }

  // -------------------------------------------------------------------------
  // 7. v8.0 Action 3.3.2 — Semantic Field XSS, Hard Bounds & actions[] Isolation
  // -------------------------------------------------------------------------
  {
    const xssCall = validateCoachToolCall({
      name: 'draw_strat_diagram',
      arguments: {
        mapSlug: 'mirage',
        side: 'T',
        title: '<script>alert(1)</script>Mid Plan',
        problemSummary: '<img src=x onerror=alert(1)>Stalled at Top Mid without cover.',
        correctionSummary: '<svg onload=alert(2)>Smoke Window and scale fast.',
        expectedOutcome: '<b>Safer entry</b> into A site.',
        sourceAnchor: { matchId: 'solo_m_1', roundNumber: 5, callout: '<b>Top Mid</b>' },
        actions: [
          {
            step: 1,
            side: 'T',
            kind: 'move_player',
            actorLabel: 'T1',
            fromCallout: 'T Spawn',
            toCallout: '<img onerror=alert(3)>Top Mid',
            reason: '<script>evil()</script>Take safe Mid control with utility.',
          },
        ],
      },
    });
    assert.equal(xssCall.ok, true, 'XSS payload must be sanitized cleanly without crashing');
    for (const sanitizedVal of [
      xssCall.args.title,
      xssCall.args.problemSummary,
      xssCall.args.correctionSummary,
      xssCall.args.expectedOutcome,
      xssCall.args.sourceAnchor.callout,
      xssCall.args.actions[0].reason,
      xssCall.args.actions[0].toCallout,
    ]) {
      assert.ok(!sanitizedVal.includes('<') && !sanitizedVal.includes('>'), `Angle brackets must be stripped: ${sanitizedVal}`);
    }

    // NaN / Infinity / -9999 must be rejected loudly without silent clamping
    for (const badCoord of [Number.NaN, Infinity, -Infinity, -9999, 9999]) {
      const badAction = validateCoachToolCall({
        name: 'draw_strat_diagram',
        arguments: {
          mapSlug: 'mirage',
          side: 'T',
          title: 'Bad Coord Test',
          problemSummary: 'Testing hard coordinate bounds.',
          correctionSummary: 'Reject invalid numbers without silent clamping.',
          actions: [
            {
              step: 1,
              kind: 'place_marker',
              markerKind: 'timing_marker',
              x: badCoord,
              y: 500,
              label: 'Bad',
              reason: 'Must be rejected with INVALID_COORDINATE error code.',
            },
          ],
        },
      });
      assert.equal(badAction.ok, false, `Expected rejection for x=${String(badCoord)}`);
      assert.equal(badAction.errorCode, 'INVALID_COORDINATE');
    }

    // Ownership guard blocks club leaks inside v8.0 actions[] & problemSummary in solo_pro
    const soloPolicy = resolveCoachSpacePolicy({ role: 'public_user', isLobbyMember: false, player: { id: 'fb_332' } }, 'personal');
    const leakyAction = validateCoachToolCall({
      name: 'draw_strat_diagram',
      arguments: {
        mapSlug: 'mirage',
        side: 'T',
        title: 'Clean Title',
        problemSummary: 'Entry timing lacked smoke support.',
        correctionSummary: 'Throw smoke before crossing.',
        actions: [
          {
            step: 1,
            side: 'T',
            kind: 'move_player',
            actorLabel: 'T1',
            toCallout: 'Top Mid',
            reason: 'Copy فرتنگ execute timing into Mid.',
          },
        ],
      },
    });
    assert.equal(leakyAction.ok, true);
    const blocked = validateCoachActionOwnershipAndScope(leakyAction, { spacePolicy: soloPolicy });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.errorCode, 'CLUB_LEAK_BLOCKED');
    assert.equal(blocked.details.field, 'actions[0].reason');

    pass('7. v8.0 semantic XSS sanitization, non-clamped bad numeric rejections & actions[] club isolation verified');
  }

  if (!quiet) {
    console.log('===========================================================');
    console.log(`Summary: ${checks.length} passed, 0 failed.`);
    console.log('RESULT: PASSED');
  }
  return { passed: checks.length, failed: 0, total: checks.length, checks };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  runStratPhase5SecurityContractTests().catch((err) => {
    console.error('strat_phase5_security_contract_test.mjs FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  });
}
