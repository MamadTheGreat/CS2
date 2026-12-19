/* CS2 Coach Bounded FIFO Demo Processing Queue (/server/services/demo-queue.js)
 * Enforces bounded concurrency & queue saturation (HTTP 503 + Retry-After),
 * live queue position updates, and safe job cancellation.
 */

import {
  DEMO_MAX_CONCURRENT_JOBS,
  DEMO_MAX_QUEUED_JOBS,
} from '../config/env.js';
import { normalizeServerLocale } from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';

const demoProcessingQueue = [];
let activeDemoPipelines = 0;

let queueHandlers = {
  updateJobProgress: () => {},
  persistDemoJobMeta: async () => {},
  processDemoJobInBackground: async () => {
    throw createError('Demo job processor is not registered.', 500);
  },
};

export function configureDemoQueueHandlers(handlers = {}) {
  if (typeof handlers.updateJobProgress === 'function') {
    queueHandlers.updateJobProgress = handlers.updateJobProgress;
  }
  if (typeof handlers.persistDemoJobMeta === 'function') {
    queueHandlers.persistDemoJobMeta = handlers.persistDemoJobMeta;
  }
  if (typeof handlers.processDemoJobInBackground === 'function') {
    queueHandlers.processDemoJobInBackground = handlers.processDemoJobInBackground;
  }
}

export function getDemoQueueStats() {
  return {
    active: activeDemoPipelines,
    queued: demoProcessingQueue.length,
    maxConcurrent: DEMO_MAX_CONCURRENT_JOBS,
    maxQueued: DEMO_MAX_QUEUED_JOBS,
  };
}

export function updateQueuedJobPositions() {
  demoProcessingQueue.forEach((entry, idx) => {
    const j = entry.job;
    if (!j || j.aborted || j.status !== 'queued') return;
    j.queuePosition = idx + 1;
    const isEn = normalizeServerLocale(entry.locale) === 'en';
    queueHandlers.updateJobProgress(j, {
      stage: j.isCompressed ? 'decompressing' : 'decoding',
      stagePct: 0,
      detail: isEn
        ? `Queued for processing (#${j.queuePosition} in queue)...`
        : `در صف پردازش دمو (نوبت ${j.queuePosition})...`,
    });
  });
}

export function removeJobFromDemoQueue(jobId) {
  const idx = demoProcessingQueue.findIndex((e) => e.job?.id === jobId);
  if (idx >= 0) {
    demoProcessingQueue.splice(idx, 1);
    updateQueuedJobPositions();
    return true;
  }
  return false;
}

export function drainDemoProcessingQueue() {
  while (activeDemoPipelines < DEMO_MAX_CONCURRENT_JOBS && demoProcessingQueue.length > 0) {
    const next = demoProcessingQueue.shift();
    if (!next || !next.job || next.job.aborted) continue;
    const j = next.job;
    j.queuePosition = 0;
    j.status = 'processing';
    activeDemoPipelines += 1;
    const isEn = normalizeServerLocale(next.locale) === 'en';
    queueHandlers.updateJobProgress(j, {
      stage: j.isCompressed ? 'decompressing' : 'decoding',
      stagePct: 0,
      detail: j.isCompressed
        ? (isEn ? 'Extracting .dem from .bz2 archive...' : 'شروع استخراج فایل .dem از آرشیو .bz2...')
        : (isEn ? 'Decoding CS2 demo file...' : 'شروع دیکدینگ فایل دمو توسط پردازشگر...'),
    });
    void queueHandlers.persistDemoJobMeta(j).catch(() => {});
    Promise.resolve()
      .then(() => queueHandlers.processDemoJobInBackground(j))
      .finally(() => {
        activeDemoPipelines = Math.max(0, activeDemoPipelines - 1);
        drainDemoProcessingQueue();
      });
  }
  updateQueuedJobPositions();
}

export function enqueueDemoProcessingJob(job, { locale = 'fa' } = {}) {
  const isEn = normalizeServerLocale(locale) === 'en';
  if (activeDemoPipelines >= DEMO_MAX_CONCURRENT_JOBS && demoProcessingQueue.length >= DEMO_MAX_QUEUED_JOBS) {
    const err = createError(
      isEn
        ? 'Demo processing queue is currently full. Please try again in a few minutes.'
        : 'صف پردازش دمو در حال حاضر پر است. لطفاً چند دقیقه دیگر دوباره تلاش کنید.',
      503
    );
    err.code = 'DEMO_QUEUE_FULL';
    err.retryAfterSec = 30;
    throw err;
  }
  job.status = 'queued';
  job.queuePosition = demoProcessingQueue.length + 1;
  demoProcessingQueue.push({ job, locale });
  drainDemoProcessingQueue();
  return {
    queued: job.status === 'queued',
    queuePosition: job.queuePosition || 0,
    queue: getDemoQueueStats(),
  };
}
