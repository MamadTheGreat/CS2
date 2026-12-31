import fs from 'fs';
import {
  resolveRequestLocale,
  tServer,
} from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';
import { isSyntheticPublicUserId } from '../middleware/auth.js';
import { createPolicyRouter } from '../middleware/route-policy.js';
import {
  validateDemoJobId,
  isPathInsideDir,
} from '../services/demo-security.js';
import {
  normMatchToken,
  verifyAiPairConsistency,
  getOrRestoreDemoJob,
  assertDemoJobAccess,
  getSteamIdForClubPlayer,
} from '../services/demo-pipeline.js';
import {
  VERDICT_ENGINE_VERSION,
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
  downloadDriveJsonFile,
  lookupDriveFileIdInFolder,
  downloadDriveBinaryFile,
  listDriveDemoArchives,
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

function assertVerifiedClubMember(auth, locale) {
  if (!auth || auth.role === 'public_user' || !auth.isLobbyMember || isSyntheticPublicUserId(auth.player?.id)) {
    throw createError(tServer(locale, 'publicLobbyForbidden'), 403);
  }
}

async function resolveVerifiedClubMatchAndArchive({ auth, clubMatchId, locale }) {
  assertVerifiedClubMember(auth, locale);
  const safeMatchId = clean(clubMatchId, 120);
  if (!safeMatchId) {
    throw createError(tServer(locale, 'invalidMatchId'), 400);
  }
  const data = auth.data || (await loadCurrentAppData());
  const playerId = String(auth.player.id);
  const match = (data.matches || []).find((m) => String(m.id) === safeMatchId);
  const participated = match && Array.isArray(match.stats) && match.stats.some((st) => String(st?.playerId || '') === playerId);
  if (!match || !participated) {
    throw createError(tServer(locale, 'clubMatchNotFound'), 404);
  }
  const token = await getServiceAccessToken().catch(() => '');
  const archives = await listDriveDemoArchives(token, data.demoArchives || []).catch(() => (data.demoArchives || []));
  const arch = (archives || []).find((a) => String(a?.siteMatchId || a?.matchId || '') === safeMatchId) || null;
  return { data, match, arch, token };
}

export const INSIGHTS_ANALYZER_VERSION = VERDICT_ENGINE_VERSION || '7.0.0';

export function registerPersonalRoutes(app, { requirePlayerAuth }) {
  const policy = createPolicyRouter(app, { requirePlayerAuth });
  const verifyClubMemberOwnership = (req, auth) => {
    assertVerifiedClubMember(auth, resolveRequestLocale(req, auth?.locale));
    return true;
  };

  policy.post(
    '/api/personal/match-recap',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      maxBodyBytes: 12 * 1024 * 1024,
      description: 'Build deterministic personal match recap from demo docs',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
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

      const personalDriveToken = clean(body.personalDriveToken || '', 4096) || extractPersonalDriveAccessToken(req);
      const da = match.demoArchive && typeof match.demoArchive === 'object' ? match.demoArchive : {};
      const overviewFileId = clean(body.overviewFileId || da.overviewFileId || '', 128);
      const reportFileId = clean(body.reportFileId || da.reportFileId || '', 128);
      const deepFileId = clean(body.deepFileId || da.deepFileId || '', 128);

      if ((!primaryDoc || !secondaryDoc) && da.isClubArchive && da.clubMatchId) {
        try {
          const { arch, token } = await resolveVerifiedClubMatchAndArchive({ auth, clubMatchId: da.clubMatchId, locale });
          if (arch) {
            const [dlPrimary, dlReport, dlDeep] = await Promise.all([
              (!primaryDoc && arch.matchFileId)
                ? downloadDriveJsonFile(token, arch.matchFileId).catch(() => null)
                : Promise.resolve(null),
              (!reportDoc && arch.reportFileId)
                ? downloadDriveJsonFile(token, arch.reportFileId).catch(() => null)
                : Promise.resolve(null),
              (!secondaryDoc && arch.rawFileId)
                ? downloadDriveJsonFile(token, arch.rawFileId).catch(() => null)
                : Promise.resolve(null),
            ]);
            if (dlPrimary) primaryDoc = dlPrimary;
            if (dlReport) reportDoc = dlReport;
            if (dlDeep) secondaryDoc = dlDeep;
          }
        } catch (clubErr) {
          if (clubErr?.status === 403) throw clubErr;
        }
      } else if (
        (!primaryDoc || !secondaryDoc) &&
        personalDriveToken &&
        (isValidDriveFileId(overviewFileId) || isValidDriveFileId(deepFileId) || isValidDriveFileId(reportFileId))
      ) {
        const reqCache = new Map();
        const [dlPrimary, dlReport, dlDeep] = await Promise.all([
          (!primaryDoc && isValidDriveFileId(overviewFileId))
            ? downloadPersonalDriveJsonFile(personalDriveToken, overviewFileId, reqCache).catch(() => null)
            : Promise.resolve(null),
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
      const recapVersion = String(recap?.verdict_engine_version || recap?.verdictEngineVersion || INSIGHTS_ANALYZER_VERSION);
      const versionedRecap = recap && typeof recap === 'object'
        ? {
            ...recap,
            verdictEngineVersion: recapVersion,
            verdict_engine_version: recapVersion,
          }
        : recap;

      res.json({
        ok: true,
        geminiCallsUsed: 0,
        analyzerVersion: INSIGHTS_ANALYZER_VERSION,
        verdict_engine_version: recapVersion,
        locale,
        recap: versionedRecap,
      });
    } catch (err) {
      next(err);
    }
    }
  );

  policy.post(
    '/api/personal/match-mistakes',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      maxBodyBytes: 22 * 1024 * 1024,
      description: 'Detect deterministic match mistakes for authenticated player',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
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

      if ((!primaryDoc || !deepDoc) && da.isClubArchive && da.clubMatchId) {
        try {
          const { arch, token } = await resolveVerifiedClubMatchAndArchive({ auth, clubMatchId: da.clubMatchId, locale });
          if (arch) {
            const [dlPrimary, dlDeep] = await Promise.all([
              (!primaryDoc && arch.matchFileId)
                ? downloadDriveJsonFile(token, arch.matchFileId).catch(() => null)
                : Promise.resolve(null),
              (!deepDoc && arch.rawFileId)
                ? downloadDriveJsonFile(token, arch.rawFileId).catch(() => null)
                : Promise.resolve(null),
            ]);
            if (dlPrimary) primaryDoc = dlPrimary;
            if (dlDeep) deepDoc = dlDeep;
          }
        } catch (clubErr) {
          if (clubErr?.status === 403) throw clubErr;
        }
      } else if ((!primaryDoc || !deepDoc) && personalDriveToken) {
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
      const clubFallbackSid =
        auth.isLobbyMember && auth.role !== 'public_user' && auth.player?.id
          ? getSteamIdForClubPlayer(auth.player.id)
          : '';
      const explicitPid = normSteam(body.playerId || match.steamId || auth.player?.steamId || clubFallbackSid || '');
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

      const matchesPlayerScope = (item, targetPid) => {
        if (!item || !targetPid) return false;
        const ids = Array.isArray(item.player_ids) && item.player_ids.length
          ? item.player_ids.map((x) => `steam:${normSteam(x)}`)
          : (item.player_id ? [`steam:${normSteam(item.player_id)}`] : []);
        return ids.includes(targetPid);
      };

      let scope = resolvedPlayerId ? 'player' : 'match';
      let result = null;

      // Fast-path: reuse precomputed verdicts stored in deepDoc during initial demo extraction
      const preCol = deepDoc?.verdicts && typeof deepDoc.verdicts === 'object' && !Array.isArray(deepDoc.verdicts)
        ? deepDoc.verdicts
        : null;
      const preStatus = preCol?.summary?.status || null;
      const hasFreshPrecomputed = Boolean(
        preCol &&
        preCol.verdict_engine_version === INSIGHTS_ANALYZER_VERSION &&
        Array.isArray(preCol.verdicts) &&
        (preStatus === 'available' || preStatus === 'limited')
      );

      if (hasFreshPrecomputed) {
        const allVerdicts = preCol.verdicts;
        const allMistakes = Array.isArray(preCol.mistakes)
          ? preCol.mistakes
          : allVerdicts.filter((v) => v?.polarity !== 'good_play');
        const allGoodPlays = Array.isArray(preCol.good_plays)
          ? preCol.good_plays
          : allVerdicts.filter((v) => v?.polarity === 'good_play');
        const targetNorm = resolvedPlayerId ? `steam:${normSteam(resolvedPlayerId)}` : '';
        const playerExistsInDoc = Boolean(
          targetNorm &&
          (playersList.some((p) => normSteam(p?.player_id) === normSteam(targetNorm)) ||
            allVerdicts.some((v) => matchesPlayerScope(v, targetNorm)))
        );
        const usePlayerScope = Boolean(targetNorm && playerExistsInDoc);
        scope = usePlayerScope ? 'player' : 'match';

        const scopedMistakes = usePlayerScope
          ? allMistakes.filter((m) => m?.player_id && `steam:${normSteam(m.player_id)}` === targetNorm)
          : allMistakes;
        const scopedGoodPlays = usePlayerScope
          ? allGoodPlays.filter((g) => matchesPlayerScope(g, targetNorm))
          : allGoodPlays;
        const scopedVerdicts = usePlayerScope
          ? allVerdicts.filter((v) => matchesPlayerScope(v, targetNorm))
          : allVerdicts;

        result = {
          status: preStatus,
          verdict_engine_version: preCol.verdict_engine_version,
          is_legacy_demo: typeof preCol.is_legacy_demo === 'boolean' ? preCol.is_legacy_demo : null,
          recommend_reupload: typeof preCol.recommend_reupload === 'boolean' ? preCol.recommend_reupload : null,
          reupload_reason_code: preCol.reupload_reason_code || null,
          capabilities: preCol.capabilities || null,
          mistakes: scopedMistakes,
          good_plays: scopedGoodPlays,
          verdicts: scopedVerdicts,
          summary: usePlayerScope
            ? summarizeMistakes(scopedMistakes, {
                status: preStatus,
                limitation: preCol.summary?.limitation ?? null,
                goodPlays: scopedGoodPlays,
                dataAvailability: preCol.summary?.data_availability || null,
              })
            : preCol.summary,
          evaluations: {},
          fromPrecomputed: true,
        };
      } else if (deepDoc && Array.isArray(deepDoc.rounds) && deepDoc.rounds.length > 0) {
        // Legacy fallback: run deterministic engine when precomputed v7.0 verdicts are absent/stale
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
        analyzerVersion: INSIGHTS_ANALYZER_VERSION,
        locale,
        scope,
        status: result.status,
        verdict_engine_version: result.verdict_engine_version || INSIGHTS_ANALYZER_VERSION,
        is_legacy_demo: typeof result.is_legacy_demo === 'boolean' ? result.is_legacy_demo : null,
        recommend_reupload: typeof result.recommend_reupload === 'boolean' ? result.recommend_reupload : null,
        reupload_reason_code: result.reupload_reason_code || null,
        capabilities: result.capabilities || null,
        mistakes: result.mistakes,
        good_plays: Array.isArray(result.good_plays) ? result.good_plays : [],
        verdicts: Array.isArray(result.verdicts) ? result.verdicts : result.mistakes,
        summary: result.summary,
        evaluations: result.evaluations || {},
        ...(result.fromPrecomputed ? { fromPrecomputed: true } : {}),
      });
    } catch (err) {
      next(err);
    }
    }
  );

  policy.get(
    '/api/player/personal-summary',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      description: 'Read personal summary (returns isolated stub for public_user)',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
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
    }
  );

  function toOptFinite(val, min = 0, max = Infinity) {
    if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
    const n = Number(val);
    if (!Number.isFinite(n)) return null;
    if (n < min || n > max) return null;
    return n;
  }

  function buildTrendDemoLookup(demoTrendRecords = []) {
    const byId = new Map();
    const byDateMap = new Map();
    for (const rec of (Array.isArray(demoTrendRecords) ? demoTrendRecords : [])) {
      if (!rec || typeof rec !== 'object') continue;
      const mid = String(rec.matchId || '').trim();
      if (mid) byId.set(mid, rec);
      const dKey = String(rec.date || '').slice(0, 10);
      const mKey = normMatchToken(rec.mapName || '');
      if (dKey && mKey) byDateMap.set(`${dKey}|${mKey}`, rec);
    }
    return (matchId, dateStr, mapName) => {
      const mid = String(matchId || '').trim();
      if (mid && byId.has(mid)) return byId.get(mid);
      const dKey = String(dateStr || '').slice(0, 10);
      const mKey = normMatchToken(mapName || '');
      if (dKey && mKey && byDateMap.has(`${dKey}|${mKey}`)) return byDateMap.get(`${dKey}|${mKey}`);
      return null;
    };
  }

  function buildPersonalTrendSeries(matches = [], demoTrendRecords = []) {
    const lookupDemo = buildTrendDemoLookup(demoTrendRecords);
    const rows = (Array.isArray(matches) ? matches : []).map((m, idx) => {
      const st = m?.stats && typeof m.stats === 'object' ? m.stats : {};
      const kills = Math.max(0, num(st.kills));
      const deaths = Math.max(0, num(st.deaths));
      const adrRaw = toOptFinite(st.adr, 0.01, 500);
      const hsRaw = kills > 0 ? toOptFinite(st.hs, 0, 100) : null;
      const kd = deaths > 0 ? Math.round((kills / deaths) * 100) / 100 : (kills > 0 ? kills : null);
      const dateStr = String(m?.date || m?.createdAt || '');
      const mapName = clean(m?.mapName, 40) || '';
      const demo = lookupDemo(m?.id, dateStr, mapName);
      const aimRating = toOptFinite(demo?.aimRating ?? m?.aimMechanics?.aim_rating, 0, 100);
      const ttdMs = toOptFinite(demo?.ttdMs ?? m?.aimMechanics?.time_to_damage_ms, 1, 5000);
      const matchRating = toOptFinite(demo?.matchRating ?? m?.matchRating?.overall ?? m?.match_rating?.overall ?? m?.matchRating, 0, 5);
      const rawRes = String(m?.result || '').trim().toUpperCase();
      const result = rawRes === 'W' || rawRes === 'L' || rawRes === 'D' ? rawRes : (rawRes === 'T' ? 'D' : '');
      const s1 = m?.team1Score;
      const s2 = m?.team2Score;
      const score = Number.isFinite(Number(s1)) && Number.isFinite(Number(s2)) ? `${num(s1)}:${num(s2)}` : '';
      return {
        rawIdx: idx,
        id: String(m?.id || `p_${idx}`),
        date: dateStr,
        mapName,
        result,
        score,
        adr: adrRaw === null ? null : Math.round(adrRaw * 10) / 10,
        kd,
        hs: hsRaw === null ? null : Math.round(hsRaw * 10) / 10,
        aimRating: aimRating === null ? null : Math.round(aimRating * 10) / 10,
        ttdMs: ttdMs === null ? null : Math.round(ttdMs),
        matchRating: matchRating === null ? null : Math.round(matchRating * 100) / 100,
      };
    });
    rows.sort((a, b) => {
      const ta = Date.parse(a.date);
      const tb = Date.parse(b.date);
      if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb;
      return a.rawIdx - b.rawIdx;
    });
    return rows.slice(-40).map(({ rawIdx, ...rest }) => rest);
  }

  function buildGroupTrendSeries(data, playerId, groupMapId = '', demoTrendRecords = []) {
    const pid = String(playerId || '').trim();
    if (!pid || !data || !Array.isArray(data.matches)) return [];
    const lookupDemo = buildTrendDemoLookup(demoTrendRecords);
    const scoped = data.matches.filter((m) => matchMatchesScope(m, '', groupMapId, data.maps));
    const rows = [];
    scoped.forEach((m, idx) => {
      const stat = (Array.isArray(m?.stats) ? m.stats : []).find((s) => s && String(s.playerId) === pid);
      if (!stat) return;
      const kills = Math.max(0, num(stat.kills));
      const deaths = Math.max(0, num(stat.deaths));
      const adrRaw = toOptFinite(stat.adr, 0.01, 500);
      const hsRaw = kills > 0 ? toOptFinite(stat.hs, 0, 100) : null;
      const kd = deaths > 0 ? Math.round((kills / deaths) * 100) / 100 : (kills > 0 ? kills : null);
      const dateStr = String(m?.date || '');
      const mapName = clean(m?.mapName, 40) || '';
      const demo = lookupDemo(m?.id, dateStr, mapName);
      const aimRating = toOptFinite(demo?.aimRating, 0, 100);
      const ttdMs = toOptFinite(demo?.ttdMs, 1, 5000);
      const matchRating = toOptFinite(demo?.matchRating, 0, 5);
      const result = m?.winnerId
        ? (String(m.winnerId) === String(stat.teamId) ? 'W' : 'L')
        : '';
      const score = Number.isFinite(Number(m?.score1)) && Number.isFinite(Number(m?.score2))
        ? `${num(m.score1)}:${num(m.score2)}`
        : '';
      rows.push({
        rawIdx: idx,
        id: String(m?.id || `g_${idx}`),
        date: dateStr,
        mapName,
        result,
        score,
        adr: adrRaw === null ? null : Math.round(adrRaw * 10) / 10,
        kd,
        hs: hsRaw === null ? null : Math.round(hsRaw * 10) / 10,
        aimRating: aimRating === null ? null : Math.round(aimRating * 10) / 10,
        ttdMs: ttdMs === null ? null : Math.round(ttdMs),
        matchRating: matchRating === null ? null : Math.round(matchRating * 100) / 100,
      });
    });
    rows.sort((a, b) => {
      const ta = Date.parse(a.date);
      const tb = Date.parse(b.date);
      if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb;
      return a.rawIdx - b.rawIdx;
    });
    return rows.slice(-40).map(({ rawIdx, ...rest }) => rest);
  }

  async function handleRankBenchmarkRequest(req, res, next) {
    try {
      const locale = resolveRequestLocale(req);
      const auth = req.authContext;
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

      const personalTrendSeries = (dataSource === 'personal' || dataSource === 'both')
        ? buildPersonalTrendSeries(scopedPersonal, personalDemoSummary?.demoTrendRecords || [])
        : [];
      const groupTrendSeries = (canAccessGroup && (dataSource === 'group' || dataSource === 'both'))
        ? buildGroupTrendSeries(
            auth.data || null,
            auth.player.id,
            mapNorm
              ? ((auth.data?.maps || []).find((m) => normMatchToken(m.name) === mapNorm || normMatchToken(m.id) === mapNorm)?.id || '')
              : '',
            groupDemoSummary?.demoTrendRecords || []
          )
        : [];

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
          trendSeries: groupTrendSeries,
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
          personalTrendSeries,
          groupTrendSeries,
          dualComparison,
          sampleMeta,
        });
      }

      res.json({
        ok: true,
        dataSource: 'personal',
        rankBenchmark: personalRankBenchmark,
        trendSeries: personalTrendSeries,
        sampleMeta,
      });
    } catch (err) {
      next(err);
    }
  }

  policy.post(
    '/api/player/rank-benchmark',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      maxBodyBytes: 4 * 1024 * 1024,
      description: 'Compute personal rank benchmark comparison',
    },
    handleRankBenchmarkRequest
  );
  policy.post(
    '/api/personal/rank-benchmark',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      maxBodyBytes: 4 * 1024 * 1024,
      description: 'Compute personal rank benchmark comparison (alias)',
    },
    handleRankBenchmarkRequest
  );

  async function handlePersonalMapAdviceRequest(req, res, next) {
    try {
      const locale = resolveRequestLocale(req);
      const auth = req.authContext;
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

  policy.post(
    '/api/personal/map-advice',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      maxBodyBytes: 4 * 1024 * 1024,
      description: 'Compute personal map pick/ban advice',
    },
    handlePersonalMapAdviceRequest
  );
  policy.post(
    '/api/player/map-advice',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      maxBodyBytes: 4 * 1024 * 1024,
      description: 'Compute personal map pick/ban advice (alias)',
    },
    handlePersonalMapAdviceRequest
  );

  policy.post(
    '/api/player/personal-summary',
    {
      access: 'solo_owner',
      ownershipCheck: verifyClubMemberOwnership,
      rateLimitProfile: 'user',
      maxBodyBytes: 256 * 1024,
      description: 'Update club member public personal summary',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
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
    }
  );

  policy.get(
    '/api/player/goal',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      description: 'Read authenticated player active goals',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
        const result = await loadPlayerGoalForPlayer(auth.player.id, auth.locale);
        res.json({ ok: true, ...result });
      } catch (err) {
        next(err);
      }
    }
  );

  policy.post(
    '/api/player/goal',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      maxBodyBytes: 128 * 1024,
      description: 'Save authenticated player active goals',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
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
    }
  );

  policy.delete(
    '/api/player/goal',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      description: 'Delete or clear authenticated player goals',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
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
    }
  );

  policy.post(
    '/api/player/goal/evaluate',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      maxBodyBytes: 128 * 1024,
      description: 'Evaluate active player goal against a match',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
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
      } else if (matchBody.demoArchive?.isClubArchive && matchBody.demoArchive?.clubMatchId) {
        try {
          const { arch, token } = await resolveVerifiedClubMatchAndArchive({
            auth,
            clubMatchId: matchBody.demoArchive.clubMatchId,
            locale,
          });
          if (arch?.matchFileId) {
            primaryDoc = await downloadDriveJsonFile(token, arch.matchFileId).catch(() => null);
            if (primaryDoc) {
              const isOv = primaryDoc.contract === 'cs2-ai-overview';
              const [sec, rep] = await Promise.all([
                isOv && arch.rawFileId ? downloadDriveJsonFile(token, arch.rawFileId).catch(() => null) : Promise.resolve(null),
                arch.reportFileId ? downloadDriveJsonFile(token, arch.reportFileId).catch(() => null) : Promise.resolve(null),
              ]);
              if (isOv && sec && !verifyAiPairConsistency(primaryDoc, sec).ok) {
                primaryDoc = null;
              } else {
                secondaryDoc = sec;
                reportDoc = rep;
              }
            }
          }
        } catch (clubErr) {
          if (clubErr?.status === 403) throw clubErr;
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
    }
  );

  policy.get(
    '/api/personal/club-matches',
    {
      access: 'solo_owner',
      ownershipCheck: verifyClubMemberOwnership,
      rateLimitProfile: 'user',
      description: 'List club matches participated in by verified club member',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
        const locale = resolveRequestLocale(req, auth.locale);

      const data = auth.data || (await loadCurrentAppData());
      const playerId = String(auth.player.id);
      const token = await getServiceAccessToken().catch(() => '');
      const archives = await listDriveDemoArchives(token, data.demoArchives || []).catch(() => (data.demoArchives || []));

      const archiveByMatchId = new Map();
      (archives || []).forEach((arch) => {
        const key = String(arch?.siteMatchId || arch?.matchId || '').trim();
        if (key && (arch.matchFileId || arch.rawFileId)) {
          archiveByMatchId.set(key, arch);
        }
      });

      const mapsById = new Map((data.maps || []).map((mp) => [String(mp.id), mp]));
      const teamsById = new Map((data.teams || []).map((tm) => [String(tm.id), tm]));
      const categoriesById = new Map((data.categories || []).map((c) => [String(c.id), c]));

      const clubMatches = (data.matches || [])
        .map((m) => {
          const statsRows = Array.isArray(m.stats) ? m.stats : [];
          const playerRow = statsRows.find((st) => String(st?.playerId || '') === playerId);
          if (!playerRow) return null;

          const team1Id = String(m.team1Id || '');
          const team2Id = String(m.team2Id || '');
          const playerTeamId = String(playerRow.teamId || '');
          const inTeam2 = Boolean(playerTeamId && team2Id && playerTeamId === team2Id && playerTeamId !== team1Id);

          const rawScore1 = num(m.score1 ?? m.team1Score);
          const rawScore2 = num(m.score2 ?? m.team2Score);
          const myScore = inTeam2 ? rawScore2 : rawScore1;
          const oppScore = inTeam2 ? rawScore1 : rawScore2;

          const localizeClubName = (rawName, teamIdStr) => {
            const hay = `${teamIdStr || ''} ${rawName || ''}`.toLowerCase();
            const isEn = locale === 'en';
            if (hay.includes('bahare') || hay.includes('بهاره')) return isEn ? 'Bahare' : 'بهاره';
            if (hay.includes('fartang') || hay.includes('فرتنگ')) return isEn ? 'Fartang' : 'فرتنگ';
            const raw = String(rawName || '').trim();
            if (raw.includes('/')) {
              const parts = raw.split('/').map((s) => s.trim()).filter(Boolean);
              if (parts.length === 2) {
                const faPart = parts.find((p) => /[\u0600-\u06FF]/.test(p));
                const enPart = parts.find((p) => !/[\u0600-\u06FF]/.test(p));
                if (isEn && enPart) return enPart;
                if (!isEn && faPart) return faPart;
              }
            }
            return raw;
          };
          const team1Label = localizeClubName(m.team1Name || teamsById.get(team1Id)?.name || '', team1Id);
          const team2Label = localizeClubName(m.team2Name || teamsById.get(team2Id)?.name || '', team2Id);
          const myTeamName = inTeam2 ? team2Label : team1Label;
          const oppTeamName = inTeam2 ? team1Label : team2Label;

          let result = 'D';
          if (myScore > oppScore) result = 'W';
          else if (myScore < oppScore) result = 'L';
          else if (m.winnerId) {
            const myTeamId = inTeam2 ? team2Id : team1Id;
            if (myTeamId && String(m.winnerId) === myTeamId) result = 'W';
            else if (String(m.winnerId)) result = 'L';
          }

          const totalRounds = Math.max(1, myScore + oppScore);
          const damage = num(playerRow.damage ?? playerRow.dmg);
          const hasExplicitAdr = playerRow.adr !== undefined && playerRow.adr !== null && String(playerRow.adr).trim() !== '';
          const adr = hasExplicitAdr
            ? Math.round(num(playerRow.adr) * 10) / 10
            : Math.round((damage / totalRounds) * 10) / 10;

          const mapObj = mapsById.get(String(m.mapId || ''));
          const mapName = clean(m.mapName || mapObj?.name || '', 60);
          const catObj = categoriesById.get(String(m.categoryId || ''));
          const arch = archiveByMatchId.get(String(m.id)) || null;

          return {
            id: `club_${String(m.id)}`,
            clubMatchId: String(m.id),
            isClubMatch: true,
            source: 'club_5v5',
            mode: 'club_5v5',
            date: String(m.date || m.createdAt || '').slice(0, 10),
            createdAt: String(m.createdAt || m.date || ''),
            mapName,
            clubCategoryId: String(m.categoryId || ''),
            clubCategoryName: clean(catObj?.name || '', 80),
            clubTeam1Name: clean(myTeamName, 60),
            clubTeam2Name: clean(oppTeamName, 60),
            team1Score: myScore,
            team2Score: oppScore,
            result,
            notes: clean(m.notes || '', 400),
            steamId: String(auth.player?.steamId || playerRow.steamId || getSteamIdForClubPlayer(playerId) || ''),
            steamPlayerName: clean(auth.player?.name || '', 60),
            stats: {
              kills: num(playerRow.kills ?? playerRow.k),
              deaths: num(playerRow.deaths ?? playerRow.d),
              assists: num(playerRow.assists ?? playerRow.a),
              hs: num(playerRow.hs ?? playerRow.hsCount ?? playerRow.headshots),
              damage,
              adr,
              ef: num(playerRow.ef ?? playerRow.enemiesFlashed),
              ud: num(playerRow.ud ?? playerRow.utilityDamage),
              mvp: typeof (playerRow.mvp ?? playerRow.mvps) === 'boolean'
                ? ((playerRow.mvp ?? playerRow.mvps) ? 1 : 0)
                : num(playerRow.mvp ?? playerRow.mvps),
            },
            ...(arch
              ? {
                  demoArchive: {
                    isClubArchive: true,
                    clubMatchId: String(m.id),
                    folderName: String(arch.folderName || ''),
                    overviewFileId: String(arch.matchFileId || ''),
                    deepFileId: String(arch.rawFileId || ''),
                    reportFileId: String(arch.reportFileId || ''),
                    replayFileId: String(arch.replayFileId || ''),
                    replayFileName: String(arch.replayFileName || ''),
                    replayBytes: Number(arch.replayBytes) > 0 ? Number(arch.replayBytes) : 0,
                    hasReplayFrames: Boolean(arch.replayFileId || arch.replayFileName || arch.hasReplay),
                    contractFormat: String(arch.contractFormat || ''),
                    hasOverview: Boolean(arch.hasOverview || String(arch.matchFileName || '').endsWith('.overview.json')),
                    hasDeep: Boolean(arch.hasDeep || String(arch.rawFileName || '').endsWith('.deep.json')),
                  },
                }
              : {}),
          };
        })
        .filter(Boolean)
        .sort((a, b) => {
          const da = String(a?.date || '').slice(0, 10);
          const db = String(b?.date || '').slice(0, 10);
          if (db !== da) return db.localeCompare(da);
          const ta = new Date(a?.createdAt || a?.uploadedAt || a?.updatedAt || a?.date || 0).getTime() || 0;
          const tb = new Date(b?.createdAt || b?.uploadedAt || b?.updatedAt || b?.date || 0).getTime() || 0;
          if (tb !== ta) return tb - ta;
          return String(b?.id || '').localeCompare(String(a?.id || ''));
        });

      res.json({
        ok: true,
        clubLabel: tServer(locale, 'clubBadge'),
        matches: clubMatches,
      });
    } catch (err) {
      next(err);
    }
    }
  );

  policy.get(
    '/api/personal/club-matches/:matchId/demo/:kind',
    {
      access: 'solo_owner',
      ownershipCheck: verifyClubMemberOwnership,
      rateLimitProfile: 'user',
      description: 'Stream club match demo artifact for verified participant',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
        const locale = resolveRequestLocale(req, auth.locale);
      const matchId = clean(req.params.matchId, 120);
      const kind = clean(req.params.kind, 24).toLowerCase();
      if (!['overview', 'deep', 'report', 'replay'].includes(kind)) {
        throw createError(tServer(locale, 'invalidRequest'), 400);
      }

      const { arch, token } = await resolveVerifiedClubMatchAndArchive({ auth, clubMatchId: matchId, locale });
      if (!arch) {
        throw createError(tServer(locale, 'clubDemoNotFound'), 404);
      }

      if (kind === 'replay') {
        let replayId = String(arch.replayFileId || '').trim();
        if (!replayId && token && arch.folderId) {
          replayId = await lookupDriveFileIdInFolder(token, arch.folderId, 'replay.bin.gz');
        }
        if (!replayId) {
          throw createError(tServer(locale, 'clubDemoNotFound'), 404);
        }
        const buf = await downloadDriveBinaryFile(token, replayId);
        if (!buf) {
          throw createError(tServer(locale, 'clubDemoNotFound'), 404);
        }
        res.setHeader('Content-Type', 'application/gzip');
        res.setHeader('Cache-Control', 'private, max-age=300');
        return res.send(buf);
      }

      const fileId = kind === 'overview'
        ? arch.matchFileId
        : (kind === 'deep' ? arch.rawFileId : arch.reportFileId);
      if (!fileId) {
        throw createError(tServer(locale, 'clubDemoNotFound'), 404);
      }
      const doc = await downloadDriveJsonFile(token, fileId);
      if (!doc) {
        throw createError(tServer(locale, 'clubDemoNotFound'), 404);
      }
      res.setHeader('Cache-Control', 'private, max-age=300');
      return res.json(doc);
    } catch (err) {
      next(err);
    }
    }
  );

  policy.post(
    '/api/player/update-profile',
    {
      access: 'solo_owner',
      ownershipCheck: verifyClubMemberOwnership,
      rateLimitProfile: 'user',
      maxBodyBytes: 6 * 1024 * 1024,
      description: 'Update club member display name and avatar',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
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
    }
  );
}
