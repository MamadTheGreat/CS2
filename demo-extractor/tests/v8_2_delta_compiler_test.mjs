#!/usr/bin/env node
/**
 * MatchMind CS2 — v8.2 Phase 2 Action 8.2.8 Delta Compiler Unit Test
 *
 * Verifies applyDeltaPatchToFrozenScene() in server/services/ai-tools/strat-compiler.js:
 *   1. STRAT_COMPILER_VERSION === '1.5.0' & unavailable groundedBefore rejection
 *   2. Positive 4-op Nuke R6 delta compile passes strat.schema.v2.json + semantic invariants
 *   3. Locked opponent (shurdaslakt) coords, yaw_deg, side, locked: true stay untouched
 *   4. Locked active smoke & dropped bomb stay untouched with patch_source: 'frozen_before'
 *   5. deltaPatch: null -> aiPatchStatus: 'unavailable' with zero fabricated arrows/cones
 *   6. move_friendly-only patch creates zero auto-FOV cone & carries CS2 physics telemetry
 *   7. Partial/rejected patches (opponent mutation / unowned molotov) keep locks intact
 *   8. Bomb state: 'carried' tracks moved carrier; 'dropped' stays locked
 *   9. coaching_summary.steps[] carries real display_name & input groundedBefore is immutable
 *
 * Run standalone: node demo-extractor/tests/v8_2_delta_compiler_test.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  STRAT_COMPILER_VERSION,
  applyDeltaPatchToFrozenScene,
} from '../../server/services/ai-tools/strat-compiler.js';
import {
  STRAT_SCHEMA_V2_PATH,
  validateStratDocumentV2OrV1,
} from './strat_schema_v2_test.mjs';

const __filename = fileURLToPath(import.meta.url);
const SCHEMA_V2_PATH = STRAT_SCHEMA_V2_PATH;

function makeNukeR6FrozenBefore({ bombState = 'dropped', carrierIsVictim = false } = {}) {
  return {
    available: true,
    grounding_fidelity: 'live_snapshot',
    frame_source: 'incident_frame',
    inventory_scope: 'all_alive',
    mapSlug: 'nuke',
    mapName: 'de_nuke',
    isMultiLevel: true,
    level: 'upper',
    roundNumber: 6,
    tick: 43196,
    sec: 72.4,
    focusPlayerId: 'steam:76561199571071007',
    focusPlayer: {
      playerId: 'steam:76561199571071007',
      slotLabel: 'T1',
      displayName: 'Cpt.Benny14',
      side: 'T',
      roleTag: 'victim',
      radarX: 471.8,
      radarY: 504.7,
      level: 'upper',
      yawDeg: 42.3,
      worldYawDeg: -42.3,
    },
    players: [
      {
        playerId: 'steam:76561199571071007',
        slotLabel: 'T1',
        displayName: 'Cpt.Benny14',
        side: 'T',
        roleTag: 'victim',
        isBombCarrier: carrierIsVictim,
        radarX: 471.8,
        radarY: 504.7,
        level: 'upper',
        yawDeg: 42.3,
        worldYawDeg: -42.3,
        inventory: {
          has_smoke: true,
          has_flash: 1,
          has_molotov: false,
          has_he: false,
          grenade_count: 2,
          source: 'kill_snapshot',
        },
      },
      {
        playerId: 'steam:76561198888888888',
        slotLabel: 'T2',
        displayName: 'MateTrader',
        side: 'T',
        roleTag: 'trade_candidate',
        isBombCarrier: false,
        radarX: 455.2,
        radarY: 486.0,
        level: 'upper',
        yawDeg: 58.1,
        worldYawDeg: -58.1,
        inventory: {
          has_smoke: false,
          has_flash: 1,
          has_molotov: false,
          has_he: false,
          grenade_count: 1,
          source: 'snapshot',
        },
      },
      {
        playerId: 'steam:76561199026709796',
        slotLabel: 'CT1',
        displayName: 'shurdaslakt',
        side: 'CT',
        roleTag: 'killer',
        isBombCarrier: false,
        radarX: 526.3,
        radarY: 560.7,
        level: 'upper',
        yawDeg: -135.4,
        worldYawDeg: 135.4,
        inventory: {
          has_smoke: false,
          has_flash: 0,
          has_molotov: false,
          has_he: false,
          grenade_count: 0,
          source: 'snapshot',
        },
      },
    ],
    layers: {
      actual: [
        {
          id: 'bg_tok_t1',
          kind: 'token',
          label: 'T1',
          actor_id: 'T1',
          display_name: 'Cpt.Benny14',
          role_tag: 'victim',
          side: 'T',
          x: 471.8,
          y: 504.7,
          yaw_deg: 42.3,
          level: 'upper',
          is_bomb_carrier: carrierIsVictim,
          inventory: {
            has_smoke: true,
            has_flash: 1,
            has_molotov: false,
            has_he: false,
            grenade_count: 2,
            source: 'kill_snapshot',
          },
        },
        {
          id: 'bg_tok_t2',
          kind: 'token',
          label: 'T2',
          actor_id: 'T2',
          display_name: 'MateTrader',
          role_tag: 'trade_candidate',
          side: 'T',
          x: 455.2,
          y: 486.0,
          yaw_deg: 58.1,
          level: 'upper',
          inventory: {
            has_smoke: false,
            has_flash: 1,
            has_molotov: false,
            has_he: false,
            grenade_count: 1,
            source: 'snapshot',
          },
        },
        {
          id: 'bg_tok_ct1',
          kind: 'token',
          label: 'CT1',
          actor_id: 'CT1',
          display_name: 'shurdaslakt',
          role_tag: 'killer',
          side: 'CT',
          x: 526.3,
          y: 560.7,
          yaw_deg: -135.4,
          level: 'upper',
          inventory: {
            has_smoke: false,
            has_flash: 0,
            has_molotov: false,
            has_he: false,
            grenade_count: 0,
            source: 'snapshot',
          },
        },
        {
          id: 'bg_smoke_1',
          kind: 'smoke',
          x: 505.0,
          y: 528.0,
          level: 'upper',
          radius: 28,
        },
        {
          id: 'bg_bomb_1',
          kind: 'bomb',
          x: 471.8,
          y: 504.7,
          level: 'upper',
          state: bombState,
        },
      ],
      utility: [],
      sightlines: [
        {
          id: 'bg_sight_t1',
          kind: 'sightline_cone',
          position: { x: 471.8, y: 504.7 },
          angle_deg: 42.3,
          fov_deg: 65,
          length_px: 120,
          opacity: 0.16,
          level: 'upper',
          side: 'T',
          label: 'T1',
        },
        {
          id: 'bg_sight_ct1',
          kind: 'sightline_cone',
          position: { x: 526.3, y: 560.7 },
          angle_deg: -135.4,
          fov_deg: 65,
          length_px: 120,
          opacity: 0.16,
          level: 'upper',
          side: 'CT',
          label: 'CT1',
        },
      ],
    },
    warnings: [],
  };
}

function assertBoardValid(boardDoc, schema, label) {
  const errors = validateStratDocumentV2OrV1(boardDoc, schema);
  assert.equal(errors.length, 0, `${label} errors: ${errors.slice(0, 6).join(' | ')}`);
}

export function runV82DeltaCompilerTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const schema = JSON.parse(fs.readFileSync(SCHEMA_V2_PATH, 'utf8'));
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };
  const nowIso = '2026-12-31T18:00:00.000Z';

  if (!quiet) console.log(`\n=== MatchMind CS2 v8.2 — Delta Compiler Unit Test (${STRAT_COMPILER_VERSION}) ===`);

  // 1. Version bump & unavailable groundedBefore rejection
  {
    assert.equal(STRAT_COMPILER_VERSION, '1.5.0');
    const res = applyDeltaPatchToFrozenScene({
      groundedBefore: { available: false, error_code: 'REPLAY_FRAMES_REQUIRED' },
      deltaPatch: null,
      nowIso,
    });
    assert.equal(res.ok, false);
    assert.equal(res.aiPatchStatus, 'unavailable');
    assert.equal(res.compiledBoardDoc, null);
    assert.equal(res.rejectedReasons[0]?.errorCode, 'REPLAY_FRAMES_REQUIRED');
    pass('1. Version 1.5.0 & unavailable groundedBefore rejected cleanly', `status=${res.aiPatchStatus}`);
  }

  // 2. Full 4-op Nuke R6 delta patch -> schema valid + semantic valid + locks preserved
  {
    const before = makeNukeR6FrozenBefore({ bombState: 'dropped', carrierIsVictim: false });
    const snapshotJson = JSON.stringify(before);
    const deltaPatch = {
      strategy_choice: 'combined_friendly_fix',
      summary_reason: 'Reposition MateTrader for instant trade and use Cpt.Benny14 smoke to cut shurdaslakt.',
      patches: [
        {
          op: 'move_friendly',
          player_id: 'steam:76561198888888888',
          display_name: 'MateTrader',
          to: { x: 468, y: 492 },
          level: 'upper',
          reason: 'Closer trade spacing on A Main',
        },
        {
          op: 'reaim_friendly',
          player_id: 'steam:76561198888888888',
          display_name: 'MateTrader',
          target_enemy_id: 'steam:76561199026709796',
          fov_deg: 55,
          reason: 'Pre-aim shurdaslakt swing angle',
        },
        {
          op: 'use_owned_utility',
          player_id: 'steam:76561199571071007',
          display_name: 'Cpt.Benny14',
          grenade: 'smoke',
          to: { x: 512, y: 540 },
          throw_style: 'stand',
          level: 'upper',
          reason: 'Block killer line before crossing',
        },
        {
          op: 'hold_timing',
          player_id: 'steam:76561199571071007',
          display_name: 'Cpt.Benny14',
          wait_sec: 1.5,
          reason: 'Wait for smoke bloom and MateTrader contact',
        },
      ],
    };

    const res = applyDeltaPatchToFrozenScene({
      groundedBefore: before,
      deltaPatch,
      anchor: { matchId: 'nuke_r6_golden', roundNumber: 6, tick: 43196, sec: 72.4, source_page: 'matches' },
      scope: 'solo',
      locale: 'en',
      title: 'Nuke R6 Delta Fix',
      problemSummary: 'Cpt.Benny14 died without immediate trade.',
      expectedOutcome: 'MateTrader trades immediately behind smoke.',
      nowIso,
    });

    assert.equal(res.ok, true, `Expected ok=true, got rejectedReasons=${JSON.stringify(res.rejectedReasons)}`);
    assert.equal(res.aiPatchStatus, 'applied');
    assert.equal(res.strategyChoice, 'combined_friendly_fix');
    assert.equal(res.acceptedPatches.length, 4);
    assert.equal(res.rejectedReasons.length, 0);
    assert.equal(JSON.stringify(before), snapshotJson, 'groundedBefore must not be mutated');

    const doc = res.compiledBoardDoc;
    assert.ok(doc);
    assertBoardValid(doc, schema, '4-op Nuke R6 delta doc');

    // Actual layer frozen verbatim
    assert.ok(doc.layers.actual.every((el) => el.locked === true && el.patch_source === 'frozen_before'));

    // Opponent shurdaslakt locked verbatim in suggested layer
    const actOpp = doc.layers.actual.find((el) => el.display_name === 'shurdaslakt');
    const sugOpp = doc.layers.suggested.find((el) => el.display_name === 'shurdaslakt');
    assert.ok(actOpp && sugOpp);
    assert.equal(sugOpp.x, actOpp.x);
    assert.equal(sugOpp.y, actOpp.y);
    assert.equal(sugOpp.yaw_deg, actOpp.yaw_deg);
    assert.equal(sugOpp.side, 'CT');
    assert.equal(sugOpp.locked, true);
    assert.equal(sugOpp.patch_source, 'frozen_before');

    // Active smoke & dropped bomb locked verbatim
    const actSmoke = doc.layers.actual.find((el) => el.kind === 'smoke');
    const sugSmoke = doc.layers.suggested.find((el) => el.kind === 'smoke');
    assert.ok(actSmoke && sugSmoke);
    assert.equal(sugSmoke.x, actSmoke.x);
    assert.equal(sugSmoke.y, actSmoke.y);
    assert.equal(sugSmoke.locked, true);
    assert.equal(sugSmoke.patch_source, 'frozen_before');

    const actBomb = doc.layers.actual.find((el) => el.kind === 'bomb');
    const sugBomb = doc.layers.suggested.find((el) => el.kind === 'bomb');
    assert.ok(actBomb && sugBomb);
    assert.equal(sugBomb.x, actBomb.x);
    assert.equal(sugBomb.y, actBomb.y);
    assert.equal(sugBomb.state, 'dropped');
    assert.equal(sugBomb.locked, true);
    assert.equal(sugBomb.patch_source, 'frozen_before');

    // New AI delta items carry patch_source: 'ai_delta' & locked: false & side color
    const arr = doc.layers.suggested.find((el) => el.kind === 'arrow');
    assert.ok(arr);
    assert.equal(arr.patch_source, 'ai_delta');
    assert.equal(arr.locked, false);
    assert.equal(arr.display_name, 'MateTrader');
    assert.equal(arr.color, '#f59e0b');
    assert.ok(typeof arr.distance_m === 'number' && arr.distance_m > 0);
    assert.ok(typeof arr.walkable_path_m === 'number' && arr.walkable_path_m > 0);
    assert.ok(typeof arr.travel_sec === 'number' && arr.travel_sec > 0);

    const deltaCone = doc.layers.sightlines.find((el) => el.patch_source === 'ai_delta');
    assert.ok(deltaCone);
    assert.equal(deltaCone.locked, false);
    assert.equal(deltaCone.display_name, 'MateTrader');
    assert.equal(deltaCone.color, '#f59e0b');

    const deltaUtil = doc.layers.utility.find((el) => el.patch_source === 'ai_delta');
    assert.ok(deltaUtil);
    assert.equal(deltaUtil.grenade, 'smoke');
    assert.equal(deltaUtil.inventory_check, 'verified');
    assert.equal(deltaUtil.display_name, 'Cpt.Benny14');

    const deltaTiming = doc.layers.timing.find((el) => el.patch_source === 'ai_delta');
    assert.ok(deltaTiming);
    assert.equal(deltaTiming.offset_sec, 1.5);
    assert.ok(deltaTiming.label.includes('Cpt.Benny14'));

    // coaching_summary.steps[] carries real display_name & CS2 physics
    const steps = doc.coaching_summary?.steps || [];
    assert.equal(steps.length, 4);
    assert.equal(steps[0].display_name, 'MateTrader');
    assert.equal(steps[0].kind, 'move_player');
    assert.ok(steps[0].distance_m > 0 && steps[0].walkable_path_m > 0 && steps[0].travel_sec > 0);
    assert.equal(steps[2].display_name, 'Cpt.Benny14');
    assert.equal(steps[2].kind, 'throw_utility');

    pass('2. 4-op Nuke R6 delta compile valid & immutable locks preserved', `steps=${steps.length}, dist=${arr.distance_m}m`);
  }

  // 3. deltaPatch: null -> aiPatchStatus: 'unavailable', zero fabricated arrows/cones
  {
    const before = makeNukeR6FrozenBefore();
    const res = applyDeltaPatchToFrozenScene({
      groundedBefore: before,
      deltaPatch: null,
      locale: 'fa',
      nowIso,
    });
    assert.equal(res.ok, false);
    assert.equal(res.aiPatchStatus, 'unavailable');
    assert.equal(res.acceptedPatches.length, 0);
    assert.ok(res.compiledBoardDoc);
    assertBoardValid(res.compiledBoardDoc, schema, 'null deltaPatch doc');

    const sug = res.compiledBoardDoc.layers.suggested;
    assert.equal(sug.filter((el) => el.kind === 'arrow').length, 0, 'No fabricated arrows allowed');
    assert.equal(res.compiledBoardDoc.layers.sightlines.filter((el) => el.patch_source === 'ai_delta').length, 0, 'No fabricated cones allowed');
    assert.equal(sug.filter((el) => el.kind === 'token').length, 3);
    assert.equal(res.compiledBoardDoc.layers.utility.length, 0);
    assert.equal(res.compiledBoardDoc.layers.timing.length, 0);
    pass('3. null deltaPatch returns frozen Before only (aiPatchStatus=unavailable)', '0 arrows, 0 delta cones');
  }

  // 4. move_friendly only -> zero auto-FOV cone fabricated
  {
    const before = makeNukeR6FrozenBefore();
    const res = applyDeltaPatchToFrozenScene({
      groundedBefore: before,
      deltaPatch: {
        strategy_choice: 'improve_trader_path',
        patches: [
          {
            op: 'move_friendly',
            player_id: 'steam:76561198888888888',
            display_name: 'MateTrader',
            to: { x: 468, y: 492 },
            level: 'upper',
            reason: 'Step closer for trade timing',
          },
        ],
      },
      nowIso,
    });
    assert.equal(res.ok, true);
    assert.equal(res.aiPatchStatus, 'applied');
    assertBoardValid(res.compiledBoardDoc, schema, 'move-only delta doc');
    assert.equal(res.compiledBoardDoc.layers.suggested.filter((el) => el.kind === 'arrow').length, 1);
    assert.equal(
      res.compiledBoardDoc.layers.sightlines.filter((el) => el.patch_source === 'ai_delta').length,
      0,
      'move_friendly alone must NOT synthesize auto-FOV cones'
    );
    assert.equal(res.compiledBoardDoc.layers.sightlines.length, before.layers.sightlines.length);
    pass('4. move_friendly alone emits zero auto-FOV cones', `sightlines=${res.compiledBoardDoc.layers.sightlines.length}`);
  }

  // 5. Partial & fully rejected patches keep opponents and world state locked
  {
    const before = makeNukeR6FrozenBefore();
    const partialRes = applyDeltaPatchToFrozenScene({
      groundedBefore: before,
      deltaPatch: {
        strategy_choice: 'combined_friendly_fix',
        patches: [
          {
            op: 'move_friendly',
            player_id: 'steam:76561199026709796', // locked opponent!
            display_name: 'shurdaslakt',
            to: { x: 400, y: 400 },
            level: 'upper',
            reason: 'Illegal enemy move',
          },
          {
            op: 'use_owned_utility',
            player_id: 'steam:76561199571071007', // no molotov!
            display_name: 'Cpt.Benny14',
            grenade: 'molotov',
            to: { x: 515, y: 545 },
            throw_style: 'stand',
            level: 'upper',
            reason: 'Illegal unowned molotov',
          },
          {
            op: 'hold_timing',
            player_id: 'steam:76561198888888888',
            display_name: 'MateTrader',
            wait_sec: 0.8,
            reason: 'Valid timing hold',
          },
        ],
      },
      nowIso,
    });
    assert.equal(partialRes.ok, false);
    assert.equal(partialRes.aiPatchStatus, 'partial');
    assert.equal(partialRes.acceptedPatches.length, 1);
    assert.equal(partialRes.rejectedReasons.length, 2);
    assert.ok(partialRes.rejectedReasons.some((r) => r.errorCode === 'LOCKED_OPPONENT_VIOLATION'));
    assert.ok(partialRes.rejectedReasons.some((r) => r.errorCode === 'UTILITY_NOT_IN_INVENTORY'));
    const oppAfter = partialRes.compiledBoardDoc.layers.suggested.find((el) => el.display_name === 'shurdaslakt');
    assert.equal(oppAfter.x, 526.3);
    assert.equal(oppAfter.y, 560.7);
    assert.equal(oppAfter.locked, true);
    assertBoardValid(partialRes.compiledBoardDoc, schema, 'partial delta doc');
    pass('5. Partial patch rejects enemy move + unowned molotov & preserves locks', `rejected=${partialRes.rejectedReasons.length}`);

    const rejectedRes = applyDeltaPatchToFrozenScene({
      groundedBefore: before,
      deltaPatch: {
        strategy_choice: 'prevent_victim_death',
        patches: [
          {
            op: 'move_friendly',
            player_id: 'steam:76561199026709796',
            display_name: 'shurdaslakt',
            to: { x: 400, y: 400 },
            level: 'upper',
            reason: 'Illegal enemy move only',
          },
        ],
      },
      nowIso,
    });
    assert.equal(rejectedRes.ok, false);
    assert.equal(rejectedRes.aiPatchStatus, 'rejected');
    assert.equal(rejectedRes.acceptedPatches.length, 0);
    assert.equal(rejectedRes.compiledBoardDoc.layers.suggested.filter((el) => el.kind === 'arrow').length, 0);
    pass('6. All-invalid patch yields aiPatchStatus=rejected with zero arrows', `status=${rejectedRes.aiPatchStatus}`);
  }

  // 6. Carried bomb follows moved carrier; dropped bomb stays locked
  {
    const beforeCarried = makeNukeR6FrozenBefore({ bombState: 'carried', carrierIsVictim: true });
    const carriedRes = applyDeltaPatchToFrozenScene({
      groundedBefore: beforeCarried,
      deltaPatch: {
        strategy_choice: 'prevent_victim_death',
        patches: [
          {
            op: 'move_friendly',
            player_id: 'steam:76561199571071007',
            display_name: 'Cpt.Benny14',
            to: { x: 462, y: 498 },
            level: 'upper',
            reason: 'Fall back with bomb',
          },
        ],
      },
      nowIso,
    });
    assert.equal(carriedRes.ok, true);
    const victimAfter = carriedRes.compiledBoardDoc.layers.suggested.find((el) => el.display_name === 'Cpt.Benny14');
    const bombAfter = carriedRes.compiledBoardDoc.layers.suggested.find((el) => el.kind === 'bomb');
    assert.ok(victimAfter && bombAfter);
    assert.equal(bombAfter.x, victimAfter.x, 'Carried bomb must follow moved carrier X');
    assert.equal(bombAfter.y, victimAfter.y, 'Carried bomb must follow moved carrier Y');
    assert.equal(bombAfter.state, 'carried');
    assertBoardValid(carriedRes.compiledBoardDoc, schema, 'carried bomb delta doc');
    pass('7. Carried bomb tracks moved carrier cleanly', `bomb=(${bombAfter.x},${bombAfter.y})`);
  }

  if (!quiet) {
    console.log(`\nPASSED: ${checks.length}/${checks.length} v8.2 Delta Compiler checks\n`);
  }
  return { ok: true, passed: checks.length, checks };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runV82DeltaCompilerTests();
}
