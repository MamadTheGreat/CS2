#!/usr/bin/env node
/**
 * MatchMind CS2 — v8.2 Phase 2 Action 8.2.6 Delta Patch Validator & Locks Test
 *
 * Verifies:
 *   1. Canonical deltaPatch constants & parity with strat_schema_v2.mjs
 *   2. buildImmutableLocksSnapshot() produces all 4 frozen immutable locks without mutating input
 *   3. Positive validation of all 4 deltaPatch ops with server-derived `from` coordinates
 *   4. Negative schema rejections (scene rewrites, bad ops/keys, bounds, single-level lower,
 *      wait_sec, fov_deg, prototype pollution, oversize patches, XSS/club leak stripping)
 *   5. strat.schema.v2.json + strat_schema_v2.mjs accept optional locked/patch_source and reject invalid values
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DELTA_ALLOWED_OPS,
  DELTA_LIMITS,
  DELTA_LOCK_ERROR_CODES,
  DELTA_PATCH_SCHEMA_VERSION,
  DELTA_PATCH_SOURCES,
  DELTA_STRATEGY_CHOICES,
  buildImmutableLocksSnapshot,
  enforceDeltaPatchLocks,
  normalizeLockPlayerId,
  resolveFriendlySideFromScene,
  validateDeltaPatchSchema,
} from '../../server/services/ai-tools/delta-patch-validator.js';
import { verifyWorldStateElementsPreserved } from '../../server/services/ai-tools/spatial-validator.js';
import {
  STRAT_PATCH_SOURCES,
  STRAT_SCHEMA_V2_VERSION,
  validateStratSemanticInvariants,
} from '../strat_schema_v2.mjs';
import { validateAgainstSchema } from './v4_metrics_harness_test.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');
const SCHEMA_V2_PATH = path.join(ROOT_DIR, 'demo-extractor', 'data', 'strat_board', 'strat.schema.v2.json');

function makeNukeR6FrozenBefore() {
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
    focusPlayerId: 'steam:76561199571071007',
    focusPlayer: {
      playerId: 'steam:76561199571071007',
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
        radarX: 455.2,
        radarY: 486.0,
        level: 'upper',
        yawDeg: 58.1,
        worldYawDeg: -58.1,
        inventory: null,
      },
      {
        playerId: 'steam:76561199026709796',
        slotLabel: 'CT1',
        displayName: 'shurdaslakt',
        side: 'CT',
        roleTag: 'killer',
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
    activeUtility: [
      {
        id: 'u_live_smoke',
        throwId: 'r6:u9',
        kind: 'smoke',
        radarX: 498.5,
        radarY: 531.0,
        level: 'upper',
        radiusPx: 28,
        end_tick: 43800,
      },
    ],
    bomb: {
      state: 'dropped',
      radarX: 470.0,
      radarY: 500.0,
      level: 'upper',
    },
  };
}

function runTests() {
  let passed = 0;
  const pass = (name, detail = '') => {
    passed += 1;
    console.log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
  };

  console.log('\n=== MatchMind CS2 v8.2 — Delta Patch Validator & Locks Test (8.2.6) ===');

  // 1. Constants & parity
  assert.equal(DELTA_PATCH_SCHEMA_VERSION, '1.0.0');
  assert.deepEqual([...DELTA_STRATEGY_CHOICES], [
    'prevent_victim_death',
    'improve_trader_path',
    'combined_friendly_fix',
    'general_friendly_fix',
  ]);
  assert.deepEqual([...DELTA_ALLOWED_OPS], [
    'move_friendly',
    'reaim_friendly',
    'use_owned_utility',
    'hold_timing',
  ]);
  assert.deepEqual([...DELTA_PATCH_SOURCES], [...STRAT_PATCH_SOURCES]);
  assert.equal(DELTA_LIMITS.waitSecMin, 0.3);
  assert.equal(DELTA_LIMITS.waitSecMax, 4.0);
  pass('Canonical constants and STRAT_PATCH_SOURCES parity verified');

  // 2. buildImmutableLocksSnapshot (4 locks + frozen immutability + null-safe inventory)
  const frozenBefore = makeNukeR6FrozenBefore();
  const beforeJson = JSON.stringify(frozenBefore);
  const locks = buildImmutableLocksSnapshot(frozenBefore);

  assert.equal(JSON.stringify(frozenBefore), beforeJson, 'buildImmutableLocksSnapshot must not mutate input');
  assert.equal(resolveFriendlySideFromScene(frozenBefore), 'T');
  assert.equal(locks.friendly_side, 'T');
  assert.equal(locks.friendly_player_ids.length, 2);
  assert.equal(Object.isFrozen(locks), true);
  assert.equal(Object.isFrozen(locks.lockedOpponents), true);
  assert.equal(Object.isFrozen(locks.lockedInventoriesByPlayerId), true);
  assert.equal(Object.isFrozen(locks.lockedActiveWorldElements), true);
  assert.equal(Object.isFrozen(locks.mapGeometryMeta), true);

  assert.equal(locks.lockedOpponents.length, 1);
  assert.equal(locks.lockedOpponents[0].display_name, 'shurdaslakt');
  assert.equal(locks.lockedOpponents[0].side, 'CT');
  assert.equal(locks.lockedOpponents[0].locked, true);
  assert.equal(locks.lockedOpponents[0].radar_x, 526.3);
  assert.equal(locks.lockedOpponents[0].radar_y, 560.7);

  const victimInv = locks.lockedInventoriesByPlayerId[normalizeLockPlayerId('steam:76561199571071007')];
  assert.equal(victimInv.verified, true);
  assert.equal(victimInv.has_smoke, true);
  assert.equal(victimInv.has_flash, 1);
  assert.equal(victimInv.source, 'kill_snapshot');

  const traderInv = locks.lockedInventoriesByPlayerId[normalizeLockPlayerId('steam:76561198888888888')];
  assert.equal(traderInv.verified, false, 'null inventory must stay unverified');
  assert.equal(traderInv.source, 'unavailable');
  assert.equal(traderInv.has_smoke, null, 'missing inventory must not coerce to false');

  assert.equal(locks.lockedActiveWorldElements.length, 2, 'active smoke + dropped bomb must both be locked');
  assert.equal(locks.lockedActiveWorldElements[0].kind, 'smoke');
  assert.equal(locks.lockedActiveWorldElements[0].locked, true);
  assert.equal(locks.lockedActiveWorldElements[1].kind, 'bomb');
  assert.equal(locks.lockedActiveWorldElements[1].state, 'dropped');
  assert.equal(locks.lockedActiveWorldElements[1].locked, true);

  assert.equal(locks.mapGeometryMeta.map_name, 'de_nuke');
  assert.equal(locks.mapGeometryMeta.is_multi_level, true);
  assert.equal(locks.mapGeometryMeta.nav_grid_required, true);
  assert.equal(locks.mapGeometryMeta.occlusion_walls_required, true);
  pass('buildImmutableLocksSnapshot builds all 4 frozen immutable locks accurately');

  // 3. Valid deltaPatch with all 4 allowed operations
  const validRes = validateDeltaPatchSchema(
    {
      schema_version: '1.0.0',
      strategy_choice: 'combined_friendly_fix',
      summary_reason: '<b>Coordinate</b> trade spacing safely <script>x</script>',
      patches: [
        {
          op: 'move_friendly',
          player_id: 'steam:76561198888888888',
          to_x: 468.5,
          to_y: 499.2,
          level: 'upper',
          reason: 'Close distance in Trophy for immediate trade',
        },
        {
          op: 'reaim_friendly',
          player_id: 'steam:76561198888888888',
          target_enemy_id: 'steam:76561199026709796',
          fov_deg: 42,
          reason: 'Pre-aim locked killer angle in Squeaky lane',
        },
        {
          op: 'use_owned_utility',
          player_id: 'steam:76561199571071007',
          grenade: 'smoke',
          to: { x: 495, y: 525 },
          level: 'upper',
          throw_style: 'stand',
          reason: 'Block line of sight before crossing',
        },
        {
          op: 'hold_timing',
          player_id: 'steam:76561199571071007',
          wait_sec: 0.8,
          reason: 'Wait for MateTrader swing sync',
        },
      ],
    },
    { groundedBefore: frozenBefore }
  );
  assert.equal(validRes.valid, true, `Unexpected errors: ${JSON.stringify(validRes.errors)}`);
  assert.equal(validRes.normalizedPatch.patches.length, 4);
  assert.equal(validRes.normalizedPatch.patches[0].display_name, 'MateTrader');
  assert.deepEqual(validRes.normalizedPatch.patches[0].from, { x: 455.2, y: 486 });
  assert.equal(validRes.normalizedPatch.patches[2].display_name, 'Cpt.Benny14');
  assert.deepEqual(validRes.normalizedPatch.patches[2].from, { x: 471.8, y: 504.7 });
  assert.equal(validRes.normalizedPatch.patches[3].wait_sec, 0.8);
  assert.equal(validRes.normalizedPatch.summary_reason.includes('<'), false, 'HTML angle brackets must be stripped');
  pass('All 4 deltaPatch operations validate and hydrate server-owned from/display_name');

  // 4. Reject full scene rewrites
  for (const rewriteKey of ['beforeElements', 'layers', 'actual', 'suggested', 'players', 'activeUtility']) {
    const bad = validateDeltaPatchSchema({
      strategy_choice: 'improve_trader_path',
      patches: [],
      [rewriteKey]: [],
    });
    assert.equal(bad.valid, false, `Should reject forbidden rewrite field "${rewriteKey}"`);
    assert.equal(bad.errors.some((e) => e.code === DELTA_LOCK_ERROR_CODES.FORBIDDEN_SCENE_REWRITE), true);
  }
  pass('All forbidden scene rewrite keys rejected with FORBIDDEN_SCENE_REWRITE');

  // 5. Reject malformed / out-of-bounds / unknown ops & prototype pollution
  const invalidCases = [
    ['invalid strategy_choice', { strategy_choice: 'rebuild_all', patches: [] }],
    ['unsupported op', { strategy_choice: 'improve_trader_path', patches: [{ op: 'move_enemy', player_id: 'x', reason: 'no' }] }],
    ['unknown key in move_friendly', { strategy_choice: 'improve_trader_path', patches: [{ op: 'move_friendly', player_id: 'x', from: { x: 1, y: 2 }, to_x: 100, to_y: 100, level: 'upper', reason: 'spoof from' }] }],
    ['coords out of bounds', { strategy_choice: 'improve_trader_path', patches: [{ op: 'move_friendly', player_id: 'x', to_x: 1025, to_y: 100, level: 'upper', reason: 'oob' }] }],
    ['negative coord', { strategy_choice: 'improve_trader_path', patches: [{ op: 'move_friendly', player_id: 'x', to_x: -5, to_y: 100, level: 'upper', reason: 'neg' }] }],
    ['reaim missing target', { strategy_choice: 'improve_trader_path', patches: [{ op: 'reaim_friendly', player_id: 'x', reason: 'no target' }] }],
    ['fov_deg out of bounds', { strategy_choice: 'improve_trader_path', patches: [{ op: 'reaim_friendly', player_id: 'x', choke_point_id: 'squeaky', fov_deg: 180, reason: 'wide' }] }],
    ['wait_sec too small', { strategy_choice: 'improve_trader_path', patches: [{ op: 'hold_timing', player_id: 'x', wait_sec: 0.1, reason: 'too short' }] }],
    ['wait_sec too large', { strategy_choice: 'improve_trader_path', patches: [{ op: 'hold_timing', player_id: 'x', wait_sec: 5.5, reason: 'too long' }] }],
    ['empty reason', { strategy_choice: 'improve_trader_path', patches: [{ op: 'hold_timing', player_id: 'x', wait_sec: 1.0, reason: '   ' }] }],
    ['invalid grenade', { strategy_choice: 'improve_trader_path', patches: [{ op: 'use_owned_utility', player_id: 'x', grenade: 'nuke_bomb', to_x: 500, to_y: 500, level: 'upper', reason: 'bad' }] }],
    ['too many patches', {
      strategy_choice: 'improve_trader_path',
      patches: Array.from({ length: DELTA_LIMITS.maxPatches + 1 }, () => ({ op: 'hold_timing', player_id: 'x', wait_sec: 1.0, reason: 'spam' })),
    }],
  ];
  for (const [label, payload] of invalidCases) {
    const r = validateDeltaPatchSchema(payload, { groundedBefore: frozenBefore });
    assert.equal(r.valid, false, `Expected rejection for: ${label}`);
  }

  // Single-level map rejects lower level
  const mirageScene = { ...frozenBefore, mapSlug: 'mirage', mapName: 'de_mirage', isMultiLevel: false };
  const lowerOnMirage = validateDeltaPatchSchema({
    strategy_choice: 'improve_trader_path',
    patches: [{ op: 'move_friendly', player_id: 'steam:76561198888888888', to_x: 400, to_y: 400, level: 'lower', reason: 'bad deck' }],
  }, { groundedBefore: mirageScene });
  assert.equal(lowerOnMirage.valid, false, 'single-level map must reject level "lower"');

  // Prototype pollution check
  const protoPayload = JSON.parse('{"__proto__":{"dp_poll":true},"strategy_choice":"improve_trader_path","patches":[]}');
  const protoRes = validateDeltaPatchSchema(protoPayload);
  assert.equal(protoRes.valid, false);
  assert.equal(({}).dp_poll, undefined, 'Object.prototype must remain clean');

  // Club leak redaction
  const leakRes = validateDeltaPatchSchema({
    strategy_choice: 'general_friendly_fix',
    summary_reason: 'Check بهاره and Fartang spacing',
    patches: [{ op: 'hold_timing', player_id: 'steam:76561198888888888', wait_sec: 1.0, reason: 'Hold بهاره angle' }],
  });
  assert.equal(leakRes.valid, true);
  assert.equal(/بهار|fartang/i.test(leakRes.normalizedPatch.summary_reason), false);
  assert.equal(/بهار/i.test(leakRes.normalizedPatch.patches[0].reason), false);
  pass(`All ${invalidCases.length + 3} negative schema, deck, prototype & leak-redaction checks passed`);

  // 6. strat.schema.v2.json + strat_schema_v2.mjs support locked + patch_source
  const schema = JSON.parse(fs.readFileSync(SCHEMA_V2_PATH, 'utf8'));
  const sampleV2 = {
    schema_version: STRAT_SCHEMA_V2_VERSION,
    id: 'strat_v82_delta_meta',
    scope: 'solo',
    title: 'Nuke R6 Frozen Delta',
    slug: 'nuke',
    map: 'de_nuke',
    level: 'upper',
    side: 'T',
    layers: {
      actual: [
        {
          id: 'tok_ct1',
          kind: 'token',
          label: 'CT1',
          display_name: 'shurdaslakt',
          role_tag: 'killer',
          side: 'CT',
          x: 526.3,
          y: 560.7,
          level: 'upper',
          locked: true,
          patch_source: 'frozen_before',
        },
        {
          id: 'smk_live',
          kind: 'smoke',
          x: 498.5,
          y: 531.0,
          level: 'upper',
          radius: 28,
          locked: true,
          patch_source: 'frozen_before',
        },
      ],
      suggested: [
        {
          id: 'arr_t2_delta',
          kind: 'arrow',
          points: [{ x: 455.2, y: 486.0 }, { x: 468.5, y: 499.2 }],
          color: '#38bdf8',
          level: 'upper',
          display_name: 'MateTrader',
          locked: false,
          patch_source: 'ai_delta',
        },
      ],
      utility: [],
      sightlines: [],
      timing: [],
    },
    notes: 'Minimal delta patch metadata check.',
    createdAt: '2027-01-01T10:00:00.000Z',
    updatedAt: '2027-01-01T10:00:00.000Z',
  };

  assert.deepEqual(validateAgainstSchema(schema, schema, sampleV2, '$'), []);
  assert.deepEqual(validateStratSemanticInvariants(sampleV2), []);

  const badLocked = structuredClone(sampleV2);
  badLocked.layers.actual[0].locked = 'yes';
  assert.ok(validateStratSemanticInvariants(badLocked).length > 0);
  assert.ok(validateAgainstSchema(schema, schema, badLocked, '$').length > 0);

  const badPatchSource = structuredClone(sampleV2);
  badPatchSource.layers.suggested[0].patch_source = 'ai_guess';
  assert.ok(validateStratSemanticInvariants(badPatchSource).length > 0);
  assert.ok(validateAgainstSchema(schema, schema, badPatchSource, '$').length > 0);
  pass('strat.schema.v2.json and strat_schema_v2.mjs accept locked/patch_source and reject invalid values');

  // 7. Action 8.2.7 — Lock 3: Opponent immutability (LOCKED_OPPONENT_VIOLATION)
  const oppAttempt = enforceDeltaPatchLocks(
    {
      strategy_choice: 'improve_trader_path',
      patches: [
        {
          op: 'move_friendly',
          player_id: 'steam:76561199026709796', // shurdaslakt (CT killer)
          to_x: 560,
          to_y: 600,
          level: 'upper',
          reason: 'Try moving enemy killer',
        },
        {
          op: 'hold_timing',
          player_id: 'steam:76561199026709796',
          wait_sec: 1.5,
          reason: 'Try delaying enemy killer',
        },
      ],
    },
    { groundedBefore: frozenBefore }
  );
  assert.equal(oppAttempt.valid, false);
  assert.equal(oppAttempt.acceptedPatches.length, 0);
  assert.equal(oppAttempt.rejectedPatches.length, 2);
  assert.ok(oppAttempt.rejectedPatches.every((r) => r.code === DELTA_LOCK_ERROR_CODES.LOCKED_OPPONENT_VIOLATION));
  assert.equal(JSON.stringify(frozenBefore), beforeJson, 'groundedBefore must stay immutable');
  pass('Lock 3 enforced: all patches targeting shurdaslakt rejected with LOCKED_OPPONENT_VIOLATION');

  // 8. Action 8.2.7 — Lock 1: Real Inventory (unowned, double-spend, unverified)
  const invAttempt = enforceDeltaPatchLocks(
    {
      strategy_choice: 'combined_friendly_fix',
      patches: [
        {
          op: 'use_owned_utility',
          player_id: 'steam:76561199571071007', // owns 1 smoke, 1 flash, 0 molotov
          grenade: 'smoke',
          to_x: 495,
          to_y: 525,
          level: 'upper',
          reason: 'Use the 1 owned smoke',
        },
        {
          op: 'use_owned_utility',
          player_id: 'steam:76561199571071007', // double-spend 2nd smoke
          grenade: 'smoke',
          to_x: 500,
          to_y: 530,
          level: 'upper',
          reason: 'Fake second smoke',
        },
        {
          op: 'use_owned_utility',
          player_id: 'steam:76561199571071007', // owns no molotov
          grenade: 'molotov',
          to_x: 505,
          to_y: 535,
          level: 'upper',
          reason: 'Fake molotov',
        },
        {
          op: 'use_owned_utility',
          player_id: 'steam:76561198888888888', // MateTrader has null/unverified inventory
          grenade: 'flash',
          to_x: 485,
          to_y: 520,
          level: 'upper',
          reason: 'Unverified teammate flash',
        },
      ],
    },
    { groundedBefore: frozenBefore }
  );
  assert.equal(invAttempt.valid, false);
  assert.equal(invAttempt.acceptedPatches.length, 1, 'Only the 1 genuinely owned smoke may pass');
  assert.equal(invAttempt.acceptedPatches[0].grenade, 'smoke');
  assert.equal(invAttempt.rejectedPatches.length, 3);
  assert.equal(invAttempt.rejectedPatches[0].code, DELTA_LOCK_ERROR_CODES.UTILITY_NOT_IN_INVENTORY);
  assert.equal(invAttempt.rejectedPatches[1].code, DELTA_LOCK_ERROR_CODES.UTILITY_NOT_IN_INVENTORY);
  assert.equal(invAttempt.rejectedPatches[2].code, DELTA_LOCK_ERROR_CODES.UTILITY_INVENTORY_UNVERIFIED_BLOCKED);
  pass('Lock 1 enforced: missing grenade, double-spend, and unverified inventory blocked');

  // 9. Action 8.2.7 — Lock 2: Active World State immutability (smoke/molotov/bomb)
  const worldMutateOp = enforceDeltaPatchLocks(
    {
      strategy_choice: 'general_friendly_fix',
      patches: [
        { op: 'clear_smoke', player_id: 'steam:76561199571071007', reason: 'Remove active smoke' },
      ],
    },
    { groundedBefore: frozenBefore }
  );
  assert.equal(worldMutateOp.valid, false);
  assert.equal(worldMutateOp.errors.some((e) => e.code === DELTA_LOCK_ERROR_CODES.LOCKED_WORLD_STATE_VIOLATION), true);

  const worldMutateKey = enforceDeltaPatchLocks(
    {
      strategy_choice: 'general_friendly_fix',
      remove_world_ids: ['u_live_smoke'],
      patches: [],
    },
    { groundedBefore: frozenBefore }
  );
  assert.equal(worldMutateKey.valid, false);
  assert.equal(worldMutateKey.errors.some((e) => e.code === DELTA_LOCK_ERROR_CODES.LOCKED_WORLD_STATE_VIOLATION), true);

  const intactWorld = verifyWorldStateElementsPreserved(locks.lockedActiveWorldElements, [
    { kind: 'smoke', x: 498.5, y: 531.0, level: 'upper' },
    { kind: 'bomb', state: 'dropped', x: 470.0, y: 500.0, level: 'upper' },
  ]);
  assert.equal(intactWorld.ok, true);

  const deletedSmokeWorld = verifyWorldStateElementsPreserved(locks.lockedActiveWorldElements, [
    { kind: 'bomb', state: 'dropped', x: 470.0, y: 500.0, level: 'upper' },
  ]);
  assert.equal(deletedSmokeWorld.ok, false);
  assert.equal(deletedSmokeWorld.violations[0].code, DELTA_LOCK_ERROR_CODES.LOCKED_WORLD_STATE_VIOLATION);

  const shiftedBombWorld = verifyWorldStateElementsPreserved(locks.lockedActiveWorldElements, [
    { kind: 'smoke', x: 498.5, y: 531.0, level: 'upper' },
    { kind: 'bomb', state: 'dropped', x: 495.0, y: 500.0, level: 'upper' },
  ]);
  assert.equal(shiftedBombWorld.ok, false);
  assert.equal(shiftedBombWorld.violations[0].code, DELTA_LOCK_ERROR_CODES.LOCKED_WORLD_STATE_VIOLATION);
  pass('Lock 2 enforced: smoke/bomb deletion, shift, and mutation ops rejected with LOCKED_WORLD_STATE_VIOLATION');

  // 10. Action 8.2.7 — Lock 4: Nav-Grid + A* pathing & occlusion_walls reaim validation
  const geomTest = enforceDeltaPatchLocks(
    {
      strategy_choice: 'improve_trader_path',
      patches: [
        {
          op: 'move_friendly',
          player_id: 'steam:76561198888888888',
          to_x: 470,
          to_y: 505,
          level: 'upper',
          reason: 'Walk inside Trophy to cover trade',
        },
        {
          op: 'reaim_friendly',
          player_id: 'steam:76561198888888888',
          target_enemy_id: 'steam:76561199026709796',
          fov_deg: 40,
          reason: 'Aim toward locked killer or clear A* opening',
        },
        {
          op: 'move_friendly',
          player_id: 'steam:76561198888888888',
          to_x: 50,
          to_y: 50,
          level: 'upper',
          reason: 'Off-map void destination',
        },
        {
          op: 'reaim_friendly',
          player_id: 'steam:76561198888888888',
          target_enemy_id: 'steam:76561199571071007', // friendly, not enemy
          reason: 'Invalid friendly target',
        },
      ],
    },
    { groundedBefore: frozenBefore }
  );
  assert.equal(geomTest.valid, false);
  const voidRej = geomTest.rejectedPatches.find((r) => r.op === 'move_friendly');
  assert.equal(voidRej?.code, DELTA_LOCK_ERROR_CODES.PATH_BLOCKED_BY_WALL);
  const badTargetRej = geomTest.rejectedPatches.find((r) => r.op === 'reaim_friendly');
  assert.equal(badTargetRej?.code, DELTA_LOCK_ERROR_CODES.INVALID_TARGET_ENEMY);
  assert.ok(geomTest.acceptedPatches.some((a) => a.op === 'move_friendly' && a.patch_source === 'ai_delta' && a.locked === false));
  assert.ok(geomTest.acceptedPatches.some((a) => a.op === 'reaim_friendly' && Number.isFinite(a.angle_deg)));
  assert.equal(geomTest.preservedWorldElements.length, 2);
  assert.equal(JSON.stringify(frozenBefore), beforeJson, 'groundedBefore must never be mutated');
  pass('Lock 4 enforced: A* routing, off-map rejection, invalid target rejection & reaim angle calculation verified');

  console.log('===========================================================');
  console.log(`Summary: ${passed} passed, 0 failed.`);
  console.log('RESULT: PASSED');
}

try {
  runTests();
} catch (err) {
  console.error('delta_patch_validator_test.mjs FAILED:', err?.stack || err?.message || err);
  process.exit(1);
}
