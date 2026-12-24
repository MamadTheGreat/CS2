#!/usr/bin/env node
/**
 * MatchMind CS2 — v5.0 Phase 1 TTD Calibration Audit Harness
 *
 * Evaluates `computePlayerDuelAndSpottedMetrics` from `node_pipeline.mjs`
 * against the documented golden duel fixture (`/fixtures/ttd_golden_duels.json`).
 *
 * Action 1.1.1: Records baseline MAE, median TTD inflation, and occlusion
 * false-positive exposure rate prior to Phase 1 calibration fixes.
 * Action 1.1.2+: Re-run with `--max-mae` / `--max-fp-rate` to verify >=50% MAE reduction.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computePlayerDuelAndSpottedMetrics } from '../node_pipeline.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FIXTURE_PATH = path.join(__dirname, 'fixtures', 'ttd_golden_duels.json');

const REQUIRED_CATEGORIES = [
  'open_duel',
  'angle_hold_track',
  'spotted_by_official',
  'through_smoke',
  'wallbang_penetrated',
  'flashed_blind',
  'multi_floor_vertical',
];

function median(values) {
  if (!values.length) return null;
  const s = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function round1(v) {
  return v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10;
}

/**
 * Repeats a single golden duel across 5 isolated rounds so MIN_TTD_DUELS (=5)
 * inside `computePlayerDuelAndSpottedMetrics` yields the exact single-duel TTD.
 */
function evaluateSingleDuel(duel, tickrate = 64) {
  const COPIES = 5;
  const rounds = [];
  const damages = [];
  const shots = [];
  const smokes = [];
  const blinds = [];
  const playerTicks = [];
  const playerSideByRound = new Map();

  const attSid = duel.attacker_steamid;
  for (let i = 1; i <= COPIES; i += 1) {
    const rn = i;
    const vicSid = `${duel.enemy_steamid}${i}`;
    playerSideByRound.set(`${rn}:${attSid}`, 'T');
    playerSideByRound.set(`${rn}:${vicSid}`, 'CT');

    const rBase = duel.rounds[0] || { start_tick: 1000, freeze_end_tick: 2280, end_tick: 7500 };
    rounds.push({ ...rBase, round_num: rn });

    for (const d of duel.damages) {
      damages.push({
        ...d,
        round_num: rn,
        victim_steamid: vicSid,
      });
    }
    for (const sh of duel.shots) {
      shots.push({ ...sh, round_num: rn });
    }
    for (const sm of (duel.smokes || [])) {
      smokes.push({ ...sm, round_num: rn });
    }
    for (const bl of (duel.blinds || [])) {
      blinds.push({
        ...bl,
        round_num: rn,
        steamid: bl.steamid === duel.enemy_steamid ? vicSid : attSid,
      });
    }
    for (const row of duel.player_ticks) {
      playerTicks.push({
        ...row,
        round_num: rn,
        steamid: row.steamid === duel.enemy_steamid ? vicSid : attSid,
        ...(Array.isArray(row.spotted_by) ? { spotted_by: row.spotted_by.slice() } : {}),
      });
    }
  }

  return computePlayerDuelAndSpottedMetrics({
    steamid: attSid,
    shots,
    damages,
    kills: [],
    rounds,
    playerTicks,
    smokes,
    blinds,
    tickRate: tickrate,
    damagesAvailable: true,
    playerSideByRound,
  });
}

export function runCalibrationAudit({
  maxMaeMs = null,
  maxFalsePositiveRate = null,
  quiet = false,
} = {}) {
  const fixture = JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8'));
  const tickrate = fixture._meta?.tickrate || 64;
  const duels = fixture.duels || [];

  assert.ok(duels.length >= 30, `Golden fixture must contain >= 30 duels, found ${duels.length}`);
  const seenCats = new Set(duels.map((d) => d.category));
  for (const cat of REQUIRED_CATEGORIES) {
    assert.ok(seenCats.has(cat), `Golden fixture missing required category: ${cat}`);
  }

  const perDuel = [];
  const scorableErrors = [];
  const expectedScorableVals = [];
  const predictedScorableVals = [];
  let scorableCount = 0;
  let scorablePredictedCount = 0;
  let excludedCount = 0;
  let falsePositives = 0;
  const byCategory = {};

  for (const duel of duels) {
    const res = evaluateSingleDuel(duel, tickrate);
    const predMs = res.time_to_damage_ms;
    const expMs = duel.expected_ttd_ms;
    const isExcluded = expMs == null;

    if (!byCategory[duel.category]) {
      byCategory[duel.category] = {
        total: 0,
        scorable: 0,
        excluded: 0,
        expectedVals: [],
        predictedVals: [],
        absErrors: [],
        falsePositives: 0,
      };
    }
    const bucket = byCategory[duel.category];
    bucket.total += 1;

    let absErr = null;
    if (isExcluded) {
      excludedCount += 1;
      bucket.excluded += 1;
      if (predMs != null) {
        falsePositives += 1;
        bucket.falsePositives += 1;
        bucket.predictedVals.push(predMs);
      }
    } else {
      scorableCount += 1;
      bucket.scorable += 1;
      expectedScorableVals.push(expMs);
      bucket.expectedVals.push(expMs);
      if (predMs != null) {
        scorablePredictedCount += 1;
        absErr = Math.abs(predMs - expMs);
        scorableErrors.push(absErr);
        predictedScorableVals.push(predMs);
        bucket.predictedVals.push(predMs);
        bucket.absErrors.push(absErr);
      }
    }

    perDuel.push({
      id: duel.id,
      map: duel.map,
      category: duel.category,
      expected_ttd_ms: expMs,
      predicted_ttd_ms: predMs,
      abs_error_ms: absErr,
      expected_filter: duel.expected_filter,
      false_positive: isExcluded && predMs != null,
    });
  }

  const maeMs = scorableErrors.length
    ? round1(scorableErrors.reduce((a, b) => a + b, 0) / scorableErrors.length)
    : null;
  const falsePositiveRatePct = excludedCount > 0
    ? round1((falsePositives / excludedCount) * 100)
    : 0;
  const coveragePct = scorableCount > 0
    ? round1((scorablePredictedCount / scorableCount) * 100)
    : 0;

  const categorySummary = {};
  for (const [cat, b] of Object.entries(byCategory)) {
    categorySummary[cat] = {
      total: b.total,
      scorable: b.scorable,
      excluded: b.excluded,
      expected_median_ms: round1(median(b.expectedVals)),
      predicted_median_ms: round1(median(b.predictedVals)),
      mae_ms: b.absErrors.length ? round1(b.absErrors.reduce((a, c) => a + c, 0) / b.absErrors.length) : null,
      false_positives: b.falsePositives,
    };
  }

  const report = {
    fixture_schema: fixture._meta?.schema,
    total_duels: duels.length,
    scorable_duels: scorableCount,
    scorable_predicted: scorablePredictedCount,
    scorable_coverage_pct: coveragePct,
    excluded_duels: excludedCount,
    false_positives: falsePositives,
    false_positive_rate_pct: falsePositiveRatePct,
    mae_ms: maeMs,
    expected_median_ms: round1(median(expectedScorableVals)),
    predicted_median_ms: round1(median(predictedScorableVals)),
    by_category: categorySummary,
    raw_demo_baseline: fixture._meta?.raw_demo_baseline || null,
    duels: perDuel,
  };

  if (!quiet) {
    console.log('\nv5.0 Phase 1 TTD Calibration Audit');
    console.log('======================================================================');
    console.log(`  Fixture duels       : ${report.total_duels} (scorable=${report.scorable_duels}, excluded=${report.excluded_duels})`);
    console.log(`  Scorable coverage   : ${report.scorable_predicted}/${report.scorable_duels} (${report.scorable_coverage_pct}%)`);
    console.log(`  Median TTD          : expected=${report.expected_median_ms} ms | actual=${report.predicted_median_ms} ms`);
    console.log(`  MAE (scorable)      : ${report.mae_ms} ms`);
    console.log(`  Occlusion FP rate   : ${report.false_positives}/${report.excluded_duels} (${report.false_positive_rate_pct}%)`);
    console.log('----------------------------------------------------------------------');
    for (const [cat, s] of Object.entries(categorySummary)) {
      console.log(
        `  ${cat.padEnd(22)} total=${String(s.total).padStart(2)} | expMed=${String(s.expected_median_ms ?? 'null').padStart(5)} | actMed=${String(s.predicted_median_ms ?? 'null').padStart(6)} | MAE=${String(s.mae_ms ?? 'n/a').padStart(6)} | FP=${s.false_positives}`
      );
    }
    console.log('======================================================================');
  }

  if (maxMaeMs != null && (maeMs == null || maeMs > maxMaeMs)) {
    throw new Error(`Calibration audit failed: MAE ${maeMs}ms exceeds limit ${maxMaeMs}ms`);
  }
  if (maxFalsePositiveRate != null && falsePositiveRatePct > maxFalsePositiveRate) {
    throw new Error(`Calibration audit failed: FP rate ${falsePositiveRatePct}% exceeds limit ${maxFalsePositiveRate}%`);
  }

  return report;
}

if (import.meta.url === `file://${process.argv[1]}` || path.basename(process.argv[1] || '') === 'calibration_audit_test.mjs') {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');
  const maxMaeArg = args.find((a) => a.startsWith('--max-mae='));
  const maxFpArg = args.find((a) => a.startsWith('--max-fp-rate='));
  const report = runCalibrationAudit({
    maxMaeMs: maxMaeArg ? Number(maxMaeArg.split('=')[1]) : null,
    maxFalsePositiveRate: maxFpArg ? Number(maxFpArg.split('=')[1]) : null,
    quiet: asJson,
  });
  if (asJson) {
    const { duels: _omitted, ...summary } = report;
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(maxMaeArg || maxFpArg ? 'RESULT: PASSED' : 'RESULT: BASELINE_RECORDED');
  }
}
