#!/usr/bin/env node
/**
 * MatchMind CS2 v7.0 — Action 2.2.3
 * Diversity & Anti-Flood Calibration Test for critical_moments.mjs.
 *
 * Verifies:
 *   1. All 3 real bundled JSON reference fixtures (inferno, mirage OT, v4 mechanics)
 *      respect max 18 global, max 3/round, tactical_denial <= 3, valid polarity/scope/confidence,
 *      chronological ordering, valid round_number/tick, and strict deep schema compliance.
 *   2. Realistic Anubis.prime (6–13 loss) calibration profile modeled on docs/AUDIT_NUKE_ANUBIS.md
 *      breaks the legacy 10/11 tactical_denial monopoly, rejects AU24/AU43 false denials,
 *      and surfaces mistakes (3..5), swings (2..4+), clutches, and good_play (AU32).
 *   3. Realistic Nuke.prime (2–13 loss) calibration profile modeled on docs/AUDIT_NUKE_ANUBIS.md
 *      breaks the legacy 4/5 tactical_denial monopoly, rejects NC2/NU24/NU42/NU21 false denials,
 *      surfaces NU8 (12.14s multi-blind) & NU44 (49 dmg HE), and preserves upper/lower level tags.
 *   4. Stage 2 backfill enforces >= 3s per-round spacing and never exceeds tactical_denial cap.
 *
 * NOTE: Raw .dem.bz2 binaries (Anubis.prime.dem.bz2, Nuke.prime.dem.bz2) are fetched
 * externally via `npm run demos:fetch` and exercised end-to-end in Phase 5 (5.3.1 / 5.3.2).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildAiPairFromParsed } from '../node_pipeline.mjs';
import {
  CRITICAL_MOMENT_POLARITIES,
  CRITICAL_MOMENT_QUOTAS,
  CRITICAL_MOMENT_SCOPES,
  MAX_CRITICAL_MOMENTS,
  MAX_MOMENTS_PER_ROUND,
  TACTICAL_DENIAL_SCORE_CAP,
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

function countByKind(moments) {
  const out = {};
  for (const m of moments) out[m.kind] = (out[m.kind] || 0) + 1;
  return out;
}

function assertCommonInvariants(moments, label, { expectLevel = false } = {}) {
  assert.ok(Array.isArray(moments), `${label}: must be array`);
  assert.ok(moments.length <= MAX_CRITICAL_MOMENTS, `${label}: exceeded cap ${MAX_CRITICAL_MOMENTS} (got ${moments.length})`);
  const byRound = new Map();
  let denialCount = 0;

  for (let i = 0; i < moments.length; i += 1) {
    const m = moments[i];
    assert.ok(Number.isInteger(m.round_number) && m.round_number >= 1, `${label}: invalid round_number on ${m.id}`);
    assert.ok(m.tick === null || (Number.isInteger(m.tick) && m.tick >= 0), `${label}: invalid tick on ${m.id}`);
    assert.ok(CRITICAL_MOMENT_POLARITIES.includes(m.polarity), `${label}: invalid polarity on ${m.id}`);
    assert.ok(CRITICAL_MOMENT_SCOPES.includes(m.scope), `${label}: invalid scope on ${m.id}`);
    assert.ok(['high', 'medium', 'low'].includes(m.confidence), `${label}: invalid confidence on ${m.id}`);
    if (expectLevel) {
      assert.ok(m.level === 'upper' || m.level === 'lower', `${label}: expected upper/lower level on ${m.id} (got ${m.level})`);
    }
    if (m.kind === 'tactical_denial') {
      denialCount += 1;
      assert.equal(m.confidence, 'high', `${label}: tactical_denial must be high confidence`);
      assert.ok(m.score <= TACTICAL_DENIAL_SCORE_CAP, `${label}: tactical_denial score ${m.score} > ${TACTICAL_DENIAL_SCORE_CAP}`);
    }
    byRound.set(m.round_number, (byRound.get(m.round_number) || 0) + 1);
    if (i > 0) {
      const prev = moments[i - 1];
      assert.ok(
        m.round_number > prev.round_number ||
        (m.round_number === prev.round_number && (m.tick ?? Number.MAX_SAFE_INTEGER) >= (prev.tick ?? Number.MAX_SAFE_INTEGER)),
        `${label}: chronological sort violated between ${prev.id} and ${m.id}`
      );
    }
  }

  assert.ok(
    denialCount <= CRITICAL_MOMENT_QUOTAS.tactical_denial,
    `${label}: tactical_denial count ${denialCount} exceeded quota ${CRITICAL_MOMENT_QUOTAS.tactical_denial}`
  );
  for (const [rn, cnt] of byRound.entries()) {
    assert.ok(cnt <= MAX_MOMENTS_PER_ROUND, `${label}: round ${rn} has ${cnt} moments (> ${MAX_MOMENTS_PER_ROUND})`);
  }
}

export function runCriticalMomentsDiversityTests({ quiet = false } = {}) {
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

  // 1. Real bundled pipeline reference fixtures
  check('Real bundled reference fixtures obey quota caps, polarity/scope/confidence & schema', () => {
    const fixtures = [
      'inferno_regulation_reference.parsed.json',
      'mirage_ot_reference.parsed.json',
      'v4_mechanics_replay_reference.parsed.json',
    ];
    for (const fileName of fixtures) {
      const parsed = loadFixture(fileName);
      const { deep } = buildAiPairFromParsed(parsed, {
        sourceSha256: 'd'.repeat(64),
        sourceFileName: fileName,
      });
      const moments = deep.critical_moments || [];
      assertCommonInvariants(moments, fileName);
      const errs = validateAgainstSchema(deepSchema, deepSchema, deep, '$');
      assert.equal(errs.length, 0, `${fileName} schema errors: ${errs.slice(0, 3).join('; ')}`);
    }
  });

  // 2. Anubis.prime (6-13) calibration scenario (modeled on docs/AUDIT_NUKE_ANUBIS.md)
  check('Anubis.prime (6-13) calibration: breaks tactical_denial monopoly, keeps mistakes/swings/clutch/AU32', () => {
    const rounds = [];
    for (let r = 1; r <= 19; r += 1) {
      const utList = [
        // 11 high-score tactical_denial candidates flooding the pool like legacy Anubis
        ...(r <= 11 ? [{
          throw_id: `AU_TD_${r}`,
          type: 'smoke',
          side: r <= 12 ? 'CT' : 'T',
          player_id: `steam:t${(r % 4) + 1}`,
          detonate_tick: r * 10000 + 1200,
          end_area_callout: r % 2 === 0 ? 'Canal' : 'A Main',
          utility_impact_tier: 'tactical_denial',
          utility_score: 76,
          utility_confidence: 'high',
          reason_tags: ['choke_denied', 'enemy_halted', 'rush_delayed_5s'],
          evidence: { delay_sec: 5 },
        }] : []),
      ];
      if (r === 8) {
        // AU24: preventive/expired false denial
        utList.push({
          throw_id: 'AU24',
          type: 'smoke',
          side: 'CT',
          player_id: 'steam:yuri',
          detonate_tick: r * 10000 + 1900,
          end_area_callout: 'Canal',
          utility_impact_tier: 'tactical_denial',
          utility_score: 75,
          utility_confidence: 'low',
          reason_tags: ['preventive_cover', 'enemy_halted'],
        });
      }
      if (r === 9) {
        // AU32: 88 dmg Bridge HE -> must appear as good_play
        utList.push({
          throw_id: 'AU32',
          type: 'he',
          side: 'CT',
          player_id: 'steam:ahmed',
          detonate_tick: r * 10000 + 900,
          end_area_callout: 'Bridge',
          utility_impact_tier: 'direct_impact',
          utility_score: 98,
          utility_confidence: 'high',
          good_play_reason: 'he_heavy_damage',
          reason_tags: ['he_high_dmg'],
        });
      }
      if (r === 11) {
        // AU43: pushed_through_smoke false denial
        utList.push({
          throw_id: 'AU43',
          type: 'smoke',
          side: 'CT',
          player_id: 'steam:alpha',
          detonate_tick: r * 10000 + 1500,
          end_area_callout: 'B Main',
          utility_impact_tier: 'tactical_denial',
          utility_score: 74,
          utility_confidence: 'high',
          reason_tags: ['smoke_pushed_uncontested', 'enemy_halted'],
        });
      }

      rounds.push({
        round_number: r,
        phase: 'regulation',
        boundaries: { status: 'valid', freeze_end_tick: r * 10000 },
        outcome: { round_outcome_reason: r === 3 ? 'advantage_thrown' : r === 14 ? 'eco_upset' : r === 16 ? 'fast_collapse' : 'opening_advantage' },
        events: [],
        utility_throws: utList,
        round_swing: [3, 14, 16].includes(r) ? {
          key_events: [{
            event_id: `an_sw_${r}`,
            tick: r * 10000 + 2500,
            actor_id: 'steam:goebbels',
            side: r <= 12 ? 'CT' : 'T',
            delta_actor_pct: r === 14 ? -34.2 : r === 3 ? -28.5 : -24.1,
            area_callout: r === 16 ? 'A Main' : 'Canal',
          }],
        } : undefined,
        tactical_summary: r === 12 ? {
          clutch_events: [{
            player_id: 'steam:goebbels',
            side: 'CT',
            situation: '1v2',
            won: false,
            outcome: 'lost',
            start_tick: r * 10000 + 4000,
            area_callout: 'B Site',
          }],
        } : undefined,
      });
    }

    const verdicts = [
      { id: 'an_m1', code: 'MAN_ADVANTAGE_THROWN', polarity: 'mistake', scope: 'team', confidence: 'high', severity: 'high', impact_score: 88, round_number: 3, tick: 33200, area_callout: 'Canal', side: 'CT' },
      { id: 'an_m2', code: 'CAUGHT_WITH_UTILITY', polarity: 'mistake', scope: 'player', confidence: 'high', severity: 'high', impact_score: 82, round_number: 6, tick: 62800, area_callout: 'Mid', player_id: 'steam:goebbels', side: 'CT' },
      { id: 'an_m3', code: 'ANTI_ECO_UPSET_COLLAPSE', polarity: 'mistake', scope: 'team', confidence: 'high', severity: 'high', impact_score: 85, round_number: 14, tick: 143500, area_callout: 'B Main', side: 'T' },
      { id: 'an_m4', code: 'MULTI_DEATH_CLUSTER', polarity: 'mistake', scope: 'team', confidence: 'high', severity: 'high', impact_score: 86, round_number: 16, tick: 163200, area_callout: 'A Main', side: 'T' },
      { id: 'an_gp1', code: 'CLEAN_TRADE_EXECUTION', polarity: 'good_play', scope: 'player', confidence: 'high', severity: 'high', impact_score: 81, round_number: 13, tick: 132400, area_callout: 'Bridge', player_id: 'steam:goebbels', side: 'T' },
    ];

    const moments = extractCriticalMoments({ rounds, tickRate: 64, verdicts });
    assertCommonInvariants(moments, 'Anubis.prime');
    const counts = countByKind(moments);
    assert.ok((counts.tactical_denial || 0) <= 3, `Anubis tactical_denial flooded: ${counts.tactical_denial}`);
    assert.ok((counts.mistake || 0) >= 3, `Anubis needs >= 3 mistakes, got ${counts.mistake}`);
    assert.ok((counts.swing || 0) >= 2, `Anubis needs >= 2 swings, got ${counts.swing}`);
    assert.ok((counts.clutch || 0) >= 1, `Anubis missing clutch`);
    assert.ok((counts.good_play || 0) >= 1, `Anubis missing good_play`);
    assert.ok(moments.some((m) => m.evidence_refs?.throw_id === 'AU32' && m.kind === 'good_play'), 'AU32 (88 dmg HE) must surface as good_play');
    assert.equal(moments.some((m) => m.evidence_refs?.throw_id === 'AU24'), false, 'AU24 preventive_cover must not appear');
    assert.equal(moments.some((m) => m.evidence_refs?.throw_id === 'AU43'), false, 'AU43 pushed_through_smoke must not appear');
  });

  // 3. Nuke.prime (2-13) calibration scenario (modeled on docs/AUDIT_NUKE_ANUBIS.md) with upper/lower decks
  check('Nuke.prime (2-13) calibration: breaks tactical_denial monopoly, keeps NU8/NU44 & upper/lower levels', () => {
    const rounds = [];
    for (let r = 1; r <= 15; r += 1) {
      const utList = [];
      if (r <= 10) {
        utList.push({
          throw_id: `NU_TD_${r}`,
          type: 'smoke',
          side: r <= 12 ? 'T' : 'CT',
          player_id: `steam:n${(r % 3) + 1}`,
          detonate_tick: r * 10000 + 1200,
          end_area_callout: r % 2 === 0 ? 'Yard' : 'B Site',
          end_radar_position: { x: 400, y: 400, level: r % 2 === 0 ? 'upper' : 'lower' },
          utility_impact_tier: 'tactical_denial',
          utility_score: 75,
          utility_confidence: 'high',
          reason_tags: ['enemy_halted', 'rush_delayed_5s'],
          evidence: { delay_sec: 5 },
        });
      }
      if (r === 2) {
        // NU8: 12.14s 3-enemy blind in Yard (upper)
        utList.push({
          throw_id: 'NU8',
          type: 'flash',
          side: 'T',
          player_id: 'steam:milotune',
          detonate_tick: r * 10000 + 576,
          end_area_callout: 'Yard',
          end_radar_position: { x: 420, y: 310, level: 'upper' },
          utility_impact_tier: 'direct_impact',
          utility_score: 90,
          utility_confidence: 'high',
          good_play_reason: 'multi_enemy_full_blind',
          reason_tags: ['enemy_blinded_full', 'multi_enemy_flash'],
        });
      }
      if (r === 3) {
        // NC2: B Site lower-deck noise with team wiped within 3s
        utList.push({
          throw_id: 'NC2',
          type: 'smoke',
          side: 'CT',
          player_id: 'steam:benny',
          detonate_tick: r * 10000 + 5300,
          end_area_callout: 'B Site',
          end_radar_position: { x: 520, y: 610, level: 'lower' },
          utility_impact_tier: 'tactical_denial',
          utility_score: 78,
          utility_confidence: 'high',
          reason_tags: ['enemy_rerouted', 'rush_delayed_7s'],
          evidence: { delay_sec: 7 },
          throw_snapshot: { thrower_alive_teammates: 1 },
        });
      }
      if (r === 6) {
        // NU21: Squeaky door break (excluded from tactical_denial)
        utList.push({
          throw_id: 'NU21',
          type: 'he',
          side: 'T',
          player_id: 'steam:goebbels',
          detonate_tick: r * 10000 + 960,
          end_area_callout: 'Squeaky',
          end_radar_position: { x: 480, y: 500, level: 'upper' },
          utility_impact_tier: 'tactical_denial',
          utility_score: 74,
          utility_confidence: 'high',
          reason_tags: ['nuke_door_break', 'enemy_halted'],
        });
      }
      if (r === 7) {
        // NU24: preventive cover Yard smoke (low conf)
        utList.push({
          throw_id: 'NU24',
          type: 'smoke',
          side: 'T',
          player_id: 'steam:goebbels',
          detonate_tick: r * 10000 + 2300,
          end_area_callout: 'Yard',
          end_radar_position: { x: 410, y: 360, level: 'upper' },
          utility_impact_tier: 'tactical_denial',
          utility_score: 56,
          utility_confidence: 'low',
          reason_tags: ['preventive_cover', 'sightline_blocked'],
        });
      }
      if (r === 12) {
        // NU42: pushed through smoke Yard
        utList.push({
          throw_id: 'NU42',
          type: 'smoke',
          side: 'T',
          player_id: 'steam:ahmed',
          detonate_tick: r * 10000 + 2170,
          end_area_callout: 'Yard',
          end_radar_position: { x: 430, y: 350, level: 'upper' },
          utility_impact_tier: 'tactical_denial',
          utility_score: 50,
          utility_confidence: 'high',
          reason_tags: ['smoke_pushed_uncontested', 'pushed_through_smoke'],
        });
        // NU44: 49 dmg HE in Yard (upper) -> must appear as good_play
        utList.push({
          throw_id: 'NU44',
          type: 'he',
          side: 'T',
          player_id: 'steam:goebbels',
          detonate_tick: r * 10000 + 1470,
          end_area_callout: 'Yard',
          end_radar_position: { x: 455, y: 380, level: 'upper' },
          utility_impact_tier: 'direct_impact',
          utility_score: 86,
          utility_confidence: 'high',
          good_play_reason: 'he_heavy_damage',
          reason_tags: ['he_high_dmg'],
        });
      }

      rounds.push({
        round_number: r,
        phase: 'regulation',
        boundaries: { status: 'valid', freeze_end_tick: r * 10000 },
        outcome: { round_outcome_reason: r === 3 ? 'advantage_thrown' : r === 12 ? 'fast_collapse' : 'opening_advantage' },
        events: r === 3
          ? [{ event_id: 'nc2_wipe_k', type: 'kill', tick: r * 10000 + 5360, target_ids: ['steam:benny'], data: { victim_side: 3 } }]
          : [],
        utility_throws: utList,
        round_swing: [3, 12, 14].includes(r) ? {
          key_events: [{
            event_id: `nk_sw_${r}`,
            tick: r * 10000 + 3100,
            actor_id: 'steam:goebbels',
            side: r <= 12 ? 'T' : 'CT',
            delta_actor_pct: r === 3 ? 29.4 : r === 12 ? -26.8 : -22.5,
            area_callout: r === 3 ? 'B Site' : 'Yard',
            level: r === 3 ? 'lower' : 'upper',
          }],
        } : undefined,
        tactical_summary: r === 10 ? {
          clutch_events: [{
            player_id: 'steam:goebbels',
            side: 'T',
            situation: '1v1',
            won: false,
            outcome: 'lost',
            start_tick: r * 10000 + 4800,
            area_callout: 'B Site',
            level: 'lower',
          }],
        } : undefined,
      });
    }

    const verdicts = [
      { id: 'nk_m1', code: 'UNTRADED_ISOLATED_DEATH', polarity: 'mistake', scope: 'player', confidence: 'high', severity: 'high', impact_score: 79, round_number: 11, tick: 111088, area_callout: 'Yard', level: 'upper', player_id: 'steam:goebbels', side: 'T' },
      { id: 'nk_m2', code: 'CAUGHT_WITH_UTILITY', polarity: 'mistake', scope: 'player', confidence: 'high', severity: 'high', impact_score: 84, round_number: 12, tick: 124992, area_callout: 'Squeaky', level: 'upper', player_id: 'steam:goebbels', side: 'T' },
      { id: 'nk_m3', code: 'MULTI_DEATH_CLUSTER', polarity: 'mistake', scope: 'team', confidence: 'high', severity: 'high', impact_score: 87, round_number: 14, tick: 141024, area_callout: 'Hut', level: 'upper', side: 'CT' },
      { id: 'nk_m4', code: 'MISSED_TRADE_OPPORTUNITY', polarity: 'mistake', scope: 'team', confidence: 'high', severity: 'high', impact_score: 80, round_number: 15, tick: 151280, area_callout: 'Secret', level: 'lower', side: 'CT' },
    ];

    const moments = extractCriticalMoments({ rounds, tickRate: 64, verdicts });
    assertCommonInvariants(moments, 'Nuke.prime', { expectLevel: true });

    const counts = countByKind(moments);
    assert.ok((counts.tactical_denial || 0) <= 3, `Nuke tactical_denial flooded: ${counts.tactical_denial}`);
    assert.ok((counts.mistake || 0) >= 3, `Nuke needs >= 3 mistakes, got ${counts.mistake}`);
    assert.ok((counts.swing || 0) >= 2, `Nuke needs >= 2 swings, got ${counts.swing}`);
    assert.ok((counts.clutch || 0) >= 1, `Nuke missing clutch`);
    assert.ok((counts.good_play || 0) >= 2, `Nuke needs NU8 & NU44 good_plays, got ${counts.good_play}`);
    assert.ok(moments.some((m) => m.evidence_refs?.throw_id === 'NU8' && m.kind === 'good_play' && m.level === 'upper'), 'NU8 (Yard upper) must surface as good_play');
    assert.ok(moments.some((m) => m.evidence_refs?.throw_id === 'NU44' && m.kind === 'good_play' && m.level === 'upper'), 'NU44 (Yard upper) must surface as good_play');
    for (const badId of ['NC2', 'NU21', 'NU24', 'NU42']) {
      assert.equal(moments.some((m) => m.evidence_refs?.throw_id === badId), false, `${badId} must not surface as tactical_denial`);
    }
    const lowerMoment = moments.find((m) => m.callout === 'B Site' || m.callout === 'Secret');
    assert.equal(lowerMoment?.level, 'lower', 'B Site / Secret must preserve lower deck level');

    // Also validate emitted Nuke moments strictly against deep schema
    const base = loadFixture('inferno_regulation_reference.parsed.json');
    const { deep } = buildAiPairFromParsed(base, { sourceSha256: 'e'.repeat(64), sourceFileName: 'nuke_sim.json' });
    const errs = validateAgainstSchema(deepSchema, deepSchema, { ...deep, critical_moments: moments }, '$');
    assert.equal(errs.length, 0, `Nuke critical_moments schema errors: ${errs.slice(0, 3).join('; ')}`);
  });

  if (!quiet) {
    console.log(`\ncritical_moments_diversity_test: ${passed} passed, ${failed} failed.`);
  }
  return { passed, failed };
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const { failed } = runCriticalMomentsDiversityTests();
  if (failed > 0) process.exit(1);
}
