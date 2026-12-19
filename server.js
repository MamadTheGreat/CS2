import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import vm from 'vm';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import {
  DEMO_TEMP_ROOT,
  DEMO_MAX_UPLOAD_MB,
  DEMO_MAX_BYTES,
  DEMO_MAX_ACTIVE_PER_OWNER,
  DEMO_CHUNK_BYTES,
  MAX_RATE_BUCKET_KEYS,
  PORT,
  ADMIN_PIN,
  DRIVE_UPLOAD_URL,
} from './server/config/env.js';
import {
  GOOGLE_SECURETOKEN_CERTS_URL,
  readRawFirebaseAppletConfig,
  loadPublicFirebaseConfig,
} from './server/config/firebase-config.js';
import {
  CS2_BENCHMARK_TIER_ORDER,
  CS2_RANK_BENCHMARKS,
  CS2_RANK_ROLE_MODIFIERS,
  CS2_RANK_BENCHMARK_METRIC_DEFS,
} from './server/config/rank-benchmarks.js';
import {
  DEFAULT_SERVER_LOCALE,
  SERVER_LOCALE_REGISTRY,
  registerServerLocale,
  normalizeServerLocale,
  parseAcceptLanguageHeader,
  resolveRequestLocale,
  getServerLocaleMeta,
  formatServerDateByLocale,
  tServer,
  SERVER_ERROR_EXACT_TRANSLATIONS_EN,
  localizeServerMessage,
} from './server/locales/registry.js';
import {
  createError,
  applySecurityHeaders,
  createApiNotFoundHandler,
  createCentralErrorHandler,
} from './server/middleware/security-headers.js';
import {
  authRateBuckets,
  publicRateBuckets,
  steamResolveRateMap,
  toolsRateBuckets,
  aiRateBuckets,
  resolveClientIpKey,
  pruneRateBucketMap,
  checkPublicRouteRateLimit,
  checkAuthRateLimit,
  checkSteamResolveRateLimit,
  checkToolsRateLimit,
  checkAiRateLimit,
  createGlobalApiRateLimiter,
} from './server/middleware/rate-limit.js';
import {
  requireAdmin,
  SESSION_SECRET,
  PLAYER_COOKIE_NAME,
  PLAYER_TOKEN_TTL_MS,
  PLAYER_REMEMBER_TTL_MS,
  PLAYER_REMEMBER_REFRESH_WINDOW_MS,
  parseCookies,
  isHttpsRequest,
  formatPlayerCookieHeader,
  setPlayerSessionCookie,
  clearPlayerSessionCookie,
  verifyOriginOrAjaxForCookie,
  canonicalUsername,
  verifyPassword,
  decodeBase64UrlToBuffer,
  parseMaxAgeFromCacheControl,
  fetchGoogleSecureTokenCerts,
  verifyFirebaseIdToken,
  signPlayerToken,
  signFirebaseSessionToken,
  verifyPlayerTokenMeta,
  verifyPlayerToken,
  isSyntheticPublicUserId,
  createAuthGuards,
} from './server/middleware/auth.js';
import { registerPageRoutes } from './server/routes/pages.routes.js';
import {
  parseSteamProfileInput,
  resolveSteamIdFromInput,
} from './server/services/steam.js';
import {
  getQuotaLimits,
  getUtcDateKey,
  getNextUtcResetIso,
  resolveUserQuotaKey,
  getUserQuotaSnapshot,
  checkAndConsumeUserQuota,
  refundUserQuota,
} from './server/services/quota.js';
import {
  maskGeminiApiKey,
  redactApiKeySecrets,
  validateGeminiApiKeyFormat,
  encryptByokSecret,
  decryptByokSecret,
  getUserByokMeta,
  recordUserByokError,
  clearUserByokError,
  resolveUserByokForKey,
  saveUserByokSecret,
  removeUserByokSecret,
  mapByokUpstreamError,
  attachByokRecoveryMeta,
} from './server/services/byok.js';
import {
  DEMO_URL_IDLE_TIMEOUT_MS,
  DEMO_URL_TOTAL_TIMEOUT_MS,
  validateDemoJobId,
  sanitizeDemoUploadName,
  isPathInsideDir,
  inspectDemoMagicHeader,
  checkBz2ExpansionRatio,
  validateDemoFileHeaderOnDisk,
  validateDemoDownloadUrl,
  fetchDemoUrlFollowingSafeRedirects,
} from './server/services/demo-security.js';
import {
  getDemoQueueStats,
  removeJobFromDemoQueue,
  enqueueDemoProcessingJob,
} from './server/services/demo-queue.js';
import {
  demoJobs,
  updateJobProgress,
  demoJobMatchesOwner,
  assertDemoJobAccess,
  persistDemoJobMeta,
  getOrRestoreDemoJob,
  findLatestReadyDemoJob,
  cleanupExpiredDemoJobs,
  refundDemoJobQuotaOnce,
  downloadAndProcessDemoFromUrl,
  normalizeDemoMapName,
  normMatchToken,
  verifyAiPairConsistency,
  prepareAndUploadDemoArchive,
  commitDemoArchiveRecord,
  finalizeDemoJobForMatch,
  getDemoArchivesList,
  resolveDemoArchiveByFolder,
} from './server/services/demo-pipeline.js';
import {
  configureDemoInsightsHandlers,
  matchDossierPlayer,
  computeDossierCoachingInsights,
  queryMatchDossierSection,
  queryRawArchiveSection,
  extractDemoTacticalSummaryForPlayer,
  resolvePersonalMetricsFromInsights,
  createRadarHotspotsAccumulator,
  collectPlayerRadarHotspotsIntoAcc,
  finalizeRadarHotspotsSummary,
  extractPersonalDemoTacticalSummary,
  buildPersonalMatchRecap,
  buildInstantDemoCoachReport,
} from './server/services/demo-insights.js';
import {
  DEFAULT_MAPS,
  BO3_MAP_NAMES,
  uid,
  clean,
  num,
  mvpVal,
  numOrNull,
  scoreForMatchServer,
  safeJson,
  evaluateSingleGoalAgainstMatch,
  normalizeLinkedEmail,
  canonicalInviteCode,
  hashInviteCode,
  generateLobbyInviteCode,
  safeEqualHexDigest,
  isInviteActive,
  buildAdminLobbyLinksView,
  getServiceAccessToken,
  sheetsFetch,
  validateImageDataUrl,
  uploadImageToDrive,
  sanitizeDriveFolderName,
  findOrCreateDriveFolder,
  uploadJsonToDrive,
  invalidateDemoCaches,
  downloadDriveJsonFile,
  isValidDriveFileId,
  downloadPersonalDriveJsonFile,
  listDriveDemoArchives,
  lobbyAction,
  ensureTabsAndSetup,
  ensureSheetsBootstrapped,
  configureSheetsStoreHandlers,
  getAppDataFromSheets,
  savePlayerToSheet,
  savePlayerAccountToSheet,
  saveCategoryToSheet,
  saveMatchToSheet,
  deleteFromSheet,
  saveLobbyToSheet,
  memoryStore,
  syncMedalsInMemory,
  getMemoryAppData,
  saveCategoryInMemory,
  savePlayerInMemory,
  savePlayerAccountInMemory,
  saveMatchInMemory,
  setAppDataSnapshot,
  clearAppDataSnapshot,
  loadCurrentAppData,
  loadPlayerAccountsForAuth,
  persistPlayerPasswordUpdate,
  persistPlayerAccountRecord,
  buildFirebasePlayerContext,
  loadPersonalSummaryForPlayer,
  savePersonalSummaryForPlayer,
  loadPlayerGoalForPlayer,
  savePlayerGoalForPlayer,
  loadAllPlayerGoalsMap,
} from './server/services/sheets-store.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const personalMapAdviceEngine = (() => {
  const code = fs.readFileSync(path.join(__dirname, 'public', 'personal-map-advice.js'), 'utf8');
  const box = { module: { exports: {} }, exports: {}, console, Intl };
  vm.runInNewContext(code, box, { filename: 'public/personal-map-advice.js' });
  return box.module.exports;
})();

// Shared Google Sheets, Drive, lobby state machine, and fallback store extracted to /server/services/sheets-store.js

// Demo pipeline & insights services extracted to /server/services/demo-pipeline.js and /server/services/demo-insights.js

function sanitizePersonalMatchesInput(rawList) {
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

    const s1 = Math.max(0, Math.round(num(item.team1Score ?? item.score1)));
    const s2 = Math.max(0, Math.round(num(item.team2Score ?? item.score2)));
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

function roundTrendValue(val, decimals = 2) {
  if (val == null || !Number.isFinite(Number(val))) return null;
  const f = 10 ** decimals;
  return Math.round(Number(val) * f) / f;
}

function evaluateTrendMetric({ recent, prior, higherIsBetter = true, flatThreshold = 0, decimals = 2, recentSample = 0, priorSample = 0, minPerWindow = 1, unit = '' }) {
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

function computeDemoWindowMetrics(demoList = []) {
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

function computeCoreWindowMetrics(matchList = []) {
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

function computeMultiMatchTrends(matchEntries = [], options = {}) {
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

function classifySampleConfidence(games, { high = 6, medium = 3, min = 1 } = {}) {
  const g = num(games);
  if (g >= high) return 'high';
  if (g >= medium) return 'medium';
  if (g >= min) return 'low';
  return 'none';
}

function smoothedWinRatePct(wins, decided, priorWeight = 2) {
  const d = num(decided);
  if (d <= 0) return null;
  const w = Math.min(d, Math.max(0, Number(wins) || 0));
  return roundTrendValue(((w + 0.5 * priorWeight) / (d + priorWeight)) * 100, 1);
}

const LOBBY_ROLE_LABELS_FA = {
  entry: 'انتری / Entry Fragger',
  lurker: 'لورکر / Closer',
  support: 'ساپورت / Support',
  anchor: 'انکر / Anchor',
  flex: 'فلکس / All-Rounder',
  insufficient_data: 'داده ناکافی',
};

const LOBBY_ROLE_LABELS_EN = {
  entry: 'Entry Fragger',
  lurker: 'Lurker / Closer',
  support: 'Support',
  anchor: 'Anchor',
  flex: 'Flex / All-Rounder',
  insufficient_data: 'Insufficient Data',
};

function classifyPlayerRoleFromStats(stats, lobbyAvg, locale = 'fa') {
  const isEn = normalizeServerLocale(locale) === 'en';
  const roleLabels = isEn ? LOBBY_ROLE_LABELS_EN : LOBBY_ROLE_LABELS_FA;
  const games = num(stats?.games);
  if (games < 2 || !lobbyAvg || num(lobbyAvg.games) < 1) {
    const insReason = isEn
      ? (games === 0 ? 'No group matches recorded to determine role.' : `At least 2 matches are required for confident role classification (currently ${games}).`)
      : (games === 0 ? 'هیچ مسابقهٔ گروهی برای تعیین نقش ثبت نشده است.' : `برای تعیین نقش مطمئن حداقل ۲ بازی لازم است (فعلاً ${games} بازی).`);
    return {
      role: 'insufficient_data',
      role_label: roleLabels.insufficient_data,
      role_fa: roleLabels.insufficient_data,
      secondary_role: null,
      secondary_role_label: null,
      secondary_role_fa: null,
      confidence: 'none',
      reason: insReason,
      reason_fa: insReason,
    };
  }

  const adrRatio = lobbyAvg.adrAvg > 0 && stats.adrAvg != null ? stats.adrAvg / lobbyAvg.adrAvg : 1;
  const kdRatio = lobbyAvg.kd > 0 && stats.kd != null ? stats.kd / lobbyAvg.kd : 1;
  const kpgRatio = lobbyAvg.killsPerGame > 0 ? stats.killsPerGame / lobbyAvg.killsPerGame : 1;
  const survRatio = lobbyAvg.deathsPerGame > 0 ? lobbyAvg.deathsPerGame / Math.max(1, stats.deathsPerGame) : 1;
  const hasAst = lobbyAvg.assistsPerGame > 0;
  const hasEf = lobbyAvg.efPerGame > 0;
  const hasUd = lobbyAvg.udPerGame > 0;
  const astRatio = hasAst ? stats.assistsPerGame / lobbyAvg.assistsPerGame : 1;
  const efRatio = hasEf ? stats.efPerGame / lobbyAvg.efPerGame : 1;
  const udRatio = hasUd ? stats.udPerGame / lobbyAvg.udPerGame : 1;
  const mvpRatio = lobbyAvg.mvpPerGame > 0 ? stats.mvpPerGame / lobbyAvg.mvpPerGame : 1;

  const supportParts = [];
  if (hasAst) supportParts.push(astRatio - 1);
  if (hasEf) supportParts.push(efRatio - 1);
  if (hasUd) supportParts.push(udRatio - 1);
  const supportScore = supportParts.length
    ? supportParts.reduce((a, b) => a + b, 0) / supportParts.length
    : -0.5;

  const scores = {
    entry: 0.40 * (adrRatio - 1) + 0.30 * (kpgRatio - 1) + 0.20 * (kdRatio - 1) - 0.15 * (survRatio - 1),
    lurker: 0.35 * (kdRatio - 1) + 0.30 * (survRatio - 1) + 0.25 * (mvpRatio - 1) + 0.10 * (adrRatio - 1),
    support: supportScore,
    anchor: 0.45 * (survRatio - 1) + 0.30 * (hasUd ? udRatio - 1 : 0) + 0.15 * (kdRatio - 1) - 0.10 * Math.max(0, kpgRatio - 1.1),
  };

  const spreadRatios = [adrRatio, kdRatio, kpgRatio, survRatio];
  if (hasAst) spreadRatios.push(astRatio);
  if (hasEf) spreadRatios.push(efRatio);
  if (hasUd) spreadRatios.push(udRatio);
  const spread = Math.max(...spreadRatios) - Math.min(...spreadRatios);
  scores.flex = spread < 0.28 ? 0.14 : Math.max(-0.2, 0.08 - (spread - 0.28) * 0.25);

  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const primary = ranked[0][0];
  const secondary = ranked[1] && ranked[1][1] > 0.04 ? ranked[1][0] : null;
  const confidence = classifySampleConfidence(games, { high: 8, medium: 4, min: 2 });

  let reasonText = '';
  if (isEn) {
    if (primary === 'entry') {
      reasonText = `Higher aggressive output than lobby average (ADR ${stats.adrAvg ?? '—'} vs ${lobbyAvg.adrAvg}, ${stats.killsPerGame} kills/match).`;
    } else if (primary === 'lurker') {
      reasonText = `Strong survival and round-closing impact (K/D ${stats.kd ?? '—'}, ${stats.deathsPerGame} deaths/match, ${stats.mvpPerGame} MVPs/match).`;
    } else if (primary === 'support') {
      reasonText = `High utility and assist contribution (AST ${stats.assistsPerGame}${hasEf ? `, EF ${stats.efPerGame}` : ''}${hasUd ? `, UD ${stats.udPerGame}` : ''}).`;
    } else if (primary === 'anchor') {
      reasonText = `Consistent survival below lobby deaths average (${stats.deathsPerGame} vs ${lobbyAvg.deathsPerGame} deaths/match${hasUd ? `, UD ${stats.udPerGame}` : ''}).`;
    } else {
      reasonText = 'Combat, survival, and utility metrics are well-balanced near lobby average.';
    }
  } else {
    if (primary === 'entry') {
      reasonText = `فشار تهاجمی بالاتر از میانگین لابی (ADR ${stats.adrAvg ?? '—'} در برابر ${lobbyAvg.adrAvg}، کیل/بازی ${stats.killsPerGame}).`;
    } else if (primary === 'lurker') {
      reasonText = `بقا و بستن راند مؤثر (K/D ${stats.kd ?? '—'}، مرگ/بازی ${stats.deathsPerGame}، MVP/بازی ${stats.mvpPerGame}).`;
    } else if (primary === 'support') {
      reasonText = `مشارکت بالا در یوتیلیتی و اسیست (AST ${stats.assistsPerGame}${hasEf ? `، EF ${stats.efPerGame}` : ''}${hasUd ? `، UD ${stats.udPerGame}` : ''}).`;
    } else if (primary === 'anchor') {
      reasonText = `ثبات و مرگ پایین‌تر از میانگین لابی (مرگ/بازی ${stats.deathsPerGame} در برابر ${lobbyAvg.deathsPerGame}${hasUd ? `، UD ${stats.udPerGame}` : ''}).`;
    } else {
      reasonText = 'شاخص‌های درگیری، بقا و یوتیلیتی متعادل و نزدیک به میانگین لابی است.';
    }
  }

  return {
    role: primary,
    role_label: roleLabels[primary] || primary,
    role_fa: roleLabels[primary] || primary,
    secondary_role: secondary,
    secondary_role_label: secondary ? (roleLabels[secondary] || secondary) : null,
    secondary_role_fa: secondary ? (roleLabels[secondary] || secondary) : null,
    confidence,
    reason: reasonText,
    reason_fa: reasonText,
  };
}

function computeLobbyTacticalAnalysis(data = {}, options = {}) {
  const locale = normalizeServerLocale(options.locale) || 'fa';
  const isEn = locale === 'en';
  const roleLabels = isEn ? LOBBY_ROLE_LABELS_EN : LOBBY_ROLE_LABELS_FA;
  const teams = Array.isArray(data.teams) ? data.teams : [];
  const players = Array.isArray(data.players) ? data.players : [];
  const mapsList = Array.isArray(data.maps) ? data.maps : [];
  const matches = Array.isArray(options.matches)
    ? options.matches
    : (Array.isArray(data.matches) ? data.matches : []);
  const lobbyState = options.lobbyState || data.lobbyState || {};

  const playerById = new Map(players.map((p) => [String(p.id), p]));
  const resolvePlayerName = (pid) => clean(playerById.get(String(pid))?.name || pid, 60);

  // Identify Team A (Fartang) and Team B (Bahare), with fallback to first two teams
  const teamAObj = teams.find((t) => String(t.id) === 'team-fartang')
    || teams.find((t) => /fartang|فرتنگ/i.test(`${t.name || ''} ${t.tag || ''}`))
    || teams[0]
    || { id: 'team-fartang', name: 'فرتنگ / Fartang', tag: 'Fartang' };
  const teamBObj = teams.find((t) => String(t.id) === 'team-bahare' && String(t.id) !== String(teamAObj.id))
    || teams.find((t) => String(t.id) !== String(teamAObj.id) && /bahare|بهاره/i.test(`${t.name || ''} ${t.tag || ''}`))
    || teams.find((t) => String(t.id) !== String(teamAObj.id))
    || { id: 'team-bahare', name: 'بهاره / Bahare', tag: 'Bahare' };

  const teamAId = String(teamAObj.id);
  const teamBId = String(teamBObj.id);
  const teamAName = clean(teamAObj.name, 60) || 'فرتنگ / Fartang';
  const teamBName = clean(teamBObj.name, 60) || 'بهاره / Bahare';

  // Resolve present rosters: prefer explicit lobby assignment, else default team rosters
  const assignedA = Array.isArray(lobbyState?.teamAssignment?.teamA)
    ? lobbyState.teamAssignment.teamA.map(String).filter((id) => playerById.has(id))
    : [];
  const assignedB = Array.isArray(lobbyState?.teamAssignment?.teamB)
    ? lobbyState.teamAssignment.teamB.map(String).filter((id) => playerById.has(id))
    : [];

  let rosterSource = 'lobby_assignment';
  let rosterA = [...new Set(assignedA)];
  let rosterB = [...new Set(assignedB)].filter((id) => !rosterA.includes(id));

  if (!rosterA.length && !rosterB.length) {
    rosterSource = 'default_teams';
    rosterA = players.filter((p) => String(p.teamId || '') === teamAId).map((p) => String(p.id));
    rosterB = players.filter((p) => String(p.teamId || '') === teamBId).map((p) => String(p.id));
  }

  const rosterASet = new Set(rosterA);
  const rosterBSet = new Set(rosterB);

  if (!matches.length || (!rosterA.length && !rosterB.length)) {
    const insLobbyReason = isEn
      ? (!matches.length
          ? 'At least one recorded 5v5 group match is required for lobby analysis.'
          : 'Player rosters for both teams are not defined.')
      : (!matches.length
          ? 'برای تحلیل لابی ۵v۵ حداقل یک مسابقهٔ گروهی ثبت‌شده لازم است.'
          : 'ترکیب بازیکنان حاضر در دو تیم مشخص نیست.');
    return {
      status: 'insufficient_data',
      locale,
      roster_source: rosterSource,
      matches_analyzed: matches.length,
      teams: {
        team_a: { id: teamAId, name: teamAName, roster_count: rosterA.length, roster: rosterA.map(resolvePlayerName) },
        team_b: { id: teamBId, name: teamBName, roster_count: rosterB.length, roster: rosterB.map(resolvePlayerName) },
      },
      reason: insLobbyReason,
      reason_fa: insLobbyReason,
      pick_ban_recommendations: null,
      roles_by_team: { team_a: [], team_b: [] },
      team_role_coverage: null,
      team_h2h: null,
      synergy: { team_a: { strongest_duos: [], weakest_duos: [] }, team_b: { strongest_duos: [], weakest_duos: [] } },
      head_to_head_duels: { total_pairs_observed: 0, note: '', note_fa: '', top_matchups: [] },
    };
  }

  // Canonical map pool (active maps + any map present in matches)
  const bo3NormSet = new Set(BO3_MAP_NAMES.map((n) => normalizeDemoMapName(n).toLowerCase()));
  const mapCatalog = new Map();
  mapsList.filter((m) => m && m.active !== false).forEach((m) => {
    const label = normalizeDemoMapName(m.name || m.id || 'Unknown');
    const key = label.toLowerCase();
    if (!mapCatalog.has(key)) {
      mapCatalog.set(key, {
        map_id: String(m.id || ''),
        map_name: label,
        in_bo3_pool: bo3NormSet.has(key),
      });
    }
  });
  matches.forEach((m) => {
    const label = normalizeDemoMapName(m?.mapName || m?.mapId || '');
    if (!label) return;
    const key = label.toLowerCase();
    if (!mapCatalog.has(key)) {
      mapCatalog.set(key, {
        map_id: String(m?.mapId || ''),
        map_name: label,
        in_bo3_pool: bo3NormSet.has(key),
      });
    }
  });

  // 1) Lobby-wide baseline averages + per-player career aggregation + map/synergy/H2H accumulators
  const lobbyTot = {
    games: 0,
    kills: 0,
    deaths: 0,
    assists: 0,
    adrSum: 0,
    adrCount: 0,
    hsSum: 0,
    hsCount: 0,
    ef: 0,
    ud: 0,
    mvp: 0,
    scoreSum: 0,
  };
  const playerAggMap = new Map();
  const getPlayerAgg = (pid) => {
    if (!playerAggMap.has(pid)) {
      playerAggMap.set(pid, {
        id: pid,
        name: resolvePlayerName(pid),
        games: 0,
        wins: 0,
        decided: 0,
        kills: 0,
        deaths: 0,
        assists: 0,
        adrSum: 0,
        adrCount: 0,
        hsSum: 0,
        hsCount: 0,
        ef: 0,
        ud: 0,
        mvp: 0,
        scoreSum: 0,
        byMap: new Map(),
      });
    }
    return playerAggMap.get(pid);
  };

  const mapStatsAcc = new Map();
  const getMapAcc = (mapKey) => {
    if (!mapStatsAcc.has(mapKey)) {
      const mkSide = () => ({
        unique_matches: 0,
        unique_decided_matches: 0,
        match_win_fraction_sum: 0,
        player_games: 0,
        player_decided: 0,
        player_wins: 0,
        kills: 0,
        deaths: 0,
        adrSum: 0,
        adrCount: 0,
        ratingSum: 0,
      });
      mapStatsAcc.set(mapKey, {
        team_a: mkSide(),
        team_b: mkSide(),
        h2h: { matches: 0, team_a_wins: 0, team_b_wins: 0, ties: 0 },
      });
    }
    return mapStatsAcc.get(mapKey);
  };

  const teamH2h = {
    matches_played: 0,
    team_a_wins: 0,
    team_b_wins: 0,
    ties: 0,
    scoreASum: 0,
    scoreBSum: 0,
    recent: [],
  };

  const synergyAcc = {
    team_a: new Map(),
    team_b: new Map(),
  };
  const h2hDuelAcc = new Map();

  const sortedMatches = matches
    .map((m, idx) => ({ m, idx, ts: m?.date ? new Date(m.date).getTime() : NaN }))
    .sort((a, b) => {
      const aV = Number.isFinite(a.ts);
      const bV = Number.isFinite(b.ts);
      if (aV && bV && a.ts !== b.ts) return a.ts - b.ts;
      return a.idx - b.idx;
    })
    .map((x) => x.m);

  const pairKey = (id1, id2) => (id1 < id2 ? `${id1}::${id2}` : `${id2}::${id1}`);

  sortedMatches.forEach((m) => {
    if (!m) return;
    const stats = (Array.isArray(m.stats) ? m.stats : []).filter((s) => s && s.playerId);
    const mapLabel = normalizeDemoMapName(m.mapName || m.mapId || 'Unknown');
    const mapKey = mapLabel.toLowerCase();
    const mapAcc = getMapAcc(mapKey);
    const winnerId = m.winnerId ? String(m.winnerId) : '';
    const t1Id = String(m.team1Id || '');
    const t2Id = String(m.team2Id || '');

    // Direct team H2H (Team A vs Team B)
    const isDirectH2h = (t1Id === teamAId && t2Id === teamBId) || (t1Id === teamBId && t2Id === teamAId);
    if (isDirectH2h) {
      const sA = t1Id === teamAId ? num(m.score1) : num(m.score2);
      const sB = t1Id === teamAId ? num(m.score2) : num(m.score1);
      teamH2h.matches_played += 1;
      teamH2h.scoreASum += sA;
      teamH2h.scoreBSum += sB;
      mapAcc.h2h.matches += 1;
      let resChar = 'T';
      if (winnerId === teamAId) {
        teamH2h.team_a_wins += 1;
        mapAcc.h2h.team_a_wins += 1;
        resChar = 'A';
      } else if (winnerId === teamBId) {
        teamH2h.team_b_wins += 1;
        mapAcc.h2h.team_b_wins += 1;
        resChar = 'B';
      } else {
        teamH2h.ties += 1;
        mapAcc.h2h.ties += 1;
      }
      teamH2h.recent.push({
        date: String(m.date || '').slice(0, 10),
        map: mapLabel,
        score_a: sA,
        score_b: sB,
        winner: resChar === 'A' ? 'team_a' : resChar === 'B' ? 'team_b' : 'tie',
      });
    }

    // Track per-match present roster contributions to avoid over-counting confidence
    const sideMatchBuf = {
      team_a: { count: 0, decided: 0, wins: 0 },
      team_b: { count: 0, decided: 0, wins: 0 },
    };

    const presentAInMatch = [];
    const presentBInMatch = [];

    stats.forEach((s) => {
      const pid = String(s.playerId);
      const tid = String(s.teamId || '');
      const k = num(s.kills);
      const d = num(s.deaths);
      const a = num(s.assists);
      const hasAdr = s.adr != null && Number.isFinite(Number(s.adr)) && Number(s.adr) > 0;
      const adrVal = hasAdr ? Number(s.adr) : 0;
      const hasHs = s.hs != null && Number.isFinite(Number(s.hs)) && Number(s.hs) >= 0;
      const hsVal = hasHs ? Math.min(100, Number(s.hs)) : 0;
      const ef = num(s.ef);
      const ud = num(s.ud);
      const mvp = mvpVal(s.mvp);
      const rating = scoreForMatchServer(s);
      const won = winnerId && tid ? winnerId === tid : null;

      lobbyTot.games += 1;
      lobbyTot.kills += k;
      lobbyTot.deaths += d;
      lobbyTot.assists += a;
      if (hasAdr) {
        lobbyTot.adrSum += adrVal;
        lobbyTot.adrCount += 1;
      }
      if (hasHs) {
        lobbyTot.hsSum += hsVal;
        lobbyTot.hsCount += 1;
      }
      lobbyTot.ef += ef;
      lobbyTot.ud += ud;
      lobbyTot.mvp += mvp;
      lobbyTot.scoreSum += rating;

      const pa = getPlayerAgg(pid);
      pa.games += 1;
      if (won !== null) {
        pa.decided += 1;
        if (won) pa.wins += 1;
      }
      pa.kills += k;
      pa.deaths += d;
      pa.assists += a;
      if (hasAdr) {
        pa.adrSum += adrVal;
        pa.adrCount += 1;
      }
      if (hasHs) {
        pa.hsSum += hsVal;
        pa.hsCount += 1;
      }
      pa.ef += ef;
      pa.ud += ud;
      pa.mvp += mvp;
      pa.scoreSum += rating;

      const pm = pa.byMap.get(mapLabel) || { map: mapLabel, games: 0, wins: 0, decided: 0, k: 0, d: 0, ratingSum: 0 };
      pm.games += 1;
      if (won !== null) {
        pm.decided += 1;
        if (won) pm.wins += 1;
      }
      pm.k += k;
      pm.d += d;
      pm.ratingSum += rating;
      pa.byMap.set(mapLabel, pm);

      const row = { pid, tid, k, d, a, adrVal, hasAdr, rating, won };

      if (rosterASet.has(pid)) {
        presentAInMatch.push(row);
        const sa = mapAcc.team_a;
        sa.player_games += 1;
        sa.kills += k;
        sa.deaths += d;
        sa.ratingSum += rating;
        if (hasAdr) {
          sa.adrSum += adrVal;
          sa.adrCount += 1;
        }
        sideMatchBuf.team_a.count += 1;
        if (won !== null) {
          sa.player_decided += 1;
          if (won) sa.player_wins += 1;
          sideMatchBuf.team_a.decided += 1;
          if (won) sideMatchBuf.team_a.wins += 1;
        }
      }
      if (rosterBSet.has(pid)) {
        presentBInMatch.push(row);
        const sb = mapAcc.team_b;
        sb.player_games += 1;
        sb.kills += k;
        sb.deaths += d;
        sb.ratingSum += rating;
        if (hasAdr) {
          sb.adrSum += adrVal;
          sb.adrCount += 1;
        }
        sideMatchBuf.team_b.count += 1;
        if (won !== null) {
          sb.player_decided += 1;
          if (won) sb.player_wins += 1;
          sideMatchBuf.team_b.decided += 1;
          if (won) sideMatchBuf.team_b.wins += 1;
        }
      }
    });

    ['team_a', 'team_b'].forEach((sk) => {
      if (sideMatchBuf[sk].count > 0) {
        mapAcc[sk].unique_matches += 1;
        if (sideMatchBuf[sk].decided > 0) {
          mapAcc[sk].unique_decided_matches += 1;
          mapAcc[sk].match_win_fraction_sum += sideMatchBuf[sk].wins / sideMatchBuf[sk].decided;
        }
      }
    });

    // Teammate synergy (same match AND same team)
    const addSynergyForSide = (sideKey, list) => {
      const store = synergyAcc[sideKey];
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const p1 = list[i];
          const p2 = list[j];
          if (!p1.tid || p1.tid !== p2.tid) continue;
          const k = pairKey(p1.pid, p2.pid);
          const idLow = p1.pid < p2.pid ? p1.pid : p2.pid;
          const idHigh = p1.pid < p2.pid ? p2.pid : p1.pid;
          const cur = store.get(k) || {
            p1: idLow,
            p2: idHigh,
            games: 0,
            decided: 0,
            wins: 0,
            kills: 0,
            deaths: 0,
            adrSum: 0,
            adrCount: 0,
            ratingSum: 0,
          };
          cur.games += 1;
          if (p1.won !== null) {
            cur.decided += 1;
            if (p1.won) cur.wins += 1;
          }
          cur.kills += p1.k + p2.k;
          cur.deaths += p1.d + p2.d;
          if (p1.hasAdr) { cur.adrSum += p1.adrVal; cur.adrCount += 1; }
          if (p2.hasAdr) { cur.adrSum += p2.adrVal; cur.adrCount += 1; }
          cur.ratingSum += (p1.rating + p2.rating) / 2;
          store.set(k, cur);
        }
      }
    };
    addSynergyForSide('team_a', presentAInMatch);
    addSynergyForSide('team_b', presentBInMatch);

    // Individual opponent matchups (Fartang player vs Bahare player on opposite teams)
    for (const pA of presentAInMatch) {
      for (const pB of presentBInMatch) {
        if (!pA.tid || !pB.tid || pA.tid === pB.tid) continue;
        const dk = `${pA.pid}::vs::${pB.pid}`;
        const cur = h2hDuelAcc.get(dk) || {
          pA: pA.pid,
          pB: pB.pid,
          matches: 0,
          winsA: 0,
          winsB: 0,
          ties: 0,
          kA: 0, dA: 0, adrASum: 0, adrACount: 0, ratingASum: 0,
          kB: 0, dB: 0, adrBSum: 0, adrBCount: 0, ratingBSum: 0,
          edgeA: 0, edgeB: 0,
        };
        cur.matches += 1;
        if (pA.won === true) cur.winsA += 1;
        else if (pB.won === true) cur.winsB += 1;
        else cur.ties += 1;
        cur.kA += pA.k; cur.dA += pA.d; cur.ratingASum += pA.rating;
        if (pA.hasAdr) { cur.adrASum += pA.adrVal; cur.adrACount += 1; }
        cur.kB += pB.k; cur.dB += pB.d; cur.ratingBSum += pB.rating;
        if (pB.hasAdr) { cur.adrBSum += pB.adrVal; cur.adrBCount += 1; }
        if (pA.rating > pB.rating + 0.15) cur.edgeA += 1;
        else if (pB.rating > pA.rating + 0.15) cur.edgeB += 1;
        h2hDuelAcc.set(dk, cur);
      }
    }
  });

  const lobbyAvg = {
    games: lobbyTot.games,
    killsPerGame: lobbyTot.games ? roundTrendValue(lobbyTot.kills / lobbyTot.games, 1) : 0,
    deathsPerGame: lobbyTot.games ? roundTrendValue(lobbyTot.deaths / lobbyTot.games, 1) : 0,
    kd: lobbyTot.deaths > 0 ? roundTrendValue(lobbyTot.kills / lobbyTot.deaths, 2) : null,
    adrAvg: lobbyTot.adrCount > 0 ? roundTrendValue(lobbyTot.adrSum / lobbyTot.adrCount, 1) : 0,
    hsPct: lobbyTot.hsCount > 0 ? roundTrendValue(lobbyTot.hsSum / lobbyTot.hsCount, 1) : 0,
    assistsPerGame: lobbyTot.games ? roundTrendValue(lobbyTot.assists / lobbyTot.games, 1) : 0,
    efPerGame: lobbyTot.games ? roundTrendValue(lobbyTot.ef / lobbyTot.games, 1) : 0,
    udPerGame: lobbyTot.games ? roundTrendValue(lobbyTot.ud / lobbyTot.games, 1) : 0,
    mvpPerGame: lobbyTot.games ? roundTrendValue(lobbyTot.mvp / lobbyTot.games, 2) : 0,
    avgScore: lobbyTot.games ? roundTrendValue(lobbyTot.scoreSum / lobbyTot.games, 1) : 0,
  };

  // 2) Format map pick/ban breakdown (confidence strictly tied to unique_matches)
  const formatMapSide = (s) => {
    const rawWinRate = s.unique_decided_matches > 0
      ? roundTrendValue((s.match_win_fraction_sum / s.unique_decided_matches) * 100, 1)
      : null;
    const smoothedWr = s.unique_decided_matches > 0
      ? smoothedWinRatePct(s.match_win_fraction_sum, s.unique_decided_matches, 2)
      : null;
    return {
      unique_matches: s.unique_matches,
      player_games: s.player_games,
      win_rate_pct: rawWinRate,
      smoothed_win_rate_pct: smoothedWr,
      kd: s.deaths > 0 ? roundTrendValue(s.kills / s.deaths, 2) : null,
      adr_avg: s.adrCount > 0 ? roundTrendValue(s.adrSum / s.adrCount, 1) : null,
      avg_rating: s.player_games > 0 ? roundTrendValue(s.ratingSum / s.player_games, 1) : null,
      confidence: classifySampleConfidence(s.unique_matches, { high: 6, medium: 3, min: 1 }),
    };
  };

  const perMapBreakdown = Array.from(mapCatalog.entries()).map(([mapKey, meta]) => {
    const acc = mapStatsAcc.get(mapKey);
    const teamA = acc ? formatMapSide(acc.team_a) : {
      unique_matches: 0, player_games: 0, win_rate_pct: null, smoothed_win_rate_pct: null,
      kd: null, adr_avg: null, avg_rating: null, confidence: 'none',
    };
    const teamB = acc ? formatMapSide(acc.team_b) : {
      unique_matches: 0, player_games: 0, win_rate_pct: null, smoothed_win_rate_pct: null,
      kd: null, adr_avg: null, avg_rating: null, confidence: 'none',
    };
    const h2hOnMap = acc ? { ...acc.h2h } : { matches: 0, team_a_wins: 0, team_b_wins: 0, ties: 0 };
    const totalSamples = teamA.unique_matches + teamB.unique_matches;
    const minSideSamples = Math.min(teamA.unique_matches, teamB.unique_matches);
    const comparisonConfidence = totalSamples === 0
      ? 'none'
      : minSideSamples === 0
        ? 'low'
        : classifySampleConfidence(minSideSamples, { high: 5, medium: 3, min: 1 });

    let edgeAPct = null;
    let favoredTeam = null;
    if (teamA.smoothed_win_rate_pct !== null || teamB.smoothed_win_rate_pct !== null) {
      const sA = teamA.smoothed_win_rate_pct !== null ? teamA.smoothed_win_rate_pct : 50;
      const sB = teamB.smoothed_win_rate_pct !== null ? teamB.smoothed_win_rate_pct : 50;
      edgeAPct = roundTrendValue(sA - sB, 1);
      favoredTeam = Math.abs(edgeAPct) < 4 ? 'even' : (edgeAPct > 0 ? 'team_a' : 'team_b');
    }

    return {
      map_id: meta.map_id,
      map_name: meta.map_name,
      in_bo3_pool: meta.in_bo3_pool,
      team_a: teamA,
      team_b: teamB,
      h2h_on_map: h2hOnMap,
      edge_a_minus_b_pct: edgeAPct,
      favored_team: favoredTeam,
      comparison_confidence: comparisonConfidence,
    };
  }).sort((a, b) => (b.team_a.unique_matches + b.team_b.unique_matches) - (a.team_a.unique_matches + a.team_b.unique_matches));

  const buildSidePickBan = (sideKey, oppKey, sideName) => {
    const played = perMapBreakdown.filter((m) => m[sideKey].unique_matches > 0);
    const unplayed = perMapBreakdown.filter((m) => m[sideKey].unique_matches === 0).map((m) => m.map_name);

    const scoreForPick = (m) => {
      const sWr = m[sideKey].smoothed_win_rate_pct ?? 50;
      const edge = m.edge_a_minus_b_pct !== null
        ? (sideKey === 'team_a' ? m.edge_a_minus_b_pct : -m.edge_a_minus_b_pct)
        : 0;
      const ratingBonus = m[sideKey].avg_rating !== null && lobbyAvg.avgScore > 0
        ? (m[sideKey].avg_rating - lobbyAvg.avgScore) * 3
        : 0;
      return sWr + edge * 0.45 + ratingBonus;
    };

    const formatConfidenceLabel = (conf) => {
      if (isEn) return conf === 'high' ? 'high' : conf === 'medium' ? 'medium' : 'low';
      return conf === 'high' ? 'بالا' : conf === 'medium' ? 'متوسط' : 'پایین';
    };

    const pickRanked = [...played].sort((a, b) => scoreForPick(b) - scoreForPick(a) || b[sideKey].unique_matches - a[sideKey].unique_matches);
    const picks = pickRanked.slice(0, 3).map((m) => {
      const own = m[sideKey];
      const opp = m[oppKey];
      const pickReason = isEn
        ? `In ${own.unique_matches} ${sideName} match(es) on ${m.map_name} (${own.win_rate_pct ?? '—'}% win rate, confidence: ${formatConfidenceLabel(own.confidence)})${opp.unique_matches === 0 ? ' — opponent has no recorded history on this map.' : ''}`
        : `در ${own.unique_matches} بازی ${sideName} روی ${m.map_name} (نرخ برد ${own.win_rate_pct ?? '—'}%، اطمینان: ${formatConfidenceLabel(own.confidence)})${opp.unique_matches === 0 ? ' — حریف روی این مپ سابقه‌ای ندارد.' : ''}`;
      return {
        map_name: m.map_name,
        in_bo3_pool: m.in_bo3_pool,
        games: own.unique_matches,
        opponent_games: opp.unique_matches,
        win_rate_pct: own.win_rate_pct,
        smoothed_win_rate_pct: own.smoothed_win_rate_pct,
        avg_rating: own.avg_rating,
        confidence: own.confidence,
        reason: pickReason,
        reason_fa: pickReason,
      };
    });

    const pickNames = new Set(played.length >= 4 ? picks.slice(0, 2).map((p) => p.map_name) : []);
    const banPool = played.filter((m) => !pickNames.has(m.map_name));
    const banRanked = [...banPool].sort((a, b) => scoreForPick(a) - scoreForPick(b) || b[sideKey].unique_matches - a[sideKey].unique_matches);
    const bans = banRanked.slice(0, 3).map((m) => {
      const own = m[sideKey];
      const opp = m[oppKey];
      const banReason = isEn
        ? `Weakest recorded stats for ${sideName} across ${own.unique_matches} match(es) (${own.win_rate_pct ?? '—'}% win rate, confidence: ${formatConfidenceLabel(own.confidence)})${opp.win_rate_pct !== null && opp.unique_matches >= 2 ? ` — opponent holds a ${opp.win_rate_pct}% win rate across ${opp.unique_matches} matches.` : ''}`
        : `ضعیف‌ترین آمار ثبت‌شده برای ${sideName} در ${own.unique_matches} بازی (نرخ برد ${own.win_rate_pct ?? '—'}%، اطمینان: ${formatConfidenceLabel(own.confidence)})${opp.win_rate_pct !== null && opp.unique_matches >= 2 ? ` — حریف ${opp.win_rate_pct}% برد در ${opp.unique_matches} بازی دارد.` : ''}`;
      return {
        map_name: m.map_name,
        in_bo3_pool: m.in_bo3_pool,
        games: own.unique_matches,
        opponent_games: opp.unique_matches,
        win_rate_pct: own.win_rate_pct,
        smoothed_win_rate_pct: own.smoothed_win_rate_pct,
        avg_rating: own.avg_rating,
        confidence: own.confidence,
        reason: banReason,
        reason_fa: banReason,
      };
    });

    return { suggested_picks: picks, suggested_bans: bans, unplayed_maps: unplayed };
  };

  // 3) Suggested roles for present players
  const buildPlayerRoleRow = (pid) => {
    const agg = playerAggMap.get(pid);
    if (!agg || agg.games === 0) {
      const noGamesReason = isEn
        ? 'No group matches recorded for this player.'
        : 'هیچ بازی گروهی برای این بازیکن ثبت نشده است.';
      return {
        player_id: pid,
        name: resolvePlayerName(pid),
        games: 0,
        role: 'insufficient_data',
        role_label: roleLabels.insufficient_data,
        role_fa: roleLabels.insufficient_data,
        secondary_role: null,
        secondary_role_label: null,
        secondary_role_fa: null,
        confidence: 'none',
        reason: noGamesReason,
        reason_fa: noGamesReason,
        basis_metrics: null,
        best_map: null,
        worst_map: null,
      };
    }

    const stats = {
      games: agg.games,
      kd: agg.deaths > 0 ? roundTrendValue(agg.kills / agg.deaths, 2) : null,
      adrAvg: agg.adrCount > 0 ? roundTrendValue(agg.adrSum / agg.adrCount, 1) : null,
      hsPct: agg.hsCount > 0 ? roundTrendValue(agg.hsSum / agg.hsCount, 1) : null,
      killsPerGame: roundTrendValue(agg.kills / agg.games, 1),
      deathsPerGame: roundTrendValue(agg.deaths / agg.games, 1),
      assistsPerGame: roundTrendValue(agg.assists / agg.games, 1),
      efPerGame: roundTrendValue(agg.ef / agg.games, 1),
      udPerGame: roundTrendValue(agg.ud / agg.games, 1),
      mvpPerGame: roundTrendValue(agg.mvp / agg.games, 2),
      avgRating: roundTrendValue(agg.scoreSum / agg.games, 1),
      winRatePct: agg.decided > 0 ? roundTrendValue((agg.wins / agg.decided) * 100, 1) : null,
    };

    const roleInfo = classifyPlayerRoleFromStats(stats, lobbyAvg, locale);
    const mapArr = Array.from(agg.byMap.values())
      .map((x) => ({
        map: x.map,
        games: x.games,
        win_rate_pct: x.decided > 0 ? roundTrendValue((x.wins / x.decided) * 100, 1) : null,
        avg_rating: x.games > 0 ? roundTrendValue(x.ratingSum / x.games, 1) : null,
      }))
      .sort((a, b) => (b.avg_rating ?? 0) - (a.avg_rating ?? 0) || b.games - a.games);

    const bestMap = mapArr.length ? mapArr[0] : null;
    const worstMap = mapArr.length >= 2 ? mapArr[mapArr.length - 1] : null;

    return {
      player_id: pid,
      name: agg.name,
      games: agg.games,
      ...roleInfo,
      basis_metrics: stats,
      best_map: bestMap,
      worst_map: worstMap,
    };
  };

  const rolesA = rosterA.map(buildPlayerRoleRow);
  const rolesB = rosterB.map(buildPlayerRoleRow);

  const summarizeRoleCoverage = (roleRows) => {
    const counts = {};
    const validRows = roleRows.filter((r) => r.role && r.role !== 'insufficient_data');
    validRows.forEach((r) => {
      counts[r.role] = (counts[r.role] || 0) + 1;
    });
    const coreRoles = ['entry', 'support', 'anchor', 'lurker'];
    const missing = coreRoles.filter((rk) => !counts[rk]);
    const missingLabels = missing.map((rk) => roleLabels[rk] || rk);
    return {
      classified_players: validRows.length,
      role_counts: counts,
      missing_core_roles: missing,
      missing_core_roles_labels: missingLabels,
      missing_core_roles_fa: missingLabels,
    };
  };

  // 4) Format synergy duos (baseline delta only when decided >= 2)
  const formatSynergy = (sideKey) => {
    const entries = Array.from(synergyAcc[sideKey].values()).map((d) => {
      const p1Agg = playerAggMap.get(d.p1);
      const p2Agg = playerAggMap.get(d.p2);
      const wr = d.decided > 0 ? roundTrendValue((d.wins / d.decided) * 100, 1) : null;
      let synergyDeltaWinPct = null;
      if (d.decided >= 2 && wr !== null && p1Agg?.decided > 0 && p2Agg?.decided > 0) {
        const baselineWr = (((p1Agg.wins / p1Agg.decided) + (p2Agg.wins / p2Agg.decided)) / 2) * 100;
        synergyDeltaWinPct = roundTrendValue(wr - baselineWr, 1);
      }
      return {
        player_1: resolvePlayerName(d.p1),
        player_2: resolvePlayerName(d.p2),
        games_together: d.games,
        wins_together: d.wins,
        win_rate_pct: wr,
        combined_kd: d.deaths > 0 ? roundTrendValue(d.kills / d.deaths, 2) : null,
        combined_adr_avg: d.adrCount > 0 ? roundTrendValue(d.adrSum / d.adrCount, 1) : null,
        combined_rating_avg: d.games > 0 ? roundTrendValue(d.ratingSum / d.games, 1) : null,
        synergy_delta_win_pct: synergyDeltaWinPct,
        confidence: classifySampleConfidence(d.games, { high: 5, medium: 3, min: 1 }),
      };
    });

    const strongPool = [...entries].sort((a, b) => {
      const aOk = a.games_together >= 2 ? 1 : 0;
      const bOk = b.games_together >= 2 ? 1 : 0;
      if (aOk !== bOk) return bOk - aOk;
      if ((b.synergy_delta_win_pct ?? -999) !== (a.synergy_delta_win_pct ?? -999)) {
        return (b.synergy_delta_win_pct ?? -999) - (a.synergy_delta_win_pct ?? -999);
      }
      return (b.win_rate_pct ?? -1) - (a.win_rate_pct ?? -1) || b.games_together - a.games_together;
    });
    const strongest = strongPool.slice(0, 4);
    const strongKeys = new Set(strongest.slice(0, 2).map((x) => `${x.player_1}::${x.player_2}`));

    const weakPool = entries
      .filter((e) => e.games_together >= 2 && !strongKeys.has(`${e.player_1}::${e.player_2}`))
      .sort((a, b) => {
        if ((a.synergy_delta_win_pct ?? 999) !== (b.synergy_delta_win_pct ?? 999)) {
          return (a.synergy_delta_win_pct ?? 999) - (b.synergy_delta_win_pct ?? 999);
        }
        return (a.win_rate_pct ?? 101) - (b.win_rate_pct ?? 101) || b.games_together - a.games_together;
      });

    return {
      total_pairs_observed: entries.length,
      strongest_duos: strongest,
      weakest_duos: weakPool.slice(0, 3),
    };
  };

  // 5) Format individual opponent matchups (Fartang vs Bahare)
  const allMatchups = Array.from(h2hDuelAcc.values()).map((d) => {
    const rA = roundTrendValue(d.ratingASum / d.matches, 1);
    const rB = roundTrendValue(d.ratingBSum / d.matches, 1);
    const diff = roundTrendValue(rA - rB, 1);
    const edgeHolder = d.matches < 2
      ? null
      : (Math.abs(diff) < 0.3 ? 'even' : (diff > 0 ? 'team_a' : 'team_b'));
    return {
      player_a: resolvePlayerName(d.pA),
      player_b: resolvePlayerName(d.pB),
      matches_against: d.matches,
      player_a_team_wins: d.winsA,
      player_b_team_wins: d.winsB,
      ties: d.ties,
      player_a_avg_rating: rA,
      player_b_avg_rating: rB,
      rating_diff_a_minus_b: diff,
      player_a_kd_vs: d.dA > 0 ? roundTrendValue(d.kA / d.dA, 2) : null,
      player_b_kd_vs: d.dB > 0 ? roundTrendValue(d.kB / d.dB, 2) : null,
      player_a_adr_vs: d.adrACount > 0 ? roundTrendValue(d.adrASum / d.adrACount, 1) : null,
      player_b_adr_vs: d.adrBCount > 0 ? roundTrendValue(d.adrBSum / d.adrBCount, 1) : null,
      player_a_rating_edge_count: d.edgeA,
      player_b_rating_edge_count: d.edgeB,
      edge_holder: edgeHolder,
      confidence: classifySampleConfidence(d.matches, { high: 5, medium: 3, min: 1 }),
    };
  }).sort((a, b) => b.matches_against - a.matches_against || Math.abs(b.rating_diff_a_minus_b) - Math.abs(a.rating_diff_a_minus_b));

  const teamH2hDecided = teamH2h.team_a_wins + teamH2h.team_b_wins;

  const h2hNote = isEn
    ? 'These stats reflect individual match performance when two players faced each other on opposing teams (not direct 1v1 duels, which require demo files).'
    : 'این آمار عملکرد فردی دو بازیکن هنگام بازی در تیم‌های مقابل هم است (نه دوئل مستقیم ۱v۱ که نیازمند فایل دمو است).';
  return {
    status: matches.length >= 3 ? 'available' : 'limited',
    locale,
    roster_source: rosterSource,
    matches_analyzed: matches.length,
    lobby_baseline_averages: lobbyAvg,
    teams: {
      team_a: { id: teamAId, name: teamAName, roster_count: rosterA.length, roster: rosterA.map(resolvePlayerName) },
      team_b: { id: teamBId, name: teamBName, roster_count: rosterB.length, roster: rosterB.map(resolvePlayerName) },
    },
    pick_ban_recommendations: {
      team_a: buildSidePickBan('team_a', 'team_b', teamAName),
      team_b: buildSidePickBan('team_b', 'team_a', teamBName),
      per_map_breakdown: perMapBreakdown,
    },
    roles_by_team: {
      team_a: rolesA,
      team_b: rolesB,
    },
    team_role_coverage: {
      team_a: summarizeRoleCoverage(rolesA),
      team_b: summarizeRoleCoverage(rolesB),
    },
    team_h2h: {
      matches_played: teamH2h.matches_played,
      team_a_wins: teamH2h.team_a_wins,
      team_b_wins: teamH2h.team_b_wins,
      ties: teamH2h.ties,
      team_a_win_rate_pct: teamH2hDecided > 0 ? roundTrendValue((teamH2h.team_a_wins / teamH2hDecided) * 100, 1) : null,
      avg_score_a: teamH2h.matches_played > 0 ? roundTrendValue(teamH2h.scoreASum / teamH2h.matches_played, 1) : null,
      avg_score_b: teamH2h.matches_played > 0 ? roundTrendValue(teamH2h.scoreBSum / teamH2h.matches_played, 1) : null,
      confidence: classifySampleConfidence(teamH2h.matches_played, { high: 6, medium: 3, min: 1 }),
      recent_5: teamH2h.recent.slice(-5),
    },
    synergy: {
      team_a: formatSynergy('team_a'),
      team_b: formatSynergy('team_b'),
    },
    head_to_head_duels: {
      total_pairs_observed: allMatchups.length,
      note: h2hNote,
      note_fa: h2hNote,
      top_matchups: allMatchups.slice(0, 8),
    },
  };
}

function buildDualComparisonMetricRow({ key, labelFa, labelEn, locale = 'fa', groupVal, personalVal, higherIsBetter = true, flatThreshold = 0, decimals = 1, unit = '' }) {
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

function compareGroupVsPersonalProfiles(groupInput = null, personalInput = null, locale = 'fa') {
  const normLocale = normalizeServerLocale(locale) || 'fa';
  const isEn = normLocale === 'en';
  const gs = groupInput?.statsSummary || null;
  const ps = personalInput?.statsSummary || null;
  const gGames = num(gs?.games);
  const pGames = num(ps?.games);

  const noteText = isEn
    ? 'This comparison displays both records side by side without ever merging or summing matches, win rates, or medals between the 5v5 lobby and personal Steam matches.'
    : 'این مقایسه دو کارنامه را مجزا و کنار هم نمایش می‌دهد و هیچ آمار، نرخ برد یا مدالی را بین لابی ۵v۵ و فضای استیم شخصی جمع نمی‌زند.';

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
            ? 'برای مقایسه، حداقل یک بازی در لابی گروهی ۵v۵ لازم است.'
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
      const srcFa = coreComparison.kd.stronger_source === 'personal' ? 'استیم شخصی' : 'لابی ۵v۵';
      highlightsList.push(`نسبت K/D در ${srcFa} بالاتر است (${coreComparison.kd.group_5v5} در لابی ۵v۵ vs ${coreComparison.kd.personal_steam} در استیم شخصی).`);
    }
  }
  if (coreComparison.adr_avg.status === 'available' && coreComparison.adr_avg.stronger_source && coreComparison.adr_avg.stronger_source !== 'even') {
    if (isEn) {
      const srcLabel = coreComparison.adr_avg.stronger_source === 'personal' ? 'Personal Steam' : '5v5 Lobby';
      highlightsList.push(`Average ADR is higher in ${srcLabel} (${coreComparison.adr_avg.group_5v5} vs ${coreComparison.adr_avg.personal_steam}).`);
    } else {
      const srcFa = coreComparison.adr_avg.stronger_source === 'personal' ? 'استیم شخصی' : 'لابی ۵v۵';
      highlightsList.push(`میانگین ADR در ${srcFa} بیشتر است (${coreComparison.adr_avg.group_5v5} در برابر ${coreComparison.adr_avg.personal_steam}).`);
    }
  }
  if (coreComparison.win_rate_pct.status === 'available' && coreComparison.win_rate_pct.stronger_source && coreComparison.win_rate_pct.stronger_source !== 'even') {
    if (isEn) {
      const srcLabel = coreComparison.win_rate_pct.stronger_source === 'personal' ? 'Personal Steam' : '5v5 Lobby';
      highlightsList.push(`Win rate is higher in ${srcLabel} (${coreComparison.win_rate_pct.group_5v5}% in ${gGames} group matches vs ${coreComparison.win_rate_pct.personal_steam}% in ${pGames} personal matches).`);
    } else {
      const srcFa = coreComparison.win_rate_pct.stronger_source === 'personal' ? 'استیم شخصی' : 'لابی ۵v۵';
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
        const srcFa = topShared.stronger_source === 'personal' ? 'استیم شخصی' : 'لابی ۵v۵';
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

function buildPersonalDemoArchivesList(personalMatches = []) {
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

function computePersonalTacticalProfile(player, personalMatches = [], mapFilterName = '', locale = 'fa') {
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

// Personal demo tactical summary & radar hotspots extracted to /server/services/demo-insights.js

// Google Sheets API operations, lobby state machine, and in-memory fallback store extracted to /server/services/sheets-store.js

// --- Express routes ---

const app = express();
applySecurityHeaders(app);
app.use('/api', createGlobalApiRateLimiter({ bucket: 'api_global', maxCount: 180, windowMs: 60_000 }));
app.use(express.json({ limit: '18mb' }));
registerPageRoutes(app, { rootDir: __dirname, express });

let _cachedSampleMatchRaw = null;
function loadSampleMatchPayload(locale = 'fa') {
  const samplePath = path.join(__dirname, 'public', 'sample', 'mirage-sample.json');
  if (!_cachedSampleMatchRaw) {
    _cachedSampleMatchRaw = JSON.parse(fs.readFileSync(samplePath, 'utf8'));
  }
  const loc = locale === 'en' ? 'en' : 'fa';
  const coachPack = _cachedSampleMatchRaw.aiCoachPreview?.[loc] || _cachedSampleMatchRaw.aiCoachPreview?.fa || null;
  return {
    ..._cachedSampleMatchRaw,
    locale: loc,
    geminiCallsUsed: 0,
    coach: coachPack,
  };
}

app.get('/api/sample-match', (req, res, next) => {
  try {
    checkPublicRouteRateLimit(req, { bucket: 'sample_match', maxCount: 60, windowMs: 60_000 });
    const queryLang = req.query?.locale || req.query?.lang;
    const loc = resolveRequestLocale(req, queryLang);
    const payload = loadSampleMatchPayload(loc);
    res.set('Cache-Control', 'public, max-age=300');
    res.set('X-CS2-Sample-Mode', 'static-zero-ai');
    res.json(payload);
  } catch (err) {
    if (err?.status === 429 || err?.statusCode === 429) return next(err);
    res.status(500).json({ error: 'Sample match data is unavailable.', code: 'sample_unavailable' });
  }
});

app.get('/api/firebase-config', (req, res, next) => {
  try {
    checkPublicRouteRateLimit(req, { bucket: 'firebase_cfg', maxCount: 60, windowMs: 60_000 });
  } catch (err) {
    return next(err);
  }
  res.set('Cache-Control', 'no-store');
  const cfg = loadPublicFirebaseConfig();
  const personalDriveOAuthClientId = String(
    process.env.GOOGLE_PERSONAL_DRIVE_OAUTH_CLIENT_ID || cfg?.oAuthClientId || ''
  )
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
  res.json({
    ...cfg,
    personalDriveOAuthClientId,
    driveAuthRequired: false,
    personalDriveEnabled: Boolean(personalDriveOAuthClientId),
  });
});

const ALLOWED_CALIB_RANK_SYSTEMS = new Set(['premier', 'faceit', 'unranked']);
const ALLOWED_CALIB_RANK_TIERS = new Set(['tier_1', 'tier_2', 'tier_3', 'tier_4', 'tier_5', 'tier_6', 'tier_7', 'unranked']);
const ALLOWED_CALIB_ROLES = new Set(['entry', 'awper', 'support', 'lurker', 'igl', 'flex']);
const ALLOWED_CALIB_MAPS = new Set(['mirage', 'inferno', 'dust2', 'nuke', 'ancient', 'anubis', 'overpass', 'train', 'vertigo']);
const CALIB_RANK_TIER_LABELS = Object.freeze({
  tier_1: { fa: 'Premier <5k / FACEIT 1–2', en: 'Premier <5k / FACEIT 1–2' },
  tier_2: { fa: 'Premier 5k–10k / FACEIT 3–4', en: 'Premier 5k–10k / FACEIT 3–4' },
  tier_3: { fa: 'Premier 10k–15k / FACEIT 5–6', en: 'Premier 10k–15k / FACEIT 5–6' },
  tier_4: { fa: 'Premier 15k–20k / FACEIT 7–8', en: 'Premier 15k–20k / FACEIT 7–8' },
  tier_5: { fa: 'Premier 20k–25k / FACEIT 9', en: 'Premier 20k–25k / FACEIT 9' },
  tier_6: { fa: 'Premier 25k–30k / FACEIT 10', en: 'Premier 25k–30k / FACEIT 10' },
  tier_7: { fa: 'Premier 30k+ / FACEIT 2500+', en: 'Premier 30k+ / FACEIT 2500+' },
  unranked: { fa: 'بدون رنک (معیار پایهٔ میانه)', en: 'Unranked (mid-tier baseline)' },
});

function sanitizePlayerCalibrationContext(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const rawSys = clean(raw.rankSystem, 16).toLowerCase();
  const rankSystem = ALLOWED_CALIB_RANK_SYSTEMS.has(rawSys) ? rawSys : 'unranked';
  const rawLabel = clean(raw.rankLabel, 32).replace(/[^a-zA-Z0-9_-]/g, '');
  const rawTier = clean(raw.rankTierId, 16).toLowerCase();
  const rankTierId = ALLOWED_CALIB_RANK_TIERS.has(rawTier) ? rawTier : 'unranked';
  const rawRole = clean(raw.mainRole, 16).toLowerCase();
  const mainRole = ALLOWED_CALIB_ROLES.has(rawRole) ? rawRole : 'flex';
  const preferredMaps = Array.isArray(raw.preferredMaps)
    ? [...new Set(raw.preferredMaps.map((m) => clean(m, 24).toLowerCase()).filter((m) => ALLOWED_CALIB_MAPS.has(m)))].slice(0, 9)
    : [];
  const steamLinked = Boolean(raw.steamLinked);
  const onboardingCompleted = Boolean(raw.onboardingCompleted);
  if (!onboardingCompleted && rankSystem === 'unranked' && mainRole === 'flex' && preferredMaps.length === 0 && !steamLinked) {
    return null;
  }
  return {
    rankSystem,
    rankLabel: rawLabel,
    rankTierId,
    mainRole,
    preferredMaps,
    steamLinked,
    onboardingCompleted,
  };
}

function buildCalibrationPromptLine(calibration, locale = 'fa') {
  if (!calibration) return '';
  const tierMeta = CALIB_RANK_TIER_LABELS[calibration.rankTierId] || CALIB_RANK_TIER_LABELS.unranked;
  const mapsText = calibration.preferredMaps.length ? calibration.preferredMaps.join(', ') : (locale === 'fa' ? 'تنظیم‌نشده' : 'not specified');
  const rankText = calibration.rankSystem === 'unranked'
    ? tierMeta[locale === 'fa' ? 'fa' : 'en']
    : `${calibration.rankSystem.toUpperCase()}${calibration.rankLabel ? ` (${calibration.rankLabel})` : ''} [${tierMeta[locale === 'fa' ? 'fa' : 'en']}]`;
  if (locale === 'fa') {
    return `کالیبراسیون پروفایل بازیکن (از آنبوردینگ): رنک=${rankText} | نقش اصلی=${calibration.mainRole} | مپ‌های محبوب=${mapsText}. بازخورد، انتظارات آماری نقش (مثلاً AWPer در برابر Support/Entry)، پیشنهاد مپ‌پول و تمرین‌ها را متناسب با همین سطح رنک، نقش و مپ‌ها شخصی‌سازی کنید (بدون ساختن عدد یا ادعای مقایسهٔ آماری تأییدنشده).`;
  }
  return `Player Onboarding Calibration: rank=${rankText} | mainRole=${calibration.mainRole} | preferredMaps=${mapsText}. Tailor tactical framing, role expectations (e.g., AWPer vs Support/Entry), map-pool recommendations, and drills to this exact rank tier, role, and map pool (without inventing unrecorded numeric benchmarks).`;
}

// =========================================================================
// Rank Benchmark Comparison Engine (Deterministic, Zero-Hallucination)
// Contract: constants imported from ./server/config/rank-benchmarks.js
// =========================================================================

function roundRankValue(value, decimals = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const factor = Math.pow(10, Math.max(0, Math.min(4, Number(decimals) || 0)));
  const rounded = Math.round(n * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function resolveRankBenchmarkTierInfo(calibration = null, locale = 'fa') {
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

function computeRoleAdjustedBenchmarkTargets(tierId, roleApplied = 'flex') {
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

function computeRankBenchmarkComparison(options = {}) {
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
  };
}

const ALLOWED_RADAR_FOCUS_LAYERS = new Set(['kills', 'deaths', 'bomb_plants', 'utility']);
function sanitizeRadarFocusInput(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const areaCallout = clean(raw.areaCallout, 48);
  if (!areaCallout) return null;
  const mode = raw.mode === 'multi' ? 'multi' : 'single';
  const mapKey = clean(raw.mapKey, 32).toLowerCase().replace(/[^a-z0-9_]/g, '');
  const mapName = clean(raw.mapName, 40) || mapKey || 'Unknown';
  const deckLevel = ['upper', 'lower', 'all'].includes(raw.deckLevel) ? raw.deckLevel : 'all';
  const focusScope = raw.focusScope === 'match' ? 'match' : 'player';
  const eventFocus = ['kills', 'deaths', 'bomb_plants', 'utility', 'all'].includes(raw.eventFocus)
    ? raw.eventFocus
    : 'all';
  const activeLayers = Array.isArray(raw.activeLayers)
    ? [...new Set(raw.activeLayers.map((x) => clean(x, 20).toLowerCase()).filter((x) => ALLOWED_RADAR_FOCUS_LAYERS.has(x)))].slice(0, 4)
    : [];
  const matchCount = Math.max(0, Math.min(5000, Math.round(Number(raw.matchCount) || 0)));
  const zs = raw.zoneStats && typeof raw.zoneStats === 'object' ? raw.zoneStats : {};
  const kills = Math.max(0, Math.min(50000, Math.round(Number(zs.kills) || 0)));
  const deaths = Math.max(0, Math.min(50000, Math.round(Number(zs.deaths) || 0)));
  const bomb_plants = Math.max(0, Math.min(50000, Math.round(Number(zs.bomb_plants) || 0)));
  const utility = Math.max(0, Math.min(50000, Math.round(Number(zs.utility) || 0)));
  const total = Math.max(0, Math.min(200000, Math.round(Number(zs.total) || (kills + deaths + bomb_plants + utility))));
  const kdNum = Number(zs.kd);
  const kd = (zs.kd !== null && zs.kd !== undefined && Number.isFinite(kdNum) && kdNum >= 0)
    ? Math.round(kdNum * 100) / 100
    : null;
  return {
    mode,
    mapKey,
    mapName,
    areaCallout,
    deckLevel,
    focusScope,
    eventFocus,
    activeLayers,
    matchCount,
    zoneStats: { kills, deaths, bomb_plants, utility, total, kd },
  };
}

function buildRadarFocusPromptInstruction(radarFocus, { locale = 'fa', hasDemoFiles = false, scopeMode = 'all' } = {}) {
  if (!radarFocus) return '';
  const zs = radarFocus.zoneStats || { kills: 0, deaths: 0, bomb_plants: 0, utility: 0, total: 0, kd: null };
  const layersText = radarFocus.activeLayers.length ? radarFocus.activeLayers.join(', ') : 'none';
  if (locale === 'fa') {
    const modeDesc = radarFocus.mode === 'multi' ? `رادار چندمسابقه‌ای (${radarFocus.matchCount} بازی)` : 'رادار تک‌مسابقه';
    const deckLine = radarFocus.deckLevel !== 'all' ? ` | طبقه=${radarFocus.deckLevel}` : '';
    const statsLine = `K=${zs.kills}، D=${zs.deaths}، Plant=${zs.bomb_plants}، Util=${zs.utility}${zs.kd !== null ? `، K/D=${zs.kd}` : ''}`;
    const toolHint = scopeMode === 'match' && hasDemoFiles
      ? `اگر برای تحلیل دقیق‌تر این موقعیت به راندها یا رویدادهای جزئی نیاز بود، از read_match_overview با areaCallout="${radarFocus.areaCallout}" استفاده کنید.`
      : '';
    const zeroHint = zs.total === 0
      ? `توجه: در فیلترهای فعلی رادار برای زون «${radarFocus.areaCallout}» ۰ رویداد ثبت شده است؛ هیچ آمار یا مرگ جعلی در این زون نسازید و ضمن یادآوری این مورد، راهنمایی تاکتیکی دقیق همین پوزیشن در مپ ${radarFocus.mapName} را بدهید.`
      : '';
    return [
      `\n[تمرکز رادار ۲بعدی: مپ=${radarFocus.mapName} | زون=${radarFocus.areaCallout} | ${modeDesc}${deckLine} | دامنه=${radarFocus.focusScope} | تمرکز رویداد=${radarFocus.eventFocus} | لایه‌ها=${layersText} | آمار زون: ${statsLine}]`,
      toolHint,
      zeroHint,
    ].filter(Boolean).join('\n');
  }
  const modeDescEn = radarFocus.mode === 'multi' ? `multi-match radar (${radarFocus.matchCount} matches)` : 'single-match radar';
  const deckLineEn = radarFocus.deckLevel !== 'all' ? ` | deck=${radarFocus.deckLevel}` : '';
  const statsLineEn = `K=${zs.kills}, D=${zs.deaths}, Plants=${zs.bomb_plants}, Util=${zs.utility}${zs.kd !== null ? `, K/D=${zs.kd}` : ''}`;
  const toolHintEn = scopeMode === 'match' && hasDemoFiles
    ? `If deeper round or event context is needed for this position, call \`read_match_overview\` with \`areaCallout="${radarFocus.areaCallout}"\`.`
    : '';
  const zeroHintEn = zs.total === 0
    ? `Note: 0 events are currently recorded in "${radarFocus.areaCallout}" under the active radar filters; state that honestly without inventing counts, and provide practical tactical positioning/utility advice for "${radarFocus.areaCallout}" on ${radarFocus.mapName}.`
    : '';
  return [
    `\n[Active 2D Radar Focus: map=${radarFocus.mapName} | zone=${radarFocus.areaCallout} | ${modeDescEn}${deckLineEn} | scope=${radarFocus.focusScope} | eventFocus=${radarFocus.eventFocus} | layers=${layersText} | zoneStats: ${statsLineEn}]`,
    toolHintEn,
    zeroHintEn,
  ].filter(Boolean).join('\n');
}

app.get('/api/steam/resolve', async (req, res, next) => {
  try {
    checkPublicRouteRateLimit(req, { bucket: 'steam_resolve', maxCount: 20, windowMs: 60_000 });
    const locale = resolveRequestLocale(req);
    await requirePlayerAuth(req);
    checkSteamResolveRateLimit(req, locale);
    const result = await resolveSteamIdFromInput(req.query?.input, { locale });
    return res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

app.get('/api/data', async (req, res, next) => {
  try {
    checkPublicRouteRateLimit(req, { bucket: 'public_data', maxCount: 60, windowMs: 60_000 });
    const token = await getServiceAccessToken();
    if (token) {
      const data = await getAppDataFromSheets(token);
      setAppDataSnapshot(data);
      res.json(data);
    } else {
      res.json(getMemoryAppData());
    }
  } catch (err) {
    next(err);
  }
});

app.get('/api/matches/:matchId/recap', async (req, res, next) => {
  try {
    checkPublicRouteRateLimit(req, { bucket: 'match_recap', maxCount: 45, windowMs: 60_000 });
    const locale = resolveRequestLocale(req);
    const matchId = clean(req.params.matchId, 120);
    if (!matchId) throw createError(tServer(locale, 'invalidMatchId'), 400);

    const token = await getServiceAccessToken();
    const data = token ? await getAppDataFromSheets(token) : getMemoryAppData();
    if (token) setAppDataSnapshot(data);

    const match = (data.matches || []).find((m) => String(m.id) === String(matchId));
    if (!match) throw createError(tServer(locale, 'matchNotFound'), 404);

    let hasDemo = false;
    let demoReliable = false;
    let turningPoints = [];
    let teamTactics = [];

    if (token) {
      try {
        const archives = await listDriveDemoArchives(token, data.demoArchives || []);
        const arch = archives.find((a) => String(a.matchId || '') === String(match.id) && a.matchFileId);
        if (arch) {
          const [primaryDoc, reportDoc] = await Promise.all([
            downloadDriveJsonFile(token, arch.matchFileId).catch(() => null),
            arch.reportFileId ? downloadDriveJsonFile(token, arch.reportFileId).catch(() => null) : Promise.resolve(null),
          ]);
          if (primaryDoc) {
            hasDemo = true;
            const insights = computeDossierCoachingInsights(primaryDoc, data.players || [], data.matches || [], '', null, reportDoc, locale);
            demoReliable = insights?.round_derived_metrics_reliable === true || insights?.quality_status === 'valid';
            if (Array.isArray(insights?.turning_points) && insights.turning_points.length) {
              turningPoints = [...insights.turning_points]
                .sort((a, b) => (num(b.swing_score) - num(a.swing_score)) || (num(a.round_number) - num(b.round_number)))
                .slice(0, 3)
                .map((tp) => {
                  const rawTpReason = String(tp.reason || '').trim();
                  const resolvedReason = (!rawTpReason || rawTpReason === 'راند چرخشی' || rawTpReason === 'Turning point round')
                    ? tServer(locale, 'turningPointFallback')
                    : rawTpReason;
                  return {
                    roundNumber: num(tp.round_number),
                    winnerTeamId: tp.winner_team_id || null,
                    winnerTeamName: clean(tp.winner_team_name || '', 60),
                    winnerSide: tp.winner_side || null,
                    reason: clean(resolvedReason, 180),
                    swingScore: numOrNull(tp.swing_score),
                    callout: tp.bomb_plant_callout ? clean(tp.bomb_plant_callout, 80) : null,
                  };
                });
            }
            if (Array.isArray(insights?.teams_tactical_report)) {
              teamTactics = insights.teams_tactical_report.slice(0, 2).map((t) => ({
                teamId: t.teamId || null,
                teamName: clean(t.teamName || '', 60),
                ctRoundsWon: numOrNull(t.sideSplitsV2?.CT?.rounds_won ?? t.ctSide?.roundsWon),
                tRoundsWon: numOrNull(t.sideSplitsV2?.T?.rounds_won ?? t.tSide?.roundsWon),
                opportunities5v4: numOrNull(t.tacticalSummary?.man_advantage?.opportunities_5v4),
                wins5v4: numOrNull(t.tacticalSummary?.man_advantage?.wins_5v4),
                antiEcoLosses: numOrNull(t.economySummary?.anti_eco_losses),
              }));
            }
          }
        }
      } catch {
        // Fallback gracefully to scoreboard-only recap if demo lookup fails
      }
    }

    res.json({
      ok: true,
      locale,
      matchId: String(match.id),
      hasDemo,
      demoReliable,
      turningPoints,
      teamTactics,
    });
  } catch (err) {
    next(err);
  }
});

// Personal match recap builder extracted to /server/services/demo-insights.js

app.post('/api/personal/match-recap', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const locale = resolveRequestLocale(req, body.locale);
    const match = body.match && typeof body.match === 'object' ? body.match : null;
    if (!match || (!match.id && !match.mapName && !match.stats)) {
      throw createError(tServer(locale, 'invalidMatchId'), 400);
    }

    let primaryDoc = (body.primaryDoc && typeof body.primaryDoc === 'object' && !Array.isArray(body.primaryDoc))
      ? body.primaryDoc
      : null;
    let secondaryDoc = (body.secondaryDoc && typeof body.secondaryDoc === 'object' && !Array.isArray(body.secondaryDoc))
      ? body.secondaryDoc
      : null;
    let reportDoc = (body.reportDoc && typeof body.reportDoc === 'object' && !Array.isArray(body.reportDoc))
      ? body.reportDoc
      : null;

    if (primaryDoc && JSON.stringify(primaryDoc).length > 4_000_000) primaryDoc = null;
    if (secondaryDoc && JSON.stringify(secondaryDoc).length > 4_000_000) secondaryDoc = null;
    if (reportDoc && JSON.stringify(reportDoc).length > 2_000_000) reportDoc = null;

    const personalDriveToken = clean(body.personalDriveToken || '', 4096);
    const da = match.demoArchive && typeof match.demoArchive === 'object' ? match.demoArchive : {};
    const overviewFileId = clean(body.overviewFileId || da.overviewFileId || '', 128);
    const reportFileId = clean(body.reportFileId || da.reportFileId || '', 128);
    const deepFileId = clean(body.deepFileId || da.deepFileId || '', 128);

    if (!primaryDoc && personalDriveToken && isValidDriveFileId(overviewFileId)) {
      const reqCache = new Map();
      const [dlPrimary, dlReport, dlDeep] = await Promise.all([
        downloadPersonalDriveJsonFile(personalDriveToken, overviewFileId, reqCache).catch(() => null),
        (!reportDoc && isValidDriveFileId(reportFileId))
          ? downloadPersonalDriveJsonFile(personalDriveToken, reportFileId, reqCache).catch(() => null)
          : Promise.resolve(null),
        (!secondaryDoc && isValidDriveFileId(deepFileId))
          ? downloadPersonalDriveJsonFile(personalDriveToken, deepFileId, reqCache).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (dlPrimary) primaryDoc = dlPrimary;
      if (dlReport) reportDoc = dlReport;
      if (dlDeep) secondaryDoc = dlDeep;
    }

    const recap = buildPersonalMatchRecap({
      match,
      primaryDoc,
      secondaryDoc,
      reportDoc,
      player: auth.player || null,
      locale,
    });

    res.json({
      ok: true,
      geminiCallsUsed: 0,
      locale,
      recap,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/draft/map-advice', async (req, res, next) => {
  try {
    const locale = resolveRequestLocale(req);
    const body = req.body || {};
    const mode = body.mode === 'bo3' ? 'bo3' : 'bo5';
    const rawAssign = body.teamAssignment && typeof body.teamAssignment === 'object' ? body.teamAssignment : null;
    const teamAssignment = rawAssign && Array.isArray(rawAssign.teamA) && Array.isArray(rawAssign.teamB) && (rawAssign.teamA.length || rawAssign.teamB.length)
      ? {
          teamA: rawAssign.teamA.map((id) => clean(id, 80)).filter(Boolean).slice(0, 12),
          teamB: rawAssign.teamB.map((id) => clean(id, 80)).filter(Boolean).slice(0, 12),
        }
      : null;

    const token = await getServiceAccessToken();
    const data = token ? await getAppDataFromSheets(token) : getMemoryAppData();
    if (token) setAppDataSnapshot(data);

    const analysis = computeLobbyTacticalAnalysis(data, {
      lobbyState: teamAssignment ? { teamAssignment } : (data.lobbyState || {}),
      locale,
    });

    const filterForMode = (list) => (Array.isArray(list) ? list : [])
      .filter((item) => mode !== 'bo3' || item.in_bo3_pool !== false)
      .slice(0, 3);

    const pickSide = (side) => ({
      suggested_picks: filterForMode(side?.suggested_picks),
      suggested_bans: filterForMode(side?.suggested_bans),
      unplayed_maps: (Array.isArray(side?.unplayed_maps) ? side.unplayed_maps : []).slice(0, 5),
    });

    res.json({
      ok: true,
      locale,
      mode,
      status: analysis?.status || 'insufficient_data',
      rosterSource: analysis?.roster_source || 'default',
      matchesAnalyzed: num(analysis?.matches_analyzed),
      teams: analysis?.teams || null,
      recommendations: {
        team_a: pickSide(analysis?.pick_ban_recommendations?.team_a),
        team_b: pickSide(analysis?.pick_ban_recommendations?.team_b),
      },
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/verify', (req, res) => {
  requireAdmin(req.body?.pin, resolveRequestLocale(req));
  res.json(true);
});

app.post('/api/save', async (req, res, next) => {
  try {
    const locale = resolveRequestLocale(req);
    const payload = req.body || {};
    requireAdmin(payload.pin, locale);
    const type = payload.type;
    const item = payload.item || {};
    if (!['players', 'playerAccount', 'teams', 'maps', 'matches', 'categories'].includes(type)) {
      throw createError('نوع اطلاعات نامعتبر است.', 400);
    }

    const token = await getServiceAccessToken();
    if (token) {
      await ensureSheetsBootstrapped(token);
      if (type === 'players') {
        await savePlayerToSheet(token, item);
      } else if (type === 'playerAccount') {
        await savePlayerAccountToSheet(token, item);
      } else if (type === 'categories') {
        await saveCategoryToSheet(token, item);
      } else if (type === 'teams') {
        const imageUrl = await uploadImageToDrive(token, item.image);
        await sheetsFetch(
          token,
          `/values/${encodeURIComponent('Teams!A:E')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
          {
            method: 'POST',
            body: JSON.stringify({
              values: [[uid(), clean(item.name, 60), clean(item.tag, 8), imageUrl, new Date().toISOString()]],
            }),
          }
        );
      } else if (type === 'maps') {
        const imageUrl = await uploadImageToDrive(token, item.image);
        await sheetsFetch(
          token,
          `/values/${encodeURIComponent('Maps!A:E')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
          {
            method: 'POST',
            body: JSON.stringify({
              values: [[uid(), clean(item.name, 60), imageUrl, true, new Date().toISOString()]],
            }),
          }
        );
      } else if (type === 'matches') {
        const isMatchEdit = Boolean(item.id);
        const hasDemoJob = Boolean(item.demoJobId);
        const savedInfo = await saveMatchToSheet(token, item, null);
        await evaluateActiveGoalsForGroupMatch({
          matchId: savedInfo?.id || item.id,
          isEdit: isMatchEdit,
          hasDemoJob,
          matchInput: item,
          preparedDemo: savedInfo?.preparedDemo || null,
          locale,
        }).catch(() => {});
      }
      invalidateAiCache();
      res.json(await getAppDataFromSheets(token));
    } else {
      if (type === 'players') savePlayerInMemory(item);
      else if (type === 'playerAccount') savePlayerAccountInMemory(item);
      else if (type === 'categories') saveCategoryInMemory(item);
      else if (type === 'teams') {
        memoryStore.teams.push({
          id: uid(),
          name: clean(item.name, 60),
          tag: clean(item.tag, 8),
          image: validateImageDataUrl(item.image),
          createdAt: new Date().toISOString(),
        });
      } else if (type === 'maps') {
        memoryStore.maps.push({
          id: uid(),
          name: clean(item.name, 60),
          image: validateImageDataUrl(item.image),
          active: true,
          createdAt: new Date().toISOString(),
        });
      } else if (type === 'matches') {
        const isMatchEdit = Boolean(item.id);
        const hasDemoJob = Boolean(item.demoJobId);
        const savedMatchId = saveMatchInMemory(item);
        let preparedDemo = null;
        if (item.demoJobId) {
          preparedDemo = await finalizeDemoJobForMatch({
            token: null,
            driveToken: null,
            matchId: savedMatchId,
            matchInput: item,
            score1: num(item.score1),
            score2: num(item.score2),
            t1: clean(item.team1Id, 80),
            t2: clean(item.team2Id, 80),
            matchDate: new Date(item.date || Date.now()).toISOString(),
          });
        }
        await evaluateActiveGoalsForGroupMatch({
          matchId: savedMatchId,
          isEdit: isMatchEdit,
          hasDemoJob,
          matchInput: item,
          preparedDemo,
          locale,
        }).catch(() => {});
      }
      invalidateAiCache();
      res.json(getMemoryAppData());
    }
  } catch (err) {
    next(err);
  }
});

app.post('/api/delete', async (req, res, next) => {
  try {
    const payload = req.body || {};
    requireAdmin(payload.pin, resolveRequestLocale(req));
    const key = payload.type;
    if (!['players', 'teams', 'maps', 'matches', 'categories'].includes(key)) {
      throw createError('درخواست نامعتبر است.', 400);
    }

    const token = await getServiceAccessToken();
    if (token) {
      await deleteFromSheet(token, key, payload.id);
      invalidateAiCache();
      res.json(await getAppDataFromSheets(token));
    } else {
      const deletedMatch = key === 'matches' ? memoryStore.matches.find((m) => String(m.id) === String(payload.id)) : null;
      memoryStore[key] = memoryStore[key].filter((entry) => String(entry.id) !== String(payload.id));
      if (key === 'categories') {
        memoryStore.matches.forEach((m) => {
          if (String(m.categoryId || '') === String(payload.id)) m.categoryId = '';
        });
        syncMedalsInMemory([{ scope: 'weekly', refId: payload.id }]);
      }
      if (key === 'matches') {
        memoryStore.rounds = memoryStore.rounds.filter(
          (r) => String(r.matchId) !== String(payload.id)
        );
        const scopes = [{ scope: 'match', refId: payload.id }];
        if (deletedMatch?.categoryId) scopes.push({ scope: 'weekly', refId: deletedMatch.categoryId });
        syncMedalsInMemory(scopes);
        memoryStore.demoArchives = memoryStore.demoArchives.filter(
          (da) => String(da.siteMatchId) !== String(payload.id)
        );
      }
      if (key === 'players') {
        memoryStore.medals = memoryStore.medals.filter((m) => String(m.playerId) !== String(payload.id));
        memoryStore.playerAccounts = memoryStore.playerAccounts.filter(
          (a) => String(a.playerId) !== String(payload.id)
        );
        memoryStore.personalSummaries = memoryStore.personalSummaries.filter(
          (ps) => String(ps.playerId) !== String(payload.id)
        );
        memoryStore.playerGoals = memoryStore.playerGoals.filter(
          (pg) => String(pg.playerId) !== String(payload.id)
        );
      }
      invalidateAiCache();
      res.json(getMemoryAppData());
    }
  } catch (err) {
    next(err);
  }
});

app.post('/api/lobby', async (req, res, next) => {
  try {
    const locale = resolveRequestLocale(req);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    await requireAdminOrPlayer(req, body.pin, { allowPublicUser: false });
    const rawState = body.state;
    if (!rawState || typeof rawState !== 'object' || Array.isArray(rawState)) {
      throw createError(tServer(locale, 'invalidRequest'), 400);
    }
    const token = await getServiceAccessToken();
    if (token) {
      res.json(await saveLobbyToSheet(token, rawState));
    } else {
      const activeMaps = memoryStore.maps.filter((x) => x.active !== false);
      memoryStore.lobby = lobbyAction(memoryStore.lobby, rawState, activeMaps);
      res.json(getMemoryAppData());
    }
  } catch (err) {
    next(err);
  }
});

app.post('/api/parse-scoreboard', async (req, res, next) => {
  try {
    const payload = req.body || {};
    const auth = await requireAdminOrPlayer(req, payload.pin, { allowPublicUser: true });
    checkToolsRateLimit(req, auth.ownerKey, 'ocr', 18, 60_000);

    const rawImages = Array.isArray(payload.images)
      ? payload.images.filter((x) => typeof x === 'string' && x.trim())
      : payload.image
        ? [String(payload.image)]
        : [];

    if (!rawImages.length) {
      throw createError('حداقل یک تصویر اسکوربورد انتخاب کنید.', 400);
    }
    if (rawImages.length > 2) {
      throw createError('حداکثر ۲ تصویر (صفحه اول و صفحه Cycle stats) قابل ارسال است.', 400);
    }

    let totalApproxBytes = 0;
    const validatedImages = rawImages.map((item, idx) => {
      const dataUrl = String(item || '').trim();
      const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
      if (!match) {
        throw createError(`فرمت تصویر شماره ${idx + 1} معتبر نیست. لطفاً PNG، JPG یا WebP آپلود کنید.`, 400);
      }
      const mimeType = match[1];
      const base64Data = match[2];
      const approxBytes = Math.floor((base64Data.length * 3) / 4);
      if (approxBytes > 8 * 1024 * 1024) {
        throw createError(`حجم تصویر شماره ${idx + 1} بیش از ۸ مگابایت است.`, 400);
      }
      totalApproxBytes += approxBytes;
      return { mimeType, base64Data };
    });

    if (totalApproxBytes > 16 * 1024 * 1024) {
      throw createError('مجموع حجم تصاویر بیش از حد مجاز است (حداکثر ۱۶ مگابایت).', 400);
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw createError(tServer(auth.locale || resolveRequestLocale(req), 'geminiKeyMissing'), 503);
    }

    const knownPlayers = Array.isArray(payload.knownPlayers)
      ? payload.knownPlayers.map((p) => clean(p, 60)).filter(Boolean).slice(0, 60)
      : [];

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const playerRowSchema = {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING },
        kills: { type: Type.INTEGER },
        deaths: { type: Type.INTEGER },
        assists: { type: Type.INTEGER },
        hs: { type: Type.INTEGER },
        damage: { type: Type.INTEGER },
        adr: { type: Type.NUMBER },
        ef: { type: Type.INTEGER },
        ud: { type: Type.INTEGER },
        mvp: { type: Type.INTEGER },
      },
      required: ['name', 'kills', 'deaths', 'assists', 'hs', 'damage', 'adr', 'ef', 'ud', 'mvp'],
    };

    const promptText = [
      `You are reading ${validatedImages.length === 2 ? 'two screenshots' : 'a screenshot'} of the SAME Counter-Strike 2 (CS2) end-of-match scoreboard.`,
      'CS2 splits match stats across two views using the "Cycle stats" button:',
      '- Standard view shows columns: Kills, Deaths, Assists, HS%, DMG.',
      '- Cycle stats view shows columns: MVPs, UD (Utility Damage), EF (Enemies Flashed), KDR, ADR, DMG.',
      'The user may upload both screenshots in ANY order (Standard first + Cycle stats second, or Cycle stats first + Standard second), or only one screenshot.',
      'Your task is to read all visible columns accurately and merge every player across the images into ONE unified JSON object.',
      'Strict rules:',
      '1. Top team section in the scoreboard is team1 (team1Score and team1Players). Bottom team section is team2 (team2Score and team2Players).',
      '2. Cross-match each player across the two screenshots using their team section (top vs bottom), row order, player name, and the shared DMG column (which appears in both views). Output each player ONCE in team1Players or team2Players with all merged fields.',
      '3. Read exact numbers for: name (exact in-game text including clan tag if shown; if a player name is completely unreadable/obscured, output "" for name instead of guessing, while STILL extracting all numeric stats for that row), kills (Kills), deaths (Deaths), assists (Assists), hs (HS% integer 0-100 without % sign), damage (DMG total damage integer), adr (ADR number), ef (EF integer), ud (UD integer), mvp (integer).',
      '4. CRITICAL for MVPs column in Cycle stats view: each star icon has a small white superscript digit at its top-right corner (e.g. star with 3 = 3, star with 4 = 4, star with 2 = 2, star with 1 = 1). If the MVPs cell is completely empty (no star), output 0. Never ignore the superscript digit!',
      '5. Normalize mapName if visible to one of: Dust II, Mirage, Train, Nuke, Overpass, Inferno, Ancient, Cache, Anubis. Otherwise empty string "".',
      '6. Set detectedStandardPage=true if Kills/Deaths/Assists/HS% columns are visible in at least one image; set detectedCycleStatsPage=true if MVPs/UD/EF/ADR columns are visible in at least one image.',
      '7. If a column is missing (for instance only one of the two pages was uploaded), output 0 for those unseen fields and add one concise Persian sentence in warnings noting which scoreboard page/columns were not visible. If both views are present and readable, keep warnings empty [].',
      knownPlayers.length
        ? `8. Known community player names for reference to disambiguate blurry characters (only use to resolve noisy OCR letters, preserve actual scoreboard names): ${knownPlayers.join(', ')}.`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const contents = [
      ...validatedImages.map((img) => ({ inlineData: { mimeType: img.mimeType, data: img.base64Data } })),
      { text: promptText },
    ];

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            mapName: { type: Type.STRING },
            team1Score: { type: Type.INTEGER },
            team2Score: { type: Type.INTEGER },
            team1Label: { type: Type.STRING },
            team2Label: { type: Type.STRING },
            detectedStandardPage: { type: Type.BOOLEAN },
            detectedCycleStatsPage: { type: Type.BOOLEAN },
            team1Players: { type: Type.ARRAY, items: playerRowSchema },
            team2Players: { type: Type.ARRAY, items: playerRowSchema },
            warnings: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: [
            'mapName',
            'team1Score',
            'team2Score',
            'detectedStandardPage',
            'detectedCycleStatsPage',
            'team1Players',
            'team2Players',
            'warnings',
          ],
        },
      },
    });

    const rawText = typeof response.text === 'string' ? response.text : '';
    const parsed = safeJson(rawText, null);
    if (!parsed || typeof parsed !== 'object') {
      throw createError('تشخیص ساختار اسکوربورد از این تصاویر ناموفق بود.', 422);
    }

    const mapRaw = clean(parsed.mapName, 40).toLowerCase().replace(/^de_/, '').trim();
    const mapAliases = {
      dust2: 'Dust II',
      'dust 2': 'Dust II',
      'dust ii': 'Dust II',
      mirage: 'Mirage',
      train: 'Train',
      nuke: 'Nuke',
      overpass: 'Overpass',
      inferno: 'Inferno',
      ancient: 'Ancient',
      cache: 'Cache',
      anubis: 'Anubis',
    };
    const resolvedMapName =
      mapAliases[mapRaw] ||
      DEFAULT_MAPS.find((m) => m.name.toLowerCase() === mapRaw)?.name ||
      clean(parsed.mapName, 40);

    const team1Score = Math.round(num(parsed.team1Score));
    const team2Score = Math.round(num(parsed.team2Score));
    const totalRounds = team1Score + team2Score;

    const sanitizePlayer = (p) => {
      const damage = Math.round(num(p?.damage));
      let adr = Math.round(num(p?.adr) * 10) / 10;
      if (adr === 0 && damage > 0 && totalRounds > 0) {
        adr = Math.round((damage / totalRounds) * 10) / 10;
      }
      return {
        name: clean(p?.name, 60),
        kills: Math.max(0, Math.round(num(p?.kills))),
        deaths: Math.max(0, Math.round(num(p?.deaths))),
        assists: Math.max(0, Math.round(num(p?.assists))),
        hs: Math.max(0, Math.min(100, Math.round(num(p?.hs)))),
        damage: Math.max(0, damage),
        adr: Math.max(0, adr),
        ef: Math.max(0, Math.round(num(p?.ef))),
        ud: Math.max(0, Math.round(num(p?.ud))),
        mvp: Math.max(0, Math.round(num(p?.mvp))),
      };
    };

    res.json({
      mapName: resolvedMapName,
      team1Score,
      team2Score,
      team1Label: clean(parsed.team1Label, 40),
      team2Label: clean(parsed.team2Label, 40),
      detectedPages: {
        standard: Boolean(parsed.detectedStandardPage),
        cycleStats: Boolean(parsed.detectedCycleStatsPage),
      },
      team1Players: (Array.isArray(parsed.team1Players) ? parsed.team1Players : []).map(sanitizePlayer).filter((p) => p.name || p.kills || p.deaths || p.assists || p.damage || p.adr || p.ef || p.ud || p.mvp || p.hs),
      team2Players: (Array.isArray(parsed.team2Players) ? parsed.team2Players : []).map(sanitizePlayer).filter((p) => p.name || p.kills || p.deaths || p.assists || p.damage || p.adr || p.ef || p.ud || p.mvp || p.hs),
      warnings: Array.isArray(parsed.warnings) ? parsed.warnings.map((w) => clean(w, 220)).filter(Boolean) : [],
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/demo/upload-init', async (req, res, next) => {
  try {
    await cleanupExpiredDemoJobs();
    const payload = req.body || {};
    const auth = await requireAdminOrPlayer(req, payload.pin, { allowPublicUser: true });
    checkToolsRateLimit(req, auth.ownerKey, 'demo_init', 12, 10 * 60_000);

    let activeOwnerJobs = 0;
    for (const j of demoJobs.values()) {
      if (
        !j.aborted &&
        (j.status === 'uploading' || j.status === 'queued' || j.status === 'processing') &&
        demoJobMatchesOwner(j, auth.ownerKey)
      ) {
        activeOwnerJobs += 1;
      }
    }
    if (activeOwnerJobs >= DEMO_MAX_ACTIVE_PER_OWNER) {
      throw createError('تعداد پردازش‌های فعال شما به حد مجاز رسیده است؛ ابتدا پردازش قبلی را تکمیل یا لغو کنید.', 429);
    }

    const { isCompressed, safeDemFileName, uploadFileName } = sanitizeDemoUploadName(payload.fileName);
    const fileSize = Number(payload.fileSize || 0);
    const totalChunks = Number(payload.totalChunks || 0);

    if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > DEMO_MAX_BYTES) {
      throw createError(`حجم فایل دمو باید بین ۱ بایت تا ${DEMO_MAX_UPLOAD_MB} مگابایت باشد.`, 413);
    }
    const expectedChunks = Math.ceil(fileSize / DEMO_CHUNK_BYTES);
    if (!Number.isInteger(totalChunks) || totalChunks !== expectedChunks || totalChunks > 200) {
      throw createError('تعداد تکه‌های آپلود دمو معتبر نیست.', 400);
    }

    const jobId = uid();
    const dir = path.join(DEMO_TEMP_ROOT, jobId);
    const uploadPath = path.join(dir, uploadFileName);
    const demPath = path.join(dir, safeDemFileName);
    const outDir = path.join(dir, 'out');
    await fs.promises.mkdir(outDir, { recursive: true });
    await fs.promises.writeFile(uploadPath, Buffer.alloc(0));

    const now = Date.now();
    const job = {
      id: jobId,
      ownerKey: auth.ownerKey,
      dir,
      uploadPath,
      demPath,
      outDir,
      isCompressed,
      sourceFileName: safeDemFileName,
      fileSize,
      totalChunks,
      receivedChunks: 0,
      receivedBytes: 0,
      status: 'uploading',
      aborted: false,
      childProcess: null,
      chunkLock: Promise.resolve(),
      preview: null,
      error: '',
      progress: {
        stage: 'uploading',
        stagePct: 0,
        overallPct: 0,
        detail: 'آماده دریافت تکه‌های فایل دمو...',
        stages: { uploading: 0 },
      },
      createdAt: now,
      updatedAt: now,
      locale: resolveRequestLocale(req),
      quotaMeta: null,
    };
    demoJobs.set(jobId, job);
    await persistDemoJobMeta(job);

    res.json({
      jobId,
      chunkBytes: DEMO_CHUNK_BYTES,
      totalChunks,
      isCompressed,
      progress: job.progress,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/demo/from-url', async (req, res, next) => {
  try {
    await cleanupExpiredDemoJobs();
    const payload = req.body || {};
    const auth = await requireAdminOrPlayer(req, payload.pin, { allowPublicUser: true });
    await validateDemoDownloadUrl(payload.url, { skipDnsLookup: true });
    checkToolsRateLimit(req, auth.ownerKey, 'demo_url', 12, 10 * 60_000);

    let activeOwnerJobs = 0;
    for (const j of demoJobs.values()) {
      if (
        !j.aborted &&
        (j.status === 'uploading' || j.status === 'queued' || j.status === 'processing') &&
        demoJobMatchesOwner(j, auth.ownerKey)
      ) {
        activeOwnerJobs += 1;
      }
    }
    if (activeOwnerJobs >= DEMO_MAX_ACTIVE_PER_OWNER) {
      throw createError('تعداد پردازش‌های فعال شما به حد مجاز رسیده است؛ ابتدا پردازش قبلی را تکمیل یا لغو کنید.', 429);
    }

    const validated = await validateDemoDownloadUrl(payload.url);

    const localeUrl411 = resolveRequestLocale(req);
    const qKeyUrl411 = resolveUserQuotaKey(auth);
    const urlQuotaRes = checkAndConsumeUserQuota({
      uid: qKeyUrl411,
      kind: 'demoParses',
      isAdminBypass: Boolean(auth?.isAdmin && auth?.role === 'admin'),
      locale: localeUrl411,
    });

    const jobId = uid();
    const dir = path.join(DEMO_TEMP_ROOT, jobId);
    const uploadPath = path.join(dir, validated.uploadFileName);
    const demPath = path.join(dir, validated.safeDemFileName);
    const outDir = path.join(dir, 'out');
    try {
      await fs.promises.mkdir(outDir, { recursive: true });
    } catch (mkErr) {
      if (!urlQuotaRes.adminBypass) {
        refundUserQuota({ uid: qKeyUrl411, kind: 'demoParses', dateUtc: urlQuotaRes.dateUtc });
      }
      throw mkErr;
    }

    const now = Date.now();
    const job = {
      id: jobId,
      ownerKey: auth.ownerKey,
      dir,
      uploadPath,
      demPath,
      outDir,
      isCompressed: validated.isCompressed,
      sourceFileName: validated.uploadFileName,
      fileSize: 0,
      totalChunks: 1,
      receivedChunks: 0,
      receivedBytes: 0,
      status: 'processing',
      aborted: false,
      downloadAbortController: null,
      childProcess: null,
      chunkLock: Promise.resolve(),
      preview: null,
      error: '',
      progress: {
        stage: 'uploading',
        stagePct: 0,
        overallPct: 0,
        detail: 'در حال آماده‌سازی دانلود مستقیم دمو از سرور استیم...',
        stages: { uploading: 0 },
      },
      createdAt: now,
      updatedAt: now,
    };
    demoJobs.set(jobId, job);
    await persistDemoJobMeta(job);

    void downloadAndProcessDemoFromUrl(job, validated.url);

    res.json({
      ok: true,
      jobId: job.id,
      status: job.status,
      isCompressed: job.isCompressed,
      sourceFileName: job.sourceFileName,
      progress: job.progress,
      quota: urlQuotaRes.snapshot,
    });
  } catch (err) {
    next(err);
  }
});

app.post(
  '/api/demo/upload-chunk',
  express.raw({ type: 'application/octet-stream', limit: '6mb' }),
  async (req, res, next) => {
    try {
      const auth = await requireAdminOrPlayer(req, req.headers['x-admin-pin'], { allowPublicUser: true });
      const jobId = validateDemoJobId(req.headers['x-demo-job-id']);
      const chunkIndex = Number(req.headers['x-chunk-index']);
      const job = await getOrRestoreDemoJob(jobId);
      if (!job) {
        throw createError('نشست آپلود دمو یافت نشد یا منقضی شده است.', 404);
      }
      assertDemoJobAccess(job, auth);
      if (!Buffer.isBuffer(req.body) || req.body.length === 0 || req.body.length > DEMO_CHUNK_BYTES + 4096) {
        throw createError('محتوای تکه دمو نامعتبر است.', 400);
      }

      const writeChunk = async () => {
        if (job.aborted) {
          throw createError('آپلود فایل دمو لغو شده است.', 499);
        }
        if (job.status !== 'uploading') {
          throw createError('این فایل دمو در حال آپلود نیست.', 400);
        }
        if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= job.totalChunks) {
          throw createError('شماره تکه آپلود دمو نامعتبر است.', 400);
        }
        // Idempotent retry handling for mobile/Chrome network drops
        if (chunkIndex < job.receivedChunks) {
          job.updatedAt = Date.now();
          return;
        }
        if (chunkIndex !== job.receivedChunks) {
          throw createError('ترتیب تکه‌های آپلود دمو نامعتبر است.', 400);
        }
        if (job.receivedBytes + req.body.length > DEMO_MAX_BYTES) {
          throw createError('مجموع حجم فایل از حد مجاز بیشتر است.', 413);
        }
        if (chunkIndex === 0) {
          const hdrCheck = inspectDemoMagicHeader(req.body, job.isCompressed, resolveRequestLocale(req));
          if (!hdrCheck.ok) {
            job.aborted = true;
            demoJobs.delete(job.id);
            if (job.dir) {
              await fs.promises.rm(job.dir, { recursive: true, force: true }).catch(() => {});
            }
            const hdrErr = createError(hdrCheck.error, 422);
            hdrErr.code = hdrCheck.code;
            throw hdrErr;
          }
        }

        await fs.promises.appendFile(job.uploadPath, req.body);
        job.receivedChunks += 1;
        job.receivedBytes += req.body.length;
        const uploadPct = Math.round((job.receivedChunks / job.totalChunks) * 100);
        updateJobProgress(job, {
          stage: 'uploading',
          stagePct: uploadPct,
          detail: `آپلود بخش ${job.receivedChunks} از ${job.totalChunks}`,
        });
        if (job.receivedChunks === job.totalChunks || job.receivedChunks % 4 === 0) {
          await persistDemoJobMeta(job);
        }
      };

      const run = (job.chunkLock || Promise.resolve()).then(writeChunk);
      job.chunkLock = run.catch(() => {});
      await run;

      res.json({
        ok: true,
        receivedChunks: job.receivedChunks,
        totalChunks: job.totalChunks,
        receivedBytes: job.receivedBytes,
        progress: job.progress,
      });
    } catch (err) {
      next(err);
    }
  }
);

app.post('/api/demo/extract', async (req, res, next) => {
  try {
    const payload = req.body || {};
    const auth = await requireAdminOrPlayer(req, payload.pin, { allowPublicUser: true });
    const jobId = validateDemoJobId(payload.jobId);
    const job = await getOrRestoreDemoJob(jobId);
    if (!job) {
      throw createError('پرونده دمو یافت نشد یا منقضی شده است.', 404);
    }
    assertDemoJobAccess(job, auth);
    if (job.status === 'uploading') {
      checkToolsRateLimit(req, auth.ownerKey, 'demo_extract', 12, 10 * 60_000);
      if (job.receivedChunks !== job.totalChunks) {
        throw createError('آپلود فایل دمو هنوز کامل نشده است.', 400);
      }
      const locale411 = resolveRequestLocale(req);
      // Verify real magic header BEFORE consuming daily demo quota or queuing CPU work
      try {
        await validateDemoFileHeaderOnDisk(job.uploadPath, job.isCompressed, locale411);
      } catch (hdrErr) {
        await fs.promises.rm(job.uploadPath, { force: true }).catch(() => {});
        job.status = 'error';
        job.error = clean(hdrErr?.message || 'هدر فایل دمو نامعتبر است.', 300);
        updateJobProgress(job, { stage: 'error', stagePct: 0, detail: job.error });
        await persistDemoJobMeta(job).catch(() => {});
        throw hdrErr;
      }
      const qKey411 = resolveUserQuotaKey(auth);
      const quotaRes = checkAndConsumeUserQuota({
        uid: qKey411,
        kind: 'demoParses',
        isAdminBypass: Boolean(auth?.isAdmin && auth?.role === 'admin'),
        locale: locale411,
      });
      job.locale = locale411;
      job.quotaMeta = {
        uid: qKey411,
        kind: 'demoParses',
        dateUtc: quotaRes.dateUtc,
        adminBypass: Boolean(quotaRes.adminBypass),
        refunded: false,
      };
      let queueInfo;
      try {
        queueInfo = enqueueDemoProcessingJob(job, { locale: locale411 });
      } catch (queueErr) {
        refundDemoJobQuotaOnce(job);
        throw queueErr;
      }
      await persistDemoJobMeta(job);
      return res.json({
        ok: true,
        jobId: job.id,
        status: job.status,
        isCompressed: job.isCompressed,
        progress: job.progress,
        queue: queueInfo.queue,
        queuePosition: queueInfo.queuePosition,
        preview: null,
        error: '',
        quota: quotaRes.snapshot,
      });
    }

    res.json({
      ok: true,
      jobId: job.id,
      status: job.status,
      isCompressed: job.isCompressed,
      progress: job.progress,
      preview: job.status === 'ready' ? job.preview : null,
      error: job.status === 'error' ? job.error : '',
      quota: getUserQuotaSnapshot({
        uid: resolveUserQuotaKey(auth),
        isAdminBypass: Boolean(auth?.isAdmin && auth?.role === 'admin'),
      }),
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/demo/status/:jobId', async (req, res, next) => {
  try {
    const auth = await requireAdminOrPlayer(req, req.headers['x-admin-pin'], { allowPublicUser: true });
    const jobId = validateDemoJobId(req.params.jobId);
    const job = await getOrRestoreDemoJob(jobId);
    if (!job) {
      throw createError('پرونده دمو یافت نشد یا منقضی شده است.', 404);
    }
    assertDemoJobAccess(job, auth);
    if (job.status === 'processing' || job.status === 'ready') {
      job.updatedAt = Date.now();
    }
    res.json({
      ok: true,
      jobId: job.id,
      status: job.status,
      isCompressed: job.isCompressed,
      sourceFileName: job.sourceFileName || '',
      fileSize: Number(job.fileSize || 0),
      progress: job.progress,
      queuePosition: job.status === 'queued' ? (job.queuePosition || 0) : 0,
      queue: getDemoQueueStats(),
      preview: job.status === 'ready' ? job.preview : null,
      error: job.status === 'error' ? job.error : '',
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/demo/files/:jobId', async (req, res, next) => {
  try {
    const auth = await requireAdminOrPlayer(req, req.headers['x-admin-pin'], { allowPublicUser: true });
    const jobId = validateDemoJobId(req.params.jobId);
    const job = await getOrRestoreDemoJob(jobId);
    if (!job) {
      throw createError('پرونده دمو یافت نشد یا منقضی شده است.', 404);
    }
    assertDemoJobAccess(job, auth);
    if (job.status !== 'ready') {
      throw createError('فایل‌های خروجی این دمو هنوز آماده نشده‌اند.', 400);
    }

    const primaryPath = job.overviewPath || job.matchPath || '';
    const secondaryPath = job.deepPath || job.rawPath || '';
    const reportPath = job.reportPath || '';
    if (
      !primaryPath ||
      !secondaryPath ||
      !reportPath ||
      !isPathInsideDir(primaryPath, job.dir) ||
      !isPathInsideDir(secondaryPath, job.dir) ||
      !isPathInsideDir(reportPath, job.dir)
    ) {
      throw createError('مسیر فایل‌های خروجی دمو معتبر نیست.', 500);
    }

    const [stPrimary, stSecondary, stReport] = await Promise.all([
      fs.promises.stat(primaryPath).catch(() => null),
      fs.promises.stat(secondaryPath).catch(() => null),
      fs.promises.stat(reportPath).catch(() => null),
    ]);
    if (!stPrimary || !stSecondary || !stReport) {
      throw createError('یکی از فایل‌های خروجی دمو روی سرور یافت نشد.', 404);
    }

    const primaryFileName = path.basename(primaryPath);
    const secondaryFileName = path.basename(secondaryPath);
    const reportFileName = path.basename(reportPath);

    res.json({
      ok: true,
      jobId: job.id,
      defaultFolderName: job.defaultFolderName || job.preview?.defaultFolderName || 'CS2 Match',
      contractFormat: primaryFileName.endsWith('.overview.json') ? 'cs2-ai-v1' : 'legacy-dossier',
      files: [
        { kind: 'primary', fileName: primaryFileName, sizeBytes: stPrimary.size },
        { kind: 'secondary', fileName: secondaryFileName, sizeBytes: stSecondary.size },
        { kind: 'report', fileName: reportFileName, sizeBytes: stReport.size },
      ],
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/demo/files/:jobId/:kind', async (req, res, next) => {
  try {
    const auth = await requireAdminOrPlayer(req, req.headers['x-admin-pin'], { allowPublicUser: true });
    const jobId = validateDemoJobId(req.params.jobId);
    const kind = String(req.params.kind || '').trim();
    if (!['primary', 'secondary', 'report'].includes(kind)) {
      throw createError('نوع فایل درخواستی معتبر نیست.', 400);
    }
    const job = await getOrRestoreDemoJob(jobId);
    if (!job) {
      throw createError('پرونده دمو یافت نشد یا منقضی شده است.', 404);
    }
    assertDemoJobAccess(job, auth);
    if (job.status !== 'ready') {
      throw createError('فایل‌های خروجی این دمو هنوز آماده نشده‌اند.', 400);
    }

    const targetPath = kind === 'primary'
      ? (job.overviewPath || job.matchPath || '')
      : kind === 'secondary'
        ? (job.deepPath || job.rawPath || '')
        : (job.reportPath || '');

    const resolvedPath = path.resolve(targetPath);
    if (!targetPath || !isPathInsideDir(targetPath, job.dir)) {
      throw createError('فایل خروجی مورد نظر یافت نشد.', 404);
    }

    const stat = await fs.promises.stat(resolvedPath).catch(() => null);
    if (!stat || !stat.isFile()) {
      throw createError('فایل خروجی مورد نظر روی سرور یافت نشد.', 404);
    }

    job.updatedAt = Date.now();
    const totalSize = stat.size;
    const fileName = path.basename(resolvedPath);

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('X-Total-Size', String(totalSize));
    res.setHeader('X-File-Name', encodeURIComponent(fileName));

    const hasChunkQuery = req.query.offset !== undefined || req.query.length !== undefined;
    if (hasChunkQuery) {
      const offset = Number(req.query.offset ?? 0);
      const maxChunk = Math.max(DEMO_CHUNK_BYTES, 8 * 1024 * 1024);
      const rawLength = req.query.length !== undefined ? Number(req.query.length) : DEMO_CHUNK_BYTES;
      if (!Number.isInteger(offset) || offset < 0) {
        throw createError('مقدار offset نامعتبر است.', 400);
      }
      if (!Number.isInteger(rawLength) || rawLength <= 0) {
        throw createError('مقدار length نامعتبر است.', 400);
      }
      if (totalSize === 0) {
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Length', '0');
        res.setHeader('X-Chunk-Start', '0');
        res.setHeader('X-Chunk-End', '0');
        return res.status(200).end();
      }
      if (offset >= totalSize) {
        throw createError('مقدار offset خارج از محدوده فایل است.', 416);
      }
      const chunkLen = Math.min(rawLength, maxChunk, totalSize - offset);
      const end = offset + chunkLen - 1;
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Length', String(chunkLen));
      res.setHeader('X-Chunk-Start', String(offset));
      res.setHeader('X-Chunk-End', String(end));
      const sliceStream = fs.createReadStream(resolvedPath, { start: offset, end });
      sliceStream.on('error', (streamErr) => {
        console.error('[DemoDownload] Chunk stream error:', streamErr?.message || streamErr);
        if (!res.headersSent) {
          res.status(500).json({ error: 'خطا در خواندن بخش فایل از سرور.' });
        } else if (!res.writableEnded) {
          res.destroy(streamErr);
        }
      });
      res.on('close', () => {
        if (!res.writableEnded && !sliceStream.destroyed) sliceStream.destroy();
      });
      return sliceStream.pipe(res);
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('X-Accel-Buffering', 'no');

    const acceptEnc = String(req.headers['accept-encoding'] || '');
    const useGzip = totalSize > 64 * 1024 && /\bgzip\b/i.test(acceptEnc);
    const fileStream = fs.createReadStream(resolvedPath);
    fileStream.on('error', (streamErr) => {
      console.error('[DemoDownload] File stream error:', streamErr?.message || streamErr);
      if (!res.headersSent) {
        res.status(500).json({ error: 'خطا در خواندن فایل از سرور.' });
      } else if (!res.writableEnded) {
        res.destroy(streamErr);
      }
    });

    if (useGzip) {
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      const gzipStream = zlib.createGzip({ level: 6 });
      gzipStream.on('error', (gzErr) => {
        console.error('[DemoDownload] Gzip error:', gzErr?.message || gzErr);
        if (!res.writableEnded) res.destroy(gzErr);
      });
      res.on('close', () => {
        if (!res.writableEnded) {
          if (!fileStream.destroyed) fileStream.destroy();
          if (!gzipStream.destroyed) gzipStream.destroy();
        }
      });
      return fileStream.pipe(gzipStream).pipe(res);
    }

    res.setHeader('Content-Length', String(totalSize));
    res.on('close', () => {
      if (!res.writableEnded && !fileStream.destroyed) fileStream.destroy();
    });
    return fileStream.pipe(res);
  } catch (err) {
    next(err);
  }
});

async function streamLocalFileToDrive(driveToken, { filePath, fileName, parentId, onBytes = null }) {
  const CHUNK_SIZE = 8 * 1024 * 1024; // Exact multiple of 256 KiB required by Google Drive resumable API
  const stat = await fs.promises.stat(filePath);
  const totalSize = stat.size;
  const metadata = JSON.stringify({
    name: fileName,
    parents: [parentId],
    mimeType: 'application/json',
  });

  const parseDriveErr = async (res, fallbackPrefix) => {
    const errText = await res.text().catch(() => '');
    let parsedErr = null;
    try { parsedErr = errText ? JSON.parse(errText) : null; } catch {}
    const msg = parsedErr?.error?.message || errText || String(res.status);
    const e = createError(`${fallbackPrefix} ${fileName}: ${msg}`, res.status);
    if (res.status === 401) e.code = 'DRIVE_TOKEN_EXPIRED';
    e.driveReason = parsedErr?.error?.errors?.[0]?.reason || parsedErr?.error?.status || '';
    return e;
  };

  if (totalSize < 2 * 1024 * 1024) {
    const bytes = await fs.promises.readFile(filePath);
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
          Authorization: `Bearer ${driveToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      }
    );
    if (!res.ok) throw await parseDriveErr(res, 'خطا در آپلود فایل');
    if (onBytes) onBytes(totalSize);
    return res.json();
  }

  // Initiate Google Drive resumable upload session
  let uploadUrl = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    const initRes = await fetch(
      `${DRIVE_UPLOAD_URL}?uploadType=resumable&fields=id,name,webViewLink&supportsAllDrives=true`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${driveToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': 'application/json',
          'X-Upload-Content-Length': String(totalSize),
        },
        body: metadata,
      }
    );
    if (!initRes.ok) {
      const err = await parseDriveErr(initRes, 'خطا در شروع آپلود فایل');
      if (attempt === 1 && initRes.status >= 500) {
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      throw err;
    }
    uploadUrl = initRes.headers.get('location') || '';
    break;
  }
  if (!uploadUrl) {
    throw createError(`آدرس آپلود گوگل درایو برای ${fileName} دریافت نشد.`, 500);
  }

  // Upload in exact 8 MB Buffer chunks with Content-Range (avoids duplex:'half' / Readable.toWeb issues)
  const fh = await fs.promises.open(filePath, 'r');
  try {
    let offset = 0;
    const chunkBuf = Buffer.allocUnsafe(CHUNK_SIZE);
    while (offset < totalSize) {
      const len = Math.min(CHUNK_SIZE, totalSize - offset);
      const { bytesRead } = await fh.read(chunkBuf, 0, len, offset);
      if (bytesRead <= 0) {
        throw createError(`خواندن فایل ${fileName} از دیسک سرور ناقص ماند.`, 500);
      }
      const slice = bytesRead === chunkBuf.length ? chunkBuf : chunkBuf.subarray(0, bytesRead);
      const end = offset + bytesRead - 1;
      const contentRange = `bytes ${offset}-${end}/${totalSize}`;

      let chunkDone = false;
      for (let attempt = 1; attempt <= 3; attempt++) {
        let putRes;
        try {
          putRes = await fetch(uploadUrl, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              'Content-Length': String(bytesRead),
              'Content-Range': contentRange,
            },
            body: slice,
          });
        } catch (netErr) {
          if (attempt === 3) {
            throw createError(`خطای شبکه در انتقال مستقیم ${fileName} به گوگل درایو: ${netErr?.message || netErr}`, 502);
          }
          await new Promise((r) => setTimeout(r, 450 * attempt));
          continue;
        }

        if (putRes.status === 200 || putRes.status === 201) {
          const json = await putRes.json();
          if (onBytes) onBytes(totalSize);
          return json;
        }
        if (putRes.status === 308) {
          const rangeHeader = String(putRes.headers.get('range') || '');
          const m = rangeHeader.match(/bytes=0-(\d+)/i);
          offset = m ? Number(m[1]) + 1 : end + 1;
          if (onBytes) onBytes(Math.min(offset, totalSize));
          chunkDone = true;
          break;
        }
        const err = await parseDriveErr(putRes, 'خطا در ذخیره فایل');
        if (attempt < 3 && (putRes.status >= 500 || putRes.status === 429)) {
          await new Promise((r) => setTimeout(r, 500 * attempt));
          continue;
        }
        throw err;
      }
      if (!chunkDone) {
        throw createError(`آپلود قطعه‌ای فایل ${fileName} در گوگل درایو متوقف شد.`, 502);
      }
    }
  } finally {
    await fh.close().catch(() => {});
  }
  throw createError(`انتقال مستقیم فایل ${fileName} به گوگل درایو ناقص ماند.`, 502);
}

app.post('/api/demo/upload-to-drive', async (req, res, next) => {
  try {
    const auth = await requireAdminOrPlayer(req, req.headers['x-admin-pin'], { allowPublicUser: true });
    const driveToken = String(req.headers['x-drive-access-token'] || '').trim();
    if (!driveToken || !/^\S{20,4096}$/.test(driveToken)) {
      const err = createError('توکن دسترسی گوگل درایو نامعتبر یا ارسال نشده است.', 401);
      err.code = 'DRIVE_TOKEN_EXPIRED';
      throw err;
    }

    const jobId = validateDemoJobId(req.body?.jobId);
    const folderId = String(req.body?.folderId || '').trim();
    const folderName = String(req.body?.folderName || '').trim();
    if (!folderId || !/^[A-Za-z0-9_-]{10,160}$/.test(folderId)) {
      throw createError('شناسهٔ پوشهٔ مقصد در گوگل درایو معتبر نیست.', 400);
    }

    const job = await getOrRestoreDemoJob(jobId);
    if (!job) {
      throw createError('پرونده دمو یافت نشد یا منقضی شده است.', 404);
    }
    assertDemoJobAccess(job, auth);
    if (job.status !== 'ready') {
      throw createError('فایل‌های خروجی این دمو هنوز آماده نشده‌اند.', 400);
    }

    const primaryPath = job.overviewPath || job.matchPath || '';
    const secondaryPath = job.deepPath || job.rawPath || '';
    const reportPath = job.reportPath || '';
    if (
      !primaryPath ||
      !secondaryPath ||
      !reportPath ||
      !isPathInsideDir(primaryPath, job.dir) ||
      !isPathInsideDir(secondaryPath, job.dir) ||
      !isPathInsideDir(reportPath, job.dir)
    ) {
      throw createError('مسیر فایل‌های خروجی دمو معتبر نیست.', 500);
    }

    const [stPrimary, stSecondary, stReport] = await Promise.all([
      fs.promises.stat(primaryPath).catch(() => null),
      fs.promises.stat(secondaryPath).catch(() => null),
      fs.promises.stat(reportPath).catch(() => null),
    ]);
    if (!stPrimary?.isFile() || !stSecondary?.isFile() || !stReport?.isFile()) {
      throw createError('یکی از فایل‌های خروجی دمو روی سرور یافت نشد.', 404);
    }

    job.updatedAt = Date.now();
    const primaryFileName = path.basename(primaryPath);
    const secondaryFileName = path.basename(secondaryPath);
    const reportFileName = path.basename(reportPath);
    const totalBytes = Math.max(1, stPrimary.size + stSecondary.size + stReport.size);
    const progressByFile = { primary: 0, secondary: 0, report: 0 };

    // Stream NDJSON progress events so the client sees live server->Drive transfer
    // and proxy idle timeouts never interrupt large demo uploads.
    res.status(200);
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    const writeEvent = (obj) => {
      if (!res.writableEnded) res.write(`${JSON.stringify(obj)}\n`);
    };

    const startedAt = Date.now();
    const emitTransferProgress = () => {
      const done = progressByFile.primary + progressByFile.secondary + progressByFile.report;
      const pct = Math.min(96, Math.max(18, 18 + Math.round((done / totalBytes) * 78)));
      writeEvent({
        type: 'progress',
        pct,
        uploadedBytes: done,
        totalBytes,
        detail: `انتقال مستقیم سرور به گوگل درایو (بدون مصرف نت شما): ${(done / 1048576).toFixed(1)} از ${(totalBytes / 1048576).toFixed(1)} MB`,
      });
    };

    writeEvent({
      type: 'progress',
      pct: 18,
      uploadedBytes: 0,
      totalBytes,
      detail: `شروع انتقال مستقیم ۳ فایل دمو (${(totalBytes / 1048576).toFixed(1)} MB) از سرور به گوگل درایو...`,
    });

    try {
      const [uploadedPrimary, uploadedSecondary, uploadedReport] = await Promise.all([
        streamLocalFileToDrive(driveToken, {
          filePath: primaryPath,
          fileName: primaryFileName,
          parentId: folderId,
          onBytes: (b) => { progressByFile.primary = b; emitTransferProgress(); },
        }),
        streamLocalFileToDrive(driveToken, {
          filePath: secondaryPath,
          fileName: secondaryFileName,
          parentId: folderId,
          onBytes: (b) => { progressByFile.secondary = b; emitTransferProgress(); },
        }),
        streamLocalFileToDrive(driveToken, {
          filePath: reportPath,
          fileName: reportFileName,
          parentId: folderId,
          onBytes: (b) => { progressByFile.report = b; emitTransferProgress(); },
        }),
      ]);

      writeEvent({
        type: 'done',
        ok: true,
        folderId,
        folderName: folderName || job.defaultFolderName || job.preview?.defaultFolderName || 'CS2 Match',
        overviewFileId: uploadedPrimary.id || '',
        overviewFileName: uploadedPrimary.name || primaryFileName,
        deepFileId: uploadedSecondary.id || '',
        deepFileName: uploadedSecondary.name || secondaryFileName,
        reportFileId: uploadedReport.id || '',
        contractFormat: primaryFileName.endsWith('.overview.json') ? 'cs2-ai-v1' : 'legacy-dossier',
        totalBytes,
        elapsedMs: Date.now() - startedAt,
      });
      res.end();
    } catch (uploadErr) {
      console.error('[DirectDriveUpload] Failed:', uploadErr?.status || uploadErr?.statusCode || 500, uploadErr?.code || '', uploadErr?.message || uploadErr);
      writeEvent({
        type: 'error',
        status: Number(uploadErr?.status || uploadErr?.statusCode || 502),
        code: uploadErr?.code || '',
        error: uploadErr?.message || 'انتقال مستقیم فایل‌های دمو به گوگل درایو ناموفق بود.',
      });
      res.end();
    }
  } catch (err) {
    next(err);
  }
});

// Instant demo coach report builder extracted to /server/services/demo-insights.js

app.post('/api/demo/instant-report', async (req, res, next) => {
  try {
    const payload = req.body || {};
    const auth = await requireAdminOrPlayer(req, payload.pin, { allowPublicUser: true });
    const locale = resolveRequestLocale(req, payload.locale);

    let primaryDoc = null;
    let secondaryDoc = null;
    let reportDoc = null;
    let secondarySize = 0;

    const rawJobId = String(payload.jobId || '').trim();
    if (rawJobId) {
      const jobId = validateDemoJobId(rawJobId);
      const job = await getOrRestoreDemoJob(jobId);
      if (job && job.status === 'ready') {
        assertDemoJobAccess(job, auth);
        const primaryPath = job.overviewPath || job.matchPath || '';
        const secondaryPath = job.deepPath || job.rawPath || '';
        if (primaryPath && isPathInsideDir(primaryPath, job.dir)) {
          primaryDoc = safeJson(await fs.promises.readFile(primaryPath, 'utf8').catch(() => ''), null);
        }
        if (secondaryPath && isPathInsideDir(secondaryPath, job.dir)) {
          const st = await fs.promises.stat(secondaryPath).catch(() => null);
          secondarySize = Number(st?.size || 0);
          if (secondarySize > 0 && secondarySize <= 18 * 1024 * 1024) {
            secondaryDoc = safeJson(await fs.promises.readFile(secondaryPath, 'utf8').catch(() => ''), null);
          }
        }
        if (job.reportPath && isPathInsideDir(job.reportPath, job.dir)) {
          reportDoc = safeJson(await fs.promises.readFile(job.reportPath, 'utf8').catch(() => ''), null);
        }
      }
    }

    const report = buildInstantDemoCoachReport({
      primaryDoc,
      secondaryDoc,
      reportDoc,
      match: payload.match || null,
      player: auth.player,
      calibration: payload.playerCalibration || null,
      steamId: payload.steamId || '',
      steamPlayerName: payload.steamPlayerName || '',
      goalEvaluation: payload.goalEvaluation || null,
      locale,
    });

    const includeRadar = Boolean(payload.includeRadarPayloads);
    res.json({
      ok: true,
      report,
      overviewDoc: includeRadar ? primaryDoc : null,
      deepDoc: (includeRadar && secondaryDoc && secondarySize > 0 && secondarySize <= 6_500_000) ? secondaryDoc : null,
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/demo/cached', async (req, res, next) => {
  try {
    const auth = await requireAdminOrPlayer(req, req.headers['x-admin-pin'], { allowPublicUser: true });
    await cleanupExpiredDemoJobs();
    const job = await findLatestReadyDemoJob(auth.ownerKey);
    if (!job) {
      return res.json({ ok: true, job: null });
    }
    res.json({
      ok: true,
      job: {
        jobId: job.id,
        status: job.status,
        isCompressed: Boolean(job.isCompressed),
        sourceFileName: job.sourceFileName || '',
        fileSize: Number(job.fileSize || 0),
        progress: job.progress || null,
        preview: job.status === 'ready' ? (job.preview || null) : null,
      },
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/demo/discard', async (req, res, next) => {
  try {
    const payload = req.body || {};
    const auth = await requireAdminOrPlayer(req, payload.pin, { allowPublicUser: true });
    const jobId = validateDemoJobId(payload.jobId);
    const job = await getOrRestoreDemoJob(jobId);
    if (job) {
      assertDemoJobAccess(job, auth);
      job.aborted = true;
      removeJobFromDemoQueue(jobId);
      if (job.downloadAbortController) {
        try { job.downloadAbortController.abort(createError('دریافت فایل دمو لغو شد.', 499)); } catch {}
      }
      if (job.childProcess && !job.childProcess.killed) {
        try { job.childProcess.kill('SIGKILL'); } catch {}
      }
      demoJobs.delete(jobId);
      if (job.dir) {
        await fs.promises.rm(job.dir, { recursive: true, force: true }).catch(() => {});
      }
    } else if (auth.role === 'admin') {
      const targetDir = path.join(DEMO_TEMP_ROOT, jobId);
      await fs.promises.rm(targetDir, { recursive: true, force: true }).catch(() => {});
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

const aiCache = new Map();
const aiInFlight = new Map();
function invalidateAiCache() {
  aiCache.clear();
  clearAppDataSnapshot();
  invalidateDemoCaches();
}

configureSheetsStoreHandlers({
  prepareAndUploadDemoArchive,
  commitDemoArchiveRecord,
  onInvalidateAiCache: () => aiCache.clear(),
});

configureDemoInsightsHandlers({
  sanitizePlayerCalibrationContext,
  computeRankBenchmarkComparison,
});

// Quota engine extracted to /server/services/quota.js

function getGeminiClient(locale = 'fa', apiKeyOverride = '') {
  const apiKey = String(apiKeyOverride || '').trim() || process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw createError(tServer(locale, 'geminiKeyMissing'), 503);
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// BYOK engine extracted to /server/services/byok.js

async function verifyGeminiApiKeyLive(rawKey, locale = 'fa') {
  const ai = getGeminiClient(locale, rawKey);
  try {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: 'gemini-helium',
        input: 'Reply with OK',
        generation_config: { thinking_level: 'minimal' },
        store: false,
      }),
      15000,
      normalizeServerLocale(locale) === 'en' ? 'Gemini key verification timed out.' : 'زمان تست کلید Gemini به پایان رسید.'
    );
    const ok = typeof interaction?.output_text === 'string' && interaction.output_text.trim().length > 0;
    return {
      ok: true,
      model: 'gemini-helium',
      verifiedAt: new Date().toISOString(),
      hasOutput: ok,
    };
  } catch (err) {
    throw mapByokUpstreamError(err, locale, rawKey);
  }
}

function isRetryableGeminiError(err) {
  const msg = redactApiKeySecrets(err?.message || '');
  const status = Number(err?.status || err?.code || 0);
  return (
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    /UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|quota|rate limit|timeout|timed out|ECONNRESET|ETIMEDOUT/i.test(msg)
  );
}

function mapGeminiError(err, locale = 'fa', secretToRedact = '') {
  const norm = normalizeServerLocale(locale) || 'fa';
  const msg = redactApiKeySecrets(err?.message || '', secretToRedact);
  const status = Number(err?.status || err?.code || 0);
  let outErr;
  if (secretToRedact) {
    return mapByokUpstreamError(err, norm, secretToRedact);
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(msg)) {
    outErr = createError(tServer(norm, 'geminiQuota'), 429);
  } else if (status === 503 || /UNAVAILABLE|high demand|overloaded|timed out|timeout/i.test(msg)) {
    outErr = createError(tServer(norm, 'geminiBusy'), 503);
  } else if (status === 403 || /PERMISSION_DENIED|API_KEY_INVALID/i.test(msg)) {
    outErr = createError(tServer(norm, 'geminiAuth'), 403);
  } else {
    outErr = createError(tServer(norm, 'geminiGeneric'), status >= 400 && status < 600 ? status : 502);
  }
  outErr.isMappedGeminiError = true;
  return outErr;
}

function withTimeout(promise, ms, label) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(createError(label || 'Request timed out', 503));
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}


function matchMatchesScope(match, categoryId, mapId, dataMaps) {
  if (categoryId === '__none__' && match.categoryId) return false;
  if (categoryId && categoryId !== '__none__' && String(match.categoryId || '') !== String(categoryId)) return false;
  if (mapId) {
    const mapObj = (dataMaps || []).find((m) => String(m.id) === String(mapId));
    const targetName = mapObj?.name || '';
    if (String(match.mapId) !== String(mapId) && (!targetName || match.mapName !== targetName)) return false;
  }
  return true;
}

function computePlayerTacticalProfile(data, playerId, categoryId = '', mapId = '', locale = 'fa') {
  const normLocale = normalizeServerLocale(locale) || 'fa';
  const player = (data.players || []).find((p) => String(p.id) === String(playerId));
  if (!player) throw createError(tServer(normLocale, 'playerNotFound'), 404);

  const scopedMatches = (data.matches || []).filter((m) => matchMatchesScope(m, categoryId, mapId, data.maps));
  const playerTeam = (data.teams || []).find((t) => String(t.id) === String(player.teamId));

  let games = 0, wins = 0, kills = 0, deaths = 0, assists = 0, damage = 0, adrSum = 0, hsSum = 0, ef = 0, ud = 0, mvp = 0, scoreSum = 0;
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


const { requirePlayerAuth, requireAdminOrPlayer } = createAuthGuards({
  loadCurrentAppData,
  loadPlayerAccountsForAuth,
  buildFirebasePlayerContext,
});


async function evaluateActiveGoalsForGroupMatch({ matchId, isEdit = false, hasDemoJob = false, matchInput = {}, preparedDemo = null, locale = 'fa' }) {
  if (!matchId || (isEdit && !hasDemoJob)) return [];
  const playersInMatch = Array.isArray(matchInput?.players) ? matchInput.players : [];
  if (!playersInMatch.length) return [];

  const goalMap = await loadAllPlayerGoalsMap();
  if (!goalMap.size) return [];

  const candidates = playersInMatch.filter((p) => {
    const pid = String(p?.playerId || '');
    const g = goalMap.get(pid);
    return g && g.source !== 'personal' && g.metricKey !== 'custom';
  });
  if (!candidates.length) return [];

  const appData = await loadCurrentAppData().catch(() => ({ players: [], matches: [] }));
  let insights = null;
  if (preparedDemo?.dossier) {
    try {
      const primaryDoc = preparedDemo.dossier;
      const secondaryDoc = preparedDemo.deepObj || safeJson(preparedDemo.rawText, null);
      const reportDoc = preparedDemo.report || null;
      insights = computeDossierCoachingInsights(primaryDoc, appData.players || [], appData.matches || [], '', secondaryDoc, reportDoc, locale);
    } catch {
      insights = null;
    }
  }

  const profiles = Array.isArray(insights?.players_coaching_profiles) ? insights.players_coaching_profiles : [];
  const playerMapObj = matchInput?.demoPlayerMap && typeof matchInput.demoPlayerMap === 'object' ? matchInput.demoPlayerMap : {};
  const steamBySitePid = new Map();
  Object.entries(playerMapObj).forEach(([sid, pid]) => {
    if (sid && pid) steamBySitePid.set(String(pid), String(sid));
  });

  const updated = [];
  for (const row of candidates) {
    const pid = String(row.playerId);
    const goal = goalMap.get(pid);
    if (!goal) continue;
    let pm = profiles.find((pr) => String(pr.site_player_id || '') === pid) || null;
    if (!pm && steamBySitePid.has(pid)) {
      const sid = steamBySitePid.get(pid);
      pm = profiles.find((pr) => String(pr.steamid || '') === sid || String(pr.player_id || '').replace(/^steam:/, '') === sid) || null;
    }
    if (!pm && preparedDemo?.dossier) {
      const matched = matchDossierPlayer(preparedDemo.dossier, pid, appData.players || [], preparedDemo.report || null);
      if (matched) pm = profiles.find((pr) => String(pr.player_id) === String(matched.player_id)) || null;
    }

    const res = evaluateSingleGoalAgainstMatch({
      goal,
      matchKey: String(matchId),
      mapLabel: clean(matchInput.mapName || preparedDemo?.mapLabel || '', 40),
      playerStatRow: row,
      playerCoachingMetrics: pm,
      matchSource: 'group',
      locale,
    });
    if (res.evaluated && res.evaluation) {
      const saved = await savePlayerGoalForPlayer(pid, {
        ...goal,
        evaluation: res.evaluation,
      }, locale);
      updated.push({ playerId: pid, goal: saved.goal });
    }
  }
  return updated;
}

app.post('/api/auth/google', async (req, res, next) => {
  try {
    checkAuthRateLimit(req);
    verifyOriginOrAjaxForCookie(req);
    const locale = resolveRequestLocale(req);
    const authHeader = String(req.headers?.authorization || '');
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const idToken = String(req.body?.idToken || bearerToken || '').trim();
    const remember = req.body?.remember !== undefined ? Boolean(req.body.remember) : true;

    const claims = await verifyFirebaseIdToken(idToken, locale);
    const [data, accounts] = await Promise.all([
      loadCurrentAppData(),
      loadPlayerAccountsForAuth(),
    ]);
    const ctx = buildFirebasePlayerContext(claims, data, accounts);
    const token = signFirebaseSessionToken(claims, { remember });
    setPlayerSessionCookie(res, req, token, { remember });

    res.json({
      ok: true,
      token,
      remember,
      authType: 'firebase',
      role: ctx.role,
      isLobbyMember: ctx.isLobbyMember,
      linkedLobbyPlayerId: ctx.linkedLobbyPlayerId,
      user: ctx.user,
      player: ctx.player,
      quota: (() => {
        const qUid = resolveUserQuotaKey({ authType: 'firebase', uid: claims.uid, user: ctx.user });
        const byok = getUserByokMeta(qUid);
        return getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });
      })(),
    });
  } catch (err) {
    next(err);
  }
});

// --- Optional Google Email -> Friend Lobby Membership Linkage (Admin + One-Time Invite Code) ---

app.post('/api/admin/lobby-links/status', async (req, res, next) => {
  try {
    checkAuthRateLimit(req);
    const locale = resolveRequestLocale(req);
    requireAdmin(req.body?.pin, locale);
    const [data, accounts] = await Promise.all([
      loadCurrentAppData(),
      loadPlayerAccountsForAuth(),
    ]);
    res.json({
      ok: true,
      links: buildAdminLobbyLinksView(data.players || [], accounts || []),
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/lobby-links/link', async (req, res, next) => {
  try {
    checkAuthRateLimit(req);
    const locale = resolveRequestLocale(req);
    requireAdmin(req.body?.pin, locale);
    const targetPlayerId = clean(req.body?.playerId, 80);
    const rawEmail = String(req.body?.email ?? '').trim();
    const unlink = rawEmail === '';
    if (!targetPlayerId || isSyntheticPublicUserId(targetPlayerId)) {
      throw createError(tServer(locale, 'lobbyLinkPlayerNotFound'), 400);
    }

    const [data, accounts] = await Promise.all([
      loadCurrentAppData(),
      loadPlayerAccountsForAuth(),
    ]);
    const targetPlayer = (data.players || []).find((p) => String(p.id) === targetPlayerId);
    if (!targetPlayer) {
      throw createError(tServer(locale, 'lobbyLinkPlayerNotFound'), 404);
    }
    const existingAcc = (accounts || []).find((a) => String(a.playerId) === targetPlayerId);
    if (!existingAcc || !existingAcc.username || !existingAcc.passwordHash) {
      throw createError(tServer(locale, 'lobbyLinkAccountRequired'), 400);
    }

    let nextEmail = '';
    let nextLinkedAt = '';
    if (!unlink) {
      nextEmail = normalizeLinkedEmail(rawEmail);
      if (!nextEmail) {
        throw createError(tServer(locale, 'lobbyLinkEmailInvalid'), 400);
      }
      const conflict = (accounts || []).find(
        (a) => String(a.playerId) !== targetPlayerId && normalizeLinkedEmail(a.linkedEmail || '') === nextEmail
      );
      if (conflict) {
        throw createError(tServer(locale, 'lobbyLinkEmailTaken'), 400);
      }
      nextLinkedAt = new Date().toISOString();
    }

    const updatedRecord = {
      playerId: targetPlayerId,
      username: existingAcc.username,
      passwordHash: existingAcc.passwordHash,
      updatedAt: new Date().toISOString(),
      mustChangePassword: String(existingAcc.mustChangePassword || '').toLowerCase() === 'true' ? 'true' : 'false',
      linkedEmail: nextEmail,
      linkedAt: nextLinkedAt,
      inviteTokenHash: unlink ? String(existingAcc.inviteTokenHash || '') : '',
      inviteExpiresAt: unlink ? String(existingAcc.inviteExpiresAt || '') : '',
    };
    await persistPlayerAccountRecord(targetPlayerId, updatedRecord);
    invalidateAiCache();

    const [nextData, nextAccounts] = await Promise.all([
      loadCurrentAppData(),
      loadPlayerAccountsForAuth(),
    ]);
    res.json({
      ok: true,
      playerId: targetPlayerId,
      linkedEmail: nextEmail,
      links: buildAdminLobbyLinksView(nextData.players || [], nextAccounts || []),
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/lobby-links/invite', async (req, res, next) => {
  try {
    checkAuthRateLimit(req);
    const locale = resolveRequestLocale(req);
    requireAdmin(req.body?.pin, locale);
    const targetPlayerId = clean(req.body?.playerId, 80);
    const revoke = Boolean(req.body?.revoke);
    const ttlHours = Math.max(1, Math.min(168, Number(req.body?.ttlHours) || 72));
    if (!targetPlayerId || isSyntheticPublicUserId(targetPlayerId)) {
      throw createError(tServer(locale, 'lobbyLinkPlayerNotFound'), 400);
    }

    const [data, accounts] = await Promise.all([
      loadCurrentAppData(),
      loadPlayerAccountsForAuth(),
    ]);
    const targetPlayer = (data.players || []).find((p) => String(p.id) === targetPlayerId);
    if (!targetPlayer) {
      throw createError(tServer(locale, 'lobbyLinkPlayerNotFound'), 404);
    }
    const existingAcc = (accounts || []).find((a) => String(a.playerId) === targetPlayerId);
    if (!existingAcc || !existingAcc.username || !existingAcc.passwordHash) {
      throw createError(tServer(locale, 'lobbyLinkAccountRequired'), 400);
    }

    let inviteCode = '';
    let inviteTokenHash = '';
    let inviteExpiresAt = '';
    if (!revoke) {
      inviteCode = generateLobbyInviteCode();
      inviteTokenHash = hashInviteCode(inviteCode);
      inviteExpiresAt = new Date(Date.now() + ttlHours * 3600 * 1000).toISOString();
    }

    const updatedRecord = {
      playerId: targetPlayerId,
      username: existingAcc.username,
      passwordHash: existingAcc.passwordHash,
      updatedAt: new Date().toISOString(),
      mustChangePassword: String(existingAcc.mustChangePassword || '').toLowerCase() === 'true' ? 'true' : 'false',
      linkedEmail: normalizeLinkedEmail(existingAcc.linkedEmail || ''),
      linkedAt: normalizeLinkedEmail(existingAcc.linkedEmail || '') ? String(existingAcc.linkedAt || '') : '',
      inviteTokenHash,
      inviteExpiresAt,
    };
    await persistPlayerAccountRecord(targetPlayerId, updatedRecord);

    const [nextData, nextAccounts] = await Promise.all([
      loadCurrentAppData(),
      loadPlayerAccountsForAuth(),
    ]);
    res.json({
      ok: true,
      playerId: targetPlayerId,
      inviteCode,
      inviteExpiresAt,
      links: buildAdminLobbyLinksView(nextData.players || [], nextAccounts || []),
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/player/link-lobby-invite', async (req, res, next) => {
  try {
    checkAuthRateLimit(req);
    const auth = await requirePlayerAuth(req);
    const locale = auth.locale || resolveRequestLocale(req);
    if (auth.authType !== 'firebase' || !auth.email) {
      throw createError(tServer(locale, 'lobbyLinkGoogleOnly'), 403);
    }
    const email = normalizeLinkedEmail(auth.email);
    if (!email) {
      throw createError(tServer(locale, 'unverifiedGoogleEmail'), 403);
    }
    if (auth.isLobbyMember) {
      throw createError(tServer(locale, 'lobbyLinkAlreadyMember'), 400);
    }
    const rawCode = String(req.body?.code || '').trim();
    const canon = canonicalInviteCode(rawCode);
    if (!canon || canon.length < 12) {
      throw createError(tServer(locale, 'lobbyInviteCodeRequired'), 400);
    }
    const candidateHash = hashInviteCode(canon);
    const nowMs = Date.now();
    const accounts = await loadPlayerAccountsForAuth();
    const alreadyLinked = (accounts || []).find(
      (a) => normalizeLinkedEmail(a.linkedEmail || '') === email
    );
    if (alreadyLinked) {
      throw createError(tServer(locale, 'lobbyLinkAlreadyMember'), 400);
    }
    let matched = null;
    for (const acc of (accounts || [])) {
      if (!acc || isSyntheticPublicUserId(acc.playerId)) continue;
      if (!isInviteActive(acc, nowMs)) continue;
      if (safeEqualHexDigest(acc.inviteTokenHash, candidateHash)) {
        matched = acc;
        break;
      }
    }
    if (!matched || !matched.username || !matched.passwordHash) {
      throw createError(tServer(locale, 'lobbyInviteInvalid'), 400);
    }
    const nowIso = new Date().toISOString();
    const updatedRecord = {
      playerId: String(matched.playerId),
      username: matched.username,
      passwordHash: matched.passwordHash,
      updatedAt: nowIso,
      mustChangePassword: String(matched.mustChangePassword || '').toLowerCase() === 'true' ? 'true' : 'false',
      linkedEmail: email,
      linkedAt: nowIso,
      inviteTokenHash: '',
      inviteExpiresAt: '',
    };
    await persistPlayerAccountRecord(matched.playerId, updatedRecord);
    invalidateAiCache();

    const [nextData, nextAccounts] = await Promise.all([
      loadCurrentAppData(),
      loadPlayerAccountsForAuth(),
    ]);
    const claims = {
      uid: auth.uid,
      email,
      displayName: auth.user?.displayName || '',
      avatarUrl: auth.user?.avatarUrl || '',
    };
    const ctx = buildFirebasePlayerContext(claims, nextData, nextAccounts);
    const token = signFirebaseSessionToken(claims, { remember: Boolean(auth.remember) });
    setPlayerSessionCookie(res, req, token, { remember: Boolean(auth.remember) });
    res.json({
      ok: true,
      token,
      remember: Boolean(auth.remember),
      authType: 'firebase',
      role: ctx.role,
      isLobbyMember: ctx.isLobbyMember,
      linkedLobbyPlayerId: ctx.linkedLobbyPlayerId,
      user: ctx.user,
      player: ctx.player,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/player/unlink-lobby-google', async (req, res, next) => {
  try {
    checkAuthRateLimit(req);
    const auth = await requirePlayerAuth(req);
    const locale = auth.locale || resolveRequestLocale(req);
    if (auth.authType !== 'firebase' || !auth.email) {
      throw createError(tServer(locale, 'lobbyLinkGoogleOnly'), 403);
    }
    const email = normalizeLinkedEmail(auth.email);
    const accounts = await loadPlayerAccountsForAuth();
    const matched = (accounts || []).find(
      (a) => !isSyntheticPublicUserId(a.playerId) && normalizeLinkedEmail(a.linkedEmail || '') === email
    );
    if (matched) {
      const updatedRecord = {
        playerId: String(matched.playerId),
        username: matched.username,
        passwordHash: matched.passwordHash,
        updatedAt: new Date().toISOString(),
        mustChangePassword: String(matched.mustChangePassword || '').toLowerCase() === 'true' ? 'true' : 'false',
        linkedEmail: '',
        linkedAt: '',
        inviteTokenHash: String(matched.inviteTokenHash || ''),
        inviteExpiresAt: String(matched.inviteExpiresAt || ''),
      };
      await persistPlayerAccountRecord(matched.playerId, updatedRecord);
      invalidateAiCache();
    }
    const [nextData, nextAccounts] = await Promise.all([
      loadCurrentAppData(),
      loadPlayerAccountsForAuth(),
    ]);
    const claims = {
      uid: auth.uid,
      email,
      displayName: auth.user?.displayName || '',
      avatarUrl: auth.user?.avatarUrl || '',
    };
    const ctx = buildFirebasePlayerContext(claims, nextData, nextAccounts);
    const token = signFirebaseSessionToken(claims, { remember: Boolean(auth.remember) });
    setPlayerSessionCookie(res, req, token, { remember: Boolean(auth.remember) });
    res.json({
      ok: true,
      token,
      remember: Boolean(auth.remember),
      authType: 'firebase',
      role: ctx.role,
      isLobbyMember: ctx.isLobbyMember,
      linkedLobbyPlayerId: ctx.linkedLobbyPlayerId,
      user: ctx.user,
      player: ctx.player,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/player/login', async (req, res, next) => {
  try {
    checkAuthRateLimit(req);
    const username = canonicalUsername(req.body?.username);
    const password = String(req.body?.password ?? '');
    if (!username || !password) {
      throw createError('نام کاربری و رمز عبور را وارد کنید.', 400);
    }

    const accounts = await loadPlayerAccountsForAuth();
    const matched = (accounts || []).find(
      (a) => canonicalUsername(a.username) === username
    );
    if (!matched || !verifyPassword(password, matched.passwordHash)) {
      throw createError('نام کاربری یا رمز عبور اشتباه است.', 401);
    }

    const data = await loadCurrentAppData();
    const player = (data.players || []).find(
      (p) => String(p.id) === String(matched.playerId) && p.hasAccount
    );
    if (!player) {
      throw createError('حساب کاربری این بازیکن یافت نشد.', 401);
    }

    const mustChangePassword = String(matched.mustChangePassword || '').toLowerCase() === 'true';
    const remember = Boolean(req.body?.remember);
    const token = signPlayerToken(player.id, { remember });
    setPlayerSessionCookie(res, req, token, { remember });
    res.json({
      token,
      remember,
      authType: 'lobby',
      role: 'community_member',
      isLobbyMember: true,
      player: {
        id: String(player.id),
        name: clean(player.name, 60),
        teamId: String(player.teamId || ''),
        image: String(player.image || ''),
        username: matched.username,
        mustChangePassword,
        authType: 'lobby',
        role: 'community_member',
        isLobbyMember: true,
      },
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/player/me', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    let activeToken = auth.token;
    const remainingMs = Number(auth.exp || 0) - Date.now();
    if (auth.remember && remainingMs < PLAYER_REMEMBER_REFRESH_WINDOW_MS) {
      if (auth.authType === 'firebase' && auth.user?.uid) {
        activeToken = signFirebaseSessionToken(auth.user, { remember: true });
        setPlayerSessionCookie(res, req, activeToken, { remember: true });
      } else if (auth.player?.id) {
        activeToken = signPlayerToken(auth.player.id, { remember: true });
        setPlayerSessionCookie(res, req, activeToken, { remember: true });
      }
    }
    if (auth.authType === 'firebase') {
      return res.json({
        token: activeToken,
        remember: Boolean(auth.remember),
        authType: 'firebase',
        role: auth.role,
        isLobbyMember: Boolean(auth.isLobbyMember),
        linkedLobbyPlayerId: auth.linkedLobbyPlayerId || '',
        user: auth.user,
        player: auth.player,
        quota: (() => {
          const qUid = resolveUserQuotaKey(auth);
          const byok = getUserByokMeta(qUid);
          return getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });
        })(),
      });
    }
    res.json({
      token: activeToken,
      remember: Boolean(auth.remember),
      authType: 'lobby',
      role: 'community_member',
      isLobbyMember: true,
      player: {
        id: String(auth.player.id),
        name: clean(auth.player.name, 60),
        teamId: String(auth.player.teamId || ''),
        image: String(auth.player.image || ''),
        username: auth.player.username || '',
        mustChangePassword: Boolean(auth.mustChangePassword),
        authType: 'lobby',
        role: 'community_member',
        isLobbyMember: true,
      },
      quota: (() => {
        const qUid = resolveUserQuotaKey(auth);
        const byok = getUserByokMeta(qUid);
        return getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });
      })(),
    });
  } catch (err) {
    if ((err?.status === 401 || err?.statusCode === 401) && parseCookies(req)[PLAYER_COOKIE_NAME]) {
      clearPlayerSessionCookie(res, req);
    }
    next(err);
  }
});

app.get('/api/player/quota', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    const qUid = resolveUserQuotaKey(auth);
    const byok = getUserByokMeta(qUid);
    const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });
    res.json({ ok: true, quota, byok });
  } catch (err) {
    next(err);
  }
});

app.get('/api/player/byok', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    const qUid = resolveUserQuotaKey(auth);
    const byok = getUserByokMeta(qUid);
    const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });
    res.json({ ok: true, byok, quota });
  } catch (err) {
    next(err);
  }
});

app.post('/api/player/byok/test', async (req, res, next) => {
  try {
    const locale = resolveRequestLocale(req);
    const auth = await requirePlayerAuth(req);
    if (auth.mustChangePassword) {
      throw createError(tServer(locale, 'mustChangePassword'), 403);
    }
    checkAiRateLimit(req, locale);
    const qUid = resolveUserQuotaKey(auth);
    const candidateRaw = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
    let keyToTest = '';
    let testingSaved = false;
    if (candidateRaw) {
      keyToTest = validateGeminiApiKeyFormat(candidateRaw, locale);
    } else {
      const saved = resolveUserByokForKey(qUid);
      if (!saved.active || !saved.apiKey) {
        throw createError(
          normalizeServerLocale(locale) === 'en'
            ? 'No saved personal API key found. Enter a key to test.'
            : 'کلید شخصی ذخیره‌شده‌ای یافت نشد. لطفاً یک کلید برای تست وارد کنید.',
          400
        );
      }
      keyToTest = saved.apiKey;
      testingSaved = true;
    }
    let check;
    try {
      check = await verifyGeminiApiKeyLive(keyToTest, locale);
    } catch (testErr) {
      if (testingSaved) {
        recordUserByokError(qUid, testErr?.code || 'BYOK_TEST_FAILED');
        attachByokRecoveryMeta(testErr, { uid: qUid, kind: 'aiChats', maskedKey: maskGeminiApiKey(keyToTest) });
      }
      throw testErr;
    }
    if (testingSaved) {
      clearUserByokError(qUid, check.verifiedAt);
    }
    const byok = getUserByokMeta(qUid);
    const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });
    res.json({
      ok: true,
      testedMaskedKey: maskGeminiApiKey(keyToTest),
      testedSaved: testingSaved,
      verifiedAt: check.verifiedAt,
      model: check.model,
      byok,
      quota,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/player/byok', async (req, res, next) => {
  try {
    const locale = resolveRequestLocale(req);
    const auth = await requirePlayerAuth(req);
    if (auth.mustChangePassword) {
      throw createError(tServer(locale, 'mustChangePassword'), 403);
    }
    checkAiRateLimit(req, locale);
    const qUid = resolveUserQuotaKey(auth);
    const validKey = validateGeminiApiKeyFormat(req.body?.apiKey, locale);
    const check = await verifyGeminiApiKeyLive(validKey, locale);
    const byok = saveUserByokSecret(qUid, validKey, {
      lastTestOk: true,
      lastTestedAt: check.verifiedAt,
    });
    const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: true });
    res.json({
      ok: true,
      verifiedAt: check.verifiedAt,
      byok,
      quota,
    });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/player/byok', async (req, res, next) => {
  try {
    const locale = resolveRequestLocale(req);
    const auth = await requirePlayerAuth(req);
    if (auth.mustChangePassword) {
      throw createError(tServer(locale, 'mustChangePassword'), 403);
    }
    const qUid = resolveUserQuotaKey(auth);
    const byok = removeUserByokSecret(qUid);
    const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: false });
    res.json({ ok: true, byok, quota });
  } catch (err) {
    next(err);
  }
});

app.post('/api/player/logout', (req, res, next) => {
  try {
    verifyOriginOrAjaxForCookie(req);
    clearPlayerSessionCookie(res, req);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.get('/api/player/personal-summary', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    if (auth.role === 'public_user' || !auth.isLobbyMember) {
      return res.json({
        ok: true,
        playerId: auth.player.id,
        enabled: false,
        updatedAt: '',
        summary: null,
        isolated: true,
      });
    }
    const result = await loadPersonalSummaryForPlayer(auth.player.id);
    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

async function handleRankBenchmarkRequest(req, res, next) {
  try {
    const locale = resolveRequestLocale(req);
    const auth = await requirePlayerAuth(req);
    if (auth.mustChangePassword) {
      throw createError(tServer(locale, 'mustChangePassword'), 403);
    }

    const payload = req.body && typeof req.body === 'object' ? req.body : {};
    const rawCalib = payload.playerCalibration && typeof payload.playerCalibration === 'object'
      ? payload.playerCalibration
      : {
          rankSystem: payload.rankSystem,
          rankLabel: payload.rankLabel,
          rankTierId: payload.rankTierId,
          mainRole: payload.mainRole,
          preferredMaps: payload.preferredMaps,
          onboardingCompleted: true,
        };
    const calibration = sanitizePlayerCalibrationContext(rawCalib) || rawCalib;
    const mapFilterName = clean(payload.mapName, 40);
    const personalMatchesAll = sanitizePersonalMatchesInput(payload.personalMatches);
    const mapNorm = normMatchToken(mapFilterName);
    const scopedPersonal = personalMatchesAll.filter((m) => !mapNorm || normMatchToken(m.mapName) === mapNorm);

    const personalProfile = scopedPersonal.length
      ? computePersonalTacticalProfile(auth.player, scopedPersonal, '', locale)
      : null;

    let sanitizedStatsSummary = null;
    if (!personalProfile && payload.statsSummary && typeof payload.statsSummary === 'object') {
      const s = payload.statsSummary;
      const g = Math.max(0, Math.min(10000, Math.round(Number(s.games) || 0)));
      if (g > 0) {
        sanitizedStatsSummary = {
          games: g,
          adrAvg: s.adrAvg != null && Number.isFinite(Number(s.adrAvg)) ? Math.max(0, Number(s.adrAvg)) : null,
          kd: s.kd != null && Number.isFinite(Number(s.kd)) ? Math.max(0, Number(s.kd)) : null,
          hsPct: s.hsPct != null && Number.isFinite(Number(s.hsPct)) ? Math.max(0, Math.min(100, Number(s.hsPct))) : null,
          udPerGame: s.udPerGame != null && Number.isFinite(Number(s.udPerGame)) ? Math.max(0, Number(s.udPerGame)) : null,
        };
      }
    }

    let sanitizedDemoMetrics = null;
    if (payload.demoMetrics && typeof payload.demoMetrics === 'object') {
      const d = payload.demoMetrics;
      const validDemos = Math.max(0, Math.min(500, Math.round(Number(d.validDemoMatches ?? d.validDemosCount ?? 0) || 0)));
      const optNum = (v, max = 100) => (
        v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v))
          ? Math.max(0, Math.min(max, Number(v)))
          : null
      );
      sanitizedDemoMetrics = {
        validDemoMatches: validDemos,
        kastPct: optNum(d.kastPct ?? d.kast_pct, 100),
        openingKills: optNum(d.openingKills, 10000),
        openingDeaths: optNum(d.openingDeaths, 10000),
        openingAttempts: optNum(d.openingAttempts, 20000),
        openingWinPct: optNum(d.openingWinPct ?? d.opening_duel_win_pct, 100),
        earlyDeathsUnder20s: optNum(d.earlyDeathsUnder20s, 10000),
        earlyDeathDeathsTotal: optNum(d.earlyDeathDeathsTotal ?? d.deathsTotal, 10000),
        earlyDeathPct: optNum(d.earlyDeathPct ?? d.early_death_pct, 100),
        deathsTotal: optNum(d.deathsTotal, 10000),
        deathsTraded: optNum(d.deathsTraded, 10000),
        untradedDeathPct: optNum(d.untradedDeathPct ?? d.untraded_death_pct, 100),
        clutchesWon: optNum(d.clutchesWon, 5000),
        clutchesFaced: optNum(d.clutchesFaced, 5000),
        clutchWinPct: optNum(d.clutchWinPct ?? d.clutch_win_pct, 100),
      };
    }

    let demoSummary = null;
    const personalDriveToken = clean(payload.personalDriveToken, 4096);
    if (!sanitizedDemoMetrics && personalProfile && personalDriveToken && scopedPersonal.some((m) => isValidDriveFileId(m?.demoArchive?.overviewFileId))) {
      try {
        const reqLocalCache = new Map();
        demoSummary = await extractPersonalDemoTacticalSummary(auth.player, scopedPersonal, personalDriveToken, reqLocalCache, locale);
      } catch {}
    }

    const rankBenchmark = computeRankBenchmarkComparison({
      calibration,
      personalMatches: scopedPersonal.length ? scopedPersonal : null,
      statsSummary: personalProfile?.statsSummary || sanitizedStatsSummary,
      demoMetrics: sanitizedDemoMetrics,
      demoSummary,
      locale,
    });

    res.json({ ok: true, rankBenchmark });
  } catch (err) {
    next(err);
  }
}

app.post('/api/player/rank-benchmark', handleRankBenchmarkRequest);
app.post('/api/personal/rank-benchmark', handleRankBenchmarkRequest);

function sanitizeSideSplitsByMapInput(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  const entries = Object.entries(raw).slice(0, 16);
  for (const [k, v] of entries) {
    if (!v || typeof v !== 'object') continue;
    const cleanKey = clean(k, 40);
    if (!cleanKey) continue;
    const demosCount = Math.max(0, Math.min(500, Math.round(Number(v.demosCount) || 0)));
    if (demosCount <= 0) continue;
    const capInt = (x, max = 50000) => Math.max(0, Math.min(max, Math.round(Number(x) || 0)));
    const optCapInt = (x, max = 50000) => (
      x !== null && x !== undefined && x !== '' && Number.isFinite(Number(x))
        ? Math.max(0, Math.min(max, Math.round(Number(x))))
        : null
    );
    out[cleanKey] = {
      demosCount,
      ctRounds: capInt(v.ctRounds),
      ctWins: optCapInt(v.ctWins),
      ctKills: capInt(v.ctKills),
      ctDeaths: capInt(v.ctDeaths),
      ctDmg: capInt(v.ctDmg, 2000000),
      tRounds: capInt(v.tRounds),
      tWins: optCapInt(v.tWins),
      tKills: capInt(v.tKills),
      tDeaths: capInt(v.tDeaths),
      tDmg: capInt(v.tDmg, 2000000),
    };
  }
  return Object.keys(out).length ? out : null;
}

async function handlePersonalMapAdviceRequest(req, res, next) {
  try {
    const locale = resolveRequestLocale(req);
    const auth = await requirePlayerAuth(req);
    if (auth.mustChangePassword) {
      throw createError(tServer(locale, 'mustChangePassword'), 403);
    }

    const payload = req.body && typeof req.body === 'object' ? req.body : {};
    const personalMatches = sanitizePersonalMatchesInput(payload.personalMatches);
    const mode = personalMapAdviceEngine.normalizeModeFilter(payload.mode);
    const rawCalib = payload.playerCalibration && typeof payload.playerCalibration === 'object'
      ? payload.playerCalibration
      : null;
    const calibration = rawCalib ? (sanitizePlayerCalibrationContext(rawCalib) || rawCalib) : null;
    const precomputedSideSplitsByMap = sanitizeSideSplitsByMapInput(payload.sideSplitsByMap);

    const mapAdvice = personalMapAdviceEngine.computePersonalMapPickBanAdvice({
      matches: personalMatches,
      mode,
      calibration,
      precomputedSideSplitsByMap,
      playerIdentity: {
        name: auth.player?.name || '',
        steamId: auth.player?.steamId || auth.player?.steamId64 || '',
      },
      locale,
    });

    res.json({ ok: true, mapAdvice });
  } catch (err) {
    next(err);
  }
}

app.post('/api/personal/map-advice', handlePersonalMapAdviceRequest);
app.post('/api/player/map-advice', handlePersonalMapAdviceRequest);

app.post('/api/player/personal-summary', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    if (auth.role === 'public_user' || !auth.isLobbyMember) {
      throw createError(tServer(auth.locale, 'publicLobbyForbidden'), 403);
    }
    if (auth.mustChangePassword) {
      throw createError('لطفاً ابتدا رمز عبور موقت خود را تغییر دهید.', 403);
    }
    const payload = req.body || {};
    if (typeof payload.enabled !== 'boolean') {
      throw createError('وضعیت نمایش عمومی (enabled) باید مشخص شود.', 400);
    }
    const result = await savePersonalSummaryForPlayer(auth.player.id, {
      enabled: payload.enabled,
      summary: payload.summary,
      clear: Boolean(payload.clear),
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

app.get('/api/player/goal', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    const result = await loadPlayerGoalForPlayer(auth.player.id, auth.locale);
    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

app.post('/api/player/goal', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    if (auth.mustChangePassword) {
      throw createError(tServer(auth.locale, 'mustChangePassword'), 403);
    }
    const payload = req.body?.goal !== undefined ? req.body.goal : (req.body || {});
    const result = await savePlayerGoalForPlayer(auth.player.id, payload, auth.locale);
    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/player/goal', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    if (auth.mustChangePassword) {
      throw createError(tServer(auth.locale, 'mustChangePassword'), 403);
    }
    const result = await savePlayerGoalForPlayer(auth.player.id, { clear: true }, auth.locale);
    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

app.post('/api/player/goal/evaluate', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    const locale = auth.locale || resolveRequestLocale(req);
    if (auth.mustChangePassword) {
      throw createError(tServer(locale, 'mustChangePassword'), 403);
    }
    const loaded = await loadPlayerGoalForPlayer(auth.player.id, locale);
    const goal = loaded?.goal;
    if (!goal || !goal.text) {
      return res.json({ ok: true, evaluated: false, skipReason: 'no_active_goal', goal: null });
    }
    if (goal.source === 'group') {
      return res.json({ ok: true, evaluated: false, skipReason: 'source_mismatch', goal });
    }
    if (goal.metricKey === 'custom') {
      return res.json({ ok: true, evaluated: false, skipReason: 'custom_metric', goal });
    }

    const matchBody = req.body?.match && typeof req.body.match === 'object' ? req.body.match : {};
    const matchKey = clean(matchBody.id || req.body?.matchId || '', 120);
    const mapLabel = clean(matchBody.mapName || '', 40);
    const rawStats = matchBody.stats && typeof matchBody.stats === 'object' ? matchBody.stats : {};
    const sanitizedStats = {
      kills: rawStats.kills != null ? num(rawStats.kills) : null,
      deaths: rawStats.deaths != null ? num(rawStats.deaths) : null,
      assists: rawStats.assists != null ? num(rawStats.assists) : null,
      hs: rawStats.hs != null ? Math.min(100, num(rawStats.hs)) : null,
      hsPct: rawStats.hsPct != null ? Math.min(100, num(rawStats.hsPct)) : null,
      adr: rawStats.adr != null ? num(rawStats.adr) : null,
      ef: rawStats.ef != null ? num(rawStats.ef) : null,
      ud: rawStats.ud != null ? num(rawStats.ud) : null,
    };

    let primaryDoc = null;
    let secondaryDoc = null;
    let reportDoc = null;
    const rawJobId = String(req.body?.demoJobId || '').trim();
    if (rawJobId) {
      const jobId = validateDemoJobId(rawJobId);
      const job = await getOrRestoreDemoJob(jobId);
      if (job && job.status === 'ready') {
        assertDemoJobAccess(job, auth);
        const primaryPath = job.overviewPath || job.matchPath;
        const secondaryPath = job.deepPath || job.rawPath;
        if (primaryPath && isPathInsideDir(primaryPath, job.dir)) {
          primaryDoc = safeJson(await fs.promises.readFile(primaryPath, 'utf8').catch(() => ''), null);
        }
        if (secondaryPath && isPathInsideDir(secondaryPath, job.dir)) {
          secondaryDoc = safeJson(await fs.promises.readFile(secondaryPath, 'utf8').catch(() => ''), null);
        }
        if (job.reportPath && isPathInsideDir(job.reportPath, job.dir)) {
          reportDoc = safeJson(await fs.promises.readFile(job.reportPath, 'utf8').catch(() => ''), null);
        }
      }
    } else if (matchBody.demoArchive?.overviewFileId && isValidDriveFileId(matchBody.demoArchive.overviewFileId)) {
      const driveToken = extractPersonalDriveAccessToken(req);
      if (driveToken) {
        const reqCache = new Map();
        primaryDoc = await downloadPersonalDriveJsonFile(driveToken, matchBody.demoArchive.overviewFileId, reqCache).catch(() => null);
        if (primaryDoc) {
          const isOv = primaryDoc.contract === 'cs2-ai-overview';
          const [sec, rep] = await Promise.all([
            isOv && isValidDriveFileId(matchBody.demoArchive.deepFileId)
              ? downloadPersonalDriveJsonFile(driveToken, matchBody.demoArchive.deepFileId, reqCache).catch(() => null)
              : Promise.resolve(null),
            isValidDriveFileId(matchBody.demoArchive.reportFileId)
              ? downloadPersonalDriveJsonFile(driveToken, matchBody.demoArchive.reportFileId, reqCache).catch(() => null)
              : Promise.resolve(null),
          ]);
          if (isOv && sec && !verifyAiPairConsistency(primaryDoc, sec).ok) {
            primaryDoc = null;
          } else {
            secondaryDoc = sec;
            reportDoc = rep;
          }
        }
      }
    }

    let pm = null;
    if (primaryDoc) {
      try {
        const insights = computeDossierCoachingInsights(primaryDoc, [auth.player], [], '', secondaryDoc, reportDoc, locale);
        pm = resolvePersonalMetricsFromInsights(
          insights,
          primaryDoc,
          { ...auth.player, steamPlayerName: clean(req.body?.steamPlayerName || matchBody.steamPlayerName || '', 60) },
          { stats: sanitizedStats },
          reportDoc
        );
      } catch {
        pm = null;
      }
    }

    const effectiveMatchSource = (primaryDoc || matchBody.source === 'demo') ? 'demo' : 'personal';
    const evalOut = evaluateSingleGoalAgainstMatch({
      goal,
      matchKey,
      mapLabel,
      playerStatRow: sanitizedStats,
      playerCoachingMetrics: pm,
      matchSource: effectiveMatchSource,
      locale,
    });

    if (!evalOut.evaluated || !evalOut.evaluation) {
      return res.json({ ok: true, evaluated: false, skipReason: evalOut.skipReason || 'metric_unavailable', goal });
    }

    const saved = await savePlayerGoalForPlayer(auth.player.id, {
      ...goal,
      evaluation: evalOut.evaluation,
    }, locale);
    res.json({ ok: true, evaluated: true, goal: saved.goal, evaluation: evalOut.evaluation });
  } catch (err) {
    next(err);
  }
});

app.post('/api/player/change-password', async (req, res, next) => {
  try {
    checkAuthRateLimit(req);
    const auth = await requirePlayerAuth(req);
    if (auth.authType === 'firebase' || auth.role === 'public_user' || !auth.isLobbyMember) {
      throw createError(tServer(auth.locale, 'publicLobbyForbidden'), 403);
    }
    const currentPassword = String(req.body?.currentPassword ?? '');
    const newPassword = String(req.body?.newPassword ?? '');
    const confirmPassword = String(req.body?.confirmPassword ?? '');

    if (!newPassword || newPassword.length < 4 || newPassword.length > 128) {
      throw createError('رمز عبور جدید باید بین ۴ تا ۱۲۸ کاراکتر باشد.', 400);
    }
    if (newPassword !== confirmPassword) {
      throw createError('تکرار رمز عبور جدید با رمز عبور جدید مطابقت ندارد.', 400);
    }

    await persistPlayerPasswordUpdate({
      playerId: auth.player.id,
      currentPassword,
      newPassword,
    });

    const remember = Boolean(auth.remember);
    const token = signPlayerToken(auth.player.id, { remember });
    setPlayerSessionCookie(res, req, token, { remember });
    res.json({
      ok: true,
      token,
      remember,
      player: {
        id: String(auth.player.id),
        name: clean(auth.player.name, 60),
        teamId: String(auth.player.teamId || ''),
        image: String(auth.player.image || ''),
        username: auth.player.username || '',
        mustChangePassword: false,
      },
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/player/update-profile', async (req, res, next) => {
  try {
    const auth = await requirePlayerAuth(req);
    if (auth.role === 'public_user' || !auth.isLobbyMember || isSyntheticPublicUserId(auth.player?.id)) {
      throw createError(tServer(auth.locale, 'publicLobbyForbidden'), 403);
    }
    if (auth.mustChangePassword) {
      throw createError('لطفاً ابتدا رمز عبور موقت خود را تغییر دهید.', 403);
    }
    const targetPlayerId = String(auth.player.id);
    const name = clean(req.body?.name, 60);
    if (!name || name.length < 2) {
      throw createError('نام بازیکن باید حداقل ۲ کاراکتر باشد.', 400);
    }
    const removeImage = Boolean(req.body?.removeImage);
    const rawImage = typeof req.body?.image === 'string' ? req.body.image.trim() : '';
    if (rawImage) {
      if (!/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(rawImage)) {
        throw createError('فرمت تصویر نامعتبر است. لطفاً فایل PNG، JPG یا WebP انتخاب کنید.', 400);
      }
      if (rawImage.length > 4_000_000) {
        throw createError('حجم تصویر انتخاب‌شده زیاد است؛ لطفاً تصویر کوچک‌تری انتخاب کنید.', 413);
      }
    }

    const token = await getServiceAccessToken();
    let updatedImage = String(auth.player.image || '');
    if (token) {
      await ensureSheetsBootstrapped(token);
      const rowsRes = await sheetsFetch(token, `/values/${encodeURIComponent('Players!A:E')}`);
      const rows = rowsRes.values || [];
      let foundRowIndex = -1;
      for (let i = 1; i < rows.length; i++) {
        if (String(rows[i][0] || '') === targetPlayerId) {
          foundRowIndex = i;
          break;
        }
      }
      if (foundRowIndex < 0) {
        throw createError('اطلاعات بازیکن یافت نشد.', 404);
      }
      const existingRow = rows[foundRowIndex];
      if (removeImage) {
        updatedImage = '';
      } else if (rawImage) {
        updatedImage = await uploadImageToDrive(token, rawImage);
      } else {
        updatedImage = String(existingRow[3] || '');
      }
      const rowNum = foundRowIndex + 1;
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent(`Players!A${rowNum}:E${rowNum}`)}?valueInputOption=RAW`,
        {
          method: 'PUT',
          body: JSON.stringify({
            values: [[targetPlayerId, name, String(existingRow[2] || ''), updatedImage, String(existingRow[4] || new Date().toISOString())]],
          }),
        }
      );
    } else {
      const idx = memoryStore.players.findIndex((p) => String(p.id) === targetPlayerId);
      if (idx < 0) {
        throw createError('اطلاعات بازیکن یافت نشد.', 404);
      }
      if (removeImage) {
        updatedImage = '';
      } else if (rawImage) {
        updatedImage = rawImage;
      } else {
        updatedImage = String(memoryStore.players[idx].image || '');
      }
      memoryStore.players[idx] = {
        ...memoryStore.players[idx],
        name,
        image: updatedImage,
      };
    }

    const freshData = await loadCurrentAppData();
    const updatedPlayer = (freshData.players || []).find((p) => String(p.id) === targetPlayerId) || {
      id: targetPlayerId,
      name,
      teamId: String(auth.player.teamId || ''),
      image: updatedImage,
      username: auth.player.username || '',
    };

    res.json({
      ok: true,
      player: {
        id: String(updatedPlayer.id),
        name: clean(updatedPlayer.name, 60),
        teamId: String(updatedPlayer.teamId || ''),
        image: String(updatedPlayer.image || ''),
        username: updatedPlayer.username || auth.player.username || '',
        mustChangePassword: false,
      },
      data: freshData,
    });
  } catch (err) {
    next(err);
  }
});

function normalizeResponseStyle(raw) {
  const s = clean(raw || 'coach', 16).toLowerCase();
  return s === 'simple' ? 'simple' : 'coach';
}

function buildResponseStyleInstruction(responseStyle, locale = 'fa') {
  const norm = normalizeServerLocale(locale) || 'fa';
  const langMeta = getServerLocaleMeta(norm);
  if (norm === 'fa') {
    if (responseStyle === 'simple') {
      return [
        'TERMINOLOGY MODE = SIMPLE (ساده):',
        '- Use clear, everyday Persian accessible to a newer CS2 player. Avoid raw tick numbers, formulas, and heavy jargon unless briefly translated in plain words (e.g., explain trade as «انتقام گرفتن سریع از کیلِ هم‌تیمی» or ADR as «میانگین دمیج در هر راند»).',
        '- IMPORTANT: `simple` adjusts terminology depth ONLY — do NOT force shorter or longer answers; match length naturally to the question itself.',
      ].join('\n');
    }
    return [
      'TERMINOLOGY MODE = COACH (تخصصی):',
      '- Use crisp, technical Tier-1 CS2 coaching Persian (exact terms like KAST, opening duel, trade window, anti-eco, post-plant, CT/T side split, buy tier, map callout) and exact denominators/sample sizes when present.',
      '- IMPORTANT: `coach` adjusts terminology depth ONLY — match length and depth naturally to the question itself; never pad a quick numeric question with filler.',
    ].join('\n');
  }

  if (responseStyle === 'simple') {
    return [
      `TERMINOLOGY MODE = SIMPLE (${langMeta.languageName}):`,
      `- Use clear, everyday ${langMeta.languageName} accessible to a newer CS2 player. Avoid raw tick numbers, formulas, and heavy jargon unless briefly translated in plain words (e.g., explain trade as "quickly avenging a teammate's death" or ADR as "average damage per round").`,
      '- IMPORTANT: `simple` adjusts terminology depth ONLY — do NOT force shorter or longer answers; match length naturally to the question itself.',
    ].join('\n');
  }
  return [
    `TERMINOLOGY MODE = COACH (${langMeta.languageName}):`,
    `- Use crisp, technical Tier-1 CS2 coaching ${langMeta.languageName} (exact terms like KAST, opening duel, trade window, anti-eco, post-plant, CT/T side split, buy tier, map callout) and exact denominators/sample sizes when present.`,
    '- IMPORTANT: `coach` adjusts terminology depth ONLY — match length and depth naturally to the question itself; never pad a quick numeric question with filler.',
  ].join('\n');
}

function buildAdaptiveChatPolicyInstructions(locale = 'fa', dataSource = 'group') {
  const norm = normalizeServerLocale(locale) || 'fa';
  const langMeta = getServerLocaleMeta(norm);
  const isPersonalOnly = dataSource === 'personal';
  if (norm === 'fa') {
    return [
      '۰. تشخیص خودکار نیت سؤال، قالب آزاد و طول تطبیقی (ممنوعیت قالب ثابت):',
      '- هیچ قالب ثابت، تعداد بولت اجباری یا شابلون تکراری (مثل کارت + ۳ نکته + ۱ تمرین) برای همهٔ سؤال‌ها ندارید. طول پاسخ (کوتاه ۱–۲ خطی تا تحلیل عمیق) را صرفاً بر اساس نیت واقعی سؤال و پیوستگی مکالمه تعیین کنید:',
      '  • سؤال سریع/عددی (مثلاً «چند تا هدشات زدم؟»): ۱ تا ۲ خط متن ساده + عدد دقیق و منبع. بدون تیتر، جدول یا توصیهٔ تمرینی اضافه.',
      isPersonalOnly
        ? '  • مقایسه (مثلاً «CT بهترم یا T؟» یا «اینفرنو بهترم یا میراژ؟»): جدول/مقایسهٔ کوتاه و شفاف + ۱ جمله جمع‌بندی.'
        : '  • مقایسه (مثلاً «CT بهترم یا T؟» یا «لابی ۵v۵ یا استیم شخصی؟»): جدول/مقایسهٔ کوتاه و شفاف + ۱ جمله جمع‌بندی.',
      '  • بررسی یک راند خاص (مثلاً «راند ۱۴ چی شد؟»): تایم‌لاین کوتاه چندخطی (خرید ← درگیری ← چرخش ← پایان). بدون تحلیل کل مسابقه.',
      '  • چرایی/عیب‌یابی (مثلاً «چرا انقدر مردم؟»): علت اصلی مستند در خط اول + ۲ تا ۳ شاهد عددی واقعی (راند/سلاح/منطقه مپ) + حداکثر ۱ اصلاح مشخص در صورت ارتباط.',
      '  • درخواست تمرین/بهبود: ۱ تا ۳ تمرین عملی با موقعیت اجرا و معیار سنجش. بدون کپی کردن کل اسکوربورد.',
      '  • تصمیم‌گیری/تاکتیک (مثلاً «کدوم مپ رو پیک بدیم؟»): پیشنهاد مستقیم در خط اول + دلیل عددی + ریسک یا جایگزین.',
      '  • خلاصه/روایت بازی: متن روان و گزارشگرگونه + ۱ تا ۲ لحظهٔ کلیدی.',
      '  • سؤال باز/مبهم (مثلاً «بازیم چطور بود؟» یا «چه خبر؟»): به‌جای مقالهٔ بلند از تمام زاویه‌ها، مستقیماً با **مهم‌ترین نکتهٔ واقعی** شروع کنید.',
      '- قانون اولویت‌بندی «مهم‌ترین نکته» در سؤال‌های باز:',
      isPersonalOnly
        ? [
            '  (۱) تغییر محسوس نسبت به خط پایهٔ خود بازیکن (`trends`، اختلاف شدید CT/T در `side_splits`) یا قوی‌ترین برتری/شکاف در `personalSteamWorkspace.rankBenchmark` (`currentTierLabel` در برابر `nextTierLabel`).',
            '  (۲) اهرم اثرگذار روی نتیجهٔ مسابقه (باخت راندهای `5v4`، `anti_eco_loss`، کلاچ یا راندهای `turning_points`)، مزیت پیک/بن در `mapPickBanAdvice` یا نقاط داغ مرگ تکراری در `radarHotspots`.',
            '  (۳) کفایت و اطمینان داده (هرگز روی نمونهٔ کوچک یا `insufficient_data` حکم کلی ندهید؛ اگر دمو نیست از آمار اسکوربورد انتخاب کنید).',
          ].join('\n')
        : [
            '  (۱) ناهنجاری یا تغییر محسوس نسبت به خود بازیکن (مثلاً افت/بهبود در `trends`، اختلاف شدید CT/T در `side_splits` یا تفاوت `dualSourceComparison`).',
            '  (۲) اهرم اثرگذار روی نتیجهٔ مسابقه (باخت راندهای `5v4`، `anti_eco_loss`، کلاچ یا راندهای `turning_points`).',
            '  (۳) کفایت و اطمینان داده (هرگز روی نمونهٔ کوچک حکم کلی ندهید؛ اگر دمو نیست از آمار اسکوربورد انتخاب کنید).',
          ].join('\n'),
      '- پیوستگی مکالمه و منع تکرار: اگر تاریخچهٔ گفت‌وگو دربارهٔ یک مسابقه، راند یا موضوع مشخص است و سؤال بعدی کوتاه است (مثلاً «چرا باختیم؟» یا «بیشتر بگو»)، همان زمینهٔ فعال را حفظ کنید. آمار، جمله یا توصیه‌ای را که در پیام‌های قبلی گفته‌اید دوباره تکرار نکنید و مستقیم وارد زاویهٔ جدید شوید.',
    ].join('\n');
  }

  return [
    `0. Intent Detection, Flexible Format, and Adaptive Length (Write exclusively in natural ${langMeta.languageName}; no rigid templates):`,
    '- Never force a fixed template, bullet quota, or repetitive layout across all questions. Match response length (1–2 direct lines up to deep tactical breakdown) strictly to real user intent and conversation context:',
    '  * Quick factual/numeric question (e.g., "How many headshots did I get?"): 1–2 plain lines with the exact number and source. No extra headings, tables, or drills.',
    isPersonalOnly
      ? '  * Comparison (e.g., "Am I better on CT or T?" or "Inferno vs Mirage?"): compact, clear comparison table + 1 summary sentence.'
      : '  * Comparison (e.g., "Am I better on CT or T?" or "5v5 lobby vs personal Steam?"): compact, clear comparison table + 1 summary sentence.',
    '  * Single round breakdown (e.g., "What happened in round 14?"): short chronological timeline (buy -> duel -> rotation -> end). Do not summarize the whole match.',
    '  * Why/diagnosis (e.g., "Why did I die so much?"): lead with the primary documented cause + 2–3 exact numeric pieces of evidence (round/weapon/map area) + at most 1 concrete fix if relevant.',
    '  * Practice/improvement request: 1–3 actionable drills with execution context and measurable target. Do not copy the entire scoreboard.',
    '  * Tactical/pick-ban decision (e.g., "Which map should we pick?"): direct recommendation in line 1 + numeric reason + risk or alternative.',
    '  * Match recap/narrative: smooth, broadcast-style summary + 1–2 decisive moments.',
    '  * Open/broad question (e.g., "How did I play?"): instead of writing a long essay covering every angle, start immediately with the SINGLE highest-signal insight.',
    isPersonalOnly
      ? [
          '  * Priority order for "highest-signal insight" in `solo_pro` open questions:',
          '    (1) Personal baseline shifts or CT/T contrast (`trends`, `side_splits`), OR top rank benchmark gap/strength in `personalSteamWorkspace.rankBenchmark` (`currentTierLabel` vs `nextTierLabel`).',
          '    (2) High-leverage round swing (`5v4`, `anti_eco_loss`, clutches, `turning_points`), Premier/FACEIT veto edge in `mapPickBanAdvice`, or recurring death hotspots in `radarHotspots`.',
          '    (3) Sample sufficiency & confidence (never generalize from tiny or `insufficient_data` samples; if no demo is attached, rely on recorded scoreboard stats).',
        ].join('\n')
      : [
          '  * Priority order for "highest-signal insight" on open questions:',
          '    (1) Notable shift or anomaly relative to the player’s own baseline (`trends`, sharp CT/T contrast in `side_splits`, or `dualSourceComparison`).',
          '    (2) High-leverage round swing affecting match outcome (`5v4` losses, `anti_eco_loss`, clutches, or `turning_points`).',
          '    (3) Sample sufficiency & confidence (never generalize from tiny samples; if no demo is attached, use scoreboard stats).',
        ].join('\n'),
    '- Conversation continuity & anti-repetition: if prior chat turns focus on a specific match, round, or topic and the follow-up is short ("Why did we lose?", "Tell me more"), keep that active context. Never repeat stats, phrasing, or drills already stated in prior assistant turns — move straight into a new angle.',
  ].join('\n');
}

const VALID_RESPONSE_SHAPES = new Set(['text', 'comparison', 'timeline', 'plan', 'recap']);
const VALID_FOLLOWUP_REQUIRES = new Set([
  'any',
  'group_matches',
  'personal_matches',
  'dual_source',
  'demo',
  'turning_points',
  'economy',
  'clutches',
  'side_splits',
  'lobby_analysis',
  'trends',
  'rank_benchmark',
  'map_advice',
  'radar_hotspots',
]);

function normalizeResponseShape(raw) {
  const s = clean(raw || 'text', 24).toLowerCase();
  return VALID_RESPONSE_SHAPES.has(s) ? s : 'text';
}

function buildChatAvailableDataFlags(contextObj = {}) {
  const isSoloPro = contextObj?.coachingMode === 'solo_pro' || contextObj?.dataSource === 'personal';
  const demoCoaching = contextObj?.scopedMatchDemoCoaching || null;
  const hasScopedDemo = Boolean(demoCoaching);
  const hasAnyArchive = Array.isArray(contextObj?.demoArchives) && contextObj.demoArchives.length > 0;
  const qStatus = demoCoaching?.quality_status || demoCoaching?.quality?.status || '';
  const demoReliable = Boolean(
    hasScopedDemo && (demoCoaching?.round_derived_metrics_reliable === true || qStatus === 'valid')
  );
  const groupMatchesCount = isSoloPro ? 0 : num(contextObj?.siteStatsTotals?.totalMatches);
  const personalMatchesCount = num(contextObj?.personalSteamWorkspace?.totalPersonalMatches);
  const dualStatus = isSoloPro ? '' : (contextObj?.dualSourceComparison?.status || '');
  const groupTrendsOk = !isSoloPro && contextObj?.currentPlayerGroup?.trends?.status && contextObj.currentPlayerGroup.trends.status !== 'insufficient_data';
  const personalTrendsOk = contextObj?.personalSteamWorkspace?.trends?.status && contextObj.personalSteamWorkspace.trends.status !== 'insufficient_data';
  const lobbyOk = !isSoloPro && contextObj?.lobbyState?.lobbyAnalysis?.status && contextObj.lobbyState.lobbyAnalysis.status !== 'insufficient_data';
  const teamsReport = Array.isArray(demoCoaching?.teams_tactical_report) ? demoCoaching.teams_tactical_report : [];

  const rankBench = contextObj?.personalSteamWorkspace?.rankBenchmark || null;
  const hasRankBenchmark = Boolean(rankBench && Array.isArray(rankBench.metrics) && rankBench.metrics.some((m) => m?.status !== 'insufficient_data'));
  const mapAdvice = contextObj?.personalSteamWorkspace?.mapPickBanAdvice || null;
  const hasMapAdvice = Boolean(mapAdvice && Array.isArray(mapAdvice.rankedMaps) && mapAdvice.rankedMaps.length > 0);
  const rh = contextObj?.personalSteamWorkspace?.radarHotspots || null;
  const hasRadarHotspots = Boolean(
    contextObj?.activeScope?.radarFocus ||
    (rh && (rh.topDeathZones?.length || rh.topKillZones?.length || rh.topPlantZones?.length)) ||
    demoCoaching?.focused_player_coaching?.callouts?.deathHotspots?.length ||
    demoCoaching?.focused_player_coaching?.callouts?.killHotspots?.length ||
    demoCoaching?.map_callouts_overview?.top_match_death_areas?.length
  );

  const hasTurningPoints = Boolean(
    hasScopedDemo && Array.isArray(demoCoaching?.turning_points) && demoCoaching.turning_points.length > 0
  );
  const econObj = demoCoaching?.economy_overview || demoCoaching?.economy_breakdown || null;
  const covEconStatus = demoCoaching?.data_coverage_and_limits?.economy_status || demoCoaching?.coverage?.economy?.status || '';
  const hasEconomy = Boolean(
    hasScopedDemo && (
      (econObj && econObj.status && econObj.status !== 'unavailable') ||
      (covEconStatus === 'available' || covEconStatus === 'partial') ||
      teamsReport.some((t) => t?.economySummary && t.economySummary.status !== 'unavailable')
    )
  );
  const tacObj = demoCoaching?.tactical_overview || demoCoaching?.tactical_metrics || null;
  const hasClutches = Boolean(
    demoReliable && (
      (tacObj && tacObj.status && tacObj.status !== 'unavailable') ||
      teamsReport.some((t) => t?.tacticalSummary?.clutches && t.tacticalSummary.clutches.status !== 'unavailable')
    )
  );
  const fpc = demoCoaching?.focused_player_coaching || null;
  const hasSideSplits = Boolean(
    (demoReliable && (
      fpc?.side_splits ||
      (fpc?.ct && fpc?.t) ||
      teamsReport.some((t) => Boolean(t?.sideSplitsV2 || (t?.ctSide && t?.tSide))) ||
      demoCoaching?.team_splits ||
      demoCoaching?.ct_vs_t_summary
    )) ||
    (contextObj?.personalSteamWorkspace?.demoSummarySnapshot?.ctSide?.rounds > 0 && contextObj?.personalSteamWorkspace?.demoSummarySnapshot?.tSide?.rounds > 0)
  );

  let dataConfidence = 'none';
  if (hasScopedDemo) {
    dataConfidence = demoReliable ? 'full_demo' : 'limited_demo';
  } else if ((hasAnyArchive && contextObj?.activeScope?.mode !== 'match') || hasRadarHotspots) {
    dataConfidence = 'limited_demo';
  } else if (groupMatchesCount > 0 || personalMatchesCount > 0) {
    dataConfidence = 'scoreboard_only';
  }

  return {
    flags: {
      any: true,
      group_matches: groupMatchesCount > 0,
      personal_matches: personalMatchesCount > 0,
      dual_source: !isSoloPro && (dualStatus === 'available' || dualStatus === 'limited'),
      demo: hasScopedDemo || hasAnyArchive || hasRadarHotspots,
      turning_points: hasTurningPoints,
      economy: hasEconomy,
      clutches: hasClutches,
      side_splits: hasSideSplits,
      lobby_analysis: !isSoloPro && Boolean(lobbyOk),
      trends: Boolean(groupTrendsOk || personalTrendsOk),
      rank_benchmark: hasRankBenchmark,
      map_advice: hasMapAdvice,
      radar_hotspots: hasRadarHotspots,
    },
    dataConfidence,
  };
}

function sanitizeAndValidateFollowUps(rawFollowUps, availableFlags = {}, suppress = false) {
  if (suppress || !Array.isArray(rawFollowUps)) return [];
  const seen = new Set();
  const out = [];
  for (const item of rawFollowUps) {
    if (out.length >= 3) break;
    if (!item || typeof item !== 'object') continue;
    const label = clean(item.label, 64);
    const prompt = clean(item.prompt || item.label, 240);
    const reqKeyRaw = clean(item.requiresData || 'any', 32).toLowerCase();
    const requiresData = VALID_FOLLOWUP_REQUIRES.has(reqKeyRaw) ? reqKeyRaw : 'any';
    if (!label || !prompt) continue;
    if (!availableFlags[requiresData]) continue;
    const norm = label.toLowerCase().replace(/\s+/g, ' ').trim();
    if (seen.has(norm)) continue;
    seen.add(norm);
    out.push({ label, prompt, requiresData });
  }
  return out;
}

function buildProactiveChatOpener(contextObj = {}, locale = 'fa') {
  const norm = normalizeServerLocale(locale || contextObj?.locale) || 'fa';
  const dc = contextObj?.scopedMatchDemoCoaching || null;
  if (dc) {
    const qStatus = dc.quality_status || dc.quality?.status || '';
    const demoReliable = Boolean(dc.round_derived_metrics_reliable === true || qStatus === 'valid');
    const tp = Array.isArray(dc.turning_points) ? dc.turning_points[0] : null;
    if (tp && tp.round_number) {
      return tServer(norm, 'chatProactiveTurningPoint', { round: tp.round_number });
    }
    const teamsReport = Array.isArray(dc.teams_tactical_report) ? dc.teams_tactical_report : [];
    const teamsAdv = teamsReport.length
      ? teamsReport.map((t) => t?.tacticalSummary).filter(Boolean)
      : (Array.isArray(dc?.tactical_metrics?.by_team) ? dc.tactical_metrics.by_team : []);
    if (demoReliable && teamsAdv.length) {
      const lostAdv = teamsAdv.find((t) => num(t?.man_advantage?.opportunities_5v4) >= 3 && num(t?.man_advantage?.wins_5v4) < num(t?.man_advantage?.opportunities_5v4));
      if (lostAdv) {
        const lostCount = num(lostAdv.man_advantage.opportunities_5v4) - num(lostAdv.man_advantage.wins_5v4);
        if (lostCount >= 2) {
          return tServer(norm, 'chatProactive5v4', { count: lostCount });
        }
      }
    }
    const econRows = teamsReport.length
      ? teamsReport.map((t) => t?.economySummary).filter(Boolean)
      : (Array.isArray(dc?.economy_breakdown?.by_team) ? dc.economy_breakdown.by_team : []);
    const antiEco = econRows.find((t) => num(t?.anti_eco_losses) >= 1) || null;
    if (antiEco) {
      return tServer(norm, 'chatProactiveAntiEco', { count: num(antiEco.anti_eco_losses) });
    }
  }

  const dualHighlight = (norm === 'fa'
    ? contextObj?.dualSourceComparison?.highlights_fa?.[0]
    : contextObj?.dualSourceComparison?.highlights?.[0])
    || contextObj?.dualSourceComparison?.highlights?.[0]
    || contextObj?.dualSourceComparison?.highlights_fa?.[0]
    || '';
  if (dualHighlight && contextObj?.dualSourceComparison?.status !== 'insufficient_data') {
    return clean(dualHighlight, 150);
  }

  const trends = contextObj?.currentPlayerGroup?.trends || contextObj?.personalSteamWorkspace?.trends || null;
  if (trends && trends.status !== 'insufficient_data' && (trends.overall_momentum_code || trends.overall_momentum)) {
    const momentumCode = trends.overall_momentum_code || (
      trends.overall_momentum === 'افت' ? 'declining'
      : trends.overall_momentum === 'بهبود' ? 'improving'
      : 'steady'
    );
    if (momentumCode === 'declining' && Array.isArray(trends.declining_metrics) && trends.declining_metrics.length) {
      return tServer(norm, 'chatProactiveTrendDecline');
    }
    if (momentumCode === 'improving' && Array.isArray(trends.improving_metrics) && trends.improving_metrics.length) {
      return tServer(norm, 'chatProactiveTrendImprove');
    }
  }

  const isSoloPro = contextObj?.coachingMode === 'solo_pro' || contextObj?.dataSource === 'personal';
  if (isSoloPro) {
    const topDeathZone = contextObj?.personalSteamWorkspace?.radarHotspots?.topDeathZones?.[0] || null;
    if (topDeathZone && topDeathZone.zone && topDeathZone.count >= 2) {
      return tServer(norm, 'chatProactiveRadarHotspot', {
        zone: topDeathZone.zone,
        map: topDeathZone.mapName || 'CS2',
        count: topDeathZone.count,
      });
    }
    const bench = contextObj?.personalSteamWorkspace?.rankBenchmark || null;
    const gapKey = bench?.summary?.biggestGapToNextTier || '';
    const gapMetric = gapKey && Array.isArray(bench?.metrics)
      ? bench.metrics.find((m) => m?.key === gapKey && m.status !== 'insufficient_data')
      : null;
    if (gapMetric) {
      const metricLabels = norm === 'fa'
        ? {
            adr: 'ADR',
            kd_ratio: 'K/D',
            headshot_pct: 'HS%',
            utility_dmg_per_game: 'آسیب یوتیلیتی',
            kast_pct: 'KAST%',
            opening_duel_win_pct: 'برد دوئل اپنینگ',
            early_death_pct: 'مرگ زودرس',
            untraded_death_pct: 'مرگ بدون ترید',
            clutch_win_pct: 'برد کلاچ',
          }
        : {
            adr: 'ADR',
            kd_ratio: 'K/D',
            headshot_pct: 'HS%',
            utility_dmg_per_game: 'Utility DMG',
            kast_pct: 'KAST%',
            opening_duel_win_pct: 'Opening Win%',
            early_death_pct: 'Early Death%',
            untraded_death_pct: 'Untraded Death%',
            clutch_win_pct: 'Clutch Win%',
          };
      const unitSuffix = gapMetric.unit === '%' ? '%' : '';
      return tServer(norm, 'chatProactiveRankGap', {
        tier: bench.nextTierLabel || bench.currentTierLabel || 'Rank',
        metric: metricLabels[gapMetric.key] || gapMetric.key,
        val: gapMetric.playerValue != null ? `${gapMetric.playerValue}${unitSuffix}` : '—',
        target: gapMetric.nextTierTarget != null ? `${gapMetric.nextTierTarget}${unitSuffix}` : (gapMetric.currentTierTarget != null ? `${gapMetric.currentTierTarget}${unitSuffix}` : '—'),
      });
    }
    const soloPick = contextObj?.personalSteamWorkspace?.mapPickBanAdvice?.firstPick || null;
    const soloWr = soloPick?.smoothedWinRatePct ?? soloPick?.winRatePct ?? null;
    if (soloPick && soloPick.games >= 2 && soloWr != null) {
      return tServer(norm, 'chatProactiveSoloPick', {
        map: soloPick.mapName,
        games: soloPick.games,
        winRate: Math.round(soloWr),
      });
    }
    return null;
  }

  const topPickA = contextObj?.lobbyState?.lobbyAnalysis?.pick_ban_recommendations?.team_a?.suggested_picks?.[0];
  if (topPickA && topPickA.games >= 3 && topPickA.win_rate_pct !== null) {
    return tServer(norm, 'chatProactiveTopPick', {
      map: topPickA.map_name,
      games: topPickA.games,
      winRate: topPickA.win_rate_pct,
    });
  }

  return null;
}

app.post('/api/ai/player-analysis', async (req, res, next) => {
  try {
    const locale = resolveRequestLocale(req);
    const localeMeta = getServerLocaleMeta(locale);
    const auth = await requirePlayerAuth(req);
    if (auth.mustChangePassword) {
      throw createError(tServer(locale, 'mustChangePassword'), 403);
    }
    checkAiRateLimit(req, locale);
    const payload = req.body || {};
    const playerId = clean(payload.playerId, 80);
    const categoryId = clean(payload.categoryId, 80);
    const mapId = clean(payload.mapId, 80);
    const rawDataSource = clean(payload.dataSource || 'group', 16).toLowerCase();
    let dataSource = ['group', 'personal', 'both'].includes(rawDataSource) ? rawDataSource : 'group';
    if (auth.role === 'public_user' || !auth.isLobbyMember) {
      if (String(playerId) !== String(auth.player.id)) {
        throw createError(tServer(locale, 'personalAnalysisOwnOnly'), 403);
      }
      dataSource = 'personal';
    }
    const coachingMode = dataSource === 'personal' ? 'solo_pro' : dataSource === 'both' ? 'dual_compare' : 'lobby_5v5';
    const responseStyle = normalizeResponseStyle(payload.responseStyle);
    const force = Boolean(payload.force);
    if (!playerId) throw createError(tServer(locale, 'playerIdRequired'), 400);

    if (dataSource !== 'group' && String(playerId) !== String(auth.player.id)) {
      throw createError(tServer(locale, 'personalAnalysisOwnOnly'), 403);
    }

    const personalMatchesAll = dataSource !== 'group' ? sanitizePersonalMatchesInput(payload.personalMatches) : [];
    const personalDriveToken = dataSource !== 'group' && typeof payload.personalDriveToken === 'string'
      ? payload.personalDriveToken.trim().slice(0, 2048)
      : '';
    const playerCalibration = sanitizePlayerCalibrationContext(payload.playerCalibration);

    const cacheKey = dataSource === 'group' && !playerCalibration ? `analysis:v5:${playerId}:${categoryId}:${mapId}:group:${responseStyle}:${locale}` : '';
    const qKeyAnalysis = resolveUserQuotaKey(auth);
    const useSiteQuotaOnce = Boolean(payload.useSiteQuotaOnce);
    const userByokAnalysis = useSiteQuotaOnce
      ? { active: false, apiKey: '', maskedKey: '' }
      : resolveUserByokForKey(qKeyAnalysis);
    if (cacheKey && !force && aiCache.has(cacheKey)) {
      return res.json({ ...aiCache.get(cacheKey), cached: true, quota: getUserQuotaSnapshot({ uid: qKeyAnalysis, byokActive: useSiteQuotaOnce ? getUserByokMeta(qKeyAnalysis).enabled : userByokAnalysis.active }) });
    }

    if (cacheKey && !force && aiInFlight.has(cacheKey)) {
      const sharedResult = await aiInFlight.get(cacheKey);
      return res.json({ ...sharedResult, cached: true, quota: getUserQuotaSnapshot({ uid: qKeyAnalysis, byokActive: useSiteQuotaOnce ? getUserByokMeta(qKeyAnalysis).enabled : userByokAnalysis.active }) });
    }

    const analysisQuotaRes = checkAndConsumeUserQuota({
      uid: qKeyAnalysis,
      kind: 'aiAnalyses',
      byokActive: userByokAnalysis.active,
      ignoreSavedByok: useSiteQuotaOnce,
      locale,
    });

    const workPromise = (async () => {
      const data = auth.data || (await loadCurrentAppData());
      const targetPlayer = (data.players || []).find((p) => String(p.id) === String(playerId)) || (String(playerId) === String(auth.player.id) ? auth.player : null);
      if (!targetPlayer) throw createError(tServer(locale, 'playerNotFound'), 404);

      const mapObj = mapId ? (data.maps || []).find((m) => String(m.id) === String(mapId)) : null;
      const mapFilterName = mapObj?.name || clean(req.body?.mapName, 40) || (dataSource === 'personal' && mapId ? clean(mapId, 40) : '');

      let groupProfile = null;
      let groupDemoSummary = null;
      let teammatesContext = [];

      if (dataSource === 'group' || dataSource === 'both') {
        try {
          groupProfile = computePlayerTacticalProfile(data, playerId, categoryId, mapId, locale);
        } catch (err) {
          if (dataSource === 'group') throw err;
        }
        if (groupProfile) {
          const scopedMatches = (data.matches || []).filter((m) => matchMatchesScope(m, categoryId, mapId, data.maps));
          groupDemoSummary = await extractDemoTacticalSummaryForPlayer(data, playerId, scopedMatches, locale);

          const teammateMap = new Map();
          scopedMatches.forEach((m) => {
            const myRow = (m.stats || []).find((s) => String(s?.playerId) === String(playerId));
            const myMatchTeam = myRow?.teamId || targetPlayer?.teamId || '';
            (m.stats || []).forEach((s) => {
              if (!s?.playerId || String(s.playerId) === String(playerId)) return;
              if (myMatchTeam && String(s.teamId) !== String(myMatchTeam)) return;
              const pid = String(s.playerId);
              const cur = teammateMap.get(pid) || {
                name: clean((data.players || []).find((p) => String(p.id) === pid)?.name || pid, 40),
                gamesTogether: 0,
                k: 0,
                d: 0,
                a: 0,
                adrSum: 0,
                ef: 0,
                ud: 0,
              };
              cur.gamesTogether += 1;
              cur.k += num(s.kills);
              cur.d += num(s.deaths);
              cur.a += num(s.assists);
              cur.adrSum += num(s.adr);
              cur.ef += num(s.ef);
              cur.ud += num(s.ud);
              teammateMap.set(pid, cur);
            });
          });
          teammatesContext = Array.from(teammateMap.values())
            .sort((a, b) => b.gamesTogether - a.gamesTogether)
            .slice(0, 6)
            .map((tm) => ({
              name: tm.name,
              gamesTogether: tm.gamesTogether,
              kd: Math.round((tm.d ? tm.k / tm.d : tm.k) * 100) / 100,
              adrAvg: tm.gamesTogether ? Math.round((tm.adrSum / tm.gamesTogether) * 10) / 10 : 0,
              efPerGame: tm.gamesTogether ? Math.round((tm.ef / tm.gamesTogether) * 10) / 10 : 0,
              udPerGame: tm.gamesTogether ? Math.round((tm.ud / tm.gamesTogether) * 10) / 10 : 0,
            }));
        }
      }

      let personalProfile = null;
      let personalDemoSummary = null;
      if (dataSource === 'personal' || dataSource === 'both') {
        personalProfile = computePersonalTacticalProfile(targetPlayer, personalMatchesAll, mapFilterName, locale);
        if (!personalProfile && dataSource === 'personal') {
          throw createError(tServer(locale, 'noPersonalMatchesFound'), 400);
        }
        if (personalProfile && personalDriveToken) {
          const mapNorm = normMatchToken(mapFilterName);
          const scopedPersonal = personalMatchesAll.filter((m) => !mapNorm || normMatchToken(m.mapName) === mapNorm);
          const reqLocalCache = new Map(); // Request-scoped only; never shared across users
          personalDemoSummary = await extractPersonalDemoTacticalSummary(targetPlayer, scopedPersonal, personalDriveToken, reqLocalCache, locale);
        }
      }

      if (!groupProfile && !personalProfile) {
        throw createError(tServer(locale, 'minOneMatchRequired'), 400);
      }

      const groupDemoClean = groupDemoSummary ? { ...groupDemoSummary } : null;
      const groupDemoTrendRecords = groupDemoClean?.demoTrendRecords || [];
      if (groupDemoClean) delete groupDemoClean.demoTrendRecords;

      const personalDemoClean = personalDemoSummary ? { ...personalDemoSummary } : null;
      const personalDemoTrendRecords = personalDemoClean?.demoTrendRecords || [];
      if (personalDemoClean) delete personalDemoClean.demoTrendRecords;

      const groupTrendsFinal = groupProfile
        ? (groupDemoTrendRecords.length
            ? computeMultiMatchTrends(groupProfile._allGamesForTrends || groupProfile.recentGames || [], {
                sourceLabel: 'group',
                windowSize: 5,
                minPerWindow: 3,
                demoRecords: groupDemoTrendRecords,
                locale,
              })
            : groupProfile.trends)
        : null;

      const personalTrendsFinal = personalProfile
        ? (personalDemoTrendRecords.length
            ? computeMultiMatchTrends(
                personalMatchesAll
                  .filter((m) => !normMatchToken(mapFilterName) || normMatchToken(m.mapName) === normMatchToken(mapFilterName))
                  .map((m) => ({
                    date: m.date,
                    won: m.result === 'W' ? true : (m.result === 'L' ? false : null),
                    kills: num(m.stats?.kills),
                    deaths: num(m.stats?.deaths),
                    hsPct: num(m.stats?.hs),
                    adr: num(m.stats?.adr),
                    ef: num(m.stats?.ef),
                    ud: num(m.stats?.ud),
                  })),
                {
                  sourceLabel: 'personal',
                  windowSize: 5,
                  minPerWindow: 3,
                  demoRecords: personalDemoTrendRecords,
                  locale,
                },
              )
            : personalProfile.trends)
        : null;

      const dualSourceComparison = (dataSource === 'both' && groupProfile && personalProfile)
        ? compareGroupVsPersonalProfiles(
            {
              statsSummary: groupProfile.statsSummary,
              mapBreakdown: groupProfile.mapBreakdown,
              trends: groupTrendsFinal,
              demoSummary: groupDemoClean,
            },
            {
              statsSummary: personalProfile.statsSummary,
              mapBreakdown: personalProfile.mapBreakdown,
              trends: personalTrendsFinal,
              demoSummary: personalDemoClean,
            },
            locale,
          )
        : null;

      const scopedPersonalMatchesForBench = (dataSource === 'personal' || dataSource === 'both')
        ? personalMatchesAll.filter((m) => !normMatchToken(mapFilterName) || normMatchToken(m.mapName) === normMatchToken(mapFilterName))
        : [];
      const personalRankBenchmark = personalProfile
        ? computeRankBenchmarkComparison({
            calibration: playerCalibration,
            personalMatches: scopedPersonalMatchesForBench,
            statsSummary: personalProfile.statsSummary,
            demoSummary: personalDemoClean,
            locale,
          })
        : null;

      const personalMapAdvice = personalProfile
        ? personalMapAdviceEngine.computePersonalMapPickBanAdvice({
            matches: personalMatchesAll,
            mode: 'all',
            calibration: playerCalibration,
            precomputedSideSplitsByMap: personalDemoClean?.sideSplitsByMap || null,
            playerIdentity: { name: targetPlayer.name || '', steamId: targetPlayer.steamId || '' },
            locale,
          })
        : null;

      const compactProfile = {
        dataSource,
        player: {
          id: String(targetPlayer.id),
          name: clean(targetPlayer.name, 60),
          defaultTeam: groupProfile?.player?.defaultTeam || '',
        },
        ...(groupProfile ? {
          group5v5Profile: {
            scopeLabel: groupProfile.scopeLabel,
            statsSummary: groupProfile.statsSummary,
            lobbyAverages: groupProfile.lobbyAverages,
            trends: groupTrendsFinal,
            mapBreakdown: (groupProfile.mapBreakdown || []).slice(0, 7),
            recentGames: (groupProfile.recentGames || []).slice(-6),
            teammatesContext,
            ...(groupDemoClean ? { demoTacticalSummary: groupDemoClean } : {}),
          },
        } : {}),
        ...(personalProfile ? {
          personalSteamProfile: {
            ...personalProfile,
            trends: personalTrendsFinal,
            mapBreakdown: (personalProfile.mapBreakdown || []).slice(0, 7),
            recentGames: (personalProfile.recentGames || []).slice(-6),
            ...(personalDemoClean ? { demoTacticalSummary: personalDemoClean } : {}),
            ...(personalRankBenchmark ? { rankBenchmark: personalRankBenchmark } : {}),
            ...(personalMapAdvice ? { mapPickBanAdvice: personalMapAdvice } : {}),
          },
        } : {}),
        ...(dualSourceComparison ? { dualSourceComparison } : {}),
        ...(playerCalibration ? { playerCalibration } : {}),
      };

      const isPersonalOnly = dataSource === 'personal';
      const sourceRule = isPersonalOnly
        ? [
            'ACTIVE COACHING MODE = `solo_pro` (PERSONAL STEAM WORKSPACE ONLY — CS2 Data Google Drive).',
            'Focus exclusively on `personalSteamProfile`:',
            '  (a) `rankBenchmark` (compare player KPIs cleanly against `currentTierLabel` and `nextTierLabel`, citing exact signed deltas without inventing any `insufficient_data` metrics);',
            '  (b) `mapPickBanAdvice` (use ranked map performance, `firstPick`, `priorityBan`, `ctSplit`/`tSplit` side splits, and sample confidence for Premier/FACEIT);',
            '  (c) `demoTacticalSummary.radarHotspots` (`topDeathZones`, `topKillZones`, `topPlantZones` callouts) alongside `trends` and tactical metrics.',
            'STRICT PRIVACY / COPY BOUNDARY: Never mention friendly 5v5 lobby entities, teams, or dual-source lobby comparisons.',
          ].join('\n')
        : dataSource === 'both'
          ? 'ACTIVE DATA SOURCE = COMBINED DUAL-MODE (group5v5Profile + personalSteamProfile + dualSourceComparison). Compare how the player performs in 5v5 friendly lobby vs personal Steam/Premier/FACEIT matches using `dualSourceComparison` (`separate_sources_only: true`). Keep the two pools strictly labeled and NEVER sum their matches, win rates, or medals.'
          : 'ACTIVE DATA SOURCE = GROUP 5v5 LOBBY ONLY. Focus strictly on group5v5Profile, lobbyAverages, teammatesContext, and group demoTacticalSummary.';

      const ai = getGeminiClient(locale, userByokAnalysis.active ? userByokAnalysis.apiKey : '');
      const outputLanguageName = localeMeta.languageName;
      const personaInstruction = locale === 'fa'
        ? (responseStyle === 'simple'
            ? 'You are a clear, supportive CS2 Coach speaking natural, beginner-friendly Persian (فارسی ساده، روان و قابل‌فهم). No emojis.'
            : 'You are an elite Tier-1 CS2 Head Coach & Evidence-Grounded Match Analyst speaking formal, technical Persian (فارسی حرفه‌ای و فنی CS2). No emojis.')
        : (responseStyle === 'simple'
            ? `You are a clear, supportive CS2 Coach writing strictly in natural, beginner-friendly ${outputLanguageName}. No emojis.`
            : `You are an elite Tier-1 CS2 Head Coach & Evidence-Grounded Match Analyst writing strictly in formal, technical ${outputLanguageName}. No emojis.`);

      const calibrationHint = buildCalibrationPromptLine(playerCalibration, locale);
      const systemInstruction = [
        personaInstruction,
        `OUTPUT LANGUAGE REQUIREMENT: Write ALL user-facing JSON text fields strictly in ${outputLanguageName}. Do NOT mix in words from other languages (except standard CS2 technical terms and proper player/map names).`,
        buildResponseStyleInstruction(responseStyle, locale),
        sourceRule,
        ...(calibrationHint ? [calibrationHint] : []),
        'PRIORITY & GROUNDING RULES:',
        isPersonalOnly
          ? '1. Every single statistic, ratio, weapon, flash count, CT/T split, rank delta, map pick/ban win rate, round number, radar callout, and trend MUST come exclusively from `personalSteamProfile` in the provided JSON Context. Never invent stats, positions, POV/comms claims, or unrecorded causes.'
          : '1. Every single statistic, ratio, weapon, flash count, CT/T split, round number, callout, trend, and teammate name MUST come exclusively from the provided JSON Context. Never invent stats, positions, POV/comms claims, or unrecorded causes.',
        isPersonalOnly
          ? '2. Lead `roleSummary`, `strengths`, and `improvements` with the SINGLE highest-signal `solo_pro` insight following priority: (a) rank benchmark gap/strength vs `currentTierLabel`/`nextTierLabel` or personal baseline shifts (`trends`, `side_splits`), (b) high-leverage demo/radar leaks (`radarHotspots.topDeathZones`, `5v4`, clutches, `early_deaths_under_20s`), (c) sample sufficiency and confidence (respect `insufficient_data` and `preliminarySample`).'
          : '2. Lead `roleSummary`, `strengths`, and `improvements` with the SINGLE highest-signal insight following priority: (a) noticeable anomaly/shift relative to the player baseline (`trends`, `side_splits`, `dualSourceComparison`), (b) high-leverage match impact (`5v4`, `anti_eco_loss`, clutches, `early_deaths_under_20s`, `turning_points`), (c) sample sufficiency and confidence (never judge traits from tiny samples).',
        '3. Keep observed facts, derived calculations, and coaching hypotheses clearly separated. Respect qualityAlerts / quality_status and null-vs-zero semantics (null means unavailable, never 0).',
        '4. Whenever `precomputedMetricsByDemo` is present, proactively inspect those stored metrics even if the player did not ask about a named statistic. Use only `eligible_for_coaching: true`, include the sample/denominator and limitation, and treat `limited` or low-confidence results as tentative. Keep each demo separate; do not merge its metrics into another match. Use round-dependent data only for a demo whose `roundDerivedMetricsReliable` is true.',
        '5. When demoTacticalSummary or `trends` is present, choose only the strongest evidence relevant to the profile (`side_splits`, `tactical_metrics`, `utility_summary`, `weapon_stats`, `radarHotspots`, `economy_breakdown`, or multi-match `trends`). Do not mechanically enumerate every category; adapt item length to what the evidence actually supports.',
        '6. Use `summary.event_counts.grenade_throws` and `utility_summary` ONLY when `coverage.grenade_throws.status` is `available` or `complete` (validating unique projectile deduplication); otherwise treat raw throw counts as unavailable unless unique projectile identity has been verified.',
        '7. If demoTacticalSummary is absent, rely strictly on recorded match stats, mapBreakdown, recentGames, `rankBenchmark`, `mapPickBanAdvice`, `trends`, and clearly state in dataSourcesNote that detailed demo overview/deep files were not attached or Drive demo reading was unavailable.',
        '8. Give actionable, concrete CS2 coaching solutions tied to the chosen evidence. Avoid unsupported benchmarks or exact position claims; give a specific practice action when the data supports one.',
      ].join('\n');

      const promptText = [
        isPersonalOnly
          ? `Analyze this CS2 player in solo_pro mode as an individual pro coach using ONLY the verified personal data below. Write all analysis fields strictly in ${outputLanguageName}.`
          : `Analyze this CS2 player as a pro personal & team coach using ONLY the verified data below. Write all analysis fields strictly in ${outputLanguageName}.`,
        `Verified Context JSON:\n${JSON.stringify(compactProfile)}`,
      ].join('\n\n');

      const roleExampleHint = locale === 'fa'
        ? 'Main CS2 role + concise Persian label, e.g. Entry Fragger (تهاجمی خط مقدم)'
        : `Main CS2 role + concise ${outputLanguageName} label, e.g. Entry Fragger (Primary Space Creator)`;

      const responseSchema = {
        type: 'object',
        properties: {
          primaryRole: { type: 'string', description: roleExampleHint },
          secondaryRole: { type: 'string', description: `Secondary/backup CS2 role in ${outputLanguageName} for tactical flexibility` },
          roleFitScore: { type: 'integer', description: 'Role fit percentage 55-99' },
          playstyleTitle: { type: 'string', description: `Short 3-6 word ${outputLanguageName} tactical playstyle title` },
          roleSummary: {
            type: 'string',
            description: isPersonalOnly
              ? `3-4 detailed ${outputLanguageName} sentences explaining tactical identity, rank tier positioning (currentTierLabel vs nextTierLabel), CT vs T contrast, and exact stats.`
              : `3-4 detailed ${outputLanguageName} sentences explaining tactical identity, CT vs T contrast, and exact stats (or group vs Steam contrast when dataSource=both).`,
          },
          statisticalBenchmarks: {
            type: 'array',
            items: { type: 'string' },
            description: isPersonalOnly
              ? `4-5 precise numeric ${outputLanguageName} comparisons from rankBenchmark (against current & next rank targets), CT vs T split, and Opening/Trade/KAST/Utility.`
              : `4-5 precise numeric ${outputLanguageName} comparisons (K/D, ADR, CT vs T split, Opening/Trade/KAST, Utility/Flashes, or 5v5 vs Steam delta).`,
          },
          strengths: {
            type: 'array',
            items: { type: 'string' },
            description: `3-4 proven strengths in ${outputLanguageName} backed by exact match/demo numbers, rank benchmark leads, or radar kill zones.`,
          },
          improvements: {
            type: 'array',
            items: { type: 'string' },
            description: `3-4 concrete tactical/mechanical/utility/positioning leaks in ${outputLanguageName} citing exact rank gaps or radar death hotspots.`,
          },
          drillPlan: {
            type: 'array',
            items: { type: 'string' },
            description: `4-5 concrete CS2 drills and in-game tactical rules in ${outputLanguageName} directly solving the identified gaps and radar hotspots.`,
          },
          teamSynergyNote: {
            type: 'string',
            description: isPersonalOnly
              ? `2-3 ${outputLanguageName} sentences on solo-queue/duo adaptation, trading habits, and utility timing for Premier/FACEIT matches.`
              : `2-3 ${outputLanguageName} sentences on 5v5 team pairing (naming specific teammates if group data exists) or solo-queue/duo adaptation habits for personal Steam matches.`,
          },
          bestMapNote: {
            type: 'string',
            description: isPersonalOnly
              ? `2-3 ${outputLanguageName} sentences analyzing mapPickBanAdvice (recommended first pick, priority ban, CT/T splits, and sample confidence).`
              : `2-3 ${outputLanguageName} sentences analyzing mapBreakdown strengths, weak maps, and map pool / veto priority.`,
          },
          dataSourcesNote: {
            type: 'string',
            description: `1-2 ${outputLanguageName} sentences citing exact match/demo counts analyzed and explicitly noting unrecorded limitations (voice comms, crosshair POV).`,
          },
        },
        required: [
          'primaryRole',
          'secondaryRole',
          'roleFitScore',
          'playstyleTitle',
          'roleSummary',
          'statisticalBenchmarks',
          'strengths',
          'improvements',
          'drillPlan',
          'teamSynergyNote',
          'bestMapNote',
          'dataSourcesNote',
        ],
      };

      const attempts = [
        { model: 'gemini-4-hydrogen', timeoutMs: 22000, delayMs: 0, thinkingLevel: 'medium' },
        { model: 'gemini-4-hydrogen', timeoutMs: 18000, delayMs: 300, thinkingLevel: 'low' },
        { model: 'gemini-3.5-flash-lite', timeoutMs: 16000, delayMs: 700, thinkingLevel: null },
      ];

      let rawText = '';
      let lastErr = null;
      for (const att of attempts) {
        if (att.delayMs) {
          await new Promise((r) => setTimeout(r, att.delayMs));
        }
        try {
          const reqPayload = {
            model: att.model,
            input: promptText,
            system_instruction: systemInstruction,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: responseSchema,
            },
            store: false,
          };
          if (att.thinkingLevel) {
            reqPayload.generation_config = { thinking_level: att.thinkingLevel };
          }
          const interaction = await withTimeout(
            ai.interactions.create(reqPayload),
            att.timeoutMs,
            'Gemini request timed out'
          );
          const text = extractInteractionText(interaction);
          if (text) {
            rawText = text;
            break;
          }
          throw createError(tServer(locale, 'noModelText'), 502);
        } catch (err) {
          lastErr = err;
          if (!isRetryableGeminiError(err)) {
            throw mapGeminiError(err, locale);
          }
        }
      }

      if (!rawText) {
        throw mapGeminiError(lastErr, locale);
      }

      const parsed = safeJson(rawText, null);
      if (!parsed || typeof parsed !== 'object' || !parsed.primaryRole) {
        throw createError(tServer(locale, 'analysisFailed'), 502);
      }

      const scopeLabelText = dataSource === 'personal'
        ? (personalProfile?.scopeLabel || tServer(locale, 'personalScopeAll'))
        : dataSource === 'both'
          ? (mapFilterName ? tServer(locale, 'bothScopeMap', { map: mapFilterName }) : tServer(locale, 'bothScopeBase'))
          : (groupProfile?.scopeLabel || tServer(locale, 'groupScopeDefault'));

      const totalDemosAnalyzed = (groupDemoSummary?.demosAnalyzedCount || 0) + (personalDemoSummary?.demosAnalyzedCount || 0);

      const pickDemoSnapshot = (d) => {
        if (!d || !d.demosAnalyzedCount) return null;
        return {
          demosCount: d.demosAnalyzedCount,
          totalRounds: d.totalDemoRounds ?? null,
          openingWinPct: d.openingWinPct ?? null,
          untradedDeathPct: d.untradedDeathPct ?? null,
          avgKastPct: d.avgKastPct ?? null,
          clutchesWon: d.clutchesWon ?? null,
          friendlyBlindPct: d.flashDiscipline?.friendlyBlindPct ?? null,
          utilPer10Rounds: d.utilityDiscipline?.utilPer10Rounds ?? null,
        };
      };
      const pickSideSplit = (d) => {
        if (!d || (!d.ctSide?.rounds && !d.tSide?.rounds)) return null;
        return {
          demosCount: d.demosAnalyzedCount || 0,
          ctSide: d.ctSide || null,
          tSide: d.tSide || null,
        };
      };

      const hasDemoAlerts = Boolean(
        (groupDemoClean?.qualityAlerts?.length) || (personalDemoClean?.qualityAlerts?.length)
      );
      const totalGamesAnalyzed = (groupProfile?.statsSummary?.games || 0) + (personalProfile?.statsSummary?.games || 0);
      const analysisDataConfidence = totalDemosAnalyzed > 0
        ? (hasDemoAlerts ? 'limited_demo' : 'full_demo')
        : (totalGamesAnalyzed > 0 ? 'scoreboard_only' : 'none');

      const result = {
        cached: false,
        locale,
        dataSource,
        coachingMode,
        responseStyle,
        dataConfidence: analysisDataConfidence,
        generatedAt: new Date().toISOString(),
        playerId: targetPlayer.id,
        playerName: targetPlayer.name,
        scopeLabel: scopeLabelText,
        statsSummary: groupProfile?.statsSummary || personalProfile?.statsSummary || null,
        personalStatsSummary: personalProfile?.statsSummary || null,
        lobbyAverages: groupProfile?.lobbyAverages || null,
        demosAnalyzedCount: totalDemosAnalyzed,
        visualData: {
          groupTrends: groupTrendsFinal || null,
          personalTrends: personalTrendsFinal || null,
          sideSplits: {
            group: pickSideSplit(groupDemoClean),
            personal: pickSideSplit(personalDemoClean),
          },
          demoSnapshots: {
            group: pickDemoSnapshot(groupDemoClean),
            personal: pickDemoSnapshot(personalDemoClean),
          },
          ...(personalRankBenchmark ? { rankBenchmark: personalRankBenchmark } : {}),
          ...(personalMapAdvice ? { personalMapAdvice } : {}),
          ...(personalDemoClean?.radarHotspots ? { radarHotspots: personalDemoClean.radarHotspots } : {}),
          ...(dualSourceComparison ? { dualSourceComparison } : {}),
        },
        analysis: {
          primaryRole: clean(parsed.primaryRole, 100),
          secondaryRole: clean(parsed.secondaryRole, 100),
          roleFitScore: Math.max(50, Math.min(99, Math.round(num(parsed.roleFitScore) || 78))),
          playstyleTitle: clean(parsed.playstyleTitle, 110),
          roleSummary: clean(parsed.roleSummary, 950),
          statisticalBenchmarks: (Array.isArray(parsed.statisticalBenchmarks) ? parsed.statisticalBenchmarks : []).map((x) => clean(x, 360)).filter(Boolean).slice(0, 5),
          strengths: (Array.isArray(parsed.strengths) ? parsed.strengths : []).map((x) => clean(x, 360)).filter(Boolean).slice(0, 5),
          improvements: (Array.isArray(parsed.improvements) ? parsed.improvements : []).map((x) => clean(x, 360)).filter(Boolean).slice(0, 5),
          drillPlan: (Array.isArray(parsed.drillPlan) ? parsed.drillPlan : []).map((x) => clean(x, 380)).filter(Boolean).slice(0, 5),
          teamSynergyNote: clean(parsed.teamSynergyNote, 600),
          bestMapNote: clean(parsed.bestMapNote, 500),
          dataSourcesNote: clean(parsed.dataSourcesNote, 360),
        },
      };

      if (cacheKey) {
        aiCache.set(cacheKey, result);
      }
      return result;
    })();

    if (cacheKey) {
      aiInFlight.set(cacheKey, workPromise);
    }
    try {
      const result = await workPromise;
      res.json({
        ...result,
        ...(useSiteQuotaOnce ? { usedSiteQuotaFallback: true } : {}),
        quota: useSiteQuotaOnce ? getUserQuotaSnapshot({ uid: qKeyAnalysis, byokActive: getUserByokMeta(qKeyAnalysis).enabled }) : analysisQuotaRes.snapshot,
      });
    } catch (workErr) {
      if (!analysisQuotaRes.byokBypassed) {
        refundUserQuota({ uid: qKeyAnalysis, kind: 'aiAnalyses', dateUtc: analysisQuotaRes.dateUtc });
      }
      if (userByokAnalysis.active) {
        const isClientValidationErr = !workErr?.isMappedGeminiError && Number.isInteger(workErr?.status) && workErr.status >= 400 && workErr.status < 500 && !/API_KEY|PERMISSION_DENIED|RESOURCE_EXHAUSTED|quota|location/i.test(String(workErr?.message || ''));
        if (!isClientValidationErr) {
          const mappedErr = workErr?.byokError ? workErr : mapByokUpstreamError(workErr, locale, userByokAnalysis.apiKey);
          recordUserByokError(qKeyAnalysis, mappedErr.code || 'BYOK_TEST_FAILED');
          attachByokRecoveryMeta(mappedErr, { uid: qKeyAnalysis, kind: 'aiAnalyses', maskedKey: userByokAnalysis.maskedKey });
          throw mappedErr;
        }
      }
      throw workErr;
    } finally {
      if (cacheKey) {
        aiInFlight.delete(cacheKey);
      }
    }
  } catch (err) {
    next(err);
  }
});

function formatFaDateServer(dateStr, locale = 'fa') {
  return formatServerDateByLocale(dateStr, locale);
}

function extractScopedMatchDemoExtras(scopedMatchDemoCoaching) {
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
    } : { validDemoMatches: 0, totalDemoMatches: 1 },
  };

  return {
    radarHotspots,
    sideSplitsByMap,
    demoSummary,
  };
}

function buildChatbotSiteContext(data, authPlayer, demoArchivesList = [], scope = {}, scopedMatchDemoCoaching = null, personalOpt = null) {
  const locale = normalizeServerLocale(personalOpt?.locale) || 'fa';
  const dataSource = ['group', 'personal', 'both'].includes(personalOpt?.dataSource) ? personalOpt.dataSource : 'group';
  const coachingMode = dataSource === 'personal' ? 'solo_pro' : dataSource === 'both' ? 'dual_compare' : 'lobby_5v5';
  const includeGroup = dataSource !== 'personal';
  const includePersonal = dataSource !== 'group';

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

  const scopedMatchExtras = includePersonal && scopedMatchDemoCoaching
    ? extractScopedMatchDemoExtras(scopedMatchDemoCoaching)
    : null;
  const personalDemoSummaryInput = personalOpt?.personalDemoSummary || null;
  const effectiveDemoSummaryForBench = personalDemoSummaryInput || scopedMatchExtras?.demoSummary || null;
  const effectiveSideSplitsByMap = personalDemoSummaryInput?.sideSplitsByMap || scopedMatchExtras?.sideSplitsByMap || null;
  const effectiveRadarHotspots = personalDemoSummaryInput?.radarHotspots || scopedMatchExtras?.radarHotspots || null;
  const effectiveDemoSnapshotSrc = personalDemoSummaryInput || scopedMatchExtras?.demoSummary || null;
  const demoSummarySnapshot = effectiveDemoSnapshotSrc ? {
    demosAnalyzedCount: effectiveDemoSnapshotSrc.demosAnalyzedCount || 1,
    ctSide: effectiveDemoSnapshotSrc.ctSide || null,
    tSide: effectiveDemoSnapshotSrc.tSide || null,
    openingWinPct: effectiveDemoSnapshotSrc.openingWinPct ?? null,
    untradedDeathPct: effectiveDemoSnapshotSrc.untradedDeathPct ?? null,
    earlyDeathPct: effectiveDemoSnapshotSrc.benchmarkDemoStats?.earlyDeathPct ?? null,
    utilPer10Rounds: effectiveDemoSnapshotSrc.utilityDiscipline?.utilPer10Rounds ?? null,
    topWeapons: Array.isArray(effectiveDemoSnapshotSrc.topWeapons) ? effectiveDemoSnapshotSrc.topWeapons.slice(0, 4) : [],
  } : null;

  return {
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
    ...(includePersonal ? {
      personalSteamWorkspace: {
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
        ...(demoSummarySnapshot ? { demoSummarySnapshot } : {}),
      },
    } : {}),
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
    ...(scopedMatchDemoCoaching ? { scopedMatchDemoCoaching } : {}),
    ...(personalOpt?.playerCalibration ? { playerCalibration: personalOpt.playerCalibration } : {}),
  };
}

function extractInteractionText(interaction) {
  if (typeof interaction?.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  const parts = [];
  for (const step of interaction?.steps || []) {
    if (step?.type === 'model_output' && Array.isArray(step.content)) {
      for (const block of step.content) {
        if (block?.type === 'text' && typeof block.text === 'string') {
          parts.push(block.text);
        }
      }
    }
  }
  return parts.join('\n').trim();
}

app.post('/api/ai/chat', async (req, res, next) => {
  const wantsStream = Boolean(
    req.body?.stream ||
    (typeof req.headers.accept === 'string' && req.headers.accept.includes('text/event-stream'))
  );

  const emitStage = (stage, label) => {
    if (wantsStream && !res.writableEnded) {
      res.write(`event: stage\ndata: ${JSON.stringify({ stage, label })}\n\n`);
      if (typeof res.flush === 'function') res.flush();
    }
  };

  const locale = resolveRequestLocale(req);
  const localeMeta = getServerLocaleMeta(locale);
  let qKeyChat = '';
  let chatQuotaRes = null;
  let userByokChat = { active: false, apiKey: '', maskedKey: '' };

  try {
    const auth = await requirePlayerAuth(req);
    if (auth.mustChangePassword) {
      throw createError(tServer(locale, 'mustChangePassword'), 403);
    }
    checkAiRateLimit(req, locale);

    const rawMessage = clean(req.body?.message, 900);
    const isFollowUp = Boolean(req.body?.isFollowUp);
    if (!rawMessage) {
      throw createError(tServer(locale, 'emptyChatMessage'), 400);
    }

    const useSiteQuotaOnceChat = Boolean(req.body?.useSiteQuotaOnce);
    qKeyChat = resolveUserQuotaKey(auth);
    userByokChat = useSiteQuotaOnceChat
      ? { active: false, apiKey: '', maskedKey: '' }
      : resolveUserByokForKey(qKeyChat);
    chatQuotaRes = checkAndConsumeUserQuota({
      uid: qKeyChat,
      kind: 'aiChats',
      byokActive: userByokChat.active,
      ignoreSavedByok: useSiteQuotaOnceChat,
      locale,
    });

    if (wantsStream) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      if (typeof res.flushHeaders === 'function') res.flushHeaders();
    }

    emitStage('init', tServer(locale, 'chatStageInit'));

    const rawDataSource = clean(req.body?.dataSource || 'group', 16).toLowerCase();
    let dataSource = ['group', 'personal', 'both'].includes(rawDataSource) ? rawDataSource : 'group';
    if (auth.role === 'public_user' || !auth.isLobbyMember) {
      dataSource = 'personal';
    }
    const responseStyle = normalizeResponseStyle(req.body?.responseStyle);
    const personalMatches = dataSource !== 'group' ? sanitizePersonalMatchesInput(req.body?.personalMatches) : [];
    const personalDriveToken = dataSource !== 'group' && typeof req.body?.personalDriveToken === 'string'
      ? req.body.personalDriveToken.trim().slice(0, 2048)
      : '';
    const playerCalibration = sanitizePlayerCalibrationContext(req.body?.playerCalibration);
    const radarFocus = sanitizeRadarFocusInput(req.body?.radarFocus);
    const personalArchivesList = dataSource !== 'group' ? buildPersonalDemoArchivesList(personalMatches) : [];
    const reqPersonalJsonCache = new Map(); // Request-scoped only; never persisted or shared

    const scope = req.body?.scope && typeof req.body.scope === 'object'
      ? {
          mode: req.body.scope.mode === 'category' ? 'category' : req.body.scope.mode === 'match' ? 'match' : 'all',
          categoryId: clean(req.body.scope.categoryId, 64),
          matchId: clean(req.body.scope.matchId, 80),
        }
      : { mode: 'all' };

    const assistantRoleLabel = locale === 'fa' ? 'مربی' : 'Coach';
    const playerRoleLabel = locale === 'fa' ? 'بازیکن' : 'Player';
    const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
    const history = rawHistory
      .slice(-10)
      .map((item) => ({
        role: item?.role === 'assistant' ? assistantRoleLabel : playerRoleLabel,
        text: clean(item?.text, 1200),
      }))
      .filter((item) => item.text);

    const data = auth.data || (await loadCurrentAppData());
    const groupArchivesList = dataSource !== 'personal' ? await getDemoArchivesList(data).catch(() => []) : [];
    const allAvailableArchives = [...groupArchivesList, ...personalArchivesList];

    const coachingMode = dataSource === 'personal' ? 'solo_pro' : dataSource === 'both' ? 'dual_compare' : 'lobby_5v5';

    let scopedMatchDemoCoaching = null;
    if (scope.mode === 'match' && scope.matchId) {
      const personalMatchArch = dataSource !== 'group'
        ? personalArchivesList.find((pa) => String(pa.personalMatchId) === String(scope.matchId))
        : null;
      const groupMatchArch = dataSource !== 'personal'
        ? groupArchivesList.find((da) => String(da.siteMatchId) === String(scope.matchId))
        : null;
      const matchArchive = personalMatchArch || groupMatchArch;

      if (matchArchive?.matchFileId) {
        const defaultMatchLabel = locale === 'fa' ? 'مسابقه' : 'Match';
        emitStage('loading_demo', tServer(locale, 'chatStageLoadingDemo', { map: clean(matchArchive.mapName, 40) || defaultMatchLabel }));
        try {
          if (matchArchive.isPersonal) {
            if (personalDriveToken) {
              const primaryDoc = await downloadPersonalDriveJsonFile(personalDriveToken, matchArchive.matchFileId, reqPersonalJsonCache);
              if (primaryDoc) {
                const isOv = primaryDoc.contract === 'cs2-ai-overview';
                const [secondaryDoc, reportDoc] = await Promise.all([
                  isOv && matchArchive.rawFileId ? downloadPersonalDriveJsonFile(personalDriveToken, matchArchive.rawFileId, reqPersonalJsonCache).catch(() => null) : Promise.resolve(null),
                  matchArchive.reportFileId ? downloadPersonalDriveJsonFile(personalDriveToken, matchArchive.reportFileId, reqPersonalJsonCache).catch(() => null) : Promise.resolve(null),
                ]);
                const insights = computeDossierCoachingInsights(primaryDoc, [auth.player], [], '', secondaryDoc, reportDoc, locale);
                const pmRow = personalMatches.find((x) => String(x.id) === String(matchArchive.personalMatchId));
                let focused = resolvePersonalMetricsFromInsights(insights, primaryDoc, auth.player, pmRow, reportDoc);
                if (focused && Array.isArray(primaryDoc.players)) {
                  const matchedOvPlayer = primaryDoc.players.find((p) => String(p.player_id) === String(focused.player_id)) || null;
                  if (matchedOvPlayer?.tactical_metrics?.radar_hotspots) {
                    focused = {
                      ...focused,
                      tactical_metrics: {
                        ...(focused.tactical_metrics || {}),
                        radar_hotspots: matchedOvPlayer.tactical_metrics.radar_hotspots,
                      },
                    };
                  }
                }
                scopedMatchDemoCoaching = {
                  source: 'personal-drive',
                  folderName: matchArchive.folderName,
                  fileName: matchArchive.matchFileName,
                  ...insights,
                  ...(focused ? { focused_player_coaching: focused } : {}),
                };
              }
            }
          } else {
            const token = await getServiceAccessToken();
            const primaryDoc = await downloadDriveJsonFile(token, matchArchive.matchFileId);
            if (primaryDoc) {
              const isOv = primaryDoc.contract === 'cs2-ai-overview';
              const [secondaryDoc, reportDoc] = await Promise.all([
                isOv && matchArchive.rawFileId ? downloadDriveJsonFile(token, matchArchive.rawFileId).catch(() => null) : Promise.resolve(null),
                matchArchive.reportFileId ? downloadDriveJsonFile(token, matchArchive.reportFileId).catch(() => null) : Promise.resolve(null),
              ]);
              scopedMatchDemoCoaching = {
                source: 'group-drive',
                folderName: matchArchive.folderName,
                fileName: matchArchive.matchFileName,
                ...queryMatchDossierSection(primaryDoc, { section: 'coaching' }, data.players || [], data.matches || [], secondaryDoc, reportDoc, locale),
              };
            }
          }
        } catch (demoErr) {
          console.warn('[AIChat] Pre-fetching match demo coaching warning:', demoErr.message);
        }
      }
    }

    let personalDemoSummary = null;
    if (dataSource !== 'group' && personalDriveToken && scope.mode !== 'match' && personalMatches.length > 0 && personalArchivesList.length > 0) {
      const targetModeFilter = scope.mode === 'category' && scope.categoryId ? clean(scope.categoryId, 32) : '';
      const scopedPersonalMatchesForDemo = targetModeFilter
        ? personalMatches.filter((pm) => String(pm.mode) === targetModeFilter)
        : personalMatches;
      const demoCandidates = scopedPersonalMatchesForDemo.filter((m) => m?.demoArchive && isValidDriveFileId(m.demoArchive.overviewFileId));
      if (demoCandidates.length > 0) {
        const lastDemoMap = clean(demoCandidates[demoCandidates.length - 1]?.mapName, 40) || 'CS2';
        emitStage('loading_demo', tServer(locale, 'chatStageLoadingDemo', { map: lastDemoMap }));
        personalDemoSummary = await extractPersonalDemoTacticalSummary(
          auth.player,
          scopedPersonalMatchesForDemo,
          personalDriveToken,
          reqPersonalJsonCache,
          locale,
          { maxDemos: 4 }
        ).catch(() => null);
      }
    }

    emitStage('gathering', tServer(locale, 'chatStageGathering'));
    const contextObj = buildChatbotSiteContext(data, auth.player, groupArchivesList, scope, scopedMatchDemoCoaching, {
      dataSource,
      locale,
      personalMatches,
      personalArchives: personalArchivesList,
      hasPersonalDriveToken: Boolean(personalDriveToken),
      playerCalibration,
      radarFocus,
      personalDemoSummary,
    });
    const { flags: availableDataFlags, dataConfidence } = buildChatAvailableDataFlags(contextObj);
    const proactiveOpener = buildProactiveChatOpener(contextObj, locale);
    const contextJson = JSON.stringify(contextObj);
    const outputLanguageName = localeMeta.languageName;

    const sourceModeDesc = locale === 'fa'
      ? (dataSource === 'personal'
          ? 'فقط بازی‌های شخصی استیم (Google Drive: CS2 Data)'
          : dataSource === 'both'
            ? 'ترکیب دو منبع مجزا: مسابقات گروهی ۵v۵ + بازی‌های شخصی استیم (CS2 Data)'
            : 'فقط مسابقات گروهی ۵v۵ لابی')
      : (dataSource === 'personal'
          ? 'Personal Steam matches only (Google Drive: CS2 Data)'
          : dataSource === 'both'
            ? 'Dual separated sources: 5v5 Group Lobby + Personal Steam matches (CS2 Data)'
            : '5v5 Group Lobby matches only');

    let scopeInstruction = '';
    if (locale === 'fa') {
      if (scope.mode === 'match' && contextObj.activeScope?.matchSummary) {
        scopeInstruction = [
          `\n[منبع داده: ${sourceModeDesc} | دامنه فعال: مسابقه مشخص]`,
          `کاربر تحلیل را مشخصاً به «${contextObj.activeScope.matchSummary}» محدود کرده است.`,
          scopedMatchDemoCoaching
            ? `خلاصه کامل مربی‌گری و اطلاعات فایل دمو از پیش استخراج شده و در کلید scopedMatchDemoCoaching موجود است. مستقیماً بر اساس آن تحلیل کنید (نیازی به فراخوانی read_match_overview نیست).`
            : (contextObj.activeScope?.isPersonalMatch && contextObj.activeScope?.hasDemoArchive && !personalDriveToken)
              ? `این بازی شخصی دارای فایل دمو است، اما توکن اتصال به گوگل درایو شخصی در حال حاضر ارسال نشده؛ ضمن تحلیل آمار index یادآوری کنید کاربر برای خواندن فایل دمو، دکمهٔ اتصال گوگل درایو را بزند.`
              : `برای این مسابقه فایل دمو در آرشیو یافت نشد؛ تحلیل را بر اساس جدول آمار ثبت‌شده انجام دهید و نبود فایل دمو را بیان کنید.`,
        ].join('\n');
      } else if (scope.mode === 'category' && contextObj.activeScope?.categoryName) {
        scopeInstruction = [
          `\n[منبع داده: ${sourceModeDesc} | دامنه فعال: دسته/حالت مشخص]`,
          `کاربر تحلیل را مشخصاً به «${contextObj.activeScope.categoryName}» محدود کرده است. تمام آمارها و مسابقات موجود در contextJson مربوط به همین دامنه هستند.`,
        ].join('\n');
      } else {
        scopeInstruction = `\n[منبع داده: ${sourceModeDesc} | دامنه فعال: کل اطلاعات منبع انتخابی و آرشیوهای دمو مرتبط]`;
      }
    } else {
      if (scope.mode === 'match' && contextObj.activeScope?.matchSummary) {
        scopeInstruction = [
          `\n[Data Source: ${sourceModeDesc} | Active Scope: Specific Match]`,
          `The user specifically scoped analysis to "${contextObj.activeScope.matchSummary}".`,
          scopedMatchDemoCoaching
            ? 'Full coaching and demo summary metrics are pre-extracted in `scopedMatchDemoCoaching`. Analyze directly from it (no need to call `read_match_overview`).'
            : (contextObj.activeScope?.isPersonalMatch && contextObj.activeScope?.hasDemoArchive && !personalDriveToken)
              ? 'This personal match has a demo archive, but the personal Google Drive token is not currently attached; analyze the index stats and remind the user to connect Google Drive to read the full demo files.'
              : 'No demo archive was found for this match; base your analysis on the recorded scoreboard stats and note that demo files are unavailable.',
        ].join('\n');
      } else if (scope.mode === 'category' && contextObj.activeScope?.categoryName) {
        scopeInstruction = [
          `\n[Data Source: ${sourceModeDesc} | Active Scope: Specific Category/Mode]`,
          `The user scoped analysis to "${contextObj.activeScope.categoryName}". All stats and matches in contextJson correspond to this scope.`,
        ].join('\n');
      } else {
        scopeInstruction = `\n[Data Source: ${sourceModeDesc} | Active Scope: All records and linked demo archives in selected source]`;
      }
    }
    if (radarFocus) {
      scopeInstruction += buildRadarFocusPromptInstruction(radarFocus, {
        locale,
        hasDemoFiles: allAvailableArchives.length > 0,
        scopeMode: scope.mode,
      });
    }

    const activeDataKeysText = Object.entries(availableDataFlags).filter(([, v]) => v).map(([k]) => k).join(', ') || 'any';

    const isPersonalSourceOnly = coachingMode === 'solo_pro';
    const systemInstruction = locale === 'fa'
      ? [
          responseStyle === 'simple'
            ? `شما مربی خوش‌برخورد و تحلیلگر واقعی وب‌اپ ${isPersonalSourceOnly ? 'CS2 Coach' : 'CS2 Coach / CS2 Lobby'} هستید که به زبان فارسی ساده و قابل‌فهم برای بازیکنان تازه‌وارد و حرفه‌ای توضیح می‌دهید.`
            : `شما مربی حرفه‌ای، تحلیلگر تاکتیکی و سرمربی (Tier-1 CS2 Head Coach & Evidence-Grounded Analyst) وب‌اپ ${isPersonalSourceOnly ? 'CS2 Coach' : 'CS2 Coach / CS2 Lobby'} هستید.`,
          `زبان خروجی: تمام متن‌های کاربرپسند (` + '`reply`, `followUps`, `options`' + `) را منحصراً به زبان فارسی روان بنویسید و کلمات/جملات زبان دیگر را (جز نام رسمی مپ/سلاح/پلیر) قاطی نکنید.`,
          buildResponseStyleInstruction(responseStyle, locale),
          `بازیکن واردشده که با شما گفتگو می‌کند: «${clean(auth.player.name, 60)}» (شناسه: ${auth.player.id}).`,
          ...(playerCalibration ? [buildCalibrationPromptLine(playerCalibration, locale)] : []),
          isPersonalSourceOnly
            ? [
                'حالت مربی‌گری فعال: `solo_pro` (فقط فضای شخصی استیم — `personalSteamWorkspace` و درایو شخصی `CS2 Data`).',
                'منابع اختصاصی `solo_pro` که باید هنگام ارتباط مستقیم به آن‌ها استناد کنید:',
                '  (الف) `personalSteamWorkspace.rankBenchmark`: مقایسهٔ عددی بازیکن در برابر هدف رنک فعلی (`currentTierLabel`) و یک پله بالاتر (`nextTierLabel`) با دلتاهای دقیق (بدون ساختن شاخص `insufficient_data`).',
                '  (ب) `personalSteamWorkspace.mapPickBanAdvice`: تحلیلگر مپ Premier/FACEIT شامل `firstPick`، `priorityBan`، تفکیک `ctSplit`/`tSplit` هر مپ و سطح اطمینان نمونه.',
                '  (ج) `personalSteamWorkspace.radarHotspots`: نقاط داغ رادار ۲بعدی بازیکن شامل `topDeathZones`، `topKillZones`، `topPlantZones` و `byMap` به‌همراه `demoSummarySnapshot` (تفکیک CT/T، Opening% و Untraded Death%).',
                'مرز حریم و کپی: هرگز دربارهٔ لابی دوستانه، تیم‌ها یا بازیکنان دیگر حرف نزنید و آمار خارج از `personalSteamWorkspace` نسازید.',
              ].join('\n')
            : dataSource === 'both'
              ? 'هر دو منبع `currentPlayerGroup` (لابی ۵v۵) و `personalSteamWorkspace` (استیم شخصی) به همراه `dualSourceComparison` (`separate_sources_only: true`) در اختیار شماست. هرگز آمار و برد/باخت این دو را در هم جمع نبندید؛ اگر کاربر مقایسه خواست یا پاسخ کلی پرسید، این دو کارنامه را مجزا و با برچسب شفاف کنار هم مقایسه کنید.'
              : 'منبع فعال مسابقات گروهی ۵v۵ لابی (`currentPlayerGroup`، `teamsOverview`، `playersCareer`، `lobbyState.lobbyAnalysis` و `medals`) است.',
          scopeInstruction,
          '',
          buildAdaptiveChatPolicyInstructions(locale, dataSource),
          '',
          '۱. هویت مربی‌گری حرفه‌ای و استفاده از شاخص‌های قطعی:',
          '- از dump کردن آمار و تکرار همهٔ داده‌های context خودداری کنید. برای هر پاسخ تحلیلی، مهم‌ترین یک تا سه نشانهٔ مرتبط را انتخاب کنید و معنای داخل بازی آن‌ها را روشن توضیح دهید. اگر داده کافی نیست، صادقانه بگویید چه چیزی کم است.',
          '- لحن طبیعی، روشن و خطاب به همین بازیکن باشد؛ از نام او فقط وقتی در جمله طبیعی است استفاده کنید. تنوع را از زاویهٔ سؤال و شواهد مرتبط بسازید، نه با عبارت‌های کلیشه‌ای.',
          '- واقعیت، محاسبه و برداشت مربی را به زبان طبیعی از هم جدا کنید: آمار مستقیم را به منبع نسبت دهید؛ شاخص مشتق‌شده را با صورت/مخرج یا تعداد نمونه توضیح دهید؛ علت تاکتیکی تأییدنشده را احتمالی بیان کنید.',
          isPersonalSourceOnly
            ? '- شاخص‌های قطعی را هرجا موجود و مرتبط‌اند خودکار بررسی کنید: `rankBenchmark` (شکاف/برتری رنک)، `mapPickBanAdvice` (پیک/بن شخصی و `ctSplit`/`tSplit`)، `radarHotspots` (`topDeathZones`/`topKillZones`/`topPlantZones`)، `utility_summary` یکتا، `tactical_metrics` (کلاچ، `5v4`/`4v3`/`4v5`، مولتی‌کیل، `early_deaths_under_20s`، پست‌پلنت و `turning_points`)، `side_splits` (CT/T)، `economy_breakdown`، `weapon_stats` و روند چندمسابقه‌ای `trends`.'
            : '- شاخص‌های قطعی جدید را هرجا موجود و مرتبط‌اند خودکار بررسی کنید: `utility_summary` یکتا، `tactical_metrics` (کلاچ، `5v4`/`4v3`/`4v5`، مولتی‌کیل، `early_deaths_under_20s`، پست‌پلنت و `turning_points`)، `side_splits` (CT/T)، `economy_breakdown`، `weapon_stats`، نقاط داغ `area_callout`، روند چندمسابقه‌ای `trends`، تحلیل لابی `lobbyState.lobbyAnalysis` (پیشنهاد پیک/بن با اطمینان تعداد بازی، نقش‌ها، سینرژی و تقابل‌های فرتنگ vs بهاره) و `dualSourceComparison` (در حالت `both`).',
          '- اگر سؤال به عملکرد بازیکن یا مسابقه مربوط است، `precomputed_coaching_metrics` را خودکار بررسی کنید. فقط از موارد `eligible_for_coaching: true` استفاده کنید، مقدار، مخرج/نمونه و محدودیت را رعایت کنید و شاخص‌های `unavailable` یا `eligible_for_coaching: false` را به‌عنوان شاهد به کار نبرید.',
          '- شاخص ذخیره‌شده و فرمول آن را بر محاسبهٔ دوباره از رویدادهای خام ترجیح دهید. اگر شاخص `limited` یا اطمینان آن `low` است، آن را فقط نشانه‌ای برای بررسی معرفی کنید، نه ویژگی ثابت بازیکن. آمار یک مسابقه را با تاریخچهٔ بازی‌های دیگر جمع نکنید.',
          '- شاخص‌های وابسته به راند (CT/T، KAST، اپنینگ، دث بدون ترید، کلاچ و `early_deaths_under_20s`) فقط وقتی مجازند که `round_derived_metrics_reliable: true` باشد یا کیفیت راندهای مربوطه صریحاً `valid` باشد.',
          '- تعداد ردیف‌های `utility_paths` یا نقاط مسیر را تعداد پرتاب نارنجک تلقی نکنید. `summary.event_counts.grenade_throws` و `utility_summary` فقط وقتی `coverage.grenade_throws.status` برابر `available` یا `complete` است یکتاسازی و معتبرند.',
          '- هیچ شاخص، benchmark حرفه‌ای، علت باخت، پوزیشن، POV، ارتباط صوتی یا نیت بازیکن را از خود نسازید. اگر کاربر تمرین خواست، فقط ۱ تا ۳ تمرین مشخص با موقعیت اجرا و معیار سنجش بدهید.',
          '',
          '۲. درک مفهومی و تطبیق فارسی/انگلیسی:',
          '- منظور کاربر را با وجود غلط املایی یا اصطلاحات عامیانه درک کنید: نوک/نیوک=Nuke | میراژ=Mirage | داست۲=Dust II | اینفرنو=Inferno | آنوبیس=Anubis | انشنت=Ancient | کش=Cache | اورپس=Overpass | ترین=Train | ورتیگو=Vertigo.',
          isPersonalSourceOnly
            ? '- اصطلاحات: اپنینگ=opening_kills/deaths، ترید=trade_kills/untradedDeathPct، یوتیلیتی=UD/نارنجک‌ها، فلش هم‌تیمی=teamBlinds، معیار رنک=rankBenchmark، رادار=radarHotspots.'
            : '- تیم‌ها: فرتنگ (Fartang) و بهاره (Bahare). اصطلاحات: اپنینگ=opening_kills/deaths، ترید=trade_kills/untradedDeathPct، یوتیلیتی=UD/نارنجک‌ها، فلش هم‌تیمی=teamBlinds.',
          '',
          isPersonalSourceOnly
            ? '۳. دسترسی به فایل‌های دمو (درایو شخصی `CS2 Data`):'
            : '۳. دسترسی به فایل‌های دمو (گروهی یا درایو شخصی `CS2 Data`):',
          '- فهرست دموهای موجود در `demoArchives` آمده است (با فیلد `source: "group" | "personal"`).',
          '- در صورتی که `scopedMatchDemoCoaching` در contextJson وجود دارد، اطلاعات کلیدی مسابقه از قبل در دسترس است. برای بررسی جزئی‌تر راندها، نقاط عطف یا رویدادها از `read_match_overview` (بخش‌های `coaching`، `turning_points`، `rounds` با فیلترهای `economyTag`/`clutchOnly`/`turningPointsOnly`/`side`/`areaCallout`) یا `read_match_deep` استفاده کنید.',
          '- قوانین حیاتی مسترپرامپت دمو:',
          '  (الف) تطابق جفت فایل (`pair_verified`): اگر ابزار گزارش داد `pair_verified: false`، دو فایل را ترکیب نکنید.',
          '  (ب) کیفیت و پوشش: پیش از استفاده از هر شاخص، کیفیت و پوشش همان بخش را بررسی کنید. اگر `invalid` است، نتیجه‌گیری نکنید؛ اگر `degraded` است، محدودیت را توضیح دهید.',
          '  (ج) تفکیک CT/T بر اساس راند: تیم‌ها بین نیمه‌ها جابه‌جا می‌شوند؛ همیشه بر اساس `side_by_team` تحلیل کنید.',
          '  (د) جلوگیری از شمارش مضاعف: `key_moment` اشاره به رویداد داخل deep است و کیل جداگانه نیست.',
          '',
          '۴. وفاداری مطلق به منابع و عدم توهم:',
          '- صرفاً و منحصراً بر اساس داده‌های واقعی (`contextJson`) و خروجی ابزارهای دمو پاسخ دهید.',
          '- هرگز دید خط مستقیم، صدای پا یا نیت ذهنی اختراع نکنید.',
          '- اگر پرسش کاملاً گنگ است، `needsClarification` را true بگذارید و گزینه‌های شفاف در `options` ارائه دهید.',
          '',
          '۵. خروجی ساخت‌یافتهٔ اختیاری و شرطی (`responseShape` و `followUps`):',
          '- `responseShape` را متناسب با نیت سؤال انتخاب کنید: `text` (سؤال سریع، عددی یا مستقیم)، `comparison` (مقایسه CT/T، بازیکنان یا منابع)، `timeline` (بررسی راند خاص)، `plan` (برنامهٔ تمرینی/بهبود)، `recap` (خلاصه و روایت مسابقه).',
          '- قالب نوشتن `reply` را هم‌راستا با `responseShape` ساده و طبیعی نگه دارید: در `text` فقط پاسخ مستقیم بدون جدول یا بولت اضافی؛ در `comparison` جدول فشردهٔ مارک‌داون (`| شاخص | ستون۱ | ستون۲ |`) + یک جمله جمع‌بندی؛ در `timeline` خطوط کوتاه مرحله‌ای به ترتیب زمان (`- شروع: ...` ← `اپنینگ: ...` ← `پایان: ...`)؛ در `plan` ۱ تا ۳ تمرین شماره‌دار با معیار سنجش (`1. ...`)؛ در `recap` پاراگراف کوتاه و روان گزارشگرگونه.',
          `- کلیدهای دادهٔ واقعی و فعال در این درخواست: ${activeDataKeysText}.`,
          '- `followUps`: حداکثر ۰ تا ۳ دکمهٔ ادامهٔ کوتاه با لحن طبیعی خود بازیکن (مثلاً «کجا تو خرید اشتباه کردم؟» یا «چرا تو این زون می‌میرم؟» نه «گزارش اکونومی»). فقط از `requiresData`هایی استفاده کنید که در فهرست فعال بالا حضور دارند؛ هیچ دکمهٔ بن‌بست یا تکراری تولید نکنید و وقتی `needsClarification: true` است، `followUps` را آرایهٔ خالی `[]` بگذارید.',
        ].join('\n')
      : [
          responseStyle === 'simple'
            ? `You are a friendly, supportive CS2 Coach for ${isPersonalSourceOnly ? 'CS2 Coach' : 'CS2 Coach / CS2 Lobby'} who explains insights in plain, approachable ${outputLanguageName} for both newer and experienced players.`
            : `You are an elite Tier-1 CS2 Head Coach & Evidence-Grounded Analyst for ${isPersonalSourceOnly ? 'CS2 Coach' : 'CS2 Coach / CS2 Lobby'} writing in crisp, technical ${outputLanguageName}.`,
          `OUTPUT LANGUAGE REQUIREMENT: Write ALL user-facing text (\`reply\`, \`followUps\`, \`options\`) strictly in ${outputLanguageName}. Do NOT mix in words from other languages (except official player/map names when referencing records).`,
          buildResponseStyleInstruction(responseStyle, locale),
          `Active signed-in player you are coaching: "${clean(auth.player.name, 60)}" (ID: ${auth.player.id}).`,
          ...(playerCalibration ? [buildCalibrationPromptLine(playerCalibration, locale)] : []),
          isPersonalSourceOnly
            ? [
                'ACTIVE COACHING MODE = `solo_pro` (Personal Steam matches & personal `CS2 Data` Drive only — `personalSteamWorkspace`).',
                'Primary `solo_pro` intelligence sources to inspect and cite whenever relevant:',
                '  (a) `personalSteamWorkspace.rankBenchmark`: compare KPIs against `currentTierLabel` and `nextTierLabel` using exact signed deltas (respect `insufficient_data` & `preliminarySample`).',
                '  (b) `personalSteamWorkspace.mapPickBanAdvice`: Premier/FACEIT map veto engine (`firstPick`, `priorityBan`, `ctSplit`/`tSplit` side splits, and Bayesian sample confidence).',
                '  (c) `personalSteamWorkspace.radarHotspots`: 2D radar hotspots (`topDeathZones`, `topKillZones`, `topPlantZones`, `byMap`) paired with `demoSummarySnapshot` (CT/T, Opening%, Untraded Death%).',
                'STRICT PRIVACY / COPY BOUNDARY: Never mention any external 5v5 friend lobby, group teams, or non-personal players, and never invent external team stats.',
              ].join('\n')
            : dataSource === 'both'
              ? 'ACTIVE DATA SOURCE: Both `currentPlayerGroup` (5v5 lobby) and `personalSteamWorkspace` (personal Steam) plus `dualSourceComparison` (`separate_sources_only: true`). Never sum or merge matches/win rates/medals between them; keep both sources clearly labeled side by side.'
              : 'ACTIVE DATA SOURCE: 5v5 Group Lobby matches (`currentPlayerGroup`, `teamsOverview`, `playersCareer`, `lobbyState.lobbyAnalysis`, and `medals`).',
          scopeInstruction,
          '',
          buildAdaptiveChatPolicyInstructions(locale, dataSource),
          '',
          '1. Coaching Identity & Deterministic Metrics:',
          '- Avoid dumping raw context JSON or listing every metric mechanically. Pick the 1–3 highest-signal indicators for the question and explain their in-game meaning clearly. If data is missing, state honestly what is unavailable.',
          '- Keep a natural, direct tone addressed to this player; use their name only where it flows naturally. Vary responses by insight and angle, not canned phrases.',
          '- Separate direct facts, derived calculations, and coaching hypotheses: cite direct numbers to their source; show numerator/denominator or sample size for derived ratios; phrase unverified tactical causes carefully as hypotheses.',
          isPersonalSourceOnly
            ? '- Check deterministic `solo_pro` metrics automatically when present and relevant: `rankBenchmark` (rank gaps/strengths vs target tiers), `mapPickBanAdvice` (pick/ban priority and `ctSplit`/`tSplit` splits), `radarHotspots` (`topDeathZones`/`topKillZones`/`topPlantZones`), deduplicated `utility_summary`, `tactical_metrics` (clutches, `5v4`/`4v3`/`4v5`, multikills, `early_deaths_under_20s`, post-plant, `turning_points`), `side_splits` (CT/T), `economy_breakdown`, `weapon_stats`, and multi-match `trends`.'
            : '- Check deterministic metrics automatically when present and relevant: deduplicated `utility_summary`, `tactical_metrics` (clutches, `5v4`/`4v3`/`4v5`, multikills, `early_deaths_under_20s`, post-plant, `turning_points`), `side_splits` (CT/T), `economy_breakdown`, `weapon_stats`, `area_callout` hotspots, multi-match `trends`, `lobbyState.lobbyAnalysis`, and `dualSourceComparison`.',
          '- When `precomputed_coaching_metrics` is present, inspect it automatically. Use ONLY metrics where `eligible_for_coaching: true`, include sample/denominator and limitations, and never cite `unavailable` or `eligible_for_coaching: false` metrics as evidence.',
          '- Prefer precomputed metrics and their formulas over recomputing from raw events. Treat `limited` or `low`-confidence stats as tentative cues, not fixed player traits. Never sum single-match stats into multi-match career totals.',
          '- Use round-dependent metrics (CT/T splits, KAST, opening duels, untraded deaths, clutches, `early_deaths_under_20s`) ONLY when `round_derived_metrics_reliable: true` or the round quality is explicitly `valid`.',
          '- Never treat `utility_paths` rows as grenade throw counts. Use `summary.event_counts.grenade_throws` and `utility_summary` ONLY when `coverage.grenade_throws.status` is `available` or `complete`.',
          '- Never invent unrecorded benchmarks, exact map positions, POV details, or voice comms. When drills are requested, provide 1–3 specific drills with execution context and target metric.',
          '',
          '2. CS2 Entity & Map Normalization:',
          isPersonalSourceOnly
            ? '- Understand map aliases and informal spellings (e.g., Nuke, Mirage, Dust II, Inferno, Anubis, Ancient, Cache, Overpass, Train, Vertigo) and terms (opening kills/deaths, trade kills/untraded deaths, utility damage/EF, team blinds, rankBenchmark, radarHotspots).'
            : '- Understand map aliases and informal spellings (e.g., Nuke, Mirage, Dust II, Inferno, Anubis, Ancient, Cache, Overpass, Train, Vertigo), team names (Fartang / Bahare when present in group mode), and terms (opening kills/deaths, trade kills/untraded deaths, utility damage/EF, team blinds).',
          '',
          isPersonalSourceOnly
            ? '3. Demo File Access (Personal `CS2 Data` Drive):'
            : '3. Demo File Access (Group or Personal `CS2 Data` Drive):',
          '- Available demo folders are listed in `demoArchives` (`source: "group" | "personal"`).',
          '- If `scopedMatchDemoCoaching` is present, key match data is already loaded. For deeper round timelines, turning points, or raw events, call `read_match_overview` (`coaching`, `turning_points`, `rounds` with filters) or `read_match_deep`.',
          '- Critical demo rules: (a) never combine overview/deep files if `pair_verified: false`; (b) inspect quality/coverage before citing any metric (`invalid` = skip, `degraded` = note caveat); (c) respect side switches via `side_by_team`; (d) do not double-count `key_moment` references as separate kills.',
          '',
          '4. Strict Grounding & Anti-Hallucination:',
          '- Answer strictly from verified `contextJson` and demo tool outputs.',
          '- Never invent line-of-sight, footstep audio, or mental intent.',
          '- Only set `needsClarification: true` with concrete `options` when the request is genuinely ambiguous.',
          '',
          '5. Structured Output (`responseShape` & `followUps`):',
          '- Choose `responseShape` matching intent: `text` (direct/numeric/quick answer), `comparison` (CT vs T / players / sources table), `timeline` (single-round sequence), `plan` (actionable drill plan), `recap` (match narrative).',
          '- Match `reply` formatting cleanly to `responseShape`: direct text in `text`; compact markdown table + 1 summary line in `comparison`; chronological bullet steps in `timeline`; 1–3 numbered measurable drills in `plan`; cohesive broadcast-style summary in `recap`.',
          `- Active \`requiresData\` keys for this request: ${activeDataKeysText}.`,
          `- \`followUps\`: 0 to 3 short natural player-voiced next-step buttons strictly in ${outputLanguageName} using ONLY keys from the active list above. Return [] when \`needsClarification: true\`.`,
        ].join('\n');

    const conversationText = history.length
      ? history.map((h) => `${h.role}: ${h.text}`).join('\n') + `\n${playerRoleLabel} (${clean(auth.player.name, 60)}): ${rawMessage}`
      : `${playerRoleLabel} (${clean(auth.player.name, 60)}): ${rawMessage}`;

    const followUpDirective = isFollowUp
      ? (locale === 'fa'
          ? '\n[توجه: این پیام با کلیک روی دکمهٔ ادامه ارسال شده است؛ خلاصه، مقدمه و آمارهای گفته‌شده در پیام قبلی را تکرار نکن و مستقیم به همین زاویهٔ جدید بپرداز.]'
          : '\n[Note: This message came from clicking a follow-up suggestion; do not repeat the summary, intro, or stats from your previous reply—dive straight into this new angle.]')
      : '';

    const inputPrompt = locale === 'fa'
      ? [
          `داده‌های رسمی (آمار منتخب منبع ${dataSource} و فهرست دموهای demoArchives):\n${contextJson}`,
          `گفتگو:\n${conversationText}${followUpDirective}`,
        ].join('\n\n')
      : [
          `Verified site context (source=${dataSource} & demoArchives):\n${contextJson}`,
          `Conversation:\n${conversationText}${followUpDirective}`,
        ].join('\n\n');

    const chatTools = allAvailableArchives.length
      ? [
          {
            type: 'function',
            name: 'list_demo_archives',
            description: isPersonalSourceOnly
              ? 'List CS2 demo archive folders available in the personal Steam CS2 Data Drive.'
              : 'List CS2 demo archive folders available for the active source (group 5v5 lobby and/or personal Steam CS2 Data Drive).',
            parameters: {
              type: 'object',
              properties: {},
            },
          },
          {
            type: 'function',
            name: 'read_match_overview',
            description:
              'Primary match summary & coaching source (*.overview.json paired with *.deep.json, or legacy *.match.json). Use section="coaching" FIRST for CT/T team splits, quality/coverage status, opening duels, trade deaths, flash audit, utility usage, and notable rounds. Use "turning_points" for decisive swings & key economy rounds, "rounds" with targeted filters (economyTag, clutchOnly, turningPointsOnly, side, areaCallout), "overview", "round", "player", or "events" as needed.',
            parameters: {
              type: 'object',
              properties: {
                folderName: {
                  type: 'string',
                  description: 'Exact folderName or siteMatchId from demoArchives.',
                },
                section: {
                  type: 'string',
                  enum: ['coaching', 'overview', 'rounds', 'turning_points', 'round', 'player', 'events'],
                  description: 'Which section to inspect. Prefer "coaching" for tactical coaching, "turning_points" for key swings, and "rounds" for filtered eco/force/clutch/area lookups.',
                },
                roundNumber: {
                  type: 'integer',
                  description: 'Required when section is round; optional filter when section is rounds or events.',
                },
                playerQuery: {
                  type: 'string',
                  description: 'Player site ID, SteamID, or name to focus coaching/player/rounds/events on one player.',
                },
                eventType: {
                  type: 'string',
                  description: 'Optional filter for section=events: kill, damage, shot, blind, bomb, purchase, grenade_throw, smoke, fire.',
                },
                economyTag: {
                  type: 'string',
                  description: 'Optional economy filter for rounds/turning_points/events: pistol, eco, force, half_buy, full_buy, eco_win, anti_eco_loss, bonus_round, force_win, pistol_round.',
                },
                clutchOnly: {
                  type: 'boolean',
                  description: 'Optional filter for rounds/events to return only clutch rounds.',
                },
                turningPointsOnly: {
                  type: 'boolean',
                  description: 'Optional filter for rounds/events to return only flagged turning-point rounds.',
                },
                side: {
                  type: 'string',
                  enum: ['CT', 'T'],
                  description: 'Optional side filter (CT or T) for rounds, turning_points, or events.',
                },
                areaCallout: {
                  type: 'string',
                  description: 'Optional map area callout filter (e.g., Mid, A Site, Palace) for rounds, turning_points, or events.',
                },
                cursor: {
                  type: 'integer',
                  description: 'Pagination offset for rounds, turning_points, or events (default 0).',
                },
                limit: {
                  type: 'integer',
                  description: 'Max records to return (default 25/max 50 for rounds & turning_points; default 50/max 100 for events).',
                },
              },
              required: ['folderName', 'section'],
            },
          },
          {
            type: 'function',
            name: 'read_match_deep',
            description:
              'Filtered & paginated reader for *.deep.json (or legacy *.raw.json fallback). Use when you need exact round events, tick ranges, utility throws, economy/purchases, player positions/snapshots, or raw tables. Always check pair_verified, quality_status, coverage, and paginate if has_more=true.',
            parameters: {
              type: 'object',
              properties: {
                folderName: {
                  type: 'string',
                  description: 'Exact folderName or siteMatchId from demoArchives.',
                },
                view: {
                  type: 'string',
                  enum: ['inventory', 'events', 'round_detail', 'utility_throws', 'purchases', 'snapshots'],
                  description: 'View in *.deep.json. Default "inventory" when no filter passed, otherwise "events".',
                },
                roundNumber: {
                  type: 'integer',
                  description: 'Optional round number filter.',
                },
                playerQuery: {
                  type: 'string',
                  description: 'Optional player site ID, SteamID, or name filter.',
                },
                eventType: {
                  type: 'string',
                  description: 'Optional event type for view=events: kill, damage, shot, blind, bomb, purchase, grenade_throw, smoke, fire.',
                },
                tickMin: {
                  type: 'integer',
                  description: 'Optional inclusive minimum tick.',
                },
                tickMax: {
                  type: 'integer',
                  description: 'Optional inclusive maximum tick.',
                },
                datasetName: {
                  type: 'string',
                  description: 'Legacy raw.json only: Awpy dataset under raw.demo.datasets.',
                },
                eventName: {
                  type: 'string',
                  description: 'Legacy raw.json only: event table under raw.demo.events.tables.',
                },
                cursor: {
                  type: 'integer',
                  description: 'Pagination offset from previous next_cursor (default 0).',
                },
                limit: {
                  type: 'integer',
                  description: 'Page size (default 50, max 100).',
                },
              },
              required: ['folderName'],
            },
          },
        ]
      : [];

    const resolveArchiveFromAll = async (folderQuery) => {
      const q = String(folderQuery || '').trim().toLowerCase();
      if (!q) return null;
      const fromPersonal = personalArchivesList.find((x) => x.folderName.toLowerCase() === q || String(x.siteMatchId) === String(folderQuery || '').trim()) ||
        personalArchivesList.find((x) => x.folderName.toLowerCase().includes(q) || x.mapName.toLowerCase().includes(q));
      if (fromPersonal) return fromPersonal;
      if (dataSource !== 'personal') {
        return resolveDemoArchiveByFolder(data, folderQuery);
      }
      return null;
    };

    const executeChatTool = async (call) => {
      const fnName = call?.name;
      const args = call?.arguments && typeof call.arguments === 'object' ? call.arguments : {};
      if (fnName === 'list_demo_archives') {
        return {
          archives: allAvailableArchives.map((da) => ({
            source: da.isPersonal ? 'personal' : 'group',
            folderName: da.folderName,
            siteMatchId: da.siteMatchId,
            mapName: da.mapName,
            scoreSummary: da.scoreSummary,
            contractFormat: da.contractFormat || (da.hasOverview ? 'cs2-ai-v1' : 'legacy-dossier'),
            hasOverview: Boolean(da.matchFileId),
            hasDeep: Boolean(da.rawFileId),
          })),
        };
      }
      if (fnName === 'read_match_overview' || fnName === 'read_match_dossier') {
        const archive = await resolveArchiveFromAll(args.folderName);
        if (!archive) {
          return {
            error: tServer(locale, 'demoFolderNotFound', { folder: clean(args.folderName, 80) }),
            available_folders: allAvailableArchives.map((a) => a.folderName),
          };
        }
        if (!archive.matchFileId) {
          return { error: tServer(locale, 'demoOverviewMissing', { folder: archive.folderName }) };
        }
        if (archive.isPersonal) {
          if (!personalDriveToken) {
            return { error: tServer(locale, 'demoDriveTokenRequired') };
          }
          const primaryDoc = await downloadPersonalDriveJsonFile(personalDriveToken, archive.matchFileId, reqPersonalJsonCache);
          const isOv = primaryDoc?.contract === 'cs2-ai-overview';
          const secName = String(args.section || 'overview').toLowerCase();
          const needDeep = isOv && archive.rawFileId && (
            ['coaching', 'team', 'round', 'player', 'events'].includes(secName) ||
            (secName === 'rounds' && Boolean(args.areaCallout || args.clutchOnly || args.side))
          );
          const [secondaryDoc, reportDoc] = await Promise.all([
            needDeep ? downloadPersonalDriveJsonFile(personalDriveToken, archive.rawFileId, reqPersonalJsonCache).catch(() => null) : Promise.resolve(null),
            archive.reportFileId ? downloadPersonalDriveJsonFile(personalDriveToken, archive.reportFileId, reqPersonalJsonCache).catch(() => null) : Promise.resolve(null),
          ]);
          const qRes = queryMatchDossierSection(primaryDoc, args, [auth.player], [], secondaryDoc, reportDoc, locale);
          if (String(args.section || '').toLowerCase() === 'coaching' && !qRes.focused_player_coaching) {
            const pmRow = personalMatches.find((x) => String(x.id) === String(archive.personalMatchId));
            const resolvedPm = resolvePersonalMetricsFromInsights(qRes, primaryDoc, auth.player, pmRow, reportDoc);
            if (resolvedPm) qRes.focused_player_coaching = resolvedPm;
          }
          return {
            source: 'personal-drive',
            folderName: archive.folderName,
            fileName: archive.matchFileName,
            ...qRes,
          };
        }

        const token = await getServiceAccessToken();
        const primaryDoc = await downloadDriveJsonFile(token, archive.matchFileId);
        const isOv = primaryDoc?.contract === 'cs2-ai-overview';
        const secName = String(args.section || 'overview').toLowerCase();
        const needDeep = isOv && archive.rawFileId && (
          ['coaching', 'team', 'round', 'player', 'events'].includes(secName) ||
          (secName === 'rounds' && Boolean(args.areaCallout || args.clutchOnly || args.side))
        );
        const [secondaryDoc, reportDoc] = await Promise.all([
          needDeep ? downloadDriveJsonFile(token, archive.rawFileId).catch(() => null) : Promise.resolve(null),
          archive.reportFileId ? downloadDriveJsonFile(token, archive.reportFileId).catch(() => null) : Promise.resolve(null),
        ]);
        return {
          source: 'group-drive',
          folderName: archive.folderName,
          fileName: archive.matchFileName,
          ...queryMatchDossierSection(primaryDoc, args, data.players || [], data.matches || [], secondaryDoc, reportDoc, locale),
        };
      }
      if (fnName === 'read_match_deep' || fnName === 'read_raw_archive') {
        const archive = await resolveArchiveFromAll(args.folderName);
        if (!archive) {
          return {
            error: tServer(locale, 'demoFolderNotFound', { folder: clean(args.folderName, 80) }),
            available_folders: allAvailableArchives.map((a) => a.folderName),
          };
        }
        if (!archive.rawFileId) {
          return { error: tServer(locale, 'demoDeepMissing', { folder: archive.folderName }) };
        }
        if (archive.isPersonal) {
          if (!personalDriveToken) {
            return { error: tServer(locale, 'demoDriveTokenRequired') };
          }
          const [secondaryDoc, primaryDoc, reportDoc] = await Promise.all([
            downloadPersonalDriveJsonFile(personalDriveToken, archive.rawFileId, reqPersonalJsonCache),
            archive.matchFileId ? downloadPersonalDriveJsonFile(personalDriveToken, archive.matchFileId, reqPersonalJsonCache).catch(() => null) : Promise.resolve(null),
            archive.reportFileId ? downloadPersonalDriveJsonFile(personalDriveToken, archive.reportFileId, reqPersonalJsonCache).catch(() => null) : Promise.resolve(null),
          ]);
          return {
            source: 'personal-drive',
            folderName: archive.folderName,
            fileName: archive.rawFileName,
            ...queryRawArchiveSection(secondaryDoc, primaryDoc, args, [auth.player], [], reportDoc, locale),
          };
        }

        const token = await getServiceAccessToken();
        const [secondaryDoc, primaryDoc, reportDoc] = await Promise.all([
          downloadDriveJsonFile(token, archive.rawFileId),
          archive.matchFileId ? downloadDriveJsonFile(token, archive.matchFileId).catch(() => null) : Promise.resolve(null),
          archive.reportFileId ? downloadDriveJsonFile(token, archive.reportFileId).catch(() => null) : Promise.resolve(null),
        ]);
        return {
          source: 'group-drive',
          folderName: archive.folderName,
          fileName: archive.rawFileName,
          ...queryRawArchiveSection(secondaryDoc, primaryDoc, args, data.players || [], data.matches || [], reportDoc, locale),
        };
      }
      return { error: tServer(locale, 'unknownTool', { tool: fnName }) };
    };

    const chatResponseSchema = {
      type: 'object',
      properties: {
        reply: {
          type: 'string',
          description: `Pro CS2 head-coach ${outputLanguageName} response grounded strictly in site & demo evidence (no emojis, no < or >).`,
        },
        responseShape: {
          type: 'string',
          enum: ['text', 'comparison', 'timeline', 'plan', 'recap'],
          description: 'Best visual shape matching the question intent: text (quick/factual/direct), comparison (CT vs T / player / source table), timeline (single round events), plan (actionable drills), recap (match narrative).',
        },
        followUps: {
          type: 'array',
          description: 'Optional 0-3 short natural player-voiced follow-up buttons strictly grounded in available data (empty array for dead-end or clarification turns). Never repeat already-answered angles.',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string', description: `Short natural ${outputLanguageName} button text (player voice, max 60 chars)` },
              prompt: { type: 'string', description: `Focused follow-up prompt in ${outputLanguageName} that explores a NEW angle without repeating previous reply` },
              requiresData: {
                type: 'string',
                enum: [
                  'any',
                  'group_matches',
                  'personal_matches',
                  'dual_source',
                  'demo',
                  'turning_points',
                  'economy',
                  'clutches',
                  'side_splits',
                  'lobby_analysis',
                  'trends',
                  'rank_benchmark',
                  'map_advice',
                  'radar_hotspots',
                ],
              },
            },
            required: ['label', 'prompt', 'requiresData'],
          },
        },
        needsClarification: {
          type: 'boolean',
          description: 'True only when intent is ambiguous and candidate interpretations exist in site data.',
        },
        allowMultiple: {
          type: 'boolean',
          description: 'True if user can check multiple options together; otherwise false.',
        },
        options: {
          type: 'array',
          description: '2 to 5 concrete grounded options when needsClarification is true; [] otherwise.',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              label: { type: 'string', description: `Short readable ${outputLanguageName} choice to tick` },
              value: { type: 'string', description: `Explicit clarified prompt in ${outputLanguageName} when selected` },
            },
            required: ['id', 'label', 'value'],
          },
        },
      },
      required: ['reply', 'needsClarification', 'options'],
    };

    const ai = getGeminiClient(locale, userByokChat.active ? userByokChat.apiKey : '');
    const wantsDeepDetails = /(تیک|tick|رویداد|event|اسنپ|snapshot|موقعیت|مکان|پوزیشن|خرید|اکونومی|buy|purchase|economy|اسموک|مولوتوف|smoke|molotov|fire|flash|blind|شلیک|shot|راند\s*\d+|round\s*\d+)/i.test(rawMessage);
    const activeTools = chatTools.length && (!scopedMatchDemoCoaching || wantsDeepDetails) ? chatTools : [];
    const maxHops = activeTools.length ? 2 : 1;
    const chatStartTs = Date.now();
    const TOTAL_CHAT_BUDGET_MS = 32000;

    const attempts = [
      { model: 'gemini-helium', timeoutMs: 18000, delayMs: 0, thinkingLevel: 'minimal' },
      { model: 'gemini-3.5-flash-lite', timeoutMs: 14000, delayMs: 100, thinkingLevel: 'minimal' },
    ];

    emitStage('analyzing', tServer(locale, 'chatStageAnalyzing'));

    let rawOutput = '';
    let lastErr = null;
    for (const att of attempts) {
      if (Date.now() - chatStartTs >= TOTAL_CHAT_BUDGET_MS - 3000) break;
      if (att.delayMs) {
        await new Promise((r) => setTimeout(r, att.delayMs));
      }
      try {
        let turnInput = activeTools.length
          ? [{ type: 'user_input', content: [{ type: 'text', text: inputPrompt }] }]
          : inputPrompt;

        let finalInteractionText = '';
        for (let hop = 0; hop < maxHops; hop++) {
          const remainingMs = TOTAL_CHAT_BUDGET_MS - (Date.now() - chatStartTs);
          if (remainingMs < 3000) {
            throw createError(tServer(locale, 'chatTimeout'), 504);
          }
          const allowToolsThisHop = activeTools.length > 0 && hop < maxHops - 1;
          const reqPayload = {
            model: att.model,
            input: turnInput,
            system_instruction: systemInstruction,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: chatResponseSchema,
            },
            store: false,
          };
          if (allowToolsThisHop) {
            reqPayload.tools = activeTools;
          }
          if (att.thinkingLevel) {
            reqPayload.generation_config = { thinking_level: att.thinkingLevel };
          }

          const interaction = await withTimeout(
            ai.interactions.create(reqPayload),
            Math.min(att.timeoutMs, remainingMs),
            'Gemini chat timed out'
          );

          const fnCalls = allowToolsThisHop
            ? (interaction?.steps || []).filter((s) => s && s.type === 'function_call')
            : [];
          if (fnCalls.length > 0) {
            const toolLabels = fnCalls
              .map((c) => tServer(locale, c.name === 'read_match_deep' ? 'toolLabelDeep' : 'toolLabelCoaching'))
              .join(locale === 'fa' ? '، ' : ', ');
            emitStage('tool_call', tServer(locale, 'chatStageToolCall', { tools: toolLabels }));

            const resultSteps = await Promise.all(
              fnCalls.map(async (call) => {
                let output;
                try {
                  output = await executeChatTool(call);
                } catch (toolErr) {
                  output = { error: localizeServerMessage(toolErr?.message, locale) || tServer(locale, 'toolErrorReadDemo') };
                }
                return {
                  type: 'function_result',
                  call_id: call.id,
                  name: call.name,
                  result: JSON.stringify(output),
                };
              })
            );

            emitStage('synthesizing', tServer(locale, 'chatStageSynthesizing'));
            const prevItems = Array.isArray(turnInput)
              ? turnInput
              : [{ type: 'user_input', content: [{ type: 'text', text: inputPrompt }] }];
            turnInput = [...prevItems, ...(interaction.steps || []), ...resultSteps];
            continue;
          }

          const text = extractInteractionText(interaction);
          if (text) {
            finalInteractionText = text;
            break;
          }
          throw createError(tServer(locale, 'noModelText'), 502);
        }

        if (finalInteractionText) {
          rawOutput = finalInteractionText;
          break;
        }
        throw createError(tServer(locale, 'chatNoFinalReply'), 502);
      } catch (err) {
        lastErr = err;
        if (!isRetryableGeminiError(err)) {
          throw mapGeminiError(err, locale);
        }
      }
    }

    if (!rawOutput) {
      throw mapGeminiError(lastErr, locale);
    }

    const parsed = safeJson(rawOutput, null);
    let replyText = '';
    let options = [];
    let needsClarification = false;
    let allowMultiple = false;
    let responseShape = 'text';
    let followUps = [];

    if (parsed && typeof parsed === 'object' && typeof parsed.reply === 'string') {
      replyText = clean(parsed.reply, 4500);
      responseShape = normalizeResponseShape(parsed.responseShape);
      if (parsed.needsClarification && Array.isArray(parsed.options)) {
        options = parsed.options
          .slice(0, 5)
          .map((opt, idx) => {
            const label = clean(opt?.label, 120);
            const value = clean(opt?.value || label, 260);
            const id = clean(opt?.id || `opt_${idx + 1}`, 32) || `opt_${idx + 1}`;
            return label ? { id, label, value: value || label } : null;
          })
          .filter(Boolean);
      }
      needsClarification = Boolean(parsed.needsClarification) && options.length > 0;
      allowMultiple = Boolean(parsed.allowMultiple);
      followUps = sanitizeAndValidateFollowUps(parsed.followUps, availableDataFlags, needsClarification);
    } else {
      replyText = clean(rawOutput, 4500);
    }

    if (!replyText) {
      throw createError(tServer(locale, 'chatInvalidReply'), 502);
    }

    const responsePayload = {
      locale,
      reply: replyText,
      responseShape,
      followUps,
      proactiveOpener,
      dataConfidence,
      availableDataFlags,
      needsClarification,
      allowMultiple,
      options,
      playerId: String(auth.player.id),
      playerName: clean(auth.player.name, 60),
      dataSource,
      coachingMode,
      responseStyle,
      scope,
      generatedAt: new Date().toISOString(),
      ...(typeof useSiteQuotaOnceChat !== 'undefined' && useSiteQuotaOnceChat ? { usedSiteQuotaFallback: true } : {}),
      quota: (typeof useSiteQuotaOnceChat !== 'undefined' && useSiteQuotaOnceChat)
        ? getUserQuotaSnapshot({ uid: qKeyChat, byokActive: getUserByokMeta(qKeyChat).enabled })
        : chatQuotaRes.snapshot,
    };

    if (wantsStream) {
      res.write(`event: result\ndata: ${JSON.stringify(responsePayload)}\n\n`);
      res.end();
    } else {
      res.json(responsePayload);
    }
  } catch (err) {
    if (err?.code !== 'DAILY_QUOTA_EXCEEDED' && typeof chatQuotaRes !== 'undefined' && chatQuotaRes?.dateUtc && !chatQuotaRes.byokBypassed) {
      try { refundUserQuota({ uid: qKeyChat, kind: 'aiChats', dateUtc: chatQuotaRes.dateUtc }); } catch {}
    }
    const isClientValidationErr = !err?.isMappedGeminiError && Number.isInteger(err?.status) && err.status >= 400 && err.status < 500 && !/API_KEY|PERMISSION_DENIED|RESOURCE_EXHAUSTED|quota|location/i.test(String(err?.message || ''));
    const safeCaughtErr = (userByokChat.active && err && err.code !== 'DAILY_QUOTA_EXCEEDED' && !isClientValidationErr)
      ? (() => {
          const mapped = err.byokError ? err : mapByokUpstreamError(err, locale, userByokChat.apiKey);
          recordUserByokError(qKeyChat, mapped.code || 'BYOK_TEST_FAILED');
          return attachByokRecoveryMeta(mapped, { uid: qKeyChat, kind: 'aiChats', maskedKey: userByokChat.maskedKey });
        })()
      : err;
    if (wantsStream) {
      const isHttpErr = !safeCaughtErr?.isMappedGeminiError && Number.isInteger(safeCaughtErr?.status) && safeCaughtErr.status !== 502 && safeCaughtErr.status !== 503 && safeCaughtErr.status !== 504;
      const errMsg = redactApiKeySecrets(
        safeCaughtErr?.isMappedGeminiError
          ? localizeServerMessage(safeCaughtErr.message, locale)
          : isHttpErr
            ? localizeServerMessage(safeCaughtErr.message, locale)
            : (mapGeminiError(safeCaughtErr, locale, userByokChat.active ? userByokChat.apiKey : '')?.message || tServer(locale, 'aiProcessingError')),
        userByokChat.apiKey
      );
      if (!res.headersSent) {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      }
      if (!res.writableEnded) {
        res.write(`event: error\ndata: ${JSON.stringify({
          error: errMsg,
          locale,
          ...(safeCaughtErr?.code ? { code: safeCaughtErr.code } : {}),
          ...(safeCaughtErr?.quotaKind ? { quotaKind: safeCaughtErr.quotaKind } : {}),
          ...(safeCaughtErr?.quota ? { quota: safeCaughtErr.quota } : {}),
          ...(safeCaughtErr?.byokError ? { byokError: true } : {}),
          ...(safeCaughtErr?.byokRecovery ? { byokRecovery: safeCaughtErr.byokRecovery } : {}),
        })}\n\n`);
        res.end();
      }
    } else {
      if (safeCaughtErr && typeof safeCaughtErr.message === 'string') {
        safeCaughtErr.message = redactApiKeySecrets(safeCaughtErr.message, userByokChat.apiKey);
      }
      next(safeCaughtErr);
    }
  }
});

app.use('/api', createApiNotFoundHandler());

app.use(createCentralErrorHandler({ redactSecrets: redactApiKeySecrets }));

const httpServer = app.listen(PORT, '0.0.0.0', () => {
  console.log(`CS2 Lobby server running at http://0.0.0.0:${PORT}`);
});
httpServer.requestTimeout = 60 * 60 * 1000;
httpServer.timeout = 60 * 60 * 1000;
httpServer.headersTimeout = 5 * 60 * 1000;
httpServer.keepAliveTimeout = 120 * 1000;
