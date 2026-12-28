/* CS2 Coach Auto-Sync Coordinator (/server/services/auto-sync.js)
 * Orchestrates encrypted Steam Share Code & FACEIT Open API v4 match discovery,
 * deduplication (externalMatchKey + sourceSha256), SSRF-safe replay/CDN downloads,
 * bounded demo-queue execution, daily quota reservation/charge/refund,
 * and direct streaming archive to the user's personal Google Drive ("CS2 Data").
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  DEMO_MAX_ACTIVE_PER_OWNER,
  DEMO_TEMP_ROOT,
  FACEIT_SYNC_MAX_MATCHES_PER_RUN,
  STEAM_SYNC_MAX_MATCHES_PER_RUN,
  getFaceitApiKey,
  getSteamWebApiKey,
} from '../config/env.js';
import { normalizeServerLocale } from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';
import {
  checkAndConsumeUserQuota,
  getUserQuotaSnapshot,
  resolveUserQuotaKey,
} from './quota.js';
import { getUserByokMeta } from './byok.js';
import { getDemoQueueStats } from './demo-queue.js';
import {
  isPathInsideDir,
  sanitizeDemoUploadName,
  validateDemoDownloadUrl,
  validateDemoJobId,
} from './demo-security.js';
import {
  assertDemoJobAccess,
  chargeDemoJobQuotaOnce,
  cleanupExpiredDemoJobs,
  demoJobMatchesOwner,
  demoJobs,
  downloadAndProcessDemoFromUrl,
  ensurePersonalCs2DataMatchFolder,
  getOrRestoreDemoJob,
  persistDemoJobMeta,
  streamLocalFileToPersonalDrive,
} from './demo-pipeline.js';
import {
  exportEncryptedSyncVaultRecord,
  getUserSyncVaultMeta,
  redactSyncSecrets,
  removeUserSyncCredentials,
  resolveUserSyncCredentials,
  restoreEncryptedSyncVaultRecord,
  saveUserSyncCredentials,
  updateSyncVaultShareState,
  validateMatchShareCode,
  validateSteamAuthCode,
  validateSyncSteamId64,
} from './sync-vault.js';
import {
  buildMatchDeduplicationIndex,
  decodeMatchShareCode,
  fetchRecentSteamShareCodes,
  findDuplicateMatchInIndex,
  normalizeExternalMatchKey,
  normalizeSourceSha256,
  resolveValveDemoDownloadUrl,
  resolveValveDemosBatch,
} from './steam-sync.js';
import {
  connectFaceitPlayer,
  fetchFaceitPlayerCs2History,
  getFaceitPlayerProfile,
  redactFaceitSecrets,
  resolveFaceitMatchDemoUrl,
  validateFaceitDemoDownloadUrl,
} from './faceit.js';
import { eseaProviderAdapter } from './providers/esea.js';
import { faceitProviderAdapter } from './providers/faceit.js';
import { listProviderStatuses } from './providers/registry.js';
import { PENDING_IMPORT_TTL_DAYS, SYNC_STORAGE_ARCHITECTURE } from './providers/contract.js';
import { clean, uid } from './sheets-store.js';

const DISCOVERED_REPLAY_CACHE_TTL_MS = 15 * 60_000;
const DISCOVERED_REPLAY_CACHE_MAX = 500;
const DISCOVERED_REPLAY_CACHE = new Map();

function buildReplayCacheKey(syncUid, externalMatchKey) {
  const u = String(syncUid || '').trim();
  const k = String(externalMatchKey || '').trim();
  if (!u || !k) return '';
  return `${u}::${k}`;
}

function setCachedDiscoveredReplay(syncUid, item) {
  const key = buildReplayCacheKey(syncUid, item?.externalMatchKey);
  const downloadUrl = String(item?.downloadUrl || '').trim();
  if (!key || !downloadUrl) return;
  if (DISCOVERED_REPLAY_CACHE.size >= DISCOVERED_REPLAY_CACHE_MAX && !DISCOVERED_REPLAY_CACHE.has(key)) {
    const oldestKey = DISCOVERED_REPLAY_CACHE.keys().next().value;
    if (oldestKey) DISCOVERED_REPLAY_CACHE.delete(oldestKey);
  }
  DISCOVERED_REPLAY_CACHE.set(key, {
    url: downloadUrl,
    contentLength: Math.max(0, Number(item?.contentLength || 0)),
    shareCode: String(item?.shareCode || ''),
    matchId: String(item?.matchId || ''),
    outcomeId: String(item?.outcomeId || ''),
    tokenId: Number(item?.tokenId || 0),
    expiresAt: Date.now() + DISCOVERED_REPLAY_CACHE_TTL_MS,
  });
}

function getCachedDiscoveredReplay(syncUid, externalMatchKey) {
  const key = buildReplayCacheKey(syncUid, externalMatchKey);
  if (!key) return null;
  const entry = DISCOVERED_REPLAY_CACHE.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    DISCOVERED_REPLAY_CACHE.delete(key);
    return null;
  }
  return entry;
}

function deleteCachedDiscoveredReplay(syncUid, externalMatchKey) {
  const key = buildReplayCacheKey(syncUid, externalMatchKey);
  if (key) DISCOVERED_REPLAY_CACHE.delete(key);
}

export function clearUserDiscoveredReplayCache(syncUid) {
  const prefix = `${String(syncUid || '').trim()}::`;
  if (prefix === '::') return 0;
  let cleared = 0;
  for (const k of Array.from(DISCOVERED_REPLAY_CACHE.keys())) {
    if (k.startsWith(prefix)) {
      DISCOVERED_REPLAY_CACHE.delete(k);
      cleared += 1;
    }
  }
  return cleared;
}

export function resolveSyncUserKey(auth, locale = 'fa') {
  const isEn = normalizeServerLocale(locale) === 'en';
  const key = resolveUserQuotaKey(auth);
  if (!auth || !key || key === 'anon') {
    throw createError(
      isEn ? 'Authentication is required for auto-sync.' : 'برای همگام‌سازی خودکار باید ابتدا وارد حساب خود شوید.',
      401
    );
  }
  return key;
}

export function resolveDemoOwnerKey(auth) {
  if (!auth) return '';
  if (auth.ownerKey) return String(auth.ownerKey);
  if (auth.role === 'public_user') {
    return `user:${String(auth.uid || auth.player?.id || '')}`;
  }
  if (auth.player?.id) {
    return `player:${String(auth.player.id)}`;
  }
  if (auth.uid) {
    return `user:${String(auth.uid)}`;
  }
  return '';
}

function summarizeSyncJob(job) {
  if (!job) return null;
  return {
    jobId: job.id,
    status: job.status,
    syncSource: job.syncSource || '',
    externalMatchKey: job.externalMatchKey || '',
    sourceSha256: job.sourceSha256 || '',
    isCompressed: Boolean(job.isCompressed),
    compression: job.compression || (job.isCompressed ? 'bz2' : 'none'),
    sourceFileName: job.sourceFileName || '',
    fileSize: Number(job.fileSize || 0),
    progress: job.progress || null,
    queuePosition: job.status === 'queued' ? (job.queuePosition || 0) : 0,
    preview: job.status === 'ready' ? (job.preview || null) : null,
    error: job.status === 'error' ? (job.error || '') : '',
    errorCode: job.status === 'error' ? (job.errorCode || '') : '',
    syncStatus: job.syncStatus || '',
    updatedAt: Number(job.updatedAt || 0),
    createdAt: Number(job.createdAt || 0),
  };
}

export function listOwnerSyncJobs(ownerKey) {
  if (!ownerKey) return [];
  const list = [];
  for (const job of demoJobs.values()) {
    if (job.aborted) continue;
    if (!demoJobMatchesOwner(job, ownerKey)) continue;
    if (!job.syncSource && !job.externalMatchKey) continue;
    list.push(summarizeSyncJob(job));
  }
  list.sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
  return list.slice(0, 20);
}

export function buildActiveSyncDeduplicationMatches(existingMatches = [], ownerKey = '') {
  const base = Array.isArray(existingMatches)
    ? existingMatches.filter((m) => m && typeof m === 'object')
    : [];
  const extras = [];
  if (ownerKey) {
    for (const job of demoJobs.values()) {
      if (job.aborted || !demoJobMatchesOwner(job, ownerKey)) continue;
      if (job.status === 'error') continue;
      if (!job.externalMatchKey && !job.sourceSha256 && !job.shareCode) continue;
      extras.push({
        id: `job:${job.id}`,
        externalMatchKey: normalizeExternalMatchKey(job.externalMatchKey || ''),
        sourceSha256: normalizeSourceSha256(job.sourceSha256 || ''),
        ...(job.shareCode ? { shareCode: job.shareCode } : {}),
      });
    }
  }
  return [...base, ...extras];
}

export function getUserSyncStatus({ auth, locale = 'fa' } = {}) {
  const resolvedLocale = normalizeServerLocale(locale || auth?.locale) || 'fa';
  const syncUid = resolveSyncUserKey(auth, resolvedLocale);
  const ownerKey = resolveDemoOwnerKey(auth);
  const byok = getUserByokMeta(syncUid);
  const quota = getUserQuotaSnapshot({
    uid: syncUid,
    byokActive: byok.enabled,
    isAdminBypass: Boolean(auth?.isAdmin && auth?.role === 'admin'),
  });
  const ownerJobs = listOwnerSyncJobs(ownerKey);
  const pendingTransferCount = ownerJobs.filter((j) => j?.status === 'ready' && j.syncStatus !== 'archived').length;
  const transferredCount = ownerJobs.filter((j) => j?.syncStatus === 'archived').length;
  return {
    ok: true,
    sync: getUserSyncVaultMeta(syncUid),
    syncVault: exportEncryptedSyncVaultRecord(syncUid),
    jobs: ownerJobs,
    queue: getDemoQueueStats(),
    quota,
    providers: listProviderStatuses({ locale: resolvedLocale }),
    pendingImports: {
      mode: SYNC_STORAGE_ARCHITECTURE.mode,
      count: pendingTransferCount,
      transferredCount,
      ttlDays: PENDING_IMPORT_TTL_DAYS,
      storesDriveRefreshToken: false,
    },
    capabilities: {
      steamApiConfigured: Boolean(getSteamWebApiKey()),
      faceitApiConfigured: Boolean(getFaceitApiKey()),
      maxSteamPerRun: STEAM_SYNC_MAX_MATCHES_PER_RUN,
      maxFaceitPerRun: FACEIT_SYNC_MAX_MATCHES_PER_RUN,
      maxActivePerOwner: DEMO_MAX_ACTIVE_PER_OWNER,
    },
  };
}

export function restoreUserSyncVault({ auth, syncVault, locale = 'fa' } = {}) {
  const resolvedLocale = normalizeServerLocale(locale || auth?.locale) || 'fa';
  const syncUid = resolveSyncUserKey(auth, resolvedLocale);
  const out = restoreEncryptedSyncVaultRecord(syncUid, syncVault);
  return {
    ok: true,
    restored: Boolean(out.restored),
    alreadyActive: Boolean(out.alreadyActive),
    sync: out.meta,
    syncVault: exportEncryptedSyncVaultRecord(syncUid),
  };
}

export function configureUserSteamSync({
  auth,
  steamAuthCode,
  lastShareCode,
  steamId64,
  locale = 'fa',
} = {}) {
  const resolvedLocale = normalizeServerLocale(locale || auth?.locale) || 'fa';
  const isEn = resolvedLocale === 'en';
  const syncUid = resolveSyncUserKey(auth, resolvedLocale);
  const existing = resolveUserSyncCredentials(syncUid);

  const patch = {};
  if (steamAuthCode !== undefined && steamAuthCode !== null && String(steamAuthCode).trim() !== '') {
    patch.steamAuthCode = validateSteamAuthCode(steamAuthCode, resolvedLocale);
  }
  if (lastShareCode !== undefined && lastShareCode !== null && String(lastShareCode).trim() !== '') {
    const decoded = decodeMatchShareCode(lastShareCode, { locale: resolvedLocale });
    patch.lastShareCode = decoded.shareCode;
  }

  const candidateSteamId = String(
    steamId64 ?? (existing.steamId64 || auth?.player?.steamId64 || auth?.player?.steamId || '')
  ).trim();
  if (candidateSteamId) {
    patch.steamId64 = validateSyncSteamId64(candidateSteamId, resolvedLocale);
  }

  if (!Object.keys(patch).length) {
    throw createError(
      isEn
        ? 'Provide a Steam Authentication Code or Match Sharing Code to save.'
        : 'حداقل کد احراز هویت استیم یا کد اشتراک‌گذاری مچ را وارد کنید.',
      400
    );
  }

  const effectiveSteamId = patch.steamId64 !== undefined ? patch.steamId64 : existing.steamId64;
  if ((patch.steamAuthCode || existing.steamAuthCode) && !effectiveSteamId) {
    throw createError(
      isEn
        ? 'A valid 17-digit SteamID64 is required alongside Steam Auto-Sync credentials.'
        : 'برای همگام‌سازی استیم، ثبت شناسهٔ ۱۷رقمی SteamID64 الزامی است.',
      400
    );
  }

  patch.lastErrorCode = '';
  if (existing.lastSyncStatus === 'auth_error') {
    patch.lastSyncStatus = 'idle';
  }

  const saved = saveUserSyncCredentials(syncUid, patch, { locale: resolvedLocale });
  return {
    ok: true,
    sync: saved.meta,
    syncVault: saved.syncVault,
  };
}

export async function connectUserFaceitSync({
  auth,
  steamId64 = '',
  nickname = '',
  apiKey = getFaceitApiKey(),
  fetchFn = globalThis.fetch,
  skipDnsLookup = false,
  locale = 'fa',
} = {}) {
  const resolvedLocale = normalizeServerLocale(locale || auth?.locale) || 'fa';
  const syncUid = resolveSyncUserKey(auth, resolvedLocale);
  const existing = resolveUserSyncCredentials(syncUid);

  const fallbackSteamId = String(
    steamId64 || existing.steamId64 || auth?.player?.steamId64 || auth?.player?.steamId || ''
  ).trim();

  const profile = await connectFaceitPlayer({
    steamId64: nickname ? (steamId64 || '') : fallbackSteamId,
    nickname,
    apiKey,
    fetchFn,
    skipDnsLookup,
    locale: resolvedLocale,
  });

  const patch = {
    faceitPlayerId: profile.playerId,
    faceitNickname: profile.nickname,
    lastErrorCode: '',
  };
  if (profile.steamId64) {
    try {
      patch.steamId64 = validateSyncSteamId64(profile.steamId64, resolvedLocale);
    } catch {}
  } else if (fallbackSteamId) {
    try {
      patch.steamId64 = validateSyncSteamId64(fallbackSteamId, resolvedLocale);
    } catch {}
  }

  const saved = saveUserSyncCredentials(syncUid, patch, { locale: resolvedLocale });
  return {
    ok: true,
    faceitProfile: profile,
    sync: saved.meta,
    syncVault: saved.syncVault,
  };
}

export function disconnectUserSync({ auth, provider = 'all', locale = 'fa' } = {}) {
  const resolvedLocale = normalizeServerLocale(locale || auth?.locale) || 'fa';
  const syncUid = resolveSyncUserKey(auth, resolvedLocale);
  const target = String(provider || 'all').trim().toLowerCase();

  if (target === 'steam') {
    clearUserDiscoveredReplayCache(syncUid);
    const existing = resolveUserSyncCredentials(syncUid);
    if (!existing.faceitPlayerId) {
      const meta = removeUserSyncCredentials(syncUid);
      return { ok: true, sync: meta, syncVault: null };
    }
    const saved = saveUserSyncCredentials(
      syncUid,
      { steamAuthCode: null, lastShareCode: null, lastErrorCode: '', lastSyncStatus: 'idle' },
      { locale: resolvedLocale }
    );
    return { ok: true, sync: saved.meta, syncVault: saved.syncVault };
  }

  if (target === 'faceit') {
    const existing = resolveUserSyncCredentials(syncUid);
    if (!existing.steamAuthCode && !existing.lastShareCode) {
      clearUserDiscoveredReplayCache(syncUid);
      const meta = removeUserSyncCredentials(syncUid);
      return { ok: true, sync: meta, syncVault: null };
    }
    const saved = saveUserSyncCredentials(
      syncUid,
      { faceitPlayerId: '', faceitNickname: '', lastErrorCode: '' },
      { locale: resolvedLocale }
    );
    return { ok: true, sync: saved.meta, syncVault: saved.syncVault };
  }

  clearUserDiscoveredReplayCache(syncUid);
  const meta = removeUserSyncCredentials(syncUid);
  return { ok: true, sync: meta, syncVault: null };
}

function deriveSafeSourceFileName(downloadUrl, fallbackStem, compression = 'bz2') {
  try {
    const parsed = new URL(String(downloadUrl || ''));
    const base = path.basename(parsed.pathname || '');
    if (base && /\.(?:dem|bz2|gz)$/i.test(base)) {
      return sanitizeDemoUploadName(base, { allowGzip: true }).uploadFileName;
    }
  } catch {}
  const ext = compression === 'gz' ? '.dem.gz' : compression === 'bz2' ? '.dem.bz2' : '.dem';
  return sanitizeDemoUploadName(`${fallbackStem}${ext}`, { allowGzip: true }).uploadFileName;
}

export async function discoverUserSyncMatches({
  auth,
  existingMatches = [],
  providers = ['steam', 'faceit'],
  selectedKeySet = null,
  useCachedReplayUrls = false,
  maxSteam = STEAM_SYNC_MAX_MATCHES_PER_RUN,
  maxFaceit = FACEIT_SYNC_MAX_MATCHES_PER_RUN,
  clusterHints = [],
  explicitReplayUrls = {},
  skipDnsLookup = false,
  fetchFn = globalThis.fetch,
  steamApiKey = getSteamWebApiKey(),
  faceitApiKey = getFaceitApiKey(),
  locale = 'fa',
} = {}) {
  const resolvedLocale = normalizeServerLocale(locale || auth?.locale) || 'fa';
  const isEn = resolvedLocale === 'en';
  const syncUid = resolveSyncUserKey(auth, resolvedLocale);
  const ownerKey = resolveDemoOwnerKey(auth);
  const creds = resolveUserSyncCredentials(syncUid);

  const requestedProviders = new Set(
    (Array.isArray(providers) ? providers : [providers])
      .map((p) => String(p || '').trim().toLowerCase())
      .filter((p) => p === 'steam' || p === 'faceit')
  );
  if (!requestedProviders.size) {
    requestedProviders.add('steam');
    requestedProviders.add('faceit');
  }

  const hasSteamConfigured = Boolean(creds.steamAuthCode && creds.lastShareCode && creds.steamId64);
  const hasFaceitConfigured = Boolean(creds.faceitPlayerId);
  const activeProviders = [];
  if (requestedProviders.has('steam') && hasSteamConfigured) activeProviders.push('steam');
  if (requestedProviders.has('faceit') && hasFaceitConfigured) activeProviders.push('faceit');
  if (requestedProviders.has('esea') && hasFaceitConfigured) activeProviders.push('esea');

  if (!activeProviders.length) {
    const err = createError(
      isEn
        ? 'No Auto-Sync provider is configured yet. Link Steam Match Share Code or FACEIT in Settings first.'
        : 'هنوز هیچ سرویس همگام‌سازی خودکاری تنظیم نشده است؛ ابتدا از بخش تنظیمات، Steam Share Code یا FACEIT را متصل کنید.',
      400
    );
    err.code = 'SYNC_NOT_CONFIGURED';
    throw err;
  }

  const dedupMatches = buildActiveSyncDeduplicationMatches(existingMatches, ownerKey);
  const dedupIndex = buildMatchDeduplicationIndex(dedupMatches);

  const availableMatches = [];
  const duplicateSkipped = [];
  const expiredMatches = [];
  const errors = [];
  let steamDiscoveredCodes = [];
  let steamSyncTerminalStatus = '';
  let steamTruncatedByCap = false;
  let faceitProfile = null;

  if (activeProviders.includes('steam')) {
    if (!String(steamApiKey || '').trim()) {
      errors.push({
        provider: 'steam',
        code: 'STEAM_KEY_MISSING',
        status: 'error',
        error: isEn
          ? 'Steam Web API key (STEAM_WEB_API_KEY) is not configured on the server.'
          : 'کلید وب استیم (STEAM_WEB_API_KEY) روی سرور پیکربندی نشده است.',
      });
    } else {
      const steamHistory = await fetchRecentSteamShareCodes({
        steamId64: creds.steamId64,
        steamAuthCode: creds.steamAuthCode,
        knownCode: creds.lastShareCode,
        apiKey: steamApiKey,
        maxMatches: maxSteam,
        locale: resolvedLocale,
        fetchFn,
      });
      steamSyncTerminalStatus = steamHistory.status;
      steamTruncatedByCap = Boolean(steamHistory.truncatedByCap);
      if (!steamHistory.ok) {
        errors.push({
          provider: 'steam',
          code: steamHistory.status === 'auth_error' ? 'STEAM_AUTH_ERROR' : 'STEAM_SYNC_ERROR',
          status: steamHistory.status,
          error: redactSyncSecrets(steamHistory.error || '', creds.steamAuthCode),
        });
      }
      steamDiscoveredCodes = Array.isArray(steamHistory.matches) ? steamHistory.matches : [];

      const matchesSelectedKey = (cand) => {
        if (!(selectedKeySet instanceof Set) || selectedKeySet.size === 0) return true;
        return Boolean(
          (cand?.externalMatchKey && selectedKeySet.has(String(cand.externalMatchKey))) ||
          (cand?.shareCode && selectedKeySet.has(String(cand.shareCode))) ||
          (cand?.matchId && selectedKeySet.has(String(cand.matchId)))
        );
      };

      const resolveSteamReplayUrlOrCache = async (cand) => {
        const explicitUrl =
          explicitReplayUrls?.[cand.shareCode] ||
          explicitReplayUrls?.[cand.externalMatchKey] ||
          '';
        if (!explicitUrl && useCachedReplayUrls) {
          const cached = getCachedDiscoveredReplay(syncUid, cand.externalMatchKey);
          if (cached?.url) {
            try {
              const checked = await validateDemoDownloadUrl(cached.url, {
                skipDnsLookup,
                locale: resolvedLocale,
              });
              return {
                ok: true,
                status: 'available',
                code: 'DEMO_AVAILABLE',
                shareCode: cand.shareCode,
                matchId: cand.matchId,
                outcomeId: cand.outcomeId,
                tokenId: cand.tokenId,
                externalMatchKey: cand.externalMatchKey,
                downloadUrl: checked.url,
                contentLength: cached.contentLength || 0,
                attempts: [],
                fromCache: true,
              };
            } catch {
              deleteCachedDiscoveredReplay(syncUid, cand.externalMatchKey);
            }
          }
        }
        return resolveValveDemoDownloadUrl({
          ...cand,
          clusterHints,
          explicitReplayUrl: explicitUrl,
          dedupIndex,
          skipDnsLookup,
          locale: resolvedLocale,
          fetchFn,
        });
      };

      let seedDecoded = null;
      try {
        seedDecoded = decodeMatchShareCode(creds.lastShareCode, { locale: resolvedLocale });
      } catch {}
      const seedNeedsCheck = Boolean(
        seedDecoded &&
        matchesSelectedKey(seedDecoded) &&
        !steamDiscoveredCodes.some((m) => m?.externalMatchKey === seedDecoded.externalMatchKey) &&
        !findDuplicateMatchInIndex(seedDecoded, dedupIndex).isDuplicate
      );

      if (seedNeedsCheck) {
        const seedRes = await resolveSteamReplayUrlOrCache(seedDecoded);
        if (seedRes.status === 'available') {
          const item = {
            provider: 'steam',
            externalMatchKey: seedRes.externalMatchKey,
            matchId: seedRes.matchId,
            outcomeId: seedRes.outcomeId,
            tokenId: seedRes.tokenId,
            shareCode: seedRes.shareCode,
            downloadUrl: seedRes.downloadUrl,
            compression: 'bz2',
            sourceFileName: deriveSafeSourceFileName(seedRes.downloadUrl, `steam_${seedRes.matchId}`, 'bz2'),
            contentLength: Number(seedRes.contentLength || 0),
            matchSummary: null,
          };
          setCachedDiscoveredReplay(syncUid, item);
          availableMatches.push(item);
        } else if (steamDiscoveredCodes.length === 0) {
          if (seedRes.status === 'demo_expired') {
            deleteCachedDiscoveredReplay(syncUid, seedRes.externalMatchKey);
            expiredMatches.push({
              provider: 'steam',
              externalMatchKey: seedRes.externalMatchKey,
              matchId: seedRes.matchId,
              shareCode: seedRes.shareCode,
              status: 'demo_expired',
              code: 'DEMO_EXPIRED',
              matchSummary: null,
              error: seedRes.error || '',
            });
          } else if (seedRes.status !== 'duplicate_skipped' && steamHistory.ok) {
            errors.push({
              provider: 'steam',
              externalMatchKey: seedRes.externalMatchKey,
              matchId: seedRes.matchId,
              shareCode: seedRes.shareCode,
              status: seedRes.status,
              code: seedRes.code || 'STEAM_REPLAY_UNAVAILABLE',
              error: redactSyncSecrets(seedRes.error || '', creds.steamAuthCode),
            });
          }
        }
      }

      if (steamDiscoveredCodes.length > 0) {
        const selectedCodes = [];
        const unselectedCodes = [];
        for (const m of steamDiscoveredCodes) {
          if (matchesSelectedKey(m)) selectedCodes.push(m);
          else unselectedCodes.push(m);
        }

        // Preserve unselected Steam codes as deferred without needlessly re-probing Valve clusters on confirmation.
        for (const m of unselectedCodes) {
          if (!findDuplicateMatchInIndex(m, dedupIndex).isDuplicate) {
            availableMatches.push({
              provider: 'steam',
              externalMatchKey: m.externalMatchKey,
              matchId: m.matchId,
              outcomeId: m.outcomeId,
              tokenId: m.tokenId,
              shareCode: m.shareCode,
              downloadUrl: '',
              compression: 'bz2',
              sourceFileName: sanitizeDemoUploadName(`steam_${m.matchId}.dem.bz2`, { allowGzip: true }).uploadFileName,
              contentLength: 0,
              matchSummary: null,
              unselectedDeferred: true,
            });
          }
        }

        const cachedResults = [];
        const uncachedCandidates = [];
        for (const m of selectedCodes) {
          const explicitUrl = explicitReplayUrls?.[m.shareCode] || explicitReplayUrls?.[m.externalMatchKey] || '';
          if (!explicitUrl && useCachedReplayUrls) {
            const cached = getCachedDiscoveredReplay(syncUid, m.externalMatchKey);
            if (cached?.url) {
              try {
                const checked = await validateDemoDownloadUrl(cached.url, {
                  skipDnsLookup,
                  locale: resolvedLocale,
                });
                cachedResults.push({
                  ok: true,
                  status: 'available',
                  code: 'DEMO_AVAILABLE',
                  shareCode: m.shareCode,
                  matchId: m.matchId,
                  outcomeId: m.outcomeId,
                  tokenId: m.tokenId,
                  externalMatchKey: m.externalMatchKey,
                  downloadUrl: checked.url,
                  contentLength: cached.contentLength || 0,
                  attempts: [],
                });
                continue;
              } catch {
                deleteCachedDiscoveredReplay(syncUid, m.externalMatchKey);
              }
            }
          }
          uncachedCandidates.push({
            ...m,
            explicitReplayUrl: explicitUrl,
          });
        }

        const valveBatch = uncachedCandidates.length > 0
          ? await resolveValveDemosBatch(uncachedCandidates, {
              dedupIndex,
              existingMatches: dedupMatches,
              clusterHints,
              skipDnsLookup,
              locale: resolvedLocale,
              fetchFn,
            })
          : { skippedDuplicates: [], results: [] };

        for (const dup of valveBatch.skippedDuplicates || []) {
          duplicateSkipped.push({
            provider: 'steam',
            externalMatchKey: dup.item?.externalMatchKey || dup.matchedKey || '',
            matchId: dup.item?.matchId || '',
            shareCode: dup.item?.shareCode || '',
            reason: dup.reason || 'already_processed',
          });
        }
        for (const r of [...cachedResults, ...(valveBatch.results || [])]) {
          if (r.status === 'available') {
            const item = {
              provider: 'steam',
              externalMatchKey: r.externalMatchKey,
              matchId: r.matchId,
              outcomeId: r.outcomeId,
              tokenId: r.tokenId,
              shareCode: r.shareCode,
              downloadUrl: r.downloadUrl,
              compression: 'bz2',
              sourceFileName: deriveSafeSourceFileName(r.downloadUrl, `steam_${r.matchId}`, 'bz2'),
              contentLength: Number(r.contentLength || 0),
              matchSummary: null,
            };
            setCachedDiscoveredReplay(syncUid, item);
            availableMatches.push(item);
          } else if (r.status === 'duplicate_skipped') {
            duplicateSkipped.push({
              provider: 'steam',
              externalMatchKey: r.externalMatchKey,
              matchId: r.matchId,
              shareCode: r.shareCode,
              reason: r.duplicateReason || 'already_processed',
            });
          } else if (r.status === 'demo_expired') {
            deleteCachedDiscoveredReplay(syncUid, r.externalMatchKey);
            expiredMatches.push({
              provider: 'steam',
              externalMatchKey: r.externalMatchKey,
              matchId: r.matchId,
              shareCode: r.shareCode,
              status: 'demo_expired',
              code: 'DEMO_EXPIRED',
              matchSummary: null,
              error: r.error || '',
            });
          } else {
            errors.push({
              provider: 'steam',
              externalMatchKey: r.externalMatchKey,
              matchId: r.matchId,
              shareCode: r.shareCode,
              status: r.status,
              code: r.code || 'STEAM_REPLAY_UNAVAILABLE',
              error: redactSyncSecrets(r.error || '', creds.steamAuthCode),
            });
          }
        }
      }
    }
  }

  const seenFaceitInfraMatchIds = new Set();
  for (const partnerId of ['faceit', 'esea']) {
    if (!activeProviders.includes(partnerId)) continue;
    const adapter = partnerId === 'esea' ? eseaProviderAdapter : faceitProviderAdapter;
    const missingCode = partnerId === 'esea' ? 'ESEA_KEY_MISSING' : 'FACEIT_KEY_MISSING';
    const syncErrCode = partnerId === 'esea' ? 'ESEA_SYNC_ERROR' : 'FACEIT_SYNC_ERROR';
    const cdnErrCode = partnerId === 'esea' ? 'ESEA_CDN_UNAVAILABLE' : 'FACEIT_CDN_UNAVAILABLE';
    if (!String(faceitApiKey || '').trim()) {
      errors.push({
        provider: partnerId,
        code: missingCode,
        status: 'error',
        error: isEn
          ? 'FACEIT API key (FACEIT_API_KEY) is not configured on the server.'
          : 'کلید FACEIT Open API روی سرور پیکربندی نشده است.',
      });
      continue;
    }

    if (!faceitProfile) {
      try {
        faceitProfile = await getFaceitPlayerProfile(creds.faceitPlayerId, {
          apiKey: faceitApiKey,
          fetchFn,
          skipDnsLookup,
          locale: resolvedLocale,
        });
      } catch {}
    }

    try {
      const safeCap = Math.max(
        1,
        Math.min(FACEIT_SYNC_MAX_MATCHES_PER_RUN, Math.floor(Number(maxFaceit) || FACEIT_SYNC_MAX_MATCHES_PER_RUN))
      );
      const matches = await adapter.fetchNewMatches({
        account: { faceitPlayerId: creds.faceitPlayerId },
        limit: safeCap,
        apiKey: faceitApiKey,
        fetchFn,
        skipDnsLookup,
        locale: resolvedLocale,
      });
      for (const m of matches) {
        if (seenFaceitInfraMatchIds.has(m.matchId)) {
          duplicateSkipped.push({
            provider: partnerId,
            externalMatchKey: m.externalMatchKey || `${partnerId}:${m.matchId}`,
            matchId: m.matchId,
            reason: 'already_queued_same_run',
          });
          continue;
        }
        const resolved = await adapter.resolveDemoDownload({
          matchRef: m,
          playerId: creds.faceitPlayerId,
          dedupIndex,
          apiKey: faceitApiKey,
          fetchFn,
          skipDnsLookup,
          locale: resolvedLocale,
        });
        if (resolved.status === 'duplicate_skipped') {
          duplicateSkipped.push({
            provider: partnerId,
            externalMatchKey: resolved.externalMatchKey,
            matchId: resolved.matchId,
            reason: 'already_processed',
          });
          continue;
        }
        if (resolved.status === 'available' && resolved.url) {
          seenFaceitInfraMatchIds.add(resolved.matchId || m.matchId);
          availableMatches.push({
            provider: partnerId,
            externalMatchKey: resolved.externalMatchKey,
            matchId: resolved.matchId,
            downloadUrl: resolved.url,
            compression: resolved.format || 'gz',
            sourceFileName: deriveSafeSourceFileName(
              resolved.url,
              `${partnerId}_${resolved.matchId}`,
              resolved.format || 'gz'
            ),
            contentLength: Number(resolved.contentLength || 0),
            matchSummary: resolved.matchSummary || m,
          });
          continue;
        }
        if (resolved.status === 'demo_expired') {
          expiredMatches.push({
            provider: partnerId,
            externalMatchKey: resolved.externalMatchKey,
            matchId: resolved.matchId,
            status: 'demo_expired',
            code: 'DEMO_EXPIRED',
            matchSummary: resolved.matchSummary || m,
            error: resolved.error || '',
          });
          continue;
        }
        errors.push({
          provider: partnerId,
          externalMatchKey: resolved.externalMatchKey,
          matchId: resolved.matchId,
          status: resolved.status || 'upstream_error',
          code: resolved.code || cdnErrCode,
          matchSummary: resolved.matchSummary || m,
          error: redactFaceitSecrets(resolved.error || '', faceitApiKey),
        });
      }
    } catch (partnerErr) {
      errors.push({
        provider: partnerId,
        code: partnerErr?.code || syncErrCode,
        status: 'error',
        error: redactFaceitSecrets(partnerErr?.message || '', faceitApiKey),
      });
    }
  }

  return {
    activeProviders,
    availableMatches,
    duplicateSkipped,
    expiredMatches,
    errors,
    steamDiscoveredCodes,
    steamSyncTerminalStatus,
    steamTruncatedByCap,
    faceitProfile,
    previousShareCode: creds.lastShareCode || '',
  };
}

function serializeDiscoveredMatchItem(item) {
  if (!item || typeof item !== 'object') return null;
  return {
    provider: String(item.provider || 'steam'),
    externalMatchKey: String(item.externalMatchKey || ''),
    matchId: String(item.matchId || ''),
    ...(item.shareCode ? { shareCode: String(item.shareCode) } : {}),
    ...(item.compression ? { compression: String(item.compression) } : {}),
    ...(item.sourceFileName ? { sourceFileName: String(item.sourceFileName) } : {}),
    contentLength: Math.max(0, Number(item.contentLength || 0)),
    ...(item.matchSummary ? { matchSummary: item.matchSummary } : {}),
  };
}

export async function inspectUserSyncMatches({
  auth,
  existingMatches = [],
  providers = ['steam', 'faceit'],
  maxSteam = STEAM_SYNC_MAX_MATCHES_PER_RUN,
  maxFaceit = FACEIT_SYNC_MAX_MATCHES_PER_RUN,
  clusterHints = [],
  explicitReplayUrls = {},
  skipDnsLookup = false,
  fetchFn = globalThis.fetch,
  steamApiKey = getSteamWebApiKey(),
  faceitApiKey = getFaceitApiKey(),
  locale = 'fa',
} = {}) {
  const resolvedLocale = normalizeServerLocale(locale || auth?.locale) || 'fa';
  const baseStatus = getUserSyncStatus({ auth, locale: resolvedLocale });

  let discovery = null;
  try {
    discovery = await discoverUserSyncMatches({
      auth,
      existingMatches,
      providers,
      maxSteam,
      maxFaceit,
      clusterHints,
      explicitReplayUrls,
      skipDnsLookup,
      fetchFn,
      steamApiKey,
      faceitApiKey,
      locale: resolvedLocale,
    });
  } catch (err) {
    if (err?.code === 'SYNC_NOT_CONFIGURED') {
      return {
        ...baseStatus,
        ok: true,
        status: 'not_configured',
        activeProviders: [],
        discoveredMatches: [],
        availableMatches: [],
        duplicateSkipped: [],
        expiredMatches: [],
        errors: [],
        steamSyncTerminalStatus: '',
        faceitProfile: null,
        previousShareCode: '',
        checkedAt: new Date().toISOString(),
      };
    }
    throw err;
  }

  const serializedAvailable = (Array.isArray(discovery.availableMatches) ? discovery.availableMatches : [])
    .map(serializeDiscoveredMatchItem)
    .filter(Boolean);
  const hasAuthErr = discovery.errors.some((e) => e.code === 'STEAM_AUTH_ERROR');
  const hasKeyMissing = discovery.errors.some(
    (e) => e.code === 'STEAM_KEY_MISSING' || e.code === 'FACEIT_KEY_MISSING'
  );
  const status = hasAuthErr
    ? 'auth_error'
    : serializedAvailable.length > 0
      ? 'available'
      : hasKeyMissing
        ? 'key_missing'
        : discovery.errors.length > 0
          ? 'error'
          : discovery.expiredMatches.length > 0
            ? 'demo_expired'
            : 'up_to_date';

  const syncUid = resolveSyncUserKey(auth, resolvedLocale);
  const checkedAt = new Date().toISOString();
  const nextVaultStatus = hasAuthErr
    ? 'auth_error'
    : serializedAvailable.length > 0
      ? 'idle'
      : hasKeyMissing
        ? 'idle'
        : discovery.errors.length > 0
          ? 'error'
          : discovery.expiredMatches.length > 0
            ? 'demo_expired'
            : 'up_to_date';
  let updatedSyncMeta = baseStatus.sync;
  try {
    const saved = updateSyncVaultShareState(
      syncUid,
      {
        lastSyncStatus: nextVaultStatus,
        lastSyncAt: checkedAt,
        lastErrorCode: serializedAvailable.length > 0 ? '' : (discovery.errors[0]?.code || ''),
      },
      { locale: resolvedLocale }
    );
    updatedSyncMeta = saved.meta;
  } catch {}

  return {
    ...baseStatus,
    sync: updatedSyncMeta,
    syncVault: exportEncryptedSyncVaultRecord(syncUid),
    ok: true,
    status,
    activeProviders: discovery.activeProviders,
    discoveredMatches: serializedAvailable,
    availableMatches: serializedAvailable,
    duplicateSkipped: discovery.duplicateSkipped,
    expiredMatches: discovery.expiredMatches,
    errors: discovery.errors,
    steamSyncTerminalStatus: discovery.steamSyncTerminalStatus,
    faceitProfile: discovery.faceitProfile,
    previousShareCode: discovery.previousShareCode,
    checkedAt,
  };
}

export async function runUserAutoSync({
  auth,
  existingMatches = [],
  providers = ['steam', 'faceit'],
  selectedKeys = null,
  maxEnqueue = DEMO_MAX_ACTIVE_PER_OWNER,
  maxSteam = STEAM_SYNC_MAX_MATCHES_PER_RUN,
  maxFaceit = FACEIT_SYNC_MAX_MATCHES_PER_RUN,
  clusterHints = [],
  explicitReplayUrls = {},
  skipDnsLookup = false,
  fetchFn = globalThis.fetch,
  steamApiKey = getSteamWebApiKey(),
  faceitApiKey = getFaceitApiKey(),
  autoStart = true,
  awaitDownload = false,
  startDownloadFn = downloadAndProcessDemoFromUrl,
  locale = 'fa',
} = {}) {
  const resolvedLocale = normalizeServerLocale(locale || auth?.locale) || 'fa';
  const isEn = resolvedLocale === 'en';
  await cleanupExpiredDemoJobs();

  const syncUid = resolveSyncUserKey(auth, resolvedLocale);
  const ownerKey = resolveDemoOwnerKey(auth);
  const isAdminBypass = Boolean(auth?.isAdmin && auth?.role === 'admin');

  let activeOwnerJobs = 0;
  let unchargedActiveOwnerJobs = 0;
  for (const j of demoJobs.values()) {
    if (
      !j.aborted &&
      (j.status === 'uploading' || j.status === 'queued' || j.status === 'processing') &&
      demoJobMatchesOwner(j, ownerKey)
    ) {
      activeOwnerJobs += 1;
      if (!j.quotaMeta?.charged) {
        unchargedActiveOwnerJobs += 1;
      }
    }
  }
  const ownerRemainingSlots = Math.max(0, DEMO_MAX_ACTIVE_PER_OWNER - activeOwnerJobs);
  if (ownerRemainingSlots <= 0) {
    throw createError(
      isEn
        ? 'Active processing job limit reached; please finish or cancel an existing job first.'
        : 'تعداد پردازش‌های فعال شما به حد مجاز رسیده است؛ ابتدا پردازش قبلی را تکمیل یا لغو کنید.',
      429
    );
  }

  const queueStats = getDemoQueueStats();
  if (queueStats.active >= queueStats.maxConcurrent && queueStats.queued >= queueStats.maxQueued) {
    const qErr = createError(
      isEn
        ? 'Demo processing queue is currently full. Please try again in a few minutes.'
        : 'صف پردازش دمو در حال حاضر پر است. لطفاً چند دقیقه دیگر دوباره تلاش کنید.',
      503
    );
    qErr.code = 'DEMO_QUEUE_FULL';
    qErr.retryAfterSec = 30;
    throw qErr;
  }

  const quotaCheck = checkAndConsumeUserQuota({
    uid: syncUid,
    kind: 'demoParses',
    isAdminBypass,
    locale: resolvedLocale,
    dryRun: true,
  });
  const quotaRemaining = quotaCheck.adminBypass
    ? Infinity
    : Math.max(0, Number(quotaCheck.remaining ?? 0));
  const effectiveQuotaRemaining = Number.isFinite(quotaRemaining)
    ? Math.max(0, quotaRemaining - unchargedActiveOwnerJobs)
    : Infinity;

  const normalizedSelectedKeys = Array.isArray(selectedKeys)
    ? selectedKeys.map((k) => String(k || '').trim()).filter(Boolean)
    : null;
  const selectedKeySet = normalizedSelectedKeys && normalizedSelectedKeys.length > 0
    ? new Set(normalizedSelectedKeys)
    : null;

  const discovery = await discoverUserSyncMatches({
    auth,
    existingMatches,
    providers,
    selectedKeySet,
    useCachedReplayUrls: true,
    maxSteam,
    maxFaceit,
    clusterHints,
    explicitReplayUrls,
    skipDnsLookup,
    fetchFn,
    steamApiKey,
    faceitApiKey,
    locale: resolvedLocale,
  });

  const requestedMaxEnqueue = Math.max(1, Math.floor(Number(maxEnqueue) || DEMO_MAX_ACTIVE_PER_OWNER));
  const maxToEnqueue = Math.max(
    0,
    Math.min(
      DEMO_MAX_ACTIVE_PER_OWNER,
      ownerRemainingSlots,
      effectiveQuotaRemaining,
      requestedMaxEnqueue
    )
  );

  const candidateMatches = selectedKeySet
    ? discovery.availableMatches.filter((m) =>
        !m.unselectedDeferred &&
        m.downloadUrl &&
        (
          selectedKeySet.has(String(m.externalMatchKey || '')) ||
          (m.shareCode && selectedKeySet.has(String(m.shareCode))) ||
          (m.matchId && selectedKeySet.has(String(m.matchId)))
        )
      )
    : discovery.availableMatches.filter((m) => !m.unselectedDeferred && m.downloadUrl);
  const candidateSet = new Set(candidateMatches);
  const unselectedMatches = selectedKeySet
    ? discovery.availableMatches.filter((m) => !candidateSet.has(m))
    : [];

  const selected = candidateMatches.slice(0, maxToEnqueue);
  const deferredMatches = [...candidateMatches.slice(maxToEnqueue), ...unselectedMatches];
  const enqueuedJobs = [];
  const enqueueErrors = [];

  for (const cand of selected) {
    try {
      const isFaceit = cand.provider === 'faceit' || cand.provider === 'esea';
      const validateUrlFn = isFaceit ? validateFaceitDemoDownloadUrl : validateDemoDownloadUrl;
      const checkedUrl = await validateUrlFn(cand.downloadUrl, { skipDnsLookup, locale: resolvedLocale });
      const sanitized = sanitizeDemoUploadName(cand.sourceFileName || checkedUrl.fileName || 'match.dem.bz2', {
        allowGzip: true,
      });

      const jobId = uid();
      const dir = path.join(DEMO_TEMP_ROOT, jobId);
      const uploadPath = path.join(dir, sanitized.uploadFileName);
      const demPath = path.join(dir, sanitized.safeDemFileName);
      const outDir = path.join(dir, 'out');
      await fs.promises.mkdir(outDir, { recursive: true });

      const now = Date.now();
      const job = {
        id: jobId,
        ownerKey,
        dir,
        uploadPath,
        demPath,
        outDir,
        isCompressed: sanitized.isCompressed,
        compression: sanitized.compression,
        syncSource: cand.provider,
        externalMatchKey: cand.externalMatchKey || '',
        sourceSha256: '',
        shareCode: cand.shareCode || '',
        sourceFileName: sanitized.uploadFileName,
        fileSize: Number(cand.contentLength || 0),
        totalChunks: 1,
        receivedChunks: 0,
        receivedBytes: 0,
        status: 'processing',
        syncStatus: 'syncing',
        aborted: false,
        downloadAbortController: null,
        childProcess: null,
        chunkLock: Promise.resolve(),
        preview: null,
        error: '',
        errorCode: '',
        locale: resolvedLocale,
        quotaMeta: {
          uid: syncUid,
          kind: 'demoParses',
          dateUtc: quotaCheck.dateUtc,
          adminBypass: Boolean(quotaCheck.adminBypass),
          charged: false,
          refunded: false,
        },
        progress: {
          stage: 'uploading',
          stagePct: 0,
          overallPct: 0,
          detail: isEn
            ? `Fetching ${cand.provider.toUpperCase()} match demo...`
            : `در حال دریافت خودکار دموی مچ ${cand.provider === 'faceit' ? 'FACEIT' : 'استیم'}...`,
          stages: { uploading: 0 },
        },
        createdAt: now,
        updatedAt: now,
      };
      demoJobs.set(jobId, job);
      await persistDemoJobMeta(job);

      if (autoStart) {
        const dlPromise = startDownloadFn(job, checkedUrl.url, {
          fetchFn,
          validateUrlFn,
          skipDnsLookup,
          userAgent: isFaceit ? 'MatchMindCS2-AutoSync/4.0' : 'Valve/Steam HTTP Client 1.0 (730)',
        });
        if (awaitDownload) {
          await dlPromise;
        } else {
          void dlPromise;
        }
      }

      enqueuedJobs.push({
        jobId: job.id,
        status: job.status,
        provider: cand.provider,
        externalMatchKey: cand.externalMatchKey,
        matchId: cand.matchId,
        shareCode: cand.shareCode || '',
        compression: sanitized.compression,
        matchSummary: cand.matchSummary || null,
        progress: job.progress,
      });
    } catch (jobErr) {
      deleteCachedDiscoveredReplay(syncUid, cand.externalMatchKey);
      enqueueErrors.push({
        provider: cand.provider,
        externalMatchKey: cand.externalMatchKey,
        matchId: cand.matchId,
        code: jobErr?.code || 'SYNC_ENQUEUE_ERROR',
        error: clean(redactFaceitSecrets(redactSyncSecrets(jobErr?.message || ''), ''), 260),
      });
    }
  }

  // Advance lastShareCode monotonically ONLY up to Steam codes that were processed, skipped, or expired
  // (stop before any deferred Steam code so queued overflow isn't skipped next sync run).
  let nextShareCodeToPersist = discovery.previousShareCode || '';
  if (discovery.steamDiscoveredCodes.length > 0) {
    const deferredSteamKeys = new Set(
      deferredMatches.filter((d) => d.provider === 'steam').map((d) => d.externalMatchKey)
    );
    const failedSteamKeys = new Set(
      [...discovery.errors, ...enqueueErrors]
        .filter((e) => e.provider === 'steam' && e.code !== 'DEMO_EXPIRED')
        .map((e) => e.externalMatchKey)
    );
    for (const sc of discovery.steamDiscoveredCodes) {
      if (deferredSteamKeys.has(sc.externalMatchKey) || failedSteamKeys.has(sc.externalMatchKey)) {
        break;
      }
      nextShareCodeToPersist = sc.shareCode;
    }
  }

  const allErrors = [...discovery.errors, ...enqueueErrors];
  const hasAuthErr = allErrors.some((e) => e.code === 'STEAM_AUTH_ERROR');
  const nextVaultStatus = hasAuthErr
    ? 'auth_error'
    : enqueuedJobs.length > 0
      ? 'synced'
      : allErrors.length > 0
        ? 'error'
        : discovery.expiredMatches.length > 0
          ? 'demo_expired'
          : 'up_to_date';

  let updatedSyncMeta = null;
  try {
    const patch = {
      lastSyncStatus: nextVaultStatus,
      lastSyncAt: new Date().toISOString(),
      lastErrorCode: allErrors[0]?.code || '',
    };
    if (nextShareCodeToPersist && nextShareCodeToPersist !== discovery.previousShareCode) {
      patch.lastShareCode = nextShareCodeToPersist;
    }
    const saved = updateSyncVaultShareState(syncUid, patch, { locale: resolvedLocale });
    updatedSyncMeta = saved.meta;
  } catch {
    updatedSyncMeta = getUserSyncVaultMeta(syncUid);
  }

  return {
    ok: true,
    status: nextVaultStatus,
    activeProviders: discovery.activeProviders,
    enqueuedJobs,
    deferredMatches: deferredMatches.map(({ provider, externalMatchKey, matchId, shareCode, matchSummary }) => ({
      provider,
      externalMatchKey,
      matchId,
      ...(shareCode ? { shareCode } : {}),
      ...(matchSummary ? { matchSummary } : {}),
    })),
    duplicateSkipped: discovery.duplicateSkipped,
    expiredMatches: discovery.expiredMatches,
    errors: allErrors,
    faceitProfile: discovery.faceitProfile,
    sync: updatedSyncMeta,
    syncVault: exportEncryptedSyncVaultRecord(syncUid),
    queue: getDemoQueueStats(),
    quota: getUserQuotaSnapshot({
      uid: syncUid,
      byokActive: getUserByokMeta(syncUid).enabled,
      isAdminBypass,
    }),
  };
}

export async function archiveSyncedDemoJobToPersonalDrive({
  auth,
  jobId,
  driveToken,
  folderId = '',
  rootFolderId = '',
  folderName = '',
  locale = 'fa',
  fetchFn = globalThis.fetch,
} = {}) {
  const resolvedLocale = normalizeServerLocale(locale || auth?.locale) || 'fa';
  const syncUid = resolveSyncUserKey(auth, resolvedLocale);
  const ownerKey = resolveDemoOwnerKey(auth);
  const validJobId = validateDemoJobId(jobId);

  const job = await getOrRestoreDemoJob(validJobId);
  if (!job) {
    throw createError('پرونده دمو یافت نشد یا منقضی شده است.', 404);
  }
  assertDemoJobAccess(job, { ownerKey, role: auth?.role || '' });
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

  const targetFolder = await ensurePersonalCs2DataMatchFolder(driveToken, {
    folderId,
    rootFolderId,
    rootFolderName: 'CS2 Data',
    matchFolderName: folderName || job.defaultFolderName || job.preview?.defaultFolderName || 'CS2 Match',
    fetchFn,
  });

  const primaryFileName = path.basename(primaryPath);
  const secondaryFileName = path.basename(secondaryPath);
  const reportFileName = path.basename(reportPath);

  const [uploadedPrimary, uploadedSecondary, uploadedReport] = await Promise.all([
    streamLocalFileToPersonalDrive(driveToken, {
      filePath: primaryPath,
      fileName: primaryFileName,
      parentId: targetFolder.folderId,
      fetchFn,
    }),
    streamLocalFileToPersonalDrive(driveToken, {
      filePath: secondaryPath,
      fileName: secondaryFileName,
      parentId: targetFolder.folderId,
      fetchFn,
    }),
    streamLocalFileToPersonalDrive(driveToken, {
      filePath: reportPath,
      fileName: reportFileName,
      parentId: targetFolder.folderId,
      fetchFn,
    }),
  ]);

  job.updatedAt = Date.now();
  job.syncStatus = 'archived';
  const finalQuota = chargeDemoJobQuotaOnce(job) || getUserQuotaSnapshot({ uid: syncUid });
  await persistDemoJobMeta(job).catch(() => {});

  let hasReplayFrames = false;
  let replayFrameCount = 0;
  let deepBytes = stSecondary.size;
  try {
    const repRaw = await fs.promises.readFile(reportPath, 'utf8');
    const repJson = JSON.parse(repRaw);
    const firstRes = Array.isArray(repJson?.results) ? repJson.results[0] : repJson;
    const snapRows = Number(firstRes?.dataset_record_counts?.replay_snapshots);
    const stage = String(firstRes?.budget_compaction_stage || '');
    if (Number.isFinite(snapRows) && snapRows > 0 && stage !== 'snapshots_omitted_budget') {
      hasReplayFrames = true;
      replayFrameCount = Math.round(snapRows);
    }
    const repDeepBytes = Number(firstRes?.deep_bytes);
    if (Number.isFinite(repDeepBytes) && repDeepBytes > 0) {
      deepBytes = Math.round(repDeepBytes);
    }
  } catch {}
  if (!hasReplayFrames) {
    try {
      const ovRaw = await fs.promises.readFile(primaryPath, 'utf8');
      const ovJson = JSON.parse(ovRaw);
      const posCov = ovJson?.coverage?.player_positions;
      if (posCov && Number(posCov.record_count) > 0 && (posCov.status === 'available' || posCov.status === 'partial')) {
        hasReplayFrames = true;
        replayFrameCount = Math.round(Number(posCov.record_count));
      }
    } catch {}
  }

  return {
    ok: true,
    jobId: job.id,
    rootFolderId: targetFolder.rootFolderId,
    folderId: targetFolder.folderId,
    folderName: targetFolder.folderName,
    overviewFileId: uploadedPrimary.id || '',
    overviewFileName: uploadedPrimary.name || primaryFileName,
    deepFileId: uploadedSecondary.id || '',
    deepFileName: uploadedSecondary.name || secondaryFileName,
    reportFileId: uploadedReport.id || '',
    contractFormat: primaryFileName.endsWith('.overview.json') ? 'cs2-ai-v1' : 'legacy-dossier',
    hasReplayFrames,
    replayFrameCount,
    deepBytes,
    totalBytes: stPrimary.size + stSecondary.size + stReport.size,
    externalMatchKey: job.externalMatchKey || '',
    sourceSha256: job.sourceSha256 || '',
    syncSource: job.syncSource || '',
    quota: finalQuota,
  };
}
