#!/usr/bin/env node
/* MatchMind CS2 v7.0 — Action 3.2.1 Unit Suite
 * Individual Death, Trade (Nuke same-deck guard), Consecutive-Round Zone Death,
 * and Post-Plant Overpeek deterministic verdict rules.
 */

import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  V7_INDIVIDUAL_VERDICT_CODES,
  evaluateMatchVerdicts,
  evaluatePlayerVerdicts,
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

  test('V7_INDIVIDUAL_VERDICT_CODES registers all 3 new individual/trade codes', () => {
    assert.deepEqual(
      [...V7_INDIVIDUAL_VERDICT_CODES],
      ['UNTRADED_ISOLATED_DEATH', 'MISSED_TRADE_OPPORTUNITY', 'POST_PLANT_OVERPEEK']
    );
  });

  test('UNTRADED_ISOLATED_DEATH breaks 20s cap, calibrates confidence, and rejects traded/1vX/blocked/eco-high', () => {
    const doc = makeDoc([
      // R1: death at 32s (> 20s, <= 45s) isolated with 5 alive teammates -> HIGH
      makeRound(1, [
        {
          event_id: 'r1k1', type: 'kill', tick: 1000 + Math.round(32 * 64),
          actor_id: 'steam:201', target_ids: ['steam:101'],
          area_callout: 'Yard', victim_area_callout: 'Yard',
          data: {
            attacker_side: 'CT', victim_side: 'T',
            trade_window_status: 'isolated_no_teammate',
            alive_teammates_count: 5,
            teammate_nearest_m: 26.4,
            man_diff: 0,
          },
        },
        // Blocked by smoke at 28s -> must NOT fire
        {
          event_id: 'r1k2', type: 'kill', tick: 1000 + Math.round(28 * 64),
          actor_id: 'steam:202', target_ids: ['steam:102'],
          area_callout: 'Mid', victim_area_callout: 'Mid',
          data: {
            attacker_side: 'CT', victim_side: 'T',
            trade_window_status: 'blocked_by_smoke',
            alive_teammates_count: 4,
            man_diff: -1,
          },
        },
        // 1vX -> must NOT fire
        {
          event_id: 'r1k3', type: 'kill', tick: 1000 + Math.round(40 * 64),
          actor_id: 'steam:203', target_ids: ['steam:103'],
          area_callout: 'A Site', victim_area_callout: 'A Site',
          data: {
            attacker_side: 'CT', victim_side: 'T',
            trade_window_status: 'isolated_no_teammate',
            alive_teammates_count: 1,
          },
        },
      ]),
      // R2: own-team eco isolated death at 14s -> MEDIUM confidence, deduplicates UNTRADED_EARLY_DEATH in verdicts
      makeRound(2, [
        {
          event_id: 'r2k1', type: 'kill', tick: 1000 + Math.round(14 * 64),
          actor_id: 'steam:201', target_ids: ['steam:101'],
          area_callout: 'Hut', victim_area_callout: 'Hut',
          data: {
            attacker_side: 'CT', victim_side: 'T',
            trade_window_status: 'isolated_no_teammate',
            alive_teammates_count: 5,
            man_diff: 0,
          },
        },
      ], { economy: { team_buy_categories: { team_a: 'eco', team_b: 'full_buy' } } }),
      // R3: traded death at 22s -> must NOT fire
      makeRound(3, [
        {
          event_id: 'r3k1', type: 'kill', tick: 1000 + Math.round(22 * 64),
          actor_id: 'steam:201', target_ids: ['steam:101'],
          area_callout: 'Yard', victim_area_callout: 'Yard',
          data: {
            attacker_side: 'CT', victim_side: 'T',
            trade_window_status: 'isolated_no_teammate',
            alive_teammates_count: 5,
          },
        },
        {
          event_id: 'r3k2', type: 'kill', tick: 1000 + Math.round(24 * 64),
          actor_id: 'steam:102', target_ids: ['steam:201'],
          area_callout: 'Yard', victim_area_callout: 'Yard',
          data: { attacker_side: 'T', victim_side: 'CT' },
        },
      ]),
    ]);

    const res = evaluateMatchVerdicts(doc);
    const iso = res.verdicts.filter((v) => v.code === 'UNTRADED_ISOLATED_DEATH');
    assert.equal(iso.length, 2, `Expected 2 UNTRADED_ISOLATED_DEATH verdicts, got ${JSON.stringify(iso)}`);
    const r1Iso = iso.find((v) => v.round_number === 1);
    const r2Iso = iso.find((v) => v.round_number === 2);
    assert.equal(r1Iso.confidence, 'high');
    assert.equal(r1Iso.round_elapsed_sec, 32);
    assert.equal(r1Iso.scope, 'player');
    assert.equal(r2Iso.confidence, 'medium');
    // Deduplication: r2k1 must NOT appear as both UNTRADED_EARLY_DEATH and UNTRADED_ISOLATED_DEATH in verdicts
    const r2EarlyInVerdicts = res.verdicts.filter((v) => v.round_number === 2 && v.code === 'UNTRADED_EARLY_DEATH');
    assert.equal(r2EarlyInVerdicts.length, 0);
    // Legacy mistakes[] still preserves UNTRADED_EARLY_DEATH for r2k1
    assert.ok(res.mistakes.some((m) => m.round_number === 2 && m.code === 'UNTRADED_EARLY_DEATH'));
  });

  test('MISSED_TRADE_OPPORTUNITY enforces Nuke same-deck guard and links support teammate', () => {
    const doc = makeDoc([
      // R1: same deck upper, 8.5m away, untraded -> MUST fire (scope: 'team', confidence: 'high')
      makeRound(1, [
        {
          event_id: 'mt_ok', type: 'kill', tick: 2600,
          actor_id: 'steam:201', target_ids: ['steam:101'],
          level: 'upper', area_callout: 'A Site', victim_area_callout: 'A Site',
          data: {
            attacker_side: 'CT', victim_side: 'T',
            trade_window_status: 'missed_close_teammate',
            teammate_nearest_m: 8.5,
            victim_level: 'upper',
            support_level: 'upper',
            nearest_teammate_dz_u: 12,
            support_teammate_ids: ['steam:102'],
            alive_teammates_count: 5,
            man_diff: 0,
          },
        },
      ]),
      // R2: cross-deck Nuke (victim upper A Site, teammate lower B Site) -> MUST NOT fire
      makeRound(2, [
        {
          event_id: 'mt_deck', type: 'kill', tick: 2600,
          actor_id: 'steam:201', target_ids: ['steam:101'],
          level: 'upper', area_callout: 'A Site', victim_area_callout: 'A Site',
          data: {
            attacker_side: 'CT', victim_side: 'T',
            trade_window_status: 'missed_close_teammate',
            teammate_nearest_m: 6.0,
            victim_level: 'upper',
            support_level: 'lower',
            support_teammate_ids: ['steam:103'],
            alive_teammates_count: 5,
          },
        },
      ]),
      // R3: excessive |dz| = 280u (> 130u) -> MUST NOT fire
      makeRound(3, [
        {
          event_id: 'mt_dz', type: 'kill', tick: 2600,
          actor_id: 'steam:201', target_ids: ['steam:101'],
          area_callout: 'Ramp', victim_area_callout: 'Ramp',
          data: {
            attacker_side: 'CT', victim_side: 'T',
            trade_window_status: 'missed_close_teammate',
            teammate_nearest_m: 7.0,
            nearest_teammate_dz_u: 280,
            support_teammate_ids: ['steam:104'],
            alive_teammates_count: 5,
          },
        },
      ]),
    ]);

    const res = evaluateMatchVerdicts(doc);
    const mt = res.verdicts.filter((v) => v.code === 'MISSED_TRADE_OPPORTUNITY');
    assert.equal(mt.length, 1);
    assert.equal(mt[0].round_number, 1);
    assert.equal(mt[0].scope, 'team');
    assert.equal(mt[0].confidence, 'high');
    assert.deepEqual(mt[0].player_ids, ['steam:101', 'steam:102']);
    assert.equal(mt[0].evidence.same_deck, true);

    // Linked support teammate sees it in evaluatePlayerVerdicts.verdicts
    const p102 = evaluatePlayerVerdicts(doc, null, 'steam:102');
    assert.ok(p102.verdicts.some((v) => v.code === 'MISSED_TRADE_OPPORTUNITY' && v.round_number === 1));
  });

  test('MISSED_TRADE_OPPORTUNITY suppresses wall-blocked trades and downgrades cross-zone confidence', () => {
    const doc = makeDoc([
      // R1: blocked_by_wall status -> MUST NOT emit
      makeRound(1, [
        {
          event_id: 'mt_wall_1', type: 'kill', tick: 2600,
          actor_id: 'steam:201', target_ids: ['steam:101'],
          level: 'upper', area_callout: 'Lobby', victim_area_callout: 'Lobby',
          data: {
            attacker_side: 'CT', victim_side: 'T',
            trade_window_status: 'blocked_by_wall',
            wall_blocked_support: true,
            tradeable_window: false,
            teammate_nearest_m: 7.4,
            teammate_nearest_callout: 'Yard',
            support_teammate_ids: ['steam:102'],
            alive_teammates_count: 5,
          },
        },
      ]),
      // R2: wall_blocked_support true with tradeable_window false even if legacy status says missed_close_teammate -> MUST NOT emit
      makeRound(2, [
        {
          event_id: 'mt_wall_2', type: 'kill', tick: 2600,
          actor_id: 'steam:201', target_ids: ['steam:101'],
          level: 'upper', area_callout: 'Lobby', victim_area_callout: 'Lobby',
          data: {
            attacker_side: 'CT', victim_side: 'T',
            trade_window_status: 'missed_close_teammate',
            wall_blocked_support: true,
            tradeable_window: false,
            teammate_nearest_m: 7.4,
            teammate_nearest_callout: 'Yard',
            support_teammate_ids: ['steam:102'],
            alive_teammates_count: 5,
          },
        },
      ]),
      // R3: unblocked cross-zone teammate (different callout) without nav-grid -> emits with medium confidence & teammate_callout recorded
      makeRound(3, [
        {
          event_id: 'mt_xzone', type: 'kill', tick: 2600,
          actor_id: 'steam:201', target_ids: ['steam:101'],
          level: 'upper', area_callout: 'Lobby', victim_area_callout: 'Lobby',
          data: {
            attacker_side: 'CT', victim_side: 'T',
            trade_window_status: 'missed_close_teammate',
            wall_blocked_support: false,
            tradeable_window: true,
            teammate_nearest_m: 7.4,
            teammate_nearest_callout: 'Squeaky',
            support_teammate_ids: ['steam:102'],
            alive_teammates_count: 5,
          },
        },
      ]),
      // R4: walkable nav path detour > 16m -> MUST NOT emit even if straight-line <= 14m
      makeRound(4, [
        {
          event_id: 'mt_nav_blocked', type: 'kill', tick: 2600,
          actor_id: 'steam:201', target_ids: ['steam:101'],
          level: 'upper', area_callout: 'Lobby', victim_area_callout: 'Lobby',
          data: {
            attacker_side: 'CT', victim_side: 'T',
            trade_window_status: 'missed_close_teammate',
            wall_blocked_support: false,
            path_blocked_support: true,
            tradeable_window: false,
            teammate_nearest_m: 8.1,
            teammate_nearest_path_m: 42.7,
            teammate_trade_travel_sec: 7.47,
            teammate_nearest_callout: 'Yard',
            support_teammate_ids: ['steam:102'],
            alive_teammates_count: 5,
          },
        },
      ]),
      // R5: walkable nav path confirmed <= 16m across adjacent callout -> emits HIGH confidence with path metrics
      makeRound(5, [
        {
          event_id: 'mt_nav_ok', type: 'kill', tick: 2600,
          actor_id: 'steam:201', target_ids: ['steam:101'],
          level: 'upper', area_callout: 'Mini', victim_area_callout: 'Mini',
          data: {
            attacker_side: 'CT', victim_side: 'T',
            trade_window_status: 'missed_close_teammate',
            wall_blocked_support: false,
            path_blocked_support: false,
            tradeable_window: true,
            teammate_nearest_m: 7.1,
            teammate_nearest_path_m: 7.1,
            teammate_trade_travel_sec: 1.24,
            teammate_nearest_callout: 'Yard',
            support_teammate_ids: ['steam:102'],
            alive_teammates_count: 5,
          },
        },
      ]),
    ]);

    const res = evaluateMatchVerdicts(doc);
    const mt = res.verdicts.filter((v) => v.code === 'MISSED_TRADE_OPPORTUNITY');
    assert.equal(mt.length, 2);
    assert.equal(mt[0].round_number, 3);
    assert.equal(mt[0].confidence, 'medium');
    assert.equal(mt[0].evidence.teammate_callout, 'Squeaky');
    assert.equal(mt[0].evidence.teammate_nearest_path_m, null);
    assert.ok(mt[0].detail.includes('in Squeaky'));
    assert.equal(mt[1].round_number, 5);
    assert.equal(mt[1].confidence, 'high');
    assert.equal(mt[1].evidence.teammate_nearest_path_m, 7.1);
    assert.equal(mt[1].evidence.teammate_trade_travel_sec, 1.2);
  });

  test('REPEATED_ZONE_DEATH catches 3 consecutive rounds on same side/level and isolates upper vs lower', () => {
    const doc = makeDoc([
      // Prior 2 kills at Yard (so overall winPct = 2/5 = 40% >= 25%) + 3 consecutive T deaths R2, R3, R4 at Yard
      makeRound(1, [
        { event_id: 'yk1', type: 'kill', tick: 3000, actor_id: 'steam:101', target_ids: ['steam:201'], attacker_area_callout: 'Yard', area_callout: 'Yard', data: { attacker_side: 'T', victim_side: 'CT' } },
        { event_id: 'yk2', type: 'kill', tick: 3400, actor_id: 'steam:101', target_ids: ['steam:202'], attacker_area_callout: 'Yard', area_callout: 'Yard', data: { attacker_side: 'T', victim_side: 'CT' } },
      ]),
      makeRound(2, [
        { event_id: 'yd2', type: 'kill', tick: 3500, actor_id: 'steam:201', target_ids: ['steam:101'], victim_area_callout: 'Yard', area_callout: 'Yard', data: { attacker_side: 'CT', victim_side: 'T' } },
        // Upper vs lower A/B split for steam:102 (must NOT merge)
        { event_id: 'lu2', type: 'kill', tick: 3600, actor_id: 'steam:202', target_ids: ['steam:102'], victim_area_callout: 'Site', area_callout: 'Site', victim_radar_position: { x: 100, y: 100, layer: 'upper' }, data: { attacker_side: 'CT', victim_side: 'T' } },
      ]),
      makeRound(3, [
        { event_id: 'yd3', type: 'kill', tick: 3500, actor_id: 'steam:201', target_ids: ['steam:101'], victim_area_callout: 'Yard', area_callout: 'Yard', data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'lu3', type: 'kill', tick: 3600, actor_id: 'steam:202', target_ids: ['steam:102'], victim_area_callout: 'Site', area_callout: 'Site', victim_radar_position: { x: 100, y: 100, layer: 'lower' }, data: { attacker_side: 'CT', victim_side: 'T' } },
      ]),
      makeRound(4, [
        { event_id: 'yd4', type: 'kill', tick: 3500, actor_id: 'steam:201', target_ids: ['steam:101'], victim_area_callout: 'Yard', area_callout: 'Yard', data: { attacker_side: 'CT', victim_side: 'T' } },
        { event_id: 'lu4', type: 'kill', tick: 3600, actor_id: 'steam:202', target_ids: ['steam:102'], victim_area_callout: 'Site', area_callout: 'Site', victim_radar_position: { x: 100, y: 100, layer: 'upper' }, data: { attacker_side: 'CT', victim_side: 'T' } },
      ]),
    ]);

    const res = evaluateMatchVerdicts(doc);
    const rz = res.verdicts.filter((v) => v.code === 'REPEATED_ZONE_DEATH');
    assert.equal(rz.length, 1);
    assert.equal(rz[0].player_id, 'steam:101');
    assert.equal(rz[0].area_callout, 'Yard');
    assert.equal(rz[0].confidence, 'high');
    assert.equal(rz[0].evidence.pattern, 'consecutive_rounds');
    assert.deepEqual(rz[0].evidence.streak_rounds, [2, 3, 4]);
  });

  test('POST_PLANT_OVERPEEK fires only on T man_diff>=0, >12s bomb left, off-site, and lost round', () => {
    const doc = makeDoc([
      // R1: T plants A Site, T dies at Mid with 28s left on bomb, even 5v5, CT wins -> HIGH
      makeRound(1, [
        { event_id: 'bp1', type: 'bomb_planted', tick: 2000, actor_id: 'steam:101', area_callout: 'A Site', position: { x: 0, y: 0 }, data: { attacker_side: 'T' } },
        { event_id: 'op1', type: 'kill', tick: 2000 + Math.round(12 * 64), actor_id: 'steam:201', target_ids: ['steam:102'], area_callout: 'Mid', victim_area_callout: 'Mid', position: { x: 900, y: 900 }, data: { attacker_side: 'CT', victim_side: 'T', man_diff: 1 } },
      ], { winner_side: 'CT' }),
      // R2: T wins round -> must NOT fire
      makeRound(2, [
        { event_id: 'bp2', type: 'bomb_planted', tick: 2000, actor_id: 'steam:101', area_callout: 'A Site', position: { x: 0, y: 0 } },
        { event_id: 'op2', type: 'kill', tick: 2000 + Math.round(10 * 64), actor_id: 'steam:201', target_ids: ['steam:102'], area_callout: 'Mid', victim_area_callout: 'Mid', data: { attacker_side: 'CT', victim_side: 'T', man_diff: 1 } },
      ], { winner_side: 'T' }),
      // R3: bombTimeRemaining = 8s (<= 12s) -> must NOT fire
      makeRound(3, [
        { event_id: 'bp3', type: 'bomb_planted', tick: 2000, actor_id: 'steam:101', area_callout: 'A Site', position: { x: 0, y: 0 } },
        { event_id: 'op3', type: 'kill', tick: 2000 + Math.round(32 * 64), actor_id: 'steam:201', target_ids: ['steam:102'], area_callout: 'Mid', victim_area_callout: 'Mid', data: { attacker_side: 'CT', victim_side: 'T', man_diff: 1 } },
      ], { winner_side: 'CT' }),
      // R4: died on-site defending A Site (dist = 150u < 450u) -> must NOT fire
      makeRound(4, [
        { event_id: 'bp4', type: 'bomb_planted', tick: 2000, actor_id: 'steam:101', area_callout: 'A Site', position: { x: 0, y: 0 } },
        { event_id: 'op4', type: 'kill', tick: 2000 + Math.round(10 * 64), actor_id: 'steam:201', target_ids: ['steam:102'], area_callout: 'A Site', victim_area_callout: 'A Site', position: { x: 150, y: 0 }, data: { attacker_side: 'CT', victim_side: 'T', man_diff: 1 } },
      ], { winner_side: 'CT' }),
      // R5: man_diff = -1 (disadvantage) -> must NOT fire
      makeRound(5, [
        { event_id: 'bp5', type: 'bomb_planted', tick: 2000, actor_id: 'steam:101', area_callout: 'A Site', position: { x: 0, y: 0 } },
        { event_id: 'op5', type: 'kill', tick: 2000 + Math.round(10 * 64), actor_id: 'steam:201', target_ids: ['steam:102'], area_callout: 'Mid', victim_area_callout: 'Mid', data: { attacker_side: 'CT', victim_side: 'T', man_diff: -1 } },
      ], { winner_side: 'CT' }),
    ]);

    const res = evaluateMatchVerdicts(doc);
    const ops = res.verdicts.filter((v) => v.code === 'POST_PLANT_OVERPEEK');
    assert.equal(ops.length, 1);
    assert.equal(ops[0].round_number, 1);
    assert.equal(ops[0].confidence, 'high');
    assert.equal(ops[0].severity, 'high');
    assert.equal(ops[0].evidence.bomb_time_remaining_sec, 28);

    const col = buildVerdictsCollection(res);
    assert.equal(col.verdicts.length, col.mistakes.length + col.good_plays.length);
    assert.equal(col.summary.total_mistakes, col.mistakes.length);
    assert.equal(col.summary.by_code.POST_PLANT_OVERPEEK, 1);
  });

  return { ok: true, passed: checks.length, checks };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const res = runSuite();
  for (const name of res.checks) {
    console.log(`  [PASS] ${name}`);
  }
  console.log(`\nVERDICT_INDIVIDUAL_RULES_TEST_OK: ${res.passed}/${res.passed} passed.`);
}

export { runSuite as runVerdictIndividualRulesSuite };
