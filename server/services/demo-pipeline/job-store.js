/* Demo Pipeline — In-Memory/Disk Job Store, Owner Access Guard, TTL & Cleanup */
import fs from 'fs';
import path from 'path';
import { DEMO_TEMP_ROOT } from '../../config/env.js';
import { createError } from '../../middleware/security-headers.js';
import { validateDemoJobId, isPathInsideDir } from '../demo-security.js';
import { clean } from '../sheets-store.js';
import { cleanupExpiredMatchDedupeEntries } from './match-dedupe.js';

export const DEMO_JOB_TTL_MS = 24 * 60 * 60 * 1000;
export const DEMO_READY_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const DEMO_PIPELINE_MAX_MS = 60 * 60 * 1000;
export const DEMO_PIPELINE_STALL_MS = 25 * 60 * 1000;
export const DEMO_MAX_READY_CACHE_JOBS = 8;
export const DEMO_MAX_TOTAL_CACHE_BYTES = 180 * 1024 * 1024;
export const DEMO_BOOTSTRAP_VENV_DIR = '/tmp/cs2-demo-venv';
export const demoJobs = new Map();

export function computeDemoOverallPct({ isCompressed, stage, stagePct }) {
  const pct = Math.max(0, Math.min(100, Math.round(Number(stagePct) || 0)));
  if (stage === 'ready') return 100;
  if (isCompressed) {
    if (stage === 'uploading') return Math.round(pct * 0.25);
    if (stage === 'decompressing') return 25 + Math.round(pct * 0.20);
    if (stage === 'decoding') return 45 + Math.round(pct * 0.35);
    if (stage === 'generating') return 80 + Math.round(pct * 0.15);
    if (stage === 'finalizing') return 95 + Math.round(pct * 0.05);
  } else {
    if (stage === 'uploading') return Math.round(pct * 0.30);
    if (stage === 'decoding') return 30 + Math.round(pct * 0.48);
    if (stage === 'generating') return 78 + Math.round(pct * 0.17);
    if (stage === 'finalizing') return 95 + Math.round(pct * 0.05);
  }
  return pct;
}

export function updateJobProgress(job, { stage, stagePct, detail }) {
  const cleanStage = String(stage || 'decoding');
  const clampedStagePct = Math.max(0, Math.min(100, Math.round(Number(stagePct) || 0)));
  const prev = job.progress || {};
  const stages = { ...(prev.stages || {}) };
  if (cleanStage !== 'error' && cleanStage !== 'ready') {
    stages[cleanStage] = Math.max(Number(stages[cleanStage] || 0), clampedStagePct);
  }
  const computedOverall = computeDemoOverallPct({
    isCompressed: Boolean(job.isCompressed),
    stage: cleanStage,
    stagePct: clampedStagePct,
  });
  const overallPct = cleanStage === 'error'
    ? Number(prev.overallPct || 0)
    : Math.max(Number(prev.overallPct || 0), computedOverall);

  job.progress = {
    stage: cleanStage,
    stagePct: clampedStagePct,
    overallPct,
    detail: clean(detail || prev.detail || '', 220),
    stages,
  };
  job.updatedAt = Date.now();
  return job.progress;
}

export function demoJobMatchesOwner(job, ownerKey = 'admin') {
  const jobOwner = String(job?.ownerKey || 'admin');
  return jobOwner === String(ownerKey || 'admin');
}

export function assertDemoJobAccess(job, auth) {
  if (!job) return;
  if (auth?.role === 'admin' && (!job.ownerKey || job.ownerKey === 'admin')) {
    return;
  }
  if (auth?.ownerKey && String(job.ownerKey || 'admin') === String(auth.ownerKey)) {
    return;
  }
  throw createError('شما دسترسی به این پروندهٔ دمو ندارید.', 403);
}

export async function persistDemoJobMeta(job) {
  if (!job?.dir || !job?.id) return;
  const metaPath = path.join(job.dir, 'job.json');
  const tmpPath = `${metaPath}.tmp`;
  const snapshot = {
    id: job.id,
    ownerKey: job.ownerKey || 'admin',
    dir: job.dir,
    uploadPath: job.uploadPath,
    demPath: job.demPath,
    outDir: job.outDir,
    isCompressed: Boolean(job.isCompressed),
    compression: String(job.compression || (job.isCompressed ? 'bz2' : 'none')),
    syncSource: String(job.syncSource || ''),
    externalMatchKey: String(job.externalMatchKey || ''),
    sourceSha256: String(job.sourceSha256 || ''),
    matchHash: String(job.matchHash || ''),
    dedupeHit: Boolean(job.dedupeHit),
    sourceFileName: job.sourceFileName || '',
    fileSize: Number(job.fileSize || 0),
    totalChunks: Number(job.totalChunks || 0),
    receivedChunks: Number(job.receivedChunks || 0),
    receivedBytes: Number(job.receivedBytes || 0),
    receivedChunkIndices: job.receivedChunkSet instanceof Set ? Array.from(job.receivedChunkSet).sort((a, b) => a - b) : undefined,
    receivedChunkSizes: job.receivedChunkSizes && typeof job.receivedChunkSizes === 'object' ? { ...job.receivedChunkSizes } : undefined,
    status: job.status,
    error: job.error || '',
    errorCode: job.errorCode || '',
    syncStatus: job.syncStatus || '',
    overviewPath: job.overviewPath || job.matchPath || '',
    deepPath: job.deepPath || job.rawPath || '',
    replayPath: job.replayPath || '',
    matchPath: job.matchPath || job.overviewPath || '',
    rawPath: job.rawPath || job.deepPath || '',
    reportPath: job.reportPath || '',
    defaultFolderName: job.defaultFolderName || '',
    preview: job.preview || null,
    progress: job.progress || null,
    locale: job.locale || 'fa',
    quotaMeta: job.quotaMeta ? { ...job.quotaMeta } : null,
    createdAt: Number(job.createdAt || Date.now()),
    updatedAt: Number(job.updatedAt || Date.now()),
  };
  try {
    await fs.promises.writeFile(tmpPath, JSON.stringify(snapshot), 'utf8');
    await fs.promises.rename(tmpPath, metaPath);
  } catch {}
}

export async function getOrRestoreDemoJob(jobId) {
  const validId = validateDemoJobId(jobId);
  const mem = demoJobs.get(validId);
  if (mem) return mem;

  const jobDir = path.join(DEMO_TEMP_ROOT, validId);
  const metaPath = path.join(jobDir, 'job.json');
  if (!fs.existsSync(metaPath)) return null;

  try {
    const rawMeta = JSON.parse(await fs.promises.readFile(metaPath, 'utf8'));
    if (!rawMeta) return null;

    if (rawMeta.status === 'ready') {
      const primaryPath = rawMeta.overviewPath || rawMeta.matchPath || '';
      const secondaryPath = rawMeta.deepPath || rawMeta.rawPath || '';
      const reportPath = rawMeta.reportPath || '';
      if (
        !primaryPath ||
        !secondaryPath ||
        !reportPath ||
        !isPathInsideDir(primaryPath, jobDir) ||
        !isPathInsideDir(secondaryPath, jobDir) ||
        !isPathInsideDir(reportPath, jobDir)
      ) {
        return null;
      }
      if (!fs.existsSync(primaryPath) || !fs.existsSync(secondaryPath) || !fs.existsSync(reportPath)) {
        return null;
      }
      rawMeta.matchPath = rawMeta.matchPath || primaryPath;
      rawMeta.rawPath = rawMeta.rawPath || secondaryPath;
      if (rawMeta.replayPath) {
        if (!isPathInsideDir(rawMeta.replayPath, jobDir) || !fs.existsSync(rawMeta.replayPath)) {
          rawMeta.replayPath = '';
        }
      } else {
        rawMeta.replayPath = '';
      }
    } else if (rawMeta.status === 'uploading') {
      if (!rawMeta.uploadPath || !isPathInsideDir(rawMeta.uploadPath, jobDir) || !fs.existsSync(rawMeta.uploadPath)) {
        return null;
      }
      const st = await fs.promises.stat(rawMeta.uploadPath).catch(() => null);
      const expectedBytes = Number(rawMeta.receivedBytes || 0);
      if (!st || (Number(rawMeta.receivedChunks || 0) >= Number(rawMeta.totalChunks || 0) ? st.size !== expectedBytes : st.size < expectedBytes)) {
        return null;
      }
    } else if (rawMeta.status === 'processing') {
      // Server restarted while a background worker was active; mark cleanly as recoverable error instead of vanishing with 404.
      rawMeta.status = 'error';
      rawMeta.error = 'سرور در حین پردازش ری‌استارت شد؛ لطفاً دوباره فایل دمو را انتخاب کنید.';
    }

    const restoredChunkSet = new Set();
    if (Array.isArray(rawMeta.receivedChunkIndices)) {
      for (const idx of rawMeta.receivedChunkIndices) {
        if (Number.isInteger(idx) && idx >= 0 && idx < Number(rawMeta.totalChunks || 0)) {
          restoredChunkSet.add(idx);
        }
      }
    } else if (rawMeta.status === 'uploading' && Number(rawMeta.receivedChunks || 0) > 0) {
      for (let i = 0; i < Number(rawMeta.receivedChunks || 0); i += 1) {
        restoredChunkSet.add(i);
      }
    }
    const restoredChunkSizes = rawMeta.receivedChunkSizes && typeof rawMeta.receivedChunkSizes === 'object'
      ? { ...rawMeta.receivedChunkSizes }
      : {};

    const restored = {
      ...rawMeta,
      ownerKey: rawMeta.ownerKey || 'admin',
      dir: jobDir,
      receivedChunkSet: restoredChunkSet,
      receivedChunkSizes: restoredChunkSizes,
      aborted: false,
      childProcess: null,
      chunkLock: Promise.resolve(),
    };
    demoJobs.set(validId, restored);
    return restored;
  } catch {
    return null;
  }
}

export async function findLatestReadyDemoJob(ownerKey = 'admin') {
  let latest = null;
  for (const job of demoJobs.values()) {
    if ((job?.status === 'ready' || job?.status === 'processing') && !job.aborted && demoJobMatchesOwner(job, ownerKey)) {
      if (job.status === 'processing' || job.preview) {
        if (!latest || Number(job.updatedAt || 0) > Number(latest.updatedAt || 0)) {
          latest = job;
        }
      }
    }
  }
  if (fs.existsSync(DEMO_TEMP_ROOT)) {
    const entries = await fs.promises.readdir(DEMO_TEMP_ROOT, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(entry.name)) continue;
      const restored = await getOrRestoreDemoJob(entry.name);
      if (restored?.status === 'ready' && restored.preview && demoJobMatchesOwner(restored, ownerKey)) {
        if (!latest || Number(restored.updatedAt || 0) > Number(latest.updatedAt || 0)) {
          latest = restored;
        }
      }
    }
  }
  return latest;
}

export async function getDirSizeBytes(dirPath) {
  let total = 0;
  const entries = await fs.promises.readdir(dirPath, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += await getDirSizeBytes(full);
    } else {
      const st = await fs.promises.stat(full).catch(() => null);
      if (st) total += st.size;
    }
  }
  return total;
}

export async function cleanupExpiredDemoJobs() {
  const now = Date.now();
  await cleanupExpiredMatchDedupeEntries({ nowMs: now }).catch(() => {});
  for (const [id, job] of demoJobs.entries()) {
    const ttl = job.status === 'ready' ? DEMO_READY_TTL_MS : DEMO_JOB_TTL_MS;
    if (now - Number(job.updatedAt || job.createdAt || 0) > ttl) {
      job.aborted = true;
      if (job.childProcess && !job.childProcess.killed) {
        try { job.childProcess.kill('SIGKILL'); } catch {}
      }
      demoJobs.delete(id);
      if (job.dir) {
        await fs.promises.rm(job.dir, { recursive: true, force: true }).catch(() => {});
      }
    }
  }

  // Also sweep orphaned directories on disk & enforce memory/disk cap for long-term stability
  if (!fs.existsSync(DEMO_TEMP_ROOT)) return;
  const entries = await fs.promises.readdir(DEMO_TEMP_ROOT, { withFileTypes: true }).catch(() => []);
  const readyDirs = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const jobDir = path.join(DEMO_TEMP_ROOT, entry.name);
    const activeMem = demoJobs.get(entry.name);
    if (activeMem && !activeMem.aborted) {
      if (activeMem.status === 'ready') {
        readyDirs.push({ id: entry.name, dir: jobDir, updatedAt: Number(activeMem.updatedAt || 0), size: await getDirSizeBytes(jobDir) });
      }
      continue;
    }
    const metaPath = path.join(jobDir, 'job.json');
    let meta = null;
    try {
      if (fs.existsSync(metaPath)) {
        meta = JSON.parse(await fs.promises.readFile(metaPath, 'utf8'));
      }
    } catch {}
    const st = await fs.promises.stat(jobDir).catch(() => null);
    const updatedAt = Number(meta?.updatedAt || st?.mtimeMs || 0);
    const isReady = meta?.status === 'ready';
    const ttl = isReady ? DEMO_READY_TTL_MS : DEMO_JOB_TTL_MS;
    if (!meta || (now - updatedAt > ttl)) {
      await fs.promises.rm(jobDir, { recursive: true, force: true }).catch(() => {});
      continue;
    }
    if (isReady) {
      // Ensure no leftover raw binaries remain inside a ready cache folder
      if (meta.uploadPath && isPathInsideDir(meta.uploadPath, jobDir)) {
        await fs.promises.rm(meta.uploadPath, { force: true }).catch(() => {});
      }
      if (meta.demPath && isPathInsideDir(meta.demPath, jobDir)) {
        await fs.promises.rm(meta.demPath, { force: true }).catch(() => {});
      }
      readyDirs.push({ id: entry.name, dir: jobDir, updatedAt, size: await getDirSizeBytes(jobDir) });
    }
  }

  readyDirs.sort((a, b) => b.updatedAt - a.updatedAt);
  let cumulativeBytes = 0;
  for (let i = 0; i < readyDirs.length; i++) {
    const item = readyDirs[i];
    cumulativeBytes += item.size;
    if (i >= DEMO_MAX_READY_CACHE_JOBS || cumulativeBytes > DEMO_MAX_TOTAL_CACHE_BYTES) {
      demoJobs.delete(item.id);
      await fs.promises.rm(item.dir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

export async function purgeDemoJobsForOwner(ownerKey) {
  const targetOwner = String(ownerKey || '').trim();
  // Never purge without an explicit tenant key (and never implicitly target 'admin' or 'anon').
  if (!targetOwner || targetOwner === 'anon' || targetOwner === 'admin') {
    return { purgedMemory: 0, purgedDisk: 0, total: 0 };
  }
  let purgedMemory = 0;
  let purgedDisk = 0;
  const handledIds = new Set();

  for (const [id, job] of Array.from(demoJobs.entries())) {
    if (!job?.ownerKey || String(job.ownerKey) !== targetOwner) continue;
    handledIds.add(id);
    job.aborted = true;
    if (job.childProcess && !job.childProcess.killed) {
      try { job.childProcess.kill('SIGKILL'); } catch {}
    }
    demoJobs.delete(id);
    if (job.dir && isPathInsideDir(job.dir, DEMO_TEMP_ROOT)) {
      await fs.promises.rm(job.dir, { recursive: true, force: true }).catch(() => {});
    }
    purgedMemory += 1;
  }

  if (fs.existsSync(DEMO_TEMP_ROOT)) {
    const entries = await fs.promises.readdir(DEMO_TEMP_ROOT, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (handledIds.has(entry.name)) continue;
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(entry.name)) continue;
      const jobDir = path.join(DEMO_TEMP_ROOT, entry.name);
      if (!isPathInsideDir(jobDir, DEMO_TEMP_ROOT)) continue;
      const metaPath = path.join(jobDir, 'job.json');
      if (!fs.existsSync(metaPath)) continue;
      let meta = null;
      try {
        meta = JSON.parse(await fs.promises.readFile(metaPath, 'utf8'));
      } catch {
        continue;
      }
      if (meta && typeof meta.ownerKey === 'string' && meta.ownerKey === targetOwner) {
        await fs.promises.rm(jobDir, { recursive: true, force: true }).catch(() => {});
        purgedDisk += 1;
      }
    }
  }

  return { purgedMemory, purgedDisk, total: purgedMemory + purgedDisk };
}


