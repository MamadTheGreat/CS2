#!/usr/bin/env node
/**
 * MatchMind CS2 — v6.0 Phase 5 Action 5.3.3 Strat Board -> 2D Replay Return Link Test
 *
 * Verifies:
 *   1. buildStratReplayReturnUrl (strat-board-state.js & strat-board.js barrel) generates exact
 *      /matches/:id?tab=radar&replay=1&round=...&tick=...&cm=...&focus=... links from v2 docs,
 *      v1 sourceContext, and raw sourceContext, while rejecting invalid/traversal inputs.
 *   2. setPendingStratBoardDraft -> consumePendingStratBoardDraft -> normalizeStratDocument preserves
 *      all sourceContext fields (focusPlayerId, mistakeCode, teamSide, tick, roundNumber, matchId)
 *      with strict personal/club isolation.
 *   3. renderStratBoardHtml & mountStratBoard render [data-sb-action="back-to-replay"] with
 *      FA/EN labels, correct banner title for replay vs coach drafts, and invoke onBackToReplay(url)
 *      (omitting the button when sourceContext lacks matchId/roundNumber or is cleared).
 *   4. lineups.css & lobby.css style .sb-draft-banner__actions / .sb-replay-back-btn,
 *      i18n keys exist symmetrically in fa/en, matches.js consumes pendingDeepLinkReplay, and SW >= v170.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildStratReplayReturnUrl,
  buildStratSceneFromReplayMoment,
} from '../../public/js/components/strat-board-state.js';
import * as StratBoard from '../../public/js/components/strat-board.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

function createMiniDomElement(tag = 'div') {
  const attrs = new Map();
  const listeners = new Map();
  let _innerHTML = '';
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
    getAttribute: (k) => (attrs.has(String(k)) ? attrs.get(String(k)) : null),
    hasAttribute: (k) => attrs.has(String(k)),
    removeAttribute: (k) => attrs.delete(String(k)),
    addEventListener: (ev, fn) => {
      const k = String(ev);
      if (!listeners.has(k)) listeners.set(k, []);
      listeners.get(k).push(fn);
    },
    removeEventListener: (ev, fn) => {
      const k = String(ev);
      const list = listeners.get(k);
      if (!list) return;
      listeners.set(k, list.filter((f) => f !== fn));
    },
    closest: (sel) => {
      const m = String(sel || '').match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      if (m && el.hasAttribute(m[1]) && (!m[2] || el.getAttribute(m[1]) === m[2])) return el;
      return null;
    },
    matches: () => false,
    querySelector: () => null,
    querySelectorAll: () => [],
    triggerClick: (targetEl, evObj = {}) => {
      const list = listeners.get('click') || [];
      let defaultPrevented = false;
      const ev = {
        target: targetEl,
        preventDefault: () => {
          defaultPrevented = true;
        },
        ...evObj,
      };
      for (const fn of list) fn(ev);
      return { defaultPrevented };
    },
    set innerHTML(val) {
      _innerHTML = String(val || '');
    },
    get innerHTML() {
      return _innerHTML;
    },
  };
  return el;
}

export function runStratReplayReturnLinkTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('\n=== MatchMind CS2 v6.0 — Strat Board -> 2D Replay Return Link Test (5.3.3) ===');

  // 1. Barrel parity & pure URL builder
  assert.equal(
    StratBoard.buildStratReplayReturnUrl,
    buildStratReplayReturnUrl,
    'strat-board.js must re-export buildStratReplayReturnUrl'
  );

  const nukeSeeded = buildStratSceneFromReplayMoment(
    {
      match: { match_id: 'match_nuke_ret_1', map: 'de_nuke', tick_rate: 64 },
      players: [{ player_id: 'steam:76561198000000077', display_name: 'EntryCT', side: 'CT' }],
    },
    {
      id: 'cm_ret_42',
      roundNumber: 14,
      tick: 84250,
      elapsedSec: 47.6,
      callout: 'Ramp',
      players: [
        {
          playerId: 'steam:76561198000000077',
          side: 'CT',
          alive: true,
          radarPos: { radar_x: 410, radar_y: 520, level: 'lower' },
          yaw: 90,
        },
      ],
    },
    'steam:76561198000000077',
    { mistakeCode: 'UNTRADED_EARLY_DEATH' }
  );

  const nukeUrl = buildStratReplayReturnUrl(nukeSeeded);
  assert.ok(nukeUrl.startsWith('/matches/match_nuke_ret_1?'), `Unexpected URL: ${nukeUrl}`);
  const nukeParsed = new URL(nukeUrl, 'https://matchmind.local');
  assert.equal(nukeParsed.searchParams.get('tab'), 'radar');
  assert.equal(nukeParsed.searchParams.get('replay'), '1');
  assert.equal(nukeParsed.searchParams.get('round'), '14');
  assert.equal(nukeParsed.searchParams.get('tick'), '84250');
  assert.equal(nukeParsed.searchParams.get('sec'), '47.6');
  assert.equal(nukeParsed.searchParams.get('cm'), 'cm_ret_42');
  assert.equal(nukeParsed.searchParams.get('focus'), 'steam:76561198000000077');

  // Negative & boundary guards
  assert.equal(buildStratReplayReturnUrl(null), '');
  assert.equal(buildStratReplayReturnUrl({}), '');
  assert.equal(buildStratReplayReturnUrl({ matchId: 'm1' }), '', 'roundNumber is required');
  assert.equal(buildStratReplayReturnUrl({ matchId: 'm1', roundNumber: 0 }), '', 'round 0 must be rejected');
  assert.equal(buildStratReplayReturnUrl({ matchId: 'm1', roundNumber: 61 }), '', 'round 61 must be rejected');
  assert.equal(buildStratReplayReturnUrl({ matchId: '../secret', roundNumber: 4 }), '', 'traversal must be rejected');
  assert.equal(
    buildStratReplayReturnUrl({ matchId: 'javascript:alert(1)', roundNumber: 4 }),
    '',
    'colon scheme in invalid matchId or XSS must fail'
  );
  // Note: safe pattern allows ':' for steam:/club: ids; ensure path starts strictly with /matches/ and encodes ':'
  const colonSafeUrl = buildStratReplayReturnUrl({ matchId: 'club:abc', roundNumber: 3, tick: -5 });
  assert.equal(colonSafeUrl, '/matches/club%3Aabc?tab=radar&replay=1&round=3', 'Invalid negative tick stripped');
  pass('buildStratReplayReturnUrl builds exact deep-link & enforces security/range bounds');

  // 2. Round-trip preservation through setPendingStratBoardDraft -> consumePendingStratBoardDraft -> normalizeStratDocument
  StratBoard.setPendingStratBoardDraft(nukeSeeded, { target: 'personal' });
  assert.equal(
    StratBoard.consumePendingStratBoardDraft('club_lobby'),
    null,
    'club_lobby consumer must not receive personal draft'
  );
  const consumed = StratBoard.consumePendingStratBoardDraft('personal');
  assert.ok(consumed, 'personal consumer must receive draft');
  assert.equal(consumed.sourceContext?.matchId, 'match_nuke_ret_1');
  assert.equal(consumed.sourceContext?.roundNumber, 14);
  assert.equal(consumed.sourceContext?.tick, 84250);
  assert.equal(consumed.sourceContext?.criticalMomentId, 'cm_ret_42');
  assert.equal(consumed.sourceContext?.focusPlayerId, 'steam:76561198000000077');
  assert.equal(consumed.sourceContext?.mistakeCode, 'UNTRADED_EARLY_DEATH');
  assert.equal(consumed.sourceContext?.teamSide, 'CT');
  assert.equal(buildStratReplayReturnUrl(consumed), nukeUrl, 'Round-tripped URL must remain identical');
  pass('Pending draft & normalizeStratDocument preserve full sourceContext with target isolation');

  // 3. Render & mountStratBoard click interaction
  const htmlWithSource = StratBoard.renderStratBoardHtml(
    {
      doc: consumed,
      tool: 'select',
      activeColor: '#c8f36b',
      activeToken: 'T1',
      layerVisibility: StratBoard.DEFAULT_LAYER_VISIBILITY,
    },
    'en'
  );
  assert.match(htmlWithSource, /class="sb-replay-back-btn"/);
  assert.match(htmlWithSource, /data-sb-action="back-to-replay"/);
  assert.match(htmlWithSource, /data-nav-link/);
  assert.ok(
    htmlWithSource.includes(`href="${nukeUrl.replace(/&/g, '&amp;')}"`),
    'Anchor href must carry exact replay deep-link URL'
  );
  assert.ok(
    htmlWithSource.includes('2D Replay Scene (Ready to Compare &amp; Refine)'),
    'Non-coach replay scene should display replay banner title'
  );

  const htmlFa = StratBoard.renderStratBoardHtml(
    {
      doc: consumed,
      tool: 'select',
      activeColor: '#c8f36b',
      activeToken: 'T1',
      layerVisibility: StratBoard.DEFAULT_LAYER_VISIBILITY,
    },
    'fa'
  );
  assert.ok(htmlFa.includes('بازگشت به همان لحظه در بازپخش ۲بعدی'), 'FA back link label must render');

  // Coach draft keeps Coach banner title while still rendering Back to Replay when match+round exist
  const coachDoc = StratBoard.normalizeStratDocument({
    ...consumed,
    isCoachDraft: true,
    items: [{ id: 'a1', kind: 'token', label: 'CT1', side: 'CT', x: 300, y: 300, level: 'upper' }],
  });
  const htmlCoach = StratBoard.renderStratBoardHtml(
    {
      doc: coachDoc,
      tool: 'select',
      activeColor: '#c8f36b',
      activeToken: 'T1',
      layerVisibility: StratBoard.DEFAULT_LAYER_VISIBILITY,
    },
    'en'
  );
  assert.ok(htmlCoach.includes('Coach Before / After Correction Preview'));
  assert.ok(htmlCoach.includes('data-sb-action="back-to-replay"'));

  // Blank manual board omits back-to-replay button
  const blankDoc = StratBoard.normalizeStratDocument({ slug: 'mirage', side: 'T', items: [] });
  const htmlBlank = StratBoard.renderStratBoardHtml(
    { doc: blankDoc, tool: 'select', activeColor: '#c8f36b', activeToken: 'T1' },
    'en'
  );
  assert.equal(htmlBlank.includes('data-sb-action="back-to-replay"'), false);

  // Mounted click callback
  const host = createMiniDomElement('div');
  let callbackUrl = '';
  let callbackDocId = '';
  const ctrl = StratBoard.mountStratBoard(host, {
    initialDoc: consumed,
    onBackToReplay: (url, doc) => {
      callbackUrl = url;
      callbackDocId = doc.id;
      return true;
    },
  });
  const btnStub = createMiniDomElement('a');
  btnStub.setAttribute('data-sb-action', 'back-to-replay');
  const clickRes = host.triggerClick(btnStub);
  ctrl.unmount();
  assert.equal(callbackUrl, nukeUrl);
  assert.equal(callbackDocId, consumed.id);
  assert.equal(clickRes.defaultPrevented, true, 'onBackToReplay returning true should prevent default');
  pass('renderStratBoardHtml & mountStratBoard render & dispatch exact Back-to-Replay action');

  // 4. CSS, i18n, matches.js consumer & SW >= v170
  const lineupsCss = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/lineups.css'), 'utf8');
  const lobbyCss = fs.readFileSync(path.join(ROOT_DIR, 'public/css/pages/lobby.css'), 'utf8');
  assert.match(lineupsCss, /\.sb-replay-back-btn\b/);
  assert.match(lobbyCss, /\.lobby-page\s+\.sb-replay-back-btn\b/);

  const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
  assert.ok((i18nSrc.match(/backToReplay\s*:/g) || []).length >= 2);
  assert.ok((i18nSrc.match(/replaySceneTitle\s*:/g) || []).length >= 2);

  const matchesSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches.js'), 'utf8');
  assert.match(matchesSrc, /pendingDeepLinkReplay/);
  assert.match(matchesSrc, /openMatchRoundReplay\(/);

  const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  const swMatch = swSrc.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/);
  assert.ok(swMatch && Number(swMatch[1]) >= 170, `sw.js CACHE_NAME must be >= v170 (found ${swMatch?.[0]})`);
  pass('lineups.css, lobby.css, i18n symmetry, matches.js consumer & sw.js >= v170 verified', `sw=${swMatch[0]}`);

  if (!quiet) {
    console.log(`\nALL ${checks.length} CHECKS PASSED (Action 5.3.3).`);
  }
  return { passed: checks.length, total: checks.length };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  runStratReplayReturnLinkTests();
}
