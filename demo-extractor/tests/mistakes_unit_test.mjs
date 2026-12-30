#!/usr/bin/env node
/* Anti-Hallucination Unit Test Suite for the 8 Deterministic Mistake Finder Rules
 * (v4.0 Phase 2 · Step 2.1 · Action 2.1.3)
 *
 * Ensures zero false positives during eco/save rounds, post-round play, knife/warmup
 * rounds, missing weapon/bomb/blind streams, smoke-covered plants, traded deaths,
 * active combat retakes, and exact boundary conditions across all 8 mistake codes.
 */

import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import {
  VERDICT_ENGINE_VERSION,
  VERDICT_POLARITIES,
  VERDICT_SCOPES,
  VERDICT_CONFIDENCES,
  MISTAKE_CODES,
  detectDemoCapabilities,
  createVerdictRecord,
  evaluateMatchVerdicts,
  evaluatePlayerVerdicts,
  buildVerdictsCollection,
  detectMatchMistakes,
  detectPlayerMistakes,
  aggregateMistakeSummaries,
} from '../../server/services/demo-insights.js';
import * as verdictCore from '../verdict_engine.mjs';
import * as mistakesWrapper from '../../server/services/demo-insights/mistakes.js';

function makeBaseDeep(rounds, overrides = {}) {
  return {
    tick_rate: 64,
    players: [
      { player_id: 'steam:101', team_id: 'team_a' },
      { player_id: 'steam:102', team_id: 'team_a' },
      { player_id: 'steam:201', team_id: 'team_b' },
      { player_id: 'steam:202', team_id: 'team_b' },
    ],
    rounds,
    ...overrides,
  };
}

function makeRound(roundNumber, events = [], extras = {}) {
  return {
    round_id: `r${roundNumber}`,
    round_number: roundNumber,
    phase: 'regulation',
    side_by_team: { team_a: 'CT', team_b: 'T' },
    boundaries: {
      freeze_start_tick: 0,
      live_start_tick: 1000,
      end_tick: 8000,
      official_end_tick: 8200,
      duration_seconds_live: 109.4,
      status: 'complete',
    },
    economy: { team_buy_categories: { team_a: 'full_buy', team_b: 'full_buy' } },
    utility_throws: [],
    events,
    ...extras,
  };
}

function codesOf(result) {
  return result.mistakes.map((m) => m.code);
}

export function runMistakesUnitSuite() {
  const checks = [];
  const test = (name, fn) => {
    fn();
    checks.push(name);
  };

  // Global guards: empty / null / knife / warmup
  test('empty, null, knife-only, and warmup-only rounds produce zero mistakes & unavailable status', () => {
    assert.equal(detectMatchMistakes(null).status, 'unavailable');
    assert.equal(detectMatchMistakes({ rounds: [] }).status, 'unavailable');
    const knifeRes = detectMatchMistakes(
      makeBaseDeep([
        makeRound(1, [
          {
            event_id: 'k1', type: 'kill', tick: 1200, actor_id: 'steam:201', target_ids: ['steam:101'],
            area_callout: 'Mid', data: { victim_active_weapon: 'knife', attacker_side: 'T', victim_side: 'CT' },
          },
        ], { phase: 'knife' }),
        makeRound(2, [
          {
            event_id: 'w1', type: 'kill', tick: 1200, actor_id: 'steam:201', target_ids: ['steam:101'],
            area_callout: 'Mid', data: { victim_active_weapon: 'flashbang', attacker_side: 'T', victim_side: 'CT' },
          },
        ], { phase: 'warmup' }),
      ])
    );
    assert.equal(knifeRes.status, 'unavailable');
    assert.equal(knifeRes.mistakes.length, 0);
  });

  // Rule 1: CAUGHT_WITH_UTILITY
  test('CAUGHT_WITH_UTILITY rejects eco, pistol, post-round, empty-ammo, rifle, missing-weapon, and stale snapshots', () => {
    const res = detectMatchMistakes(
      makeBaseDeep([
        // eco round
        makeRound(1, [{
          event_id: 'e1', type: 'kill', tick: 3000, actor_id: 'steam:201', target_ids: ['steam:101'],
          area_callout: 'Mid', data: { victim_active_weapon: 'flashbang', attacker_side: 'T', victim_side: 'CT' },
        }], { economy: { team_buy_categories: { team_a: 'eco', team_b: 'full_buy' } } }),
        // pistol round
        makeRound(2, [{
          event_id: 'e2', type: 'kill', tick: 3000, actor_id: 'steam:201', target_ids: ['steam:101'],
          area_callout: 'Mid', data: { victim_active_weapon: 'knife', attacker_side: 'T', victim_side: 'CT' },
        }], { economy: { team_buy_categories: { team_a: 'pistol', team_b: 'pistol' } } }),
        // post-round death after end_tick (8000)
        makeRound(3, [{
          event_id: 'e3', type: 'kill', tick: 8050, actor_id: 'steam:201', target_ids: ['steam:101'],
          area_callout: 'Mid', data: { victim_active_weapon: 'knife', attacker_side: 'T', victim_side: 'CT' },
        }]),
        // empty ammo
        makeRound(4, [{
          event_id: 'e4', type: 'kill', tick: 3000, actor_id: 'steam:201', target_ids: ['steam:101'],
          area_callout: 'Mid', data: { victim_active_weapon: 'knife', victim_ammo_empty: true, attacker_side: 'T', victim_side: 'CT' },
        }]),
        // rifle active
        makeRound(5, [{
          event_id: 'e5', type: 'kill', tick: 3000, actor_id: 'steam:201', target_ids: ['steam:101'],
          area_callout: 'Mid', data: { victim_active_weapon: 'ak47', attacker_side: 'T', victim_side: 'CT' },
        }]),
        // stale snapshot (40 ticks before death > 32 tick window)
        makeRound(6, [{
          event_id: 'e6', type: 'kill', tick: 3000, actor_id: 'steam:201', target_ids: ['steam:101'],
          area_callout: 'Mid', data: { attacker_side: 'T', victim_side: 'CT' },
        }], {
          snapshots_by_player: {
            'steam:101': { columns: ['tick', 'active_weapon', 'alive'], rows: [[2960, 'smokegrenade', 1]] },
          },
        }),
      ])
    );
    assert.ok(!codesOf(res).includes('CAUGHT_WITH_UTILITY'), `Unexpected CAUGHT_WITH_UTILITY: ${JSON.stringify(res.mistakes)}`);

    // Missing weapon stream -> rule unavailable
    const noWeaponRes = detectMatchMistakes(
      makeBaseDeep([makeRound(1, [{
        event_id: 'mw1', type: 'kill', tick: 3000, actor_id: 'steam:201', target_ids: ['steam:101'],
        data: { attacker_side: 'T', victim_side: 'CT' },
      }])])
    );
    assert.equal(noWeaponRes.evaluations.CAUGHT_WITH_UTILITY.available, false);
    assert.ok(!codesOf(noWeaponRes).includes('CAUGHT_WITH_UTILITY'));

    // Fresh snapshot (20 ticks <= 32) holding smokegrenade -> detected
    const snapHit = detectMatchMistakes(
      makeBaseDeep([makeRound(1, [{
        event_id: 'sh1', type: 'kill', tick: 3000, actor_id: 'steam:201', target_ids: ['steam:101'],
        area_callout: 'Banana', data: { attacker_side: 'T', victim_side: 'CT' },
      }], {
        snapshots_by_player: {
          'steam:101': { columns: ['tick', 'active_weapon', 'alive'], rows: [[2980, 'smokegrenade', 1]] },
        },
      })])
    );
    assert.ok(codesOf(snapHit).includes('CAUGHT_WITH_UTILITY'));
  });

  // Rule 2: FATAL_TEAM_FLASH
  test('FATAL_TEAM_FLASH respects <=1.5s, >4.0s death window, enemy/self exclusions, and missing blinds', () => {
    const res = detectMatchMistakes(
      makeBaseDeep([
        makeRound(1, [
          // exact 1.5s threshold -> must NOT fire
          { event_id: 'b1', type: 'blind', tick: 2000, actor_id: 'steam:101', target_ids: ['steam:102'], data: { duration: 1.5, attacker_side: 'CT', victim_side: 'CT' } },
          { event_id: 'k1', type: 'kill', tick: 2100, actor_id: 'steam:201', target_ids: ['steam:102'], data: { attacker_side: 'T', victim_side: 'CT' } },
          // enemy flash 2.5s -> must NOT fire
          { event_id: 'b2', type: 'blind', tick: 3000, actor_id: 'steam:101', target_ids: ['steam:202'], data: { duration: 2.5, attacker_side: 'CT', victim_side: 'T' } },
          { event_id: 'k2', type: 'kill', tick: 3064, actor_id: 'steam:102', target_ids: ['steam:202'], data: { attacker_side: 'CT', victim_side: 'T' } },
          // self flash 2.5s -> must NOT fire
          { event_id: 'b3', type: 'blind', tick: 4000, actor_id: 'steam:101', target_ids: ['steam:101'], data: { duration: 2.5, attacker_side: 'CT', victim_side: 'CT' } },
          { event_id: 'k3', type: 'kill', tick: 4064, actor_id: 'steam:201', target_ids: ['steam:101'], data: { attacker_side: 'T', victim_side: 'CT' } },
        ]),
        // 4.5s after blind (> 4.0s) -> must NOT fire
        makeRound(2, [
          { event_id: 'b4', type: 'blind', tick: 2000, actor_id: 'steam:101', target_ids: ['steam:102'], data: { duration: 2.4, attacker_side: 'CT', victim_side: 'CT' } },
          { event_id: 'k4', type: 'kill', tick: 2288, actor_id: 'steam:201', target_ids: ['steam:102'], data: { attacker_side: 'T', victim_side: 'CT' } },
        ]),
      ])
    );
    assert.ok(!codesOf(res).includes('FATAL_TEAM_FLASH'));
    assert.equal(
      detectMatchMistakes(makeBaseDeep([makeRound(1, [{ event_id: 'k0', type: 'kill', tick: 3000, actor_id: 'steam:201', target_ids: ['steam:101'] }])])).evaluations.FATAL_TEAM_FLASH.available,
      false
    );

    // 1.51s team flash + death 3.9s later -> MUST fire
    const hit = detectMatchMistakes(
      makeBaseDeep([makeRound(1, [
        { event_id: 'bh', type: 'blind', tick: 2000, actor_id: 'steam:101', target_ids: ['steam:102'], data: { duration: 1.51, attacker_side: 'CT', victim_side: 'CT' } },
        { event_id: 'kh', type: 'kill', tick: 2250, actor_id: 'steam:201', target_ids: ['steam:102'], area_callout: 'Apps', data: { attacker_side: 'T', victim_side: 'CT' } },
      ])])
    );
    assert.ok(codesOf(hit).includes('FATAL_TEAM_FLASH'));
  });

  // Rule 3: UNTRADED_EARLY_DEATH
  test('UNTRADED_EARLY_DEATH skips traded deaths, exact 20s boundary, friendly kills, and missing live_start_tick', () => {
    const res = detectMatchMistakes(
      makeBaseDeep([
        makeRound(1, [
          // explicit is_trade: true
          { event_id: 'k1', type: 'kill', tick: 1500, actor_id: 'steam:201', target_ids: ['steam:101'], data: { is_trade: true, attacker_side: 'T', victim_side: 'CT' } },
          // implicit trade by teammate within 4.5s (k2 at 18.75s < 20s; k3 at 23.25s >= 20s)
          { event_id: 'k2', type: 'kill', tick: 2200, actor_id: 'steam:202', target_ids: ['steam:102'], data: { attacker_side: 'T', victim_side: 'CT' } },
          { event_id: 'k3', type: 'kill', tick: 2488, actor_id: 'steam:101', target_ids: ['steam:202'], data: { attacker_side: 'CT', victim_side: 'T' } },
        ]),
        // exactly 20.0s (1280 ticks after 1000 = 2280) -> NOT < 20s
        makeRound(2, [
          { event_id: 'k4', type: 'kill', tick: 2280, actor_id: 'steam:201', target_ids: ['steam:101'], data: { attacker_side: 'T', victim_side: 'CT' } },
        ]),
        // friendly team kill -> NOT UNTRADED_EARLY_DEATH
        makeRound(3, [
          { event_id: 'k5', type: 'kill', tick: 1400, actor_id: 'steam:102', target_ids: ['steam:101'], data: { attacker_side: 'CT', victim_side: 'CT' } },
        ]),
        // missing live_start_tick -> must NOT fire
        makeRound(4, [
          { event_id: 'k6', type: 'kill', tick: 1200, actor_id: 'steam:201', target_ids: ['steam:101'], data: { attacker_side: 'T', victim_side: 'CT' } },
        ], { boundaries: { freeze_start_tick: 0, live_start_tick: null, end_tick: 8000, official_end_tick: 8100, duration_seconds_live: null, status: 'partial' } }),
      ])
    );
    assert.ok(!codesOf(res).includes('UNTRADED_EARLY_DEATH'));

    // Late trade at 5.5s (> 5.0s) -> MUST fire
    const lateTrade = detectMatchMistakes(
      makeBaseDeep([makeRound(1, [
        { event_id: 'lt1', type: 'kill', tick: 1500, actor_id: 'steam:201', target_ids: ['steam:101'], data: { attacker_side: 'T', victim_side: 'CT' } },
        { event_id: 'lt2', type: 'kill', tick: 1852, actor_id: 'steam:102', target_ids: ['steam:201'], data: { attacker_side: 'CT', victim_side: 'T' } },
      ])])
    );
    assert.ok(codesOf(lateTrade).includes('UNTRADED_EARLY_DEATH'));
  });

  // Rule 4: WASTED_UTILITY_CLUSTER
  test('WASTED_UTILITY_CLUSTER ignores sub-threshold throws and expired/distant smokes, flags molotov-in-smoke', () => {
    const clean = detectMatchMistakes(
      makeBaseDeep([makeRound(1, [], {
        utility_throws: [
          { throw_id: 'u1', player_id: 'steam:101', side: 'CT', utility_type: 'molotov', popped_midair: true, detonate_tick: 2000 },
          { throw_id: 'u2', player_id: 'steam:101', side: 'CT', utility_type: 'hegrenade', failed: true, detonate_tick: 2100 },
          { throw_id: 'u3', player_id: 'steam:101', side: 'CT', utility_type: 'flashbang', failed: true, detonate_tick: 2200 },
          // expired smoke (20s before molotov) & distant smoke (300 units)
          { throw_id: 's1', player_id: 'steam:201', side: 'T', utility_type: 'smokegrenade', detonate_tick: 1500, end_position: { x: 100, y: 100 } },
          { throw_id: 'm1', player_id: 'steam:101', side: 'CT', utility_type: 'molotov', detonate_tick: 2800, end_position: { x: 100, y: 100 } },
          { throw_id: 's2', player_id: 'steam:201', side: 'T', utility_type: 'smokegrenade', detonate_tick: 3000, end_position: { x: 500, y: 500 } },
          { throw_id: 'm2', player_id: 'steam:101', side: 'CT', utility_type: 'molotov', detonate_tick: 3200, end_position: { x: 200, y: 500 } },
        ],
      })])
    );
    assert.ok(!codesOf(clean).includes('WASTED_UTILITY_CLUSTER'));

    // Molotov thrown directly into active smoke (dist 50 <= 144, age 5s <= 18s) -> MUST fire
    const hitSmoke = detectMatchMistakes(
      makeBaseDeep([makeRound(1, [], {
        utility_throws: [
          { throw_id: 'sa', player_id: 'steam:201', side: 'T', utility_type: 'smokegrenade', detonate_tick: 2000, end_position: { x: 100, y: 100 } },
          { throw_id: 'ma', player_id: 'steam:101', side: 'CT', utility_type: 'incgrenade', detonate_tick: 2320, end_position: { x: 150, y: 100 } },
        ],
      })])
    );
    assert.ok(codesOf(hitSmoke).includes('WASTED_UTILITY_CLUSTER'));

    // 3 failed HE/flashes -> MUST fire
    const hit3 = detectMatchMistakes(
      makeBaseDeep([makeRound(1, [], {
        utility_throws: [
          { throw_id: 'f1', player_id: 'steam:101', side: 'CT', utility_type: 'flashbang', failed: true, detonate_tick: 2000 },
          { throw_id: 'f2', player_id: 'steam:101', side: 'CT', utility_type: 'hegrenade', failed: true, detonate_tick: 2100 },
          { throw_id: 'f3', player_id: 'steam:101', side: 'CT', utility_type: 'flashbang', failed: true, detonate_tick: 2200 },
        ],
      })])
    );
    assert.ok(codesOf(hit3).includes('WASTED_UTILITY_CLUSTER'));
  });

  // Rule 5: TEAM_DAMAGE_EXCESS
  test('TEAM_DAMAGE_EXCESS ignores self/enemy damage and <40/<80 totals, avoids duplicate match flag', () => {
    const clean = detectMatchMistakes(
      makeBaseDeep([
        makeRound(1, [
          { event_id: 'd1', type: 'damage', tick: 2000, actor_id: 'steam:101', target_ids: ['steam:101'], data: { dmg_health: 60, attacker_side: 'CT', victim_side: 'CT' } },
          { event_id: 'd2', type: 'damage', tick: 2100, actor_id: 'steam:101', target_ids: ['steam:201'], data: { dmg_health: 100, attacker_side: 'CT', victim_side: 'T' } },
          { event_id: 'd3', type: 'damage', tick: 2200, actor_id: 'steam:101', target_ids: ['steam:102'], data: { dmg_health: 39, attacker_side: 'CT', victim_side: 'CT' } },
        ]),
        makeRound(2, [
          { event_id: 'd4', type: 'damage', tick: 2200, actor_id: 'steam:101', target_ids: ['steam:102'], data: { dmg_health: 39, attacker_side: 'CT', victim_side: 'CT' } },
        ]),
      ])
    );
    assert.ok(!codesOf(clean).includes('TEAM_DAMAGE_EXCESS'));

    // Match cumulative >= 80 without any single round >= 40 -> 1 match-level record (round_number: null)
    const matchCum = detectMatchMistakes(
      makeBaseDeep([
        makeRound(1, [{ event_id: 'm1', type: 'damage', tick: 2000, actor_id: 'steam:101', target_ids: ['steam:102'], data: { dmg_health: 30, attacker_side: 'CT', victim_side: 'CT' } }]),
        makeRound(2, [{ event_id: 'm2', type: 'damage', tick: 2000, actor_id: 'steam:101', target_ids: ['steam:102'], data: { dmg_health: 30, attacker_side: 'CT', victim_side: 'CT' } }]),
        makeRound(3, [{ event_id: 'm3', type: 'damage', tick: 2000, actor_id: 'steam:101', target_ids: ['steam:102'], data: { dmg_health: 25, attacker_side: 'CT', victim_side: 'CT' } }]),
      ])
    );
    const tdMatch = matchCum.mistakes.filter((m) => m.code === 'TEAM_DAMAGE_EXCESS');
    assert.equal(tdMatch.length, 1);
    assert.equal(tdMatch[0].round_number, null);
    assert.equal(tdMatch[0].metric_value, 85);

    // Two rounds >= 40 -> exactly 2 round-level flags, no 3rd match-level duplicate
    const perRound = detectMatchMistakes(
      makeBaseDeep([
        makeRound(1, [{ event_id: 'pr1', type: 'damage', tick: 2000, actor_id: 'steam:101', target_ids: ['steam:102'], data: { dmg_health: 45, attacker_side: 'CT', victim_side: 'CT' } }]),
        makeRound(2, [{ event_id: 'pr2', type: 'damage', tick: 2000, actor_id: 'steam:101', target_ids: ['steam:102'], data: { dmg_health: 45, attacker_side: 'CT', victim_side: 'CT' } }]),
      ])
    );
    const tdPerRound = perRound.mistakes.filter((m) => m.code === 'TEAM_DAMAGE_EXCESS');
    assert.equal(tdPerRound.length, 2);
    assert.ok(tdPerRound.every((m) => m.round_number != null));
  });

  // Rule 6: EXPOSED_BOMB_PLANT
  test('EXPOSED_BOMB_PLANT ignores smoke-covered plants, >2s deaths, and missing bomb streams', () => {
    const clean = detectMatchMistakes(
      makeBaseDeep([
        // covered by active smoke within 190 units
        makeRound(1, [
          { event_id: 'sm1', type: 'smoke', tick: 3000, actor_id: 'steam:202', position: { x: 150, y: 100 } },
          { event_id: 'bp1', type: 'bomb_planted', tick: 3320, actor_id: 'steam:201', position: { x: 100, y: 100 }, area_callout: 'A Site' },
          { event_id: 'kp1', type: 'kill', tick: 3360, actor_id: 'steam:101', target_ids: ['steam:201'], area_callout: 'A Site', data: { attacker_side: 'CT', victim_side: 'T' } },
        ]),
        // planter dies 2.5s after plant (> 2.0s)
        makeRound(2, [
          { event_id: 'bp2', type: 'bomb_planted', tick: 3000, actor_id: 'steam:201', position: { x: 100, y: 100 }, area_callout: 'B Site' },
          { event_id: 'kp2', type: 'kill', tick: 3160, actor_id: 'steam:101', target_ids: ['steam:201'], area_callout: 'B Site', data: { attacker_side: 'CT', victim_side: 'T' } },
        ]),
      ])
    );
    assert.ok(!codesOf(clean).includes('EXPOSED_BOMB_PLANT'));
    assert.equal(clean.evaluations.EXPOSED_BOMB_PLANT.available, true);

    const noBomb = detectMatchMistakes(
      makeBaseDeep([makeRound(1, [{ event_id: 'k0', type: 'kill', tick: 3000, actor_id: 'steam:101', target_ids: ['steam:201'] }])])
    );
    assert.equal(noBomb.evaluations.EXPOSED_BOMB_PLANT.available, false);

    // expired smoke (20s old) -> MUST fire
    const expiredSmoke = detectMatchMistakes(
      makeBaseDeep([makeRound(1, [
        { event_id: 'smx', type: 'smoke', tick: 1000, actor_id: 'steam:202', position: { x: 100, y: 100 } },
        { event_id: 'bpx', type: 'bomb_planted', tick: 2280, actor_id: 'steam:201', position: { x: 100, y: 100 }, area_callout: 'A Site' },
        { event_id: 'kpx', type: 'kill', tick: 2320, actor_id: 'steam:101', target_ids: ['steam:201'], area_callout: 'A Site', data: { attacker_side: 'CT', victim_side: 'T' } },
      ])])
    );
    assert.ok(codesOf(expiredSmoke).includes('EXPOSED_BOMB_PLANT'));
  });

  // Rule 7: LATE_RETAKE_NO_TIME
  test('LATE_RETAKE_NO_TIME respects defuse attempt, active damage, kit vs no-kit, and conservative unknown kit', () => {
    const clean = detectMatchMistakes(
      makeBaseDeep([
        // CT defuse attempted
        makeRound(1, [
          { event_id: 'bp1', type: 'bomb_planted', tick: 2000, actor_id: 'steam:201', area_callout: 'A Site' },
          { event_id: 'df1', type: 'bomb_defuse_start', tick: 4300, actor_id: 'steam:101' },
          { event_id: 'df2', type: 'bomb_defuse_start', tick: 4300, actor_id: 'steam:102' },
          { event_id: 'be1', type: 'bomb_exploded', tick: 4560, area_callout: 'A Site' },
        ]),
        // CT took active damage in final 5s
        makeRound(2, [
          { event_id: 'bp2', type: 'bomb_planted', tick: 2000, actor_id: 'steam:201', area_callout: 'A Site' },
          { event_id: 'dm1', type: 'damage', tick: 4400, actor_id: 'steam:201', target_ids: ['steam:101'], data: { dmg_health: 22 } },
          { event_id: 'dm2', type: 'damage', tick: 4400, actor_id: 'steam:201', target_ids: ['steam:102'], data: { dmg_health: 15 } },
          { event_id: 'be2', type: 'bomb_exploded', tick: 4560, area_callout: 'A Site' },
        ]),
        // Conservative unknown kit at 7.0s remaining (>= 5s) -> NO mistake; kit true at 6.0s -> NO mistake
        makeRound(3, [
          { event_id: 'bp3', type: 'bomb_planted', tick: 2000, actor_id: 'steam:201', area_callout: 'B Site' },
          { event_id: 'be3', type: 'bomb_exploded', tick: 4560, area_callout: 'B Site' },
        ], {
          defuse_kits_by_player: { 'steam:101': true },
          late_retake_remaining_sec_by_player: { 'steam:101': 6.0, 'steam:102': 7.0 },
        }),
      ])
    );
    assert.ok(!codesOf(clean).includes('LATE_RETAKE_NO_TIME'));

    // CT with no kit (has_kit: false) and 8.0s remaining (< 10s) -> MUST fire for 101 only
    const noKitHit = detectMatchMistakes(
      makeBaseDeep([makeRound(1, [
        { event_id: 'bpn', type: 'bomb_planted', tick: 2000, actor_id: 'steam:201', area_callout: 'B Site' },
        { event_id: 'ben', type: 'bomb_exploded', tick: 4560, area_callout: 'B Site' },
      ], {
        defuse_kits_by_player: { 'steam:101': false },
        late_retake_remaining_sec_by_player: { 'steam:101': 8.0, 'steam:102': 8.0 },
      })])
    );
    const lateHits = noKitHit.mistakes.filter((m) => m.code === 'LATE_RETAKE_NO_TIME');
    assert.equal(lateHits.length, 1);
    assert.equal(lateHits[0].player_id, 'steam:101');
  });

  // Rule 8: REPEATED_ZONE_DEATH
  test('REPEATED_ZONE_DEATH rejects <3 deaths, >=25% win rate, and unknown/null callouts', () => {
    const clean = detectMatchMistakes(
      makeBaseDeep([
        makeRound(1, [
          // 2 deaths at Mid (< 3)
          { event_id: 'z1', type: 'kill', tick: 3000, actor_id: 'steam:201', target_ids: ['steam:101'], victim_area_callout: 'Mid', data: { attacker_side: 'T', victim_side: 'CT' } },
          { event_id: 'z2', type: 'kill', tick: 3200, actor_id: 'steam:201', target_ids: ['steam:101'], victim_area_callout: 'Mid', data: { attacker_side: 'T', victim_side: 'CT' } },
          // 3 deaths + 1 kill at Apps (1/4 = 25%, NOT < 25%)
          { event_id: 'a1', type: 'kill', tick: 3400, actor_id: 'steam:201', target_ids: ['steam:101'], victim_area_callout: 'Apps', data: { attacker_side: 'T', victim_side: 'CT' } },
          { event_id: 'a2', type: 'kill', tick: 3500, actor_id: 'steam:201', target_ids: ['steam:101'], victim_area_callout: 'Apps', data: { attacker_side: 'T', victim_side: 'CT' } },
          { event_id: 'a3', type: 'kill', tick: 3600, actor_id: 'steam:201', target_ids: ['steam:101'], victim_area_callout: 'Apps', data: { attacker_side: 'T', victim_side: 'CT' } },
          { event_id: 'a4', type: 'kill', tick: 3700, actor_id: 'steam:101', target_ids: ['steam:201'], attacker_area_callout: 'Apps', data: { attacker_side: 'CT', victim_side: 'T' } },
          // 3 unknown/null callout deaths
          { event_id: 'u1', type: 'kill', tick: 4000, actor_id: 'steam:201', target_ids: ['steam:102'], victim_area_callout: 'unknown', data: { attacker_side: 'T', victim_side: 'CT' } },
          { event_id: 'u2', type: 'kill', tick: 4100, actor_id: 'steam:201', target_ids: ['steam:102'], victim_area_callout: null, data: { attacker_side: 'T', victim_side: 'CT' } },
          { event_id: 'u3', type: 'kill', tick: 4200, actor_id: 'steam:201', target_ids: ['steam:102'], victim_area_callout: '', data: { attacker_side: 'T', victim_side: 'CT' } },
        ]),
      ])
    );
    assert.ok(!codesOf(clean).includes('REPEATED_ZONE_DEATH'));

    // 4 deaths + 1 kill at A Site (20% < 25%) -> MUST fire
    const hit = detectMatchMistakes(
      makeBaseDeep([makeRound(1, [
        { event_id: 'h1', type: 'kill', tick: 3000, actor_id: 'steam:201', target_ids: ['steam:101'], victim_area_callout: 'A Site', data: { attacker_side: 'T', victim_side: 'CT' } },
        { event_id: 'h2', type: 'kill', tick: 3100, actor_id: 'steam:201', target_ids: ['steam:101'], victim_area_callout: 'A Site', data: { attacker_side: 'T', victim_side: 'CT' } },
        { event_id: 'h3', type: 'kill', tick: 3200, actor_id: 'steam:201', target_ids: ['steam:101'], victim_area_callout: 'A Site', data: { attacker_side: 'T', victim_side: 'CT' } },
        { event_id: 'h4', type: 'kill', tick: 3300, actor_id: 'steam:201', target_ids: ['steam:101'], victim_area_callout: 'A Site', data: { attacker_side: 'T', victim_side: 'CT' } },
        { event_id: 'h5', type: 'kill', tick: 3400, actor_id: 'steam:101', target_ids: ['steam:201'], attacker_area_callout: 'A Site', data: { attacker_side: 'CT', victim_side: 'T' } },
      ])])
    );
    const rzHits = hit.mistakes.filter((m) => m.code === 'REPEATED_ZONE_DEATH');
    assert.equal(rzHits.length, 1);
    assert.equal(rzHits[0].area_callout, 'A Site');
    assert.equal(rzHits[0].metric_value, 4);
  });

  // v7.0 Phase 3 · Action 3.1.1: Unified Verdict Contract
  test('v7.0 verdict contract exposes version, capability flags, unified verdicts, good_plays hook, and extended summary', () => {
    assert.equal(VERDICT_ENGINE_VERSION, '7.0.0');
    assert.deepEqual([...VERDICT_POLARITIES], ['mistake', 'good_play']);
    assert.deepEqual([...VERDICT_SCOPES], ['player', 'team']);
    assert.deepEqual([...VERDICT_CONFIDENCES], ['high', 'medium', 'low']);

    // Empty doc -> legacy true, recommend_reupload false (no live rounds)
    const emptyCap = detectDemoCapabilities(null, null);
    assert.equal(emptyCap.is_legacy_demo, true);
    assert.equal(emptyCap.recommend_reupload, false);
    assert.equal(emptyCap.reupload_reason_code, null);
    const emptyRes = detectMatchMistakes(null);
    assert.equal(emptyRes.verdict_engine_version, '7.0.0');
    assert.equal(emptyRes.is_legacy_demo, true);
    assert.deepEqual(emptyRes.good_plays, []);
    assert.deepEqual(emptyRes.verdicts, []);
    assert.equal(emptyRes.summary.total_mistakes, null);
    assert.equal(emptyRes.summary.good_plays_total, null);

    // Legacy v5/v6 doc (has live rounds & kills, lacks throw_snapshot and Model C v2)
    const legacyDoc = makeBaseDeep([
      makeRound(1, [
        {
          event_id: 'lk1', type: 'kill', tick: 1640, actor_id: 'steam:201', target_ids: ['steam:101'],
          area_callout: 'Mid', victim_area_callout: 'Mid',
          data: { victim_active_weapon: 'flashbang', attacker_side: 'T', victim_side: 'CT' },
        },
      ]),
    ], {
      players: [
        { player_id: 'steam:101', team_id: 'team_a', name: 'Alpha' },
        { player_id: 'steam:102', team_id: 'team_a', name: 'Bravo' },
        { player_id: 'steam:201', team_id: 'team_b', name: 'Enemy' },
      ],
    });
    const legCap = detectDemoCapabilities(legacyDoc, null);
    assert.equal(legCap.hasDeathSnapshots, true);
    assert.equal(legCap.hasThrowSnapshots, false);
    assert.equal(legCap.hasModelCV2, false);
    assert.equal(legCap.is_legacy_demo, true);
    assert.equal(legCap.recommend_reupload, true);
    assert.equal(legCap.reupload_reason_code, 'legacy_v5_v6_partial_signals');

    // Full v7 doc + good_play hook -> is_legacy_demo false, merged & sorted verdicts
    const v7Doc = makeBaseDeep([
      makeRound(1, [
        {
          event_id: 'vk1', type: 'kill', tick: 1640, actor_id: 'steam:201', target_ids: ['steam:101'],
          level: 'lower', area_callout: 'B Site', victim_area_callout: 'B Site',
          data: { victim_active_weapon: 'smokegrenade', attacker_side: 'T', victim_side: 'CT' },
        },
      ], {
        utility_throws: [
          {
            throw_id: 'vt1', player_id: 'steam:102', side: 'CT', utility_type: 'flashbang',
            detonate_tick: 1900, utility_model_version: 'model_c_2.0.0',
            throw_snapshot: { tick: 1800, position: { x: 1, y: 2, z: 3 } },
          },
        ],
      }),
    ], {
      players: [
        { player_id: 'steam:101', team_id: 'team_a', name: 'Alpha' },
        { player_id: 'steam:102', team_id: 'team_a', name: 'Bravo' },
        { player_id: 'steam:201', team_id: 'team_b', name: 'Enemy' },
      ],
    });
    const v7Res = detectMatchMistakes(v7Doc, null, {
      goodPlays: [
        {
          id: 'gp_r1_102_1900',
          code: 'HIGH_IMPACT_UTILITY_PLAY',
          scope: 'player',
          confidence: 'high',
          severity: 'high',
          impact_score: 82,
          category: 'utility',
          round_number: 1,
          tick: 1900,
          player_id: 'steam:102',
          team_id: 'team_a',
          side: 'CT',
          area_callout: 'B Site',
          summary_fa: 'فلش مؤثر',
          summary_en: 'High-impact flash',
        },
        // duplicate ID must be deduplicated
        {
          id: 'gp_r1_102_1900',
          code: 'HIGH_IMPACT_UTILITY_PLAY',
          round_number: 1,
          tick: 1900,
          player_id: 'steam:102',
        },
      ],
    });
    assert.equal(v7Res.verdict_engine_version, '7.0.0');
    assert.equal(v7Res.is_legacy_demo, false);
    assert.equal(v7Res.recommend_reupload, false);
    assert.equal(v7Res.capabilities.hasV7Callouts, true);
    assert.equal(v7Res.good_plays.length, 1);
    assert.equal(v7Res.good_plays[0].polarity, 'good_play');
    assert.equal(v7Res.good_plays[0].player_name, 'Bravo');
    assert.equal(v7Res.good_plays[0].round_elapsed_sec, 14.1);
    assert.ok(v7Res.mistakes.length >= 1);
    assert.ok(v7Res.mistakes.every((m) => m.polarity === 'mistake' && m.scope === 'player' && ['high', 'medium', 'low'].includes(m.confidence) && typeof m.impact_score === 'number'));
    assert.equal(v7Res.verdicts.length, v7Res.mistakes.length + v7Res.good_plays.length);
    // Chronological order by (round_number, tick)
    for (let i = 1; i < v7Res.verdicts.length; i += 1) {
      const prev = v7Res.verdicts[i - 1];
      const curr = v7Res.verdicts[i];
      assert.ok((prev.round_number ?? 9999) <= (curr.round_number ?? 9999));
      if (prev.round_number === curr.round_number) {
        assert.ok((prev.tick ?? Number.MAX_SAFE_INTEGER) <= (curr.tick ?? Number.MAX_SAFE_INTEGER));
      }
    }
    assert.equal(v7Res.summary.total_mistakes, v7Res.mistakes.length);
    assert.equal(v7Res.summary.good_plays_total, 1);
    assert.equal(v7Res.summary.by_confidence.high + v7Res.summary.by_confidence.medium + v7Res.summary.by_confidence.low, v7Res.mistakes.length);
    assert.equal(v7Res.summary.by_scope.player + v7Res.summary.by_scope.team, v7Res.mistakes.length);
    assert.equal(v7Res.summary.data_availability.is_legacy_demo, false);

    // Player filter keeps mistakes strictly for pid and includes good_plays
    const p102 = detectPlayerMistakes(v7Doc, null, 'steam:102', {
      goodPlays: v7Res.good_plays,
    });
    assert.equal(p102.verdict_engine_version, '7.0.0');
    assert.equal(p102.mistakes.length, 0);
    assert.equal(p102.good_plays.length, 1);
    assert.equal(p102.verdicts.length, 1);
    assert.equal(p102.summary.good_plays_total, 1);

    // Aggregate summaries handles v7 + legacy summaries cleanly
    const agg = aggregateMistakeSummaries([
      v7Res.summary,
      { status: 'available', total: 2, high: 1, medium: 1, low: 0, by_code: { CAUGHT_WITH_UTILITY: 1, UNKNOWN_FAKE_CODE: 5 } },
    ]);
    assert.equal(agg.total_mistakes, v7Res.summary.total_mistakes + 2);
    assert.equal(agg.good_plays_total, 1);
    assert.equal(agg.by_code.UNKNOWN_FAKE_CODE, undefined);
    assert.equal(agg.by_scope.player, agg.total_mistakes);
    assert.equal(agg.by_scope.team, 0);

    // createVerdictRecord clamps impact_score & normalizes ids
    const clamped = createVerdictRecord({ code: 'CLUTCH_CONVERSION', polarity: 'good_play', scope: 'player', confidence: 'high', impact_score: 140, player_id: '101' }, 1);
    assert.equal(clamped.impact_score, 100);
    assert.equal(clamped.player_id, 'steam:101');
    assert.equal(clamped.mistake_id, null);

    // Shared pure core (3.1.2): zero imports in verdict_engine.mjs, thin re-export wrapper in mistakes.js
    const testDir = path.dirname(fileURLToPath(import.meta.url));
    const coreSrc = fs.readFileSync(path.resolve(testDir, '../verdict_engine.mjs'), 'utf8');
    const mistakesSrc = fs.readFileSync(path.resolve(testDir, '../../server/services/demo-insights/mistakes.js'), 'utf8');
    const coreCodeOnly = coreSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.ok(!/^\s*import\s+/m.test(coreCodeOnly), 'verdict_engine.mjs must maintain zero imports');
    assert.ok(!/\b(?:express|firestore|sheets-store|googleapis)\b/i.test(coreCodeOnly), 'verdict_engine.mjs must have zero server/sheets/firebase coupling');
    assert.ok(coreSrc.includes('const MISTAKE_DEFINITIONS ='), 'MISTAKE_DEFINITIONS declaration must live in verdict_engine.mjs');
    for (const forbidden of ['بهاره', 'فرتنگ', 'لابی']) {
      assert.ok(!coreSrc.includes(forbidden), `verdict_engine.mjs must not contain club term: ${forbidden}`);
    }
    const wrapperFroms = [...mistakesSrc.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
    assert.deepEqual(wrapperFroms, ['../../../demo-extractor/verdict_engine.mjs'], 'mistakes.js must only re-export from verdict_engine.mjs');
    assert.equal(evaluateMatchVerdicts, verdictCore.evaluateMatchVerdicts);
    assert.equal(evaluatePlayerVerdicts, verdictCore.evaluatePlayerVerdicts);
    assert.equal(buildVerdictsCollection, verdictCore.buildVerdictsCollection);
    assert.equal(detectMatchMistakes, mistakesWrapper.detectMatchMistakes);
    assert.equal(detectMatchMistakes, verdictCore.detectMatchMistakes);

    // buildVerdictsCollection produces exact deep.verdicts schema shape
    const col = buildVerdictsCollection(evaluateMatchVerdicts(v7Doc, null, { goodPlays: v7Res.good_plays }));
    assert.equal(col.verdict_engine_version, '7.0.0');
    assert.equal(col.is_legacy_demo, false);
    assert.equal(col.recommend_reupload, false);
    assert.equal(col.reupload_reason_code, null);
    assert.equal(col.mistakes.length, v7Res.mistakes.length);
    assert.equal(col.good_plays.length, v7Res.good_plays.length);
    assert.equal(col.verdicts.length, v7Res.verdicts.length);
    assert.equal(col.summary.total_mistakes, v7Res.summary.total_mistakes);
    assert.equal(col.summary.good_plays_total, 1);
  });

  // Coverage sanity: all 8 mistake codes remain registered
  assert.equal(MISTAKE_CODES.length, 8);

  return { ok: true, passed: checks.length, checks };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const res = runMistakesUnitSuite();
  for (const name of res.checks) {
    console.log(`  [PASS] ${name}`);
  }
  console.log(`\nMISTAKES_UNIT_TEST_OK: ${res.passed}/${res.passed} passed.`);
}
