/**
 * MatchMind CS2 — v5.0 Deterministic Win-Probability Matrix & Round Swing Engine
 *
 * Zero-dependency module calibrated for MR12 Counter-Strike 2.
 * Indexes game states by (aliveCT: 0..5, aliveT: 0..5, bombPlanted: 0|1)
 * with bounded economic adjustment (max +/-8.0 percentage points) and
 * strict [0.0, 100.0] clamping, independent of final round winner during live play.
 */

export const MAX_PLAYERS_PER_SIDE = 5;
export const MAX_ECON_ADJUSTMENT_PCT = 8.0;
export const ASSISTER_SWING_SHARE = 0.25;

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
 * Computes bounded economic adjustment in [-8.0, +8.0] percentage points (CT perspective).
 * Accepts either explicit `eqTierDiff` in [-1, 1] or raw team equipment values `ctEquipValue`/`tEquipValue`.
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
  // Zero economic effect once a side is eliminated or bomb state already decides pre-plant
  if (ctA === 0 || (!bombPlanted && tA === 0)) return 0;

  let diffNorm = null;
  if (eqTierDiff !== null && eqTierDiff !== undefined && eqTierDiff !== '' && Number.isFinite(Number(eqTierDiff))) {
    diffNorm = clampNum(Number(eqTierDiff), -1, 1);
  } else {
    const ctEq = ctEquipValue !== null && ctEquipValue !== undefined && ctEquipValue !== '' ? Number(ctEquipValue) : NaN;
    const tEq = tEquipValue !== null && tEquipValue !== undefined && tEquipValue !== '' ? Number(tEquipValue) : NaN;
    if (Number.isFinite(ctEq) && Number.isFinite(tEq) && ctEq >= 0 && tEq >= 0 && (ctEq > 0 || tEq > 0)) {
      // Scale across realistic 5v5 full-buy vs eco team spread (~$20,000) or per-player spread (~$4,000)
      const scaleDenom = Math.max(ctEq, tEq) <= 6500 ? 4000 : 20000;
      diffNorm = clampNum((ctEq - tEq) / scaleDenom, -1, 1);
    }
  }

  if (diffNorm === null || diffNorm === 0) return 0;
  // Slightly soften economic sway in extreme lopsided alive counts, peak at 5v5/even states
  const aliveRatioFactor = (ctA > 0 && tA > 0) ? 1.0 : 0.4;
  return round2(clampNum(diffNorm * MAX_ECON_ADJUSTMENT_PCT * aliveRatioFactor, -MAX_ECON_ADJUSTMENT_PCT, MAX_ECON_ADJUSTMENT_PCT));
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
} = {}) {
  const ct = clampAliveCount(aliveCT);
  const t = clampAliveCount(aliveT);
  const planted = Boolean(bombPlanted === true || bombPlanted === 1 || bombPlanted === '1');
  const normWinner = normalizeSideCode(winnerSide);

  if (bombDefused === true) {
    return {
      alive_ct: ct,
      alive_t: t,
      bomb_planted: planted,
      base_ct_win_prob_pct: 100.0,
      econ_adjustment_pct: 0,
      ct_win_prob_pct: 100.0,
      t_win_prob_pct: 0.0,
    };
  }

  if (roundEnded === true && normWinner) {
    const ctPct = normWinner === 'CT' ? 100.0 : 0.0;
    return {
      alive_ct: ct,
      alive_t: t,
      bomb_planted: planted,
      base_ct_win_prob_pct: ctPct,
      econ_adjustment_pct: 0,
      ct_win_prob_pct: ctPct,
      t_win_prob_pct: round2(100.0 - ctPct),
    };
  }

  const baseCt = lookupBaseCtWinProbPct(ct, t, planted);
  const isTerminal = ct === 0 || (!planted && t === 0);
  if (isTerminal) {
    const ctPct = clampNum(baseCt, 0, 100);
    return {
      alive_ct: ct,
      alive_t: t,
      bomb_planted: planted,
      base_ct_win_prob_pct: ctPct,
      econ_adjustment_pct: 0,
      ct_win_prob_pct: round2(ctPct),
      t_win_prob_pct: round2(100.0 - ctPct),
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

  // Keep live non-terminal states strictly inside [0.5, 99.5] while respecting +/-8% cap
  const ctFinal = round2(clampNum(baseCt + rawEconAdj, 0.5, 99.5));
  const actualAdj = round2(ctFinal - baseCt);
  const tFinal = round2(100.0 - ctFinal);

  return {
    alive_ct: ct,
    alive_t: t,
    bomb_planted: planted,
    base_ct_win_prob_pct: round2(baseCt),
    econ_adjustment_pct: actualAdj,
    ct_win_prob_pct: ctFinal,
    t_win_prob_pct: tFinal,
  };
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
  };
}
