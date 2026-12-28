#!/usr/bin/env node
/**
 * MatchMind CS2 — v6.0 Win-Probability & Round Swing Calibration Test Suite
 * (Action 2.4.2)
 *
 * Verifies `/demo-extractor/win_prob_table.mjs` across all boundary conditions,
 * CS2 domain physics, backward compatibility, 9-map side bias, and telescoping
 * `sum(ΔP)` conservation laws:
 *   1. Zero-dependency invariant & v6.0 exports contract
 *   2. Exhaustive [0..100] bounds, CT+T===100.0 invariant, & base matrix monotonicity
 *   3. Exact v5 backward compatibility when v6 optional parameters are null/undefined
 *   4. Time pressure & C4 deadline (1v1 4s vs 30s, <5s with kit / <10s without kit)
 *   5. Calibrated +/-22% economy differential (5v5/4v4 Full Buy vs Eco vs 5v1 attenuation)
 *   6. Alive HP differential & Defuse Kit (100 HP + Kit vs 15 HP no Kit, partial-null HP safety)
 *   7. 9-map CT/T side bias + unknown-map fallback 0
 *   8. Telescoping sum(ΔP) conservation, zero-sum kill+assist split, & node_pipeline parity
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  WIN_PROB_ENGINE_VERSION,
  MAX_ECON_ADJUSTMENT_PCT,
  MAX_HP_ADJUSTMENT_PCT,
  MAX_MAP_BIAS_PCT,
  MAP_CT_BIAS_PCT,
  CT_WIN_PROB_PRE_PLANT,
  CT_WIN_PROB_POST_PLANT,
  normalizeMapSlug,
  computeMapBiasAdjustmentPct,
  computeEconomyAdjustmentPct,
  computeHpAdjustmentPct,
  computeWinProbability,
  computeEventDeltaP,
  attributeEventSwing,
} from '../win_prob_table.mjs';
import { buildAiPairFromParsed } from '../node_pipeline.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

function round2(v) {
  const n = Math.round(Number(v) * 100) / 100;
  return Object.is(n, -0) ? 0 : n;
}

export function runWinProbCalibrationTests({ quiet = false } = {}) {
  const checks = [];
  const record = (name, fn) => {
    fn();
    checks.push({ name, status: 'PASS' });
  };

  // -------------------------------------------------------------------------
  // 1. Zero-Dependency & Public Exports Contract
  // -------------------------------------------------------------------------
  record('Zero-dependency module invariant & v6.0.0 metadata contract', () => {
    const src = fs.readFileSync(path.join(ROOT_DIR, 'demo-extractor/win_prob_table.mjs'), 'utf8');
    assert.equal(/^\s*import\s+/m.test(src), false, 'win_prob_table.mjs must not import external modules');
    assert.equal(/\brequire\s*\(/m.test(src), false, 'win_prob_table.mjs must not call require()');
    assert.equal(WIN_PROB_ENGINE_VERSION, '6.0.0');
    assert.equal(MAX_ECON_ADJUSTMENT_PCT, 22.0);
    assert.equal(MAX_HP_ADJUSTMENT_PCT, 14.0);
    assert.equal(MAX_MAP_BIAS_PCT, 4.0);
  });

  // -------------------------------------------------------------------------
  // 2. Exhaustive Matrix Bounds (0 <= P <= 100, CT + T === 100) & Monotonicity
  // -------------------------------------------------------------------------
  record('Exhaustive [0..100] bounds, CT+T===100.0 & base matrix monotonicity', () => {
    for (const table of [CT_WIN_PROB_PRE_PLANT, CT_WIN_PROB_POST_PLANT]) {
      for (let ct = 1; ct <= 5; ct += 1) {
        for (let t = 1; t <= 5; t += 1) {
          if (ct < 5) assert.ok(table[ct + 1][t] > table[ct][t], `CT monotonicity failed at (${ct},${t})`);
          if (t < 5) assert.ok(table[ct][t + 1] < table[ct][t], `T monotonicity failed at (${ct},${t})`);
        }
      }
    }

    let casesEvaluated = 0;
    for (let ct = 0; ct <= 5; ct += 1) {
      for (let t = 0; t <= 5; t += 1) {
        for (const bombPlanted of [false, true]) {
          for (const eqTierDiff of [null, -1.5, 0, 1.5]) {
            for (const clock of [null, 0, 2, 4, 7.5, 16, 30, 115]) {
              for (const ctHasKit of [null, false, true]) {
                for (const mapSlug of [null, 'de_nuke', 'de_anubis', 'de_cache']) {
                  const res = computeWinProbability({
                    aliveCT: ct,
                    aliveT: t,
                    bombPlanted,
                    eqTierDiff,
                    roundTimeRemainingSec: bombPlanted ? null : clock,
                    c4TimeRemainingSec: bombPlanted ? clock : null,
                    ctHpTotal: ct === 0 ? 0 : ct * 75,
                    tHpTotal: t === 0 ? 0 : t * 40,
                    ctHasKit,
                    mapSlug,
                  });
                  assert.ok(
                    Number.isFinite(res.ct_win_prob_pct) && res.ct_win_prob_pct >= 0 && res.ct_win_prob_pct <= 100,
                    `ct_win_prob_pct out of bounds [0..100]: ${res.ct_win_prob_pct}`
                  );
                  assert.ok(
                    Number.isFinite(res.t_win_prob_pct) && res.t_win_prob_pct >= 0 && res.t_win_prob_pct <= 100,
                    `t_win_prob_pct out of bounds [0..100]: ${res.t_win_prob_pct}`
                  );
                  assert.ok(
                    Math.abs((res.ct_win_prob_pct + res.t_win_prob_pct) - 100.0) <= 1e-6,
                    `CT + T must equal 100.0, got ${res.ct_win_prob_pct} + ${res.t_win_prob_pct}`
                  );
                  assert.ok(res.factors && typeof res.factors === 'object', 'factors breakdown must exist');
                  casesEvaluated += 1;
                }
              }
            }
          }
        }
      }
    }
    assert.ok(casesEvaluated >= 10000, `Expected dense sweep >= 10000 states, got ${casesEvaluated}`);
  });

  // -------------------------------------------------------------------------
  // 3. Backward Compatibility when v6 Optional Inputs Are Null/Undefined
  // -------------------------------------------------------------------------
  record('Full v5 backward compatibility when v6 optional inputs are null/undefined', () => {
    for (let ct = 0; ct <= 5; ct += 1) {
      for (let t = 0; t <= 5; t += 1) {
        for (const bombPlanted of [false, true]) {
          const v5Style = computeWinProbability({ aliveCT: ct, aliveT: t, bombPlanted });
          const explicitNulls = computeWinProbability({
            aliveCT: ct,
            aliveT: t,
            bombPlanted,
            roundTimeRemainingSec: null,
            c4TimeRemainingSec: null,
            ctHpTotal: null,
            tHpTotal: null,
            ctHasKit: null,
            mapSlug: null,
          });
          assert.equal(explicitNulls.ct_win_prob_pct, v5Style.ct_win_prob_pct);
          assert.equal(explicitNulls.t_win_prob_pct, v5Style.t_win_prob_pct);
          assert.equal(explicitNulls.time_adjustment_pct, 0);
          assert.equal(explicitNulls.hp_adjustment_pct, 0);
          assert.equal(explicitNulls.kit_adjustment_pct, 0);
          assert.equal(explicitNulls.map_bias_pct, 0);
          assert.equal(explicitNulls.econ_adjustment_pct, 0);
        }
      }
    }

    // Core v5 anchors preserved cleanly
    assert.equal(computeWinProbability({ aliveCT: 5, aliveT: 5, bombPlanted: false }).ct_win_prob_pct, 53.0);
    assert.equal(computeWinProbability({ aliveCT: 5, aliveT: 5, bombPlanted: true }).t_win_prob_pct, 70.0);
    assert.equal(computeWinProbability({ aliveCT: 1, aliveT: 1, bombPlanted: false }).ct_win_prob_pct, 50.0);
    assert.equal(computeWinProbability({ aliveCT: 1, aliveT: 1, bombPlanted: true }).t_win_prob_pct, 68.0);
    // Winner ignored while round is live
    assert.equal(
      computeWinProbability({ aliveCT: 5, aliveT: 5, bombPlanted: false, winnerSide: 'T' }).ct_win_prob_pct,
      53.0
    );
  });

  // -------------------------------------------------------------------------
  // 4. Boundary Calibration: 1v1 at 4s vs 30s (C4 Post-Plant & Round Pre-Plant)
  // -------------------------------------------------------------------------
  record('1v1 time pressure & C4 deadline (4s vs 30s, <5s with kit & <10s without kit)', () => {
    // Post-plant 1v1 at 4s: impossible in CS2 regardless of kit, HP, or Full Buy
    const p4sNoKit = computeWinProbability({ aliveCT: 1, aliveT: 1, bombPlanted: true, c4TimeRemainingSec: 4.0, ctHasKit: false });
    const p4sKit = computeWinProbability({ aliveCT: 1, aliveT: 1, bombPlanted: true, c4TimeRemainingSec: 4.0, ctHasKit: true, ctHpTotal: 100, tHpTotal: 10, eqTierDiff: 1 });
    const p4sUnknown = computeWinProbability({ aliveCT: 1, aliveT: 1, bombPlanted: true, c4TimeRemainingSec: 4.0, ctHasKit: null });
    assert.ok(p4sNoKit.ct_win_prob_pct <= 1.0, `4s no kit should converge to ~0%, got ${p4sNoKit.ct_win_prob_pct}`);
    assert.ok(p4sKit.ct_win_prob_pct <= 1.0, `4s even with kit/HP/eco must collapse (<5s impossible), got ${p4sKit.ct_win_prob_pct}`);
    assert.ok(p4sUnknown.ct_win_prob_pct <= 1.0, `4s unknown kit must collapse (<5s impossible), got ${p4sUnknown.ct_win_prob_pct}`);

    // Post-plant 1v1 at 30s: normal retake window vs 4s deadline
    const p30sKit = computeWinProbability({ aliveCT: 1, aliveT: 1, bombPlanted: true, c4TimeRemainingSec: 30.0, ctHasKit: true });
    const p30sNoKit = computeWinProbability({ aliveCT: 1, aliveT: 1, bombPlanted: true, c4TimeRemainingSec: 30.0, ctHasKit: false });
    const p30sNull = computeWinProbability({ aliveCT: 1, aliveT: 1, bombPlanted: true, c4TimeRemainingSec: 30.0, ctHasKit: null });
    assert.ok(p30sKit.ct_win_prob_pct - p4sKit.ct_win_prob_pct >= 30.0);
    assert.ok(p30sNoKit.ct_win_prob_pct - p4sNoKit.ct_win_prob_pct >= 25.0);
    assert.equal(p30sNull.ct_win_prob_pct, 32.0);

    // 7.5s window (5s..10s): CT with kit retains real chance; CT without kit cannot defuse
    const p7sNoKit = computeWinProbability({ aliveCT: 1, aliveT: 1, bombPlanted: true, c4TimeRemainingSec: 7.5, ctHasKit: false });
    const p7sNull = computeWinProbability({ aliveCT: 1, aliveT: 1, bombPlanted: true, c4TimeRemainingSec: 7.5, ctHasKit: null });
    const p7sKit = computeWinProbability({ aliveCT: 1, aliveT: 1, bombPlanted: true, c4TimeRemainingSec: 7.5, ctHasKit: true });
    assert.ok(p7sNoKit.ct_win_prob_pct <= 1.0);
    assert.ok(p7sNull.ct_win_prob_pct > p7sNoKit.ct_win_prob_pct && p7sNull.ct_win_prob_pct < p7sKit.ct_win_prob_pct);
    assert.ok(p7sKit.ct_win_prob_pct >= 10.0);

    // 1v0 post-plant (last T dead): deadline still governs outcome
    const p1v0_4sKit = computeWinProbability({ aliveCT: 1, aliveT: 0, bombPlanted: true, c4TimeRemainingSec: 4.0, ctHasKit: true });
    const p1v0_7sNoKit = computeWinProbability({ aliveCT: 1, aliveT: 0, bombPlanted: true, c4TimeRemainingSec: 7.5, ctHasKit: false });
    const p1v0_7sKit = computeWinProbability({ aliveCT: 1, aliveT: 0, bombPlanted: true, c4TimeRemainingSec: 7.5, ctHasKit: true });
    assert.ok(p1v0_4sKit.ct_win_prob_pct <= 1.0);
    assert.ok(p1v0_7sNoKit.ct_win_prob_pct <= 1.0);
    assert.ok(p1v0_7sKit.ct_win_prob_pct >= 90.0);

    // Monotonic increase across C4 remaining seconds
    const c4Samples = [2, 4, 7.5, 11, 16, 22, 30];
    for (const kitVal of [false, true]) {
      const probs = c4Samples.map((sec) =>
        computeWinProbability({ aliveCT: 1, aliveT: 1, bombPlanted: true, c4TimeRemainingSec: sec, ctHasKit: kitVal }).ct_win_prob_pct
      );
      for (let i = 1; i < probs.length; i += 1) {
        assert.ok(probs[i] >= probs[i - 1], `Post-plant monotonic violation for kit=${kitVal} at index ${i}: ${probs.join(',')}`);
      }
    }

    // Pre-plant 1v1 clock pressure: 2s (<3.2s plant time) > 4s > 30s (CT favored as time shrinks)
    const pre2s = computeWinProbability({ aliveCT: 1, aliveT: 1, bombPlanted: false, roundTimeRemainingSec: 2.0 });
    const pre4s = computeWinProbability({ aliveCT: 1, aliveT: 1, bombPlanted: false, roundTimeRemainingSec: 4.0 });
    const pre30s = computeWinProbability({ aliveCT: 1, aliveT: 1, bombPlanted: false, roundTimeRemainingSec: 30.0 });
    const pre60s = computeWinProbability({ aliveCT: 1, aliveT: 1, bombPlanted: false, roundTimeRemainingSec: 60.0 });
    assert.ok(pre2s.ct_win_prob_pct > pre4s.ct_win_prob_pct);
    assert.ok(pre4s.ct_win_prob_pct - pre30s.ct_win_prob_pct >= 15.0);
    assert.ok(pre30s.ct_win_prob_pct > pre60s.ct_win_prob_pct);
    assert.equal(pre60s.time_adjustment_pct, 0);
  });

  // -------------------------------------------------------------------------
  // 5. Calibrated +/-22% Economy in 5v5/4v4 vs Lopsided Attenuation
  // -------------------------------------------------------------------------
  record('5v5 & 4v4 Full Buy vs Eco reaches +/-22%, attenuated cleanly in lopsided & post-plant states', () => {
    const ctFullVsTEco = computeWinProbability({
      aliveCT: 5,
      aliveT: 5,
      bombPlanted: false,
      ctEquipValue: 26500,
      tEquipValue: 2500,
    });
    const tFullVsCtEco = computeWinProbability({
      aliveCT: 5,
      aliveT: 5,
      bombPlanted: false,
      ctEquipValue: 2500,
      tEquipValue: 26500,
    });
    assert.equal(ctFullVsTEco.econ_adjustment_pct, 22.0);
    assert.equal(ctFullVsTEco.ct_win_prob_pct, 75.0);
    assert.equal(tFullVsCtEco.econ_adjustment_pct, -22.0);
    assert.equal(tFullVsCtEco.ct_win_prob_pct, 31.0);

    // 4v4 symmetric Full Buy vs Eco reaches full +22%
    const eq4v4 = computeEconomyAdjustmentPct({ ctEquipValue: 23000, tEquipValue: 2000, aliveCT: 4, aliveT: 4, bombPlanted: false });
    assert.equal(eq4v4, 22.0);

    // Lopsided 5v1 & 1v5 attenuate heavily (< 35% of max cap)
    const eq5v1 = computeEconomyAdjustmentPct({ ctEquipValue: 26500, tEquipValue: 2500, aliveCT: 5, aliveT: 1, bombPlanted: false });
    const eq1v5 = computeEconomyAdjustmentPct({ ctEquipValue: 26500, tEquipValue: 2500, aliveCT: 1, aliveT: 5, bombPlanted: false });
    assert.ok(eq5v1 > 0 && eq5v1 < 5.0, `Expected attenuated 5v1 eco adj < 5%, got ${eq5v1}`);
    assert.equal(eq1v5, eq5v1);

    // Post-plant reduces economy weight relative to pre-plant
    const eq5v5Post = computeEconomyAdjustmentPct({ ctEquipValue: 26500, tEquipValue: 2500, aliveCT: 5, aliveT: 5, bombPlanted: true });
    assert.ok(eq5v5Post > 10.0 && eq5v5Post < 22.0);
  });

  // -------------------------------------------------------------------------
  // 6. Alive HP Differential & Defuse Kit (100 HP + Kit vs 15 HP no Kit)
  // -------------------------------------------------------------------------
  record('100 HP + Kit vs 15 HP no Kit ordering and null-safe partial HP handling', () => {
    const highHpWithKit = computeWinProbability({
      aliveCT: 1,
      aliveT: 1,
      bombPlanted: true,
      c4TimeRemainingSec: 18.0,
      ctHpTotal: 100,
      tHpTotal: 50,
      ctHasKit: true,
    });
    const highHpNoKit = computeWinProbability({
      aliveCT: 1,
      aliveT: 1,
      bombPlanted: true,
      c4TimeRemainingSec: 18.0,
      ctHpTotal: 100,
      tHpTotal: 50,
      ctHasKit: false,
    });
    const lowHpNoKit = computeWinProbability({
      aliveCT: 1,
      aliveT: 1,
      bombPlanted: true,
      c4TimeRemainingSec: 18.0,
      ctHpTotal: 15,
      tHpTotal: 50,
      ctHasKit: false,
    });

    assert.ok(highHpWithKit.ct_win_prob_pct > highHpNoKit.ct_win_prob_pct);
    assert.ok(highHpNoKit.ct_win_prob_pct > lowHpNoKit.ct_win_prob_pct);
    assert.ok(highHpWithKit.ct_win_prob_pct - lowHpNoKit.ct_win_prob_pct >= 20.0);
    assert.ok(highHpWithKit.hp_adjustment_pct > 0 && highHpWithKit.kit_adjustment_pct > 0);
    assert.ok(lowHpNoKit.hp_adjustment_pct < 0 && lowHpNoKit.kit_adjustment_pct < 0);

    // Pre-plant: HP counts, kit does not artificially bias pre-plant duels
    const preHpWin = computeWinProbability({
      aliveCT: 1,
      aliveT: 1,
      bombPlanted: false,
      ctHpTotal: 100,
      tHpTotal: 15,
      ctHasKit: true,
    });
    assert.ok(preHpWin.hp_adjustment_pct >= 10.0 && preHpWin.kit_adjustment_pct === 0);

    // Missing one side's HP must evaluate cleanly to 0 (not treat missing side as 0 HP)
    assert.equal(computeHpAdjustmentPct({ ctHpTotal: 100, tHpTotal: null, aliveCT: 1, aliveT: 1 }), 0);
    assert.equal(computeHpAdjustmentPct({ ctHpTotal: null, tHpTotal: 100, aliveCT: 1, aliveT: 1 }), 0);
  });

  // -------------------------------------------------------------------------
  // 7. 9 Main Maps Side Bias & Unknown Fallback
  // -------------------------------------------------------------------------
  record('All 9 CS2 map biases normalized properly with fallback 0 for unknown maps', () => {
    const expectedSlugs = ['mirage', 'inferno', 'dust2', 'ancient', 'anubis', 'nuke', 'vertigo', 'train', 'overpass'];
    assert.deepEqual(Object.keys(MAP_CT_BIAS_PCT).sort(), [...expectedSlugs].sort());

    assert.equal(normalizeMapSlug('de_dust2'), 'dust2');
    assert.equal(normalizeMapSlug('Dust II'), 'dust2');
    assert.equal(normalizeMapSlug('workshop/123456/de_nuke'), 'nuke');
    assert.equal(normalizeMapSlug('de_anubis'), 'anubis');
    assert.equal(normalizeMapSlug('de_cbble'), null);
    assert.equal(normalizeMapSlug(''), null);
    assert.equal(normalizeMapSlug(null), null);

    const nuke5v5 = computeWinProbability({ aliveCT: 5, aliveT: 5, bombPlanted: false, mapSlug: 'de_nuke' });
    const vertigo5v5 = computeWinProbability({ aliveCT: 5, aliveT: 5, bombPlanted: false, mapSlug: 'de_vertigo' });
    const anubis5v5 = computeWinProbability({ aliveCT: 5, aliveT: 5, bombPlanted: false, mapSlug: 'de_anubis' });
    const unknown5v5 = computeWinProbability({ aliveCT: 5, aliveT: 5, bombPlanted: false, mapSlug: 'de_cache' });

    assert.ok(nuke5v5.map_bias_pct > vertigo5v5.map_bias_pct);
    assert.ok(vertigo5v5.map_bias_pct > anubis5v5.map_bias_pct);
    assert.equal(vertigo5v5.map_bias_pct, 0);
    assert.equal(unknown5v5.map_bias_pct, 0);
    assert.equal(unknown5v5.ct_win_prob_pct, 53.0);

    // Bias attenuates after bomb plant & in 1v1
    const nukePost1v1 = computeMapBiasAdjustmentPct({ mapSlug: 'nuke', aliveCT: 1, aliveT: 1, bombPlanted: true });
    assert.ok(nukePost1v1 > 0 && nukePost1v1 < nuke5v5.map_bias_pct);
  });

  // -------------------------------------------------------------------------
  // 8. Round Swing Sum(ΔP) Telescoping Stability & Pipeline Reconciliation
  // -------------------------------------------------------------------------
  record('Round Swing sum(ΔP) telescoping stability, zero-sum kills & pipeline parity', () => {
    const baseCtx = { mapSlug: 'de_nuke', ctEquipValue: 22000, tEquipValue: 21500 };
    const sequence = [
      { ...baseCtx, aliveCT: 5, aliveT: 5, bombPlanted: false, roundTimeRemainingSec: 95, ctHpTotal: 500, tHpTotal: 500 },
      { ...baseCtx, aliveCT: 4, aliveT: 5, bombPlanted: false, roundTimeRemainingSec: 72, ctHpTotal: 400, tHpTotal: 455 },
      { ...baseCtx, aliveCT: 4, aliveT: 4, bombPlanted: false, roundTimeRemainingSec: 69, ctHpTotal: 340, tHpTotal: 355 },
      { ...baseCtx, aliveCT: 3, aliveT: 3, bombPlanted: false, roundTimeRemainingSec: 40, ctHpTotal: 250, tHpTotal: 280 },
      { ...baseCtx, aliveCT: 3, aliveT: 3, bombPlanted: true, c4TimeRemainingSec: 40, ctHpTotal: 250, tHpTotal: 280, ctHasKit: true },
      { ...baseCtx, aliveCT: 2, aliveT: 1, bombPlanted: true, c4TimeRemainingSec: 18, ctHpTotal: 140, tHpTotal: 30, ctHasKit: true },
      { ...baseCtx, aliveCT: 1, aliveT: 0, bombPlanted: true, c4TimeRemainingSec: 11, ctHpTotal: 75, tHpTotal: 0, ctHasKit: true },
      { ...baseCtx, aliveCT: 1, aliveT: 0, bombPlanted: true, bombDefused: true, roundEnded: true, winnerSide: 'CT' },
    ];

    const startProb = computeWinProbability(sequence[0]);
    const endProb = computeWinProbability(sequence[sequence.length - 1]);
    let deltaSumCt = 0;
    for (let i = 1; i < sequence.length; i += 1) {
      const d = computeEventDeltaP({
        beforeState: sequence[i - 1],
        afterState: sequence[i],
        actingSide: i === 4 ? 'T' : 'CT',
      });
      assert.equal(round2(d.delta_ct_pct + d.delta_t_pct), 0);
      deltaSumCt = round2(deltaSumCt + d.delta_ct_pct);
    }
    const netChangeCt = round2(endProb.ct_win_prob_pct - startProb.ct_win_prob_pct);
    assert.ok(Math.abs(deltaSumCt - netChangeCt) <= 0.02, `sum(ΔP) mismatch: ${deltaSumCt} vs net=${netChangeCt}`);

    // Kill + flash-assist split preserves zero-sum across participants (75% killer, 25% flasher, -100% victim)
    const killWithFlash = attributeEventSwing({
      eventId: 'kf1',
      tick: 5200,
      eventType: 'kill',
      actingSide: 'CT',
      actorId: 'steam:ct1',
      flashAssisterId: 'steam:ct2',
      victimId: 'steam:t1',
      victimSide: 'T',
      beforeState: sequence[2],
      afterState: sequence[3],
    });
    const participantSum = round2(
      Object.values(killWithFlash.player_deltas).reduce((acc, v) => acc + v, 0)
    );
    assert.ok(Math.abs(participantSum) <= 0.02, `Participant deltas should sum to 0, got ${participantSum}`);

    // Pipeline buildAiPairFromParsed telemetry reconciliation on de_nuke & de_anubis
    for (const [mapName, expectedPositiveStartBias] of [['de_nuke', true], ['de_anubis', false]]) {
      const fx = {
        schema_version: '1.0.0',
        header: { map_name: mapName, tickrate: 64 },
        tickRate: 64,
        parserVersion: '0.42.3',
        nowIso: '2026-12-28T07:55:00.000Z',
        warnings: [],
        roundTickSideLookup: new Map([
          ['1:101', 'CT'], ['1:102', 'CT'], ['1:103', 'CT'], ['1:104', 'CT'], ['1:105', 'CT'],
          ['1:201', 'T'], ['1:202', 'T'], ['1:203', 'T'], ['1:204', 'T'], ['1:205', 'T'],
        ]),
        datasets: {
          rounds: [
            { round_num: 1, start_tick: 640, freeze_end_tick: 1280, end_tick: 7680, winner: 'CT', reason: 'bomb_defused' },
          ],
          players: [
            { steamid: '101', name: 'CT1', side: 'CT' },
            { steamid: '102', name: 'CT2', side: 'CT' },
            { steamid: '103', name: 'CT3', side: 'CT' },
            { steamid: '104', name: 'CT4', side: 'CT' },
            { steamid: '105', name: 'CT5', side: 'CT' },
            { steamid: '201', name: 'T1', side: 'T' },
            { steamid: '202', name: 'T2', side: 'T' },
            { steamid: '203', name: 'T3', side: 'T' },
            { steamid: '204', name: 'T4', side: 'T' },
            { steamid: '205', name: 'T5', side: 'T' },
          ],
          stats: [
            { steamid: '101', name: 'CT1', rounds_played: 1, kills: 1, deaths: 0, assists: 0, headshots: 1, dmg: 100 },
            { steamid: '201', name: 'T1', rounds_played: 1, kills: 0, deaths: 1, assists: 0, headshots: 0, dmg: 70 },
          ],
          round_economy: [
            { round_num: 1, ct_equip_value: 22000, t_equip_value: 22000 },
          ],
          damages: [
            { round_num: 1, tick: 3200, attacker_steamid: '201', victim_steamid: '102', dmg_health: 70, health: 30 },
            { round_num: 1, tick: 4000, attacker_steamid: '101', victim_steamid: '201', dmg_health: 100, health: 0 },
          ],
          kills: [
            { round_num: 1, tick: 4000, attacker_steamid: '101', attacker_side: 'CT', victim_steamid: '201', victim_side: 'T', weapon: 'm4a1_silencer', headshot: true },
          ],
          bomb: [
            { round_num: 1, tick: 4600, event: 'planted', steamid: '202', side: 'T', bombsite: 'A', position: { x: 0, y: 0, z: 0 } },
            { round_num: 1, tick: 6500, event: 'defused', steamid: '101', side: 'CT', bombsite: 'A', position: { x: 0, y: 0, z: 0 } },
          ],
          blinds: [],
          shots: [],
          grenades: [],
          fires: [],
        },
      };
      const pair = buildAiPairFromParsed(fx, {
        sourceFiles: [{ file_name: `${mapName}.json`, file_size_bytes: 512, sha256: 'a'.repeat(64) }],
        overviewFile: `${mapName}.overview.json`,
        deepFile: `${mapName}.deep.json`,
      });
      const rDeep = pair.deep.rounds[0];
      const rs = rDeep.round_swing;
      const tl = rDeep.win_prob_timeline;
      assert.ok(rs && Array.isArray(tl) && tl.length >= 4);
      if (expectedPositiveStartBias) {
        assert.ok(rs.start_ct_prob_pct > 53.0, `Expected Nuke start prob > 53%, got ${rs.start_ct_prob_pct}`);
      } else {
        assert.ok(rs.start_ct_prob_pct < 53.0, `Expected Anubis start prob < 53%, got ${rs.start_ct_prob_pct}`);
      }
      const tlSumDelta = round2(tl.reduce((acc, pt) => acc + Number(pt.delta_ct_pct || 0), 0));
      assert.ok(
        Math.abs(tlSumDelta - rs.ct_swing_total) <= 0.05,
        `${mapName}: timeline sum(delta_ct_pct)=${tlSumDelta} vs ct_swing_total=${rs.ct_swing_total}`
      );
      assert.equal(round2(rs.end_ct_prob_pct - rs.start_ct_prob_pct), rs.ct_swing_total);
      assert.equal(round2(rs.ct_swing_total + rs.t_swing_total), 0);
    }
  });

  if (!quiet) {
    console.log('=== MatchMind CS2 v6.0 — Win-Probability Calibration Test ===');
    for (const c of checks) {
      console.log(`  [PASS] ${c.name}`);
    }
    console.log('==============================================================');
    console.log(`Summary: ${checks.length} passed, 0 failed.`);
    console.log('RESULT: PASSED');
  }

  return { passed: checks.length, failed: 0, checks };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  try {
    runWinProbCalibrationTests();
  } catch (err) {
    console.error('win_prob_calibration_test.mjs FAILED:', err?.stack || err?.message || err);
    process.exit(1);
  }
}
