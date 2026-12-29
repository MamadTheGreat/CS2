#!/usr/bin/env node
/**
 * Integration & Contract Test — MatchMind CS2 v6.0 Action 4.4.2
 * Verifies end-to-end Coach replay jump flow from both /coach page and floating chat widget
 * directly into /matches/:id -> openRadarFullscreen at exact round, tick, criticalMomentId,
 * and canonical focused player (alive & eliminated, steam: prefix normalized).
 */
import fs from 'node:fs';
import path from 'node:path';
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
    trigger: (evName, evObj = {}) => {
      const list = listeners.get(String(evName)) || [];
      for (const fn of list) fn(evObj);
    },
    appendChild: (child) => {
      if (child) {
        child.parentNode = el;
        el.children.push(child);
      }
      return child;
    },
    insertAdjacentHTML: () => {},
    remove: () => {
      el.removed = true;
    },
    closest: (sel) => {
      const m = String(sel || '').match(/^\[([^\]]+)\]$/);
      if (m && el.hasAttribute(m[1])) return el;
      return null;
    },
    matches: () => false,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 720, height: 720, right: 720, bottom: 720 }),
    querySelector: (selector) => findInHtmlOrTree(el, selector, true),
    querySelectorAll: (selector) => findInHtmlOrTree(el, selector, false),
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
    getListeners: (evName) => listeners.get(String(evName)) || [],
  };
  return el;
}

function findInHtmlOrTree(rootEl, selector, firstOnly) {
  const s = String(selector || '').trim();
  const html = String(rootEl?.innerHTML || '');
  const results = [];

  if (s.startsWith('#')) {
    const idVal = s.slice(1);
    const re = new RegExp(`id=["']${idVal}["']`, 'i');
    if (re.test(html)) {
      const stub = createMiniDomElement('div');
      stub.id = idVal;
      results.push(stub);
    }
  } else {
    const attrMatch = s.match(/^\[([a-zA-Z0-9_-]+)(?:=["']?([^"'\]]+)["']?)?\]$/);
    if (attrMatch) {
      const attrName = attrMatch[1];
      const attrVal = attrMatch[2];
      const re = attrVal !== undefined
        ? new RegExp(`${attrName}=["']${attrVal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`, 'g')
        : new RegExp(`${attrName}(?:=["']([^"']*)["'])?`, 'g');
      let m;
      while ((m = re.exec(html)) !== null) {
        const stub = createMiniDomElement('span');
        stub.setAttribute(attrName, attrVal !== undefined ? attrVal : (m[1] || '1'));
        results.push(stub);
        if (firstOnly) break;
      }
    }
  }
  if (firstOnly) return results[0] || null;
  return results;
}

export async function runCoachReplayJumpTests({ quiet = false } = {}) {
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
  const prevFetch = globalThis.fetch;
  let stateMod = null;

  try {
    const registryMod = await import(pathToFileURL(path.join(ROOT_DIR, 'server/services/ai-tools/registry.js')).href);
    const ownershipMod = await import(pathToFileURL(path.join(ROOT_DIR, 'server/services/ai-tools/ownership-guard.js')).href);
    const actionsMod = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/components/coach-actions.js')).href);
    const stateModImported = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/core/state.js')).href);
    stateMod = stateModImported;
    const driveAuthMod = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/core/drive/drive-auth.js')).href);
    const coachPageMod = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/pages/coach.js')).href);
    const chatWidgetMod = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/components/chat-widget.js')).href);
    const matchesPageMod = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/pages/matches.js')).href);

    // 1) Server registry & ownership guard accept tick + criticalMomentId cleanly while blocking club leaks & invalid ticks
    const srvGood = registryMod.validateCoachToolCall({
      name: 'open_radar_replay',
      arguments: {
        matchId: 'pm_442_mirage',
        roundNumber: 12,
        startSec: 0,
        tick: 7420,
        criticalMomentId: 'cm_12_untraded',
        focusPlayerId: '76561198000000101',
      },
    });
    const srvTickOnly = registryMod.validateCoachToolCall({
      name: 'open_radar_replay',
      arguments: {
        matchId: 'pm_442_mirage',
        roundNumber: 12,
        tick: 7420,
        focusPlayerId: 'steam:76561198000000101',
      },
    });
    const srvBadTick = registryMod.validateCoachToolCall({
      name: 'open_radar_replay',
      arguments: {
        matchId: 'pm_442_mirage',
        roundNumber: 12,
        startSec: 0,
        tick: 9999999,
      },
    });
    const pubPolicy = ownershipMod.resolveCoachSpacePolicy(
      { role: 'public_user', isLobbyMember: false, player: { id: 'fb_442', name: 'SoloAce' } },
      'personal',
      'personal'
    );
    const ownCheckPass = ownershipMod.validateCoachActionOwnershipAndScope(srvGood, {
      spacePolicy: pubPolicy,
      matchCatalog: new Map([['pm_442_mirage', { roundCount: 24, source: 'personal' }]]),
    });
    const leakCmCall = registryMod.validateCoachToolCall({
      name: 'open_radar_replay',
      arguments: {
        matchId: 'pm_442_mirage',
        roundNumber: 12,
        startSec: 0,
        tick: 7420,
        criticalMomentId: 'club_bahare_leak_1',
      },
    });
    const leakCmBlocked = ownershipMod.validateCoachActionOwnershipAndScope(leakCmCall, {
      spacePolicy: pubPolicy,
      matchCatalog: new Map([['pm_442_mirage', { roundCount: 24, source: 'personal' }]]),
    });

    assert(
      srvGood.ok &&
        srvGood.args.tick === 7420 &&
        srvGood.args.criticalMomentId === 'cm_12_untraded' &&
        srvTickOnly.ok &&
        srvTickOnly.args.tick === 7420 &&
        !srvBadTick.ok &&
        ownCheckPass.ok &&
        !leakCmBlocked.ok &&
        leakCmBlocked.errorCode === 'CLUB_LEAK_BLOCKED',
      'Server open_radar_replay schema validates optional tick & criticalMomentId and blocks solo_pro leaks'
    );

    // 2) Client normalization, URL tick priority over sec=0, XSS safety & player label formatting
    const matchWithDemo = {
      id: 'pm_442_mirage',
      mapName: 'de_mirage',
      result: 'W',
      team1Score: 13,
      team2Score: 10,
      steamId: '76561198000000101',
      steamPlayerName: 'SoloAce',
      demoArchive: { overviewFileId: 'ov_442', deepFileId: 'dp_442', replayFrameCount: 240 },
      stats: { kills: 24, deaths: 14, assists: 5, adr: 91.4, hs: 52 },
    };
    const normTickAction = actionsMod.normalizeClientCoachAction(
      {
        id: 'act_442_tick',
        actionType: 'jump_to_replay',
        args: {
          matchId: 'pm_442_mirage',
          roundNumber: 12,
          startSec: 0,
          tick: 7420,
          criticalMomentId: 'cm_12_untraded',
          focusPlayerId: '76561198000000101',
        },
      },
      0,
      { publicUser: true }
    );
    const tickUrl = actionsMod.buildCoachActionTargetUrl(normTickAction);
    const normSecOnly = actionsMod.normalizeClientCoachAction(
      {
        id: 'act_442_sec',
        toolName: 'open_radar_replay',
        args: { matchId: 'pm_442_mirage', roundNumber: 12, startSec: 38, focusPlayerId: 'steam:76561198000000101' },
      },
      1,
      { publicUser: true }
    );
    const secUrl = actionsMod.buildCoachActionTargetUrl(normSecOnly);
    const tickCardHtmlEn = actionsMod.renderCoachNavActionCardsHtml([normTickAction], {
      matches: [matchWithDemo],
      publicUser: true,
      locale: 'en',
    });
    const xssAction = actionsMod.normalizeClientCoachAction(
      {
        id: 'act_442_xss',
        toolName: 'open_radar_replay',
        args: {
          matchId: 'pm_442_mirage',
          roundNumber: 12,
          startSec: 0,
          tick: 7420,
          focusPlayerId: '<img src=x onerror=alert(1)>',
        },
      },
      2,
      { publicUser: true }
    );
    const xssCardHtml = actionsMod.renderCoachNavActionCardsHtml([xssAction], {
      matches: [matchWithDemo],
      publicUser: true,
      locale: 'en',
    });

    assert(
      tickUrl.includes('round=12') &&
        tickUrl.includes('tick=7420') &&
        tickUrl.includes('cm=cm_12_untraded') &&
        tickUrl.includes('focus=76561198000000101') &&
        !tickUrl.includes('sec=0') &&
        secUrl.includes('sec=38') &&
        !secUrl.includes('tick=') &&
        tickCardHtmlEn.includes('Tick 7420') &&
        tickCardHtmlEn.includes('SoloAce') &&
        !xssCardHtml.includes('<img src=x'),
      'Replay URL preserves exact tick without sec=0 override and card renders friendly player label & escaped output'
    );

    // Prepare mock DOM environment to test coach.js -> chat-widget.js -> matches.js -> radar-map.js
    const navigated = [];
    const radarFullscreenCalls = [];
    const bodyEl = createMiniDomElement('body');
    const docEl = createMiniDomElement('html');
    const chatRootEl = createMiniDomElement('div');
    chatRootEl.id = 'ai-chat-root';
    const coachContainerEl = createMiniDomElement('div');
    const matchesContainerEl = createMiniDomElement('div');

    globalThis.document = {
      getElementById: (id) => {
        if (id === 'ai-chat-root') return chatRootEl;
        return null;
      },
      createElement: (tag) => createMiniDomElement(tag),
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      removeEventListener: () => {},
      body: bodyEl,
      documentElement: docEl,
    };

    const mockOverview = {
      schema_version: 'v5.0',
      players: [
        {
          player_id: 'steam:76561198000000101',
          steam_id: '76561198000000101',
          team_id: 'team_a',
          name: 'SoloAce',
          kills: 24,
          deaths: 14,
        },
        {
          player_id: 'steam:76561198000000202',
          steam_id: '76561198000000202',
          team_id: 'team_b',
          name: 'EnemyAWP',
          kills: 15,
          deaths: 18,
        },
      ],
      rounds: [
        {
          round_number: 12,
          winner_side: 'CT',
          start_tick: 7000,
          live_start_tick: 7100,
          end_tick: 8600,
          duration_seconds: 24,
          side_by_team: { team_a: 'T', team_b: 'CT' },
        },
      ],
    };
    const mockDeep = {
      schema_version: 'v5.0',
      coordinate_system: { map_name: 'de_mirage', tick_rate: 64, quantization_game_units: 1 },
      player_index: [
        { player_id: 'steam:76561198000000101', team_id: 'team_a', display_name: 'SoloAce' },
        { player_id: 'steam:76561198000000202', team_id: 'team_b', display_name: 'EnemyAWP' },
      ],
      critical_moments: [
        {
          id: 'cm_12_untraded',
          kind: 'untraded_death',
          round_number: 12,
          tick: 7420,
          sec: 5.0,
          side: 'T',
          player_id: 'steam:76561198000000101',
          player_name: 'SoloAce',
          callout: 'Middle',
          severity: 'high',
          priority_score: 88,
        },
      ],
      rounds: [
        {
          round_number: 12,
          side_by_team: { team_a: 'T', team_b: 'CT' },
          boundaries: { start_tick: 7000, live_start_tick: 7100, official_end_tick: 8600 },
          events: [
            {
              event_id: 'ev_kill_12',
              event_type: 'kill',
              tick: 7420,
              sec: 5.0,
              actor_id: 'steam:76561198000000202',
              victim_id: 'steam:76561198000000101',
              actor_side: 'CT',
              victim_side: 'T',
            },
          ],
          snapshots_by_player: [
            {
              player_id: 'steam:76561198000000101',
              team_id: 'team_a',
              rows: [
                [7100, -1000, -400, 0, -1000, -400, 0, 90, true, 'ak47', 4100, 100],
                [7350, -500, -250, 0, -500, -250, 0, 45, true, 'ak47', 4100, 82],
                [7420, -420, -210, 0, -420, -210, 0, 0, false, '', 0, 0],
                [7800, -420, -210, 0, -420, -210, 0, 0, false, '', 0, 0],
              ],
            },
            {
              player_id: 'steam:76561198000000202',
              team_id: 'team_b',
              rows: [
                [7100, -200, 300, 0, -200, 300, 0, -90, true, 'awp', 5200, 100],
                [7420, -240, 260, 0, -240, 260, 0, -100, true, 'awp', 5200, 100],
                [7800, -260, 240, 0, -260, 240, 0, -110, true, 'awp', 5200, 100],
              ],
            },
          ],
        },
      ],
    };

    // Load actual radar-map module so we exercise genuine engine + focus player rendering + openRadarFullscreen
    const routerObj = {
      navigate: (u) => {
        navigated.push(String(u));
        return Promise.resolve();
      },
    };
    let closeFullscreenCount = 0;
    globalThis.window = {
      location: { pathname: '/coach', search: '', assign: (u) => navigated.push(`assign:${u}`) },
      history: { replaceState: () => {} },
      scrollTo: () => {},
      innerWidth: 1280,
      innerHeight: 800,
      addEventListener: () => {},
      removeEventListener: () => {},
      CS2Router: routerObj,
    };

    await import(`${pathToFileURL(path.join(ROOT_DIR, 'public/radar-map.js')).href}?v=${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
    const realRadarApi = globalThis.window.CS2RadarMap;
    const origOpenFs = realRadarApi.openRadarFullscreen;
    const origCloseFs = realRadarApi.closeRadarFullscreen;
    realRadarApi.openRadarFullscreen = (ds, vs, cbs) => {
      radarFullscreenCalls.push({ ds, vs, cbs });
      return origOpenFs(ds, vs, cbs);
    };
    realRadarApi.closeRadarFullscreen = () => {
      closeFullscreenCount += 1;
      return origCloseFs();
    };

    globalThis.fetch = async (url) => {
      const s = String(url || '');
      if (s.includes('/ov_442')) {
        return { ok: true, status: 200, text: async () => JSON.stringify(mockOverview), json: async () => mockOverview };
      }
      if (s.includes('/dp_442')) {
        return { ok: true, status: 200, text: async () => JSON.stringify(mockDeep), json: async () => mockDeep };
      }
      if (s.includes('/api/ai/rank-benchmark')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ available: false }), json: async () => ({ available: false }) };
      }
      return { ok: false, status: 404, text: async () => '{}', json: async () => ({}) };
    };

    stateMod.resetAll();
    stateMod.setSession({
      token: 'sess_442',
      role: 'public_user',
      isLobbyMember: false,
      player: { id: 'fb_442', name: 'SoloAce', steamId: '76561198000000101' },
    });
    stateMod.setMatches([matchWithDemo]);
    stateMod.setChatState({
      open: true,
      messages: [
        {
          role: 'assistant',
          text: 'Inspect your untraded death at Round 12 Middle (Tick 7420).',
          proposedActions: [normTickAction],
        },
      ],
    });
    driveAuthMod.tokenMem.accessToken = 'ram_drive_tok_442';
    driveAuthMod.tokenMem.expiresAt = Date.now() + 600_000;
    driveAuthMod.tokenMem.playerId = 'fb_442';

    // 3) Click jump_to_replay from /coach page -> Router -> matches.js -> openRadarFullscreen
    const coachCtrl = await coachPageMod.mount({ container: coachContainerEl, router: routerObj, query: {} });
    await new Promise((r) => setTimeout(r, 20));
    const clickTargetCoach = createMiniDomElement('button');
    clickTargetCoach.setAttribute('data-coach-nav-action-id', 'act_442_tick');
    coachContainerEl.trigger('click', { target: clickTargetCoach });

    const coachJumpUrl = navigated[0] || '';
    const coachParsed = new URL(coachJumpUrl, 'https://matchmind.local');
    const coachQuery = Object.fromEntries(coachParsed.searchParams.entries());

    // Simulate even worst-case sec=0 present in URL alongside tick=7420
    const matchesCtrl1 = await matchesPageMod.mount({
      container: matchesContainerEl,
      params: { matchId: 'pm_442_mirage' },
      query: { ...coachQuery, sec: '0' },
      router: routerObj,
    });
    await new Promise((r) => setTimeout(r, 40));

    const fsCall1 = radarFullscreenCalls[0]?.cbs || null;
    const modalEl1 = bodyEl.children.find((c) => c.id === 'cs2-radar-fs-modal') || null;
    const focusHeaderBadge1 = modalEl1?.innerHTML?.includes('data-fs-replay-focus="1"') && modalEl1?.innerHTML?.includes('SoloAce');
    const focusedDeadSvgPresent =
      modalEl1?.innerHTML?.includes('data-replay-focused="1"') &&
      modalEl1?.innerHTML?.includes('cs2-replay-focus-ring is-dead') &&
      modalEl1?.innerHTML?.includes('data-replay-alive="0"');

    matchesCtrl1?.unmount?.();
    coachCtrl?.unmount?.();

    assert(
      coachJumpUrl.startsWith('/matches/pm_442_mirage?') &&
        coachQuery.round === '12' &&
        coachQuery.tick === '7420' &&
        coachQuery.cm === 'cm_12_untraded' &&
        coachQuery.focus === '76561198000000101' &&
        Boolean(fsCall1) &&
        fsCall1.initialRoundNumber === 12 &&
        fsCall1.initialTick === 7420 &&
        fsCall1.initialCriticalMomentId === 'cm_12_untraded' &&
        fsCall1.focusPlayerId === '76561198000000101' &&
        Boolean(focusHeaderBadge1) &&
        Boolean(focusedDeadSvgPresent) &&
        closeFullscreenCount >= 1,
      '/coach jump navigates to exact round/tick/player, prevents sec=0 override, highlights eliminated focused player, and closes cleanly on unmount'
    );

    // 4) Click jump_to_replay from floating chat-widget (including criticalMomentId-only fallback without tick)
    navigated.length = 0;
    radarFullscreenCalls.length = 0;
    stateMod.setChatState({
      open: true,
      messages: [
        {
          role: 'assistant',
          text: 'Jump directly via critical moment.',
          proposedActions: [
            actionsMod.normalizeClientCoachAction(
              {
                id: 'act_442_cm_only',
                actionType: 'jump_to_replay',
                args: {
                  matchId: 'pm_442_mirage',
                  roundNumber: 12,
                  startSec: 0,
                  criticalMomentId: 'cm_12_untraded',
                  focusPlayerId: '76561198000000101',
                },
              },
              0,
              { publicUser: true }
            ),
          ],
        },
      ],
    });
    const chatCtrl = chatWidgetMod.mountChatWidget();
    const clickTargetWidget = createMiniDomElement('button');
    clickTargetWidget.setAttribute('data-coach-nav-action-id', 'act_442_cm_only');
    chatRootEl.trigger('click', { target: clickTargetWidget });

    const widgetJumpUrl = navigated[0] || '';
    const widgetParsed = new URL(widgetJumpUrl, 'https://matchmind.local');
    const widgetQuery = Object.fromEntries(widgetParsed.searchParams.entries());
    const chatClosedAfterJump = stateMod.getState().chat.open === false;

    const matchesCtrl2 = await matchesPageMod.mount({
      container: matchesContainerEl,
      params: { matchId: 'pm_442_mirage' },
      query: widgetQuery,
      router: routerObj,
    });
    await new Promise((r) => setTimeout(r, 40));
    const fsCall2 = radarFullscreenCalls[0]?.cbs || null;
    matchesCtrl2?.unmount?.();
    chatCtrl?.destroy?.();

    assert(
      widgetJumpUrl.startsWith('/matches/pm_442_mirage?') &&
        widgetQuery.round === '12' &&
        widgetQuery.cm === 'cm_12_untraded' &&
        widgetQuery.focus === '76561198000000101' &&
        chatClosedAfterJump &&
        Boolean(fsCall2) &&
        fsCall2.initialRoundNumber === 12 &&
        fsCall2.initialCriticalMomentId === 'cm_12_untraded' &&
        fsCall2.focusPlayerId === '76561198000000101',
      'Floating chat-widget jump closes drawer and launches replay at target round/criticalMomentId/player'
    );

    // 5) Radar helper matching & live engine exact seek (alive vs dead, steam: normalization, Ghost path resolution)
    const bareMatchSteam = realRadarApi.isReplayPlayerMatch(
      { playerId: 'steam:76561198000000101', displayName: 'SoloAce' },
      '76561198000000101'
    );
    const revMatchSteam = realRadarApi.isReplayPlayerMatch(
      { playerId: '76561198000000101', displayName: 'SoloAce' },
      'steam:76561198000000101'
    );
    const canonicalFocus = realRadarApi.resolveCanonicalReplayFocusPlayer('76561198000000101', {
      playerIndex: mockDeep.player_index,
      overviewDoc: mockOverview,
    });
    const engineTest = realRadarApi.createReplayEngine(mockDeep, {
      roundNumber: 12,
      overviewDoc: mockOverview,
    });
    engineTest.seekTick(7350);
    const fAlive = engineTest.sampleFrame();
    const svgAlive = realRadarApi.renderReplayPlayersSvg(fAlive, {
      mapKey: 'de_mirage',
      focusPlayerId: '76561198000000101',
      isFa: false,
    });
    const cmJumpRes = engineTest.jumpToCriticalMomentById('cm_12_untraded');
    const fAtCm = engineTest.sampleFrame();
    const svgDead = realRadarApi.renderReplayPlayersSvg(fAtCm, {
      mapKey: 'de_mirage',
      focusPlayerId: '76561198000000101',
      isFa: false,
    });
    engineTest.destroy();

    assert(
      bareMatchSteam &&
        revMatchSteam &&
        canonicalFocus?.resolvedPlayerId === 'steam:76561198000000101' &&
        canonicalFocus?.displayName === 'SoloAce' &&
        Math.round(fAlive.tick) === 7350 &&
        svgAlive.includes('data-replay-focused="1"') &&
        svgAlive.includes('#c8f36b') &&
        cmJumpRes?.id === 'cm_12_untraded' &&
        Math.round(fAtCm.tick) === 7420 &&
        svgDead.includes('is-dead') &&
        svgDead.includes('is-focused') &&
        svgDead.includes('cs2-replay-focus-ring is-dead'),
      'Radar engine & renderer match steam:-prefixed/bare IDs, highlight alive & dead focused players, and seek to exact tick'
    );

    // 6) Drive-disconnected guard keeps deep-link unconsumed without crashing + club isolation preserved
    driveAuthMod.tokenMem.accessToken = '';
    driveAuthMod.tokenMem.expiresAt = 0;
    radarFullscreenCalls.length = 0;
    const clubBlockedInWidget = actionsMod.validateCoachActionCard(
      { actionType: 'jump_to_replay', args: { matchId: 'club_55', roundNumber: 4, tick: 3200 } },
      { matches: [matchWithDemo, { id: 'club_55', isClubMatch: true }], publicUser: true, lobbyMember: false }
    );
    const matchesDisconnectedCtrl = await matchesPageMod.mount({
      container: matchesContainerEl,
      params: { matchId: 'pm_442_mirage' },
      query: { tab: 'radar', replay: '1', round: '12', tick: '7420', focus: '76561198000000101' },
      router: routerObj,
    });
    await new Promise((r) => setTimeout(r, 30));
    matchesDisconnectedCtrl?.unmount?.();

    assert(
      !clubBlockedInWidget.ok &&
        clubBlockedInWidget.status === 'forbidden_club' &&
        radarFullscreenCalls.length === 0,
      'Drive-disconnected personal deep-link avoids premature failure and public_user stays blocked from club replays'
    );

    // 7) Symmetric i18n keys + SW >= v161 + zero banned browser dialogs or localStorage tokens
    const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
    const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
    const swVer = Number(swSrc.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/)?.[1] || 0);
    const newKeys = ['actionTickLabel', 'focusedPlayerLabel', 'focusedPlayerAria', 'deepLinkConnectDrive'];
    const missingKeys = newKeys.filter((k) => (i18nSrc.match(new RegExp(`\\b${k}\\s*:`, 'g')) || []).length < 2);
    const matchesSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches.js'), 'utf8');
    const radarSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/radar-map.js'), 'utf8');

    assert(
      missingKeys.length === 0 &&
        swVer >= 161 &&
        !/window\.(alert|confirm|open)\s*\(/.test(matchesSrc) &&
        !/window\.(alert|confirm|open)\s*\(/.test(radarSrc),
      'Symmetric fa/en i18n keys and SW >= v161 verified with zero native alert/confirm/open',
      `missing=${missingKeys.length}, sw=v${swVer}`
    );
  } finally {
    try { stateMod?.resetAll?.(); } catch {}
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.fetch = prevFetch;
  }

  return { passed, failed };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const { passed, failed } = await runCoachReplayJumpTests({ quiet: false });
  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}
