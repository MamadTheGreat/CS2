/* CS2 Coach Public Read-Only & Discovery API Routes (/server/routes/public.routes.js) */
import fs from 'node:fs';
import path from 'node:path';
import { loadPublicFirebaseConfig } from '../config/firebase-config.js';
import {
  APP_ROLE,
  ALLOW_NATIVE_BZIP2,
  DEDUPE_CACHE_TTL_SEC,
} from '../config/env.js';
import { resolveRequestLocale, tServer } from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';
import { checkPublicRouteRateLimit, checkSteamResolveRateLimit } from '../middleware/rate-limit.js';
import { fetchSteamPublicProfile, getPlayerBansBatch, resolveSteamIdFromInput } from '../services/steam.js';
import { computeDossierCoachingInsights } from '../services/demo-insights.js';
import { getDemoQueueStats } from '../services/demo-queue.js';
import {
  getDemoDecompressionCapabilities,
  getMatchDedupeStats,
} from '../services/demo-pipeline.js';
import {
  clean,
  num,
  numOrNull,
  getServiceAccessToken,
  getAppDataFromSheets,
  getMemoryAppData,
  setAppDataSnapshot,
  listDriveDemoArchives,
  downloadDriveJsonFile,
} from '../services/sheets-store.js';

export function buildPublicHealthPayload({
  queueStats = null,
  decompression = null,
  dedupeStats = null,
  uptimeSec,
  appRole = APP_ROLE,
  nodeVersion = process.version,
} = {}) {
  const q = queueStats && typeof queueStats === 'object' ? queueStats : {};
  const d = decompression && typeof decompression === 'object' ? decompression : {};
  const dd = dedupeStats && typeof dedupeStats === 'object' ? dedupeStats : {};

  const safeQueue = {
    driver: q.driver === 'redis' ? 'redis' : 'memory',
    appRole: typeof q.appRole === 'string' && q.appRole ? q.appRole : appRole,
    workerEnabled: q.workerEnabled !== undefined ? Boolean(q.workerEnabled) : (appRole === 'all' || appRole === 'worker'),
    active: Math.max(0, Math.floor(Number(q.active) || 0)),
    queued: Math.max(0, Math.floor(Number(q.queued) || 0)),
    maxConcurrent: Math.max(1, Math.floor(Number(q.maxConcurrent) || 2)),
    maxQueued: Math.max(1, Math.floor(Number(q.maxQueued) || 6)),
    ...(q.driver === 'redis'
      ? { configured: Boolean(q.configured), connected: Boolean(q.connected) }
      : {}),
  };

  const nativeToolNames = d.nativeTools && typeof d.nativeTools === 'object'
    ? Object.keys(d.nativeTools).filter((k) => Boolean(d.nativeTools[k]))
    : [];
  const safeDecomp = {
    allowNativeBzip2: d.allowNativeBzip2 !== undefined ? Boolean(d.allowNativeBzip2) : Boolean(ALLOW_NATIVE_BZIP2),
    preferredEngine: clean(d.preferredEngine || 'unbzip2-stream', 32),
    nativeTools: nativeToolNames,
  };

  const safeDedupe = {
    enabled: dd.enabled !== undefined ? Boolean(dd.enabled) : DEDUPE_CACHE_TTL_SEC > 0,
    ttlSec: dd.ttlSec !== undefined ? Math.max(0, Math.floor(Number(dd.ttlSec) || 0)) : DEDUPE_CACHE_TTL_SEC,
    entries: Math.max(0, Math.floor(Number(dd.entries) || 0)),
    totalBytes: Math.max(0, Math.floor(Number(dd.totalBytes) || 0)),
    hits: Math.max(0, Math.floor(Number(dd.hits) || 0)),
    misses: Math.max(0, Math.floor(Number(dd.misses) || 0)),
  };

  const isDegraded = safeQueue.driver === 'redis' && safeQueue.connected === false;
  return {
    ok: true,
    status: isDegraded ? 'degraded' : 'healthy',
    service: 'matchmind-cs2',
    role: String(appRole || 'all'),
    uptimeSec: Math.max(0, Math.floor(Number(uptimeSec ?? process.uptime()) || 0)),
    nodeVersion: String(nodeVersion || ''),
    queue: safeQueue,
    decompression: safeDecomp,
    dedupe: safeDedupe,
    timestamp: new Date().toISOString(),
  };
}

export function registerPublicRoutes(app, { rootDir, requirePlayerAuth }) {
  let cachedSampleMatchRaw = null;

  app.get('/api/health', async (req, res, next) => {
    try {
      checkPublicRouteRateLimit(req, { bucket: 'health', maxCount: 120, windowMs: 60_000 });
      res.set('Cache-Control', 'no-store');
      const [queueStats, decompression, dedupeStats] = await Promise.all([
        Promise.resolve().then(() => getDemoQueueStats()).catch(() => null),
        Promise.resolve().then(() => getDemoDecompressionCapabilities()).catch(() => null),
        getMatchDedupeStats().catch(() => null),
      ]);
      const payload = buildPublicHealthPayload({ queueStats, decompression, dedupeStats });
      res.status(200).json(payload);
    } catch (err) {
      if (err?.status === 429 || err?.statusCode === 429) return next(err);
      res.status(503).json({
        ok: false,
        status: 'unhealthy',
        service: 'matchmind-cs2',
        timestamp: new Date().toISOString(),
      });
    }
  });

  function loadSampleMatchPayload(locale = 'fa') {
    const samplePath = path.join(rootDir, 'public', 'sample', 'mirage-sample.json');
    if (!cachedSampleMatchRaw) {
      cachedSampleMatchRaw = JSON.parse(fs.readFileSync(samplePath, 'utf8'));
    }
    const loc = locale === 'en' ? 'en' : 'fa';
    const coachPack = cachedSampleMatchRaw.aiCoachPreview?.[loc] || cachedSampleMatchRaw.aiCoachPreview?.fa || null;
    return {
      ...cachedSampleMatchRaw,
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

  app.get('/api/steam/profile', async (req, res, next) => {
    try {
      checkPublicRouteRateLimit(req, { bucket: 'steam_profile', maxCount: 24, windowMs: 60_000 });
      const locale = resolveRequestLocale(req);
      await requirePlayerAuth(req);
      checkSteamResolveRateLimit(req, locale);
      const result = await fetchSteamPublicProfile(req.query?.steamId64, {
        locale,
        force: req.query?.force === '1',
      });
      return res.status(result.status).json(result.body);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/steam/player-bans', async (req, res, next) => {
    try {
      const auth = await requirePlayerAuth(req);
      const locale = resolveRequestLocale(req, auth.locale);
      if (auth.mustChangePassword) {
        throw createError(tServer(locale, 'mustChangePassword'), 403);
      }
      const userKey = String(auth.user?.uid || auth.player?.id || '').trim();
      checkPublicRouteRateLimit(req, {
        bucket: 'steam_player_bans',
        maxCount: 30,
        windowMs: 60_000,
        userKey,
      });
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const force = Boolean(body.force === true);
      if (force) {
        checkPublicRouteRateLimit(req, {
          bucket: 'steam_player_bans_force',
          maxCount: 6,
          windowMs: 60_000,
          userKey,
        });
      }
      const rawIds = Array.isArray(body.steamIds)
        ? body.steamIds
        : Array.isArray(body.steamId64s)
          ? body.steamId64s
          : [];
      const result = await getPlayerBansBatch(rawIds, { locale, force });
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
}
