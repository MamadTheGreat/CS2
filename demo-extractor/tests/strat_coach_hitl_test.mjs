#!/usr/bin/env node
/**
 * MatchMind CS2 — v6.0 Phase 5 Action 5.4.1
 * Coach open_strat_board_draft -> Suggested Layer Human-in-the-Loop Preview & Edit Test
 *
 * Verifies:
 *   1. applyCoachDraftToSuggestedLayer preserves actual replay layer, sets suggested/compareMode/is_coach_draft,
 *      enforces [0..1024] bounds, floor parity, prototype-pollution guards, and solo/club isolation
 *   2. isSuggestedItemsModified accurately tracks edits vs original coach draft snapshot
 *   3. mountStratBoard HITL workflow: defaults to 'select' tool on coach drafts, renders HITL review bar &
 *      selected-item quick-delete bar (XSS-safe), reset/accept/discard all Undo-able, keeps actual on discard
 *   4. matches.js wiring, lineups.css/lobby.css logical RTL/LTR styles, symmetric fa/en i18n & sw.js >= v171
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyCoachDraftToSuggestedLayer,
  buildStratSceneFromReplayMoment,
  isSuggestedItemsModified,
} from '../../public/js/components/strat-board-state.js';
import {
  convertCoachStratDiagramToBoardDoc,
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
    triggerClick: (targetEl) => {
      let prevented = false;
      const evObj = {
        type: 'click',
        target: targetEl,
        preventDefault: () => { prevented = true; },
        stopPropagation: () => {},
      };
      const list = listeners.get('click') || [];
      for (const fn of list) fn(evObj);
      return { defaultPrevented: prevented };
    },
    triggerPointerDown: (x, y, targetEl = null) => {
      let prevented = false;
      const stageStub = targetEl || createMiniDomElement('div');
      stageStub.setAttribute('data-sb-stage', '1');
      stageStub.closest = (sel) => (sel === '[data-sb-stage]' ? stageStub : null);
      stageStub.querySelector = () => stageStub;
      const evObj = {
        type: 'pointerdown',
        button: 0,
        pointerType: 'mouse',
        pointerId: 1,
        clientX: x,
        clientY: y,
        target: stageStub,
        preventDefault: () => { prevented = true; },
      };
      const list = listeners.get('pointerdown') || [];
      for (const fn of list) fn(evObj);
      return { defaultPrevented: prevented };
    },
    triggerPointerUp: () => {
      const evObj = { type: 'pointerup', pointerId: 1 };
      const list = listeners.get('pointerup') || [];
      for (const fn of list) fn(evObj);
    },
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
        stub.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1024, height: 1024, right: 1024, bottom: 1024 });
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

function makeActionBtn(actionName) {
  const btn = createMiniDomElement('button');
  btn.setAttribute('data-sb-action', actionName);
  btn.closest = (sel) => (sel === '[data-sb-action]' ? btn : null);
  return btn;
}

export function runStratCoachHitlTests({ quiet = false } = {}) {
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    if (!quiet) console.log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) {
    console.log('=== MatchMind CS2 v6.0 — Coach HITL Suggested Layer Test (5.4.1) ===');
  }

  // 1. Pure applyCoachDraftToSuggestedLayer tests
  const baseReplay = buildStratSceneFromReplayMoment(
    { map: 'de_mirage', tick_rate: 64 },
    {
      round_number: 8,
      tick: 12000,
      players: [
        { steam_id: '76561198000000001', team: 'T', is_alive: true, x: -500, y: -1200, z: -120, yaw: 45 },
      ],
    },
    '76561198000000001',
    { matchId: 'm_hitl_1', scope: 'solo', title: 'R8 Mirage Actual', sourcePage: 'replay' }
  );
  assert.ok(baseReplay && baseReplay.layers.actual.length >= 1);

  const coachDraft = convertCoachStratDiagramToBoardDoc(
    {
      mapSlug: 'mirage',
      side: 'T',
      title: 'Hold Palace Then Smoke Stairs',
      elements: [
        { type: 'token', label: 'T1', x: 320, y: 690, side: 'T' },
        { type: 'smoke', x: 420, y: 580, label: '<script>xss</script>Stairs' },
      ],
      notes: 'Wait for smoke pop before swinging.',
    },
    { docId: 'strat_coach_hitl_1', isCoachDraft: true }
  );

  // Inject forbidden prototype-pollution & club author to verify strict stripping
  const pollutedDraft = JSON.parse('{"__proto__":{"polluted":true}}');
  const mergedPollution = applyCoachDraftToSuggestedLayer(baseReplay, pollutedDraft, { scope: 'solo' });
  assert.equal(mergedPollution.scope, 'solo');
  assert.equal(({}).polluted, undefined);

  const mergedClubLeakAttempt = applyCoachDraftToSuggestedLayer(
    { ...baseReplay, scope: 'solo', author: { playerId: 'club_p1', name: 'ClubPlayer' } },
    { ...coachDraft, scope: 'club', author: { playerId: 'club_p2', name: 'OtherClub' } },
    { scope: 'solo' }
  );
  assert.equal(mergedClubLeakAttempt.scope, 'solo');
  assert.equal(mergedClubLeakAttempt.author, undefined, 'solo merge must strip club author');
  assert.equal(mergedClubLeakAttempt.is_coach_draft, true);
  assert.equal(mergedClubLeakAttempt.compare_mode, 'overlay');
  assert.equal(mergedClubLeakAttempt.layer_visibility.actual, true);
  assert.equal(mergedClubLeakAttempt.layer_visibility.suggested, true);
  assert.equal(mergedClubLeakAttempt.layers.actual.length, baseReplay.layers.actual.length, 'must preserve base actual layer');
  assert.equal(mergedClubLeakAttempt.layers.suggested.length, 3, 'must apply 3 valid coach suggested items and drop out-of-bounds');
  assert.equal(mergedClubLeakAttempt.source_context?.matchId, 'm_hitl_1');
  assert.equal(mergedClubLeakAttempt.source_context?.roundNumber, 8);
  assert.equal(mergedClubLeakAttempt.source_context?.tick, 12000);

  // Direct out-of-bounds element passed straight to applyCoachDraftToSuggestedLayer is clamped to [0..1024]
  const directOob = applyCoachDraftToSuggestedLayer(
    baseReplay,
    { slug: 'mirage', side: 'T', items: [{ id: 'oob1', kind: 'smoke', x: 1500, y: -50, level: 'upper' }] },
    { scope: 'solo' }
  );
  assert.equal(directOob.layers.suggested.length, 1);
  assert.equal(directOob.layers.suggested[0].x, 1024, 'x above 1024 must clamp to 1024');
  assert.equal(directOob.layers.suggested[0].y, 0, 'y below 0 must clamp to 0');

  // Ensure bounds [0..1024] and XSS tag stripping
  const validToken = mergedClubLeakAttempt.layers.suggested.find((it) => it.kind === 'token');
  assert.ok(validToken.x >= 0 && validToken.x <= 1024);
  assert.ok(validToken.y >= 0 && validToken.y <= 1024);
  const sanitizedTxt = mergedClubLeakAttempt.layers.suggested.find((it) => it.kind === 'text');
  assert.equal(/[<>]/.test(sanitizedTxt.text), false, 'XSS brackets must be stripped from coach label');

  // Nuke multi-level preservation
  const nukeMerged = applyCoachDraftToSuggestedLayer(
    { slug: 'nuke', level: 'lower', side: 'CT', layers: { actual: [{ id: 'a1', kind: 'token', label: 'CT1', side: 'CT', x: 300, y: 300, level: 'lower' }], suggested: [] } },
    { slug: 'nuke', level: 'lower', side: 'CT', items: [{ id: 's1', kind: 'smoke', x: 400, y: 400, level: 'lower' }] },
    { scope: 'solo' }
  );
  assert.equal(nukeMerged.level, 'lower');
  assert.equal(nukeMerged.layers.suggested[0].level, 'lower');

  // Mirage single-level lower -> upper clamp
  const mirageClamp = applyCoachDraftToSuggestedLayer(
    { slug: 'mirage', level: 'lower', side: 'T' },
    { slug: 'mirage', level: 'lower', side: 'T', items: [{ id: 's1', kind: 'smoke', x: 400, y: 400, level: 'lower' }] },
    { scope: 'solo' }
  );
  assert.equal(mirageClamp.level, 'upper');
  assert.equal(mirageClamp.layers.suggested[0].level, 'upper');
  pass('applyCoachDraftToSuggestedLayer preserves actual, bounds [0..1024], floor parity, XSS & solo/club isolation');

  // 2. isSuggestedItemsModified
  const origItems = [{ id: 's1', kind: 'smoke', x: 420, y: 580, level: 'upper' }];
  assert.equal(isSuggestedItemsModified([{ id: 's1', kind: 'smoke', x: 420, y: 580, level: 'upper' }], origItems), false);
  assert.equal(isSuggestedItemsModified([{ id: 's1', kind: 'smoke', x: 460, y: 580, level: 'upper' }], origItems), true);
  assert.equal(isSuggestedItemsModified([], origItems), true);
  pass('isSuggestedItemsModified accurately detects untouched, moved, and deleted suggested elements');

  // 3. Mounted HITL workflow inside mountStratBoard
  const docListeners = new Map();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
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
    body: createMiniDomElement('body'),
  };
  globalThis.window = { CS2I18n: { getLocale: () => 'en' } };

  try {
    // Plain board defaults to 'arrow', no HITL bar
    const plainHost = createMiniDomElement('div');
    const plainCtrl = mountStratBoard(plainHost, { initialDoc: { slug: 'mirage', side: 'T', items: [] } });
    assert.ok(!plainHost.innerHTML.includes('data-sb-hitl-bar'));
    assert.match(plainHost.innerHTML, /data-sb-tool="arrow" aria-pressed="true"/);
    plainCtrl.unmount();

    // Coach draft defaults to 'select' tool and renders HITL review bar
    const host = createMiniDomElement('div');
    let acceptedDoc = null;
    let discardedDoc = null;
    const ctrl = mountStratBoard(host, {
      initialDoc: mergedClubLeakAttempt,
      onAcceptCoachDraft: (d) => { acceptedDoc = d; },
      onDiscardCoachDraft: (d) => { discardedDoc = d; },
    });
    assert.equal(ctrl.getCoachDraftStatus(), 'pending');
    assert.match(host.innerHTML, /data-sb-tool="select" aria-pressed="true"/, 'Coach draft should default to select tool');
    assert.ok(host.innerHTML.includes('data-sb-hitl-bar'));
    assert.ok(host.innerHTML.includes('data-sb-hitl-badge'));
    assert.ok(host.innerHTML.includes('data-sb-action="accept-coach-draft"'));
    assert.ok(host.innerHTML.includes('data-sb-action="reset-coach-draft" disabled'), 'Reset should start disabled before edits');
    assert.ok(host.innerHTML.includes('data-sb-action="discard-coach-draft"'));

    // Select smoke at (420, 580) -> quick-delete bar appears -> delete it -> reset enables
    ctrl.setLayerVisibility({ suggested: true, actual: true });
    host.triggerPointerDown(420, 580);
    host.triggerPointerUp();
    assert.ok(host.innerHTML.includes('data-sb-selected-item-bar'), 'Selecting suggested smoke should show quick-delete bar');
    host.triggerClick(makeActionBtn('delete-item'));
    assert.equal(ctrl.getDocument().items.length, 2, 'Deleting selected suggested item should remove only that item');
    assert.ok(!host.innerHTML.includes('data-sb-action="reset-coach-draft" disabled'), 'Reset should enable after edit');

    // Reset restores all 3 original suggested items
    host.triggerClick(makeActionBtn('reset-coach-draft'));
    assert.equal(ctrl.getDocument().items.length, 3);
    assert.equal(ctrl.getCoachDraftStatus(), 'pending');
    assert.ok(host.innerHTML.includes('data-sb-action="reset-coach-draft" disabled'));

    // Accept clears isCoachDraft, keeps items & actual, fires callback, and Undo restores pending
    host.triggerClick(makeActionBtn('accept-coach-draft'));
    assert.equal(ctrl.getCoachDraftStatus(), 'accepted');
    assert.equal(ctrl.getDocument().isCoachDraft, undefined);
    assert.equal(ctrl.getDocument().items.length, 3);
    assert.equal(ctrl.getDocument().beforeItems.length, baseReplay.layers.actual.length);
    assert.ok(acceptedDoc && !acceptedDoc.isCoachDraft);
    assert.ok(!host.innerHTML.includes('data-sb-hitl-bar'));

    host.triggerClick(makeActionBtn('undo'));
    assert.equal(ctrl.getCoachDraftStatus(), 'pending', 'Undo after Accept should restore pending HITL review');
    assert.ok(host.innerHTML.includes('data-sb-hitl-bar'));

    // Discard clears suggested items, preserves actual replay snapshot, switches compareMode to 'before'
    host.triggerClick(makeActionBtn('discard-coach-draft'));
    assert.equal(ctrl.getCoachDraftStatus(), 'discarded');
    assert.equal(ctrl.getDocument().items.length, 0);
    assert.equal(ctrl.getDocument().beforeItems.length, baseReplay.layers.actual.length);
    assert.equal(ctrl.getCompareMode(), 'before');
    assert.ok(discardedDoc && discardedDoc.items.length === 0);

    // Undo after Discard restores suggested items + overlay mode
    host.triggerClick(makeActionBtn('undo'));
    assert.equal(ctrl.getCoachDraftStatus(), 'pending');
    assert.equal(ctrl.getDocument().items.length, 3);
    assert.equal(ctrl.getCompareMode(), 'overlay');

    // applyCoachDraft controller method replaces suggested while preserving actual
    const secondDraft = {
      slug: 'mirage',
      side: 'T',
      title: 'Alt Exec',
      items: [{ id: 'alt1', kind: 'molotov', x: 510, y: 490, level: 'upper' }],
    };
    ctrl.applyCoachDraft(secondDraft, { scope: 'solo' });
    assert.equal(ctrl.getCoachDraftStatus(), 'pending');
    assert.equal(ctrl.getDocument().items.length, 1);
    assert.equal(ctrl.getDocument().beforeItems.length, baseReplay.layers.actual.length);
    ctrl.unmount();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
  pass('mountStratBoard HITL workflow (select default, quick-delete, reset, accept, discard, Undo & applyCoachDraft) verified');

  // 4. Wiring, CSS, i18n symmetry & SW >= v171
  const matchesSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches.js'), 'utf8');
  assert.match(matchesSrc, /applyCoachDraftToSuggestedLayer\(/);

  const lineupsCss = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/lineups.css'), 'utf8');
  const lobbyCss = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/lobby.css'), 'utf8');
  assert.match(lineupsCss, /\.sb-hitl-bar\b/);
  assert.match(lineupsCss, /\.sb-selected-item-bar\b/);
  assert.match(lobbyCss, /\.lobby-page\s+\.sb-hitl-bar\b/);
  assert.match(lobbyCss, /\.lobby-page\s+\.sb-selected-item-bar\b/);

  const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
  for (const key of [
    'hitlBadgePending',
    'hitlHint',
    'hitlAcceptBtn',
    'hitlResetBtn',
    'hitlDiscardBtn',
    'hitlAcceptedToast',
    'hitlResetToast',
    'hitlDiscardedToast',
    'selectedItemLabel',
    'selectedItemDeleteBtn',
  ]) {
    const matches = i18nSrc.match(new RegExp(`${key}\\s*:`, 'g')) || [];
    assert.ok(matches.length >= 2, `i18n key ${key} must exist in both fa and en`);
  }

  const stratBoardSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/components/strat-board.js'), 'utf8');
  assert.equal(/localStorage|sessionStorage/.test(stratBoardSrc), false, 'Zero browser storage allowed in strat-board.js');

  const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  const swMatch = swSrc.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/);
  assert.ok(swMatch && Number(swMatch[1]) >= 171, `sw.js CACHE_NAME must be >= v171 (found ${swMatch?.[0]})`);
  pass('matches.js wiring, CSS, i18n symmetry, zero browser storage & sw.js >= v171 verified', `sw=${swMatch[0]}`);

  if (!quiet) {
    console.log(`\nALL ${checks.length} CHECKS PASSED (Action 5.4.1).`);
  }
  return { passed: checks.length, total: checks.length };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  runStratCoachHitlTests();
}
