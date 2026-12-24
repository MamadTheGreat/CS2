/* MatchMind CS2 Unified Queue Adapter (/server/services/queue-adapter.js)
 * Provides a single interface (enqueue, cancel, getStatus, getStats) for:
 *   - MemoryQueueAdapter (default, zero external dependencies)
 *   - RedisQueueAdapter (ready skeleton activated with QUEUE_DRIVER=redis)
 * Supports APP_ROLE=all|web|worker without exposing credentials in logs or stats.
 */

import {
  DEMO_MAX_CONCURRENT_JOBS,
  DEMO_MAX_QUEUED_JOBS,
  QUEUE_DRIVER,
  REDIS_URL,
  APP_ROLE,
  normalizeQueueDriver,
  normalizeAppRole,
  shouldRunQueueWorker,
} from '../config/env.js';
import { normalizeServerLocale } from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';

export const QUEUE_DRIVERS = Object.freeze({
  MEMORY: 'memory',
  REDIS: 'redis',
});

export const APP_ROLES = Object.freeze({
  ALL: 'all',
  WEB: 'web',
  WORKER: 'worker',
});

export const DEFAULT_QUEUE_NAME = 'matchmind:demo:jobs';

export function sanitizeRedisUrlForLog(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol !== 'redis:' && u.protocol !== 'rediss:') return '[invalid-redis-url]';
    if (u.password) u.password = '***';
    if (u.username) u.username = '***';
    return u.toString();
  } catch {
    return '[invalid-redis-url]';
  }
}

export function isValidRedisUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return false;
  try {
    const u = new URL(s);
    return u.protocol === 'redis:' || u.protocol === 'rediss:';
  } catch {
    return false;
  }
}

function buildQueueFullError(locale = 'fa') {
  const isEn = normalizeServerLocale(locale) === 'en';
  const err = createError(
    isEn
      ? 'Demo processing queue is currently full. Please try again in a few minutes.'
      : 'صف پردازش دمو در حال حاضر پر است. لطفاً چند دقیقه دیگر دوباره تلاش کنید.',
    503
  );
  err.code = 'DEMO_QUEUE_FULL';
  err.retryAfterSec = 30;
  return err;
}

function buildRedisUnavailableError(locale = 'fa', reason = '') {
  const isEn = normalizeServerLocale(locale) === 'en';
  const err = createError(
    isEn
      ? 'Redis queue driver is not connected or configured on this server.'
      : 'درایور صف Redis روی این سرور پیکربندی یا متصل نشده است.',
    503
  );
  err.code = 'REDIS_QUEUE_UNAVAILABLE';
  err.retryAfterSec = 15;
  if (reason) err.reason = String(reason);
  return err;
}

export function assertValidQueueAdapter(adapter) {
  if (!adapter || typeof adapter !== 'object') {
    throw new TypeError('Queue adapter must be a non-null object.');
  }
  for (const fn of ['enqueue', 'cancel', 'getStatus', 'getStats']) {
    if (typeof adapter[fn] !== 'function') {
      throw new TypeError(`Queue adapter is missing required method: ${fn}`);
    }
  }
  return adapter;
}

export function createMemoryQueueAdapter({
  maxConcurrent = DEMO_MAX_CONCURRENT_JOBS,
  maxQueued = DEMO_MAX_QUEUED_JOBS,
  appRole = APP_ROLE,
  handlers = {},
} = {}) {
  const safeMaxConcurrent = Math.max(1, Math.min(32, Math.floor(Number(maxConcurrent) || 2)));
  const safeMaxQueued = Math.max(1, Math.min(256, Math.floor(Number(maxQueued) || 6)));
  const role = normalizeAppRole(appRole);

  const queue = [];
  const statusIndex = new Map();
  let active = 0;

  const currentHandlers = {
    updateJobProgress: () => {},
    persistDemoJobMeta: async () => {},
    processDemoJobInBackground: async () => {
      throw createError('Demo job processor is not registered.', 500);
    },
  };

  function configureHandlers(next = {}) {
    if (typeof next.updateJobProgress === 'function') {
      currentHandlers.updateJobProgress = next.updateJobProgress;
    }
    if (typeof next.persistDemoJobMeta === 'function') {
      currentHandlers.persistDemoJobMeta = next.persistDemoJobMeta;
    }
    if (typeof next.processDemoJobInBackground === 'function') {
      currentHandlers.processDemoJobInBackground = next.processDemoJobInBackground;
    }
  }

  configureHandlers(handlers);

  function getStats() {
    return {
      driver: QUEUE_DRIVERS.MEMORY,
      appRole: role,
      workerEnabled: shouldRunQueueWorker(role),
      active,
      queued: queue.length,
      maxConcurrent: safeMaxConcurrent,
      maxQueued: safeMaxQueued,
    };
  }

  function updatePositions() {
    queue.forEach((entry, idx) => {
      const j = entry.job;
      if (!j || j.aborted || j.status !== 'queued') return;
      j.queuePosition = idx + 1;
      statusIndex.set(j.id, { status: 'queued', queuePosition: j.queuePosition });
      const isEn = normalizeServerLocale(entry.locale) === 'en';
      currentHandlers.updateJobProgress(j, {
        stage: j.isCompressed ? 'decompressing' : 'decoding',
        stagePct: 0,
        detail: isEn
          ? `Queued for processing (#${j.queuePosition} in queue)...`
          : `در صف پردازش دمو (نوبت ${j.queuePosition})...`,
      });
    });
  }

  function drain() {
    if (!shouldRunQueueWorker(role)) {
      updatePositions();
      return;
    }
    while (active < safeMaxConcurrent && queue.length > 0) {
      const next = queue.shift();
      if (!next || !next.job || next.job.aborted) {
        if (next?.job?.id) statusIndex.delete(next.job.id);
        continue;
      }
      const j = next.job;
      j.queuePosition = 0;
      j.status = 'processing';
      statusIndex.set(j.id, { status: 'processing', queuePosition: 0 });
      active += 1;
      const isEn = normalizeServerLocale(next.locale) === 'en';
      currentHandlers.updateJobProgress(j, {
        stage: j.isCompressed ? 'decompressing' : 'decoding',
        stagePct: 0,
        detail: j.isCompressed
          ? (isEn ? 'Extracting .dem from .bz2 archive...' : 'شروع استخراج فایل .dem از آرشیو .bz2...')
          : (isEn ? 'Decoding CS2 demo file...' : 'شروع دیکدینگ فایل دمو توسط پردازشگر...'),
      });
      void currentHandlers.persistDemoJobMeta(j).catch(() => {});
      Promise.resolve()
        .then(() => currentHandlers.processDemoJobInBackground(j))
        .finally(() => {
          active = Math.max(0, active - 1);
          statusIndex.set(j.id, {
            status: j.aborted ? 'cancelled' : (j.status || 'completed'),
            queuePosition: 0,
          });
          drain();
        });
    }
    updatePositions();
  }

  function enqueue(job, { locale = 'fa' } = {}) {
    if (!job || !job.id) {
      throw createError('Queue job requires a valid id.', 400);
    }
    if (active >= safeMaxConcurrent && queue.length >= safeMaxQueued) {
      throw buildQueueFullError(locale);
    }
    if (!shouldRunQueueWorker(role) && queue.length >= safeMaxQueued) {
      throw buildQueueFullError(locale);
    }
    job.status = 'queued';
    job.queuePosition = queue.length + 1;
    queue.push({ job, locale });
    statusIndex.set(job.id, { status: 'queued', queuePosition: job.queuePosition });
    drain();
    return {
      queued: job.status === 'queued',
      queuePosition: job.queuePosition || 0,
      queue: getStats(),
    };
  }

  function cancel(jobId) {
    const idx = queue.findIndex((e) => e.job?.id === jobId);
    if (idx >= 0) {
      const [removed] = queue.splice(idx, 1);
      if (removed?.job) {
        removed.job.queuePosition = 0;
      }
      statusIndex.set(jobId, { status: 'cancelled', queuePosition: 0 });
      updatePositions();
      return true;
    }
    return false;
  }

  function getStatus(jobId) {
    const id = String(jobId || '').trim();
    if (!id) return null;
    const queuedIdx = queue.findIndex((e) => e.job?.id === id);
    if (queuedIdx >= 0) {
      return {
        jobId: id,
        status: 'queued',
        queuePosition: queuedIdx + 1,
        driver: QUEUE_DRIVERS.MEMORY,
      };
    }
    const meta = statusIndex.get(id);
    if (!meta) return null;
    return {
      jobId: id,
      status: meta.status,
      queuePosition: meta.queuePosition || 0,
      driver: QUEUE_DRIVERS.MEMORY,
    };
  }

  return assertValidQueueAdapter({
    driver: QUEUE_DRIVERS.MEMORY,
    appRole: role,
    configureHandlers,
    updatePositions,
    drain,
    enqueue,
    cancel,
    getStatus,
    getStats,
  });
}

/**
 * Ready Redis queue adapter skeleton (activated only when QUEUE_DRIVER=redis).
 * Accepts an injectable Redis client compatible with standard lPush/rPop/lLen/hSet/hGet/hDel/lRange/lRem commands,
 * requiring zero external npm packages in local/memory development mode.
 */
export function createRedisQueueAdapter({
  redisUrl = REDIS_URL,
  queueName = DEFAULT_QUEUE_NAME,
  maxConcurrent = DEMO_MAX_CONCURRENT_JOBS,
  maxQueued = DEMO_MAX_QUEUED_JOBS,
  appRole = APP_ROLE,
  client = null,
} = {}) {
  const role = normalizeAppRole(appRole);
  const safeQueueName = String(queueName || DEFAULT_QUEUE_NAME).trim() || DEFAULT_QUEUE_NAME;
  const statusKey = `${safeQueueName}:status`;
  const activeKey = `${safeQueueName}:active`;
  const safeMaxConcurrent = Math.max(1, Math.min(64, Math.floor(Number(maxConcurrent) || 2)));
  const safeMaxQueued = Math.max(1, Math.min(1000, Math.floor(Number(maxQueued) || 6)));
  const urlValid = isValidRedisUrl(redisUrl);
  const maskedUrl = sanitizeRedisUrlForLog(redisUrl);
  const connected = Boolean(
    client &&
    typeof client.lPush === 'function' &&
    typeof client.lLen === 'function' &&
    typeof client.hSet === 'function' &&
    typeof client.hGet === 'function'
  );

  function ensureReady(locale = 'fa') {
    if (!urlValid && !client) {
      throw buildRedisUnavailableError(locale, 'missing_or_invalid_redis_url');
    }
    if (!connected) {
      throw buildRedisUnavailableError(locale, 'redis_client_not_attached');
    }
  }

  function configureHandlers() {
    // Worker consumers attach handlers in dedicated worker processes.
  }

  async function enqueue(job, { locale = 'fa' } = {}) {
    ensureReady(locale);
    if (!job || !job.id) {
      throw createError('Queue job requires a valid id.', 400);
    }
    const [activeRaw, queuedRaw] = await Promise.all([
      typeof client.get === 'function' ? client.get(activeKey) : Promise.resolve(0),
      client.lLen(safeQueueName),
    ]);
    const activeCount = Math.max(0, Number(activeRaw) || 0);
    const queuedCount = Math.max(0, Number(queuedRaw) || 0);
    if (queuedCount >= safeMaxQueued && (!shouldRunQueueWorker(role) || activeCount >= safeMaxConcurrent)) {
      throw buildQueueFullError(locale);
    }
    const payload = JSON.stringify({
      id: job.id,
      ownerUid: job.ownerUid || '',
      isCompressed: Boolean(job.isCompressed),
      locale: normalizeServerLocale(locale),
      enqueuedAt: new Date().toISOString(),
    });
    const nextLen = await client.lPush(safeQueueName, payload);
    const queuePosition = Math.max(1, Number(nextLen) || queuedCount + 1);
    await client.hSet(statusKey, job.id, JSON.stringify({
      jobId: job.id,
      status: 'queued',
      queuePosition,
      updatedAt: new Date().toISOString(),
    }));
    job.status = 'queued';
    job.queuePosition = queuePosition;
    return {
      queued: true,
      queuePosition,
      queue: {
        driver: QUEUE_DRIVERS.REDIS,
        appRole: role,
        workerEnabled: shouldRunQueueWorker(role),
        connected: true,
        active: activeCount,
        queued: queuePosition,
        maxConcurrent: safeMaxConcurrent,
        maxQueued: safeMaxQueued,
      },
    };
  }

  async function cancel(jobId) {
    ensureReady('en');
    const id = String(jobId || '').trim();
    if (!id) return false;
    let removed = false;
    if (typeof client.lRange === 'function' && typeof client.lRem === 'function') {
      const items = await client.lRange(safeQueueName, 0, -1);
      for (const raw of Array.isArray(items) ? items : []) {
        try {
          const parsed = JSON.parse(raw);
          if (parsed?.id === id) {
            const count = await client.lRem(safeQueueName, 1, raw);
            if (Number(count) > 0) removed = true;
          }
        } catch {
          // Skip malformed entries without crashing cancellation.
        }
      }
    }
    await client.hSet(statusKey, id, JSON.stringify({
      jobId: id,
      status: 'cancelled',
      queuePosition: 0,
      updatedAt: new Date().toISOString(),
    }));
    return removed;
  }

  async function getStatus(jobId) {
    ensureReady('en');
    const id = String(jobId || '').trim();
    if (!id) return null;
    const raw = await client.hGet(statusKey, id);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      return {
        jobId: id,
        status: String(parsed?.status || 'unknown'),
        queuePosition: Math.max(0, Number(parsed?.queuePosition) || 0),
        driver: QUEUE_DRIVERS.REDIS,
      };
    } catch {
      return null;
    }
  }

  function getStats() {
    return {
      driver: QUEUE_DRIVERS.REDIS,
      appRole: role,
      workerEnabled: shouldRunQueueWorker(role),
      configured: urlValid,
      connected,
      endpoint: maskedUrl || '',
      queueName: safeQueueName,
      maxConcurrent: safeMaxConcurrent,
      maxQueued: safeMaxQueued,
    };
  }

  return assertValidQueueAdapter({
    driver: QUEUE_DRIVERS.REDIS,
    appRole: role,
    configureHandlers,
    updatePositions: () => {},
    drain: () => {},
    enqueue,
    cancel,
    getStatus,
    getStats,
  });
}

export function createQueueAdapter({
  driver = QUEUE_DRIVER,
  appRole = APP_ROLE,
  redisUrl = REDIS_URL,
  queueName = DEFAULT_QUEUE_NAME,
  maxConcurrent = DEMO_MAX_CONCURRENT_JOBS,
  maxQueued = DEMO_MAX_QUEUED_JOBS,
  client = null,
  handlers = {},
} = {}) {
  const normalized = normalizeQueueDriver(driver);
  if (normalized === QUEUE_DRIVERS.REDIS) {
    return createRedisQueueAdapter({
      redisUrl,
      queueName,
      maxConcurrent,
      maxQueued,
      appRole,
      client,
    });
  }
  return createMemoryQueueAdapter({
    maxConcurrent,
    maxQueued,
    appRole,
    handlers,
  });
}
