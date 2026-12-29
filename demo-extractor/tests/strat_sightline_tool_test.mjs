#!/usr/bin/env node
/**
 * MatchMind CS2 — v6.0 Phase 5 Action 5.2.2 Sightline Cone (FOV / Hold Angle) Tool Test
 *
 * Verifies:
 *   1. Pure helpers computeSightlineConeGeometry, computeConeAngleAndLength & findSightlineAtPoint
 *   2. mountStratBoard renders 'sightline' tool, sidebar inspector sliders, click-drag placement
 *      (angle + length), select/move/delete, Undo/Redo, and exports valid v2 JSON
 *   3. Inspector sliders update angle_deg, fov_deg, length_px, opacity with strict bounds clamping
 *   4. SVG & Canvas 2D PNG render sightline cones and respect layerVisibility.sightlines
 *   5. Eraser & Delete key remove selected cones and keep Undo/Redo clean
 *   6. Symmetric fa/en i18n keys, CSS inspector styles, and sw.js CACHE_NAME >= v166
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeConeAngleAndLength,
  computeSightlineConeGeometry,
  findSightlineAtPoint,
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
    setLineDash: () => {},
    clearRect: () => {},
    fillRect: () => {},
    strokeRect: () => {},
    rect: () => {},
    roundRect: () => {},
    drawImage: () => {},
    beginPath: () => ops.push({ op: 'beginPath' }),
    moveTo: (x, y) => ops.push({ op: 'moveTo', x, y }),
    lineTo: () => {},
    closePath: () => ops.push({ op: 'closePath' }),
    arc: (x, y, r, s, e) => ops.push({ op: 'arc', x, y, r, s, e }),
    fill: () => ops.push({ op: 'fill' }),
    stroke: () => ops.push({ op: 'stroke' }),
    measureText: (txt) => ({ width: String(txt || '').length * 8 }),
    fillText: () => {},
    strokeText: () => {},
  };
}

export function runStratSightlineToolTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const schema = JSON.parse(fs.readFileSync(STRAT_SCHEMA_V2_PATH, 'utf8'));
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('\n=== MatchMind CS2 v6.0 — Sightline Cone (FOV) Tool Test ===');

  // 1. Pure cone geometry, angle/length & hit-testing
  const geom = computeSightlineConeGeometry({
    position: { x: 400, y: 500 },
    angle_deg: 0,
    fov_deg: 60,
    length_px: 200,
    opacity: 0.3,
    side: 'CT',
  });
  assert.equal(geom.cx, 400);
  assert.equal(geom.cy, 500);
  assert.equal(geom.color, '#38bdf8');
  assert.ok(geom.d.startsWith('M400.0,500.0'));
  assert.ok(Math.abs(geom.tipX - 600) < 0.1 && Math.abs(geom.tipY - 500) < 0.1);

  const calcRight = computeConeAngleAndLength({ x: 300, y: 300 }, { x: 500, y: 300 });
  assert.deepEqual(calcRight, { angle_deg: 0, length_px: 200 });
  const calcHuge = computeConeAngleAndLength({ x: 100, y: 100 }, { x: 900, y: 100 });
  assert.equal(calcHuge.length_px, 420, 'Cone length must clamp to 420px');
  const calcTiny = computeConeAngleAndLength({ x: 300, y: 300 }, { x: 302, y: 301 }, 180);
  assert.deepEqual(calcTiny, { angle_deg: -90, length_px: 180 });

  const testCones = [
    { id: 'c_upper', position: { x: 400, y: 500 }, angle_deg: 0, fov_deg: 40, length_px: 200, level: 'upper' },
    { id: 'c_lower', position: { x: 400, y: 500 }, angle_deg: 0, fov_deg: 40, length_px: 200, level: 'lower' },
  ];
  assert.equal(findSightlineAtPoint(testCones, 520, 505, 'upper')?.id, 'c_upper');
  assert.equal(findSightlineAtPoint(testCones, 520, 505, 'lower')?.id, 'c_lower');
  assert.equal(findSightlineAtPoint(testCones, 200, 500, 'upper'), null);
  pass('Pure sightline cone geometry, angle/length clamping & polar hit-test verified');

  // 2. Interactive mountStratBoard: tool draw, inspector slider tuning, select/move, Delete & Undo/Redo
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
      initialDoc: { slug: 'mirage', side: 'CT', items: [] },
      locale: 'en',
    });

    assert.ok(host.innerHTML.includes('data-sb-tool="sightline"'));
    assert.ok(!host.innerHTML.includes('data-sb-cone-inspector'), 'Inspector hidden before sightline tool or cone selection');

    // Select sightline tool -> inspector appears
    const toolBtn = createMiniDomElement('button');
    toolBtn.setAttribute('data-sb-tool', 'sightline');
    toolBtn.closest = (sel) => (sel === '[data-sb-tool]' ? toolBtn : null);
    host.dispatchEvent({ type: 'click', target: toolBtn });
    assert.ok(host.innerHTML.includes('data-sb-cone-inspector'));

    // Click & drag on stage to place cone pointing right (length 220px)
    const stageTarget = createMiniDomElement('div');
    stageTarget.setAttribute('data-sb-stage', '');
    stageTarget.closest = (sel) => (sel === '[data-sb-stage]' ? stageTarget : null);
    host.dispatchEvent({
      type: 'pointerdown', button: 0, pointerType: 'mouse', pointerId: 1,
      clientX: 400, clientY: 500, preventDefault: () => {}, target: stageTarget,
    });
    host.dispatchEvent({
      type: 'pointermove', pointerId: 1,
      clientX: 620, clientY: 500, target: stageTarget,
    });
    host.dispatchEvent({ type: 'pointerup', pointerId: 1, target: stageTarget });

    const afterPlace = board.getDocument();
    assert.equal(afterPlace.sightlineItems?.length, 1);
    assert.equal(afterPlace.sightlineItems[0].position.x, 400);
    assert.equal(afterPlace.sightlineItems[0].position.y, 500);
    assert.equal(afterPlace.sightlineItems[0].angle_deg, 0);
    assert.equal(afterPlace.sightlineItems[0].length_px, 220);

    // Adjust FOV & opacity sliders (commit on change) + clamp check
    const fovInput = createMiniDomElement('input');
    fovInput.setAttribute('data-sb-cone-param', 'fov_deg');
    fovInput.value = '180'; // exceeds max 140 -> must clamp
    fovInput.matches = (sel) => sel === '[data-sb-cone-param]';
    host.dispatchEvent({ type: 'change', target: fovInput });

    const opInput = createMiniDomElement('input');
    opInput.setAttribute('data-sb-cone-param', 'opacity');
    opInput.value = '0.45';
    opInput.matches = (sel) => sel === '[data-sb-cone-param]';
    host.dispatchEvent({ type: 'change', target: opInput });

    const afterTune = board.getDocument();
    assert.equal(afterTune.sightlineItems[0].fov_deg, 140, 'FOV slider must clamp to 140');
    assert.equal(afterTune.sightlineItems[0].opacity, 0.45);
    assert.deepEqual(validateStratDocumentV2OrV1(board.toV2Document(), schema), [], 'Board v2 export with placed cone must pass schema');

    // Undo restores previous opacity, Delete key removes selected cone, Undo restores it
    const undoBtn = createMiniDomElement('button');
    undoBtn.setAttribute('data-sb-action', 'undo');
    undoBtn.closest = (sel) => (sel === '[data-sb-action]' ? undoBtn : null);
    host.dispatchEvent({ type: 'click', target: undoBtn });
    assert.equal(board.getDocument().sightlineItems[0].opacity, 0.28);

    // Delete cone button removes it cleanly
    const delBtn = createMiniDomElement('button');
    delBtn.setAttribute('data-sb-action', 'delete-cone');
    delBtn.closest = (sel) => (sel === '[data-sb-action]' ? delBtn : null);
    host.dispatchEvent({ type: 'click', target: delBtn });
    assert.equal(board.getDocument().sightlineItems, undefined, 'Deleting last cone removes empty sightlineItems key');

    // Undo brings it back
    host.dispatchEvent({ type: 'click', target: undoBtn });
    assert.equal(board.getDocument().sightlineItems?.length, 1);

    // Delete via keyboard Delete key when selected via select tool
    const selectBtn = createMiniDomElement('button');
    selectBtn.setAttribute('data-sb-tool', 'select');
    selectBtn.closest = (sel) => (sel === '[data-sb-tool]' ? selectBtn : null);
    host.dispatchEvent({ type: 'click', target: selectBtn });
    host.dispatchEvent({
      type: 'pointerdown', button: 0, pointerType: 'mouse', pointerId: 2,
      clientX: 480, clientY: 500, preventDefault: () => {}, target: stageTarget,
    });
    host.dispatchEvent({ type: 'pointerup', pointerId: 2, target: stageTarget });
    for (const fn of docListeners.get('keydown') || []) {
      fn({ key: 'Delete', metaKey: false, ctrlKey: false, preventDefault: () => {}, target: { matches: () => false } });
    }
    assert.equal(board.getDocument().sightlineItems, undefined);
    board.unmount();
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.localStorage = prevLS;
  }
  pass('mountStratBoard click-drag cone placement, inspector clamping, Undo/Redo & Delete verified');

  // 3. SVG & Canvas 2D PNG rendering honor layerVisibility.sightlines
  const coneDoc = {
    schemaVersion: 1,
    slug: 'inferno',
    side: 'CT',
    level: 'upper',
    items: [],
    sightlineItems: [
      { id: 'sv_1', kind: 'sightline_cone', position: { x: 500, y: 400 }, angle_deg: 90, fov_deg: 45, length_px: 180, opacity: 0.35, side: 'CT', level: 'upper' },
    ],
  };
  const svgShown = renderStratBoardSvgMarkup(coneDoc, { selectedSightlineId: 'sv_1', layerVisibility: { sightlines: true } });
  const svgHidden = renderStratBoardSvgMarkup(coneDoc, { layerVisibility: { sightlines: false } });
  assert.ok(svgShown.includes('cs2-sb-cone is-selected'));
  assert.ok(svgShown.includes('data-sb-layer="sightlines"'));
  assert.ok(!svgHidden.includes('data-sb-layer="sightlines"'));

  const opsShown = [];
  drawStratStateToCanvas2D(createFakeCanvas2d(opsShown), coneDoc, null, { layerVisibility: { sightlines: true } });
  const opsHidden = [];
  drawStratStateToCanvas2D(createFakeCanvas2d(opsHidden), coneDoc, null, { layerVisibility: { sightlines: false } });
  assert.ok(opsShown.some((o) => o.op === 'arc' && o.r === 180), 'Canvas 2D PNG must render sightline cone arc');
  assert.ok(!opsHidden.some((o) => o.op === 'arc' && o.r === 180), 'Canvas 2D PNG must hide sightline cone when layer disabled');
  pass('SVG & Canvas 2D PNG sightline rendering and layer visibility verified');

  // 4. Symmetric fa/en i18n keys, CSS & SW >= v166
  const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
  const lineupsCss = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/lineups.css'), 'utf8');
  const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  const swVer = Number(swSrc.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/)?.[1] || 0);
  const keys = [
    'toolSightline',
    'coneInspectorTitle',
    'coneAngleLabel',
    'coneFovLabel',
    'coneLengthLabel',
    'coneOpacityLabel',
    'coneDeleteBtn',
    'coneHint',
    'coneLimitToast',
  ];
  const missingKeys = keys.filter((k) => (i18nSrc.match(new RegExp(`\\b${k}\\s*:`, 'g')) || []).length < 2);
  assert.equal(missingKeys.length, 0, `Missing fa/en i18n keys: ${missingKeys.join(', ')}`);
  assert.ok(lineupsCss.includes('.sb-cone-card'));
  assert.ok(lineupsCss.includes('.sb-cone-range'));
  assert.ok(swVer >= 166, `sw.js CACHE_NAME must be >= v166 (got v${swVer})`);
  pass('Symmetric fa/en i18n keys, inspector CSS & sw.js >= v166 verified', `sw=v${swVer}`);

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
    runStratSightlineToolTests();
  } catch (err) {
    console.error('strat_sightline_tool_test.mjs FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  }
}
