#!/usr/bin/env node
/**
 * MatchMind CS2 — v6.0 Phase 5 Action 5.2.1 Before / After / Overlay Canvas Mode Test
 *
 * Verifies:
 *   1. Pure helpers applyCompareModeToVisibility, deriveCompareModeFromVisibility, cycleCompareMode
 *   2. mountStratBoard renders data-sb-canvas-compare frame & floating badge only when beforeItems exist
 *   3. Two-way sync between compareMode buttons/API and actual/suggested layer toggles with zero Undo pollution
 *   4. Keyboard shortcut 'B' cycles overlay -> before -> after -> overlay and ignores text inputs
 *   5. Drawing on the canvas while in 'before' mode auto-switches to 'overlay' so edits remain visible
 *   6. drawStratStateToCanvas2D honors compareMode & layerVisibility and preserves Before/After PNG legend
 *   7. Symmetric fa/en i18n keys, logical RTL/LTR CSS, and sw.js CACHE_NAME >= v165
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyCompareModeToVisibility,
  cycleCompareMode,
  deriveCompareModeFromVisibility,
} from '../../public/js/components/strat-board-state.js';
import {
  drawStratStateToCanvas2D,
  mountStratBoard,
} from '../../public/js/components/strat-board.js';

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
    closest: (sel) => {
      const m = String(sel || '').match(/^\[([^\]]+)\]$/);
      if (m && el.hasAttribute(m[1])) return el;
      return null;
    },
    matches: () => false,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 680, height: 680, right: 680, bottom: 680 }),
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
    setLineDash: (arr) => ops.push({ op: 'setLineDash', arr: [...arr] }),
    clearRect: () => {},
    fillRect: () => {},
    strokeRect: () => {},
    rect: () => {},
    roundRect: () => {},
    drawImage: () => {},
    beginPath: () => {},
    moveTo: (x, y) => ops.push({ op: 'moveTo', x, y }),
    lineTo: (x, y) => ops.push({ op: 'lineTo', x, y }),
    closePath: () => {},
    arc: (x, y, r) => ops.push({ op: 'arc', x, y, r }),
    fill: () => ops.push({ op: 'fill' }),
    stroke: () => ops.push({ op: 'stroke' }),
    measureText: (txt) => ({ width: String(txt || '').length * 8 }),
    fillText: (txt, x, y) => ops.push({ op: 'fillText', txt: String(txt || ''), x, y }),
    strokeText: (txt, x, y) => ops.push({ op: 'strokeText', txt: String(txt || ''), x, y }),
  };
}

function buildCompareDoc(compareMode = 'overlay') {
  return {
    schemaVersion: 1,
    id: 'strat_cmp_521',
    slug: 'mirage',
    side: 'CT',
    level: 'upper',
    title: 'A Ramp Before/After',
    compareMode,
    isCoachDraft: true,
    beforeItems: [
      { id: 'b1', kind: 'token', label: 'CT1', side: 'CT', x: 520, y: 500, level: 'upper' },
    ],
    items: [
      { id: 'a1', kind: 'token', label: 'CT1', side: 'CT', x: 600, y: 460, level: 'upper' },
      { id: 'a2', kind: 'smoke', x: 430, y: 610, level: 'upper' },
    ],
    utilityItems: [
      {
        id: 'u1', kind: 'utility_vector', grenade: 'smoke',
        origin: { x: 610, y: 450 }, landing: { x: 430, y: 610 }, radius: 30, level: 'upper',
      },
    ],
    notes: 'Compare actual vs suggested',
  };
}

export function runStratCompareModeTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('\n=== MatchMind CS2 v6.0 — Strat Board Before/After/Overlay Test ===');

  // 1. Pure compare-mode helpers
  assert.deepEqual(applyCompareModeToVisibility('before', { utility: false }), {
    actual: true,
    suggested: false,
    utility: false,
    sightlines: true,
    timing: true,
  });
  assert.deepEqual(applyCompareModeToVisibility('after', { utility: false }), {
    actual: false,
    suggested: true,
    utility: false,
    sightlines: true,
    timing: true,
  });
  assert.deepEqual(applyCompareModeToVisibility('overlay', { actual: false, suggested: false, timing: false }), {
    actual: true,
    suggested: true,
    utility: true,
    sightlines: true,
    timing: false,
  });
  assert.equal(deriveCompareModeFromVisibility({ actual: true, suggested: false }, true), 'before');
  assert.equal(deriveCompareModeFromVisibility({ actual: false, suggested: true }, true), 'after');
  assert.equal(deriveCompareModeFromVisibility({ actual: true, suggested: true }, true), 'overlay');
  assert.equal(deriveCompareModeFromVisibility({ actual: true, suggested: false }, false), 'after');
  assert.equal(cycleCompareMode('overlay'), 'before');
  assert.equal(cycleCompareMode('before'), 'after');
  assert.equal(cycleCompareMode('after'), 'overlay');
  pass('Pure compare-mode sync helpers and cycle order verified');

  // 2. Interactive mountStratBoard: canvas badge, two-way toggle sync, hotkey B, auto-overlay on draw
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevLS = globalThis.localStorage;
  try {
    const docListeners = new Map();
    globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    const bodyEl = createMiniDomElement('body');
    bodyEl.appendChild = (child) => child;
    globalThis.document = {
      createElement: (t) => {
        const el = createMiniDomElement(t);
        el.appendChild = (c) => c;
        el.remove = () => {};
        el.classList = { add: () => {}, remove: () => {}, toggle: () => false, contains: () => false };
        return el;
      },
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

    // Plain board without beforeItems must NOT render compare badge
    const plainHost = createMiniDomElement('div');
    const plainBoard = mountStratBoard(plainHost, {
      initialDoc: { slug: 'mirage', side: 'T', items: [] },
      locale: 'en',
    });
    assert.ok(!plainHost.innerHTML.includes('data-sb-canvas-compare'));
    assert.ok(!plainHost.innerHTML.includes('sb-stage-compare-badge'));
    assert.equal(plainBoard.getCompareMode(), 'after');
    plainBoard.unmount();

    // Rich Before/After board
    const host = createMiniDomElement('div');
    const board = mountStratBoard(host, {
      initialDoc: buildCompareDoc('overlay'),
      locale: 'en',
    });
    assert.ok(host.innerHTML.includes('data-sb-canvas-compare="overlay"'));
    assert.ok(host.innerHTML.includes('sb-stage-compare-badge is-overlay'));
    assert.ok(host.innerHTML.includes('aria-keyshortcuts="B"'));

    // setCompareMode synchronizes layerVisibility with zero Undo pollution
    assert.equal(board.setCompareMode('before'), 'before');
    assert.equal(board.getLayerVisibility().actual, true);
    assert.equal(board.getLayerVisibility().suggested, false);
    assert.ok(host.innerHTML.includes('data-sb-canvas-compare="before"'));
    assert.ok(host.innerHTML.includes('data-sb-layer="before"'));
    assert.ok(!host.innerHTML.includes('data-sb-layer="after"'));
    assert.ok(host.innerHTML.includes('data-sb-action="undo" disabled'));

    // Toggling layer 'suggested' back ON derives compareMode === 'overlay'
    board.toggleLayer('suggested', true);
    assert.equal(board.getCompareMode(), 'overlay');
    assert.ok(host.innerHTML.includes('data-sb-canvas-compare="overlay"'));

    // Toggling layer 'actual' OFF derives compareMode === 'after'
    board.toggleLayer('actual', false);
    assert.equal(board.getCompareMode(), 'after');
    assert.ok(host.innerHTML.includes('data-sb-canvas-compare="after"'));

    // Hotkey 'B' cycles after -> overlay -> before, ignored inside inputs
    const keyHandlers = docListeners.get('keydown') || [];
    const dispatchKey = (key, inInput = false) => {
      for (const fn of keyHandlers) {
        fn({
          key,
          metaKey: false,
          ctrlKey: false,
          altKey: false,
          preventDefault: () => {},
          target: { matches: (sel) => inInput && sel.includes('input') },
        });
      }
    };
    dispatchKey('b', true);
    assert.equal(board.getCompareMode(), 'after', 'Hotkey B must be ignored inside text inputs');
    dispatchKey('b', false);
    assert.equal(board.getCompareMode(), 'overlay');
    dispatchKey('B', false);
    assert.equal(board.getCompareMode(), 'before');
    assert.ok(host.innerHTML.includes('data-sb-action="undo" disabled'), 'Hotkey compare cycling must not dirty Undo');

    // Drawing a tool (smoke) while in 'before' mode auto-switches to 'overlay'
    const smokeBtn = createMiniDomElement('button');
    smokeBtn.setAttribute('data-sb-tool', 'smoke');
    smokeBtn.closest = (sel) => (sel === '[data-sb-tool]' ? smokeBtn : null);
    host.dispatchEvent({ type: 'click', target: smokeBtn });

    const stageTarget = createMiniDomElement('div');
    stageTarget.setAttribute('data-sb-stage', '');
    stageTarget.closest = (sel) => (sel === '[data-sb-stage]' ? stageTarget : null);
    host.dispatchEvent({
      type: 'pointerdown',
      button: 0,
      pointerType: 'mouse',
      pointerId: 1,
      clientX: 300,
      clientY: 300,
      preventDefault: () => {},
      target: stageTarget,
    });
    assert.equal(board.getCompareMode(), 'overlay', 'Drawing while in Before mode must auto-switch to Overlay');
    assert.equal(board.getLayerVisibility().suggested, true);
    assert.equal(board.getDocument().items.length, 3, 'New smoke item must be placed on suggested layer');

    board.unmount();
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.localStorage = prevLS;
  }
  pass('mountStratBoard frame badge, two-way toggle sync, B hotkey & auto-overlay on draw verified');

  // 3. Canvas 2D PNG export honors compareMode & layerVisibility and preserves legend
  const doc = buildCompareDoc('overlay');
  const opsBefore = [];
  drawStratStateToCanvas2D(createFakeCanvas2d(opsBefore), doc, null, {
    compareMode: 'before',
    layerVisibility: applyCompareModeToVisibility('before'),
  });
  const opsAfter = [];
  drawStratStateToCanvas2D(createFakeCanvas2d(opsAfter), doc, null, {
    compareMode: 'after',
    layerVisibility: applyCompareModeToVisibility('after'),
  });
  assert.ok(opsBefore.some((o) => o.op === 'fillText' && o.txt.includes('Before (dashed) vs After (solid) · before')));
  assert.ok(!opsBefore.some((o) => o.op === 'arc' && o.r === 28), 'Before PNG must not draw suggested smoke');
  assert.ok(opsBefore.some((o) => o.op === 'arc' && o.r === 30), 'Independent utility_vector layer stays visible when layerVisibility.utility is true');
  assert.ok(opsAfter.some((o) => o.op === 'fillText' && o.txt.includes('Before (dashed) vs After (solid) · after')));
  assert.ok(opsAfter.some((o) => o.op === 'arc' && o.r === 28), 'After PNG must draw suggested smoke');
  pass('Canvas 2D PNG export honors Before/After/Overlay mode & preserves legend');

  // 4. Symmetric fa/en i18n, RTL/LTR CSS logical positioning & SW >= v165
  const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
  const lineupsCss = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/lineups.css'), 'utf8');
  const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  const swVer = Number(swSrc.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/)?.[1] || 0);

  const keys = [
    'compareShortcutHint',
    'compareAutoOverlayToast',
    'compareBadgeOverlay',
    'compareBadgeBefore',
    'compareBadgeAfter',
  ];
  const missingKeys = keys.filter((k) => (i18nSrc.match(new RegExp(`\\b${k}\\s*:`, 'g')) || []).length < 2);
  assert.equal(missingKeys.length, 0, `Missing fa/en i18n keys: ${missingKeys.join(', ')}`);
  assert.ok(lineupsCss.includes('.sb-stage-compare-badge'));
  assert.ok(lineupsCss.includes('inset-inline-start'));
  assert.ok(swVer >= 165, `sw.js CACHE_NAME must be >= v165 (got v${swVer})`);
  pass('Symmetric fa/en i18n keys, logical RTL/LTR CSS & sw.js >= v165 verified', `sw=v${swVer}`);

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
    runStratCompareModeTests();
  } catch (err) {
    console.error('strat_compare_mode_test.mjs FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  }
}
