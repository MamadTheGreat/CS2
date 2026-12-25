/* MatchMind CS2 — Steam Provider Adapter (/server/services/providers/steam.js)
 * Wraps existing SSRF-safe Steam Profile & Match Sharing Code clients behind
 * the unified v5.0 ProviderAdapter contract (supportTier: 'official_api').
 */
import { getSteamWebApiKey, STEAM_SYNC_MAX_MATCHES_PER_RUN } from '../../config/env.js';
import { resolveSteamIdFromInput } from '../steam.js';
import {
  decodeMatchShareCode,
  fetchRecentSteamShareCodes,
  resolveValveDemoDownloadUrl,
  STEAM_ALLOWED_SYNC_HOST,
} from '../steam-sync.js';
import { validateSyncSteamId64 } from '../sync-vault.js';
import { assertValidProviderAdapter } from './contract.js';

export const STEAM_PROVIDER_ALLOWED_HOSTS = Object.freeze([
  STEAM_ALLOWED_SYNC_HOST,
  'steamcommunity.com',
  '*.valve.net',
]);

export function createSteamProviderAdapter({
  getApiKey = getSteamWebApiKey,
  resolveSteamIdFn = resolveSteamIdFromInput,
  fetchShareCodesFn = fetchRecentSteamShareCodes,
  resolveDemoFn = resolveValveDemoDownloadUrl,
} = {}) {
  const adapter = {
    id: 'steam',
    supportTier: 'official_api',
    label: 'Steam (Premier / Competitive)',
    allowedHosts: [...STEAM_PROVIDER_ALLOWED_HOSTS],

    isConfigured() {
      return Boolean(String(getApiKey() || '').trim());
    },

    async resolveAccount({ steamId64 = '', handle = '', authCtx = null, locale = 'fa', fetchFn = globalThis.fetch } = {}) {
      const candidateSid = String(steamId64 || authCtx?.steamId64 || '').trim();
      if (candidateSid) {
        try {
          const validSid = validateSyncSteamId64(candidateSid, locale);
          if (validSid) {
            return {
              provider: 'steam',
              accountId: validSid,
              steamId64: validSid,
              handle: String(handle || '').trim(),
            };
          }
        } catch {
          return null;
        }
      }
      const rawHandle = String(handle || '').trim();
      if (!rawHandle) return null;
      try {
        const resolved = await resolveSteamIdFn(rawHandle, { locale, fetchFn });
        const validSid = resolved?.steamId64 ? validateSyncSteamId64(resolved.steamId64, locale) : '';
        if (!validSid) return null;
        return {
          provider: 'steam',
          accountId: validSid,
          steamId64: validSid,
          handle: rawHandle,
        };
      } catch {
        return null;
      }
    },

    async fetchNewMatches({
      account = null,
      cursor = '',
      limit = STEAM_SYNC_MAX_MATCHES_PER_RUN,
      authCtx = null,
      apiKey = getApiKey(),
      fetchFn = globalThis.fetch,
      timeoutMs,
      locale = 'fa',
    } = {}) {
      const steamId64 = String(account?.steamId64 || account?.accountId || authCtx?.steamId64 || '').trim();
      const steamAuthCode = String(authCtx?.steamAuthCode || '').trim();
      const knownCode = String(cursor || authCtx?.lastShareCode || '').trim();
      if (!steamId64 || !steamAuthCode || !knownCode) return [];

      const res = await fetchShareCodesFn({
        steamId64,
        steamAuthCode,
        knownCode,
        apiKey,
        maxMatches: limit,
        locale,
        fetchFn,
        ...(timeoutMs !== undefined ? { timeoutMs } : {}),
      });

      if (!res || !Array.isArray(res.matches)) return [];
      return res.matches.map((m) => ({
        provider: 'steam',
        externalMatchKey: m.externalMatchKey || `steam_share:${m.matchId}`,
        matchId: String(m.matchId || ''),
        outcomeId: String(m.outcomeId || ''),
        tokenId: Number(m.tokenId || 0),
        shareCode: String(m.shareCode || ''),
        mapName: '',
        playedAt: '',
        upstreamMeta: {
          syncStatus: res.status || 'up_to_date',
          latestShareCode: res.latestShareCode || knownCode,
        },
      }));
    },

    async resolveDemoDownload({
      matchRef = null,
      existingMatches = [],
      dedupIndex = null,
      clusterHints = [],
      explicitReplayUrl = '',
      fetchFn = globalThis.fetch,
      skipDnsLookup = false,
      timeoutMs,
      locale = 'fa',
    } = {}) {
      if (!matchRef) {
        return { expired: true, status: 'demo_expired', code: 'INVALID_MATCH_REF', error: '' };
      }
      const shareTarget = typeof matchRef === 'string'
        ? decodeMatchShareCode(matchRef, { locale })
        : (matchRef.shareCode && (!matchRef.outcomeId || !matchRef.matchId)
            ? decodeMatchShareCode(matchRef.shareCode, { locale })
            : matchRef);

      const resolved = await resolveDemoFn(shareTarget, {
        existingMatches,
        dedupIndex,
        clusterHints,
        explicitReplayUrl: String(explicitReplayUrl || matchRef?.explicitReplayUrl || ''),
        fetchFn,
        skipDnsLookup,
        locale,
        ...(timeoutMs !== undefined ? { timeoutMs } : {}),
      });

      if (resolved?.status === 'available' && resolved.downloadUrl) {
        return {
          url: resolved.downloadUrl,
          expiresAt: null,
          format: 'bz2',
          hostnameAllowlist: [...STEAM_PROVIDER_ALLOWED_HOSTS],
          externalMatchKey: resolved.externalMatchKey || shareTarget.externalMatchKey || '',
          matchId: resolved.matchId || shareTarget.matchId || '',
          contentLength: Number(resolved.contentLength || 0),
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
          externalMatchKey: resolved.externalMatchKey || shareTarget.externalMatchKey || '',
          matchId: resolved.matchId || shareTarget.matchId || '',
        };
      }
      return {
        expired: resolved?.status === 'demo_expired',
        status: resolved?.status || 'demo_expired',
        code: resolved?.code || 'DEMO_EXPIRED',
        externalMatchKey: resolved?.externalMatchKey || shareTarget.externalMatchKey || '',
        matchId: resolved?.matchId || shareTarget.matchId || '',
        error: resolved?.error || '',
      };
    },

    async fetchScoreboardFallback() {
      // Valve's Share Code API does not expose a public match scoreboard endpoint.
      return null;
    },
  };

  assertValidProviderAdapter(adapter);
  return Object.freeze(adapter);
}

export const steamProviderAdapter = createSteamProviderAdapter();
