#!/usr/bin/env node
/**
 * MatchMind CS2 — v8.2 Action 8.2.13: Coach Chat Ask Alignment & Delta Patch Transfer Test
 * (/demo-extractor/tests/v8_2_coach_ask_alignment_test.mjs)
 *
 * Verifies:
 *   1. `[data-mistake-ask]` in `matches.js` sends the exact same adaptive `incidentFrame`
 *      (`mistakeOrMoment: found`, `mistakeCode`, `adaptive: true`, `includeAdaptiveMeta: true`)
 *      after `ensureReplayReadyForMistake`.
 *   2. `coach-scene-context.js` preserves `displayName`, `roleTag`, and player `inventory`
 *      inside `sceneSnapshot` while enforcing `<= 3072 B` compaction.
 *   3. `server/routes/ai.routes.js` preserves `role_tag`, `patch_source`, `ai_patch_status`,
 *      and `strategy_choice` in `solo_pro` response scrubbing.
 *   4. `coach-actions.js` + `strat-board.js` + `strat-board-state.js` transfer server
 *      `Delta Patch` `compiledBoardDoc` (including `display_name`, `role_tag`, `locked`,
 *      `yaw_deg`, `patch_source`, `ai_patch_status`, `strategy_choice`, `distance_m`,
 *      `walkable_path_m`, `travel_sec`) across normalization, card rendering, Strat Board
 *      handoff, and confirmation save without stripping or client overrides.
 *   5. `aiPatchStatus === 'unavailable'` renders status notice safely with `esc()`, and
 *      `public_user` remains strictly isolated from `club_lobby` and club copy leaks.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

export async function runV82CoachAskAlignmentTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  let stateMod = null;

  let passed = 0;
  const pass = (name, detail = '') => {
    passed += 1;
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('\n=== MatchMind CS2 v8.2 — Coach Ask Alignment Test (8.2.13) ===');

  try {
    // ------------------------------------------------------------------------
    // 1. [data-mistake-ask] in matches.js aligns with [data-mistake-strat]
    // ------------------------------------------------------------------------
    const matchesSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/pages/matches.js'), 'utf8');
    const askStart = matchesSrc.indexOf("const mistakeAskBtn = target.closest('[data-mistake-ask]');");
    assert.ok(askStart > 0, '[data-mistake-ask] handler must exist in matches.js');
    const askEnd = matchesSrc.indexOf('const mistakeStratBtn =', askStart);
    assert.ok(askEnd > askStart, 'expected end of mistakeAskBtn handler');
    const askBlock = matchesSrc.slice(askStart, askEnd);

    const gateIdx = askBlock.indexOf('ensureReplayReadyForMistake(');
    const frameIdx = askBlock.indexOf('buildIncidentFrameWindow(hydratedDeep,');
    const openChatIdx = askBlock.indexOf('openChatWithPrompt({');
    const sceneCtxIdx = askBlock.indexOf('coachSceneContext', openChatIdx);

    assert.ok(gateIdx >= 0 && frameIdx > gateIdx, 'buildIncidentFrameWindow must run after ensureReplayReadyForMistake');
    assert.match(askBlock, /replayGate\.ready\s*\?\s*buildIncidentFrameWindow\(/, 'must gate frame building on replayGate.ready');
    assert.match(askBlock, /mistakeOrMoment:\s*found/, 'askBtn must pass mistakeOrMoment: found');
    assert.match(askBlock, /mistakeCode:\s*found\.code\s*\|\|\s*''/, 'askBtn must pass mistakeCode');
    assert.match(askBlock, /adaptive:\s*true/, 'askBtn must enable adaptive window');
    assert.match(askBlock, /includeAdaptiveMeta:\s*true/, 'askBtn must include incident_frame_v2 metadata');
    assert.ok(
      openChatIdx > frameIdx && sceneCtxIdx > openChatIdx && sceneCtxIdx - openChatIdx < 900,
      'openChatWithPrompt must receive coachSceneContext and incidentFrame'
    );
    pass('1. [data-mistake-ask] builds adaptive incidentFrame after replay gate & wires coachSceneContext');

    // ------------------------------------------------------------------------
    // 2. coach-scene-context.js preserves displayName, roleTag & inventory under 3KB
    // ------------------------------------------------------------------------
    const sceneCtxMod = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/core/coach-scene-context.js')).href);
    const cleanCtx = sceneCtxMod.sanitizeCoachSceneContext({
      sourcePage: 'matches',
      mapSlug: 'nuke',
      mapName: 'de_nuke',
      side: 'T',
      roundNumber: 6,
      tick: 12400,
      callout: 'Outside',
      mistakeCode: 'MISSED_TRADE_OPPORTUNITY',
      sceneSnapshot: {
        schemaVersion: '1.0.0',
        mapSlug: 'nuke',
        level: 'upper',
        roundNumber: 6,
        tick: 12400,
        focusPlayer: {
          playerId: 'steam:benny',
          displayName: 'Cpt.Benny14',
          side: 'T',
          roleTag: 'victim',
          x: 472,
          y: 504,
          yaw: 18,
          alive: true,
          hp: 100,
          inventory: { has_smoke: true, has_flash: 2, has_molotov: false, has_he: false },
        },
        players: [
          {
            playerId: 'steam:benny',
            displayName: 'Cpt.Benny14',
            side: 'T',
            roleTag: 'victim',
            x: 472,
            y: 504,
            yaw: 18,
            alive: true,
            hp: 100,
            inventory: { has_smoke: true, has_flash: 2, has_molotov: false, has_he: false },
          },
          {
            playerId: 'steam:trader',
            displayName: 'Kobra',
            side: 'T',
            roleTag: 'trade_candidate',
            x: 448,
            y: 530,
            yaw: 24,
            alive: true,
            hp: 100,
            inventory: { has_smoke: false, has_flash: 1, has_molotov: true, has_he: false },
          },
          {
            playerId: 'steam:shurd',
            displayName: 'shurdaslakt',
            side: 'CT',
            roleTag: 'killer',
            x: 526,
            y: 560,
            yaw: -145,
            alive: true,
            hp: 100,
          },
        ],
        activeUtility: [],
      },
    });
    assert.equal(cleanCtx.sceneSnapshot.focusPlayer.displayName, 'Cpt.Benny14');
    assert.equal(cleanCtx.sceneSnapshot.focusPlayer.roleTag, 'victim');
    assert.equal(cleanCtx.sceneSnapshot.focusPlayer.inventory.has_flash, 2);
    assert.equal(cleanCtx.sceneSnapshot.players[1].roleTag, 'trade_candidate');
    assert.equal(cleanCtx.sceneSnapshot.players[2].displayName, 'shurdaslakt');
    assert.ok(
      Buffer.byteLength(JSON.stringify(cleanCtx.sceneSnapshot), 'utf8') <= 3072,
      'sceneSnapshot must stay within MAX_SCENE_SNAPSHOT_BYTES'
    );
    pass('2. coach-scene-context preserves displayName, roleTag & inventory within 3KB budget');

    // ------------------------------------------------------------------------
    // 3. server/routes/ai.routes.js preserveKeys protects v8.2 enum metadata
    // ------------------------------------------------------------------------
    const aiRoutesSrc = fs.readFileSync(path.join(ROOT_DIR, 'server/routes/ai.routes.js'), 'utf8');
    for (const key of ['role_tag', 'patch_source', 'ai_patch_status', 'strategy_choice']) {
      assert.ok(aiRoutesSrc.includes(`'${key}'`), `ai.routes.js preserveKeys must include ${key}`);
    }
    pass('3. ai.routes.js solo_pro scrubber preserves role_tag, patch_source, ai_patch_status, strategy_choice');

    // ------------------------------------------------------------------------
    // 4. End-to-end Delta Patch compiledBoardDoc flow through coach-actions + strat-board
    // ------------------------------------------------------------------------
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
    const navigated = [];
    globalThis.window = {
      location: { pathname: '/coach', search: '', assign: (u) => navigated.push(String(u)) },
      CS2Router: { navigate: (u) => { navigated.push(String(u)); return Promise.resolve(); } },
      CS2I18n: { getLocale: () => 'en' },
    };

    stateMod = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/core/state.js')).href);
    const stratBoardMod = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/components/strat-board.js')).href);
    const actionsMod = await import(pathToFileURL(path.join(ROOT_DIR, 'public/js/components/coach-actions.js')).href);

    stateMod.resetAll();
    stateMod.setSession({
      token: 'sess_8213',
      role: 'public_user',
      isLobbyMember: false,
      player: { id: 'fb_8213', name: 'Cpt.Benny14' },
    });

    const compiledDeltaDoc = {
      schema_version: '2.0.0',
      id: 'strat_delta_nuke_r6',
      scope: 'personal',
      title: 'Nuke Outside Trade Patch',
      slug: 'nuke',
      map: 'de_nuke',
      level: 'upper',
      side: 'T',
      compare_mode: 'overlay',
      is_coach_draft: true,
      ai_patch_status: 'applied',
      strategy_choice: 'combined_friendly_fix',
      layers: {
        actual: [
          {
            id: 'act_benny',
            kind: 'token',
            label: 'T1',
            actor_id: 'steam:benny',
            display_name: 'Cpt.Benny14',
            side: 'T',
            role_tag: 'victim',
            locked: true,
            patch_source: 'frozen_before',
            yaw_deg: 18,
            x: 472,
            y: 504,
            level: 'upper',
          },
          {
            id: 'act_ct1',
            kind: 'token',
            label: 'CT1',
            actor_id: 'steam:shurd',
            display_name: 'shurdaslakt',
            side: 'CT',
            role_tag: 'killer',
            locked: true,
            patch_source: 'frozen_before',
            yaw_deg: -145,
            x: 526,
            y: 560,
            level: 'upper',
          },
        ],
        suggested: [
          {
            id: 'sug_benny',
            kind: 'token',
            label: 'T1',
            actor_id: 'steam:benny',
            display_name: 'Cpt.Benny14',
            side: 'T',
            role_tag: 'victim',
            locked: false,
            patch_source: 'ai_delta',
            yaw_deg: 42,
            x: 460,
            y: 498,
            level: 'upper',
          },
          {
            id: 'sug_move_trader',
            kind: 'arrow',
            actor_id: 'steam:trader',
            display_name: 'Kobra',
            side: 'T',
            step_order: 1,
            patch_source: 'ai_delta',
            locked: false,
            distance_m: 8.4,
            walkable_path_m: 10.2,
            travel_sec: 1.9,
            points: [{ x: 448, y: 530 }, { x: 472, y: 512 }],
            level: 'upper',
            reason: 'Step out for immediate trade angle on Red Box',
          },
        ],
        utility: [],
        sightlines: [],
        timing: [],
      },
      layer_visibility: { actual: true, suggested: true, utility: true, sightlines: true, timing: true },
      coaching_summary: {
        problem_summary: 'Isolated peek without trade angle.',
        correction_summary: 'Tuck half-step and swing together with Kobra.',
        expected_outcome: 'Immediate trade convert.',
        grounding_mode: 'demo_snapshot',
        inventory_check: 'verified',
        confidence: 'high',
        steps: [
          {
            step_order: 1,
            kind: 'move_player',
            actor_id: 'steam:trader',
            display_name: 'Kobra',
            side: 'T',
            distance_m: 8.4,
            walkable_path_m: 10.2,
            travel_sec: 1.9,
            callout_anchor: 'Outside',
            reason: 'Swing Red Box in sync with Benny',
          },
        ],
      },
    };

    const normDelta = actionsMod.normalizeCoachProposalAction(
      {
        id: 'prop_8213_delta',
        actionType: 'open_strat_board_draft',
        args: {
          mapSlug: 'nuke',
          side: 'T',
          title: 'Nuke Outside Trade Patch',
          elements: [{ type: 'player', side: 'T', x: 111, y: 111, label: 'SHOULD_NOT_WIN' }],
        },
        compiledBoardDoc: compiledDeltaDoc,
      },
      0,
      { publicUser: true, lobbyMember: false }
    );

    assert.equal(normDelta.aiPatchStatus, 'applied');
    assert.equal(normDelta.strategyChoice, 'combined_friendly_fix');
    assert.equal(normDelta.args.beforeElements[0].display_name, 'Cpt.Benny14');
    assert.equal(normDelta.args.beforeElements[0].role_tag, 'victim');
    assert.equal(normDelta.args.beforeElements[0].locked, true);
    assert.equal(normDelta.args.beforeElements[0].patch_source, 'frozen_before');
    assert.equal(normDelta.args.beforeElements[0].yaw_deg, 18);
    assert.equal(normDelta.args.elements[1].walkable_path_m, 10.2);
    assert.equal(normDelta.args.elements[1].travel_sec, 1.9);
    assert.equal(normDelta.stratSteps[0].display_name, 'Kobra');
    assert.equal(normDelta.stratSteps[0].side, 'T');
    assert.equal(normDelta.stratSteps[0].walkable_path_m, 10.2);

    const cardHtml = actionsMod.renderCoachProposalCardsHtml([normDelta], {
      locale: 'en',
      publicUser: true,
      lobbyMember: false,
    });
    assert.ok(cardHtml.includes('Kobra'), 'rendered steps must show real display_name');
    assert.ok(cardHtml.includes('10.2m'), 'rendered steps must show walkable distance telemetry');
    assert.ok(!cardHtml.includes('data-coach-strat-unavailable'), 'applied card must not show unavailable banner');

    // Unavailable fallback notice test (escaped safely)
    const unavailNorm = actionsMod.normalizeCoachProposalAction(
      {
        id: 'prop_8213_unavail',
        actionType: 'open_strat_board_draft',
        aiPatchStatus: 'unavailable',
        unavailableReason: 'AI_TIMEOUT',
        unavailableMessage: '<script>x</script>Frozen scene ready only',
        args: { mapSlug: 'nuke', side: 'T', title: 'Nuke Frozen Before' },
        compiledBoardDoc: {
          ...compiledDeltaDoc,
          id: 'strat_delta_unavail',
          ai_patch_status: 'unavailable',
          layers: {
            ...compiledDeltaDoc.layers,
            suggested: compiledDeltaDoc.layers.actual,
          },
        },
      },
      0,
      { publicUser: true, lobbyMember: false }
    );
    const unavailHtml = actionsMod.renderCoachProposalCardsHtml([unavailNorm], {
      locale: 'en',
      publicUser: true,
      lobbyMember: false,
    });
    assert.ok(unavailHtml.includes('data-coach-strat-unavailable="1"'), 'unavailable card must show unavailable notice');
    assert.equal(unavailHtml.includes('<script>'), false, 'unavailable message must pass through esc()');

    // RAM handoff preserves all v8.2 fields through strat-board normalization
    navigated.length = 0;
    const opened = actionsMod.openCoachStratDiagramOnBoard(normDelta, {
      publicUser: true,
      lobbyMember: false,
      locale: 'en',
    });
    assert.equal(opened, true);
    assert.equal(navigated[0], '/lineups?tab=board&map=nuke');
    const handoffDoc = stratBoardMod.consumePendingStratBoardDraft('personal');
    assert.equal(handoffDoc.ai_patch_status, 'applied');
    assert.equal(handoffDoc.strategy_choice, 'combined_friendly_fix');
    assert.equal(handoffDoc.beforeItems[0].role_tag, 'victim');
    assert.equal(handoffDoc.beforeItems[0].locked, true);
    assert.equal(handoffDoc.beforeItems[0].patch_source, 'frozen_before');
    assert.equal(handoffDoc.beforeItems[0].yaw_deg, 18);
    assert.equal(handoffDoc.items[1].patch_source, 'ai_delta');
    assert.equal(handoffDoc.items[1].distance_m, 8.4);
    assert.equal(handoffDoc.items[1].walkable_path_m, 10.2);
    assert.equal(handoffDoc.items[1].travel_sec, 1.9);
    pass('4. Delta Patch compiledBoardDoc transfers display_name/role_tag/locked/yaw_deg/patch_source/physics/status intact');

    // ------------------------------------------------------------------------
    // 5. executeCoachProposalConfirmation saves compiledBoardDoc cleanly + club ACL
    // ------------------------------------------------------------------------
    const actionsSrc = fs.readFileSync(path.join(ROOT_DIR, 'public/js/components/coach-actions.js'), 'utf8');
    const confirmStart = actionsSrc.indexOf('export async function executeCoachProposalConfirmation(');
    const confirmBlock = actionsSrc.slice(confirmStart, actionsSrc.indexOf("if (norm.toolName === 'propose_goal')", confirmStart));
    assert.ok(confirmBlock.includes('norm.compiledBoardDoc'), 'executeCoachProposalConfirmation must use norm.compiledBoardDoc when present');
    assert.ok(confirmBlock.includes('ai_patch_status: effAiPatchStatus'), 'executeCoachProposalConfirmation must forward ai_patch_status');

    const clubLeakBlocked = actionsMod.normalizeCoachProposalAction(
      {
        id: 'prop_leak_8213',
        actionType: 'open_strat_board_draft',
        unavailableMessage: 'تیم بهاره در نیوک',
        args: { mapSlug: 'nuke', side: 'T', title: 'Clean' },
        compiledBoardDoc: compiledDeltaDoc,
      },
      0,
      { publicUser: true, lobbyMember: false }
    );
    assert.equal(clubLeakBlocked, null, 'public_user must block club copy leaks inside unavailableMessage');
    pass('5. Confirmation save path preserves compiledBoardDoc and public_user stays isolated from club leaks');

    if (!quiet) console.log(`\nPASSED: ${passed}/${passed} v8.2 Coach Ask Alignment checks`);
    return { passed, total: passed };
  } finally {
    try { stateMod?.resetAll?.(); } catch {}
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  runV82CoachAskAlignmentTests().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
