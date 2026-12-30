#!/usr/bin/env node
/* MatchMind CS2 v7.0 — Action 3.3.1 Unit Suite
 * Key Individual & Team Good Play Verdicts (polarity: 'good_play'):
 * KEY_OPENING_IMPACT, CLEAN_TRADE_EXECUTION, CLUTCH_CONVERSION,
 * HIGH_IMPACT_UTILITY_PLAY (Model C v2 + Nuke door-break follow-up guard),
 * and DISCIPLINED_TEAM_CONVERSION.
 */

import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MISTAKE_CODES,
  V7_GOOD_PLAY_CODES,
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

  test('V7_GOOD_PLAY_CODES registers all 5 codes while preserving 8 legacy MISTAKE_CODES', () => {
    assert.deepEqual(
      [...V7_GOOD_PLAY_CODES],
      [
        'KEY_OPENING_IMPACT',
        'CLEAN_TRADE_EXECUTION',
        'CLUTCH_CONVERSION',
        'HIGH_IMPACT_UTILITY_PLAY',
        'DISCIPLINED_TEAM_CONVERSION',
      ]
    );
    assert.equal(MISTAKE_CODES.length, 8);
  });

  test('KEY_OPENING_IMPACT reads key_events, timeline & explicit swing; rejects lost/anti-eco/low/null/negative', () => {
    const doc = makeDoc([
      // R1: Won round, full vs full, swing via round_swing.key_events (+18.5) -> FIRE
      makeRound(1, [
        { event_id: 'ko1', type: 'kill', tick: 2000, actor_id: 'steam:101', target_ids: ['steam:201'], area_callout: 'Outside', data: { attacker_side: 'T', victim_side: 'CT' } },
      ], {
        economy: {
          team_buy_categories: { team_a: 'full_buy', team_b: 'full_buy' },
          team_avg_equipment_values: { team_a: 4200, team_b: 4300 },
        },
        round_swing: { key_events: [{ event_id: 'ko1', swing_pct: 18.5 }] },
        outcome: { winner_side: 'T', winner_team_id: 'team_a', reason: 'elimination' },
      }),
      // R2: Won round, CT underdog, swing via win_prob_timeline delta_ct_pct (+16.0) -> FIRE
      makeRound(2, [
        { event_id: 'ko2', type: 'kill', tick: 2000, actor_id: 'steam:201', target_ids: ['steam:101'], data: { attacker_side: 'CT', victim_side: 'T' } },
      ], {
        economy: {
          team_buy_categories: { team_a: 'full_buy', team_b: 'force' },
          team_avg_equipment_values: { team_a: 4400, team_b: 2400 },
        },
        win_prob_timeline: [{ event_id: 'ko2', delta_ct_pct: 16.0 }],
        outcome: { winner_side: 'CT', winner_team_id: 'team_b', reason: 'elimination' },
      }),
      // R3: Won round, explicit data.win_prob_delta_pct (+21.0) -> FIRE
      makeRound(3, [
        { event_id: 'ko3', type: 'kill', tick: 2000, actor_id: 'steam:102', target_ids: ['steam:202'], data: { attacker_side: 'T', victim_side: 'CT', win_prob_delta_pct: 21.0 } },
      ], {
        outcome: { winner_side: 'T', winner_team_id: 'team_a', reason: 'elimination' },
      }),
      // R4: Lost round despite +20 swing -> MUST NOT fire
      makeRound(4, [
        { event_id: 'ko4', type: 'kill', tick: 2000, actor_id: 'steam:101', target_ids: ['steam:201'], data: { attacker_side: 'T', victim_side: 'CT', win_prob_delta_pct: 20.0 } },
      ], {
        outcome: { winner_side: 'CT', winner_team_id: 'team_b', reason: 'elimination' },
      }),
      // R5: Anti-eco farming (full $4500 vs eco $800) -> MUST NOT fire
      makeRound(5, [
        { event_id: 'ko5', type: 'kill', tick: 2000, actor_id: 'steam:101', target_ids: ['steam:201'], data: { attacker_side: 'T', victim_side: 'CT', win_prob_delta_pct: 19.0 } },
      ], {
        economy: {
          team_buy_categories: { team_a: 'full_buy', team_b: 'eco' },
          team_avg_equipment_values: { team_a: 4500, team_b: 800 },
        },
        outcome: { winner_side: 'T', winner_team_id: 'team_a', reason: 'elimination' },
      }),
      // R6: Swing below threshold (+12.0 < +15.0) -> MUST NOT fire
      makeRound(6, [
        { event_id: 'ko6', type: 'kill', tick: 2000, actor_id: 'steam:101', target_ids: ['steam:201'], data: { attacker_side: 'T', victim_side: 'CT', win_prob_delta_pct: 12.0 } },
      ], {
        outcome: { winner_side: 'T', winner_team_id: 'team_a', reason: 'elimination' },
      }),
      // R7: Missing swing (null) -> MUST NOT fire
      makeRound(7, [
        { event_id: 'ko7', type: 'kill', tick: 2000, actor_id: 'steam:101', target_ids: ['steam:201'], data: { attacker_side: 'T', victim_side: 'CT' } },
      ], {
        outcome: { winner_side: 'T', winner_team_id: 'team_a', reason: 'elimination' },
      }),
      // R8: Negative signed swing in key_events (-19.0) -> MUST NOT fire
      makeRound(8, [
        { event_id: 'ko8', type: 'kill', tick: 2000, actor_id: 'steam:101', target_ids: ['steam:201'], data: { attacker_side: 'T', victim_side: 'CT' } },
      ], {
        round_swing: { key_events: [{ event_id: 'ko8', swing_pct: -19.0 }] },
        outcome: { winner_side: 'T', winner_team_id: 'team_a', reason: 'elimination' },
      }),
    ]);

    const res = evaluateMatchVerdicts(doc);
    const hits = res.good_plays.filter((g) => g.code === 'KEY_OPENING_IMPACT');
    assert.equal(hits.length, 3);
    assert.deepEqual(hits.map((h) => h.round_number).sort((a, b) => a - b), [1, 2, 3]);
    assert.ok(hits.every((h) => h.polarity === 'good_play' && h.scope === 'player' && h.confidence === 'high'));
    assert.equal(hits.find((h) => h.round_number === 1).metric_value, 18.5);
    assert.equal(hits.find((h) => h.round_number === 2).player_id, 'steam:201');
  });

  test('CLEAN_TRADE_EXECUTION fires on <=3.0s refrag restoring parity/advantage; rejects slow/wrong/still-down', () => {
    const doc = makeDoc([
      // R1: T dies (4v5), T2 refrags killer in 1.5s (4v4 parity) -> FIRE
      makeRound(1, [
        { event_id: 'ct1a', type: 'kill', tick: 2000, actor_id: 'steam:201', target_ids: ['steam:101'], data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'ct1b', type: 'kill', tick: 2096, actor_id: 'steam:102', target_ids: ['steam:201'], data: { attacker_side: 'T', victim_side: 'CT' } },
      ]),
      // R2: T dies (4v5), T2 refrags killer in 4.0s (> 3.0s) -> MUST NOT fire
      makeRound(2, [
        { event_id: 'ct2a', type: 'kill', tick: 2000, actor_id: 'steam:201', target_ids: ['steam:101'], data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'ct2b', type: 'kill', tick: 2256, actor_id: 'steam:102', target_ids: ['steam:201'], data: { attacker_side: 'T', victim_side: 'CT' } },
      ]),
      // R3: T dies to B1, T2 kills B2 (not the killer) in 1.0s -> MUST NOT fire
      makeRound(3, [
        { event_id: 'ct3a', type: 'kill', tick: 2000, actor_id: 'steam:201', target_ids: ['steam:101'], data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'ct3b', type: 'kill', tick: 2064, actor_id: 'steam:102', target_ids: ['steam:202'], data: { attacker_side: 'T', victim_side: 'CT' } },
      ]),
      // R4: T loses 2 players (3v5), T3 refrags B1 in 1.0s (3v4, still down in numbers) -> MUST NOT fire
      makeRound(4, [
        { event_id: 'ct4a', type: 'kill', tick: 2000, actor_id: 'steam:201', target_ids: ['steam:101'], data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'ct4b', type: 'kill', tick: 2040, actor_id: 'steam:202', target_ids: ['steam:102'], data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'ct4c', type: 'kill', tick: 2100, actor_id: 'steam:103', target_ids: ['steam:202'], data: { attacker_side: 'T', victim_side: 'CT' } },
      ]),
    ]);

    const res = evaluateMatchVerdicts(doc);
    const hits = res.good_plays.filter((g) => g.code === 'CLEAN_TRADE_EXECUTION');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].round_number, 1);
    assert.equal(hits[0].player_id, 'steam:102');
    assert.equal(hits[0].evidence.trade_time_sec, 1.5);
    assert.equal(hits[0].evidence.scoreline_after, '4v4');
  });

  test('CLUTCH_CONVERSION fires only on won clutches (1v1/1v2/1v3+) and rejects saved/lost', () => {
    const doc = makeDoc([
      makeRound(1, [], {
        clutch_events: [
          { player_id: 'steam:101', team_id: 'team_a', side: 'T', situation: '1v2', won: true, outcome: 'won', start_tick: 5000, event_ids: ['cl_w1'] },
          { player_id: 'steam:202', team_id: 'team_b', side: 'CT', situation: '1v3+', won: false, outcome: 'saved', start_tick: 6000 },
          { player_id: 'steam:203', team_id: 'team_b', side: 'CT', situation: '1v1', won: false, outcome: 'lost', start_tick: 7000 },
        ],
      }),
      makeRound(2, [], {
        clutch_events: [
          { player_id: 'steam:201', team_id: 'team_b', side: 'CT', situation: '1v3+', won: true, outcome: 'won', start_tick: 6200, event_ids: ['cl_w2'] },
        ],
      }),
    ]);

    const res = evaluateMatchVerdicts(doc);
    const hits = res.good_plays.filter((g) => g.code === 'CLUTCH_CONVERSION');
    assert.equal(hits.length, 2);
    assert.equal(hits.find((h) => h.round_number === 1).evidence.situation, '1v2');
    assert.equal(hits.find((h) => h.round_number === 1).impact_score, 88);
    assert.equal(hits.find((h) => h.round_number === 2).evidence.situation, '1v3+');
    assert.equal(hits.find((h) => h.round_number === 2).impact_score, 96);
  });

  test('HIGH_IMPACT_UTILITY_PLAY enforces score>=78, confidence, noise & Nuke door-break follow-up guard', () => {
    const doc = makeDoc([
      makeRound(1, [
        { event_id: 'bp1', type: 'bomb_planted', tick: 4000, actor_id: 'steam:101', area_callout: 'A Site' },
      ], {
        outcome: { winner_side: 'CT', winner_team_id: 'team_b', reason: 'bomb_defused' },
        utility_throws: [
          // 1) Direct impact score 84, high conf -> FIRE
          { throw_id: 'ut_ok_dir', player_id: 'steam:101', side: 'T', utility_type: 'hegrenade', utility_score: 84, utility_impact_tier: 'direct_impact', utility_confidence: 'high', damage_dealt: 62, throw_tick: 2200, detonate_tick: 2300 },
          // 2) Won CT post-plant tactical_denial smoke score 80 -> FIRE
          { throw_id: 'ut_ok_smk', player_id: 'steam:201', side: 'CT', utility_type: 'smokegrenade', utility_score: 80, utility_impact_tier: 'tactical_denial', utility_confidence: 'high', throw_tick: 4500, detonate_tick: 4650 },
          // 3) Score 74 (< 78) -> REJECT
          { throw_id: 'ut_low_sc', player_id: 'steam:102', side: 'T', utility_type: 'flashbang', utility_score: 74, utility_impact_tier: 'direct_impact', utility_confidence: 'high', throw_tick: 2500, detonate_tick: 2600 },
          // 4) Low confidence -> REJECT
          { throw_id: 'ut_low_cf', player_id: 'steam:103', side: 'T', utility_type: 'molotov', utility_score: 88, utility_impact_tier: 'direct_impact', utility_confidence: 'low', throw_tick: 2700, detonate_tick: 2800 },
          // 5) Post-wipe noise -> REJECT
          { throw_id: 'ut_noise', player_id: 'steam:104', side: 'T', utility_type: 'hegrenade', utility_score: 90, utility_impact_tier: 'direct_impact', utility_confidence: 'high', throw_snapshot: { is_post_wipe_noise: true }, throw_tick: 8000, detonate_tick: 8100 },
          // 6) Nuke door_break_he WITHOUT follow-up -> REJECT
          { throw_id: 'ut_db_no', player_id: 'steam:101', side: 'T', utility_type: 'hegrenade', utility_score: 85, utility_impact_tier: 'direct_impact', utility_confidence: 'high', good_play_reason: 'door_break_he', damage_dealt: 0, smoke_break_followup: false, throw_tick: 2100, detonate_tick: 2200 },
          // 7) Nuke smoke_break WITH smoke_break_followup: true -> FIRE
          { throw_id: 'ut_db_ok', player_id: 'steam:102', side: 'T', utility_type: 'hegrenade', utility_score: 82, utility_impact_tier: 'direct_impact', utility_confidence: 'high', good_play_reason: 'smoke_break', damage_dealt: 0, smoke_break_followup: true, throw_tick: 2150, detonate_tick: 2250 },
          // 8) Nuke door_break WITH damage_dealt >= 25 -> FIRE
          { throw_id: 'ut_db_dmg', player_id: 'steam:103', side: 'T', utility_type: 'hegrenade', utility_score: 81, utility_impact_tier: 'direct_impact', utility_confidence: 'high', good_play_reason: 'door_break_he', damage_dealt: 32, smoke_break_followup: false, throw_tick: 2250, detonate_tick: 2350 },
          // 9) Missing detonate/throw tick on post-plant smoke -> REJECT (null guard)
          { throw_id: 'ut_smk_null', player_id: 'steam:202', side: 'CT', utility_type: 'smokegrenade', utility_score: 82, utility_impact_tier: 'tactical_denial', utility_confidence: 'high' },
        ],
      }),
    ]);

    const res = evaluateMatchVerdicts(doc);
    const hits = res.good_plays.filter((g) => g.code === 'HIGH_IMPACT_UTILITY_PLAY');
    const ids = hits.map((h) => h.event_ids[0]).sort();
    assert.deepEqual(ids, ['ut_db_dmg', 'ut_db_ok', 'ut_ok_dir', 'ut_ok_smk']);
  });

  test('DISCIPLINED_TEAM_CONVERSION covers eco_upset, coordinated_retake, disciplined_post_plant & collection consistency', () => {
    const doc = makeDoc([
      // R1: T eco ($850) beats CT full_buy ($4500) -> eco_upset
      makeRound(1, [], {
        economy: {
          team_buy_categories: { team_a: 'eco', team_b: 'full_buy' },
          team_avg_equipment_values: { team_a: 850, team_b: 4500 },
        },
        outcome: { winner_side: 'T', winner_team_id: 'team_a', reason: 'elimination' },
      }),
      // R2: CT defuses after reaching even/advantage post-plant -> coordinated_retake
      makeRound(2, [
        { event_id: 'r2p', type: 'bomb_planted', tick: 4000, actor_id: 'steam:101', area_callout: 'B Site' },
        { event_id: 'r2k1', type: 'kill', tick: 4500, actor_id: 'steam:201', target_ids: ['steam:101'], data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'r2d', type: 'bomb_defused', tick: 6000, actor_id: 'steam:202', area_callout: 'B Site' },
      ], {
        outcome: { winner_side: 'CT', winner_team_id: 'team_b', reason: 'bomb_defused' },
      }),
      // R3: T wins post-plant with 1 T death (<= 1) -> disciplined_post_plant
      makeRound(3, [
        { event_id: 'r3p', type: 'bomb_planted', tick: 4000, actor_id: 'steam:101', area_callout: 'A Site' },
        { event_id: 'r3k1', type: 'kill', tick: 4600, actor_id: 'steam:201', target_ids: ['steam:101'], data: { attacker_side: 'CT', victim_side: 'T' } },
      ], {
        outcome: { winner_side: 'T', winner_team_id: 'team_a', reason: 'target_bombed' },
      }),
      // R4: Pistol vs pistol -> MUST NOT fire eco_upset
      makeRound(4, [], {
        economy: {
          team_buy_categories: { team_a: 'pistol', team_b: 'pistol' },
          team_avg_equipment_values: { team_a: 800, team_b: 800 },
        },
        outcome: { winner_side: 'T', winner_team_id: 'team_a', reason: 'elimination' },
      }),
      // R5: T wins post-plant with 2 T deaths (> 1) -> MUST NOT fire disciplined_post_plant
      makeRound(5, [
        { event_id: 'r5p', type: 'bomb_planted', tick: 4000, actor_id: 'steam:101', area_callout: 'A Site' },
        { event_id: 'r5k1', type: 'kill', tick: 4400, actor_id: 'steam:201', target_ids: ['steam:101'], data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'r5k2', type: 'kill', tick: 4800, actor_id: 'steam:202', target_ids: ['steam:102'], data: { attacker_side: 'CT', victim_side: 'T' } },
      ], {
        outcome: { winner_side: 'T', winner_team_id: 'team_a', reason: 'target_bombed' },
      }),
    ]);

    const res = evaluateMatchVerdicts(doc);
    const hits = res.good_plays.filter((g) => g.code === 'DISCIPLINED_TEAM_CONVERSION');
    assert.equal(hits.length, 3);
    assert.ok(hits.every((h) => h.scope === 'team' && h.player_id === null && h.polarity === 'good_play'));
    assert.equal(hits.find((h) => h.round_number === 1).evidence.conversion_type, 'eco_upset');
    assert.equal(hits.find((h) => h.round_number === 2).evidence.conversion_type, 'coordinated_retake');
    assert.equal(hits.find((h) => h.round_number === 3).evidence.conversion_type, 'disciplined_post_plant');

    const col = buildVerdictsCollection(res);
    assert.equal(col.verdicts.length, col.mistakes.length + col.good_plays.length);
    assert.equal(col.summary.good_plays_total, col.good_plays.length);
    assert.equal(col.summary.by_code.DISCIPLINED_TEAM_CONVERSION, undefined);
    assert.equal(col.good_plays.filter((g) => g.code === 'DISCIPLINED_TEAM_CONVERSION').length, 3);
  });

  return { ok: true, passed: checks.length, checks };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const res = runSuite();
  for (const name of res.checks) {
    console.log(`  [PASS] ${name}`);
  }
  console.log(`\nVERDICT_GOOD_PLAY_RULES_TEST_OK: ${res.passed}/${res.passed} passed.`);
}

export { runSuite as runVerdictGoodPlayRulesSuite };
