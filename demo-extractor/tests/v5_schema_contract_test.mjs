#!/usr/bin/env node
/**
 * CS2 Demo Extractor — v5.0 Schema Contract & Backward-Compatibility Test
 *
 * Action 0.1.3:
 *  - Reuses validateAgainstSchema from v4_metrics_harness_test.mjs
 *  - Verifies JSON Schema $ref integrity across overview & deep schemas
 *  - Verifies all 3 reference fixtures (mirage OT, inferno reg, v4 mechanics) in:
 *      (a) legacy/v4.0 mode (no v5.0 fields present)
 *      (b) null-safe v5.0 mode (all new optional fields explicitly null)
 *      (c) populated v5.0 mode (calibrated TTD, match_rating, round_swing, win_prob_timeline, replay_asset, adaptive_hz)
 *  - Verifies negative/invalid v5.0 payloads are strictly rejected (bad enums, out-of-range probs,
 *    disallowed extra keys, malformed sha256, negative rating/ms, invalid adaptive_hz types).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAiPairFromParsed } from '../node_pipeline.mjs';
import { validateAgainstSchema } from './v4_metrics_harness_test.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

const OVERVIEW_SCHEMA_PATH = path.join(ROOT_DIR, 'demo-extractor', 'Schema for AI', 'cs2-ai-overview.schema.json');
const DEEP_SCHEMA_PATH = path.join(ROOT_DIR, 'demo-extractor', 'Schema for AI', 'cs2-ai-deep.schema.json');

const FIXTURE_FILES = [
  'mirage_ot_reference.parsed.json',
  'inferno_regulation_reference.parsed.json',
  'v4_mechanics_replay_reference.parsed.json',
];

function hydrateParsedFixture(raw) {
  const cloned = { ...raw };
  if (cloned.roundTickSideLookup && !(cloned.roundTickSideLookup instanceof Map)) {
    cloned.roundTickSideLookup = new Map(Object.entries(cloned.roundTickSideLookup));
  }
  if (cloned.roundTeamStartValues && !(cloned.roundTeamStartValues instanceof Map)) {
    cloned.roundTeamStartValues = new Map(Object.entries(cloned.roundTeamStartValues));
  }
  return cloned;
}

function cloneJson(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function collectBrokenRefs(schema, name) {
  const broken = [];
  function walk(node, loc) {
    if (!node || typeof node !== 'object') return;
    if (typeof node.$ref === 'string' && node.$ref.startsWith('#/$defs/')) {
      const defKey = node.$ref.slice('#/$defs/'.length);
      if (!schema.$defs || !Object.prototype.hasOwnProperty.call(schema.$defs, defKey)) {
        broken.push(`${name}:${loc} -> ${node.$ref}`);
      }
    }
    for (const [k, v] of Object.entries(node)) {
      walk(v, `${loc}.${k}`);
    }
  }
  walk(schema, '$');
  return broken;
}

function buildSampleV5ReplayAsset(roundCount) {
  return {
    file: 'replay.bin.gz',
    format: 'mmr1',
    version: 1,
    adaptive_hz: true,
    tickrate: 64,
    size_bytes: 1_450_000,
    uncompressed_bytes: 5_200_000,
    sha256: '0123456789abcdef'.repeat(4),
    frame_count: 18_240,
    combat_burst_frames: 7_680,
    round_count: roundCount,
  };
}

function buildSampleRoundSwing(teamId, actorId, victimId, roundNumber = 1) {
  return {
    round_number: roundNumber,
    start_ct_prob_pct: 53.0,
    end_ct_prob_pct: 100.0,
    ct_swing_total: 47.0,
    t_swing_total: -47.0,
    player_swings: {
      [actorId]: 16.5,
      [victimId]: -16.5,
    },
    key_events: [
      {
        event_id: `ev-swing-r${roundNumber}-1`,
        tick: 1024,
        event_type: 'kill',
        team_id: teamId,
        side: 'CT',
        actor_id: actorId,
        victim_id: victimId,
        assister_id: null,
        prob_before_pct: 53.0,
        prob_after_pct: 69.5,
        swing_pct: 16.5,
        alive_ct: 5,
        alive_t: 4,
        bomb_planted: false,
      },
    ],
  };
}

function buildSampleMatchRating() {
  return {
    version: '1.0',
    overall: 1.18,
    ct_rating: 1.24,
    t_rating: 1.11,
    win_prob_swing_avg: 2.4,
    win_prob_swing_total: 48.0,
    components: {
      impact: 1.26,
      damage: 1.15,
      kast_survival: 1.09,
      kills: 1.22,
      support: 1.05,
    },
    confidence: 'high',
    limitation: null,
  };
}

function buildSampleTtdSourceBreakdown() {
  return {
    spotted_by: 0,
    geometry_fallback: 14,
    filtered_smoke: 3,
    filtered_wallbang: 1,
    filtered_blind: 2,
    filtered_z_band: 1,
  };
}

export function runV5SchemaContractTests() {
  const ovSchema = JSON.parse(fs.readFileSync(OVERVIEW_SCHEMA_PATH, 'utf8'));
  const dpSchema = JSON.parse(fs.readFileSync(DEEP_SCHEMA_PATH, 'utf8'));

  const results = [];
  const check = (name, fn) => {
    fn();
    results.push({ name, ok: true });
  };

  // 1. $ref integrity & contract_version preservation
  check('ref-integrity-and-contract-versions', () => {
    const broken = [
      ...collectBrokenRefs(ovSchema, 'overview'),
      ...collectBrokenRefs(dpSchema, 'deep'),
    ];
    assert.deepEqual(broken, [], `Broken schema $refs: ${broken.join(', ')}`);
    assert.deepEqual(ovSchema.properties.contract_version.enum, ['1.1.0', '1.2.0']);
    assert.deepEqual(dpSchema.properties.contract_version.enum, ['1.0.0', '1.1.0']);
  });

  // 2. Fixture matrix: legacy (v4.0), null-safe v5.0, populated v5.0
  for (const fxName of FIXTURE_FILES) {
    const fxPath = path.join(__dirname, 'fixtures', fxName);
    const parsed = hydrateParsedFixture(JSON.parse(fs.readFileSync(fxPath, 'utf8')));
    const basePair = buildAiPairFromParsed(parsed);

    check(`fixture-legacy:${fxName}`, () => {
      const ovErrs = validateAgainstSchema(ovSchema, ovSchema, basePair.overview);
      const dpErrs = validateAgainstSchema(dpSchema, dpSchema, basePair.deep);
      assert.deepEqual(ovErrs, [], `Legacy overview errors in ${fxName}: ${ovErrs.join('; ')}`);
      assert.deepEqual(dpErrs, [], `Legacy deep errors in ${fxName}: ${dpErrs.join('; ')}`);
    });

    check(`fixture-null-safe-v5:${fxName}`, () => {
      const ov = cloneJson(basePair.overview);
      const dp = cloneJson(basePair.deep);
      ov.replay_asset = null;
      ov.provenance.replay_asset = null;
      ov.players[0].match_rating = null;
      ov.rounds[0].round_swing = null;
      if (ov.players[0].tactical_metrics?.aim_mechanics) {
        ov.players[0].tactical_metrics.aim_mechanics.time_to_first_shot_ms = null;
        ov.players[0].tactical_metrics.aim_mechanics.ttd_confidence = null;
        ov.players[0].tactical_metrics.aim_mechanics.ttd_source_breakdown = null;
      }
      dp.replay_asset = null;
      dp.rounds[0].round_swing = null;
      dp.rounds[0].win_prob_timeline = null;

      assert.deepEqual(validateAgainstSchema(ovSchema, ovSchema, ov), []);
      assert.deepEqual(validateAgainstSchema(dpSchema, dpSchema, dp), []);
    });

    check(`fixture-populated-v5:${fxName}`, () => {
      const ov = cloneJson(basePair.overview);
      const dp = cloneJson(basePair.deep);
      const replayAsset = buildSampleV5ReplayAsset(ov.rounds.length);
      const actorId = ov.players[0].player_id;
      const victimId = ov.players[1]?.player_id || 'p-victim';
      const roundSwing = buildSampleRoundSwing(ov.teams[0].team_id, actorId, victimId, ov.rounds[0].round_number || 1);

      ov.replay_asset = replayAsset;
      ov.provenance.replay_asset = replayAsset;
      ov.players[0].match_rating = buildSampleMatchRating();
      ov.rounds[0].round_swing = roundSwing;
      if (ov.players[0].tactical_metrics?.aim_mechanics) {
        ov.players[0].tactical_metrics.aim_mechanics.time_to_first_shot_ms = 268;
        ov.players[0].tactical_metrics.aim_mechanics.ttd_confidence = 'medium';
        ov.players[0].tactical_metrics.aim_mechanics.ttd_source_breakdown = buildSampleTtdSourceBreakdown();
      }

      dp.replay_asset = replayAsset;
      dp.rounds[0].round_swing = roundSwing;
      dp.rounds[0].win_prob_timeline = [
        {
          tick: 1024,
          elapsed_seconds: 16.0,
          event_id: 'ev-swing-r1-1',
          alive_ct: 5,
          alive_t: 4,
          bomb_planted: false,
          ct_win_prob_pct: 69.5,
          t_win_prob_pct: 30.5,
          delta_ct_pct: 16.5,
        },
      ];
      if (!dp.rounds[0].snapshots_by_player.length) {
        dp.rounds[0].snapshots_by_player.push({
          player_id: actorId,
          sampling: {
            base_interval_ticks: 16,
            event_window_sampling: 'enabled',
            adaptive_hz: true,
            combat_interval_ticks: 1,
          },
          columns: [
            'tick', 'x_q', 'y_q', 'z_q', 'yaw_tenths', 'pitch_tenths',
            'health', 'armor', 'alive', 'active_weapon', 'money', 'equipment_value',
          ],
          rows: [],
        });
      } else {
        dp.rounds[0].snapshots_by_player[0].sampling.adaptive_hz = true;
        dp.rounds[0].snapshots_by_player[0].sampling.combat_interval_ticks = 1;
      }

      const ovErrs = validateAgainstSchema(ovSchema, ovSchema, ov);
      const dpErrs = validateAgainstSchema(dpSchema, dpSchema, dp);
      assert.deepEqual(ovErrs, [], `Populated overview errors in ${fxName}: ${ovErrs.join('; ')}`);
      assert.deepEqual(dpErrs, [], `Populated deep errors in ${fxName}: ${dpErrs.join('; ')}`);
    });
  }

  // 3. Negative contract checks: invalid payloads MUST be rejected
  check('negative-invalid-v5-payloads-rejected', () => {
    const sample = hydrateParsedFixture(
      JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'v4_mechanics_replay_reference.parsed.json'), 'utf8'))
    );
    const base = buildAiPairFromParsed(sample);

    const expectReject = (label, mutate, isDeep = false) => {
      const doc = cloneJson(isDeep ? base.deep : base.overview);
      mutate(doc);
      const errs = validateAgainstSchema(isDeep ? dpSchema : ovSchema, isDeep ? dpSchema : ovSchema, doc);
      assert.ok(errs.length > 0, `Expected rejection for invalid case: ${label}`);
    };

    expectReject('bad ttd_confidence enum', (ov) => {
      ov.players[0].tactical_metrics.aim_mechanics.ttd_confidence = 'guess';
    });
    expectReject('negative time_to_first_shot_ms', (ov) => {
      ov.players[0].tactical_metrics.aim_mechanics.time_to_first_shot_ms = -15;
    });
    expectReject('negative match_rating.overall', (ov) => {
      ov.players[0].match_rating = { ...buildSampleMatchRating(), overall: -0.5 };
    });
    expectReject('extra key on match_rating', (ov) => {
      ov.players[0].match_rating = { ...buildSampleMatchRating(), black_box: true };
    });
    expectReject('bad replay_asset format enum', (ov) => {
      ov.replay_asset = { ...buildSampleV5ReplayAsset(4), format: 'raw_zip' };
    });
    expectReject('bad replay_asset sha256 pattern', (ov) => {
      ov.replay_asset = { ...buildSampleV5ReplayAsset(4), sha256: 'not-a-sha256' };
    });
    expectReject('win_prob_timeline prob > 100', (dp) => {
      dp.rounds[0].win_prob_timeline = [{ tick: 10, ct_win_prob_pct: 120 }];
    }, true);
    expectReject('bad round_swing event_type enum', (dp) => {
      dp.rounds[0].round_swing = {
        round_number: 1,
        key_events: [{ event_type: 'knife_party' }],
      };
    }, true);
    expectReject('extra key on ttd_source_breakdown', (ov) => {
      ov.players[0].tactical_metrics.aim_mechanics.ttd_source_breakdown = {
        ...buildSampleTtdSourceBreakdown(),
        injected: 9,
      };
    });
    expectReject('invalid adaptive_hz type', (dp) => {
      if (!dp.rounds[0].snapshots_by_player.length) {
        dp.rounds[0].snapshots_by_player.push({
          player_id: dp.player_index?.[0]?.player_id || 'p-sample',
          sampling: {
            base_interval_ticks: 16,
            event_window_sampling: 'enabled',
            adaptive_hz: 'yes',
            combat_interval_ticks: 1,
          },
          columns: [
            'tick', 'x_q', 'y_q', 'z_q', 'yaw_tenths', 'pitch_tenths',
            'health', 'armor', 'alive', 'active_weapon', 'money', 'equipment_value',
          ],
          rows: [],
        });
      } else {
        dp.rounds[0].snapshots_by_player[0].sampling.adaptive_hz = 'yes';
      }
    }, true);
  });

  // 4. v7.0 Schema Contract (Action 1.3.1): null-safe, populated & negative checks
  check('v7-positive-null-safe-and-populated', () => {
    const sample = hydrateParsedFixture(
      JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'v4_mechanics_replay_reference.parsed.json'), 'utf8'))
    );
    const base = buildAiPairFromParsed(sample);

    // 4a. Explicitly null v7.0 optional extensions (legacy parity)
    const ovNull = cloneJson(base.overview);
    const dpNull = cloneJson(base.deep);
    ovNull.provenance.verdict_engine_version = null;
    ovNull.summary.verdict_engine_version = null;
    ovNull.summary.verdicts_summary = null;
    ovNull.rounds[0].round_outcome_reason = null;
    dpNull.provenance.verdict_engine_version = null;
    dpNull.verdict_engine_version = null;
    dpNull.verdicts = null;
    dpNull.rounds[0].verdicts = null;
    dpNull.rounds[0].outcome.round_outcome_reason = null;
    if (dpNull.rounds[0].tactical_summary) dpNull.rounds[0].tactical_summary.verdicts = null;
    if (dpNull.rounds[0].utility_throws?.[0]) {
      dpNull.rounds[0].utility_throws[0].throw_snapshot = null;
      dpNull.rounds[0].utility_throws[0].failed = null;
      dpNull.rounds[0].utility_throws[0].effective = null;
      dpNull.rounds[0].utility_throws[0].good_play_reason = null;
    }
    const killNull = dpNull.rounds.flatMap((r) => r.events || []).find((e) => e.type === 'kill');
    if (killNull?.data) {
      Object.assign(killNull.data, {
        victim_active_weapon: null,
        victim_active_weapon_category: null,
        victim_utility_items: null,
        victim_utility_count: null,
        victim_utility_value: null,
        victim_speed_2d: null,
        victim_blinded: null,
        victim_blinded_sec: null,
        trade_window_status: null,
        support_teammate_ids: null,
      });
    }
    assert.deepEqual(validateAgainstSchema(ovSchema, ovSchema, ovNull), []);
    assert.deepEqual(validateAgainstSchema(dpSchema, dpSchema, dpNull), []);

    // 4b. Populated v7.0 payload
    const ovPop = cloneJson(base.overview);
    const dpPop = cloneJson(base.deep);
    const samplePlayerId = ovPop.players[0].player_id;
    const sampleTeamId = ovPop.teams[0].team_id;
    const sampleVerdictMistake = {
      id: 'r1_m_caught_util_1',
      code: 'CAUGHT_WITH_UTILITY',
      polarity: 'mistake',
      scope: 'player',
      confidence: 'high',
      severity: 'high',
      impact_score: 82.5,
      category: 'utility',
      round_id: dpPop.rounds[0].round_id,
      round_number: dpPop.rounds[0].round_number,
      tick: 10880,
      round_elapsed_sec: 34.2,
      player_id: samplePlayerId,
      player_ids: [samplePlayerId],
      team_id: sampleTeamId,
      side: 'CT',
      area_callout: 'A Site',
      evidence: { active_weapon: 'smokegrenade', nearest_enemy_m: 11.4 },
    };
    const sampleVerdictGood = {
      id: 'r1_g_clutch_1',
      code: 'CLUTCH_CONVERSION',
      polarity: 'good_play',
      scope: 'team',
      confidence: 'high',
      severity: 'high',
      impact_score: 91,
      category: 'clutch',
      round_id: dpPop.rounds[0].round_id,
      round_number: dpPop.rounds[0].round_number,
      tick: 12100,
      round_elapsed_sec: 53.3,
      player_id: samplePlayerId,
      player_ids: [samplePlayerId],
      team_id: sampleTeamId,
      side: 'CT',
      area_callout: 'B Site',
      evidence: { situation: '1v2', won: true },
    };
    const sampleVerdictsSummary = {
      status: 'available',
      total: 2,
      total_mistakes: 1,
      good_plays_total: 1,
      high: 2,
      medium: 0,
      low: 0,
      by_confidence: { high: 2, medium: 0, low: 0 },
      by_scope: { player: 1, team: 1 },
      by_code: { CAUGHT_WITH_UTILITY: 1, CLUTCH_CONVERSION: 1 },
      limitation: null,
    };

    ovPop.provenance.verdict_engine_version = '7.0.0';
    ovPop.summary.verdict_engine_version = '7.0.0';
    ovPop.summary.verdicts_summary = sampleVerdictsSummary;
    ovPop.rounds[0].round_outcome_reason = 'advantage_thrown';

    dpPop.provenance.verdict_engine_version = '7.0.0';
    dpPop.verdict_engine_version = '7.0.0';
    dpPop.rounds[0].outcome.round_outcome_reason = 'fast_collapse';
    dpPop.rounds[0].verdicts = [sampleVerdictMistake, sampleVerdictGood];
    if (dpPop.rounds[0].tactical_summary) {
      dpPop.rounds[0].tactical_summary.verdicts = [sampleVerdictMistake, sampleVerdictGood];
    }
    dpPop.verdicts = {
      verdict_engine_version: '7.0.0',
      is_legacy_demo: false,
      recommend_reupload: false,
      reupload_reason_code: null,
      verdicts: [sampleVerdictMistake, sampleVerdictGood],
      mistakes: [sampleVerdictMistake],
      good_plays: [sampleVerdictGood],
      summary: sampleVerdictsSummary,
    };
    if (dpPop.rounds[0].utility_throws?.[0]) {
      dpPop.rounds[0].utility_throws[0].good_play_reason = 'deep_choke_denial';
      dpPop.rounds[0].utility_throws[0].throw_snapshot = {
        thrower_alive_teammates: 4,
        enemy_alive_count: 5,
        round_elapsed_sec: 12.5,
        man_state: '5v5',
        had_post_plant: false,
        nearest_enemy_at_detonate_m: 9.2,
        los_blocked_by_wall: false,
        is_post_wipe_noise: false,
      };
    }
    const killPop = dpPop.rounds.flatMap((r) => r.events || []).find((e) => e.type === 'kill');
    assert.ok(killPop?.data, 'Fixture must expose at least one kill event');
    Object.assign(killPop.data, {
      victim_active_weapon: 'smokegrenade',
      victim_active_weapon_category: 'utility',
      victim_utility_items: ['flashbang', 'smokegrenade'],
      victim_utility_count: 2,
      victim_utility_value: 500,
      victim_speed_2d: 142.5,
      victim_blinded: false,
      trade_window_status: 'missed_close_teammate',
      support_teammate_ids: [samplePlayerId],
      support_teammate_context: [{
        player_id: samplePlayerId,
        distance_m: 5.1,
        path_m: 11.0,
        travel_sec: 1.9,
        level: 'upper',
        callout: 'Trophy',
      }],
      alive_inventories_scope: 'all_alive',
      teammate_utility_by_id: { [samplePlayerId]: ['flashbang', 'smokegrenade'] },
    });

    assert.deepEqual(validateAgainstSchema(ovSchema, ovSchema, ovPop), []);
    assert.deepEqual(validateAgainstSchema(dpSchema, dpSchema, dpPop), []);
  });

  check('v7-negative-invalid-payloads-rejected', () => {
    const sample = hydrateParsedFixture(
      JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'v4_mechanics_replay_reference.parsed.json'), 'utf8'))
    );
    const base = buildAiPairFromParsed(sample);

    const expectReject = (label, mutate, isDeep = false) => {
      const doc = cloneJson(isDeep ? base.deep : base.overview);
      mutate(doc);
      const errs = validateAgainstSchema(isDeep ? dpSchema : ovSchema, isDeep ? dpSchema : ovSchema, doc);
      assert.ok(errs.length > 0, `Expected rejection for invalid v7 case: ${label}`);
    };

    expectReject('invalid overview round_outcome_reason enum', (ov) => {
      ov.rounds[0].round_outcome_reason = 'lucky_timing';
    });
    expectReject('invalid deep round_outcome_reason enum', (dp) => {
      dp.rounds[0].outcome.round_outcome_reason = 'lucky_timing';
    }, true);
    expectReject('invalid trade_window_status enum on kill.data', (dp) => {
      const k = dp.rounds.flatMap((r) => r.events || []).find((e) => e.type === 'kill');
      k.data.trade_window_status = 'not_a_real_trade_status';
    }, true);
    expectReject('negative victim_utility_count on kill.data', (dp) => {
      const k = dp.rounds.flatMap((r) => r.events || []).find((e) => e.type === 'kill');
      k.data.victim_utility_count = -2;
    }, true);
    expectReject('support_teammate_ids exceeding maxItems 4', (dp) => {
      const k = dp.rounds.flatMap((r) => r.events || []).find((e) => e.type === 'kill');
      k.data.support_teammate_ids = ['p1', 'p2', 'p3', 'p4', 'p5'];
    }, true);
    expectReject('invalid alive_inventories_scope enum on kill.data', (dp) => {
      const k = dp.rounds.flatMap((r) => r.events || []).find((e) => e.type === 'kill');
      k.data.alive_inventories_scope = 'partial_guess';
    }, true);
    expectReject('invalid support_teammate_context entry missing distance_m', (dp) => {
      const k = dp.rounds.flatMap((r) => r.events || []).find((e) => e.type === 'kill');
      k.data.support_teammate_context = [{ player_id: 'steam:1' }];
    }, true);
    expectReject('extra key on throw_snapshot rejected', (dp) => {
      const th = dp.rounds.flatMap((r) => r.utility_throws || [])[0];
      assert.ok(th, 'Fixture must have utility_throws');
      th.throw_snapshot = { man_state: '5v5', rogue_flag: true };
    }, true);
    expectReject('invalid good_play_reason type (must be string or null)', (dp) => {
      const th = dp.rounds.flatMap((r) => r.utility_throws || [])[0];
      assert.ok(th, 'Fixture must have utility_throws');
      th.good_play_reason = 12345;
    }, true);
    expectReject('invalid verdict polarity enum', (dp) => {
      dp.rounds[0].verdicts = [{ code: 'TEST', polarity: 'neutral', scope: 'player', confidence: 'high' }];
    }, true);
    expectReject('invalid verdict scope enum', (dp) => {
      dp.rounds[0].verdicts = [{ code: 'TEST', polarity: 'mistake', scope: 'lobby', confidence: 'high' }];
    }, true);
    expectReject('invalid verdict confidence enum', (dp) => {
      dp.rounds[0].verdicts = [{ code: 'TEST', polarity: 'good_play', scope: 'team', confidence: 'certain' }];
    }, true);
    expectReject('extra key on verdictsSummary rejected on overview', (ov) => {
      ov.summary.verdicts_summary = { status: 'available', total: 1, unexpected_field: 1 };
    });
  });

  return {
    passed: results.length,
    failed: 0,
    checks: results,
    overviewDefs: Object.keys(ovSchema.$defs).length,
    deepDefs: Object.keys(dpSchema.$defs).length,
  };
}

if (import.meta.url === `file://${process.argv[1]}` || path.basename(process.argv[1] || '') === 'v5_schema_contract_test.mjs') {
  const summary = runV5SchemaContractTests();
  console.log(
    `V5 Schema Contract Test PASSED: ${summary.passed} passed, ${summary.failed} failed (overview $defs=${summary.overviewDefs}, deep $defs=${summary.deepDefs})`
  );
}
