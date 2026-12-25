/* AI Context — Personal Match Sanitizer, Multi-Match Trends & Group-vs-Personal Comparison */
import { normalizeServerLocale, tServer } from '../../locales/registry.js';
import { clean, num, scoreForMatchServer, isValidDriveFileId } from '../sheets-store.js';
import { normalizeDemoMapName } from '../demo-pipeline.js';
import { roundTrendValue, classifySampleConfidence } from '../map-advice.js';

export function sanitizePersonalMatchesInput(rawList) {
  if (!Array.isArray(rawList)) return [];
  const allowedModes = new Set(['competitive', 'premier', 'faceit', 'wingman', 'casual', 'other']);
  const allowedSources = new Set(['manual', 'ocr', 'demo']);
  const out = [];
  const seenIds = new Set();

  for (const item of rawList.slice(0, 100)) {
    if (!item || typeof item !== 'object') continue;
    const id = clean(item.id || '', 80);
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);

    let rawS1 = item.team1Score ?? item.score1;
    let rawS2 = item.team2Score ?? item.score2;
    if ((rawS1 === undefined || rawS1 === null) && (rawS2 === undefined || rawS2 === null) && typeof item.score === 'string') {
      const mScore = item.score.trim().match(/^(\d{1,2})\s*[-:]\s*(\d{1,2})$/);
      if (mScore) {
        rawS1 = Number(mScore[1]);
        rawS2 = Number(mScore[2]);
      }
    }
    const s1 = Math.max(0, Math.round(num(rawS1)));
    const s2 = Math.max(0, Math.round(num(rawS2)));
    const rawRoundCount = Number(item.roundCount ?? item.totalRounds);
    const roundCount = Number.isFinite(rawRoundCount) && rawRoundCount > 0
      ? Math.min(60, Math.max(1, Math.round(rawRoundCount)))
      : (s1 + s2 > 0 ? Math.min(60, s1 + s2) : 0);
    let result = clean(String(item.result || '').toUpperCase(), 4);
    if (!['W', 'L', 'T'].includes(result)) {
      result = s1 > s2 ? 'W' : s1 < s2 ? 'L' : 'T';
    }

    const stRaw = item.stats && typeof item.stats === 'object' ? item.stats : {};
    const stats = {
      kills: Math.max(0, Math.round(num(stRaw.kills))),
      deaths: Math.max(0, Math.round(num(stRaw.deaths))),
      assists: Math.max(0, Math.round(num(stRaw.assists))),
      hs: Math.max(0, Math.min(100, Math.round(num(stRaw.hs)))),
      damage: Math.max(0, Math.round(num(stRaw.damage))),
      adr: Math.max(0, Math.round(num(stRaw.adr) * 10) / 10),
      ef: Math.max(0, Math.round(num(stRaw.ef))),
      ud: Math.max(0, Math.round(num(stRaw.ud))),
      mvp: Math.max(0, Math.round(num(stRaw.mvp))),
    };

    const rawArch = item.demoArchive && typeof item.demoArchive === 'object' ? item.demoArchive : null;
    const ovId = rawArch ? clean(rawArch.overviewFileId || rawArch.matchFileId || '', 128) : '';
    const deepId = rawArch ? clean(rawArch.deepFileId || rawArch.rawFileId || '', 128) : '';
    const repId = rawArch ? clean(rawArch.reportFileId || '', 128) : '';
    const archFolderId = rawArch ? clean(rawArch.folderId || '', 128) : '';
    const demoArchive = (ovId && isValidDriveFileId(ovId)) || (deepId && isValidDriveFileId(deepId)) || archFolderId
      ? {
          folderId: isValidDriveFileId(archFolderId) ? archFolderId : '',
          folderName: clean(rawArch?.folderName || '', 120),
          overviewFileId: isValidDriveFileId(ovId) ? ovId : '',
          overviewFileName: clean(rawArch?.overviewFileName || '', 120),
          deepFileId: isValidDriveFileId(deepId) ? deepId : '',
          deepFileName: clean(rawArch?.deepFileName || '', 120),
          reportFileId: isValidDriveFileId(repId) ? repId : '',
          contractFormat: clean(rawArch?.contractFormat || 'cs2-ai-v1', 40),
        }
      : null;

    const mode = clean(item.mode || 'premier', 24);
    const source = clean(item.source || (demoArchive ? 'demo' : 'manual'), 16);
    out.push({
      id,
      date: clean(item.date || '', 40),
      mapName: clean(item.mapName || 'Unknown', 40) || 'Unknown',
      mode: allowedModes.has(mode) ? mode : 'premier',
      team1Score: s1,
      team2Score: s2,
      ...(roundCount > 0 ? { roundCount } : {}),
      result,
      source: allowedSources.has(source) ? source : (demoArchive ? 'demo' : 'manual'),
      myTeamSide: Number(item.myTeamSide) === 2 ? 2 : 1,
      stats,
      score10: Math.round(scoreForMatchServer(stats) * 100) / 100,
      notes: clean(item.notes || '', 260),
      demoArchive,
    });
  }

  out.sort((a, b) => new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime());
  return out;
}

export function evaluateTrendMetric({ recent, prior, higherIsBetter = true, flatThreshold = 0, decimals = 2, recentSample = 0, priorSample = 0, minPerWindow = 1, unit = '' }) {
  const rVal = roundTrendValue(recent, decimals);
  const pVal = roundTrendValue(prior, decimals);
  if (rVal == null || pVal == null || recentSample < minPerWindow || priorSample < minPerWindow) {
    return {
      status: 'insufficient_data',
      recent: rVal,
      prior: pVal,
      delta: null,
      trend: null,
      trend_code: null,
      unit,
      recent_sample: recentSample,
      prior_sample: priorSample,
    };
  }
  const rawDelta = roundTrendValue(rVal - pVal, decimals);
  const improvedDelta = higherIsBetter ? rawDelta : -rawDelta;
  let trend = 'ثابت';
  let trendCode = 'stable';
  if (Math.abs(rawDelta) >= flatThreshold) {
    if (improvedDelta > 0) {
      trend = 'بهبود';
      trendCode = 'improving';
    } else {
      trend = 'افت';
      trendCode = 'declining';
    }
  }
  return {
    status: 'available',
    recent: rVal,
    prior: pVal,
    delta: rawDelta,
    trend,
    trend_code: trendCode,
    unit,
    recent_sample: recentSample,
    prior_sample: priorSample,
  };
}

export function computeDemoWindowMetrics(demoList = []) {
  const sum = {
    openKills: 0,
    openDeaths: 0,
    untraded: 0,
    deathsTotal: 0,
    utilDamage: 0,
    rounds: 0,
    teamAndSelfBlinds: 0,
    totalBlinds: 0,
    reliableCount: 0,
  };
  (Array.isArray(demoList) ? demoList : []).forEach((d) => {
    if (!d) return;
    if (d.roundDerivedMetricsReliable === true) {
      sum.reliableCount += 1;
      if (d.openingKills != null && d.openingDeaths != null) {
        sum.openKills += num(d.openingKills);
        sum.openDeaths += num(d.openingDeaths);
      }
      if (d.untradedDeaths != null && d.deathsTotal != null) {
        sum.untraded += num(d.untradedDeaths);
        sum.deathsTotal += num(d.deathsTotal);
      }
    }
    if (d.utilityStatus !== 'unavailable' && d.utilDamage != null && num(d.rounds) > 0) {
      sum.utilDamage += num(d.utilDamage);
      sum.rounds += num(d.rounds);
    }
    if (d.enemyBlinds != null || d.teamBlinds != null || d.selfBlinds != null) {
      const eb = num(d.enemyBlinds);
      const tb = num(d.teamBlinds);
      const sb = num(d.selfBlinds);
      sum.teamAndSelfBlinds += tb + sb;
      sum.totalBlinds += eb + tb + sb;
    }
  });
  const openTotal = sum.openKills + sum.openDeaths;
  return {
    openingWinPct: openTotal > 0 ? (sum.openKills / openTotal) * 100 : null,
    openTotal,
    untradedDeathPct: sum.deathsTotal > 0 ? (sum.untraded / sum.deathsTotal) * 100 : null,
    deathsTotal: sum.deathsTotal,
    utilDamagePerRound: sum.rounds > 0 ? sum.utilDamage / sum.rounds : null,
    roundsTotal: sum.rounds,
    friendlyBlindPct: sum.totalBlinds > 0 ? (sum.teamAndSelfBlinds / sum.totalBlinds) * 100 : null,
    totalBlinds: sum.totalBlinds,
    reliableCount: sum.reliableCount,
  };
}

export function computeCoreWindowMetrics(matchList = []) {
  let kills = 0;
  let deaths = 0;
  let decided = 0;
  let wins = 0;
  let adrSum = 0;
  let adrCount = 0;
  let hsSum = 0;
  let hsCount = 0;
  let udSum = 0;
  let udCount = 0;
  let udNonZero = false;

  (Array.isArray(matchList) ? matchList : []).forEach((m) => {
    if (!m) return;
    kills += num(m.kills);
    deaths += num(m.deaths);
    if (m.won === true || m.won === false) {
      decided += 1;
      if (m.won === true) wins += 1;
    }
    if (m.adr != null && Number.isFinite(Number(m.adr)) && Number(m.adr) > 0) {
      adrSum += Number(m.adr);
      adrCount += 1;
    }
    if (m.hsPct != null && Number.isFinite(Number(m.hsPct)) && Number(m.hsPct) >= 0) {
      hsSum += Math.min(100, Number(m.hsPct));
      hsCount += 1;
    }
    if (m.ud != null && Number.isFinite(Number(m.ud)) && Number(m.ud) >= 0) {
      udSum += Number(m.ud);
      udCount += 1;
      if (Number(m.ud) > 0) udNonZero = true;
    }
  });

  return {
    games: matchList.length,
    kills,
    deaths,
    kd: deaths > 0 ? kills / deaths : null,
    winRatePct: decided > 0 ? (wins / decided) * 100 : null,
    decidedGames: decided,
    adrAvg: adrCount > 0 ? adrSum / adrCount : null,
    adrCount,
    hsPctAvg: hsCount > 0 ? hsSum / hsCount : null,
    hsCount,
    udPerGame: udCount > 0 && udNonZero ? udSum / udCount : null,
    udCount: udNonZero ? udCount : 0,
  };
}

export function computeMultiMatchTrends(matchEntries = [], options = {}) {
  const locale = normalizeServerLocale(options.locale) || 'fa';
  const sourceLabel = clean(options.sourceLabel || 'group', 24) || 'group';
  const windowSize = Math.max(3, Math.floor(num(options.windowSize) || 5));
  const minPerWindow = Math.max(2, Math.floor(num(options.minPerWindow) || 3));
  const demoRecordsRaw = Array.isArray(options.demoRecords) ? options.demoRecords : [];

  const sorted = (Array.isArray(matchEntries) ? matchEntries : [])
    .map((m, idx) => ({ m, idx, ts: m?.date ? new Date(m.date).getTime() : NaN }))
    .sort((a, b) => {
      const aValid = Number.isFinite(a.ts);
      const bValid = Number.isFinite(b.ts);
      if (aValid && bValid && a.ts !== b.ts) return a.ts - b.ts;
      return a.idx - b.idx;
    })
    .map((x) => x.m);

  const totalMatches = sorted.length;
  let coreStatus = 'insufficient_data';
  let compareSize = 0;
  let sampleQuality = 'low';
  let windowLabel = null;
  let recentMatches = [];
  let priorMatches = [];

  if (totalMatches >= windowSize * 2) {
    compareSize = windowSize;
    coreStatus = 'available';
    sampleQuality = 'high';
    windowLabel = `last_${compareSize}_vs_prior_${compareSize}`;
    recentMatches = sorted.slice(-compareSize);
    priorMatches = sorted.slice(-(compareSize * 2), -compareSize);
  } else if (totalMatches >= minPerWindow * 2) {
    compareSize = Math.floor(totalMatches / 2);
    coreStatus = 'limited';
    sampleQuality = 'moderate';
    windowLabel = `last_${compareSize}_vs_prior_${compareSize}`;
    recentMatches = sorted.slice(-compareSize);
    priorMatches = sorted.slice(-(compareSize * 2), -compareSize);
  }

  let metrics = null;
  const improvingMetrics = [];
  const decliningMetrics = [];
  let overallMomentum = null;

  if (compareSize > 0) {
    const rw = computeCoreWindowMetrics(recentMatches);
    const pw = computeCoreWindowMetrics(priorMatches);
    metrics = {
      kd: evaluateTrendMetric({
        recent: rw.kd,
        prior: pw.kd,
        higherIsBetter: true,
        flatThreshold: 0.08,
        decimals: 2,
        recentSample: rw.deaths,
        priorSample: pw.deaths,
        minPerWindow: 5,
        unit: 'ratio',
      }),
      adr: evaluateTrendMetric({
        recent: rw.adrAvg,
        prior: pw.adrAvg,
        higherIsBetter: true,
        flatThreshold: 4.0,
        decimals: 1,
        recentSample: rw.adrCount,
        priorSample: pw.adrCount,
        minPerWindow: minPerWindow,
        unit: 'per_round',
      }),
      hs_pct: evaluateTrendMetric({
        recent: rw.hsPctAvg,
        prior: pw.hsPctAvg,
        higherIsBetter: true,
        flatThreshold: 3.0,
        decimals: 1,
        recentSample: rw.hsCount,
        priorSample: pw.hsCount,
        minPerWindow: minPerWindow,
        unit: 'percent',
      }),
      win_rate_pct: evaluateTrendMetric({
        recent: rw.winRatePct,
        prior: pw.winRatePct,
        higherIsBetter: true,
        flatThreshold: 10.0,
        decimals: 1,
        recentSample: rw.decidedGames,
        priorSample: pw.decidedGames,
        minPerWindow: minPerWindow,
        unit: 'percent',
      }),
      utility_damage_per_game: evaluateTrendMetric({
        recent: rw.udPerGame,
        prior: pw.udPerGame,
        higherIsBetter: true,
        flatThreshold: 12.0,
        decimals: 1,
        recentSample: rw.udCount,
        priorSample: pw.udCount,
        minPerWindow: minPerWindow,
        unit: 'per_game',
      }),
    };

    Object.entries(metrics).forEach(([key, entry]) => {
      if (entry.status !== 'available') return;
      if (entry.trend_code === 'improving') improvingMetrics.push(key);
      else if (entry.trend_code === 'declining') decliningMetrics.push(key);
    });

    const validCoreEntries = Object.values(metrics).filter((e) => e.status === 'available');
    var overallMomentumCode = null;
    if (validCoreEntries.length >= 2) {
      const score = improvingMetrics.length - decliningMetrics.length;
      if (score >= 1) {
        overallMomentumCode = 'improving';
        overallMomentum = tServer(locale, 'momentumImproving');
      } else if (score <= -1) {
        overallMomentumCode = 'declining';
        overallMomentum = tServer(locale, 'momentumDeclining');
      } else {
        overallMomentumCode = 'steady';
        overallMomentum = tServer(locale, 'momentumSteady');
      }
    }
  }

  // Optional demo-backed tactical trends (never mixed with non-demo rows)
  let demoTrends = null;
  if (demoRecordsRaw.length >= 4) {
    const demoSorted = demoRecordsRaw
      .map((d, idx) => ({ d, idx, ts: d?.date ? new Date(d.date).getTime() : NaN }))
      .sort((a, b) => {
        const aValid = Number.isFinite(a.ts);
        const bValid = Number.isFinite(b.ts);
        if (aValid && bValid && a.ts !== b.ts) return a.ts - b.ts;
        return a.idx - b.idx;
      })
      .map((x) => x.d);
    const dSize = Math.min(windowSize, Math.floor(demoSorted.length / 2));
    const recentDemos = demoSorted.slice(-dSize);
    const priorDemos = demoSorted.slice(-(dSize * 2), -dSize);
    const rd = computeDemoWindowMetrics(recentDemos);
    const pd = computeDemoWindowMetrics(priorDemos);
    const dMetrics = {
      opening_duel_win_pct: evaluateTrendMetric({
        recent: rd.openingWinPct,
        prior: pd.openingWinPct,
        higherIsBetter: true,
        flatThreshold: 5.0,
        decimals: 1,
        recentSample: rd.openTotal,
        priorSample: pd.openTotal,
        minPerWindow: 4,
        unit: 'percent',
      }),
      untraded_death_pct: evaluateTrendMetric({
        recent: rd.untradedDeathPct,
        prior: pd.untradedDeathPct,
        higherIsBetter: false,
        flatThreshold: 5.0,
        decimals: 1,
        recentSample: rd.deathsTotal,
        priorSample: pd.deathsTotal,
        minPerWindow: 6,
        unit: 'percent',
      }),
      utility_damage_per_round: evaluateTrendMetric({
        recent: rd.utilDamagePerRound,
        prior: pd.utilDamagePerRound,
        higherIsBetter: true,
        flatThreshold: 1.5,
        decimals: 1,
        recentSample: rd.roundsTotal,
        priorSample: pd.roundsTotal,
        minPerWindow: 15,
        unit: 'damage_per_round',
      }),
      friendly_blind_pct: evaluateTrendMetric({
        recent: rd.friendlyBlindPct,
        prior: pd.friendlyBlindPct,
        higherIsBetter: false,
        flatThreshold: 6.0,
        decimals: 1,
        recentSample: rd.totalBlinds,
        priorSample: pd.totalBlinds,
        minPerWindow: 4,
        unit: 'percent',
      }),
    };
    const hasAnyDemoMetric = Object.values(dMetrics).some((e) => e.status === 'available');
    Object.entries(dMetrics).forEach(([key, entry]) => {
      if (entry.status !== 'available') return;
      if (entry.trend_code === 'improving') improvingMetrics.push(key);
      else if (entry.trend_code === 'declining') decliningMetrics.push(key);
    });
    demoTrends = {
      status: hasAnyDemoMetric ? (dSize >= 3 ? 'available' : 'limited') : 'insufficient_data',
      window_label: `last_${dSize}_vs_prior_${dSize}_demos`,
      demos_compared: dSize * 2,
      metrics: dMetrics,
    };
  }

  const insufficientReason = coreStatus === 'insufficient_data'
    ? tServer(locale, 'insufficientMatchesTrend', { min: minPerWindow * 2, total: totalMatches })
    : '';
  return {
    source: sourceLabel,
    status: coreStatus,
    sample_quality: sampleQuality,
    total_matches: totalMatches,
    window_label: windowLabel,
    recent_window_games: compareSize,
    prior_window_games: compareSize,
    ...(coreStatus === 'insufficient_data'
      ? {
          reason: insufficientReason,
          reason_fa: insufficientReason,
        }
      : {}),
    overall_momentum: overallMomentum,
    overall_momentum_code: typeof overallMomentumCode !== 'undefined' ? overallMomentumCode : null,
    improving_metrics: improvingMetrics,
    declining_metrics: decliningMetrics,
    metrics,
    has_demo_trends: Boolean(demoTrends && demoTrends.status !== 'insufficient_data'),
    ...(demoTrends ? { demo_trends: demoTrends } : {}),
  };
}

export function buildDualComparisonMetricRow({ key, labelFa, labelEn, locale = 'fa', groupVal, personalVal, higherIsBetter = true, flatThreshold = 0, decimals = 1, unit = '' }) {
  const isEn = normalizeServerLocale(locale) === 'en';
  const labelText = isEn ? (labelEn || labelFa) : labelFa;
  const gVal = groupVal == null || !Number.isFinite(Number(groupVal)) ? null : roundTrendValue(groupVal, decimals);
  const pVal = personalVal == null || !Number.isFinite(Number(personalVal)) ? null : roundTrendValue(personalVal, decimals);
  if (gVal === null || pVal === null) {
    return {
      metric: key,
      label: labelText,
      label_fa: labelText,
      group_5v5: gVal,
      personal_steam: pVal,
      delta_personal_minus_group: null,
      stronger_source: null,
      unit,
      status: 'unavailable',
    };
  }
  const delta = roundTrendValue(pVal - gVal, decimals);
  let strongerSource = null;
  if (higherIsBetter === true || higherIsBetter === false) {
    if (Math.abs(delta) < flatThreshold) {
      strongerSource = 'even';
    } else {
      const pBetter = higherIsBetter ? delta > 0 : delta < 0;
      strongerSource = pBetter ? 'personal' : 'group';
    }
  }
  return {
    metric: key,
    label: labelText,
    label_fa: labelText,
    group_5v5: gVal,
    personal_steam: pVal,
    delta_personal_minus_group: delta,
    stronger_source: strongerSource,
    unit,
    status: 'available',
  };
}

export function compareGroupVsPersonalProfiles(groupInput = null, personalInput = null, locale = 'fa') {
  const normLocale = normalizeServerLocale(locale) || 'fa';
  const isEn = normLocale === 'en';
  const gs = groupInput?.statsSummary || null;
  const ps = personalInput?.statsSummary || null;
  const gGames = num(gs?.games);
  const pGames = num(ps?.games);

  const noteText = isEn
    ? 'This comparison displays both records side by side without ever merging or summing matches, win rates, or medals between the 5v5 lobby and personal Steam matches.'
    : 'این مقایسه دو کارنامه را مجزا و کنار هم نمایش می‌دهد و هیچ آمار، نرخ برد یا مدالی را بین کلاب ۵v۵ و فضای استیم شخصی جمع نمی‌زند.';

  const baseMeta = {
    separate_sources_only: true,
    locale: normLocale,
    note: noteText,
    note_fa: noteText,
    group_games: gGames,
    personal_games: pGames,
  };

  if (!gs || !ps || gGames < 1 || pGames < 1) {
    const insReason = isEn
      ? (gGames < 1 && pGames < 1
          ? 'No matches are recorded in either source.'
          : gGames < 1
            ? 'At least one match in the 5v5 group lobby is required for comparison.'
            : 'At least one match in personal Steam workspace (CS2 Data) is required for comparison.')
      : (gGames < 1 && pGames < 1
          ? 'در هیچ‌کدام از دو منبع مسابقه‌ای ثبت نشده است.'
          : gGames < 1
            ? 'برای مقایسه، حداقل یک بازی در کلاب گروهی ۵v۵ لازم است.'
            : 'برای مقایسه، حداقل یک بازی در فضای استیم شخصی (CS2 Data) لازم است.');
    return {
      ...baseMeta,
      status: 'insufficient_data',
      comparison_confidence: 'none',
      reason: insReason,
      reason_fa: insReason,
      core_comparison: null,
      shared_maps_comparison: [],
      group_only_maps: [],
      personal_only_maps: [],
      demo_comparison: null,
      momentum_comparison: null,
      highlights: [],
      highlights_fa: [],
    };
  }

  const minGames = Math.min(gGames, pGames);
  const comparisonConfidence = classifySampleConfidence(minGames, { high: 10, medium: 5, min: 1 });

  const gKd = (gs.deaths !== undefined && num(gs.deaths) === 0) ? null : (gs.kd ?? null);
  const pKd = (ps.deaths !== undefined && num(ps.deaths) === 0) ? null : (ps.kd ?? null);
  const gWr = gs.winRatePct ?? gs.winRate ?? null;
  const pWr = ps.winRatePct ?? ps.winRate ?? null;
  const gRating = gs.avgScore ?? gs.avgRating ?? null;
  const pRating = ps.avgScore ?? ps.avgRating ?? null;
  const gAst = gs.assistsPerGame ?? (gGames > 0 && gs.assists != null ? num(gs.assists) / gGames : null);
  const pAst = ps.assistsPerGame ?? (pGames > 0 && ps.assists != null ? num(ps.assists) / pGames : null);
  const gEf = gs.efPerGame ?? (gGames > 0 && gs.ef != null ? num(gs.ef) / gGames : null);
  const pEf = ps.efPerGame ?? (pGames > 0 && ps.ef != null ? num(ps.ef) / pGames : null);
  const gUd = gs.udPerGame ?? (gGames > 0 && gs.ud != null ? num(gs.ud) / gGames : null);
  const pUd = ps.udPerGame ?? (pGames > 0 && ps.ud != null ? num(ps.ud) / pGames : null);

  const coreComparison = {
    games: buildDualComparisonMetricRow({ key: 'games', labelFa: 'تعداد بازی', labelEn: 'Matches Played', locale: normLocale, groupVal: gGames, personalVal: pGames, higherIsBetter: null, decimals: 0, unit: 'games' }),
    win_rate_pct: buildDualComparisonMetricRow({ key: 'win_rate_pct', labelFa: 'نرخ برد', labelEn: 'Win Rate', locale: normLocale, groupVal: gWr, personalVal: pWr, higherIsBetter: true, flatThreshold: 6, decimals: 1, unit: 'percent' }),
    kd: buildDualComparisonMetricRow({ key: 'kd', labelFa: 'نسبت K/D', labelEn: 'K/D Ratio', locale: normLocale, groupVal: gKd, personalVal: pKd, higherIsBetter: true, flatThreshold: 0.08, decimals: 2, unit: 'ratio' }),
    adr_avg: buildDualComparisonMetricRow({ key: 'adr_avg', labelFa: 'میانگین ADR', labelEn: 'Average ADR', locale: normLocale, groupVal: gs.adrAvg, personalVal: ps.adrAvg, higherIsBetter: true, flatThreshold: 4, decimals: 1, unit: 'per_round' }),
    hs_pct: buildDualComparisonMetricRow({ key: 'hs_pct', labelFa: 'درصد هدشات', labelEn: 'Headshot %', locale: normLocale, groupVal: gs.hsPct ?? gs.hsAvgPct, personalVal: ps.hsPct ?? ps.hsAvgPct, higherIsBetter: true, flatThreshold: 3, decimals: 1, unit: 'percent' }),
    avg_rating: buildDualComparisonMetricRow({ key: 'avg_rating', labelFa: 'میانگین امتیاز', labelEn: 'Average Rating', locale: normLocale, groupVal: gRating, personalVal: pRating, higherIsBetter: true, flatThreshold: 0.3, decimals: 1, unit: 'score_10' }),
    assists_per_game: buildDualComparisonMetricRow({ key: 'assists_per_game', labelFa: 'اسیست/بازی', labelEn: 'Assists / Match', locale: normLocale, groupVal: gAst, personalVal: pAst, higherIsBetter: true, flatThreshold: 0.8, decimals: 1, unit: 'per_game' }),
    ef_per_game: buildDualComparisonMetricRow({ key: 'ef_per_game', labelFa: 'فلش موفق/بازی', labelEn: 'Enemies Flashed / Match', locale: normLocale, groupVal: gEf, personalVal: pEf, higherIsBetter: true, flatThreshold: 0.8, decimals: 1, unit: 'per_game' }),
    ud_per_game: buildDualComparisonMetricRow({ key: 'ud_per_game', labelFa: 'دمیج یوتیلیتی/بازی', labelEn: 'Utility Damage / Match', locale: normLocale, groupVal: gUd, personalVal: pUd, higherIsBetter: true, flatThreshold: 12, decimals: 1, unit: 'per_game' }),
  };

  // Shared maps comparison (normalized names, never summed)
  const normalizeMapList = (list) => {
    const out = new Map();
    (Array.isArray(list) ? list : []).forEach((m) => {
      if (!m) return;
      const label = normalizeDemoMapName(m.mapName || m.map || '');
      if (!label) return;
      const key = label.toLowerCase();
      const g = num(m.games);
      const wr = m.winRatePct ?? m.winRate ?? (g > 0 && m.wins != null ? (num(m.wins) / g) * 100 : null);
      out.set(key, {
        map_name: label,
        games: g,
        win_rate_pct: wr == null ? null : roundTrendValue(wr, 1),
        kd: m.kd == null ? null : roundTrendValue(m.kd, 2),
        adr_avg: m.adrAvg == null ? null : roundTrendValue(m.adrAvg, 1),
        avg_rating: m.avgScore ?? m.avgRating ?? null,
        confidence: classifySampleConfidence(g, { high: 6, medium: 3, min: 1 }),
      });
    });
    return out;
  };

  const gMaps = normalizeMapList(groupInput?.mapBreakdown);
  const pMaps = normalizeMapList(personalInput?.mapBreakdown);
  const sharedMapsComparison = [];
  const groupOnlyMaps = [];
  const personalOnlyMaps = [];

  for (const [key, gRow] of gMaps.entries()) {
    if (pMaps.has(key)) {
      const pRow = pMaps.get(key);
      const bothReliable = gRow.games >= 2 && pRow.games >= 2;
      const kdDelta = gRow.kd != null && pRow.kd != null ? roundTrendValue(pRow.kd - gRow.kd, 2) : null;
      const adrDelta = gRow.adr_avg != null && pRow.adr_avg != null ? roundTrendValue(pRow.adr_avg - gRow.adr_avg, 1) : null;
      let strongerSource = null;
      if (bothReliable && kdDelta != null) {
        strongerSource = Math.abs(kdDelta) < 0.08 ? 'even' : (kdDelta > 0 ? 'personal' : 'group');
      }
      sharedMapsComparison.push({
        map_name: gRow.map_name,
        group_5v5: gRow,
        personal_steam: pRow,
        delta_kd_personal_minus_group: kdDelta,
        delta_adr_personal_minus_group: adrDelta,
        stronger_source: strongerSource,
        comparison_confidence: classifySampleConfidence(Math.min(gRow.games, pRow.games), { high: 5, medium: 3, min: 1 }),
      });
    } else {
      groupOnlyMaps.push(gRow.map_name);
    }
  }
  for (const [key, pRow] of pMaps.entries()) {
    if (!gMaps.has(key)) personalOnlyMaps.push(pRow.map_name);
  }
  sharedMapsComparison.sort((a, b) =>
    Math.min(b.group_5v5.games, b.personal_steam.games) - Math.min(a.group_5v5.games, a.personal_steam.games)
  );

  // Optional demo tactical comparison (only when BOTH sides have demo summaries)
  const gDemo = groupInput?.demoSummary || null;
  const pDemo = personalInput?.demoSummary || null;
  let demoComparison = null;
  if (gDemo && pDemo && num(gDemo.demosAnalyzedCount) > 0 && num(pDemo.demosAnalyzedCount) > 0) {
    demoComparison = {
      status: 'available',
      group_demos_count: num(gDemo.demosAnalyzedCount),
      personal_demos_count: num(pDemo.demosAnalyzedCount),
      metrics: {
        opening_win_pct: buildDualComparisonMetricRow({ key: 'opening_win_pct', labelFa: 'نرخ برد دوئل اول', labelEn: 'Opening Duel Win %', locale: normLocale, groupVal: gDemo.openingWinPct, personalVal: pDemo.openingWinPct, higherIsBetter: true, flatThreshold: 5, decimals: 1, unit: 'percent' }),
        untraded_death_pct: buildDualComparisonMetricRow({ key: 'untraded_death_pct', labelFa: 'مرگ بی‌ترید', labelEn: 'Untraded Death %', locale: normLocale, groupVal: gDemo.untradedDeathPct, personalVal: pDemo.untradedDeathPct, higherIsBetter: false, flatThreshold: 5, decimals: 1, unit: 'percent' }),
        friendly_blind_pct: buildDualComparisonMetricRow({ key: 'friendly_blind_pct', labelFa: 'فلش روی هم‌تیمی/خود', labelEn: 'Friendly/Self Blind %', locale: normLocale, groupVal: gDemo.flashDiscipline?.friendlyBlindPct, personalVal: pDemo.flashDiscipline?.friendlyBlindPct, higherIsBetter: false, flatThreshold: 6, decimals: 1, unit: 'percent' }),
        ct_adr: buildDualComparisonMetricRow({ key: 'ct_adr', labelFa: 'ADR در ساید CT', labelEn: 'CT Side ADR', locale: normLocale, groupVal: gDemo.ctSide?.adr, personalVal: pDemo.ctSide?.adr, higherIsBetter: true, flatThreshold: 5, decimals: 1, unit: 'per_round' }),
        t_adr: buildDualComparisonMetricRow({ key: 't_adr', labelFa: 'ADR در ساید T', labelEn: 'T Side ADR', locale: normLocale, groupVal: gDemo.tSide?.adr, personalVal: pDemo.tSide?.adr, higherIsBetter: true, flatThreshold: 5, decimals: 1, unit: 'per_round' }),
      },
    };
  }

  // Momentum comparison from independent multi-match trends
  const gMom = groupInput?.trends?.overall_momentum || null;
  const pMom = personalInput?.trends?.overall_momentum || null;
  const gMomCode = groupInput?.trends?.overall_momentum_code || (gMom === 'بهبود' || gMom === 'Improving' ? 'improving' : gMom === 'افت' || gMom === 'Declining' ? 'declining' : gMom ? 'steady' : null);
  const pMomCode = personalInput?.trends?.overall_momentum_code || (pMom === 'بهبود' || pMom === 'Improving' ? 'improving' : pMom === 'افت' || pMom === 'Declining' ? 'declining' : pMom ? 'steady' : null);
  let momentumComparison = null;
  if (groupInput?.trends || personalInput?.trends) {
    let alignment = null;
    if (gMomCode && pMomCode) {
      if (gMomCode === 'improving' && pMomCode === 'improving') alignment = 'both_improving';
      else if (gMomCode === 'declining' && pMomCode === 'declining') alignment = 'both_declining';
      else if (pMomCode === 'improving' && gMomCode !== 'improving') alignment = 'personal_trending_better';
      else if (gMomCode === 'improving' && pMomCode !== 'improving') alignment = 'group_trending_better';
      else alignment = 'mixed';
    }
    momentumComparison = {
      group_status: groupInput?.trends?.status || 'insufficient_data',
      group_momentum: gMom,
      group_momentum_code: gMomCode,
      personal_status: personalInput?.trends?.status || 'insufficient_data',
      personal_momentum: pMom,
      personal_momentum_code: pMomCode,
      alignment,
    };
  }

  // Concise deterministic highlights (strictly grounded in computed deltas)
  const highlightsList = [];
  if (coreComparison.kd.status === 'available' && coreComparison.kd.stronger_source && coreComparison.kd.stronger_source !== 'even') {
    if (isEn) {
      const srcLabel = coreComparison.kd.stronger_source === 'personal' ? 'Personal Steam' : '5v5 Lobby';
      highlightsList.push(`K/D ratio is higher in ${srcLabel} (${coreComparison.kd.group_5v5} in 5v5 Lobby vs ${coreComparison.kd.personal_steam} in Personal Steam).`);
    } else {
      const srcFa = coreComparison.kd.stronger_source === 'personal' ? 'استیم شخصی' : 'کلاب ۵v۵';
      highlightsList.push(`نسبت K/D در ${srcFa} بالاتر است (${coreComparison.kd.group_5v5} در کلاب ۵v۵ vs ${coreComparison.kd.personal_steam} در استیم شخصی).`);
    }
  }
  if (coreComparison.adr_avg.status === 'available' && coreComparison.adr_avg.stronger_source && coreComparison.adr_avg.stronger_source !== 'even') {
    if (isEn) {
      const srcLabel = coreComparison.adr_avg.stronger_source === 'personal' ? 'Personal Steam' : '5v5 Lobby';
      highlightsList.push(`Average ADR is higher in ${srcLabel} (${coreComparison.adr_avg.group_5v5} vs ${coreComparison.adr_avg.personal_steam}).`);
    } else {
      const srcFa = coreComparison.adr_avg.stronger_source === 'personal' ? 'استیم شخصی' : 'کلاب ۵v۵';
      highlightsList.push(`میانگین ADR در ${srcFa} بیشتر است (${coreComparison.adr_avg.group_5v5} در برابر ${coreComparison.adr_avg.personal_steam}).`);
    }
  }
  if (coreComparison.win_rate_pct.status === 'available' && coreComparison.win_rate_pct.stronger_source && coreComparison.win_rate_pct.stronger_source !== 'even') {
    if (isEn) {
      const srcLabel = coreComparison.win_rate_pct.stronger_source === 'personal' ? 'Personal Steam' : '5v5 Lobby';
      highlightsList.push(`Win rate is higher in ${srcLabel} (${coreComparison.win_rate_pct.group_5v5}% in ${gGames} group matches vs ${coreComparison.win_rate_pct.personal_steam}% in ${pGames} personal matches).`);
    } else {
      const srcFa = coreComparison.win_rate_pct.stronger_source === 'personal' ? 'استیم شخصی' : 'کلاب ۵v۵';
      highlightsList.push(`نرخ برد در ${srcFa} بالاتر است (${coreComparison.win_rate_pct.group_5v5}% در ${gGames} بازی گروهی vs ${coreComparison.win_rate_pct.personal_steam}% در ${pGames} بازی شخصی).`);
    }
  }
  if (sharedMapsComparison.length > 0) {
    const topShared = sharedMapsComparison[0];
    if (topShared.stronger_source && topShared.stronger_source !== 'even') {
      if (isEn) {
        const srcLabel = topShared.stronger_source === 'personal' ? 'Personal Steam' : '5v5 Lobby';
        highlightsList.push(`On shared map ${topShared.map_name}, performance was stronger in ${srcLabel} (K/D: ${topShared.group_5v5.kd ?? '—'} vs ${topShared.personal_steam.kd ?? '—'}).`);
      } else {
        const srcFa = topShared.stronger_source === 'personal' ? 'استیم شخصی' : 'کلاب ۵v۵';
        highlightsList.push(`در مپ مشترک ${topShared.map_name} عملکرد در ${srcFa} قوی‌تر بوده است (K/D: ${topShared.group_5v5.kd ?? '—'} vs ${topShared.personal_steam.kd ?? '—'}).`);
      }
    }
  }

  return {
    ...baseMeta,
    status: minGames >= 3 ? 'available' : 'limited',
    comparison_confidence: comparisonConfidence,
    core_comparison: coreComparison,
    shared_maps_comparison: sharedMapsComparison.slice(0, 7),
    group_only_maps: groupOnlyMaps.slice(0, 6),
    personal_only_maps: personalOnlyMaps.slice(0, 6),
    demo_comparison: demoComparison,
    momentum_comparison: momentumComparison,
    highlights: highlightsList.slice(0, 4),
    highlights_fa: highlightsList.slice(0, 4),
  };
}

