#!/usr/bin/env node
/* MatchMind CS2 v7.0 — Action 3.2.2 Unit Suite
 * CAUGHT_WITH_UTILITY (c4 + 3s guard), DIED_WITH_UNUSED_UTILITY,
 * Model C v2 per-round WASTED_UTILITY_CLUSTER (ignoring ut.failed when tier present),
 * and TEAM_FLASH_COSTED_DEATH (>=1.5s, <=3.5s window).
 */

import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MISTAKE_CODES,
  V7_UTILITY_VERDICT_CODES,
  evaluateMatchVerdicts,
  buildVerdictsCollection,
} from '../verdict_engine.mjs';

function make5v5Players() {
  return [
    { player_id: 'steam:101', team_id: 'team_a', name: 'A1' },
    { player_id: 'steam:102', team_id: 'team_a', name: 'A2' },
    { player_id: 'steam:103', team_id: 'team_a', name: 'A3' },
    { player_id: 'steam:104', team_id: 'team_a', name: 'A4' },
    { player_id: 'steam:105', team_id: 'team_a', name: 'A5' },
    { player_id: 'steam:201', team_id: 'team_b', name: 'B1' },
    { player_id: 'steam:202', team_id: 'team_b', name: 'B2' },
    { player_id: 'steam:203', team_id: 'team_b', name: 'B3' },
    { player_id: 'steam:204', team_id: 'team_b', name: 'B4' },
    { player_id: 'steam:205', team_id: 'team_b', name: 'B5' },
  ];
}

function makeRound(roundNumber, events = [], extras = {}) {
  return {
    round_id: `r${roundNumber}`,
    round_number: roundNumber,
    phase: 'regulation',
    side_by_team: { team_a: 'T', team_b: 'CT' },
    boundaries: {
      freeze_start_tick: 0,
      live_start_tick: 1000,
      end_tick: 9000,
      official_end_tick: 9200,
      duration_seconds_live: 125.0,
      status: 'complete',
    },
    economy: { team_buy_categories: { team_a: 'full_buy', team_b: 'full_buy' } },
    utility_throws: [],
    events,
    ...extras,
  };
}

function makeDoc(rounds) {
  return {
    tick_rate: 64,
    players: make5v5Players(),
    rounds,
  };
}

function runSuite() {
  const checks = [];
  const test = (name, fn) => {
    fn();
    checks.push(name);
  };

  test('V7_UTILITY_VERDICT_CODES registers new codes while keeping MISTAKE_CODES at 8 legacy codes', () => {
    assert.deepEqual(
      [...V7_UTILITY_VERDICT_CODES],
      ['DIED_WITH_UNUSED_UTILITY', 'TEAM_FLASH_COSTED_DEATH']
    );
    assert.equal(MISTAKE_CODES.length, 8);
  });

  test('CAUGHT_WITH_UTILITY detects c4 and exact grenades, and rejects <3s elapsed deaths', () => {
    const doc = makeDoc([
      makeRound(1, [
        // c4 at 18s -> MUST fire with weapon_id: 'c4'
        {
          event_id: 'c4_ok', type: 'kill', tick: 1000 + Math.round(18 * 64),
          actor_id: 'steam:201', target_ids: ['steam:101'],
          area_callout: 'A Main', victim_area_callout: 'A Main',
          data: { attacker_side: 'CT', victim_side: 'T', victim_active_weapon: 'weapon_c4' },
        },
        // molotov at 22s -> MUST fire with weapon_id: 'molotov'
        {
          event_id: 'mol_ok', type: 'kill', tick: 1000 + Math.round(22 * 64),
          actor_id: 'steam:202', target_ids: ['steam:102'],
          area_callout: 'Yard', victim_area_callout: 'Yard',
          data: { attacker_side: 'CT', victim_side: 'T', victim_active_weapon: 'molotov' },
        },
        // flashbang at 2.0s (< 3.0s) -> MUST NOT fire
        {
          event_id: 'too_early', type: 'kill', tick: 1000 + Math.round(2 * 64),
          actor_id: 'steam:203', target_ids: ['steam:103'],
          area_callout: 'T Spawn', victim_area_callout: 'T Spawn',
          data: { attacker_side: 'CT', victim_side: 'T', victim_active_weapon: 'flashbang' },
        },
      ]),
    ]);

    const res = evaluateMatchVerdicts(doc);
    const caught = res.mistakes.filter((m) => m.code === 'CAUGHT_WITH_UTILITY');
    assert.equal(caught.length, 2);
    assert.ok(caught.some((m) => m.player_id === 'steam:101' && m.weapon_id === 'c4'));
    assert.ok(caught.some((m) => m.player_id === 'steam:102' && m.weapon_id === 'molotov'));
    assert.ok(!caught.some((m) => m.player_id === 'steam:103'));
  });

  test('DIED_WITH_UNUSED_UTILITY enforces >=25s, count/value tiers, zero-throw check, eco & null guards', () => {
    const doc = makeDoc([
      makeRound(1, [
        // 3 items at 32s -> HIGH
        {
          event_id: 'uu_3', type: 'kill', tick: 1000 + Math.round(32 * 64),
          actor_id: 'steam:201', target_ids: ['steam:101'],
          area_callout: 'Hut', victim_area_callout: 'Hut',
          data: {
            attacker_side: 'CT', victim_side: 'T',
            victim_utility_count: 3, victim_utility_value: 800,
            victim_utility_items: ['smokegrenade', 'hegrenade', 'flashbang'],
          },
        },
        // 2 items ($700, 0 throws) at 40s -> MEDIUM
        {
          event_id: 'uu_2_med', type: 'kill', tick: 1000 + Math.round(40 * 64),
          actor_id: 'steam:202', target_ids: ['steam:102'],
          area_callout: 'Ramp', victim_area_callout: 'Ramp',
          data: {
            attacker_side: 'CT', victim_side: 'T',
            victim_utility_count: 2, victim_utility_value: 700,
            victim_utility_items: ['molotov', 'smokegrenade'],
          },
        },
        // 2 items ($900, 0 throws) at 42s -> HIGH
        {
          event_id: 'uu_2_hi', type: 'kill', tick: 1000 + Math.round(42 * 64),
          actor_id: 'steam:203', target_ids: ['steam:103'],
          area_callout: 'Yard', victim_area_callout: 'Yard',
          data: {
            attacker_side: 'CT', victim_side: 'T',
            victim_utility_count: 2, victim_utility_value: 900,
            victim_utility_items: ['molotov', 'incgrenade'],
          },
        },
        // 2 items ($700) BUT player already threw 1 flash before death -> MUST NOT fire
        {
          event_id: 'uu_2_used', type: 'kill', tick: 1000 + Math.round(45 * 64),
          actor_id: 'steam:204', target_ids: ['steam:104'],
          area_callout: 'Secret', victim_area_callout: 'Secret',
          data: { attacker_side: 'CT', victim_side: 'T', victim_utility_count: 2, victim_utility_value: 700 },
        },
      ], {
        utility_throws: [
          { throw_id: 't104', player_id: 'steam:104', side: 'T', utility_type: 'flashbang', throw_tick: 1500, detonate_tick: 1600 },
        ],
      }),
      // Eco round with 3 items at 35s -> MUST NOT fire
      makeRound(2, [
        {
          event_id: 'uu_eco', type: 'kill', tick: 1000 + Math.round(35 * 64),
          actor_id: 'steam:201', target_ids: ['steam:101'],
          data: { attacker_side: 'CT', victim_side: 'T', victim_utility_count: 3, victim_utility_value: 800 },
        },
      ], { economy: { team_buy_categories: { team_a: 'eco', team_b: 'full_buy' } } }),
      // Missing victim_utility_count (null) -> MUST NOT fire
      makeRound(3, [
        {
          event_id: 'uu_null', type: 'kill', tick: 1000 + Math.round(45 * 64),
          actor_id: 'steam:201', target_ids: ['steam:101'],
          data: { attacker_side: 'CT', victim_side: 'T', victim_utility_count: null },
        },
      ]),
      // 3 items at 18s (< 25s) -> MUST NOT fire
      makeRound(4, [
        {
          event_id: 'uu_early', type: 'kill', tick: 1000 + Math.round(18 * 64),
          actor_id: 'steam:205', target_ids: ['steam:105'],
          area_callout: 'Lobby', victim_area_callout: 'Lobby',
          data: { attacker_side: 'CT', victim_side: 'T', victim_utility_count: 3, victim_utility_value: 900 },
        },
      ]),
    ]);

    const res = evaluateMatchVerdicts(doc);
    const uu = res.verdicts.filter((v) => v.code === 'DIED_WITH_UNUSED_UTILITY');
    assert.equal(uu.length, 3);
    assert.equal(uu.find((v) => v.player_id === 'steam:101').confidence, 'high');
    assert.equal(uu.find((v) => v.player_id === 'steam:102').confidence, 'medium');
    assert.equal(uu.find((v) => v.player_id === 'steam:103').confidence, 'high');
  });

  test('WASTED_UTILITY_CLUSTER uses Model C v2 utility_impact_tier per-round and ignores ut.failed when tier is present', () => {
    const doc = makeDoc([
      makeRound(1, [], {
        utility_throws: [
          // steam:101: 2 wasted_failed in same round (high + medium -> aligned medium)
          {
            throw_id: 'mc1', player_id: 'steam:101', side: 'T', utility_type: 'flashbang',
            detonate_tick: 2100, end_area_callout: 'Yard',
            utility_impact_tier: 'wasted_failed', utility_confidence: 'high',
            utility_model_version: 'model_c_2.0.0',
          },
          {
            throw_id: 'mc2', player_id: 'steam:101', side: 'T', utility_type: 'hegrenade',
            detonate_tick: 2400, end_area_callout: 'Yard',
            utility_impact_tier: 'wasted_failed', utility_confidence: 'medium',
            utility_model_version: 'model_c_2.0.0',
          },
          // steam:102: 3 neutral_insufficient with stale failed: true -> MUST NOT fire!
          {
            throw_id: 'ni1', player_id: 'steam:102', side: 'T', utility_type: 'flashbang',
            detonate_tick: 2100, failed: true,
            utility_impact_tier: 'neutral_insufficient', utility_confidence: 'none',
          },
          {
            throw_id: 'ni2', player_id: 'steam:102', side: 'T', utility_type: 'hegrenade',
            detonate_tick: 2200, failed: true,
            utility_impact_tier: 'neutral_insufficient', utility_confidence: 'none',
          },
          {
            throw_id: 'ni3', player_id: 'steam:102', side: 'T', utility_type: 'flashbang',
            detonate_tick: 2300, failed: true,
            utility_impact_tier: 'neutral_insufficient', utility_confidence: 'none',
          },
          // steam:103: 1 costly self-flash wasted_failed (high confidence) -> MUST fire
          {
            throw_id: 'sf1', player_id: 'steam:103', side: 'T', utility_type: 'flashbang',
            detonate_tick: 2500, end_area_callout: 'Hut', self_blind_duration_sec: 2.1,
            utility_impact_tier: 'wasted_failed', utility_confidence: 'high',
          },
          // steam:104: 2 wasted_failed marked is_post_wipe_noise -> MUST NOT fire
          {
            throw_id: 'pw1', player_id: 'steam:104', side: 'T', utility_type: 'flashbang',
            detonate_tick: 2600, utility_impact_tier: 'wasted_failed', utility_confidence: 'high',
            throw_snapshot: { is_post_wipe_noise: true },
          },
          {
            throw_id: 'pw2', player_id: 'steam:104', side: 'T', utility_type: 'hegrenade',
            detonate_tick: 2700, utility_impact_tier: 'wasted_failed', utility_confidence: 'high',
            throw_snapshot: { is_post_wipe_noise: true },
          },
          // steam:105: popped_midair molotov that Model C rated direct_impact -> MUST NOT fire
          {
            throw_id: 'm_good', player_id: 'steam:105', side: 'T', utility_type: 'molotov',
            detonate_tick: 2800, popped_midair: true,
            utility_impact_tier: 'direct_impact', utility_confidence: 'high',
          },
        ],
      }),
    ]);

    const res = evaluateMatchVerdicts(doc);
    const wc = res.verdicts.filter((v) => v.code === 'WASTED_UTILITY_CLUSTER');
    assert.equal(wc.length, 2, `Expected 2 Model C WASTED_UTILITY_CLUSTER verdicts, got ${JSON.stringify(wc)}`);
    const p101 = wc.find((v) => v.player_id === 'steam:101');
    const p103 = wc.find((v) => v.player_id === 'steam:103');
    assert.equal(p101.round_number, 1);
    assert.equal(p101.confidence, 'medium');
    assert.equal(p101.evidence.source, 'model_c_v2');
    assert.equal(p101.evidence.wasted_count, 2);
    assert.equal(p103.round_number, 1);
    assert.equal(p103.confidence, 'high');
    assert.equal(p103.evidence.costly_self_or_team, true);
    assert.ok(!wc.some((v) => v.player_id === 'steam:102'));
    assert.ok(!wc.some((v) => v.player_id === 'steam:104'));
    assert.ok(!wc.some((v) => v.player_id === 'steam:105'));
  });

  test('TEAM_FLASH_COSTED_DEATH checks >=1.5s & <=3.5s, throw-level fallback, deduplication & collection parity', () => {
    const doc = makeDoc([
      makeRound(1, [
        // Exact 1.5s team flash + death 3.5s later (inclusive!) -> MUST fire HIGH
        { event_id: 'tf_b1', type: 'blind', tick: 2000, actor_id: 'steam:101', target_ids: ['steam:102'], data: { duration: 1.5, attacker_side: 'T', victim_side: 'T' } },
        { event_id: 'tf_k1', type: 'kill', tick: 2000 + Math.round(3.5 * 64), actor_id: 'steam:201', target_ids: ['steam:102'], area_callout: 'Hut', data: { attacker_side: 'CT', victim_side: 'T' } },
        // 2.0s team flash + death 3.8s later (> 3.5s) -> MUST NOT fire TEAM_FLASH_COSTED_DEATH
        { event_id: 'tf_b2', type: 'blind', tick: 3000, actor_id: 'steam:103', target_ids: ['steam:104'], data: { duration: 2.0, attacker_side: 'T', victim_side: 'T' } },
        { event_id: 'tf_k2', type: 'kill', tick: 3000 + Math.round(3.8 * 64), actor_id: 'steam:202', target_ids: ['steam:104'], area_callout: 'Yard', data: { attacker_side: 'CT', victim_side: 'T' } },
        // 2.5s team flash for steam:105 killed at 4100 (covered via both blind & throw -> deduplicated to 1)
        { event_id: 'tf_b3', type: 'blind', tick: 4000, actor_id: 'steam:102', target_ids: ['steam:105'], data: { duration: 2.5, attacker_side: 'T', victim_side: 'T' } },
        { event_id: 'tf_k3', type: 'kill', tick: 4100, actor_id: 'steam:203', target_ids: ['steam:105'], area_callout: 'A Site', data: { attacker_side: 'CT', victim_side: 'T' } },
      ], {
        utility_throws: [
          {
            throw_id: 'tf_u3', player_id: 'steam:102', side: 'T', utility_type: 'flashbang',
            detonate_tick: 4000, team_blind_duration_sec: 2.5, team_blind_player_ids: ['steam:105'],
          },
        ],
      }),
    ]);

    const res = evaluateMatchVerdicts(doc);
    const tfc = res.verdicts.filter((v) => v.code === 'TEAM_FLASH_COSTED_DEATH');
    assert.equal(tfc.length, 2);
    assert.ok(tfc.every((v) => v.confidence === 'high' && v.scope === 'player'));
    assert.ok(tfc.some((v) => v.player_id === 'steam:101' && v.evidence.victim_id === 'steam:102'));
    assert.ok(tfc.some((v) => v.player_id === 'steam:102' && v.evidence.victim_id === 'steam:105'));
    // Deduplication: tf_k3 must NOT appear as both FATAL_TEAM_FLASH and TEAM_FLASH_COSTED_DEATH in verdicts
    assert.ok(!res.verdicts.some((v) => v.code === 'FATAL_TEAM_FLASH' && v.event_ids.includes('tf_k3')));
    // Legacy mistakes[] preserves FATAL_TEAM_FLASH for tf_k3 and tf_k2
    assert.ok(res.mistakes.some((m) => m.code === 'FATAL_TEAM_FLASH' && m.event_ids.includes('tf_k3')));
    assert.ok(res.mistakes.some((m) => m.code === 'FATAL_TEAM_FLASH' && m.event_ids.includes('tf_k2')));

    const col = buildVerdictsCollection(res);
    assert.equal(col.verdicts.length, col.mistakes.length + col.good_plays.length);
    assert.equal(col.summary.total_mistakes, col.mistakes.length);
    assert.equal(col.summary.by_code.TEAM_FLASH_COSTED_DEATH, 2);
  });

  return { ok: true, passed: checks.length, checks };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const res = runSuite();
  for (const name of res.checks) {
    console.log(`  [PASS] ${name}`);
  }
  console.log(`\nVERDICT_UTILITY_RULES_TEST_OK: ${res.passed}/${res.passed} passed.`);
}

export { runSuite as runVerdictUtilityRulesSuite };
