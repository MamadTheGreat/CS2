import fs from 'fs';
import {
  resolveRequestLocale,
  tServer,
} from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';
import { isSyntheticPublicUserId } from '../middleware/auth.js';
import {
  validateDemoJobId,
  isPathInsideDir,
} from '../services/demo-security.js';
import {
  normMatchToken,
  verifyAiPairConsistency,
  getOrRestoreDemoJob,
  assertDemoJobAccess,
} from '../services/demo-pipeline.js';
import {
  computeDossierCoachingInsights,
  resolvePersonalMetricsFromInsights,
  extractPersonalDemoTacticalSummary,
  extractDemoTacticalSummaryForPlayer,
  buildPersonalMatchRecap,
  detectMatchMistakes,
  detectPlayerMistakes,
  summarizeMistakes,
} from '../services/demo-insights.js';
import {
  clean,
  num,
  safeJson,
  evaluateSingleGoalAgainstMatch,
  getServiceAccessToken,
  sheetsFetch,
  uploadImageToDrive,
  isValidDriveFileId,
  downloadPersonalDriveJsonFile,
  ensureSheetsBootstrapped,
  memoryStore,
  loadCurrentAppData,
  loadPersonalSummaryForPlayer,
  savePersonalSummaryForPlayer,
  loadPlayerGoalForPlayer,
  savePlayerGoalForPlayer,
} from '../services/sheets-store.js';
import { computeRankBenchmarkComparison } from '../services/rank-engine.js';
import {
  personalMapAdviceEngine,
  sanitizeSideSplitsByMapInput,
} from '../services/map-advice.js';
import {
  sanitizePlayerCalibrationContext,
  sanitizePersonalMatchesInput,
  computePersonalTacticalProfile,
  computePlayerTacticalProfile,
  compareGroupVsPersonalProfiles,
  matchMatchesScope,
} from '../services/ai-context.js';

function extractPersonalDriveAccessToken(req) {
  const headerToken = String(
    req?.headers?.['x-drive-access-token'] ||
    req?.headers?.['x-personal-drive-token'] ||
    ''
  ).trim();
  const bodyToken = typeof req?.body?.personalDriveToken === 'string'
    ? req.body.personalDriveToken.trim()
    : '';
  const candidate = headerToken || bodyToken;
  if (!candidate || !/^\S{20,4096}$/.test(candidate)) return '';
  return candidate;
}

export function registerPersonalRoutes(app, { requirePlayerAuth }) {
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

  app.post('/api/personal/match-mistakes', async (req, res, next) => {
    try {
      const auth = await requirePlayerAuth(req);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const locale = resolveRequestLocale(req, body.locale);
      const match = body.match && typeof body.match === 'object' ? body.match : {};

      let primaryDoc = (body.overviewDoc && typeof body.overviewDoc === 'object' && !Array.isArray(body.overviewDoc))
        ? body.overviewDoc
        : ((body.primaryDoc && typeof body.primaryDoc === 'object' && !Array.isArray(body.primaryDoc)) ? body.primaryDoc : null);
      let deepDoc = (body.deepDoc && typeof body.deepDoc === 'object' && !Array.isArray(body.deepDoc))
        ? body.deepDoc
        : ((body.secondaryDoc && typeof body.secondaryDoc === 'object' && !Array.isArray(body.secondaryDoc)) ? body.secondaryDoc : null);

      if (primaryDoc && JSON.stringify(primaryDoc).length > 4_000_000) primaryDoc = null;
      if (deepDoc && JSON.stringify(deepDoc).length > 14_000_000) deepDoc = null;

      const personalDriveToken = clean(body.personalDriveToken || '', 4096) || extractPersonalDriveAccessToken(req);
      const da = match.demoArchive && typeof match.demoArchive === 'object' ? match.demoArchive : {};
      const overviewFileId = clean(body.overviewFileId || da.overviewFileId || '', 128);
      const deepFileId = clean(body.deepFileId || da.deepFileId || '', 128);

      if ((!primaryDoc || !deepDoc) && personalDriveToken) {
        const reqCache = new Map();
        const [dlPrimary, dlDeep] = await Promise.all([
          (!primaryDoc && isValidDriveFileId(overviewFileId))
            ? downloadPersonalDriveJsonFile(personalDriveToken, overviewFileId, reqCache).catch(() => null)
            : Promise.resolve(null),
          (!deepDoc && isValidDriveFileId(deepFileId))
            ? downloadPersonalDriveJsonFile(personalDriveToken, deepFileId, reqCache).catch(() => null)
            : Promise.resolve(null),
        ]);
        if (dlPrimary) primaryDoc = dlPrimary;
        if (dlDeep) deepDoc = dlDeep;
      }

      const normSteam = (raw) => String(raw || '').replace(/^steam:/i, '').trim();
      let resolvedPlayerId = '';
      const explicitPid = normSteam(body.playerId || match.steamId || auth.player?.steamId || '');
      const playersList = Array.isArray(primaryDoc?.players) ? primaryDoc.players : [];
      if (explicitPid) {
        resolvedPlayerId = `steam:${explicitPid}`;
      } else if (playersList.length) {
        const targetName = String(match.steamPlayerName || auth.player?.name || '').trim().toLowerCase();
        const byName = targetName
          ? playersList.find((p) => String(p?.display_name || p?.name || '').trim().toLowerCase() === targetName)
          : null;
        const matched = byName || null;
        if (matched?.player_id) resolvedPlayerId = `steam:${normSteam(matched.player_id)}`;
      }

      let scope = resolvedPlayerId ? 'player' : 'match';
      let result = null;

      // Run deterministic engine whenever deepDoc round streams exist
      if (deepDoc && Array.isArray(deepDoc.rounds) && deepDoc.rounds.length > 0) {
        result = resolvedPlayerId
          ? detectPlayerMistakes(deepDoc, primaryDoc, resolvedPlayerId)
          : detectMatchMistakes(deepDoc, primaryDoc);
        // Fallback to match scope if resolved playerId had zero entries in deep rounds
        if (resolvedPlayerId && result.status !== 'unavailable' && result.mistakes.length === 0) {
          const playerExistsInDoc = playersList.some((p) => normSteam(p?.player_id) === normSteam(resolvedPlayerId));
          if (!playerExistsInDoc) {
            scope = 'match';
            result = detectMatchMistakes(deepDoc, primaryDoc);
          }
        }
      } else {
        // Honest fallback: check if precomputed mistakes array exists in overviewDoc
        const precomputedPlayer = resolvedPlayerId
          ? playersList.find((p) => normSteam(p?.player_id) === normSteam(resolvedPlayerId))
          : null;
        const preList = Array.isArray(precomputedPlayer?.mistakes)
          ? precomputedPlayer.mistakes
          : (Array.isArray(primaryDoc?.mistakes) ? primaryDoc.mistakes : null);
        if (preList) {
          scope = Array.isArray(precomputedPlayer?.mistakes) ? 'player' : 'match';
          result = {
            status: 'available',
            mistakes: preList,
            summary: summarizeMistakes(preList, { status: 'available' }),
            evaluations: {},
          };
        } else {
          result = {
            status: 'unavailable',
            mistakes: [],
            summary: summarizeMistakes([], {
              status: 'unavailable',
              limitation: tServer(locale, 'mistakesUnavailable') || 'No deep round event stream is available for mistake detection.',
            }),
            evaluations: {},
          };
        }
      }

      res.json({
        ok: true,
        geminiCallsUsed: 0,
        locale,
        scope,
        status: result.status,
        mistakes: result.mistakes,
        summary: result.summary,
        evaluations: result.evaluations || {},
      });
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
      const rawDataSource = clean(payload.dataSource || 'personal', 16).toLowerCase();
      const canAccessGroup = !isSyntheticPublicUserId(auth.player.id) && auth.role !== 'public_user' && Boolean(auth.isLobbyMember);
      const dataSource = (canAccessGroup && ['personal', 'group', 'both'].includes(rawDataSource))
        ? rawDataSource
        : 'personal';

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
      const mapNorm = normMatchToken(mapFilterName);

      // Personal profile & benchmark (computed for 'personal' and 'both')
      let personalProfile = null;
      let personalDemoSummary = null;
      let personalRankBenchmark = null;
      let scopedPersonal = [];
      let sanitizedStatsSummary = null;
      let sanitizedDemoMetrics = null;

      if (dataSource === 'personal' || dataSource === 'both') {
        const personalMatchesAll = sanitizePersonalMatchesInput(payload.personalMatches);
        scopedPersonal = personalMatchesAll.filter((m) => !mapNorm || normMatchToken(m.mapName) === mapNorm);
        personalProfile = scopedPersonal.length
          ? computePersonalTacticalProfile(auth.player, scopedPersonal, mapFilterName || '', locale)
          : null;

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

        const personalDriveToken = clean(payload.personalDriveToken, 4096);
        if (!sanitizedDemoMetrics && personalProfile && personalDriveToken && scopedPersonal.some((m) => isValidDriveFileId(m?.demoArchive?.overviewFileId))) {
          try {
            const reqLocalCache = new Map();
            personalDemoSummary = await extractPersonalDemoTacticalSummary(auth.player, scopedPersonal, personalDriveToken, reqLocalCache, locale);
          } catch {}
        }

        personalRankBenchmark = computeRankBenchmarkComparison({
          calibration,
          personalMatches: scopedPersonal.length ? scopedPersonal : null,
          statsSummary: personalProfile?.statsSummary || sanitizedStatsSummary,
          demoMetrics: sanitizedDemoMetrics,
          demoSummary: personalDemoSummary,
          locale,
        });
      }

      // 5v5 Club (lobby group) profile & benchmark (strictly gated to lobby members)
      let groupProfile = null;
      let groupDemoSummary = null;
      let groupRankBenchmark = null;
      let groupGamesCount = 0;

      if (canAccessGroup && (dataSource === 'group' || dataSource === 'both')) {
        const data = auth.data || (await loadCurrentAppData());
        const mapObj = mapNorm
          ? (data.maps || []).find((m) => normMatchToken(m.name) === mapNorm || normMatchToken(m.id) === mapNorm)
          : null;
        const groupMapId = mapObj?.id ? String(mapObj.id) : '';
        try {
          groupProfile = computePlayerTacticalProfile(data, auth.player.id, '', groupMapId, locale);
        } catch {
          groupProfile = null;
        }
        if (groupProfile) {
          groupGamesCount = Math.max(0, Math.round(Number(groupProfile?.statsSummary?.games) || 0));
          const scopedGroupMatches = (data.matches || []).filter((m) => matchMatchesScope(m, '', groupMapId, data.maps));
          try {
            groupDemoSummary = await extractDemoTacticalSummaryForPlayer(data, auth.player.id, scopedGroupMatches, locale);
          } catch {
            groupDemoSummary = null;
          }
        }
        groupRankBenchmark = computeRankBenchmarkComparison({
          calibration,
          statsSummary: groupProfile?.statsSummary || null,
          demoSummary: groupDemoSummary,
          locale,
        });
      }

      const sampleMeta = {
        dataSource,
        personalGames: scopedPersonal.length || Math.max(0, Math.round(Number(personalProfile?.statsSummary?.games ?? sanitizedStatsSummary?.games) || 0)),
        groupGames: groupGamesCount,
        personalDemoMatches: Math.max(0, Math.round(Number(personalDemoSummary?.validDemoMatches ?? personalDemoSummary?.validDemosCount ?? sanitizedDemoMetrics?.validDemoMatches) || 0)),
        groupDemoMatches: Math.max(0, Math.round(Number(groupDemoSummary?.validDemoMatches ?? groupDemoSummary?.validDemosCount) || 0)),
      };

      if (dataSource === 'group') {
        return res.json({
          ok: true,
          dataSource,
          rankBenchmark: groupRankBenchmark,
          sampleMeta,
        });
      }

      if (dataSource === 'both') {
        const dualComparison = compareGroupVsPersonalProfiles(groupProfile, personalProfile, locale);
        const primaryBench = (sampleMeta.personalGames > 0 || !groupRankBenchmark)
          ? personalRankBenchmark
          : groupRankBenchmark;
        return res.json({
          ok: true,
          dataSource,
          rankBenchmark: primaryBench,
          personalRankBenchmark,
          groupRankBenchmark,
          dualComparison,
          sampleMeta,
        });
      }

      res.json({
        ok: true,
        dataSource: 'personal',
        rankBenchmark: personalRankBenchmark,
        sampleMeta,
      });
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
      let payload;
      if (Array.isArray(req.body?.goals)) {
        payload = {
          goals: req.body.goals,
          append: req.body.mode === 'append' || Boolean(req.body.append),
          mode: req.body.mode || (req.body.append ? 'append' : 'replace'),
        };
      } else if (req.body?.goal !== undefined) {
        payload = req.body.goal && typeof req.body.goal === 'object'
          ? { ...req.body.goal, ...(req.body.append !== undefined ? { append: Boolean(req.body.append) } : {}) }
          : req.body.goal;
      } else {
        payload = req.body || {};
      }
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
      const removeId = clean(req.query?.goalId || req.body?.goalId || req.body?.id || '', 80);
      const result = await savePlayerGoalForPlayer(
        auth.player.id,
        removeId ? { removeId } : { clear: true },
        auth.locale
      );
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
}
