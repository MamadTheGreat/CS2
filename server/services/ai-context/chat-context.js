/* AI Context — Tactical Profiles, Demo Extras & Full Chatbot Site Context Builder */
import { normalizeServerLocale, formatServerDateByLocale, tServer } from '../../locales/registry.js';
import { createError } from '../../middleware/security-headers.js';
import { clean, num, mvpVal, scoreForMatchServer } from '../sheets-store.js';
import { normMatchToken } from '../demo-pipeline.js';
import {
  createRadarHotspotsAccumulator,
  collectPlayerRadarHotspotsIntoAcc,
  finalizeRadarHotspotsSummary,
  MISTAKE_DEFINITIONS,
  V7_INDIVIDUAL_VERDICT_CODES,
  V7_UTILITY_VERDICT_CODES,
  V7_TEAM_VERDICT_CODES,
  normalizeVerdictsSummaryV7,
  evaluateMatchVerdicts,
  evaluatePlayerVerdicts,
  buildTacticalFactSheet,
  formatTacticalFactSheetForPrompt,
  buildSceneGroundingSummary,
  formatSceneGroundingSummaryLine,
} from '../demo-insights.js';
import { computeRankBenchmarkComparison } from '../rank-engine.js';
import { personalMapAdviceEngine, computeLobbyTacticalAnalysis } from '../map-advice.js';
import { sanitizeRadarFocusInput } from './calibration-policy.js';
import { computeMultiMatchTrends, compareGroupVsPersonalProfiles } from './trends-comparison.js';
import { sanitizeCoachSceneContext, sanitizeSceneSnapshot } from '../../../public/js/core/coach-scene-context.js';
import {
  STATIC_CLUB_NAME_LEAK_RE,
  containsClubNameLeak,
  extractDynamicClubTerms,
  scrubClubLeakText,
  scrubClubLeaksInValue,
} from '../ai-tools/ownership-guard.js';

const FORBIDDEN_SNAPSHOT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function hasForbiddenSnapshotKeyDeep(node, depth = 0) {
  if (depth > 6 || !node || typeof node !== 'object') return false;
  if (Array.isArray(node)) {
    for (const item of node) {
      if (hasForbiddenSnapshotKeyDeep(item, depth + 1)) return true;
    }
    return false;
  }
  for (const key of Object.keys(node)) {
    if (FORBIDDEN_SNAPSHOT_KEYS.has(key)) return true;
    if (hasForbiddenSnapshotKeyDeep(node[key], depth + 1)) return true;
  }
  return false;
}

/**
 * Server-side security & solo_pro anti-leak sanitizer for `CoachSceneContext.sceneSnapshot` (Action 1.1.4).
 * - Rejects `null`/`undefined`/invalid objects or deep prototype-pollution keys (`__proto__`, `constructor`, `prototype`).
 * - Enforces hard numeric ranges (`radarX/Y ∈ [0..1024]`, `hp ∈ [0..100]`, `yawDeg ∈ [-360..360]`) and drops `NaN`/`Infinity`.
 * - Strips all unknown keys via `sanitizeSceneSnapshot`.
 * - Scrubs 5v5 club names (`بهاره`, `فرتنگ`, dynamic club terms) in `solo_pro` mode.
 */
export function sanitizeSceneSnapshotInput(rawSnapshot, opt = {}) {
  if (rawSnapshot === null || rawSnapshot === undefined) return null;
  if (typeof rawSnapshot !== 'object' || Array.isArray(rawSnapshot)) return null;
  if (hasForbiddenSnapshotKeyDeep(rawSnapshot)) return null;

  const cleanSnap = sanitizeSceneSnapshot(rawSnapshot);
  if (!cleanSnap) return null;

  const coachingMode = opt?.coachingMode || 'solo_pro';
  const isSolo = coachingMode === 'solo_pro';
  if (!isSolo) return attachSnapshotCapabilityFlags(cleanSnap, rawSnapshot);

  const dynamicClubTerms = Array.isArray(opt?.dynamicClubTerms) ? opt.dynamicClubTerms : [];
  const leakOpts = { dynamicClubTerms, includeClubCopy: true };
  const scrubField = (val) => {
    if (typeof val !== 'string' || !val) return val ?? null;
    if (!containsClubNameLeak(val, leakOpts)) return val;
    const cleaned = scrubClubLeakText(val, { ...leakOpts, replacement: '' });
    return cleaned || null;
  };
  const scrubIdField = (val) => {
    if (typeof val !== 'string' || !val) return val ?? null;
    return containsClubNameLeak(val, leakOpts) ? null : val;
  };

  if (cleanSnap.focusPlayer) {
    cleanSnap.focusPlayer = {
      ...cleanSnap.focusPlayer,
      playerId: scrubIdField(cleanSnap.focusPlayer.playerId),
      ...(cleanSnap.focusPlayer.displayName !== undefined ? { displayName: scrubField(cleanSnap.focusPlayer.displayName) } : {}),
      ...(cleanSnap.focusPlayer.display_name !== undefined ? { display_name: scrubField(cleanSnap.focusPlayer.display_name) } : {}),
      callout: scrubField(cleanSnap.focusPlayer.callout),
      activeWeapon: scrubField(cleanSnap.focusPlayer.activeWeapon),
    };
  }

  if (cleanSnap.bomb) {
    cleanSnap.bomb = {
      ...cleanSnap.bomb,
      callout: scrubField(cleanSnap.bomb.callout),
    };
  }

  if (Array.isArray(cleanSnap.players)) {
    cleanSnap.players = cleanSnap.players.map((p, idx) => {
      const safeLabel = (typeof p.slotLabel === 'string' && p.slotLabel && !containsClubNameLeak(p.slotLabel, leakOpts))
        ? p.slotLabel
        : (p.side ? `${p.side}${idx + 1}` : `P${idx + 1}`);
      return {
        ...p,
        slotLabel: safeLabel,
        ...(p.playerId !== undefined ? { playerId: scrubIdField(p.playerId) } : {}),
        ...(p.displayName !== undefined ? { displayName: scrubField(p.displayName) } : {}),
        ...(p.display_name !== undefined ? { display_name: scrubField(p.display_name) } : {}),
        callout: scrubField(p.callout),
        activeWeapon: scrubField(p.activeWeapon),
      };
    });
  }

  return attachSnapshotCapabilityFlags(cleanSnap, rawSnapshot);
}

function attachSnapshotCapabilityFlags(cleanSnap, rawSnapshot) {
  const validFrames = new Set(['incident_frame', 'deep_snapshot', 'event_partial', 'none']);
  const rawFrame = typeof rawSnapshot?.frame_source === 'string'
    ? rawSnapshot.frame_source.trim().toLowerCase()
    : '';
  const frameSource = validFrames.has(rawFrame)
    ? (cleanSnap.hasRealSnapshot === true ? rawFrame : 'none')
    : (cleanSnap.hasRealSnapshot === true ? 'incident_frame' : 'none');

  const players = Array.isArray(cleanSnap.players) ? cleanSnap.players.filter((p) => p && typeof p === 'object') : [];
  const playersWithInv = players.filter((p) => p.inventory != null);
  let inventoryScope = 'unavailable';
  if (players.length > 0 && playersWithInv.length === players.length) {
    inventoryScope = 'all_alive';
  } else if (cleanSnap.focusPlayer?.inventory != null || playersWithInv.length > 0) {
    inventoryScope = 'victim_only';
  }
  return {
    ...cleanSnap,
    frame_source: frameSource,
    inventory_scope: inventoryScope,
    teammate_inventory_available: inventoryScope === 'all_alive',
  };
}

export function buildPersonalDemoArchivesList(personalMatches = []) {
  return (Array.isArray(personalMatches) ? personalMatches : [])
    .filter((m) => m?.demoArchive && (m.demoArchive.overviewFileId || m.demoArchive.deepFileId))
    .map((m) => ({
      isPersonal: true,
      folderId: m.demoArchive.folderId || '',
      folderName: m.demoArchive.folderName || `${String(m.date || '').slice(0, 10)}_${m.mapName}`,
      siteMatchId: String(m.id),
      personalMatchId: String(m.id),
      mapName: m.mapName || 'Unknown',
      scoreSummary: `${num(m.team1Score)}:${num(m.team2Score)} (${m.result})`,
      contractFormat: m.demoArchive.contractFormat || 'cs2-ai-v1',
      matchFileId: m.demoArchive.overviewFileId || '',
      matchFileName: m.demoArchive.overviewFileName || 'overview.json',
      rawFileId: m.demoArchive.deepFileId || '',
      rawFileName: m.demoArchive.deepFileName || 'deep.json',
      reportFileId: m.demoArchive.reportFileId || '',
      createdAt: m.date || '',
    }));
}

export function computePersonalTacticalProfile(player, personalMatches = [], mapFilterName = '', locale = 'fa') {
  const normLocale = normalizeServerLocale(locale) || 'fa';
  const mapNorm = normMatchToken(mapFilterName);
  const scoped = (Array.isArray(personalMatches) ? personalMatches : []).filter((m) => {
    if (!mapNorm) return true;
    return normMatchToken(m.mapName) === mapNorm;
  });

  let games = 0, wins = 0, losses = 0, ties = 0;
  let kills = 0, deaths = 0, assists = 0, damage = 0, adrSum = 0, hsSum = 0, ef = 0, ud = 0, mvp = 0, scoreSum = 0;
  const byMap = new Map();
  const byMode = new Map();
  const recentGames = [];

  scoped.forEach((m) => {
    games += 1;
    if (m.result === 'W') wins += 1;
    else if (m.result === 'L') losses += 1;
    else ties += 1;

    const st = m.stats || {};
    const gScore = scoreForMatchServer(st);
    const k = num(st.kills), d = num(st.deaths), a = num(st.assists);
    const dmg = num(st.damage), adr = num(st.adr), hs = Math.min(100, num(st.hs));
    const gEf = num(st.ef), gUd = num(st.ud), gMvp = mvpVal(st.mvp);

    kills += k;
    deaths += d;
    assists += a;
    damage += dmg;
    adrSum += adr;
    hsSum += hs;
    ef += gEf;
    ud += gUd;
    mvp += gMvp;
    scoreSum += gScore;

    const mLabel = clean(m.mapName, 40) || 'Unknown';
    const mc = byMap.get(mLabel) || { mapName: mLabel, games: 0, wins: 0, kills: 0, deaths: 0, adrSum: 0, scoreSum: 0 };
    mc.games += 1;
    if (m.result === 'W') mc.wins += 1;
    mc.kills += k;
    mc.deaths += d;
    mc.adrSum += adr;
    mc.scoreSum += gScore;
    byMap.set(mLabel, mc);

    const modeKey = m.mode || 'premier';
    const md = byMode.get(modeKey) || { mode: modeKey, games: 0, wins: 0, kills: 0, deaths: 0 };
    md.games += 1;
    if (m.result === 'W') md.wins += 1;
    md.kills += k;
    md.deaths += d;
    byMode.set(modeKey, md);

    recentGames.push({
      id: m.id,
      date: String(m.date || '').slice(0, 10),
      mapName: mLabel,
      mode: modeKey,
      source: m.source,
      scoreline: `${m.team1Score}:${m.team2Score}`,
      result: m.result,
      won: m.result === 'W',
      kills: k,
      deaths: d,
      assists: a,
      hsPct: Math.round(hs),
      adr: Math.round(adr * 10) / 10,
      ef: gEf,
      ud: gUd,
      mvp: gMvp,
      rating: gScore,
      hasDemoArchive: Boolean(m.demoArchive?.overviewFileId),
    });
  });

  if (!games) {
    return null;
  }

  return {
    player: {
      id: String(player.id),
      name: clean(player.name, 60),
    },
    scopeLabel: mapFilterName
      ? tServer(normLocale, 'personalScopeMap', { map: mapFilterName })
      : tServer(normLocale, 'personalScopeAll'),
    statsSummary: {
      games,
      wins,
      losses,
      ties,
      winRatePct: Math.round((wins / games) * 100),
      avgScore: Math.round((scoreSum / games) * 10) / 10,
      kd: Math.round((deaths > 0 ? kills / deaths : kills) * 100) / 100,
      adrAvg: Math.round((adrSum / games) * 10) / 10,
      hsPct: Math.round(hsSum / games),
      kills,
      deaths,
      assists,
      assistsPerGame: Math.round((assists / games) * 10) / 10,
      efPerGame: Math.round((ef / games) * 10) / 10,
      udPerGame: Math.round((ud / games) * 10) / 10,
      mvpTotal: mvp,
      demosCount: scoped.filter((m) => m.demoArchive?.overviewFileId).length,
    },
    modeBreakdown: Array.from(byMode.values()).map((md) => ({
      mode: md.mode,
      games: md.games,
      winRate: Math.round((md.wins / md.games) * 100),
      kd: Math.round((md.deaths > 0 ? md.kills / md.deaths : md.kills) * 100) / 100,
    })),
    mapBreakdown: Array.from(byMap.values())
      .map((mc) => ({
        mapName: mc.mapName,
        games: mc.games,
        winRate: Math.round((mc.wins / mc.games) * 100),
        kd: Math.round((mc.deaths > 0 ? mc.kills / mc.deaths : mc.kills) * 100) / 100,
        adrAvg: Math.round((mc.adrSum / mc.games) * 10) / 10,
        avgScore: Math.round((mc.scoreSum / mc.games) * 10) / 10,
      }))
      .sort((a, b) => b.avgScore - a.avgScore || b.games - a.games),
    recentGames: recentGames.slice(-8),
    trends: computeMultiMatchTrends(
      recentGames.map((g) => ({
        date: g.date,
        won: g.result === 'W' ? true : (g.result === 'L' ? false : null),
        kills: g.kills,
        deaths: g.deaths,
        hsPct: g.hsPct,
        adr: g.adr,
        ef: g.ef,
        ud: g.ud,
      })),
      { sourceLabel: 'personal', windowSize: 5, minPerWindow: 3, locale: normLocale },
    ),
  };
}

export function matchMatchesScope(match, categoryId, mapId, dataMaps) {
  if (categoryId === '__none__' && match.categoryId) return false;
  if (categoryId && categoryId !== '__none__' && String(match.categoryId || '') !== String(categoryId)) return false;
  if (mapId) {
    const mapObj = (dataMaps || []).find((m) => String(m.id) === String(mapId));
    const targetName = mapObj?.name || '';
    if (String(match.mapId) !== String(mapId) && (!targetName || match.mapName !== targetName)) return false;
  }
  return true;
}

export function computePlayerTacticalProfile(data, playerId, categoryId = '', mapId = '', locale = 'fa') {
  const normLocale = normalizeServerLocale(locale) || 'fa';
  const player = (data.players || []).find((p) => String(p.id) === String(playerId));
  if (!player) throw createError(tServer(normLocale, 'playerNotFound'), 404);

  const scopedMatches = (data.matches || []).filter((m) => matchMatchesScope(m, categoryId, mapId, data.maps));
  const playerTeam = (data.teams || []).find((t) => String(t.id) === String(player.teamId));

  let games = 0, wins = 0, losses = 0, kills = 0, deaths = 0, assists = 0, damage = 0, adrSum = 0, hsSum = 0, ef = 0, ud = 0, mvp = 0, scoreSum = 0;
  const recentGames = [];
  const byMap = new Map();

  let lobbyGames = 0, lobbyKills = 0, lobbyDeaths = 0, lobbyAssists = 0, lobbyDamage = 0, lobbyAdrSum = 0, lobbyHsSum = 0, lobbyEf = 0, lobbyUd = 0, lobbyScoreSum = 0;

  scopedMatches.forEach((m) => {
    const stats = Array.isArray(m.stats) ? m.stats : [];
    stats.forEach((s) => {
      if (!s || !s.playerId) return;
      const gScore = scoreForMatchServer(s);
      lobbyGames += 1;
      lobbyKills += num(s.kills);
      lobbyDeaths += num(s.deaths);
      lobbyAssists += num(s.assists);
      lobbyDamage += num(s.damage);
      lobbyAdrSum += num(s.adr);
      lobbyHsSum += Math.min(100, num(s.hs));
      lobbyEf += num(s.ef);
      lobbyUd += num(s.ud);
      lobbyScoreSum += gScore;

      if (String(s.playerId) !== String(player.id)) return;
      games += 1;
      const won = m.winnerId && String(m.winnerId) === String(s.teamId);
      if (won) wins += 1;
      const gKills = num(s.kills);
      const gDeaths = num(s.deaths);
      const gAssists = num(s.assists);
      const gHs = Math.min(100, num(s.hs));
      const gDmg = num(s.damage);
      const gAdr = num(s.adr);
      const gEf = num(s.ef);
      const gUd = num(s.ud);
      const gMvp = mvpVal(s.mvp);

      kills += gKills;
      deaths += gDeaths;
      assists += gAssists;
      hsSum += gHs;
      damage += gDmg;
      adrSum += gAdr;
      ef += gEf;
      ud += gUd;
      mvp += gMvp;
      scoreSum += gScore;

      const mLabel = clean(m.mapName, 40) || 'Unknown';
      const mapCur = byMap.get(mLabel) || { mapName: mLabel, games: 0, wins: 0, kills: 0, deaths: 0, adrSum: 0, scoreSum: 0 };
      mapCur.games += 1;
      if (won) mapCur.wins += 1;
      mapCur.kills += gKills;
      mapCur.deaths += gDeaths;
      mapCur.adrSum += gAdr;
      mapCur.scoreSum += gScore;
      byMap.set(mLabel, mapCur);

      recentGames.push({
        date: String(m.date || '').slice(0, 10),
        mapName: mLabel,
        scoreline: `${num(m.score1)}:${num(m.score2)}`,
        won: Boolean(won),
        kills: gKills,
        deaths: gDeaths,
        assists: gAssists,
        hsPct: Math.round(gHs),
        adr: Math.round(gAdr * 10) / 10,
        ef: gEf,
        ud: gUd,
        mvp: gMvp,
        rating: gScore,
      });
    });
  });

  if (!games) {
    throw createError(tServer(normLocale, 'noGroupMatchesInFilter'), 400);
  }

  const kd = Math.round((deaths > 0 ? kills / deaths : kills) * 100) / 100;
  const avgScore = Math.round((scoreSum / games) * 10) / 10;
  const adrAvg = Math.round((adrSum / games) * 10) / 10;
  const hsPct = Math.round(hsSum / games);
  const winRate = Math.round((wins / games) * 100);
  const efPerGame = Math.round((ef / games) * 10) / 10;
  const udPerGame = Math.round((ud / games) * 10) / 10;
  const assistsPerGame = Math.round((assists / games) * 10) / 10;

  const lobbyAverages = lobbyGames ? {
    avgScore: Math.round((lobbyScoreSum / lobbyGames) * 10) / 10,
    kd: Math.round((lobbyDeaths > 0 ? lobbyKills / lobbyDeaths : lobbyKills) * 100) / 100,
    adrAvg: Math.round((lobbyAdrSum / lobbyGames) * 10) / 10,
    hsPct: Math.round(lobbyHsSum / lobbyGames),
    efPerGame: Math.round((lobbyEf / lobbyGames) * 10) / 10,
    udPerGame: Math.round((lobbyUd / lobbyGames) * 10) / 10,
    assistsPerGame: Math.round((lobbyAssists / lobbyGames) * 10) / 10,
  } : null;

  const mapBreakdown = Array.from(byMap.values())
    .map((m) => ({
      mapName: m.mapName,
      games: m.games,
      winRate: Math.round((m.wins / m.games) * 100),
      kd: Math.round((m.deaths > 0 ? m.kills / m.deaths : m.kills) * 100) / 100,
      adrAvg: Math.round((m.adrSum / m.games) * 10) / 10,
      avgScore: Math.round((m.scoreSum / m.games) * 10) / 10,
    }))
    .sort((a, b) => b.avgScore - a.avgScore || b.games - a.games);

  const catObj = categoryId && categoryId !== '__none__'
    ? (data.categories || []).find((c) => String(c.id) === String(categoryId))
    : null;
  const mapObj = mapId ? (data.maps || []).find((m) => String(m.id) === String(mapId)) : null;
  const scopeParts = [
    categoryId === '__none__'
      ? tServer(normLocale, 'uncategorizedGames')
      : (catObj ? tServer(normLocale, 'categoryLabel', { name: catObj.name }) : tServer(normLocale, 'allCategories')),
    mapObj ? tServer(normLocale, 'mapLabel', { name: mapObj.name }) : tServer(normLocale, 'allMaps'),
  ];

  return {
    player: {
      id: String(player.id),
      name: clean(player.name, 60),
      teamName: clean(playerTeam?.name || '', 60) || tServer(normLocale, 'noBaseTeam'),
    },
    scopeLabel: scopeParts.join(' · '),
    statsSummary: {
      games,
      wins,
      winRate,
      avgScore,
      kd,
      hsPct,
      adrAvg,
      assists,
      assistsPerGame,
      damage,
      ef,
      efPerGame,
      ud,
      udPerGame,
      mvp,
    },
    lobbyAverages,
    mapBreakdown,
    recentGames: recentGames.slice(-5),
    trends: computeMultiMatchTrends(
      recentGames.map((g) => ({
        date: g.date,
        won: g.won,
        kills: g.kills,
        deaths: g.deaths,
        hsPct: g.hsPct,
        adr: g.adr,
        ef: g.ef,
        ud: g.ud,
      })),
      { sourceLabel: 'group', windowSize: 5, minPerWindow: 3, locale: normLocale },
    ),
    _allGamesForTrends: recentGames.map((g) => ({
      date: g.date,
      won: g.won,
      kills: g.kills,
      deaths: g.deaths,
      hsPct: g.hsPct,
      adr: g.adr,
      ef: g.ef,
      ud: g.ud,
    })),
  };
}

export function normalizeMistakesContextSummary(raw, fallbackMapName = '') {
  if (!raw || typeof raw !== 'object') return null;

  const mapLabel = clean(fallbackMapName || '', 40);
  const srcSummary = raw.summary && typeof raw.summary === 'object' ? raw.summary : raw;
  const rawMistakesList = Array.isArray(raw.mistakes) ? raw.mistakes : [];

  const statusRaw = clean(srcSummary.status || raw.status || '', 24).toLowerCase();
  const hasExplicitStatus = ['available', 'limited', 'unavailable'].includes(statusRaw);
  if (statusRaw === 'unavailable') return null;

  const byCode = {};
  let hasValidTotals = false;
  let total = 0;
  let high = 0;
  let medium = 0;
  let low = 0;

  const validV7MistakeSet = new Set([
    ...(Array.isArray(V7_INDIVIDUAL_VERDICT_CODES) ? V7_INDIVIDUAL_VERDICT_CODES : []),
    ...(Array.isArray(V7_UTILITY_VERDICT_CODES) ? V7_UTILITY_VERDICT_CODES : []),
    ...(Array.isArray(V7_TEAM_VERDICT_CODES) ? V7_TEAM_VERDICT_CODES : []),
  ]);
  const isKnownMistakeCode = (c) => Boolean(c && (MISTAKE_DEFINITIONS[c] || validV7MistakeSet.has(c)));

  if (srcSummary.by_code && typeof srcSummary.by_code === 'object') {
    for (const [k, v] of Object.entries(srcSummary.by_code)) {
      if (!isKnownMistakeCode(k)) continue;
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) {
        byCode[k] = Math.round(n);
      }
    }
  }

  const rawTotal = srcSummary.total;
  if (rawTotal !== null && rawTotal !== undefined && rawTotal !== '' && Number.isFinite(Number(rawTotal))) {
    hasValidTotals = true;
    high = Math.max(0, Math.round(Number(srcSummary.high) || 0));
    medium = Math.max(0, Math.round(Number(srcSummary.medium) || 0));
    low = Math.max(0, Math.round(Number(srcSummary.low) || 0));
    total = Math.max(0, Math.round(Number(rawTotal)));
    if (total === 0 && (high + medium + low) > 0) total = high + medium + low;
  } else if (rawMistakesList.length > 0 || (hasExplicitStatus && statusRaw !== 'unavailable')) {
    hasValidTotals = true;
    for (const mk of rawMistakesList) {
      if (!mk || typeof mk !== 'object') continue;
      const code = clean(mk.code || '', 48);
      if (!code || !isKnownMistakeCode(code)) continue;
      const sev = clean(mk.severity || MISTAKE_DEFINITIONS[code]?.severity || 'medium', 12);
      byCode[code] = (byCode[code] || 0) + 1;
      if (sev === 'high') high += 1;
      else if (sev === 'low') low += 1;
      else medium += 1;
    }
    total = high + medium + low;
  }

  if (!hasValidTotals) return null;

  let topMistakeCodes = [];
  if (Array.isArray(raw.topMistakeCodes) && raw.topMistakeCodes.length > 0) {
    topMistakeCodes = raw.topMistakeCodes
      .filter((it) => it && isKnownMistakeCode(it.code) && Number(it.count) > 0)
      .slice(0, 5)
      .map((it) => ({
        code: clean(it.code, 48),
        count: Math.max(1, Math.round(Number(it.count))),
        severity: clean(it.severity || MISTAKE_DEFINITIONS[it.code]?.severity || 'medium', 12),
        category: clean(it.category || MISTAKE_DEFINITIONS[it.code]?.category || 'other', 24),
      }));
  } else {
    topMistakeCodes = Object.entries(byCode)
      .filter(([, cnt]) => cnt > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([code, count]) => ({
        code,
        count,
        severity: MISTAKE_DEFINITIONS[code]?.severity || 'medium',
        category: MISTAKE_DEFINITIONS[code]?.category || 'other',
      }));
  }

  let topMistakeZones = [];
  if (Array.isArray(raw.topMistakeZones) && raw.topMistakeZones.length > 0) {
    topMistakeZones = raw.topMistakeZones
      .filter((z) => z && clean(z.callout || '', 48) && isKnownMistakeCode(z.code) && Number(z.count) > 0)
      .slice(0, 4)
      .map((z) => ({
        mapName: clean(z.mapName || mapLabel || '', 40) || null,
        callout: clean(z.callout, 48),
        code: clean(z.code, 48),
        count: Math.max(1, Math.round(Number(z.count))),
      }));
  } else if (rawMistakesList.length > 0) {
    const zMap = new Map();
    for (const mk of rawMistakesList) {
      if (!mk || typeof mk !== 'object') continue;
      const code = clean(mk.code || '', 48);
      const callout = clean(mk.area_callout || mk.callout || mk.zone || '', 48);
      if (!code || !isKnownMistakeCode(code) || !callout) continue;
      const mName = clean(mk.mapName || mapLabel || '', 40);
      const key = `${mName}|${callout}|${code}`;
      const prev = zMap.get(key) || { mapName: mName || null, callout, code, count: 0 };
      prev.count += 1;
      zMap.set(key, prev);
    }
    topMistakeZones = Array.from(zMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 4);
  }

  let recentHighSeverity = [];
  if (Array.isArray(raw.recentHighSeverity) && raw.recentHighSeverity.length > 0) {
    recentHighSeverity = raw.recentHighSeverity
      .filter((it) => it && isKnownMistakeCode(it.code))
      .slice(-4)
      .map((it) => ({
        mapName: clean(it.mapName || mapLabel || '', 40) || null,
        round: it.round != null && Number.isFinite(Number(it.round)) ? Math.max(0, Math.round(Number(it.round))) : null,
        code: clean(it.code, 48),
        callout: clean(it.callout || '', 48) || null,
      }));
  } else if (rawMistakesList.length > 0) {
    recentHighSeverity = rawMistakesList
      .filter((mk) => {
        const code = clean(mk?.code || '', 48);
        if (!code || !isKnownMistakeCode(code)) return false;
        const sev = clean(mk.severity || MISTAKE_DEFINITIONS[code]?.severity || '', 12);
        return sev === 'high';
      })
      .slice(-4)
      .map((mk) => ({
        mapName: clean(mk.mapName || mapLabel || '', 40) || null,
        round: mk.round_number != null && Number.isFinite(Number(mk.round_number)) ? Math.max(0, Math.round(Number(mk.round_number))) : null,
        code: clean(mk.code, 48),
        callout: clean(mk.area_callout || mk.callout || mk.zone || '', 48) || null,
      }));
  }

  const demosWithMistakesCount = Number.isFinite(Number(raw.demosWithMistakesCount))
    ? Math.max(0, Math.round(Number(raw.demosWithMistakesCount)))
    : 1;
  const totalDemosChecked = Number.isFinite(Number(raw.totalDemosChecked))
    ? Math.max(demosWithMistakesCount, Math.round(Number(raw.totalDemosChecked)))
    : demosWithMistakesCount;

  const v7Ext = typeof normalizeVerdictsSummaryV7 === 'function'
    ? normalizeVerdictsSummaryV7(raw, mapLabel)
    : null;

  return {
    status: statusRaw === 'limited' ? 'limited' : 'available',
    demosWithMistakesCount,
    totalDemosChecked,
    total,
    high,
    medium,
    low,
    by_code: byCode,
    topMistakeCodes,
    topMistakeZones,
    recentHighSeverity,
    ...(v7Ext?.verdict_engine_version ? { verdict_engine_version: v7Ext.verdict_engine_version } : {}),
    ...(v7Ext?.is_legacy_demo != null ? { is_legacy_demo: v7Ext.is_legacy_demo } : {}),
    ...(v7Ext?.recommend_reupload != null ? { recommend_reupload: v7Ext.recommend_reupload } : {}),
    by_scope: v7Ext?.by_scope || null,
    by_confidence: v7Ext?.by_confidence || null,
    good_plays_total: v7Ext?.good_plays_total ?? 0,
    topGoodPlays: v7Ext?.topGoodPlays || [],
    limitation: raw.limitation ? clean(raw.limitation, 200) : (srcSummary.limitation ? clean(srcSummary.limitation, 200) : null),
  };
}

export function sanitizePersonalFrequentTeammatesInput(raw, opt = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rawList = Array.isArray(raw.teammates) ? raw.teammates : null;
  if (!rawList || !rawList.length) return null;
  const dynamicClubTerms = Array.isArray(opt?.dynamicClubTerms) ? opt.dynamicClubTerms : [];

  const nullableFinite = (val, decimals = 1, min = -Infinity, max = Infinity) => {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    if (!Number.isFinite(n) || n < min || n > max) return null;
    const f = Math.pow(10, Math.max(0, decimals));
    const r = Math.round(n * f) / f;
    return Object.is(r, -0) ? 0 : r;
  };

  const teammates = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const name = clean(item.name || '', 48);
    if (!name || STATIC_CLUB_NAME_LEAK_RE.test(name) || containsClubNameLeak(name, { dynamicClubTerms, includeClubCopy: true })) continue;
    const games = Math.floor(Number(item.games_together));
    if (!Number.isFinite(games) || games < 1) continue;

    const deepGames = Math.max(0, Math.floor(Number(item.deep_games_together) || 0));
    const hasDeep = deepGames > 0;
    teammates.push({
      name,
      games_together: Math.min(500, games),
      wins_together: Math.max(0, Math.floor(Number(item.wins_together) || 0)),
      losses_together: Math.max(0, Math.floor(Number(item.losses_together) || 0)),
      ties_together: Math.max(0, Math.floor(Number(item.ties_together) || 0)),
      win_rate_together_pct: nullableFinite(item.win_rate_together_pct, 1, 0, 100),
      win_rate_without_pct: nullableFinite(item.win_rate_without_pct, 1, 0, 100),
      solo_win_rate_delta: nullableFinite(item.solo_win_rate_delta, 1, -100, 100),
      overall_win_rate_delta: nullableFinite(item.overall_win_rate_delta, 1, -100, 100),
      avg_adr_together: nullableFinite(item.avg_adr_together, 1, 0, 500),
      avg_kd_together: nullableFinite(item.avg_kd_together, 2, 0, 50),
      your_avg_adr_together: nullableFinite(item.your_avg_adr_together, 1, 0, 500),
      your_avg_kd_together: nullableFinite(item.your_avg_kd_together, 2, 0, 50),
      deep_games_together: Math.min(games, deepGames),
      trades_for_you: hasDeep ? nullableFinite(item.trades_for_you, 0, 0, 5000) : null,
      trades_by_you: hasDeep ? nullableFinite(item.trades_by_you, 0, 0, 5000) : null,
      trade_rate_for_you_pct: hasDeep ? nullableFinite(item.trade_rate_for_you_pct, 1, 0, 100) : null,
      teammate_flashes_against_you: hasDeep ? nullableFinite(item.teammate_flashes_against_you, 0, 0, 5000) : null,
      teammate_flash_duration_sec: hasDeep ? nullableFinite(item.teammate_flash_duration_sec, 2, 0, 5000) : null,
    });
    if (teammates.length >= 12) break;
  }

  if (!teammates.length) return null;
  return {
    source: 'personal-cs2-data',
    minGames: Math.max(1, Math.min(20, Math.floor(Number(raw.minGames) || 2))),
    scannedMatches: Math.max(0, Math.min(500, Math.floor(Number(raw.scannedMatches) || 0))),
    deepMatches: Math.max(0, Math.min(500, Math.floor(Number(raw.deepMatches) || 0))),
    overallWinRatePct: nullableFinite(raw.overallWinRatePct, 1, 0, 100),
    teammates,
  };
}

const ALLOWED_TTD_CONFIDENCE_CTX = new Set(['high', 'medium', 'low', 'unavailable']);
const TTD_BREAKDOWN_KEYS_CTX = [
  'spotted_by',
  'geometry_fallback',
  'filtered_smoke',
  'filtered_wallbang',
  'filtered_blind',
  'filtered_z_band',
];

export function normalizeTtdConfidenceContext(rawVal) {
  const s = String(rawVal ?? '').trim().toLowerCase();
  return ALLOWED_TTD_CONFIDENCE_CTX.has(s) ? s : null;
}

export function normalizeTtdBreakdownContext(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  let hasAny = false;
  for (const key of TTD_BREAKDOWN_KEYS_CTX) {
    const val = raw[key];
    if (val !== null && val !== undefined && val !== '' && Number.isFinite(Number(val))) {
      out[key] = Math.max(0, Math.round(Number(val)));
      hasAny = true;
    } else {
      out[key] = null;
    }
  }
  return hasAny ? out : null;
}

export function buildTtdConfidenceGuard({
  ttdConfidence = null,
  timeToDamageMs = null,
  timeToFirstShotMs = null,
  sampleTtdDuels = null,
  ttdSourceBreakdown = null,
  locale = 'fa',
} = {}) {
  const normLocale = normalizeServerLocale(locale) || 'fa';
  const conf = normalizeTtdConfidenceContext(ttdConfidence);
  const rawTtd = timeToDamageMs !== null && timeToDamageMs !== undefined && timeToDamageMs !== '' && Number.isFinite(Number(timeToDamageMs))
    ? Math.max(0, Math.round(Number(timeToDamageMs)))
    : null;
  const rawTtfs = timeToFirstShotMs !== null && timeToFirstShotMs !== undefined && timeToFirstShotMs !== '' && Number.isFinite(Number(timeToFirstShotMs))
    ? Math.max(0, Math.round(Number(timeToFirstShotMs)))
    : null;
  const duels = sampleTtdDuels !== null && sampleTtdDuels !== undefined && sampleTtdDuels !== '' && Number.isFinite(Number(sampleTtdDuels))
    ? Math.max(0, Math.round(Number(sampleTtdDuels)))
    : null;
  const breakdown = normalizeTtdBreakdownContext(ttdSourceBreakdown);

  // Never expose a numeric reaction speed when confidence is explicitly unavailable
  const safeTtdMs = conf === 'unavailable' ? null : rawTtd;
  const safeTtfsMs = conf === 'unavailable' ? null : rawTtfs;

  let allowDefinitiveReactionClaims = false;
  let claimTier = 'none';
  if (conf === 'high') {
    allowDefinitiveReactionClaims = safeTtdMs !== null;
    claimTier = safeTtdMs !== null ? 'definitive' : 'prohibited';
  } else if (conf === 'medium') {
    allowDefinitiveReactionClaims = safeTtdMs !== null;
    claimTier = safeTtdMs !== null ? 'definitive_occlusion_calibrated' : 'prohibited';
  } else if (conf === 'low') {
    allowDefinitiveReactionClaims = false;
    claimTier = 'prohibited_low_sample';
  } else if (conf === 'unavailable') {
    allowDefinitiveReactionClaims = false;
    claimTier = 'prohibited_unavailable';
  } else if (safeTtdMs !== null) {
    allowDefinitiveReactionClaims = duels === null || duels >= 8;
    claimTier = 'legacy_uncalibrated';
  }

  let directiveKey = 'ttdGuardMissing';
  if (conf === 'unavailable' || (safeTtdMs === null && conf !== null)) {
    directiveKey = 'ttdGuardUnavailable';
  } else if (conf === 'low') {
    directiveKey = 'ttdGuardLow';
  } else if (conf === 'medium') {
    directiveKey = 'ttdGuardMedium';
  } else if (conf === 'high') {
    directiveKey = 'ttdGuardHigh';
  } else if (safeTtdMs !== null) {
    directiveKey = 'ttdGuardLegacy';
  }
  const aiDirective = tServer(normLocale, directiveKey);

  return {
    ttd_confidence: conf,
    allow_definitive_reaction_claims: allowDefinitiveReactionClaims,
    claim_tier: claimTier,
    time_to_damage_ms: safeTtdMs,
    time_to_first_shot_ms: safeTtfsMs,
    sample_ttd_duels: duels,
    ...(breakdown ? { ttd_source_breakdown: breakdown } : {}),
    ai_directive: aiDirective,
  };
}

export function extractScopedMatchDemoExtras(scopedMatchDemoCoaching) {
  if (!scopedMatchDemoCoaching || typeof scopedMatchDemoCoaching !== 'object') return null;
  const fpc = scopedMatchDemoCoaching.focused_player_coaching || null;
  if (!fpc) return null;

  const mapNameRaw = scopedMatchDemoCoaching.map_name || '';
  const radarAcc = createRadarHotspotsAccumulator();
  collectPlayerRadarHotspotsIntoAcc(radarAcc, {
    pm: fpc,
    ovPlayer: fpc?.tactical_metrics?.radar_hotspots ? { tactical_metrics: fpc.tactical_metrics } : null,
    mapName: mapNameRaw,
  });
  const radarHotspots = finalizeRadarHotspotsSummary(radarAcc);

  const demoRoundValid = Boolean(
    scopedMatchDemoCoaching.round_derived_metrics_reliable === true &&
    (!scopedMatchDemoCoaching.quality_status || scopedMatchDemoCoaching.quality_status === 'valid')
  );

  let sideSplitsByMap = null;
  if (demoRoundValid && personalMapAdviceEngine?.normalizeMapInfo) {
    const mapInfo = personalMapAdviceEngine.normalizeMapInfo(mapNameRaw);
    if (mapInfo && mapInfo.key && mapInfo.key !== 'unknown' && (num(fpc.ct?.rounds) > 0 || num(fpc.t?.rounds) > 0)) {
      const teamsReport = Array.isArray(scopedMatchDemoCoaching.teams_tactical_report)
        ? scopedMatchDemoCoaching.teams_tactical_report
        : [];
      const myTeamReport = teamsReport.find((tr) => tr?.teamId && fpc?.teamId && String(tr.teamId) === String(fpc.teamId)) || null;
      const ctR = Math.max(0, Math.round(num(fpc.ct?.rounds)));
      const tR = Math.max(0, Math.round(num(fpc.t?.rounds)));
      sideSplitsByMap = {
        [mapInfo.key]: {
          demosCount: 1,
          ctRounds: ctR,
          ctWins: myTeamReport?.ctSide?.won != null ? Math.max(0, Math.round(num(myTeamReport.ctSide.won))) : null,
          ctKills: Math.max(0, num(fpc.ct?.kills)),
          ctDeaths: Math.max(0, num(fpc.ct?.deaths)),
          ctDmg: Math.round(num(fpc.ct?.adr) * ctR),
          tRounds: tR,
          tWins: myTeamReport?.tSide?.won != null ? Math.max(0, Math.round(num(myTeamReport.tSide.won))) : null,
          tKills: Math.max(0, num(fpc.t?.kills)),
          tDeaths: Math.max(0, num(fpc.t?.deaths)),
          tDmg: Math.round(num(fpc.t?.adr) * tR),
        },
      };
    }
  }

  const openKills = Math.max(0, num(fpc.openingDuels?.kills));
  const openDeaths = Math.max(0, num(fpc.openingDuels?.deaths));
  const openAtt = openKills + openDeaths;
  const deathsTotal = Math.max(0, num(fpc.trades?.deathsTotal));
  const deathsTraded = Math.max(0, num(fpc.trades?.deathsTraded));
  const untradedDeaths = Math.max(0, deathsTotal - deathsTraded);
  const clutchesFaced = Math.max(0, num(fpc.tacticalMetrics?.clutches?.faced ?? fpc.agg?.clutches_faced));
  const clutchesWon = Math.max(0, num(fpc.agg?.clutches_won));
  const totalRounds = Math.max(0, Math.round(num(fpc.agg?.rounds_played)));
  const flashes = Math.max(0, num(fpc.utilityAudit?.flashbang));
  const smokes = Math.max(0, num(fpc.utilityAudit?.smokegrenade));
  const he = Math.max(0, num(fpc.utilityAudit?.hegrenade));
  const molly = Math.max(0, num(fpc.utilityAudit?.molotov_inc));
  const totalUtil = flashes + smokes + he + molly;
  const pmDeathsForEarly = fpc.agg?.deaths != null ? Math.max(0, num(fpc.agg.deaths)) : deathsTotal;
  const earlyDeathsUnder20s = fpc.tacticalMetrics?.early_deaths_under_20s != null
    ? Math.min(pmDeathsForEarly, Math.max(0, num(fpc.tacticalMetrics.early_deaths_under_20s)))
    : (fpc.tacticalMetrics?.early_death_pct != null && pmDeathsForEarly > 0
      ? Math.min(pmDeathsForEarly, Math.max(0, Math.round((num(fpc.tacticalMetrics.early_death_pct) / 100) * pmDeathsForEarly)))
      : 0);

  const rawAim = fpc.aimAndWeapons?.aimMechanics || fpc.tacticalMetrics?.aim_mechanics || null;
  const toFiniteOrNull = (val, decimals = 1, min = null, max = null) => {
    if (val === null || val === undefined || val === '' || !Number.isFinite(Number(val))) return null;
    const n = Number(val);
    if (min !== null && n < min) return null;
    if (max !== null && n > max) return null;
    const f = Math.pow(10, Math.max(0, decimals));
    const r = Math.round(n * f) / f;
    return Object.is(r, -0) ? 0 : r;
  };
  const ttdConfidence = normalizeTtdConfidenceContext(rawAim?.ttd_confidence ?? rawAim?.ttdConfidence);
  const ttdSourceBreakdown = normalizeTtdBreakdownContext(rawAim?.ttd_source_breakdown ?? rawAim?.ttdSourceBreakdown);
  const rawTtfsVal = toFiniteOrNull(rawAim?.time_to_first_shot_ms ?? rawAim?.timeToFirstShotMs, 0, 0);
  const rawTtdVal = toFiniteOrNull(rawAim?.time_to_damage_ms ?? rawAim?.timeToDamageMs, 0, 1);

  const aimParsed = rawAim && typeof rawAim === 'object' ? {
    aim_rating: toFiniteOrNull(rawAim.aim_rating ?? rawAim.aimRating, 1, 0, 100),
    time_to_damage_ms: ttdConfidence === 'unavailable' ? null : rawTtdVal,
    time_to_first_shot_ms: ttdConfidence === 'unavailable' ? null : rawTtfsVal,
    ttd_confidence: ttdConfidence,
    ttd_source_breakdown: ttdSourceBreakdown,
    crosshair_placement_deg: toFiniteOrNull(rawAim.crosshair_placement_deg ?? rawAim.crosshairPlacementDeg, 1, 0, 180),
    counter_strafe_pct: toFiniteOrNull(rawAim.counter_strafe_pct ?? rawAim.counterStrafePct, 1, 0, 100),
    spotted_accuracy_pct: toFiniteOrNull(rawAim.spotted_accuracy_pct ?? rawAim.spottedAccuracyPct, 1, 0, 100),
    first_shot_accuracy_pct: toFiniteOrNull(rawAim.first_shot_accuracy_pct ?? rawAim.firstShotAccuracyPct, 1, 0, 100),
    spray_control_score: toFiniteOrNull(rawAim.spray_control_score ?? rawAim.sprayControlScore, 1, 0, 100),
    sample_duels: toFiniteOrNull(rawAim.sample_duels ?? rawAim.sampleDuels, 0, 0),
    sample_ttd_duels: toFiniteOrNull(rawAim.sample_ttd_duels ?? rawAim.sampleTtdDuels, 0, 0),
    counter_strafe_shots: toFiniteOrNull(rawAim.counter_strafe_shots ?? rawAim.counterStrafeShots, 0, 0),
  } : null;
  const hasAnyAimMetric = Boolean(
    aimParsed && (
      aimParsed.aim_rating !== null ||
      aimParsed.time_to_damage_ms !== null ||
      aimParsed.time_to_first_shot_ms !== null ||
      aimParsed.crosshair_placement_deg !== null ||
      aimParsed.counter_strafe_pct !== null
    )
  );
  const ttdConfidenceGuard = (hasAnyAimMetric || ttdConfidence !== null)
    ? buildTtdConfidenceGuard({
        ttdConfidence,
        timeToDamageMs: aimParsed?.time_to_damage_ms ?? null,
        timeToFirstShotMs: aimParsed?.time_to_first_shot_ms ?? null,
        sampleTtdDuels: aimParsed?.sample_ttd_duels ?? null,
        ttdSourceBreakdown,
        locale: 'fa',
      })
    : null;
  const aimMechanicsOut = hasAnyAimMetric ? {
    ...aimParsed,
    ...(ttdConfidenceGuard ? { ttd_confidence_guard: ttdConfidenceGuard } : {}),
    demos_with_aim_count: 1,
  } : null;
  const aimBenchFields = {
    demosWithAimMetrics: hasAnyAimMetric ? 1 : 0,
    aimRating: aimMechanicsOut?.aim_rating ?? null,
    timeToDamageMs: aimMechanicsOut?.time_to_damage_ms ?? null,
    timeToFirstShotMs: aimMechanicsOut?.time_to_first_shot_ms ?? null,
    ttdConfidence: ttdConfidence ?? null,
    ttdSourceBreakdown: ttdSourceBreakdown ?? null,
    crosshairPlacementDeg: aimMechanicsOut?.crosshair_placement_deg ?? null,
    counterStrafePct: aimMechanicsOut?.counter_strafe_pct ?? null,
    spottedAccuracyPct: aimMechanicsOut?.spotted_accuracy_pct ?? null,
    firstShotAccuracyPct: aimMechanicsOut?.first_shot_accuracy_pct ?? null,
    sprayControlScore: aimMechanicsOut?.spray_control_score ?? null,
  };

  const rawScopedMistakes = fpc.mistakesSummary
    || fpc.mistakes_summary
    || scopedMatchDemoCoaching.mistakesSummary
    || scopedMatchDemoCoaching.mistakes_summary
    || (Array.isArray(fpc.mistakes) ? { mistakes: fpc.mistakes, status: 'available' } : null)
    || (Array.isArray(scopedMatchDemoCoaching.mistakes) ? { mistakes: scopedMatchDemoCoaching.mistakes, status: 'available' } : null);
  const mistakesSummaryOut = normalizeMistakesContextSummary(rawScopedMistakes, mapNameRaw);

  const demoSummary = {
    source: scopedMatchDemoCoaching.source || 'personal-steam-drive',
    demosAnalyzedCount: 1,
    totalDemoRounds: totalRounds,
    ctSide: fpc.ct || null,
    tSide: fpc.t || null,
    openingKills: openKills,
    openingDeaths: openDeaths,
    openingWinPct: openAtt > 0 ? Math.round((openKills / openAtt) * 100) : null,
    untradedDeathPct: deathsTotal > 0 ? Math.round((untradedDeaths / deathsTotal) * 100) : 0,
    utilityDiscipline: {
      flashes,
      smokes,
      he,
      molotovs: molly,
      utilPer10Rounds: totalRounds > 0 ? Math.round((totalUtil / totalRounds) * 100) / 10 : 0,
    },
    topWeapons: Array.isArray(fpc.aimAndWeapons?.topKillWeapons) ? fpc.aimAndWeapons.topKillWeapons.slice(0, 5) : [],
    ...(aimMechanicsOut ? { aimMechanics: aimMechanicsOut } : { aimMechanics: null }),
    ...(mistakesSummaryOut ? { mistakesSummary: mistakesSummaryOut } : {}),
    benchmarkDemoStats: demoRoundValid ? {
      validDemoMatches: 1,
      totalDemoMatches: 1,
      kastPct: fpc.agg?.kast_pct != null ? Math.round(num(fpc.agg.kast_pct) * 10) / 10 : null,
      openingKills: openKills,
      openingDeaths: openDeaths,
      openingAttempts: openAtt,
      openingWinPct: openAtt > 0 ? Math.round((openKills / openAtt) * 1000) / 10 : null,
      earlyDeathsUnder20s,
      earlyDeathDeathsTotal: pmDeathsForEarly,
      earlyDeathPct: pmDeathsForEarly > 0 ? Math.round((earlyDeathsUnder20s / pmDeathsForEarly) * 1000) / 10 : null,
      deathsTotal,
      deathsTraded,
      untradedDeaths,
      untradedDeathPct: deathsTotal > 0 ? Math.round((untradedDeaths / deathsTotal) * 1000) / 10 : null,
      clutchesWon,
      clutchesFaced,
      clutchWinPct: clutchesFaced > 0 ? Math.round((clutchesWon / clutchesFaced) * 1000) / 10 : null,
      ...aimBenchFields,
    } : { validDemoMatches: 0, totalDemoMatches: 1, ...aimBenchFields },
  };

  return {
    radarHotspots,
    sideSplitsByMap,
    demoSummary,
  };
}

export function buildChatbotSiteContext(data, authPlayer, demoArchivesList = [], scope = {}, scopedMatchDemoCoaching = null, personalOpt = null) {
  const locale = normalizeServerLocale(personalOpt?.locale) || 'fa';
  const dataSource = ['group', 'personal', 'both'].includes(personalOpt?.dataSource) ? personalOpt.dataSource : 'group';
  const coachingMode = dataSource === 'personal' ? 'solo_pro' : dataSource === 'both' ? 'dual_compare' : 'lobby_5v5';
  const includeGroup = dataSource !== 'personal';
  const includePersonal = dataSource !== 'group';
  const dynamicClubTerms = coachingMode === 'solo_pro' ? extractDynamicClubTerms(data) : [];

  const teams = Array.isArray(data.teams) ? data.teams : [];
  const maps = Array.isArray(data.maps) ? data.maps : [];
  const categories = Array.isArray(data.categories) ? data.categories : [];
  const players = Array.isArray(data.players) ? data.players : [];
  const allMatches = Array.isArray(data.matches) ? data.matches : [];
  const allRounds = Array.isArray(data.rounds) ? data.rounds : [];
  const allMedals = Array.isArray(data.medals) ? data.medals : [];
  const allDemoArchives = Array.isArray(demoArchivesList) ? demoArchivesList : [];
  const personalMatchesAll = Array.isArray(personalOpt?.personalMatches) ? personalOpt.personalMatches : [];
  const personalArchivesAll = Array.isArray(personalOpt?.personalArchives) ? personalOpt.personalArchives : [];

  const teamNameById = new Map(teams.map((t) => [String(t.id), clean(t.name, 60)]));
  const catNameById = new Map(categories.map((c) => [String(c.id), clean(c.name, 80)]));
  const playerById = new Map(players.map((p) => [String(p.id), p]));

  const resolveTeamName = (tid, fallback = '') =>
    teamNameById.get(String(tid || '')) || clean(fallback, 60) || (tid ? String(tid) : '—');
  const resolvePlayerName = (pid) =>
    clean(playerById.get(String(pid || ''))?.name || '', 60) || String(pid || tServer(locale, 'unknownPlayer'));

  const scopeMode = scope?.mode === 'category' ? 'category' : scope?.mode === 'match' ? 'match' : 'all';
  let activeScope = { mode: scopeMode, dataSource, coachingMode, locale };

  let matches = includeGroup ? allMatches : [];
  let rounds = includeGroup ? allRounds : [];
  let medals = includeGroup ? allMedals : [];
  let demoArchives = includeGroup ? allDemoArchives : [];
  let scopedPersonalMatches = includePersonal ? personalMatchesAll : [];
  let scopedPersonalArchives = includePersonal ? personalArchivesAll : [];

  if (scopeMode === 'category') {
    if (dataSource === 'personal') {
      const targetMode = clean(scope.categoryId || '', 32);
      const modeMatches = targetMode ? personalMatchesAll.filter((pm) => String(pm.mode) === targetMode) : personalMatchesAll;
      scopedPersonalMatches = modeMatches;
      const pmIds = new Set(modeMatches.map((pm) => String(pm.id)));
      scopedPersonalArchives = personalArchivesAll.filter((pa) => pmIds.has(String(pa.personalMatchId || '')));
      activeScope = {
        mode: 'category',
        dataSource,
        coachingMode,
        locale,
        categoryId: targetMode,
        categoryName: targetMode ? tServer(locale, 'personalModeLabel', { mode: targetMode }) : tServer(locale, 'allPersonalModes'),
        personalMatchesCount: scopedPersonalMatches.length,
      };
    } else {
      const targetCatId = String(scope.categoryId || '');
      const matchedCategory = categories.find((c) => String(c.id) === targetCatId);
      const catMatches = allMatches.filter((m) => String(m.categoryId || '') === targetCatId);
      if (catMatches.length > 0) {
        matches = catMatches;
        const matchIdSet = new Set(matches.map((m) => String(m.id)));
        rounds = allRounds.filter((r) => matchIdSet.has(String(r?.matchId || '')));
        medals = allMedals.filter((md) => matchIdSet.has(String(md.refMatchId || '')) || String(md.categoryId || '') === targetCatId);
        demoArchives = allDemoArchives.filter((da) => matchIdSet.has(String(da.siteMatchId || '')));
        activeScope = {
          mode: 'category',
          dataSource,
          locale,
          categoryId: targetCatId,
          categoryName: matchedCategory?.name || catNameById.get(targetCatId) || tServer(locale, 'selectedCategory'),
          matchesCount: matches.length,
        };
      } else {
        activeScope = {
          mode: 'category',
          dataSource,
          locale,
          categoryId: targetCatId,
          categoryName: matchedCategory?.name || tServer(locale, 'unknownCategory'),
          matchesCount: 0,
          notice: tServer(locale, 'noMatchesInCategoryNotice'),
        };
      }
    }
  } else if (scopeMode === 'match') {
    const targetMatchId = String(scope.matchId || '');
    const matchedPersonal = includePersonal
      ? (personalMatchesAll.find((pm) => String(pm.id) === targetMatchId) || (dataSource === 'personal' ? personalMatchesAll[personalMatchesAll.length - 1] : null))
      : null;

    if (matchedPersonal) {
      matches = [];
      rounds = [];
      medals = [];
      demoArchives = [];
      scopedPersonalMatches = [matchedPersonal];
      scopedPersonalArchives = personalArchivesAll.filter((pa) => String(pa.personalMatchId || '') === String(matchedPersonal.id));
      activeScope = {
        mode: 'match',
        dataSource,
        coachingMode,
        locale,
        isPersonalMatch: true,
        matchId: String(matchedPersonal.id),
        mapName: matchedPersonal.mapName,
        modeLabel: matchedPersonal.mode,
        scoreline: `${matchedPersonal.team1Score}:${matchedPersonal.team2Score}`,
        result: matchedPersonal.result,
        matchSummary: tServer(locale, 'personalMatchSummary', {
          mode: matchedPersonal.mode,
          map: matchedPersonal.mapName,
          score: `${matchedPersonal.team1Score}:${matchedPersonal.team2Score}`,
          result: matchedPersonal.result,
        }),
        hasDemoArchive: scopedPersonalArchives.length > 0,
      };
    } else if (includeGroup) {
      const matchedMatch = allMatches.find((m) => String(m.id) === targetMatchId) || allMatches[allMatches.length - 1];
      if (matchedMatch) {
        matches = [matchedMatch];
        rounds = allRounds.filter((r) => String(r?.matchId || '') === String(matchedMatch.id));
        medals = allMedals.filter((md) => String(md.refMatchId || '') === String(matchedMatch.id));
        demoArchives = allDemoArchives.filter((da) => String(da.siteMatchId || '') === String(matchedMatch.id));
        scopedPersonalMatches = [];
        scopedPersonalArchives = [];
        const mIdx = allMatches.findIndex((m) => String(m.id) === String(matchedMatch.id));
        activeScope = {
          mode: 'match',
          dataSource,
          locale,
          isPersonalMatch: false,
          matchId: String(matchedMatch.id),
          matchNo: mIdx >= 0 ? mIdx + 1 : 1,
          mapName: clean(matchedMatch.mapName, 40) || 'Unknown',
          scoreline: `${num(matchedMatch.score1)}:${num(matchedMatch.score2)}`,
          team1: resolveTeamName(matchedMatch.team1Id, matchedMatch.team1Name),
          team2: resolveTeamName(matchedMatch.team2Id, matchedMatch.team2Name),
          winner: matchedMatch.winnerId ? resolveTeamName(matchedMatch.winnerId) : tServer(locale, 'tieOrUnknown'),
          matchSummary: tServer(locale, 'groupMatchSummary', {
            no: mIdx >= 0 ? mIdx + 1 : 1,
            map: clean(matchedMatch.mapName, 40) || 'Unknown',
            score: `${num(matchedMatch.score1)}:${num(matchedMatch.score2)}`,
          }),
          hasDemoArchive: demoArchives.length > 0,
        };
      }
    }
  }

  const careerMap = new Map();
  players.forEach((p) => {
    careerMap.set(String(p.id), {
      playerId: String(p.id),
      name: clean(p.name, 60),
      defaultTeam: p.teamId ? resolveTeamName(p.teamId) : tServer(locale, 'noTeam'),
      games: 0,
      wins: 0,
      kills: 0,
      deaths: 0,
      assists: 0,
      damage: 0,
      adrSum: 0,
      hsSum: 0,
      ef: 0,
      ud: 0,
      mvp: 0,
      ratingSum: 0,
    });
  });

  const roundCountsByMatch = new Map();
  rounds.forEach((r) => {
    const mid = String(r?.matchId || '');
    const wid = String(r?.winnerId || '');
    if (!mid || !wid) return;
    const entry = roundCountsByMatch.get(mid) || {};
    entry[wid] = (entry[wid] || 0) + 1;
    roundCountsByMatch.set(mid, entry);
  });

  const myMapAgg = new Map();
  const myMatches = [];

  const compactMatchesAll = matches.map((m, idx) => {
    const stats = Array.isArray(m.stats) ? m.stats : [];
    const catName = m.categoryId ? catNameById.get(String(m.categoryId)) || String(m.categoryId) : tServer(locale, 'uncategorized');
    const t1Name = resolveTeamName(m.team1Id, m.team1Name);
    const t2Name = resolveTeamName(m.team2Id, m.team2Name);
    const wName = m.winnerId ? resolveTeamName(m.winnerId) : tServer(locale, 'tieOrUnknown');
    const dateISO = String(m.date || '').slice(0, 10);
    const dateFa = formatServerDateByLocale(m.date, locale);
    const rMap = roundCountsByMatch.get(String(m.id)) || {};

    const lineItems = stats
      .filter((s) => s && s.playerId)
      .map((s) => {
        const pid = String(s.playerId);
        const k = num(s.kills);
        const d = num(s.deaths);
        const a = num(s.assists);
        const hs = Math.round(Math.min(100, num(s.hs)));
        const dmg = num(s.damage);
        const adr = Math.round(num(s.adr) * 10) / 10;
        const ef = num(s.ef);
        const ud = num(s.ud);
        const mvp = mvpVal(s.mvp);
        const rating = scoreForMatchServer(s);
        const won = Boolean(m.winnerId && String(m.winnerId) === String(s.teamId));

        if (!careerMap.has(pid)) {
          careerMap.set(pid, {
            playerId: pid,
            name: resolvePlayerName(pid),
            defaultTeam: tServer(locale, 'unknownTeam'),
            games: 0,
            wins: 0,
            kills: 0,
            deaths: 0,
            assists: 0,
            damage: 0,
            adrSum: 0,
            hsSum: 0,
            ef: 0,
            ud: 0,
            mvp: 0,
            ratingSum: 0,
          });
        }
        const c = careerMap.get(pid);
        c.games += 1;
        if (won) c.wins += 1;
        c.kills += k;
        c.deaths += d;
        c.assists += a;
        c.damage += dmg;
        c.adrSum += adr;
        c.hsSum += hs;
        c.ef += ef;
        c.ud += ud;
        c.mvp += mvp;
        c.ratingSum += rating;

        if (pid === String(authPlayer.id)) {
          const mapLabel = clean(m.mapName, 40) || 'Unknown';
          const mc = myMapAgg.get(mapLabel) || { map: mapLabel, games: 0, wins: 0, k: 0, d: 0, a: 0, ratingSum: 0 };
          mc.games += 1;
          if (won) mc.wins += 1;
          mc.k += k;
          mc.d += d;
          mc.a += a;
          mc.ratingSum += rating;
          myMapAgg.set(mapLabel, mc);

          myMatches.push({
            matchNo: idx + 1,
            matchId: String(m.id),
            dateISO,
            dateFa,
            category: catName,
            map: mapLabel,
            scoreline: `${num(m.score1)}:${num(m.score2)}`,
            myTeam: resolveTeamName(s.teamId),
            won,
            k,
            d,
            a,
            hs,
            dmg,
            adr,
            ef,
            ud,
            mvp,
            rating,
          });
        }

        return {
          playerId: pid,
          player: resolvePlayerName(pid),
          team: resolveTeamName(s.teamId),
          k,
          d,
          a,
          hs,
          dmg,
          adr,
          ef,
          ud,
          mvp,
          rating,
        };
      });

    return {
      matchNo: idx + 1,
      matchId: String(m.id),
      dateISO,
      dateFa,
      category: catName,
      map: clean(m.mapName, 40) || '—',
      team1: t1Name,
      team2: t2Name,
      score1: num(m.score1),
      score2: num(m.score2),
      winner: wName,
      notes: clean(m.notes, 180) || '',
      roundsRecorded: Object.keys(rMap).length
        ? { [t1Name]: rMap[String(m.team1Id)] || 0, [t2Name]: rMap[String(m.team2Id)] || 0 }
        : null,
      stats: lineItems,
    };
  });

  const maxMatchesInPrompt = scopeMode === 'match' ? 1 : scopeMode === 'category' ? 15 : 20;
  let includedMatches = compactMatchesAll;
  if (compactMatchesAll.length > maxMatchesInPrompt) {
    const myIds = new Set(myMatches.slice(-8).map((x) => x.matchId));
    const recentSlice = compactMatchesAll.slice(-maxMatchesInPrompt);
    const recentIds = new Set(recentSlice.map((x) => x.matchId));
    const extraMyMatches = compactMatchesAll.filter((x) => myIds.has(x.matchId) && !recentIds.has(x.matchId));
    includedMatches = [...extraMyMatches, ...recentSlice];
  }

  const playersCareer = Array.from(careerMap.values()).map((c) => {
    const playerMedalCount = medals.filter((md) => String(md.playerId) === c.playerId).length;
    return {
      playerId: c.playerId,
      name: c.name,
      defaultTeam: c.defaultTeam,
      games: c.games,
      wins: c.wins,
      winRatePct: c.games ? Math.round((c.wins / c.games) * 100) : 0,
      kills: c.kills,
      deaths: c.deaths,
      kd: Math.round((c.deaths ? c.kills / c.deaths : c.kills) * 100) / 100,
      assists: c.assists,
      hsAvgPct: c.games ? Math.round(c.hsSum / c.games) : 0,
      damage: c.damage,
      adrAvg: c.games ? Math.round((c.adrSum / c.games) * 10) / 10 : 0,
      ef: c.ef,
      ud: c.ud,
      mvp: c.mvp,
      avgRating: c.games ? Math.round((c.ratingSum / c.games) * 10) / 10 : 0,
      recordedMedals: playerMedalCount,
    };
  });

  const medalTitles = {
    match_mvp: tServer(locale, 'medalMatchMvp'),
    match_headshot_ace: tServer(locale, 'medalMatchHsAce'),
    utility_impact: tServer(locale, 'medalUtilityImpact'),
    fartang_weekly_mvp: tServer(locale, 'medalFartangWeekly'),
    bahare_weekly_mvp: tServer(locale, 'medalBahareWeekly'),
    kd_specialist: tServer(locale, 'medalKdSpecialist'),
    assist_leader: tServer(locale, 'medalAssistLeader'),
  };

  const compactMedals = medals.slice(-40).map((md) => ({
    scope: md.scope,
    medal: medalTitles[md.medalKey] || md.medalKey,
    player: resolvePlayerName(md.playerId),
    ref: clean(md.refLabel, 60),
    date: formatServerDateByLocale(md.refDate, locale),
    value: clean(md.valueLabel, 40),
  }));

  const myCareer = playersCareer.find((p) => p.playerId === String(authPlayer.id)) || null;
  const lobby = data.lobbyState || {};
  const mapNameById = new Map(maps.map((m) => [String(m.id), clean(m.name, 40)]));

  // Team-level map win rates and recent form for team coaching & map veto advice
  const teamOverviewMap = new Map();
  teams.forEach((t) => {
    teamOverviewMap.set(String(t.id), {
      teamId: String(t.id),
      teamName: clean(t.name, 60),
      games: 0,
      wins: 0,
      byMap: new Map(),
      recentResults: [],
    });
  });
  matches.forEach((m) => {
    const mapLabel = clean(m.mapName, 40) || 'Unknown';
    [
      { tid: String(m.team1Id || ''), sFor: num(m.score1), sAg: num(m.score2) },
      { tid: String(m.team2Id || ''), sFor: num(m.score2), sAg: num(m.score1) },
    ].forEach(({ tid, sFor, sAg }) => {
      if (!tid || !teamOverviewMap.has(tid)) return;
      const tb = teamOverviewMap.get(tid);
      const won = Boolean(m.winnerId && String(m.winnerId) === tid);
      tb.games += 1;
      if (won) tb.wins += 1;
      const mc = tb.byMap.get(mapLabel) || { map: mapLabel, games: 0, wins: 0 };
      mc.games += 1;
      if (won) mc.wins += 1;
      tb.byMap.set(mapLabel, mc);
      tb.recentResults.push(`${mapLabel} (${sFor}:${sAg} ${won ? 'W' : 'L'})`);
    });
  });
  const teamsOverview = Array.from(teamOverviewMap.values()).map((tb) => ({
    teamId: tb.teamId,
    teamName: tb.teamName,
    games: tb.games,
    wins: tb.wins,
    winRatePct: tb.games ? Math.round((tb.wins / tb.games) * 100) : 0,
    mapPerformance: Array.from(tb.byMap.values()).map((mc) => ({
      map: mc.map,
      games: mc.games,
      wins: mc.wins,
      winRatePct: mc.games ? Math.round((mc.wins / mc.games) * 100) : 0,
    })),
    recent5: tb.recentResults.slice(-5),
  }));

  const personalProfile = includePersonal
    ? computePersonalTacticalProfile(authPlayer, scopedPersonalMatches, '', locale)
    : null;
  const maxPersonalInPrompt = scopeMode === 'match' ? 1 : 20;
  const includedPersonalMatches = scopedPersonalMatches.slice(-maxPersonalInPrompt).map((pm) => ({
    personalMatchId: pm.id,
    dateISO: String(pm.date || '').slice(0, 10),
    dateFa: formatServerDateByLocale(pm.date, locale),
    map: pm.mapName,
    mode: pm.mode,
    scoreline: `${pm.team1Score}:${pm.team2Score}`,
    result: pm.result,
    source: pm.source,
    stats: pm.stats,
    rating: pm.score10,
    notes: pm.notes || '',
    demoFolder: pm.demoArchive?.folderName || '',
  }));

  const combinedDemoArchives = [
    ...demoArchives.map((da) => ({
      source: 'group',
      folderName: da.folderName,
      siteMatchId: da.siteMatchId || '',
      mapName: da.mapName || '',
      scoreSummary: da.scoreSummary || '',
      contractFormat: da.contractFormat || (da.hasOverview ? 'cs2-ai-v1' : 'legacy-dossier'),
      hasOverview: Boolean(da.matchFileId),
      hasDeep: Boolean(da.rawFileId),
    })),
    ...scopedPersonalArchives.map((pa) => ({
      source: 'personal',
      folderName: pa.folderName,
      siteMatchId: pa.personalMatchId,
      mapName: pa.mapName,
      scoreSummary: pa.scoreSummary,
      contractFormat: pa.contractFormat || 'cs2-ai-v1',
      hasOverview: Boolean(pa.matchFileId),
      hasDeep: Boolean(pa.rawFileId),
    })),
  ];

  const cleanRadarFocus = sanitizeRadarFocusInput(personalOpt?.radarFocus);
  if (cleanRadarFocus) {
    activeScope = {
      ...activeScope,
      radarFocus: cleanRadarFocus,
    };
  }
  const cleanCoachSceneRaw = sanitizeCoachSceneContext(personalOpt?.coachSceneContext, { defaultLocale: locale });
  const cleanCoachScene = cleanCoachSceneRaw
    ? {
        ...cleanCoachSceneRaw,
        sceneSnapshot: sanitizeSceneSnapshotInput(cleanCoachSceneRaw.sceneSnapshot, {
          coachingMode,
          dynamicClubTerms,
        }),
      }
    : null;
  if (cleanCoachScene) {
    activeScope = {
      ...activeScope,
      coachSceneContext: cleanCoachScene,
    };
  }

  const scopedMatchExtras = includePersonal && scopedMatchDemoCoaching
    ? extractScopedMatchDemoExtras(scopedMatchDemoCoaching)
    : null;
  const personalDemoSummaryInput = personalOpt?.personalDemoSummary || null;
  const effectiveDemoSummaryForBench = personalDemoSummaryInput || scopedMatchExtras?.demoSummary || null;
  const effectiveSideSplitsByMap = personalDemoSummaryInput?.sideSplitsByMap || scopedMatchExtras?.sideSplitsByMap || null;
  const effectiveRadarHotspots = personalDemoSummaryInput?.radarHotspots || scopedMatchExtras?.radarHotspots || null;
  const effectiveDemoSnapshotSrc = personalDemoSummaryInput || scopedMatchExtras?.demoSummary || null;
  const snapshotAimSrc = effectiveDemoSnapshotSrc?.aimMechanics && typeof effectiveDemoSnapshotSrc.aimMechanics === 'object'
    ? effectiveDemoSnapshotSrc.aimMechanics
    : null;
  const snapshotTtdConf = normalizeTtdConfidenceContext(
    snapshotAimSrc?.ttd_confidence ?? snapshotAimSrc?.ttdConfidence ?? effectiveDemoSnapshotSrc?.benchmarkDemoStats?.ttdConfidence
  );
  const snapshotTtdBreakdown = normalizeTtdBreakdownContext(
    snapshotAimSrc?.ttd_source_breakdown ?? snapshotAimSrc?.ttdSourceBreakdown ?? effectiveDemoSnapshotSrc?.benchmarkDemoStats?.ttdSourceBreakdown
  );
  const snapshotAimHasData = Boolean(
    snapshotAimSrc && (
      snapshotAimSrc.aim_rating != null ||
      snapshotAimSrc.time_to_damage_ms != null ||
      snapshotAimSrc.time_to_first_shot_ms != null ||
      snapshotAimSrc.crosshair_placement_deg != null ||
      snapshotAimSrc.counter_strafe_pct != null ||
      snapshotTtdConf !== null
    )
  );
  const snapshotTtdGuard = (snapshotAimHasData || snapshotTtdConf !== null)
    ? buildTtdConfidenceGuard({
        ttdConfidence: snapshotTtdConf,
        timeToDamageMs: snapshotAimSrc?.time_to_damage_ms ?? null,
        timeToFirstShotMs: snapshotAimSrc?.time_to_first_shot_ms ?? null,
        sampleTtdDuels: snapshotAimSrc?.sample_ttd_duels ?? null,
        ttdSourceBreakdown: snapshotTtdBreakdown,
        locale,
      })
    : null;
  const effectiveMistakesSummary = includePersonal
    ? normalizeMistakesContextSummary(
        personalOpt?.personalMistakesSummary
          || personalDemoSummaryInput?.mistakesSummary
          || scopedMatchExtras?.demoSummary?.mistakesSummary
          || null
      )
    : null;
  const effectiveFrequentTeammates = includePersonal
    ? sanitizePersonalFrequentTeammatesInput(personalOpt?.personalFrequentTeammates || null, { dynamicClubTerms })
    : null;
  const demoSummarySnapshot = effectiveDemoSnapshotSrc ? {
    demosAnalyzedCount: effectiveDemoSnapshotSrc.demosAnalyzedCount || 1,
    ctSide: effectiveDemoSnapshotSrc.ctSide || null,
    tSide: effectiveDemoSnapshotSrc.tSide || null,
    openingWinPct: effectiveDemoSnapshotSrc.openingWinPct ?? null,
    untradedDeathPct: effectiveDemoSnapshotSrc.untradedDeathPct ?? null,
    earlyDeathPct: effectiveDemoSnapshotSrc.benchmarkDemoStats?.earlyDeathPct ?? null,
    utilPer10Rounds: effectiveDemoSnapshotSrc.utilityDiscipline?.utilPer10Rounds ?? null,
    topWeapons: Array.isArray(effectiveDemoSnapshotSrc.topWeapons) ? effectiveDemoSnapshotSrc.topWeapons.slice(0, 4) : [],
    aimMechanics: snapshotAimHasData ? {
      aim_rating: snapshotAimSrc.aim_rating ?? null,
      time_to_damage_ms: snapshotTtdConf === 'unavailable' ? null : (snapshotAimSrc.time_to_damage_ms ?? null),
      time_to_first_shot_ms: snapshotTtdConf === 'unavailable' ? null : (snapshotAimSrc.time_to_first_shot_ms ?? null),
      ttd_confidence: snapshotTtdConf,
      ttd_source_breakdown: snapshotTtdBreakdown,
      ...(snapshotTtdGuard ? { ttd_confidence_guard: snapshotTtdGuard } : {}),
      crosshair_placement_deg: snapshotAimSrc.crosshair_placement_deg ?? null,
      counter_strafe_pct: snapshotAimSrc.counter_strafe_pct ?? null,
      spotted_accuracy_pct: snapshotAimSrc.spotted_accuracy_pct ?? null,
      first_shot_accuracy_pct: snapshotAimSrc.first_shot_accuracy_pct ?? null,
      spray_control_score: snapshotAimSrc.spray_control_score ?? null,
      sample_duels: snapshotAimSrc.sample_duels ?? null,
      sample_ttd_duels: snapshotAimSrc.sample_ttd_duels ?? null,
      demos_with_aim_count: snapshotAimSrc.demos_with_aim_count ?? effectiveDemoSnapshotSrc.benchmarkDemoStats?.demosWithAimMetrics ?? null,
    } : null,
    ...(snapshotTtdGuard ? { ttdConfidenceGuard: snapshotTtdGuard } : {}),
    mistakesSummary: effectiveMistakesSummary,
  } : null;

  // v6.0 Action 4.1.2 — Inject Tactical Fact Sheet, Model C & round_outcome_reason (strictly null-safe & solo-isolated)
  const scopedMatchDemoAllowed =
    !scopedMatchDemoCoaching
    || (() => {
      const srcStr = String(scopedMatchDemoCoaching.source || '').toLowerCase();
      if (!includePersonal && srcStr.startsWith('personal')) return false;
      if (!includeGroup && srcStr.startsWith('group')) return false;
      return true;
    })();
  const allowedScopedDemoCoaching = scopedMatchDemoAllowed ? scopedMatchDemoCoaching : null;

  const resolvedUtilityModelC = (() => {
    const raw =
      personalOpt?.utilityModelC
      || allowedScopedDemoCoaching?.utilityModelC
      || allowedScopedDemoCoaching?.overview?.summary?.utility_summary?.model_c_summary
      || personalDemoSummaryInput?.utilityModelC
      || null;
    if (!raw || typeof raw !== 'object') return null;
    const tcRaw = raw.tier_counts && typeof raw.tier_counts === 'object' ? raw.tier_counts : {};
    const tierCounts = {
      direct_impact: Math.max(0, Math.round(Number(tcRaw.direct_impact) || 0)),
      tactical_denial: Math.max(0, Math.round(Number(tcRaw.tactical_denial) || 0)),
      neutral_insufficient: Math.max(0, Math.round(Number(tcRaw.neutral_insufficient) || 0)),
      wasted_failed: Math.max(0, Math.round(Number(tcRaw.wasted_failed) || 0)),
    };
    const sum = tierCounts.direct_impact + tierCounts.tactical_denial + tierCounts.neutral_insufficient + tierCounts.wasted_failed;
    const totalEvaluated = Math.max(Math.round(Number(raw.total_evaluated) || 0), sum);
    if (totalEvaluated <= 0) return null;
    const scoredCount = Math.max(0, Math.round(Number(raw.scored_count) || 0));
    const avgRaw = raw.avg_utility_score;
    const avgUtilityScore =
      scoredCount > 0 && avgRaw !== null && avgRaw !== undefined && avgRaw !== '' && Number.isFinite(Number(avgRaw))
        ? Math.max(0, Math.min(100, Math.round(Number(avgRaw) * 10) / 10))
        : null;
    return {
      total_evaluated: totalEvaluated,
      scored_count: scoredCount,
      avg_utility_score: avgUtilityScore,
      tier_counts: tierCounts,
    };
  })();

  const resolvedRoundOutcomeSummary = (() => {
    const raw =
      personalOpt?.roundOutcomeSummary
      || allowedScopedDemoCoaching?.roundOutcomeSummary
      || null;
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const cleaned = {};
      for (const [k, v] of Object.entries(raw)) {
        const key = String(k || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 48);
        const count = Number(v);
        if (key && Number.isFinite(count) && count > 0) cleaned[key] = Math.round(count);
      }
      if (Object.keys(cleaned).length > 0) return cleaned;
    }
    const ovRounds = Array.isArray(allowedScopedDemoCoaching?.overview?.rounds)
      ? allowedScopedDemoCoaching.overview.rounds
      : [];
    const counts = {};
    for (const r of ovRounds) {
      const rr = typeof r?.round_outcome_reason === 'string' ? r.round_outcome_reason.trim().toLowerCase() : '';
      if (rr) counts[rr] = (counts[rr] || 0) + 1;
    }
    return Object.keys(counts).length > 0 ? counts : null;
  })();

  const resolvedTacticalFactSheet = (() => {
    if (personalOpt?.tacticalFactSheet && typeof personalOpt.tacticalFactSheet === 'object') {
      return personalOpt.tacticalFactSheet;
    }
    if (!allowedScopedDemoCoaching) return null;
    if (allowedScopedDemoCoaching.tacticalFactSheet && typeof allowedScopedDemoCoaching.tacticalFactSheet === 'object') {
      return allowedScopedDemoCoaching.tacticalFactSheet;
    }
    const ov = allowedScopedDemoCoaching.overview || null;
    const dp = allowedScopedDemoCoaching.deep || null;
    const hasSeed = Boolean(
      ov
      || dp
      || resolvedUtilityModelC
      || resolvedRoundOutcomeSummary
      || personalOpt?.verdicts
      || allowedScopedDemoCoaching.verdicts
      || allowedScopedDemoCoaching.verdicts_overview
      || allowedScopedDemoCoaching.focused_player_coaching?.verdicts
    );
    if (!hasSeed) return null;
    const syntheticOverview = ov || (resolvedUtilityModelC || resolvedRoundOutcomeSummary ? {
      summary: resolvedUtilityModelC ? { utility_summary: { model_c_summary: resolvedUtilityModelC } } : {},
      rounds: [],
    } : null);
    const focusPidForSheet = cleanCoachScene?.focusPlayerId
      ?? (authPlayer?.steamId ? `steam:${authPlayer.steamId}` : null)
      ?? allowedScopedDemoCoaching?.focused_player_coaching?.player_id
      ?? null;
    let verdictsInput = personalOpt?.verdicts
      || allowedScopedDemoCoaching?.verdicts
      || allowedScopedDemoCoaching?.focused_player_coaching?.verdicts
      || null;
    if (!verdictsInput && dp && Array.isArray(dp.rounds) && dp.rounds.length > 0) {
      if (dp.verdicts && (Array.isArray(dp.verdicts) || Array.isArray(dp.verdicts.verdicts))) {
        verdictsInput = dp.verdicts;
      } else if (typeof evaluateMatchVerdicts === 'function') {
        try {
          verdictsInput = focusPidForSheet && typeof evaluatePlayerVerdicts === 'function'
            ? evaluatePlayerVerdicts(dp, ov, focusPidForSheet)
            : evaluateMatchVerdicts(dp, ov);
        } catch {
          verdictsInput = null;
        }
      }
    }
    if (!verdictsInput && allowedScopedDemoCoaching?.verdicts_overview) {
      const vo = allowedScopedDemoCoaching.verdicts_overview;
      verdictsInput = {
        mistakes: [
          ...(Array.isArray(vo.team_mistakes) ? vo.team_mistakes : []),
          ...(Array.isArray(vo.top_high_mistakes) ? vo.top_high_mistakes : []),
        ].map((m) => (m && typeof m === 'object' ? { ...m, confidence: m.confidence || 'high', polarity: 'mistake' } : null)).filter(Boolean),
        good_plays: (Array.isArray(vo.top_good_plays) ? vo.top_good_plays : [])
          .map((g) => (g && typeof g === 'object' ? { ...g, confidence: g.confidence || 'high', polarity: 'good_play' } : null))
          .filter(Boolean),
      };
    }
    return buildTacticalFactSheet({
      overview: syntheticOverview,
      deep: dp,
      roundNumber: cleanCoachScene?.roundNumber ?? null,
      focusPlayerId: focusPidForSheet,
      verdicts: verdictsInput,
      goodPlays: personalOpt?.goodPlays
        || allowedScopedDemoCoaching?.good_plays
        || allowedScopedDemoCoaching?.focused_player_coaching?.good_plays
        || null,
      mistakes: personalOpt?.mistakes
        || allowedScopedDemoCoaching?.mistakes
        || allowedScopedDemoCoaching?.focused_player_coaching?.mistakes
        || null,
      sceneSnapshot: cleanCoachScene?.sceneSnapshot || null,
      coachSceneContext: cleanCoachScene || null,
    });
  })();

  if (demoSummarySnapshot && resolvedUtilityModelC) {
    demoSummarySnapshot.utilityModelC = resolvedUtilityModelC;
  }
  if (demoSummarySnapshot && resolvedRoundOutcomeSummary) {
    demoSummarySnapshot.roundOutcomeSummary = resolvedRoundOutcomeSummary;
  }

  const ctxOut = {
    locale,
    dataSource,
    coachingMode,
    activeScope,
    ...(includeGroup ? {
      siteStatsTotals: {
        totalPlayers: players.length,
        totalMatches: matches.length,
        matchesIncludedInList: includedMatches.length,
        totalCategories: categories.length,
        activeMaps: maps.filter((m) => m.active !== false).map((m) => clean(m.name, 40)),
        teams: teams.map((t) => clean(t.name, 60)),
        categories: categories.map((c) => ({
          id: String(c.id),
          name: clean(c.name, 80),
          description: clean(c.description, 160),
          matchCount: allMatches.filter((m) => String(m.categoryId || '') === String(c.id)).length,
        })),
      },
      teamsOverview,
      currentPlayerGroup: {
        playerId: String(authPlayer.id),
        name: clean(authPlayer.name, 60),
        username: authPlayer.username || '',
        career: myCareer,
        trends: computeMultiMatchTrends(
          myMatches.map((x) => ({
            date: x.dateISO,
            won: x.won,
            kills: x.k,
            deaths: x.d,
            hsPct: x.hs,
            adr: x.adr,
            ef: x.ef,
            ud: x.ud,
          })),
          { sourceLabel: 'group', windowSize: 5, minPerWindow: 3, locale },
        ),
        mapBreakdown: Array.from(myMapAgg.values()).map((x) => ({
          map: x.map,
          games: x.games,
          wins: x.wins,
          kd: Math.round((x.d ? x.k / x.d : x.k) * 100) / 100,
          assists: x.a,
          avgRating: x.games ? Math.round((x.ratingSum / x.games) * 10) / 10 : 0,
        })),
        matches: myMatches.slice(-20),
      },
      playersCareer,
      matches: includedMatches,
      medals: compactMedals,
      lobbyState: {
        draftMode: lobby.mode || '',
        draftStep: lobby.step || '',
        draftResultMaps: Array.isArray(lobby.result)
          ? lobby.result.map((id) => mapNameById.get(String(id)) || id)
          : [],
        teamAssignment: lobby.teamAssignment
          ? {
              teamA: (lobby.teamAssignment.teamA || []).map(resolvePlayerName),
              teamB: (lobby.teamAssignment.teamB || []).map(resolvePlayerName),
              balancePct: lobby.teamAssignment.balancePct || 0,
              weekLabel: lobby.teamAssignment.weekLabel || '',
            }
          : null,
        ...(scopeMode !== 'match'
          ? {
              lobbyAnalysis: computeLobbyTacticalAnalysis(data, {
                matches: scopeMode === 'category' && matches.length > 0 ? matches : allMatches,
                lobbyState: lobby,
                locale,
              }),
            }
          : {}),
      },
    } : {}),
    ...(includePersonal ? (() => {
      const workspaceObj = {
        connectedIndexProvided: personalMatchesAll.length > 0,
        hasPersonalDriveToken: Boolean(personalOpt?.hasPersonalDriveToken),
        totalPersonalMatches: scopedPersonalMatches.length,
        statsSummary: personalProfile?.statsSummary || null,
        trends: personalProfile?.trends || null,
        modeBreakdown: personalProfile?.modeBreakdown || [],
        mapBreakdown: personalProfile?.mapBreakdown || [],
        matches: includedPersonalMatches,
        ...(personalProfile ? {
          rankBenchmark: computeRankBenchmarkComparison({
            calibration: personalOpt?.playerCalibration || null,
            personalMatches: scopedPersonalMatches,
            statsSummary: personalProfile.statsSummary,
            demoSummary: effectiveDemoSummaryForBench,
            locale,
          }),
          mapPickBanAdvice: personalMapAdviceEngine.computePersonalMapPickBanAdvice({
            matches: personalMatchesAll,
            mode: (scopeMode === 'category' && scope.categoryId) ? clean(scope.categoryId, 32) : 'all',
            calibration: personalOpt?.playerCalibration || null,
            precomputedSideSplitsByMap: effectiveSideSplitsByMap,
            playerIdentity: { name: authPlayer?.name || '', steamId: authPlayer?.steamId || authPlayer?.steamId64 || '' },
            locale,
          }),
        } : {}),
        ...(effectiveRadarHotspots ? { radarHotspots: effectiveRadarHotspots } : {}),
        ...(effectiveMistakesSummary ? { mistakesSummary: effectiveMistakesSummary } : {}),
        ...(effectiveFrequentTeammates ? { frequentTeammates: effectiveFrequentTeammates } : {}),
        ...(demoSummarySnapshot ? { demoSummarySnapshot } : {}),
      };
      const benchTtdConf = normalizeTtdConfidenceContext(workspaceObj.rankBenchmark?.aimMechanics?.ttdConfidence);
      const workspaceTtdGuard = (snapshotTtdGuard || benchTtdConf !== null)
        ? buildTtdConfidenceGuard({
            ttdConfidence: benchTtdConf ?? snapshotTtdConf,
            timeToDamageMs: (workspaceObj.rankBenchmark?.aimMechanics?.metrics?.find((m) => m.key === 'time_to_damage_ms')?.playerValue ?? snapshotAimSrc?.time_to_damage_ms ?? null),
            timeToFirstShotMs: workspaceObj.rankBenchmark?.aimMechanics?.timeToFirstShotMs ?? snapshotAimSrc?.time_to_first_shot_ms ?? null,
            sampleTtdDuels: snapshotAimSrc?.sample_ttd_duels ?? null,
            ttdSourceBreakdown: workspaceObj.rankBenchmark?.aimMechanics?.ttdSourceBreakdown ?? snapshotTtdBreakdown,
            locale,
          })
        : null;
      if (workspaceTtdGuard) {
        workspaceObj.ttdConfidence = workspaceTtdGuard.ttd_confidence;
        workspaceObj.ttdConfidenceGuard = workspaceTtdGuard;
      }
      return { personalSteamWorkspace: workspaceObj };
    })() : {}),
    demoArchives: combinedDemoArchives,
    ...(dataSource === 'both' ? {
      dualSourceComparison: compareGroupVsPersonalProfiles(
        myCareer ? {
          statsSummary: {
            games: myCareer.games,
            wins: myCareer.wins,
            deaths: myCareer.deaths,
            winRatePct: myCareer.winRatePct,
            kd: myCareer.deaths > 0 ? myCareer.kd : null,
            adrAvg: myCareer.adrAvg,
            hsPct: myCareer.hsAvgPct,
            avgScore: myCareer.avgRating,
            assists: myCareer.assists,
            ef: myCareer.ef,
            ud: myCareer.ud,
          },
          mapBreakdown: Array.from(myMapAgg.values()).map((x) => ({
            mapName: x.map,
            games: x.games,
            wins: x.wins,
            kd: x.d > 0 ? Math.round((x.k / x.d) * 100) / 100 : null,
            avgScore: x.games ? Math.round((x.ratingSum / x.games) * 10) / 10 : null,
          })),
          trends: computeMultiMatchTrends(
            myMatches.map((x) => ({
              date: x.dateISO,
              won: x.won,
              kills: x.k,
              deaths: x.d,
              hsPct: x.hs,
              adr: x.adr,
              ef: x.ef,
              ud: x.ud,
            })),
            { sourceLabel: 'group', windowSize: 5, minPerWindow: 3, locale },
          ),
        } : null,
        personalProfile ? {
          statsSummary: personalProfile.statsSummary,
          mapBreakdown: personalProfile.mapBreakdown,
          trends: personalProfile.trends,
        } : null,
        locale,
      ),
    } : {}),
    ...(() => {
      if (!scopedMatchDemoCoaching) return {};
      const srcStr = String(scopedMatchDemoCoaching.source || '').toLowerCase();
      if (!includePersonal && srcStr.startsWith('personal')) return {};
      if (!includeGroup && srcStr.startsWith('group')) return {};
      return { scopedMatchDemoCoaching };
    })(),
    ...(personalOpt?.playerCalibration ? { playerCalibration: personalOpt.playerCalibration } : {}),
    ...(cleanCoachScene ? { coachSceneContext: cleanCoachScene } : {}),
    ...(resolvedUtilityModelC ? { utilityModelC: resolvedUtilityModelC } : {}),
    ...(resolvedRoundOutcomeSummary ? { roundOutcomeSummary: resolvedRoundOutcomeSummary } : {}),
    ...(resolvedTacticalFactSheet ? { tacticalFactSheet: resolvedTacticalFactSheet } : {}),
  };

  if (coachingMode === 'solo_pro') {
    const scrubOpts = {
      dynamicClubTerms,
      includeClubCopy: true,
      preserveKeys: [
        'id',
        'personalMatchId',
        'siteMatchId',
        'matchId',
        'categoryId',
        'folderId',
        'matchFileId',
        'rawFileId',
        'reportFileId',
        'source',
        'source_page',
        'coachingMode',
        'dataSource',
        'locale',
        'mode',
        'metricKey',
        'code',
        'isPersonalMatch',
        'hasDemoArchive',
        'schema_version',
        'summary_key',
        'roundOutcomeReason',
        'round_outcome_reason',
        'utilityImpactTier',
        'utility_impact_tier',
        'polarity',
        'scope',
        'confidence',
        'level',
        'map_name',
        'victim_active_weapon',
        'man_state',
        'buy_tier',
        'utility_type',
        'verdict_engine_version',
        'reupload_reason_code',
        'player_id',
        'focus_player_id',
        'match_id',
        'outcome',
        'allowed_visual_mode',
        'bomb_state',
        'frame_source',
        'inventory_scope',
        'legacy_reason_code',
      ],
    };
    ctxOut.activeScope = scrubClubLeaksInValue(ctxOut.activeScope, scrubOpts);
    ctxOut.demoArchives = scrubClubLeaksInValue(ctxOut.demoArchives, scrubOpts);
    if (ctxOut.personalSteamWorkspace) {
      ctxOut.personalSteamWorkspace = scrubClubLeaksInValue(ctxOut.personalSteamWorkspace, scrubOpts);
    }
    if (ctxOut.scopedMatchDemoCoaching) {
      ctxOut.scopedMatchDemoCoaching = scrubClubLeaksInValue(ctxOut.scopedMatchDemoCoaching, scrubOpts);
    }
    if (ctxOut.coachSceneContext) {
      ctxOut.coachSceneContext = scrubClubLeaksInValue(ctxOut.coachSceneContext, scrubOpts);
    }
    if (ctxOut.utilityModelC) {
      ctxOut.utilityModelC = scrubClubLeaksInValue(ctxOut.utilityModelC, scrubOpts);
    }
    if (ctxOut.roundOutcomeSummary) {
      ctxOut.roundOutcomeSummary = scrubClubLeaksInValue(ctxOut.roundOutcomeSummary, scrubOpts);
    }
    if (ctxOut.tacticalFactSheet) {
      ctxOut.tacticalFactSheet = scrubClubLeaksInValue(ctxOut.tacticalFactSheet, scrubOpts);
    }
  }

  return ctxOut;
}

/**
 * Formats CoachSceneContext + Tactical Fact Sheet + Model C + round_outcome_reason
 * into a concise prompt directive block for chat turns (Action 4.1.2).
 */
export function buildTacticalContextBlock(contextObj, { locale = 'fa', maxChars = 1800 } = {}) {
  if (!contextObj || typeof contextObj !== 'object') return '';
  const parts = [];
  const scene = contextObj.coachSceneContext || contextObj.activeScope?.coachSceneContext || null;
  if (scene && typeof scene === 'object') {
    const segs = [`page=${scene.source_page || 'coach'}`];
    if (scene.matchId) segs.push(`match=${scene.matchId}`);
    if (scene.mapName) segs.push(`map=${scene.mapName}`);
    if (scene.roundNumber !== null && scene.roundNumber !== undefined) segs.push(`round=${scene.roundNumber}`);
    if (scene.tick !== null && scene.tick !== undefined) segs.push(`tick=${scene.tick}`);
    if (scene.callout) segs.push(`callout=${scene.callout}`);
    if (scene.mistakeCode) segs.push(`mistake=${scene.mistakeCode}`);
    if (scene.utilityImpactTier) segs.push(`utilTier=${scene.utilityImpactTier}`);
    if (scene.roundOutcomeReason) segs.push(`outcome=${scene.roundOutcomeReason}`);
    if (scene.criticalMomentId) segs.push(`moment=${scene.criticalMomentId}`);
    parts.push(locale === 'fa'
      ? `\n[بافت صحنهٔ فعال کاربر: ${segs.join(' | ')}]`
      : `\n[Active Coach Scene Context: ${segs.join(' | ')}]`);
    if (!contextObj.tacticalFactSheet) {
      const sg = buildSceneGroundingSummary({
        mapName: scene.mapName || null,
        coachSceneContext: scene,
        sceneSnapshot: scene.sceneSnapshot || null,
        hasMatchData: Boolean(contextObj.scopedMatchDemoCoaching || scene.matchId),
      });
      const sgLine = formatSceneGroundingSummaryLine(sg);
      if (sgLine) parts.push(`\n${sgLine}`);
      if (sg.inventory_scope && sg.inventory_scope !== 'all_alive') {
        const noteKey = sg.inventory_scope === 'victim_only'
          ? 'sceneInvLegacyVictimOnly'
          : (sg.frame_source === 'none' ? 'sceneInvNoSceneData' : 'sceneInvUnavailable');
        parts.push(`\n[${tServer(locale, noteKey)}]`);
      }
    }
    parts.push(locale === 'fa'
      ? '\n[قید v8.2: برای draw_strat_diagram / propose_tactical_delta هرگز beforeElements نفرست؛ ۴ قفل (موجودی واقعی، یوتیلیتی فعال لحظه‌ای، حریفان، هندسهٔ نقشه/A*) را رعایت کن؛ در MISSED_TRADE_OPPORTUNITY روی بازهٔ [-5s..+5.5s] بهترین strategy_choice را برگزین؛ با نام واقعی بازیکن (display_name) توضیح بده؛ hold_angle باید targetActorId یا chokePointId داشته باشد؛ فاصله/زمان/کال‌اوت اختراع نکن و ادعای پاپ‌فلش پیکسلی نکن.]'
      : '\n[v8.2 Guard: Never send beforeElements to draw_strat_diagram / propose_tactical_delta; obey all 4 locks (actual inventory, active world state, opponents, map geometry/A*); for MISSED_TRADE_OPPORTUNITY pick the best strategy_choice over [-5s..+5.5s]; refer to players by real display_name; hold_angle requires targetActorId or chokePointId; do not invent distances/times/callouts or claim pixel-perfect pop-flashes.]');
  }

  if (contextObj.tacticalFactSheet) {
    const block = formatTacticalFactSheetForPrompt(contextObj.tacticalFactSheet, { maxChars });
    if (block) parts.push(`\n${block}`);
  } else {
    if (contextObj.utilityModelC) {
      const mc = contextObj.utilityModelC;
      const tc = mc.tier_counts || {};
      parts.push(
        `\n[Model C Utility Summary: evaluated=${mc.total_evaluated} scored=${mc.scored_count} avg=${mc.avg_utility_score === null ? 'null' : mc.avg_utility_score} direct=${tc.direct_impact || 0} denial=${tc.tactical_denial || 0} neutral=${tc.neutral_insufficient || 0} wasted=${tc.wasted_failed || 0}]`
      );
      if (tc.neutral_insufficient > 0) {
        parts.push(locale === 'fa'
          ? '\n[قانون Model C: پرتاب‌های neutral_insufficient را هرگز به‌عنوان شکست یا امتیاز صفر تفسیر نکن.]'
          : '\n[Model C Bound: Never interpret neutral_insufficient throws as wasted, failed, or 0-score.]');
      }
    }
    if (contextObj.roundOutcomeSummary) {
      const summary = Object.entries(contextObj.roundOutcomeSummary).map(([k, v]) => `${k}=${v}`).join(', ');
      if (summary) parts.push(`\n[Round Outcome Reasons: ${summary}]`);
    }
    const msFallback = contextObj.personalSteamWorkspace?.mistakesSummary || contextObj.scopedMatchDemoCoaching?.focused_player_coaching?.mistakesSummary || null;
    if (msFallback && typeof msFallback === 'object') {
      const sc = msFallback.by_scope || null;
      const cf = msFallback.by_confidence || null;
      const gp = Array.isArray(msFallback.topGoodPlays) ? msFallback.topGoodPlays : [];
      if (sc || cf || gp.length > 0) {
        const metaSegs = [];
        if (sc) metaSegs.push(`scope(player=${sc.player ?? 0},team=${sc.team ?? 0})`);
        if (cf) metaSegs.push(`conf(high=${cf.high ?? 0},med=${cf.medium ?? 0},low=${cf.low ?? 0})`);
        if (gp.length > 0) {
          metaSegs.push(`goodPlays=${gp.slice(0, 2).map((g) => `${g.code}@R${g.round ?? '?'}`).join(',')}`);
        }
        if (metaSegs.length > 0) parts.push(`\n[Verdicts Meta: ${metaSegs.join(' | ')}]`);
      }
    }
  }

  return parts.join('');
}
