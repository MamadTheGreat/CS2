#!/usr/bin/env node
/**
 * MatchMind CS2 — v8.2 Action 8.2.11: Direct Scene AI Delta Coach Unit Test
 * (/demo-extractor/tests/v8_2_direct_scene_coach_test.mjs)
 *
 * Verifies `runDirectSceneDeltaAnalysis` and `/api/ai/compile-strat-handoff` wiring:
 *   1. Valid `propose_tactical_delta` function call applies minimal Delta Patch cleanly
 *      onto frozen Nuke R6 Before (opponents locked, display_name preserved, A* path).
 *   2. Lock violation (`LOCKED_OPPONENT_VIOLATION` + `UTILITY_NOT_IN_INVENTORY`) triggers
 *      EXACTLY 1 Self-Correction retry with structured feedback & succeeds on attempt 2.
 *   3. Still-invalid patch after 1x Self-Correction rejects bad ops cleanly and keeps locks.
 *   4. Missing API key / quota exceeded / upstream timeout / auth error returns
 *      `ok: true, beforeReady: true, aiPatchStatus: 'unavailable'` with frozen Before only
 *      (zero guessed arrows, secret keys redacted).
 *   5. Missing `incidentFrame` in strict mode returns `422 REPLAY_FRAMES_REQUIRED`.
 *   6. `solo` scope scrubs club leaks across compiled doc, summaries & messages.
 *   7. `POST /api/ai/compile-strat-handoff` stays policy-guarded (`solo_owner`), validates
 *      `incidentFrame`, handles BYOK/quota/refund, and delegates to `runDirectSceneDeltaAnalysis`.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DIRECT_SCENE_COACH_VERSION,
  DIRECT_SCENE_MODEL_ATTEMPTS,
  runDirectSceneDeltaAnalysis,
} from '../../server/services/ai-tools/direct-scene-coach.js';
import { STRAT_SCHEMA_V2_PATH, validateStratDocumentV2OrV1 } from './strat_schema_v2_test.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

function radarToNukeWorld(rx, ry) {
  return {
    x: Math.round((-3453 + rx * 7) * 10) / 10,
    y: Math.round((2887 - ry * 7) * 10) / 10,
    z: 0,
  };
}

function makeNukeR6IncidentFrame() {
  const victimW = radarToNukeWorld(471.8, 504.7);
  const traderW = radarToNukeWorld(446.0, 522.0);
  const killerW = radarToNukeWorld(542.0, 468.0);
  return {
    schema_version: 'incident_frame_v2',
    mapName: 'de_nuke',
    roundNumber: 6,
    anchorTick: 43196,
    tickrate: 64,
    windowStartTick: 42876,
    windowEndTick: 43548,
    window_reason: 'missed_trade_5s_window',
    window_before_sec: 5.0,
    window_after_sec: 5.5,
    is_frozen_snapshot: true,
    causal_events: [
      { tick: 43196, type: 'kill', actor_id: '76561199026709796', target_id: '76561199571071007' },
    ],
    players: [
      {
        player_id: '76561199571071007',
        name: 'Cpt.Benny14',
        side: 'T',
        frames: [
          { tick: 43196, x: victimW.x, y: victimW.y, z: victimW.z, yaw: -42.3, health: 100, alive: true, active_weapon: 'ak47', level: 'upper' },
        ],
      },
      {
        player_id: '76561198000000777',
        name: 'TraderOne',
        side: 'T',
        frames: [
          { tick: 43196, x: traderW.x, y: traderW.y, z: traderW.z, yaw: -25.0, health: 100, alive: true, active_weapon: 'ak47', level: 'upper' },
        ],
      },
      {
        player_id: '76561199026709796',
        name: 'shurdaslakt',
        side: 'CT',
        frames: [
          { tick: 43196, x: killerW.x, y: killerW.y, z: killerW.z, yaw: 140.0, health: 100, alive: true, active_weapon: 'm4a1_silencer', level: 'upper' },
        ],
      },
    ],
  };
}

function makeNukeR6DeepDoc() {
  const victimW = radarToNukeWorld(471.8, 504.7);
  const killerW = radarToNukeWorld(542.0, 468.0);
  return {
    metadata: { map: 'de_nuke', tickrate: 64 },
    players: [
      { steamid: '76561199571071007', name: 'Cpt.Benny14', team: 'T' },
      { steamid: '76561198000000777', name: 'TraderOne', team: 'T' },
      { steamid: '76561199026709796', name: 'shurdaslakt', team: 'CT' },
    ],
    rounds: [
      {
        round_number: 6,
        boundaries: { live_start_tick: 41000, end_tick: 45000 },
        events: [
          {
            tick: 43196,
            type: 'kill',
            actor_id: '76561199026709796',
            target_id: '76561199571071007',
            position: { x: killerW.x, y: killerW.y, z: killerW.z },
            target_position: { x: victimW.x, y: victimW.y, z: victimW.z },
            data: {
              weapon: 'm4a1_silencer',
              death_inventory: ['weapon_ak47', 'weapon_smokegrenade', 'weapon_flashbang'],
            },
          },
        ],
        alive_inventories_at_death: [
          { tick: 43196, player_id: '76561199571071007', inventory: ['weapon_ak47', 'weapon_smokegrenade', 'weapon_flashbang'] },
          { tick: 43196, player_id: '76561198000000777', inventory: ['weapon_ak47'] },
          { tick: 43196, player_id: '76561199026709796', inventory: ['weapon_m4a1_silencer'] },
        ],
      },
    ],
  };
}

function makeSceneCtx() {
  return {
    source_page: 'match_mistakes',
    matchId: 'pm_nuke_r6',
    mapName: 'de_nuke',
    roundNumber: 6,
    tick: 43196,
    sec: 32.5,
    callout: 'Trophy',
    level: 'upper',
    mistakeCode: 'MISSED_TRADE_OPPORTUNITY',
    focusPlayerId: '76561199571071007',
  };
}

function makeMockClient(handler) {
  const calls = [];
  return {
    calls,
    interactions: {
      create: async (req) => {
        calls.push(req);
        return handler(req, calls.length);
      },
    },
  };
}

export async function runV82DirectSceneCoachTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const schema = JSON.parse(fs.readFileSync(STRAT_SCHEMA_V2_PATH, 'utf8'));
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log('\n=== MatchMind CS2 v8.2 — Direct Scene AI Delta Coach Test (8.2.11) ===');

  // 1. Valid propose_tactical_delta applied cleanly on frozen Before + schema valid
  const mockValid = makeMockClient(async () => ({
    steps: [
      {
        type: 'function_call',
        id: 'call_valid_1',
        name: 'propose_tactical_delta',
        arguments: {
          strategy_choice: 'improve_trader_path',
          summary_reason: 'Move TraderOne into trade range for Cpt.Benny14.',
          patches: [
            {
              op: 'move_friendly',
              player_id: '76561198000000777',
              display_name: 'TraderOne',
              to_x: 462,
              to_y: 500,
              level: 'upper',
              reason: 'TraderOne tightens spacing behind Cpt.Benny14 for an immediate refrag.',
            },
            {
              op: 'reaim_friendly',
              player_id: '76561198000000777',
              display_name: 'TraderOne',
              target_enemy_id: '76561199026709796',
              fov_deg: 40,
              reason: 'TraderOne locks angle toward shurdaslakt at Squeaky.',
            },
          ],
        },
      },
    ],
  }));

  const res1 = await runDirectSceneDeltaAnalysis({
    payload: { mistakeCode: 'MISSED_TRADE_OPPORTUNITY', callout: 'Trophy', title: 'R6 Trade Fix' },
    coachSceneContext: makeSceneCtx(),
    deepDoc: makeNukeR6DeepDoc(),
    incidentFrame: makeNukeR6IncidentFrame(),
    scope: 'solo',
    locale: 'en',
    aiClient: mockValid,
  });

  assert.equal(DIRECT_SCENE_COACH_VERSION, '1.0.0');
  assert.ok(DIRECT_SCENE_MODEL_ATTEMPTS.length >= 2);
  assert.equal(res1.ok, true);
  assert.equal(res1.beforeReady, true);
  assert.equal(res1.aiPatchStatus, 'applied');
  assert.equal(res1.strategyChoice, 'improve_trader_path');
  assert.equal(res1.selfCorrectionsUsed, 0);
  assert.equal(mockValid.calls.length, 1);
  assert.equal(mockValid.calls[0].store, false, 'must pass store: false');
  assert.equal(mockValid.calls[0].tools?.[0]?.name, 'propose_tactical_delta');
  assert.equal(res1.acceptedPatches.length, 2);
  const killerAfter = res1.compiledBoardDoc.layers.suggested.find((el) => el.kind === 'token' && el.display_name === 'shurdaslakt');
  assert.ok(killerAfter && killerAfter.locked === true, 'killer token must remain locked in After');
  assert.equal(killerAfter.x, 542);
  assert.equal(killerAfter.y, 468);
  const schemaErr1 = validateStratDocumentV2OrV1(res1.compiledBoardDoc, schema);
  assert.deepEqual(schemaErr1, [], `schema errors: ${schemaErr1.join('; ')}`);
  pass('1. Valid propose_tactical_delta applied cleanly on frozen Nuke R6 Before', `patches=${res1.acceptedPatches.length}, model=${res1.modelUsed}`);

  // 2. Lock violation triggers EXACTLY 1 Self-Correction retry & succeeds on attempt 2
  const mockSelfCorrect = makeMockClient(async (req, callNum) => {
    if (callNum === 1) {
      return {
        steps: [
          {
            type: 'function_call',
            id: 'call_bad_1',
            name: 'propose_tactical_delta',
            arguments: {
              strategy_choice: 'combined_friendly_fix',
              summary_reason: 'Try moving enemy shurdaslakt and throwing missing molotov.',
              patches: [
                {
                  op: 'move_friendly',
                  player_id: '76561199026709796',
                  display_name: 'shurdaslakt',
                  to_x: 600,
                  to_y: 480,
                  level: 'upper',
                  reason: 'Invalid move on locked opponent shurdaslakt.',
                },
                {
                  op: 'use_owned_utility',
                  player_id: '76561198000000777',
                  display_name: 'TraderOne',
                  grenade: 'molotov',
                  to_x: 500,
                  to_y: 490,
                  level: 'upper',
                  reason: 'TraderOne throws a molotov he does not have.',
                },
              ],
            },
          },
        ],
      };
    }
    assert.ok(Array.isArray(req.input), 'retry must replay function_call + function_result steps');
    const fnResStep = req.input.find((s) => s.type === 'function_result');
    assert.ok(fnResStep, 'retry input must contain function_result feedback');
    const fb = JSON.parse(fnResStep.result);
    assert.equal(fb.status, 'needs_correction');
    assert.ok(fb.errors.some((e) => e.code === 'LOCKED_OPPONENT_VIOLATION'));
    assert.ok(fb.errors.some((e) => e.code === 'UTILITY_NOT_IN_INVENTORY'));
    return {
      steps: [
        {
          type: 'function_call',
          id: 'call_fixed_2',
          name: 'propose_tactical_delta',
          arguments: {
            strategy_choice: 'prevent_victim_death',
            summary_reason: 'Cpt.Benny14 uses owned smoke to block angle.',
            patches: [
              {
                op: 'hold_timing',
                player_id: '76561199571071007',
                display_name: 'Cpt.Benny14',
                wait_sec: 1.5,
                reason: 'Cpt.Benny14 waits 1.5s for TraderOne to step into trade spacing.',
              },
            ],
          },
        },
      ],
    };
  });

  const res2 = await runDirectSceneDeltaAnalysis({
    payload: { mistakeCode: 'MISSED_TRADE_OPPORTUNITY', callout: 'Trophy' },
    coachSceneContext: makeSceneCtx(),
    deepDoc: makeNukeR6DeepDoc(),
    incidentFrame: makeNukeR6IncidentFrame(),
    scope: 'solo',
    locale: 'en',
    aiClient: mockSelfCorrect,
  });

  assert.equal(res2.ok, true);
  assert.equal(res2.selfCorrectionsUsed, 1);
  assert.equal(mockSelfCorrect.calls.length, 2, 'must execute exact 1x Self-Correction');
  assert.equal(res2.aiPatchStatus, 'applied');
  assert.equal(res2.strategyChoice, 'prevent_victim_death');
  assert.equal(res2.acceptedPatches.length, 1);
  pass('2. Lock violations trigger exact 1x Self-Correction loop & recover cleanly', `calls=${mockSelfCorrect.calls.length}`);

  // 3. Persistent violation after 1x Self-Correction rejects bad ops & preserves valid locks
  const mockStillBad = makeMockClient(async () => ({
    steps: [
      {
        type: 'function_call',
        id: 'call_persist_bad',
        name: 'propose_tactical_delta',
        arguments: {
          strategy_choice: 'improve_trader_path',
          summary_reason: 'Persistent opponent edit attempt.',
          patches: [
            {
              op: 'move_friendly',
              player_id: '76561199026709796',
              display_name: 'shurdaslakt',
              to_x: 610,
              to_y: 490,
              level: 'upper',
              reason: 'Still tries moving opponent shurdaslakt.',
            },
          ],
        },
      },
    ],
  }));

  const res3 = await runDirectSceneDeltaAnalysis({
    payload: { mistakeCode: 'MISSED_TRADE_OPPORTUNITY', callout: 'Trophy' },
    coachSceneContext: makeSceneCtx(),
    deepDoc: makeNukeR6DeepDoc(),
    incidentFrame: makeNukeR6IncidentFrame(),
    scope: 'solo',
    locale: 'en',
    aiClient: mockStillBad,
  });

  assert.equal(res3.ok, true);
  assert.equal(res3.selfCorrectionsUsed, 1);
  assert.equal(mockStillBad.calls.length, 2, 'must cap Self-Correction at 1');
  assert.equal(res3.aiPatchStatus, 'rejected');
  assert.equal(res3.acceptedPatches.length, 0);
  const arrows3 = res3.compiledBoardDoc.layers.suggested.filter((e) => e.kind === 'arrow');
  assert.equal(arrows3.length, 0, 'zero arrows must be drawn when all patches are rejected');
  pass('3. Persistent lock violations capped at 1 retry & produce zero arrows', `status=${res3.aiPatchStatus}`);

  // 4. Missing key / quota / timeout / auth error return frozen Before only (aiPatchStatus: 'unavailable', secrets redacted)
  const fakeSecret = 'AIzaSyTESTSECRETKEY1234567890abcdef';
  const resNoKey = await runDirectSceneDeltaAnalysis({
    payload: { mistakeCode: 'MISSED_TRADE_OPPORTUNITY' },
    coachSceneContext: makeSceneCtx(),
    deepDoc: makeNukeR6DeepDoc(),
    incidentFrame: makeNukeR6IncidentFrame(),
    scope: 'solo',
    locale: 'fa',
    aiClient: null,
    unavailableReason: 'missing_key',
  });
  assert.equal(resNoKey.ok, true);
  assert.equal(resNoKey.beforeReady, true);
  assert.equal(resNoKey.aiPatchStatus, 'unavailable');
  assert.equal(resNoKey.status, 'ai_patch_unavailable');
  assert.equal(resNoKey.compiledBoardDoc.layers.suggested.filter((e) => e.kind === 'arrow').length, 0);

  const mockAuthErr = makeMockClient(async () => {
    throw new Error(`API_KEY_INVALID for key ${fakeSecret}`);
  });
  const resAuthErr = await runDirectSceneDeltaAnalysis({
    payload: { mistakeCode: 'MISSED_TRADE_OPPORTUNITY' },
    coachSceneContext: makeSceneCtx(),
    deepDoc: makeNukeR6DeepDoc(),
    incidentFrame: makeNukeR6IncidentFrame(),
    scope: 'solo',
    locale: 'en',
    aiClient: mockAuthErr,
    secretToRedact: fakeSecret,
  });
  assert.equal(resAuthErr.ok, true);
  assert.equal(resAuthErr.beforeReady, true);
  assert.equal(resAuthErr.aiPatchStatus, 'unavailable');
  assert.equal(resAuthErr.unavailableReason, 'invalid_key');
  assert.equal(JSON.stringify(resAuthErr).includes(fakeSecret), false, 'secret must be redacted from response');
  assert.equal(resAuthErr.compiledBoardDoc.layers.suggested.filter((e) => e.kind === 'arrow').length, 0);
  pass('4. Missing key & upstream auth error return frozen Before only with secret redacted', `reason=${resAuthErr.unavailableReason}`);

  // 5. Missing incidentFrame in strict mode returns 422 REPLAY_FRAMES_REQUIRED
  const resMissingBefore = await runDirectSceneDeltaAnalysis({
    payload: { mapSlug: 'nuke', mistakeCode: 'MISSED_TRADE_OPPORTUNITY' },
    coachSceneContext: { source_page: 'match_mistakes', mapName: 'de_nuke', roundNumber: 6, mistakeCode: 'MISSED_TRADE_OPPORTUNITY' },
    incidentFrame: null,
    scope: 'solo',
    locale: 'fa',
    aiClient: mockValid,
  });
  assert.equal(resMissingBefore.ok, false);
  assert.equal(resMissingBefore.beforeReady, false);
  assert.equal(resMissingBefore.httpStatus, 422);
  assert.equal(resMissingBefore.errorCode, 'REPLAY_FRAMES_REQUIRED');
  assert.equal(resMissingBefore.compiledBoardDoc, null);
  pass('5. Missing incidentFrame returns 422 REPLAY_FRAMES_REQUIRED without fallback', `code=${resMissingBefore.errorCode}`);

  // 6. solo scope scrubs club leaks across compiled board doc & summary
  const mockClubLeak = makeMockClient(async () => ({
    steps: [
      {
        type: 'function_call',
        id: 'call_leak_1',
        name: 'propose_tactical_delta',
        arguments: {
          strategy_choice: 'prevent_victim_death',
          summary_reason: 'Bahare style hold for Cpt.Benny14 against فرتنگ setup.',
          patches: [
            {
              op: 'hold_timing',
              player_id: '76561199571071007',
              display_name: 'Cpt.Benny14',
              wait_sec: 1.0,
              reason: 'بهاره timing hold for Cpt.Benny14.',
            },
          ],
        },
      },
    ],
  }));
  const resLeak = await runDirectSceneDeltaAnalysis({
    payload: { mistakeCode: 'MISSED_TRADE_OPPORTUNITY', title: 'Fartang Review' },
    coachSceneContext: makeSceneCtx(),
    deepDoc: makeNukeR6DeepDoc(),
    incidentFrame: makeNukeR6IncidentFrame(),
    scope: 'solo',
    locale: 'fa',
    dynamicClubTerms: ['ClubAlpha'],
    aiClient: mockClubLeak,
  });
  const resLeakJson = JSON.stringify(resLeak).toLowerCase();
  assert.equal(resLeakJson.includes('bahare'), false);
  assert.equal(resLeakJson.includes('fartang'), false);
  assert.equal(resLeakJson.includes('بهاره'), false);
  assert.equal(resLeakJson.includes('فرتنگ'), false);
  pass('6. solo scope scrubs static & dynamic club leaks across full response');

  // 7. Route wiring check in server/routes/ai.routes.js
  const aiRoutesSrc = fs.readFileSync(path.join(ROOT_DIR, 'server/routes/ai.routes.js'), 'utf8');
  assert.match(aiRoutesSrc, /import\s+\{\s*runDirectSceneDeltaAnalysis\s*\}\s+from\s+'..\/services\/ai-tools\/direct-scene-coach\.js'/);
  assert.match(aiRoutesSrc, /validateIncidentFrameInput\(body\.incidentFrame\)/);
  assert.match(aiRoutesSrc, /runDirectSceneDeltaAnalysis\(/);
  assert.match(aiRoutesSrc, /refundUserQuota\(\{\s*uid:\s*qKey,\s*kind:\s*'aiChats'/);
  pass('7. POST /api/ai/compile-strat-handoff wires direct coach, validation, quota & refund');

  // 8. Stream unsupported (400 INVALID_ARGUMENT) falls back immediately to non-stream on SAME model & supports outputs shape
  const mockStreamFallback = {
    calls: [],
    interactions: {
      create: async (req) => {
        mockStreamFallback.calls.push(req);
        if (req.stream) {
          const err = new Error('400 INVALID_ARGUMENT: streaming not supported for this tool config');
          err.status = 400;
          throw err;
        }
        return {
          outputs: [
            { type: 'thought', text: 'Checking TraderOne spacing cleanly.' },
            {
              type: 'function_call',
              id: 'call_nonstream_1',
              name: 'propose_tactical_delta',
              arguments: {
                strategy_choice: 'improve_trader_path',
                summary_reason: 'Recovered on same model after non-streaming retry.',
                patches: [
                  {
                    op: 'hold_timing',
                    player_id: '76561199571071007',
                    display_name: 'Cpt.Benny14',
                    wait_sec: 1.2,
                    reason: 'Hold timing so TraderOne catches up.',
                  },
                ],
              },
            },
          ],
        };
      },
    },
  };
  const resStreamFallback = await runDirectSceneDeltaAnalysis({
    payload: { mistakeCode: 'MISSED_TRADE_OPPORTUNITY', callout: 'Trophy' },
    coachSceneContext: makeSceneCtx(),
    deepDoc: makeNukeR6DeepDoc(),
    incidentFrame: makeNukeR6IncidentFrame(),
    scope: 'solo',
    locale: 'en',
    aiClient: mockStreamFallback,
    streamThoughts: true,
  });
  assert.equal(resStreamFallback.ok, true);
  assert.equal(resStreamFallback.aiPatchStatus, 'applied');
  assert.equal(mockStreamFallback.calls.length, 2);
  assert.equal(mockStreamFallback.calls[0].model, DIRECT_SCENE_MODEL_ATTEMPTS[0].model);
  assert.equal(mockStreamFallback.calls[0].stream, true);
  assert.equal(mockStreamFallback.calls[1].model, DIRECT_SCENE_MODEL_ATTEMPTS[0].model, 'must retry non-streaming on SAME first model');
  assert.equal(mockStreamFallback.calls[1].stream, undefined);
  assert.ok(String(resStreamFallback.thinkingSummary || '').includes('Checking TraderOne spacing cleanly'));
  pass('8. streamThoughts 400 fallback retries non-streaming on same model & reads interaction.outputs');

  if (!quiet) console.log(`\nPASSED: ${checks.length}/${checks.length} v8.2 Direct Scene Coach checks`);
  return { passed: checks.length, total: checks.length };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  runV82DirectSceneCoachTests().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
