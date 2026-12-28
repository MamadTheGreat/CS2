/**
 * MatchMind CS2 — v6.0 Deterministic Win-Probability Matrix & Round Swing Engine
 *
 * Zero-dependency module calibrated for MR12 Counter-Strike 2.
 * Indexes base game states by (aliveCT: 0..5, aliveT: 0..5, bombPlanted: 0|1) and
 * overlays bounded, physically calibrated v6.0 adjustments:
 *   1. Round clock & post-plant C4 deadline + defuse kit (5s with kit / 10s without kit)
 *   2. Effective alive team HP differential (ctHpTotal vs tHpTotal)
 *   3. Calibrated economy / weapon tier differential (up to +/-22% in 5v5/4v4, attenuated in lopsided states)
 *   4. Map CT/T side bias across all 9 active/reserve CS2 maps (fallback 0 for unknown maps)
 *
 * Full v5 backward compatibility: when optional v6 inputs
 * (roundTimeRemainingSec, c4TimeRemainingSec, ctHpTotal, tHpTotal, ctHasKit, mapSlug)
 * are null/undefined, all new adjustments evaluate to 0.
 * Strict [0.0, 100.0] clamping ([0.5, 99.5] when live) and ct_win_prob_pct + t_win_prob_pct === 100.0 always.
 */

export const WIN_PROB_ENGINE_VERSION = '6.0.0';
export const MAX_PLAYERS_PER_SIDE = 5;
export const MAX_ECON_ADJUSTMENT_PCT = 22.0;
export const MAX_TIME_ADJUSTMENT_PCT = 48.0;
export const MAX_HP_ADJUSTMENT_PCT = 14.0;
export const MAX_KIT_ADJUSTMENT_PCT = 12.0;
export const MAX_MAP_BIAS_PCT = 4.0;
export const ASSISTER_SWING_SHARE = 0.25;

export const CS2_C4_FUSE_SEC = 40.0;
export const CS2_DEFUSE_SEC_WITH_KIT = 5.0;
export const CS2_DEFUSE_SEC_NO_KIT = 10.0;
export const CS2_PLANT_SEC = 3.2;
export const CS2_DEFAULT_ROUND_TIME_SEC = 115.0;

/**
 * Subtle CT-perspective side bias (percentage points in 5v5 pre-plant)
 * across the 9 canonical CS2 maps listed in /public/data/lineups/index.json.
 * Positive = CT-favored map, negative = T-favored map, unknown = 0.
 */
export const MAP_CT_BIAS_PCT = Object.freeze({
  nuke: 3.5,
  train: 2.5,
  overpass: 2.0,
  inferno: 1.0,
  mirage: 1.0,
  ancient: 0.5,
  vertigo: 0.0,
  dust2: -1.5,
  anubis: -3.0,
});

/**
 * Calibrated CT Win Probability (%) BEFORE bomb plant (bombPlanted = 0).
 * Rows = aliveCT (0..5), Cols = aliveT (0..5).
 */
export const CT_WIN_PROB_PRE_PLANT = Object.freeze([
  Object.freeze([100.0, 0.0, 0.0, 0.0, 0.0, 0.0]),
  Object.freeze([100.0, 50.0, 22.0, 9.0, 3.5, 1.5]),
  Object.freeze([100.0, 79.0, 51.0, 27.0, 12.5, 5.5]),
  Object.freeze([100.0, 92.0, 74.0, 51.5, 30.0, 15.0]),
  Object.freeze([100.0, 97.0, 88.0, 71.0, 52.0, 33.0]),
  Object.freeze([100.0, 99.0, 95.0, 84.5, 69.0, 53.0]),
]);

/**
 * Calibrated CT Win Probability (%) AFTER bomb plant (bombPlanted = 1).
 * Rows = aliveCT (0..5), Cols = aliveT (0..5).
 * Note: T alive = 0 while CT alive >= 1 with bomb planted is < 100% until defused.
 */
export const CT_WIN_PROB_POST_PLANT = Object.freeze([
  Object.freeze([0.0, 0.0, 0.0, 0.0, 0.0, 0.0]),
  Object.freeze([88.0, 32.0, 12.0, 4.5, 1.5, 0.5]),
  Object.freeze([94.0, 62.0, 31.5, 14.5, 6.0, 2.5]),
  Object.freeze([96.5, 80.0, 55.0, 31.0, 15.5, 7.0]),
  Object.freeze([98.0, 90.0, 74.0, 51.0, 30.5, 16.5]),
  Object.freeze([99.0, 95.0, 85.0, 68.5, 49.0, 30.0]),
]);

function clampNum(val, min, max) {
  if (!Number.isFinite(val)) return min;
  if (val < min) return min;
  if (val > max) return max;
  return val;
}

function round2(val) {
  const n = Math.round(Number(val) * 100) / 100;
  return Object.is(n, -0) ? 0 : n;
}

function finiteOrNull(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

export function normalizeSideCode(side) {
  const s = String(side ?? '').trim().toUpperCase();
  if (s === 'CT' || s === 'COUNTERTERRORIST' || s === 'COUNTER-TERRORIST' || s === '3') return 'CT';
  if (s === 'T' || s === 'TERRORIST' || s === '2') return 'T';
  return null;
}

export function clampAliveCount(count) {
  const n = Number(count);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(MAX_PLAYERS_PER_SIDE, Math.round(n)));
}

/**
 * Normalizes a CS2 map name / workshop path into one of the 9 canonical map slugs,
 * or returns null if unrecognized / empty.
 */
export function normalizeMapSlug(mapSlug) {
  if (mapSlug === null || mapSlug === undefined) return null;
  let s = String(mapSlug).trim().toLowerCase();
  if (!s) return null;
  // Strip workshop prefix or directory components (e.g. workshop/12345/de_nuke)
  if (s.includes('/')) s = s.split('/').filter(Boolean).pop() || '';
  if (s.includes('\\')) s = s.split('\\').filter(Boolean).pop() || '';
  s = s.replace(/^de_/, '').replace(/[\s_-]+/g, '');
  if (s === 'dustii' || s === 'dust2') return 'dust2';
  if (Object.prototype.hasOwnProperty.call(MAP_CT_BIAS_PCT, s)) return s;
  return null;
}

/**
 * Computes subtle CT/T side bias in [-4.0, +4.0] percentage points.
 * Peaks in 5v5 pre-plant and attenuates smoothly once bomb is planted or man-counts thin out.
 */
export function computeMapBiasAdjustmentPct({
  mapSlug = null,
  aliveCT = 5,
  aliveT = 5,
  bombPlanted = false,
} = {}) {
  const slug = normalizeMapSlug(mapSlug);
  if (!slug) return 0;
  const rawBias = MAP_CT_BIAS_PCT[slug];
  if (!Number.isFinite(rawBias) || rawBias === 0) return 0;

  const ctA = clampAliveCount(aliveCT);
  const tA = clampAliveCount(aliveT);
  const planted = Boolean(bombPlanted === true || bombPlanted === 1 || bombPlanted === '1');
  if (ctA === 0 || (!planted && tA === 0) || (planted && tA === 0)) return 0;

  const minAlive = Math.min(ctA, tA);
  const manpowerScale = minAlive / MAX_PLAYERS_PER_SIDE; // 1.0 in 5v5, 0.2 in 1v1
  const phaseScale = planted ? 0.45 : 1.0;
  return round2(clampNum(rawBias * manpowerScale * phaseScale, -MAX_MAP_BIAS_PCT, MAX_MAP_BIAS_PCT));
}

/**
 * Computes bounded economic adjustment in [-22.0, +22.0] percentage points (CT perspective).
 * Full +/-22% impact in symmetric 5v5/4v4 pre-plant states (e.g. Full Buy vs Eco/Pistol),
 * calibrated downward in lopsided alive counts (e.g. 5v1/1v5) and post-plant states.
 */
export function computeEconomyAdjustmentPct({
  eqTierDiff = null,
  ctEquipValue = null,
  tEquipValue = null,
  aliveCT = 5,
  aliveT = 5,
  bombPlanted = false,
} = {}) {
  const ctA = clampAliveCount(aliveCT);
  const tA = clampAliveCount(aliveT);
  const planted = Boolean(bombPlanted === true || bombPlanted === 1 || bombPlanted === '1');
  // Zero economic effect once a side is eliminated or bomb state already decides pre-plant
  if (ctA === 0 || (!planted && tA === 0)) return 0;

  let diffNorm = null;
  if (eqTierDiff !== null && eqTierDiff !== undefined && eqTierDiff !== '' && Number.isFinite(Number(eqTierDiff))) {
    diffNorm = clampNum(Number(eqTierDiff), -1, 1);
  } else {
    const ctEq = ctEquipValue !== null && ctEquipValue !== undefined && ctEquipValue !== '' ? Number(ctEquipValue) : NaN;
    const tEq = tEquipValue !== null && tEquipValue !== undefined && tEquipValue !== '' ? Number(tEquipValue) : NaN;
    if (Number.isFinite(ctEq) && Number.isFinite(tEq) && ctEq >= 0 && tEq >= 0 && (ctEq > 0 || tEq > 0)) {
      // Scale across realistic 5v5 full-buy vs eco team spread (~$20,000) or single-player spread (~$4,000)
      const scaleDenom = Math.max(ctEq, tEq) <= 6500 ? 4000 : 20000;
      diffNorm = clampNum((ctEq - tEq) / scaleDenom, -1, 1);
    }
  }

  if (diffNorm === null || diffNorm === 0) return 0;

  let aliveScale = 1.0;
  if (tA === 0) {
    // Post-plant with no T defenders left: guns barely matter, timer + kit decide
    aliveScale = 0.15;
  } else if ((ctA === 5 && tA === 5) || (ctA === 4 && tA === 4)) {
    aliveScale = 1.0;
  } else {
    const minA = Math.min(ctA, tA);
    const gap = Math.abs(ctA - tA);
    const gapFactor = gap === 0 ? 1.0
      : gap === 1 ? 0.85
        : gap === 2 ? 0.55
          : gap === 3 ? 0.30
            : 0.15; // 5v1 / 1v5
    const sizeFactor = minA >= 3 ? 1.0 : minA === 2 ? 0.85 : 0.70;
    aliveScale = gapFactor * sizeFactor;
  }

  const phaseScale = planted ? 0.72 : 1.0;
  return round2(
    clampNum(
      diffNorm * MAX_ECON_ADJUSTMENT_PCT * aliveScale * phaseScale,
      -MAX_ECON_ADJUSTMENT_PCT,
      MAX_ECON_ADJUSTMENT_PCT
    )
  );
}

/**
 * Computes effective alive HP differential adjustment in [-14.0, +14.0] percentage points (CT perspective).
 * Requires both ctHpTotal and tHpTotal to be non-null finite numbers; returns 0 otherwise.
 */
export function computeHpAdjustmentPct({
  ctHpTotal = null,
  tHpTotal = null,
  aliveCT = 5,
  aliveT = 5,
  bombPlanted = false,
} = {}) {
  const ctHp = finiteOrNull(ctHpTotal);
  const tHp = finiteOrNull(tHpTotal);
  if (ctHp === null || tHp === null) return 0;

  const ctA = clampAliveCount(aliveCT);
  const tA = clampAliveCount(aliveT);
  const planted = Boolean(bombPlanted === true || bombPlanted === 1 || bombPlanted === '1');
  if (ctA === 0 || tA === 0) return 0;
  if (!planted && tA === 0) return 0;

  const avgCtHp = clampNum(ctHp / ctA, 0, 100);
  const avgTHp = clampNum(tHp / tA, 0, 100);
  const hpDiffNorm = clampNum((avgCtHp - avgTHp) / 100, -1, 1);
  if (hpDiffNorm === 0) return 0;

  const gap = Math.abs(ctA - tA);
  const gapScale = gap <= 1 ? 1.0 : gap === 2 ? 0.65 : gap === 3 ? 0.35 : 0.2;
  return round2(clampNum(hpDiffNorm * MAX_HP_ADJUSTMENT_PCT * gapScale, -MAX_HP_ADJUSTMENT_PCT, MAX_HP_ADJUSTMENT_PCT));
}

/**
 * Computes pre-plant round clock pressure, post-plant C4 deadline pressure,
 * and post-plant CT defuse kit adjustments (CT perspective).
 * Returns { time_adjustment_pct, kit_adjustment_pct, impossible_defuse, unknown_kit_blend_weight }.
 */
export function computeTimeAndKitAdjustmentPct({
  baseCtWinProbPct = 50.0,
  roundTimeRemainingSec = null,
  c4TimeRemainingSec = null,
  ctHasKit = null,
  aliveCT = 5,
  aliveT = 5,
  bombPlanted = false,
  c4FuseSec = CS2_C4_FUSE_SEC,
} = {}) {
  const ctA = clampAliveCount(aliveCT);
  const tA = clampAliveCount(aliveT);
  const planted = Boolean(bombPlanted === true || bombPlanted === 1 || bombPlanted === '1');
  const basePct = clampNum(Number(baseCtWinProbPct) || 0, 0, 100);
  const kit = ctHasKit === true ? true : ctHasKit === false ? false : null;

  if (ctA === 0 || (!planted && tA === 0)) {
    return {
      time_adjustment_pct: 0,
      kit_adjustment_pct: 0,
      impossible_defuse: false,
      unknown_kit_blend_weight: null,
    };
  }

  // Pre-plant round clock pressure
  if (!planted) {
    const rSecRaw = finiteOrNull(roundTimeRemainingSec);
    if (rSecRaw === null) {
      return {
        time_adjustment_pct: 0,
        kit_adjustment_pct: 0,
        impossible_defuse: false,
        unknown_kit_blend_weight: null,
      };
    }
    const rSec = clampNum(rSecRaw, 0, 300);
    let timeAdj = 0;
    if (rSec >= 35.0) {
      timeAdj = 0;
    } else if (rSec >= 15.0) {
      timeAdj = ((35.0 - rSec) / 20.0) * 4.5;
    } else if (rSec >= CS2_PLANT_SEC) {
      timeAdj = 4.5 + ((15.0 - rSec) / (15.0 - CS2_PLANT_SEC)) * 17.5;
    } else {
      // < 3.2s left pre-plant: T cannot finish planting C4 in CS2; must wipe all CTs before clock expires.
      const impossRatio = (CS2_PLANT_SEC - rSec) / CS2_PLANT_SEC;
      const roomToCeiling = Math.max(0, 99.5 - (basePct + 22.0));
      timeAdj = 22.0 + roomToCeiling * (0.40 + 0.60 * impossRatio);
    }
    return {
      time_adjustment_pct: round2(timeAdj),
      kit_adjustment_pct: 0,
      impossible_defuse: false,
      unknown_kit_blend_weight: null,
    };
  }

  // Post-plant C4 deadline + Defuse Kit
  const c4Raw = finiteOrNull(c4TimeRemainingSec);
  const fuseMax = Math.max(CS2_C4_FUSE_SEC, Number(c4FuseSec) || CS2_C4_FUSE_SEC);

  // Kit adjustment in post-plant when timing isn't strictly impossible
  let kitAdj = 0;
  if (kit !== null) {
    const liveScale = (tA === 0) ? 1.0 : (basePct >= 8 && basePct <= 92 ? 1.0 : 0.45);
    if (kit === true) {
      const crunchBoost = (c4Raw !== null && c4Raw >= CS2_DEFUSE_SEC_WITH_KIT && c4Raw < 16.0) ? 3.0 : 0.0;
      kitAdj = (5.5 + crunchBoost) * liveScale;
    } else {
      kitAdj = (tA === 0 ? -6.0 : -4.5) * liveScale;
    }
    kitAdj = clampNum(kitAdj, -MAX_KIT_ADJUSTMENT_PCT, MAX_KIT_ADJUSTMENT_PCT);
  }

  if (c4Raw === null) {
    return {
      time_adjustment_pct: 0,
      kit_adjustment_pct: round2(kitAdj),
      impossible_defuse: false,
      unknown_kit_blend_weight: null,
    };
  }

  const tC4 = clampNum(c4Raw, 0, fuseMax);
  const hardThreshold = kit === false ? CS2_DEFUSE_SEC_NO_KIT : CS2_DEFUSE_SEC_WITH_KIT;

  // Defuse physically impossible in CS2 (< 5s with kit, < 10s without kit, < 5s if kit unknown)
  if (tC4 < hardThreshold) {
    return {
      time_adjustment_pct: round2(-basePct),
      kit_adjustment_pct: kit === false && tC4 >= CS2_DEFUSE_SEC_WITH_KIT ? round2(kitAdj) : 0,
      impossible_defuse: true,
      unknown_kit_blend_weight: null,
    };
  }

  // Between 5.0s and 10.0s with unknown kit: possible only if a CT has a kit
  let unknownKitBlendWeight = null;
  if (kit === null && tC4 < CS2_DEFUSE_SEC_NO_KIT) {
    const frac = (tC4 - CS2_DEFUSE_SEC_WITH_KIT) / (CS2_DEFUSE_SEC_NO_KIT - CS2_DEFUSE_SEC_WITH_KIT);
    unknownKitBlendWeight = clampNum(0.12 + 0.45 * frac, 0.08, 0.60);
  }

  const effectiveDefuseSec = kit === true
    ? CS2_DEFUSE_SEC_WITH_KIT
    : kit === false
      ? CS2_DEFUSE_SEC_NO_KIT
      : 7.5;
  const margin = Math.max(0, tC4 - effectiveDefuseSec);

  let timeAdj = 0;
  if (tA === 0) {
    // No living Ts: CT simply needs to reach C4 + stick defuse
    if (margin >= 2.0) {
      timeAdj = Math.min(8.0, 99.0 - basePct);
    } else if (margin >= 0.8) {
      timeAdj = ((margin - 0.8) / 1.2) * Math.min(6.0, 97.0 - basePct);
    } else {
      // Razor-thin (< 0.8s margin to travel to bomb and start defuse)
      timeAdj = -((0.8 - margin) / 0.8) * 35.0;
    }
  } else if (tC4 < 26.0) {
    // Live retake with tightening C4 clock
    const urgency = clampNum(1.0 - margin / 18.0, 0, 1);
    const scaleWithBase = Math.min(1.0, basePct / 28.0 + 0.2);
    timeAdj = -24.0 * Math.pow(urgency, 1.35) * scaleWithBase;
  }

  return {
    time_adjustment_pct: round2(clampNum(timeAdj, -MAX_TIME_ADJUSTMENT_PCT, MAX_TIME_ADJUSTMENT_PCT)),
    kit_adjustment_pct: round2(kitAdj),
    impossible_defuse: false,
    unknown_kit_blend_weight: unknownKitBlendWeight,
  };
}

/**
 * Computes base (unadjusted) CT win probability percentage [0.0 .. 100.0] from state matrix.
 */
export function lookupBaseCtWinProbPct(aliveCT, aliveT, bombPlanted = false) {
  const ct = clampAliveCount(aliveCT);
  const t = clampAliveCount(aliveT);
  const planted = Boolean(bombPlanted === true || bombPlanted === 1 || bombPlanted === '1');
  const table = planted ? CT_WIN_PROB_POST_PLANT : CT_WIN_PROB_PRE_PLANT;
  return table[ct][t];
}

/**
 * Computes full deterministic CT & T win probabilities [0.0 .. 100.0].
 * Guarantee: ct_win_prob_pct + t_win_prob_pct === 100.0 and both are clamped in [0.0, 100.0].
 */
export function computeWinProbability({
  aliveCT = 5,
  aliveT = 5,
  bombPlanted = false,
  bombDefused = false,
  roundEnded = false,
  winnerSide = null,
  eqTierDiff = null,
  ctEquipValue = null,
  tEquipValue = null,
  // v6.0 optional fields (null => backward-compatible v5 behavior for that factor)
  roundTimeRemainingSec = null,
  c4TimeRemainingSec = null,
  ctHpTotal = null,
  tHpTotal = null,
  ctHasKit = null,
  mapSlug = null,
  c4FuseSec = CS2_C4_FUSE_SEC,
} = {}) {
  const ct = clampAliveCount(aliveCT);
  const t = clampAliveCount(aliveT);
  const planted = Boolean(bombPlanted === true || bombPlanted === 1 || bombPlanted === '1');
  const normWinner = normalizeSideCode(winnerSide);
  const normMap = normalizeMapSlug(mapSlug);
  const roundClockClean = finiteOrNull(roundTimeRemainingSec);
  const c4ClockClean = finiteOrNull(c4TimeRemainingSec);
  const ctHpClean = finiteOrNull(ctHpTotal);
  const tHpClean = finiteOrNull(tHpTotal);
  const kitClean = ctHasKit === true ? true : ctHasKit === false ? false : null;

  const makeFactors = (basePct, econPct, timePct, hpPct, kitPct, mapPct) => ({
    base_ct_pct: round2(basePct),
    econ_pct: round2(econPct),
    time_pct: round2(timePct),
    hp_pct: round2(hpPct),
    kit_pct: round2(kitPct),
    map_bias_pct: round2(mapPct),
    round_time_remaining_sec: roundClockClean !== null ? round2(Math.max(0, roundClockClean)) : null,
    c4_time_remaining_sec: c4ClockClean !== null ? round2(Math.max(0, c4ClockClean)) : null,
    ct_hp_total: ctHpClean !== null ? Math.max(0, Math.round(ctHpClean)) : null,
    t_hp_total: tHpClean !== null ? Math.max(0, Math.round(tHpClean)) : null,
    ct_has_kit: kitClean,
  });

  if (bombDefused === true) {
    return {
      model_version: WIN_PROB_ENGINE_VERSION,
      alive_ct: ct,
      alive_t: t,
      bomb_planted: planted,
      map_slug: normMap,
      base_ct_win_prob_pct: 100.0,
      econ_adjustment_pct: 0,
      time_adjustment_pct: 0,
      hp_adjustment_pct: 0,
      kit_adjustment_pct: 0,
      map_bias_pct: 0,
      ct_win_prob_pct: 100.0,
      t_win_prob_pct: 0.0,
      factors: makeFactors(100.0, 0, 0, 0, 0, 0),
    };
  }

  if (roundEnded === true && normWinner) {
    const ctPct = normWinner === 'CT' ? 100.0 : 0.0;
    return {
      model_version: WIN_PROB_ENGINE_VERSION,
      alive_ct: ct,
      alive_t: t,
      bomb_planted: planted,
      map_slug: normMap,
      base_ct_win_prob_pct: ctPct,
      econ_adjustment_pct: 0,
      time_adjustment_pct: 0,
      hp_adjustment_pct: 0,
      kit_adjustment_pct: 0,
      map_bias_pct: 0,
      ct_win_prob_pct: ctPct,
      t_win_prob_pct: round2(100.0 - ctPct),
      factors: makeFactors(ctPct, 0, 0, 0, 0, 0),
    };
  }

  const baseCt = lookupBaseCtWinProbPct(ct, t, planted);
  const isTerminal = ct === 0 || (!planted && t === 0);
  if (isTerminal) {
    const ctPct = clampNum(baseCt, 0, 100);
    return {
      model_version: WIN_PROB_ENGINE_VERSION,
      alive_ct: ct,
      alive_t: t,
      bomb_planted: planted,
      map_slug: normMap,
      base_ct_win_prob_pct: round2(ctPct),
      econ_adjustment_pct: 0,
      time_adjustment_pct: 0,
      hp_adjustment_pct: 0,
      kit_adjustment_pct: 0,
      map_bias_pct: 0,
      ct_win_prob_pct: round2(ctPct),
      t_win_prob_pct: round2(100.0 - ctPct),
      factors: makeFactors(ctPct, 0, 0, 0, 0, 0),
    };
  }

  const rawEconAdj = computeEconomyAdjustmentPct({
    eqTierDiff,
    ctEquipValue,
    tEquipValue,
    aliveCT: ct,
    aliveT: t,
    bombPlanted: planted,
  });

  const rawMapBias = computeMapBiasAdjustmentPct({
    mapSlug: normMap,
    aliveCT: ct,
    aliveT: t,
    bombPlanted: planted,
  });

  const rawHpAdj = computeHpAdjustmentPct({
    ctHpTotal: ctHpClean,
    tHpTotal: tHpClean,
    aliveCT: ct,
    aliveT: t,
    bombPlanted: planted,
  });

  const timeAndKit = computeTimeAndKitAdjustmentPct({
    baseCtWinProbPct: baseCt,
    roundTimeRemainingSec: roundClockClean,
    c4TimeRemainingSec: c4ClockClean,
    ctHasKit: kitClean,
    aliveCT: ct,
    aliveT: t,
    bombPlanted: planted,
    c4FuseSec,
  });

  let ctFinal;
  let actualEconAdj = rawEconAdj;
  let actualTimeAdj = timeAndKit.time_adjustment_pct;
  let actualHpAdj = rawHpAdj;
  let actualKitAdj = timeAndKit.kit_adjustment_pct;
  let actualMapBias = rawMapBias;

  if (timeAndKit.impossible_defuse) {
    // Physically impossible to defuse before detonation: CT win probability collapses toward 0% (0.5% live floor)
    ctFinal = 0.5;
    actualTimeAdj = round2(ctFinal - baseCt);
    actualEconAdj = 0;
    actualHpAdj = 0;
    actualMapBias = 0;
  } else {
    const preDeadlineSum = baseCt + rawEconAdj + rawMapBias + rawHpAdj + timeAndKit.time_adjustment_pct + timeAndKit.kit_adjustment_pct;
    let clampedPre = clampNum(preDeadlineSum, 0.5, 99.5);
    if (timeAndKit.unknown_kit_blend_weight !== null) {
      // Between 5s and 10s without confirmed kit status: blend impossible (0.5%) and kit-available branch
      clampedPre = clampNum(0.5 + (clampedPre - 0.5) * timeAndKit.unknown_kit_blend_weight, 0.5, 99.5);
      actualTimeAdj = round2(clampedPre - (baseCt + rawEconAdj + rawMapBias + rawHpAdj + rawKitOrZero(actualKitAdj)));
    }
    ctFinal = round2(clampedPre);

    // Preserve exact v5 residual adjustment when only economy factor is active
    if (rawMapBias === 0 && rawHpAdj === 0 && timeAndKit.time_adjustment_pct === 0 && timeAndKit.kit_adjustment_pct === 0 && timeAndKit.unknown_kit_blend_weight === null) {
      actualEconAdj = round2(ctFinal - baseCt);
    }
  }

  const tFinal = round2(100.0 - ctFinal);

  return {
    model_version: WIN_PROB_ENGINE_VERSION,
    alive_ct: ct,
    alive_t: t,
    bomb_planted: planted,
    map_slug: normMap,
    base_ct_win_prob_pct: round2(baseCt),
    econ_adjustment_pct: actualEconAdj,
    time_adjustment_pct: actualTimeAdj,
    hp_adjustment_pct: actualHpAdj,
    kit_adjustment_pct: actualKitAdj,
    map_bias_pct: actualMapBias,
    ct_win_prob_pct: ctFinal,
    t_win_prob_pct: tFinal,
    factors: makeFactors(baseCt, actualEconAdj, actualTimeAdj, actualHpAdj, actualKitAdj, actualMapBias),
  };
}

function rawKitOrZero(v) {
  return Number.isFinite(v) ? v : 0;
}

/**
 * Computes ΔP for a state transition from both CT perspective and actingSide perspective.
 */
export function computeEventDeltaP({
  beforeState = {},
  afterState = {},
  actingSide = null,
} = {}) {
  const before = computeWinProbability(beforeState);
  const after = computeWinProbability(afterState);

  const deltaCtPct = round2(after.ct_win_prob_pct - before.ct_win_prob_pct);
  const deltaTPct = round2(after.t_win_prob_pct - before.t_win_prob_pct);
  const normSide = normalizeSideCode(actingSide);

  let probBeforePct = before.ct_win_prob_pct;
  let probAfterPct = after.ct_win_prob_pct;
  let actingDeltaPct = deltaCtPct;

  if (normSide === 'T') {
    probBeforePct = before.t_win_prob_pct;
    probAfterPct = after.t_win_prob_pct;
    actingDeltaPct = deltaTPct;
  }

  return {
    before,
    after,
    acting_side: normSide,
    delta_ct_pct: deltaCtPct,
    delta_t_pct: deltaTPct,
    prob_before_pct: probBeforePct,
    prob_after_pct: probAfterPct,
    acting_delta_pct: actingDeltaPct,
  };
}

/**
 * Attributes Round Swing (ΔP) across kill/death (with optional 25% assister/flash-assister split),
 * bomb_planted (+ΔP to planter), bomb_defused (+ΔP to defuser), or round_end.
 */
export function attributeEventSwing({
  eventId = null,
  tick = null,
  eventType = 'kill',
  actingSide = null,
  teamId = null,
  actorId = null,
  victimId = null,
  victimSide = null,
  assisterId = null,
  flashAssisterId = null,
  beforeState = {},
  afterState = {},
} = {}) {
  const normType = ['kill', 'bomb_planted', 'bomb_defused', 'round_end'].includes(eventType)
    ? eventType
    : 'kill';
  const normActorSide = normalizeSideCode(actingSide)
    || (normType === 'bomb_planted' ? 'T' : normType === 'bomb_defused' ? 'CT' : null);
  const normVictimSide = normalizeSideCode(victimSide);

  const delta = computeEventDeltaP({
    beforeState,
    afterState,
    actingSide: normActorSide,
  });

  const actorKey = actorId ? String(actorId) : null;
  const victimKey = victimId ? String(victimId) : null;
  const rawAssister = assisterId || flashAssisterId || null;
  const assisterKey = rawAssister && String(rawAssister) !== actorKey && String(rawAssister) !== victimKey
    ? String(rawAssister)
    : null;

  const playerDeltas = {};
  const addDelta = (pid, val) => {
    if (!pid || !Number.isFinite(val) || val === 0) return;
    playerDeltas[pid] = round2((playerDeltas[pid] || 0) + val);
  };

  if (normType === 'kill') {
    const isSelfOrTeamkill = Boolean(
      (actorKey && victimKey && actorKey === victimKey) ||
      (normActorSide && normVictimSide && normActorSide === normVictimSide)
    );
    if (isSelfOrTeamkill) {
      // Negative win-probability impact falls on the offending actor if present, else victim
      addDelta(actorKey || victimKey, delta.acting_delta_pct);
    } else {
      const credit = delta.acting_delta_pct;
      if (assisterKey && credit !== 0) {
        const assistCredit = round2(credit * ASSISTER_SWING_SHARE);
        const actorCredit = round2(credit - assistCredit);
        addDelta(actorKey, actorCredit);
        addDelta(assisterKey, assistCredit);
      } else {
        addDelta(actorKey, credit);
      }
      addDelta(victimKey, round2(-credit));
    }
  } else if (normType === 'bomb_planted' || normType === 'bomb_defused') {
    addDelta(actorKey, delta.acting_delta_pct);
  } else if (normType === 'round_end' && actorKey && delta.acting_delta_pct !== 0) {
    addDelta(actorKey, delta.acting_delta_pct);
  }

  return {
    event: {
      event_id: eventId != null ? String(eventId) : null,
      tick: tick != null && Number.isFinite(Number(tick)) ? Math.max(0, Math.round(Number(tick))) : null,
      event_type: normType,
      team_id: teamId != null ? String(teamId) : null,
      side: normActorSide,
      actor_id: actorKey,
      victim_id: victimKey,
      assister_id: assisterKey,
      prob_before_pct: delta.prob_before_pct,
      prob_after_pct: delta.prob_after_pct,
      swing_pct: delta.acting_delta_pct,
      alive_ct: delta.after.alive_ct,
      alive_t: delta.after.alive_t,
      bomb_planted: delta.after.bomb_planted,
    },
    delta_ct_pct: delta.delta_ct_pct,
    delta_t_pct: delta.delta_t_pct,
    player_deltas: playerDeltas,
    after_factors: delta.after.factors || null,
  };
}
