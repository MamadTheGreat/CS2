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
