/* CS2 Coach Deterministic Rank Benchmark Engine (/server/services/rank-engine.js)
 * Maps Premier/FACEIT/Unranked tiers, computes role-adjusted 9-metric targets,
 * and evaluates player scoreboard + verified demo KPIs without hallucination.
 */
import {
  CS2_BENCHMARK_TIER_ORDER,
  CS2_RANK_BENCHMARKS,
  CS2_RANK_ROLE_MODIFIERS,
  CS2_RANK_BENCHMARK_METRIC_DEFS,
  CS2_AIM_BENCHMARKS,
  CS2_AIM_BENCHMARK_METRIC_DEFS,
} from '../config/rank-benchmarks.js';
import { normalizeServerLocale } from '../locales/registry.js';
import { clean, num } from './sheets-store.js';

export const ALLOWED_CALIB_RANK_SYSTEMS = new Set(['premier', 'faceit', 'unranked']);
export const ALLOWED_CALIB_RANK_TIERS = new Set(['tier_1', 'tier_2', 'tier_3', 'tier_4', 'tier_5', 'tier_6', 'tier_7', 'unranked']);
export const ALLOWED_CALIB_ROLES = new Set(['entry', 'awper', 'support', 'lurker', 'igl', 'flex']);
export const ALLOWED_CALIB_MAPS = new Set(['mirage', 'inferno', 'dust2', 'nuke', 'ancient', 'anubis', 'overpass', 'train', 'vertigo']);
export const CALIB_RANK_TIER_LABELS = Object.freeze({
  tier_1: { fa: 'Premier <5k / FACEIT 1–2', en: 'Premier <5k / FACEIT 1–2' },
  tier_2: { fa: 'Premier 5k–10k / FACEIT 3–4', en: 'Premier 5k–10k / FACEIT 3–4' },
  tier_3: { fa: 'Premier 10k–15k / FACEIT 5–6', en: 'Premier 10k–15k / FACEIT 5–6' },
  tier_4: { fa: 'Premier 15k–20k / FACEIT 7–8', en: 'Premier 15k–20k / FACEIT 7–8' },
  tier_5: { fa: 'Premier 20k–25k / FACEIT 9', en: 'Premier 20k–25k / FACEIT 9' },
  tier_6: { fa: 'Premier 25k–30k / FACEIT 10', en: 'Premier 25k–30k / FACEIT 10' },
  tier_7: { fa: 'Premier 30k+ / FACEIT 2500+', en: 'Premier 30k+ / FACEIT 2500+' },
  unranked: { fa: 'بدون رنک (معیار پایهٔ میانه)', en: 'Unranked (mid-tier baseline)' },
});

export function roundRankValue(value, decimals = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const factor = Math.pow(10, Math.max(0, Math.min(4, Number(decimals) || 0)));
  const rounded = Math.round(n * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function resolveRankBenchmarkTierInfo(calibration = null, locale = 'fa') {
  const raw = calibration && typeof calibration === 'object' ? calibration : {};
  const rawSys = clean(raw.rankSystem, 16).toLowerCase();
  let rankSystem = ALLOWED_CALIB_RANK_SYSTEMS.has(rawSys) ? rawSys : '';
  const rankLabel = clean(raw.rankLabel, 32).replace(/[^a-zA-Z0-9_+-]/g, '');
  const rawTier = clean(raw.rankTierId, 16).toLowerCase();
  const rawRole = clean(raw.mainRole, 16).toLowerCase();
  const roleApplied = ALLOWED_CALIB_ROLES.has(rawRole) ? rawRole : 'flex';

  let currentTierId = '';
  let isDefaultFallbackTier = false;

  if (CS2_BENCHMARK_TIER_ORDER.includes(rawTier)) {
    currentTierId = rawTier;
  } else if (rawTier === 'unranked' || rankSystem === 'unranked') {
    currentTierId = 'tier_3';
    isDefaultFallbackTier = true;
    rankSystem = 'unranked';
  } else if (rankLabel) {
    const labelLc = rankLabel.toLowerCase();
    const isFaceitHint = rankSystem === 'faceit' || labelLc.includes('faceit') || labelLc.includes('lvl') || labelLc.includes('elo');
    const isPremierHint = rankSystem === 'premier' || labelLc.includes('premier') || /^\d{1,2}k/i.test(labelLc) || /^\d{4,5}$/.test(labelLc);
    if (!rankSystem) {
      rankSystem = isFaceitHint ? 'faceit' : (isPremierHint ? 'premier' : 'unranked');
    }

    if (rankSystem === 'faceit' || isFaceitHint) {
      const eloMatch = labelLc.match(/(\d{4})/);
      const lvlMatch = labelLc.match(/(?:faceit[_-]?|lvl[_-]?|level[_-]?|^)(\d{1,2})(?:\b|$|_|-|\+)/i);
      if (eloMatch && Number(eloMatch[1]) >= 500) {
        const elo = Number(eloMatch[1]);
        if (elo >= 2500) currentTierId = 'tier_7';
        else if (elo >= 2000) currentTierId = 'tier_6';
        else if (elo >= 1750) currentTierId = 'tier_5';
        else if (elo >= 1450) currentTierId = 'tier_4';
        else if (elo >= 1150) currentTierId = 'tier_3';
        else if (elo >= 850) currentTierId = 'tier_2';
        else currentTierId = 'tier_1';
      } else if (lvlMatch) {
        const lvl = Number(lvlMatch[1]);
        if (lvl >= 10 && labelLc.includes('+')) currentTierId = 'tier_7';
        else if (lvl >= 10) currentTierId = 'tier_6';
        else if (lvl === 9) currentTierId = 'tier_5';
        else if (lvl >= 7) currentTierId = 'tier_4';
        else if (lvl >= 5) currentTierId = 'tier_3';
        else if (lvl >= 3) currentTierId = 'tier_2';
        else if (lvl >= 1) currentTierId = 'tier_1';
      }
    } else if (rankSystem === 'premier' || isPremierHint) {
      const kMatch = labelLc.match(/(\d{1,2}(?:\.\d+)?)\s*k/);
      const numMatch = labelLc.match(/(\d{4,5})/);
      const rating = kMatch ? Number(kMatch[1]) * 1000 : (numMatch ? Number(numMatch[1]) : NaN);
      if (Number.isFinite(rating) && rating > 0) {
        if (rating >= 30000) currentTierId = 'tier_7';
        else if (rating >= 25000) currentTierId = 'tier_6';
        else if (rating >= 20000) currentTierId = 'tier_5';
        else if (rating >= 15000) currentTierId = 'tier_4';
        else if (rating >= 10000) currentTierId = 'tier_3';
        else if (rating >= 5000) currentTierId = 'tier_2';
        else currentTierId = 'tier_1';
      }
    }
  }

  if (!currentTierId) {
    currentTierId = 'tier_3';
    isDefaultFallbackTier = true;
    if (!rankSystem) rankSystem = 'unranked';
  }
  if (!rankSystem) rankSystem = 'unranked';

  const curIdx = CS2_BENCHMARK_TIER_ORDER.indexOf(currentTierId);
  const nextTierId = CS2_BENCHMARK_TIER_ORDER[Math.min(CS2_BENCHMARK_TIER_ORDER.length - 1, Math.max(0, curIdx + 1))];
  const isTopTier = currentTierId === 'tier_7';
  const normLocale = normalizeServerLocale(locale) === 'en' ? 'en' : 'fa';

  return {
    rankSystem,
    rankLabel,
    currentTierId,
    nextTierId,
    isTopTier,
    isDefaultFallbackTier,
    roleApplied,
    currentTierLabel: CALIB_RANK_TIER_LABELS[currentTierId]?.[normLocale] || currentTierId,
    nextTierLabel: CALIB_RANK_TIER_LABELS[nextTierId]?.[normLocale] || nextTierId,
  };
}

export function computeRoleAdjustedBenchmarkTargets(tierId, roleApplied = 'flex') {
  const safeTier = CS2_RANK_BENCHMARKS[tierId] ? tierId : 'tier_3';
  const base = CS2_RANK_BENCHMARKS[safeTier];
  const mod = CS2_RANK_ROLE_MODIFIERS[roleApplied] || CS2_RANK_ROLE_MODIFIERS.flex;

  const adr = Math.max(40, base.adr + (mod.adr || 0));
  const kd_ratio = Math.max(0.5, base.kd_ratio + (mod.kd_ratio || 0));
  const headshot_pct = Math.max(15, Math.min(85, base.headshot_pct + (mod.headshot_pct || 0)));
  const utility_dmg_per_game = Math.max(25, base.utility_dmg_per_game + (mod.utility_dmg_per_game || 0));
  const early_death_pct = Math.max(4, Math.min(60, base.early_death_pct + (mod.early_death_pct || 0)));

  return {
    adr: roundRankValue(adr, 1),
    kd_ratio: roundRankValue(kd_ratio, 2),
    headshot_pct: roundRankValue(headshot_pct, 1),
    utility_dmg_per_game: roundRankValue(utility_dmg_per_game, 1),
    kast_pct: roundRankValue(base.kast_pct, 1),
    opening_duel_win_pct: roundRankValue(base.opening_duel_win_pct, 1),
    early_death_pct: roundRankValue(early_death_pct, 1),
    untraded_death_pct: roundRankValue(base.untraded_death_pct, 1),
    clutch_win_pct: roundRankValue(base.clutch_win_pct, 1),
  };
}

export function computeRankBenchmarkComparison(options = {}) {
  const {
    calibration = null,
    personalMatches = null,
    statsSummary = null,
    demoSummary = null,
    demoMetrics = null,
    locale = 'fa',
  } = options || {};

  const tierInfo = resolveRankBenchmarkTierInfo(calibration, locale);
  const currentTargets = computeRoleAdjustedBenchmarkTargets(tierInfo.currentTierId, tierInfo.roleApplied);
  const nextTargets = computeRoleAdjustedBenchmarkTargets(tierInfo.nextTierId, tierInfo.roleApplied);

  const matchList = Array.isArray(personalMatches) ? personalMatches : null;
  let totalMatches = 0;
  const scoreboardValues = {
    adr: null,
    kd_ratio: null,
    headshot_pct: null,
    utility_dmg_per_game: null,
  };

  if (matchList && matchList.length > 0) {
    totalMatches = matchList.length;
    let kills = 0;
    let deaths = 0;
    let adrSum = 0;
    let adrCount = 0;
    let hsSum = 0;
    let hsCount = 0;
    let udSum = 0;
    let udCount = 0;
    for (const m of matchList) {
      const st = m?.stats && typeof m.stats === 'object' ? m.stats : {};
      kills += Math.max(0, num(st.kills));
      deaths += Math.max(0, num(st.deaths));
      if (st.adr !== null && st.adr !== undefined && st.adr !== '' && Number.isFinite(Number(st.adr))) {
        adrSum += Math.max(0, Number(st.adr));
        adrCount += 1;
      }
      const hsRaw = st.hs !== undefined ? st.hs : st.hsPct;
      if (hsRaw !== null && hsRaw !== undefined && hsRaw !== '' && Number.isFinite(Number(hsRaw))) {
        hsSum += Math.max(0, Math.min(100, Number(hsRaw)));
        hsCount += 1;
      }
      if (st.ud !== null && st.ud !== undefined && st.ud !== '' && Number.isFinite(Number(st.ud))) {
        udSum += Math.max(0, Number(st.ud));
        udCount += 1;
      }
    }
    scoreboardValues.adr = adrCount > 0 ? roundRankValue(adrSum / adrCount, 1) : null;
    scoreboardValues.kd_ratio = (kills > 0 || deaths > 0) ? roundRankValue(deaths > 0 ? (kills / deaths) : kills, 2) : null;
    scoreboardValues.headshot_pct = hsCount > 0 ? roundRankValue(hsSum / hsCount, 1) : null;
    scoreboardValues.utility_dmg_per_game = udCount > 0 ? roundRankValue(udSum / udCount, 1) : null;
  } else if (statsSummary && typeof statsSummary === 'object') {
    totalMatches = Math.max(0, Math.round(Number(statsSummary.games) || 0));
    if (totalMatches > 0) {
      const adrRaw = statsSummary.adrAvg ?? statsSummary.adr;
      const kdRaw = statsSummary.kd ?? statsSummary.kd_ratio;
      const hsRaw = statsSummary.hsPct ?? statsSummary.headshot_pct;
      const udRaw = statsSummary.udPerGame ?? statsSummary.utility_dmg_per_game;
      if (adrRaw !== null && adrRaw !== undefined && Number.isFinite(Number(adrRaw))) scoreboardValues.adr = roundRankValue(Number(adrRaw), 1);
      if (kdRaw !== null && kdRaw !== undefined && Number.isFinite(Number(kdRaw))) scoreboardValues.kd_ratio = roundRankValue(Number(kdRaw), 2);
      if (hsRaw !== null && hsRaw !== undefined && Number.isFinite(Number(hsRaw))) scoreboardValues.headshot_pct = roundRankValue(Math.max(0, Math.min(100, Number(hsRaw))), 1);
      if (udRaw !== null && udRaw !== undefined && Number.isFinite(Number(udRaw))) scoreboardValues.utility_dmg_per_game = roundRankValue(Math.max(0, Number(udRaw)), 1);
    }
  }

  const demoSrc = (demoMetrics && typeof demoMetrics === 'object')
    ? demoMetrics
    : ((demoSummary && typeof demoSummary === 'object' && demoSummary.benchmarkDemoStats)
        ? demoSummary.benchmarkDemoStats
        : ((demoSummary && typeof demoSummary === 'object') ? demoSummary : null));

  const validDemoMatches = demoSrc
    ? Math.max(0, Math.round(Number(demoSrc.validDemoMatches ?? demoSrc.validDemosCount ?? 0) || 0))
    : 0;

  const demoEligible = validDemoMatches >= 2;
  const resolveNum = (val, decimals = 1) => (
    val !== null && val !== undefined && val !== '' && Number.isFinite(Number(val))
      ? roundRankValue(Number(val), decimals)
      : null
  );

  const demoValues = {
    kast_pct: { value: null, reason: '' },
    opening_duel_win_pct: { value: null, reason: '' },
    early_death_pct: { value: null, reason: '' },
    untraded_death_pct: { value: null, reason: '' },
    clutch_win_pct: { value: null, reason: '' },
  };

  if (!demoEligible) {
    const reason = 'min_2_valid_demos';
    Object.keys(demoValues).forEach((k) => { demoValues[k].reason = reason; });
  } else {
    const kastCandidate = resolveNum(demoSrc.kastPct ?? demoSrc.kast_pct ?? demoSrc.avgKastPct, 1);
    if (kastCandidate !== null && kastCandidate >= 0 && kastCandidate <= 100) {
      demoValues.kast_pct.value = kastCandidate;
    } else {
      demoValues.kast_pct.reason = 'metric_unavailable';
    }

    const openK = demoSrc.openingKills != null ? num(demoSrc.openingKills) : null;
    const openD = demoSrc.openingDeaths != null ? num(demoSrc.openingDeaths) : null;
    const openAttempts = demoSrc.openingAttempts != null
      ? num(demoSrc.openingAttempts)
      : (openK != null && openD != null ? openK + openD : null);
    const openPctCandidate = openAttempts != null && openAttempts > 0 && openK != null
      ? roundRankValue((openK / openAttempts) * 100, 1)
      : resolveNum(demoSrc.openingWinPct ?? demoSrc.opening_duel_win_pct, 1);
    if (openPctCandidate !== null && (openAttempts === null || openAttempts >= 1)) {
      demoValues.opening_duel_win_pct.value = Math.max(0, Math.min(100, openPctCandidate));
    } else {
      demoValues.opening_duel_win_pct.reason = openAttempts === 0 ? 'zero_opening_duels' : 'metric_unavailable';
    }

    const earlyDeaths = demoSrc.earlyDeathsUnder20s != null ? num(demoSrc.earlyDeathsUnder20s) : null;
    const earlyTotalDeaths = demoSrc.earlyDeathDeathsTotal != null ? num(demoSrc.earlyDeathDeathsTotal) : (demoSrc.deathsTotal != null ? num(demoSrc.deathsTotal) : null);
    const earlyPctCandidate = (earlyDeaths != null && earlyTotalDeaths != null && earlyTotalDeaths > 0)
      ? roundRankValue((earlyDeaths / earlyTotalDeaths) * 100, 1)
      : resolveNum(demoSrc.earlyDeathPct ?? demoSrc.early_death_pct, 1);
    if (earlyPctCandidate !== null && (earlyTotalDeaths === null || earlyTotalDeaths >= 1)) {
      demoValues.early_death_pct.value = Math.max(0, Math.min(100, earlyPctCandidate));
    } else {
      demoValues.early_death_pct.reason = earlyTotalDeaths === 0 ? 'zero_deaths' : 'metric_unavailable';
    }

    const deathsTotal = demoSrc.deathsTotal != null ? num(demoSrc.deathsTotal) : null;
    const deathsTraded = demoSrc.deathsTraded != null ? num(demoSrc.deathsTraded) : null;
    const untradedCandidate = (deathsTotal != null && deathsTotal > 0 && deathsTraded != null)
      ? roundRankValue((Math.max(0, deathsTotal - deathsTraded) / deathsTotal) * 100, 1)
      : resolveNum(demoSrc.untradedDeathPct ?? demoSrc.untraded_death_pct, 1);
    if (untradedCandidate !== null && (deathsTotal === null || deathsTotal >= 1)) {
      demoValues.untraded_death_pct.value = Math.max(0, Math.min(100, untradedCandidate));
    } else {
      demoValues.untraded_death_pct.reason = deathsTotal === 0 ? 'zero_deaths' : 'metric_unavailable';
    }

    const clutchesWon = demoSrc.clutchesWon != null ? num(demoSrc.clutchesWon) : null;
    const clutchesFaced = demoSrc.clutchesFaced != null ? num(demoSrc.clutchesFaced) : null;
    if (clutchesFaced === null || clutchesFaced < 4) {
      demoValues.clutch_win_pct.reason = 'min_4_clutch_attempts';
    } else {
      const clutchPctCandidate = clutchesWon != null
        ? roundRankValue((clutchesWon / clutchesFaced) * 100, 1)
        : resolveNum(demoSrc.clutchWinPct ?? demoSrc.clutch_win_pct, 1);
      if (clutchPctCandidate !== null) {
        demoValues.clutch_win_pct.value = Math.max(0, Math.min(100, clutchPctCandidate));
      } else {
        demoValues.clutch_win_pct.reason = 'metric_unavailable';
      }
    }
  }

  const isPreliminaryScoreboard = totalMatches > 0 && totalMatches < 3;
  const eps = 1e-6;
  const metrics = [];

  for (const def of CS2_RANK_BENCHMARK_METRIC_DEFS) {
    const currentTierTarget = currentTargets[def.key];
    const nextTierTarget = nextTargets[def.key];
    let playerValue = null;
    let insufficientReason = '';

    if (def.source === 'scoreboard') {
      if (totalMatches <= 0) {
        insufficientReason = 'no_matches';
      } else {
        playerValue = scoreboardValues[def.key];
        if (playerValue === null) insufficientReason = 'metric_unavailable';
      }
    } else {
      playerValue = demoValues[def.key]?.value ?? null;
      if (playerValue === null) {
        insufficientReason = demoValues[def.key]?.reason || 'min_2_valid_demos';
      }
    }

    if (playerValue === null || !Number.isFinite(playerValue)) {
      metrics.push({
        key: def.key,
        unit: def.unit,
        polarity: def.polarity,
        source: def.source,
        playerValue: null,
        currentTierTarget,
        nextTierTarget,
        deltaCurrent: null,
        deltaNext: null,
        status: 'insufficient_data',
        insufficientReason: insufficientReason || 'insufficient_data',
      });
      continue;
    }

    const deltaCurrent = roundRankValue(playerValue - currentTierTarget, def.decimals);
    const deltaNext = roundRankValue(playerValue - nextTierTarget, def.decimals);
    const advantageCurrent = def.polarity === 'lower_better'
      ? (currentTierTarget - playerValue)
      : (playerValue - currentTierTarget);
    const advantageNext = def.polarity === 'lower_better'
      ? (nextTierTarget - playerValue)
      : (playerValue - nextTierTarget);

    let status = 'at_tier';
    if (!tierInfo.isTopTier && advantageNext >= -eps) {
      status = 'above_next_tier';
    } else if (advantageCurrent >= def.tolerance - eps) {
      status = 'above_tier';
    } else if (Math.abs(advantageCurrent) <= def.tolerance + eps) {
      status = 'at_tier';
    } else {
      status = 'below_tier';
    }

    const normalizedAdvantage = advantageCurrent / def.tolerance;
    const normalizedGapToNext = (def.polarity === 'lower_better'
      ? (playerValue - nextTierTarget)
      : (nextTierTarget - playerValue)) / def.tolerance;

    metrics.push({
      key: def.key,
      unit: def.unit,
      polarity: def.polarity,
      source: def.source,
      playerValue,
      currentTierTarget,
      nextTierTarget,
      deltaCurrent,
      deltaNext,
      status,
      ...(def.source === 'scoreboard' && isPreliminaryScoreboard ? { preliminarySample: true } : {}),
      _normAdv: normalizedAdvantage,
      _normGapNext: normalizedGapToNext,
    });
  }

  const evaluated = metrics.filter((m) => m.status !== 'insufficient_data');
  let metricsAboveNextTier = 0;
  let metricsAboveCurrent = 0;
  let metricsAtTier = 0;
  let metricsBelowCurrent = 0;

  let strongestVsRank = null;
  let strongestScore = -Infinity;
  let biggestGapToNextTier = null;
  let biggestGapScore = -Infinity;

  for (const m of evaluated) {
    if (m.status === 'above_next_tier') {
      metricsAboveNextTier += 1;
      metricsAboveCurrent += 1;
    } else if (m.status === 'above_tier') {
      metricsAboveCurrent += 1;
    } else if (m.status === 'at_tier') {
      metricsAtTier += 1;
    } else if (m.status === 'below_tier') {
      metricsBelowCurrent += 1;
    }

    if (m._normAdv > strongestScore && m._normAdv > 0) {
      strongestScore = m._normAdv;
      strongestVsRank = m.key;
    }
    if (m._normGapNext > biggestGapScore && m._normGapNext > 0) {
      biggestGapScore = m._normGapNext;
      biggestGapToNextTier = m.key;
    }
  }

  if (!strongestVsRank && evaluated.length) {
    const sortedBest = [...evaluated].sort((a, b) => b._normAdv - a._normAdv);
    if (sortedBest[0] && sortedBest[0].status !== 'below_tier') {
      strongestVsRank = sortedBest[0].key;
    }
  }

  const cleanMetrics = metrics.map((m) => {
    const copy = { ...m };
    delete copy._normAdv;
    delete copy._normGapNext;
    return copy;
  });

  let overallPace = 'insufficient_data';
  if (evaluated.length > 0) {
    if (!tierInfo.isTopTier && metricsAboveNextTier >= Math.ceil(evaluated.length * 0.6) && metricsBelowCurrent === 0) {
      overallPace = 'above_next_tier';
    } else if (metricsAboveCurrent > metricsBelowCurrent && metricsBelowCurrent <= Math.floor(evaluated.length / 3)) {
      overallPace = 'ready_for_next_tier';
    } else if (metricsBelowCurrent > metricsAboveCurrent) {
      overallPace = 'needs_work';
    } else {
      overallPace = 'on_pace';
    }
  }

  let confidence = 'insufficient';
  if (totalMatches >= 8 || validDemoMatches >= 4) confidence = 'high';
  else if (totalMatches >= 3 || validDemoMatches >= 2) confidence = 'medium';
  else if (totalMatches >= 1) confidence = 'preliminary';

  // Deterministic Aim Mechanics benchmark block (kept separate from the core 9-metric contract)
  const rawAimObj = (demoSummary && typeof demoSummary === 'object' && demoSummary.aimMechanics && typeof demoSummary.aimMechanics === 'object')
    ? demoSummary.aimMechanics
    : ((demoSrc && demoSrc.aimMechanics && typeof demoSrc.aimMechanics === 'object') ? demoSrc.aimMechanics : null);

  const pickAimNum = (candidates, decimals = 1, { min = null, max = null } = {}) => {
    for (const c of candidates) {
      if (c === null || c === undefined || c === '' || !Number.isFinite(Number(c))) continue;
      const n = Number(c);
      if (min !== null && n < min) continue;
      if (max !== null && n > max) continue;
      return roundRankValue(n, decimals);
    }
    return null;
  };

  const aimRawValues = {
    aim_rating: pickAimNum([rawAimObj?.aim_rating, rawAimObj?.aimRating, demoSrc?.aimRating, demoSrc?.aim_rating], 1, { min: 0, max: 100 }),
    time_to_damage_ms: pickAimNum([rawAimObj?.time_to_damage_ms, rawAimObj?.timeToDamageMs, demoSrc?.timeToDamageMs, demoSrc?.time_to_damage_ms], 0, { min: 1 }),
    counter_strafe_pct: pickAimNum([rawAimObj?.counter_strafe_pct, rawAimObj?.counterStrafePct, demoSrc?.counterStrafePct, demoSrc?.counter_strafe_pct], 1, { min: 0, max: 100 }),
    crosshair_placement_deg: pickAimNum([rawAimObj?.crosshair_placement_deg, rawAimObj?.crosshairPlacementDeg, demoSrc?.crosshairPlacementDeg, demoSrc?.crosshair_placement_deg], 1, { min: 0, max: 180 }),
  };

  const timeToFirstShotMs = pickAimNum(
    [rawAimObj?.time_to_first_shot_ms, rawAimObj?.timeToFirstShotMs, demoSrc?.timeToFirstShotMs, demoSrc?.time_to_first_shot_ms],
    0,
    { min: 0 }
  );
  const allowedTtdConf = new Set(['high', 'medium', 'low', 'unavailable']);
  const rawTtdConfidence = [rawAimObj?.ttd_confidence, rawAimObj?.ttdConfidence, demoSrc?.ttdConfidence, demoSrc?.ttd_confidence]
    .map((v) => String(v || '').trim().toLowerCase())
    .find((v) => allowedTtdConf.has(v)) || null;
  const ttdSourceBreakdown = [rawAimObj?.ttd_source_breakdown, rawAimObj?.ttdSourceBreakdown, demoSrc?.ttdSourceBreakdown, demoSrc?.ttd_source_breakdown]
    .find((v) => v && typeof v === 'object') || null;

  const hasAnyAimValue = Object.values(aimRawValues).some((v) => v !== null) || timeToFirstShotMs !== null;
  const explicitAimDemoCount = (() => {
    for (const c of [demoSrc?.demosWithAimMetrics, rawAimObj?.demos_with_aim_count, rawAimObj?.demosWithAimMetrics]) {
      if (c !== null && c !== undefined && c !== '' && Number.isFinite(Number(c))) {
        return Math.max(0, Math.round(Number(c)));
      }
    }
    return null;
  })();
  const demosWithAimMetrics = explicitAimDemoCount !== null
    ? explicitAimDemoCount
    : (hasAnyAimValue ? Math.max(1, validDemoMatches) : 0);
  const aimEligible = demosWithAimMetrics >= 1;
  const aimPreliminarySample = demosWithAimMetrics > 0 && demosWithAimMetrics < 2;
  const ttdConfidence = aimEligible ? rawTtdConfidence : null;

  const curAimTargets = CS2_AIM_BENCHMARKS[tierInfo.currentTierId] || CS2_AIM_BENCHMARKS.tier_3;
  const nextAimTargets = CS2_AIM_BENCHMARKS[tierInfo.nextTierId] || CS2_AIM_BENCHMARKS.tier_4;

  const aimMetricsRaw = [];
  for (const def of CS2_AIM_BENCHMARK_METRIC_DEFS) {
    const currentTierTarget = roundRankValue(curAimTargets[def.key], def.decimals);
    const nextTierTarget = roundRankValue(nextAimTargets[def.key], def.decimals);
    const ttdUnavailable = def.key === 'time_to_damage_ms' && ttdConfidence === 'unavailable';
    const playerValue = aimEligible && !ttdUnavailable ? aimRawValues[def.key] : null;
    const safeTtfs = ttdUnavailable ? null : timeToFirstShotMs;

    if (playerValue === null || !Number.isFinite(playerValue)) {
      aimMetricsRaw.push({
        key: def.key,
        unit: def.unit,
        polarity: def.polarity,
        source: def.source,
        playerValue: null,
        currentTierTarget,
        nextTierTarget,
        deltaCurrent: null,
        deltaNext: null,
        status: 'insufficient_data',
        insufficientReason: !aimEligible
          ? 'no_aim_demo_metrics'
          : (ttdUnavailable ? 'ttd_confidence_unavailable' : 'metric_unavailable'),
        ...(def.key === 'time_to_damage_ms' && ttdConfidence ? { ttdConfidence } : {}),
        ...(def.key === 'time_to_damage_ms' && aimEligible && safeTtfs !== null ? { timeToFirstShotMs: safeTtfs } : {}),
        ...(def.key === 'time_to_damage_ms' && aimEligible && ttdSourceBreakdown ? { ttdSourceBreakdown } : {}),
      });
      continue;
    }

    const deltaCurrent = roundRankValue(playerValue - currentTierTarget, def.decimals);
    const deltaNext = roundRankValue(playerValue - nextTierTarget, def.decimals);
    const advantageCurrent = def.polarity === 'lower_better'
      ? (currentTierTarget - playerValue)
      : (playerValue - currentTierTarget);
    const advantageNext = def.polarity === 'lower_better'
      ? (nextTierTarget - playerValue)
      : (playerValue - nextTierTarget);

    let status = 'at_tier';
    if (!tierInfo.isTopTier && advantageNext >= -eps) {
      status = 'above_next_tier';
    } else if (advantageCurrent >= def.tolerance - eps) {
      status = 'above_tier';
    } else if (Math.abs(advantageCurrent) <= def.tolerance + eps) {
      status = 'at_tier';
    } else {
      status = 'below_tier';
    }

    const normalizedAdvantage = advantageCurrent / def.tolerance;
    const normalizedGapToNext = (def.polarity === 'lower_better'
      ? (playerValue - nextTierTarget)
      : (nextTierTarget - playerValue)) / def.tolerance;

    aimMetricsRaw.push({
      key: def.key,
      unit: def.unit,
      polarity: def.polarity,
      source: def.source,
      playerValue,
      currentTierTarget,
      nextTierTarget,
      deltaCurrent,
      deltaNext,
      status,
      ...(aimPreliminarySample ? { preliminarySample: true } : {}),
      ...(def.key === 'time_to_damage_ms' && ttdConfidence ? { ttdConfidence } : {}),
      ...(def.key === 'time_to_damage_ms' && timeToFirstShotMs !== null ? { timeToFirstShotMs } : {}),
      ...(def.key === 'time_to_damage_ms' && ttdSourceBreakdown ? { ttdSourceBreakdown } : {}),
      _normAdv: normalizedAdvantage,
      _normGapNext: normalizedGapToNext,
    });
  }

  const evaluatedAim = aimMetricsRaw.filter((m) => (
    m.status !== 'insufficient_data'
    && !(m.key === 'time_to_damage_ms' && (ttdConfidence === 'low' || ttdConfidence === 'unavailable'))
  ));
  let strongestAimMetric = null;
  let strongestAimScore = -Infinity;
  let weakestAimMetric = null;
  let weakestAimScore = -Infinity;
  for (const m of evaluatedAim) {
    if (m._normAdv > strongestAimScore && m._normAdv > 0) {
      strongestAimScore = m._normAdv;
      strongestAimMetric = m.key;
    }
    if (m._normGapNext > weakestAimScore && m._normGapNext > 0) {
      weakestAimScore = m._normGapNext;
      weakestAimMetric = m.key;
    }
  }
  if (!strongestAimMetric && evaluatedAim.length) {
    const sortedBestAim = [...evaluatedAim].sort((a, b) => b._normAdv - a._normAdv);
    if (sortedBestAim[0] && sortedBestAim[0].status !== 'below_tier') {
      strongestAimMetric = sortedBestAim[0].key;
    }
  }
  const cleanAimMetrics = aimMetricsRaw.map((m) => {
    const copy = { ...m };
    delete copy._normAdv;
    delete copy._normGapNext;
    return copy;
  });

  return {
    contract: 'cs2-coach-rank-benchmark',
    version: '1.0.0',
    rankSystem: tierInfo.rankSystem,
    rankLabel: tierInfo.rankLabel,
    currentTierId: tierInfo.currentTierId,
    currentTierLabel: tierInfo.currentTierLabel,
    nextTierId: tierInfo.nextTierId,
    nextTierLabel: tierInfo.nextTierLabel,
    isTopTier: tierInfo.isTopTier,
    roleApplied: tierInfo.roleApplied,
    isDefaultFallbackTier: tierInfo.isDefaultFallbackTier,
    sample: {
      totalMatches,
      validDemoMatches,
      preliminaryScoreboard: isPreliminaryScoreboard,
      confidence,
    },
    summary: {
      overallPace,
      metricsTotal: cleanMetrics.length,
      metricsEvaluated: evaluated.length,
      metricsAboveNextTier,
      metricsAboveCurrent,
      metricsAtTier,
      metricsBelowCurrent,
      metricsInsufficient: cleanMetrics.length - evaluated.length,
      strongestVsRank,
      biggestGapToNextTier,
    },
    metrics: cleanMetrics,
    aimMechanics: {
      hasData: evaluatedAim.length > 0,
      demosWithAimMetrics,
      preliminarySample: aimPreliminarySample,
      evaluatedCount: evaluatedAim.length,
      totalCount: cleanAimMetrics.length,
      strongestAimMetric,
      weakestAimMetric,
      timeToFirstShotMs: aimEligible && ttdConfidence !== 'unavailable' ? timeToFirstShotMs : null,
      ttdConfidence,
      ttdSourceBreakdown: aimEligible ? ttdSourceBreakdown : null,
      metrics: cleanAimMetrics,
    },
  };
}
