/* CS2 Coach FACEIT Open API v4 Client & Anti-SSRF CDN Guard (/server/services/faceit.js)
 * Connects FACEIT CS2 players (via linked SteamID64 or nickname), fetches CS2 ELO & match history,
 * extracts demo URLs, and enforces strict HTTPS hostname + private-IP DNS/redirect SSRF blocking
 * for FACEIT API (open.api.faceit.com) and FACEIT CDN (*.faceit-cdn.net, *.backblazeb2.com, demos.faceit.com).
 * FACEIT_API_KEY stays strictly server-side and is scrubbed from all errors/logs.
 */
import dns from 'node:dns';
import net from 'node:net';
import path from 'node:path';
import {
  DEMO_URL_MAX_REDIRECTS,
  inspectDemoMagicHeader,
  isPrivateOrReservedIp,
} from './demo-security.js';
import {
  buildMatchDeduplicationIndex,
  findDuplicateMatchInIndex,
} from './steam-sync.js';
import { validateSyncSteamId64 } from './sync-vault.js';
import {
  FACEIT_SYNC_MAX_MATCHES_PER_RUN,
  getFaceitApiKey,
} from '../config/env.js';
import { normalizeServerLocale } from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';

export const FACEIT_API_HOST = 'open.api.faceit.com';
export const FACEIT_DATA_V4_BASE = `https://${FACEIT_API_HOST}/data/v4`;
export const FACEIT_DOWNLOAD_V2_URL = `https://${FACEIT_API_HOST}/download/v2/demos/download`;

const FACEIT_PLAYER_ID_RE = /^[a-zA-Z0-9_-]{6,80}$/;
const FACEIT_MATCH_ID_RE = /^[a-zA-Z0-9_-]{4,100}$/;
const FACEIT_NICKNAME_RE = /^[a-zA-Z0-9_-]{2,40}$/;
const FACEIT_DEMO_EXT_RE = /\.(?:dem|dem\.bz2|dem\.gz)$/i;

const DEFAULT_FACEIT_TIMEOUT_MS = 8000;
const MAX_FACEIT_JSON_BYTES = 512 * 1024;

export function redactFaceitSecrets(text, explicitKey = '') {
  let out = String(text || '');
  if (!out) return '';
  const sec = String(explicitKey || '').trim();
  if (sec && sec.length >= 6) {
    out = out.split(sec).join('[REDACTED_FACEIT_KEY]');
  }
  return out
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replace(/([?&](?:token|key|X-Amz-Signature|Authorization|sig)=)[^&\s"']+/gi, '$1[REDACTED]');
}

export function validateFaceitPlayerId(rawId, locale = 'fa') {
  const isEn = normalizeServerLocale(locale) === 'en';
  const id = String(rawId || '').trim();
  if (!id || !FACEIT_PLAYER_ID_RE.test(id)) {
    throw createError(
      isEn ? 'Invalid FACEIT player ID.' : 'شناسهٔ بازیکن FACEIT معتبر نیست.',
      400
    );
  }
  return id;
}

export function validateFaceitMatchId(rawId, locale = 'fa') {
  const isEn = normalizeServerLocale(locale) === 'en';
  const id = String(rawId || '').trim();
  if (!id || !FACEIT_MATCH_ID_RE.test(id)) {
    throw createError(
      isEn ? 'Invalid FACEIT match ID.' : 'شناسهٔ مسابقه FACEIT معتبر نیست.',
      400
    );
  }
  return id;
}

export function validateFaceitNickname(rawNick, locale = 'fa') {
  const isEn = normalizeServerLocale(locale) === 'en';
  const nick = String(rawNick || '').trim();
  if (!nick || !FACEIT_NICKNAME_RE.test(nick)) {
    throw createError(
      isEn
        ? 'Invalid FACEIT nickname (2–40 letters, digits, underscores, or hyphens).'
        : 'نام کاربری FACEIT نامعتبر است (۲ تا ۴۰ نویسه شامل حروف، اعداد، خط تیره یا زیرخط).',
      400
    );
  }
  return nick;
}

export function isAllowedFaceitDemoCdnHost(hostname) {
  const host = String(hostname || '').trim().toLowerCase().replace(/\.$/, '');
  if (!host || host.length > 253 || net.isIP(host)) return false;
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;

  const extraHosts = String(process.env.FACEIT_ALLOWED_CDN_HOSTS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase().replace(/\.$/, ''))
    .filter((h) => h && !net.isIP(h) && h !== 'localhost' && !h.endsWith('.local') && !h.endsWith('.internal'));
  if (extraHosts.includes(host)) return true;

  return (
    /^demos-[a-z0-9-]+\.faceit-cdn\.net$/.test(host) ||
    /^(?:[a-z0-9-]+\.)+faceit-cdn\.net$/.test(host) ||
    host === 'demos.faceit.com' ||
    /^(?:[a-z0-9-]+\.)+backblazeb2\.com$/.test(host)
  );
}

/**
 * Strict SSRF guard for FACEIT Open API v4 / Downloads API v2 endpoints.
 */
export async function assertSafeFaceitApiUrl(
  rawUrl,
  { skipDnsLookup = false, locale = 'fa' } = {}
) {
  const isEn = normalizeServerLocale(locale) === 'en';
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw createError(
      isEn ? 'Invalid FACEIT API URL.' : 'نشانی سرویس FACEIT معتبر نیست.',
      400
    );
  }
  const host = String(parsed.hostname || '').trim().toLowerCase();
  const port = String(parsed.port || '');
  const validPath =
    parsed.pathname.startsWith('/data/v4/') ||
    parsed.pathname === '/download/v2/demos/download';

  if (
    parsed.protocol !== 'https:' ||
    parsed.username ||
    parsed.password ||
    (port && port !== '443') ||
    host !== FACEIT_API_HOST ||
    !validPath
  ) {
    throw createError(
      isEn
        ? 'Blocked FACEIT API request: disallowed host or insecure protocol.'
        : 'درخواست به میزبان غیرمجاز یا پروتکل ناامن در سرویس FACEIT مسدود شد.',
      403
    );
  }

  if (!skipDnsLookup) {
    let records;
    try {
      records = await dns.promises.lookup(host, { all: true });
    } catch {
      throw createError(
        isEn ? 'Unable to resolve FACEIT API hostname.' : 'نشانی شبکهٔ سرویس FACEIT قابل شناسایی نیست.',
        502
      );
    }
    if (!Array.isArray(records) || records.length === 0) {
      throw createError(
        isEn ? 'FACEIT API hostname returned no DNS records.' : 'هیچ رکورد DNS برای سرویس FACEIT یافت نشد.',
        502
      );
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec?.address)) {
        throw createError(
          isEn
            ? 'Blocked FACEIT API request resolving to a private or reserved IP address.'
            : 'درخواست FACEIT به‌دلیل ارجاع به نشانی IP داخلی یا رزروشده مسدود شد.',
          403
        );
      }
    }
  }

  return parsed.toString();
}

/**
 * Strict SSRF guard for FACEIT demo download CDN URLs (.dem / .dem.bz2 / .dem.gz).
 * Enforces HTTPS-only, strict FACEIT CDN hostname whitelist, zero embedded credentials,
 * port 443 only, and private/loopback/link-local IP blocking via DNS resolution.
 */
export async function validateFaceitDemoDownloadUrl(
  rawUrl,
  { skipDnsLookup = false, locale = 'fa' } = {}
) {
  const isEn = normalizeServerLocale(locale) === 'en';
  const input = String(rawUrl || '').trim();
  if (!input || input.length > 2048) {
    throw createError(
      isEn ? 'Invalid FACEIT demo download URL.' : 'لینک دانلود دموی FACEIT معتبر نیست.',
      400
    );
  }
  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    throw createError(
      isEn ? 'Malformed FACEIT demo URL.' : 'ساختار لینک دموی FACEIT نامعتبر است.',
      400
    );
  }
  if (parsed.protocol !== 'https:') {
    throw createError(
      isEn ? 'FACEIT demo URLs must use HTTPS.' : 'لینک دانلود دموی FACEIT باید از پروتکل امن HTTPS استفاده کند.',
      403
    );
  }
  if (parsed.username || parsed.password) {
    throw createError(
      isEn ? 'Demo URL must not contain embedded credentials.' : 'لینک دمو نباید شامل نام کاربری یا رمز عبور باشد.',
      403
    );
  }
  if (parsed.port && parsed.port !== '443') {
    throw createError(
      isEn ? 'Disallowed port on FACEIT demo URL.' : 'پورت لینک دموی FACEIT مجاز نیست.',
      403
    );
  }
  if (!isAllowedFaceitDemoCdnHost(parsed.hostname)) {
    throw createError(
      isEn
        ? 'Blocked demo URL: hostname is not in the verified FACEIT CDN allowlist.'
        : 'دامنهٔ لینک دمو در فهرست سفید سرورهای مجاز FACEIT CDN نیست.',
      403
    );
  }

  const baseName = path.basename(parsed.pathname || '');
  if (!FACEIT_DEMO_EXT_RE.test(baseName)) {
    throw createError(
      isEn
        ? 'FACEIT demo URL must point to a .dem, .dem.bz2, or .dem.gz file.'
        : 'لینک دموی FACEIT باید به فایل .dem، .dem.bz2 یا .dem.gz اشاره کند.',
      400
    );
  }

  if (!skipDnsLookup) {
    let records;
    try {
      records = await dns.promises.lookup(parsed.hostname, { all: true });
    } catch {
      throw createError(
        isEn ? 'Unable to resolve FACEIT demo CDN host.' : 'آدرس سرور CDN دموی FACEIT قابل شناسایی نیست.',
        400
      );
    }
    if (!Array.isArray(records) || records.length === 0) {
      throw createError(
        isEn ? 'FACEIT demo CDN host returned no IP addresses.' : 'نشانی IP سرور دانلود دموی FACEIT یافت نشد.',
        400
      );
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec?.address)) {
        throw createError(
          isEn
            ? 'Blocked FACEIT demo URL resolving to a private, loopback, or metadata IP address.'
            : 'دسترسی به آدرس شبکهٔ داخلی یا غیرمجاز در لینک دموی FACEIT مسدود شد.',
          403
        );
      }
    }
  }

  const compression = /\.bz2$/i.test(baseName)
    ? 'bz2'
    : /\.gz$/i.test(baseName)
      ? 'gz'
      : 'none';

  return {
    url: parsed.toString(),
    hostname: parsed.hostname.toLowerCase(),
    fileName: baseName,
    compression,
    isCompressed: compression !== 'none',
  };
}

async function readBoundedJsonSafe(res, maxBytes = MAX_FACEIT_JSON_BYTES) {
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

function isGzipMagic(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b;
}

async function faceitApiRequest(
  rawUrl,
  {
    method = 'GET',
    body = null,
    apiKey = getFaceitApiKey(),
    fetchFn = globalThis.fetch,
    timeoutMs = DEFAULT_FACEIT_TIMEOUT_MS,
    skipDnsLookup = false,
    locale = 'fa',
  } = {}
) {
  const isEn = normalizeServerLocale(locale) === 'en';
  const safeKey = String(apiKey || '').trim();
  if (!safeKey) {
    const err = createError(
      isEn
        ? 'FACEIT API key (FACEIT_API_KEY) is not configured on the server.'
        : 'کلید FACEIT Open API (FACEIT_API_KEY) روی سرور پیکربندی نشده است.',
      503
    );
    err.code = 'FACEIT_KEY_MISSING';
    throw err;
  }
  if (typeof fetchFn !== 'function') {
    throw createError(
      isEn ? 'HTTP client unavailable for FACEIT API.' : 'سرویس ارسال درخواست FACEIT در دسترس نیست.',
      503
    );
  }

  const safeUrl = await assertSafeFaceitApiUrl(rawUrl, { skipDnsLookup, locale });
  const headers = {
    Authorization: `Bearer ${safeKey}`,
    Accept: 'application/json',
    'User-Agent': 'MatchMindCS2-AutoSync/4.0',
  };
  let serializedBody;
  if (body !== null && body !== undefined) {
    headers['Content-Type'] = 'application/json';
    serializedBody = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetchFn(safeUrl, {
      method,
      redirect: 'error',
      headers,
      ...(serializedBody ? { body: serializedBody } : {}),
      signal: AbortSignal.timeout(Math.max(1500, Math.min(20_000, Number(timeoutMs) || DEFAULT_FACEIT_TIMEOUT_MS))),
    });
  } catch (err) {
    const safeMsg = redactFaceitSecrets(err?.message || 'FACEIT request failed', safeKey);
    const outErr = createError(
      isEn ? `FACEIT API request failed: ${safeMsg}` : `خطا در ارتباط با سرویس FACEIT: ${safeMsg}`,
      502
    );
    outErr.code = 'FACEIT_NETWORK_ERROR';
    throw outErr;
  }

  if (res.status === 401 || res.status === 403) {
    try { await res.body?.cancel(); } catch {}
    const authErr = createError(
      isEn ? 'FACEIT API rejected the configured server credentials.' : 'سرویس FACEIT دسترسی با کلید فعلی سرور را رد کرد.',
      res.status === 403 ? 403 : 502
    );
    authErr.code = 'FACEIT_AUTH_ERROR';
    throw authErr;
  }

  if (res.status === 404) {
    try { await res.body?.cancel(); } catch {}
    const notFoundErr = createError(
      isEn ? 'FACEIT CS2 player or match was not found.' : 'بازیکن یا مچ CS2 مورد نظر در FACEIT یافت نشد.',
      404
    );
    notFoundErr.code = 'FACEIT_NOT_FOUND';
    throw notFoundErr;
  }

  if (res.status === 429) {
    try { await res.body?.cancel(); } catch {}
    const rateErr = createError(
      isEn ? 'FACEIT API rate limit reached. Please retry shortly.' : 'سقف نرخ درخواست FACEIT پر شده است؛ لطفاً لحظاتی بعد دوباره تلاش کنید.',
      429
    );
    rateErr.code = 'FACEIT_RATE_LIMITED';
    throw rateErr;
  }

  if (!res.ok) {
    try { await res.body?.cancel(); } catch {}
    const upErr = createError(
      isEn ? `FACEIT API returned HTTP ${res.status}.` : `سرویس FACEIT کد خطای ${res.status} برگرداند.`,
      502
    );
    upErr.code = 'FACEIT_UPSTREAM_ERROR';
    throw upErr;
  }

  const json = await readBoundedJsonSafe(res);
  if (!json || typeof json !== 'object') {
    const parseErr = createError(
      isEn ? 'FACEIT API returned an unreadable payload.' : 'پاسخ دریافتی از سرویس FACEIT قابل خواندن نبود.',
      502
    );
    parseErr.code = 'FACEIT_INVALID_PAYLOAD';
    throw parseErr;
  }
  return json;
}

function normalizeFaceitPlayerSummary(raw, { matchedBySteamId = false } = {}) {
  const cs2 = raw?.games?.cs2 || null;
  const skillLevelRaw = cs2?.skill_level;
  const eloRaw = cs2?.faceit_elo;
  const skillLevel =
    skillLevelRaw !== undefined && skillLevelRaw !== null && Number.isFinite(Number(skillLevelRaw))
      ? Math.max(1, Math.min(10, Math.round(Number(skillLevelRaw))))
      : null;
  const faceitElo =
    eloRaw !== undefined && eloRaw !== null && Number.isFinite(Number(eloRaw)) && Number(eloRaw) >= 0
      ? Math.round(Number(eloRaw))
      : null;

  return {
    playerId: String(raw?.player_id || '').trim(),
    nickname: String(raw?.nickname || '').trim(),
    country: String(raw?.country || '').trim().toLowerCase(),
    avatar: String(raw?.avatar || '').trim(),
    steamId64: String(raw?.steam_id_64 || '').trim(),
    faceitUrl: String(raw?.faceit_url || '').replace('{lang}', 'en').trim(),
    game: 'cs2',
    hasCs2Profile: Boolean(cs2),
    skillLevel,
    faceitElo,
    region: String(cs2?.region || '').trim().toUpperCase(),
    gamePlayerId: String(cs2?.game_player_id || '').trim(),
    verifiedBySteamId: matchedBySteamId,
  };
}

/**
 * Connects a FACEIT CS2 player account by verified SteamID64 (preferred) or FACEIT nickname.
 * If both steamId64 and nickname are provided, verifies returned steam_id_64 matches steamId64.
 */
export async function connectFaceitPlayer({
  steamId64 = '',
  nickname = '',
  apiKey = getFaceitApiKey(),
  fetchFn = globalThis.fetch,
  skipDnsLookup = false,
  timeoutMs = DEFAULT_FACEIT_TIMEOUT_MS,
  locale = 'fa',
} = {}) {
  const isEn = normalizeServerLocale(locale) === 'en';
  const validSteam = steamId64 ? validateSyncSteamId64(steamId64, locale) : '';
  const validNick = nickname ? validateFaceitNickname(nickname, locale) : '';

  if (!validSteam && !validNick) {
    throw createError(
      isEn
        ? 'Provide either a linked SteamID64 or a FACEIT nickname to connect.'
        : 'برای اتصال اکانت FACEIT، شناسهٔ SteamID64 یا نام کاربری FACEIT را وارد کنید.',
      400
    );
  }

  let url;
  if (validSteam) {
    url = `${FACEIT_DATA_V4_BASE}/players?game=cs2&game_player_id=${encodeURIComponent(validSteam)}`;
  } else {
    url = `${FACEIT_DATA_V4_BASE}/players?nickname=${encodeURIComponent(validNick)}&game=cs2`;
  }

  const raw = await faceitApiRequest(url, {
    apiKey,
    fetchFn,
    skipDnsLookup,
    timeoutMs,
    locale,
  });

  const returnedSteam = String(raw?.steam_id_64 || raw?.games?.cs2?.game_player_id || '').trim();
  if (validSteam && returnedSteam && returnedSteam !== validSteam) {
    throw createError(
      isEn
        ? 'FACEIT account SteamID64 does not match your linked Steam profile.'
        : 'اکانت FACEIT یافت‌شده با SteamID64 ثبت‌شدهٔ شما مطابقت ندارد.',
      403
    );
  }

  const summary = normalizeFaceitPlayerSummary(raw, {
    matchedBySteamId: Boolean(validSteam && returnedSteam === validSteam),
  });
  if (!summary.playerId) {
    throw createError(
      isEn ? 'FACEIT player profile is missing player_id.' : 'پروفایل FACEIT فاقد شناسهٔ معتبر بازیکن است.',
      502
    );
  }
  return summary;
}

export async function getFaceitPlayerProfile(
  playerId,
  {
    apiKey = getFaceitApiKey(),
    fetchFn = globalThis.fetch,
    skipDnsLookup = false,
    timeoutMs = DEFAULT_FACEIT_TIMEOUT_MS,
    locale = 'fa',
  } = {}
) {
  const validId = validateFaceitPlayerId(playerId, locale);
  const raw = await faceitApiRequest(`${FACEIT_DATA_V4_BASE}/players/${encodeURIComponent(validId)}`, {
    apiKey,
    fetchFn,
    skipDnsLookup,
    timeoutMs,
    locale,
  });
  return normalizeFaceitPlayerSummary(raw, { matchedBySteamId: false });
}

function normalizeIsoEpochSec(epochSec) {
  const n = Number(epochSec);
  if (!Number.isFinite(n) || n <= 0) return '';
  return new Date(n * 1000).toISOString();
}

function detectMyFactionFromMatchItem(item, playerId) {
  const pid = String(playerId || '').trim();
  if (!pid) return '';
  for (const faction of ['faction1', 'faction2']) {
    const roster = item?.teams?.[faction]?.players;
    if (Array.isArray(roster) && roster.some((p) => String(p?.player_id || '') === pid)) {
      return faction;
    }
  }
  return '';
}

function normalizeFaceitMatchHistoryItem(item, playerId = '') {
  const matchId = String(item?.match_id || '').trim();
  if (!matchId) return null;

  const myFaction = detectMyFactionFromMatchItem(item, playerId) || 'faction1';
  const enemyFaction = myFaction === 'faction1' ? 'faction2' : 'faction1';

  const scoreMap = item?.results?.score || {};
  const myScore = Math.max(0, Math.round(Number(scoreMap?.[myFaction] ?? 0) || 0));
  const enemyScore = Math.max(0, Math.round(Number(scoreMap?.[enemyFaction] ?? 0) || 0));
  const winner = String(item?.results?.winner || '').trim();

  let result = 'T';
  if (winner && (winner === 'faction1' || winner === 'faction2')) {
    result = winner === myFaction ? 'W' : 'L';
  } else if (myScore > enemyScore) {
    result = 'W';
  } else if (enemyScore > myScore) {
    result = 'L';
  }

  const mapRaw = String(item?.voting?.map?.pick?.[0] || '').trim().toLowerCase();
  const startedAt = normalizeIsoEpochSec(item?.started_at);
  const finishedAt = normalizeIsoEpochSec(item?.finished_at);

  return {
    matchId,
    externalMatchKey: `faceit:${matchId}`,
    source: 'faceit',
    gameId: String(item?.game_id || 'cs2').trim().toLowerCase(),
    region: String(item?.region || '').trim().toUpperCase(),
    competitionId: String(item?.competition_id || '').trim(),
    competitionName: String(item?.competition_name || '').trim(),
    competitionType: String(item?.competition_type || '').trim(),
    organizerId: String(item?.organizer_id || '').trim(),
    organizerName: String(item?.organizer_name || '').trim(),
    status: String(item?.status || '').trim(),
    mapName: mapRaw,
    team1Score: myScore,
    team2Score: enemyScore,
    result,
    myFaction,
    startedAt,
    finishedAt,
    playedAt: finishedAt || startedAt || '',
    faceitUrl: String(item?.faceit_url || '').replace('{lang}', 'en').trim(),
  };
}

/**
 * Fetches CS2 match history from GET /players/{player_id}/history?game=cs2 (strictly capped <= 20).
 */
export async function fetchFaceitPlayerCs2History(
  playerId,
  {
    offset = 0,
    limit = FACEIT_SYNC_MAX_MATCHES_PER_RUN,
    from = null,
    to = null,
    apiKey = getFaceitApiKey(),
    fetchFn = globalThis.fetch,
    skipDnsLookup = false,
    timeoutMs = DEFAULT_FACEIT_TIMEOUT_MS,
    locale = 'fa',
  } = {}
) {
  const validId = validateFaceitPlayerId(playerId, locale);
  const safeLimit = Math.max(1, Math.min(FACEIT_SYNC_MAX_MATCHES_PER_RUN, Math.floor(Number(limit) || FACEIT_SYNC_MAX_MATCHES_PER_RUN)));
  const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));

  const url = new URL(`${FACEIT_DATA_V4_BASE}/players/${encodeURIComponent(validId)}/history`);
  url.searchParams.set('game', 'cs2');
  url.searchParams.set('offset', String(safeOffset));
  url.searchParams.set('limit', String(safeLimit));
  if (Number.isFinite(Number(from)) && Number(from) > 0) url.searchParams.set('from', String(Math.floor(Number(from))));
  if (Number.isFinite(Number(to)) && Number(to) > 0) url.searchParams.set('to', String(Math.floor(Number(to))));

  const raw = await faceitApiRequest(url.toString(), {
    apiKey,
    fetchFn,
    skipDnsLookup,
    timeoutMs,
    locale,
  });

  const items = (Array.isArray(raw?.items) ? raw.items : [])
    .map((item) => normalizeFaceitMatchHistoryItem(item, validId))
    .filter(Boolean);

  return {
    playerId: validId,
    limit: safeLimit,
    offset: safeOffset,
    matches: items,
  };
}

/**
 * Fetches GET /matches/{match_id} and validates any returned demo URLs against strict FACEIT CDN allowlist.
 */
export async function fetchFaceitMatchDetails(
  matchId,
  {
    playerId = '',
    apiKey = getFaceitApiKey(),
    fetchFn = globalThis.fetch,
    skipDnsLookup = false,
    timeoutMs = DEFAULT_FACEIT_TIMEOUT_MS,
    locale = 'fa',
  } = {}
) {
  const validMatchId = validateFaceitMatchId(matchId, locale);
  const raw = await faceitApiRequest(`${FACEIT_DATA_V4_BASE}/matches/${encodeURIComponent(validMatchId)}`, {
    apiKey,
    fetchFn,
    skipDnsLookup,
    timeoutMs,
    locale,
  });

  const base = normalizeFaceitMatchHistoryItem({ match_id: validMatchId, ...raw }, playerId);
  const rawDemoUrls = Array.isArray(raw?.demo_url)
    ? raw.demo_url.map((u) => String(u || '').trim()).filter(Boolean)
    : typeof raw?.demo_url === 'string' && raw.demo_url.trim()
      ? [raw.demo_url.trim()]
      : [];

  const validDemoUrls = [];
  const rejectedDemoUrls = [];
  for (const candidate of rawDemoUrls) {
    try {
      const checked = await validateFaceitDemoDownloadUrl(candidate, { skipDnsLookup, locale });
      validDemoUrls.push(checked);
    } catch (err) {
      rejectedDemoUrls.push({
        url: candidate,
        reason: err?.message || 'Blocked FACEIT CDN URL',
      });
    }
  }

  return {
    ...base,
    validDemoUrls,
    rejectedDemoUrls,
  };
}

/**
 * SSRF-safe signed demo URL exchange via POST /download/v2/demos/download.
 * Validates both input resourceUrl and returned download_url against FACEIT CDN allowlist.
 */
export async function exchangeFaceitSignedDemoUrl(
  resourceUrl,
  {
    apiKey = getFaceitApiKey(),
    fetchFn = globalThis.fetch,
    skipDnsLookup = false,
    timeoutMs = DEFAULT_FACEIT_TIMEOUT_MS,
    locale = 'fa',
  } = {}
) {
  const isEn = normalizeServerLocale(locale) === 'en';
  const checkedResource = await validateFaceitDemoDownloadUrl(resourceUrl, { skipDnsLookup, locale });
  const raw = await faceitApiRequest(FACEIT_DOWNLOAD_V2_URL, {
    method: 'POST',
    body: { resource_url: checkedResource.url },
    apiKey,
    fetchFn,
    skipDnsLookup,
    timeoutMs,
    locale,
  });

  const signedRaw = String(raw?.payload?.download_url || raw?.download_url || '').trim();
  if (!signedRaw) {
    const err = createError(
      isEn ? 'FACEIT did not return a signed download URL for this demo.' : 'فِیس‌ایت لینک دانلود امضاشده‌ای برای این دمو برنگرداند.',
      404
    );
    err.code = 'DEMO_EXPIRED';
    throw err;
  }

  return validateFaceitDemoDownloadUrl(signedRaw, { skipDnsLookup, locale });
}

/**
 * Probes a validated FACEIT CDN demo URL with full hop-by-hop redirect SSRF validation.
 */
export async function probeFaceitDemoUrl(
  initialUrl,
  {
    fetchFn = globalThis.fetch,
    signal = null,
    skipDnsLookup = false,
    timeoutMs = DEFAULT_FACEIT_TIMEOUT_MS,
    locale = 'fa',
  } = {}
) {
  const isEn = normalizeServerLocale(locale) === 'en';
  if (typeof fetchFn !== 'function') {
    throw createError(
      isEn ? 'HTTP client unavailable for FACEIT demo probe.' : 'سرویس بررسی لینک دموی FACEIT در دسترس نیست.',
      503
    );
  }

  let currentUrl = String(initialUrl || '').trim();
  const timeoutSignal = signal || AbortSignal.timeout(Math.max(1500, Math.min(20_000, Number(timeoutMs) || DEFAULT_FACEIT_TIMEOUT_MS)));

  for (let hop = 0; hop <= DEMO_URL_MAX_REDIRECTS; hop += 1) {
    const validated = await validateFaceitDemoDownloadUrl(currentUrl, { skipDnsLookup, locale });
    currentUrl = validated.url;

    const sendProbe = async (method, extraHeaders = {}) =>
      fetchFn(currentUrl, {
        method,
        redirect: 'manual',
        signal: timeoutSignal,
        headers: {
          'User-Agent': 'MatchMindCS2-AutoSync/4.0',
          Accept: 'application/octet-stream, application/gzip, application/x-bzip2, */*',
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
        code: 'FACEIT_CDN_UNAVAILABLE',
        httpStatus: 0,
        url: currentUrl,
        error: redactFaceitSecrets(err?.message || 'FACEIT CDN connection failed'),
      };
    }

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers?.get?.('location');
      try { await res.body?.cancel(); } catch {}
      if (!loc || hop >= DEMO_URL_MAX_REDIRECTS) {
        return {
          ok: false,
          status: 'upstream_error',
          code: 'FACEIT_REDIRECT_ERROR',
          httpStatus: res.status,
          url: currentUrl,
          error: isEn
            ? 'FACEIT CDN returned too many or invalid redirects.'
            : 'تغییر مسیر سرور دانلود FACEIT بیش از حد یا نامعتبر بود.',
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
          ? 'FACEIT demo file has expired or been removed from CDN storage.'
          : 'فایل دموی این بازی در سرورهای FACEIT منقضی یا حذف شده است.',
      };
    }

    if (res.status === 401 || res.status === 403) {
      try { await res.body?.cancel(); } catch {}
      return {
        ok: false,
        status: 'signed_url_required',
        code: 'FACEIT_SIGNED_URL_REQUIRED',
        httpStatus: res.status,
        url: currentUrl,
        error: isEn
          ? 'FACEIT CDN rejected unsigned demo fetch; Downloads API signed URL required.'
          : 'دریافت مستقیم این دمو نیازمند لینک امضاشدهٔ FACEIT Downloads API است.',
      };
    }

    if (!res.ok && res.status !== 206) {
      try { await res.body?.cancel(); } catch {}
      return {
        ok: false,
        status: 'upstream_error',
        code: 'FACEIT_CDN_UNAVAILABLE',
        httpStatus: Number(res.status || 502),
        url: currentUrl,
        error: isEn
          ? `FACEIT CDN returned HTTP ${res.status || 502}.`
          : `سرور CDN فِیس‌ایت کد خطای ${res.status || 502} برگرداند.`,
      };
    }

    const ct = String(res.headers?.get?.('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json') || ct.includes('text/xml')) {
      try { await res.body?.cancel(); } catch {}
      return {
        ok: false,
        status: 'demo_expired',
        code: 'DEMO_EXPIRED',
        httpStatus: res.status,
        url: currentUrl,
        error: isEn
          ? 'FACEIT demo link returned a web/JSON error page instead of a demo archive.'
          : 'لینک دموی FACEIT به جای فایل دمو صفحهٔ متنی/خطا برگرداند (احتمالاً دمو منقضی شده است).',
      };
    }

    if (usedRangeGet && res.body) {
      const head = await readLeadingBytesSafe(res, 16);
      if (head.length > 0) {
        if (validated.compression === 'gz') {
          if (!isGzipMagic(head)) {
            return {
              ok: false,
              status: 'demo_expired',
              code: 'DEMO_EXPIRED',
              httpStatus: res.status,
              url: currentUrl,
              error: isEn ? 'FACEIT .dem.gz archive header is invalid (demo expired).' : 'هدر فایل .dem.gz فِیس‌ایت نامعتبر است.',
            };
          }
        } else {
          const magic = inspectDemoMagicHeader(head, validated.compression === 'bz2', locale);
          if (!magic.ok) {
            return {
              ok: false,
              status: 'demo_expired',
              code: 'DEMO_EXPIRED',
              httpStatus: res.status,
              url: currentUrl,
              error: magic.error,
            };
          }
        }
      }
    } else {
      try { await res.body?.cancel(); } catch {}
    }

    const len = Number(res.headers?.get?.('content-length') || 0);
    return {
      ok: true,
      status: 'available',
      code: 'DEMO_AVAILABLE',
      httpStatus: res.status,
      url: currentUrl,
      compression: validated.compression,
      fileName: validated.fileName,
      contentLength: Number.isFinite(len) && len > 0 ? len : 0,
    };
  }

  return {
    ok: false,
    status: 'upstream_error',
    code: 'FACEIT_CDN_UNAVAILABLE',
    httpStatus: 502,
    url: currentUrl,
    error: isEn ? 'Failed to probe FACEIT CDN demo URL.' : 'بررسی لینک دانلود دموی FACEIT ناموفق بود.',
  };
}

/**
 * Full safe match resolution flow for a FACEIT match_id:
 * 1) Checks duplicate index by externalMatchKey (`faceit:<matchId>`) FIRST with zero HTTP calls.
 * 2) Fetches match metadata & validates demo_url list against strict FACEIT CDN allowlist.
 * 3) Optionally exchanges signed download URL and probes reachability (preserving scoreboard on `demo_expired`).
 */
export async function resolveFaceitMatchDemoUrl(
  matchId,
  {
    playerId = '',
    existingMatches = [],
    dedupIndex = null,
    useSignedDownloadApi = false,
    probeCdn = true,
    apiKey = getFaceitApiKey(),
    fetchFn = globalThis.fetch,
    skipDnsLookup = false,
    timeoutMs = DEFAULT_FACEIT_TIMEOUT_MS,
    locale = 'fa',
  } = {}
) {
  const isEn = normalizeServerLocale(locale) === 'en';
  const validMatchId = validateFaceitMatchId(matchId, locale);
  const externalMatchKey = `faceit:${validMatchId}`;
  const idx = dedupIndex || buildMatchDeduplicationIndex(existingMatches);

  const dup = findDuplicateMatchInIndex({ externalMatchKey }, idx);
  if (dup.isDuplicate) {
    return {
      ok: true,
      status: 'duplicate_skipped',
      code: 'ALREADY_PROCESSED',
      matchId: validMatchId,
      externalMatchKey,
      existingMatchId: String(dup.existingMatch?.id || ''),
      downloadUrl: '',
      matchSummary: null,
    };
  }

  const details = await fetchFaceitMatchDetails(validMatchId, {
    playerId,
    apiKey,
    fetchFn,
    skipDnsLookup,
    timeoutMs,
    locale,
  });

  if (!details.validDemoUrls.length) {
    return {
      ok: false,
      status: 'demo_expired',
      code: 'DEMO_EXPIRED',
      matchId: validMatchId,
      externalMatchKey,
      downloadUrl: '',
      matchSummary: details,
      error: isEn
        ? 'No valid FACEIT demo URL is available for this match (demo expired or blocked URL).'
        : 'لینک معتبر دانلود دمو برای این مچ FACEIT در دسترس نیست (دمو منقضی شده یا نامعتبر است).',
    };
  }

  for (const candidate of details.validDemoUrls) {
    let target = candidate;
    if (useSignedDownloadApi) {
      target = await exchangeFaceitSignedDemoUrl(candidate.url, {
        apiKey,
        fetchFn,
        skipDnsLookup,
        timeoutMs,
        locale,
      });
    }

    if (!probeCdn) {
      return {
        ok: true,
        status: 'available',
        code: 'DEMO_AVAILABLE',
        matchId: validMatchId,
        externalMatchKey,
        downloadUrl: target.url,
        compression: target.compression,
        matchSummary: details,
      };
    }

    const probe = await probeFaceitDemoUrl(target.url, {
      fetchFn,
      skipDnsLookup,
      timeoutMs,
      locale,
    });
    if (probe.ok) {
      return {
        ok: true,
        status: 'available',
        code: 'DEMO_AVAILABLE',
        matchId: validMatchId,
        externalMatchKey,
        downloadUrl: probe.url,
        compression: probe.compression,
        contentLength: probe.contentLength,
        matchSummary: details,
      };
    }

    if (probe.status === 'signed_url_required' && !useSignedDownloadApi) {
      try {
        const signed = await exchangeFaceitSignedDemoUrl(candidate.url, {
          apiKey,
          fetchFn,
          skipDnsLookup,
          timeoutMs,
          locale,
        });
        const signedProbe = await probeFaceitDemoUrl(signed.url, {
          fetchFn,
          skipDnsLookup,
          timeoutMs,
          locale,
        });
        if (signedProbe.ok) {
          return {
            ok: true,
            status: 'available',
            code: 'DEMO_AVAILABLE',
            matchId: validMatchId,
            externalMatchKey,
            downloadUrl: signedProbe.url,
            compression: signedProbe.compression,
            contentLength: signedProbe.contentLength,
            matchSummary: details,
          };
        }
      } catch {}
    }

    if (probe.status === 'demo_expired') {
      return {
        ok: false,
        status: 'demo_expired',
        code: 'DEMO_EXPIRED',
        matchId: validMatchId,
        externalMatchKey,
        downloadUrl: '',
        matchSummary: details,
        error: probe.error,
      };
    }
  }

  return {
    ok: false,
    status: 'upstream_error',
    code: 'FACEIT_CDN_UNAVAILABLE',
    matchId: validMatchId,
    externalMatchKey,
    downloadUrl: '',
    matchSummary: details,
    error: isEn
      ? 'FACEIT demo could not be retrieved right now; scoreboard summary preserved.'
      : 'دریافت فایل دموی FACEIT در حال حاضر ممکن نشد؛ خلاصهٔ امتیازی مچ حفظ شد.',
  };
}
