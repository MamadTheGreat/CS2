import { MAX_RATE_BUCKET_KEYS } from '../config/env.js';
import { DEFAULT_SERVER_LOCALE, resolveRequestLocale, tServer } from '../locales/registry.js';
import { createError } from './security-headers.js';

export const authRateBuckets = new Map();
export const publicRateBuckets = new Map();
export const steamResolveRateMap = new Map();
export const toolsRateBuckets = new Map();
export const aiRateBuckets = new Map();

export function resolveClientIpKey(req) {
  const trustedIp = String(req?.ip || '').trim();
  if (trustedIp) return trustedIp.slice(0, 64);
  const socketIp = String(req?.socket?.remoteAddress || '').trim();
  if (socketIp) return socketIp.slice(0, 64);
  return 'anon';
}

export function pruneRateBucketMap(map, windowMs, now = Date.now()) {
  if (!map || map.size < 2000) return;
  for (const [k, list] of map.entries()) {
    const alive = (Array.isArray(list) ? list : []).filter((ts) => now - ts < windowMs);
    if (alive.length === 0) map.delete(k);
    else map.set(k, alive);
  }
  if (map.size > MAX_RATE_BUCKET_KEYS) {
    const overflow = map.size - MAX_RATE_BUCKET_KEYS;
    let removed = 0;
    for (const k of map.keys()) {
      map.delete(k);
      removed += 1;
      if (removed >= overflow) break;
    }
  }
}

export function checkPublicRouteRateLimit(req, { bucket = 'public', maxCount = 90, windowMs = 60_000, userKey = '' } = {}) {
  const ip = resolveClientIpKey(req);
  const now = Date.now();
  pruneRateBucketMap(publicRateBuckets, windowMs, now);
  const keys = [`${bucket}:ip:${ip}`];
  const safeUser = String(userKey || '').trim().slice(0, 128);
  if (safeUser) keys.push(`${bucket}:u:${safeUser}`);
  for (const key of keys) {
    const prev = (publicRateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (prev.length >= maxCount) {
      const oldest = prev[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
      const isEn = resolveRequestLocale(req) === 'en';
      const err = createError(
        isEn
          ? `Too many requests. Please wait ${retryAfterSec}s and try again.`
          : `تعداد درخواست‌ها بیش از حد مجاز است. لطفاً ${retryAfterSec} ثانیه صبر کرده و دوباره تلاش کنید.`,
        429
      );
      err.code = 'RATE_LIMIT_EXCEEDED';
      err.retryAfterSec = retryAfterSec;
      throw err;
    }
    prev.push(now);
    publicRateBuckets.set(key, prev);
  }
}

export function checkAuthRateLimit(req) {
  const key = resolveClientIpKey(req);
  const now = Date.now();
  pruneRateBucketMap(authRateBuckets, 60_000, now);
  const prev = (authRateBuckets.get(key) || []).filter((ts) => now - ts < 60_000);
  if (prev.length >= 20) {
    const err = createError(tServer(resolveRequestLocale(req), 'authRateLimit'), 429);
    err.code = 'RATE_LIMIT_EXCEEDED';
    err.retryAfterSec = 30;
    throw err;
  }
  prev.push(now);
  authRateBuckets.set(key, prev);
}

export function checkSteamResolveRateLimit(req, locale = DEFAULT_SERVER_LOCALE) {
  const key = resolveClientIpKey(req);
  const now = Date.now();
  const winMs = 60_000;
  const maxReqs = 12;
  pruneRateBucketMap(steamResolveRateMap, winMs, now);
  const list = (steamResolveRateMap.get(key) || []).filter((ts) => now - ts < winMs);
  if (list.length >= maxReqs) {
    const err = createError(
      locale === 'fa'
        ? 'تعداد درخواست بررسی لینک استیم بیش از حد مجاز است؛ کمی صبر کنید.'
        : 'Too many Steam profile lookup requests. Please wait a moment.',
      429
    );
    err.code = 'RATE_LIMIT_EXCEEDED';
    err.retryAfterSec = Math.max(1, Math.ceil((winMs - (now - (list[0] || now))) / 1000));
    throw err;
  }
  list.push(now);
  steamResolveRateMap.set(key, list);
}

export function checkToolsRateLimit(req, ownerKey, kind = 'ocr', maxCount = 15, windowMs = 60_000) {
  const ip = resolveClientIpKey(req);
  const bucketKey = `${kind}:${ownerKey || ip}:${ip}`;
  const now = Date.now();
  pruneRateBucketMap(toolsRateBuckets, windowMs, now);
  const prev = (toolsRateBuckets.get(bucketKey) || []).filter((ts) => now - ts < windowMs);
  if (prev.length >= maxCount) {
    const err = createError(tServer(resolveRequestLocale(req), 'rateLimitTools'), 429);
    err.code = 'RATE_LIMIT_EXCEEDED';
    err.retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - (prev[0] || now))) / 1000));
    throw err;
  }
  prev.push(now);
  toolsRateBuckets.set(bucketKey, prev);
}

export function checkAiRateLimit(req, locale = '') {
  const key = resolveClientIpKey(req);
  const now = Date.now();
  pruneRateBucketMap(aiRateBuckets, 60_000, now);
  const prev = (aiRateBuckets.get(key) || []).filter((ts) => now - ts < 60_000);
  if (prev.length >= 24) {
    const err = createError(tServer(locale || resolveRequestLocale(req), 'rateLimitAi'), 429);
    err.code = 'RATE_LIMIT_EXCEEDED';
    err.retryAfterSec = Math.max(1, Math.ceil((60_000 - (now - (prev[0] || now))) / 1000));
    throw err;
  }
  prev.push(now);
  aiRateBuckets.set(key, prev);
}

export function createGlobalApiRateLimiter({ bucket = 'api_global', maxCount = 180, windowMs = 60_000 } = {}) {
  return (req, res, next) => {
    try {
      checkPublicRouteRateLimit(req, { bucket, maxCount, windowMs });
      next();
    } catch (err) {
      next(err);
    }
  };
}
