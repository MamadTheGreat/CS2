#!/usr/bin/env node
/**
 * MatchMind CS2 — v8.2 Phase 2 Action 8.2.9 No Blind Center-of-Map Fallback Test
 *
 * Verifies server/services/ai-tools/strat-handoff-compiler.js:
 *   1. Zero blind > 512 center-of-map heuristics remain in source
 *   2. synthesizeSemanticActionsFromScene() returns [] when nearestEnemy === null
 *      (both solo T1 at Trophy and T1+T2 without enemy)
 *   3. synthesizeAndCompileStratHandoff() returns frozen Before with
 *      status='ai_patch_unavailable' & zero arrows when no AI deltaPatch / nearestEnemy exists
 *   4. frozenOnlyWhenNoPatch: true returns frozen Before only even when enemy is present
 *   5. Valid deltaPatch routes through applyDeltaPatchToFrozenScene() with club-leak scrubbing
 *
 * Run standalone: node demo-extractor/tests/v8_2_no_blind_fallback_test.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  STRAT_HANDOFF_COMPILER_VERSION,
  synthesizeAndCompileStratHandoff,
  synthesizeSemanticActionsFromScene,
} from '../../server/services/ai-tools/strat-handoff-compiler.js';
import { STRAT_SCHEMA_V2_PATH, validateStratDocumentV2OrV1 } from './strat_schema_v2_test.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

function makeNukeR6IncidentFrame({ includeEnemy = false, includeMate = true } = {}) {
  const players = [
    {
      id: 'steam:76561199571071007',
      display_name: 'Cpt.Benny14',
      side: 'T',
      role_tag: 'victim',
      x: 471.8,
      y: 504.7,
      z: -10,
      yaw_deg: -42.3,
      hp: 100,
      alive: true,
      level: 'upper',
      inventory: {
        has_smoke: true,
        has_flash: 1,
        has_molotov: false,
        has_he: false,
        grenade_count: 2,
        source: 'kill_snapshot',
      },
    },
  ];
  if (includeMate) {
    players.push({
      id: 'steam:76561198888888888',
      display_name: 'MateTrader',
      side: 'T',
      role_tag: 'trade_candidate',
      x: 455.2,
      y: 486.0,
      z: -10,
      yaw_deg: -58.1,
      hp: 100,
      alive: true,
      level: 'upper',
      inventory: {
        has_smoke: false,
        has_flash: 1,
        has_molotov: false,
        has_he: false,
        grenade_count: 1,
        source: 'snapshot',
      },
    });
  }
  if (includeEnemy) {
    players.push({
      id: 'steam:76561199026709796',
      display_name: 'shurdaslakt',
      side: 'CT',
      role_tag: 'killer',
      x: 526.3,
      y: 560.7,
      z: -10,
      yaw_deg: 135.4,
      hp: 100,
      alive: true,
      level: 'upper',
      inventory: {
        has_smoke: false,
        has_flash: 0,
        has_molotov: false,
        has_he: false,
        grenade_count: 0,
        source: 'snapshot',
      },
    });
  }
  return {
    schema_version: 'incident_frame_v2',
    map_slug: 'nuke',
    round_number: 6,
    anchor_tick: 43196,
    tick_rate: 64,
    is_frozen_snapshot: true,
    window_start_tick: 42876,
    window_end_tick: 43548,
    window_before_sec: 5,
    window_after_sec: 5.5,
    window_reason: 'missed_trade_window',
    focus_player_id: 'steam:76561199571071007',
    frame_source: 'replay_bin',
    inventory_scope: 'all_alive',
    frames: [
      {
        tick: 43196,
        sec: 72.4,
        players,
      },
    ],
    active_utility: [],
    causal_events: [],
  };
}

function makeGroundedBefore({ includeMate = false } = {}) {
  const players = [
    {
      playerId: 'steam:76561199571071007',
      slotLabel: 'T1',
      displayName: 'Cpt.Benny14',
      side: 'T',
      roleTag: 'victim',
      radarX: 471.8,
      radarY: 504.7,
      level: 'upper',
      yawDeg: 42.3,
      isFocus: true,
    },
  ];
  if (includeMate) {
    players.push({
      playerId: 'steam:76561198888888888',
      slotLabel: 'T2',
      displayName: 'MateTrader',
      side: 'T',
      roleTag: 'trade_candidate',
      radarX: 455.2,
      radarY: 486.0,
      level: 'upper',
      yawDeg: 58.1,
    });
  }
  return {
    available: true,
    grounding_fidelity: 'live_snapshot',
    mapSlug: 'nuke',
    mapName: 'de_nuke',
    isMultiLevel: true,
    level: 'upper',
    focusPlayer: players[0],
    players,
    focusInventory: {
      has_smoke: true,
      has_flash: 1,
      has_molotov: false,
      has_he: false,
      grenade_count: 2,
      source: 'kill_snapshot',
    },
  };
}

export async function runV82NoBlindFallbackTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const schema = JSON.parse(fs.readFileSync(STRAT_SCHEMA_V2_PATH, 'utf8'));
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };
  const nowIso = '2026-12-31T19:00:00.000Z';

  if (!quiet) console.log(`\n=== MatchMind CS2 v8.2 — No Blind Fallback Test (${STRAT_HANDOFF_COMPILER_VERSION}) ===`);

  // 1. Static source check: zero > 512 center-of-map fallbacks
  {
    const src = fs.readFileSync(
      path.join(ROOT_DIR, 'server/services/ai-tools/strat-handoff-compiler.js'),
      'utf8'
    );
    assert.equal(STRAT_HANDOFF_COMPILER_VERSION, '1.1.0');
    assert.doesNotMatch(src, />\s*512\s*\?\s*-1\s*:\s*1/, 'Blind prefDx > 512 heuristic must be removed');
    assert.doesNotMatch(src, />\s*512\s*\?\s*-0\.6\s*:\s*0\.6/, 'Blind prefDy > 512 heuristic must be removed');
    assert.doesNotMatch(src, />\s*512\s*\?\s*-120\s*:\s*120/, 'Blind aimX > 512 heuristic must be removed');
    assert.doesNotMatch(src, />\s*512\s*\?\s*-75\s*:\s*75/, 'Blind aimY > 512 heuristic must be removed');
    pass('1. Zero blind > 512 center-of-map heuristics remain in source', `v${STRAT_HANDOFF_COMPILER_VERSION}`);
  }

  // 2. synthesizeSemanticActionsFromScene returns [] when nearestEnemy === null
  {
    const soloActions = synthesizeSemanticActionsFromScene({
      mapInfo: { mapName: 'de_nuke', mapSlug: 'nuke', isMultiLevel: true },
      groundedBefore: makeGroundedBefore({ includeMate: false }),
      effectiveLevel: 'upper',
      side: 'T',
      mistakeCode: 'MISSED_TRADE_OPPORTUNITY',
      callout: 'Trophy',
      locale: 'fa',
    });
    assert.deepEqual(soloActions, [], 'Single-player grounded scene without enemy must produce 0 guessed actions');

    const duoActions = synthesizeSemanticActionsFromScene({
      mapInfo: { mapName: 'de_nuke', mapSlug: 'nuke', isMultiLevel: true },
      groundedBefore: makeGroundedBefore({ includeMate: true }),
      effectiveLevel: 'upper',
      side: 'T',
      mistakeCode: 'MISSED_TRADE_OPPORTUNITY',
      callout: 'Trophy',
      locale: 'en',
    });
    assert.deepEqual(duoActions, [], 'Grounded scene without enemy (even with mate) must produce 0 guessed actions');
    pass('2. synthesizeSemanticActionsFromScene returns [] when nearestEnemy === null', 'solo=0, duo=0');
  }

  // 3. synthesizeAndCompileStratHandoff returns frozen Before with ai_patch_unavailable when no enemy & no deltaPatch
  {
    const frameNoEnemy = makeNukeR6IncidentFrame({ includeEnemy: false, includeMate: true });
    const res = synthesizeAndCompileStratHandoff({
      payload: {
        mapSlug: 'nuke',
        side: 'T',
        level: 'upper',
        mistakeCode: 'UNTRADED_EARLY_DEATH',
        callout: 'Trophy',
        title: 'Nuke R6 Trophy Frozen',
      },
      coachSceneContext: {
        source_page: 'match_mistakes',
        matchId: 'nuke_r6_no_enemy',
        mapName: 'de_nuke',
        roundNumber: 6,
        tick: 43196,
        sec: 72.4,
        mistakeCode: 'UNTRADED_EARLY_DEATH',
        focusPlayerId: 'steam:76561199571071007',
        callout: 'Trophy',
        level: 'upper',
        locale: 'fa',
        sceneSnapshot: {
          hasRealSnapshot: true,
          mapSlug: 'nuke',
          level: 'upper',
          roundNumber: 6,
          tick: 43196,
          sec: 72.4,
          focusPlayer: {
            playerId: 'steam:76561199571071007',
            displayName: 'Cpt.Benny14',
            side: 'T',
            roleTag: 'victim',
            radarX: 471.8,
            radarY: 504.7,
            level: 'upper',
            yawDeg: 42.3,
          },
          players: [
            {
              slotLabel: 'T1',
              playerId: 'steam:76561199571071007',
              displayName: 'Cpt.Benny14',
              side: 'T',
              roleTag: 'victim',
              radarX: 471.8,
              radarY: 504.7,
              level: 'upper',
              yawDeg: 42.3,
            },
            {
              slotLabel: 'T2',
              playerId: 'steam:76561198888888888',
              displayName: 'MateTrader',
              side: 'T',
              roleTag: 'trade_candidate',
              radarX: 455.2,
              radarY: 486.0,
              level: 'upper',
              yawDeg: 58.1,
            },
          ],
          activeUtility: [],
        },
      },
      scope: 'solo',
      locale: 'fa',
      nowIso,
    });
    assert.equal(res.ok, true);
    assert.equal(res.beforeReady, true);
    assert.equal(res.status, 'ai_patch_unavailable');
    assert.equal(res.aiPatchStatus, 'unavailable');
    assert.ok(res.compiledBoardDoc);
    assert.equal(res.compiledBoardDoc.layers.suggested.filter((el) => el.kind === 'arrow').length, 0, 'Must emit zero arrows');
    assert.equal(res.compiledBoardDoc.layers.sightlines.filter((el) => el.patch_source === 'ai_delta').length, 0, 'Must emit zero delta cones');
    assert.deepEqual(validateStratDocumentV2OrV1(res.compiledBoardDoc, schema), []);
    assert.ok(frameNoEnemy);
    pass('3. No enemy & no deltaPatch returns frozen Before with status=ai_patch_unavailable', '0 arrows, 0 delta cones');
  }

  // 4. frozenOnlyWhenNoPatch: true returns frozen Before only even when enemy IS present
  {
    const res = synthesizeAndCompileStratHandoff({
      frozenOnlyWhenNoPatch: true,
      payload: {
        mapSlug: 'nuke',
        side: 'T',
        level: 'upper',
        mistakeCode: 'MISSED_TRADE_OPPORTUNITY',
        callout: 'Trophy',
      },
      coachSceneContext: {
        source_page: 'match_mistakes',
        matchId: 'nuke_r6_frozen_only',
        mapName: 'de_nuke',
        roundNumber: 6,
        tick: 43196,
        sec: 72.4,
        mistakeCode: 'MISSED_TRADE_OPPORTUNITY',
        focusPlayerId: 'steam:76561199571071007',
        callout: 'Trophy',
        level: 'upper',
        locale: 'en',
        sceneSnapshot: {
          hasRealSnapshot: true,
          mapSlug: 'nuke',
          level: 'upper',
          roundNumber: 6,
          tick: 43196,
          sec: 72.4,
          focusPlayer: {
            playerId: 'steam:76561199571071007',
            displayName: 'Cpt.Benny14',
            side: 'T',
            roleTag: 'victim',
            radarX: 471.8,
            radarY: 504.7,
            level: 'upper',
            yawDeg: 42.3,
          },
          players: [
            {
              slotLabel: 'T1',
              playerId: 'steam:76561199571071007',
              displayName: 'Cpt.Benny14',
              side: 'T',
              roleTag: 'victim',
              radarX: 471.8,
              radarY: 504.7,
              level: 'upper',
              yawDeg: 42.3,
            },
            {
              slotLabel: 'T2',
              playerId: 'steam:76561198888888888',
              displayName: 'MateTrader',
              side: 'T',
              roleTag: 'trade_candidate',
              radarX: 455.2,
              radarY: 486.0,
              level: 'upper',
              yawDeg: 58.1,
            },
            {
              slotLabel: 'CT1',
              playerId: 'steam:76561199026709796',
              displayName: 'shurdaslakt',
              side: 'CT',
              roleTag: 'killer',
              radarX: 526.3,
              radarY: 560.7,
              level: 'upper',
              yawDeg: -135.4,
            },
          ],
          activeUtility: [],
        },
      },
      scope: 'solo',
      locale: 'en',
      nowIso,
    });
    assert.equal(res.ok, true);
    assert.equal(res.status, 'ai_patch_unavailable');
    assert.equal(res.aiPatchStatus, 'unavailable');
    assert.equal(res.compiledBoardDoc.layers.suggested.filter((el) => el.kind === 'arrow').length, 0);
    assert.deepEqual(validateStratDocumentV2OrV1(res.compiledBoardDoc, schema), []);
    pass('4. frozenOnlyWhenNoPatch=true emits frozen Before only even with enemy present', '0 arrows');
  }

  // 5. Valid deltaPatch routes through applyDeltaPatchToFrozenScene & scrubs club leaks
  {
    const res = synthesizeAndCompileStratHandoff({
      deltaPatch: {
        strategy_choice: 'improve_trader_path',
        summary_reason: 'Bahare test scrubbed — move MateTrader closer to trade shurdaslakt.',
        patches: [
          {
            op: 'move_friendly',
            player_id: 'steam:76561198888888888',
            display_name: 'MateTrader',
            to: { x: 468, y: 492 },
            level: 'upper',
            reason: 'Close trade spacing',
          },
        ],
      },
      payload: {
        mapSlug: 'nuke',
        side: 'T',
        level: 'upper',
        mistakeCode: 'MISSED_TRADE_OPPORTUNITY',
        callout: 'Trophy',
        title: 'Nuke R6 Delta via Handoff',
      },
      coachSceneContext: {
        source_page: 'match_mistakes',
        matchId: 'nuke_r6_delta',
        mapName: 'de_nuke',
        roundNumber: 6,
        tick: 43196,
        sec: 72.4,
        mistakeCode: 'MISSED_TRADE_OPPORTUNITY',
        focusPlayerId: 'steam:76561199571071007',
        callout: 'Trophy',
        level: 'upper',
        locale: 'en',
        sceneSnapshot: {
          hasRealSnapshot: true,
          mapSlug: 'nuke',
          level: 'upper',
          roundNumber: 6,
          tick: 43196,
          sec: 72.4,
          focusPlayer: {
            playerId: 'steam:76561199571071007',
            displayName: 'Cpt.Benny14',
            side: 'T',
            roleTag: 'victim',
            radarX: 471.8,
            radarY: 504.7,
            level: 'upper',
            yawDeg: 42.3,
          },
          players: [
            {
              slotLabel: 'T1',
              playerId: 'steam:76561199571071007',
              displayName: 'Cpt.Benny14',
              side: 'T',
              roleTag: 'victim',
              radarX: 471.8,
              radarY: 504.7,
              level: 'upper',
              yawDeg: 42.3,
            },
            {
              slotLabel: 'T2',
              playerId: 'steam:76561198888888888',
              displayName: 'MateTrader',
              side: 'T',
              roleTag: 'trade_candidate',
              radarX: 455.2,
              radarY: 486.0,
              level: 'upper',
              yawDeg: 58.1,
            },
            {
              slotLabel: 'CT1',
              playerId: 'steam:76561199026709796',
              displayName: 'shurdaslakt',
              side: 'CT',
              roleTag: 'killer',
              radarX: 526.3,
              radarY: 560.7,
              level: 'upper',
              yawDeg: -135.4,
            },
          ],
          activeUtility: [],
        },
      },
      scope: 'solo',
      locale: 'en',
      dynamicClubTerms: ['Bahare'],
      nowIso,
    });
    assert.equal(res.ok, true);
    assert.equal(res.aiPatchStatus, 'applied');
    assert.equal(res.strategyChoice, 'improve_trader_path');
    assert.equal(res.acceptedPatches.length, 1);
    assert.equal(JSON.stringify(res).toLowerCase().includes('bahare'), false, 'Club leak must be scrubbed in solo scope');
    const oppAfter = res.compiledBoardDoc.layers.suggested.find((el) => el.display_name === 'shurdaslakt');
    assert.equal(oppAfter.x, 526.3);
    assert.equal(oppAfter.y, 560.7);
    assert.equal(oppAfter.locked, true);
    assert.deepEqual(validateStratDocumentV2OrV1(res.compiledBoardDoc, schema), []);
    pass('5. Valid deltaPatch routes through applyDeltaPatchToFrozenScene & scrubs club leaks', '1 arrow, enemy locked');
  }

  if (!quiet) {
    console.log(`\nPASSED: ${checks.length}/${checks.length} v8.2 No Blind Fallback checks\n`);
  }
  return { ok: true, passed: checks.length, checks };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runV82NoBlindFallbackTests().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
