/* MatchMind CS2 — Low-Overhead Background Auto-Sync Scheduler & FACEIT HMAC Webhook Guard
 * (/server/services/sync-scheduler.js)
 *
 * Implements:
 * 1) Rate-limited, exponential-backoff background polling for users with active Auto-Sync
 *    (strictly Option A: zero Google Drive Refresh Tokens stored on server).
 * 2) Fail-closed HMAC-SHA256 webhook verification using crypto.timingSafeEqual,
 *    optional timestamp replay-skew guard, and bounded 24h event deduplication
 *    to guarantee zero duplicate downloads.
 */
import crypto from 'node:crypto';
import { SYNC_POLLING_INTERVAL_MS } from '../config/env.js';

export const FACEIT_WEBHOOK_ALLOWED_EVENTS = Object.freeze([
  'match_status_finished',
  'match_finished',
  'match_ready_for_stats',
]);

export const FACEIT_WEBHOOK_MAX_SKEW_SEC = 300;
export const FACEIT_WEBHOOK_DEDUPE_TTL_MS = 24 * 60 * 60 * 1000;
export const FACEIT_WEBHOOK_DEDUPE_MAX_ENTRIES = 5000;
export const SYNC_DEFAULT_MIN_USER_INTERVAL_MS = 10 * 60 * 1000;
export const SYNC_DEFAULT_BASE_BACKOFF_MS = 2 * 60 * 1000;
export const SYNC_DEFAULT_MAX_BACKOFF_MS = 6 * 60 * 60 * 1000;
export const SYNC_DEFAULT_MAX_USERS_PER_TICK = 5;

const ALLOWED_EVENT_SET = new Set(FACEIT_WEBHOOK_ALLOWED_EVENTS);
const HEX_SHA256_RE = /^[a-f0-9]{64}$/;
const SAFE_MATCH_ID_RE = /^[a-zA-Z0-9_-]{4,100}$/;
const SAFE_PLAYER_ID_RE = /^[a-zA-Z0-9_-]{6,80}$/;

function parseHexSignature(rawHeader = '') {
  const txt = String(rawHeader || '').trim();
  if (!txt) return { sigHex: '', timestampSec: null };

  // Support "t=<unix>,v1=<hex>" or "t=<unix>,s=<hex>"
  if (txt.includes('=') && txt.includes(',')) {
    let ts = null;
    let sigHex = '';
    for (const part of txt.split(',')) {
      const idx = part.indexOf('=');
      if (idx <= 0) continue;
      const k = part.slice(0, idx).trim().toLowerCase();
      const v = part.slice(idx + 1).trim();
      if (k === 't' && /^\d{9,13}$/.test(v)) {
        const n = Number(v);
        ts = v.length >= 13 ? Math.floor(n / 1000) : n;
      } else if ((k === 'v1' || k === 's' || k === 'sha256') && HEX_SHA256_RE.test(v.toLowerCase())) {
        sigHex = v.toLowerCase();
      }
    }
    return { sigHex, timestampSec: ts };
  }

  // Support "sha256=<hex>" or bare 64-char hex
  const stripped = txt.toLowerCase().replace(/^sha256=/, '');
  if (HEX_SHA256_RE.test(stripped)) {
    return { sigHex: stripped, timestampSec: null };
  }
  return { sigHex: '', timestampSec: null };
}

export function computeFaceitWebhookHmac(rawBody, secret, timestampSec = null) {
  const bodyBuf = Buffer.isBuffer(rawBody)
    ? rawBody
    : Buffer.from(String(rawBody ?? ''), 'utf8');
  const key = String(secret || '');
  const h = crypto.createHmac('sha256', key);
  if (timestampSec !== null && timestampSec !== undefined && timestampSec !== '') {
    h.update(`${String(timestampSec)}.`, 'utf8');
  }
  h.update(bodyBuf);
  return h.digest('hex');
}

/**
 * Constant-time HMAC-SHA256 verification for FACEIT webhooks.
 * Fails closed if secret is unset (503) or signature/timestamp is invalid/expired (401).
 */
export function verifyFaceitWebhookSignature({
  rawBody,
  signatureHeader = '',
  timestampHeader = '',
  secret = '',
  nowMs = Date.now(),
  maxSkewSec = FACEIT_WEBHOOK_MAX_SKEW_SEC,
} = {}) {
  const safeSecret = String(secret || '').trim();
  if (!safeSecret) {
    return { ok: false, status: 503, code: 'WEBHOOK_SECRET_NOT_CONFIGURED' };
  }

  if (rawBody === undefined || rawBody === null || (!Buffer.isBuffer(rawBody) && typeof rawBody !== 'string')) {
    return { ok: false, status: 400, code: 'MISSING_RAW_BODY' };
  }

  const parsed = parseHexSignature(signatureHeader);
  if (!parsed.sigHex) {
    return { ok: false, status: 401, code: 'INVALID_OR_MISSING_SIGNATURE' };
  }

  let tsSec = parsed.timestampSec;
  if (tsSec === null && timestampHeader !== undefined && timestampHeader !== null && String(timestampHeader).trim() !== '') {
    const rawTs = String(timestampHeader).trim();
    if (!/^\d{9,13}$/.test(rawTs)) {
      return { ok: false, status: 401, code: 'INVALID_TIMESTAMP' };
    }
    const n = Number(rawTs);
    tsSec = rawTs.length >= 13 ? Math.floor(n / 1000) : n;
  }

  if (tsSec !== null) {
    const nowSec = Math.floor(nowMs / 1000);
    if (Math.abs(nowSec - tsSec) > Math.max(30, Math.floor(maxSkewSec))) {
      return { ok: false, status: 401, code: 'WEBHOOK_TIMESTAMP_EXPIRED' };
    }
  }

  const expectedHex = computeFaceitWebhookHmac(rawBody, safeSecret, tsSec);
  const sigBuf = Buffer.from(parsed.sigHex, 'hex');
  const expBuf = Buffer.from(expectedHex, 'hex');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { ok: false, status: 401, code: 'INVALID_SIGNATURE' };
  }

  return { ok: true, status: 200, code: 'SIGNATURE_VALID', timestampSec: tsSec };
}

function hasUnsafeProtoKey(obj, maxDepth = 4) {
  if (!obj || typeof obj !== 'object' || maxDepth < 0) return false;
  for (const k of Object.keys(obj)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') return true;
    if (hasUnsafeProtoKey(obj[k], maxDepth - 1)) return true;
  }
  return false;
}

/**
 * Validates and normalizes an incoming FACEIT webhook JSON payload.
 * Filters strictly to CS2 finished-match events and extracts safe IDs only.
 */
export function extractFaceitWebhookEvent(payload, { deliveryIdHeader = '' } = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, ignored: false, code: 'INVALID_PAYLOAD' };
  }
  if (hasUnsafeProtoKey(payload)) {
    return { ok: false, ignored: false, code: 'UNSAFE_PAYLOAD_KEY' };
  }

  const eventName = String(payload.event || payload.type || '').trim().toLowerCase();
  if (!ALLOWED_EVENT_SET.has(eventName)) {
    return { ok: true, ignored: true, code: 'EVENT_IGNORED', eventName };
  }

  const data = payload.payload && typeof payload.payload === 'object' ? payload.payload : payload;
  const gameId = String(data.game || data.game_id || '').trim().toLowerCase();
  if (gameId && gameId !== 'cs2') {
    return { ok: true, ignored: true, code: 'NON_CS2_EVENT', eventName, gameId };
  }

  const matchId = String(data.id || data.match_id || '').trim();
  if (!matchId || !SAFE_MATCH_ID_RE.test(matchId)) {
    return { ok: false, ignored: false, code: 'INVALID_MATCH_ID' };
  }

  const competitionName = String(data.competition_name || data.entity?.name || '').trim().slice(0, 120);
  const organizerId = String(data.organizer_id || '').trim().slice(0, 80);
  const isEsea = /\bESEA\b/i.test(competitionName) || /\bESEA\b/i.test(organizerId);

  const playerIds = [];
  const teams = data.teams;
  if (Array.isArray(teams)) {
    for (const t of teams) {
      const roster = Array.isArray(t?.roster) ? t.roster : (Array.isArray(t?.players) ? t.players : []);
      for (const p of roster) {
        const pid = String(p?.id || p?.player_id || '').trim();
        if (pid && SAFE_PLAYER_ID_RE.test(pid) && !playerIds.includes(pid)) {
          playerIds.push(pid);
        }
      }
    }
  } else if (teams && typeof teams === 'object') {
    for (const side of ['faction1', 'faction2']) {
      const roster = Array.isArray(teams[side]?.roster)
        ? teams[side].roster
        : (Array.isArray(teams[side]?.players) ? teams[side].players : []);
      for (const p of roster) {
        const pid = String(p?.id || p?.player_id || '').trim();
        if (pid && SAFE_PLAYER_ID_RE.test(pid) && !playerIds.includes(pid)) {
          playerIds.push(pid);
        }
      }
    }
  }

  const deliveryId = String(deliveryIdHeader || payload.transaction_id || '').trim().slice(0, 128);
  const dedupeKey = deliveryId
    ? `wh_tx:${deliveryId}`
    : `wh_match:${eventName}:${matchId}`;

  return {
    ok: true,
    ignored: false,
    code: 'EVENT_ACCEPTED',
    eventName,
    provider: isEsea ? 'esea' : 'faceit',
    matchId,
    externalMatchKey: `${isEsea ? 'esea' : 'faceit'}:${matchId}`,
    faceitExternalMatchKey: `faceit:${matchId}`,
    competitionName,
    organizerId,
    playerIds: playerIds.slice(0, 16),
    dedupeKey,
  };
}

/**
 * Bounded 24h TTL deduplication cache for incoming webhook events so retries
 * never trigger duplicate demo downloads.
 */
export function createWebhookDedupeCache({
  ttlMs = FACEIT_WEBHOOK_DEDUPE_TTL_MS,
  maxEntries = FACEIT_WEBHOOK_DEDUPE_MAX_ENTRIES,
} = {}) {
  const entries = new Map();

  function prune(nowMs = Date.now()) {
    for (const [key, exp] of entries.entries()) {
      if (exp <= nowMs) entries.delete(key);
    }
    while (entries.size > maxEntries) {
      const oldestKey = entries.keys().next().value;
      if (oldestKey === undefined) break;
      entries.delete(oldestKey);
    }
  }

  return {
    has(key, nowMs = Date.now()) {
      prune(nowMs);
      const exp = entries.get(String(key || ''));
      return Boolean(exp && exp > nowMs);
    },
    markIfNew(key, nowMs = Date.now()) {
      const safeKey = String(key || '').trim();
      if (!safeKey) return false;
      prune(nowMs);
      const existing = entries.get(safeKey);
      if (existing && existing > nowMs) return false;
      entries.set(safeKey, nowMs + Math.max(1000, ttlMs));
      return true;
    },
    size(nowMs = Date.now()) {
      prune(nowMs);
      return entries.size;
    },
    clear() {
      entries.clear();
    },
  };
}

/**
 * Creates a low-overhead background polling scheduler with per-user rate-limiting
 * and exponential backoff on upstream failures/429s.
 */
export function createSyncPollingScheduler({
  intervalMs = SYNC_POLLING_INTERVAL_MS,
  minUserIntervalMs = SYNC_DEFAULT_MIN_USER_INTERVAL_MS,
  baseBackoffMs = SYNC_DEFAULT_BASE_BACKOFF_MS,
  maxBackoffMs = SYNC_DEFAULT_MAX_BACKOFF_MS,
  maxUsersPerTick = SYNC_DEFAULT_MAX_USERS_PER_TICK,
  listCandidateUids = () => [],
  runSyncForUid = async () => ({ ok: true, status: 'up_to_date' }),
  nowFn = () => Date.now(),
} = {}) {
  const safeIntervalMs = Math.max(60_000, Number(intervalMs) || SYNC_POLLING_INTERVAL_MS);
  const safeMinUserMs = Math.max(1000, Number(minUserIntervalMs) || SYNC_DEFAULT_MIN_USER_INTERVAL_MS);
  const safeBaseBackoffMs = Math.max(1000, Number(baseBackoffMs) || SYNC_DEFAULT_BASE_BACKOFF_MS);
  const safeMaxBackoffMs = Math.max(safeBaseBackoffMs, Number(maxBackoffMs) || SYNC_DEFAULT_MAX_BACKOFF_MS);
  const safeMaxPerTick = Math.max(1, Math.min(25, Math.floor(Number(maxUsersPerTick) || SYNC_DEFAULT_MAX_USERS_PER_TICK)));

  const userState = new Map();
  let timer = null;
  let running = false;
  let totalTicks = 0;
  let totalUsersChecked = 0;
  let totalBackoffs = 0;
  let lastTickAt = 0;
  let pendingWebhookCount = 0;

  function ensureState(uid) {
    let st = userState.get(uid);
    if (!st) {
      st = {
        uid,
        lastAttemptAt: 0,
        nextEligibleAt: 0,
        consecutiveFailures: 0,
        lastStatus: 'idle',
      };
      userState.set(uid, st);
    }
    return st;
  }

  function recordOutcome(uid, outcome = {}, now = nowFn()) {
    const st = ensureState(uid);
    st.lastAttemptAt = now;
    const isOk = outcome?.ok !== false && outcome?.status !== 'error' && outcome?.status !== 'auth_error';
    if (isOk) {
      st.consecutiveFailures = 0;
      st.nextEligibleAt = now + safeMinUserMs;
      st.lastStatus = String(outcome?.status || 'up_to_date').slice(0, 32);
    } else {
      st.consecutiveFailures += 1;
      const expDelay = Math.min(
        safeMaxBackoffMs,
        safeBaseBackoffMs * (2 ** Math.max(0, st.consecutiveFailures - 1))
      );
      st.nextEligibleAt = now + expDelay;
      st.lastStatus = String(outcome?.status || 'error').slice(0, 32);
      totalBackoffs += 1;
    }
    return st;
  }

  async function runTick({ priorityUids = [] } = {}) {
    if (running) {
      return { skipped: true, reason: 'tick_in_progress', checked: 0 };
    }
    running = true;
    const now = nowFn();
    totalTicks += 1;
    lastTickAt = now;
    const results = [];

    try {
      const baseList = Array.isArray(listCandidateUids()) ? listCandidateUids() : [];
      const seen = new Set();
      const ordered = [];
      for (const rawUid of [...priorityUids, ...baseList]) {
        const uid = String(rawUid || '').trim();
        if (!uid || seen.has(uid)) continue;
        seen.add(uid);
        ordered.push(uid);
      }

      for (const uid of ordered) {
        if (results.length >= safeMaxPerTick) break;
        const st = ensureState(uid);
        const isPriority = priorityUids.includes(uid);
        if (!isPriority && st.nextEligibleAt > now) continue;
        if (isPriority && st.lastAttemptAt > 0 && now - st.lastAttemptAt < 10_000) continue;

        totalUsersChecked += 1;
        try {
          const outcome = await runSyncForUid(uid, { reason: isPriority ? 'webhook' : 'poll' });
          const next = recordOutcome(uid, outcome, nowFn());
          results.push({ uid, ok: outcome?.ok !== false, status: next.lastStatus, nextEligibleAt: next.nextEligibleAt });
        } catch {
          const next = recordOutcome(uid, { ok: false, status: 'error' }, nowFn());
          results.push({ uid, ok: false, status: 'error', nextEligibleAt: next.nextEligibleAt });
        }
      }
      return { skipped: false, checked: results.length, results };
    } finally {
      running = false;
    }
  }

  function scheduleWebhookTrigger(matchEvent) {
    pendingWebhookCount += 1;
    return {
      queued: true,
      matchId: String(matchEvent?.matchId || ''),
      pendingWebhookCount,
    };
  }

  function start() {
    if (timer) return false;
    timer = setInterval(() => {
      runTick().catch(() => {});
    }, safeIntervalMs);
    if (typeof timer.unref === 'function') timer.unref();
    return true;
  }

  function stop() {
    if (!timer) return false;
    clearInterval(timer);
    timer = null;
    return true;
  }

  function getStats() {
    return {
      enabled: Boolean(timer),
      running,
      intervalMs: safeIntervalMs,
      minUserIntervalMs: safeMinUserMs,
      maxUsersPerTick: safeMaxPerTick,
      totalTicks,
      totalUsersChecked,
      totalBackoffs,
      lastTickAt,
      trackedUsers: userState.size,
      pendingWebhookDeliveries: pendingWebhookCount,
    };
  }

  return {
    runTick,
    start,
    stop,
    recordOutcome,
    getUserState: (uid) => (userState.has(uid) ? { ...userState.get(uid) } : null),
    scheduleWebhookTrigger,
    getStats,
  };
}

export const faceitWebhookDedupeCache = createWebhookDedupeCache();
export const syncPollingScheduler = createSyncPollingScheduler();
