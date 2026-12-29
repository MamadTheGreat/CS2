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
  CRITICAL_MOMENT_KINDS,
  MAX_CRITICAL_MOMENTS,
  MAX_MOMENTS_PER_ROUND,
  extractCriticalMoments,
} from '../critical_moments.mjs';
import { validateAgainstSchema } from './v4_metrics_harness_test.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEEP_SCHEMA_PATH = path.resolve(__dirname, '../Schema for AI/cs2-ai-deep.schema.json');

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

  // 1. All 6 kinds extracted accurately with deterministic fields & chronological ordering
  check('Extracts all 6 kinds with valid schema & chronological ordering', () => {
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
    ];

    const moments = extractCriticalMoments({ rounds, tickRate: 64, maxMoments: 15, maxPerRound: 6 });
    const kinds = new Set(moments.map((m) => m.kind));
    for (const k of CRITICAL_MOMENT_KINDS) {
      assert.ok(kinds.has(k), `missing kind=${k}`);
    }
    for (let i = 1; i < moments.length; i += 1) {
      const prev = moments[i - 1];
      const curr = moments[i];
      assert.ok(
        curr.round_number > prev.round_number || (curr.round_number === prev.round_number && (curr.tick ?? 0) >= (prev.tick ?? 0)),
        'moments must be sorted chronologically'
      );
    }
    const denial = moments.find((m) => m.kind === 'tactical_denial');
    assert.equal(denial.summary_key, 'criticalMoments.utility_denial_delay');
    assert.equal(denial.summary_params.delay_sec, 6);
    assert.equal(denial.sec, 6.3);
    const untraded = moments.find((m) => m.kind === 'untraded_death');
    assert.equal(untraded.summary_key, 'criticalMoments.untraded_opening');
    assert.equal(untraded.evidence_refs.tradeable_window, false);
  });

  // 2. Global cap (15) and per-round diversity cap (3)
  check('Enforces max 15 global and max 3 per round caps', () => {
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
    assert.equal(moments.length, 15);
    const byRound = new Map();
    for (const m of moments) {
      byRound.set(m.round_number, (byRound.get(m.round_number) || 0) + 1);
    }
    for (const [rn, cnt] of byRound.entries()) {
      assert.ok(cnt <= MAX_MOMENTS_PER_ROUND, `round ${rn} exceeded per-round cap: ${cnt}`);
    }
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
      assert.ok(deep.critical_moments.length <= MAX_CRITICAL_MOMENTS, `${fileName}: > 15 moments`);
      const errs = validateAgainstSchema(deepSchema, deepSchema, deep, '$');
      assert.equal(errs.length, 0, `${fileName} schema errors: ${errs.slice(0, 3).join('; ')}`);
    }
  });

  // 7. Negative schema rejections for malformed critical_moments
  check('Deep schema rejects malformed critical_moments payloads', () => {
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
      kind: 'clutch',
      severity: 'high',
      callout: 'Site A',
      player_id: 'steam:1',
      summary_key: 'criticalMoments.clutch_won',
      evidence_refs: { situation: '1v2', outcome: 'won' },
    };

    const cloneWith = (cm) => ({ ...deep, critical_moments: cm });
    const cases = [
      ['invalid kind', [{ ...validSample, kind: 'magic_play' }]],
      ['unknown prop', [{ ...validSample, extra_field: 1 }]],
      ['missing summary_key', [{ ...validSample, summary_key: undefined }]],
      ['exceeds maxItems 15', Array.from({ length: 16 }, (_, i) => ({ ...validSample, id: `cm_${i}` }))],
    ];
    for (const [label, payload] of cases) {
      const cleaned = JSON.parse(JSON.stringify(cloneWith(payload)));
      const errs = validateAgainstSchema(deepSchema, deepSchema, cleaned, '$');
      assert.ok(errs.length > 0, `expected schema rejection for ${label}`);
    }
  });

  // 8. Backward compatibility: legacy deep doc without critical_moments remains schema-valid
  check('Legacy deep doc omitting critical_moments remains valid', () => {
    const base = loadFixture('inferno_regulation_reference.parsed.json');
    const { deep } = buildAiPairFromParsed(base, {
      sourceSha256: 'c'.repeat(64),
      sourceFileName: 'inferno_regulation_reference.parsed.json',
    });
    const legacy = { ...deep };
    delete legacy.critical_moments;
    const errs = validateAgainstSchema(deepSchema, deepSchema, legacy, '$');
    assert.equal(errs.length, 0, `legacy schema errors: ${errs.slice(0, 3).join('; ')}`);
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
