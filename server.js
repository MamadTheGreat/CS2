import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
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
import {
  computeRankBenchmarkComparison,
} from './server/services/rank-engine.js';
import {
  personalMapAdviceEngine,
  sanitizeSideSplitsByMapInput,
  buildLobbyDraftMapAdvice,
} from './server/services/map-advice.js';
import {
  getGeminiClient,
  withTimeout,
  verifyGeminiApiKeyLive,
  isRetryableGeminiError,
  mapGeminiError,
  extractInteractionText,
} from './server/services/gemini.js';
import {
  sanitizePlayerCalibrationContext,
  buildCalibrationPromptLine,
  sanitizeRadarFocusInput,
  buildRadarFocusPromptInstruction,
  normalizeResponseStyle,
  buildResponseStyleInstruction,
  buildAdaptiveChatPolicyInstructions,
  normalizeResponseShape,
  buildChatAvailableDataFlags,
  sanitizeAndValidateFollowUps,
  buildProactiveChatOpener,
  sanitizePersonalMatchesInput,
  computeMultiMatchTrends,
  compareGroupVsPersonalProfiles,
  buildPersonalDemoArchivesList,
  computePersonalTacticalProfile,
  matchMatchesScope,
  computePlayerTacticalProfile,
  buildChatbotSiteContext,
} from './server/services/ai-context.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Analytics, trends, map advice, lobby analysis, and tactical profiles extracted to /server/services/map-advice.js and /server/services/ai-context.js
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

// Calibration, rank benchmark engine, and 2D radarFocus helpers extracted to /server/services/rank-engine.js and /server/services/ai-context.js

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
    const token = await getServiceAccessToken();
    const data = token ? await getAppDataFromSheets(token) : getMemoryAppData();
    if (token) setAppDataSnapshot(data);
    res.json(buildLobbyDraftMapAdvice(data, { body: req.body, locale }));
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

// Gemini client, error mapping, and group tactical profile helpers extracted to /server/services/gemini.js and /server/services/ai-context.js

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

// Chat policy, response style/shape, follow-ups, and proactive openers extracted to /server/services/ai-context.js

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

// Chatbot context builder and Gemini interaction text extractor extracted to /server/services/ai-context.js and /server/services/gemini.js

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
