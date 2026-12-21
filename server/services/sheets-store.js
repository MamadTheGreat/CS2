/* CS2 Coach Shared Lobby Sheets & Drive Store (/server/services/sheets-store.js)
 * Owns Sheets schema/CRUD, Google Drive shared asset/demo helpers, in-memory fallback store,
 * sanitizePlayersWithAccounts (filtering fb_* & hiding linkedEmail/inviteTokenHash),
 * CS2L- invite code hashing & timing-safe verification, personal summaries, and player goals.
 */

import crypto from 'crypto';
import {
  DRIVE_FOLDER_ID,
  DRIVE_DEMO_FOLDER_ID,
  SHEETS_BASE,
  DRIVE_FILES_URL,
  DRIVE_UPLOAD_URL,
  DRIVE_DEMO_ROOT_NAME,
  TOKEN_URL,
  SERVICE_SCOPES,
} from '../config/env.js';
import {
  normalizeServerLocale,
  tServer,
} from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';
import {
  base64Url,
  normalizeUsername,
  canonicalUsername,
  validateUsernameFormat,
  hashPassword,
  verifyPassword,
  isSyntheticPublicUserId,
} from '../middleware/auth.js';

export const SHEET_TABS = {
  players: 'Players',
  teams: 'Teams',
  maps: 'Maps',
  categories: 'Categories',
  matches: 'Matches',
  rounds: 'Rounds',
  lobby: 'Lobby',
  medals: 'Medals',
  playerAccounts: 'PlayerAccounts',
  personalSummaries: 'PersonalSummaries',
  playerGoals: 'PlayerGoals',
  demoArchives: 'DemoArchives',
};

export const SHEET_HEADERS = {
  Players: ['id', 'name', 'teamId', 'image', 'createdAt'],
  Teams: ['id', 'name', 'tag', 'image', 'createdAt'],
  Maps: ['id', 'name', 'image', 'active', 'createdAt'],
  Categories: ['id', 'name', 'description', 'createdAt'],
  Matches: [
    'id',
    'date',
    'mapId',
    'mapName',
    'team1Id',
    'team1Name',
    'team2Id',
    'team2Name',
    'score1',
    'score2',
    'winnerId',
    'notes',
    'statsJson',
    'createdAt',
    'categoryId',
  ],
  Rounds: ['id', 'matchId', 'roundNo', 'winnerId', 'createdAt'],
  Lobby: ['id', 'stateJson', 'updatedAt'],
  Medals: ['id', 'medalKey', 'scope', 'playerId', 'refId', 'refLabel', 'refDate', 'awardedAt', 'valueLabel'],
  PlayerAccounts: ['playerId', 'username', 'passwordHash', 'updatedAt', 'mustChangePassword', 'linkedEmail', 'linkedAt', 'inviteTokenHash', 'inviteExpiresAt'],
  PersonalSummaries: ['playerId', 'enabled', 'summaryJson', 'updatedAt'],
  PlayerGoals: ['playerId', 'goalJson', 'updatedAt'],
  DemoArchives: [
    'id',
    'folderName',
    'folderId',
    'matchFileId',
    'matchFileName',
    'rawFileId',
    'rawFileName',
    'reportFileId',
    'siteMatchId',
    'mapName',
    'scoreSummary',
    'createdAt',
  ],
};

export const DEFAULT_TEAMS = [
  { id: 'team-fartang', name: 'فرتنگ / Fartang', tag: 'Fartang', image: '' },
  { id: 'team-bahare', name: 'بهاره / Bahare', tag: 'Bahare', image: '' },
];

export const DEFAULT_MAPS = [
  ['map-dust-ii', 'Dust II'],
  ['map-mirage', 'Mirage'],
  ['map-train', 'Train'],
  ['map-nuke', 'Nuke'],
  ['map-overpass', 'Overpass'],
  ['map-inferno', 'Inferno'],
  ['map-ancient', 'Ancient'],
  ['map-cache', 'Cache'],
  ['map-anubis', 'Anubis'],
].map(([id, name]) => ({
  id,
  name,
  image: id === 'map-cache' ? '/assets/aistudio/images_6c288211.jpeg' : '',
  active: true,
}));

export const BO3_MAP_NAMES = ['Mirage', 'Dust II', 'Inferno', 'Anubis', 'Nuke', 'Ancient', 'Cache'];

export function uid() {
  return crypto.randomUUID();
}

export function clean(value, max) {
  return String(value ?? '').trim().replace(/[<>]/g, '').slice(0, max);
}

export function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

export function mvpVal(val) {
  return val === true ? 1 : num(val);
}

export function numOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function scoreForMatchServer(stat) {
  const kills = num(stat?.kills);
  const deaths = num(stat?.deaths);
  const kd = deaths ? kills / deaths : kills;
  const hsPct = Math.min(100, num(stat?.hs));
  const assists = num(stat?.assists);
  const damage = num(stat?.damage);
  const adr = num(stat?.adr);
  const ud = num(stat?.ud);
  const mvp = mvpVal(stat?.mvp);
  const score =
    Math.min(kd / 2, 1) * 3 +
    Math.min(damage / 3000, 1) * 2.2 +
    Math.min(mvp / 5, 1) * 1.5 +
    Math.min(adr / 150, 1) * 1.2 +
    Math.min(assists / 10, 1) * 0.8 +
    Math.min(ud / 350, 1) * 0.8 +
    (hsPct / 100) * 0.5;
  return Math.round(score * 10) / 10;
}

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

export function aggregateWeeklyStats(matches, teamFilter = '') {
  const byPlayer = new Map();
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
      cur.games += 1;
      cur.kills += num(s.kills);
      cur.deaths += num(s.deaths);
      cur.assists += num(s.assists);
      cur.ef += num(s.ef);
      cur.ud += num(s.ud);
      cur.ratingSum += scoreForMatchServer(s);
      byPlayer.set(pid, cur);
    });
  });
  return Array.from(byPlayer.values()).map((a) => ({
    ...a,
    avgScoreRaw: a.games > 0 ? a.ratingSum / a.games : 0,
    kdRaw: a.deaths > 0 ? a.kills / a.deaths : a.kills,
  }));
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

  const sortByAvg = (list) =>
    [...list].sort(
      (a, b) =>
        b.avgScoreRaw - a.avgScoreRaw ||
        b.games - a.games ||
        b.kdRaw - a.kdRaw ||
        b.kills - a.kills ||
        a.playerId.localeCompare(b.playerId)
    )[0];

  const records = [];
  const fartangWinner = sortByAvg(aggregateWeeklyStats(weekMatches, 'team-fartang'));
  if (fartangWinner && fartangWinner.avgScoreRaw > 0) {
    records.push(
      mkRecord('fartang_weekly_mvp', fartangWinner, `${fartangWinner.avgScoreRaw.toFixed(1)}/10 (${fartangWinner.games} بازی)`)
    );
  }

  const baharehWinner = sortByAvg(aggregateWeeklyStats(weekMatches, 'team-bahare'));
  if (baharehWinner && baharehWinner.avgScoreRaw > 0) {
    records.push(
      mkRecord('bahare_weekly_mvp', baharehWinner, `${baharehWinner.avgScoreRaw.toFixed(1)}/10 (${baharehWinner.games} بازی)`)
    );
  }

  const allAgg = aggregateWeeklyStats(weekMatches, '');
  const kdWinner = [...allAgg].sort(
    (a, b) =>
      b.kdRaw - a.kdRaw ||
      b.kills - a.kills ||
      b.avgScoreRaw - a.avgScoreRaw ||
      b.games - a.games ||
      a.playerId.localeCompare(b.playerId)
  )[0];
  if (kdWinner && kdWinner.kills > 0) {
    records.push(mkRecord('kd_specialist', kdWinner, `K/D ${kdWinner.kdRaw.toFixed(2)} (${kdWinner.kills}/${kdWinner.deaths})`));
  }

  const assistWinner = [...allAgg].sort(
    (a, b) =>
      b.assists - a.assists ||
      b.ef + b.ud - (a.ef + a.ud) ||
      b.avgScoreRaw - a.avgScoreRaw ||
      b.games - a.games ||
      a.playerId.localeCompare(b.playerId)
  )[0];
  if (assistWinner && assistWinner.assists > 0) {
    records.push(mkRecord('assist_leader', assistWinner, `${assistWinner.assists} اسیست`));
  }

  return records;
}

export function upsertMedalsScope(existingMedals, scope, refId, nextRecords) {
  const filtered = (Array.isArray(existingMedals) ? existingMedals : []).filter(
    (m) => !(String(m.scope) === String(scope) && String(m.refId) === String(refId))
  );
  return [...filtered, ...nextRecords];
}

export function safeJson(str, fallback) {
  try {
    return JSON.parse(str || '');
  } catch {
    return fallback;
  }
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

export function normalizeLinkedEmail(raw) {
  const email = String(raw ?? '').trim().toLowerCase();
  if (!email || email.length > 254) return '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return '';
  return email;
}

export function canonicalInviteCode(raw) {
  return String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 32);
}

export function hashInviteCode(code) {
  const canon = canonicalInviteCode(code);
  if (!canon) return '';
  return crypto.createHash('sha256').update(`cs2-lobby-invite-v1:${canon}`).digest('hex');
}

export function generateLobbyInviteCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(16);
  const chars = [];
  for (let i = 0; i < 16; i++) {
    chars.push(alphabet[bytes[i] % alphabet.length]);
  }
  return `CS2L-${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}-${chars.slice(12, 16).join('')}`;
}

export function safeEqualHexDigest(hexA, hexB) {
  const a = String(hexA || '').trim().toLowerCase();
  const b = String(hexB || '').trim().toLowerCase();
  if (!a || !b || a.length !== b.length || a.length % 2 !== 0) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

export function isInviteActive(acc, nowMs = Date.now()) {
  const hash = String(acc?.inviteTokenHash || '').trim();
  const expRaw = String(acc?.inviteExpiresAt || '').trim();
  if (!hash || !expRaw) return false;
  const expMs = Date.parse(expRaw);
  return Number.isFinite(expMs) && expMs > nowMs;
}

export function buildAdminLobbyLinksView(players, accounts) {
  const nowMs = Date.now();
  const accMap = new Map();
  (Array.isArray(accounts) ? accounts : []).forEach((acc) => {
    const pid = String(acc?.playerId || '').trim();
    if (!pid || isSyntheticPublicUserId(pid)) return;
    accMap.set(pid, acc);
  });
  return (Array.isArray(players) ? players : [])
    .filter((p) => p && !isSyntheticPublicUserId(p.id))
    .map((p) => {
      const pid = String(p.id);
      const acc = accMap.get(pid) || null;
      const hasAccount = Boolean(acc?.username && acc?.passwordHash);
      const linkedEmail = normalizeLinkedEmail(acc?.linkedEmail || '');
      const hasActiveInvite = isInviteActive(acc, nowMs);
      return {
        playerId: pid,
        name: clean(p.name, 60),
        teamId: String(p.teamId || ''),
        username: hasAccount ? normalizeUsername(acc.username) : '',
        hasAccount,
        linkedEmail,
        linkedAt: linkedEmail ? String(acc?.linkedAt || '') : '',
        hasActiveInvite,
        inviteExpiresAt: hasActiveInvite ? String(acc?.inviteExpiresAt || '') : '',
      };
    });
}

export function sanitizePlayersWithAccounts(rawPlayers, rawAccounts, rawPersonalSummaries = [], rawPlayerGoals = []) {
  const accMap = new Map();
  (Array.isArray(rawAccounts) ? rawAccounts : []).forEach((acc) => {
    const pid = String(acc?.playerId || '');
    if (!pid || isSyntheticPublicUserId(pid)) return;
    const username = normalizeUsername(acc?.username);
    const hasHash = Boolean(acc?.passwordHash);
    if (pid && username && hasHash) {
      accMap.set(pid, {
        username,
        hasAccount: true,
        hasLinkedEmail: Boolean(normalizeLinkedEmail(acc?.linkedEmail || '')),
      });
    }
  });
  const summaryMap = new Map();
  (Array.isArray(rawPersonalSummaries) ? rawPersonalSummaries : []).forEach((row) => {
    const pid = String(row?.playerId || '');
    const enabled = row?.enabled === true || String(row?.enabled || '').toLowerCase() === 'true';
    if (!pid || !enabled || isSyntheticPublicUserId(pid)) return;
    const rawObj = row?.summary && typeof row.summary === 'object'
      ? row.summary
      : safeJson(row?.summaryJson, null);
    if (!rawObj || typeof rawObj !== 'object') return;
    summaryMap.set(pid, {
      enabled: true,
      updatedAt: String(row?.updatedAt || ''),
      summary: sanitizePersonalSummaryPayload(rawObj),
    });
  });
  const goalMap = new Map();
  (Array.isArray(rawPlayerGoals) ? rawPlayerGoals : []).forEach((row) => {
    const pid = String(row?.playerId || '');
    if (!pid || isSyntheticPublicUserId(pid)) return;
    const rawGoal = row?.goal && typeof row.goal === 'object'
      ? row.goal
      : safeJson(row?.goalJson, null);
    const sanitized = sanitizeNextMatchGoalPayload(rawGoal, pid);
    if (sanitized) {
      goalMap.set(pid, sanitized);
    }
  });
  return (Array.isArray(rawPlayers) ? rawPlayers : [])
    .filter((p) => p && !isSyntheticPublicUserId(p.id))
    .map((p) => {
      const pid = String(p.id);
      const info = accMap.get(pid);
      return {
        ...p,
        username: info?.username || '',
        hasAccount: Boolean(info?.hasAccount),
        hasLinkedEmail: Boolean(info?.hasLinkedEmail),
        personalSummary: summaryMap.get(pid) || null,
        nextMatchGoal: goalMap.get(pid) || null,
      };
    });
}

export function getServiceAccountCreds() {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.client_email && parsed?.private_key) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

let cachedServiceToken = { token: null, expiresAt: 0 };

export async function getServiceAccessToken() {
  const creds = getServiceAccountCreds();
  if (!creds) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (cachedServiceToken.token && cachedServiceToken.expiresAt > nowSec + 60) {
    return cachedServiceToken.token;
  }

  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64Url(
    JSON.stringify({
      iss: creds.client_email,
      scope: SERVICE_SCOPES,
      aud: TOKEN_URL,
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const unsigned = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  const signature = base64Url(signer.sign(creds.private_key));
  const assertion = `${unsigned}.${signature}`;

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw createError(`خطا در احراز هویت سرویس‌اکانت گوگل: ${text || res.status}`, 500);
  }
  const data = await res.json();
  cachedServiceToken = {
    token: data.access_token,
    expiresAt: nowSec + (Number(data.expires_in) || 3600),
  };
  return cachedServiceToken.token;
}

export async function googleApiFetch(url, token, options = {}, serviceName = 'Google Workspace') {
  const headers = {
    Authorization: `Bearer ${token}`,
    ...(options.headers || {}),
  };
  const res = await fetch(url, { ...options, headers });
  if (!res.ok) {
    let detail = '';
    let driveReason = '';
    try {
      const json = await res.json();
      detail = json?.error?.message || '';
      driveReason = json?.error?.errors?.[0]?.reason || json?.error?.status || '';
    } catch {
      detail = await res.text().catch(() => '');
    }
    const err = createError(detail || `خطا در ارتباط با ${serviceName}`, res.status);
    err.driveReason = driveReason;
    err.rawDetail = detail;
    throw err;
  }
  if (res.status === 204) return null;
  return res.json();
}

export function sheetsFetch(token, suffix, options = {}) {
  return googleApiFetch(
    `${SHEETS_BASE}${suffix}`,
    token,
    {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    },
    'Google Sheets'
  );
}

export function validateImageDataUrl(dataUrl) {
  if (!dataUrl) return '';
  if (typeof dataUrl === 'string' && /^https?:\/\//i.test(dataUrl)) {
    return dataUrl;
  }
  if (
    typeof dataUrl !== 'string' ||
    dataUrl.length > 2200000 ||
    !/^data:image\/(png|jpeg|webp|gif);base64,/.test(dataUrl)
  ) {
    throw createError('تصویر معتبر نیست یا حجم آن زیاد است (حداکثر حدود ۱.۵ مگابایت).', 400);
  }
  return dataUrl;
}

export async function uploadImageToDrive(token, dataUrl) {
  const valid = validateImageDataUrl(dataUrl);
  if (!valid || /^https?:\/\//i.test(valid)) return valid;

  const parts = valid.split(',');
  const mimeMatch = parts[0].match(/data:(.*);base64/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const ext = mime.split('/')[1] === 'jpeg' ? 'jpg' : mime.split('/')[1] || 'png';
  const bytes = Buffer.from(parts[1], 'base64');

  const boundary = `-------cs2lobby-${uid()}`;
  const metadata = JSON.stringify({
    name: `cs2-${uid()}.${ext}`,
    parents: [DRIVE_FOLDER_ID],
  });

  const prefix = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`,
    'utf8'
  );
  const suffix = Buffer.from(`\r\n--${boundary}--`, 'utf8');
  const body = Buffer.concat([prefix, bytes, suffix]);

  const uploaded = await googleApiFetch(
    `${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=id,name,webViewLink`,
    token,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    },
    'Google Drive'
  );

  return `https://drive.google.com/thumbnail?id=${uploaded.id}&sz=w400`;
}

export function sanitizeDriveFolderName(value) {
  const s = String(value ?? '')
    .replace(/[\u0000-\u001F\u007F<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^\.+|\.+$/g, '')
    .trim()
    .slice(0, 80);
  if (!s || s.length < 2) {
    throw createError('نام پوشه گوگل درایو باید حداقل ۲ کاراکتر معتبر داشته باشد.', 400);
  }
  return s;
}

export function escapeDriveQueryValue(str) {
  return String(str ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export async function findOrCreateDriveFolder(token, folderName, parentId) {
  const safeName = sanitizeDriveFolderName(folderName);
  const q = `name = '${escapeDriveQueryValue(safeName)}' and '${escapeDriveQueryValue(parentId)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const searchRes = await googleApiFetch(
    `${DRIVE_FILES_URL}?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=5&supportsAllDrives=true&includeItemsFromAllDrives=true`,
    token,
    { method: 'GET' },
    'Google Drive'
  );
  if (Array.isArray(searchRes?.files) && searchRes.files.length) {
    return searchRes.files[0].id;
  }
  const created = await googleApiFetch(
    `${DRIVE_FILES_URL}?fields=id,name&supportsAllDrives=true`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: safeName,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentId],
      }),
    },
    'Google Drive'
  );
  return created.id;
}

export function formatMatchFolderWithId(baseName, tagId) {
  const stripped = String(baseName || '')
    .replace(/\s*\(\d{3,6}\)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'CS2 Match';
  const scoreMatch = stripped.match(/^(.+?)\s+(\d+\s*[-:]\s*\d+(?:\s*[^]*)?)$/);
  if (scoreMatch) {
    const mapPart = scoreMatch[1].trim().slice(0, 56);
    const scorePart = scoreMatch[2].trim().replace(/\s+/g, ' ').slice(0, 18);
    return `${mapPart} (${tagId}) ${scorePart}`.trim();
  }
  return `${stripped.slice(0, 70)} (${tagId})`.trim();
}

export async function createUniqueMatchDriveFolder(token, folderName, parentId) {
  const baseName = sanitizeDriveFolderName(folderName);
  const existingNames = [];
  let pageToken = '';
  const q = `'${escapeDriveQueryValue(parentId)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  for (let page = 0; page < 10; page++) {
    const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
    const res = await googleApiFetch(
      `${DRIVE_FILES_URL}?q=${encodeURIComponent(q)}&fields=nextPageToken,files(id,name)&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true${tokenParam}`,
      token,
      { method: 'GET' },
      'Google Drive'
    );
    const files = Array.isArray(res?.files) ? res.files : [];
    for (const f of files) {
      if (f?.name) existingNames.push(String(f.name).trim());
    }
    pageToken = String(res?.nextPageToken || '').trim();
    if (!pageToken) break;
  }

  const taken = new Set(existingNames.map((n) => n.toLowerCase()));
  const usedIds = new Set();
  for (const n of existingNames) {
    const m = n.match(/\((\d{3,6})\)/);
    if (m) usedIds.add(m[1]);
  }

  const existingTagMatch = baseName.match(/\((\d{3,6})\)/);
  let finalName = '';
  if (existingTagMatch && !usedIds.has(existingTagMatch[1]) && !taken.has(baseName.toLowerCase())) {
    finalName = baseName;
  } else {
    for (let i = 0; i < 64; i++) {
      const id = String(1000 + Math.floor(Math.random() * 9000));
      if (usedIds.has(id)) continue;
      usedIds.add(id);
      const candidate = formatMatchFolderWithId(baseName, id);
      if (!taken.has(candidate.toLowerCase())) {
        finalName = candidate;
        break;
      }
    }
    if (!finalName) {
      for (let n = 1000; n <= 99999; n++) {
        const id = String(n);
        if (usedIds.has(id)) continue;
        const candidate = formatMatchFolderWithId(baseName, id);
        if (!taken.has(candidate.toLowerCase())) {
          finalName = candidate;
          break;
        }
      }
    }
    if (!finalName) {
      finalName = formatMatchFolderWithId(baseName, String(Date.now()).slice(-6));
    }
  }

  const created = await googleApiFetch(
    `${DRIVE_FILES_URL}?fields=id,name&supportsAllDrives=true`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: finalName,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentId],
      }),
    },
    'Google Drive'
  );
  return { id: created.id, name: created.name || finalName };
}

export async function uploadJsonToDrive(token, { fileName, jsonData, parentId }) {
  const text = typeof jsonData === 'string' ? jsonData : JSON.stringify(jsonData);
  const bytes = Buffer.from(text, 'utf8');
  const metadata = JSON.stringify({
    name: fileName,
    parents: [parentId],
    mimeType: 'application/json',
  });

  if (bytes.length < 5 * 1024 * 1024) {
    const boundary = `-------cs2demo-${uid()}`;
    const prefix = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
      'utf8'
    );
    const suffix = Buffer.from(`\r\n--${boundary}--`, 'utf8');
    const body = Buffer.concat([prefix, bytes, suffix]);

    const res = await fetch(
      `${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=id,name,webViewLink&supportsAllDrives=true`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      }
    );
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      let parsedErr = null;
      try { parsedErr = errText ? JSON.parse(errText) : null; } catch {}
      const msg = parsedErr?.error?.message || errText || String(res.status);
      const e = createError(`خطا در آپلود فایل ${fileName} به گوگل درایو: ${msg}`, res.status);
      e.driveReason = parsedErr?.error?.errors?.[0]?.reason || parsedErr?.error?.status || '';
      e.rawDetail = errText;
      throw e;
    }
    return res.json();
  }

  const initRes = await fetch(
    `${DRIVE_UPLOAD_URL}?uploadType=resumable&fields=id,name,webViewLink&supportsAllDrives=true`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': 'application/json',
        'X-Upload-Content-Length': String(bytes.length),
      },
      body: metadata,
    }
  );
  if (!initRes.ok) {
    const errText = await initRes.text().catch(() => '');
    let parsedErr = null;
    try { parsedErr = errText ? JSON.parse(errText) : null; } catch {}
    const msg = parsedErr?.error?.message || errText || String(initRes.status);
    const e = createError(`خطا در شروع آپلود فایل ${fileName} به گوگل درایو: ${msg}`, initRes.status);
    e.driveReason = parsedErr?.error?.errors?.[0]?.reason || parsedErr?.error?.status || '';
    e.rawDetail = errText;
    throw e;
  }
  const uploadUrl = initRes.headers.get('location');
  if (!uploadUrl) {
    throw createError(`آدرس آپلود گوگل درایو برای ${fileName} دریافت نشد.`, 500);
  }

  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': String(bytes.length),
    },
    body: bytes,
  });
  if (!putRes.ok) {
    const errText = await putRes.text().catch(() => '');
    let parsedErr = null;
    try { parsedErr = errText ? JSON.parse(errText) : null; } catch {}
    const msg = parsedErr?.error?.message || errText || String(putRes.status);
    const e = createError(`خطا در ذخیره فایل ${fileName} در گوگل درایو: ${msg}`, putRes.status);
    e.driveReason = parsedErr?.error?.errors?.[0]?.reason || parsedErr?.error?.status || '';
    e.rawDetail = errText;
    throw e;
  }
  return putRes.json();
}

const demoDriveJsonCache = new Map();
let driveDemoIndexCache = { items: null, at: 0 };

export function invalidateDemoCaches() {
  driveDemoIndexCache = { items: null, at: 0 };
  demoDriveJsonCache.clear();
}

export async function downloadDriveJsonFile(token, fileId) {
  if (!fileId) return null;
  const localFile = memoryStore.localDemoFiles?.get(String(fileId));
  if (localFile) return localFile;
  if (!token) return null;

  const cached = demoDriveJsonCache.get(String(fileId));
  if (cached && Date.now() - cached.at < 15 * 60_000) {
    return cached.data;
  }

  const res = await fetch(
    `${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw createError(`خطا در خواندن فایل دمو از گوگل درایو: ${errText || res.status}`, res.status);
  }
  const parsed = await res.json();
  if (demoDriveJsonCache.size >= 24) {
    const oldestKey = demoDriveJsonCache.keys().next().value;
    if (oldestKey) demoDriveJsonCache.delete(oldestKey);
  }
  demoDriveJsonCache.set(String(fileId), { data: parsed, at: Date.now() });
  return parsed;
}

export function isValidDriveFileId(fileId) {
  return typeof fileId === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(fileId.trim());
}

export async function downloadPersonalDriveJsonFile(personalToken, fileId, requestCacheMap = null) {
  const safeToken = typeof personalToken === 'string' ? personalToken.trim() : '';
  const safeId = isValidDriveFileId(fileId) ? fileId.trim() : '';
  if (!safeToken || !safeId) return null;

  if (requestCacheMap && requestCacheMap.has(safeId)) {
    return requestCacheMap.get(safeId);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);
  try {
    const res = await fetch(
      `${DRIVE_FILES_URL}/${encodeURIComponent(safeId)}?alt=media`,
      {
        headers: { Authorization: `Bearer ${safeToken}` },
        signal: controller.signal,
      }
    );
    if (res.status === 401 || res.status === 403) {
      throw createError('نشست گوگل درایو شخصی منقضی شده یا مجوز فایل کافی نیست؛ لطفاً دوباره به گوگل درایو متصل شوید.', res.status);
    }
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw createError(`خطا در خواندن فایل دمو از درایو شخصی: ${errText || res.status}`, res.status);
    }
    const parsed = await res.json();
    if (requestCacheMap) requestCacheMap.set(safeId, parsed);
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

export async function listDriveDemoArchives(token, sheetDemoArchives = []) {
  const fromSheet = (Array.isArray(sheetDemoArchives) ? sheetDemoArchives : []).map((row) => {
    const mName = String(row.matchFileName || '');
    const rName = String(row.rawFileName || '');
    return {
      id: String(row.id || ''),
      folderName: String(row.folderName || ''),
      folderId: String(row.folderId || ''),
      matchFileId: String(row.matchFileId || ''),
      matchFileName: mName,
      rawFileId: String(row.rawFileId || ''),
      rawFileName: rName,
      reportFileId: String(row.reportFileId || ''),
      siteMatchId: String(row.siteMatchId || ''),
      mapName: String(row.mapName || ''),
      scoreSummary: String(row.scoreSummary || ''),
      createdAt: String(row.createdAt || ''),
      hasOverview: mName.endsWith('.overview.json'),
      hasDeep: rName.endsWith('.deep.json'),
      contractFormat: mName.endsWith('.overview.json') ? 'cs2-ai-v1' : (mName.endsWith('.match.json') ? 'legacy-dossier' : ''),
    };
  });

  if (!token) {
    return fromSheet;
  }

  if (driveDemoIndexCache.items && Date.now() - driveDemoIndexCache.at < 5 * 60_000) {
    return driveDemoIndexCache.items;
  }

  try {
    const folders = [];
    const seenFolderIds = new Set();
    const pushFolders = (list) => {
      (Array.isArray(list) ? list : []).forEach((f) => {
        if (f?.id && !seenFolderIds.has(f.id)) {
          seenFolderIds.add(f.id);
          folders.push(f);
        }
      });
    };

    try {
      const directQ = `'${escapeDriveQueryValue(DRIVE_DEMO_FOLDER_ID)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
      const directRes = await googleApiFetch(
        `${DRIVE_FILES_URL}?q=${encodeURIComponent(directQ)}&fields=files(id,name,createdTime)&orderBy=createdTime desc&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true`,
        token,
        { method: 'GET' },
        'Google Drive'
      );
      pushFolders(directRes?.files);
    } catch {}

    try {
      const rootQ = `name = '${escapeDriveQueryValue(DRIVE_DEMO_ROOT_NAME)}' and '${escapeDriveQueryValue(DRIVE_FOLDER_ID)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
      const rootRes = await googleApiFetch(
        `${DRIVE_FILES_URL}?q=${encodeURIComponent(rootQ)}&fields=files(id,name)&pageSize=5&supportsAllDrives=true&includeItemsFromAllDrives=true`,
        token,
        { method: 'GET' },
        'Google Drive'
      );
      const rootFolder = rootRes?.files?.[0];
      if (rootFolder?.id) {
        const subQ = `'${escapeDriveQueryValue(rootFolder.id)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
        const subRes = await googleApiFetch(
          `${DRIVE_FILES_URL}?q=${encodeURIComponent(subQ)}&fields=files(id,name,createdTime)&orderBy=createdTime desc&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true`,
          token,
          { method: 'GET' },
          'Google Drive'
        );
        pushFolders(subRes?.files);
      }
    } catch {}

    const byFolderId = new Map(fromSheet.filter((x) => x.folderId).map((x) => [x.folderId, { ...x }]));
    const byFolderName = new Map(fromSheet.filter((x) => x.folderName).map((x) => [x.folderName.toLowerCase(), { ...x }]));

    const merged = [...fromSheet];
    const missingFolders = folders.filter(
      (f) => !byFolderId.has(f.id) && !byFolderName.has(String(f.name || '').toLowerCase())
    );

    for (const folder of missingFolders.slice(0, 25)) {
      const filesQ = `'${escapeDriveQueryValue(folder.id)}' in parents and trashed = false`;
      const filesRes = await googleApiFetch(
        `${DRIVE_FILES_URL}?q=${encodeURIComponent(filesQ)}&fields=files(id,name,mimeType)&pageSize=20&supportsAllDrives=true&includeItemsFromAllDrives=true`,
        token,
        { method: 'GET' },
        'Google Drive'
      );
      const files = Array.isArray(filesRes?.files) ? filesRes.files : [];
      const overviewFile = files.find((x) => String(x.name || '').endsWith('.overview.json'));
      const deepFile = files.find((x) => String(x.name || '').endsWith('.deep.json'));
      const legacyMatchFile = files.find((x) => String(x.name || '').endsWith('.match.json'));
      const legacyRawFile = files.find((x) => String(x.name || '').endsWith('.raw.json'));
      const matchFile = overviewFile || legacyMatchFile;
      const rawFile = deepFile || legacyRawFile;
      const reportFile = files.find((x) => String(x.name || '') === 'extraction-report.json');
      if (matchFile || rawFile) {
        merged.push({
          id: `drive-${folder.id}`,
          folderName: folder.name,
          folderId: folder.id,
          matchFileId: matchFile?.id || '',
          matchFileName: matchFile?.name || '',
          rawFileId: rawFile?.id || '',
          rawFileName: rawFile?.name || '',
          reportFileId: reportFile?.id || '',
          siteMatchId: '',
          mapName: '',
          scoreSummary: '',
          createdAt: folder.createdTime || '',
          hasOverview: Boolean(overviewFile),
          hasDeep: Boolean(deepFile),
          contractFormat: overviewFile ? 'cs2-ai-v1' : (legacyMatchFile ? 'legacy-dossier' : ''),
        });
      }
    }

    driveDemoIndexCache = { items: merged, at: Date.now() };
    return merged;
  } catch {
    return fromSheet;
  }
}

export function parseSheetRows(values) {
  if (!Array.isArray(values) || values.length < 2) return [];
  const headers = values[0].map((h) => String(h || '').trim());
  return values
    .slice(1)
    .filter((row) => Array.isArray(row) && row[0])
    .map((row) => {
      const obj = {};
      headers.forEach((h, idx) => {
        if (h) obj[h] = row[idx] !== undefined ? row[idx] : '';
      });
      return obj;
    });
}

export function createInitialLobby(mode = 'bo5', extra = {}) {
  const safeMode = mode === 'bo3' ? 'bo3' : 'bo5';
  const first = Math.random() < 0.5 ? 'A' : 'B';
  if (safeMode === 'bo3') {
    return {
      mode: 'bo3',
      vetoVersion: 2,
      step: 'ban1',
      turn: first,
      firstPicker: first,
      picks: { A: [], B: [] },
      bans: [],
      bannedBy: {},
      actions: [],
      ...extra,
    };
  }
  return {
    mode: 'bo5',
    step: 'pick',
    turn: first,
    firstPicker: first,
    submitted: { A: false, B: false },
    secretPicks: {},
    picks: { A: [], B: [] },
    bans: [],
    ...extra,
  };
}

export function publicLobby(state) {
  if (!state || (!state.step && !state.teamAssignment)) return {};
  const out = JSON.parse(JSON.stringify(state));
  if (out.mode === 'bo3') {
    if (out.vetoVersion !== 2) {
      const first = out.firstPicker === 'B' ? 'B' : 'A';
      return {
        mode: 'bo3',
        vetoVersion: 2,
        step: 'ban1',
        turn: first,
        firstPicker: first,
        picks: { A: [], B: [] },
        bans: [],
        bannedBy: {},
        actions: [],
        ...(out.teamAssignment ? { teamAssignment: out.teamAssignment } : {}),
      };
    }
    delete out.secretPicks;
    delete out.secretBans;
    return out;
  }
  if (out.step === 'pick' && !(out.submitted && out.submitted.A && out.submitted.B)) {
    out.picks = { A: [], B: [] };
    out.bans = [];
    delete out.secretPicks;
  }
  return out;
}

export function weightedDraw(items, weight) {
  const total = items.reduce((sum, item) => sum + weight(item), 0);
  if (!items.length || total <= 0) return null;
  let roll = Math.random() * total;
  for (let i = 0; i < items.length; i++) {
    roll -= weight(items[i]);
    if (roll < 0) return items[i];
  }
  return items[items.length - 1];
}

export function resolveLobby(s) {
  const picks = s.picks;
  const bans = s.bans || [];
  const unique = (side) =>
    picks[side].filter((id) => !picks[side === 'A' ? 'B' : 'A'].includes(id) && !bans.includes(id));
  const drawTwo = (side) => {
    const pool = unique(side);
    const out = [];
    while (pool.length && out.length < 2) {
      const id = weightedDraw(pool, (x) => 5 - picks[side].indexOf(x));
      out.push(id);
      pool.splice(pool.indexOf(id), 1);
    }
    return out.sort((x, y) => picks[side].indexOf(x) - picks[side].indexOf(y));
  };
  const a = drawTwo('A');
  const b = drawTwo('B');
  const shared = picks.A.filter((id) => picks.B.includes(id) && !bans.includes(id));
  if (a.length !== 2 || b.length !== 2 || !shared.length) {
    throw createError('ترکیب باقی‌مانده برای 5 مپ کامل نیست.', 400);
  }
  const common = weightedDraw(shared, (id) => 5 - picks.A.indexOf(id) + (5 - picks.B.indexOf(id)));
  const start = Math.random() < 0.5 ? 'A' : 'B';
  const other = start === 'A' ? 'B' : 'A';
  const first = start === 'A' ? a : b;
  const second = start === 'A' ? b : a;
  s.result = [first[0], second[0], first[1], second[1], common];
  s.resultSides = [start, other, start, other, 'shared'];
  s.orderStart = start;
  s.step = 'done';
}

export function resolveBo3Lobby(s, bo3MapIds) {
  const first = s.firstPicker === 'B' ? 'B' : 'A';
  const second = first === 'A' ? 'B' : 'A';
  const pickFirst = s.picks?.[first]?.[0];
  const pickSecond = s.picks?.[second]?.[0];
  const bans = s.bans || [];
  const remaining = bo3MapIds.filter(
    (id) => id !== pickFirst && id !== pickSecond && !bans.includes(id)
  );
  if (!pickFirst || !pickSecond || pickFirst === pickSecond || remaining.length !== 1) {
    throw createError('ترکیب باقی‌مانده برای 3 مپ کامل نیست.', 400);
  }
  const decider = remaining[0];
  s.result = [pickFirst, pickSecond, decider];
  s.resultSides = [first, second, 'decider'];
  s.orderStart = first;
  s.decider = decider;
  s.step = 'done';
}

export function lobbyAction(current, action, activeMaps) {
  const activeMapsList = (Array.isArray(activeMaps) ? activeMaps : []).map((m) =>
    typeof m === 'string' ? { id: String(m), name: String(m) } : { id: String(m.id), name: String(m.name || '') }
  );
  const activeMapIds = activeMapsList.map((m) => m.id);
  const bo3Set = new Set(BO3_MAP_NAMES.map((n) => n.toLowerCase()));
  const bo3Matched = activeMapsList
    .filter((m) => bo3Set.has(m.name.toLowerCase()) || bo3Set.has(m.id.toLowerCase()))
    .map((m) => m.id);
  const bo3MapIds = bo3Matched.length >= 7 ? bo3Matched.slice(0, 7) : activeMapIds;

  let s = JSON.parse(JSON.stringify(current || {}));
  const act = action?.action;

  if (act === 'reset') {
    const nextMode = action?.mode || s.mode || 'bo5';
    return createInitialLobby(nextMode, s.teamAssignment ? { teamAssignment: s.teamAssignment } : {});
  }

  if (act === 'assignTeams') {
    const base = s.step ? s : createInitialLobby(s.mode || 'bo5');
    const a = Array.isArray(action?.teamA) ? action.teamA.map((id) => clean(id, 80)).filter(Boolean).slice(0, 5) : [];
    const b = Array.isArray(action?.teamB) ? action.teamB.map((id) => clean(id, 80)).filter(Boolean).slice(0, 5) : [];
    if (!a.length || a.length !== b.length) {
      throw createError('تعداد بازیکنان دو تیم باید برابر و حداقل یک نفر باشد.', 400);
    }
    const overlap = a.some((id) => b.includes(id));
    if (overlap) {
      throw createError('یک بازیکن نمی‌تواند هم‌زمان در هر دو تیم باشد.', 400);
    }
    base.teamAssignment = {
      teamA: a,
      teamB: b,
      weightLabel: clean(action?.weightLabel, 80),
      weekLabel: clean(action?.weekLabel, 80),
      avgCombinedA: num(action?.avgCombinedA),
      avgCombinedB: num(action?.avgCombinedB),
      avgWeeklyA: num(action?.avgWeeklyA),
      avgWeeklyB: num(action?.avgWeeklyB),
      avgOverallA: num(action?.avgOverallA),
      avgOverallB: num(action?.avgOverallB),
      balancePct: Math.min(100, Math.round(num(action?.balancePct))),
      updatedAt: new Date().toISOString(),
    };
    return base;
  }

  if (act === 'clearTeams') {
    const base = s.step ? s : createInitialLobby(s.mode || 'bo5');
    delete base.teamAssignment;
    return base;
  }

  if (s.mode === 'bo3') {
    if (s.vetoVersion !== 2) {
      const first = s.firstPicker === 'B' ? 'B' : 'A';
      s = {
        mode: 'bo3',
        vetoVersion: 2,
        step: 'ban1',
        turn: first,
        firstPicker: first,
        picks: { A: [], B: [] },
        bans: [],
        bannedBy: {},
        actions: [],
      };
    }

    const side = action.side;
    if (!['A', 'B'].includes(side)) {
      throw createError('تیم انتخاب‌شده معتبر نیست.', 400);
    }
    if (side !== s.turn) {
      throw createError('اکنون نوبت تیم دیگر است.', 400);
    }

    const pickedSet = new Set([...(s.picks?.A || []), ...(s.picks?.B || [])]);
    const bannedSet = new Set(s.bans || []);
    const mapId = String(action.mapId || action.picks?.[0] || '');

    if (!bo3MapIds.includes(mapId)) {
      throw createError('مپ انتخاب‌شده در استخر ۷ مپ معتبر نیست.', 400);
    }
    if (pickedSet.has(mapId) || bannedSet.has(mapId)) {
      throw createError('این مپ قبلاً انتخاب یا بن شده است.', 400);
    }

    s.picks = s.picks || { A: [], B: [] };
    s.bans = s.bans || [];
    s.bannedBy = s.bannedBy || {};
    s.actions = s.actions || [];
    const first = s.firstPicker === 'B' ? 'B' : 'A';
    const other = side === 'A' ? 'B' : 'A';

    if (act === 'ban') {
      if (s.step !== 'ban1' && s.step !== 'ban2') {
        throw createError('در این مرحله امکان بن وجود ندارد.', 400);
      }
      s.bans.push(mapId);
      s.bannedBy[mapId] = side;
      s.actions.push({ step: s.step, side, mapId });

      if (s.step === 'ban1') {
        if (s.bans.length === 1) {
          s.turn = other;
        } else {
          s.step = 'pick';
          s.turn = first;
        }
      } else {
        if (s.bans.length === 3) {
          s.turn = other;
        } else {
          resolveBo3Lobby(s, bo3MapIds);
        }
      }
      return s;
    }

    if (act === 'pick' || act === 'submit') {
      if (s.step !== 'pick') {
        throw createError('در این مرحله نوبت پیک مپ نیست.', 400);
      }
      if (s.picks[side]?.length) {
        throw createError('این تیم قبلاً مپ خود را انتخاب کرده است.', 400);
      }
      s.picks[side] = [mapId];
      s.actions.push({ step: 'pick', side, mapId });
      if (!s.picks.A.length || !s.picks.B.length) {
        s.turn = other;
      } else {
        s.step = 'ban2';
        s.turn = first;
      }
      return s;
    }

    throw createError('درخواست درفت نامعتبر است.', 400);
  }

  if (act === 'submit') {
    const side = action.side;
    const p = action.picks;
    if (
      !['A', 'B'].includes(side) ||
      !Array.isArray(p) ||
      p.length !== 5 ||
      new Set(p).size !== 5 ||
      p.some((id) => !activeMapIds.includes(String(id)))
    ) {
      throw createError('برای هر تیم باید 5 مپ یکتای معتبر ثبت شود.', 400);
    }
    if (s.step && s.step !== 'pick') {
      throw createError('مرحله انتخاب تمام شده است.', 400);
    }
    if (s.turn && side !== s.turn) {
      throw createError('نوبت انتخاب تیم دیگر است.', 400);
    }
    s.mode = 'bo5';
    s.step = 'pick';
    s.secretPicks = s.secretPicks || {};
    s.submitted = s.submitted || { A: false, B: false };
    if (s.submitted[side]) {
      throw createError('انتخاب این تیم قبلا ثبت شده است.', 400);
    }
    s.firstPicker = s.firstPicker || s.turn || side;
    s.secretPicks[side] = p.map(String);
    s.submitted[side] = true;
    s.turn = side === 'A' ? 'B' : 'A';

    if (s.submitted.A && s.submitted.B) {
      s.picks = s.secretPicks;
      s.overlap = s.picks.A.filter((id) => s.picks.B.includes(id)).length;
      s.bans = [];
      s.bannedBy = {};
      if (s.overlap > 3) {
        s.step = 'repair';
        s.repairRemaining = s.overlap - 3;
        const other = s.firstPicker === 'A' ? 'B' : 'A';
        s.repairQueue = s.overlap === 4 ? [s.firstPicker] : [s.firstPicker, other];
        s.replaceTurn = s.repairQueue[0];
      } else {
        s.step = 'ban';
        s.turn = s.firstPicker;
      }
    }
  } else if (act === 'replace') {
    if (s.step !== 'repair' || action.side !== s.replaceTurn) {
      throw createError('جایگزینی در این مرحله مجاز نیست.', 400);
    }
    const i = s.picks[s.replaceTurn].indexOf(action.remove);
    const shared = s.picks.A.includes(action.remove) && s.picks.B.includes(action.remove);
    if (
      i < 0 ||
      !shared ||
      !activeMapIds.includes(String(action.add)) ||
      s.picks.A.includes(action.add) ||
      s.picks.B.includes(action.add)
    ) {
      throw createError('یک مپ مشترک و یک مپ انتخاب‌نشده را انتخاب کنید.', 400);
    }
    s.picks[s.replaceTurn][i] = String(action.add);
    s.repairQueue.shift();
    s.repairRemaining--;
    s.overlap = s.picks.A.filter((id) => s.picks.B.includes(id)).length;
    if (!s.repairRemaining) {
      s.step = 'ban';
      s.turn = s.firstPicker;
      delete s.replaceTurn;
    } else {
      s.replaceTurn = s.repairQueue[0];
    }
  } else if (act === 'ban') {
    if (s.step !== 'ban' || action.side !== s.turn) {
      throw createError('اکنون نوبت این تیم برای بن نیست.', 400);
    }
    const id = String(action.mapId);
    const shared = s.picks.A.filter((x) => s.picks.B.includes(x));
    const other = s.turn === 'A' ? 'B' : 'A';
    const opponentOnly = s.picks[other].filter((x) => !s.picks[s.turn].includes(x));
    const commonBans = s.bans.filter((x) => shared.includes(x)).length;
    const legal =
      shared.length === 1
        ? opponentOnly.includes(id)
        : shared.length === 2
          ? opponentOnly.includes(id) || (shared.includes(id) && commonBans < 1)
          : shared.includes(id);
    if (!legal || s.bans.includes(id)) {
      throw createError('این بن ترکیب نهایی را نامتوازن می‌کند.', 400);
    }
    s.bans.push(id);
    s.bannedBy[id] = s.turn;
    if (s.bans.length === 1) {
      s.turn = other;
    } else {
      resolveLobby(s);
    }
  } else {
    throw createError('درخواست درفت نامعتبر است.', 400);
  }

  return s;
}

export async function getSpreadsheetMeta(token) {
  return sheetsFetch(token, '?fields=properties.title,sheets(properties(sheetId,title))');
}

export async function ensureTabsAndSetup(token) {
  let meta = await getSpreadsheetMeta(token);
  const existingSheets = new Map(
    (meta.sheets || []).map((s) => [s.properties.title, s.properties.sheetId])
  );
  const requiredTabs = Object.keys(SHEET_HEADERS);
  const missingTabs = requiredTabs.filter((t) => !existingSheets.has(t));

  if (missingTabs.length) {
    await sheetsFetch(token, ':batchUpdate', {
      method: 'POST',
      body: JSON.stringify({
        requests: missingTabs.map((title) => ({ addSheet: { properties: { title } } })),
      }),
    });
    meta = await getSpreadsheetMeta(token);
  }

  const sheetIds = new Map(
    (meta.sheets || []).map((s) => [s.properties.title, s.properties.sheetId])
  );

  const query = requiredTabs.map((t) => `ranges=${encodeURIComponent(`${t}!A:Z`)}`).join('&');
  const batch = await sheetsFetch(token, `/values:batchGet?${query}`);
  const tabValues = {};
  (batch.valueRanges || []).forEach((vr, idx) => {
    tabValues[requiredTabs[idx]] = vr.values || [];
  });

  for (const tab of requiredTabs) {
    const vals = tabValues[tab] || [];
    if (!vals.length) {
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent(`${tab}!A1`)}?valueInputOption=RAW`,
        {
          method: 'PUT',
          body: JSON.stringify({ values: [SHEET_HEADERS[tab]] }),
        }
      );
      tabValues[tab] = [SHEET_HEADERS[tab]];
    }
  }

  const matchHeader = tabValues.Matches?.[0] || [];
  if (matchHeader.length && !matchHeader.includes('categoryId')) {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Matches!O1')}?valueInputOption=RAW`,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [['categoryId']] }),
      }
    );
  }

  const accHeader = tabValues.PlayerAccounts?.[0] || [];
  if (accHeader.length && !accHeader.includes('mustChangePassword')) {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('PlayerAccounts!E1')}?valueInputOption=RAW`,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [['mustChangePassword']] }),
      }
    );
  }
  const linkCols = ['linkedEmail', 'linkedAt', 'inviteTokenHash', 'inviteExpiresAt'];
  if (accHeader.length && linkCols.some((c) => !accHeader.includes(c))) {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('PlayerAccounts!F1:I1')}?valueInputOption=RAW`,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [linkCols] }),
      }
    );
  }

  const now = new Date().toISOString();
  const teamRows = parseSheetRows(tabValues.Teams);
  for (const defTeam of DEFAULT_TEAMS) {
    if (!teamRows.some((t) => String(t.id) === defTeam.id)) {
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent('Teams!A:E')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          body: JSON.stringify({ values: [[defTeam.id, defTeam.name, defTeam.tag, '', now]] }),
        }
      );
    }
  }

  const rawMapValues = tabValues.Maps || [];
  const vertigoRowIndices = [];
  for (let i = 1; i < rawMapValues.length; i++) {
    const rowId = String(rawMapValues[i][0] || '');
    const rowName = String(rawMapValues[i][1] || '').toLowerCase();
    if (rowId === 'map-vertigo' || rowName === 'vertigo') {
      vertigoRowIndices.push(i);
    }
  }
  if (vertigoRowIndices.length) {
    const mapSheetId = sheetIds.get('Maps');
    await sheetsFetch(token, ':batchUpdate', {
      method: 'POST',
      body: JSON.stringify({
        requests: vertigoRowIndices
          .sort((a, b) => b - a)
          .map((rowIndex) => ({
            deleteDimension: {
              range: {
                sheetId: mapSheetId,
                dimension: 'ROWS',
                startIndex: rowIndex,
                endIndex: rowIndex + 1,
              },
            },
          })),
      }),
    });
  }

  const currentMaps = parseSheetRows(rawMapValues).filter(
    (m) => String(m.id) !== 'map-vertigo' && String(m.name).toLowerCase() !== 'vertigo'
  );
  for (const defMap of DEFAULT_MAPS) {
    const exists = currentMaps.some(
      (m) => String(m.id) === defMap.id || String(m.name).toLowerCase() === defMap.name.toLowerCase()
    );
    if (!exists) {
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent('Maps!A:E')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          body: JSON.stringify({
            values: [[defMap.id, defMap.name, defMap.image || '', true, now]],
          }),
        }
      );
    }
  }

  const lobbyRows = parseSheetRows(tabValues.Lobby);
  if (!lobbyRows.length) {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Lobby!A:C')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({
          values: [['active', JSON.stringify(createInitialLobby()), now]],
        }),
      }
    );
  }
}

let sheetsBootstrapped = false;

export async function ensureSheetsBootstrapped(token) {
  if (!sheetsBootstrapped && token) {
    await ensureTabsAndSetup(token);
    sheetsBootstrapped = true;
  }
}

let storeHandlers = {
  prepareAndUploadDemoArchive: async () => null,
  commitDemoArchiveRecord: async () => {},
  onInvalidateAiCache: () => {},
};

export function configureSheetsStoreHandlers(handlers = {}) {
  if (typeof handlers.prepareAndUploadDemoArchive === 'function') {
    storeHandlers.prepareAndUploadDemoArchive = handlers.prepareAndUploadDemoArchive;
  }
  if (typeof handlers.commitDemoArchiveRecord === 'function') {
    storeHandlers.commitDemoArchiveRecord = handlers.commitDemoArchiveRecord;
  }
  if (typeof handlers.onInvalidateAiCache === 'function') {
    storeHandlers.onInvalidateAiCache = handlers.onInvalidateAiCache;
  }
}

export async function getAppDataFromSheets(token) {
  if (!sheetsBootstrapped) {
    await ensureTabsAndSetup(token);
    sheetsBootstrapped = true;
  }

  const tabs = Object.values(SHEET_TABS);
  const query = tabs.map((t) => `ranges=${encodeURIComponent(`${t}!A:Z`)}`).join('&');
  const batch = await sheetsFetch(token, `/values:batchGet?${query}`);
  const tabValues = {};
  (batch.valueRanges || []).forEach((vr, idx) => {
    tabValues[tabs[idx]] = vr.values || [];
  });

  const rawPlayers = parseSheetRows(tabValues[SHEET_TABS.players]);
  const accountRows = parseSheetRows(tabValues[SHEET_TABS.playerAccounts]);
  const personalSummaryRows = parseSheetRows(tabValues[SHEET_TABS.personalSummaries]);
  const playerGoalRows = parseSheetRows(tabValues[SHEET_TABS.playerGoals]);
  const players = sanitizePlayersWithAccounts(rawPlayers, accountRows, personalSummaryRows, playerGoalRows);
  const rawTeams = parseSheetRows(tabValues[SHEET_TABS.teams]);
  const rawMaps = parseSheetRows(tabValues[SHEET_TABS.maps]).map((m) => ({
    ...m,
    active: String(m.active).toLowerCase() !== 'false',
  }));
  const categories = parseSheetRows(tabValues[SHEET_TABS.categories]);
  const matches = parseSheetRows(tabValues[SHEET_TABS.matches]).map((m) => ({
    ...m,
    score1: num(m.score1),
    score2: num(m.score2),
    categoryId: String(m.categoryId || ''),
    stats: safeJson(m.statsJson, []),
  }));
  const rounds = parseSheetRows(tabValues[SHEET_TABS.rounds]).map((r) => ({
    ...r,
    roundNo: num(r.roundNo),
  }));
  const lobbyRows = parseSheetRows(tabValues[SHEET_TABS.lobby]);
  const lobbyState = lobbyRows.length ? publicLobby(safeJson(lobbyRows[0].stateJson, {})) : {};
  let medals = parseSheetRows(tabValues[SHEET_TABS.medals]);

  const existingMedalKeys = new Set(medals.map((m) => String(m.id)));
  const missingMedals = [];
  matches.forEach((match) => {
    const hasMatchMedal = medals.some((m) => m.scope === 'match' && String(m.refId) === String(match.id));
    if (!hasMatchMedal) {
      computeMatchMedalRecords(match, medals).forEach((rec) => {
        if (!existingMedalKeys.has(rec.id)) {
          existingMedalKeys.add(rec.id);
          missingMedals.push(rec);
        }
      });
    }
  });
  categories.forEach((cat) => {
    const catMatches = matches.filter((m) => String(m.categoryId || '') === String(cat.id));
    if (!catMatches.length) return;
    const hasWeeklyMedal = medals.some((m) => m.scope === 'weekly' && String(m.refId) === String(cat.id));
    if (!hasWeeklyMedal) {
      computeWeeklyMedalRecords(cat, catMatches, medals).forEach((rec) => {
        if (!existingMedalKeys.has(rec.id)) {
          existingMedalKeys.add(rec.id);
          missingMedals.push(rec);
        }
      });
    }
  });
  if (missingMedals.length) {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Medals!A:I')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({
          values: missingMedals.map((r) => [
            r.id,
            r.medalKey,
            r.scope,
            r.playerId,
            r.refId,
            r.refLabel,
            r.refDate,
            r.awardedAt,
            r.valueLabel,
          ]),
        }),
      }
    );
    medals = [...medals, ...missingMedals];
  }

  const demoArchives = parseSheetRows(tabValues[SHEET_TABS.demoArchives]);

  return {
    players,
    teams: rawTeams.length ? rawTeams : DEFAULT_TEAMS,
    maps: rawMaps.length ? rawMaps : DEFAULT_MAPS,
    categories,
    matches,
    rounds,
    medals,
    demoArchives,
    lobbyState,
  };
}

export function resolveAccountMutation({ targetPlayerId, existingAccount, usernameInput, passwordInput, clearAccount }) {
  if (clearAccount) {
    return { action: 'delete' };
  }
  const hasUsername = usernameInput !== undefined;
  const hasPassword = passwordInput !== undefined && String(passwordInput) !== '';
  if (!hasUsername && !hasPassword) {
    return { action: 'keep' };
  }
  const username = normalizeUsername(hasUsername ? usernameInput : existingAccount?.username || '');
  if (!username) {
    if (hasPassword) {
      throw createError('برای تنظیم رمز عبور، نام کاربری را هم وارد کنید.', 400);
    }
    return { action: 'keep' };
  }
  validateUsernameFormat(username);
  let passwordHash = existingAccount?.passwordHash || '';
  let mustChangePassword =
    String(existingAccount?.mustChangePassword || '').toLowerCase() === 'true' ? 'true' : 'false';
  if (hasPassword) {
    passwordHash = hashPassword(passwordInput);
    mustChangePassword = 'true';
  } else if (!passwordHash) {
    throw createError('برای ساخت حساب ورود بازیکن، رمز عبور (حداقل ۴ کاراکتر) وارد کنید.', 400);
  }
  return {
    action: 'upsert',
    record: {
      playerId: String(targetPlayerId),
      username,
      passwordHash,
      updatedAt: new Date().toISOString(),
      mustChangePassword,
      linkedEmail: normalizeLinkedEmail(existingAccount?.linkedEmail || ''),
      linkedAt: normalizeLinkedEmail(existingAccount?.linkedEmail || '') ? String(existingAccount?.linkedAt || '') : '',
      inviteTokenHash: String(existingAccount?.inviteTokenHash || ''),
      inviteExpiresAt: String(existingAccount?.inviteExpiresAt || ''),
    },
  };
}

export async function savePlayerToSheet(token, item) {
  const name = clean(item.name, 60);
  const teamId = clean(item.teamId, 80);
  if (!name) throw createError('نام بازیکن را وارد کنید.', 400);

  const batch = await sheetsFetch(
    token,
    `/values:batchGet?ranges=${encodeURIComponent('Players!A:E')}&ranges=${encodeURIComponent('PlayerAccounts!A:I')}`
  );
  const rows = batch.valueRanges?.[0]?.values || [];
  const rawAccRows = batch.valueRanges?.[1]?.values || [];
  const accountObjs = parseSheetRows(rawAccRows);
  const now = new Date().toISOString();

  let targetPlayerId = item.id ? clean(item.id, 80) : '';
  if (isSyntheticPublicUserId(targetPlayerId)) {
    throw createError('شناسهٔ کاربر عمومی نمی‌تواند به فهرست بازیکنان لابی اضافه شود.', 400);
  }
  let foundRowIndex = -1;
  if (targetPlayerId) {
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]) === targetPlayerId) {
        foundRowIndex = i;
        break;
      }
    }
    if (foundRowIndex < 0) {
      targetPlayerId = '';
    }
  }
  if (!targetPlayerId) {
    targetPlayerId = uid();
  }

  const existingAcc = accountObjs.find((a) => String(a.playerId) === String(targetPlayerId)) || null;
  const mutation = resolveAccountMutation({
    targetPlayerId,
    existingAccount: existingAcc,
    usernameInput: item.username,
    passwordInput: item.password,
    clearAccount: Boolean(item.clearAccount),
  });

  if (mutation.action === 'upsert') {
    const conflict = accountObjs.find(
      (a) =>
        String(a.playerId) !== String(targetPlayerId) &&
        canonicalUsername(a.username) === canonicalUsername(mutation.record.username)
    );
    if (conflict) {
      throw createError('این نام کاربری قبلاً برای بازیکن دیگری ثبت شده است.', 400);
    }
  }

  if (foundRowIndex >= 0) {
    const image = item.image ? await uploadImageToDrive(token, item.image) : rows[foundRowIndex][3] || '';
    const createdAt = rows[foundRowIndex][4] || now;
    const rowNum = foundRowIndex + 1;
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent(`Players!A${rowNum}:E${rowNum}`)}?valueInputOption=RAW`,
      {
        method: 'PUT',
        body: JSON.stringify({
          values: [[targetPlayerId, name, teamId, image, createdAt]],
        }),
      }
    );
  } else {
    const imageUrl = await uploadImageToDrive(token, item.image);
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Players!A:E')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({
          values: [[targetPlayerId, name, teamId, imageUrl, now]],
        }),
      }
    );
  }

  await applyPlayerAccountSheetMutation(token, rawAccRows, targetPlayerId, mutation);
}

export async function applyPlayerAccountSheetMutation(token, rawAccRows, targetPlayerId, mutation) {
  if (mutation.action === 'delete') {
    const deleteIndices = [];
    for (let i = 1; i < rawAccRows.length; i++) {
      if (String(rawAccRows[i][0] || '') === String(targetPlayerId)) {
        deleteIndices.push(i);
      }
    }
    if (deleteIndices.length) {
      const meta = await getSpreadsheetMeta(token);
      const accSheetId = (meta.sheets || []).find((s) => s.properties.title === SHEET_TABS.playerAccounts)?.properties?.sheetId;
      if (accSheetId !== undefined) {
        await sheetsFetch(token, ':batchUpdate', {
          method: 'POST',
          body: JSON.stringify({
            requests: deleteIndices
              .sort((a, b) => b - a)
              .map((rowIndex) => ({
                deleteDimension: {
                  range: {
                    sheetId: accSheetId,
                    dimension: 'ROWS',
                    startIndex: rowIndex,
                    endIndex: rowIndex + 1,
                  },
                },
              })),
          }),
        });
      }
    }
  } else if (mutation.action === 'upsert') {
    let accRowIndex = -1;
    for (let i = 1; i < rawAccRows.length; i++) {
      if (String(rawAccRows[i][0] || '') === String(targetPlayerId)) {
        accRowIndex = i;
        break;
      }
    }
    const r = mutation.record;
    if (accRowIndex >= 0) {
      const rowNum = accRowIndex + 1;
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent(`PlayerAccounts!A${rowNum}:I${rowNum}`)}?valueInputOption=RAW`,
        {
          method: 'PUT',
          body: JSON.stringify({
            values: [[
              r.playerId,
              r.username,
              r.passwordHash,
              r.updatedAt,
              r.mustChangePassword || 'false',
              normalizeLinkedEmail(r.linkedEmail || ''),
              r.linkedAt || '',
              r.inviteTokenHash || '',
              r.inviteExpiresAt || '',
            ]],
          }),
        }
      );
    } else {
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent('PlayerAccounts!A:I')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          body: JSON.stringify({
            values: [[
              r.playerId,
              r.username,
              r.passwordHash,
              r.updatedAt,
              r.mustChangePassword || 'false',
              normalizeLinkedEmail(r.linkedEmail || ''),
              r.linkedAt || '',
              r.inviteTokenHash || '',
              r.inviteExpiresAt || '',
            ]],
          }),
        }
      );
    }
  }
}

export async function savePlayerAccountToSheet(token, item) {
  const targetPlayerId = clean(item?.playerId, 80);
  if (!targetPlayerId || isSyntheticPublicUserId(targetPlayerId)) throw createError('بازیکن را انتخاب کنید.', 400);

  const batch = await sheetsFetch(
    token,
    `/values:batchGet?ranges=${encodeURIComponent('Players!A:E')}&ranges=${encodeURIComponent('PlayerAccounts!A:I')}`
  );
  const playerRows = batch.valueRanges?.[0]?.values || [];
  const rawAccRows = batch.valueRanges?.[1]?.values || [];
  const playerExists = playerRows.slice(1).some((r) => String(r[0] || '') === targetPlayerId);
  if (!playerExists) throw createError('بازیکن مورد نظر یافت نشد.', 404);

  const accountObjs = parseSheetRows(rawAccRows);
  const existingAcc = accountObjs.find((a) => String(a.playerId) === targetPlayerId) || null;
  const mutation = resolveAccountMutation({
    targetPlayerId,
    existingAccount: existingAcc,
    usernameInput: item.username,
    passwordInput: item.password,
    clearAccount: Boolean(item.clearAccount),
  });

  if (mutation.action === 'upsert') {
    const conflict = accountObjs.find(
      (a) =>
        String(a.playerId) !== targetPlayerId &&
        canonicalUsername(a.username) === canonicalUsername(mutation.record.username)
    );
    if (conflict) {
      throw createError('این نام کاربری قبلاً برای بازیکن دیگری ثبت شده است.', 400);
    }
  }

  await applyPlayerAccountSheetMutation(token, rawAccRows, targetPlayerId, mutation);
}

export async function syncScopesToMedalsSheet(token, scopeRefs) {
  const validRefs = (scopeRefs || []).filter((x) => x && x.scope && x.refId);
  if (!validRefs.length) return;

  const query = ['Matches!A:O', 'Categories!A:D', 'Medals!A:I']
    .map((r) => `ranges=${encodeURIComponent(r)}`)
    .join('&');
  const batch = await sheetsFetch(token, `/values:batchGet?${query}`);
  const matchRows = parseSheetRows(batch.valueRanges?.[0]?.values || []).map((m) => ({
    ...m,
    score1: num(m.score1),
    score2: num(m.score2),
    categoryId: String(m.categoryId || ''),
    stats: safeJson(m.statsJson, []),
  }));
  const catRows = parseSheetRows(batch.valueRanges?.[1]?.values || []);
  const rawMedalValues = batch.valueRanges?.[2]?.values || [];
  const existingMedals = parseSheetRows(rawMedalValues);

  let nextMedals = [...existingMedals];
  const replaceSet = new Set(validRefs.map((x) => `${x.scope}:${x.refId}`));

  validRefs.forEach(({ scope, refId }) => {
    if (scope === 'match') {
      const m = matchRows.find((item) => String(item.id) === String(refId));
      const computed = m ? computeMatchMedalRecords(m, existingMedals) : [];
      nextMedals = upsertMedalsScope(nextMedals, 'match', refId, computed);
    } else if (scope === 'weekly') {
      const cat = catRows.find((c) => String(c.id) === String(refId));
      const catMatches = cat ? matchRows.filter((item) => String(item.categoryId || '') === String(cat.id)) : [];
      const computed = cat ? computeWeeklyMedalRecords(cat, catMatches, existingMedals) : [];
      nextMedals = upsertMedalsScope(nextMedals, 'weekly', refId, computed);
    }
  });

  const meta = await getSpreadsheetMeta(token);
  const medalsSheetId = (meta.sheets || []).find((s) => s.properties.title === SHEET_TABS.medals)?.properties?.sheetId;
  const deleteIndices = [];
  for (let i = 1; i < rawMedalValues.length; i++) {
    const rScope = String(rawMedalValues[i][2] || '');
    const rRefId = String(rawMedalValues[i][4] || '');
    if (replaceSet.has(`${rScope}:${rRefId}`)) {
      deleteIndices.push(i);
    }
  }
  if (medalsSheetId !== undefined && deleteIndices.length) {
    await sheetsFetch(token, ':batchUpdate', {
      method: 'POST',
      body: JSON.stringify({
        requests: deleteIndices
          .sort((a, b) => b - a)
          .map((rowIndex) => ({
            deleteDimension: {
              range: {
                sheetId: medalsSheetId,
                dimension: 'ROWS',
                startIndex: rowIndex,
                endIndex: rowIndex + 1,
              },
            },
          })),
      }),
    });
  }

  const toAppend = nextMedals.filter((m) => replaceSet.has(`${m.scope}:${m.refId}`));
  if (toAppend.length) {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Medals!A:I')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({
          values: toAppend.map((r) => [
            r.id,
            r.medalKey,
            r.scope,
            r.playerId,
            r.refId,
            r.refLabel,
            r.refDate,
            r.awardedAt,
            r.valueLabel,
          ]),
        }),
      }
    );
  }
}

export async function saveCategoryToSheet(token, item) {
  const name = clean(item.name, 80);
  const description = clean(item.description, 300);
  if (!name) throw createError('نام دسته را وارد کنید.', 400);

  const res = await sheetsFetch(token, `/values/${encodeURIComponent('Categories!A:D')}`);
  const rows = res.values || [];
  const now = new Date().toISOString();
  let catId = item.id ? clean(item.id, 80) : '';
  let updatedExisting = false;

  if (catId) {
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0] || '') === catId) {
        const createdAt = rows[i][3] || now;
        const rowNum = i + 1;
        await sheetsFetch(
          token,
          `/values/${encodeURIComponent(`Categories!A${rowNum}:D${rowNum}`)}?valueInputOption=RAW`,
          {
            method: 'PUT',
            body: JSON.stringify({
              values: [[catId, name, description, createdAt]],
            }),
          }
        );
        updatedExisting = true;
        break;
      }
    }
  }

  if (!updatedExisting) {
    catId = catId || uid();
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Categories!A:D')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({
          values: [[catId, name, description, now]],
        }),
      }
    );
  }

  const affectedCats = new Set([catId]);
  if (Array.isArray(item.matchIds)) {
    const selected = new Set(item.matchIds.map((x) => String(x)));
    const matchRes = await sheetsFetch(token, `/values/${encodeURIComponent('Matches!A:O')}`);
    const matchRows = matchRes.values || [];
    const data = [];
    for (let i = 1; i < matchRows.length; i++) {
      const mId = String(matchRows[i][0] || '');
      const currentCat = String(matchRows[i][14] || '');
      if (selected.has(mId) && currentCat !== catId) {
        if (currentCat) affectedCats.add(currentCat);
        data.push({ range: `Matches!O${i + 1}`, values: [[catId]] });
      } else if (!selected.has(mId) && currentCat === catId) {
        data.push({ range: `Matches!O${i + 1}`, values: [['']] });
      }
    }
    if (data.length) {
      await sheetsFetch(token, '/values:batchUpdate', {
        method: 'POST',
        body: JSON.stringify({ valueInputOption: 'RAW', data }),
      });
    }
  }
  await syncScopesToMedalsSheet(
    token,
    Array.from(affectedCats).map((id) => ({ scope: 'weekly', refId: id }))
  );
}

export async function saveMatchToSheet(token, m, driveToken = '') {
  const isEdit = Boolean(m.id);
  const id = isEdit ? clean(m.id, 80) : uid();
  const t1 = clean(m.team1Id, 80);
  const t2 = clean(m.team2Id, 80);
  const categoryId = clean(m.categoryId, 80);
  const score1 = num(m.score1);
  const score2 = num(m.score2);
  const players = Array.isArray(m.players) ? m.players : [];
  const stats = players.map((p) => ({
    playerId: clean(p.playerId, 80),
    kills: num(p.kills),
    deaths: num(p.deaths),
    assists: num(p.assists),
    hs: num(p.hs),
    ...(p.headshots != null ? { headshots: num(p.headshots) } : {}),
    damage: num(p.damage),
    adr: num(p.adr),
    ef: num(p.ef),
    ud: num(p.ud),
    mvp: typeof p.mvp === 'boolean' ? (p.mvp ? 1 : 0) : num(p.mvp),
    teamId: clean(p.teamId, 80),
  }));
  const now = new Date().toISOString();
  const parsedDate = new Date(m.date || Date.now());
  const matchDate = Number.isNaN(parsedDate.getTime()) ? now : parsedDate.toISOString();
  const winnerId = score1 === score2 ? '' : score1 > score2 ? t1 : t2;
  const rounds = Array.isArray(m.rounds) ? m.rounds : [];

  if (isEdit) {
    const existingRes = await sheetsFetch(token, `/values/${encodeURIComponent('Matches!A:O')}`);
    const rows = existingRes.values || [];
    let foundRowIndex = -1;
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0] || '') === id) {
        foundRowIndex = i;
        break;
      }
    }
    if (foundRowIndex < 0) {
      throw createError('مسابقه مورد نظر برای ویرایش پیدا نشد.', 404);
    }

    const preparedDemo = m.demoJobId
      ? await storeHandlers.prepareAndUploadDemoArchive({
          token,
          driveToken,
          matchId: id,
          matchInput: m,
          score1,
          score2,
          t1,
          t2,
          matchDate,
        })
      : null;

    const prevCategoryId = String(rows[foundRowIndex][14] || '');
    const createdAt = rows[foundRowIndex][13] || now;
    const rowNum = foundRowIndex + 1;
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent(`Matches!A${rowNum}:O${rowNum}`)}?valueInputOption=RAW`,
      {
        method: 'PUT',
        body: JSON.stringify({
          values: [
            [
              id,
              matchDate,
              clean(m.mapId, 80),
              clean(m.mapName, 60),
              t1,
              clean(m.team1Name, 60),
              t2,
              clean(m.team2Name, 60),
              score1,
              score2,
              winnerId,
              clean(m.notes, 300),
              JSON.stringify(stats),
              createdAt,
              categoryId,
            ],
          ],
        }),
      }
    );

    const meta = await getSpreadsheetMeta(token);
    const roundsSheetId = (meta.sheets || []).find(
      (s) => s.properties.title === SHEET_TABS.rounds
    )?.properties?.sheetId;
    if (roundsSheetId !== undefined) {
      const roundsCol = await sheetsFetch(token, `/values/${encodeURIComponent('Rounds!A:B')}`);
      const rRows = roundsCol.values || [];
      const roundIndices = [];
      for (let i = 1; i < rRows.length; i++) {
        if (String(rRows[i][1] || '') === id) {
          roundIndices.push(i);
        }
      }
      if (roundIndices.length) {
        await sheetsFetch(token, ':batchUpdate', {
          method: 'POST',
          body: JSON.stringify({
            requests: roundIndices
              .sort((a, b) => b - a)
              .map((rowIndex) => ({
                deleteDimension: {
                  range: {
                    sheetId: roundsSheetId,
                    dimension: 'ROWS',
                    startIndex: rowIndex,
                    endIndex: rowIndex + 1,
                  },
                },
              })),
          }),
        });
      }
    }

    if (rounds.length) {
      const roundValues = rounds.map((r, i) => [uid(), id, i + 1, clean(r.winnerId, 80), now]);
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent('Rounds!A:E')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          body: JSON.stringify({ values: roundValues }),
        }
      );
    }

    const medalScopes = [{ scope: 'match', refId: id }];
    if (categoryId) medalScopes.push({ scope: 'weekly', refId: categoryId });
    if (prevCategoryId && prevCategoryId !== categoryId) medalScopes.push({ scope: 'weekly', refId: prevCategoryId });
    await syncScopesToMedalsSheet(token, medalScopes);
    if (preparedDemo) {
      await storeHandlers.commitDemoArchiveRecord({ token, prepared: preparedDemo });
    }
    return { id, preparedDemo };
  }

  const preparedDemo = m.demoJobId
    ? await storeHandlers.prepareAndUploadDemoArchive({
        token,
        driveToken,
        matchId: id,
        matchInput: m,
        score1,
        score2,
        t1,
        t2,
        matchDate,
      })
    : null;

  await sheetsFetch(
    token,
    `/values/${encodeURIComponent('Matches!A:O')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      body: JSON.stringify({
        values: [
          [
            id,
            matchDate,
            clean(m.mapId, 80),
            clean(m.mapName, 60),
            t1,
            clean(m.team1Name, 60),
            t2,
            clean(m.team2Name, 60),
            score1,
            score2,
            winnerId,
            clean(m.notes, 300),
            JSON.stringify(stats),
            now,
            categoryId,
          ],
        ],
      }),
    }
  );

  if (rounds.length) {
    const roundValues = rounds.map((r, i) => [uid(), id, i + 1, clean(r.winnerId, 80), now]);
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Rounds!A:E')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({ values: roundValues }),
      }
    );
  }

  const medalScopes = [{ scope: 'match', refId: id }];
  if (categoryId) medalScopes.push({ scope: 'weekly', refId: categoryId });
  await syncScopesToMedalsSheet(token, medalScopes);

  if (preparedDemo) {
    await storeHandlers.commitDemoArchiveRecord({ token, prepared: preparedDemo });
  }
  return { id, preparedDemo };
}

export async function deleteFromSheet(token, key, targetId) {
  const tabName = SHEET_TABS[key];
  const meta = await getSpreadsheetMeta(token);
  const sheetMap = new Map(
    (meta.sheets || []).map((s) => [s.properties.title, s.properties.sheetId])
  );
  const sheetId = sheetMap.get(tabName);
  if (sheetId === undefined) return;

  const colRes = await sheetsFetch(token, `/values/${encodeURIComponent(`${tabName}!A:A`)}`);
  const rows = colRes.values || [];
  const rowIndices = [];
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0] || '') === String(targetId)) {
      rowIndices.push(i);
    }
  }

  let deletedMatchCategoryId = '';
  if (key === 'matches' && sheetMap.has(SHEET_TABS.matches)) {
    const mRes = await sheetsFetch(token, `/values/${encodeURIComponent('Matches!A:O')}`);
    const mRows = mRes.values || [];
    for (let i = 1; i < mRows.length; i++) {
      if (String(mRows[i][0] || '') === String(targetId)) {
        deletedMatchCategoryId = String(mRows[i][14] || '');
        break;
      }
    }
  }

  if (rowIndices.length) {
    await sheetsFetch(token, ':batchUpdate', {
      method: 'POST',
      body: JSON.stringify({
        requests: rowIndices
          .sort((a, b) => b - a)
          .map((rowIndex) => ({
            deleteDimension: {
              range: {
                sheetId,
                dimension: 'ROWS',
                startIndex: rowIndex,
                endIndex: rowIndex + 1,
              },
            },
          })),
      }),
    });
  }

  if (key === 'categories' && sheetMap.has(SHEET_TABS.matches)) {
    const matchRes = await sheetsFetch(token, `/values/${encodeURIComponent('Matches!A:O')}`);
    const mRows = matchRes.values || [];
    const data = [];
    for (let i = 1; i < mRows.length; i++) {
      if (String(mRows[i][14] || '') === String(targetId)) {
        data.push({ range: `Matches!O${i + 1}`, values: [['']] });
      }
    }
    if (data.length) {
      await sheetsFetch(token, '/values:batchUpdate', {
        method: 'POST',
        body: JSON.stringify({ valueInputOption: 'RAW', data }),
      });
    }
    if (sheetMap.has(SHEET_TABS.medals)) {
      await syncScopesToMedalsSheet(token, [{ scope: 'weekly', refId: targetId }]);
    }
  }

  if (key === 'matches') {
    if (sheetMap.has(SHEET_TABS.rounds)) {
      const roundsCol = await sheetsFetch(token, `/values/${encodeURIComponent('Rounds!A:B')}`);
      const rRows = roundsCol.values || [];
      const roundIndices = [];
      for (let i = 1; i < rRows.length; i++) {
        if (String(rRows[i][1] || '') === String(targetId)) {
          roundIndices.push(i);
        }
      }
      if (roundIndices.length) {
        const roundsSheetId = sheetMap.get(SHEET_TABS.rounds);
        await sheetsFetch(token, ':batchUpdate', {
          method: 'POST',
          body: JSON.stringify({
            requests: roundIndices
              .sort((a, b) => b - a)
              .map((rowIndex) => ({
                deleteDimension: {
                  range: {
                    sheetId: roundsSheetId,
                    dimension: 'ROWS',
                    startIndex: rowIndex,
                    endIndex: rowIndex + 1,
                  },
                },
              })),
          }),
        });
      }
    }
    if (sheetMap.has(SHEET_TABS.medals)) {
      const medalScopes = [{ scope: 'match', refId: targetId }];
      if (deletedMatchCategoryId) medalScopes.push({ scope: 'weekly', refId: deletedMatchCategoryId });
      await syncScopesToMedalsSheet(token, medalScopes);
    }
    if (sheetMap.has(SHEET_TABS.demoArchives)) {
      const daSheetId = sheetMap.get(SHEET_TABS.demoArchives);
      const daRes = await sheetsFetch(token, `/values/${encodeURIComponent('DemoArchives!A:I')}`);
      const daRows = daRes.values || [];
      const daIndices = [];
      for (let i = 1; i < daRows.length; i++) {
        if (String(daRows[i][8] || '') === String(targetId)) {
          daIndices.push(i);
        }
      }
      if (daIndices.length) {
        await sheetsFetch(token, ':batchUpdate', {
          method: 'POST',
          body: JSON.stringify({
            requests: daIndices
              .sort((a, b) => b - a)
              .map((rowIndex) => ({
                deleteDimension: {
                  range: {
                    sheetId: daSheetId,
                    dimension: 'ROWS',
                    startIndex: rowIndex,
                    endIndex: rowIndex + 1,
                  },
                },
              })),
          }),
        });
      }
    }
  }

  if (key === 'players' && sheetMap.has(SHEET_TABS.medals)) {
    const medalsSheetId = sheetMap.get(SHEET_TABS.medals);
    const mRes = await sheetsFetch(token, `/values/${encodeURIComponent('Medals!A:D')}`);
    const mRows = mRes.values || [];
    const medalIndices = [];
    for (let i = 1; i < mRows.length; i++) {
      if (String(mRows[i][3] || '') === String(targetId)) {
        medalIndices.push(i);
      }
    }
    if (medalIndices.length) {
      await sheetsFetch(token, ':batchUpdate', {
        method: 'POST',
        body: JSON.stringify({
          requests: medalIndices
            .sort((a, b) => b - a)
            .map((rowIndex) => ({
              deleteDimension: {
                range: {
                  sheetId: medalsSheetId,
                  dimension: 'ROWS',
                  startIndex: rowIndex,
                  endIndex: rowIndex + 1,
                },
              },
            })),
        }),
      });
    }
  }

  if (key === 'players' && sheetMap.has(SHEET_TABS.playerAccounts)) {
    const accSheetId = sheetMap.get(SHEET_TABS.playerAccounts);
    const aRes = await sheetsFetch(token, `/values/${encodeURIComponent('PlayerAccounts!A:A')}`);
    const aRows = aRes.values || [];
    const accIndices = [];
    for (let i = 1; i < aRows.length; i++) {
      if (String(aRows[i][0] || '') === String(targetId)) {
        accIndices.push(i);
      }
    }
    if (accIndices.length) {
      await sheetsFetch(token, ':batchUpdate', {
        method: 'POST',
        body: JSON.stringify({
          requests: accIndices
            .sort((a, b) => b - a)
            .map((rowIndex) => ({
              deleteDimension: {
                range: {
                  sheetId: accSheetId,
                  dimension: 'ROWS',
                  startIndex: rowIndex,
                  endIndex: rowIndex + 1,
                },
              },
            })),
        }),
      });
    }
  }

  if (key === 'players' && sheetMap.has(SHEET_TABS.personalSummaries)) {
    const psSheetId = sheetMap.get(SHEET_TABS.personalSummaries);
    const psRes = await sheetsFetch(token, `/values/${encodeURIComponent('PersonalSummaries!A:A')}`);
    const psRows = psRes.values || [];
    const psIndices = [];
    for (let i = 1; i < psRows.length; i++) {
      if (String(psRows[i][0] || '') === String(targetId)) {
        psIndices.push(i);
      }
    }
    if (psIndices.length) {
      await sheetsFetch(token, ':batchUpdate', {
        method: 'POST',
        body: JSON.stringify({
          requests: psIndices
            .sort((a, b) => b - a)
            .map((rowIndex) => ({
              deleteDimension: {
                range: {
                  sheetId: psSheetId,
                  dimension: 'ROWS',
                  startIndex: rowIndex,
                  endIndex: rowIndex + 1,
                },
              },
            })),
        }),
      });
    }
  }

  if (key === 'players' && sheetMap.has(SHEET_TABS.playerGoals)) {
    const pgSheetId = sheetMap.get(SHEET_TABS.playerGoals);
    const pgRes = await sheetsFetch(token, `/values/${encodeURIComponent('PlayerGoals!A:A')}`);
    const pgRows = pgRes.values || [];
    const pgIndices = [];
    for (let i = 1; i < pgRows.length; i++) {
      if (String(pgRows[i][0] || '') === String(targetId)) {
        pgIndices.push(i);
      }
    }
    if (pgIndices.length) {
      await sheetsFetch(token, ':batchUpdate', {
        method: 'POST',
        body: JSON.stringify({
          requests: pgIndices
            .sort((a, b) => b - a)
            .map((rowIndex) => ({
              deleteDimension: {
                range: {
                  sheetId: pgSheetId,
                  dimension: 'ROWS',
                  startIndex: rowIndex,
                  endIndex: rowIndex + 1,
                },
              },
            })),
        }),
      });
    }
  }
}

export async function saveLobbyToSheet(token, action) {
  if (!sheetsBootstrapped) {
    await ensureTabsAndSetup(token);
    sheetsBootstrapped = true;
  }

  const query = [`${SHEET_TABS.lobby}!A:C`, `${SHEET_TABS.maps}!A:E`]
    .map((r) => `ranges=${encodeURIComponent(r)}`)
    .join('&');
  const batch = await sheetsFetch(token, `/values:batchGet?${query}`);

  const lobbyVals = batch.valueRanges?.[0]?.values || [];
  const mapVals = batch.valueRanges?.[1]?.values || [];
  const parsedMaps = parseSheetRows(mapVals).filter(
    (m) => String(m.active).toLowerCase() !== 'false'
  );
  const activeMaps = parsedMaps.length ? parsedMaps : DEFAULT_MAPS;

  const currentLobby = lobbyVals.length > 1 ? safeJson(lobbyVals[1][1], {}) : {};
  const next = lobbyAction(currentLobby, action || {}, activeMaps);
  const now = new Date().toISOString();
  const json = JSON.stringify(next);

  if (lobbyVals.length > 1) {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Lobby!A2:C2')}?valueInputOption=RAW`,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [['active', json, now]] }),
      }
    );
  } else {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Lobby!A:C')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({ values: [['active', json, now]] }),
      }
    );
  }

  return getAppDataFromSheets(token);
}

export const memoryStore = {
  players: [],
  playerAccounts: [],
  personalSummaries: [],
  playerGoals: [],
  teams: DEFAULT_TEAMS.map((t) => ({ ...t, createdAt: new Date().toISOString() })),
  maps: DEFAULT_MAPS.map((m) => ({ ...m, createdAt: new Date().toISOString() })),
  categories: [],
  matches: [],
  rounds: [],
  medals: [],
  demoArchives: [],
  localDemoFiles: new Map(),
  publicUserGoals: new Map(),
  lobby: createInitialLobby(),
};

export function syncMedalsInMemory(scopeRefs) {
  (scopeRefs || []).forEach(({ scope, refId }) => {
    if (!scope || !refId) return;
    if (scope === 'match') {
      const m = memoryStore.matches.find((item) => String(item.id) === String(refId));
      const computed = m ? computeMatchMedalRecords(m, memoryStore.medals) : [];
      memoryStore.medals = upsertMedalsScope(memoryStore.medals, 'match', refId, computed);
    } else if (scope === 'weekly') {
      const cat = memoryStore.categories.find((c) => String(c.id) === String(refId));
      const catMatches = cat
        ? memoryStore.matches.filter((item) => String(item.categoryId || '') === String(cat.id))
        : [];
      const computed = cat ? computeWeeklyMedalRecords(cat, catMatches, memoryStore.medals) : [];
      memoryStore.medals = upsertMedalsScope(memoryStore.medals, 'weekly', refId, computed);
    }
  });
}

export function getMemoryAppData() {
  return {
    players: sanitizePlayersWithAccounts(memoryStore.players, memoryStore.playerAccounts, memoryStore.personalSummaries, memoryStore.playerGoals),
    teams: memoryStore.teams,
    maps: memoryStore.maps,
    categories: memoryStore.categories,
    matches: memoryStore.matches,
    rounds: memoryStore.rounds,
    medals: memoryStore.medals,
    demoArchives: memoryStore.demoArchives,
    lobbyState: publicLobby(memoryStore.lobby),
  };
}

export function saveCategoryInMemory(item) {
  const name = clean(item.name, 80);
  const description = clean(item.description, 300);
  if (!name) throw createError('نام دسته را وارد کنید.', 400);
  let catId = item.id ? clean(item.id, 80) : '';
  const existing = catId ? memoryStore.categories.find((c) => String(c.id) === catId) : null;
  if (existing) {
    existing.name = name;
    existing.description = description;
  } else {
    catId = catId || uid();
    memoryStore.categories.push({
      id: catId,
      name,
      description,
      createdAt: new Date().toISOString(),
    });
  }
  const affectedCats = new Set([catId]);
  if (Array.isArray(item.matchIds)) {
    const selected = new Set(item.matchIds.map((x) => String(x)));
    memoryStore.matches.forEach((m) => {
      if (selected.has(String(m.id))) {
        if (m.categoryId && String(m.categoryId) !== catId) affectedCats.add(String(m.categoryId));
        m.categoryId = catId;
      } else if (String(m.categoryId || '') === catId) {
        m.categoryId = '';
      }
    });
  }
  syncMedalsInMemory(Array.from(affectedCats).map((id) => ({ scope: 'weekly', refId: id })));
}

export function savePlayerInMemory(item) {
  const name = clean(item.name, 60);
  const teamId = clean(item.teamId, 80);
  if (!name) throw createError('نام بازیکن را وارد کنید.', 400);

  if (isSyntheticPublicUserId(item?.id)) {
    throw createError('شناسهٔ کاربر عمومی نمی‌تواند به فهرست بازیکنان لابی اضافه شود.', 400);
  }
  const existing = item.id ? memoryStore.players.find((p) => String(p.id) === String(item.id)) : null;
  const targetPlayerId = existing ? String(existing.id) : uid();
  const existingAcc = memoryStore.playerAccounts.find((a) => String(a.playerId) === targetPlayerId) || null;
  const mutation = resolveAccountMutation({
    targetPlayerId,
    existingAccount: existingAcc,
    usernameInput: item.username,
    passwordInput: item.password,
    clearAccount: Boolean(item.clearAccount),
  });

  if (mutation.action === 'upsert') {
    const conflict = memoryStore.playerAccounts.find(
      (a) =>
        String(a.playerId) !== targetPlayerId &&
        canonicalUsername(a.username) === canonicalUsername(mutation.record.username)
    );
    if (conflict) {
      throw createError('این نام کاربری قبلاً برای بازیکن دیگری ثبت شده است.', 400);
    }
  }

  if (existing) {
    existing.name = name;
    existing.teamId = teamId;
    if (item.image) existing.image = validateImageDataUrl(item.image);
  } else {
    memoryStore.players.push({
      id: targetPlayerId,
      name,
      teamId,
      image: validateImageDataUrl(item.image),
      createdAt: new Date().toISOString(),
    });
  }

  if (mutation.action === 'delete') {
    memoryStore.playerAccounts = memoryStore.playerAccounts.filter(
      (a) => String(a.playerId) !== targetPlayerId
    );
  } else if (mutation.action === 'upsert') {
    const idx = memoryStore.playerAccounts.findIndex((a) => String(a.playerId) === targetPlayerId);
    if (idx >= 0) {
      memoryStore.playerAccounts[idx] = mutation.record;
    } else {
      memoryStore.playerAccounts.push(mutation.record);
    }
  }
}

export function savePlayerAccountInMemory(item) {
  const targetPlayerId = clean(item?.playerId, 80);
  if (!targetPlayerId || isSyntheticPublicUserId(targetPlayerId)) throw createError('بازیکن را انتخاب کنید.', 400);
  const existingPlayer = memoryStore.players.find((p) => String(p.id) === targetPlayerId);
  if (!existingPlayer) throw createError('بازیکن مورد نظر یافت نشد.', 404);

  const existingAcc = memoryStore.playerAccounts.find((a) => String(a.playerId) === targetPlayerId) || null;
  const mutation = resolveAccountMutation({
    targetPlayerId,
    existingAccount: existingAcc,
    usernameInput: item.username,
    passwordInput: item.password,
    clearAccount: Boolean(item.clearAccount),
  });

  if (mutation.action === 'upsert') {
    const conflict = memoryStore.playerAccounts.find(
      (a) =>
        String(a.playerId) !== targetPlayerId &&
        canonicalUsername(a.username) === canonicalUsername(mutation.record.username)
    );
    if (conflict) {
      throw createError('این نام کاربری قبلاً برای بازیکن دیگری ثبت شده است.', 400);
    }
  }

  if (mutation.action === 'delete') {
    memoryStore.playerAccounts = memoryStore.playerAccounts.filter(
      (a) => String(a.playerId) !== targetPlayerId
    );
  } else if (mutation.action === 'upsert') {
    const idx = memoryStore.playerAccounts.findIndex((a) => String(a.playerId) === targetPlayerId);
    if (idx >= 0) {
      memoryStore.playerAccounts[idx] = mutation.record;
    } else {
      memoryStore.playerAccounts.push(mutation.record);
    }
  }
}

export function saveMatchInMemory(m) {
  const isEdit = Boolean(m.id);
  const id = isEdit ? clean(m.id, 80) : uid();
  const t1 = clean(m.team1Id, 80);
  const t2 = clean(m.team2Id, 80);
  const categoryId = clean(m.categoryId, 80);
  const score1 = num(m.score1);
  const score2 = num(m.score2);
  const players = Array.isArray(m.players) ? m.players : [];
  const stats = players.map((p) => ({
    playerId: clean(p.playerId, 80),
    kills: num(p.kills),
    deaths: num(p.deaths),
    assists: num(p.assists),
    hs: num(p.hs),
    ...(p.headshots != null ? { headshots: num(p.headshots) } : {}),
    damage: num(p.damage),
    adr: num(p.adr),
    ef: num(p.ef),
    ud: num(p.ud),
    mvp: typeof p.mvp === 'boolean' ? (p.mvp ? 1 : 0) : num(p.mvp),
    teamId: clean(p.teamId, 80),
  }));
  const parsedDate = new Date(m.date || Date.now());
  const matchDate = Number.isNaN(parsedDate.getTime()) ? new Date().toISOString() : parsedDate.toISOString();
  const nextMatch = {
    id,
    date: matchDate,
    mapId: clean(m.mapId, 80),
    mapName: clean(m.mapName, 60),
    team1Id: t1,
    team1Name: clean(m.team1Name, 60),
    team2Id: t2,
    team2Name: clean(m.team2Name, 60),
    score1,
    score2,
    winnerId: score1 === score2 ? '' : score1 > score2 ? t1 : t2,
    notes: clean(m.notes, 300),
    stats,
    createdAt: new Date().toISOString(),
    categoryId,
  };

  let prevCategoryId = '';
  if (isEdit) {
    const idx = memoryStore.matches.findIndex((item) => String(item.id) === id);
    if (idx < 0) {
      throw createError('مسابقه مورد نظر برای ویرایش پیدا نشد.', 404);
    }
    prevCategoryId = String(memoryStore.matches[idx].categoryId || '');
    nextMatch.createdAt = memoryStore.matches[idx].createdAt || nextMatch.createdAt;
    memoryStore.matches[idx] = nextMatch;
    memoryStore.rounds = memoryStore.rounds.filter((r) => String(r.matchId) !== id);
  } else {
    memoryStore.matches.push(nextMatch);
  }

  const rounds = Array.isArray(m.rounds) ? m.rounds : [];
  rounds.forEach((r, i) => {
    memoryStore.rounds.push({
      id: uid(),
      matchId: id,
      roundNo: i + 1,
      winnerId: clean(r.winnerId, 80),
      createdAt: new Date().toISOString(),
    });
  });

  const medalScopes = [{ scope: 'match', refId: id }];
  if (categoryId) medalScopes.push({ scope: 'weekly', refId: categoryId });
  if (prevCategoryId && prevCategoryId !== categoryId) medalScopes.push({ scope: 'weekly', refId: prevCategoryId });
  syncMedalsInMemory(medalScopes);
  return id;
}

let appDataSnapshot = null;
let appDataSnapshotAt = 0;

export function setAppDataSnapshot(data) {
  appDataSnapshot = data;
  appDataSnapshotAt = Date.now();
}

export function clearAppDataSnapshot() {
  appDataSnapshot = null;
  appDataSnapshotAt = 0;
}

export async function loadCurrentAppData() {
  const token = await getServiceAccessToken();
  if (!token) return getMemoryAppData();
  if (appDataSnapshot && Date.now() - appDataSnapshotAt < 60_000) {
    return appDataSnapshot;
  }
  const fresh = await getAppDataFromSheets(token);
  setAppDataSnapshot(fresh);
  return fresh;
}

export async function loadPlayerAccountsForAuth() {
  const token = await getServiceAccessToken();
  if (!token) return memoryStore.playerAccounts;
  if (!sheetsBootstrapped) {
    await ensureTabsAndSetup(token);
    sheetsBootstrapped = true;
  }
  const res = await sheetsFetch(token, `/values/${encodeURIComponent('PlayerAccounts!A:I')}`);
  return parseSheetRows(res.values || []);
}

export async function persistPlayerPasswordUpdate({ playerId, currentPassword, newPassword }) {
  const cleanPid = String(playerId || '');
  const accounts = await loadPlayerAccountsForAuth();
  const matched = (accounts || []).find((a) => String(a.playerId) === cleanPid);
  if (!matched) {
    throw createError('حساب کاربری بازیکن یافت نشد.', 404);
  }
  const mustChange = String(matched.mustChangePassword || '').toLowerCase() === 'true';
  if (!mustChange) {
    if (!currentPassword || !verifyPassword(currentPassword, matched.passwordHash)) {
      throw createError('رمز عبور فعلی اشتباه است.', 400);
    }
  } else if (currentPassword && !verifyPassword(currentPassword, matched.passwordHash)) {
    throw createError('رمز عبور فعلی اشتباه است.', 400);
  }
  if (verifyPassword(newPassword, matched.passwordHash)) {
    throw createError('رمز عبور جدید نمی‌تواند با رمز فعلی یکسان باشد.', 400);
  }

  const nextHash = hashPassword(newPassword);
  const now = new Date().toISOString();
  const updatedRecord = {
    playerId: cleanPid,
    username: matched.username,
    passwordHash: nextHash,
    updatedAt: now,
    mustChangePassword: 'false',
    linkedEmail: normalizeLinkedEmail(matched.linkedEmail || ''),
    linkedAt: normalizeLinkedEmail(matched.linkedEmail || '') ? String(matched.linkedAt || '') : '',
    inviteTokenHash: String(matched.inviteTokenHash || ''),
    inviteExpiresAt: String(matched.inviteExpiresAt || ''),
  };

  await persistPlayerAccountRecord(cleanPid, updatedRecord);
  return updatedRecord;
}

export async function persistPlayerAccountRecord(playerId, updatedRecord) {
  const cleanPid = String(playerId || '').trim();
  if (!cleanPid || isSyntheticPublicUserId(cleanPid)) {
    throw createError('شناسهٔ بازیکن نامعتبر است.', 400);
  }
  const token = await getServiceAccessToken();
  if (token) {
    if (!sheetsBootstrapped) {
      await ensureTabsAndSetup(token);
      sheetsBootstrapped = true;
    }
    const rawRes = await sheetsFetch(token, `/values/${encodeURIComponent('PlayerAccounts!A:I')}`);
    await applyPlayerAccountSheetMutation(token, rawRes.values || [], cleanPid, {
      action: 'upsert',
      record: updatedRecord,
    });
  } else {
    const idx = memoryStore.playerAccounts.findIndex((a) => String(a.playerId) === cleanPid);
    if (idx >= 0) memoryStore.playerAccounts[idx] = updatedRecord;
    else memoryStore.playerAccounts.push(updatedRecord);
  }
  return updatedRecord;
}

export function buildFirebasePlayerContext(claims, data, accounts) {
  const uidVal = String(claims?.uid || '').trim();
  const email = String(claims?.email || '').trim().toLowerCase();
  const matchedAccount = (accounts || []).find(
    (a) => a?.linkedEmail && String(a.linkedEmail).trim().toLowerCase() === email
  ) || null;
  const linkedPlayer = matchedAccount
    ? (data?.players || []).find((p) => String(p.id) === String(matchedAccount.playerId) && p.hasAccount) || null
    : null;
  const isLobbyMember = Boolean(linkedPlayer);
  const role = isLobbyMember ? 'community_member' : 'public_user';
  const displayName = clean(claims?.displayName || linkedPlayer?.name || email.split('@')[0] || 'CS2 Player', 40) || 'CS2 Player';
  const avatarUrl = String(claims?.avatarUrl || linkedPlayer?.image || '').trim();
  const user = {
    uid: uidVal,
    email,
    emailVerified: true,
    displayName,
    avatarUrl,
  };
  const player = linkedPlayer
    ? {
        id: String(linkedPlayer.id),
        name: clean(linkedPlayer.name, 60),
        teamId: String(linkedPlayer.teamId || ''),
        image: avatarUrl || String(linkedPlayer.image || ''),
        username: linkedPlayer.username || '',
        mustChangePassword: false,
        authType: 'firebase',
        role,
        isLobbyMember: true,
        uid: uidVal,
        email,
      }
    : {
        id: `fb_${uidVal}`,
        name: displayName,
        teamId: '',
        image: avatarUrl,
        username: '',
        mustChangePassword: false,
        authType: 'firebase',
        role,
        isLobbyMember: false,
        uid: uidVal,
        email,
      };
  return { user, player, role, isLobbyMember, linkedLobbyPlayerId: linkedPlayer ? String(linkedPlayer.id) : '' };
}

export async function loadPersonalSummaryForPlayer(playerId) {
  const pid = String(playerId || '');
  if (isSyntheticPublicUserId(pid)) {
    return { playerId: pid, enabled: false, updatedAt: '', summary: null, isolated: true };
  }
  const token = await getServiceAccessToken();
  if (token) {
    if (!sheetsBootstrapped) {
      await ensureTabsAndSetup(token);
      sheetsBootstrapped = true;
    }
    const res = await sheetsFetch(token, `/values/${encodeURIComponent('PersonalSummaries!A:D')}`);
    const rows = parseSheetRows(res.values || []);
    const matched = rows.find((r) => String(r.playerId || '') === pid);
    if (!matched) {
      return { playerId: pid, enabled: false, updatedAt: '', summary: null };
    }
    const enabled = String(matched.enabled || '').toLowerCase() === 'true';
    const rawObj = safeJson(matched.summaryJson, null);
    return {
      playerId: pid,
      enabled,
      updatedAt: String(matched.updatedAt || ''),
      summary: rawObj && typeof rawObj === 'object' ? sanitizePersonalSummaryPayload(rawObj) : null,
    };
  }
  const mem = memoryStore.personalSummaries.find((r) => String(r.playerId) === pid);
  if (!mem) {
    return { playerId: pid, enabled: false, updatedAt: '', summary: null };
  }
  return {
    playerId: pid,
    enabled: Boolean(mem.enabled),
    updatedAt: String(mem.updatedAt || ''),
    summary: mem.summary ? sanitizePersonalSummaryPayload(mem.summary) : null,
  };
}

export async function savePersonalSummaryForPlayer(playerId, { enabled, summary, clear = false }) {
  const pid = clean(playerId, 80);
  if (!pid) throw createError('شناسه بازیکن الزامی است.', 400);
  if (isSyntheticPublicUserId(pid)) {
    throw createError(tServer('fa', 'publicLobbyForbidden'), 403);
  }
  const now = new Date().toISOString();
  const existing = await loadPersonalSummaryForPlayer(pid);

  const nextEnabled = Boolean(enabled);
  const nextSummary = clear
    ? null
    : summary && typeof summary === 'object'
      ? sanitizePersonalSummaryPayload(summary)
      : existing.summary;
  const summaryJson = nextSummary ? JSON.stringify(nextSummary) : '';

  const token = await getServiceAccessToken();
  if (token) {
    if (!sheetsBootstrapped) {
      await ensureTabsAndSetup(token);
      sheetsBootstrapped = true;
    }
    const rawRes = await sheetsFetch(token, `/values/${encodeURIComponent('PersonalSummaries!A:D')}`);
    const rows = rawRes.values || [];
    let foundRowIndex = -1;
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0] || '') === pid) {
        foundRowIndex = i;
        break;
      }
    }
    if (foundRowIndex >= 0) {
      const rowNum = foundRowIndex + 1;
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent(`PersonalSummaries!A${rowNum}:D${rowNum}`)}?valueInputOption=RAW`,
        {
          method: 'PUT',
          body: JSON.stringify({
            values: [[pid, nextEnabled ? 'true' : 'false', summaryJson, now]],
          }),
        }
      );
    } else {
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent('PersonalSummaries!A:D')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          body: JSON.stringify({
            values: [[pid, nextEnabled ? 'true' : 'false', summaryJson, now]],
          }),
        }
      );
    }
  } else {
    const idx = memoryStore.personalSummaries.findIndex((r) => String(r.playerId) === pid);
    const rec = {
      playerId: pid,
      enabled: nextEnabled,
      summary: nextSummary,
      updatedAt: now,
    };
    if (idx >= 0) memoryStore.personalSummaries[idx] = rec;
    else memoryStore.personalSummaries.push(rec);
  }

  clearAppDataSnapshot();
  invalidateDemoCaches();
  storeHandlers.onInvalidateAiCache();
  return {
    playerId: pid,
    enabled: nextEnabled,
    updatedAt: now,
    summary: nextSummary,
  };
}

export async function loadPlayerGoalForPlayer(playerId, locale = 'fa') {
  const pid = String(playerId || '');
  if (isSyntheticPublicUserId(pid)) {
    const rec = memoryStore.publicUserGoals.get(pid);
    if (!rec) return { playerId: pid, updatedAt: '', goal: null };
    return {
      playerId: pid,
      updatedAt: String(rec.updatedAt || ''),
      goal: sanitizeNextMatchGoalPayload(rec.goal, pid, locale),
    };
  }
  const token = await getServiceAccessToken();
  if (token) {
    if (!sheetsBootstrapped) {
      await ensureTabsAndSetup(token);
      sheetsBootstrapped = true;
    }
    const res = await sheetsFetch(token, `/values/${encodeURIComponent('PlayerGoals!A:C')}`);
    const rows = parseSheetRows(res.values || []);
    const matched = rows.find((r) => String(r.playerId || '') === pid);
    if (!matched) {
      return { playerId: pid, updatedAt: '', goal: null };
    }
    const rawGoal = safeJson(matched.goalJson, null);
    return {
      playerId: pid,
      updatedAt: String(matched.updatedAt || ''),
      goal: sanitizeNextMatchGoalPayload(rawGoal, pid, locale),
    };
  }
  const mem = memoryStore.playerGoals.find((r) => String(r.playerId) === pid);
  if (!mem) {
    return { playerId: pid, updatedAt: '', goal: null };
  }
  return {
    playerId: pid,
    updatedAt: String(mem.updatedAt || ''),
    goal: sanitizeNextMatchGoalPayload(mem.goal, pid, locale),
  };
}

export async function savePlayerGoalForPlayer(playerId, goalInput, locale = 'fa') {
  const pid = clean(playerId, 80);
  if (!pid) throw createError(tServer(locale, 'playerIdRequired'), 400);
  const now = new Date().toISOString();
  const isDelete = goalInput === null || Boolean(goalInput?.clear);
  let nextGoal = null;
  if (!isDelete) {
    const existing = await loadPlayerGoalForPlayer(pid, locale);
    nextGoal = sanitizeNextMatchGoalPayload(
      {
        ...(goalInput && typeof goalInput === 'object' ? goalInput : {}),
        createdAt: clean(goalInput?.createdAt, 40) || existing.goal?.createdAt || now,
        updatedAt: now,
      },
      pid,
      locale
    );
    if (!nextGoal) {
      throw createError(tServer(locale, 'goalTextRequired'), 400);
    }
  }
  if (isSyntheticPublicUserId(pid)) {
    if (nextGoal) {
      memoryStore.publicUserGoals.set(pid, { playerId: pid, goal: nextGoal, updatedAt: now });
    } else {
      memoryStore.publicUserGoals.delete(pid);
    }
    return {
      playerId: pid,
      updatedAt: now,
      goal: nextGoal,
    };
  }
  const goalJson = nextGoal ? JSON.stringify(nextGoal) : '';

  const token = await getServiceAccessToken();
  if (token) {
    if (!sheetsBootstrapped) {
      await ensureTabsAndSetup(token);
      sheetsBootstrapped = true;
    }
    const rawRes = await sheetsFetch(token, `/values/${encodeURIComponent('PlayerGoals!A:C')}`);
    const rows = rawRes.values || [];
    let foundRowIndex = -1;
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0] || '') === pid) {
        foundRowIndex = i;
        break;
      }
    }
    if (foundRowIndex >= 0) {
      const rowNum = foundRowIndex + 1;
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent(`PlayerGoals!A${rowNum}:C${rowNum}`)}?valueInputOption=RAW`,
        {
          method: 'PUT',
          body: JSON.stringify({
            values: [[pid, goalJson, now]],
          }),
        }
      );
    } else if (nextGoal) {
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent('PlayerGoals!A:C')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          body: JSON.stringify({
            values: [[pid, goalJson, now]],
          }),
        }
      );
    }
  } else {
    const idx = memoryStore.playerGoals.findIndex((r) => String(r.playerId) === pid);
    if (nextGoal) {
      const rec = { playerId: pid, goal: nextGoal, updatedAt: now };
      if (idx >= 0) memoryStore.playerGoals[idx] = rec;
      else memoryStore.playerGoals.push(rec);
    } else if (idx >= 0) {
      memoryStore.playerGoals.splice(idx, 1);
    }
  }

  return {
    playerId: pid,
    updatedAt: now,
    goal: nextGoal,
  };
}

export async function loadAllPlayerGoalsMap() {
  const map = new Map();
  const token = await getServiceAccessToken();
  if (token) {
    if (!sheetsBootstrapped) {
      await ensureTabsAndSetup(token);
      sheetsBootstrapped = true;
    }
    const res = await sheetsFetch(token, `/values/${encodeURIComponent('PlayerGoals!A:C')}`);
    const rows = parseSheetRows(res.values || []);
    rows.forEach((r) => {
      const pid = String(r.playerId || '');
      if (!pid) return;
      const g = sanitizeNextMatchGoalPayload(safeJson(r.goalJson, null), pid);
      if (g) map.set(pid, g);
    });
    return map;
  }
  (memoryStore.playerGoals || []).forEach((r) => {
    const pid = String(r.playerId || '');
    if (!pid) return;
    const g = sanitizeNextMatchGoalPayload(r.goal, pid);
    if (g) map.set(pid, g);
  });
  return map;
}
