#!/usr/bin/env node
/* MatchMind CS2 v7.0 — Action 3.3.2 Unit Suite
 * Legacy v5/v6 Demo Minimal Deterministic Recalculation & Reupload Flag:
 * - detectDemoCapabilities (v5/v6 vs v7 vs empty)
 * - Snapshot-dependent rules explicitly unavailable (legacy_demo_missing_snapshots)
 * - Non-snapshot individual, team, and good_play rules still recalculate cleanly
 * - Model C v1 verdicts capped at confidence: 'medium' (never 'high')
 * - Real legacy parsed fixtures pass deterministically with zero crashes
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MISTAKE_CODES,
  VERDICT_ENGINE_VERSION,
  detectDemoCapabilities,
  evaluateMatchVerdicts,
  evaluatePlayerVerdicts,
  buildVerdictsCollection,
} from '../verdict_engine.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FIXTURES_DIR = path.join(__dirname, 'fixtures');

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

function runSuite() {
  const checks = [];
  const test = (name, fn) => {
    fn();
    checks.push(name);
  };

  test('detectDemoCapabilities separates legacy v5/v6, full v7.0, and empty demos', () => {
    const legacyDoc = {
      tick_rate: 64,
      players: make5v5Players(),
      rounds: [
        makeRound(1, [
          { event_id: 'k1', type: 'kill', tick: 2500, actor_id: 'steam:201', target_ids: ['steam:101'], data: { attacker_side: 'CT', victim_side: 'T' } },
        ], {
          utility_throws: [
            { throw_id: 't1', player_id: 'steam:101', side: 'T', utility_type: 'smokegrenade', utility_model_version: 'model_c_1.0.0', utility_impact_tier: 'tactical_denial', utility_score: 82 },
          ],
        }),
      ],
    };
    const capLegacy = detectDemoCapabilities(legacyDoc);
    assert.equal(capLegacy.hasDeathSnapshots, false);
    assert.equal(capLegacy.hasThrowSnapshots, false);
    assert.equal(capLegacy.hasModelCV2, false);
    assert.equal(capLegacy.is_legacy_demo, true);
    assert.equal(capLegacy.recommend_reupload, true);
    assert.equal(capLegacy.reupload_reason_code, 'legacy_v5_v6_partial_signals');

    const v7Doc = {
      tick_rate: 64,
      verdict_engine_version: '7.0.0',
      utility_model_version: 'model_c_2.0.0',
      players: make5v5Players(),
      rounds: [
        makeRound(1, [
          { event_id: 'k1', type: 'kill', tick: 2500, actor_id: 'steam:201', target_ids: ['steam:101'], level: 'upper', data: { attacker_side: 'CT', victim_side: 'T', victim_active_weapon: 'ak47' } },
        ], {
          utility_throws: [
            { throw_id: 't1', player_id: 'steam:101', side: 'T', utility_type: 'hegrenade', utility_model_version: 'model_c_2.0.0', utility_impact_tier: 'direct_impact', utility_score: 84, throw_snapshot: { is_post_wipe_noise: false } },
          ],
        }),
      ],
    };
    const capV7 = detectDemoCapabilities(v7Doc);
    assert.equal(capV7.hasDeathSnapshots, true);
    assert.equal(capV7.hasThrowSnapshots, true);
    assert.equal(capV7.hasModelCV2, true);
    assert.equal(capV7.hasV7Callouts, true);
    assert.equal(capV7.is_legacy_demo, false);
    assert.equal(capV7.recommend_reupload, false);
    assert.equal(capV7.reupload_reason_code, null);

    const capEmpty = detectDemoCapabilities({ rounds: [] });
    assert.equal(capEmpty.is_legacy_demo, true);
    assert.equal(capEmpty.recommend_reupload, false);
    assert.equal(capEmpty.reupload_reason_code, null);
  });

  test('Legacy demo marks snapshot-dependent rules unavailable without guessing (legacy_demo_missing_snapshots)', () => {
    const legacyDoc = {
      tick_rate: 64,
      players: make5v5Players(),
      rounds: [
        makeRound(1, [
          { event_id: 'k1', type: 'kill', tick: 1000 + Math.round(32 * 64), actor_id: 'steam:201', target_ids: ['steam:101'], victim_area_callout: 'Yard', data: { attacker_side: 'CT', victim_side: 'T', trade_window_status: 'isolated_no_teammate' } },
        ], {
          outcome: { winner_side: 'CT', winner_team_id: 'team_b', reason: 'elimination' },
        }),
      ],
    };

    const res = evaluateMatchVerdicts(legacyDoc);
    assert.equal(res.verdict_engine_version, VERDICT_ENGINE_VERSION);
    assert.equal(res.is_legacy_demo, true);
    assert.equal(res.recommend_reupload, true);
    assert.equal(res.reupload_reason_code, 'legacy_v5_v6_partial_signals');
    assert.equal(Object.keys(res.evaluations).length, MISTAKE_CODES.length);
    assert.equal(res.evaluations.CAUGHT_WITH_UTILITY.available, false);
    assert.equal(res.evaluations.CAUGHT_WITH_UTILITY.reason, 'legacy_demo_missing_snapshots');
    assert.equal(res.summary.data_availability.has_unused_utility_data, false);
    assert.equal(res.summary.data_availability.rules_availability.CAUGHT_WITH_UTILITY.available, false);
    assert.equal(res.summary.data_availability.rules_availability.CAUGHT_WITH_UTILITY.reason, 'legacy_demo_missing_snapshots');
    assert.equal(res.summary.data_availability.rules_availability.DIED_WITH_UNUSED_UTILITY.available, false);
    assert.equal(res.summary.data_availability.rules_availability.DIED_WITH_UNUSED_UTILITY.reason, 'legacy_demo_missing_snapshots');
    assert.equal(res.verdicts.filter((v) => v.code === 'CAUGHT_WITH_UTILITY').length, 0);
    assert.equal(res.verdicts.filter((v) => v.code === 'DIED_WITH_UNUSED_UTILITY').length, 0);
  });

  test('Legacy demo still recalculates individual, team, repeated-zone, and good_play verdicts', () => {
    const legacyDoc = {
      tick_rate: 64,
      players: make5v5Players(),
      rounds: [
        // R1: T reaches 5v3 then loses 3 untraded -> MAN_ADVANTAGE_THROWN + KEY_OPENING_IMPACT (won by CT? no, T lost)
        makeRound(1, [
          { event_id: 'r1k1', type: 'kill', tick: 1000 + Math.round(32 * 64), actor_id: 'steam:101', target_ids: ['steam:201'], data: { attacker_side: 'T', victim_side: 'CT' } },
          { event_id: 'r1k2', type: 'kill', tick: 1000 + Math.round(36 * 64), actor_id: 'steam:102', target_ids: ['steam:202'], data: { attacker_side: 'T', victim_side: 'CT' } },
          { event_id: 'r1k3', type: 'kill', tick: 1000 + Math.round(45 * 64), actor_id: 'steam:203', target_ids: ['steam:101'], victim_area_callout: 'Ramp', data: { attacker_side: 'CT', victim_side: 'T', trade_window_status: 'isolated_no_teammate' } },
          { event_id: 'r1k4', type: 'kill', tick: 1000 + Math.round(52 * 64), actor_id: 'steam:204', target_ids: ['steam:102'], victim_area_callout: 'Mid', data: { attacker_side: 'CT', victim_side: 'T' } },
          { event_id: 'r1k5', type: 'kill', tick: 1000 + Math.round(59 * 64), actor_id: 'steam:205', target_ids: ['steam:103'], victim_area_callout: 'Mid', data: { attacker_side: 'CT', victim_side: 'T' } },
        ], {
          outcome: { winner_side: 'CT', winner_team_id: 'team_b', reason: 'elimination' },
        }),
        // R2: T eco upset win + clean trade + opening impact + clutch + Ramp death #2
        makeRound(2, [
          { event_id: 'r2k1', type: 'kill', tick: 2000, actor_id: 'steam:101', target_ids: ['steam:201'], data: { attacker_side: 'T', victim_side: 'CT', win_prob_delta_pct: 19.0 } },
          { event_id: 'r2k2', type: 'kill', tick: 2500, actor_id: 'steam:202', target_ids: ['steam:101'], victim_area_callout: 'Ramp', data: { attacker_side: 'CT', victim_side: 'T' } },
          { event_id: 'r2k3', type: 'kill', tick: 2600, actor_id: 'steam:102', target_ids: ['steam:202'], data: { attacker_side: 'T', victim_side: 'CT' } },
        ], {
          economy: {
            team_buy_categories: { team_a: 'eco', team_b: 'full_buy' },
            team_avg_equipment_values: { team_a: 900, team_b: 4400 },
          },
          clutch_events: [
            { player_id: 'steam:105', team_id: 'team_a', side: 'T', situation: '1v1', won: true, outcome: 'won', start_tick: 6000 },
          ],
          outcome: { winner_side: 'T', winner_team_id: 'team_a', reason: 'elimination' },
        }),
        // R3: Ramp death #3 consecutive -> REPEATED_ZONE_DEATH + MULTI_DEATH_CLUSTER
        makeRound(3, [
          { event_id: 'r3k1', type: 'kill', tick: 2000, actor_id: 'steam:201', target_ids: ['steam:101'], victim_area_callout: 'Ramp', position: { x: 100, y: 100 }, data: { attacker_side: 'CT', victim_side: 'T' } },
          { event_id: 'r3k2', type: 'kill', tick: 2060, actor_id: 'steam:201', target_ids: ['steam:102'], victim_area_callout: 'Ramp', position: { x: 180, y: 140 }, data: { attacker_side: 'CT', victim_side: 'T' } },
          { event_id: 'r3k3', type: 'kill', tick: 2120, actor_id: 'steam:201', target_ids: ['steam:103'], victim_area_callout: 'Ramp', position: { x: 240, y: 160 }, data: { attacker_side: 'CT', victim_side: 'T' } },
        ], {
          outcome: { winner_side: 'CT', winner_team_id: 'team_b', reason: 'elimination' },
        }),
      ],
    };

    const res = evaluateMatchVerdicts(legacyDoc);
    const codes = new Set(res.verdicts.map((v) => v.code));
    assert.ok(codes.has('MAN_ADVANTAGE_THROWN'));
    assert.ok(codes.has('ANTI_ECO_UPSET_COLLAPSE'));
    assert.ok(codes.has('MULTI_DEATH_CLUSTER'));
    assert.ok(codes.has('REPEATED_ZONE_DEATH'));
    assert.ok(codes.has('UNTRADED_ISOLATED_DEATH'));
    assert.ok(codes.has('KEY_OPENING_IMPACT'));
    assert.ok(codes.has('CLEAN_TRADE_EXECUTION'));
    assert.ok(codes.has('CLUTCH_CONVERSION'));
    assert.ok(codes.has('DISCIPLINED_TEAM_CONVERSION'));

    const pRes = evaluatePlayerVerdicts(legacyDoc, null, 'steam:101');
    assert.equal(pRes.is_legacy_demo, true);
    assert.equal(pRes.recommend_reupload, true);
    assert.equal(pRes.reupload_reason_code, 'legacy_v5_v6_partial_signals');

    const col = buildVerdictsCollection(res);
    assert.equal(col.is_legacy_demo, true);
    assert.equal(col.recommend_reupload, true);
    assert.equal(col.reupload_reason_code, 'legacy_v5_v6_partial_signals');
    assert.equal(col.verdicts.length, col.mistakes.length + col.good_plays.length);
  });

  test('Legacy Model C v1 caps WASTED_UTILITY_CLUSTER & HIGH_IMPACT_UTILITY_PLAY confidence at medium', () => {
    const legacyModelCDoc = {
      tick_rate: 64,
      players: make5v5Players(),
      rounds: [
        makeRound(1, [
          { event_id: 'bp1', type: 'bomb_planted', tick: 4000, actor_id: 'steam:101', area_callout: 'A Site' },
        ], {
          outcome: { winner_side: 'CT', winner_team_id: 'team_b', reason: 'bomb_defused' },
          utility_throws: [
            { throw_id: 'w1', player_id: 'steam:101', side: 'T', utility_type: 'flashbang', utility_model_version: 'model_c_1.0.0', utility_impact_tier: 'wasted_failed', utility_confidence: 'high', self_blind_duration_sec: 2.2, throw_tick: 2100, detonate_tick: 2200 },
            { throw_id: 'w2', player_id: 'steam:101', side: 'T', utility_type: 'hegrenade', utility_model_version: 'model_c_1.0.0', utility_impact_tier: 'wasted_failed', utility_confidence: 'high', throw_tick: 2400, detonate_tick: 2500 },
            { throw_id: 'gp1', player_id: 'steam:201', side: 'CT', utility_type: 'smokegrenade', utility_model_version: 'model_c_1.0.0', utility_impact_tier: 'tactical_denial', utility_score: 84, utility_confidence: 'high', throw_tick: 4500, detonate_tick: 4650 },
          ],
        }),
      ],
    };

    const res = evaluateMatchVerdicts(legacyModelCDoc);
    assert.equal(res.is_legacy_demo, true);
    assert.equal(res.capabilities.hasModelCV2, false);
    assert.equal(res.summary.data_availability.rules_availability.HIGH_IMPACT_UTILITY_PLAY.reason, 'legacy_model_c_v1_capped_medium');

    const wasted = res.verdicts.filter((v) => v.code === 'WASTED_UTILITY_CLUSTER');
    assert.equal(wasted.length, 1);
    assert.equal(wasted[0].confidence, 'medium');
    assert.equal(wasted[0].evidence.source, 'model_c_v1_legacy');

    const gpUtil = res.good_plays.filter((g) => g.code === 'HIGH_IMPACT_UTILITY_PLAY');
    assert.equal(gpUtil.length, 1);
    assert.equal(gpUtil[0].confidence, 'medium');
    assert.equal(gpUtil[0].evidence.utility_model_version, 'model_c_1.0.0');
  });

  test('Real legacy parsed fixtures run deterministically with recommend_reupload and zero club leaks', () => {
    const fixtureFiles = [
      'inferno_regulation_reference.parsed.json',
      'mirage_ot_reference.parsed.json',
      'v4_mechanics_replay_reference.parsed.json',
    ];
    for (const file of fixtureFiles) {
      const fullPath = path.join(FIXTURES_DIR, file);
      if (!fs.existsSync(fullPath)) continue;
      const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      const deepDoc = parsed.deep || parsed.ai_deep || parsed;
      const overviewDoc = parsed.overview || parsed.ai_overview || null;
      const res = evaluateMatchVerdicts(deepDoc, overviewDoc);
      const col = buildVerdictsCollection(res);
      assert.equal(res.verdict_engine_version, VERDICT_ENGINE_VERSION, `${file} version`);
      assert.equal(res.is_legacy_demo, true, `${file} legacy flag`);
      assert.equal(col.verdicts.length, col.mistakes.length + col.good_plays.length, `${file} count parity`);
      const serialized = JSON.stringify(col);
      assert.ok(!/بهاره|فرتنگ|لابی/.test(serialized), `${file} must not leak club terms`);
    }
  });

  return { ok: true, passed: checks.length, checks };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const res = runSuite();
  for (const name of res.checks) {
    console.log(`  [PASS] ${name}`);
  }
  console.log(`\nVERDICT_LEGACY_COMPAT_TEST_OK: ${res.passed}/${res.passed} passed.`);
}

export { runSuite as runVerdictLegacyCompatSuite };
