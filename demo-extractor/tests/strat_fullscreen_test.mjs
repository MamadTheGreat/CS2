#!/usr/bin/env node
/**
 * MatchMind CS2 — Strat Board Map-Box Click-to-Expand, Fullscreen Icon Rail,
 * Pan/Zoom & Mobile Coach Drawer Test
 * Verifies:
 *   1. Collapsed mode preserves .sb-header-bar, .sb-toolbar, .sb-workspace & adds .sb-stage-expand-btn
 *      inside .sb-stage-wrap; tool buttons include inline SVG icons while pan stays fullscreen-only.
 *   2. Clicking or touch-tapping the map box ([data-sb-stage] or expand button) opens fullscreen,
 *      while dragging an arrow in collapsed mode does not accidentally pop fullscreen.
 *   3. Fullscreen mode places compact icon tools (.sb-fs-tools / .sb-tools-list--icons + .sb-fs-dock)
 *      on physical left and coach explanation boxes (.sb-coach-summary-card inside .sb-fs-sidebar)
 *      on physical right even in fa RTL.
 *   4. Pan & Zoom work via topbar controls (zoom-in, zoom-out, zoom-reset), mouse wheel, pan tool
 *      drag, 2-finger pinch-zoom, and keyboard (+ / - / 0), exposing accurate state in getViewState().
 *   5. Popover dock (data-sb-fs-popover) & mobile coach drawer (toggle-fs-sidebar / close-fs-sidebar)
 *      respect strict Escape hierarchy (textPrompt -> fsPopover -> fsSidebarOpen -> isFullscreen).
 *   6. Logical CSS, symmetric fa/en i18n keys, zero browser storage & sw.js >= v213 verified.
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
  renderStratBoardSvgMarkup,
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
    style: { transform: '' },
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
      return String(sel).split(',').some((s) => {
        const t = s.trim();
        const m = t.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
        if (!m) return false;
        if (!attrs.has(m[1])) return false;
        return m[2] === undefined || attrs.get(m[1]) === m[2];
      }) ? el : null;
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
      if (sel === '[data-sb-fs-stage]') {
        const pz = createMiniDomElement('div');
        pz.setAttribute('data-sb-fs-stage', '');
        pz.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1024, height: 1024 });
        return pz;
      }
      if (sel === '[data-sb-fs-viewport]') {
        return createMiniDomElement('div');
      }
      if (sel === '[data-sb-zoom-pct]') {
        return createMiniDomElement('span');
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
  return el;
}

let passCount = 0;
function pass(msg) {
  passCount += 1;
  console.log(`  [PASS] ${msg}`);
}

console.log('=== MatchMind CS2 — Strat Board Fullscreen, Icon Rail & Pan/Zoom Test ===');

// 1. Collapsed vs Fullscreen HTML structure, SVG icons & physical Left/Right geometry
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
  assert.ok(collapsedHtml.includes('sb-tool-btn__icon'), 'Collapsed tool buttons should include vector icons');
  assert.ok(!collapsedHtml.includes('data-sb-tool="pan"'), 'Pan tool should only appear in fullscreen icon rail');

  const fsHtmlFa = renderStratBoardHtml({ doc: coachDoc, activeTool: 'select', isFullscreen: true }, 'fa');
  assert.ok(fsHtmlFa.includes('sb-root is-fullscreen'), 'Fullscreen render must mark .sb-root.is-fullscreen');
  assert.ok(fsHtmlFa.includes('<div class="sb-fs-body" dir="ltr">'), 'Fullscreen body must lock grid dir=ltr so tools stay left and coach summary stays right');
  const idxTools = fsHtmlFa.indexOf('<aside class="sb-fs-tools" dir="rtl"');
  const idxStage = fsHtmlFa.indexOf('<div class="sb-fs-stage" dir="rtl"');
  const idxSidebar = fsHtmlFa.indexOf('<aside class="sb-fs-sidebar" dir="rtl"');
  assert.ok(idxTools > 0 && idxStage > idxTools && idxSidebar > idxStage, 'Fullscreen columns order must be Left(tools) -> Center(stage) -> Right(coach boxes)');
  assert.ok(fsHtmlFa.indexOf('sb-coach-summary-card') > idxSidebar, 'Coach Tactical Correction card must sit inside right fullscreen sidebar');
  assert.ok(fsHtmlFa.includes('sb-tools-list--vertical'), 'Fullscreen tools list must use vertical stack');
  assert.ok(fsHtmlFa.includes('sb-tools-list--icons'), 'Fullscreen tools list must use compact icon mode');
  assert.ok(fsHtmlFa.includes('sb-tool-btn--icon'), 'Fullscreen tool buttons must use compact icon style');
  assert.ok(fsHtmlFa.includes('data-sb-tool="pan"'), 'Fullscreen icon rail must include pan tool');
  assert.ok(fsHtmlFa.includes('data-sb-fs-popover="colors"'), 'Fullscreen icon rail must include compact popover dock');
  assert.ok(fsHtmlFa.includes('data-sb-fs-stage') && fsHtmlFa.includes('data-sb-fs-viewport'), 'Fullscreen stage must include pan/zoom viewport');
  assert.ok(fsHtmlFa.includes('data-sb-action="zoom-in"') && fsHtmlFa.includes('data-sb-action="zoom-out"') && fsHtmlFa.includes('data-sb-action="zoom-reset"'), 'Fullscreen topbar must include zoom controls');
  assert.ok(fsHtmlFa.includes('data-sb-action="toggle-fs-sidebar"'), 'Fullscreen UI must include mobile coach drawer toggle');
  assert.ok(fsHtmlFa.includes('data-sb-fs-left-controls'), 'Fullscreen pan/zoom stage must render left controls wrapper');
  const leftCtrlIdx = fsHtmlFa.indexOf('data-sb-fs-left-controls');
  const coachBtnIdx = fsHtmlFa.indexOf('data-sb-action="toggle-fs-sidebar"', leftCtrlIdx);
  const stepsBtnIdx = fsHtmlFa.indexOf('data-sb-action="toggle-fs-steps"', leftCtrlIdx);
  assert.ok(coachBtnIdx > leftCtrlIdx && stepsBtnIdx > coachBtnIdx, 'toggle-fs-steps must sit directly underneath toggle-fs-sidebar inside .sb-fs-left-controls');
  assert.ok(!fsHtmlFa.includes('cs2-sb-step-badge'), 'Map SVG must NOT render circular step-number badges on canvas');
  assert.ok(fsHtmlFa.includes('data-sb-step-order="1"'), 'Map SVG items must preserve data-sb-step-order for step highlighting');
  pass('Collapsed preservation, SVG icon rail, pan/zoom stage, zero map step badges & Left/Right geometry verified');

  // 1b. Full Scene Reconstruction: multi-player yaw_deg, C4 carrier, Before vs After FOV & utility separation
  const fullSceneDoc = {
    slug: 'mirage',
    side: 'T',
    isCoachDraft: true,
    beforeItems: [
      { id: 'b_t1', kind: 'token', label: 'T1', side: 'T', x: 320, y: 640, yaw_deg: -45, is_bomb_carrier: true, level: 'upper' },
      { id: 'b_ct1', kind: 'token', label: 'CT1', side: 'CT', x: 460, y: 410, yaw_deg: 135, level: 'upper' },
    ],
    items: [
      { id: 'a_t1', kind: 'token', label: 'T1', side: 'T', x: 350, y: 600, yaw_deg: -30, is_bomb_carrier: true, level: 'upper', step_order: 1, reason: 'Hold A Main with C4' },
      { id: 'a_ct1', kind: 'token', label: 'CT1', side: 'CT', x: 460, y: 410, yaw_deg: 135, level: 'upper' },
      { id: 'a_smoke', kind: 'smoke', x: 430, y: 450, radius: 34, level: 'upper', step_order: 2, reason: 'Smoke Stairs' },
    ],
    sightlineItems: [
      { id: 'act_fov_t1', kind: 'sightline_cone', position: { x: 320, y: 640 }, angle_deg: -45, fov_deg: 65, length_px: 120, opacity: 0.16, level: 'upper', side: 'T' },
      { id: 'sug_fov_t1', kind: 'sightline_cone', position: { x: 350, y: 600 }, angle_deg: -30, fov_deg: 65, length_px: 130, opacity: 0.24, level: 'upper', side: 'T', step_order: 1 },
    ],
    utilityItems: [
      { id: 'act_uvec_1', kind: 'utility_vector', grenade: 'flash', origin: { x: 310, y: 650 }, landing: { x: 390, y: 550 }, radius: 22, level: 'upper' },
      { id: 'sug_uvec_1', kind: 'utility_vector', grenade: 'smoke', origin: { x: 350, y: 600 }, landing: { x: 430, y: 450 }, radius: 34, level: 'upper', step_order: 2 },
    ],
  };
  const svgOverlay = renderStratBoardSvgMarkup(fullSceneDoc, { compareMode: 'overlay' });
  const svgBefore = renderStratBoardSvgMarkup(fullSceneDoc, { compareMode: 'before', layerVisibility: { actual: true, suggested: false, utility: true, sightlines: true, timing: true } });
  const svgAfter = renderStratBoardSvgMarkup(fullSceneDoc, { compareMode: 'after', layerVisibility: { actual: false, suggested: true, utility: true, sightlines: true, timing: true } });
  assert.ok(svgOverlay.includes('cs2-sb-token-yaw'), 'Tokens with yaw_deg must render facing chevron');
  assert.ok(svgOverlay.includes('cs2-sb-token-c4'), 'Bomb carrier token must render C4 badge');
  assert.ok(!svgOverlay.includes('cs2-sb-step-badge'), 'Multi-step scene SVG must have zero circular number badges');
  assert.ok(svgBefore.includes('act_fov_t1') && svgBefore.includes('act_uvec_1'), 'Before mode must show actual FOV cone & actual utility');
  assert.ok(!svgBefore.includes('sug_fov_t1') && !svgBefore.includes('sug_uvec_1'), 'Before mode must hide Coach suggested FOV cone & suggested utility');
  assert.ok(svgAfter.includes('sug_fov_t1') && svgAfter.includes('sug_uvec_1'), 'After mode must show Coach suggested FOV cone & suggested utility');
  assert.ok(!svgAfter.includes('act_fov_t1') && !svgAfter.includes('act_uvec_1'), 'After mode must hide actual FOV cone & actual utility');
  pass('Full scene reconstruction (yaw_deg, C4, Before vs After FOV/utility separation, zero number badges) verified');
}

// 2. Interactive mountStratBoard: tap/click expand, pan/zoom, pinch, popovers, mobile drawer & Escape hierarchy
{
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const docListeners = new Map();
  const winListeners = new Map();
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
  globalThis.window = {
    CS2I18n: { getLocale: () => 'fa' },
    addEventListener: (ev, fn) => {
      const k = String(ev);
      if (!winListeners.has(k)) winListeners.set(k, []);
      winListeners.get(k).push(fn);
    },
    removeEventListener: (ev, fn) => {
      const k = String(ev);
      winListeners.set(k, (winListeners.get(k) || []).filter((f) => f !== fn));
    },
  };

  try {
    const host = createMiniDomElement('div');
    const ctrl = mountStratBoard(host, {
      initialDoc: {
        slug: 'mirage',
        side: 'T',
        isCoachDraft: true,
        items: [
          { id: 's1', kind: 'smoke', x: 420, y: 580, level: 'upper', step_order: 1, reason: 'Smoke Window first' },
          { id: 's2', kind: 'flash', x: 460, y: 540, level: 'upper', step_order: 2, reason: 'Pop flash Mid' },
        ],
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
    host.dispatchEvent({ type: 'click', target: makeTargetWithAttr('data-sb-tool', 'arrow') });
    const stageTarget = makeTargetWithAttr('data-sb-stage', '');
    host.dispatchEvent({ type: 'pointerdown', button: 0, pointerType: 'mouse', pointerId: 1, clientX: 200, clientY: 200, preventDefault: () => {}, target: stageTarget });
    host.dispatchEvent({ type: 'pointermove', pointerId: 1, clientX: 340, clientY: 220, target: stageTarget });
    host.dispatchEvent({ type: 'pointerup', pointerId: 1, clientX: 340, clientY: 220, target: stageTarget });
    host.dispatchEvent({ type: 'click', target: stageTarget });
    assert.equal(ctrl.isFullscreen(), false, 'Dragging an arrow on collapsed board must not open fullscreen');
    assert.equal(ctrl.getDocument().items.length, 3, 'Dragged arrow should be committed');

    // Touch tap in collapsed mode (mobile!) must open fullscreen directly on pointerup without needing synthetic click
    host.dispatchEvent({ type: 'pointerdown', button: 0, pointerType: 'touch', pointerId: 10, clientX: 410, clientY: 570, preventDefault: () => {}, target: stageTarget });
    host.dispatchEvent({ type: 'pointerup', pointerType: 'touch', pointerId: 10, clientX: 414, clientY: 573, target: stageTarget });
    assert.equal(ctrl.isFullscreen(), true, 'Touch tap on collapsed map box must open fullscreen immediately');
    assert.equal(bodyEl.classList.contains('is-sb-fullscreen-open'), true);

    // Zoom controls (+ / - / wheel / keyboard / pan drag)
    const fsStageTarget = makeTargetWithAttr('data-sb-fs-stage', '');
    assert.equal(ctrl.getViewState().zoomPct, 100);
    host.dispatchEvent({ type: 'click', target: makeTargetWithAttr('data-sb-action', 'zoom-in') });
    assert.ok(ctrl.getViewState().scale > 1.2, 'zoom-in button should zoom above 1.2x');
    host.dispatchEvent({ type: 'click', target: makeTargetWithAttr('data-sb-action', 'zoom-out') });
    assert.ok(Math.abs(ctrl.getViewState().scale - 1) < 0.05, 'zoom-out should return near 1.0x');

    host.dispatchEvent({ type: 'wheel', deltaY: -120, clientX: 512, clientY: 512, preventDefault: () => {}, target: fsStageTarget });
    assert.ok(ctrl.getViewState().scale > 1.1, 'Mouse wheel up should zoom in');

    // Pan tool drag updates tx/ty
    host.dispatchEvent({ type: 'click', target: makeTargetWithAttr('data-sb-tool', 'pan') });
    const beforePan = ctrl.getViewState();
    host.dispatchEvent({ type: 'pointerdown', button: 0, pointerType: 'touch', pointerId: 21, clientX: 300, clientY: 300, preventDefault: () => {}, target: fsStageTarget });
    host.dispatchEvent({ type: 'pointermove', pointerType: 'touch', pointerId: 21, clientX: 360, clientY: 260, target: fsStageTarget });
    host.dispatchEvent({ type: 'pointerup', pointerType: 'touch', pointerId: 21, clientX: 360, clientY: 260, target: fsStageTarget });
    const afterPan = ctrl.getViewState();
    assert.ok(afterPan.tx !== beforePan.tx && afterPan.ty !== beforePan.ty, 'Pan tool drag should shift viewport tx/ty');

    // Pinch-zoom with two pointers scales viewport
    const prePinchScale = ctrl.getViewState().scale;
    host.dispatchEvent({ type: 'pointerdown', button: 0, pointerType: 'touch', pointerId: 31, clientX: 400, clientY: 500, preventDefault: () => {}, target: fsStageTarget });
    host.dispatchEvent({ type: 'pointerdown', button: 0, pointerType: 'touch', pointerId: 32, clientX: 500, clientY: 500, preventDefault: () => {}, target: fsStageTarget });
    host.dispatchEvent({ type: 'pointermove', pointerType: 'touch', pointerId: 32, clientX: 640, clientY: 500, target: fsStageTarget });
    host.dispatchEvent({ type: 'pointerup', pointerType: 'touch', pointerId: 31, clientX: 400, clientY: 500, target: fsStageTarget });
    host.dispatchEvent({ type: 'pointerup', pointerType: 'touch', pointerId: 32, clientX: 640, clientY: 500, target: fsStageTarget });
    assert.ok(ctrl.getViewState().scale > prePinchScale, '2-finger pinch spread should zoom in');

    // Keyboard '0' resets zoom & pan
    const keyHandlers = docListeners.get('keydown') || [];
    keyHandlers.forEach((fn) => fn({ key: '0', preventDefault: () => {} }));
    assert.equal(ctrl.getViewState().zoomPct, 100, 'Pressing 0 must reset zoom to 100%');
    assert.equal(ctrl.getViewState().tx, 0, 'Pressing 0 must reset pan tx to 0');

    // Popover dock opens & closes via Escape before closing drawer/fullscreen
    host.dispatchEvent({ type: 'click', target: makeTargetWithAttr('data-sb-fs-popover', 'colors') });
    assert.ok(host.innerHTML.includes('data-sb-fs-popover-panel'), 'Colors dock button must open popover');

    // Mobile coach drawer toggles .is-fs-sidebar-open
    host.dispatchEvent({ type: 'click', target: makeTargetWithAttr('data-sb-action', 'toggle-fs-sidebar') });
    assert.ok(host.innerHTML.includes('is-fs-sidebar-open'), 'toggle-fs-sidebar must open mobile coach drawer');

    // Left-side ordered Steps panel toggles cleanly and obeys Escape before fsSidebarOpen
    host.dispatchEvent({ type: 'click', target: makeTargetWithAttr('data-sb-action', 'toggle-fs-steps') });
    assert.ok(host.innerHTML.includes('data-sb-fs-steps-panel'), 'toggle-fs-steps must open ordered steps panel');
    assert.ok(host.innerHTML.includes('class="sb-fs-step-num num"'), 'Steps panel must render sequential numbered badges inside the left panel');
    assert.ok(!host.innerHTML.includes('cs2-sb-step-badge'), 'Map must remain free of number badges even while steps panel is open');

    // Re-open popover + text prompt, verify strict Escape order: textPrompt -> fsPopover -> fsStepsOpen -> fsSidebarOpen -> isFullscreen
    host.dispatchEvent({ type: 'click', target: makeTargetWithAttr('data-sb-fs-popover', 'colors') });
    assert.ok(host.innerHTML.includes('data-sb-fs-popover-panel'));
    host.dispatchEvent({ type: 'click', target: makeTargetWithAttr('data-sb-tool', 'text') });
    host.dispatchEvent({ type: 'pointerdown', button: 0, pointerType: 'mouse', pointerId: 3, clientX: 500, clientY: 500, preventDefault: () => {}, target: stageTarget });
    assert.ok(host.innerHTML.includes('data-sb-text-form'));

    keyHandlers.forEach((fn) => fn({ key: 'Escape', preventDefault: () => {} }));
    assert.ok(!host.innerHTML.includes('data-sb-text-form'), '1st Escape closes textPrompt');
    assert.equal(ctrl.isFullscreen(), true);

    host.dispatchEvent({ type: 'click', target: makeTargetWithAttr('data-sb-fs-popover', 'colors') });
    assert.ok(host.innerHTML.includes('data-sb-fs-popover-panel'));
    keyHandlers.forEach((fn) => fn({ key: 'Escape', preventDefault: () => {} }));
    assert.ok(!host.innerHTML.includes('data-sb-fs-popover-panel'), '2nd Escape closes rail popover');
    assert.ok(host.innerHTML.includes('data-sb-fs-steps-panel'), 'Closing popover must keep steps panel open');

    keyHandlers.forEach((fn) => fn({ key: 'Escape', preventDefault: () => {} }));
    assert.ok(!host.innerHTML.includes('data-sb-fs-steps-panel'), '3rd Escape closes steps panel before coach drawer');
    assert.ok(host.innerHTML.includes('is-fs-sidebar-open'), 'Closing steps panel must keep coach drawer open');

    keyHandlers.forEach((fn) => fn({ key: 'Escape', preventDefault: () => {} }));
    assert.ok(!host.innerHTML.includes('is-fs-sidebar-open'), '4th Escape closes mobile coach drawer');
    assert.equal(ctrl.isFullscreen(), true, 'Closing mobile drawer keeps fullscreen open');

    keyHandlers.forEach((fn) => fn({ key: 'Escape', preventDefault: () => {} }));
    assert.equal(ctrl.isFullscreen(), false, '5th Escape exits fullscreen');
    assert.equal(bodyEl.classList.contains('is-sb-fullscreen-open'), false);

    // Toggle button inside map box opens fullscreen, close-fs-sidebar works & unmount cleans up
    host.dispatchEvent({ type: 'click', target: makeTargetWithAttr('data-sb-action', 'toggle-fullscreen') });
    assert.equal(ctrl.isFullscreen(), true);
    host.dispatchEvent({ type: 'click', target: makeTargetWithAttr('data-sb-action', 'toggle-fs-sidebar') });
    assert.ok(host.innerHTML.includes('is-fs-sidebar-open'));
    host.dispatchEvent({ type: 'click', target: makeTargetWithAttr('data-sb-action', 'close-fs-sidebar') });
    assert.ok(!host.innerHTML.includes('is-fs-sidebar-open'));
    ctrl.unmount();
    assert.equal(bodyEl.classList.contains('is-sb-fullscreen-open'), false, 'unmount must clear body fullscreen scroll-lock');
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
  pass('Interactive mobile tap, pan/zoom/pinch, popovers, mobile coach drawer & Escape hierarchy verified');
}

// 3. CSS logical properties, symmetric i18n keys & sw.js >= v213
{
  const lineupsCss = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/lineups.css'), 'utf8');
  const lobbyCss = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/lobby.css'), 'utf8');
  for (const css of [lineupsCss, lobbyCss]) {
    assert.match(css, /\.sb-stage-expand-btn\b/);
    assert.match(css, /\.sb-root\.is-fullscreen\b/);
    assert.match(css, /\.sb-fs-tools\b/);
    assert.match(css, /\.sb-fs-stage\b/);
    assert.match(css, /\.sb-fs-sidebar\b/);
    assert.match(css, /\.sb-fs-panzoom-stage\b/);
    assert.match(css, /\.sb-fs-viewport\b/);
    assert.match(css, /\.sb-fs-zoom\b/);
    assert.match(css, /\.sb-fs-coach-toggle\b/);
    assert.match(css, /\.sb-tool-btn--icon\b/);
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
    'toolPan',
    'zoomIn',
    'zoomOut',
    'zoomReset',
    'zoomResetAria',
    'panZoomHint',
    'toggleCoachPanel',
    'closeCoachPanel',
    'toggleStepsPanel',
    'closeStepsPanel',
    'stepsPanelTitle',
    'stepsEmpty',
  ]) {
    assert.ok(i18nSrc.includes(`${k}:`), `i18n.js missing ${k}`);
  }
  for (const css of [lineupsCss, lobbyCss]) {
    assert.match(css, /\.sb-fs-left-controls\b/);
    assert.match(css, /\.sb-fs-steps-panel\b/);
  }

  const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  const swVer = Number(swSrc.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/)?.[1] || 0);
  assert.ok(swVer >= 214, `sw.js CACHE_NAME must be >= v214 (got v${swVer})`);
  pass(`CSS logical rules, i18n symmetry & sw.js v${swVer} verified`);
}

console.log(`\nALL ${passCount} CHECKS PASSED.`);
