/* Sheets Store — Match/Weekly Medal Records, Personal Summary & Goal Evaluation */
import { normalizeServerLocale } from '../../locales/registry.js';
import {
  BAYES_PRIOR_WEEKLY_GAMES,
  bayesianRatio,
  bayesianShrink,
  clean,
  num,
  mvpVal,
  numOrNull,
  scoreForMatchServer,
} from './constants.js';

export function computeMatchMedalRecords(match, existingMedals = []) {
  if (!match || !match.id) return [];
  const stats = (Array.isArray(match.stats) ? match.stats : [])
    .filter((s) => s && s.playerId)
    .map((s) => {
      const kills = num(s.kills);
      const deaths = num(s.deaths);
      const hsVal = Math.min(100, num(s.hs));
      const ud = num(s.ud);
      const ef = num(s.ef);
      return {
        playerId: String(s.playerId),
        kills,
        deaths,
        assists: num(s.assists),
        hsVal,
        damage: num(s.damage),
        adr: num(s.adr),
        ud,
        ef,
        utilTotal: ud + ef,
        mvp: mvpVal(s.mvp),
        score: scoreForMatchServer(s),
      };
    });
  if (!stats.length) return [];

  const existingById = new Map(existingMedals.map((m) => [String(m.id), m]));
  const now = new Date().toISOString();
  const refLabel = `${clean(match.mapName, 60) || 'Match'} (${num(match.score1)}:${num(match.score2)})`;
  const refDate = String(match.date || now);
  const mkRecord = (medalKey, row, valueLabel) => {
    const id = `match:${match.id}:${medalKey}`;
    const prev = existingById.get(id);
    const awardedAt = prev && String(prev.playerId) === String(row.playerId) && prev.awardedAt ? prev.awardedAt : now;
    return {
      id,
      medalKey,
      scope: 'match',
      playerId: String(row.playerId),
      refId: String(match.id),
      refLabel,
      refDate,
      awardedAt,
      valueLabel,
    };
  };

  const records = [];
  const mvpWinner = [...stats].sort(
    (a, b) =>
      b.score - a.score ||
      b.mvp - a.mvp ||
      b.kills - a.kills ||
      b.adr - a.adr ||
      b.damage - a.damage ||
      a.deaths - b.deaths ||
      a.playerId.localeCompare(b.playerId)
  )[0];
  if (mvpWinner && mvpWinner.score > 0) {
    records.push(mkRecord('match_mvp', mvpWinner, `${mvpWinner.score.toFixed(1)}/10`));
  }

  const hsWinner = [...stats].sort(
    (a, b) =>
      b.hsVal - a.hsVal ||
      b.kills - a.kills ||
      b.score - a.score ||
      a.deaths - b.deaths ||
      a.playerId.localeCompare(b.playerId)
  )[0];
  if (hsWinner && hsWinner.hsVal > 0) {
    records.push(mkRecord('match_headshot_ace', hsWinner, `${Math.round(hsWinner.hsVal)}% HS`));
  }

  const utilWinner = [...stats].sort(
    (a, b) =>
      b.utilTotal - a.utilTotal ||
      b.ud - a.ud ||
      b.ef - a.ef ||
      b.assists - a.assists ||
      b.score - a.score ||
      a.playerId.localeCompare(b.playerId)
  )[0];
  if (utilWinner && utilWinner.utilTotal > 0) {
    records.push(mkRecord('utility_impact', utilWinner, `${utilWinner.utilTotal} (UD ${utilWinner.ud} + EF ${utilWinner.ef})`));
  }

  return records;
}

export function aggregateWeeklyStats(matches, teamFilter = '', opts = {}) {
  const priorGames = Number.isFinite(Number(opts.priorGames))
    ? Math.max(0, Number(opts.priorGames))
    : BAYES_PRIOR_WEEKLY_GAMES;
  const byPlayer = new Map();
  let totalGames = 0;
  let totalKills = 0;
  let totalDeaths = 0;
  let totalAssists = 0;
  let totalRating = 0;

  matches.forEach((m) => {
    const stats = Array.isArray(m.stats) ? m.stats : [];
    stats.forEach((s) => {
      if (!s || !s.playerId) return;
      if (teamFilter && String(s.teamId || '') !== String(teamFilter)) return;
      const pid = String(s.playerId);
      const cur = byPlayer.get(pid) || {
        playerId: pid,
        games: 0,
        kills: 0,
        deaths: 0,
        assists: 0,
        ef: 0,
        ud: 0,
        ratingSum: 0,
      };
      const k = num(s.kills);
      const d = num(s.deaths);
      const a = num(s.assists);
      const sc = scoreForMatchServer(s);
      cur.games += 1;
      cur.kills += k;
      cur.deaths += d;
      cur.assists += a;
      cur.ef += num(s.ef);
      cur.ud += num(s.ud);
      cur.ratingSum += sc;
      byPlayer.set(pid, cur);

      totalGames += 1;
      totalKills += k;
      totalDeaths += d;
      totalAssists += a;
      totalRating += sc;
    });
  });

  const muScore = totalGames > 0 ? totalRating / totalGames : 0;
  const muK = totalGames > 0 ? totalKills / totalGames : 0;
  const muD = totalGames > 0 ? totalDeaths / totalGames : 0;
  const muA = totalGames > 0 ? totalAssists / totalGames : 0;

  return Array.from(byPlayer.values()).map((a) => {
    const avgScoreRaw = a.games > 0 ? a.ratingSum / a.games : 0;
    const kdRaw = a.deaths > 0 ? a.kills / a.deaths : a.kills;
    const assistsPerGame = a.games > 0 ? a.assists / a.games : 0;
    const fairScore = bayesianShrink(a.ratingSum, a.games, muScore, priorGames);
    const fairKd = bayesianRatio(a.kills, a.deaths, a.games, muK, muD, priorGames);
    const fairAssistsPerGame = bayesianShrink(a.assists, a.games, muA, priorGames);
    const sampleWeightPct = a.games > 0 ? Math.round((a.games / (a.games + priorGames)) * 100) : 0;
    return {
      ...a,
      avgScoreRaw,
      kdRaw,
      assistsPerGame,
      fairScore,
      fairKd,
      fairAssistsPerGame,
      sampleWeightPct,
    };
  });
}

export function computeWeeklyMedalRecords(category, weekMatches, existingMedals = []) {
  if (!category || !category.id || !Array.isArray(weekMatches) || !weekMatches.length) return [];
  const existingById = new Map(existingMedals.map((m) => [String(m.id), m]));
  const now = new Date().toISOString();
  const latestMatchDate = weekMatches
    .map((m) => m.date)
    .filter(Boolean)
    .sort()
    .slice(-1)[0];
  const refDate = String(latestMatchDate || category.createdAt || now);
  const refLabel = clean(category.name, 80) || String(category.id);

  const mkRecord = (medalKey, row, valueLabel) => {
    const id = `weekly:${category.id}:${medalKey}`;
    const prev = existingById.get(id);
    const awardedAt = prev && String(prev.playerId) === String(row.playerId) && prev.awardedAt ? prev.awardedAt : now;
    return {
      id,
      medalKey,
      scope: 'weekly',
      playerId: String(row.playerId),
      refId: String(category.id),
      refLabel,
      refDate,
      awardedAt,
      valueLabel,
    };
  };

  const sortByFairScore = (list) =>
    [...list].sort(
      (a, b) =>
        b.fairScore - a.fairScore ||
        b.avgScoreRaw - a.avgScoreRaw ||
        b.games - a.games ||
        b.fairKd - a.fairKd ||
        b.kills - a.kills ||
        a.playerId.localeCompare(b.playerId)
    )[0];

  const records = [];
  const fartangMatches = weekMatches.filter(
    (m) => String(m?.team1Id || '') === 'team-fartang' || String(m?.team2Id || '') === 'team-fartang'
  );
  if (fartangMatches.length > 0) {
    const fartangWinner = sortByFairScore(aggregateWeeklyStats(fartangMatches, 'team-fartang'));
    if (fartangWinner && fartangWinner.avgScoreRaw > 0) {
      records.push(
        mkRecord(
          'fartang_weekly_mvp',
          fartangWinner,
          `${fartangWinner.fairScore.toFixed(1)}/10 (خام ${fartangWinner.avgScoreRaw.toFixed(1)} · ${fartangWinner.games} بازی)`
        )
      );
    }
  }

  const baharehMatches = weekMatches.filter(
    (m) => String(m?.team1Id || '') === 'team-bahare' || String(m?.team2Id || '') === 'team-bahare'
  );
  if (baharehMatches.length > 0) {
    const baharehWinner = sortByFairScore(aggregateWeeklyStats(baharehMatches, 'team-bahare'));
    if (baharehWinner && baharehWinner.avgScoreRaw > 0) {
      records.push(
        mkRecord(
          'bahare_weekly_mvp',
          baharehWinner,
          `${baharehWinner.fairScore.toFixed(1)}/10 (خام ${baharehWinner.avgScoreRaw.toFixed(1)} · ${baharehWinner.games} بازی)`
        )
      );
    }
  }

  const allAgg = aggregateWeeklyStats(weekMatches, '');
  const kdWinner = [...allAgg]
    .filter((a) => a.kills > 0)
    .sort(
      (a, b) =>
        b.fairKd - a.fairKd ||
        b.kdRaw - a.kdRaw ||
        b.kills - a.kills ||
        b.fairScore - a.fairScore ||
        b.games - a.games ||
        a.playerId.localeCompare(b.playerId)
    )[0];
  if (kdWinner && kdWinner.kills > 0) {
    records.push(
      mkRecord(
        'kd_specialist',
        kdWinner,
        `K/D ${kdWinner.fairKd.toFixed(2)} (خام ${kdWinner.kdRaw.toFixed(2)} · ${kdWinner.kills}/${kdWinner.deaths})`
      )
    );
  }

  const assistWinner = [...allAgg]
    .filter((a) => a.assists > 0)
    .sort(
      (a, b) =>
        b.fairAssistsPerGame - a.fairAssistsPerGame ||
        b.assistsPerGame - a.assistsPerGame ||
        b.assists - a.assists ||
        b.ef + b.ud - (a.ef + a.ud) ||
        b.fairScore - a.fairScore ||
        b.games - a.games ||
        a.playerId.localeCompare(b.playerId)
    )[0];
  if (assistWinner && assistWinner.assists > 0) {
    records.push(
      mkRecord(
        'assist_leader',
        assistWinner,
        `${assistWinner.fairAssistsPerGame.toFixed(1)} اسیست/بازی (${assistWinner.assists} کل · ${assistWinner.games} بازی)`
      )
    );
  }

  return records;
}

export function upsertMedalsScope(existingMedals, scope, refId, nextRecords) {
  const filtered = (Array.isArray(existingMedals) ? existingMedals : []).filter(
    (m) => !(String(m.scope) === String(scope) && String(m.refId) === String(refId))
  );
  return [...filtered, ...nextRecords];
}

export function sanitizePersonalSummaryPayload(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const games = Math.min(100000, Math.round(num(src.games)));
  const wins = Math.min(games, Math.round(num(src.wins)));
  const ties = Math.min(Math.max(0, games - wins), Math.round(num(src.ties)));
  const losses = src.losses != null ? Math.min(Math.max(0, games - wins), Math.round(num(src.losses))) : Math.max(0, games - wins - ties);
  const winRate = games > 0
    ? Math.min(100, Math.round((src.winRate != null ? num(src.winRate) : (wins / games) * 100)))
    : 0;
  const kills = Math.round(num(src.kills));
  const deaths = Math.round(num(src.deaths));
  const assists = Math.round(num(src.assists));
  const kd = src.kd != null
    ? Math.round(num(src.kd) * 100) / 100
    : Math.round((deaths > 0 ? kills / deaths : kills) * 100) / 100;

  const topMaps = (Array.isArray(src.topMaps) ? src.topMaps : []).slice(0, 6).map((m) => {
    const mg = Math.min(100000, Math.round(num(m?.games)));
    const mw = Math.min(mg, Math.round(num(m?.wins)));
    return {
      mapName: clean(m?.mapName, 40),
      games: mg,
      wins: mw,
      winRate: mg > 0 ? Math.min(100, Math.round(m?.winRate != null ? num(m.winRate) : (mw / mg) * 100)) : 0,
      kd: Math.round(num(m?.kd) * 100) / 100,
      adrAvg: Math.round(num(m?.adrAvg) * 10) / 10,
    };
  }).filter((m) => m.mapName && m.games > 0);

  const recentForm = (Array.isArray(src.recentForm) ? src.recentForm : []).slice(0, 10).map((r) => {
    const resRaw = String(r?.result || '').trim().toUpperCase();
    const result = ['W', 'L', 'T'].includes(resRaw) ? resRaw : 'L';
    return {
      result,
      mapName: clean(r?.mapName, 40),
      scoreline: clean(r?.scoreline, 16),
      kd: Math.round(num(r?.kd) * 100) / 100,
      adr: Math.round(num(r?.adr) * 10) / 10,
      date: clean(r?.date, 24),
    };
  }).filter((r) => r.mapName || r.scoreline);

  const modesBreakdown = (Array.isArray(src.modesBreakdown) ? src.modesBreakdown : []).slice(0, 6).map((mb) => ({
    mode: clean(mb?.mode, 32),
    games: Math.min(100000, Math.round(num(mb?.games))),
    winRate: Math.min(100, Math.round(num(mb?.winRate))),
  })).filter((mb) => mb.mode && mb.games > 0);

  return {
    games,
    wins,
    losses,
    ties,
    winRate,
    kills,
    deaths,
    assists,
    kd,
    adrAvg: Math.round(num(src.adrAvg) * 10) / 10,
    hsPct: Math.min(100, Math.round(num(src.hsPct))),
    ef: Math.round(num(src.ef)),
    ud: Math.round(num(src.ud)),
    mvp: Math.round(num(src.mvp)),
    avgScore: Math.min(10, Math.round(num(src.avgScore) * 10) / 10),
    favoriteMap: clean(src.favoriteMap, 40),
    topMaps,
    recentForm,
    modesBreakdown,
  };
}

export const GOAL_METRICS_CATALOG = {
  adr: { label: 'میانگین آسیب هر راند (ADR)', labelEn: 'Average Damage per Round (ADR)', unit: '', direction: 'higher', tol: 6 },
  kd: { label: 'نسبت K/D', labelEn: 'K/D Ratio', unit: '', direction: 'higher', tol: 0.12 },
  hs_pct: { label: 'درصد هدشات (HS%)', labelEn: 'Headshot Percentage (HS%)', unit: '%', direction: 'higher', tol: 5 },
  opening_win_pct: { label: 'درصد برد اپنینگ', labelEn: 'Opening Duel Win %', unit: '%', direction: 'higher', tol: 6 },
  untraded_death_pct: { label: 'درصد مرگ بدون ترید', labelEn: 'Untraded Death %', unit: '%', direction: 'lower', tol: 5 },
  early_death_pct: { label: 'مرگ زودهنگام زیر ۲۰ ثانیه (%)', labelEn: 'Early Death Under 20s (%)', unit: '%', direction: 'lower', tol: 5 },
  utility_damage_per_round: { label: 'دمیج یوتیلیتی هر راند', labelEn: 'Utility Damage per Round', unit: '', direction: 'higher', tol: 1.5 },
  friendly_blind_pct: { label: 'درصد فلش روی هم‌تیمی', labelEn: 'Friendly Blind %', unit: '%', direction: 'lower', tol: 5 },
  unused_utility_per_death: { label: 'نارنجکِ مانده هنگام مرگ', labelEn: 'Unused Utility per Death', unit: '', direction: 'lower', tol: 0.25 },
  clutch_win_pct: { label: 'درصد برد کلاچ', labelEn: 'Clutch Win %', unit: '%', direction: 'higher', tol: 8 },
  ef_per_game: { label: 'انمی فلش در بازی (EF)', labelEn: 'Enemies Flashed per Match (EF)', unit: '', direction: 'higher', tol: 1 },
  custom: { label: 'هدف سفارشی', labelEn: 'Custom Goal', unit: '', direction: 'higher', tol: 0 },
};

export function getGoalMetricLabel(metricKey, locale = 'fa') {
  const meta = GOAL_METRICS_CATALOG[metricKey] || GOAL_METRICS_CATALOG.custom;
  return normalizeServerLocale(locale) === 'en' ? (meta.labelEn || meta.label) : meta.label;
}

export function formatGoalValueForReason(val, unit = '') {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  const rounded = Math.round(Number(val) * 100) / 100;
  const txt = Number.isInteger(rounded) ? String(rounded) : String(Number(rounded.toFixed(2)));
  return unit ? `${txt}${unit}` : txt;
}

export function sanitizeGoalNumber(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  const clamped = Math.max(-10000, Math.min(100000, n));
  return Math.round(clamped * 100) / 100;
}

export function sanitizeNextMatchGoalPayload(raw, playerId = '', locale = 'fa') {
  if (!raw || typeof raw !== 'object') return null;
  const text = clean(raw.text || raw.title || '', 180);
  if (!text) return null;
  const rawMetric = String(raw.metricKey || raw.metric || 'custom').trim().toLowerCase();
  const metricKey = Object.prototype.hasOwnProperty.call(GOAL_METRICS_CATALOG, rawMetric) ? rawMetric : 'custom';
  const meta = GOAL_METRICS_CATALOG[metricKey];
  const source = ['group', 'personal', 'both'].includes(String(raw.source || '').trim())
    ? String(raw.source).trim()
    : 'group';
  const now = new Date().toISOString();
  const createdAt = clean(raw.createdAt, 40) || now;
  const updatedAt = clean(raw.updatedAt, 40) || now;
  const dateMatch = String(raw.date || createdAt).match(/^\d{4}-\d{2}-\d{2}/);
  const date = dateMatch ? dateMatch[0] : now.slice(0, 10);

  let evaluation = null;
  if (raw.evaluation && typeof raw.evaluation === 'object') {
    const evStatus = ['achieved', 'close', 'retry'].includes(String(raw.evaluation.status || ''))
      ? String(raw.evaluation.status)
      : '';
    if (evStatus) {
      evaluation = {
        status: evStatus,
        reason: clean(raw.evaluation.reason, 220),
        actualValue: sanitizeGoalNumber(raw.evaluation.actualValue),
        matchKey: clean(raw.evaluation.matchKey, 120),
        evaluatedAt: clean(raw.evaluation.evaluatedAt, 40) || now,
      };
    }
  }

  const normLocale = normalizeServerLocale(locale) || 'fa';
  return {
    id: clean(raw.id, 80) || `goal_${Date.now().toString(36)}`,
    playerId: clean(playerId || raw.playerId, 80),
    text,
    metricKey,
    metricLabel: metricKey !== 'custom'
      ? getGoalMetricLabel(metricKey, normLocale)
      : (clean(raw.metricLabel, 80) || getGoalMetricLabel(metricKey, normLocale)),
    unit: meta.unit,
    direction: meta.direction,
    baselineValue: sanitizeGoalNumber(raw.baselineValue),
    targetValue: sanitizeGoalNumber(raw.targetValue),
    source,
    baselineMatchCount: Math.max(0, Math.round(num(raw.baselineMatchCount))),
    baselineMatchKey: clean(raw.baselineMatchKey, 120),
    draftKey: clean(raw.draftKey, 120),
    planExcerpt: clean(raw.planExcerpt, 500),
    date,
    createdAt,
    updatedAt,
    evaluation,
  };
}

export function extractGoalMetricValueForMatch({ metricKey, playerStatRow = null, playerCoachingMetrics = null, matchSource = 'group' }) {
  const mk = String(metricKey || 'custom').trim().toLowerCase();
  if (!mk || mk === 'custom') return { available: false, actualValue: null, reason: 'custom_metric' };

  const st = playerStatRow && typeof playerStatRow === 'object' ? playerStatRow : null;
  const pm = playerCoachingMetrics && typeof playerCoachingMetrics === 'object' ? playerCoachingMetrics : null;
  const agg = pm?.agg || null;

  const rowKills = st?.kills != null ? numOrNull(st.kills) : null;
  const rowDeaths = st?.deaths != null ? numOrNull(st.deaths) : null;
  const kills = rowKills !== null ? rowKills : numOrNull(agg?.kills);
  const deaths = rowDeaths !== null ? rowDeaths : numOrNull(agg?.deaths);

  if (mk === 'adr') {
    const adrRow = st?.adr != null ? numOrNull(st.adr) : null;
    const adrDemo = numOrNull(agg?.adr);
    const val = adrRow !== null && adrRow > 0 ? adrRow : (adrDemo !== null && adrDemo > 0 ? adrDemo : null);
    return val !== null
      ? { available: true, actualValue: Math.round(val * 10) / 10 }
      : { available: false, actualValue: null, reason: 'metric_missing' };
  }

  if (mk === 'kd') {
    if (deaths !== null && deaths > 0 && kills !== null && kills >= 0) {
      return { available: true, actualValue: Math.round((kills / deaths) * 100) / 100 };
    }
    if (deaths === 0 && kills !== null && kills > 0) {
      return { available: true, actualValue: Math.round(kills * 100) / 100 };
    }
    return { available: false, actualValue: null, reason: 'zero_denominator' };
  }

  if (mk === 'hs_pct') {
    if (kills === null || kills <= 0) {
      return { available: false, actualValue: null, reason: 'zero_kills_denominator' };
    }
    const hsRaw = st?.hsPct != null ? numOrNull(st.hsPct) : (st?.hs != null ? numOrNull(st.hs) : numOrNull(agg?.hs_percent));
    if (hsRaw === null || hsRaw < 0 || hsRaw > 100) {
      return { available: false, actualValue: null, reason: 'metric_missing' };
    }
    return { available: true, actualValue: Math.round(hsRaw * 10) / 10 };
  }

  if (mk === 'ef_per_game') {
    if (pm?.flashAudit && pm.utilityAudit?.utilityStatus !== 'unavailable' && pm.flashAudit.enemyBlinds != null) {
      return { available: true, actualValue: Math.round(Number(pm.flashAudit.enemyBlinds) * 10) / 10 };
    }
    const efRow = st?.ef != null ? numOrNull(st.ef) : null;
    if (efRow === null || efRow < 0) return { available: false, actualValue: null, reason: 'metric_missing' };
    if (matchSource === 'personal' && efRow === 0) {
      return { available: false, actualValue: null, reason: 'personal_non_demo_ef_unreliable' };
    }
    if ((kills === null || kills === 0) && (deaths === null || deaths === 0) && efRow === 0) {
      return { available: false, actualValue: null, reason: 'empty_stat_row' };
    }
    return { available: true, actualValue: Math.round(efRow * 10) / 10 };
  }

  if (!pm) {
    return { available: false, actualValue: null, reason: 'requires_demo' };
  }

  if (mk === 'opening_win_pct') {
    const ok = numOrNull(pm.openingDuels?.kills);
    const od = numOrNull(pm.openingDuels?.deaths);
    if (ok === null || od === null || ok + od <= 0 || pm.openingDuels?.winPct == null) {
      return { available: false, actualValue: null, reason: 'no_opening_duels' };
    }
    return { available: true, actualValue: Math.round(Number(pm.openingDuels.winPct) * 10) / 10 };
  }

  if (mk === 'untraded_death_pct') {
    const dTot = numOrNull(pm.trades?.deathsTotal);
    if (dTot === null || dTot <= 0 || pm.trades?.untradedDeathPct == null) {
      return { available: false, actualValue: null, reason: 'zero_deaths_denominator' };
    }
    return { available: true, actualValue: Math.round(Number(pm.trades.untradedDeathPct) * 10) / 10 };
  }

  if (mk === 'early_death_pct') {
    const tac = pm.tacticalMetrics;
    const dDemo = numOrNull(agg?.deaths);
    if (!tac || tac.status === 'unavailable' || dDemo === null || dDemo <= 0) {
      return { available: false, actualValue: null, reason: 'early_death_unavailable' };
    }
    if (tac.early_deaths_under_20s != null) {
      return { available: true, actualValue: Math.round((Number(tac.early_deaths_under_20s) / dDemo) * 100) };
    }
    if (tac.early_death_pct != null) {
      return { available: true, actualValue: Math.round(Number(tac.early_death_pct) * 10) / 10 };
    }
    return { available: false, actualValue: null, reason: 'early_death_unavailable' };
  }

  if (mk === 'utility_damage_per_round') {
    const rounds = numOrNull(agg?.rounds_played);
    const uDmg = numOrNull(agg?.utility_damage);
    if (pm.utilityAudit?.utilityStatus === 'unavailable' || rounds === null || rounds <= 0 || uDmg === null) {
      return { available: false, actualValue: null, reason: 'utility_unavailable' };
    }
    return { available: true, actualValue: Math.round((uDmg / rounds) * 100) / 100 };
  }

  if (mk === 'friendly_blind_pct') {
    const fa = pm.flashAudit;
    if (pm.utilityAudit?.utilityStatus === 'unavailable' || !fa) {
      return { available: false, actualValue: null, reason: 'utility_unavailable' };
    }
    const tot = (numOrNull(fa.enemyBlinds) || 0) + (numOrNull(fa.teamBlinds) || 0) + (numOrNull(fa.selfBlinds) || 0);
    if (tot <= 0 || fa.friendlyBlindPct == null) {
      return { available: false, actualValue: null, reason: 'no_blinds_recorded' };
    }
    return { available: true, actualValue: Math.round(Number(fa.friendlyBlindPct) * 10) / 10 };
  }

  if (mk === 'unused_utility_per_death') {
    const unused = pm.utilityAudit?.unusedOnDeath;
    if (!unused || unused.status === 'unavailable' || !unused.deaths_checked || unused.deaths_checked <= 0 || unused.total_unused_count == null) {
      return { available: false, actualValue: null, reason: 'unused_util_unavailable' };
    }
    return { available: true, actualValue: Math.round((Number(unused.total_unused_count) / Number(unused.deaths_checked)) * 100) / 100 };
  }

  if (mk === 'clutch_win_pct') {
    const clutches = pm.tacticalMetrics?.clutches;
    if (!pm.tacticalMetrics || pm.tacticalMetrics.status === 'unavailable' || !clutches || !clutches.attempts || clutches.attempts <= 0 || clutches.win_pct == null) {
      return { available: false, actualValue: null, reason: 'no_clutch_attempts' };
    }
    return { available: true, actualValue: Math.round(Number(clutches.win_pct) * 10) / 10 };
  }

  return { available: false, actualValue: null, reason: 'unsupported_metric' };
}

export function evaluateSingleGoalAgainstMatch({
  goal,
  matchKey = '',
  mapLabel = '',
  playerStatRow = null,
  playerCoachingMetrics = null,
  matchSource = 'group',
  locale = 'fa',
}) {
  if (!goal || !goal.text) return { evaluated: false, skipReason: 'no_active_goal' };
  const mk = String(goal.metricKey || 'custom').trim().toLowerCase();
  if (mk === 'custom' || !Object.prototype.hasOwnProperty.call(GOAL_METRICS_CATALOG, mk)) {
    return { evaluated: false, skipReason: 'custom_metric' };
  }
  const cleanMatchKey = clean(matchKey, 120);
  if (cleanMatchKey && goal.baselineMatchKey && String(goal.baselineMatchKey) === cleanMatchKey) {
    return { evaluated: false, skipReason: 'same_as_baseline_match' };
  }
  if (cleanMatchKey && goal.evaluation?.matchKey && String(goal.evaluation.matchKey) === cleanMatchKey) {
    return { evaluated: false, skipReason: 'already_evaluated_match' };
  }

  const target = sanitizeGoalNumber(goal.targetValue);
  const baseline = sanitizeGoalNumber(goal.baselineValue);
  if (target === null && baseline === null) {
    return { evaluated: false, skipReason: 'missing_reference_value' };
  }

  const extracted = extractGoalMetricValueForMatch({
    metricKey: mk,
    playerStatRow,
    playerCoachingMetrics,
    matchSource,
  });
  if (!extracted.available || extracted.actualValue === null || !Number.isFinite(Number(extracted.actualValue))) {
    return { evaluated: false, skipReason: extracted.reason || 'metric_unavailable' };
  }

  const actual = Math.round(Number(extracted.actualValue) * 100) / 100;
  const meta = GOAL_METRICS_CATALOG[mk];
  const tol = Number(meta.tol || 0);
  const isHigherBetter = meta.direction !== 'lower';
  let status = 'retry';

  if (target !== null) {
    if (isHigherBetter) {
      if (actual >= target) status = 'achieved';
      else if (actual >= target - tol || (baseline !== null && target > baseline && actual > baseline && (actual - baseline) / (target - baseline) >= 0.65)) status = 'close';
      else status = 'retry';
    } else {
      if (actual <= target) status = 'achieved';
      else if (actual <= target + tol || (baseline !== null && target < baseline && actual < baseline && (baseline - actual) / (baseline - target) >= 0.65)) status = 'close';
      else status = 'retry';
    }
  } else {
    if (isHigherBetter) {
      if (actual > baseline) status = 'achieved';
      else if (actual >= baseline - tol * 0.5) status = 'close';
      else status = 'retry';
    } else {
      if (actual < baseline) status = 'achieved';
      else if (actual <= baseline + tol * 0.5) status = 'close';
      else status = 'retry';
    }
  }

  const cleanMap = clean(mapLabel, 40);
  const isEn = normalizeServerLocale(locale) === 'en';
  const actualTxt = formatGoalValueForReason(actual, meta.unit);
  const targetTxt = target !== null ? formatGoalValueForReason(target, meta.unit) : '';
  const baseTxt = baseline !== null ? formatGoalValueForReason(baseline, meta.unit) : '';

  let reason = '';
  if (isEn) {
    const ctxEn = cleanMap ? `On ${cleanMap}` : 'In your latest match';
    if (status === 'achieved') {
      reason = target !== null
        ? `${ctxEn}, you hit ${actualTxt} and achieved your target (${targetTxt}).`
        : `${ctxEn}, you reached ${actualTxt} and improved over your baseline (${baseTxt}).`;
    } else if (status === 'close') {
      reason = target !== null
        ? `${ctxEn}, you recorded ${actualTxt}, very close to your target (${targetTxt}).`
        : `${ctxEn}, you recorded ${actualTxt}, very close to your baseline (${baseTxt}).`;
    } else {
      reason = target !== null
        ? `${ctxEn}, you recorded ${actualTxt} (target: ${targetTxt}).`
        : `${ctxEn}, you recorded ${actualTxt} (previous baseline: ${baseTxt}).`;
    }
  } else {
    const ctxPrefix = cleanMap ? `در بازی ${cleanMap}` : 'در بازی جدید';
    if (status === 'achieved') {
      reason = target !== null
        ? `${ctxPrefix} به ${actualTxt} رسیدید و به هدف (${targetTxt}) دست یافتید.`
        : `${ctxPrefix} مقدار به ${actualTxt} رسید و نسبت به مبنای قبلی (${baseTxt}) بهبود یافت.`;
    } else if (status === 'close') {
      reason = target !== null
        ? `${ctxPrefix} مقدار ${actualTxt} ثبت شد که بسیار نزدیک به هدف ${targetTxt} بود.`
        : `${ctxPrefix} مقدار ${actualTxt} ثبت شد که بسیار نزدیک به مبنای ${baseTxt} بود.`;
    } else {
      reason = target !== null
        ? `${ctxPrefix} مقدار ${actualTxt} ثبت شد (هدف تعیین‌شده: ${targetTxt}).`
        : `${ctxPrefix} مقدار ${actualTxt} ثبت شد (مبنای قبلی: ${baseTxt}).`;
    }
  }

  return {
    evaluated: true,
    evaluation: {
      status,
      reason: clean(reason, 220),
      actualValue: actual,
      matchKey: cleanMatchKey,
      evaluatedAt: new Date().toISOString(),
    },
  };
}
