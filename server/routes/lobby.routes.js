/* CS2 Coach 5v5 Lobby Management & Invitation Link Routes (/server/routes/lobby.routes.js) */
import { resolveRequestLocale, tServer } from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';
import { createPolicyRouter } from '../middleware/route-policy.js';
import {
  requireAdmin,
  setPlayerSessionCookie,
  signFirebaseSessionToken,
  isSyntheticPublicUserId,
} from '../middleware/auth.js';
import {
  APP_ROLE,
  ALLOW_NATIVE_BZIP2,
  DEDUPE_CACHE_TTL_SEC,
  DRIVE_FOLDER_ID,
  DRIVE_DEMO_FOLDER_ID,
  DRIVE_DEMO_ROOT_NAME,
} from '../config/env.js';
import {
  prepareAndUploadDemoArchive,
  commitDemoArchiveRecord,
  finalizeDemoJobForMatch,
  getOrRestoreDemoJob,
  recordClubSteamPlayerMappings,
  getDemoDecompressionCapabilities,
  getMatchDedupeStats,
  cleanUserDriveToken,
} from '../services/demo-pipeline.js';
import { getDemoQueueStats } from '../services/demo-queue.js';
import { getPipelineTelemetrySnapshot } from '../services/pipeline-telemetry.js';
import { getSteamBansCacheStats } from '../services/steam.js';
import { listProviderStatuses } from '../services/providers/registry.js';
import { syncPollingScheduler } from '../services/sync-scheduler.js';
import { matchDossierPlayer, computeDossierCoachingInsights } from '../services/demo-insights.js';
import { buildLobbyDraftMapAdvice } from '../services/map-advice.js';
import { buildClubOpponentScouting, buildClubStratInsights } from '../services/club-scouting.js';
import {
  uid,
  clean,
  num,
  safeJson,
  normalizeClubStratSlug,
  evaluateSingleGoalAgainstMatch,
  normalizeLinkedEmail,
  canonicalInviteCode,
  hashInviteCode,
  generateLobbyInviteCode,
  safeEqualHexDigest,
  isInviteActive,
  buildAdminLobbyLinksView,
  getServiceAccountCreds,
  getServiceAccessToken,
  sheetsFetch,
  validateImageDataUrl,
  uploadImageToDrive,
  lobbyAction,
  ensureSheetsBootstrapped,
  getAppDataFromSheets,
  savePlayerToSheet,
  savePlayerAccountToSheet,
  saveCategoryToSheet,
  saveMapToSheet,
  saveMatchToSheet,
  deleteFromSheet,
  saveLobbyToSheet,
  memoryStore,
  syncMedalsInMemory,
  getMemoryAppData,
  saveCategoryInMemory,
  saveMapInMemory,
  savePlayerInMemory,
  savePlayerAccountInMemory,
  saveMatchInMemory,
  setAppDataSnapshot,
  clearAppDataSnapshot,
  loadCurrentAppData,
  loadPlayerAccountsForAuth,
  persistPlayerAccountRecord,
  buildFirebasePlayerContext,
  savePlayerGoalForPlayer,
  loadAllPlayerGoalsMap,
  loadClubStrats,
  saveClubStrat,
  deleteClubStrat,
} from '../services/sheets-store.js';

export function buildAdminPipelineHealthPayload({
  locale = 'fa',
  queueStats = null,
  telemetry = null,
  decompression = null,
  dedupeStats = null,
  banCache = null,
  schedulerStats = null,
  adapters = null,
} = {}) {
  const q = queueStats && typeof queueStats === 'object' ? queueStats : {};
  const t = telemetry && typeof telemetry === 'object' ? telemetry : {};
  const d = decompression && typeof decompression === 'object' ? decompression : {};
  const dd = dedupeStats && typeof dedupeStats === 'object' ? dedupeStats : {};
  const bc = banCache && typeof banCache === 'object' ? banCache : {};
  const sc = schedulerStats && typeof schedulerStats === 'object' ? schedulerStats : {};
  const providerErrors = t.providerErrors && typeof t.providerErrors === 'object' ? t.providerErrors : {};

  const nativeToolNames = d.nativeTools && typeof d.nativeTools === 'object'
    ? Object.keys(d.nativeTools).filter((k) => Boolean(d.nativeTools[k]))
    : [];

  const safeQueue = {
    driver: q.driver === 'redis' ? 'redis' : 'memory',
    appRole: typeof q.appRole === 'string' && q.appRole ? q.appRole : String(APP_ROLE || 'all'),
    workerEnabled: q.workerEnabled !== undefined ? Boolean(q.workerEnabled) : (APP_ROLE === 'all' || APP_ROLE === 'worker'),
    active: Math.max(0, Math.floor(Number(q.active) || 0)),
    queued: Math.max(0, Math.floor(Number(q.queued) || 0)),
    maxConcurrent: Math.max(1, Math.floor(Number(q.maxConcurrent) || 2)),
    maxQueued: Math.max(1, Math.floor(Number(q.maxQueued) || 6)),
    ...(q.driver === 'redis'
      ? { configured: Boolean(q.configured), connected: Boolean(q.connected) }
      : {}),
  };

  const rawAdapters = Array.isArray(adapters) ? adapters : listProviderStatuses({ locale });
  const safeAdapters = rawAdapters.map((a) => {
    const id = clean(String(a?.id || ''), 32).toLowerCase();
    const errRec = providerErrors[id] || null;
    return {
      id,
      label: clean(String(a?.label || id), 48),
      supportTier: clean(String(a?.supportTier || 'manual_import'), 32),
      configured: Boolean(a?.configured),
      autoSyncSupported: Boolean(a?.autoSyncSupported),
      manualImportSupported: a?.manualImportSupported !== false,
      upstreamProvider: a?.upstreamProvider ? clean(String(a.upstreamProvider), 32) : null,
      statusCode: clean(String(a?.statusCode || ''), 48),
      errorCount: Math.max(0, Math.floor(Number(errRec?.errorCount) || 0)),
      lastErrorCode: errRec?.lastCode ? clean(String(errRec.lastCode), 48) : null,
      lastErrorAt: errRec?.lastAt ? String(errRec.lastAt) : null,
    };
  });

  const ddHits = Math.max(0, Math.floor(Number(dd.hits) || 0));
  const ddMisses = Math.max(0, Math.floor(Number(dd.misses) || 0));
  const ddTotal = ddHits + ddMisses;

  const isDegraded = safeQueue.driver === 'redis' && safeQueue.connected === false;
  return {
    ok: true,
    status: isDegraded ? 'degraded' : 'healthy',
    role: String(APP_ROLE || 'all'),
    uptimeSec: Math.max(0, Math.floor(Number(process.uptime()) || 0)),
    generatedAt: new Date().toISOString(),
    queue: safeQueue,
    pipeline: {
      totalCompletedJobs: Math.max(0, Math.floor(Number(t.totalCompletedJobs) || 0)),
      totalFailedJobs: Math.max(0, Math.floor(Number(t.totalFailedJobs) || 0)),
      totalDedupeHits: Math.max(0, Math.floor(Number(t.totalDedupeHits) || 0)),
      dedupeHitRatePct: t.dedupeHitRatePct ?? null,
      demoExpiredCount: Math.max(0, Math.floor(Number(t.demoExpiredCount) || 0)),
      demoExpiredRatePct: t.demoExpiredRatePct ?? null,
      avgParseDurationMs: t.avgParseDurationMs ?? null,
      maxParseDurationMs: t.maxParseDurationMs ?? null,
      parseSampleCount: Math.max(0, Math.floor(Number(t.parseSampleCount) || 0)),
      avgReplaySizeBytes: t.avgReplaySizeBytes ?? null,
      replaySampleCount: Math.max(0, Math.floor(Number(t.replaySampleCount) || 0)),
      lastCompletedAt: t.lastCompletedAt || null,
      lastFailedAt: t.lastFailedAt || null,
      recentErrorsByCode: Array.isArray(t.recentErrorsByCode)
        ? t.recentErrorsByCode.slice(0, 8).map((e) => ({
          code: clean(String(e?.code || 'UNKNOWN'), 48),
          count: Math.max(0, Math.floor(Number(e?.count) || 0)),
        }))
        : [],
    },
    decompression: {
      allowNativeBzip2: d.allowNativeBzip2 !== undefined ? Boolean(d.allowNativeBzip2) : Boolean(ALLOW_NATIVE_BZIP2),
      preferredEngine: clean(String(d.preferredEngine || 'unbzip2-stream'), 32),
      nativeTools: nativeToolNames,
    },
    dedupe: {
      enabled: dd.enabled !== undefined ? Boolean(dd.enabled) : DEDUPE_CACHE_TTL_SEC > 0,
      ttlSec: dd.ttlSec !== undefined ? Math.max(0, Math.floor(Number(dd.ttlSec) || 0)) : DEDUPE_CACHE_TTL_SEC,
      entries: Math.max(0, Math.floor(Number(dd.entries) || 0)),
      totalBytes: Math.max(0, Math.floor(Number(dd.totalBytes) || 0)),
      hits: ddHits,
      misses: ddMisses,
      hitRatePct: ddTotal > 0 ? Number(((ddHits / ddTotal) * 100).toFixed(1)) : null,
    },
    banCache: {
      size: Math.max(0, Math.floor(Number(bc.size) || 0)),
      maxSize: Math.max(1, Math.floor(Number(bc.maxSize) || 5000)),
      ttlMs: Math.max(0, Math.floor(Number(bc.ttlMs) || 0)),
      hits: Math.max(0, Math.floor(Number(bc.hits) || 0)),
      misses: Math.max(0, Math.floor(Number(bc.misses) || 0)),
      hitRatePct: bc.hitRatePct ?? null,
    },
    scheduler: {
      enabled: Boolean(sc.enabled),
      running: Boolean(sc.running),
      totalTicks: Math.max(0, Math.floor(Number(sc.totalTicks) || 0)),
      totalUsersChecked: Math.max(0, Math.floor(Number(sc.totalUsersChecked) || 0)),
      totalBackoffs: Math.max(0, Math.floor(Number(sc.totalBackoffs) || 0)),
      trackedUsers: Math.max(0, Math.floor(Number(sc.trackedUsers) || 0)),
      pendingWebhookDeliveries: Math.max(0, Math.floor(Number(sc.pendingWebhookDeliveries) || 0)),
      lastTickAt: sc.lastTickAt || null,
    },
    adapters: safeAdapters,
  };
}

export async function evaluateActiveGoalsForGroupMatch({
  matchId,
  isEdit = false,
  hasDemoJob = false,
  matchInput = {},
  preparedDemo = null,
  locale = 'fa',
}) {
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

export function registerLobbyRoutes(app, { requirePlayerAuth, requireAdminOrPlayer, invalidateAiCache }) {
  const policy = createPolicyRouter(app, { requirePlayerAuth, requireAdminOrPlayer });

  async function verifyPipelineHealthAdmin(req) {
    const locale = resolveRequestLocale(req);
    const bodyPin = req.body && typeof req.body === 'object' ? req.body.pin : undefined;
    const headerPin = req.headers?.['x-admin-pin'];
    const candidatePin = String(bodyPin ?? headerPin ?? '').trim();

    if (candidatePin) {
      requireAdmin(candidatePin, locale);
      return { locale, role: 'admin', isAdmin: true, isLobbyMember: true, ownerKey: 'admin' };
    }

    let playerSession = null;
    if (typeof requirePlayerAuth === 'function') {
      playerSession = await requirePlayerAuth(req).catch(() => null);
    }
    if (playerSession) {
      throw createError(tServer(locale, 'adminOnlyForbidden'), 403);
    }
    throw createError(tServer(locale, 'invalidAdminPin'), 401);
  }

  policy.post(
    '/api/draft/map-advice',
    {
      access: 'public_read',
      rateLimitProfile: 'public',
      rateLimitBucket: 'draft_map_advice',
      rateLimitMax: 45,
      rateLimitWindowMs: 60_000,
      requireOriginCheck: false,
      maxBodyBytes: 256 * 1024,
      description: 'Public read-only 5v5 draft map advice calculation',
    },
    async (req, res, next) => {
      try {
        const locale = resolveRequestLocale(req);
        const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
        const token = await getServiceAccessToken();
        const data = token ? await getAppDataFromSheets(token) : getMemoryAppData();
        if (token) setAppDataSnapshot(data);
        res.json(buildLobbyDraftMapAdvice(data, { body, locale }));
      } catch (err) {
        next(err);
      }
    }
  );

  policy.post(
    '/api/save',
    {
      access: 'club_admin',
      allowPublicUser: false,
      rateLimitProfile: 'admin',
      maxBodyBytes: 12 * 1024 * 1024,
      description: 'Admin save players, accounts, teams, maps, categories, or matches',
    },
    async (req, res, next) => {
      try {
        const locale = resolveRequestLocale(req);
        const payload = req.body || {};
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
          await saveMapToSheet(token, item);
        } else if (type === 'matches') {
          const isMatchEdit = Boolean(item.id);
          const hasDemoJob = Boolean(item.demoJobId);
          const hasMappedPlayers = Array.isArray(item.players) && item.players.some((p) => p && String(p.playerId || '').trim());
          if (hasDemoJob && !hasMappedPlayers) {
            throw createError(
              locale === 'en'
                ? 'Map the extracted demo players to club members before saving this match.'
                : 'پیش از ثبت مسابقهٔ دمو، حداقل یک بازیکن دمو را به اعضای کلاب تطبیق دهید.',
              400
            );
          }
          const adminDriveToken = cleanUserDriveToken(req.headers['x-drive-access-token'] || '');
          const savedInfo = await saveMatchToSheet(token, item, adminDriveToken);
          if (item.demoPlayerMap && typeof item.demoPlayerMap === 'object') {
            const jobObj = item.demoJobId ? await getOrRestoreDemoJob(String(item.demoJobId)).catch(() => null) : null;
            recordClubSteamPlayerMappings(item.demoPlayerMap, jobObj?.preview?.players || []);
          }
          await evaluateActiveGoalsForGroupMatch({
            matchId: savedInfo?.id || item.id,
            isEdit: isMatchEdit,
            hasDemoJob,
            matchInput: item,
            preparedDemo: savedInfo?.preparedDemo || null,
            locale,
          }).catch(() => {});
        }
        clearAppDataSnapshot();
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
          saveMapInMemory(item);
        } else if (type === 'matches') {
          const isMatchEdit = Boolean(item.id);
          const hasDemoJob = Boolean(item.demoJobId);
          const hasMappedPlayers = Array.isArray(item.players) && item.players.some((p) => p && String(p.playerId || '').trim());
          if (hasDemoJob && !hasMappedPlayers) {
            throw createError(
              locale === 'en'
                ? 'Map the extracted demo players to club members before saving this match.'
                : 'پیش از ثبت مسابقهٔ دمو، حداقل یک بازیکن دمو را به اعضای کلاب تطبیق دهید.',
              400
            );
          }
          const adminDriveToken = cleanUserDriveToken(req.headers['x-drive-access-token'] || '');
          const savedMatchId = isMatchEdit ? clean(item.id, 80) : uid();
          let preparedDemo = null;
          if (item.demoJobId) {
            preparedDemo = await prepareAndUploadDemoArchive({
              token: null,
              driveToken: adminDriveToken,
              matchId: savedMatchId,
              matchInput: item,
              score1: num(item.score1),
              score2: num(item.score2),
              t1: clean(item.team1Id, 80),
              t2: clean(item.team2Id, 80),
              matchDate: new Date(item.date || Date.now()).toISOString(),
            });
          }
          saveMatchInMemory(isMatchEdit ? item : { ...item, presetId: savedMatchId });
          if (preparedDemo) {
            await commitDemoArchiveRecord({ token: null, prepared: preparedDemo });
          }
          if (item.demoPlayerMap && typeof item.demoPlayerMap === 'object') {
            const jobObj = item.demoJobId ? await getOrRestoreDemoJob(String(item.demoJobId)).catch(() => null) : null;
            recordClubSteamPlayerMappings(item.demoPlayerMap, jobObj?.preview?.players || []);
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
    }
  );

  policy.post(
    '/api/delete',
    {
      access: 'club_admin',
      allowPublicUser: false,
      rateLimitProfile: 'admin',
      maxBodyBytes: 32 * 1024,
      description: 'Admin delete players, teams, maps, categories, or matches',
    },
    async (req, res, next) => {
      try {
        const payload = req.body || {};
        const key = payload.type;
        if (!['players', 'teams', 'maps', 'matches', 'categories'].includes(key)) {
          throw createError('درخواست نامعتبر است.', 400);
        }

      const token = await getServiceAccessToken();
      if (token) {
        await deleteFromSheet(token, key, payload.id);
        clearAppDataSnapshot();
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
    }
  );

  policy.post(
    '/api/lobby',
    {
      access: 'club_member',
      allowPublicUser: false,
      rateLimitProfile: 'user',
      maxBodyBytes: 512 * 1024,
      description: 'Club 5v5 lobby state mutation (strictly blocks public_user)',
    },
    async (req, res, next) => {
      try {
        const locale = resolveRequestLocale(req);
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const rawState = body.state;
        if (!rawState || typeof rawState !== 'object' || Array.isArray(rawState)) {
          throw createError(tServer(locale, 'invalidRequest'), 400);
        }
        const token = await getServiceAccessToken();
        if (token) {
          res.json(await saveLobbyToSheet(token, rawState));
        } else {
          const activeMaps = memoryStore.maps.length ? memoryStore.maps : [];
          memoryStore.lobby = lobbyAction(memoryStore.lobby, rawState, activeMaps);
          res.json(getMemoryAppData());
        }
      } catch (err) {
        next(err);
      }
    }
  );

  policy.get(
    '/api/lobby/strats',
    {
      access: 'club_member',
      allowPublicUser: false,
      rateLimitProfile: 'user',
      description: 'List 5v5 club strategies',
    },
    async (req, res, next) => {
      try {
        const mapFilter = clean(req.query?.map, 32);
        const strats = await loadClubStrats({ mapFilter });
        res.json({ ok: true, strats });
      } catch (err) {
        next(err);
      }
    }
  );

  policy.get(
    '/api/lobby/strats/insights',
    {
      access: 'club_member',
      allowPublicUser: false,
      rateLimitProfile: 'user',
      description: 'Get recurring 5v5 club strength/weakness patterns for club strat board seeding',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
        const locale = auth.locale || resolveRequestLocale(req);
        const token = await getServiceAccessToken();
        const data = token ? await getAppDataFromSheets(token) : getMemoryAppData();
        if (token) setAppDataSnapshot(data);
        const targetTeamId = clean(req.query?.targetTeamId, 80);
        const rawMap = clean(req.query?.map, 32);
        const mapSlug = rawMap && rawMap.toLowerCase() !== 'all' ? normalizeClubStratSlug(rawMap) : '';
        const side = String(req.query?.side || 'T').trim().toUpperCase() === 'CT' ? 'CT' : 'T';
        res.json(buildClubStratInsights(data, { targetTeamId, mapSlug, side, locale }));
      } catch (err) {
        next(err);
      }
    }
  );

  policy.post(
    '/api/lobby/strats',
    {
      access: 'club_member',
      allowPublicUser: false,
      rateLimitProfile: 'user',
      maxBodyBytes: 2 * 1024 * 1024,
      description: 'Create or update 5v5 club strategy',
    },
    async (req, res, next) => {
      try {
        const locale = resolveRequestLocale(req);
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const auth = req.authContext;
        const rawStrat = body.strat && typeof body.strat === 'object' && !Array.isArray(body.strat)
          ? body.strat
          : body;
        if (!rawStrat || typeof rawStrat !== 'object' || Array.isArray(rawStrat)) {
          throw createError(tServer(auth.locale || locale, 'invalidRequest'), 400);
        }
        const cleanInput = { ...rawStrat };
        delete cleanInput.pin;
        const authorMeta = {
          authorPlayerId: auth.role === 'admin' ? 'admin' : clean(auth.player?.id || auth.ownerKey, 80),
          authorName: auth.role === 'admin' ? 'Admin' : clean(auth.player?.name || 'Club Member', 60),
        };
        const result = await saveClubStrat(cleanInput, authorMeta, auth.locale || locale);
        res.json({ ok: true, strat: result.strat, strats: result.strats });
      } catch (err) {
        next(err);
      }
    }
  );

  policy.delete(
    '/api/lobby/strats/:id',
    {
      access: 'club_member',
      allowPublicUser: false,
      rateLimitProfile: 'user',
      description: 'Delete 5v5 club strategy',
    },
    async (req, res, next) => {
      try {
        const locale = resolveRequestLocale(req);
        const auth = req.authContext;
        const stratId = clean(req.params?.id, 80);
        if (!stratId) {
          throw createError(tServer(auth.locale || locale, 'stratNotFound'), 400);
        }
        const result = await deleteClubStrat(stratId);
        res.json({ ok: true, deleted: result.deleted, id: result.id, strats: result.strats });
      } catch (err) {
        next(err);
      }
    }
  );

  policy.get(
    '/api/lobby/scouting',
    {
      access: 'club_member',
      allowPublicUser: false,
      rateLimitProfile: 'user',
      description: 'Get 5v5 club opponent scouting report',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
        const locale = auth.locale || resolveRequestLocale(req);
        const token = await getServiceAccessToken();
        const data = token ? await getAppDataFromSheets(token) : getMemoryAppData();
        if (token) setAppDataSnapshot(data);
        const targetTeamId = clean(req.query?.targetTeamId, 80);
        const targetPlayerId = clean(req.query?.targetPlayerId, 80);
        res.json(buildClubOpponentScouting(data, { targetTeamId, targetPlayerId, locale }));
      } catch (err) {
        next(err);
      }
    }
  );

  policy.post(
    '/api/lobby/scouting',
    {
      access: 'club_member',
      allowPublicUser: false,
      rateLimitProfile: 'user',
      maxBodyBytes: 128 * 1024,
      description: 'Compute 5v5 club opponent scouting report',
    },
    async (req, res, next) => {
      try {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const auth = req.authContext;
        const locale = auth.locale || resolveRequestLocale(req);
        const token = await getServiceAccessToken();
        const data = token ? await getAppDataFromSheets(token) : getMemoryAppData();
        if (token) setAppDataSnapshot(data);
        const targetTeamId = clean(body.targetTeamId, 80);
        const targetPlayerId = clean(body.targetPlayerId, 80);
        res.json(buildClubOpponentScouting(data, { targetTeamId, targetPlayerId, locale }));
      } catch (err) {
        next(err);
      }
    }
  );

  policy.post(
    '/api/admin/lobby-links/status',
    {
      access: 'club_admin',
      allowPublicUser: false,
      rateLimitProfile: 'auth',
      maxBodyBytes: 32 * 1024,
      description: 'Admin inspect lobby Google link statuses',
    },
    async (req, res, next) => {
      try {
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
    }
  );

  policy.post(
    '/api/admin/drive-config',
    {
      access: 'club_admin',
      allowPublicUser: false,
      rateLimitProfile: 'auth',
      maxBodyBytes: 32 * 1024,
      description: 'Admin inspect configured Google Drive demo folder metadata',
    },
    async (req, res, next) => {
      try {
        const saCreds = getServiceAccountCreds();
        const targetFolderId = DRIVE_DEMO_FOLDER_ID || '1Z0TQT8QzL2oflGgl1qwqFGE-8EVmLEjV';
        res.set('Cache-Control', 'no-store');
        res.json({
          ok: true,
          demoFolderId: targetFolderId,
          rootFolderId: DRIVE_FOLDER_ID || '',
          targetFolderId,
          demoRootName: DRIVE_DEMO_ROOT_NAME || 'demo-extractor',
          folderUrl: targetFolderId ? `https://drive.google.com/drive/folders/${encodeURIComponent(targetFolderId)}` : '',
          hasServiceAccount: Boolean(saCreds?.client_email),
          serviceAccountEmail: String(saCreds?.client_email || ''),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  async function handleAdminPipelineHealth(req, res, next) {
    try {
      const locale = resolveRequestLocale(req);
      res.set('Cache-Control', 'no-store');
      const [queueStats, decompression, dedupeStats] = await Promise.all([
        Promise.resolve().then(() => getDemoQueueStats()).catch(() => null),
        Promise.resolve().then(() => getDemoDecompressionCapabilities()).catch(() => null),
        getMatchDedupeStats().catch(() => null),
      ]);
      const payload = buildAdminPipelineHealthPayload({
        locale,
        queueStats,
        telemetry: getPipelineTelemetrySnapshot(),
        decompression,
        dedupeStats,
        banCache: getSteamBansCacheStats(),
        schedulerStats: syncPollingScheduler.getStats(),
        adapters: listProviderStatuses({ locale }),
      });
      res.status(200).json(payload);
    } catch (err) {
      next(err);
    }
  }

  policy.get(
    '/api/admin/pipeline-health',
    {
      access: 'club_admin',
      allowPublicUser: false,
      rateLimitProfile: 'auth',
      description: 'Admin read demo pipeline health metrics',
    },
    handleAdminPipelineHealth,
    { requireAdminAuth: verifyPipelineHealthAdmin }
  );
  policy.post(
    '/api/admin/pipeline-health',
    {
      access: 'club_admin',
      allowPublicUser: false,
      rateLimitProfile: 'auth',
      maxBodyBytes: 32 * 1024,
      description: 'Admin read demo pipeline health metrics (POST)',
    },
    handleAdminPipelineHealth,
    { requireAdminAuth: verifyPipelineHealthAdmin }
  );

  policy.post(
    '/api/admin/lobby-links/link',
    {
      access: 'club_admin',
      allowPublicUser: false,
      rateLimitProfile: 'auth',
      maxBodyBytes: 32 * 1024,
      description: 'Admin link or unlink Google email for a club member',
    },
    async (req, res, next) => {
      try {
        const locale = resolveRequestLocale(req);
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
    }
  );

  policy.post(
    '/api/admin/lobby-links/invite',
    {
      access: 'club_admin',
      allowPublicUser: false,
      rateLimitProfile: 'auth',
      maxBodyBytes: 32 * 1024,
      description: 'Admin issue or revoke club member invite code',
    },
    async (req, res, next) => {
      try {
        const locale = resolveRequestLocale(req);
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
    }
  );

  policy.post(
    '/api/player/link-lobby-invite',
    {
      access: 'solo_owner',
      rateLimitProfile: 'auth',
      maxBodyBytes: 32 * 1024,
      description: 'Redeem club invite code for authenticated Google user',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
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
    }
  );

  policy.post(
    '/api/player/unlink-lobby-google',
    {
      access: 'solo_owner',
      rateLimitProfile: 'auth',
      maxBodyBytes: 32 * 1024,
      description: 'Unlink Google email from club member account',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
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
    }
  );
}
