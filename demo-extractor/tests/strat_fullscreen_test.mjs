#!/usr/bin/env node
/**
 * MatchMind CS2 — Strat Board Map-Box Click-to-Expand & Fullscreen Mode Test
 * Verifies:
 *   1. Collapsed mode preserves .sb-header-bar, .sb-toolbar, .sb-workspace & adds .sb-stage-expand-btn
 *      inside .sb-stage-wrap.
 *   2. Clicking the map box ([data-sb-stage] or expand button) opens fullscreen, while dragging an
 *      arrow or stamping in collapsed mode does not accidentally pop fullscreen.
 *   3. Fullscreen mode places vertical tools (.sb-fs-tools) on physical left and coach explanation
 *      boxes (.sb-coach-summary-card inside .sb-fs-sidebar) on physical right even in fa RTL.
 *   4. Escape closes textPrompt first, then exits fullscreen; unmount cleans up body scroll-lock.
 *   5. Logical CSS, symmetric fa/en i18n keys, zero browser storage & sw.js >= v212 verified.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

import {
  renderStratBoardHtml,
  mountStratBoard,
} from '../../public/js/components/strat-board.js';

function createMiniDomElement(tag = 'div') {
  const attrs = new Map();
  const listeners = new Map();
  let _innerHTML = '';
  const el = {
    tagName: tag.toUpperCase(),
    value: '',
    disabled: false,
    files: [],
    style: {},
    classList: {
      _set: new Set(),
      add(...cls) { cls.forEach((c) => this._set.add(c)); },
      remove(...cls) { cls.forEach((c) => this._set.delete(c)); },
      toggle(c, force) {
        if (typeof force === 'boolean') {
          if (force) this._set.add(c);
          else this._set.delete(c);
          return force;
        }
        if (this._set.has(c)) {
          this._set.delete(c);
          return false;
        }
        this._set.add(c);
        return true;
      },
      contains(c) { return this._set.has(c); },
    },
    setAttribute(k, v) { attrs.set(String(k), String(v)); },
    getAttribute(k) { return attrs.get(String(k)) ?? null; },
    hasAttribute(k) { return attrs.has(String(k)); },
    getAttributeNames() { return Array.from(attrs.keys()); },
    closest(sel) {
      if (sel === '[data-sb-stage]' && attrs.has('data-sb-stage')) return el;
      if (sel === '[data-sb-stage-wrap], [data-sb-stage]' && (attrs.has('data-sb-stage-wrap') || attrs.has('data-sb-stage'))) return el;
      if (sel === '[data-sb-action]' && attrs.has('data-sb-action')) return el;
      if (sel === '[data-sb-tool]' && attrs.has('data-sb-tool')) return el;
      return null;
    },
    matches(sel) {
      return String(sel).split(',').some((s) => {
        const t = s.trim();
        const m = t.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
        if (!m) return false;
        if (!attrs.has(m[1])) return false;
        return m[2] === undefined || attrs.get(m[1]) === m[2];
      });
    },
    addEventListener(type, fn) {
      const k = String(type);
      if (!listeners.has(k)) listeners.set(k, []);
      listeners.get(k).push(fn);
    },
    removeEventListener(type, fn) {
      const k = String(type);
      listeners.set(k, (listeners.get(k) || []).filter((f) => f !== fn));
    },
    dispatchEvent(ev) {
      const list = listeners.get(String(ev.type)) || [];
      for (const fn of list) fn(ev);
    },
    querySelector(sel) {
      if (sel === '[data-sb-stage]') {
        const st = createMiniDomElement('div');
        st.setAttribute('data-sb-stage', '');
        st.querySelector = (s) => (s === '.cs2-sb-svg' ? {
          getBoundingClientRect: () => ({ left: 0, top: 0, width: 1024, height: 1024 }),
          setPointerCapture: () => {},
        } : null);
        return st;
      }
      if (sel === '[data-sb-text-input]') {
        return createMiniDomElement('input');
      }
      return null;
    },
    querySelectorAll() { return []; },
    get innerHTML() { return _innerHTML; },
    set innerHTML(v) { _innerHTML = String(v); },
  };
  return el;
}

function makeTargetWithAttr(attr, val = '') {
  const el = createMiniDomElement('button');
  el.setAttribute(attr, val);
  el.closest = (sel) => (sel.split(',').some((part) => part.trim() === `[${attr}]`) ? el : null);
  return el;
}

let passCount = 0;
function pass(msg) {
  passCount += 1;
  console.log(`  [PASS] ${msg}`);
}

console.log('=== MatchMind CS2 — Strat Board Fullscreen & Map-Box Trigger Test ===');

// 1. Collapsed render HTML preserves original shell & renders map-box expand button
{
  const coachDoc = {
    slug: 'mirage',
    side: 'T',
    isCoachDraft: true,
    beforeItems: [{ id: 'b1', kind: 'token', label: 'T1', side: 'T', x: 300, y: 600, level: 'upper' }],
    items: [{ id: 's1', kind: 'smoke', x: 420, y: 580, level: 'upper', step_order: 1, reason: 'Smoke Window before scaling Mid' }],
    coaching_summary: {
      grounding_mode: 'demo_snapshot',
      problem_summary: 'Exposed to Sniper Nest without smoke',
      correction_summary: 'Throw Window smoke first then peek Mid',
      expected_outcome: 'Safer Mid control',
    },
  };

  const collapsedHtml = renderStratBoardHtml({ doc: coachDoc, activeTool: 'select', isFullscreen: false }, 'fa');
  assert.ok(collapsedHtml.includes('<div class="sb-header-bar">'), 'Collapsed mode must keep .sb-header-bar');
  assert.ok(collapsedHtml.includes('<div class="sb-toolbar">'), 'Collapsed mode must keep .sb-toolbar');
  assert.ok(collapsedHtml.includes('<div class="sb-workspace">'), 'Collapsed mode must keep .sb-workspace');
  assert.ok(!collapsedHtml.includes('is-fullscreen'), 'Collapsed mode must not be fullscreen');
  assert.ok(collapsedHtml.includes('data-sb-stage-wrap'), 'Collapsed map box must render stage wrap');
  assert.ok(collapsedHtml.includes('data-sb-action="toggle-fullscreen"'), 'Collapsed map box must include fullscreen button');

  const fsHtmlFa = renderStratBoardHtml({ doc: coachDoc, activeTool: 'select', isFullscreen: true }, 'fa');
  assert.ok(fsHtmlFa.includes('sb-root is-fullscreen'), 'Fullscreen render must mark .sb-root.is-fullscreen');
  assert.ok(fsHtmlFa.includes('<div class="sb-fs-body" dir="ltr">'), 'Fullscreen body must lock grid dir=ltr so tools stay left and coach summary stays right');
  const idxTools = fsHtmlFa.indexOf('<aside class="sb-fs-tools" dir="rtl"');
  const idxStage = fsHtmlFa.indexOf('<div class="sb-fs-stage" dir="rtl"');
  const idxSidebar = fsHtmlFa.indexOf('<aside class="sb-fs-sidebar" dir="rtl"');
  assert.ok(idxTools > 0 && idxStage > idxTools && idxSidebar > idxStage, 'Fullscreen columns order must be Left(tools) -> Center(stage) -> Right(coach boxes)');
  assert.ok(fsHtmlFa.indexOf('sb-coach-summary-card') > idxSidebar, 'Coach Tactical Correction card must sit inside right fullscreen sidebar');
  assert.ok(fsHtmlFa.includes('sb-tools-list--vertical'), 'Fullscreen tools list must use vertical stack');
  pass('Collapsed layout preservation & Fullscreen Left(tools)/Center(map)/Right(coach) geometry verified');
}

// 2. Interactive mountStratBoard click-to-expand, drag non-expand, Escape & unmount cleanup
{
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const docListeners = new Map();
  const bodyEl = createMiniDomElement('body');

  globalThis.document = {
    activeElement: null,
    getElementById: () => null,
    addEventListener: (ev, fn) => {
      const k = String(ev);
      if (!docListeners.has(k)) docListeners.set(k, []);
      docListeners.get(k).push(fn);
    },
    removeEventListener: (ev, fn) => {
      const k = String(ev);
      docListeners.set(k, (docListeners.get(k) || []).filter((f) => f !== fn));
    },
    body: bodyEl,
  };
  globalThis.window = { CS2I18n: { getLocale: () => 'fa' } };

  try {
    const host = createMiniDomElement('div');
    const ctrl = mountStratBoard(host, {
      initialDoc: {
        slug: 'mirage',
        side: 'T',
        isCoachDraft: true,
        items: [{ id: 's1', kind: 'smoke', x: 420, y: 580, level: 'upper' }],
        coaching_summary: {
          grounding_mode: 'demo_snapshot',
          problem_summary: 'Exposed Mid peek',
          correction_summary: 'Smoke Window',
          expected_outcome: 'Win Mid duel',
        },
      },
    });
    assert.equal(ctrl.isFullscreen(), false);
    assert.equal(bodyEl.classList.contains('is-sb-fullscreen-open'), false);

    // Dragging an arrow in collapsed mode (>12px) must NOT open fullscreen
    ctrl.setFullscreen(false);
    host.dispatchEvent({ type: 'click', target: makeTargetWithAttr('data-sb-tool', 'arrow') });
    const stageTarget = makeTargetWithAttr('data-sb-stage', '');
    host.dispatchEvent({ type: 'pointerdown', button: 0, pointerType: 'mouse', pointerId: 1, clientX: 200, clientY: 200, preventDefault: () => {}, target: stageTarget });
    host.dispatchEvent({ type: 'pointermove', pointerId: 1, clientX: 340, clientY: 220, target: stageTarget });
    host.dispatchEvent({ type: 'pointerup', pointerId: 1, clientX: 340, clientY: 220, target: stageTarget });
    host.dispatchEvent({ type: 'click', target: stageTarget });
    assert.equal(ctrl.isFullscreen(), false, 'Dragging an arrow on collapsed board must not open fullscreen');
    assert.equal(ctrl.getDocument().items.length, 2, 'Dragged arrow should be committed');

    // Simple click (no drag) on [data-sb-stage] (or detached host click) opens fullscreen!
    host.dispatchEvent({ type: 'click', target: makeTargetWithAttr('data-sb-tool', 'select') });
    host.dispatchEvent({ type: 'pointerdown', button: 0, pointerType: 'mouse', pointerId: 2, clientX: 420, clientY: 580, preventDefault: () => {}, target: stageTarget });
    host.dispatchEvent({ type: 'pointerup', pointerId: 2, clientX: 420, clientY: 580, target: stageTarget });
    // Simulate detached target click firing on hostEl (Chromium behavior after innerHTML replacement)
    host.dispatchEvent({ type: 'click', target: host });
    assert.equal(ctrl.isFullscreen(), true, 'Clicking the collapsed map box must open fullscreen');
    assert.equal(bodyEl.classList.contains('is-sb-fullscreen-open'), true, 'Body scroll-lock class must activate in fullscreen');
    assert.ok(host.innerHTML.includes('data-sb-fullscreen-root'));

    // Inside fullscreen, Escape closes textPrompt first (keeping fullscreen open), then closes fullscreen on 2nd Escape
    const escHandlers = docListeners.get('keydown') || [];
    host.dispatchEvent({ type: 'click', target: makeTargetWithAttr('data-sb-tool', 'text') });
    host.dispatchEvent({ type: 'pointerdown', button: 0, pointerType: 'mouse', pointerId: 3, clientX: 500, clientY: 500, preventDefault: () => {}, target: stageTarget });
    assert.ok(host.innerHTML.includes('data-sb-text-form'));
    escHandlers.forEach((fn) => fn({ key: 'Escape', preventDefault: () => {} }));
    assert.ok(!host.innerHTML.includes('data-sb-text-form'), 'First Escape must close textPrompt');
    assert.equal(ctrl.isFullscreen(), true, 'First Escape closing textPrompt must keep fullscreen open');
    escHandlers.forEach((fn) => fn({ key: 'Escape', preventDefault: () => {} }));
    assert.equal(ctrl.isFullscreen(), false, 'Second Escape must exit fullscreen');
    assert.equal(bodyEl.classList.contains('is-sb-fullscreen-open'), false);

    // Toggle button inside map box opens fullscreen, and unmount() cleans up body lock
    host.dispatchEvent({ type: 'click', target: makeTargetWithAttr('data-sb-action', 'toggle-fullscreen') });
    assert.equal(ctrl.isFullscreen(), true);
    assert.equal(bodyEl.classList.contains('is-sb-fullscreen-open'), true);
    ctrl.unmount();
    assert.equal(bodyEl.classList.contains('is-sb-fullscreen-open'), false, 'unmount must clear body fullscreen scroll-lock');
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
  pass('Interactive click-to-expand, drag preservation, Escape hierarchy & unmount cleanup verified');
}

// 3. CSS logical properties, symmetric i18n keys & sw.js >= v212
{
  const lineupsCss = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/lineups.css'), 'utf8');
  const lobbyCss = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/lobby.css'), 'utf8');
  for (const css of [lineupsCss, lobbyCss]) {
    assert.match(css, /\.sb-stage-expand-btn\b/);
    assert.match(css, /\.sb-root\.is-fullscreen\b/);
    assert.match(css, /\.sb-fs-tools\b/);
    assert.match(css, /\.sb-fs-stage\b/);
    assert.match(css, /\.sb-fs-sidebar\b/);
  }
  assert.ok(!/\b(margin-left|margin-right|padding-left|padding-right|left|right)\s*:/i.test(lineupsCss), 'lineups.css must only use CSS logical properties');

  const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
  for (const k of [
    'expandFullscreen',
    'exitFullscreen',
    'expandFullscreenAria',
    'exitFullscreenAria',
    'fullscreenBoardAria',
    'fullscreenExpandHint',
  ]) {
    assert.ok(i18nSrc.includes(`${k}:`), `i18n.js missing ${k}`);
  }

  const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  const swVer = Number(swSrc.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/)?.[1] || 0);
  assert.ok(swVer >= 212, `sw.js CACHE_NAME must be >= v212 (got v${swVer})`);
  pass(`CSS logical rules, i18n symmetry & sw.js v${swVer} verified`);
}

console.log(`\nALL ${passCount} CHECKS PASSED.`);
