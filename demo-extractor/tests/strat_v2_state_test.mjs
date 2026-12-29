#!/usr/bin/env node
/**
 * MatchMind CS2 — v6.0 Phase 5 Action 5.1.3 Strat Board v2 State & Layer Toggles Test
 *
 * Verifies:
 *   1. convertStratV1ToV2 converts all 3 legacy v1 shapes (board plain & Before/After,
 *      personal Drive, club Sheets) into schema-valid strat.schema.v2 documents
 *   2. Idempotency, cross-layer ID deduplication, solo/club author isolation, single-level
 *      lower-level clamping, dangling target_item_id removal, and prototype-key safety
 *   3. createStratV2StateController provides deep-cloned Undo/Redo across all 5 layers
 *      (actual, suggested, utility, sightlines, timing), undoable clear(), history cap,
 *      and layer visibility toggles completely isolated from Undo/Redo history
 *   4. strat-board.js normalizeStratDocument keeps plain v1 clean (no empty extra keys),
 *      hydrates v2 documents with bomb & 5 layers, and createStratHistoryController
 *      preserves/clears all v2 item arrays cleanly
 *   5. renderStratBoardSvgMarkup honors layerVisibility for all 5 layers and escapes XSS labels
 *   6. mountStratBoard renders 5 layer toggles, toggles visibility without dirtying Undo,
 *      and exposes toV2Document/getLayerVisibility/toggleLayer/setLayerVisibility
 *   7. Symmetric fa/en i18n keys, CSS rules, and sw.js CORE_ASSETS + CACHE_NAME >= v164
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_LAYER_VISIBILITY,
  STRAT_LAYER_KEYS,
  STRAT_SCHEMA_V2_VERSION,
  convertStratV1ToV2,
  createStratV2StateController,
  detectStratVersion,
  hasForbiddenStratKey,
  normalizeLayerVisibility,
  validateStratCoordinate,
} from '../../public/js/components/strat-board-state.js';
import {
  createStratHistoryController,
  mountStratBoard,
  normalizeStratDocument,
  renderStratBoardSvgMarkup,
  serializeStratV2Json,
} from '../../public/js/components/strat-board.js';
import { normalizeClubStratPayload } from '../../server/services/sheets-store/strats.js';
import { STRAT_SCHEMA_V2_PATH, validateStratDocumentV2OrV1 } from './strat_schema_v2_test.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

function createMiniDomElement(tag = 'div') {
  const attrs = new Map();
  const listeners = new Map();
  let _innerHTML = '';
  let _textContent = '';
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    id: '',
    className: '',
    style: {},
    value: '',
    disabled: false,
    children: [],
    parentNode: null,
    classList: {
      add: (...cls) => {
        const set = new Set(String(el.className || '').split(/\s+/).filter(Boolean));
        cls.forEach((c) => c && set.add(c));
        el.className = Array.from(set).join(' ');
      },
      remove: (...cls) => {
        const drop = new Set(cls);
        el.className = String(el.className || '')
          .split(/\s+/)
          .filter((c) => c && !drop.has(c))
          .join(' ');
      },
      toggle: (cls, force) => {
        const set = new Set(String(el.className || '').split(/\s+/).filter(Boolean));
        const shouldAdd = force !== undefined ? Boolean(force) : !set.has(cls);
        if (shouldAdd) set.add(cls);
        else set.delete(cls);
        el.className = Array.from(set).join(' ');
        return shouldAdd;
      },
      contains: (cls) => String(el.className || '').split(/\s+/).includes(cls),
    },
    setAttribute: (k, v) => {
      attrs.set(String(k), String(v));
      if (k === 'id') el.id = String(v);
      if (k === 'class') el.className = String(v);
    },
    getAttribute: (k) => {
      if (k === 'id' && el.id) return el.id;
      if (k === 'class' && el.className) return el.className;
      return attrs.has(String(k)) ? attrs.get(String(k)) : null;
    },
    hasAttribute: (k) => attrs.has(String(k)),
    removeAttribute: (k) => attrs.delete(String(k)),
    addEventListener: (ev, fn) => {
      const key = String(ev);
      if (!listeners.has(key)) listeners.set(key, []);
      listeners.get(key).push(fn);
    },
    removeEventListener: (ev, fn) => {
      const key = String(ev);
      const list = listeners.get(key);
      if (!list) return;
      listeners.set(key, list.filter((f) => f !== fn));
    },
    dispatchEvent: (evObj) => {
      const key = String(evObj?.type || '');
      const list = listeners.get(key) || [];
      for (const fn of list) fn(evObj);
    },
    appendChild: (child) => {
      if (child) {
        child.parentNode = el;
        el.children.push(child);
      }
      return child;
    },
    remove: () => { el.removed = true; },
    closest: (sel) => {
      const m = String(sel || '').match(/^\[([^\]]+)\]$/);
      if (m && el.hasAttribute(m[1])) return el;
      return null;
    },
    matches: () => false,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 680, height: 680, right: 680, bottom: 680 }),
    querySelector: () => null,
    querySelectorAll: () => [],
    get innerHTML() { return _innerHTML; },
    set innerHTML(val) { _innerHTML = String(val || ''); },
    get textContent() { return _textContent; },
    set textContent(val) { _textContent = String(val || ''); },
  };
  return el;
}

function buildRichV2Doc() {
  return {
    schema_version: STRAT_SCHEMA_V2_VERSION,
    id: 'strat_v2_rich_mirage',
    scope: 'solo',
    title: 'Mirage A Execute v2',
    slug: 'mirage',
    map: 'de_mirage',
    level: 'upper',
    side: 'T',
    compare_mode: 'overlay',
    is_coach_draft: true,
    source_context: {
      source_page: 'replay_2d',
      matchId: 'm_mirage_513',
      roundNumber: 8,
      tick: 42000,
      callout: 'A Ramp',
    },
    layers: {
      actual: [
        { id: 'act_1', kind: 'token', label: 'T1', side: 'T', x: 320, y: 640, level: 'upper' },
      ],
      suggested: [
        { id: 'sug_1', kind: 'token', label: 'T1', side: 'T', x: 360, y: 600, level: 'upper' },
        { id: 'sug_bomb', kind: 'bomb', x: 520, y: 490, level: 'upper', state: 'planted' },
      ],
      utility: [
        {
          id: 'uv_1',
          kind: 'utility_vector',
          grenade: 'smoke',
          origin: { x: 250, y: 720 },
          landing: { x: 600, y: 420 },
          radius: 32,
          level: 'upper',
          side: 'T',
          throw_style: 'jumpthrow',
          label: '<img src=x onerror=alert(1)>Stairs',
        },
      ],
      sightlines: [
        {
          id: 'sl_1',
          kind: 'sightline_cone',
          position: { x: 360, y: 600 },
          angle_deg: -45,
          fov_deg: 40,
          length_px: 180,
          opacity: 0.3,
          level: 'upper',
          side: 'T',
          color: '#38bdf8',
          label: '<script>xss</script>Ticket',
        },
      ],
      timing: [
        {
          id: 'tm_1',
          kind: 'timing_marker',
          phase: 'phase_2',
          offset_sec: 3,
          position: { x: 440, y: 540 },
          level: 'upper',
          side: 'T',
          target_item_id: 'sug_1',
          label: '<b>+3s</b> Swing',
        },
      ],
    },
    layer_visibility: { ...DEFAULT_LAYER_VISIBILITY },
    notes: 'Coordinated smoke then swing',
    createdAt: '2026-12-29T02:00:00.000Z',
    updatedAt: '2026-12-29T02:05:00.000Z',
  };
}

export function runStratV2StateTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const schema = JSON.parse(fs.readFileSync(STRAT_SCHEMA_V2_PATH, 'utf8'));
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('\n=== MatchMind CS2 v6.0 — Strat Board v2 State & Layer Toggles Test ===');

  // 1. convertStratV1ToV2 across all 3 legacy v1 shapes
  const v1BoardPlain = normalizeStratDocument({
    id: 'b_plain_1',
    title: 'Plain Mirage A',
    slug: 'mirage',
    side: 'T',
    items: [
      { id: 'it_1', kind: 'token', label: 'T1', side: 'T', x: 300, y: 600, level: 'upper' },
      { id: 'it_2', kind: 'smoke', x: 520, y: 420, level: 'upper' },
    ],
    notes: 'Classic exec',
    updatedAt: '2026-10-01T12:00:00.000Z',
  });
  const convPlain = convertStratV1ToV2(v1BoardPlain);
  assert.equal(detectStratVersion(convPlain), 'v2');
  assert.deepEqual(validateStratDocumentV2OrV1(convPlain, schema), [], 'Converted plain v1 board must validate against v2 schema');

  const v1BoardBA = normalizeStratDocument({
    id: 'b_ba_1',
    title: 'Coach BA Inferno',
    slug: 'inferno',
    side: 'CT',
    items: [
      { id: 'dup_1', kind: 'arrow', points: [{ x: 480, y: 410 }, { x: 560, y: 360 }], color: '#38bdf8', level: 'upper' },
    ],
    beforeItems: [
      { id: 'dup_1', kind: 'token', label: 'CT1', side: 'CT', x: 480, y: 410, level: 'upper' },
    ],
    compareMode: 'before',
    sourceContext: { source_page: 'replay_2d', matchId: 'm_inf_1', roundNumber: 7, tick: 12000, callout: 'Banana' },
    isCoachDraft: true,
    notes: 'Fix banana hold',
    updatedAt: '2026-12-20T10:00:00.000Z',
  });
  const convBA = convertStratV1ToV2(v1BoardBA);
  assert.equal(convBA.compare_mode, 'before');
  assert.equal(convBA.is_coach_draft, true);
  assert.equal(convBA.layers.actual.length, 1);
  assert.equal(convBA.layers.suggested.length, 1);
  assert.notEqual(convBA.layers.actual[0].id, convBA.layers.suggested[0].id, 'Cross-layer duplicate IDs must be deduplicated');
  assert.deepEqual(validateStratDocumentV2OrV1(convBA, schema), [], 'Converted Before/After v1 board must validate against v2 schema');

  const v1Personal = {
    id: 'p_strat_513',
    version: 1,
    source: 'personal',
    slug: 'dust2',
    map: 'de_dust2',
    side: 'T',
    level: 'lower', // invalid for single-level dust2 -> must clamp to upper
    title: 'Long A Default',
    items: [
      { id: 'p_1', kind: 'flash', x: 700, y: 500, level: 'lower' },
      { id: 'p_2', kind: 'text', text: 'Pop flash', color: '#edf2f5', x: 700, y: 540, level: 'upper' },
    ],
    author: { playerId: 'should_strip', name: 'Leak' },
    timingItems: [
      { id: 'tm_bad_ref', kind: 'timing_marker', phase: 'phase_1', offset_sec: 1, position: { x: 650, y: 520 }, level: 'upper', target_item_id: 'ghost_id', label: 'Wait' },
    ],
    notes: 'Drive personal strat',
    createdAt: '2026-09-01T10:00:00.000Z',
    updatedAt: '2026-09-02T10:00:00.000Z',
  };
  const convPersonal = convertStratV1ToV2(v1Personal);
  assert.equal(convPersonal.scope, 'solo');
  assert.equal(convPersonal.level, 'upper', 'Single-level map must clamp level to upper');
  assert.equal(convPersonal.layers.suggested[0].level, 'upper');
  assert.equal(convPersonal.author, undefined, 'Solo scope must strip club author metadata');
  assert.equal(convPersonal.layers.timing[0].target_item_id, undefined, 'Dangling target_item_id must be dropped');
  assert.deepEqual(validateStratDocumentV2OrV1(convPersonal, schema), [], 'Converted personal v1 must validate against v2 schema');

  const v1Club = normalizeClubStratPayload(
    {
      id: 'clubstrat_513',
      slug: 'nuke',
      side: 'T',
      title: 'Secret Split',
      items: [{ id: 'cl_1', kind: 'token', label: 'T2', side: 'T', x: 680, y: 630, level: 'lower' }],
      notes: 'Sheets club strat',
    },
    { authorPlayerId: 'p_igl', authorName: 'Captain' }
  );
  const convClub = convertStratV1ToV2(v1Club);
  assert.equal(convClub.scope, 'club');
  assert.equal(convClub.author?.playerId, 'p_igl');
  assert.equal(convClub.layers.suggested[0].level, 'lower', 'Multi-level Nuke preserves lower level');
  assert.deepEqual(validateStratDocumentV2OrV1(convClub, schema), [], 'Converted club v1 must validate against v2 schema');

  // Idempotency
  const richV2 = buildRichV2Doc();
  const reConverted = convertStratV1ToV2(richV2);
  assert.deepEqual(reConverted, convertStratV1ToV2(reConverted), 'convertStratV1ToV2 must be idempotent');
  assert.deepEqual(validateStratDocumentV2OrV1(reConverted, schema), [], 'Rich v2 doc must validate against v2 schema');

  // Utility helpers check
  assert.equal(hasForbiddenStratKey(JSON.parse('{"__proto__":{"polluted":true}}')), true);
  assert.equal(validateStratCoordinate(512).ok, true);
  assert.equal(validateStratCoordinate(1025).ok, false);
  assert.deepEqual(normalizeLayerVisibility({ utility: false }), {
    actual: true,
    suggested: true,
    utility: false,
    sightlines: true,
    timing: true,
  });
  pass('v1 -> v2 conversion across all 3 legacy shapes, idempotency, isolation & clamping verified');

  // 2. Headless createStratV2StateController Undo/Redo across all 5 layers + isolated toggles
  const ctrl = createStratV2StateController(v1BoardPlain, { maxHistory: 5 });
  assert.deepEqual(ctrl.stats(), { past: 0, future: 0 });
  assert.equal(ctrl.canUndo(), false);

  // Layer visibility toggles must NOT push onto Undo/Redo stack
  const vis1 = ctrl.toggleLayer('utility');
  assert.equal(vis1.utility, false);
  assert.deepEqual(ctrl.stats(), { past: 0, future: 0 }, 'toggleLayer must not pollute Undo history');
  ctrl.setLayerVisibility({ sightlines: false, timing: false });
  assert.deepEqual(ctrl.stats(), { past: 0, future: 0 }, 'setLayerVisibility must not pollute Undo history');

  // Add elements across all 5 layers
  ctrl.addLayerItem('actual', { id: 'a_new', kind: 'token', label: 'CT1', side: 'CT', x: 500, y: 400, level: 'upper' });
  ctrl.addLayerItem('suggested', { id: 's_new', kind: 'bomb', x: 520, y: 490, level: 'upper', state: 'dropped' });
  ctrl.addLayerItem('utility', {
    id: 'u_new', kind: 'utility_vector', grenade: 'molotov',
    origin: { x: 200, y: 700 }, landing: { x: 450, y: 450 }, radius: 24, level: 'upper',
  });
  ctrl.addLayerItem('sightlines', {
    id: 'sl_new', kind: 'sightline_cone',
    position: { x: 500, y: 400 }, angle_deg: 180, fov_deg: 45, length_px: 150, opacity: 0.3, level: 'upper',
  });
  ctrl.addLayerItem('timing', {
    id: 'tm_new', kind: 'timing_marker', phase: 'phase_2', offset_sec: 3,
    position: { x: 500, y: 400 }, level: 'upper', target_item_id: 's_new', label: '+3s Plant',
  });

  // History cap = 5
  assert.equal(ctrl.stats().past, 5);
  // Deep-clone isolation check
  const snap = ctrl.get();
  snap.layers.utility[0].origin.x = 999;
  snap.layers.sightlines[0].position.y = 999;
  assert.equal(ctrl.get().layers.utility[0].origin.x, 200, 'Mutating returned snapshot must not corrupt controller state');
  assert.equal(ctrl.get().layers.sightlines[0].position.y, 400);

  // Update & undo/redo preserve layer visibility independently
  ctrl.updateLayerItem('timing', 'tm_new', { label: '+4s Plant' });
  assert.equal(ctrl.get().layers.timing[0].label, '+4s Plant');
  ctrl.undo();
  assert.equal(ctrl.get().layers.timing[0].label, '+3s Plant');
  assert.equal(ctrl.getVisibility().utility, false, 'Visibility must persist across undo()');
  ctrl.redo();
  assert.equal(ctrl.get().layers.timing[0].label, '+4s Plant');
  assert.equal(ctrl.getVisibility().sightlines, false, 'Visibility must persist across redo()');

  // clear() empties all 5 layers and is undoable
  ctrl.clear();
  for (const key of STRAT_LAYER_KEYS) {
    assert.equal(ctrl.get().layers[key].length, 0, `clear() must empty layer ${key}`);
  }
  ctrl.undo();
  assert.equal(ctrl.get().layers.utility.length, 1);
  assert.equal(ctrl.get().layers.sightlines.length, 1);
  assert.equal(ctrl.get().layers.timing.length, 1);
  const jsonRoundTrip = JSON.parse(ctrl.toV2Json());
  assert.deepEqual(validateStratDocumentV2OrV1(jsonRoundTrip, schema), [], 'toV2Json() output must validate against v2 schema');
  pass('Headless createStratV2StateController Undo/Redo across 5 layers, cap, deep-clone isolation & visibility independence verified');

  // 3. strat-board.js normalizeStratDocument & createStratHistoryController
  assert.equal(Object.hasOwn(v1BoardPlain, 'utilityItems'), false, 'Plain v1 doc must not gain empty utilityItems');
  assert.equal(Object.hasOwn(v1BoardPlain, 'sightlineItems'), false, 'Plain v1 doc must not gain empty sightlineItems');
  assert.equal(Object.hasOwn(v1BoardPlain, 'timingItems'), false, 'Plain v1 doc must not gain empty timingItems');

  const hydratedV2 = normalizeStratDocument(richV2);
  assert.equal(hydratedV2.beforeItems.length, 1);
  assert.equal(hydratedV2.items.length, 2);
  assert.equal(hydratedV2.utilityItems.length, 1);
  assert.equal(hydratedV2.sightlineItems.length, 1);
  assert.equal(hydratedV2.timingItems.length, 1);
  assert.equal(hydratedV2.items.some((i) => i.kind === 'bomb'), true);

  const hist = createStratHistoryController(hydratedV2);
  const histCopy = hist.get();
  histCopy.utilityItems[0].origin.x = 777;
  assert.equal(hist.get().utilityItems[0].origin.x, 250, 'History controller must deep-clone v2 utility items');
  hist.clear();
  assert.equal(hist.get().utilityItems, undefined);
  assert.equal(hist.get().sightlineItems, undefined);
  assert.equal(hist.get().timingItems, undefined);
  hist.undo();
  assert.equal(hist.get().utilityItems.length, 1);
  assert.equal(hist.get().sightlineItems.length, 1);
  assert.equal(hist.get().timingItems.length, 1);

  const serializedV2 = JSON.parse(serializeStratV2Json(hydratedV2));
  assert.deepEqual(validateStratDocumentV2OrV1(serializedV2, schema), [], 'serializeStratV2Json output must validate against v2 schema');
  pass('strat-board.js keeps plain v1 clean, hydrates v2 layers & preserves v2 arrays across Undo/Redo');

  // 4. SVG markup respects layerVisibility across all 5 layers + escapes XSS
  const svgAll = renderStratBoardSvgMarkup(hydratedV2, { preview: true });
  assert.ok(svgAll.includes('data-sb-layer="before"'));
  assert.ok(svgAll.includes('data-sb-layer="after"'));
  assert.ok(svgAll.includes('data-sb-layer="utility"'));
  assert.ok(svgAll.includes('data-sb-layer="sightlines"'));
  assert.ok(svgAll.includes('data-sb-layer="timing"'));
  assert.ok(!svgAll.includes('<script>'), 'XSS script tag must be stripped/escaped');
  assert.ok(!svgAll.includes('<img '), 'XSS img tag must be stripped/escaped');

  const svgHiddenV2 = renderStratBoardSvgMarkup(hydratedV2, {
    preview: true,
    layerVisibility: { actual: false, suggested: false, utility: false, sightlines: false, timing: false },
  });
  assert.ok(!svgHiddenV2.includes('data-sb-layer="before"'));
  assert.ok(!svgHiddenV2.includes('data-sb-layer="after"'));
  assert.ok(!svgHiddenV2.includes('data-sb-layer="utility"'));
  assert.ok(!svgHiddenV2.includes('data-sb-layer="sightlines"'));
  assert.ok(!svgHiddenV2.includes('data-sb-layer="timing"'));
  pass('renderStratBoardSvgMarkup respects all 5 layerVisibility toggles and sanitizes XSS labels');

  // 5. mountStratBoard interactive layer toggle check (no Undo pollution)
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevLS = globalThis.localStorage;
  try {
    globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    globalThis.document = {
      createElement: (t) => createMiniDomElement(t),
      addEventListener: () => {},
      removeEventListener: () => {},
      body: createMiniDomElement('body'),
    };
    globalThis.window = { CS2I18n: { getLocale: () => 'en' } };

    const host = createMiniDomElement('div');
    const board = mountStratBoard(host, { initialDoc: hydratedV2, locale: 'en' });
    for (const k of STRAT_LAYER_KEYS) {
      assert.ok(host.innerHTML.includes(`data-sb-toggle-layer="${k}"`), `Sidebar must include toggle for layer ${k}`);
    }

    const utilBtn = createMiniDomElement('button');
    utilBtn.setAttribute('data-sb-toggle-layer', 'utility');
    utilBtn.closest = (sel) => (sel === '[data-sb-toggle-layer]' ? utilBtn : null);
    host.dispatchEvent({ type: 'click', target: utilBtn });

    assert.equal(board.getLayerVisibility().utility, false);
    assert.ok(host.innerHTML.includes('data-sb-action="undo" disabled'), 'Layer toggle must not dirty Undo stack');
    assert.ok(!host.innerHTML.includes('data-sb-layer="utility"'));

    board.setLayerVisibility({ utility: true, timing: false });
    assert.equal(board.getLayerVisibility().utility, true);
    assert.equal(board.getLayerVisibility().timing, false);

    const exportedV2 = board.toV2Document();
    assert.equal(exportedV2.schema_version, STRAT_SCHEMA_V2_VERSION);
    assert.equal(exportedV2.layer_visibility.timing, false);
    assert.deepEqual(validateStratDocumentV2OrV1(exportedV2, schema), [], 'board.toV2Document() must validate against v2 schema');

    board.toggleLayer('timing', true);
    assert.equal(board.getLayerVisibility().timing, true);
    board.unmount();
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.localStorage = prevLS;
  }
  pass('mountStratBoard renders 5 layer toggles, isolates toggles from Undo & exposes valid toV2Document()');

  // 6. Symmetric fa/en i18n keys, CSS rules & sw.js CORE_ASSETS / CACHE_NAME >= v164
  const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
  const lineupsCss = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/lineups.css'), 'utf8');
  const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  const swVer = Number(swSrc.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/)?.[1] || 0);

  const i18nKeys = [
    'layersAria',
    'layersHeading',
    'layerActual',
    'layerSuggested',
    'layerUtility',
    'layerSightlines',
    'layerTiming',
  ];
  const missingKeys = i18nKeys.filter((k) => (i18nSrc.match(new RegExp(`\\b${k}\\s*:`, 'g')) || []).length < 2);
  assert.equal(missingKeys.length, 0, `Missing fa/en i18n keys: ${missingKeys.join(', ')}`);
  assert.ok(lineupsCss.includes('.sb-layers-card'));
  assert.ok(lineupsCss.includes('.sb-layer-toggle'));
  assert.ok(swSrc.includes("'/js/components/strat-board-state.js'"), 'sw.js CORE_ASSETS must include strat-board-state.js');
  assert.ok(swVer >= 164, `sw.js CACHE_NAME must be >= v164 (got v${swVer})`);
  pass('Symmetric fa/en i18n keys, CSS styles, and sw.js CORE_ASSETS/v164 verified', `sw=v${swVer}`);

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
    runStratV2StateTests();
  } catch (err) {
    console.error('strat_v2_state_test.mjs FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  }
}
