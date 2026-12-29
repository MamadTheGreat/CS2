#!/usr/bin/env node
/**
 * MatchMind CS2 — v6.0 Phase 5 Action 5.2.3 Utility Throw Vector & Timing Phase Badges Test
 *
 * Verifies:
 *   1. Pure helpers STRAT_PHASE_BADGE_STYLE, STRAT_UTILITY_DEFAULT_RADII,
 *      formatPhaseOffsetLabel, findUtilityVectorAtPoint & findTimingMarkerAtPoint
 *   2. mountStratBoard renders 'utility_vector' tool, .sb-phases-picker (0s/+3s/+6s),
 *      phase stamping on arrows, click-drag vector placement, inspector radius clamping,
 *      throw_style updates, v2 schema validation, Undo/Redo preservation & Delete key
 *   3. SVG & Canvas 2D PNG render utility vectors, timing markers & phase badges while
 *      honoring layerVisibility.utility / layerVisibility.timing and escaping XSS labels
 *   4. Symmetric fa/en i18n keys, CSS phase chip styles, and sw.js CACHE_NAME >= v167
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  STRAT_PHASE_BADGE_STYLE,
  STRAT_UTILITY_DEFAULT_RADII,
  findTimingMarkerAtPoint,
  findUtilityVectorAtPoint,
  formatPhaseOffsetLabel,
} from '../../public/js/components/strat-board-state.js';
import {
  drawStratStateToCanvas2D,
  mountStratBoard,
  renderStratBoardSvgMarkup,
} from '../../public/js/components/strat-board.js';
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
    classList: { add: () => {}, remove: () => {}, toggle: () => false, contains: () => false },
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
      const list = listeners.get(String(ev)) || [];
      listeners.set(String(ev), list.filter((f) => f !== fn));
    },
    dispatchEvent: (evObj) => {
      const list = listeners.get(String(evObj?.type || '')) || [];
      for (const fn of list) fn(evObj);
    },
    appendChild: (c) => c,
    remove: () => {},
    closest: (sel) => {
      const m = String(sel || '').match(/^\[([^\]]+)\]$/);
      if (m && el.hasAttribute(m[1])) return el;
      return null;
    },
    matches: () => false,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1024, height: 1024, right: 1024, bottom: 1024 }),
    querySelector: (sel) => {
      if (sel === '[data-sb-stage]' || sel === '.cs2-sb-svg') {
        const stub = createMiniDomElement('div');
        stub.querySelector = () => stub;
        return stub;
      }
      return null;
    },
    querySelectorAll: () => [],
    get innerHTML() { return _innerHTML; },
    set innerHTML(val) { _innerHTML = String(val || ''); },
    get textContent() { return _textContent; },
    set textContent(val) { _textContent = String(val || ''); },
  };
  return el;
}

function createFakeCanvas2d(ops) {
  return {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'round',
    lineJoin: 'round',
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save: () => ops.push({ op: 'save' }),
    restore: () => ops.push({ op: 'restore' }),
    setLineDash: (d) => ops.push({ op: 'setLineDash', d: Array.isArray(d) ? [...d] : [] }),
    clearRect: () => {},
    fillRect: () => {},
    strokeRect: () => {},
    rect: () => {},
    roundRect: () => {},
    drawImage: () => {},
    beginPath: () => ops.push({ op: 'beginPath' }),
    moveTo: (x, y) => ops.push({ op: 'moveTo', x, y }),
    lineTo: (x, y) => ops.push({ op: 'lineTo', x, y }),
    closePath: () => ops.push({ op: 'closePath' }),
    arc: (x, y, r, s, e) => ops.push({ op: 'arc', x, y, r, s, e }),
    fill: () => ops.push({ op: 'fill' }),
    stroke: () => ops.push({ op: 'stroke' }),
    measureText: (txt) => ({ width: String(txt || '').length * 8 }),
    fillText: (txt, x, y) => ops.push({ op: 'fillText', txt: String(txt), x, y }),
    strokeText: (txt, x, y) => ops.push({ op: 'strokeText', txt: String(txt), x, y }),
  };
}

export function runStratUtilityTimingTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const schema = JSON.parse(fs.readFileSync(STRAT_SCHEMA_V2_PATH, 'utf8'));
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('\n=== MatchMind CS2 v6.0 — Utility Throw Vector & Timing Phase Badges Test ===');

  // 1. Pure helpers: style maps, label formatter & hit-testing (level-isolated)
  assert.equal(STRAT_PHASE_BADGE_STYLE.phase_1.label, '0s');
  assert.equal(STRAT_PHASE_BADGE_STYLE.phase_2.label, '+3s');
  assert.equal(STRAT_PHASE_BADGE_STYLE.phase_3.label, '+6s');
  assert.equal(STRAT_UTILITY_DEFAULT_RADII.smoke, 36);
  assert.equal(STRAT_UTILITY_DEFAULT_RADII.molotov, 32);
  assert.equal(STRAT_UTILITY_DEFAULT_RADII.he, 28);
  assert.equal(STRAT_UTILITY_DEFAULT_RADII.flash, 22);

  assert.equal(formatPhaseOffsetLabel('phase_1'), '0s');
  assert.equal(formatPhaseOffsetLabel('phase_2'), '+3s');
  assert.equal(formatPhaseOffsetLabel('phase_3'), '+6s');
  assert.equal(formatPhaseOffsetLabel('phase_1', 0), '0s');
  assert.equal(formatPhaseOffsetLabel('phase_2', 4.5), '+4.5s');
  assert.equal(formatPhaseOffsetLabel('', 999), '+120s');
  assert.equal(formatPhaseOffsetLabel(''), '');

  const testVecs = [
    {
      id: 'uv_upper',
      origin: { x: 200, y: 200 },
      landing: { x: 400, y: 200 },
      radius: 36,
      level: 'upper',
    },
    {
      id: 'uv_lower',
      origin: { x: 200, y: 200 },
      landing: { x: 400, y: 200 },
      radius: 36,
      level: 'lower',
    },
  ];
  assert.equal(findUtilityVectorAtPoint(testVecs, 415, 210, 'upper')?.id, 'uv_upper', 'landing hit');
  assert.equal(findUtilityVectorAtPoint(testVecs, 205, 208, 'upper')?.id, 'uv_upper', 'origin hit');
  assert.equal(findUtilityVectorAtPoint(testVecs, 300, 206, 'upper')?.id, 'uv_upper', 'line segment hit');
  assert.equal(findUtilityVectorAtPoint(testVecs, 400, 200, 'lower')?.id, 'uv_lower', 'level isolation');
  assert.equal(findUtilityVectorAtPoint(testVecs, 700, 700, 'upper'), null, 'miss outside vector');

  const testMarkers = [
    { id: 'tm_u', position: { x: 500, y: 500 }, level: 'upper' },
    { id: 'tm_l', position: { x: 500, y: 500 }, level: 'lower' },
  ];
  assert.equal(findTimingMarkerAtPoint(testMarkers, 510, 505, 'upper')?.id, 'tm_u');
  assert.equal(findTimingMarkerAtPoint(testMarkers, 510, 505, 'lower')?.id, 'tm_l');
  assert.equal(findTimingMarkerAtPoint(testMarkers, 800, 800, 'upper'), null);
  pass('Pure phase badge styles, offset formatter & level-isolated hit-testing verified');

  // 2. Interactive mountStratBoard: phase stamping on arrows, utility_vector placement, inspector & Undo/Redo
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevLS = globalThis.localStorage;
  try {
    const docListeners = new Map();
    const bodyEl = createMiniDomElement('body');
    globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    globalThis.document = {
      createElement: (t) => createMiniDomElement(t),
      getElementById: () => null,
      addEventListener: (ev, fn) => {
        if (!docListeners.has(ev)) docListeners.set(ev, []);
        docListeners.get(ev).push(fn);
      },
      removeEventListener: (ev, fn) => {
        const list = docListeners.get(ev) || [];
        docListeners.set(ev, list.filter((f) => f !== fn));
      },
      body: bodyEl,
    };
    globalThis.window = { CS2I18n: { getLocale: () => 'en' } };

    const host = createMiniDomElement('div');
    const board = mountStratBoard(host, {
      initialDoc: { slug: 'mirage', side: 'T', items: [] },
      locale: 'en',
    });

    assert.ok(host.innerHTML.includes('data-sb-tool="utility_vector"'));
    assert.ok(host.innerHTML.includes('sb-phases-picker'));
    assert.ok(host.innerHTML.includes('data-sb-phase="phase_1"'));
    assert.ok(host.innerHTML.includes('data-sb-phase="phase_2"'));
    assert.ok(host.innerHTML.includes('data-sb-phase="phase_3"'));
    assert.ok(!host.innerHTML.includes('data-sb-uvec-inspector'), 'Inspector hidden before utility_vector tool or selection');

    // Pick phase_2 (+3s) and draw an arrow -> must stamp phase & offset_sec and render SVG badge
    const phase2Btn = createMiniDomElement('button');
    phase2Btn.setAttribute('data-sb-phase', 'phase_2');
    phase2Btn.closest = (sel) => (sel === '[data-sb-phase]' ? phase2Btn : null);
    host.dispatchEvent({ type: 'click', target: phase2Btn });

    const stageTarget = createMiniDomElement('div');
    stageTarget.setAttribute('data-sb-stage', '');
    stageTarget.closest = (sel) => (sel === '[data-sb-stage]' ? stageTarget : null);

    const arrowBtn = createMiniDomElement('button');
    arrowBtn.setAttribute('data-sb-tool', 'arrow');
    arrowBtn.closest = (sel) => (sel === '[data-sb-tool]' ? arrowBtn : null);
    host.dispatchEvent({ type: 'click', target: arrowBtn });

    host.dispatchEvent({
      type: 'pointerdown', button: 0, pointerType: 'mouse', pointerId: 1,
      clientX: 220, clientY: 300, preventDefault: () => {}, target: stageTarget,
    });
    host.dispatchEvent({
      type: 'pointermove', pointerId: 1,
      clientX: 380, clientY: 300, target: stageTarget,
    });
    host.dispatchEvent({ type: 'pointerup', pointerId: 1, target: stageTarget });

    const afterArrow = board.getDocument();
    assert.equal(afterArrow.items.length, 1);
    assert.equal(afterArrow.items[0].phase, 'phase_2');
    assert.equal(afterArrow.items[0].offset_sec, 3);
    assert.ok(host.innerHTML.includes('data-sb-phase-badge="phase_2"'));
    assert.ok(host.innerHTML.includes('+3s'));

    // Switch to utility_vector tool -> inspector opens
    const uvecToolBtn = createMiniDomElement('button');
    uvecToolBtn.setAttribute('data-sb-tool', 'utility_vector');
    uvecToolBtn.closest = (sel) => (sel === '[data-sb-tool]' ? uvecToolBtn : null);
    host.dispatchEvent({ type: 'click', target: uvecToolBtn });
    assert.ok(host.innerHTML.includes('data-sb-uvec-inspector'));

    // Change grenade preset to molotov -> default radius becomes 32
    const molBtn = createMiniDomElement('button');
    molBtn.setAttribute('data-sb-uvec-grenade', 'molotov');
    molBtn.closest = (sel) => (sel === '[data-sb-uvec-grenade]' ? molBtn : null);
    host.dispatchEvent({ type: 'click', target: molBtn });

    // Click & drag from origin (300, 600) to landing (540, 440)
    host.dispatchEvent({
      type: 'pointerdown', button: 0, pointerType: 'mouse', pointerId: 2,
      clientX: 300, clientY: 600, preventDefault: () => {}, target: stageTarget,
    });
    host.dispatchEvent({
      type: 'pointermove', pointerId: 2,
      clientX: 540, clientY: 440, target: stageTarget,
    });
    host.dispatchEvent({ type: 'pointerup', pointerId: 2, target: stageTarget });

    const afterVec = board.getDocument();
    assert.equal(afterVec.utilityItems?.length, 1);
    assert.equal(afterVec.utilityItems[0].grenade, 'molotov');
    assert.equal(afterVec.utilityItems[0].radius, 32);
    assert.equal(afterVec.utilityItems[0].origin.x, 300);
    assert.equal(afterVec.utilityItems[0].origin.y, 600);
    assert.equal(afterVec.utilityItems[0].landing.x, 540);
    assert.equal(afterVec.utilityItems[0].landing.y, 440);
    assert.equal(afterVec.utilityItems[0].phase, 'phase_2');
    assert.equal(afterVec.utilityItems[0].offset_sec, 3);

    // Adjust radius slider (>120 must clamp to 120) and throw_style
    const radInput = createMiniDomElement('input');
    radInput.setAttribute('data-sb-uvec-param', 'radius');
    radInput.value = '200';
    radInput.matches = (sel) => sel === '[data-sb-uvec-param]';
    host.dispatchEvent({ type: 'change', target: radInput });

    const styleSelect = createMiniDomElement('select');
    styleSelect.setAttribute('data-sb-uvec-param', 'throw_style');
    styleSelect.value = 'jumpthrow';
    styleSelect.matches = (sel) => sel === '[data-sb-uvec-param]';
    host.dispatchEvent({ type: 'change', target: styleSelect });

    const afterTune = board.getDocument();
    assert.equal(afterTune.utilityItems[0].radius, 120, 'Radius slider must clamp to 120');
    assert.equal(afterTune.utilityItems[0].throw_style, 'jumpthrow');
    assert.deepEqual(
      validateStratDocumentV2OrV1(board.toV2Document(), schema),
      [],
      'Board v2 export with phased arrow & utility_vector must pass schema'
    );

    // Undo restores previous throw_style while keeping vector selected
    const undoBtn = createMiniDomElement('button');
    undoBtn.setAttribute('data-sb-action', 'undo');
    undoBtn.closest = (sel) => (sel === '[data-sb-action]' ? undoBtn : null);
    host.dispatchEvent({ type: 'click', target: undoBtn });
    assert.equal(board.getDocument().utilityItems[0].throw_style, 'stand');

    // Delete via inspector button removes empty utilityItems key
    const delBtn = createMiniDomElement('button');
    delBtn.setAttribute('data-sb-action', 'delete-uvec');
    delBtn.closest = (sel) => (sel === '[data-sb-action]' ? delBtn : null);
    host.dispatchEvent({ type: 'click', target: delBtn });
    assert.equal(board.getDocument().utilityItems, undefined, 'Deleting last vector removes empty utilityItems key');

    // Undo restores vector; select & Delete key removes it again
    host.dispatchEvent({ type: 'click', target: undoBtn });
    assert.equal(board.getDocument().utilityItems?.length, 1);

    const selectBtn = createMiniDomElement('button');
    selectBtn.setAttribute('data-sb-tool', 'select');
    selectBtn.closest = (sel) => (sel === '[data-sb-tool]' ? selectBtn : null);
    host.dispatchEvent({ type: 'click', target: selectBtn });
    host.dispatchEvent({
      type: 'pointerdown', button: 0, pointerType: 'mouse', pointerId: 3,
      clientX: 420, clientY: 520, preventDefault: () => {}, target: stageTarget,
    });
    host.dispatchEvent({ type: 'pointerup', pointerId: 3, target: stageTarget });
    for (const fn of docListeners.get('keydown') || []) {
      fn({ key: 'Delete', metaKey: false, ctrlKey: false, preventDefault: () => {}, target: { matches: () => false } });
    }
    assert.equal(board.getDocument().utilityItems, undefined);
    board.unmount();
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.localStorage = prevLS;
  }
  pass('mountStratBoard phase stamping, utility_vector placement, inspector clamping, Undo/Redo & Delete verified');

  // 3. SVG & Canvas 2D PNG rendering honor layerVisibility.utility/timing & escape XSS
  const fullDoc = {
    schemaVersion: 1,
    slug: 'inferno',
    side: 'T',
    level: 'upper',
    items: [
      {
        id: 'ar_p1',
        kind: 'arrow',
        color: '#c8f36b',
        points: [{ x: 180, y: 260 }, { x: 340, y: 260 }],
        phase: 'phase_1',
        offset_sec: 0,
        level: 'upper',
      },
    ],
    utilityItems: [
      {
        id: 'uv_1',
        kind: 'utility_vector',
        grenade: 'smoke',
        origin: { x: 200, y: 700 },
        landing: { x: 520, y: 500 },
        radius: 36,
        throw_style: 'jumpthrow',
        phase: 'phase_3',
        offset_sec: 6,
        level: 'upper',
      },
    ],
    timingItems: [
      {
        id: 'tm_1',
        kind: 'timing_marker',
        position: { x: 520, y: 420 },
        phase: 'phase_3',
        offset_sec: 6,
        label: '<b>xss</b>',
        level: 'upper',
      },
    ],
  };

  const svgShown = renderStratBoardSvgMarkup(fullDoc, {
    selectedUtilityId: 'uv_1',
    layerVisibility: { utility: true, timing: true },
  });
  const svgHidden = renderStratBoardSvgMarkup(fullDoc, {
    layerVisibility: { utility: false, timing: false },
  });
  assert.ok(svgShown.includes('data-sb-layer="utility"'));
  assert.ok(svgShown.includes('data-sb-layer="timing"'));
  assert.ok(svgShown.includes('cs2-sb-util-vec is-selected'));
  assert.ok(svgShown.includes('data-sb-phase-badge="phase_1"'));
  assert.ok(svgShown.includes('data-sb-phase-badge="phase_3"'));
  assert.ok(svgShown.includes('+6s'));
  assert.ok(!svgShown.includes('<b>xss</b>'), 'Timing marker label must never contain raw HTML');
  assert.ok(svgShown.includes('bxss/b'), 'Timing marker label sanitized by cleanText');
  assert.ok(!svgHidden.includes('data-sb-layer="utility"'));
  assert.ok(!svgHidden.includes('data-sb-layer="timing"'));

  const opsShown = [];
  drawStratStateToCanvas2D(createFakeCanvas2d(opsShown), fullDoc, null, {
    layerVisibility: { utility: true, timing: true },
  });
  const opsHidden = [];
  drawStratStateToCanvas2D(createFakeCanvas2d(opsHidden), fullDoc, null, {
    layerVisibility: { utility: false, timing: false },
  });
  assert.ok(opsShown.some((o) => o.op === 'arc' && o.r === 36), 'Canvas 2D PNG must draw utility blast radius');
  assert.ok(opsShown.some((o) => o.op === 'fillText' && o.txt === '0s'), 'Canvas 2D PNG must draw arrow phase badge');
  assert.ok(opsShown.some((o) => o.op === 'fillText' && o.txt === '+6s'), 'Canvas 2D PNG must draw vector phase badge');
  assert.ok(opsShown.some((o) => o.op === 'fillText' && o.txt === 'bxss/b'), 'Canvas 2D PNG draws sanitized timing marker');
  assert.ok(!opsHidden.some((o) => o.op === 'arc' && o.r === 36), 'Canvas 2D PNG must hide utility vectors when layer disabled');
  assert.ok(!opsHidden.some((o) => o.op === 'fillText' && o.txt === 'bxss/b'), 'Canvas 2D PNG must hide timing markers when layer disabled');
  pass('SVG & Canvas 2D PNG rendering, layer visibility & XSS escaping verified');

  // 4. Symmetric fa/en i18n keys, CSS & SW >= v167
  const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
  const lineupsCss = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/lineups.css'), 'utf8');
  const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  const swVer = Number(swSrc.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/)?.[1] || 0);
  const keys = [
    'toolUtilityVector',
    'phaseAria',
    'phaseNone',
    'uvecInspectorTitle',
    'uvecGrenadeLabel',
    'uvecRadiusLabel',
    'uvecThrowStyleLabel',
    'uvecDeleteBtn',
    'uvecHint',
    'uvecLimitToast',
  ];
  const missingKeys = keys.filter((k) => (i18nSrc.match(new RegExp(`\\b${k}\\s*:`, 'g')) || []).length < 2);
  assert.equal(missingKeys.length, 0, `Missing fa/en i18n keys: ${missingKeys.join(', ')}`);
  assert.ok(lineupsCss.includes('.sb-phases-picker'));
  assert.ok(lineupsCss.includes('.sb-phase-chip'));
  assert.ok(swVer >= 167, `sw.js CACHE_NAME must be >= v167 (got v${swVer})`);
  pass('Symmetric fa/en i18n keys, phase chip CSS & sw.js >= v167 verified', `sw=v${swVer}`);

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
    runStratUtilityTimingTests();
  } catch (err) {
    console.error('strat_utility_timing_test.mjs FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  }
}
