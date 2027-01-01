#!/usr/bin/env node
/**
 * MatchMind CS2 — v8.0 Phase 3 Action 3.3.1
 * Comprehensive Contract Suite for Semantic Strat Compiler (`strat-compiler.js`):
 *   1. Zero-coordinate compilation from grounded `Before` + `callout-catalog.js`
 *   2. `move_player` A* pathfinding + `step_order`, `reason`, `callout_anchor`
 *   3. `throw_utility` -> `utility_vector` with `throw_style`, `phase`, `inventory_check`
 *   4. `hold_angle` exact `angle_deg` from `atCallout -> aimAtCallout`
 *   5. Deterministic `Before` injection from `sourceAnchor` preserving `T` & `CT` sides
 *   6. Multi-level `de_nuke` (`lower` deck) without hardcoding `upper`
 *   7. Structured `rejectedReasons[]` for `OFF_MAP_VOID`, `UTILITY_NOT_IN_INVENTORY`, `UNKNOWN_CALLOUT` & `next_round_template`
 *   8. `solo_pro` club-leak blocking via `ownership-guard.js` (`sourceAnchor` + summaries + `actions[]`)
 *   9. Backward compatibility with legacy `elements[]` format
 *
 * Run standalone: node demo-extractor/tests/v8_strat_compiler_test.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  STRAT_COMPILER_VERSION,
  compileStratDiagramToolCall,
  enrichCompiledSuggestedScene,
  resolveSemanticActionsToRawElements,
} from '../../server/services/ai-tools/strat-compiler.js';
import {
  resolveCalloutAnchor,
  resolveAngleDegBetweenPoints,
} from '../../server/services/ai-tools/callout-catalog.js';
import { doesSegmentCrossBlockingWall } from '../../server/services/ai-tools/spatial-validator.js';
import {
  resolveCoachSpacePolicy,
  validateCoachActionOwnershipAndScope,
} from '../../server/services/ai-tools/ownership-guard.js';
import { validateCoachToolCall } from '../../server/services/ai-tools/registry.js';
import {
  STRAT_SCHEMA_V2_VERSION,
  validateStratSemanticInvariants,
} from '../strat_schema_v2.mjs';
import {
  STRAT_SCHEMA_V2_PATH,
  validateStratDocumentV2OrV1,
} from './strat_schema_v2_test.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function makeLiveMirageContext(inventory = { has_smoke: true, has_flash: true, source: 'snapshot' }) {
  return {
    matchId: 'match_v8_mirage_1',
    mapSlug: 'mirage',
    roundNumber: 7,
    tick: 4200,
    sec: 65,
    focusPlayerId: 'p_focus',
    sceneSnapshot: {
      hasRealSnapshot: true,
      mapSlug: 'mirage',
      roundNumber: 7,
      tick: 4200,
      sec: 65,
      level: 'upper',
      focusPlayer: {
        playerId: 'p_focus',
        displayName: 'FocusT',
        side: 'T',
        radarX: 520,
        radarY: 480,
        level: 'upper',
        hp: 100,
        yawDeg: 180,
        activeWeapon: 'ak47',
        inventory,
      },
      players: [
        {
          playerId: 'p_mate',
          displayName: 'MateT',
          side: 'T',
          radarX: 470,
          radarY: 520,
          level: 'upper',
          hp: 85,
          yawDeg: 160,
        },
        {
          playerId: 'p_ct1',
          displayName: 'AnchorCT',
          side: 'CT',
          radarX: 350,
          radarY: 310,
          level: 'upper',
          hp: 100,
          yawDeg: 0,
        },
      ],
    },
  };
}

export function runV8StratCompilerTests({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const schema = JSON.parse(fs.readFileSync(STRAT_SCHEMA_V2_PATH, 'utf8'));
  const checks = [];
  const pass = (name, detail = '') => {
    checks.push({ name, detail });
    log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  if (!quiet) console.log(`\n=== MatchMind CS2 v8.0 — Strat Compiler Contract Suite (${STRAT_COMPILER_VERSION}) ===`);

  const nowIso = '2026-12-31T12:00:00.000Z';

  // 1. Zero-coordinate compilation (from Before + toCallout only)
  {
    const res = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'mirage',
        side: 'T',
        mode: 'live_snapshot',
        title: 'Zero Coord Mid Control',
        problemSummary: 'T entry stalled near Mid without smoke cover.',
        correctionSummary: 'Move focus T1 to Top Mid from live snapshot position.',
        expectedOutcome: 'Gain safe early Mid pressure.',
        sourceAnchor: { matchId: 'match_v8_mirage_1', roundNumber: 7, tick: 4200, sec: 65, focusPlayerId: 'p_focus' },
        actions: [
          {
            kind: 'move_player',
            actorLabel: 'T1',
            toCallout: 'Top Mid',
            reason: 'Take Top Mid control directly from the current live snapshot position.',
          },
        ],
      },
      coachSceneContext: makeLiveMirageContext(),
      nowIso,
    });
    assert.equal(res.ok, true);
    assert.equal(res.needsCorrection, false);
    assert.equal(res.status, 'compiled');
    assert.equal(res.compiledBoardDoc.schema_version, STRAT_SCHEMA_V2_VERSION);
    assert.equal(res.compiledBoardDoc.is_coach_draft, true);
    assert.equal(res.compiledBoardDoc.coaching_summary.grounding_mode, 'demo_snapshot');
    assert.deepEqual(validateStratSemanticInvariants(res.compiledBoardDoc), []);
    assert.deepEqual(validateStratDocumentV2OrV1(res.compiledBoardDoc, schema), []);
    pass('1. Zero-coordinate compilation from grounded Before + callout-catalog verified');
  }

  // 2. move_player produces A* route + step_order + reason + callout_anchor
  {
    const res = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'mirage',
        side: 'T',
        mode: 'next_round_template',
        title: 'A* Route Test',
        problemSummary: 'Direct line crossed walls in legacy mode.',
        correctionSummary: 'Route cleanly via A* navigation graph.',
        actions: [
          {
            step: 2,
            kind: 'move_player',
            actorLabel: 'T1',
            fromCallout: 'T Spawn',
            toCallout: 'A Site',
            phase: 'phase_2',
            reason: 'Scale along walkable ramp corridor into A Site without wall clipping.',
          },
        ],
      },
      nowIso,
    });
    assert.equal(res.ok, true);
    assert.ok(res.groundingReport.astar_routed_count >= 1, 'Expected at least 1 A* routed move');
    const arrow = res.compiledBoardDoc.layers.suggested.find((e) => e.kind === 'arrow');
    assert.ok(arrow, 'Arrow element missing in suggested layer');
    assert.ok(arrow.points.length >= 2, 'Arrow must contain >=2 points');
    assert.ok(arrow.points.every((pt) => Object.keys(pt).sort().join(',') === 'x,y'), 'Arrow points must only contain x,y');
    assert.equal(arrow.step_order, 2);
    assert.ok(arrow.reason.includes('walkable ramp'));
    assert.ok(typeof arrow.callout_anchor === 'string' && arrow.callout_anchor.length > 0);
    assert.equal(arrow.phase, 'phase_2');
    assert.deepEqual(validateStratDocumentV2OrV1(res.compiledBoardDoc, schema), []);
    pass('2. move_player A* routing, RDP points & step_order/reason/callout_anchor verified', `pts=${arrow.points.length}`);
  }

  // 3. throw_utility -> utility_vector with throw_style, phase & verified inventory_check
  {
    const res = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'mirage',
        side: 'T',
        mode: 'live_snapshot',
        title: 'Window Smoke Vector',
        problemSummary: 'Mid peeking exposed to Window AWP.',
        correctionSummary: 'Throw verified jumpthrow smoke to Mid Window.',
        sourceAnchor: { matchId: 'match_v8_mirage_1', roundNumber: 7, tick: 4200, sec: 65, focusPlayerId: 'p_focus' },
        actions: [
          {
            step: 1,
            kind: 'throw_utility',
            actorLabel: 'T1',
            grenade: 'smoke',
            throwStyle: 'jumpthrow',
            phase: 'phase_1',
            fromCallout: 'T Spawn',
            toCallout: 'Mid Window',
            reason: 'Block Window sniper line before T teammates cross toward Catwalk.',
          },
        ],
      },
      coachSceneContext: makeLiveMirageContext({ has_smoke: true, has_flash: false, source: 'snapshot' }),
      nowIso,
    });
    assert.equal(res.ok, true);
    const uv = res.compiledBoardDoc.layers.utility.find((e) => e.kind === 'utility_vector');
    assert.ok(uv, 'utility_vector missing');
    assert.equal(uv.grenade, 'smoke');
    assert.equal(uv.throw_style, 'jumpthrow');
    assert.equal(uv.phase, 'phase_1');
    assert.equal(uv.inventory_check, 'verified');
    assert.equal(uv.step_order, 1);
    assert.equal(res.coachingSummary.inventory_check, 'verified');
    assert.deepEqual(validateStratDocumentV2OrV1(res.compiledBoardDoc, schema), []);
    pass('3. throw_utility -> utility_vector (throw_style, phase, verified inventory_check) verified');
  }

  // 4. hold_angle computes exact angle_deg from atCallout -> aimAtCallout
  {
    const fromAnchor = resolveCalloutAnchor('de_mirage', 'Top Mid', 'upper');
    const toAnchor = resolveCalloutAnchor('de_mirage', 'Connector', 'upper');
    assert.ok(fromAnchor && toAnchor, 'Expected mirage callout anchors');
    const expectedAngle = resolveAngleDegBetweenPoints(
      { x: fromAnchor.radarX, y: fromAnchor.radarY },
      { x: toAnchor.radarX, y: toAnchor.radarY }
    );

    const res = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'mirage',
        side: 'T',
        mode: 'next_round_template',
        title: 'Mid Angle Discipline',
        problemSummary: 'Flank left open from Connector.',
        correctionSummary: 'Hold Connector angle from Top Mid.',
        actions: [
          {
            step: 3,
            kind: 'hold_angle',
            actorLabel: 'T2',
            atCallout: 'Top Mid',
            aimAtCallout: 'Connector',
            fovDeg: 40,
            reason: 'Prevent aggressive CT swing from Connector during Catwalk push.',
          },
        ],
      },
      nowIso,
    });
    assert.equal(res.ok, true);
    const cone = res.compiledBoardDoc.layers.sightlines.find((e) => e.kind === 'sightline_cone');
    assert.ok(cone, 'sightline_cone missing');
    assert.equal(cone.angle_deg, expectedAngle);
    assert.equal(cone.fov_deg, 40);
    assert.equal(cone.step_order, 3);
    assert.deepEqual(validateStratDocumentV2OrV1(res.compiledBoardDoc, schema), []);
    pass('4. hold_angle exact angle_deg computation verified', `angle=${expectedAngle}`);
  }

  // 5. Deterministic Before injection preserves both T and CT sides
  {
    const res = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'mirage',
        side: 'T',
        mode: 'live_snapshot',
        title: 'Before Sides Check',
        problemSummary: 'Ensure grounded Before scene injects both teams.',
        correctionSummary: 'Add timing cue after Before injection.',
        sourceAnchor: { matchId: 'match_v8_mirage_1', roundNumber: 7, tick: 4200, sec: 65, focusPlayerId: 'p_focus' },
        actions: [
          {
            kind: 'place_marker',
            markerKind: 'timing_marker',
            atCallout: 'Catwalk',
            label: 'Go 1:05',
            reason: 'Coordinate entry timing once Window smoke opens mid control.',
          },
        ],
      },
      coachSceneContext: makeLiveMirageContext(),
      nowIso,
    });
    assert.equal(res.ok, true);
    const actualTokens = res.compiledBoardDoc.layers.actual.filter((e) => e.kind === 'token');
    assert.equal(actualTokens.length, 3);
    assert.ok(actualTokens.some((t) => t.side === 'T'), 'T side missing in actual layer');
    assert.ok(actualTokens.some((t) => t.side === 'CT'), 'CT side missing in actual layer');
    assert.equal(res.compiledBoardDoc.compare_mode, 'overlay');
    assert.equal(res.compiledBoardDoc.source_context.roundNumber, 7);
    assert.deepEqual(validateStratDocumentV2OrV1(res.compiledBoardDoc, schema), []);
    pass('5. Deterministic Before injection preserves T & CT players and source_context');
  }

  // 6. Multi-level de_nuke lower deck preserved (never hardcoded to upper)
  {
    const res = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'nuke',
        side: 'T',
        mode: 'next_round_template',
        level: 'lower',
        title: 'Nuke Lower Split',
        problemSummary: 'Lower ramp approach lacked structured plan.',
        correctionSummary: 'Advance along lower deck from Ramp Lower to B Site.',
        actions: [
          {
            kind: 'move_player',
            actorLabel: 'T1',
            level: 'lower',
            fromCallout: 'Ramp Lower',
            toCallout: 'B Site',
            reason: 'Pressure B bombsite strictly along the lower deck corridor.',
          },
        ],
      },
      nowIso,
    });
    assert.equal(res.ok, true);
    assert.equal(res.compiledBoardDoc.level, 'lower');
    assert.equal(res.compiledBoardDoc.layers.suggested[0].level, 'lower');
    assert.deepEqual(validateStratDocumentV2OrV1(res.compiledBoardDoc, schema), []);
    pass('6. Multi-level de_nuke lower deck preserved without upper hardcoding');
  }

  // 7. rejectedReasons[] for OFF_MAP_VOID, UTILITY_NOT_IN_INVENTORY, UNKNOWN_CALLOUT & next_round_template
  {
    const badRes = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'mirage',
        side: 'T',
        mode: 'live_snapshot',
        title: 'Rejections Matrix',
        problemSummary: 'Validate deterministic rejections for invalid proposals.',
        correctionSummary: 'Emit structured rejectedReasons for self-correction loop.',
        sourceAnchor: { matchId: 'match_v8_mirage_1', roundNumber: 7, tick: 4200, sec: 65, focusPlayerId: 'p_focus' },
        actions: [
          {
            kind: 'move_player',
            actorLabel: 'T3',
            fromX: 5,
            fromY: 5,
            toCallout: 'Top Mid',
            reason: 'Origin is off-map void and must trigger OFF_MAP_VOID.',
          },
          {
            kind: 'throw_utility',
            actorLabel: 'T1',
            grenade: 'smoke',
            fromCallout: 'T Spawn',
            toCallout: 'Mid Window',
            reason: 'No smoke in inventory so must trigger UTILITY_NOT_IN_INVENTORY.',
          },
          {
            kind: 'move_player',
            actorLabel: 'T2',
            toCallout: 'UnknownZone999',
            reason: 'Non-existent callout must trigger UNKNOWN_CALLOUT.',
          },
        ],
      },
      coachSceneContext: makeLiveMirageContext({ has_smoke: false, has_flash: false, source: 'snapshot' }),
      nowIso,
    });
    assert.equal(badRes.ok, false);
    assert.equal(badRes.needsCorrection, true);
    const codes = badRes.rejectedReasons.map((r) => r.errorCode);
    assert.ok(codes.includes('OFF_MAP_VOID'), `Missing OFF_MAP_VOID in ${codes.join(',')}`);
    assert.ok(codes.includes('UTILITY_NOT_IN_INVENTORY'), `Missing UTILITY_NOT_IN_INVENTORY in ${codes.join(',')}`);
    assert.ok(codes.includes('UNKNOWN_CALLOUT'), `Missing UNKNOWN_CALLOUT in ${codes.join(',')}`);

    const tplRes = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'mirage',
        side: 'T',
        mode: 'next_round_template',
        title: 'Template Buy Smoke',
        problemSummary: 'Focus player lacks smoke right now.',
        correctionSummary: 'Suggest buying smoke on the next gun round.',
        sourceAnchor: { matchId: 'match_v8_mirage_1', roundNumber: 7, tick: 4200, sec: 65, focusPlayerId: 'p_focus' },
        actions: [
          {
            kind: 'throw_utility',
            actorLabel: 'T1',
            grenade: 'smoke',
            fromCallout: 'T Spawn',
            toCallout: 'Mid Window',
            reason: 'Allowed as next_round_template with template_requires_buy.',
          },
        ],
      },
      coachSceneContext: makeLiveMirageContext({ has_smoke: false, has_flash: false, source: 'snapshot' }),
      nowIso,
    });
    assert.equal(tplRes.ok, false);
    assert.equal(tplRes.needsCorrection, true);
    assert.ok(tplRes.rejectedReasons.some((r) => r.errorCode === 'UTILITY_NOT_IN_INVENTORY'));
    assert.equal(tplRes.warnings.includes('TEMPLATE_REQUIRES_BUY'), false);
    assert.ok(tplRes.warnings.includes('UTILITY_NOT_IN_INVENTORY'));
    assert.equal(
      (tplRes.compiledBoardDoc?.layers?.utility || []).filter((u) => u.grenade === 'smoke').length,
      0
    );
    assert.ok(tplRes.groundingReport?.inventory_note, 'grounded rejection must emit honest inventory_note');
    pass('7. rejectedReasons[] (OFF_MAP_VOID, UTILITY_NOT_IN_INVENTORY, UNKNOWN_CALLOUT) & grounded template_requires_buy block verified');
  }

  // 8. solo_pro club-leak blocking via ownership-guard.js
  {
    const soloPolicy = resolveCoachSpacePolicy({ role: 'public_user', isLobbyMember: false, player: { id: 'fb_99' } }, 'personal');
    const validated = validateCoachToolCall({
      name: 'draw_strat_diagram',
      arguments: {
        mapSlug: 'mirage',
        side: 'T',
        title: 'Solo Strat',
        problemSummary: 'مشابه اشتباه تیم بهاره در مید.',
        correctionSummary: 'اسموک بزنید و وارد شوید.',
        actions: [
          {
            step: 1,
            side: 'T',
            kind: 'move_player',
            actorLabel: 'T1',
            fromCallout: 'T Spawn',
            toCallout: 'Top Mid',
            reason: 'Follow structured solo entry timing cleanly.',
          },
        ],
      },
    });
    assert.equal(validated.ok, true);
    const guardRes = validateCoachActionOwnershipAndScope(validated, { spacePolicy: soloPolicy });
    assert.equal(guardRes.ok, false);
    assert.equal(guardRes.errorCode, 'CLUB_LEAK_BLOCKED');
    assert.equal(guardRes.details.field, 'problemSummary');
    pass('8. solo_pro club-leak blocking verified via registry + ownership-guard');
  }

  // 9. Backward compatibility with legacy elements[] + raw resolver check
  {
    const res = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'mirage',
        side: 'T',
        title: 'Legacy Elements Strat',
        elements: [
          { type: 'smoke', x: 500, y: 500, label: 'Mid' },
          { type: 'arrow', x: 480, y: 510, x2: 520, y2: 500 },
        ],
      },
      nowIso,
    });
    assert.equal(res.ok, true);
    assert.equal(res.compiledBoardDoc.layers.suggested.length, 2);
    assert.deepEqual(validateStratDocumentV2OrV1(res.compiledBoardDoc, schema), []);

    const zeroAngleCheck = resolveSemanticActionsToRawElements({
      toolArgs: {
        mapSlug: 'mirage',
        side: 'T',
        actions: [
          { kind: 'hold_angle', actorLabel: 'T1', atCallout: 'Top Mid', aimAtCallout: 'Top Mid', reason: 'Same spot cannot form valid angle.' },
        ],
      },
    });
    assert.equal(zeroAngleCheck.ok, false);
    assert.equal(zeroAngleCheck.unresolvedActions[0].errorCode, 'ZERO_LENGTH_SIGHTLINE');
    pass('9. Legacy elements[] backward compatibility & ZERO_LENGTH_SIGHTLINE rejection verified');
  }

  // 10. v8.1 Action 8.1.7 — Unified enrichCompiledSuggestedScene Delta-on-Before inside strat-compiler.js
  {
    const nukeDeepR6 = {
      coordinate_system: { map_name: 'de_nuke', quantization_game_units: 1 },
      replay_asset: { tickrate: 64 },
      players: [
        { player_id: 'steam:benny', display_name: 'Cpt.Benny14', side: 'T' },
        { player_id: 'steam:mate', display_name: 'NearMate', side: 'T' },
        { player_id: 'steam:shurd', display_name: 'shurdaslakt', side: 'CT' },
      ],
      rounds: [{
        round_number: 6,
        boundaries: { live_start_tick: 41000 },
        events: [{
          type: 'kill',
          tick: 43196,
          actor_id: 'steam:shurd',
          side: 'CT',
          position: { x: 350, y: -1100, z: -415 },
          target_ids: ['steam:benny'],
          target_position: { x: 250, y: -1150, z: -415 },
          data: {
            attacker_side: 'CT',
            victim_side: 'T',
            support_teammate_ids: ['steam:mate'],
            teammate_utility_by_id: { 'steam:mate': ['weapon_smokegrenade'] },
            death_inventory: ['weapon_molotov'],
          },
        }],
      }],
    };
    const incidentFrame = {
      mapName: 'de_nuke',
      roundNumber: 6,
      anchorTick: 43196,
      tickrate: 64,
      players: [
        { player_id: 'steam:benny', name: 'Cpt.Benny14', side: 'T', frames: [{ tick: 43192, x: 250, y: -1150, z: -415, yaw: 30, health: 100, alive: true, active_weapon: 'ak47' }] },
        { player_id: 'steam:mate', name: 'NearMate', side: 'T', frames: [{ tick: 43196, x: 80, y: -1040, z: -415, yaw: 15, health: 100, alive: true, active_weapon: 'ak47' }] },
        { player_id: 'steam:shurd', name: 'shurdaslakt', side: 'CT', frames: [{ tick: 43196, x: 350, y: -1100, z: -415, yaw: -140, health: 80, alive: true, active_weapon: 'm4a1_silencer' }] },
      ],
    };

    const res = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'nuke',
        side: 'T',
        title: 'Nuke R6 Delta',
        problemSummary: 'Untraded death in Trophy',
        correctionSummary: 'Move T2 closer for instant trade',
        sourceAnchor: { roundNumber: 6, tick: 43196, focusPlayerId: 'steam:benny' },
        actions: [
          {
            step: 1,
            side: 'T',
            kind: 'move_player',
            actorLabel: 'T2',
            fromCallout: 'Radio',
            toCallout: 'Trophy',
            reason: 'Close trade spacing in Trophy.',
          },
        ],
      },
      deepDoc: nukeDeepR6,
      incidentFrame,
      nowIso,
    });

    assert.ok(res.compiledBoardDoc, 'compiledBoardDoc must be generated');
    const actualToks = res.compiledBoardDoc.layers.actual.filter((el) => el.kind === 'token');
    const sugToks = res.compiledBoardDoc.layers.suggested.filter((el) => el.kind === 'token');
    assert.equal(actualToks.length, 3);
    assert.equal(sugToks.length, 3, 'After layer must carry all involved Before players (never 0 tokens)');

    const beforeT2 = actualToks.find((t) => t.display_name === 'NearMate');
    const afterT2 = sugToks.find((t) => t.display_name === 'NearMate');
    const beforeCT = actualToks.find((t) => t.display_name === 'shurdaslakt');
    const afterCT = sugToks.find((t) => t.display_name === 'shurdaslakt');
    assert.ok(afterT2 && afterCT);
    assert.equal(afterT2.actor_id, beforeT2.actor_id);
    assert.equal(afterT2.role_tag, beforeT2.role_tag);
    assert.equal(afterT2.inventory?.has_smoke, true);
    assert.notDeepEqual({ x: afterT2.x, y: afterT2.y }, { x: beforeT2.x, y: beforeT2.y }, 'Moved player T2 must reflect new After position');
    assert.equal(afterCT.x, beforeCT.x, 'Stationary killer CT1 must stay at Before position');
    assert.equal(afterCT.y, beforeCT.y);
    assert.equal(afterCT.side, 'CT');
    assert.equal(afterCT.role_tag, 'killer');

    // Schema validity + idempotency
    assert.deepEqual(validateStratDocumentV2OrV1(res.compiledBoardDoc, schema), []);
    const twice = enrichCompiledSuggestedScene(res.compiledBoardDoc, []);
    assert.equal(twice.layers.suggested.filter((el) => el.kind === 'token').length, 3, 'enrichCompiledSuggestedScene must be idempotent');
    pass('10. v8.1 unified Delta-on-Before enrichCompiledSuggestedScene preserves all players, identity & idempotency');
  }

  // 11. v8.1 Action 8.1.8 — End-to-end Strict Actual-Inventory-Only Guard (T2 missing flash + legacy victim_only + fa/en note)
  {
    const baseDeep = {
      coordinate_system: { map_name: 'de_nuke', quantization_game_units: 1 },
      replay_asset: { tickrate: 64 },
      players: [
        { player_id: 'steam:benny', display_name: 'Cpt.Benny14', side: 'T' },
        { player_id: 'steam:mate', display_name: 'NearMate', side: 'T' },
        { player_id: 'steam:shurd', display_name: 'shurdaslakt', side: 'CT' },
      ],
      rounds: [{
        round_number: 6,
        boundaries: { live_start_tick: 41000 },
        events: [{
          type: 'kill',
          tick: 43196,
          actor_id: 'steam:shurd',
          side: 'CT',
          position: { x: 350, y: -1100, z: -415 },
          target_ids: ['steam:benny'],
          target_position: { x: 250, y: -1150, z: -415 },
          data: {
            attacker_side: 'CT',
            victim_side: 'T',
            support_teammate_ids: ['steam:mate'],
            teammate_utility_by_id: { 'steam:mate': ['weapon_smokegrenade'] },
            death_inventory: ['weapon_molotov'],
          },
        }],
      }],
    };
    const incFrame = {
      mapName: 'de_nuke',
      roundNumber: 6,
      anchorTick: 43196,
      tickrate: 64,
      players: [
        { player_id: 'steam:benny', name: 'Cpt.Benny14', side: 'T', frames: [{ tick: 43192, x: 250, y: -1150, z: -415, yaw: 30, health: 100, alive: true, active_weapon: 'ak47' }] },
        { player_id: 'steam:mate', name: 'NearMate', side: 'T', frames: [{ tick: 43196, x: 80, y: -1040, z: -415, yaw: 15, health: 100, alive: true, active_weapon: 'ak47' }] },
        { player_id: 'steam:shurd', name: 'shurdaslakt', side: 'CT', frames: [{ tick: 43196, x: 350, y: -1100, z: -415, yaw: -140, health: 80, alive: true, active_weapon: 'm4a1_silencer' }] },
      ],
    };

    // Case A: T2 (NearMate) has smoke only, NO flash -> flash MUST be rejected, no flash utility_vector emitted
    const missingFlashRes = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'nuke',
        side: 'T',
        title: 'Nuke R6 Flash Check',
        sourceAnchor: { roundNumber: 6, tick: 43196, focusPlayerId: 'steam:benny' },
        actions: [
          {
            step: 1,
            side: 'T',
            kind: 'move_player',
            actorLabel: 'T2',
            fromCallout: 'Radio',
            toCallout: 'Trophy',
            reason: 'Close trade spacing in Trophy.',
          },
          {
            step: 2,
            side: 'T',
            kind: 'throw_utility',
            actorLabel: 'T2',
            grenade: 'flash',
            fromCallout: 'Radio',
            toCallout: 'Trophy',
            reason: 'Attempted flash that T2 does not hold.',
          },
        ],
      },
      deepDoc: baseDeep,
      incidentFrame: incFrame,
      locale: 'en',
      nowIso,
    });
    assert.equal(missingFlashRes.ok, false);
    assert.equal(missingFlashRes.needsCorrection, true);
    assert.ok(
      missingFlashRes.rejectedReasons.some((r) => r.errorCode === 'UTILITY_NOT_IN_INVENTORY' || r.errorCode === 'UTILITY_INVENTORY_UNVERIFIED_BLOCKED'),
      `Expected inventory block, got ${missingFlashRes.rejectedReasons.map((r) => r.errorCode).join(',')}`
    );
    assert.equal(
      (missingFlashRes.compiledBoardDoc?.layers?.utility || []).filter((u) => u.grenade === 'flash').length,
      0,
      'Must emit zero flash utility_vector in layers.utility'
    );
    assert.equal(
      (missingFlashRes.compiledBoardDoc?.layers?.suggested || []).filter((el) => el.kind === 'flash').length,
      0,
      'Must emit zero flash stamps in layers.suggested'
    );
    assert.ok(missingFlashRes.groundingReport?.inventory_note, 'Must set English grounding_report.inventory_note');
    assert.equal(/[\u0600-\u06FF]/.test(missingFlashRes.groundingReport.inventory_note), false, 'English inventory_note must have zero Persian chars');

    // Case B: Legacy victim_only deepDoc without teammate_utility_by_id -> T2 flash blocked with UTILITY_INVENTORY_UNVERIFIED_BLOCKED
    const victimOnlyDeep = JSON.parse(JSON.stringify(baseDeep));
    delete victimOnlyDeep.rounds[0].events[0].data.teammate_utility_by_id;
    const legacyRes = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'nuke',
        side: 'T',
        title: 'Nuke R6 Legacy Victim-Only',
        sourceAnchor: { roundNumber: 6, tick: 43196, focusPlayerId: 'steam:benny' },
        actions: [
          {
            step: 1,
            side: 'T',
            kind: 'throw_utility',
            actorLabel: 'T2',
            grenade: 'flash',
            fromCallout: 'Radio',
            toCallout: 'Trophy',
            reason: 'Unverified teammate flash on legacy victim_only demo.',
          },
        ],
      },
      deepDoc: victimOnlyDeep,
      incidentFrame: incFrame,
      locale: 'fa',
      nowIso,
    });
    assert.equal(legacyRes.ok, false);
    assert.ok(
      legacyRes.rejectedReasons.some((r) => r.errorCode === 'UTILITY_INVENTORY_UNVERIFIED_BLOCKED'),
      `Expected UTILITY_INVENTORY_UNVERIFIED_BLOCKED, got ${legacyRes.rejectedReasons.map((r) => r.errorCode).join(',')}`
    );
    assert.equal((legacyRes.compiledBoardDoc?.layers?.utility || []).filter((u) => u.grenade === 'flash').length, 0);
    assert.ok(legacyRes.groundingReport?.inventory_note, 'Must emit Persian grounding_report.inventory_note');
    assert.ok(/[\u0600-\u06FF]/.test(legacyRes.groundingReport.inventory_note), 'Persian inventory_note must be in Persian');

    pass('11. v8.1 Action 8.1.8 end-to-end: T2 missing flash & legacy victim_only blocked with fa/en inventory_note');
  }

  // 12. v8.1 Action 8.1.9 — Threat-targeted hold_angle (Nuke R6 DoD), chokePointId, A* redirection & zero wall-cutting move arrows
  {
    const nukeDeepR6 = {
      coordinate_system: { map_name: 'de_nuke', quantization_game_units: 1 },
      replay_asset: { tickrate: 64 },
      players: [
        { player_id: 'steam:benny', display_name: 'Cpt.Benny14', side: 'T' },
        { player_id: 'steam:mate', display_name: 'NearMate', side: 'T' },
        { player_id: 'steam:shurd', display_name: 'shurdaslakt', side: 'CT' },
      ],
      rounds: [{
        round_number: 6,
        boundaries: { live_start_tick: 41000 },
        events: [{
          type: 'kill',
          tick: 43196,
          actor_id: 'steam:shurd',
          side: 'CT',
          position: { x: 231.1, y: -1037.9, z: -415 },
          target_ids: ['steam:benny'],
          target_position: { x: -150.4, y: -645.9, z: -415 },
          data: {
            attacker_side: 'CT',
            victim_side: 'T',
            support_teammate_ids: ['steam:mate'],
            teammate_utility_by_id: { 'steam:mate': [] },
            death_inventory: [],
          },
        }],
      }],
    };
    const incFrame = {
      mapName: 'de_nuke',
      roundNumber: 6,
      anchorTick: 43196,
      tickrate: 64,
      players: [
        { player_id: 'steam:benny', name: 'Cpt.Benny14', side: 'T', frames: [{ tick: 43192, x: -150.4, y: -645.9, z: -415, yaw: 30, health: 100, alive: true, active_weapon: 'ak47' }] },
        { player_id: 'steam:mate', name: 'NearMate', side: 'T', frames: [{ tick: 43196, x: -58, y: -368, z: -415, yaw: 15, health: 100, alive: true, active_weapon: 'ak47' }] },
        { player_id: 'steam:shurd', name: 'shurdaslakt', side: 'CT', frames: [{ tick: 43196, x: 231.1, y: -1037.9, z: -415, yaw: -140, health: 80, alive: true, active_weapon: 'm4a1_silencer' }] },
      ],
    };

    // 12a. Bare aimAtCallout ("A Site") without targetActorId / chokePointId MUST be rejected on grounded scene
    const blindRes = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'nuke',
        side: 'T',
        title: 'Nuke R6 Blind Site Hold',
        sourceAnchor: { roundNumber: 6, tick: 43196, focusPlayerId: 'steam:benny' },
        actions: [
          {
            step: 1,
            side: 'T',
            kind: 'hold_angle',
            actorLabel: 'T1',
            atCallout: 'Trophy',
            aimAtCallout: 'A Site',
            reason: 'Blindly aiming at static A Site center must be rejected.',
          },
        ],
      },
      deepDoc: nukeDeepR6,
      incidentFrame: incFrame,
      nowIso,
    });
    assert.equal(blindRes.ok, false);
    assert.equal(blindRes.needsCorrection, true);
    assert.ok(
      blindRes.rejectedReasons.some((r) => r.errorCode === 'HOLD_ANGLE_TARGET_REQUIRED'),
      `Expected HOLD_ANGLE_TARGET_REQUIRED, got ${blindRes.rejectedReasons.map((r) => r.errorCode).join(',')}`
    );

    // 12b. Registry validates targetActorId & chokePointId; compiler aims at shurdaslakt (NOT static A Site center!)
    const regCheck = validateCoachToolCall({
      name: 'draw_strat_diagram',
      arguments: {
        mapSlug: 'nuke',
        side: 'T',
        title: 'Nuke R6 Threat Hold',
        problemSummary: 'Trophy player exposed without trade spacing.',
        correctionSummary: 'Move T2 closer and hold shurdaslakt Squeaky angle.',
        sourceAnchor: { matchId: 'match_nuke_r6', roundNumber: 6, tick: 43196, focusPlayerId: 'steam:benny' },
        actions: [
          {
            step: 1,
            side: 'T',
            kind: 'move_player',
            actorLabel: 'T2',
            fromCallout: 'Radio',
            toCallout: 'Trophy',
            reason: 'Tighten trade spacing behind Trophy doorway.',
          },
          {
            step: 2,
            side: 'T',
            kind: 'hold_angle',
            actorLabel: 'T2',
            atCallout: 'Trophy',
            targetActorId: 'shurdaslakt',
            reason: 'Hold angle toward actual killer shurdaslakt near Squeaky.',
          },
        ],
      },
    });
    assert.equal(regCheck.ok, true, `Registry rejected targetActorId: ${regCheck.reason}`);

    const threatRes = compileStratDiagramToolCall({
      toolArgs: regCheck.args,
      deepDoc: nukeDeepR6,
      incidentFrame: incFrame,
      nowIso,
    });
    assert.equal(threatRes.ok, true, `Threat compile failed: ${JSON.stringify(threatRes.rejectedReasons)}`);
    assert.deepEqual(validateStratDocumentV2OrV1(threatRes.compiledBoardDoc, schema), []);

    const sugCone = threatRes.compiledBoardDoc.layers.sightlines.find((c) => c.id.startsWith('act_hold_'));
    assert.ok(sugCone, 'Expected compiled threat sightline_cone');
    const aSiteAnchor = resolveCalloutAnchor('de_nuke', 'A Site', 'upper');
    const aSiteAngle = resolveAngleDegBetweenPoints(sugCone.position, { x: aSiteAnchor.radarX, y: aSiteAnchor.radarY });
    const shurdAngle = resolveAngleDegBetweenPoints(sugCone.position, { x: 526.3, y: 560.7 });
    const angleDiffToSite = Math.abs(((sugCone.angle_deg - aSiteAngle + 540) % 360) - 180);
    const angleDiffToShurd = Math.abs(((sugCone.angle_deg - shurdAngle + 540) % 360) - 180);
    assert.ok(angleDiffToSite > 15, `Cone (${sugCone.angle_deg}°) must NOT stare at static A Site (${aSiteAngle}°)`);
    assert.ok(
      angleDiffToShurd < 25 || threatRes.warnings.includes('HOLD_ANGLE_REDIRECTED_TO_OPENING'),
      `Cone (${sugCone.angle_deg}°) must aim near shurdaslakt (${shurdAngle}°) or clear A* opening`
    );

    // Every move_player arrow segment must avoid crossing blocking occlusion_walls
    const arrow = threatRes.compiledBoardDoc.layers.suggested.find((el) => el.kind === 'arrow');
    assert.ok(arrow && arrow.points.length >= 2, 'Expected A* routed move arrow');
    for (let i = 1; i < arrow.points.length; i += 1) {
      const hit = doesSegmentCrossBlockingWall('de_nuke', arrow.points[i - 1], arrow.points[i], 'upper', { forSight: false });
      assert.equal(hit, null, `Arrow segment ${i} cut through wall ${hit?.wallId}`);
    }

    // 12c. Valid chokePointId (nuke_upper_squeaky) compiles cleanly; unknown id fails with UNKNOWN_CHOKE_POINT
    const chokeOk = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'nuke',
        side: 'T',
        title: 'Nuke Squeaky Choke Hold',
        sourceAnchor: { roundNumber: 6, tick: 43196, focusPlayerId: 'steam:benny' },
        actions: [
          {
            step: 1,
            side: 'T',
            kind: 'hold_angle',
            actorLabel: 'T2',
            atCallout: 'Trophy',
            chokePointId: 'nuke_upper_squeaky',
            reason: 'Hold Squeaky door choke point.',
          },
        ],
      },
      deepDoc: nukeDeepR6,
      incidentFrame: incFrame,
      nowIso,
    });
    assert.equal(chokeOk.ok, true);

    const chokeBad = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'nuke',
        side: 'T',
        title: 'Bad Choke Hold',
        sourceAnchor: { roundNumber: 6, tick: 43196, focusPlayerId: 'steam:benny' },
        actions: [
          {
            step: 1,
            side: 'T',
            kind: 'hold_angle',
            actorLabel: 'T2',
            atCallout: 'Trophy',
            chokePointId: 'nonexistent_choke_99',
            reason: 'Invalid choke id must fail.',
          },
        ],
      },
      deepDoc: nukeDeepR6,
      incidentFrame: incFrame,
      nowIso,
    });
    assert.equal(chokeBad.ok, false);
    assert.ok(chokeBad.rejectedReasons.some((r) => r.errorCode === 'UNKNOWN_CHOKE_POINT'));

    pass('12. v8.1 Action 8.1.9: threat-targeted hold_angle (Nuke R6), chokePointId, A* redirection & zero wall-cut arrows verified');
  }

  // 13. v8.1 Action 8.1.10 — Server-locked steps[], physics travel-time & callout lock, LLM beforeElements rejection
  {
    const nukeDeepR6 = {
      coordinate_system: { map_name: 'de_nuke', quantization_game_units: 1 },
      replay_asset: { tickrate: 64 },
      players: [
        { player_id: 'steam:benny', display_name: 'Cpt.Benny14', side: 'T' },
        { player_id: 'steam:mate', display_name: 'NearMate', side: 'T' },
        { player_id: 'steam:shurd', display_name: 'shurdaslakt', side: 'CT' },
      ],
      rounds: [{
        round_number: 6,
        boundaries: { live_start_tick: 41000 },
        events: [{
          type: 'kill',
          tick: 43196,
          actor_id: 'steam:shurd',
          side: 'CT',
          position: { x: 231.1, y: -1037.9, z: -415 },
          target_ids: ['steam:benny'],
          target_position: { x: -150.4, y: -645.9, z: -415 },
          data: {
            attacker_side: 'CT',
            victim_side: 'T',
            support_teammate_ids: ['steam:mate'],
            teammate_utility_by_id: { 'steam:mate': [] },
            death_inventory: [],
          },
        }],
      }],
    };
    const incFrame = {
      mapName: 'de_nuke',
      roundNumber: 6,
      anchorTick: 43196,
      tickrate: 64,
      players: [
        { player_id: 'steam:benny', name: 'Cpt.Benny14', side: 'T', frames: [{ tick: 43192, x: -150.4, y: -645.9, z: -415, yaw: 30, health: 100, alive: true, active_weapon: 'ak47' }] },
        { player_id: 'steam:mate', name: 'NearMate', side: 'T', frames: [{ tick: 43196, x: -58, y: -368, z: -415, yaw: 15, health: 100, alive: true, active_weapon: 'ak47' }] },
        { player_id: 'steam:shurd', name: 'shurdaslakt', side: 'CT', frames: [{ tick: 43196, x: 231.1, y: -1037.9, z: -415, yaw: -140, health: 80, alive: true, active_weapon: 'm4a1_silencer' }] },
      ],
    };

    // 13a. LLM beforeElements must be strictly rejected with BEFORE_ELEMENTS_FORBIDDEN_FOR_LLM
    const llmBeforeReject = validateCoachToolCall(
      {
        name: 'draw_strat_diagram',
        arguments: {
          mapSlug: 'nuke',
          side: 'T',
          title: 'Forged Before Attempt',
          problemSummary: 'Fake problem.',
          correctionSummary: 'Fake fix.',
          beforeElements: [{ type: 'player', side: 'T', x: 500, y: 500, level: 'upper', label: 'T1' }],
          actions: [
            { step: 1, side: 'T', kind: 'move_player', actorLabel: 'T2', fromCallout: 'Radio', toCallout: 'Trophy', reason: 'Close trade.' },
          ],
        },
      },
      { fromLlm: true }
    );
    assert.equal(llmBeforeReject.ok, false);
    assert.equal(llmBeforeReject.errorCode, 'BEFORE_ELEMENTS_FORBIDDEN_FOR_LLM');

    // 13b. Contradicted 3m / 0.5s & wrong Hut callout in grounded Trophy step must be locked to real values
    const lockedRes = compileStratDiagramToolCall({
      toolArgs: {
        mapSlug: 'nuke',
        side: 'T',
        title: 'Nuke R6 Locked Telemetry',
        problemSummary: 'Trophy entry died exposed; Hut had no trade.',
        correctionSummary: 'Slide 3m / 0.5s from Radio to Trophy and trade.',
        sourceAnchor: { matchId: 'match_nuke_r6', roundNumber: 6, tick: 43196, focusPlayerId: 'steam:benny', callout: 'Trophy' },
        actions: [
          {
            step: 1,
            side: 'T',
            kind: 'move_player',
            actorLabel: 'T2',
            fromCallout: 'Radio',
            toCallout: 'Trophy',
            reason: 'Sprint 3m / 0.5s inside Hut for immediate trade.',
          },
          {
            step: 2,
            side: 'T',
            kind: 'hold_angle',
            actorLabel: 'T2',
            atCallout: 'Trophy',
            targetActorId: 'shurdaslakt',
            reason: 'Watch Squeaky angle from Hut door.',
          },
        ],
      },
      deepDoc: nukeDeepR6,
      incidentFrame: incFrame,
      locale: 'en',
      nowIso,
    });
    assert.equal(lockedRes.ok, true, `Locked compile failed: ${JSON.stringify(lockedRes.rejectedReasons)}`);
    assert.deepEqual(validateStratDocumentV2OrV1(lockedRes.compiledBoardDoc, schema), []);

    const steps = lockedRes.compiledBoardDoc?.coaching_summary?.steps || [];
    assert.equal(steps.length, 2, 'Expected 2 locked steps');
    for (const st of steps) {
      assert.ok(st.actor_id && st.actor_label && st.display_name, `Step missing locked actor identity: ${JSON.stringify(st)}`);
    }
    assert.equal(steps[0].display_name, 'NearMate');
    assert.ok(steps[0].distance_m > 0 && steps[0].walkable_path_m >= steps[0].distance_m);
    assert.ok(steps[0].travel_sec >= 0.63, `Unrealistic travel_sec ${steps[0].travel_sec}`);
    assert.ok(!/\b3m\s*\/\s*0\.5s\b/i.test(steps[0].reason || ''), `Impossible 3m / 0.5s survived: ${steps[0].reason}`);
    assert.ok(!/\bHut\b/i.test(steps[0].reason || ''), `Wrong callout Hut survived in Trophy step: ${steps[0].reason}`);
    assert.ok(/Trophy/i.test(steps[0].reason || ''), `Expected Trophy anchor replacement in: ${steps[0].reason}`);
    assert.ok(!/\bHut\b/i.test(steps[1].reason || ''), `Wrong callout Hut survived in hold_angle step: ${steps[1].reason}`);
    assert.ok(!/\bHut\b/i.test(lockedRes.compiledBoardDoc?.coaching_summary?.problem_summary || ''), 'Wrong callout Hut survived in problem_summary');
    assert.ok(lockedRes.warnings.includes('STEP_TELEMETRY_LOCKED'), 'Expected STEP_TELEMETRY_LOCKED warning');

    const arrow = lockedRes.compiledBoardDoc.layers.suggested.find((el) => el.kind === 'arrow');
    assert.ok(arrow?.actor_id && arrow?.actor_label && arrow?.display_name, 'Arrow missing locked actor identity');
    assert.ok(arrow?.distance_m > 0 && arrow?.walkable_path_m >= arrow?.distance_m && arrow?.travel_sec >= 0.63, 'Arrow missing locked telemetry');
    const cone = lockedRes.compiledBoardDoc.layers.sightlines.find((el) => el.id.startsWith('act_hold_'));
    assert.ok(cone?.actor_id && cone?.actor_label && cone?.display_name, 'Sightline cone missing locked actor identity');

    pass('13. v8.1 Action 8.1.10: locked steps[], physics travel-time/callout rewrite & LLM beforeElements rejection verified');
  }

  if (!quiet) {
    console.log('===================================================================');
    console.log(`Summary: ${checks.length} passed, 0 failed.`);
    console.log('RESULT: PASSED');
  }
  return { passed: checks.length, failed: 0, total: checks.length, checks };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  try {
    runV8StratCompilerTests();
  } catch (err) {
    console.error('v8_strat_compiler_test.mjs FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  }
}
