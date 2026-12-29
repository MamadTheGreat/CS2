#!/usr/bin/env node
/**
 * Contract & Pre-Execution Validation Test — MatchMind CS2 v6.0 Action 4.4.1
 * Verifies:
 *   1. Standardized CoachActionCard contract (v6.0.0) & bidirectional canonical aliases:
 *      jump_to_replay, open_strat_board_draft, create_practice_todo, set_next_goal
 *   2. 100% parity with server ai-tools/registry.js (all 13 todo categories, 'med' priority, metric-specific goal bounds)
 *   3. Client-side pre-execution validation prevents wrong-route / "Match not found" / missing-demo jumps
 *   4. Strict public_user (solo_pro) isolation from 5v5 Club routes/matches & XSS neutralization
 *   5. chat-widget.js, coach.js, i18n.js & SW v160 integration
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

export async function runCoachActionCardContractTests({ quiet = false } = {}) {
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
  let stateMod = null;

  try {
    const actionsMod = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/components/coach-actions.js')).href);
    const registryMod = await import(pathToFileURL(path.join(ROOT_DIR, 'server/services/ai-tools/registry.js')).href);
    stateMod = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/core/state.js')).href);

    const navigated = [];
    const noopClass = { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false };
    globalThis.document = {
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      removeEventListener: () => {},
      body: { classList: noopClass, style: {} },
      documentElement: { classList: noopClass, setAttribute: () => {} },
    };
    globalThis.window = {
      location: { pathname: '/coach', search: '', assign: (u) => navigated.push(`assign:${u}`) },
      history: { replaceState: () => {} },
      CS2Router: { navigate: (u) => { navigated.push(String(u)); return Promise.resolve(); } },
    };

    stateMod.resetAll();
    stateMod.setSession({
      token: 'sess_441',
      role: 'public_user',
      isLobbyMember: false,
      player: { id: 'fb_441', name: 'SoloTester' },
    });

    const matchWithDemo = {
      id: 'pm_441_mirage',
      mapName: 'de_mirage',
      result: 'W',
      team1Score: 13,
      team2Score: 10,
      demoArchive: { overviewFileId: 'ov_441', deepFileId: 'dp_441' },
      stats: { kills: 21, deaths: 15, assists: 4, adr: 88.2, hs: 51 },
    };
    const matchNoDemo = {
      id: 'pm_441_manual',
      mapName: 'de_dust2',
      result: 'L',
      team1Score: 8,
      team2Score: 13,
      stats: { kills: 14, deaths: 17, assists: 3, adr: 70.1, hs: 42 },
    };
    const clubSecretMatch = {
      id: 'club_55',
      clubMatchId: '55',
      isClubMatch: true,
      mapName: 'de_inferno',
      demoArchive: { isClubArchive: true, clubMatchId: '55' },
    };

    stateMod.setMatches([matchWithDemo, matchNoDemo]);

    // 1) Canonical schema & bidirectional aliases
    const replayFromCanonical = actionsMod.normalizeClientCoachAction(
      {
        id: 'act_canon_replay',
        actionType: 'jump_to_replay',
        args: { matchId: 'pm_441_mirage', roundNumber: 12, tick: 7420, criticalMomentId: 'cm_12_death' },
      },
      0,
      { publicUser: true }
    );
    const stratFromCanonical = actionsMod.normalizeCoachProposalAction(
      {
        id: 'act_canon_strat',
        actionType: 'open_strat_board_draft',
        args: {
          mapSlug: 'mirage',
          side: 'T',
          title: 'Mid Split',
          elements: [{ type: 'smoke', x: 480, y: 510, label: 'Window' }],
          beforeElements: [{ type: 'player', x: 520, y: 610, label: 'Actual' }],
          sourceContext: { matchId: 'pm_441_mirage', roundNumber: 12, tick: 7420, callout: 'Middle' },
        },
      },
      0,
      { publicUser: true }
    );
    const goalFromCanonical = actionsMod.normalizeCoachProposalAction(
      {
        id: 'act_canon_goal',
        actionType: 'set_next_goal',
        args: { title: 'Hit 55% HS', metricKey: 'hs_pct', targetValue: 55, timeframeMatches: 5 },
      },
      0,
      { publicUser: true }
    );
    const todoFromCanonical = actionsMod.normalizeCoachProposalAction(
      {
        id: 'act_canon_todo',
        actionType: 'create_practice_todo',
        args: {
          items: [{ title: '10m Retake Drill', category: 'retake', priority: 'med', mapSlug: 'mirage' }],
        },
      },
      0,
      { publicUser: true }
    );

    assert(
      actionsMod.COACH_ACTION_CARD_CONTRACT_VERSION === '6.0.0' &&
        replayFromCanonical?.toolName === 'open_radar_replay' &&
        replayFromCanonical?.actionType === 'jump_to_replay' &&
        replayFromCanonical?.args?.tick === 7420 &&
        replayFromCanonical?.args?.criticalMomentId === 'cm_12_death' &&
        stratFromCanonical?.toolName === 'draw_strat_diagram' &&
        stratFromCanonical?.actionType === 'open_strat_board_draft' &&
        stratFromCanonical?.args?.beforeElements?.length === 1 &&
        stratFromCanonical?.args?.sourceContext?.roundNumber === 12 &&
        goalFromCanonical?.toolName === 'propose_goal' &&
        goalFromCanonical?.actionType === 'set_next_goal' &&
        todoFromCanonical?.toolName === 'propose_practice_todos' &&
        todoFromCanonical?.actionType === 'create_practice_todo',
      'Canonical CoachActionCard v6.0 aliases normalize cleanly across all 4 core actions'
    );

    // 2) Full server todo categories (13) & priority ('med') parity
    const srvCats = registryMod.COACH_ALLOWED_TODO_CATEGORIES || [];
    const srvPrios = registryMod.COACH_ALLOWED_TODO_PRIORITIES || [];
    const catChunks = [];
    for (let i = 0; i < srvCats.length; i += 5) {
      const items = srvCats.slice(i, i + 5).map((cat, j) => ({
        title: `Practice ${cat} focus ${j + 1}`,
        category: cat,
        priority: srvPrios[(i + j) % srvPrios.length],
      }));
      const norm = actionsMod.normalizeCoachProposalAction(
        { id: `cat_batch_${i}`, toolName: 'propose_practice_todos', args: { items } },
        0,
        { publicUser: true }
      );
      catChunks.push(norm?.args?.items?.length === items.length);
    }
    assert(
      srvCats.length === 13 && srvPrios.includes('med') && catChunks.every(Boolean),
      'All 13 server todo categories and med priority pass client normalization without silent drops',
      `cats=${srvCats.length}, prios=${srvPrios.join(',')}`
    );

    // 3) Metric-specific bounds enforcement for set_next_goal / propose_goal
    const badHsGoal = actionsMod.validateCoachActionCard(
      { actionType: 'set_next_goal', args: { title: 'Impossible HS%', metricKey: 'hs_pct', targetValue: 140, timeframeMatches: 5 } },
      { publicUser: true }
    );
    const badRatingGoal = actionsMod.validateCoachActionCard(
      { actionType: 'set_next_goal', args: { title: 'Bad Rating', metricKey: 'match_rating', targetValue: 7.5, timeframeMatches: 5 } },
      { publicUser: true }
    );
    const badTtdGoal = actionsMod.validateCoachActionCard(
      { actionType: 'set_next_goal', args: { title: 'Zero ms TTD', metricKey: 'time_to_damage_ms', targetValue: 0, timeframeMatches: 5 } },
      { publicUser: true }
    );
    const goodTtdGoal = actionsMod.validateCoachActionCard(
      { actionType: 'set_next_goal', args: { title: 'Faster TTD', metricKey: 'time_to_damage_ms', targetValue: 320, timeframeMatches: 5 } },
      { publicUser: true }
    );
    assert(
      !badHsGoal.ok && badHsGoal.code === 'INVALID_GOAL_PROPOSAL' &&
        !badRatingGoal.ok &&
        !badTtdGoal.ok &&
        goodTtdGoal.ok && goodTtdGoal.actionType === 'set_next_goal',
      'set_next_goal enforces metric-specific server bounds (hs_pct 0..100, rating 0..5, ttd 1..5000)'
    );

    // 4) Pre-execution validation prevents missing match, no-demo replay, and wrong routes
    const validReplayCheck = actionsMod.validateCoachActionCard(replayFromCanonical, {
      matches: [matchWithDemo, matchNoDemo],
      publicUser: true,
      locale: 'fa',
    });
    const missingMatchCheck = actionsMod.validateCoachActionCard(
      { actionType: 'jump_to_replay', args: { matchId: 'pm_does_not_exist', roundNumber: 4, startSec: 12 } },
      { matches: [matchWithDemo, matchNoDemo], publicUser: true, locale: 'fa' }
    );
    const noDemoReplayCheck = actionsMod.validateCoachActionCard(
      { actionType: 'jump_to_replay', args: { matchId: 'pm_441_manual', roundNumber: 4, startSec: 12 } },
      { matches: [matchWithDemo, matchNoDemo], publicUser: true, locale: 'fa' }
    );

    navigated.length = 0;
    stateMod.setChatState({ open: true });
    const navMissingResult = actionsMod.executeCoachNavAction(
      { actionType: 'jump_to_replay', args: { matchId: 'pm_does_not_exist', roundNumber: 4, startSec: 12 } },
      { matches: [matchWithDemo, matchNoDemo], publicUser: true, closeChatPanel: true }
    );
    const navNoDemoResult = actionsMod.executeCoachNavAction(
      { actionType: 'jump_to_replay', args: { matchId: 'pm_441_manual', roundNumber: 4, startSec: 12 } },
      { matches: [matchWithDemo, matchNoDemo], publicUser: true, closeChatPanel: true }
    );
    const chatStillOpenAfterBlocked = stateMod.getState().chat.open === true && navigated.length === 0;
    const navValidResult = actionsMod.executeCoachNavAction(replayFromCanonical, {
      matches: [matchWithDemo, matchNoDemo],
      publicUser: true,
      closeChatPanel: true,
    });

    const missingCardHtml = actionsMod.renderCoachNavActionCardsHtml(
      [{ id: 'act_miss', actionType: 'jump_to_replay', args: { matchId: 'pm_does_not_exist', roundNumber: 3, startSec: 10 } }],
      { matches: [matchWithDemo, matchNoDemo], publicUser: true, locale: 'fa' }
    );
    const comparePartialHtml = actionsMod.renderCoachNavActionCardsHtml(
      [{ id: 'act_cmp_part', toolName: 'compare_two_matches', args: { matchIdA: 'pm_441_mirage', matchIdB: 'pm_missing_b' } }],
      { matches: [matchWithDemo], publicUser: true, locale: 'fa' }
    );
    const cmpMissingBlocked = actionsMod.openCompareMatchById('pm_missing_b', {
      matches: [matchWithDemo],
      publicUser: true,
      closeChatPanel: true,
    });

    assert(
      validReplayCheck.ok &&
        validReplayCheck.targetUrl.includes('/matches/pm_441_mirage?') &&
        validReplayCheck.targetUrl.includes('tick=7420') &&
        validReplayCheck.targetUrl.includes('cm=cm_12_death') &&
        !missingMatchCheck.ok && missingMatchCheck.code === 'MATCH_NOT_FOUND' &&
        !noDemoReplayCheck.ok && noDemoReplayCheck.code === 'NO_DEMO_REPLAY' &&
        navMissingResult === false &&
        navNoDemoResult === false &&
        chatStillOpenAfterBlocked &&
        navValidResult === true &&
        navigated.length === 1 &&
        navigated[0].startsWith('/matches/pm_441_mirage?') &&
        missingCardHtml.includes('data-coach-action-valid="0"') &&
        missingCardHtml.includes('coach-action-card__notice') &&
        missingCardHtml.includes('disabled aria-disabled="true"') &&
        comparePartialHtml.includes('data-coach-compare-open="pm_441_mirage"') &&
        cmpMissingBlocked === false,
      'Client validation blocks missing matches, summary-only replays, and dead compare buttons before navigation'
    );

    // 5) public_user (solo_pro) isolation & SPA route whitelist
    const pubClubReplay = actionsMod.validateCoachActionCard(
      { actionType: 'jump_to_replay', args: { matchId: 'club_55', roundNumber: 5, startSec: 20 } },
      { matches: [matchWithDemo, clubSecretMatch], publicUser: true, lobbyMember: false, locale: 'en' }
    );
    const pubClubStrat = actionsMod.validateCoachActionCard(
      {
        actionType: 'open_strat_board_draft',
        scope: 'group',
        storageTarget: 'club_lobby',
        args: { mapSlug: 'mirage', side: 'T', title: 'A Hit', elements: [{ type: 'smoke', x: 300, y: 400 }] },
      },
      { publicUser: true, lobbyMember: false, locale: 'en' }
    );
    navigated.length = 0;
    const pubClubBoardClick = actionsMod.openCoachStratDiagramOnBoard(
      {
        actionType: 'open_strat_board_draft',
        scope: 'group',
        storageTarget: 'club_lobby',
        args: { mapSlug: 'mirage', side: 'T', title: 'A Hit', elements: [{ type: 'smoke', x: 300, y: 400 }] },
      },
      { publicUser: true, lobbyMember: false }
    );
    const routeChecksOk =
      actionsMod.isValidCoachSpaRoute('/matches/pm_441_mirage?tab=radar&replay=1', { publicUser: true, lobbyMember: false }) &&
      actionsMod.isValidCoachSpaRoute('/lineups?tab=board&map=mirage', { publicUser: true, lobbyMember: false }) &&
      !actionsMod.isValidCoachSpaRoute('/lobby/strats', { publicUser: true, lobbyMember: false }) &&
      actionsMod.isValidCoachSpaRoute('/lobby/strats', { publicUser: false, lobbyMember: true }) &&
      !actionsMod.isValidCoachSpaRoute('/matches/pm_441_mirage?tab=unknown', { publicUser: true }) &&
      !actionsMod.isValidCoachSpaRoute('//evil.example/matches/1', { publicUser: true }) &&
      !actionsMod.isValidCoachSpaRoute('/matches/../admin', { publicUser: true });

    assert(
      !pubClubReplay.ok && pubClubReplay.status === 'forbidden_club' &&
        !pubClubStrat.ok &&
        pubClubBoardClick === false &&
        navigated.length === 0 &&
        routeChecksOk,
      'public_user is strictly isolated from club matches and /lobby/strats; route validator blocks invalid targets'
    );

    // 6) Integration wiring in chat-widget.js & coach.js
    const chatSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/components/chat-widget.js'), 'utf8');
    const coachSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/coach.js'), 'utf8');
    const actionsSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/components/coach-actions.js'), 'utf8');
    assert(
      chatSrc.includes('matches: Array.isArray(snap?.matches) ? snap.matches : []') &&
        chatSrc.includes('clubMatches:') &&
        coachSrc.includes('matches: localState.matches') &&
        coachSrc.includes('clubMatches:') &&
        !actionsSrc.includes('لابی') &&
        !/(localStorage|sessionStorage)\.(getItem|setItem)\s*\(/.test(actionsSrc) &&
        !/window\.(alert|confirm|open)\s*\(/.test(actionsSrc),
      'chat-widget.js and coach.js pass workspace context into CoachActionCard executors cleanly'
    );

    // 7) i18n symmetry + SW >= v160
    const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/i18n/i18n.js'), 'utf8');
    const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
    const swVer = Number(swSrc.match(/CACHE_NAME\s*=\s*['"]cs2-lobby-pwa-v(\d+)['"]/)?.[1] || 0);
    const newKeys = [
      ...srvCats.map((c) => `propTodoCat_${c}`),
      'propTodoPrio_med',
      'actionNoDemoReplay',
      'actionForbiddenClub',
      'actionInvalidTarget',
      'actionCompareMissingMatch',
      'propInvalidGoalBounds',
    ];
    const missingI18n = newKeys.filter((leaf) => {
      const cnt = (i18nSrc.match(new RegExp(`\\b${leaf}\\s*:`, 'g')) || []).length;
      return cnt < 2;
    });
    assert(
      missingI18n.length === 0 && swVer >= 160,
      'Symmetric fa/en i18n keys and SW v160 verified',
      `missing=${missingI18n.length}, sw=v${swVer}`
    );
  } finally {
    try { stateMod?.resetAll?.(); } catch {}
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }

  return { passed, failed };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const { passed, failed } = await runCoachActionCardContractTests({ quiet: false });
  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}
