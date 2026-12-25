/* MatchMind CS2 — FACEIT Provider Adapter (/server/services/providers/faceit.js)
 * Wraps existing SSRF-safe FACEIT Open API v4 & CDN clients behind the unified
 * v5.0 ProviderAdapter contract (supportTier: 'official_api').
 */
import { FACEIT_SYNC_MAX_MATCHES_PER_RUN, getFaceitApiKey } from '../../config/env.js';
import {
  connectFaceitPlayer,
  FACEIT_API_HOST,
  fetchFaceitMatchDetails,
  fetchFaceitPlayerCs2History,
  getFaceitPlayerProfile,
  resolveFaceitMatchDemoUrl,
} from '../faceit.js';
import { assertValidProviderAdapter } from './contract.js';

export const FACEIT_PROVIDER_ALLOWED_HOSTS = Object.freeze([
  FACEIT_API_HOST,
  'demos.faceit.com',
  '*.faceit-cdn.net',
  '*.backblazeb2.com',
]);

export function toFaceitScoreboardSummary(details, provider = 'faceit') {
  if (!details || typeof details !== 'object') return null;
  const matchId = String(details.matchId || '').trim();
  if (!matchId) return null;
  return {
    provider,
    matchId,
    externalMatchKey: provider === 'esea' ? `esea:${matchId}` : (details.externalMatchKey || `faceit:${matchId}`),
    gameId: details.gameId || 'cs2',
    region: details.region || '',
    competitionId: details.competitionId || '',
    competitionName: details.competitionName || '',
    competitionType: details.competitionType || '',
    organizerId: details.organizerId || '',
    organizerName: details.organizerName || '',
    status: details.status || '',
    mapName: details.mapName || '',
    team1Score: Number(details.team1Score ?? 0),
    team2Score: Number(details.team2Score ?? 0),
    result: details.result || 'T',
    playedAt: details.playedAt || '',
    faceitUrl: details.faceitUrl || '',
  };
}

export function createFaceitProviderAdapter({
  id = 'faceit',
  supportTier = 'official_api',
  label = 'FACEIT (CS2)',
  matchFilterFn = null,
  getApiKey = getFaceitApiKey,
  connectFn = connectFaceitPlayer,
  getProfileFn = getFaceitPlayerProfile,
  fetchHistoryFn = fetchFaceitPlayerCs2History,
  fetchDetailsFn = fetchFaceitMatchDetails,
  resolveDemoFn = resolveFaceitMatchDemoUrl,
} = {}) {
  const adapter = {
    id,
    supportTier,
    label,
    allowedHosts: [...FACEIT_PROVIDER_ALLOWED_HOSTS],

    isConfigured() {
      return Boolean(String(getApiKey() || '').trim());
    },

    async resolveAccount({
      steamId64 = '',
      handle = '',
      authCtx = null,
      apiKey = getApiKey(),
      fetchFn = globalThis.fetch,
      skipDnsLookup = false,
      timeoutMs,
      locale = 'fa',
    } = {}) {
      const existingPlayerId = String(authCtx?.faceitPlayerId || '').trim();
      const targetSteamId = String(steamId64 || authCtx?.steamId64 || '').trim();
      const targetNick = String(handle || authCtx?.faceitNickname || '').trim();

      if (existingPlayerId && !targetSteamId && !targetNick) {
        try {
          const profile = await getProfileFn(existingPlayerId, {
            apiKey,
            fetchFn,
            skipDnsLookup,
            locale,
            ...(timeoutMs !== undefined ? { timeoutMs } : {}),
          });
          if (!profile?.playerId) return null;
          return {
            provider: id,
            accountId: profile.playerId,
            faceitPlayerId: profile.playerId,
            nickname: profile.nickname || '',
            steamId64: profile.steamId64 || '',
            elo: profile.cs2Elo ?? null,
          };
        } catch {
          return null;
        }
      }

      if (!targetSteamId && !targetNick) return null;
      try {
        const linked = await connectFn({
          steamId64: targetSteamId,
          nickname: targetNick,
          apiKey,
          fetchFn,
          skipDnsLookup,
          locale,
          ...(timeoutMs !== undefined ? { timeoutMs } : {}),
        });
        if (!linked?.playerId) return null;
        return {
          provider: id,
          accountId: linked.playerId,
          faceitPlayerId: linked.playerId,
          nickname: linked.nickname || '',
          steamId64: linked.steamId64 || targetSteamId,
          elo: linked.cs2Elo ?? null,
        };
      } catch {
        return null;
      }
    },

    async fetchNewMatches({
      account = null,
      cursor = '',
      limit = FACEIT_SYNC_MAX_MATCHES_PER_RUN,
      apiKey = getApiKey(),
      fetchFn = globalThis.fetch,
      skipDnsLookup = false,
      timeoutMs,
      locale = 'fa',
    } = {}) {
      const playerId = String(account?.faceitPlayerId || account?.accountId || '').trim();
      if (!playerId) return [];

      const safeOffset = Math.max(0, Math.floor(Number(cursor) || 0));
      const safeLimit = Math.max(
        1,
        Math.min(FACEIT_SYNC_MAX_MATCHES_PER_RUN, Math.floor(Number(limit) || FACEIT_SYNC_MAX_MATCHES_PER_RUN))
      );

      // When filtering a partner league (e.g., ESEA), scan up to 2 bounded pages to find relevant matches.
      const maxPages = typeof matchFilterFn === 'function' ? 2 : 1;
      const collected = [];
      for (let page = 0; page < maxPages && collected.length < safeLimit; page += 1) {
        const history = await fetchHistoryFn(playerId, {
          offset: safeOffset + page * FACEIT_SYNC_MAX_MATCHES_PER_RUN,
          limit: typeof matchFilterFn === 'function' ? FACEIT_SYNC_MAX_MATCHES_PER_RUN : safeLimit,
          apiKey,
          fetchFn,
          skipDnsLookup,
          locale,
          ...(timeoutMs !== undefined ? { timeoutMs } : {}),
        });
        const items = Array.isArray(history?.matches) ? history.matches : [];
        if (!items.length) break;

        for (const item of items) {
          if (typeof matchFilterFn === 'function' && !matchFilterFn(item)) continue;
          const matchId = String(item.matchId || '').trim();
          if (!matchId) continue;
          collected.push({
            ...item,
            provider: id,
            upstreamProvider: 'faceit',
            externalMatchKey: id === 'faceit' ? (item.externalMatchKey || `faceit:${matchId}`) : `${id}:${matchId}`,
            faceitExternalMatchKey: `faceit:${matchId}`,
          });
          if (collected.length >= safeLimit) break;
        }
        if (items.length < FACEIT_SYNC_MAX_MATCHES_PER_RUN) break;
      }

      return collected;
    },

    async resolveDemoDownload({
      matchRef = null,
      playerId = '',
      existingMatches = [],
      dedupIndex = null,
      useSignedDownloadApi = false,
      probeCdn = true,
      apiKey = getApiKey(),
      fetchFn = globalThis.fetch,
      skipDnsLookup = false,
      timeoutMs,
      locale = 'fa',
    } = {}) {
      const matchId = typeof matchRef === 'string'
        ? matchRef.trim()
        : String(matchRef?.matchId || '').trim();
      if (!matchId) {
        return { expired: true, status: 'demo_expired', code: 'INVALID_MATCH_REF', error: '' };
      }

      const resolved = await resolveDemoFn(matchId, {
        playerId: String(playerId || matchRef?.playerId || ''),
        existingMatches,
        dedupIndex,
        useSignedDownloadApi,
        probeCdn,
        apiKey,
        fetchFn,
        skipDnsLookup,
        locale,
        ...(timeoutMs !== undefined ? { timeoutMs } : {}),
      });

      const matchSummary = resolved?.matchSummary
        ? toFaceitScoreboardSummary(resolved.matchSummary, id)
        : null;

      if (resolved?.status === 'available' && resolved.downloadUrl) {
        return {
          url: resolved.downloadUrl,
          expiresAt: null,
          format: resolved.compression || 'gz',
          hostnameAllowlist: [...FACEIT_PROVIDER_ALLOWED_HOSTS],
          externalMatchKey: id === 'faceit' ? (resolved.externalMatchKey || `faceit:${matchId}`) : `${id}:${matchId}`,
          faceitExternalMatchKey: `faceit:${matchId}`,
          matchId: resolved.matchId || matchId,
          contentLength: Number(resolved.contentLength || 0),
          matchSummary,
          status: 'available',
          code: resolved.code || 'DEMO_AVAILABLE',
        };
      }

      if (resolved?.status === 'duplicate_skipped') {
        return {
          expired: false,
          duplicateSkipped: true,
          status: 'duplicate_skipped',
          code: resolved.code || 'ALREADY_PROCESSED',
          externalMatchKey: id === 'faceit' ? (resolved.externalMatchKey || `faceit:${matchId}`) : `${id}:${matchId}`,
          faceitExternalMatchKey: `faceit:${matchId}`,
          matchId: resolved.matchId || matchId,
        };
      }

      return {
        expired: resolved?.status === 'demo_expired',
        status: resolved?.status || 'demo_expired',
        code: resolved?.code || 'DEMO_EXPIRED',
        externalMatchKey: id === 'faceit' ? (resolved.externalMatchKey || `faceit:${matchId}`) : `${id}:${matchId}`,
        faceitExternalMatchKey: `faceit:${matchId}`,
        matchId: resolved?.matchId || matchId,
        matchSummary,
        error: resolved?.error || '',
      };
    },

    async fetchScoreboardFallback({
      matchRef = null,
      playerId = '',
      apiKey = getApiKey(),
      fetchFn = globalThis.fetch,
      skipDnsLookup = false,
      timeoutMs,
      locale = 'fa',
    } = {}) {
      const matchId = typeof matchRef === 'string'
        ? matchRef.trim()
        : String(matchRef?.matchId || '').trim();
      if (!matchId) return null;
      const details = await fetchDetailsFn(matchId, {
        playerId: String(playerId || matchRef?.playerId || ''),
        apiKey,
        fetchFn,
        skipDnsLookup,
        locale,
        ...(timeoutMs !== undefined ? { timeoutMs } : {}),
      });
      return toFaceitScoreboardSummary(details, id);
    },
  };

  assertValidProviderAdapter(adapter);
  return Object.freeze(adapter);
}

export const faceitProviderAdapter = createFaceitProviderAdapter();
