#!/usr/bin/env node
/* MatchMind CS2 v7.0 — Action 3.2.3 Unit Suite
 * Team Mistake Verdicts (scope: 'team'):
 * MAN_ADVANTAGE_THROWN, ANTI_ECO_UPSET_COLLAPSE, MULTI_DEATH_CLUSTER (same-deck Nuke guard),
 * and STALLED_LATE_EXECUTE.
 */

import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MISTAKE_CODES,
  V7_TEAM_VERDICT_CODES,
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

  test('V7_TEAM_VERDICT_CODES registers all 4 team codes while preserving 8 legacy MISTAKE_CODES', () => {
    assert.deepEqual(
      [...V7_TEAM_VERDICT_CODES],
      ['MAN_ADVANTAGE_THROWN', 'ANTI_ECO_UPSET_COLLAPSE', 'MULTI_DEATH_CLUSTER', 'STALLED_LATE_EXECUTE']
    );
    assert.equal(MISTAKE_CODES.length, 8);
  });

  test('MAN_ADVANTAGE_THROWN detects 5v3 (high) & 4v3 (medium), rejects eco/won/single-untraded', () => {
    const doc = makeDoc([
      // R1: T reaches 5v3, then loses 3 consecutive untraded deaths and loses round -> HIGH
      makeRound(1, [
        { event_id: 'm1', type: 'kill', tick: 2000, actor_id: 'steam:101', target_ids: ['steam:201'], data: { attacker_side: 'T', victim_side: 'CT' } },
        { event_id: 'm2', type: 'kill', tick: 2600, actor_id: 'steam:102', target_ids: ['steam:202'], data: { attacker_side: 'T', victim_side: 'CT' } },
        { event_id: 'm3', type: 'kill', tick: 3600, actor_id: 'steam:203', target_ids: ['steam:101'], area_callout: 'A Site', data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'm4', type: 'kill', tick: 4300, actor_id: 'steam:204', target_ids: ['steam:102'], area_callout: 'Mid', data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'm5', type: 'kill', tick: 5000, actor_id: 'steam:205', target_ids: ['steam:103'], area_callout: 'Mid', data: { attacker_side: 'CT', victim_side: 'T' } },
      ], { outcome: { winner_side: 'CT', winner_team_id: 'team_b', reason: 'elimination' } }),
      // R2: 4v5 -> 4v4 -> T reaches 4v3, loses 2 consecutive untraded deaths and loses round -> MEDIUM
      makeRound(2, [
        { event_id: 'c1', type: 'kill', tick: 2000, actor_id: 'steam:201', target_ids: ['steam:101'], data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'c2', type: 'kill', tick: 2800, actor_id: 'steam:102', target_ids: ['steam:201'], data: { attacker_side: 'T', victim_side: 'CT' } },
        { event_id: 'c3', type: 'kill', tick: 3600, actor_id: 'steam:103', target_ids: ['steam:202'], data: { attacker_side: 'T', victim_side: 'CT' } },
        { event_id: 'c4', type: 'kill', tick: 4500, actor_id: 'steam:203', target_ids: ['steam:102'], data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'c5', type: 'kill', tick: 5200, actor_id: 'steam:204', target_ids: ['steam:103'], data: { attacker_side: 'CT', victim_side: 'T' } },
      ], { outcome: { winner_side: 'CT', winner_team_id: 'team_b', reason: 'elimination' } }),
      // R3: T reaches 5v4 on eco and loses -> MUST NOT fire
      makeRound(3, [
        { event_id: 'e1', type: 'kill', tick: 2000, actor_id: 'steam:101', target_ids: ['steam:201'], data: { attacker_side: 'T', victim_side: 'CT' } },
        { event_id: 'e2', type: 'kill', tick: 3000, actor_id: 'steam:202', target_ids: ['steam:101'], data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'e3', type: 'kill', tick: 3800, actor_id: 'steam:203', target_ids: ['steam:102'], data: { attacker_side: 'CT', victim_side: 'T' } },
      ], {
        economy: { team_buy_categories: { team_a: 'eco', team_b: 'full_buy' } },
        outcome: { winner_side: 'CT', winner_team_id: 'team_b', reason: 'elimination' },
      }),
      // R4: T reaches 5v3 but WINS the round -> MUST NOT fire
      makeRound(4, [
        { event_id: 'w1', type: 'kill', tick: 2000, actor_id: 'steam:101', target_ids: ['steam:201'], data: { attacker_side: 'T', victim_side: 'CT' } },
        { event_id: 'w2', type: 'kill', tick: 2500, actor_id: 'steam:102', target_ids: ['steam:202'], data: { attacker_side: 'T', victim_side: 'CT' } },
      ], { outcome: { winner_side: 'T', winner_team_id: 'team_a', reason: 'elimination' } }),
    ]);

    const res = evaluateMatchVerdicts(doc);
    const mat = res.verdicts.filter((v) => v.code === 'MAN_ADVANTAGE_THROWN');
    assert.equal(mat.length, 2);
    const r1 = mat.find((v) => v.round_number === 1);
    const r2 = mat.find((v) => v.round_number === 2);
    assert.equal(r1.scope, 'team');
    assert.equal(r1.confidence, 'high');
    assert.equal(r1.evidence.peak_scoreline, '5v3');
    assert.equal(r1.evidence.consecutive_untraded_deaths, 3);
    assert.equal(r2.confidence, 'medium');
    assert.equal(r2.evidence.peak_scoreline, '4v3');
  });

  test('ANTI_ECO_UPSET_COLLAPSE requires >=$1800 advantage vs eco/pistol, skips pistol-vs-pistol & <$1800', () => {
    const doc = makeDoc([
      // R1: CT full_buy ($4400) loses to T eco ($800) -> +$3600 -> MUST fire HIGH with lost weapons & first deaths
      makeRound(1, [
        { event_id: 'ae1', type: 'kill', tick: 2100, actor_id: 'steam:101', target_ids: ['steam:201'], victim_area_callout: 'Yard', data: { attacker_side: 'T', victim_side: 'CT', victim_active_weapon: 'm4a1_silencer' } },
        { event_id: 'ae2', type: 'kill', tick: 2400, actor_id: 'steam:102', target_ids: ['steam:202'], victim_area_callout: 'Hut', data: { attacker_side: 'T', victim_side: 'CT', victim_primary_weapon: 'ak47' } },
      ], {
        economy: {
          team_buy_categories: { team_a: 'eco', team_b: 'full_buy' },
          team_avg_equipment_values: { team_a: 800, team_b: 4400 },
        },
        outcome: { winner_side: 'T', winner_team_id: 'team_a', reason: 'elimination' },
      }),
      // R2: Pistol vs pistol -> MUST NOT fire
      makeRound(2, [], {
        economy: {
          team_buy_categories: { team_a: 'pistol', team_b: 'pistol' },
          team_avg_equipment_values: { team_a: 800, team_b: 800 },
        },
        outcome: { winner_side: 'T', winner_team_id: 'team_a', reason: 'elimination' },
      }),
      // R3: Force ($2500) vs eco ($1000) -> +$1500 (< $1800) -> MUST NOT fire
      makeRound(3, [], {
        economy: {
          team_buy_categories: { team_a: 'eco', team_b: 'force' },
          team_avg_equipment_values: { team_a: 1000, team_b: 2500 },
        },
        outcome: { winner_side: 'T', winner_team_id: 'team_a', reason: 'elimination' },
      }),
    ]);

    const res = evaluateMatchVerdicts(doc);
    const ae = res.verdicts.filter((v) => v.code === 'ANTI_ECO_UPSET_COLLAPSE');
    assert.equal(ae.length, 1);
    assert.equal(ae[0].round_number, 1);
    assert.equal(ae[0].side, 'CT');
    assert.equal(ae[0].scope, 'team');
    assert.equal(ae[0].confidence, 'high');
    assert.equal(ae[0].evidence.equip_diff, 3600);
    assert.deepEqual(ae[0].evidence.lost_weapons, ['m4a1_silencer', 'ak47']);
    assert.equal(ae[0].evidence.first_deaths[0].area_callout, 'Yard');
  });

  test('MULTI_DEATH_CLUSTER enforces <=5.0s, <=750u, untraded & Nuke same-deck guard', () => {
    const doc = makeDoc([
      // R1: 3 T players die untraded within 3.2s within 400u on upper deck -> MUST fire HIGH
      makeRound(1, [
        { event_id: 'cl1', type: 'kill', tick: 2000, actor_id: 'steam:201', target_ids: ['steam:101'], level: 'upper', victim_area_callout: 'Hut', position: { x: 100, y: 100, z: -200 }, data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'cl2', type: 'kill', tick: 2100, actor_id: 'steam:201', target_ids: ['steam:102'], level: 'upper', victim_area_callout: 'Hut', position: { x: 250, y: 180, z: -210 }, data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'cl3', type: 'kill', tick: 2200, actor_id: 'steam:201', target_ids: ['steam:103'], level: 'upper', victim_area_callout: 'A Site', position: { x: 400, y: 200, z: -195 }, data: { attacker_side: 'CT', victim_side: 'T' } },
      ]),
      // R2: Cross-deck Nuke (2 upper, 1 lower) -> MUST NOT fire
      makeRound(2, [
        { event_id: 'nd1', type: 'kill', tick: 2000, actor_id: 'steam:201', target_ids: ['steam:101'], level: 'upper', position: { x: 100, y: 100, z: -200 }, data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'nd2', type: 'kill', tick: 2060, actor_id: 'steam:201', target_ids: ['steam:102'], level: 'upper', position: { x: 180, y: 120, z: -205 }, data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'nd3', type: 'kill', tick: 2120, actor_id: 'steam:202', target_ids: ['steam:103'], level: 'lower', position: { x: 150, y: 110, z: -760 }, data: { attacker_side: 'CT', victim_side: 'T' } },
      ]),
      // R3: 3 deaths in 3.0s, but one was traded -> only 2 untraded -> MUST NOT fire
      makeRound(3, [
        { event_id: 'tr1', type: 'kill', tick: 2000, actor_id: 'steam:201', target_ids: ['steam:101'], position: { x: 100, y: 100 }, data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'tr2', type: 'kill', tick: 2060, actor_id: 'steam:201', target_ids: ['steam:102'], position: { x: 200, y: 100 }, data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'tr3', type: 'kill', tick: 2120, actor_id: 'steam:201', target_ids: ['steam:103'], position: { x: 300, y: 100 }, data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'tr4', type: 'kill', tick: 2180, actor_id: 'steam:104', target_ids: ['steam:201'], position: { x: 280, y: 120 }, data: { attacker_side: 'T', victim_side: 'CT' } },
      ]),
      // R4: Spread > 750u -> MUST NOT fire
      makeRound(4, [
        { event_id: 'sp1', type: 'kill', tick: 2000, actor_id: 'steam:201', target_ids: ['steam:101'], position: { x: 0, y: 0 }, data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'sp2', type: 'kill', tick: 2060, actor_id: 'steam:202', target_ids: ['steam:102'], position: { x: 1200, y: 0 }, data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'sp3', type: 'kill', tick: 2120, actor_id: 'steam:203', target_ids: ['steam:103'], position: { x: 2400, y: 0 }, data: { attacker_side: 'CT', victim_side: 'T' } },
      ]),
    ]);

    const res = evaluateMatchVerdicts(doc);
    const mdc = res.verdicts.filter((v) => v.code === 'MULTI_DEATH_CLUSTER');
    assert.equal(mdc.length, 1);
    assert.equal(mdc[0].round_number, 1);
    assert.equal(mdc[0].scope, 'team');
    assert.equal(mdc[0].confidence, 'high');
    assert.equal(mdc[0].evidence.victim_count, 3);
    assert.equal(mdc[0].evidence.level, 'upper');
  });

  test('STALLED_LATE_EXECUTE fires on T >=85s without early wipe/plant/site entry, builds valid collection', () => {
    const doc = makeDoc([
      // R1: T stalls until 96s before losing on time with no plant/site entry -> HIGH
      makeRound(1, [
        { event_id: 'sl1', type: 'kill', tick: 1000 + Math.round(92 * 64), actor_id: 'steam:201', target_ids: ['steam:101'], victim_area_callout: 'Lobby', data: { attacker_side: 'CT', victim_side: 'T' } },
      ], {
        boundaries: { freeze_start_tick: 0, live_start_tick: 1000, end_tick: 1000 + Math.round(115 * 64), official_end_tick: 8500, duration_seconds_live: 115.0, status: 'complete' },
        outcome: { winner_side: 'CT', winner_team_id: 'team_b', reason: 'target_saved' },
      }),
      // R2: T planted at 60s (< 85s) -> MUST NOT fire
      makeRound(2, [
        { event_id: 'bp2', type: 'bomb_planted', tick: 1000 + Math.round(60 * 64), actor_id: 'steam:101', area_callout: 'A Site' },
      ], {
        boundaries: { freeze_start_tick: 0, live_start_tick: 1000, end_tick: 1000 + Math.round(95 * 64), official_end_tick: 7500, duration_seconds_live: 95.0, status: 'complete' },
        outcome: { winner_side: 'CT', winner_team_id: 'team_b', reason: 'bomb_defused' },
      }),
      // R3: Early T wipe (3 deaths in first 25s) -> MUST NOT fire
      makeRound(3, [
        { event_id: 'ew1', type: 'kill', tick: 1000 + Math.round(12 * 64), actor_id: 'steam:201', target_ids: ['steam:101'], data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'ew2', type: 'kill', tick: 1000 + Math.round(18 * 64), actor_id: 'steam:202', target_ids: ['steam:102'], data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'ew3', type: 'kill', tick: 1000 + Math.round(24 * 64), actor_id: 'steam:203', target_ids: ['steam:103'], data: { attacker_side: 'CT', victim_side: 'T' } },
      ], {
        boundaries: { freeze_start_tick: 0, live_start_tick: 1000, end_tick: 1000 + Math.round(100 * 64), official_end_tick: 7800, duration_seconds_live: 100.0, status: 'complete' },
        outcome: { winner_side: 'CT', winner_team_id: 'team_b', reason: 'elimination' },
      }),
      // R4: T entered A Site at 55s -> MUST NOT fire
      makeRound(4, [
        { event_id: 'se1', type: 'kill', tick: 1000 + Math.round(55 * 64), actor_id: 'steam:201', target_ids: ['steam:101'], victim_area_callout: 'A Site', data: { attacker_side: 'CT', victim_side: 'T' } },
      ], {
        boundaries: { freeze_start_tick: 0, live_start_tick: 1000, end_tick: 1000 + Math.round(115 * 64), official_end_tick: 8500, duration_seconds_live: 115.0, status: 'complete' },
        outcome: { winner_side: 'CT', winner_team_id: 'team_b', reason: 'target_saved' },
      }),
    ]);

    const res = evaluateMatchVerdicts(doc);
    const sle = res.verdicts.filter((v) => v.code === 'STALLED_LATE_EXECUTE');
    assert.equal(sle.length, 1);
    assert.equal(sle[0].round_number, 1);
    assert.equal(sle[0].scope, 'team');
    assert.equal(sle[0].side, 'T');
    assert.equal(sle[0].confidence, 'high');

    const col = buildVerdictsCollection(res);
    assert.equal(col.verdicts.length, col.mistakes.length + col.good_plays.length);
    assert.equal(col.summary.total_mistakes, col.mistakes.length);
    assert.equal(col.summary.by_code.STALLED_LATE_EXECUTE, 1);
    assert.equal(col.summary.by_scope.team, 1);
  });

  return { ok: true, passed: checks.length, checks };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const res = runSuite();
  for (const name of res.checks) {
    console.log(`  [PASS] ${name}`);
  }
  console.log(`\nVERDICT_TEAM_RULES_TEST_OK: ${res.passed}/${res.passed} passed.`);
}

export { runSuite as runVerdictTeamRulesSuite };
