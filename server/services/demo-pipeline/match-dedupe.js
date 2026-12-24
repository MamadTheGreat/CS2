/* Demo Pipeline — Anonymous Match Hash Deduplication Cache (24h TTL, Zero User PII)
 * Prevents redundant parsing when multiple players from the same 10-player match
 * upload or sync an identical CS2 demo within the TTL window, while isolating every
 * user's job directory, preview, ownership, quota, and Drive state cleanly.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  DEDUPE_CACHE_ROOT,
  DEDUPE_CACHE_TTL_SEC,
  DEDUPE_CACHE_TTL_MS,
  DEDUPE_CACHE_MAX_ENTRIES,
  DEDUPE_CACHE_MAX_BYTES,
} from '../../config/env.js';
import { isPathInsideDir } from '../demo-security.js';

export const DEFAULT_DEDUPE_TTL_SEC = DEDUPE_CACHE_TTL_SEC || 86400;
export const DEFAULT_DEDUPE_TTL_MS = 24 * 60 * 60 * 1000;
export const MATCH_HASH_RE = /^[0-9a-f]{64}$/;
export const MAX_DEDUPE_REPLAY_BYTES = 24 * 1024 * 1024;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;

const FORBIDDEN_PII_KEYS = new Set([
  'uid',
  'ownerkey',
  'owneruid',
  'email',
  'useremail',
  'displayname',
  'playertoken',
  'drivetoken',
  'personaldrivetoken',
  'accesstoken',
  'refreshtoken',
  'byok',
  'apikey',
  'geminikey',
  'steamauthcode',
  'quotameta',
  'pin',
  'adminpin',
  'sourcefilename',
  'ip',
  'session',
  'sessionid',
]);

const dedupeStatsState = {
  hits: 0,
  misses: 0,
  stored: 0,
  evicted: 0,
};

function resolveEffectiveTtlMs(ttlMs) {
  if (ttlMs === undefined || ttlMs === null) return DEDUPE_CACHE_TTL_MS;
  const n = Number(ttlMs);
  if (!Number.isFinite(n)) return DEDUPE_CACHE_TTL_MS;
  return Math.max(0, Math.floor(n));
}

function resolveCacheRoot(cacheRoot) {
  return path.resolve(String(cacheRoot || DEDUPE_CACHE_ROOT || '/tmp/cs2-match-dedupe'));
}

function safeCleanStr(val, maxLen = 80) {
  return String(val ?? '')
    .replace(/[\r\n\t\0]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Computes an anonymous SHA-256 `match_hash` solely from match/demo binary
 * or public match signature inputs. User PII (`uid`, `ownerKey`, `email`,
 * tokens, filenames, etc.) is explicitly ignored and never enters the hash.
 */
export function computeAnonymousMatchHash(input = {}) {
  if (typeof input === 'string') {
    const cleanHex = input.trim().toLowerCase();
    if (SHA256_HEX_RE.test(cleanHex)) {
      return crypto
        .createHash('sha256')
        .update(`matchmind:anon-match-dedupe:v1:dem_sha256:${cleanHex}`)
        .digest('hex');
    }
    const cleanSig = safeCleanStr(input, 200);
    if (!cleanSig) return '';
    return crypto
      .createHash('sha256')
      .update(`matchmind:anon-match-dedupe:v1:sig:${cleanSig}`)
      .digest('hex');
  }

  if (!input || typeof input !== 'object') return '';

  const demSha256 = String(input.demSha256 || '').trim().toLowerCase();
  if (SHA256_HEX_RE.test(demSha256)) {
    return crypto
      .createHash('sha256')
      .update(`matchmind:anon-match-dedupe:v1:dem_sha256:${demSha256}`)
      .digest('hex');
  }

  const sourceSha256 = String(input.sourceSha256 || '').trim().toLowerCase();
  if (SHA256_HEX_RE.test(sourceSha256)) {
    return crypto
      .createHash('sha256')
      .update(`matchmind:anon-match-dedupe:v1:source_sha256:${sourceSha256}`)
      .digest('hex');
  }

  const headerSha256 = String(input.headerSha256 || '').trim().toLowerCase();
  const headerSig = safeCleanStr(input.headerSignature || '', 240);
  if (SHA256_HEX_RE.test(headerSha256) || headerSig) {
    const sigPart = SHA256_HEX_RE.test(headerSha256) ? headerSha256 : headerSig;
    return crypto
      .createHash('sha256')
      .update(`matchmind:anon-match-dedupe:v1:header_sig:${sigPart}`)
      .digest('hex');
  }

  const extKey = safeCleanStr(input.externalMatchKey || '', 120).toLowerCase();
  if (extKey && /^(faceit|steam|esea|valve):[a-z0-9_.:-]{4,100}$/i.test(extKey)) {
    return crypto
      .createHash('sha256')
      .update(`matchmind:anon-match-dedupe:v1:ext_match:${extKey}`)
      .digest('hex');
  }

  return '';
}

export function computeAnonymousMatchHashCandidates({
  sourceSha256 = '',
  demSha256 = '',
  mode = 'none',
  headerSignature = '',
  headerSha256 = '',
  externalMatchKey = '',
} = {}) {
  const out = [];
  const pushUnique = (h) => {
    if (MATCH_HASH_RE.test(h) && !out.includes(h)) out.push(h);
  };

  if (demSha256) {
    pushUnique(computeAnonymousMatchHash({ demSha256 }));
  }
  if (sourceSha256) {
    // Uncompressed `.dem` uploads share identity directly with decompressed `.dem` sha256.
    if (mode === 'none') {
      pushUnique(computeAnonymousMatchHash({ demSha256: sourceSha256 }));
    } else {
      pushUnique(computeAnonymousMatchHash({ sourceSha256 }));
    }
  }
  if (headerSha256 || headerSignature) {
    pushUnique(computeAnonymousMatchHash({ headerSha256, headerSignature }));
  }
  if (externalMatchKey) {
    pushUnique(computeAnonymousMatchHash({ externalMatchKey }));
  }
  return out;
}

export function sanitizeDedupeMeta(rawMeta = {}, fallbackHash = '') {
  const cleanHash = String(rawMeta?.matchHash || fallbackHash || '').trim().toLowerCase();
  if (!MATCH_HASH_RE.test(cleanHash)) return null;

  const createdAt = Math.max(0, Math.floor(Number(rawMeta?.createdAt) || Date.now()));
  const ttlMs = Math.max(0, Math.floor(Number(rawMeta?.ttlMs) || DEFAULT_DEDUPE_TTL_MS));
  const expiresAt = Math.max(createdAt, Math.floor(Number(rawMeta?.expiresAt) || (createdAt + ttlMs)));

  const sanitized = {
    version: 1,
    matchHash: cleanHash,
    mapName: safeCleanStr(rawMeta?.mapName, 40),
    matchDate: safeCleanStr(rawMeta?.matchDate, 40),
    totalRounds: Math.max(0, Math.min(200, Math.floor(Number(rawMeta?.totalRounds) || 0))),
    contractFormat: rawMeta?.contractFormat === 'legacy-dossier' ? 'legacy-dossier' : 'cs2-ai-v1',
    hasReplayAsset: Boolean(rawMeta?.hasReplayAsset),
    totalBytes: Math.max(0, Math.floor(Number(rawMeta?.totalBytes) || 0)),
    createdAt,
    expiresAt,
    ttlMs,
  };

  for (const k of Object.keys(sanitized)) {
    if (FORBIDDEN_PII_KEYS.has(k.toLowerCase())) {
      delete sanitized[k];
    }
  }
  return sanitized;
}

function getSafeEntryDir(cacheRoot, matchHash) {
  const hash = String(matchHash || '').trim().toLowerCase();
  if (!MATCH_HASH_RE.test(hash)) return '';
  const root = resolveCacheRoot(cacheRoot);
  const entryDir = path.join(root, hash);
  if (!isPathInsideDir(entryDir, root)) return '';
  return entryDir;
}

async function getEntryDirSizeBytes(dirPath) {
  let total = 0;
  const items = await fs.promises.readdir(dirPath, { withFileTypes: true }).catch(() => []);
  for (const item of items) {
    if (!item.isFile()) continue;
    const st = await fs.promises.stat(path.join(dirPath, item.name)).catch(() => null);
    if (st) total += st.size;
  }
  return total;
}

export async function lookupMatchDedupeEntry(matchHashOrList, opts = {}) {
  const {
    cacheRoot = DEDUPE_CACHE_ROOT,
    ttlMs,
    nowMs = Date.now(),
    recordStats = true,
  } = opts || {};

  const effectiveTtlMs = resolveEffectiveTtlMs(ttlMs);
  if (effectiveTtlMs <= 0) {
    if (recordStats) dedupeStatsState.misses += 1;
    return null;
  }

  const candidates = Array.isArray(matchHashOrList) ? matchHashOrList : [matchHashOrList];
  const root = resolveCacheRoot(cacheRoot);
  if (!fs.existsSync(root)) {
    if (recordStats) dedupeStatsState.misses += 1;
    return null;
  }

  for (const rawHash of candidates) {
    const hash = String(rawHash || '').trim().toLowerCase();
    const entryDir = getSafeEntryDir(root, hash);
    if (!entryDir || !fs.existsSync(entryDir)) continue;

    const metaPath = path.join(entryDir, 'meta.json');
    if (!isPathInsideDir(metaPath, entryDir) || !fs.existsSync(metaPath)) {
      await fs.promises.rm(entryDir, { recursive: true, force: true }).catch(() => {});
      continue;
    }

    try {
      const rawMeta = JSON.parse(await fs.promises.readFile(metaPath, 'utf8'));
      const meta = sanitizeDedupeMeta(rawMeta, hash);
      if (!meta || meta.matchHash !== hash) {
        await fs.promises.rm(entryDir, { recursive: true, force: true }).catch(() => {});
        continue;
      }

      const ageMs = nowMs - meta.createdAt;
      if (ageMs < -60_000 || ageMs > effectiveTtlMs || nowMs > meta.expiresAt) {
        await fs.promises.rm(entryDir, { recursive: true, force: true }).catch(() => {});
        if (recordStats) dedupeStatsState.evicted += 1;
        continue;
      }

      const overviewPath = path.join(entryDir, 'overview.json');
      const deepPath = path.join(entryDir, 'deep.json');
      const reportPath = path.join(entryDir, 'extraction-report.json');
      const replayCandidate = path.join(entryDir, 'replay.bin.gz');

      const [stOv, stDp, stRp, stReplay] = await Promise.all([
        fs.promises.stat(overviewPath).catch(() => null),
        fs.promises.stat(deepPath).catch(() => null),
        fs.promises.stat(reportPath).catch(() => null),
        meta.hasReplayAsset ? fs.promises.stat(replayCandidate).catch(() => null) : Promise.resolve(null),
      ]);

      if (!stOv?.isFile() || !stDp?.isFile() || !stRp?.isFile()) {
        await fs.promises.rm(entryDir, { recursive: true, force: true }).catch(() => {});
        continue;
      }

      const replayPath = (
        meta.hasReplayAsset &&
        stReplay?.isFile() &&
        stReplay.size > 0 &&
        stReplay.size <= MAX_DEDUPE_REPLAY_BYTES
      )
        ? replayCandidate
        : '';

      if (recordStats) dedupeStatsState.hits += 1;
      return {
        matchHash: hash,
        entryDir,
        meta,
        overviewPath,
        deepPath,
        reportPath,
        replayPath,
      };
    } catch {
      await fs.promises.rm(entryDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  if (recordStats) dedupeStatsState.misses += 1;
  return null;
}

export async function cleanupExpiredMatchDedupeEntries(opts = {}) {
  const {
    cacheRoot = DEDUPE_CACHE_ROOT,
    ttlMs,
    maxEntries = DEDUPE_CACHE_MAX_ENTRIES,
    maxBytes = DEDUPE_CACHE_MAX_BYTES,
    nowMs = Date.now(),
  } = opts || {};

  const root = resolveCacheRoot(cacheRoot);
  if (!fs.existsSync(root)) return { entries: 0, totalBytes: 0, removed: 0 };

  const effectiveTtlMs = resolveEffectiveTtlMs(ttlMs);
  const dirents = await fs.promises.readdir(root, { withFileTypes: true }).catch(() => []);
  const live = [];
  let removed = 0;

  for (const d of dirents) {
    if (!d.isDirectory()) continue;
    const entryDir = path.join(root, d.name);
    if (!isPathInsideDir(entryDir, root)) continue;

    // Clean orphaned staging directories older than 5 minutes
    if (d.name.includes('.tmp-')) {
      const stTmp = await fs.promises.stat(entryDir).catch(() => null);
      if (!stTmp || (nowMs - stTmp.mtimeMs > 5 * 60_000)) {
        await fs.promises.rm(entryDir, { recursive: true, force: true }).catch(() => {});
        removed += 1;
      }
      continue;
    }

    if (!MATCH_HASH_RE.test(d.name) || effectiveTtlMs <= 0) {
      await fs.promises.rm(entryDir, { recursive: true, force: true }).catch(() => {});
      removed += 1;
      continue;
    }

    const metaPath = path.join(entryDir, 'meta.json');
    let meta = null;
    try {
      meta = sanitizeDedupeMeta(JSON.parse(await fs.promises.readFile(metaPath, 'utf8')), d.name);
    } catch {}

    if (!meta || (nowMs - meta.createdAt > effectiveTtlMs) || nowMs > meta.expiresAt) {
      await fs.promises.rm(entryDir, { recursive: true, force: true }).catch(() => {});
      removed += 1;
      continue;
    }

    const size = await getEntryDirSizeBytes(entryDir);
    live.push({ hash: d.name, dir: entryDir, createdAt: meta.createdAt, size });
  }

  live.sort((a, b) => b.createdAt - a.createdAt);
  let cumulativeBytes = 0;
  let keptEntries = 0;
  const safeMaxEntries = Math.max(1, Math.floor(Number(maxEntries) || DEDUPE_CACHE_MAX_ENTRIES));
  const safeMaxBytes = Math.max(1024, Math.floor(Number(maxBytes) || DEDUPE_CACHE_MAX_BYTES));

  for (let i = 0; i < live.length; i++) {
    const item = live[i];
    if (i >= safeMaxEntries || cumulativeBytes + item.size > safeMaxBytes) {
      await fs.promises.rm(item.dir, { recursive: true, force: true }).catch(() => {});
      removed += 1;
      dedupeStatsState.evicted += 1;
    } else {
      cumulativeBytes += item.size;
      keptEntries += 1;
    }
  }

  return { entries: keptEntries, totalBytes: cumulativeBytes, removed };
}

async function copyVerifiedFile(srcPath, destPath, maxBytes = 0) {
  const resolvedSrc = path.resolve(String(srcPath || ''));
  const st = await fs.promises.stat(resolvedSrc).catch(() => null);
  if (!st || !st.isFile() || st.size <= 0) return 0;
  if (maxBytes > 0 && st.size > maxBytes) return 0;
  await fs.promises.copyFile(resolvedSrc, destPath);
  return st.size;
}

export async function storeMatchDedupeEntry(payload = {}, opts = {}) {
  const {
    matchHash = '',
    matchHashes = [],
    overviewPath = '',
    deepPath = '',
    reportPath = '',
    replayPath = '',
    mapName = '',
    matchDate = '',
    totalRounds = 0,
    contractFormat = 'cs2-ai-v1',
  } = payload || {};

  const {
    cacheRoot = DEDUPE_CACHE_ROOT,
    ttlMs,
    maxEntries = DEDUPE_CACHE_MAX_ENTRIES,
    maxBytes = DEDUPE_CACHE_MAX_BYTES,
    nowMs = Date.now(),
  } = opts || {};

  const effectiveTtlMs = resolveEffectiveTtlMs(ttlMs);
  if (effectiveTtlMs <= 0) return [];

  const allHashes = Array.from(
    new Set(
      [matchHash, ...(Array.isArray(matchHashes) ? matchHashes : [])]
        .map((h) => String(h || '').trim().toLowerCase())
        .filter((h) => MATCH_HASH_RE.test(h))
    )
  );
  if (!allHashes.length || !overviewPath || !deepPath || !reportPath) return [];

  const root = resolveCacheRoot(cacheRoot);
  await fs.promises.mkdir(root, { recursive: true });

  const storedHashes = [];
  for (const hash of allHashes) {
    const entryDir = getSafeEntryDir(root, hash);
    if (!entryDir) continue;
    const stageDir = path.join(root, `${hash}.tmp-${crypto.randomBytes(6).toString('hex')}`);
    try {
      await fs.promises.mkdir(stageDir, { recursive: true });
      const ovBytes = await copyVerifiedFile(overviewPath, path.join(stageDir, 'overview.json'));
      const dpBytes = await copyVerifiedFile(deepPath, path.join(stageDir, 'deep.json'));
      const rpBytes = await copyVerifiedFile(reportPath, path.join(stageDir, 'extraction-report.json'));
      if (!ovBytes || !dpBytes || !rpBytes) {
        await fs.promises.rm(stageDir, { recursive: true, force: true }).catch(() => {});
        continue;
      }

      let gzBytes = 0;
      if (replayPath) {
        gzBytes = await copyVerifiedFile(replayPath, path.join(stageDir, 'replay.bin.gz'), MAX_DEDUPE_REPLAY_BYTES);
        if (!gzBytes) {
          await fs.promises.rm(path.join(stageDir, 'replay.bin.gz'), { force: true }).catch(() => {});
        }
      }

      const totalEntryBytes = ovBytes + dpBytes + rpBytes + gzBytes;
      const meta = sanitizeDedupeMeta({
        version: 1,
        matchHash: hash,
        mapName,
        matchDate,
        totalRounds,
        contractFormat,
        hasReplayAsset: gzBytes > 0,
        totalBytes: totalEntryBytes,
        createdAt: nowMs,
        ttlMs: effectiveTtlMs,
        expiresAt: nowMs + effectiveTtlMs,
      });

      await fs.promises.writeFile(path.join(stageDir, 'meta.json'), JSON.stringify(meta), 'utf8');
      await fs.promises.rm(entryDir, { recursive: true, force: true }).catch(() => {});
      await fs.promises.rename(stageDir, entryDir);
      storedHashes.push(hash);
      dedupeStatsState.stored += 1;
    } catch {
      await fs.promises.rm(stageDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  if (storedHashes.length) {
    await cleanupExpiredMatchDedupeEntries({ cacheRoot: root, ttlMs: effectiveTtlMs, maxEntries, maxBytes, nowMs }).catch(() => {});
  }
  return storedHashes;
}

export async function materializeMatchDedupeToOutDir(entry, destOutDir, { filePrefix = 'match' } = {}) {
  if (!entry || !destOutDir) {
    throw new Error('Invalid dedupe entry or destination directory.');
  }
  const resolvedOut = path.resolve(String(destOutDir));
  await fs.promises.mkdir(resolvedOut, { recursive: true });

  const safePrefix = safeCleanStr(filePrefix, 48).replace(/[^a-z0-9._-]+/gi, '_') || 'match';
  const isLegacy = entry?.meta?.contractFormat === 'legacy-dossier';
  const ovName = `${safePrefix}.${isLegacy ? 'match.json' : 'overview.json'}`;
  const dpName = `${safePrefix}.${isLegacy ? 'raw.json' : 'deep.json'}`;
  const rpName = 'extraction-report.json';
  const gzName = `${safePrefix}.replay.bin.gz`;

  const ovDest = path.join(resolvedOut, ovName);
  const dpDest = path.join(resolvedOut, dpName);
  const rpDest = path.join(resolvedOut, rpName);
  const gzDest = path.join(resolvedOut, gzName);

  if (
    !isPathInsideDir(ovDest, resolvedOut) ||
    !isPathInsideDir(dpDest, resolvedOut) ||
    !isPathInsideDir(rpDest, resolvedOut) ||
    !isPathInsideDir(gzDest, resolvedOut)
  ) {
    throw new Error('Invalid destination path outside job output directory.');
  }

  await fs.promises.copyFile(entry.overviewPath, ovDest);
  await fs.promises.copyFile(entry.deepPath, dpDest);
  await fs.promises.copyFile(entry.reportPath, rpDest);

  let hasReplay = false;
  if (entry.replayPath && fs.existsSync(entry.replayPath)) {
    await fs.promises.copyFile(entry.replayPath, gzDest);
    hasReplay = true;
  }

  return {
    matchHash: entry.matchHash,
    overviewPath: ovDest,
    deepPath: dpDest,
    reportPath: rpDest,
    replayPath: hasReplay ? gzDest : '',
  };
}

export async function getMatchDedupeStats(opts = {}) {
  const { cacheRoot = DEDUPE_CACHE_ROOT, ttlMs, nowMs = Date.now() } = opts || {};
  const effectiveTtlMs = resolveEffectiveTtlMs(ttlMs);
  const root = resolveCacheRoot(cacheRoot);

  let entries = 0;
  let totalBytes = 0;

  if (effectiveTtlMs > 0 && fs.existsSync(root)) {
    const dirents = await fs.promises.readdir(root, { withFileTypes: true }).catch(() => []);
    for (const d of dirents) {
      if (!d.isDirectory() || !MATCH_HASH_RE.test(d.name)) continue;
      const entryDir = path.join(root, d.name);
      if (!isPathInsideDir(entryDir, root)) continue;
      try {
        const meta = sanitizeDedupeMeta(
          JSON.parse(await fs.promises.readFile(path.join(entryDir, 'meta.json'), 'utf8')),
          d.name
        );
        if (!meta || (nowMs - meta.createdAt > effectiveTtlMs) || nowMs > meta.expiresAt) {
          continue;
        }
        entries += 1;
        totalBytes += await getEntryDirSizeBytes(entryDir);
      } catch {}
    }
  }

  return {
    enabled: effectiveTtlMs > 0,
    ttlSec: Math.round(effectiveTtlMs / 1000),
    entries,
    totalBytes,
    hits: dedupeStatsState.hits,
    misses: dedupeStatsState.misses,
    stored: dedupeStatsState.stored,
    evicted: dedupeStatsState.evicted,
  };
}

export function resetMatchDedupeStats() {
  dedupeStatsState.hits = 0;
  dedupeStatsState.misses = 0;
  dedupeStatsState.stored = 0;
  dedupeStatsState.evicted = 0;
}
