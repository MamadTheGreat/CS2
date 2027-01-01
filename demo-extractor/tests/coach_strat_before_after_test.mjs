#!/usr/bin/env node
/**
 * Integration & Contract Test — MatchMind CS2 v6.0 Action 4.4.3
 * Verifies end-to-end Coach Before/After tactical correction flow:
 * 1) Server draw_strat_diagram schema (beforeElements + sourceContext) & solo_pro ownership/zero-leak guard
 * 2) strat-board.js Before/After normalization (legacy v1 intact), SVG overlay/before/after layers, 2D canvas PNG legend, Undo/Redo preservation & XSS safety
 * 3) coach-actions.js proposal card live Before/After preview toggle & RAM-only handoff to /lineups?tab=board or /lobby/strats (blocking public_user from club_lobby)
 * 4) radar-map.js buildCriticalMomentStratDraft Before/After emission & chat-widget/coach.js/lineups.js/lobby/strats.js wiring
 * 5) Symmetric fa/en i18n keys, RTL/LTR CSS, SW >= v162 & zero localStorage draft persistence
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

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
    remove: () => {
      el.removed = true;
    },
    closest: (sel) => {
      const m = String(sel || '').match(/^\[([^\]]+)\]$/);
      if (m && el.hasAttribute(m[1])) return el;
      return null;
    },
    matches: () => false,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 680, height: 680, right: 680, bottom: 680 }),
    querySelector: (selector) => findInHtml(el, selector, true),
    querySelectorAll: (selector) => findInHtml(el, selector, false),
    get innerHTML() {
      return _innerHTML;
    },
    set innerHTML(val) {
      _innerHTML = String(val || '');
    },
    get textContent() {
      return _textContent;
    },
    set textContent(val) {
      _textContent = String(val || '');
    },
  };
  return el;
}

function findInHtml(rootEl, selector, firstOnly) {
  const s = String(selector || '').trim();
  const html = String(rootEl?.innerHTML || '');
  const results = [];
  const attrMatch = s.match(/^\[([a-zA-Z0-9_-]+)(?:=["']?([^"'\]]+)["']?)?\]$/);
  if (attrMatch) {
    const attrName = attrMatch[1];
    const attrVal = attrMatch[2];
    const re =
      attrVal !== undefined
        ? new RegExp(`${attrName}=["']${attrVal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`, 'g')
        : new RegExp(`${attrName}(?:=["']([^"']*)["'])?`, 'g');
    let m;
    while ((m = re.exec(html)) !== null) {
      const stub = createMiniDomElement('div');
      stub.setAttribute(attrName, attrVal !== undefined ? attrVal : (m[1] || '1'));
      results.push(stub);
      if (firstOnly) break;
    }
  }
  return firstOnly ? (results[0] || null) : results;
}

function createFakeCanvas2dContext(drawnOps) {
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
    save: () => drawnOps.push({ op: 'save' }),
    restore: () => drawnOps.push({ op: 'restore' }),
    setLineDash: (arr) => drawnOps.push({ op: 'setLineDash', arr: [...arr] }),
    clearRect: (x, y, w, h) => drawnOps.push({ op: 'clearRect', x, y, w, h }),
    fillRect: (x, y, w, h) => drawnOps.push({ op: 'fillRect', x, y, w, h }),
    strokeRect: (x, y, w, h) => drawnOps.push({ op: 'strokeRect', x, y, w, h }),
    rect: () => {},
    roundRect: () => {},
    clip: () => {},
    translate: () => {},
    rotate: () => {},
    quadraticCurveTo: () => {},
    drawImage: () => drawnOps.push({ op: 'drawImage' }),
    beginPath: () => {},
    moveTo: (x, y) => drawnOps.push({ op: 'moveTo', x, y }),
    lineTo: (x, y) => drawnOps.push({ op: 'lineTo', x, y }),
    closePath: () => {},
    arc: (x, y, r) => drawnOps.push({ op: 'arc', x, y, r }),
    fill: () => drawnOps.push({ op: 'fill' }),
    stroke: () => drawnOps.push({ op: 'stroke' }),
    measureText: (txt) => ({ width: String(txt || '').length * 8 }),
    fillText: (txt, x, y) => drawnOps.push({ op: 'fillText', txt: String(txt || ''), x, y }),
    strokeText: (txt, x, y) => drawnOps.push({ op: 'strokeText', txt: String(txt || ''), x, y }),
  };
}

export async function runCoachStratBeforeAfterTests({ quiet = false } = {}) {
  let passed = 0;
  let failed = 0;
  const assert = (cond, label, detail = '') => {
    if (cond) {
      passed += 1;
      if (!quiet) console.log(`  ✅ ${label}${detail ? ` (${detail})` : ''}`);
    } else {
      failed += 1;
      if (!quiet) console.error(`  ❌ ${label}${detail ? ` :: ${detail}` : ''}`);
    }
  };

  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevLocalStorage = globalThis.localStorage;
  let stateMod = null;

  try {
    const registryMod = await import(pathToFileURL(path.join(ROOT_DIR, 'server/services/ai-tools/registry.js')).href);
    const ownershipMod = await import(pathToFileURL(path.join(ROOT_DIR, 'server/services/ai-tools/ownership-guard.js')).href);
    const stratBoardMod = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/components/strat-board.js')).href);
    const actionsMod = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/components/coach-actions.js')).href);
    const stateModImported = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/core/state.js')).href);
    stateMod = stateModImported;

    // ------------------------------------------------------------------------
    // 1) Server registry schema (beforeElements + sourceContext) & bounds rejection
    // ------------------------------------------------------------------------
    const validCoachDiagram = registryMod.validateCoachToolCall({
      name: 'draw_strat_diagram',
      arguments: {
        mapSlug: 'de_mirage',
        side: 'T',
        title: 'A Slope Re-Peek Fix',
        notes: 'Hold off-angle behind Tetris smoke instead of dry re-peeking Stairs.',
        beforeElements: [
          { type: 'player', x: 520, y: 460, label: 'T1' },
          { type: 'arrow', x: 520, y: 460, x2: 590, y2: 430, label: 'Dry peek' },
          { type: 'smoke', x: 640, y: 410, label: 'Missed Stairs' },
        ],
        elements: [
          { type: 'smoke', x: 615, y: 420, label: 'Deep Stairs' },
          { type: 'arrow', x: 510, y: 480, x2: 545, y2: 495, label: 'Tetris tuck' },
          { type: 'player', x: 545, y: 495, label: 'T1' },
        ],
        sourceContext: {
          matchId: 'pm_443_mirage',
          roundNumber: 14,
          tick: 8820,
          callout: 'A Ramp / Tetris',
          criticalMomentId: 'cm_14_repeek',
        },
      },
    });
    const outOfBoundsBefore = registryMod.validateCoachToolCall({
      name: 'draw_strat_diagram',
      arguments: {
        mapSlug: 'mirage',
        side: 'T',
        title: 'Bad Bounds',
        beforeElements: [{ type: 'player', x: 1400, y: 500, label: 'T1' }],
        elements: [{ type: 'player', x: 500, y: 500, label: 'T1' }],
      },
    });
    const unknownFieldBefore = registryMod.validateCoachToolCall({
      name: 'draw_strat_diagram',
      arguments: {
        mapSlug: 'mirage',
        side: 'CT',
        title: 'Injected Field',
        beforeElements: [{ type: 'player', x: 500, y: 500, injectedProp: true }],
        elements: [{ type: 'player', x: 510, y: 510 }],
      },
    });

    assert(
      validCoachDiagram.ok &&
        validCoachDiagram.args.mapSlug === 'mirage' &&
        validCoachDiagram.args.beforeElements?.length === 3 &&
        validCoachDiagram.args.elements?.length === 3 &&
        validCoachDiagram.args.sourceContext?.matchId === 'pm_443_mirage' &&
        validCoachDiagram.args.sourceContext?.roundNumber === 14 &&
        validCoachDiagram.args.sourceContext?.tick === 8820 &&
        validCoachDiagram.args.sourceContext?.criticalMomentId === 'cm_14_repeek' &&
        !outOfBoundsBefore.ok &&
        outOfBoundsBefore.errorCode === 'INVALID_COORDINATE' &&
        !unknownFieldBefore.ok &&
        unknownFieldBefore.errorCode === 'UNKNOWN_FIELD',
      'Server draw_strat_diagram schema accepts grounded beforeElements + sourceContext and enforces [0..1024] & strict key whitelist',
      `ok=${validCoachDiagram.ok}, err=${validCoachDiagram.errorCode || ''}`
    );

    // ------------------------------------------------------------------------
    // 2) Server ownership guard & solo_pro club isolation on beforeElements + sourceContext
    // ------------------------------------------------------------------------
    const soloPolicy = ownershipMod.resolveCoachSpacePolicy(
      { role: 'public_user', isLobbyMember: false, player: { id: 'fb_443', name: 'SoloP' } },
      'personal',
      'personal'
    );
    const ownedPass = ownershipMod.validateCoachActionOwnershipAndScope(validCoachDiagram, {
      spacePolicy: soloPolicy,
      matchCatalog: new Map([['pm_443_mirage', { minRound: 1, maxRound: 24, source: 'personal' }]]),
    });
    const leakBeforeLabel = registryMod.validateCoachToolCall({
      name: 'draw_strat_diagram',
      arguments: {
        mapSlug: 'mirage',
        side: 'T',
        title: 'Clean title',
        beforeElements: [{ type: 'player', x: 500, y: 500, label: 'تیم بهاره راش A' }],
        elements: [{ type: 'player', x: 510, y: 510, label: 'T1' }],
      },
    });
    const leakCallout = registryMod.validateCoachToolCall({
      name: 'draw_strat_diagram',
      arguments: {
        mapSlug: 'mirage',
        side: 'T',
        title: 'Clean title',
        beforeElements: [{ type: 'player', x: 500, y: 500, label: 'T1' }],
        elements: [{ type: 'player', x: 510, y: 510, label: 'T1' }],
        sourceContext: { matchId: 'pm_443_mirage', roundNumber: 4, callout: 'فرتنگ مد' },
      },
    });
    const clubSourceMatch = registryMod.validateCoachToolCall({
      name: 'draw_strat_diagram',
      arguments: {
        mapSlug: 'mirage',
        side: 'T',
        title: 'Cross space',
        elements: [{ type: 'player', x: 510, y: 510, label: 'T1' }],
        sourceContext: { matchId: 'club_m_99', roundNumber: 4 },
      },
    });

    const guardLeakBefore = ownershipMod.validateCoachActionOwnershipAndScope(leakBeforeLabel, {
      spacePolicy: soloPolicy,
      matchCatalog: new Map(),
    });
    const guardLeakCallout = ownershipMod.validateCoachActionOwnershipAndScope(leakCallout, {
      spacePolicy: soloPolicy,
      matchCatalog: new Map([['pm_443_mirage', { minRound: 1, maxRound: 24, source: 'personal' }]]),
    });
    const guardClubMatch = ownershipMod.validateCoachActionOwnershipAndScope(clubSourceMatch, {
      spacePolicy: soloPolicy,
      matchCatalog: new Map([['pm_443_mirage', { minRound: 1, maxRound: 24, source: 'personal' }]]),
      forbiddenClubMatchIds: new Set(['club_m_99']),
    });

    assert(
      ownedPass.ok &&
        !guardLeakBefore.ok &&
        guardLeakBefore.errorCode === 'CLUB_LEAK_BLOCKED' &&
        !guardLeakCallout.ok &&
        guardLeakCallout.errorCode === 'CLUB_LEAK_BLOCKED' &&
        !guardClubMatch.ok &&
        guardClubMatch.errorCode === 'CLUB_ACCESS_FORBIDDEN',
      'Ownership guard blocks club leaks in beforeElements/sourceContext and enforces solo_pro sourceContext.matchId isolation'
    );

    // ------------------------------------------------------------------------
    // 3) Strat Board v1 backward compatibility, SVG overlay/before/after layers & Canvas 2D PNG legend
    // ------------------------------------------------------------------------
    const legacyV1 = stratBoardMod.normalizeStratDocument({
      slug: 'mirage',
      side: 'T',
      title: 'Classic A Execute',
      items: [{ id: 'i1', type: 'smoke', x: 615, y: 420 }],
    });
    const boardDoc = stratBoardMod.convertCoachStratDiagramToBoardDoc(
      {
        ...validCoachDiagram.args,
        sourceContext: {
          ...validCoachDiagram.args.sourceContext,
          callout: '<script>alert(1)</script>A Ramp',
        },
      },
      { isCoachDraft: true }
    );
    const svgOverlay = stratBoardMod.renderStratBoardSvgMarkup(boardDoc, { compareMode: 'overlay', preview: true });
    const svgBefore = stratBoardMod.renderStratBoardSvgMarkup(boardDoc, { compareMode: 'before', preview: true });
    const svgAfter = stratBoardMod.renderStratBoardSvgMarkup(boardDoc, { compareMode: 'after', preview: true });

    const canvasOps = [];
    stratBoardMod.drawStratStateToCanvas2D(createFakeCanvas2dContext(canvasOps), boardDoc, null);
    const hasDashedStroke = canvasOps.some((op) => op.op === 'setLineDash' && op.arr.length === 2);
    const hasPngLegend = canvasOps.some(
      (op) => op.op === 'fillText' && op.txt.includes('Before (dashed) vs After (solid)')
    );

    assert(
      !Object.hasOwn(legacyV1, 'beforeItems') &&
        !Object.hasOwn(legacyV1, 'compareMode') &&
        boardDoc.schemaVersion === 1 &&
        boardDoc.isCoachDraft === true &&
        boardDoc.beforeItems?.length === 5 &&
        boardDoc.items?.length === 5 &&
        boardDoc.compareMode === 'overlay' &&
        svgOverlay.includes('data-sb-layer="before"') &&
        svgOverlay.includes('data-sb-layer="after"') &&
        svgOverlay.includes('#fb7185') &&
        svgBefore.includes('data-sb-layer="before"') &&
        !svgBefore.includes('data-sb-layer="after"') &&
        !svgAfter.includes('data-sb-layer="before"') &&
        svgAfter.includes('data-sb-layer="after"') &&
        !svgOverlay.includes('<script>') &&
        hasDashedStroke &&
        hasPngLegend,
      'strat-board.js keeps v1 clean, renders overlay/before/after layers, escapes labels & draws dashed PNG legend'
    );

    // ------------------------------------------------------------------------
    // 4) Interactive mountStratBoard: banner, Before/After toggle without corrupting Undo, Undo preserves beforeItems
    // ------------------------------------------------------------------------
    const lsMap = new Map();
    globalThis.localStorage = {
      getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
      setItem: (k, v) => lsMap.set(String(k), String(v)),
      removeItem: (k) => lsMap.delete(k),
    };
    const boardHost = createMiniDomElement('div');
    const docListeners = new Map();
    globalThis.document = {
      createElement: (tag) => createMiniDomElement(tag),
      addEventListener: (ev, fn) => {
        if (!docListeners.has(ev)) docListeners.set(ev, []);
        docListeners.get(ev).push(fn);
      },
      removeEventListener: (ev, fn) => {
        const l = docListeners.get(ev) || [];
        docListeners.set(ev, l.filter((f) => f !== fn));
      },
      body: createMiniDomElement('body'),
    };
    globalThis.window = {
      CS2I18n: {
        getLocale: () => 'en',
      },
    };

    const docSnapshots = [];
    const boardCtrl = stratBoardMod.mountStratBoard(boardHost, {
      initialDoc: boardDoc,
      locale: 'en',
      onChange: (nextDoc) => docSnapshots.push(nextDoc),
    });
    const mountedHtmlInitial = boardHost.innerHTML;
    // Simulate click on compare mode = 'before' via root click listener
    const beforeBtnTarget = createMiniDomElement('button');
    beforeBtnTarget.setAttribute('data-sb-compare-mode', 'before');
    beforeBtnTarget.closest = (sel) => (sel === '[data-sb-compare-mode]' ? beforeBtnTarget : null);
    boardHost.dispatchEvent({ type: 'click', target: beforeBtnTarget });
    const mountedHtmlAfterToggle = boardHost.innerHTML;
    // Undo must still be disabled (compare mode switch shouldn't push dirty undo snapshot)
    const undoStillDisabled = mountedHtmlAfterToggle.includes('data-sb-action="undo" disabled');

    // Simulate user side switch ('CT') + Undo click -> triggers onDocChange & preserves beforeItems
    const ctSideTarget = createMiniDomElement('button');
    ctSideTarget.setAttribute('data-sb-side', 'CT');
    ctSideTarget.closest = (sel) => (sel === '[data-sb-side]' ? ctSideTarget : null);
    boardHost.dispatchEvent({ type: 'click', target: ctSideTarget });
    const afterSideChange = boardCtrl.getDocument();

    const undoTarget = createMiniDomElement('button');
    undoTarget.setAttribute('data-sb-action', 'undo');
    undoTarget.closest = (sel) => (sel === '[data-sb-action]' ? undoTarget : null);
    boardHost.dispatchEvent({ type: 'click', target: undoTarget });
    const afterUndoState = boardCtrl.getDocument();
    boardCtrl.unmount();

    assert(
      mountedHtmlInitial.includes('data-sb-draft-banner') &&
        mountedHtmlInitial.includes('data-sb-compare-mode="overlay"') &&
        mountedHtmlInitial.includes('data-sb-compare-mode="before"') &&
        mountedHtmlInitial.includes('data-sb-compare-mode="after"') &&
        !mountedHtmlInitial.includes('<script>') &&
        mountedHtmlInitial.includes('A Ramp') &&
        mountedHtmlAfterToggle.includes('data-sb-layer="before"') &&
        !mountedHtmlAfterToggle.includes('data-sb-layer="after"') &&
        undoStillDisabled &&
        afterSideChange.side === 'CT' &&
        afterUndoState.side === 'T' &&
        afterUndoState.beforeItems?.length === 5 &&
        afterUndoState.items?.length === 5 &&
        docSnapshots.length >= 2,
      'mountStratBoard displays Before/After banner, toggles compare views without dirtying undo, preserves beforeItems across Undo & escapes XSS'
    );

    // ------------------------------------------------------------------------
    // 5) Coach proposal card normalization, live view switch & RAM-only handoff (personal + club ACL)
    // ------------------------------------------------------------------------
    const canonicalProposal = actionsMod.normalizeCoachProposalAction({
      id: 'act_443_strat',
      actionType: 'open_strat_board_draft',
      args: {
        ...validCoachDiagram.args,
      },
    });
    const cardHtmlOverlay = actionsMod.renderCoachProposalCardsHtml(
      [canonicalProposal],
      { locale: 'en', publicUser: true, lobbyMember: false }
    );
    const cardHtmlBefore = actionsMod.renderCoachProposalCardsHtml(
      [{ ...canonicalProposal, __msgIdx: 2 }],
      { locale: 'en', publicUser: true, lobbyMember: false, actionStates: { act_443_strat: { compareMode: 'before' } } }
    );

    const navigatedTo = [];
    stateMod.setChatState({ open: true });
    const lsBeforeHandoff = lsMap.size;
    const personalRes = actionsMod.openCoachStratDiagramOnBoard(
      canonicalProposal,
      {
        router: { navigate: (url) => navigatedTo.push(url) },
        publicUser: true,
        lobbyMember: false,
        closeChatPanel: true,
        compareMode: 'before',
        locale: 'en',
      }
    );
    const chatClosedAfterNav = stateMod.getState().chat.open === false;
    const consumedPersonal = stratBoardMod.consumePendingStratBoardDraft('personal');
    const leakedIntoClub = stratBoardMod.consumePendingStratBoardDraft('club_lobby');

    // Verified club member targeting club_lobby routes to /lobby/strats; public_user targeting club_lobby is blocked
    const clubProposalRaw = {
      id: 'act_443_club',
      actionType: 'open_strat_board_draft',
      scope: 'group',
      storageTarget: 'club_lobby',
      args: { ...validCoachDiagram.args },
    };
    const blockedPublicClub = actionsMod.validateCoachActionCard(clubProposalRaw, {
      publicUser: true,
      lobbyMember: false,
      locale: 'en',
    });
    const clubProposal = actionsMod.normalizeCoachProposalAction(clubProposalRaw, 0, {
      publicUser: false,
      lobbyMember: true,
    });
    const clubRes = actionsMod.openCoachStratDiagramOnBoard(
      clubProposal,
      {
        router: { navigate: (url) => navigatedTo.push(url) },
        publicUser: false,
        lobbyMember: true,
        compareMode: 'after',
        locale: 'en',
      }
    );
    const consumedClub = stratBoardMod.consumePendingStratBoardDraft('club_lobby');

    assert(
      canonicalProposal.ok !== false &&
        canonicalProposal.toolName === 'draw_strat_diagram' &&
        canonicalProposal.args.beforeElements?.length === 3 &&
        cardHtmlOverlay.includes('coach-strat-compare') &&
        cardHtmlOverlay.includes('data-coach-strat-view="before"') &&
        cardHtmlOverlay.includes('Before: 5 · After: 5') &&
        cardHtmlOverlay.includes('data-sb-layer="before"') &&
        cardHtmlOverlay.includes('data-sb-layer="after"') &&
        cardHtmlBefore.includes('data-sb-layer="before"') &&
        !cardHtmlBefore.includes('data-sb-layer="after"') &&
        cardHtmlBefore.includes('data-coach-msg-idx="2"') &&
        personalRes &&
        navigatedTo[0] === '/lineups?tab=board&map=mirage' &&
        chatClosedAfterNav &&
        lsMap.size === lsBeforeHandoff &&
        consumedPersonal?.beforeItems?.length === 5 &&
        consumedPersonal?.compareMode === 'before' &&
        consumedPersonal?.isCoachDraft === true &&
        leakedIntoClub === null &&
        !blockedPublicClub.ok &&
        clubProposal?.storageTarget === 'club_lobby' &&
        clubRes &&
        navigatedTo[1] === '/lobby/strats' &&
        consumedClub?.compareMode === 'after',
      'Coach proposal card toggles live Before/After preview and transfers draft purely via RAM (personal/club ACL enforced)'
    );

    // ------------------------------------------------------------------------
    // 6) Replay Pause Card buildCriticalMomentStratDraft emits Before/After & chat/coach/pages wiring check
    // ------------------------------------------------------------------------
    const radarSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/radar-map.js'), 'utf8');
    const radarSb = { module: { exports: {} }, exports: {}, window: {}, console, Math };
    radarSb.globalThis = radarSb.window;
    vm.runInNewContext(radarSrc, radarSb, { filename: 'public/radar-map.js' });
    const RadarApi = radarSb.window.CS2RadarMap || radarSb.module.exports;

    const pauseDraft = RadarApi.buildCriticalMomentStratDraft(
      {
        id: 'cm_mirage_r11',
        kind: 'utility_fail',
        round_number: 11,
        tick: 9100,
        callout: 'Window',
        utility_type: 'smokegrenade',
        position: { radar_x: 420, radar_y: 440 },
        evidence_refs: { throw_id: 'th_11' },
      },
      {
        mapName: 'de_mirage',
        focusPlayerId: 'steam:11',
        isFa: false,
        frame: {
          players: [
            { playerId: 'steam:11', side: 'T', alive: true, radarPos: { radar_x: 340, radar_y: 390 } },
            { playerId: 'steam:22', side: 'CT', alive: true, radarPos: { radar_x: 470, radar_y: 445 } },
          ],
          utilityThrows: [
            {
              throw_id: 'th_11',
              utility_type: 'smokegrenade',
              start_radar_position: { radar_x: 240, radar_y: 310 },
              end_radar_position: { radar_x: 420, radar_y: 440 },
            },
          ],
        },
      }
    );

    const chatWidgetSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/components/chat-widget.js'), 'utf8');
    const coachPageSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/coach.js'), 'utf8');
    const lineupsSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/lineups.js'), 'utf8');
    const clubStratsSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/lobby/strats.js'), 'utf8');

    assert(
      pauseDraft &&
        Array.isArray(pauseDraft.beforeElements) &&
        pauseDraft.beforeElements.length >= 2 &&
        Array.isArray(pauseDraft.elements) &&
        pauseDraft.elements.length >= 2 &&
        pauseDraft.isCoachDraft === true &&
        pauseDraft.sourceContext?.roundNumber === 11 &&
        pauseDraft.sourceContext?.tick === 9100 &&
        chatWidgetSrc.includes('data-coach-strat-view') &&
        coachPageSrc.includes('data-coach-strat-view') &&
        lineupsSrc.includes("consumePendingStratBoardDraft('personal')") &&
        clubStratsSrc.includes("consumePendingStratBoardDraft('club_lobby')"),
      'buildCriticalMomentStratDraft emits Before/After layers and chat-widget/coach/lineups/lobby-strats wire seamlessly'
    );

    // ------------------------------------------------------------------------
    // 7) Symmetric fa/en i18n, RTL/LTR CSS, SW >= v162 & zero banned browser dialogs or localStorage drafts
    // ------------------------------------------------------------------------
    const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
    const shellCss = fs.readFileSync(path.join(ROOT_DIR, 'public/css/shell.css'), 'utf8');
    const lineupsCss = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/lineups.css'), 'utf8');
    const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
    const swVer = Number(swSrc.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/)?.[1] || 0);
    const stratBoardSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/components/strat-board.js'), 'utf8');
    const coachActionsSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/components/coach-actions.js'), 'utf8');

    const keys = [
      'propStratCompareTitle',
      'propStratBeforeAfterCount',
      'propStratViewBefore',
      'propStratViewAfter',
      'propStratLegendBefore',
      'propStratLegendAfter',
      'beforeAfterTitle',
      'coachDraftTitle',
      'legendBefore',
      'legendAfter',
      'compareAria',
      'compareOverlay',
      'compareBefore',
      'compareAfter',
    ];
    const missingKeys = keys.filter((k) => (i18nSrc.match(new RegExp(`\\b${k}\\s*:`, 'g')) || []).length < 2);

    assert(
      missingKeys.length === 0 &&
        shellCss.includes('.coach-strat-compare__btn') &&
        shellCss.includes('.sb-legend-item.is-before i') &&
        lineupsCss.includes('.sb-draft-banner') &&
        lineupsCss.includes('.sb-compare-btn') &&
        swVer >= 162 &&
        !/(localStorage|sessionStorage)\.setItem/i.test(stratBoardSrc) &&
        !/window\.(alert|confirm|open)\s*\(/.test(stratBoardSrc) &&
        !/window\.(alert|confirm|open)\s*\(/.test(coachActionsSrc),
      'Symmetric fa/en i18n, RTL/LTR CSS, SW >= v162 & zero localStorage drafts/native dialogs verified',
      `missing=${missingKeys.length}, sw=v${swVer}`
    );

    // ------------------------------------------------------------------------
    // 8) Action 8.1.11 — compiledBoardDoc Source of Truth & zero silent boardSide token fallback
    // ------------------------------------------------------------------------
    const compiledTruthDoc = {
      schema_version: '2.0.0',
      id: 'strat_truth_8111',
      scope: 'personal',
      title: 'Nuke R6 Grounded Truth',
      slug: 'nuke',
      map: 'de_nuke',
      level: 'upper',
      side: 'T',
      compare_mode: 'overlay',
      is_coach_draft: true,
      layers: {
        actual: [
          {
            id: 'act_t1',
            kind: 'token',
            label: 'T1',
            actor_id: 'steam:benny',
            display_name: 'Cpt.Benny14',
            side: 'T',
            x: 472,
            y: 504,
            level: 'upper',
          },
          {
            id: 'act_ct_enemy',
            kind: 'token',
            label: 'CT1',
            actor_id: 'steam:shurd',
            display_name: 'shurdaslakt',
            side: 'CT',
            x: 526,
            y: 560,
            level: 'upper',
          },
        ],
        suggested: [
          {
            id: 'sug_t1',
            kind: 'token',
            label: 'T1',
            actor_id: 'steam:benny',
            display_name: 'Cpt.Benny14',
            side: 'T',
            x: 472,
            y: 504,
            level: 'upper',
          },
        ],
        utility: [],
        sightlines: [],
        timing: [],
      },
      layer_visibility: { actual: true, suggested: true, utility: true, sightlines: true, timing: true },
    };

    const normTruth = actionsMod.normalizeCoachProposalAction(
      {
        id: 'prop_truth_8111',
        toolName: 'draw_strat_diagram',
        args: {
          mapSlug: 'nuke',
          side: 'T',
          title: 'Nuke R6 Grounded Truth',
          elements: [{ type: 'player', x: 100, y: 100, label: 'FAKE_OVERRIDE' }],
          beforeElements: [{ type: 'player', x: 900, y: 900, label: 'FORGED_BEFORE' }],
        },
        compiledBoardDoc: compiledTruthDoc,
      },
      0,
      { publicUser: true, lobbyMember: false }
    );
    const truthBeforeNames = (normTruth?.args?.beforeElements || []).map((e) => e.display_name || e.label);
    const truthSvg = stratBoardMod.renderStratBoardSvgMarkup(normTruth.compiledBoardDoc, { clipId: 't8111', preview: true, compareMode: 'overlay' });

    // Token with explicit CT side & enemy display name WITHOUT CT prefix in label
    const noPrefixCtBoard = stratBoardMod.convertCoachStratDiagramToBoardDoc({
      mapSlug: 'nuke',
      side: 'T',
      title: 'No Prefix CT Test',
      elements: [
        { type: 'player', side: 'CT', x: 526, y: 560, level: 'upper', label: 'shurdaslakt', display_name: 'shurdaslakt', actor_id: 'steam:shurd' },
        { type: 'player', x: 480, y: 490, level: 'upper', label: 'MysteryNoSide' },
      ],
    });
    const noPrefixCtTok = (noPrefixCtBoard.items || []).find((it) => it.kind === 'token' && it.display_name === 'shurdaslakt');
    const noPrefixSvg = stratBoardMod.renderStratBoardSvgMarkup(noPrefixCtBoard, { clipId: 'np8111', preview: true, compareMode: 'after' });
    const missingSideRejected = (noPrefixCtBoard.grounding_report?.rejected || []).some((r) => r.errorCode === 'MISSING_TOKEN_SIDE');
    const sanitizedEnemyTok = stratBoardMod.sanitizeStratItem({
      id: 'tok_enemy_raw',
      kind: 'token',
      label: 'shurdaslakt',
      side: 'CT',
      display_name: 'shurdaslakt',
      actor_id: 'steam:shurd',
      x: 526,
      y: 560,
      level: 'upper',
    });

    assert(
      normTruth?.compiledBoardDoc?.layers?.actual?.length === 2 &&
        truthBeforeNames.includes('shurdaslakt') &&
        !truthBeforeNames.includes('FORGED_BEFORE') &&
        truthSvg.includes('is-ct') &&
        noPrefixCtTok?.side === 'CT' &&
        noPrefixCtTok?.label === 'CT1' &&
        noPrefixSvg.includes('cs2-sb-token is-ct') &&
        noPrefixSvg.includes('#0ea5e9') &&
        missingSideRejected &&
        sanitizedEnemyTok?.side === 'CT' &&
        sanitizedEnemyTok?.label === 'CT1' &&
        sanitizedEnemyTok?.display_name === 'shurdaslakt',
      'Action 8.1.11: server layers.actual Source-of-Truth preserved, no-prefix CT token stays CT/#0ea5e9 & MISSING_TOKEN_SIDE blocks silent T1 fallback',
      `beforeNames=${truthBeforeNames.join(',')}, ctSide=${noPrefixCtTok?.side}, ctLbl=${noPrefixCtTok?.label}, missingSideRej=${missingSideRejected}, sanSide=${sanitizedEnemyTok?.side}`
    );
  } finally {
    try { stateMod?.resetAll?.(); } catch {}
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.localStorage = prevLocalStorage;
  }

  return { passed, failed };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const { passed, failed } = await runCoachStratBeforeAfterTests({ quiet: false });
  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}
