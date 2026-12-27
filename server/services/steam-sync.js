/* CS2 Coach Steam Match Sharing Code Decoder & SSRF-Safe Sync Client (/server/services/steam-sync.js)
 * Decodes Valve CS:GO/CS2 Base57 Match Sharing Codes (CSGO-xxxxx-xxxxx-xxxxx-xxxxx-xxxxx)
 * into { matchId, outcomeId, tokenId } and traverses newer matches via
 * https://api.steampowered.com/ICSGOPlayers_730/GetNextMatchSharingCode/v1
 * with strict HTTPS host pinning, redirect: 'error', <= 10 matches per run,
 * and full redaction of STEAM_WEB_API_KEY and per-user steamAuthCode.
 */
import { isAllowedSteamHostname } from './steam.js';
import {
  DEMO_URL_MAX_REDIRECTS,
  inspectDemoMagicHeader,
  validateDemoDownloadUrl,
} from './demo-security.js';
import {
  redactSyncSecrets,
  validateMatchShareCode,
  validateSteamAuthCode,
  validateSyncSteamId64,
} from './sync-vault.js';
import { getSteamWebApiKey, STEAM_SYNC_MAX_MATCHES_PER_RUN } from '../config/env.js';
import { normalizeServerLocale } from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';

// Official Valve Share Code Base57 dictionary (57 chars; excludes 0, 1, I, l, g)
export const STEAM_SHARECODE_ALPHABET =
  'ABCDEFGHJKLMNOPQRSTUVWXYZabcdefhijkmnopqrstuvwxyz23456789';
export const STEAM_ALLOWED_SYNC_HOST = 'api.steampowered.com';
export const STEAM_NEXT_SHARE_CODE_PATH =
  '/ICSGOPlayers_730/GetNextMatchSharingCode/v1';
export const STEAM_SHARE_CODE_RE =
  /^CSGO(?:-[ABCDEFGHJKLMNOPQRSTUVWXYZabcdefhijkmnopqrstuvwxyz23456789]{5}){5}$/;

const ALPHABET_INDEX = (() => {
  const map = new Map();
  for (let i = 0; i < STEAM_SHARECODE_ALPHABET.length; i += 1) {
    map.set(STEAM_SHARECODE_ALPHABET[i], BigInt(i));
  }
  return map;
})();

const MAX_UINT144_EXCLUSIVE = 1n << 144n;
const MAX_UINT64_INCLUSIVE = (1n << 64n) - 1n;
const MAX_UINT16_INCLUSIVE = 0xffff;
const DEFAULT_STEAM_SYNC_TIMEOUT_MS = 6500;
const MAX_UPSTREAM_RESPONSE_BYTES = 16 * 1024;

export function isValidMatchShareCode(rawCode) {
  return STEAM_SHARE_CODE_RE.test(String(rawCode || '').trim());
}

/**
 * Decodes CSGO-xxxxx-xxxxx-xxxxx-xxxxx-xxxxx into { shareCode, matchId, outcomeId, tokenId, externalMatchKey }.
 * Reverses the 25 Base57 characters, parses big-endian uint144 into 18 bytes,
 * and extracts uint64 matchId (bytes 0..7 LE), uint64 outcomeId (bytes 8..15 LE), uint16 tokenId (bytes 16..17 LE).
 */
export function decodeMatchShareCode(rawCode, { locale = 'fa' } = {}) {
  const isEn = normalizeServerLocale(locale) === 'en';
  const shareCode = validateMatchShareCode(rawCode, locale);
  if (!STEAM_SHARE_CODE_RE.test(shareCode)) {
    throw createError(
      isEn
        ? 'Share Code contains invalid Base57 characters (0, 1, I, l, and g are never used in CS2 Share Codes).'
        : 'کد اشتراک‌گذاری مچ شامل نویسه‌های نامعتبر است (کاراکترهای 0، 1، I، l و g در Share Codeهای CS2 وجود ندارند).',
      400
    );
  }

  const compact = shareCode.slice(5).replace(/-/g, '');
  let value = 0n;
  for (let i = compact.length - 1; i >= 0; i -= 1) {
    const ch = compact[i];
    const digit = ALPHABET_INDEX.get(ch);
    if (digit === undefined) {
      throw createError(
        isEn ? 'Invalid character in CS2 Match Sharing Code.' : 'کاراکتر نامعتبر در کد اشتراک‌گذاری مچ CS2.',
        400
      );
    }
    value = value * 57n + digit;
  }

  if (value >= MAX_UINT144_EXCLUSIVE) {
    throw createError(
      isEn ? 'Match Sharing Code value exceeds 18-byte bounds.' : 'مقدار کد اشتراک‌گذاری مچ خارج از محدودهٔ ۱۸بایتی استاندارد است.',
      400
    );
  }

  const bytes = new Uint8Array(18);
  let remaining = value;
  for (let i = 17; i >= 0; i -= 1) {
    bytes[i] = Number(remaining & 0xffn);
    remaining >>= 8n;
  }

  const view = new DataView(bytes.buffer);
  const matchId = view.getBigUint64(0, true).toString();
  const outcomeId = view.getBigUint64(8, true).toString();
  const tokenId = view.getUint16(16, true);

  return {
    shareCode,
    matchId,
    outcomeId,
    tokenId,
    externalMatchKey: `steam_share:${matchId}`,
  };
}

/**
 * Encodes { matchId, outcomeId, tokenId } back into canonical CSGO-xxxxx-xxxxx-xxxxx-xxxxx-xxxxx format.
 */
export function encodeMatchShareCode({ matchId, outcomeId, tokenId }) {
  const m = BigInt(String(matchId));
  const o = BigInt(String(outcomeId));
  const t = Number(tokenId);
  if (m < 0n || m > MAX_UINT64_INCLUSIVE) {
    throw new Error('matchId must be an unsigned 64-bit integer');
  }
  if (o < 0n || o > MAX_UINT64_INCLUSIVE) {
    throw new Error('outcomeId must be an unsigned 64-bit integer');
  }
  if (!Number.isInteger(t) || t < 0 || t > MAX_UINT16_INCLUSIVE) {
    throw new Error('tokenId must be an unsigned 16-bit integer');
  }

  const bytes = new Uint8Array(18);
  const view = new DataView(bytes.buffer);
  view.setBigUint64(0, m, true);
  view.setBigUint64(8, o, true);
  view.setUint16(16, t, true);

  let big = 0n;
  for (let i = 0; i < 18; i += 1) {
    big = (big << 8n) | BigInt(bytes[i]);
  }

  const chars = [];
  for (let i = 0; i < 25; i += 1) {
    const rem = Number(big % 57n);
    chars.push(STEAM_SHARECODE_ALPHABET[rem]);
    big /= 57n;
  }

  const raw25 = chars.join('');
  return `CSGO-${raw25.slice(0, 5)}-${raw25.slice(5, 10)}-${raw25.slice(10, 15)}-${raw25.slice(15, 20)}-${raw25.slice(20, 25)}`;
}

/**
 * SSRF guard for Steam Web API calls carrying STEAM_WEB_API_KEY and per-user steamAuthCode.
 */
export function assertSafeSteamSyncUrl(rawUrl, locale = 'fa') {
  const isEn = normalizeServerLocale(locale) === 'en';
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw createError(
      isEn ? 'Invalid Steam Web API URL.' : 'نشانی سرویس وب استیم نامعتبر است.',
      400
    );
  }
  const host = String(parsed.hostname || '').trim().toLowerCase();
  if (
    parsed.protocol !== 'https:' ||
    parsed.username ||
    parsed.password ||
    (parsed.port && parsed.port !== '443') ||
    host !== STEAM_ALLOWED_SYNC_HOST ||
    !isAllowedSteamHostname(host) ||
    !parsed.pathname.startsWith('/ICSGOPlayers_730/')
  ) {
    throw createError(
      isEn
        ? 'Blocked Steam API request: disallowed hostname or insecure protocol.'
        : 'درخواست به میزبان غیرمجاز یا پروتکل ناامن مسدود شد.',
      403
    );
  }
  return parsed;
}

export function buildNextMatchSharingCodeUrl({
  apiKey,
  steamId64,
  steamAuthCode,
  knownCode,
  locale = 'fa',
}) {
  const url = new URL(`https://${STEAM_ALLOWED_SYNC_HOST}${STEAM_NEXT_SHARE_CODE_PATH}`);
  url.searchParams.set('key', String(apiKey || '').trim());
  url.searchParams.set('steamid', String(steamId64 || '').trim());
  url.searchParams.set('steamidkey', String(steamAuthCode || '').trim());
  url.searchParams.set('knowncode', String(knownCode || '').trim());
  return assertSafeSteamSyncUrl(url.toString(), locale).toString();
}

function scrubSteamSyncErrorMessage(rawMessage, secrets = []) {
  let msg = String(rawMessage || '');
  for (const s of secrets) {
    const cleanSec = String(s || '').trim();
    if (cleanSec && cleanSec.length >= 6) {
      msg = msg.split(cleanSec).join('[REDACTED]');
    }
  }
  return redactSyncSecrets(msg);
}

async function readBoundedJsonSafe(res, maxBytes = MAX_UPSTREAM_RESPONSE_BYTES) {
  if (!res) return null;
  if (typeof res.json === 'function' && !res.body?.getReader) {
    return res.json().catch(() => null);
  }
  const reader = res.body?.getReader?.();
  if (!reader) {
    if (typeof res.text === 'function') {
      const txt = await res.text().catch(() => '');
      try {
        return JSON.parse(String(txt || '').slice(0, maxBytes));
      } catch {
        return null;
      }
    }
    return null;
  }
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value?.byteLength || 0;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(Buffer.from(value));
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  }
}

export async function fetchNextMatchSharingCodeStep({
  steamId64,
  steamAuthCode,
  knownCode,
  apiKey = getSteamWebApiKey(),
  locale = 'fa',
  fetchFn = globalThis.fetch,
  timeoutMs = DEFAULT_STEAM_SYNC_TIMEOUT_MS,
} = {}) {
  const isEn = normalizeServerLocale(locale) === 'en';
  const safeApiKey = String(apiKey || '').trim();
  if (!safeApiKey) {
    throw createError(
      isEn
        ? 'Steam Web API key (STEAM_WEB_API_KEY) is not configured on the server.'
        : 'کلید وب استیم (STEAM_WEB_API_KEY) روی سرور پیکربندی نشده است.',
      503
    );
  }

  const validSteamId = validateSyncSteamId64(steamId64, locale);
  if (!validSteamId) {
    throw createError(
      isEn
        ? 'Please link your 17-digit SteamID64 before syncing Steam matches.'
        : 'لطفاً پیش از همگام‌سازی استیم، شناسهٔ ۱۷رقمی SteamID64 خود را ثبت کنید.',
      400
    );
  }
  const validAuthCode = validateSteamAuthCode(steamAuthCode, locale);
  const decodedKnown = decodeMatchShareCode(knownCode, { locale });

  const requestUrl = buildNextMatchSharingCodeUrl({
    apiKey: safeApiKey,
    steamId64: validSteamId,
    steamAuthCode: validAuthCode,
    knownCode: decodedKnown.shareCode,
    locale,
  });

  if (typeof fetchFn !== 'function') {
    throw createError(
      isEn ? 'HTTP client unavailable for Steam sync.' : 'سرویس ارسال درخواست استیم در دسترس نیست.',
      503
    );
  }

  let upstream;
  try {
    upstream = await fetchFn(requestUrl, {
      method: 'GET',
      redirect: 'error',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'MatchMindCS2-AutoSync/4.0',
      },
      signal: AbortSignal.timeout(Math.max(1000, Math.min(15000, Number(timeoutMs) || DEFAULT_STEAM_SYNC_TIMEOUT_MS))),
    });
  } catch (err) {
    const isTimeout = isTimeoutAbortError(err);
    const safeErrMsg = isTimeout
      ? (isEn
          ? 'Steam Web API timed out while checking match history. Please try again.'
          : 'ارتباط با وب‌سرویس استیم برای بررسی تاریخچهٔ بازی‌ها با تایم‌اوت روبه‌رو شد؛ لطفاً دوباره تلاش کنید.')
      : scrubSteamSyncErrorMessage(err?.message || 'Steam request failed', [safeApiKey, validAuthCode]);
    return {
      ok: false,
      status: 'network_error',
      httpStatus: 0,
      nextCode: '',
      decoded: null,
      error: safeErrMsg,
    };
  }

  const httpStatus = Number(upstream?.status || 0);

  if (httpStatus === 202) {
    return {
      ok: true,
      status: 'up_to_date',
      httpStatus,
      nextCode: '',
      decoded: null,
    };
  }

  if (httpStatus === 401 || httpStatus === 403 || httpStatus === 412) {
    return {
      ok: false,
      status: 'auth_error',
      httpStatus,
      nextCode: '',
      decoded: null,
      error: isEn
        ? 'Steam rejected your Authentication Code, SteamID64, or seed Share Code (verify CS2 game history credentials).'
        : 'استیم کد احراز هویت تاریخچهٔ بازی، SteamID64 یا کد مچ پایه را تأیید نکرد (مقادیر استیم را بررسی کنید).',
    };
  }

  if (httpStatus === 429) {
    return {
      ok: false,
      status: 'rate_limited',
      httpStatus,
      nextCode: '',
      decoded: null,
      error: isEn
        ? 'Steam Web API rate limit reached. Please retry in a few moments.'
        : 'محدودیت نرخ درخواست استیم موقتاً پر شده است. چند لحظه دیگر دوباره تلاش کنید.',
    };
  }

  if (!upstream?.ok) {
    return {
      ok: false,
      status: 'upstream_error',
      httpStatus,
      nextCode: '',
      decoded: null,
      error: isEn
        ? `Steam Web API returned HTTP ${httpStatus || 502}.`
        : `وب‌سرویس استیم پاسخ نامعتبر (${httpStatus || 502}) برگرداند.`,
    };
  }

  const json = await readBoundedJsonSafe(upstream);
  const nextRaw = String(json?.result?.nextcode || '').trim();
  if (!nextRaw || nextRaw.toLowerCase() === 'n/a') {
    return {
      ok: true,
      status: 'up_to_date',
      httpStatus,
      nextCode: '',
      decoded: null,
    };
  }

  if (!isValidMatchShareCode(nextRaw)) {
    return {
      ok: false,
      status: 'invalid_upstream_code',
      httpStatus,
      nextCode: '',
      decoded: null,
      error: isEn
        ? 'Steam returned an unrecognized Share Code payload.'
        : 'استیم مقدار Share Code غیرمنتظره برگرداند.',
    };
  }

  const decoded = decodeMatchShareCode(nextRaw, { locale });
  return {
    ok: true,
    status: 'found',
    httpStatus,
    nextCode: decoded.shareCode,
    decoded,
  };
}

/**
 * Walks newer Steam Match Sharing Codes after knownCode, capped strictly at <= 10 matches per sync run.
 */
export async function fetchRecentSteamShareCodes({
  steamId64,
  steamAuthCode,
  knownCode,
  apiKey = getSteamWebApiKey(),
  maxMatches = STEAM_SYNC_MAX_MATCHES_PER_RUN,
  locale = 'fa',
  fetchFn = globalThis.fetch,
  timeoutMs = DEFAULT_STEAM_SYNC_TIMEOUT_MS,
} = {}) {
  const isEn = normalizeServerLocale(locale) === 'en';
  const safeCap = Math.max(1, Math.min(STEAM_SYNC_MAX_MATCHES_PER_RUN, Math.floor(Number(maxMatches) || STEAM_SYNC_MAX_MATCHES_PER_RUN)));
  const seed = decodeMatchShareCode(knownCode, { locale });

  const discovered = [];
  const seenCodes = new Set([seed.shareCode]);
  let cursorCode = seed.shareCode;
  let checkedSteps = 0;
  let truncatedByCap = false;
  let terminalStatus = 'up_to_date';
  let errorDetail = '';

  for (let i = 0; i < safeCap; i += 1) {
    checkedSteps += 1;
    const step = await fetchNextMatchSharingCodeStep({
      steamId64,
      steamAuthCode,
      knownCode: cursorCode,
      apiKey,
      locale,
      fetchFn,
      timeoutMs,
    });

    if (!step.ok) {
      terminalStatus = step.status === 'auth_error' ? 'auth_error' : 'error';
      errorDetail = step.error || '';
      break;
    }

    if (step.status === 'up_to_date' || !step.decoded) {
      terminalStatus = discovered.length > 0 ? 'synced' : 'up_to_date';
      break;
    }

    if (seenCodes.has(step.decoded.shareCode)) {
      terminalStatus = discovered.length > 0 ? 'synced' : 'up_to_date';
      break;
    }

    seenCodes.add(step.decoded.shareCode);
    discovered.push(step.decoded);
    cursorCode = step.decoded.shareCode;

    if (i === safeCap - 1) {
      truncatedByCap = true;
      terminalStatus = 'synced';
    }
  }

  return {
    ok: terminalStatus === 'synced' || terminalStatus === 'up_to_date',
    status: terminalStatus,
    seedShareCode: seed.shareCode,
    latestShareCode: cursorCode,
    matches: discovered,
    checkedSteps,
    maxMatchesPerRun: STEAM_SYNC_MAX_MATCHES_PER_RUN,
    truncatedByCap,
    ...(errorDetail
      ? { error: errorDetail }
      : discovered.length === 0 && terminalStatus === 'up_to_date'
        ? {
            message: isEn
              ? 'No newer CS2 matches found on Steam since your last share code.'
              : 'مچ جدیدتری روی استیم پس از آخرین Share Code ثبت‌شده یافت نشد.',
          }
        : {}),
  };
}

// ---------- Deduplication Helpers (externalMatchKey + sourceSha256 + shareCode) ----------

const EXTERNAL_MATCH_KEY_RE = /^[a-zA-Z0-9_.:-]{4,96}$/;
const SHA256_HEX_RE = /^[a-f0-9]{64}$/;
const UINT64_DECIMAL_RE = /^[0-9]{1,20}$/;

export function normalizeExternalMatchKey(rawKey) {
  const s = String(rawKey || '').trim();
  if (!s || s.length > 96 || !EXTERNAL_MATCH_KEY_RE.test(s)) return '';
  if (/^steam_share:/i.test(s)) {
    const rest = s.slice('steam_share:'.length);
    return UINT64_DECIMAL_RE.test(rest) ? `steam_share:${rest}` : '';
  }
  if (/^faceit:/i.test(s)) {
    const rest = s.slice('faceit:'.length);
    return rest.length >= 3 ? `faceit:${rest}` : '';
  }
  if (/^sha256:/i.test(s)) {
    const rest = s.slice('sha256:'.length).toLowerCase();
    return SHA256_HEX_RE.test(rest) ? `sha256:${rest}` : '';
  }
  return s;
}

export function normalizeSourceSha256(rawHash) {
  const s = String(rawHash || '').trim().toLowerCase();
  return SHA256_HEX_RE.test(s) ? s : '';
}

function extractCandidateIdentifiers(candidate = {}) {
  if (!candidate || typeof candidate !== 'object') {
    return { id: '', externalMatchKey: '', sourceSha256: '', shareCode: '' };
  }
  const shareCode = isValidMatchShareCode(candidate.shareCode) ? String(candidate.shareCode).trim() : '';
  let externalMatchKey = normalizeExternalMatchKey(
    candidate.externalMatchKey || candidate.external_match_key || ''
  );
  if (!externalMatchKey && candidate.matchId && UINT64_DECIMAL_RE.test(String(candidate.matchId))) {
    externalMatchKey = `steam_share:${String(candidate.matchId)}`;
  }
  if (!externalMatchKey && shareCode) {
    try {
      externalMatchKey = decodeMatchShareCode(shareCode).externalMatchKey;
    } catch {}
  }
  return {
    id: String(candidate.id || '').trim(),
    externalMatchKey,
    sourceSha256: normalizeSourceSha256(candidate.sourceSha256 || candidate.source_sha256 || ''),
    shareCode,
  };
}

export function buildMatchDeduplicationIndex(existingMatches = []) {
  const list = Array.isArray(existingMatches) ? existingMatches : [];
  const byId = new Map();
  const byExternalKey = new Map();
  const bySha256 = new Map();
  const byShareCode = new Map();

  for (const m of list) {
    if (!m || typeof m !== 'object') continue;
    const ids = extractCandidateIdentifiers(m);
    if (ids.id && !byId.has(ids.id)) byId.set(ids.id, m);
    if (ids.externalMatchKey && !byExternalKey.has(ids.externalMatchKey)) {
      byExternalKey.set(ids.externalMatchKey, m);
    }
    if (ids.sourceSha256 && !bySha256.has(ids.sourceSha256)) {
      bySha256.set(ids.sourceSha256, m);
    }
    if (ids.shareCode && !byShareCode.has(ids.shareCode)) {
      byShareCode.set(ids.shareCode, m);
    }
  }

  return { byId, byExternalKey, bySha256, byShareCode };
}

function asDedupIndex(indexOrMatches) {
  if (
    indexOrMatches &&
    typeof indexOrMatches === 'object' &&
    indexOrMatches.byExternalKey instanceof Map &&
    indexOrMatches.bySha256 instanceof Map
  ) {
    return indexOrMatches;
  }
  return buildMatchDeduplicationIndex(indexOrMatches);
}

export function findDuplicateMatchInIndex(candidate, dedupIndexOrMatches = []) {
  const idx = asDedupIndex(dedupIndexOrMatches);
  const ids = typeof candidate === 'string'
    ? extractCandidateIdentifiers({ externalMatchKey: candidate, shareCode: candidate })
    : extractCandidateIdentifiers(candidate);

  if (ids.externalMatchKey && idx.byExternalKey.has(ids.externalMatchKey)) {
    return {
      isDuplicate: true,
      reason: 'externalMatchKey',
      matchedKey: ids.externalMatchKey,
      existingMatch: idx.byExternalKey.get(ids.externalMatchKey),
    };
  }
  if (ids.sourceSha256 && idx.bySha256.has(ids.sourceSha256)) {
    return {
      isDuplicate: true,
      reason: 'sourceSha256',
      matchedKey: ids.sourceSha256,
      existingMatch: idx.bySha256.get(ids.sourceSha256),
    };
  }
  if (ids.shareCode && idx.byShareCode.has(ids.shareCode)) {
    return {
      isDuplicate: true,
      reason: 'shareCode',
      matchedKey: ids.shareCode,
      existingMatch: idx.byShareCode.get(ids.shareCode),
    };
  }
  if (ids.id && idx.byId.has(ids.id)) {
    return {
      isDuplicate: true,
      reason: 'id',
      matchedKey: ids.id,
      existingMatch: idx.byId.get(ids.id),
    };
  }
  return { isDuplicate: false, reason: '', matchedKey: '', existingMatch: null };
}

export function filterUnprocessedMatches(candidates = [], dedupIndexOrMatches = []) {
  const idx = asDedupIndex(dedupIndexOrMatches);
  const fresh = [];
  const skippedDuplicates = [];
  const batchKeys = new Set();

  for (const item of Array.isArray(candidates) ? candidates : []) {
    const ids = extractCandidateIdentifiers(item);
    const dup = findDuplicateMatchInIndex(item, idx);
    if (dup.isDuplicate) {
      skippedDuplicates.push({ item, ...dup });
      continue;
    }
    if (ids.externalMatchKey && batchKeys.has(ids.externalMatchKey)) {
      skippedDuplicates.push({
        item,
        isDuplicate: true,
        reason: 'batchDuplicate',
        matchedKey: ids.externalMatchKey,
        existingMatch: null,
      });
      continue;
    }
    if (ids.externalMatchKey) batchKeys.add(ids.externalMatchKey);
    fresh.push(item);
  }

  return { fresh, skippedDuplicates };
}

// ---------- Valve Replay Cluster URL Resolution & Expired Handling ----------

function normalizeMatchNumericParts({ shareCode, matchId, outcomeId, tokenId, locale = 'fa' } = {}) {
  if (shareCode) {
    return decodeMatchShareCode(shareCode, { locale });
  }
  const isEn = normalizeServerLocale(locale) === 'en';
  const m = String(matchId || '').trim();
  const o = String(outcomeId || '').trim();
  const t = Number(tokenId);
  if (!UINT64_DECIMAL_RE.test(m) || !UINT64_DECIMAL_RE.test(o) || !Number.isInteger(t) || t < 0 || t > MAX_UINT16_INCLUSIVE) {
    throw createError(
      isEn ? 'Invalid matchId, outcomeId, or tokenId for Valve demo resolution.' : 'مقادیر matchId، outcomeId یا tokenId برای بازیابی دمو معتبر نیستند.',
      400
    );
  }
  return {
    shareCode: encodeMatchShareCode({ matchId: m, outcomeId: o, tokenId: t }),
    matchId: m,
    outcomeId: o,
    tokenId: t,
    externalMatchKey: `steam_share:${m}`,
  };
}

export const DEFAULT_VALVE_REPLAY_CLUSTERS = Object.freeze([
  // Fastest confirmed active CS2 clusters (recent modern Valve pools & EU/ME)
  437, 431, 433, 435, 436, 439,
  181, 182, 183, 185, 188,
  152, 154, 153, 155, 156, 151,
  131, 132, 133, 134, 135, 136, 137, 138, 139, 141, 142, 144, 145,
  184, 186, 187, 189, 190, 191, 192, 193, 195, 196,
  251, 231, 232, 233, 234, 236,
  // Asia / India / Oceania (221/222 removed: unconditionally return HTTP 503 even for live demos)
  211, 212, 213, 214, 223, 224,
  241, 242, 171, 172, 261, 271, 272,
  // Americas / South Africa & remaining live clusters
  111, 112, 113, 114, 115, 117, 118,
  121, 122, 123, 124, 125, 126, 127, 128,
  161, 164, 401,
]);

function isTimeoutAbortError(err) {
  const name = String(err?.name || '');
  const msg = String(err?.message || '');
  return (
    name === 'TimeoutError' ||
    name === 'AbortError' ||
    /aborted due to timeout|timed out|operation was aborted/i.test(msg)
  );
}

function formatReplayProbeError(err, isEn) {
  if (isTimeoutAbortError(err)) {
    return isEn
      ? 'Valve replay servers timed out. Please try again in a moment.'
      : 'ارتباط با سرورهای رپلی استیم با تایم‌اوت روبه‌رو شد؛ لطفاً لحظاتی دیگر دوباره تلاش کنید.';
  }
  return scrubSteamSyncErrorMessage(err?.message || 'Valve replay connection failed');
}

const RECENT_WORKING_VALVE_CLUSTERS = [];
const MAX_RECENT_WORKING_CLUSTERS = 8;

function recordWorkingValveCluster(urlStr) {
  try {
    const host = new URL(String(urlStr || '')).hostname.toLowerCase();
    const m = host.match(/^replay(\d{1,3})\.valve\.net$/);
    if (!m?.[1]) return;
    const cluster = Number(m[1]);
    if (!Number.isInteger(cluster) || cluster < 1 || cluster > 999) return;
    const existingIdx = RECENT_WORKING_VALVE_CLUSTERS.indexOf(cluster);
    if (existingIdx >= 0) RECENT_WORKING_VALVE_CLUSTERS.splice(existingIdx, 1);
    RECENT_WORKING_VALVE_CLUSTERS.unshift(cluster);
    if (RECENT_WORKING_VALVE_CLUSTERS.length > MAX_RECENT_WORKING_CLUSTERS) {
      RECENT_WORKING_VALVE_CLUSTERS.length = MAX_RECENT_WORKING_CLUSTERS;
    }
  } catch {}
}

export function resetRecentValveClustersForTest() {
  RECENT_WORKING_VALVE_CLUSTERS.length = 0;
}

function getOrderedAutoReplayClusters() {
  return Array.from(new Set([...RECENT_WORKING_VALVE_CLUSTERS, ...DEFAULT_VALVE_REPLAY_CLUSTERS]));
}

function formatValveOutcomeId(outcomeId) {
  const raw = String(outcomeId || '').trim();
  // CS2 matchmaking replays store a 32-bit outcomeId (<=10 digits) without 21-digit leading zero padding
  // (e.g. 003861501118970331164_1428857353.dem.bz2), while legacy 64-bit outcomeIds (>10 digits) pad to 21 digits.
  if (raw.length <= 10) return raw.padStart(10, '0');
  return raw.padStart(21, '0');
}

function buildClusterReplayCandidateUrls(decoded, clusters = [], { allowInsecureHttpFallback = true } = {}) {
  const paddedMatchId = decoded.matchId.padStart(21, '0');
  const formattedOutcomeId = formatValveOutcomeId(decoded.outcomeId);
  // Valve CS2 replay CDN natively serves HTTP (replayNNN.valve.net TLS certs can mismatch wildcard hostnames)
  const primaryScheme = allowInsecureHttpFallback ? 'http' : 'https';
  const urls = [];
  for (const cluster of clusters) {
    urls.push(`${primaryScheme}://replay${cluster}.valve.net/730/${paddedMatchId}_${formattedOutcomeId}.dem.bz2`);
  }
  return urls;
}

function buildFallbackClusterReplayCandidateUrls(decoded, clusters = [], { allowInsecureHttpFallback = true } = {}) {
  const paddedMatchId = decoded.matchId.padStart(21, '0');
  const formattedOutcomeId = formatValveOutcomeId(decoded.outcomeId);
  const paddedOutcome21 = decoded.outcomeId.padStart(21, '0');
  const needsUnpaddedMatch = paddedMatchId !== decoded.matchId;
  const needsAltOutcome21 = paddedOutcome21 !== formattedOutcomeId;
  const needsUnpaddedOutcome = decoded.outcomeId !== formattedOutcomeId;
  const primaryScheme = allowInsecureHttpFallback ? 'http' : 'https';
  const urls = [];
  for (const cluster of clusters) {
    if (needsUnpaddedOutcome) {
      urls.push(`${primaryScheme}://replay${cluster}.valve.net/730/${paddedMatchId}_${decoded.outcomeId}.dem.bz2`);
    }
    if (needsAltOutcome21) {
      urls.push(`${primaryScheme}://replay${cluster}.valve.net/730/${paddedMatchId}_${paddedOutcome21}.dem.bz2`);
    }
    urls.push(`${primaryScheme}://replay${cluster}.valve.net/730/${decoded.matchId}_${decoded.outcomeId}_${decoded.tokenId}.dem.bz2`);
    if (needsUnpaddedMatch || needsUnpaddedOutcome) {
      urls.push(`${primaryScheme}://replay${cluster}.valve.net/730/${decoded.matchId}_${decoded.outcomeId}.dem.bz2`);
    }
  }
  return urls;
}

export async function buildValveReplayCandidateUrls({
  shareCode,
  matchId,
  outcomeId,
  tokenId,
  clusterHints = [],
  explicitReplayUrl = '',
  allowInsecureHttpFallback = true,
  locale = 'fa',
} = {}) {
  const parts = normalizeMatchNumericParts({ shareCode, matchId, outcomeId, tokenId, locale });
  const rawCandidates = [];

  if (explicitReplayUrl) {
    // Reject non-valve.net / private hosts immediately via demo-security validateDemoDownloadUrl
    const validated = await validateDemoDownloadUrl(explicitReplayUrl, { skipDnsLookup: true });
    rawCandidates.push(validated.url);
  }

  const normalizedClusters = Array.from(
    new Set(
      (Array.isArray(clusterHints) ? clusterHints : [clusterHints])
        .map((c) => Number(c))
        .filter((c) => Number.isInteger(c) && c >= 1 && c <= 999)
    )
  ).slice(0, 6);

  const paddedMatchId = parts.matchId.padStart(21, '0');
  const formattedOutcomeId = formatValveOutcomeId(parts.outcomeId);
  const paddedOutcome21 = parts.outcomeId.padStart(21, '0');

  const needsUnpadded = paddedMatchId !== parts.matchId || formattedOutcomeId !== parts.outcomeId;
  for (const cluster of normalizedClusters) {
    const schemes = allowInsecureHttpFallback ? ['https', 'http'] : ['https'];
    for (const scheme of schemes) {
      rawCandidates.push(
        `${scheme}://replay${cluster}.valve.net/730/${paddedMatchId}_${formattedOutcomeId}.dem.bz2`,
        `${scheme}://replay${cluster}.valve.net/730/${parts.matchId}_${parts.outcomeId}_${parts.tokenId}.dem.bz2`
      );
      if (paddedOutcome21 !== formattedOutcomeId) {
        rawCandidates.push(
          `${scheme}://replay${cluster}.valve.net/730/${paddedMatchId}_${paddedOutcome21}.dem.bz2`
        );
      }
      if (needsUnpadded) {
        rawCandidates.push(
          `${scheme}://replay${cluster}.valve.net/730/${parts.matchId}_${parts.outcomeId}.dem.bz2`
        );
      }
    }
  }

  const validatedUnique = [];
  const seenUrls = new Set();
  for (const url of rawCandidates) {
    if (seenUrls.has(url)) continue;
    const checked = await validateDemoDownloadUrl(url, { skipDnsLookup: true });
    if (!seenUrls.has(checked.url)) {
      seenUrls.add(checked.url);
      validatedUnique.push(checked.url);
    }
  }
  return validatedUnique;
}

function isNonDemoTextContentType(contentType) {
  const ct = String(contentType || '').toLowerCase();
  return (
    ct.includes('text/html') ||
    ct.includes('application/json') ||
    ct.includes('text/xml') ||
    ct.includes('application/xml') ||
    ct.includes('text/plain')
  );
}

async function readLeadingBytesSafe(res, maxBytes = 16) {
  const reader = res?.body?.getReader?.();
  if (!reader) {
    if (typeof res?.arrayBuffer === 'function') {
      const ab = await res.arrayBuffer().catch(() => null);
      return ab ? Buffer.from(ab).subarray(0, maxBytes) : Buffer.alloc(0);
    }
    return Buffer.alloc(0);
  }
  const chunks = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      const buf = Buffer.from(value);
      chunks.push(buf);
      total += buf.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks).subarray(0, maxBytes);
}

/**
 * SSRF-safe probe for a Valve replay URL (.dem / .dem.bz2) validating every redirect hop,
 * checking magic headers on fallback Range GET, and returning explicit `demo_expired` on 404/410/HTML/JSON.
 */
export async function probeValveReplayUrl(
  initialUrl,
  {
    fetchFn = globalThis.fetch,
    signal = null,
    skipDnsLookup = false,
    timeoutMs = 8000,
    locale = 'fa',
  } = {}
) {
  const isEn = normalizeServerLocale(locale) === 'en';
  if (typeof fetchFn !== 'function') {
    throw createError(
      isEn ? 'HTTP client unavailable for Valve demo probe.' : 'سرویس بررسی لینک دموی Valve در دسترس نیست.',
      503
    );
  }

  let currentUrl = String(initialUrl || '').trim();
  const isCompressed = /\.bz2(?:$|\?)/i.test(currentUrl);
  const timeoutSignal = signal || AbortSignal.timeout(Math.max(1500, Math.min(20_000, Number(timeoutMs) || 8000)));

  for (let hop = 0; hop <= DEMO_URL_MAX_REDIRECTS; hop += 1) {
    const validated = await validateDemoDownloadUrl(currentUrl, { skipDnsLookup });
    currentUrl = validated.url;

    const sendProbe = async (method, extraHeaders = {}) =>
      fetchFn(currentUrl, {
        method,
        redirect: 'manual',
        signal: timeoutSignal,
        headers: {
          'User-Agent': 'Valve/Steam HTTP Client 1.0 (730)',
          Accept: 'application/octet-stream, application/x-bzip2, */*',
          Connection: 'close',
          ...extraHeaders,
        },
      });

    let res;
    let usedRangeGet = false;
    try {
      res = await sendProbe('HEAD');
      if (res.status === 405 || res.status === 501) {
        try { await res.body?.cancel(); } catch {}
        usedRangeGet = true;
        res = await sendProbe('GET', { Range: 'bytes=0-15' });
      }
    } catch (err) {
      if (err?.status === 400 || err?.status === 403) throw err;
      return {
        ok: false,
        status: 'upstream_error',
        code: 'STEAM_REPLAY_UNAVAILABLE',
        httpStatus: 0,
        url: currentUrl,
        retryable: true,
        isTimeout: isTimeoutAbortError(err),
        error: formatReplayProbeError(err, isEn),
      };
    }

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers?.get?.('location');
      try { await res.body?.cancel(); } catch {}
      if (!loc || hop >= DEMO_URL_MAX_REDIRECTS) {
        return {
          ok: false,
          status: 'upstream_error',
          code: 'STEAM_REPLAY_REDIRECT_ERROR',
          httpStatus: res.status,
          url: currentUrl,
          retryable: false,
          error: isEn
            ? 'Valve replay server returned too many or invalid redirects.'
            : 'تغییر مسیر سرور رپلی استیم نامعتبر یا بیش از حد بود.',
        };
      }
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }

    if (res.status === 404 || res.status === 410) {
      try { await res.body?.cancel(); } catch {}
      return {
        ok: false,
        status: 'demo_expired',
        code: 'DEMO_EXPIRED',
        httpStatus: res.status,
        url: currentUrl,
        error: isEn
          ? 'Demo has expired or is no longer hosted on Valve replay servers (~14-day retention).'
          : 'فایل دموی این بازی روی سرورهای Valve منقضی شده است (نگهداری معمول حدود ۱۴ روز).',
      };
    }

    if (!res.ok && res.status !== 206) {
      try { await res.body?.cancel(); } catch {}
      return {
        ok: false,
        status: 'upstream_error',
        code: 'STEAM_REPLAY_UNAVAILABLE',
        httpStatus: Number(res.status || 502),
        url: currentUrl,
        retryable: res.status === 429 || res.status >= 500,
        error: isEn
          ? `Valve replay server returned HTTP ${res.status || 502}.`
          : `سرور رپلی Valve کد وضعیت ${res.status || 502} برگرداند.`,
      };
    }

    const contentType = res.headers?.get?.('content-type') || '';
    if (isNonDemoTextContentType(contentType)) {
      try { await res.body?.cancel(); } catch {}
      return {
        ok: false,
        status: 'demo_expired',
        code: 'DEMO_EXPIRED',
        httpStatus: res.status,
        url: currentUrl,
        error: isEn
          ? 'Valve replay link returned an HTML/JSON page instead of a demo archive (demo expired).'
          : 'لینک رپلی به جای فایل دمو صفحهٔ متنی/وب برگرداند (دمو روی سرورهای Valve منقضی شده است).',
      };
    }

    if (usedRangeGet && res.body) {
      const headBytes = await readLeadingBytesSafe(res, 16);
      if (headBytes.length > 0) {
        const magic = inspectDemoMagicHeader(headBytes, isCompressed || validated.isCompressed, locale);
        if (!magic.ok) {
          return {
            ok: false,
            status: 'demo_expired',
            code: 'DEMO_EXPIRED',
            httpStatus: res.status,
            url: currentUrl,
            error: isEn
              ? 'Valve replay response does not contain a valid CS2 demo header (demo expired).'
              : 'پاسخ سرور رپلی هدر معتبر دموی CS2 نداشت (احتمالاً دمو منقضی شده است).',
          };
        }
      }
    } else {
      try { await res.body?.cancel(); } catch {}
    }

    const contentLengthRaw = Number(res.headers?.get?.('content-length') || 0);
    return {
      ok: true,
      status: 'available',
      code: 'DEMO_AVAILABLE',
      httpStatus: res.status,
      url: currentUrl,
      isCompressed: validated.isCompressed,
      contentLength: Number.isFinite(contentLengthRaw) && contentLengthRaw > 0 ? contentLengthRaw : 0,
    };
  }

  return {
    ok: false,
    status: 'upstream_error',
    code: 'STEAM_REPLAY_UNAVAILABLE',
    httpStatus: 502,
    url: currentUrl,
    retryable: true,
    error: isEn ? 'Failed to probe Valve replay server.' : 'بررسی سرور رپلی استیم ناموفق بود.',
  };
}

/**
 * Resolves a downloadable Valve replay URL for a decoded Steam match share code.
 * 1) Checks existingMatches / dedupIndex FIRST (zero network calls for processed matches).
 * 2) Validates & probes candidate *.valve.net URLs with SSRF redirect protection.
 *    When clusterHints is omitted/empty, automatically probes active CS2 Valve clusters in bounded parallel waves.
 * 3) Surfaces explicit `status: 'demo_expired', code: 'DEMO_EXPIRED'` when Valve replay retention has lapsed.
 */
export async function resolveValveDemoDownloadUrl({
  shareCode,
  matchId,
  outcomeId,
  tokenId,
  sourceSha256 = '',
  clusterHints = [],
  explicitReplayUrl = '',
  allowInsecureHttpFallback = true,
  autoProbeClusters = true,
  existingMatches = [],
  dedupIndex = null,
  skipDnsLookup = false,
  timeoutMs = 8000,
  locale = 'fa',
  fetchFn = globalThis.fetch,
} = {}) {
  const isEn = normalizeServerLocale(locale) === 'en';
  const decoded = normalizeMatchNumericParts({ shareCode, matchId, outcomeId, tokenId, locale });

  const idx = dedupIndex || buildMatchDeduplicationIndex(existingMatches);
  const dup = findDuplicateMatchInIndex(
    {
      shareCode: decoded.shareCode,
      matchId: decoded.matchId,
      externalMatchKey: decoded.externalMatchKey,
      sourceSha256,
    },
    idx
  );
  if (dup.isDuplicate) {
    return {
      ok: true,
      status: 'duplicate_skipped',
      code: 'ALREADY_PROCESSED',
      shareCode: decoded.shareCode,
      matchId: decoded.matchId,
      outcomeId: decoded.outcomeId,
      tokenId: decoded.tokenId,
      externalMatchKey: decoded.externalMatchKey,
      duplicateReason: dup.reason,
      matchedKey: dup.matchedKey,
      existingMatchId: String(dup.existingMatch?.id || ''),
      downloadUrl: '',
      attempts: [],
    };
  }

  const explicitCandidates = await buildValveReplayCandidateUrls({
    ...decoded,
    clusterHints,
    explicitReplayUrl,
    allowInsecureHttpFallback,
    locale,
  });

  if (explicitCandidates.length > 0) {
    const attempts = [];
    let sawExpired = false;
    let lastUpstreamErr = null;

    for (const candidateUrl of explicitCandidates) {
      const probe = await probeValveReplayUrl(candidateUrl, {
        fetchFn,
        skipDnsLookup,
        timeoutMs,
        locale,
      });
      attempts.push({
        url: candidateUrl,
        status: probe.status,
        code: probe.code,
        httpStatus: probe.httpStatus,
      });

      if (probe.ok && probe.status === 'available') {
        recordWorkingValveCluster(probe.url);
        return {
          ok: true,
          status: 'available',
          code: 'DEMO_AVAILABLE',
          shareCode: decoded.shareCode,
          matchId: decoded.matchId,
          outcomeId: decoded.outcomeId,
          tokenId: decoded.tokenId,
          externalMatchKey: decoded.externalMatchKey,
          downloadUrl: probe.url,
          contentLength: probe.contentLength || 0,
          attempts,
        };
      }

      if (probe.status === 'demo_expired') {
        sawExpired = true;
      } else {
        lastUpstreamErr = probe;
      }
    }

    if (sawExpired && !lastUpstreamErr) {
      return {
        ok: false,
        status: 'demo_expired',
        code: 'DEMO_EXPIRED',
        shareCode: decoded.shareCode,
        matchId: decoded.matchId,
        outcomeId: decoded.outcomeId,
        tokenId: decoded.tokenId,
        externalMatchKey: decoded.externalMatchKey,
        downloadUrl: '',
        attempts,
        error: isEn
          ? 'This CS2 match replay has expired on Valve servers (~14-day retention) and cannot be downloaded.'
          : 'فایل دموی این بازی روی سرورهای Valve منقضی شده است (حداکثر نگهداری حدود ۱۴ روز) و دیگر قابل دانلود نیست.',
      };
    }

    if (sawExpired && lastUpstreamErr && !lastUpstreamErr.retryable) {
      return {
        ok: false,
        status: 'demo_expired',
        code: 'DEMO_EXPIRED',
        shareCode: decoded.shareCode,
        matchId: decoded.matchId,
        outcomeId: decoded.outcomeId,
        tokenId: decoded.tokenId,
        externalMatchKey: decoded.externalMatchKey,
        downloadUrl: '',
        attempts,
        error: isEn
          ? 'Valve replay archive appears expired or unreachable on the tested cluster.'
          : 'دموی این مچ روی سرور رپلی Valve منقضی شده یا دیگر در دسترس نیست.',
      };
    }

    return {
      ok: false,
      status: 'upstream_error',
      code: lastUpstreamErr?.code || 'STEAM_REPLAY_UNAVAILABLE',
      shareCode: decoded.shareCode,
      matchId: decoded.matchId,
      outcomeId: decoded.outcomeId,
      tokenId: decoded.tokenId,
      externalMatchKey: decoded.externalMatchKey,
      downloadUrl: '',
      attempts,
      error:
        lastUpstreamErr?.error ||
        (isEn ? 'Failed to reach Valve replay servers.' : 'ارتباط با سرورهای رپلی استیم برقرار نشد.'),
    };
  }

  if (!autoProbeClusters) {
    return {
      ok: false,
      status: 'replay_url_unresolved',
      code: 'REPLAY_URL_UNRESOLVED',
      shareCode: decoded.shareCode,
      matchId: decoded.matchId,
      outcomeId: decoded.outcomeId,
      tokenId: decoded.tokenId,
      externalMatchKey: decoded.externalMatchKey,
      downloadUrl: '',
      attempts: [],
      error: isEn
        ? 'No Valve replay cluster link is available for this Share Code (match may require direct replay URL or may have expired).'
        : 'نشانی کلاستر رپلی Valve برای این Share Code در دسترس نیست (ممکن است دمو منقضی شده باشد یا لینک مستقیم نیاز باشد).',
    };
  }

  // Auto-probe active Valve CS2 replay clusters with a bounded rolling worker pool
  // (avoids libuv DNS threadpool saturation and never stalls behind a single slow cluster).
  const orderedClusters = getOrderedAutoReplayClusters();
  const primaryAutoUrls = buildClusterReplayCandidateUrls(decoded, orderedClusters, {
    allowInsecureHttpFallback,
  });
  const CONCURRENCY = 8;
  const probeTimeoutMs = Math.max(1500, Math.min(Number(timeoutMs) || 8000, 2200));
  const AUTO_PROBE_DEADLINE_MS = Date.now() + 12_000;
  const attempts = [];
  let sawExpired = false;
  let expiredCount = 0;
  let timeoutErrCount = 0;
  let retryableHttpCount = 0;
  let lastUpstreamErr = null;
  let lastHttpRetryableErr = null;
  let lastTimeoutErr = null;

  const runProbeWaves = async (urlList) => {
    let nextIdx = 0;
    let foundHit = null;
    const workerCount = Math.min(CONCURRENCY, urlList.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (!foundHit && nextIdx < urlList.length && Date.now() < AUTO_PROBE_DEADLINE_MS) {
        const idxNow = nextIdx;
        nextIdx += 1;
        const candidateUrl = urlList[idxNow];
        let probe;
        try {
          probe = await probeValveReplayUrl(candidateUrl, {
            fetchFn,
            skipDnsLookup,
            timeoutMs: probeTimeoutMs,
            locale,
          });
        } catch (err) {
          if (err?.code === 'DEMO_DNS_NOT_FOUND') {
            probe = {
              ok: false,
              status: 'upstream_error',
              code: 'DEMO_DNS_NOT_FOUND',
              httpStatus: 0,
              url: candidateUrl,
              retryable: false,
              error: err.message,
            };
          } else {
            throw err;
          }
        }

        attempts.push({
          url: candidateUrl,
          status: probe.status,
          code: probe.code,
          httpStatus: probe.httpStatus,
        });
        if (probe.ok && probe.status === 'available' && !foundHit) {
          recordWorkingValveCluster(probe.url);
          foundHit = {
            ok: true,
            status: 'available',
            code: 'DEMO_AVAILABLE',
            shareCode: decoded.shareCode,
            matchId: decoded.matchId,
            outcomeId: decoded.outcomeId,
            tokenId: decoded.tokenId,
            externalMatchKey: decoded.externalMatchKey,
            downloadUrl: probe.url,
            contentLength: probe.contentLength || 0,
            attempts,
          };
          return;
        }
        if (probe.status === 'demo_expired') {
          sawExpired = true;
          expiredCount += 1;
        } else if (probe.code !== 'DEMO_DNS_NOT_FOUND') {
          lastUpstreamErr = probe;
          if (probe.retryable && Number(probe.httpStatus || 0) > 0) {
            retryableHttpCount += 1;
            lastHttpRetryableErr = probe;
          } else if (probe.isTimeout || probe.retryable) {
            timeoutErrCount += 1;
            lastTimeoutErr = probe;
          }
        }
      }
    });
    await Promise.all(workers);
    return foundHit;
  };

  const primaryHit = await runProbeWaves(primaryAutoUrls);
  if (primaryHit) return primaryHit;

  // Secondary fallback: only if primary filenames returned 0 hits and deadline remains, probe alternate outcome/tokenId filenames
  // on recently working + fastest active clusters (keeps common path fast).
  if (Date.now() < AUTO_PROBE_DEADLINE_MS && (RECENT_WORKING_VALVE_CLUSTERS.length > 0 || sawExpired)) {
    const fallbackClusters = Array.from(
      new Set([
        ...RECENT_WORKING_VALVE_CLUSTERS,
        437, 431, 433, 435, 436, 439,
        181, 182, 183, 185, 188, 152, 154, 153, 155,
        131, 132, 133, 134, 231, 232, 233, 251, 211, 212, 213,
        111, 112, 121, 122, 401,
      ])
    );
    const fallbackUrls = buildFallbackClusterReplayCandidateUrls(decoded, fallbackClusters, {
      allowInsecureHttpFallback,
    });
    const fallbackHit = await runProbeWaves(fallbackUrls);
    if (fallbackHit) return fallbackHit;
  }

  // Surface real HTTP 429/5xx failures when reachable Valve servers genuinely fail.
  // If an overwhelming majority of healthy reachable clusters confirmed 404 (e.g. 1-2 degraded nodes returned 503),
  // report demo_expired honestly rather than masking retention expiry as a global HTTP 503 outage.
  const healthyMajorityExpired =
    sawExpired &&
    (
      (retryableHttpCount === 0 && expiredCount >= timeoutErrCount) ||
      (expiredCount >= 8 && expiredCount >= retryableHttpCount * 4)
    );
  if (healthyMajorityExpired) {
    return {
      ok: false,
      status: 'demo_expired',
      code: 'DEMO_EXPIRED',
      shareCode: decoded.shareCode,
      matchId: decoded.matchId,
      outcomeId: decoded.outcomeId,
      tokenId: decoded.tokenId,
      externalMatchKey: decoded.externalMatchKey,
      downloadUrl: '',
      attempts,
      error: isEn
        ? 'This CS2 match replay has expired or is no longer available on Valve replay clusters (~14-day retention).'
        : 'فایل دموی این بازی روی سرورهای Valve منقضی شده یا دیگر قابل دانلود نیست (نگهداری معمول حدود ۱۴ روز).',
    };
  }

  if (lastHttpRetryableErr) {
    lastUpstreamErr = lastHttpRetryableErr;
  } else if (lastTimeoutErr) {
    lastUpstreamErr = lastTimeoutErr;
  }

  return {
    ok: false,
    status: 'upstream_error',
    code: lastUpstreamErr?.code || 'STEAM_REPLAY_UNAVAILABLE',
    shareCode: decoded.shareCode,
    matchId: decoded.matchId,
    outcomeId: decoded.outcomeId,
    tokenId: decoded.tokenId,
    externalMatchKey: decoded.externalMatchKey,
    downloadUrl: '',
    attempts,
    error:
      lastUpstreamErr?.error ||
      (isEn ? 'Failed to reach Valve replay servers.' : 'ارتباط با سرورهای رپلی استیم برقرار نشد.'),
  };
}

export async function resolveValveDemosBatch(
  candidates = [],
  {
    existingMatches = [],
    clusterHints = [],
    allowInsecureHttpFallback = true,
    autoProbeClusters = true,
    skipDnsLookup = false,
    timeoutMs = 8000,
    locale = 'fa',
    fetchFn = globalThis.fetch,
  } = {}
) {
  const dedupIndex = buildMatchDeduplicationIndex(existingMatches);
  const { fresh, skippedDuplicates } = filterUnprocessedMatches(candidates, dedupIndex);
  const capped = fresh.slice(0, STEAM_SYNC_MAX_MATCHES_PER_RUN);
  const resolved = [];

  for (const cand of capped) {
    const res = await resolveValveDemoDownloadUrl({
      shareCode: cand?.shareCode,
      matchId: cand?.matchId,
      outcomeId: cand?.outcomeId,
      tokenId: cand?.tokenId,
      sourceSha256: cand?.sourceSha256 || '',
      clusterHints: cand?.clusterHints || clusterHints,
      explicitReplayUrl: cand?.explicitReplayUrl || '',
      allowInsecureHttpFallback,
      autoProbeClusters,
      dedupIndex,
      skipDnsLookup,
      timeoutMs,
      locale,
      fetchFn,
    });
    resolved.push(res);
  }

  return {
    totalCandidates: Array.isArray(candidates) ? candidates.length : 0,
    duplicateCount: skippedDuplicates.length,
    probedCount: capped.length,
    availableCount: resolved.filter((r) => r.status === 'available').length,
    expiredCount: resolved.filter((r) => r.status === 'demo_expired').length,
    skippedDuplicates,
    results: resolved,
  };
}
