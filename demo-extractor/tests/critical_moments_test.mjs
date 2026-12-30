#!/usr/bin/env node
/**
 * Standalone unit + E2E + JSON Schema test for Action 3.5.1:
 * demo-extractor/critical_moments.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAiPairFromParsed } from '../node_pipeline.mjs';
import {
  CRITICAL_MOMENTS_VERSION,
  CRITICAL_MOMENT_KINDS,
  CRITICAL_MOMENT_POLARITIES,
  CRITICAL_MOMENT_SCOPES,
  CRITICAL_MOMENT_QUOTAS,
  MAX_CRITICAL_MOMENTS,
  MAX_MOMENTS_PER_ROUND,
  MIN_MOMENT_SPACING_SEC,
  TACTICAL_DENIAL_SCORE_CAP,
  extractCriticalMoments,
} from '../critical_moments.mjs';
import { validateAgainstSchema } from './v4_metrics_harness_test.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEEP_SCHEMA_PATH = path.resolve(__dirname, '../Schema for AI/cs2-ai-deep.schema.json');
const OVERVIEW_SCHEMA_PATH = path.resolve(__dirname, '../Schema for AI/cs2-ai-overview.schema.json');

function loadFixture(name) {
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8'));
  if (raw.roundTickSideLookup && !(raw.roundTickSideLookup instanceof Map)) {
    raw.roundTickSideLookup = new Map(Object.entries(raw.roundTickSideLookup));
  }
  if (raw.roundTeamStartValues && !(raw.roundTeamStartValues instanceof Map)) {
    raw.roundTeamStartValues = new Map(Object.entries(raw.roundTeamStartValues));
  }
  return raw;
}

export function runCriticalMomentsTests({ quiet = false } = {}) {
  const deepSchema = JSON.parse(fs.readFileSync(DEEP_SCHEMA_PATH, 'utf8'));
  const overviewSchema = JSON.parse(fs.readFileSync(OVERVIEW_SCHEMA_PATH, 'utf8'));
  let passed = 0;
  let failed = 0;

  const check = (name, fn) => {
    try {
      fn();
      passed += 1;
      if (!quiet) console.log(`  [PASS] ${name}`);
    } catch (err) {
      failed += 1;
      console.error(`  [FAIL] ${name}: ${err?.message || err}`);
    }
  };

  // 1. All 7 kinds extracted accurately with deterministic fields, polarity/scope/confidence & chronological ordering
  check('Extracts all 7 kinds with polarity/scope/confidence, valid schema & chronological ordering', () => {
    assert.equal(CRITICAL_MOMENTS_VERSION, '7.0.0');
    assert.ok(CRITICAL_MOMENT_KINDS.includes('good_play'));
    assert.deepEqual([...CRITICAL_MOMENT_POLARITIES], ['mistake', 'good_play', 'neutral_swing']);
    assert.deepEqual([...CRITICAL_MOMENT_SCOPES], ['player', 'team']);

    const rounds = [
      {
        round_number: 2,
        phase: 'regulation',
        boundaries: { status: 'valid', freeze_end_tick: 1000 },
        outcome: { round_outcome_reason: 'clutch_win' },
        events: [
          { event_id: 'ev_k1', type: 'kill', tick: 1640, area_callout: 'A Ramp', actor_id: 'p2', target_ids: ['p1'], side: 'T' },
          { event_id: 'ev_k2', type: 'kill', tick: 2280, area_callout: 'Site A', actor_id: 'p1', side: 'CT' },
        ],
        tactical_summary: {
          first_kill_event_id: 'ev_k1',
          bomb_plant_callout: 'Site A',
          clutch_events: [
            { player_id: 'p1', team_id: 't_ct', side: 'CT', situation: '1v2', won: true, outcome: 'won', start_tick: 2200, event_ids: ['ev_k2'] },
          ],
          early_deaths_under_20s: [
            { event_id: 'ev_k1', player_id: 'p1', team_id: 't_ct', side: 'CT', elapsed_seconds: 10.0, area_callout: 'A Ramp', tradeable_window: false },
          ],
        },
        round_swing: {
          key_events: [
            { event_id: 'ev_k2', tick: 2280, actor_id: 'p1', team_id: 't_ct', side: 'CT', delta_actor_pct: 34.5, prob_before_pct: 22.0, prob_after_pct: 56.5, event_type: 'kill' },
          ],
        },
        utility_throws: [
          {
            throw_id: 'ut_molly_1',
            type: 'molotov',
            side: 'CT',
            player_id: 'p3',
            detonate_tick: 1400,
            end_area_callout: 'Banana',
            utility_impact_tier: 'tactical_denial',
            utility_score: 74,
            utility_confidence: 'high',
            reason_tags: ['choke_denied', 'rush_delayed_6s'],
            evidence: { delay_sec: 6.0 },
          },
          {
            throw_id: 'ut_flash_1',
            type: 'flash',
            side: 'T',
            player_id: 'p4',
            detonate_tick: 1800,
            end_area_callout: 'Mid',
            utility_impact_tier: 'wasted_failed',
            utility_score: 8,
            utility_confidence: 'high',
            reason_tags: ['team_flash_penalty'],
            teammates_blinded: 2,
          },
        ],
        mistakes: [
          { code: 'EXPOSED_BOMB_PLANT', event_id: 'ev_plant_bad', tick: 2600, player_id: 'p5', side: 'T', severity: 'high', area_callout: 'Site A', confidence: 'high' },
        ],
      },
      {
        round_number: 3,
        phase: 'regulation',
        boundaries: { status: 'valid', freeze_end_tick: 10000 },
        outcome: { round_outcome_reason: 'site_execute_success' },
        events: [],
        utility_throws: [
          {
            throw_id: 'ut_flash_good',
            type: 'flash',
            side: 'T',
            player_id: 'p6',
            detonate_tick: 11450,
            end_area_callout: 'Yard',
            utility_impact_tier: 'direct_impact',
            utility_score: 88,
            utility_confidence: 'high',
            good_play_reason: 'flash_assist_entry',
            reason_tags: ['flash_assist'],
          },
        ],
      },
    ];

    const moments = extractCriticalMoments({ rounds, tickRate: 64, maxMoments: 15, maxPerRound: 6 });
    const kinds = new Set(moments.map((m) => m.kind));
    for (const k of CRITICAL_MOMENT_KINDS) {
      assert.ok(kinds.has(k), `missing kind=${k}`);
    }
    for (const m of moments) {
      assert.ok(CRITICAL_MOMENT_POLARITIES.includes(m.polarity), `invalid polarity on ${m.kind}: ${m.polarity}`);
      assert.ok(CRITICAL_MOMENT_SCOPES.includes(m.scope), `invalid scope on ${m.kind}: ${m.scope}`);
      assert.ok(['high', 'medium', 'low'].includes(m.confidence), `invalid confidence on ${m.kind}: ${m.confidence}`);
    }
    for (let i = 1; i < moments.length; i += 1) {
      const prev = moments[i - 1];
      const curr = moments[i];
      assert.ok(
        curr.round_number > prev.round_number || (curr.round_number === prev.round_number && (curr.tick ?? 0) >= (prev.tick ?? 0)),
        'moments must be sorted chronologically'
      );
    }
    const goodPlay = moments.find((m) => m.kind === 'good_play');
    assert.ok(goodPlay, 'expected good_play from high-score direct_impact utility throw');
    assert.equal(goodPlay.polarity, 'good_play');
    assert.equal(goodPlay.scope, 'player');
    assert.equal(goodPlay.confidence, 'high');
    assert.equal(goodPlay.evidence_refs.good_play_reason, 'flash_assist_entry');
    assert.equal(goodPlay.evidence_refs.good_play_code, 'HIGH_IMPACT_UTILITY_PLAY');

    const denial = moments.find((m) => m.kind === 'tactical_denial');
    assert.equal(denial.summary_key, 'criticalMoments.utility_denial_delay');
    assert.equal(denial.summary_params.delay_sec, 6);
    assert.equal(denial.polarity, 'good_play');
    assert.equal(denial.sec, 6.3);
    const untraded = moments.find((m) => m.kind === 'untraded_death');
    assert.equal(untraded.summary_key, 'criticalMoments.untraded_opening');
    assert.equal(untraded.polarity, 'mistake');
    assert.equal(untraded.scope, 'player');
    assert.equal(untraded.evidence_refs.tradeable_window, false);
  });

  // 1b. Verdict injection hooks (roundMistakes / roundGoodPlays / verdicts) + team scope & dedup
  check('Supports injected verdicts (good_play & mistake, player & team scope) without duplicating tactical_denial', () => {
    const rounds = [
      {
        round_number: 3,
        phase: 'regulation',
        boundaries: { status: 'valid', freeze_end_tick: 1000 },
        outcome: { round_outcome_reason: 'advantage_thrown' },
        events: [
          { event_id: 'ev_r3_k1', type: 'kill', tick: 1960, area_callout: 'Canal', actor_id: 'p1', target_ids: ['p2'], side: 'T' },
        ],
        utility_throws: [
          {
            throw_id: 'ut_denial_no_dup',
            type: 'smoke',
            side: 'CT',
            player_id: 'p3',
            detonate_tick: 1500,
            end_area_callout: 'A Main',
            utility_impact_tier: 'tactical_denial',
            utility_score: 77,
            utility_confidence: 'high',
            good_play_reason: 'post_plant_retake_smoke',
            reason_tags: ['enemy_halted', 'post_plant_cover'],
          },
          {
            throw_id: 'ut_post_wipe_skip',
            type: 'he',
            side: 'T',
            player_id: 'p4',
            detonate_tick: 2500,
            end_area_callout: 'Mid',
            utility_impact_tier: 'direct_impact',
            utility_score: 82,
            utility_confidence: 'high',
            good_play_reason: 'he_heavy_damage',
            throw_snapshot: { is_post_wipe_noise: true },
          },
          {
            throw_id: 'ut_low_conf_skip',
            type: 'flash',
            side: 'T',
            player_id: 'p5',
            detonate_tick: 2700,
            end_area_callout: 'Mid',
            utility_impact_tier: 'direct_impact',
            utility_score: 80,
            utility_confidence: 'low',
            good_play_reason: 'deep_entry_flash',
          },
        ],
      },
      {
        round_number: 4,
        phase: 'regulation',
        boundaries: { status: 'valid', freeze_end_tick: 10000 },
        outcome: { round_outcome_reason: 'eco_upset' },
        events: [],
        utility_throws: [],
      },
    ];

    const moments = extractCriticalMoments({
      rounds,
      tickRate: 64,
      maxPerRound: 6,
      verdicts: [
        {
          id: 'r3_team_adv',
          code: 'MAN_ADVANTAGE_THROWN',
          polarity: 'mistake',
          scope: 'team',
          confidence: 'high',
          severity: 'high',
          impact_score: 85,
          round_number: 3,
          tick: 2300,
          area_callout: 'Canal',
          team_id: 't_ct',
          side: 'CT',
        },
        {
          id: 'r3_team_adv', // duplicate verdict_id should be deduplicated
          code: 'MAN_ADVANTAGE_THROWN',
          polarity: 'mistake',
          scope: 'team',
          confidence: 'high',
          severity: 'high',
          impact_score: 80,
          round_number: 3,
          tick: 2300,
          area_callout: 'Canal',
          team_id: 't_ct',
          side: 'CT',
        },
        {
          id: 'r4_gp_team',
          code: 'DISCIPLINED_TEAM_CONVERSION',
          polarity: 'good_play',
          scope: 'team',
          confidence: 'high',
          severity: 'high',
          impact_score: 88,
          round_number: 4,
          tick: 13200,
          area_callout: 'Site B',
          team_id: 't_t',
          side: 'T',
        },
      ],
    });

    const teamMistakes = moments.filter((m) => m.kind === 'mistake' && m.scope === 'team');
    assert.equal(teamMistakes.length, 1);
    assert.equal(teamMistakes[0].polarity, 'mistake');
    assert.equal(teamMistakes[0].evidence_refs.verdict_id, 'r3_team_adv');
    assert.equal(teamMistakes[0].evidence_refs.mistake_code, 'MAN_ADVANTAGE_THROWN');

    const denialOnly = moments.filter((m) => m.evidence_refs?.throw_id === 'ut_denial_no_dup');
    assert.equal(denialOnly.length, 1);
    assert.equal(denialOnly[0].kind, 'tactical_denial');

    assert.equal(moments.some((m) => m.evidence_refs?.throw_id === 'ut_post_wipe_skip'), false);
    assert.equal(moments.some((m) => m.evidence_refs?.throw_id === 'ut_low_conf_skip'), false);

    const teamGood = moments.find((m) => m.round_number === 4 && m.kind === 'good_play');
    assert.ok(teamGood);
    assert.equal(teamGood.polarity, 'good_play');
    assert.equal(teamGood.scope, 'team');
    assert.equal(teamGood.evidence_refs.good_play_code, 'DISCIPLINED_TEAM_CONVERSION');
    assert.equal(teamGood.evidence_refs.verdict_id, 'r4_gp_team');
  });

  // 2. Global cap (18) and per-round diversity cap (3)
  check('Enforces max 18 global and max 3 per round caps', () => {
    assert.equal(MAX_CRITICAL_MOMENTS, 18);
    assert.equal(MAX_MOMENTS_PER_ROUND, 3);
    const rounds = [];
    for (let r = 1; r <= 10; r += 1) {
      rounds.push({
        round_number: r,
        phase: 'regulation',
        boundaries: { status: 'valid', freeze_end_tick: r * 10000 },
        outcome: {},
        events: [],
        tactical_summary: {
          clutch_events: [
            { player_id: `p${r}`, side: 'CT', situation: '1v3', won: true, outcome: 'won', start_tick: r * 10000 + 2000 },
          ],
          early_deaths_under_20s: [
            { event_id: `ed1_${r}`, player_id: 'pa', side: 'T', elapsed_seconds: 8, area_callout: 'Mid', tick: r * 10000 + 500 },
            { event_id: `ed2_${r}`, player_id: 'pb', side: 'CT', elapsed_seconds: 12, area_callout: 'A', tick: r * 10000 + 700 },
          ],
        },
        round_swing: {
          key_events: [
            { event_id: `sw1_${r}`, tick: r * 10000 + 1100, actor_id: 'p1', side: 'CT', delta_actor_pct: 32 },
            { event_id: `sw2_${r}`, tick: r * 10000 + 1500, actor_id: 'p2', side: 'T', delta_actor_pct: -29 },
          ],
        },
        utility_throws: [],
      });
    }
    const moments = extractCriticalMoments({ rounds, tickRate: 64 });
    assert.ok(moments.length <= MAX_CRITICAL_MOMENTS, `exceeded maxMoments: ${moments.length}`);
    assert.equal(moments.length, 18);
    const byRound = new Map();
    for (const m of moments) {
      byRound.set(m.round_number, (byRound.get(m.round_number) || 0) + 1);
    }
    for (const [rn, cnt] of byRound.entries()) {
      assert.ok(cnt <= MAX_MOMENTS_PER_ROUND, `round ${rn} exceeded per-round cap: ${cnt}`);
    }
  });

  // 2b. Action 2.2.2 — Category-Quota Selection, tactical_denial flood cap, 3s wipe/spacing & swing >= 15%
  check('Category-Quota Selection caps tactical_denial at 3, enforces score<=78/>=70/high-conf/3s-wipe, keeps swing>=15% & close lost 1v1', () => {
    const rounds = [];
    for (let r = 1; r <= 10; r += 1) {
      rounds.push({
        round_number: r,
        phase: 'regulation',
        boundaries: { status: 'valid', freeze_end_tick: r * 10000 },
        outcome: {},
        events: [],
        utility_throws: [
          {
            throw_id: `td_r${r}`,
            type: 'smoke',
            side: 'CT',
            player_id: `p_td_${r}`,
            detonate_tick: r * 10000 + 1000,
            end_area_callout: 'Mid',
            utility_impact_tier: 'tactical_denial',
            utility_score: 77,
            utility_confidence: 'high',
            reason_tags: ['enemy_halted', 'rush_delayed_6s'],
            evidence: { delay_sec: 6 },
          },
        ],
        round_swing: r <= 6 ? {
          key_events: [
            {
              event_id: `sw_r${r}`,
              tick: r * 10000 + 2000,
              actor_id: 'p_sw',
              side: 'T',
              // r=5 tests 16.2% included; r=6 tests 14.5% excluded
              delta_actor_pct: r === 5 ? 16.2 : r === 6 ? 14.5 : (20 + r),
            },
          ],
        } : undefined,
        tactical_summary: r === 7 ? {
          clutch_events: [
            { player_id: 'p_cl_1v1_lost', side: 'CT', situation: '1v1', won: false, outcome: 'lost', start_tick: r * 10000 + 3000 },
            { player_id: 'p_cl_1v1_saved', side: 'CT', situation: '1v1', won: false, outcome: 'saved', start_tick: r * 10000 + 4000 },
          ],
        } : undefined,
      });
    }
    // Add invalid tactical denials: medium confidence, score < 70, and team wiped within 3s (numeric side 3 = CT)
    rounds[0].utility_throws.push(
      {
        throw_id: 'td_med',
        type: 'smoke',
        side: 'CT',
        player_id: 'p_med',
        detonate_tick: 12500,
        utility_impact_tier: 'tactical_denial',
        utility_score: 76,
        utility_confidence: 'medium',
        reason_tags: ['enemy_halted'],
      },
      {
        throw_id: 'td_low_score',
        type: 'molotov',
        side: 'CT',
        player_id: 'p_low',
        detonate_tick: 13500,
        utility_impact_tier: 'tactical_denial',
        utility_score: 68,
        utility_confidence: 'high',
        reason_tags: ['enemy_halted'],
      },
      {
        throw_id: 'td_wiped_3s',
        type: 'smoke',
        side: 'CT',
        player_id: 'p_wipe',
        detonate_tick: 14500,
        utility_impact_tier: 'tactical_denial',
        utility_score: 78,
        utility_confidence: 'high',
        reason_tags: ['enemy_halted', 'rush_delayed_5s'],
        evidence: { delay_sec: 5 },
        throw_snapshot: { thrower_alive_teammates: 2 },
      }
    );
    rounds[0].events.push(
      { event_id: 'k_w1', type: 'kill', tick: 14560, target_ids: ['ct1'], data: { victim_side: 3 } },
      { event_id: 'k_w2', type: 'kill', tick: 14620, target_ids: ['ct2'], data: { victim_side: 3 } }
    );

    const verdicts = [];
    for (let i = 1; i <= 6; i += 1) {
      verdicts.push({
        id: `m_hi_${i}`,
        code: 'CAUGHT_WITH_UTILITY',
        polarity: 'mistake',
        scope: 'player',
        confidence: 'high',
        severity: 'high',
        impact_score: 70 + i,
        round_number: i,
        tick: i * 10000 + 3000,
        area_callout: 'A Main',
        player_id: `pm_${i}`,
      });
    }
    for (let i = 1; i <= 4; i += 1) {
      verdicts.push({
        id: `gp_${i}`,
        code: 'KEY_OPENING_IMPACT',
        polarity: 'good_play',
        scope: 'player',
        confidence: 'high',
        severity: 'high',
        impact_score: 80 + i,
        round_number: i + 6,
        tick: (i + 6) * 10000 + 3500,
        area_callout: 'Mid',
        player_id: `pgp_${i}`,
      });
    }

    const moments = extractCriticalMoments({ rounds, tickRate: 64, verdicts });
    assert.ok(moments.length <= MAX_CRITICAL_MOMENTS);

    const denials = moments.filter((m) => m.kind === 'tactical_denial');
    assert.equal(denials.length, CRITICAL_MOMENT_QUOTAS.tactical_denial, `expected hard cap 3 tactical_denial, got ${denials.length}`);
    for (const d of denials) {
      assert.equal(d.confidence, 'high');
      assert.ok(d.score <= TACTICAL_DENIAL_SCORE_CAP, `tactical_denial score ${d.score} exceeded cap ${TACTICAL_DENIAL_SCORE_CAP}`);
      assert.ok(!['td_med', 'td_low_score', 'td_wiped_3s'].includes(d.evidence_refs?.throw_id));
    }

    const swings = moments.filter((m) => m.kind === 'swing');
    assert.equal(swings.some((s) => s.round_number === 5), true, '16.2% swing must qualify under >=15%');
    assert.equal(swings.some((s) => s.round_number === 6), false, '14.5% swing must be excluded under >=15%');

    const clutches = moments.filter((m) => m.kind === 'clutch');
    assert.equal(clutches.some((c) => c.player_id === 'p_cl_1v1_lost'), true, 'close lost 1v1 clutch must be retained');
    assert.equal(clutches.some((c) => c.player_id === 'p_cl_1v1_saved'), false, 'saved 1v1 clutch must be skipped');

    assert.ok(moments.filter((m) => m.kind === 'mistake').length >= 3, 'mistake quota >= 3 must be present');
    assert.ok(moments.filter((m) => m.kind === 'good_play').length >= 3, 'good_play quota >= 3 must be present');

    // Stage 2 < 3s spacing check: add 2 extra mistakes 1s apart in round 10 and verify spacing prevents both in backfill
    const spacingRounds = [
      {
        round_number: 10,
        phase: 'regulation',
        boundaries: { status: 'valid', freeze_end_tick: 1000 },
        events: [],
        utility_throws: [],
      },
    ];
    const closeVerdicts = [
      { id: 'sp1', code: 'M1', polarity: 'mistake', scope: 'player', confidence: 'medium', impact_score: 70, round_number: 10, tick: 2000, player_id: 'a' },
      { id: 'sp2', code: 'M2', polarity: 'mistake', scope: 'player', confidence: 'medium', impact_score: 69, round_number: 10, tick: 2064, player_id: 'b' }, // 1s apart (< 3s)
      { id: 'sp3', code: 'M3', polarity: 'mistake', scope: 'player', confidence: 'medium', impact_score: 68, round_number: 10, tick: 2000 + 64 * (MIN_MOMENT_SPACING_SEC + 1), player_id: 'c' },
    ];
    const spaced = extractCriticalMoments({ rounds: spacingRounds, tickRate: 64, verdicts: closeVerdicts });
    assert.equal(spaced.length, 2);
    assert.deepEqual(spaced.map((m) => m.evidence_refs.verdict_id), ['sp1', 'sp3']);
  });

  // 3. Deduplication of exact ref and near-duplicate (<= 2s same player & kind)
  check('Deduplicates exact and near-duplicate moments keeping highest score', () => {
    const rounds = [
      {
        round_number: 5,
        phase: 'regulation',
        boundaries: { status: 'valid', freeze_end_tick: 1000 },
        outcome: {},
        events: [],
        round_swing: {
          key_events: [
            { event_id: 'ev_dup', tick: 2000, actor_id: 'p1', side: 'CT', delta_actor_pct: 20 },
            { event_id: 'ev_dup', tick: 2000, actor_id: 'p1', side: 'CT', delta_actor_pct: 35 },
            { event_id: 'ev_near', tick: 2064, actor_id: 'p1', side: 'CT', delta_actor_pct: 22 },
          ],
        },
        utility_throws: [],
      },
    ];
    const moments = extractCriticalMoments({ rounds, tickRate: 64 });
    assert.equal(moments.length, 1);
    assert.equal(moments[0].evidence_refs.win_prob_delta_pct, 35);
  });

  // 4. Knife & invalid rounds excluded + null-safety for missing tickRate/boundaries
  check('Skips knife/invalid rounds and keeps sec=null when tickRate/boundaries absent', () => {
    assert.deepEqual(extractCriticalMoments({ rounds: null }), []);
    assert.deepEqual(extractCriticalMoments({ rounds: [] }), []);
    const rounds = [
      {
        round_number: 1,
        phase: 'knife',
        boundaries: { status: 'valid', freeze_end_tick: 0 },
        tactical_summary: { clutch_events: [{ player_id: 'p1', situation: '1v3', won: true, start_tick: 100 }] },
      },
      {
        round_number: 2,
        phase: 'regulation',
        boundaries: { status: 'invalid' },
        tactical_summary: { clutch_events: [{ player_id: 'p1', situation: '1v3', won: true, start_tick: 100 }] },
      },
      {
        round_number: 3,
        phase: 'regulation',
        boundaries: null,
        tactical_summary: { clutch_events: [{ player_id: 'p1', situation: '1v2', won: true, start_tick: 500 }] },
      },
    ];
    const moments = extractCriticalMoments({ rounds, tickRate: null });
    assert.equal(moments.length, 1);
    assert.equal(moments[0].round_number, 3);
    assert.equal(moments[0].sec, null);
  });

  // 5. Traded early deaths are NOT flagged as untraded_death
  check('Excludes traded early deaths from untraded_death moments', () => {
    const rounds = [
      {
        round_number: 4,
        phase: 'regulation',
        boundaries: { status: 'valid', freeze_end_tick: 100 },
        events: [
          { event_id: 'ev_traded', type: 'kill', tick: 500, is_traded: true },
        ],
        tactical_summary: {
          early_deaths_under_20s: [
            { event_id: 'ev_traded', player_id: 'p1', side: 'CT', elapsed_seconds: 6.2 },
          ],
        },
        utility_throws: [],
      },
    ];
    const moments = extractCriticalMoments({ rounds, tickRate: 64 });
    assert.equal(moments.length, 0);
  });

  // 6. E2E node_pipeline.mjs + strict JSON Schema validation across 3 reference fixtures
  check('node_pipeline.mjs emits schema-valid deep.critical_moments across 3 reference fixtures', () => {
    const fixtures = [
      'inferno_regulation_reference.parsed.json',
      'mirage_ot_reference.parsed.json',
      'v4_mechanics_replay_reference.parsed.json',
    ];
    for (const fileName of fixtures) {
      const parsed = loadFixture(fileName);
      const { deep } = buildAiPairFromParsed(parsed, {
        sourceSha256: 'a'.repeat(64),
        sourceFileName: fileName,
      });
      assert.ok(Array.isArray(deep.critical_moments), `${fileName}: deep.critical_moments must be array`);
      assert.ok(deep.critical_moments.length <= MAX_CRITICAL_MOMENTS, `${fileName}: > ${MAX_CRITICAL_MOMENTS} moments`);
      const errs = validateAgainstSchema(deepSchema, deepSchema, deep, '$');
      assert.equal(errs.length, 0, `${fileName} schema errors: ${errs.slice(0, 3).join('; ')}`);
    }
  });

  // 7. Positive & negative schema checks for critical_moments (incl. v7.0 good_play, polarity, scope)
  check('Deep schema accepts v7.0 good_play/polarity/scope and rejects malformed critical_moments payloads', () => {
    const base = loadFixture('inferno_regulation_reference.parsed.json');
    const { deep } = buildAiPairFromParsed(base, {
      sourceSha256: 'b'.repeat(64),
      sourceFileName: 'inferno_regulation_reference.parsed.json',
    });
    const validSample = {
      id: 'cm_test_1',
      round_number: 2,
      tick: 1200,
      sec: 12.5,
      kind: 'good_play',
      severity: 'high',
      callout: 'Site A',
      player_id: 'steam:1',
      polarity: 'good_play',
      scope: 'team',
      confidence: 'high',
      summary_key: 'criticalMoments.good_play_utility',
      evidence_refs: { good_play_code: 'HIGH_IMPACT_UTILITY_PLAY', good_play_reason: 'flash_assist_entry', verdict_id: 'v_1' },
    };

    const cloneWith = (cm) => ({ ...deep, critical_moments: cm });
    const okErrs = validateAgainstSchema(deepSchema, deepSchema, JSON.parse(JSON.stringify(cloneWith([validSample]))), '$');
    assert.equal(okErrs.length, 0, `expected valid v7.0 criticalMoment: ${okErrs.slice(0, 3).join('; ')}`);

    const cases = [
      ['invalid kind', [{ ...validSample, kind: 'magic_play' }]],
      ['invalid polarity', [{ ...validSample, polarity: 'heroic' }]],
      ['invalid scope', [{ ...validSample, scope: 'lobby' }]],
      ['unknown prop', [{ ...validSample, extra_field: 1 }]],
      ['missing summary_key', [{ ...validSample, summary_key: undefined }]],
      ['exceeds maxItems 18', Array.from({ length: 19 }, (_, i) => ({ ...validSample, id: `cm_${i}` }))],
    ];
    for (const [label, payload] of cases) {
      const cleaned = JSON.parse(JSON.stringify(cloneWith(payload)));
      const errs = validateAgainstSchema(deepSchema, deepSchema, cleaned, '$');
      assert.ok(errs.length > 0, `expected schema rejection for ${label}`);
    }
  });

  // 8. Backward compatibility: legacy deep doc without critical_moments or polarity/scope remains schema-valid
  check('Legacy deep doc omitting critical_moments or polarity/scope remains valid', () => {
    const base = loadFixture('inferno_regulation_reference.parsed.json');
    const { deep } = buildAiPairFromParsed(base, {
      sourceSha256: 'c'.repeat(64),
      sourceFileName: 'inferno_regulation_reference.parsed.json',
    });
    const legacy = { ...deep };
    delete legacy.critical_moments;
    const errs = validateAgainstSchema(deepSchema, deepSchema, legacy, '$');
    assert.equal(errs.length, 0, `legacy schema errors: ${errs.slice(0, 3).join('; ')}`);

    const legacyV6Moment = {
      id: 'cm_v6_1',
      round_number: 2,
      tick: 1200,
      sec: 12.5,
      kind: 'clutch',
      severity: 'high',
      callout: 'Site A',
      player_id: 'steam:1',
      summary_key: 'criticalMoments.clutch_won',
      evidence_refs: { situation: '1v2', outcome: 'won' },
    };
    const v6Errs = validateAgainstSchema(deepSchema, deepSchema, { ...deep, critical_moments: [legacyV6Moment] }, '$');
    assert.equal(v6Errs.length, 0, `v6 criticalMoment backward-compat errors: ${v6Errs.slice(0, 3).join('; ')}`);
  });

  // 9. Action 4.2.1: node_pipeline precomputes verdicts + overview/deep schema parity + dr.verdicts + critical_moments wiring
  check('Action 4.2.1: node_pipeline precomputes verdicts, dr.verdicts, overview verdicts_summary & injects into critical_moments', () => {
    const fixtures = [
      'inferno_regulation_reference.parsed.json',
      'mirage_ot_reference.parsed.json',
      'v4_mechanics_replay_reference.parsed.json',
    ];
    for (const fileName of fixtures) {
      const parsed = loadFixture(fileName);
      const { overview, deep } = buildAiPairFromParsed(parsed, {
        sourceSha256: 'e'.repeat(64),
        sourceFileName: fileName,
      });

      assert.equal(overview.provenance.verdict_engine_version, '7.0.0');
      assert.equal(overview.summary.verdict_engine_version, '7.0.0');
      assert.ok(overview.summary.verdicts_summary && typeof overview.summary.verdicts_summary === 'object');
      assert.equal(deep.provenance.verdict_engine_version, '7.0.0');
      assert.equal(deep.verdict_engine_version, '7.0.0');
      assert.ok(deep.verdicts && Array.isArray(deep.verdicts.verdicts));

      const nonKnifeRounds = deep.rounds.filter((r) => r.phase !== 'knife');
      assert.ok(nonKnifeRounds.every((r) => Array.isArray(r.verdicts)));
      for (const kr of deep.rounds.filter((r) => r.phase === 'knife')) {
        assert.equal(kr.verdicts, null);
      }

      const ovErrs = validateAgainstSchema(overviewSchema, overviewSchema, overview, '$');
      assert.equal(ovErrs.length, 0, `${fileName} overview schema errors: ${ovErrs.slice(0, 3).join('; ')}`);
      const dpErrs = validateAgainstSchema(deepSchema, deepSchema, deep, '$');
      assert.equal(dpErrs.length, 0, `${fileName} deep schema errors: ${dpErrs.slice(0, 3).join('; ')}`);

      for (const v of deep.verdicts.verdicts) {
        if (v.radar_position) {
          assert.equal(typeof v.radar_position.radar_x, 'number');
          assert.equal(typeof v.radar_position.radar_y, 'number');
          assert.equal('x' in v.radar_position, false);
          assert.equal('layer' in v.radar_position, false);
        }
      }
    }

    const v4Parsed = loadFixture('v4_mechanics_replay_reference.parsed.json');
    const { deep: v4Deep } = buildAiPairFromParsed(v4Parsed, {
      sourceSha256: 'f'.repeat(64),
      sourceFileName: 'v4_mechanics_replay_reference.parsed.json',
    });
    assert.ok(v4Deep.verdicts.verdicts.length > 0, 'v4 fixture should produce precomputed verdicts');
    const verdictBackedMoments = v4Deep.critical_moments.filter((m) => Boolean(m.evidence_refs?.verdict_id));
    assert.ok(verdictBackedMoments.length > 0, 'v4 fixture critical_moments must include verdict-backed moments from node_pipeline');
    assert.ok(
      verdictBackedMoments.some((m) => m.kind === 'mistake' || m.kind === 'good_play'),
      'v4 fixture critical_moments must include mistake or good_play injected from verdict_engine'
    );
  });

  // 10. Action 4.2.1: de_nuke two-level fixture preserves upper/lower level on precomputed verdicts & critical_moments
  check('Action 4.2.1: de_nuke pipeline emits precomputed mistake/good_play critical_moments with exact upper/lower levels', () => {
    const nukeParsed = {
      header: { map_name: 'de_nuke', playback_ticks: 25000, date: '2026-12-30T10:00:00Z' },
      tickRate: 64,
      parserVersion: '0.42.3',
      nowIso: '2026-12-30T10:00:00.000Z',
      warnings: [],
      roundTickSideLookup: new Map([
        ['1:101', 'CT'], ['1:102', 'CT'], ['1:103', 'CT'], ['1:104', 'CT'],
        ['1:201', 'T'], ['1:202', 'T'], ['1:203', 'T'], ['1:204', 'T'],
        ['2:101', 'CT'], ['2:102', 'CT'], ['2:103', 'CT'], ['2:104', 'CT'],
        ['2:201', 'T'], ['2:202', 'T'], ['2:203', 'T'], ['2:204', 'T'],
        ['3:101', 'CT'], ['3:102', 'CT'], ['3:103', 'CT'], ['3:104', 'CT'],
        ['3:201', 'T'], ['3:202', 'T'], ['3:203', 'T'], ['3:204', 'T'],
      ]),
      datasets: {
        rounds: [
          { round_num: 1, start_tick: 100, freeze_end_tick: 200, end_tick: 1400, official_end_tick: 1500, winner_side: 'CT', reason_name: 'elimination', is_knife_round: false },
          { round_num: 2, start_tick: 2000, freeze_end_tick: 2100, end_tick: 4400, official_end_tick: 4500, winner_side: 'T', reason_name: 'elimination', is_knife_round: false },
          { round_num: 3, start_tick: 5000, freeze_end_tick: 5100, end_tick: 7500, official_end_tick: 7600, winner_side: 'CT', reason_name: 'target_saved', is_knife_round: false },
        ],
        players: [
          { steamid: '101', name: 'CT1', side: 'CT' },
          { steamid: '102', name: 'CT2', side: 'CT' },
          { steamid: '103', name: 'CT3', side: 'CT' },
          { steamid: '104', name: 'CT4', side: 'CT' },
          { steamid: '201', name: 'T1', side: 'T' },
          { steamid: '202', name: 'T2', side: 'T' },
          { steamid: '203', name: 'T3', side: 'T' },
          { steamid: '204', name: 'T4', side: 'T' },
        ],
        kills: [
          // Round 1 (pistol): clean pistol exchange on upper
          {
            round_num: 1,
            tick: 700,
            attacker_steamid: '101',
            attacker_name: 'CT1',
            attacker_side: 'CT',
            victim_steamid: '201',
            victim_name: 'T1',
            victim_side: 'T',
            weapon: 'usp_silencer',
            attacker_position: { x: 640, y: -960, z: -200 },
            victim_position: { x: 660, y: -980, z: -200 },
          },
          // Round 2 (full_buy): T1 killed CT1 on B Site lower (-640z) while CT1 was holding smokegrenade at elapsed 7.5s
          {
            round_num: 2,
            tick: 2584,
            attacker_steamid: '201',
            attacker_name: 'T1',
            attacker_side: 'T',
            victim_steamid: '101',
            victim_name: 'CT1',
            victim_side: 'CT',
            weapon: 'ak47',
            attacker_position: { x: 600, y: -1000, z: -640 },
            victim_position: { x: 650, y: -1020, z: -640 },
          },
          // Round 3 (full_buy): 4v4 -> T1 kills CT1 on A Site upper (-200z), CT2 immediately trades T1 within 1.5s on A Site upper (time expires for CT win)
          {
            round_num: 3,
            tick: 5600,
            attacker_steamid: '201',
            attacker_name: 'T1',
            attacker_side: 'T',
            victim_steamid: '101',
            victim_name: 'CT1',
            victim_side: 'CT',
            weapon: 'ak47',
            attacker_position: { x: 650, y: -980, z: -200 },
            victim_position: { x: 660, y: -970, z: -200 },
          },
          {
            round_num: 3,
            tick: 5696,
            attacker_steamid: '102',
            attacker_name: 'CT2',
            attacker_side: 'CT',
            victim_steamid: '201',
            victim_name: 'T1',
            victim_side: 'T',
            weapon: 'm4a1_silencer',
            attacker_position: { x: 630, y: -960, z: -200 },
            victim_position: { x: 650, y: -980, z: -200 },
          },
        ],
        player_ticks: [
          { round_num: 2, tick: 2584, steamid: '101', x: 650, y: -1020, z: -640, active_weapon: 'smokegrenade', alive: true, balance: 2000, current_equip_value: 3900 },
          { round_num: 2, tick: 2584, steamid: '102', x: -1800, y: -900, z: -100, active_weapon: 'm4a1_silencer', alive: true, balance: 2000, current_equip_value: 4100 },
          { round_num: 2, tick: 2584, steamid: '201', x: 600, y: -1000, z: -640, active_weapon: 'ak47', alive: true, balance: 2000, current_equip_value: 4200 },
          { round_num: 2, tick: 2584, steamid: '202', x: -1400, y: -600, z: -100, active_weapon: 'ak47', alive: true, balance: 2000, current_equip_value: 4000 },
          { round_num: 3, tick: 5600, steamid: '101', x: 660, y: -970, z: -200, active_weapon: 'm4a1_silencer', alive: true, balance: 2000, current_equip_value: 4100 },
          { round_num: 3, tick: 5600, steamid: '102', x: 630, y: -960, z: -200, active_weapon: 'm4a1_silencer', alive: true, balance: 2000, current_equip_value: 4100 },
          { round_num: 3, tick: 5600, steamid: '201', x: 650, y: -980, z: -200, active_weapon: 'ak47', alive: true, balance: 2000, current_equip_value: 4100 },
        ],
        round_economy: [
          { round_num: 1, side: 'CT', equipment_value: 3200, player_count: 4 },
          { round_num: 1, side: 'T', equipment_value: 3200, player_count: 4 },
          { round_num: 2, side: 'CT', equipment_value: 16000, player_count: 4 },
          { round_num: 2, side: 'T', equipment_value: 16400, player_count: 4 },
          { round_num: 3, side: 'CT', equipment_value: 16400, player_count: 4 },
          { round_num: 3, side: 'T', equipment_value: 16400, player_count: 4 },
        ],
        damages: [],
        blinds: [],
        bomb: [],
        grenades: [],
        shots: [],
        item_events: [],
      },
    };

    const { overview, deep } = buildAiPairFromParsed(nukeParsed, {
      sourceSha256: '1'.repeat(64),
      sourceFileName: 'nuke_v7_test.dem',
    });

    assert.equal(validateAgainstSchema(overviewSchema, overviewSchema, overview, '$').length, 0);
    assert.equal(validateAgainstSchema(deepSchema, deepSchema, deep, '$').length, 0);

    const r2LowerVerdicts = deep.rounds[1].verdicts || [];
    const caughtLower = r2LowerVerdicts.find((v) => v.code === 'CAUGHT_WITH_UTILITY');
    assert.ok(caughtLower, 'Round 2 lower B-site caught with smoke must emit CAUGHT_WITH_UTILITY verdict');
    assert.equal(caughtLower.radar_position?.level, 'lower');

    const r3UpperGood = (deep.rounds[2].verdicts || []).find((v) => v.polarity === 'good_play');
    assert.ok(r3UpperGood, 'Round 3 upper trade+clutch win must emit good_play verdict');
    assert.equal(r3UpperGood.radar_position?.level, 'upper');

    const cmMistakeLower = deep.critical_moments.find((m) => m.round_number === 2 && m.kind === 'mistake');
    assert.ok(cmMistakeLower, 'Round 2 precomputed mistake must appear in deep.critical_moments');
    assert.equal(cmMistakeLower.level, 'lower');
    assert.equal(cmMistakeLower.tick, 2584);

    const cmGoodUpper = deep.critical_moments.find((m) => m.round_number === 3 && m.kind === 'good_play');
    assert.ok(cmGoodUpper, 'Round 3 precomputed good_play must appear in deep.critical_moments');
    assert.equal(cmGoodUpper.level, 'upper');
  });

  if (!quiet) {
    console.log(`\nRESULT: ${failed === 0 ? 'PASSED' : 'FAILED'} (${passed} passed, ${failed} failed)`);
  }
  return { passed, failed };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const { failed } = runCriticalMomentsTests();
  if (failed > 0) process.exit(1);
}
