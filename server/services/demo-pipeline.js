import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { Readable } from 'stream';
import { spawn, spawnSync } from 'child_process';
import {
  DEMO_EXTRACTOR_DIR,
  DEMO_TEMP_ROOT,
  DEMO_MAX_BYTES,
  DRIVE_FOLDER_ID,
  DRIVE_DEMO_FOLDER_ID,
  DRIVE_DEMO_ROOT_NAME,
} from '../config/env.js';
import { createError } from '../middleware/security-headers.js';
import {
  checkAndConsumeUserQuota,
  getUserQuotaSnapshot,
  refundUserQuota,
} from './quota.js';
import {
  DEMO_URL_IDLE_TIMEOUT_MS,
  DEMO_URL_TOTAL_TIMEOUT_MS,
  validateDemoJobId,
  isPathInsideDir,
  inspectDemoMagicHeader,
  validateDemoFileHeaderOnDisk,
  fetchDemoUrlFollowingSafeRedirects,
} from './demo-security.js';
import {
  configureDemoQueueHandlers,
  enqueueDemoProcessingJob,
} from './demo-queue.js';
import {
  DEFAULT_MAPS,
  uid,
  clean,
  num,
  safeJson,
  sanitizeDriveFolderName,
  findOrCreateDriveFolder,
  createUniqueMatchDriveFolder,
  uploadJsonToDrive,
  invalidateDemoCaches,
  listDriveDemoArchives,
  getServiceAccessToken,
  sheetsFetch,
  memoryStore,
  loadCurrentAppData,
} from './sheets-store.js';

export const DEMO_JOB_TTL_MS = 24 * 60 * 60 * 1000;
export const DEMO_READY_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const DEMO_PIPELINE_MAX_MS = 60 * 60 * 1000;
export const DEMO_PIPELINE_STALL_MS = 25 * 60 * 1000;
export const DEMO_MAX_READY_CACHE_JOBS = 8;
export const DEMO_MAX_TOTAL_CACHE_BYTES = 180 * 1024 * 1024;
export const DEMO_BOOTSTRAP_VENV_DIR = '/tmp/cs2-demo-venv';
let demoVenvSetupPromise = null;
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
    sourceFileName: job.sourceFileName || '',
    fileSize: Number(job.fileSize || 0),
    totalChunks: Number(job.totalChunks || 0),
    receivedChunks: Number(job.receivedChunks || 0),
    receivedBytes: Number(job.receivedBytes || 0),
    status: job.status,
    error: job.error || '',
    overviewPath: job.overviewPath || job.matchPath || '',
    deepPath: job.deepPath || job.rawPath || '',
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
    } else if (rawMeta.status === 'uploading') {
      if (!rawMeta.uploadPath || !isPathInsideDir(rawMeta.uploadPath, jobDir) || !fs.existsSync(rawMeta.uploadPath)) {
        return null;
      }
      const st = await fs.promises.stat(rawMeta.uploadPath).catch(() => null);
      if (!st || st.size !== Number(rawMeta.receivedBytes || 0)) {
        return null;
      }
    } else if (rawMeta.status === 'processing') {
      // Server restarted while a background worker was active; mark cleanly as recoverable error instead of vanishing with 404.
      rawMeta.status = 'error';
      rawMeta.error = 'سرور در حین پردازش ری‌استارت شد؛ لطفاً دوباره فایل دمو را انتخاب کنید.';
    }

    const restored = {
      ...rawMeta,
      ownerKey: rawMeta.ownerKey || 'admin',
      dir: jobDir,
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

export function testPythonCandidate(candidate) {
  if (!candidate) return { ok: false, hasAwpy: false };
  try {
    if (candidate.includes('/') && !fs.existsSync(candidate)) {
      return { ok: false, hasAwpy: false };
    }
    const ver = spawnSync(candidate, ['-c', 'import sys; sys.exit(0)'], {
      stdio: 'ignore',
      timeout: 4000,
    });
    if (ver.error || ver.status !== 0) {
      return { ok: false, hasAwpy: false };
    }
    const awpyCheck = spawnSync(candidate, ['-c', 'import awpy, polars; sys.exit(0)'], {
      stdio: 'ignore',
      timeout: 12000,
    });
    return { ok: true, hasAwpy: !awpyCheck.error && awpyCheck.status === 0 };
  } catch {
    return { ok: false, hasAwpy: false };
  }
}

export async function bootstrapDemoVenv(basePython, job) {
  const venvPy = path.join(DEMO_BOOTSTRAP_VENV_DIR, 'bin', 'python');
  if (testPythonCandidate(venvPy).hasAwpy) return venvPy;

  if (!demoVenvSetupPromise) {
    demoVenvSetupPromise = (async () => {
      const reqFile = path.join(DEMO_EXTRACTOR_DIR, 'requirements.txt');
      if (!fs.existsSync(reqFile)) {
        throw createError('فایل demo-extractor/requirements.txt یافت نشد.', 500);
      }
      await fs.promises.rm(DEMO_BOOTSTRAP_VENV_DIR, { recursive: true, force: true }).catch(() => {});
      const venvRes = spawnSync(basePython, ['-m', 'venv', DEMO_BOOTSTRAP_VENV_DIR], {
        cwd: DEMO_EXTRACTOR_DIR,
        encoding: 'utf8',
        timeout: 60_000,
      });
      if (venvRes.error || venvRes.status !== 0) {
        throw createError(`ایجاد محیط پایتون دمو ناموفق بود: ${clean(venvRes.stderr || venvRes.error?.message || '', 200)}`, 500);
      }
      const pipRes = spawnSync(venvPy, ['-m', 'pip', 'install', '--no-cache-dir', '-r', reqFile], {
        cwd: DEMO_EXTRACTOR_DIR,
        encoding: 'utf8',
        timeout: 180_000,
      });
      if (pipRes.error || pipRes.status !== 0) {
        throw createError(`نصب کتابخانه‌های demo-extractor ناموفق بود: ${clean(pipRes.stderr || pipRes.error?.message || '', 220)}`, 500);
      }
      return venvPy;
    })().finally(() => {
      demoVenvSetupPromise = null;
    });
  }

  if (job) {
    updateJobProgress(job, {
      stage: job.progress?.stage || 'decoding',
      stagePct: job.progress?.stagePct || 2,
      detail: 'در حال آماده‌سازی محیط Python و Awpy برای اولین بار...',
    });
  }
  return demoVenvSetupPromise;
}

let cachedPythonBin = null;
let cachedPythonChecked = false;

export async function resolveDemoPython() {
  if (cachedPythonChecked) {
    if (cachedPythonBin && (!cachedPythonBin.includes('/') || fs.existsSync(cachedPythonBin))) {
      return cachedPythonBin;
    }
    return null;
  }

  const candidates = [
    process.env.DEMO_PYTHON_BIN,
    path.join(DEMO_EXTRACTOR_DIR, '.venv', 'bin', 'python'),
    path.join(DEMO_EXTRACTOR_DIR, '.venv', 'bin', 'python3'),
    path.join(DEMO_EXTRACTOR_DIR, 'venv', 'bin', 'python'),
    path.join(DEMO_EXTRACTOR_DIR, 'venv', 'bin', 'python3'),
    path.join(DEMO_BOOTSTRAP_VENV_DIR, 'bin', 'python'),
    path.join(DEMO_BOOTSTRAP_VENV_DIR, 'bin', 'python3'),
    '/usr/bin/python3',
    '/usr/bin/python3.11',
    '/usr/bin/python3.10',
    '/usr/local/bin/python3',
    '/usr/bin/python',
    'python3',
    'python',
  ].filter(Boolean);

  for (const candidate of candidates) {
    const check = testPythonCandidate(candidate);
    if (check.hasAwpy) {
      cachedPythonBin = candidate;
      cachedPythonChecked = true;
      return candidate;
    }
  }

  cachedPythonChecked = true;
  cachedPythonBin = null;
  return null;
}

export function spawnPipelineProcess({ bin, args, cwd, env, job }) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd,
      shell: false,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    job.childProcess = child;
    let stdoutTail = '';
    let stdoutLineBuf = '';
    let stderr = '';
    let settled = false;
    let lastActivityAt = Date.now();

    const hardTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      clearInterval(stallCheckInterval);
      try { child.kill('SIGKILL'); } catch {}
      reject(createError('زمان پردازش فایل دمو بیش از سقف ۶۰ دقیقه طول کشید.', 504));
    }, DEMO_PIPELINE_MAX_MS);

    const stallCheckInterval = setInterval(() => {
      if (settled) return;
      if (Date.now() - lastActivityAt > DEMO_PIPELINE_STALL_MS) {
        settled = true;
        clearTimeout(hardTimer);
        clearInterval(stallCheckInterval);
        try { child.kill('SIGKILL'); } catch {}
        reject(createError('پردازشگر دمو بیش از ۲۵ دقیقه هیچ پاسخی ارسال نکرد و متوقف شد.', 504));
      }
    }, 15_000);

    const handleProgressLine = (line) => {
      if (!line) return;
      lastActivityAt = Date.now();
      if (line.startsWith('PROGRESS:')) {
        try {
          const parsed = JSON.parse(line.slice(9));
          if (parsed && typeof parsed.stage === 'string') {
            updateJobProgress(job, {
              stage: parsed.stage,
              stagePct: parsed.stagePct,
              detail: parsed.detail,
            });
          }
        } catch {}
        return;
      }
      if (stdoutTail.length < 4000) stdoutTail += `${line}\n`;
    };

    child.stdout.on('data', (chunk) => {
      lastActivityAt = Date.now();
      stdoutLineBuf += chunk.toString('utf8');
      const lines = stdoutLineBuf.split(/\r?\n/);
      stdoutLineBuf = lines.pop() ?? '';
      for (const line of lines) handleProgressLine(line.trim());
    });
    child.stderr.on('data', (chunk) => {
      lastActivityAt = Date.now();
      if (stderr.length < 16000) stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      job.childProcess = null;
      clearTimeout(hardTimer);
      clearInterval(stallCheckInterval);
      reject(createError(`خطا در اجرای پردازشگر دمو: ${err.message}`, 500));
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      job.childProcess = null;
      clearTimeout(hardTimer);
      clearInterval(stallCheckInterval);
      if (stdoutLineBuf.trim()) handleProgressLine(stdoutLineBuf.trim());
      if (job.aborted) {
        reject(createError('پردازش دمو لغو شد.', 499));
        return;
      }
      if (code !== 0) {
        const pipeErrMatch = stderr.match(/PIPELINE_ERROR:(.+)/);
        const detail = clean(pipeErrMatch ? pipeErrMatch[1] : (stderr || stdoutTail), 300);
        const err = createError(`استخراج فایل دمو ناموفق بود${detail ? `: ${detail}` : ` (کد ${code})`}`, 422);
        err.rawStderr = stderr;
        reject(err);
        return;
      }
      resolve({ stdout: stdoutTail, stderr });
    });
  });
}

export async function runDemoPipelineNode(job) {
  const nodeScriptPath = path.join(DEMO_EXTRACTOR_DIR, 'node_pipeline.mjs');
  if (!fs.existsSync(nodeScriptPath)) {
    throw createError('اسکریپت پردازشگر داخلی Node.js یافت نشد.', 500);
  }
  const args = [nodeScriptPath, job.uploadPath, '--dem-out', job.demPath, '--out', job.outDir];
  if (job.isCompressed) args.push('--bz2');
  return spawnPipelineProcess({
    bin: process.execPath,
    args,
    cwd: DEMO_EXTRACTOR_DIR,
    env: { ...process.env },
    job,
  });
}

export async function runDemoPipeline(job) {
  const pythonBin = await resolveDemoPython();
  const pyScriptPath = path.join(DEMO_EXTRACTOR_DIR, 'web_pipeline.py');
  if (pythonBin && fs.existsSync(pyScriptPath)) {
    const args = [pyScriptPath, job.uploadPath, '--dem-out', job.demPath, '--out', job.outDir];
    if (job.isCompressed) args.push('--bz2');
    const safePath = [
      pythonBin.includes('/') ? path.dirname(pythonBin) : '',
      '/usr/local/bin',
      '/usr/bin',
      '/bin',
      process.env.PATH || '',
    ].filter(Boolean).join(':');
    try {
      return await spawnPipelineProcess({
        bin: pythonBin,
        args,
        cwd: DEMO_EXTRACTOR_DIR,
        env: { ...process.env, PATH: safePath },
        job,
      });
    } catch (pyErr) {
      if (job.aborted) throw pyErr;
      const errText = `${pyErr?.message || ''} ${pyErr?.rawStderr || ''}`;
      const isEnvFailure = /ENOENT|No module named|ModuleNotFoundError|ImportError|awpy|polars|اجرای پردازشگر/i.test(errText);
      if (!isEnvFailure) throw pyErr;
      // Clear cached Python binary and seamlessly fall back to built-in Node.js Rust demoparser2 pipeline
      cachedPythonBin = null;
      cachedPythonChecked = true;
      await fs.promises.rm(job.demPath, { force: true }).catch(() => {});
      await fs.promises.rm(job.outDir, { recursive: true, force: true }).catch(() => {});
      await fs.promises.mkdir(job.outDir, { recursive: true });
      updateJobProgress(job, {
        stage: job.isCompressed ? 'decompressing' : 'decoding',
        stagePct: 2,
        detail: 'در حال ادامه پردازش با موتور داخلی پرسرعت Node.js...',
      });
    }
  }
  return runDemoPipelineNode(job);
}

export function refundDemoJobQuotaOnce(job) {
  const qm = job?.quotaMeta;
  if (!qm || qm.adminBypass || qm.refunded) return false;
  if (qm.charged === false) return false;
  qm.refunded = true;
  return refundUserQuota({ uid: qm.uid, kind: qm.kind || 'demoParses', dateUtc: qm.dateUtc || '' });
}

export function chargeDemoJobQuotaOnce(job) {
  const qm = job?.quotaMeta;
  if (!qm) return null;
  if (qm.adminBypass || qm.charged) {
    return getUserQuotaSnapshot({ uid: qm.uid, isAdminBypass: Boolean(qm.adminBypass) });
  }
  try {
    const res = checkAndConsumeUserQuota({
      uid: qm.uid,
      kind: qm.kind || 'demoParses',
      isAdminBypass: Boolean(qm.adminBypass),
      locale: job.locale || 'fa',
    });
    qm.charged = true;
    qm.refunded = false;
    qm.dateUtc = res.dateUtc || qm.dateUtc || '';
    return res.snapshot;
  } catch {
    return getUserQuotaSnapshot({ uid: qm.uid, isAdminBypass: Boolean(qm.adminBypass) });
  }
}

export async function processDemoJobInBackground(job) {
  try {
    try {
      await validateDemoFileHeaderOnDisk(job.uploadPath, job.isCompressed, job.locale || 'fa');
      await runDemoPipeline(job);
    } finally {
      // Never retain compressed .bz2 or raw .dem binaries after extraction completes or fails.
      await fs.promises.rm(job.uploadPath, { force: true }).catch(() => {});
      await fs.promises.rm(job.demPath, { force: true }).catch(() => {});
    }

    if (job.aborted) return;

    updateJobProgress(job, {
      stage: 'finalizing',
      stagePct: 35,
      detail: 'در حال خواندن فایل‌های خروجی JSON و تطبیق بازیکنان...',
    });

    const files = await fs.promises.readdir(job.outDir);
    const overviewName = files.find((f) => f.endsWith('.overview.json'));
    const deepName = files.find((f) => f.endsWith('.deep.json'));
    const legacyMatchName = files.find((f) => f.endsWith('.match.json'));
    const legacyRawName = files.find((f) => f.endsWith('.raw.json'));
    const primaryName = overviewName || legacyMatchName;
    const secondaryName = deepName || legacyRawName;
    const reportName = files.find((f) => f === 'extraction-report.json');

    if (!primaryName || !secondaryName || !reportName) {
      throw createError('خروجی‌های استاندارد برنامه demo-extractor (.overview.json / .deep.json) تولید نشدند.', 500);
    }

    const matchPath = path.join(job.outDir, primaryName);
    const rawPath = path.join(job.outDir, secondaryName);
    const reportPath = path.join(job.outDir, reportName);

    const [matchStat, rawStat, primaryDoc, secondaryDoc, report, appData] = await Promise.all([
      fs.promises.stat(matchPath),
      fs.promises.stat(rawPath),
      fs.promises.readFile(matchPath, 'utf8').then((t) => JSON.parse(t)),
      fs.promises.readFile(rawPath, 'utf8').then((t) => JSON.parse(t)),
      fs.promises.readFile(reportPath, 'utf8').then((t) => JSON.parse(t)),
      loadCurrentAppData().catch(() => ({ players: [] })),
    ]);

    if (job.aborted) return;

    updateJobProgress(job, {
      stage: 'finalizing',
      stagePct: 80,
      detail: 'در حال آماده‌سازی جدول آمار مسابقه و راندها...',
    });

    const isAiPair = primaryDoc?.contract === 'cs2-ai-overview' || secondaryDoc?.contract === 'cs2-ai-deep';
    if (isAiPair) {
      const pairCheck = verifyAiPairConsistency(primaryDoc, secondaryDoc);
      if (!pairCheck.ok) {
        throw createError(`تطابق فایل‌های overview و deep برقرار نیست: ${pairCheck.error}`, 422);
      }
    }

    const preview = buildMatchPreviewFromExtraction({
      jobId: job.id,
      overview: isAiPair ? primaryDoc : null,
      deep: isAiPair ? secondaryDoc : null,
      dossier: !isAiPair ? primaryDoc : null,
      raw: !isAiPair ? secondaryDoc : null,
      report,
      sourceFileName: job.sourceFileName,
      sitePlayers: appData.players || [],
      matchFileSizeBytes: matchStat?.size || 0,
      rawFileSizeBytes: rawStat?.size || 0,
    });

    job.overviewPath = overviewName ? matchPath : '';
    job.deepPath = deepName ? rawPath : '';
    job.matchPath = matchPath;
    job.rawPath = rawPath;
    job.reportPath = reportPath;
    job.defaultFolderName = preview.defaultFolderName;
    job.preview = preview;
    job.status = 'ready';
    updateJobProgress(job, {
      stage: 'ready',
      stagePct: 100,
      detail: 'فایل دمو با موفقیت پردازش شد و تا زمان ثبت نتایج در کش موقت نگه داشته می‌شود.',
    });
    await persistDemoJobMeta(job);
  } catch (err) {
    if (job.aborted) {
      refundDemoJobQuotaOnce(job);
      demoJobs.delete(job.id);
      if (job.dir) {
        await fs.promises.rm(job.dir, { recursive: true, force: true }).catch(() => {});
      }
      return;
    }
    refundDemoJobQuotaOnce(job);
    job.status = 'error';
    job.error = clean(err?.message || 'خطا در پردازش فایل دمو', 300);
    updateJobProgress(job, {
      stage: 'error',
      stagePct: 0,
      detail: job.error,
    });
    await persistDemoJobMeta(job);
  }
}

configureDemoQueueHandlers({
  updateJobProgress,
  persistDemoJobMeta,
  processDemoJobInBackground,
});

function isRetryableSteamDownloadError(err, job, controller) {
  if (job?.aborted || controller?.signal?.aborted) return false;
  const code = String(err?.code || '').toUpperCase();
  if (
    code === 'INVALID_DEMO_HEADER' ||
    code === 'DEMO_BZ2_BOMB_DETECTED' ||
    code === 'DEMO_QUEUE_FULL'
  ) {
    return false;
  }
  const status = Number(err?.status || err?.statusCode || 0);
  if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
    return false;
  }
  if (code === 'TRUNCATED_STREAM') return true;
  const msg = `${err?.name || ''} ${err?.message || ''} ${err?.cause?.code || ''} ${err?.cause?.message || ''}`.toLowerCase();
  return /terminated|econnreset|etimedout|epipe|eai_again|socket hang up|und_err|fetch failed|premature close|network error|connection closed|other side closed/.test(
    msg
  );
}

function formatSteamDownloadErrorMessage(err, locale = 'fa') {
  const isEn = String(locale || '').toLowerCase().startsWith('en');
  const raw = String(err?.message || '').trim();
  const low = `${raw} ${err?.cause?.message || ''}`.toLowerCase();
  if (/terminated|other side closed|econnreset|premature close|socket hang up/.test(low)) {
    return isEn
      ? 'Steam replay server dropped the connection mid-download after several retries. Please try again in a moment.'
      : 'ارتباط با سرور دانلود استیم در حین دریافت فایل چند بار قطع شد؛ لطفاً چند لحظه دیگر دوباره تلاش کنید.';
  }
  if (/etimedout|timed out/.test(low)) {
    return isEn
      ? 'Connection to the Steam replay server timed out. Please try again.'
      : 'زمان انتظار برای دریافت فایل از سرور استیم به پایان رسید؛ لطفاً دوباره تلاش کنید.';
  }
  return raw || (isEn ? 'Failed to download demo from Steam.' : 'خطا در دانلود یا پردازش لینک دمو');
}

export async function downloadAndProcessDemoFromUrl(job, initialUrl) {
  const MAX_DOWNLOAD_ATTEMPTS = 4;
  const isEn = String(job?.locale || '').toLowerCase().startsWith('en');
  const controller = new AbortController();
  job.downloadAbortController = controller;
  let totalTimer = null;
  let idleTimer = null;
  const resetIdleTimer = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(
      () =>
        controller.abort(
          createError(
            isEn
              ? 'Timed out waiting for data from the Steam server.'
              : 'زمان انتظار برای دریافت داده از سرور استیم به پایان رسید.',
            504
          )
        ),
      DEMO_URL_IDLE_TIMEOUT_MS
    );
  };
  totalTimer = setTimeout(
    () =>
      controller.abort(
        createError(
          isEn ? 'Demo download exceeded the maximum allowed duration.' : 'دانلود فایل دمو بیش از حد مجاز طول کشید.',
          504
        )
      ),
    DEMO_URL_TOTAL_TIMEOUT_MS
  );
  resetIdleTimer();

  try {
    let totalBytes = 0;
    let downloadedBytes = 0;
    let headerChecked = false;
    let headerChunks = [];
    let lastProgressAt = 0;

    for (let attempt = 1; attempt <= MAX_DOWNLOAD_ATTEMPTS; attempt++) {
      if (job.aborted) {
        throw createError(isEn ? 'Demo download was cancelled.' : 'دریافت فایل دمو لغو شد.', 499);
      }

      const resumeOffset = attempt > 1 && downloadedBytes > 0 ? downloadedBytes : 0;
      updateJobProgress(job, {
        stage: 'uploading',
        stagePct: resumeOffset > 0 && totalBytes > 0
          ? Math.min(99, Math.max(2, Math.round((resumeOffset / totalBytes) * 100)))
          : Math.max(2, Number(job.progress?.stagePct || 2)),
        detail: resumeOffset > 0
          ? (isEn
              ? `Connection dropped — resuming Steam download (${(resumeOffset / 1048576).toFixed(1)} MB, attempt ${attempt}/${MAX_DOWNLOAD_ATTEMPTS})...`
              : `ارتباط قطع شد؛ در حال ادامهٔ دانلود از استیم (${(resumeOffset / 1048576).toFixed(1)} مگابایت، تلاش ${attempt} از ${MAX_DOWNLOAD_ATTEMPTS})...`)
          : (isEn
              ? 'Connecting to Steam replay server...'
              : 'در حال برقراری ارتباط با سرور دانلود استیم...'),
      });
      await persistDemoJobMeta(job);

      try {
        resetIdleTimer();
        const extraHeaders = resumeOffset > 0 ? { Range: `bytes=${resumeOffset}-` } : {};
        const res = await fetchDemoUrlFollowingSafeRedirects(initialUrl, controller.signal, { extraHeaders });

        if (!res.ok) {
          try { await res.body?.cancel(); } catch {}
          if (res.status === 416 && totalBytes > 0 && resumeOffset >= totalBytes) {
            break;
          }
          if (res.status === 404 || res.status === 410) {
            throw createError(
              isEn
                ? 'Demo file was not found or has expired on Steam (replay links typically stay live for ~2 weeks).'
                : 'فایل دمو در این لینک استیم یافت نشد یا منقضی شده است (لینک‌های استیم معمولاً حدود ۲ هفته فعال می‌مانند).',
              404
            );
          }
          throw createError(
            isEn
              ? `Steam server failed to send the demo file (HTTP ${res.status}).`
              : `سرور استیم نتوانست فایل دمو را ارسال کند (کد ${res.status}).`,
            502
          );
        }

        const contentType = String(res.headers.get('content-type') || '').toLowerCase();
        if (contentType.includes('text/html') || contentType.includes('application/json') || contentType.includes('text/xml')) {
          try { await res.body?.cancel(); } catch {}
          throw createError(
            isEn
              ? 'The link returned a web page instead of a demo file; the replay may have expired.'
              : 'لینک واردشده به جای فایل دمو یک صفحه متنی برگرداند؛ احتمالاً دمو در استیم منقضی شده است.',
            422
          );
        }

        const contentRange = String(res.headers.get('content-range') || '');
        const rangeMatch = contentRange.match(/^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i);
        const isResumed206 = res.status === 206 && rangeMatch && Number(rangeMatch[1]) === resumeOffset;

        if (isResumed206) {
          const parsedTotal = rangeMatch[3] !== '*' ? Number(rangeMatch[3]) : 0;
          if (parsedTotal > 0) totalBytes = parsedTotal;
        } else {
          const contentLengthHeader = Number(res.headers.get('content-length') || 0);
          totalBytes = Number.isFinite(contentLengthHeader) && contentLengthHeader > 0 ? contentLengthHeader : 0;
          downloadedBytes = 0;
          headerChecked = false;
          headerChunks = [];
        }

        if (totalBytes > DEMO_MAX_BYTES) {
          try { await res.body?.cancel(); } catch {}
          throw createError(
            isEn ? 'Demo file exceeds the 600 MB limit.' : 'حجم فایل دمو بیشتر از سقف مجاز ۶۰۰ مگابایت است.',
            413
          );
        }
        if (totalBytes > 0) {
          job.fileSize = totalBytes;
        }

        if (!res.body) {
          throw createError(
            isEn ? 'Steam server returned an empty response body.' : 'پاسخ دریافتی از سرور استیم بدون بدنهٔ فایل بود.',
            502
          );
        }

        const nodeStream = Readable.fromWeb(res.body);
        const writeStream = fs.createWriteStream(job.uploadPath, { flags: isResumed206 ? 'a' : 'w' });

        await new Promise((resolve, reject) => {
          let done = false;
          const fail = (err) => {
            if (done) return;
            done = true;
            try { nodeStream.destroy(); } catch {}
            try { writeStream.destroy(); } catch {}
            reject(err);
          };

          writeStream.on('error', (err) => fail(createError(`خطا در ذخیره موقت فایل دمو: ${err.message}`, 500)));
          writeStream.on('finish', () => {
            if (done) return;
            done = true;
            resolve();
          });

          nodeStream.on('error', (err) => {
            if (job.aborted) return fail(createError(isEn ? 'Demo download was cancelled.' : 'دریافت فایل دمو لغو شد.', 499));
            const reason = controller.signal.reason;
            fail(reason instanceof Error ? reason : err);
          });

          nodeStream.on('data', (chunk) => {
            resetIdleTimer();
            if (job.aborted) {
              fail(createError(isEn ? 'Demo download was cancelled.' : 'دریافت فایل دمو لغو شد.', 499));
              return;
            }
            downloadedBytes += chunk.length;
            if (downloadedBytes > DEMO_MAX_BYTES) {
              fail(createError(isEn ? 'Downloaded file exceeded 600 MB.' : 'حجم فایل دریافتی از حد مجاز ۶۰۰ مگابایت بیشتر شد.', 413));
              return;
            }

            if (!headerChecked) {
              headerChunks.push(chunk);
              const merged = Buffer.concat(headerChunks);
              if (merged.length >= 8) {
                headerChecked = true;
                headerChunks = [];
                const hdrCheck = inspectDemoMagicHeader(merged, job.isCompressed, job.locale || 'fa');
                if (!hdrCheck.ok) {
                  const hdrErr = createError(hdrCheck.error, 422);
                  hdrErr.code = hdrCheck.code;
                  fail(hdrErr);
                  return;
                }
              }
            }

            if (!writeStream.write(chunk)) {
              nodeStream.pause();
              writeStream.once('drain', () => nodeStream.resume());
            }

            const now = Date.now();
            if (now - lastProgressAt >= 350) {
              lastProgressAt = now;
              const dlMb = (downloadedBytes / (1024 * 1024)).toFixed(1);
              const pct = totalBytes > 0
                ? Math.min(99, Math.max(2, Math.round((downloadedBytes / totalBytes) * 100)))
                : Math.min(90, 5 + Math.round((downloadedBytes / (1024 * 1024)) * 0.7));
              const detail = totalBytes > 0
                ? (isEn
                    ? `Downloading from Steam: ${dlMb} / ${(totalBytes / (1024 * 1024)).toFixed(1)} MB`
                    : `در حال دانلود از سرور استیم: ${dlMb} از ${(totalBytes / (1024 * 1024)).toFixed(1)} مگابایت`)
                : (isEn
                    ? `Downloading from Steam: ${dlMb} MB received...`
                    : `در حال دانلود از سرور استیم: ${dlMb} مگابایت دریافت شد...`);
              updateJobProgress(job, { stage: 'uploading', stagePct: pct, detail });
            }
          });

          nodeStream.on('end', () => {
            if (done) return;
            writeStream.end();
          });
        });

        if (totalBytes > 0 && downloadedBytes < totalBytes) {
          const truncErr = new Error('terminated');
          truncErr.code = 'TRUNCATED_STREAM';
          throw truncErr;
        }
        break;
      } catch (attemptErr) {
        if (attempt < MAX_DOWNLOAD_ATTEMPTS && isRetryableSteamDownloadError(attemptErr, job, controller)) {
          const delayMs = 800 * attempt;
          await new Promise((r) => setTimeout(r, delayMs));
          continue;
        }
        throw attemptErr;
      }
    }

    if (downloadedBytes <= 0) {
      throw createError(
        isEn ? 'The downloaded Steam demo file was empty.' : 'فایل دریافت‌شده از لینک استیم خالی بود.',
        422
      );
    }

    job.fileSize = totalBytes || downloadedBytes;
    job.receivedBytes = downloadedBytes;
    job.receivedChunks = 1;
    job.totalChunks = 1;
    updateJobProgress(job, {
      stage: job.isCompressed ? 'decompressing' : 'decoding',
      stagePct: 0,
      detail: job.isCompressed
        ? (isEn ? 'Download complete — extracting .dem from .bz2...' : 'دانلود از استیم کامل شد؛ در حال استخراج فایل .dem از .bz2...')
        : (isEn ? 'Download complete — decoding demo...' : 'دانلود از استیم کامل شد؛ در حال دیکدینگ دمو...'),
    });
    await persistDemoJobMeta(job);
    enqueueDemoProcessingJob(job, { locale: job.locale || 'fa' });
  } catch (err) {
    refundDemoJobQuotaOnce(job);
    await fs.promises.rm(job.uploadPath, { force: true }).catch(() => {});
    if (job.aborted) {
      demoJobs.delete(job.id);
      if (job.dir) await fs.promises.rm(job.dir, { recursive: true, force: true }).catch(() => {});
      return;
    }
    job.status = 'error';
    job.error = clean(formatSteamDownloadErrorMessage(err, job.locale || 'fa'), 300);
    updateJobProgress(job, {
      stage: 'error',
      stagePct: 0,
      detail: job.error,
    });
    await persistDemoJobMeta(job);
  } finally {
    job.downloadAbortController = null;
    if (idleTimer) clearTimeout(idleTimer);
    if (totalTimer) clearTimeout(totalTimer);
  }
}

export function normalizeDemoMapName(rawMap) {
  const cleaned = clean(rawMap, 60);
  const key = cleaned.toLowerCase().replace(/^(?:de_|cs_|ar_)/, '').trim();
  const aliases = {
    dust2: 'Dust II',
    'dust 2': 'Dust II',
    'dust ii': 'Dust II',
    mirage: 'Mirage',
    train: 'Train',
    nuke: 'Nuke',
    overpass: 'Overpass',
    inferno: 'Inferno',
    ancient: 'Ancient',
    cache: 'Cache',
    anubis: 'Anubis',
  };
  return aliases[key] || DEFAULT_MAPS.find((m) => m.name.toLowerCase() === key)?.name || cleaned;
}

export function normMatchToken(str) {
  const s = String(str || '')
    .replace(/\u064a/g, '\u06cc')
    .replace(/\u0643/g, '\u06a9')
    .replace(/[Ξξ]/g, 'e').replace(/[Λλ]/g, 'a').replace(/[Øø]/g, 'o')
    .toLowerCase()
    .replace(/^\[[^\]]+\]\s*/, '')
    .replace(/^(?:dr\.|cpt\.|general_|mr\.|pro_)/i, '');
  return s.replace(/[^a-z0-9\u0600-\u06ff]+/g, '').trim();
}

export function splitNamePartsForMatch(name) {
  const raw = String(name || '').trim();
  if (!raw) return [];
  const out = [raw];
  raw.split(/[\/|()\[\]\-]+/).forEach((seg) => {
    const t = seg.trim();
    if (t && !out.includes(t)) out.push(t);
  });
  return out;
}

export function suggestSitePlayerId(names, sitePlayers) {
  const candidates = (Array.isArray(names) ? names : [names]).flatMap((x) => splitNamePartsForMatch(x)).filter(Boolean);
  if (!candidates.length || !Array.isArray(sitePlayers) || !sitePlayers.length) return '';

  const siteTokensList = sitePlayers.map((p) => {
    const parts = [
      ...splitNamePartsForMatch(p?.name),
      ...splitNamePartsForMatch(p?.username),
    ];
    const tokens = Array.from(new Set(parts.map(normMatchToken).filter(Boolean)));
    return { id: String(p.id), tokens };
  });

  // Pass 1: exact normalized name match (full name, segment, or username)
  for (const name of candidates) {
    const nNorm = normMatchToken(name);
    if (!nNorm) continue;
    const exact = siteTokensList.find((sp) => sp.tokens.includes(nNorm));
    if (exact) return exact.id;
  }

  // Pass 2: best partial / stem overlap (at least 3 chars)
  let bestId = '';
  let bestLen = 0;
  for (const name of candidates) {
    const nNorm = normMatchToken(name);
    if (nNorm.length < 3) continue;
    const nNoDigits = nNorm.replace(/\d+$/, '');
    for (const sp of siteTokensList) {
      for (const pNorm of sp.tokens) {
        if (pNorm.length < 3) continue;
        const pNoDigits = pNorm.replace(/\d+$/, '');
        const matched =
          pNorm.includes(nNorm) ||
          nNorm.includes(pNorm) ||
          (nNoDigits.length >= 3 && pNoDigits.length >= 3 && (pNoDigits.includes(nNoDigits) || nNoDigits.includes(pNoDigits)));
        if (matched) {
          const scoreLen = Math.min(nNorm.length, pNorm.length);
          if (scoreLen > bestLen) {
            bestLen = scoreLen;
            bestId = sp.id;
          }
        }
      }
    }
  }
  return bestId;
}

export function verifyAiPairConsistency(overview, deep) {
  if (!overview || !deep) {
    return { ok: false, error: 'یکی از فایل‌های overview یا deep ناموجود است.' };
  }
  const ovMid = overview?.provenance?.match_id;
  const dpMid = deep?.provenance?.match_id;
  if (!ovMid || !dpMid || String(ovMid).trim() !== String(dpMid).trim()) {
    return { ok: false, error: `عدم تطابق match_id: overview=${ovMid} در برابر deep=${dpMid}` };
  }
  const ovSha = overview?.provenance?.source_sha256;
  const dpSha = deep?.provenance?.source_sha256;
  if (!ovSha || !dpSha || String(ovSha).toLowerCase() !== String(dpSha).toLowerCase()) {
    return { ok: false, error: `عدم تطابق source_sha256: overview=${ovSha} در برابر deep=${dpSha}` };
  }
  const ovDeepSha = overview?.provenance?.deep_file_sha256;
  if (ovDeepSha && deep._fileSha && String(ovDeepSha).toLowerCase() !== String(deep._fileSha).toLowerCase()) {
    return { ok: false, error: `عدم تطابق deep_file_sha256: overview=${ovDeepSha} در برابر فایل=${deep._fileSha}` };
  }
  return { ok: true, match_id: ovMid, source_sha256: ovSha };
}

export function buildMatchPreviewFromExtraction({
  jobId,
  overview = null,
  deep = null,
  dossier = null,
  raw = null,
  report = null,
  sourceFileName = '',
  sitePlayers = [],
  matchFileSizeBytes = 0,
  rawFileSizeBytes = 0,
}) {
  const normSideVal = (v) => {
    const s = String(v ?? '').trim().toUpperCase();
    if (s === '3' || s === 'CT' || /COUNTER/i.test(s)) return 'CT';
    if (s === '2' || s === 'T' || /TERROR/i.test(s)) return 'T';
    return '';
  };

  // Primary contract: cs2-ai-overview + cs2-ai-deep
  if (overview && overview.contract === 'cs2-ai-overview') {
    const mapName = normalizeDemoMapName(overview.match?.map_name || report?.map_name || '');
    const teams = Array.isArray(overview.teams) ? overview.teams : [];
    const t0 = teams[0] || { team_id: 'team:initial-ct', score: null };
    const t1 = teams[1] || { team_id: 'team:initial-t', score: null };

    const reportResult = Array.isArray(report?.results) && report.results[0] ? report.results[0] : (report || {});
    const webPreview = reportResult?.web_preview || report?.web_preview || {};
    const mvpsBySid = webPreview?.mvps_by_steamid || {};
    const namesSeenBySid = webPreview?.names_seen_by_steamid || {};
    const scoreboardBySid = webPreview?.scoreboard_by_steamid || {};

    const allRounds = Array.isArray(overview.rounds) ? overview.rounds : [];
    const knifeRoundsSkipped = allRounds.filter(
      (r) => r?.phase === 'knife' || String(r?.round_summary || '').toLowerCase().includes('knife')
    ).length;
    const sourceRoundsForScore = allRounds.filter(
      (r) => r?.phase !== 'knife' && !String(r?.round_summary || '').toLowerCase().includes('knife')
    );

    let group1Score = 0;
    let group2Score = 0;
    const roundWinners = [];

    const sideByHalfT0 = new Map();
    const sideByHalfT1 = new Map();
    for (const entry of (Array.isArray(t0.side_by_half) ? t0.side_by_half : [])) {
      if (entry?.half != null && (entry.side === 'CT' || entry.side === 'T')) {
        sideByHalfT0.set(Number(entry.half), entry.side);
      }
    }
    for (const entry of (Array.isArray(t1.side_by_half) ? t1.side_by_half : [])) {
      if (entry?.half != null && (entry.side === 'CT' || entry.side === 'T')) {
        sideByHalfT1.set(Number(entry.half), entry.side);
      }
    }
    const resolveGroupForSideAndHalf = (side, halfVal, roundNumVal) => {
      if (side !== 'CT' && side !== 'T') return 0;
      const rn = Number(roundNumVal) || 1;
      const h = Number(halfVal) || (rn <= 24 ? Math.floor((rn - 1) / 12) + 1 : 3 + Math.floor((rn - 25) / 3));
      const s0 = sideByHalfT0.get(h);
      const s1 = sideByHalfT1.get(h);
      if (s0 === side) return 1;
      if (s1 === side) return 2;
      // Standard CS2 MR12 / MR3 side swap fallback when side_by_half entry is absent
      const swapped = (h % 2 === 0);
      if (side === 'CT') return swapped ? 2 : 1;
      return swapped ? 1 : 2;
    };

    sourceRoundsForScore.forEach((r, idx) => {
      let wGroup = 0;
      if (r?.winner_team_id === t0.team_id) wGroup = 1;
      else if (r?.winner_team_id === t1.team_id) wGroup = 2;
      else if (r?.winner_side === 'CT' || r?.winner_side === 'T') {
        wGroup = resolveGroupForSideAndHalf(r.winner_side, r.half, r.round_number ?? (idx + 1));
      }

      if (wGroup === 1) {
        group1Score += 1;
        roundWinners.push(1);
      } else if (wGroup === 2) {
        group2Score += 1;
        roundWinners.push(2);
      }
    });

    if (t0.score != null && t1.score != null) {
      const ov1 = Number(t0.score);
      const ov2 = Number(t1.score);
      if (Number.isFinite(ov1) && Number.isFinite(ov2) && ov1 >= 0 && ov2 >= 0) {
        const headerHasScore = ov1 > 0 || ov2 > 0;
        const roundsEmpty = group1Score === 0 && group2Score === 0;
        if (headerHasScore && (roundsEmpty || group1Score !== ov1 || group2Score !== ov2)) {
          group1Score = ov1;
          group2Score = ov2;
        }
      }
    }

    const liveRoundsCount = Math.max(sourceRoundsForScore.length, group1Score + group2Score, 1);
    const rawPlayers = Array.isArray(overview.players) ? overview.players : [];

    const players = rawPlayers.map((p) => {
      const pid = String(p.player_id || '');
      const sid = pid.replace(/^steam:/, '');
      const st = p.stats || {};
      const sb = scoreboardBySid[sid] || {};
      const displayName = clean(p.display_name || sb.name || sid, 60);
      const namesSeen = Array.isArray(namesSeenBySid[sid]) ? namesSeenBySid[sid] : [displayName];

      const kills = st.kills != null ? Math.max(0, Math.round(num(st.kills))) : (sb.kills != null ? Math.max(0, Math.round(num(sb.kills))) : 0);
      const deaths = st.deaths != null ? Math.max(0, Math.round(num(st.deaths))) : (sb.deaths != null ? Math.max(0, Math.round(num(sb.deaths))) : 0);
      const assists = st.assists != null ? Math.max(0, Math.round(num(st.assists))) : (sb.assists != null ? Math.max(0, Math.round(num(sb.assists))) : 0);
      const headshots = st.headshot_kills != null ? Math.max(0, Math.round(num(st.headshot_kills))) : (sb.headshot_kills != null ? Math.max(0, Math.round(num(sb.headshot_kills))) : 0);
      const hs = kills > 0 ? Math.min(100, Math.round((headshots / kills) * 100)) : 0;
      const damage = st.damage_dealt != null ? Math.max(0, Math.round(num(st.damage_dealt))) : (sb.damage_dealt != null ? Math.max(0, Math.round(num(sb.damage_dealt))) : 0);
      const adr = st.adr != null
        ? Math.round(num(st.adr) * 10) / 10
        : (liveRoundsCount > 0 && damage > 0 ? Math.round((damage / liveRoundsCount) * 10) / 10 : 0);
      const ef = st.enemy_blinds != null ? Math.max(0, Math.round(num(st.enemy_blinds))) : (sb.enemy_blinds != null ? Math.max(0, Math.round(num(sb.enemy_blinds))) : 0);
      const ud = st.utility_damage != null ? Math.max(0, Math.round(num(st.utility_damage))) : (sb.utility_damage != null ? Math.max(0, Math.round(num(sb.utility_damage))) : 0);
      const mvp = mvpsBySid[sid] != null ? Math.max(0, Math.round(num(mvpsBySid[sid]))) : (sb.mvps != null ? Math.max(0, Math.round(num(sb.mvps))) : 0);

      const group = (p.team_id && p.team_id === t1.team_id) ? 2 : 1;

      return {
        steamid: sid,
        playerId: pid,
        displayName,
        namesSeen,
        group,
        kills,
        deaths,
        assists,
        hs,
        headshots,
        damage,
        adr,
        ef,
        ud,
        mvp,
        openingKills: st.opening_kills != null ? Math.max(0, Math.round(num(st.opening_kills))) : 0,
        tradeKills: st.trade_kills != null ? Math.max(0, Math.round(num(st.trade_kills))) : 0,
        flashAssists: sb.flash_assists != null ? Math.max(0, Math.round(num(sb.flash_assists))) : 0,
        clutchesWon: sb.clutches_won != null ? Math.max(0, Math.round(num(sb.clutches_won))) : 0,
        kast: st.kast_pct != null ? Math.round(num(st.kast_pct)) : null,
        suggestedSitePlayerId: suggestSitePlayerId([displayName, ...namesSeen], sitePlayers),
      };
    });

    const g1Count = players.filter((p) => p.group === 1).length;
    const g2Count = players.filter((p) => p.group === 2).length;
    if (players.length >= 6 && (g1Count === 0 || g2Count === 0)) {
      const half = Math.ceil(players.length / 2);
      players.forEach((p, idx) => {
        p.group = idx < half ? 1 : 2;
      });
    }

    players.sort((a, b) => a.group - b.group || b.kills - a.kills || a.displayName.localeCompare(b.displayName));

    const datePart = String(overview.provenance?.extracted_at_utc || new Date().toISOString()).slice(0, 10);
    const rawDefaultFolder = `${datePart} ${mapName || 'CS2'}`.replace(/[<>:"/\\|?*]+/g, ' ').trim();
    const fnDateMatch = String(sourceFileName || '').match(/(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})(?:[-_.T ]?(\d{2})[-_.]?(\d{2}))?/);
    let matchTimeIso = null;
    if (fnDateMatch) {
      const [, y, mo, d, hh = '00', mm = '00'] = fnDateMatch;
      const candidate = new Date(`${y}-${mo}-${d}T${hh}:${mm}:00`);
      if (!Number.isNaN(candidate.getTime())) {
        matchTimeIso = `${y}-${mo}-${d}T${hh}:${mm}`;
      }
    }

    const combinedWarnings = [
      ...(Array.isArray(overview.quality?.warnings) ? overview.quality.warnings : []),
      ...(Array.isArray(report?.warnings) ? report.warnings : []),
    ];

    return {
      jobId,
      sourceFileName,
      defaultFolderName: rawDefaultFolder.slice(0, 80),
      matchTimeIso,
      mapName,
      group1Score,
      group2Score,
      team1Score: group1Score,
      team2Score: group2Score,
      roundWinners,
      totalRoundsRecorded: sourceRoundsForScore.length || (group1Score + group2Score),
      knifeRoundsSkipped,
      players,
      qualityStatus: overview.quality?.status || 'valid',
      reportSummary: {
        elapsedSeconds: reportResult?.elapsed_seconds ?? report?.elapsed_seconds ?? null,
        warningsCount: combinedWarnings.length,
        matchFileSizeBytes: matchFileSizeBytes || 0,
        rawFileSizeBytes: rawFileSizeBytes || 0,
      },
      warnings: Array.from(new Set(combinedWarnings)).slice(0, 10),
    };
  }

  // Legacy cs2-match-dossier + cs2-demo-extraction fallback
  const mapName = normalizeDemoMapName(dossier?.match?.map_name || report?.map_name || '');
  const resolveRoundSide = (r) => {
    let ws = String(r?.result?.winner_side || '').trim().toUpperCase();
    if (ws === 'CT' || ws === 'COUNTER-TERRORIST' || ws === 'COUNTERTERRORIST' || ws === '3') return 'CT';
    if (ws === 'T' || ws === 'TERRORIST' || ws === '2') return 'T';
    const wRaw = String(r?.result?.winner ?? r?.result?.winner_value ?? r?.result?.winner_side_raw ?? '').trim().toUpperCase();
    if (wRaw === '3' || wRaw === 'CT' || /COUNTER/i.test(wRaw)) return 'CT';
    if (wRaw === '2' || wRaw === 'T' || /TERROR/i.test(wRaw)) return 'T';
    const reason = String(r?.result?.reason || r?.result?.reason_name || '').toUpperCase();
    if (/CT|DEFUSED|SAVED|RESCUED/i.test(reason)) return 'CT';
    if (/TERRORIST|BOMBED/i.test(reason)) return 'T';
    return '';
  };

  const allRounds = [...(Array.isArray(dossier?.rounds) ? dossier.rounds : [])].sort(
    (a, b) => num(a?.round_number) - num(b?.round_number)
  );
  const knifeRoundsSkipped = allRounds.filter((r) => Boolean(r?.result?.is_knife_round)).length;
  const nonKnifeRounds = allRounds.filter((r) => {
    if (r?.result?.is_knife_round) return false;
    const ws = resolveRoundSide(r);
    if (ws) {
      r.result = r.result || {};
      r.result.winner_side = ws;
    }
    return true;
  });
  const liveRounds = nonKnifeRounds.filter((r) => Boolean(resolveRoundSide(r)));

  const group1Sids = new Set();
  const group2Sids = new Set();
  const groupVotes = new Map();
  const addVote = (sid, g) => {
    if (!sid || (g !== 1 && g !== 2)) return;
    let v = groupVotes.get(sid);
    if (!v) {
      v = { g1: 0, g2: 0 };
      groupVotes.set(sid, v);
    }
    if (g === 1) v.g1 += 1;
    else v.g2 += 1;
  };

  nonKnifeRounds.forEach((r, idx) => {
    const isFirstHalf = idx < 12;
    (r.players || []).forEach((rp) => {
      const sid = String(rp?.steamid || '').trim();
      const s = normSideVal(rp?.side);
      if (!sid || !s) return;
      const g = (isFirstHalf ? (s === 'CT' ? 1 : 2) : (s === 'CT' ? 2 : 1));
      addVote(sid, g);
      if (idx === 0) {
        if (s === 'CT') group1Sids.add(sid);
        else if (s === 'T') group2Sids.add(sid);
      }
    });
  });

  let group1Score = 0;
  let group2Score = 0;
  const roundWinners = [];
  nonKnifeRounds.forEach((r, idx) => {
    const ws = resolveRoundSide(r);
    if (!ws) return;
    const isFirstHalf = idx < 12;
    const wGroup = (isFirstHalf ? (ws === 'CT' ? 1 : 2) : (ws === 'CT' ? 2 : 1));
    if (wGroup === 1) {
      group1Score += 1;
      roundWinners.push(1);
    } else {
      group2Score += 1;
      roundWinners.push(2);
    }
  });

  const timelineStats = new Map();
  const rawKills = Array.isArray(raw?.demo?.datasets?.kills) ? raw.demo.datasets.kills : [];
  const rawDamages = Array.isArray(raw?.demo?.datasets?.damages) ? raw.demo.datasets.damages : [];
  const utilWeaponRe = /^(weapon_)?(hegrenade|inferno|molotov|incgrenade|flashbang|smokegrenade|decoy)$/i;

  const rawStats = new Map();
  const ensureRawStat = (sid) => {
    let s = rawStats.get(sid);
    if (!s) {
      s = { kills: 0, deaths: 0, assists: 0, hs: 0, dmg: 0, ef: 0, ud: 0, ok: 0, tk: 0, ctVotes: 0, tVotes: 0 };
      rawStats.set(sid, s);
    }
    return s;
  };

  rawKills.forEach((k) => {
    const aSid = String(k?.attacker_steamid || k?.attacker_steam_id || '').trim();
    const vSid = String(k?.victim_steamid || k?.victim_steam_id || '').trim();
    const assSid = String(k?.assister_steamid || k?.assister_steam_id || '').trim();
    const aSide = normSideVal(k?.attacker_side);
    const vSide = normSideVal(k?.victim_side);
    if (aSid && aSid !== '0' && aSid !== vSid) {
      const ae = ensureRawStat(aSid);
      ae.kills += 1;
      if (k?.headshot) ae.hs += 1;
      if (k?.is_trade) ae.tk += 1;
      if (aSide === 'CT') ae.ctVotes += 1;
      else if (aSide === 'T') ae.tVotes += 1;
    }
    if (vSid && vSid !== '0' && vSid !== aSid) {
      const ve = ensureRawStat(vSid);
      ve.deaths += 1;
      if (vSide === 'CT') ve.ctVotes += 1;
      else if (vSide === 'T') ve.tVotes += 1;
    }
    if (assSid && assSid !== '0' && assSid !== aSid && assSid !== vSid) {
      ensureRawStat(assSid).assists += 1;
    }
  });

  rawDamages.forEach((dm) => {
    const aSid = String(dm?.attacker_steamid || dm?.attacker_steam_id || '').trim();
    const aSide = normSideVal(dm?.attacker_side);
    const vSide = normSideVal(dm?.victim_side);
    if (aSid && aSid !== '0' && (!aSide || !vSide || aSide !== vSide)) {
      const amount = num(dm?.dmg_health ?? dm?.damage ?? dm?.dmg ?? dm?.damage_health);
      const de = ensureRawStat(aSid);
      de.dmg += amount;
      if (utilWeaponRe.test(String(dm?.weapon || ''))) {
        de.ud += amount;
      }
      if (aSide === 'CT') de.ctVotes += 1;
      else if (aSide === 'T') de.tVotes += 1;
    }
  });

  const rawBlinds = Array.isArray(raw?.demo?.datasets?.blinds) ? raw.demo.datasets.blinds : [];
  rawBlinds.forEach((bl) => {
    const aSid = String(bl?.attacker_steamid || bl?.attacker_steam_id || '').trim();
    const aSide = normSideVal(bl?.attacker_side);
    const vSide = normSideVal(bl?.victim_side);
    if (aSid && aSid !== '0' && aSide && vSide && aSide !== vSide && num(bl?.duration) >= 0.45) {
      ensureRawStat(aSid).ef += 1;
    }
  });

  const mvpFallbackBySid = new Map();
  const mvpRows = raw?.demo?.events?.tables?.round_mvp || [];
  if (Array.isArray(mvpRows)) {
    mvpRows.forEach((row) => {
      const sid = String(row?.userid_steamid || row?.steamid || row?.user_steamid || '').trim();
      if (sid && sid !== '0') {
        mvpFallbackBySid.set(sid, (mvpFallbackBySid.get(sid) || 0) + 1);
      }
    });
  }

  const rawPlayerSideBySid = new Map();
  (Array.isArray(raw?.demo?.datasets?.players) ? raw.demo.datasets.players : []).forEach((rp) => {
    const rsid = String(rp?.steamid || '').trim();
    const rside = normSideVal(rp?.side);
    if (rsid && (rside === 'CT' || rside === 'T') && !rawPlayerSideBySid.has(rsid)) {
      rawPlayerSideBySid.set(rsid, rside);
    }
  });

  const pickPositive = (...vals) => {
    for (const v of vals) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) return n;
    }
    return 0;
  };

  const liveRoundsCount = Math.max(nonKnifeRounds.length, liveRounds.length, group1Score + group2Score, 1);
  const rawPlayers = Array.isArray(dossier?.players) ? dossier.players : [];

  const players = rawPlayers.map((p) => {
    const sid = String(p?.steamid || '').trim();
    const agg = p?.match_aggregate_from_decoder || {};
    const tl = timelineStats.get(sid) || {};
    const rw = rawStats.get(sid) || {};

    const rKills = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.kills), 0);
    const rDeaths = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.deaths), 0);
    const rAssists = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.assists), 0);
    const rDmg = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.damage_dealt), 0);
    const rHs = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.headshot_kills), 0);
    const rOpen = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.opening_kills), 0);
    const rTrade = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.trade_kills), 0);
    const rFlash = nonKnifeRounds.reduce((acc, r) => acc + num(r.players?.find((x) => x.steamid === sid)?.stats?.flash_assists), 0);

    const preferAgg = agg && num(agg.rounds_played) > 0;
    const kills = Math.round(preferAgg ? pickPositive(agg.kills, rKills, tl.kills, rw.kills) : pickPositive(rKills, tl.kills, rw.kills, agg.kills));
    const deaths = Math.round(preferAgg ? pickPositive(agg.deaths, rDeaths, tl.deaths, rw.deaths) : pickPositive(rDeaths, tl.deaths, rw.deaths, agg.deaths));
    const assists = Math.round(preferAgg ? pickPositive(agg.assists, rAssists, tl.assists, rw.assists) : pickPositive(rAssists, tl.assists, rw.assists, agg.assists));
    const headshots = Math.round(preferAgg ? pickPositive(agg.headshots, rHs, tl.hs, rw.hs) : pickPositive(rHs, tl.hs, rw.hs, agg.headshots));
    const hs = kills > 0 ? Math.min(100, Math.round((headshots / kills) * 100)) : 0;
    const damage = Math.round(preferAgg ? pickPositive(agg.dmg, rDmg, tl.damage, rw.dmg) : pickPositive(rDmg, tl.damage, rw.dmg, agg.dmg));
    const aggAdr = num(agg.adr);
    const adr = liveRoundsCount > 0 && damage > 0
      ? Math.round((damage / liveRoundsCount) * 10) / 10
      : (aggAdr > 0 ? Math.round(aggAdr * 10) / 10 : 0);
    const ef = Math.round(preferAgg
      ? pickPositive(agg.enemies_flashed, agg.ef, tl.ef, rw.ef)
      : pickPositive(tl.ef, rw.ef, agg.enemies_flashed, agg.ef));
    const ud = Math.round(preferAgg
      ? pickPositive(agg.utility_damage, agg.ud, tl.ud, rw.ud)
      : pickPositive(tl.ud, rw.ud, agg.utility_damage, agg.ud));
    const mvp = Math.round(pickPositive(agg.mvps, agg.mvp, mvpFallbackBySid.get(sid)));

    const votes = groupVotes.get(sid);
    let group = 1;
    if (votes && votes.g2 !== votes.g1) {
      group = votes.g2 > votes.g1 ? 2 : 1;
    } else if (group2Sids.has(sid) && !group1Sids.has(sid)) {
      group = 2;
    } else if (group1Sids.has(sid) && !group2Sids.has(sid)) {
      group = 1;
    } else {
      const rawSideVote = (rw.ctVotes || 0) !== (rw.tVotes || 0)
        ? ((rw.tVotes || 0) > (rw.ctVotes || 0) ? 'T' : 'CT')
        : '';
      const fallbackSide = String(p?.sides_seen?.[0] || rawPlayerSideBySid.get(sid) || rawSideVote || '').trim().toUpperCase();
      group = (fallbackSide === 'T' || fallbackSide === '2') ? 2 : 1;
    }
    const displayName = clean(p?.display_name || p?.names_seen?.[0] || sid, 60);

    return {
      steamid: sid,
      playerId: String(p?.player_id || `steam:${sid}`),
      displayName,
      namesSeen: Array.isArray(p?.names_seen) ? p.names_seen : [displayName],
      group,
      kills,
      deaths,
      assists,
      hs,
      headshots,
      damage,
      adr,
      ef,
      ud,
      mvp,
      openingKills: Math.round(pickPositive(rOpen, agg.opening_kills)),
      tradeKills: Math.round(pickPositive(rTrade, agg.trade_kills)),
      flashAssists: Math.round(pickPositive(rFlash, agg.flash_assists)),
      clutchesWon: Math.round(num(agg.clutches_won ?? 0)),
      kast: agg.kast != null ? Math.round(num(agg.kast <= 1 ? agg.kast * 100 : agg.kast)) : null,
      suggestedSitePlayerId: suggestSitePlayerId([displayName, ...(p?.names_seen || [])], sitePlayers),
    };
  });

  const g1Count = players.filter((p) => p.group === 1).length;
  const g2Count = players.filter((p) => p.group === 2).length;
  if (players.length >= 6 && (g1Count === 0 || g2Count === 0)) {
    const half = Math.ceil(players.length / 2);
    players.forEach((p, idx) => {
      p.group = idx < half ? 1 : 2;
    });
  }

  players.sort((a, b) => a.group - b.group || b.kills - a.kills || a.displayName.localeCompare(b.displayName));

  const datePart = String(dossier?.provenance?.extracted_at_utc || new Date().toISOString()).slice(0, 10);
  const rawDefaultFolder = `${datePart} ${mapName || 'CS2'}`.replace(/[<>:"/\\|?*]+/g, ' ').trim();
  const fnDateMatch = String(sourceFileName || '').match(/(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})(?:[-_.T ]?(\d{2})[-_.]?(\d{2}))?/);
  let matchTimeIso = null;
  if (fnDateMatch) {
    const [, y, mo, d, hh = '00', mm = '00'] = fnDateMatch;
    const candidate = new Date(`${y}-${mo}-${d}T${hh}:${mm}:00`);
    if (!Number.isNaN(candidate.getTime())) {
      matchTimeIso = `${y}-${mo}-${d}T${hh}:${mm}`;
    }
  }

  return {
    jobId,
    sourceFileName,
    defaultFolderName: rawDefaultFolder.slice(0, 80),
    matchTimeIso,
    mapName,
    group1Score,
    group2Score,
    roundWinners,
    totalRoundsRecorded: nonKnifeRounds.length || liveRounds.length || (group1Score + group2Score),
    knifeRoundsSkipped,
    players,
    reportSummary: {
      elapsedSeconds: report?.elapsed_seconds ?? null,
      warningsCount: Array.isArray(report?.warnings) ? report.warnings.length : 0,
      matchFileSizeBytes: matchFileSizeBytes || 0,
      rawFileSizeBytes: rawFileSizeBytes || dossier?.provenance?.raw_archive?.file_size_bytes || 0,
    },
    warnings: (Array.isArray(dossier?.coverage?.warnings) ? dossier.coverage.warnings : [])
      .filter((w) => !/round boundaries reconstructed|warmup.*relaxed|warmup flag bypassed|parseEvents extra props/i.test(String(w || '')))
      .slice(0, 10),
  };
}

export function cleanUserDriveToken(raw) {
  let s = String(raw || '').trim();
  if (/^Bearer\s+/i.test(s)) s = s.slice(7).trim();
  if (!s || s.length < 16 || s.length > 4096 || /\s/.test(s)) return '';
  return s;
}

export function isDriveAuthOrQuotaError(err) {
  const status = Number(err?.status || 0);
  const reason = String(err?.driveReason || '');
  const msg = String(err?.message || '');
  return (
    status === 401 ||
    status === 403 ||
    /storageQuotaExceeded|insufficientPermissions|insufficientFilePermissions|authError|unauthorized/i.test(reason) ||
    /storageQuotaExceeded|insufficientPermissions|insufficientFilePermissions|invalid_token|UNAUTHENTICATED|Invalid Credentials|Service Accounts do not have storage quota/i.test(msg)
  );
}

export async function prepareAndUploadDemoArchive({ token, driveToken = '', matchId, matchInput, score1, score2, t1, t2, matchDate }) {
  const jobId = validateDemoJobId(matchInput?.demoJobId);
  const job = await getOrRestoreDemoJob(jobId);
  if (!job || job.status !== 'ready') {
    throw createError('پروندهٔ استخراج‌شده دمو یافت نشد یا منقضی شده است؛ لطفاً فایل دمو را دوباره پردازش کنید.', 400);
  }

  let safeFolderName = sanitizeDriveFolderName(matchInput.demoFolderName || job.defaultFolderName || 'CS2 Match');
  const primaryPath = job.overviewPath || job.matchPath;
  const secondaryPath = job.deepPath || job.rawPath;
  const primaryDoc = JSON.parse(await fs.promises.readFile(primaryPath, 'utf8'));
  let secondaryText = await fs.promises.readFile(secondaryPath, 'utf8');
  const report = JSON.parse(await fs.promises.readFile(job.reportPath, 'utf8'));

  const playerMap = matchInput?.demoPlayerMap && typeof matchInput.demoPlayerMap === 'object' ? matchInput.demoPlayerMap : {};
  const matchFileName = path.basename(primaryPath);
  const rawFileName = path.basename(secondaryPath);
  const team1Name = clean(matchInput.team1Name, 60) || String(t1);
  const team2Name = clean(matchInput.team2Name, 60) || String(t2);

  let unmappedCount = 0;
  let reportOut = {
    ...report,
    site_match_id: String(matchId),
    drive_folder_name: safeFolderName,
    site_player_map: playerMap,
    site_teams: { [t1]: team1Name, [t2]: team2Name },
  };

  if (primaryDoc?.contract === 'cs2-ai-overview') {
    const deepObj = JSON.parse(secondaryText);
    const appData = await loadCurrentAppData().catch(() => ({ players: [] }));
    const sitePlayerById = new Map((appData.players || []).map((sp) => [String(sp.id), clean(sp.name, 60)]));
    const siteTeamByPlayerId = new Map();
    (Array.isArray(matchInput.players) ? matchInput.players : []).forEach((mp) => {
      if (mp?.playerId && mp?.teamId) siteTeamByPlayerId.set(String(mp.playerId), String(mp.teamId));
    });

    const teams = Array.isArray(primaryDoc.teams) ? primaryDoc.teams : [];
    const oldTeamIds = teams.map((t) => String(t.team_id));
    const votes = {};
    oldTeamIds.forEach((oid) => { votes[oid] = { [t1]: 0, [t2]: 0 }; });
    (primaryDoc.players || []).forEach((p) => {
      const sid = String(p?.player_id || '').replace(/^steam:/, '');
      const sitePid = clean(playerMap[sid] || '', 80);
      const stid = sitePid ? siteTeamByPlayerId.get(sitePid) : null;
      if (p?.team_id && votes[p.team_id] && (stid === t1 || stid === t2)) {
        votes[p.team_id][stid] += 1;
      }
    });

    const teamIdRemap = new Map();
    if (oldTeamIds.length >= 2) {
      const o0 = oldTeamIds[0];
      const o1 = oldTeamIds[1];
      const forwardScore = (votes[o0]?.[t1] || 0) + (votes[o1]?.[t2] || 0);
      const swapScore = (votes[o0]?.[t2] || 0) + (votes[o1]?.[t1] || 0);
      let swapTeams = false;
      if (swapScore > forwardScore) {
        swapTeams = true;
      } else if (swapScore === forwardScore && teams[0]?.score != null && teams[1]?.score != null) {
        const ds0 = Number(teams[0].score);
        const ds1 = Number(teams[1].score);
        if (ds0 !== ds1 && ds0 === score2 && ds1 === score1) {
          swapTeams = true;
        }
      }
      teamIdRemap.set(o0, swapTeams ? t2 : t1);
      teamIdRemap.set(o1, swapTeams ? t1 : t2);
    }
    const mapTid = (tid) => (tid && teamIdRemap.has(String(tid)) ? teamIdRemap.get(String(tid)) : tid);

    const resolvedNameByPid = new Map();
    if (Array.isArray(primaryDoc.players)) {
      primaryDoc.players.forEach((p) => {
        const pid = String(p?.player_id || '');
        const sid = pid.replace(/^steam:/, '');
        const sitePid = clean(playerMap[sid] || '', 80);
        const siteName = sitePid ? sitePlayerById.get(sitePid) : '';
        if (sitePid) {
          if (siteName) p.display_name = siteName;
          const stid = siteTeamByPlayerId.get(sitePid);
          if (stid) p.team_id = stid;
          else if (p.team_id) p.team_id = mapTid(p.team_id);
        } else {
          unmappedCount += 1;
          if (p.team_id) p.team_id = mapTid(p.team_id);
        }
        resolvedNameByPid.set(pid, p.display_name);
      });
    }

    if (Array.isArray(primaryDoc.teams)) {
      primaryDoc.teams.forEach((tm) => {
        const newTid = mapTid(tm.team_id);
        tm.team_id = newTid;
        if (newTid === t1) {
          tm.display_name = team1Name;
          tm.score = score1;
        } else if (newTid === t2) {
          tm.display_name = team2Name;
          tm.score = score2;
        }
        tm.player_ids = (primaryDoc.players || [])
          .filter((p) => p.team_id === newTid)
          .map((p) => p.player_id);
      });
    }

    primaryDoc.match = primaryDoc.match || {};
    primaryDoc.match.site_match_id = String(matchId);
    primaryDoc.match.match_date = matchDate;
    primaryDoc.match.team_score = { [t1]: score1, [t2]: score2 };
    primaryDoc.match.winner_team_id = score1 === score2 ? null : (score1 > score2 ? t1 : t2);

    if (primaryDoc.summary) {
      primaryDoc.summary.rounds_won_by_team = { [t1]: score1, [t2]: score2 };
      if (Array.isArray(primaryDoc.summary.team_metrics)) {
        primaryDoc.summary.team_metrics.forEach((tm) => {
          tm.team_id = String(mapTid(tm.team_id) || tm.team_id);
        });
      }
    }

    if (Array.isArray(primaryDoc.rounds)) {
      primaryDoc.rounds.forEach((r) => {
        if (r.winner_team_id) r.winner_team_id = mapTid(r.winner_team_id);
      });
    }

    if (Array.isArray(deepObj.player_index)) {
      deepObj.player_index.forEach((pr) => {
        const pid = String(pr.player_id || '');
        const sid = pid.replace(/^steam:/, '');
        const sitePid = clean(playerMap[sid] || '', 80);
        if (resolvedNameByPid.has(pid)) pr.display_name = resolvedNameByPid.get(pid);
        const stid = sitePid ? siteTeamByPlayerId.get(sitePid) : null;
        pr.team_id = stid || mapTid(pr.team_id) || null;
      });
    }
    if (Array.isArray(deepObj.rounds)) {
      deepObj.rounds.forEach((r) => {
        if (r.side_by_team && typeof r.side_by_team === 'object') {
          const nextSbt = {};
          for (const [k, v] of Object.entries(r.side_by_team)) {
            nextSbt[String(mapTid(k) || k)] = v;
          }
          r.side_by_team = nextSbt;
        }
        if (r.outcome?.winner_team_id) {
          r.outcome.winner_team_id = mapTid(r.outcome.winner_team_id);
        }
        if (r.economy?.team_start_values && typeof r.economy.team_start_values === 'object') {
          const nextEsv = {};
          for (const [k, v] of Object.entries(r.economy.team_start_values)) {
            nextEsv[String(mapTid(k) || k)] = v;
          }
          r.economy.team_start_values = nextEsv;
        }
        if (Array.isArray(r.events)) {
          r.events.forEach((ev) => {
            if (ev.team_id) ev.team_id = mapTid(ev.team_id);
          });
        }
      });
    }

    deepObj.provenance = deepObj.provenance || {};
    deepObj.provenance.overview_file_name = matchFileName;
    secondaryText = JSON.stringify(deepObj);
    const updatedDeepSha = crypto.createHash('sha256').update(secondaryText, 'utf8').digest('hex');

    primaryDoc.provenance = primaryDoc.provenance || {};
    primaryDoc.provenance.deep_file_name = rawFileName;
    primaryDoc.provenance.deep_file_sha256 = updatedDeepSha;
    reportOut.unmapped_players = unmappedCount;
  } else {
    if (Array.isArray(primaryDoc.players)) {
      primaryDoc.players.forEach((p) => {
        const sid = String(p?.steamid || '');
        const sitePid = clean(playerMap[sid] || '', 80);
        if (sitePid) {
          p.site_player_id = sitePid;
          p.identity_match_status = 'matched_by_admin';
        } else {
          p.site_player_id = null;
          p.identity_match_status = 'unmatched';
          unmappedCount += 1;
        }
      });
    }
    primaryDoc.match = primaryDoc.match || {};
    primaryDoc.match.site_match_id = String(matchId);
    primaryDoc.match.team_identity = 'resolved_by_admin';
    primaryDoc.match.team_score = {
      [t1]: score1,
      [t2]: score2,
      team1_id: t1,
      team1_name: team1Name,
      team2_id: t2,
      team2_name: team2Name,
      date: matchDate,
    };
    primaryDoc.coverage = primaryDoc.coverage || {};
    primaryDoc.coverage.unmapped_players = unmappedCount;
    primaryDoc.coverage.unresolved_fields = unmappedCount > 0 ? ['remaining_unmapped_players'] : [];
  }

  const archiveId = uid();
  const mapLabel = normalizeDemoMapName(primaryDoc.match?.map_name) || clean(matchInput.mapName, 60);
  const scoreSummary = `${score1}:${score2}`;
  const createdAt = new Date().toISOString();

  let targetFolderId = '';
  let matchUpload = null;
  let rawUpload = null;
  let reportUpload = null;

  const userDriveToken = cleanUserDriveToken(driveToken);
  const attemptDriveUpload = async (effectiveDriveToken) => {
    let parentDemoRootId = DRIVE_DEMO_FOLDER_ID;
    let folderInfo = null;
    try {
      folderInfo = await createUniqueMatchDriveFolder(effectiveDriveToken, safeFolderName, parentDemoRootId);
    } catch (parentErr) {
      if (
        Number(parentErr?.status || 0) === 404 &&
        DRIVE_FOLDER_ID &&
        DRIVE_FOLDER_ID !== DRIVE_DEMO_FOLDER_ID
      ) {
        parentDemoRootId = await findOrCreateDriveFolder(effectiveDriveToken, DRIVE_DEMO_ROOT_NAME, DRIVE_FOLDER_ID);
        folderInfo = await createUniqueMatchDriveFolder(effectiveDriveToken, safeFolderName, parentDemoRootId);
      } else {
        throw parentErr;
      }
    }
    const folderId = folderInfo.id;
    if (folderInfo.name) {
      safeFolderName = folderInfo.name;
      reportOut = { ...reportOut, drive_folder_name: safeFolderName };
    }

    const mUp = await uploadJsonToDrive(effectiveDriveToken, {
      fileName: matchFileName,
      jsonData: primaryDoc,
      parentId: folderId,
    });
    const rUp = await uploadJsonToDrive(effectiveDriveToken, {
      fileName: rawFileName,
      jsonData: secondaryText,
      parentId: folderId,
    });
    const repUp = await uploadJsonToDrive(effectiveDriveToken, {
      fileName: 'extraction-report.json',
      jsonData: reportOut,
      parentId: folderId,
    });
    return { folderId, mUp, rUp, repUp };
  };

  if (token) {
    const primaryToken = userDriveToken || token;
    try {
      const uploaded = await attemptDriveUpload(primaryToken);
      targetFolderId = uploaded.folderId;
      matchUpload = uploaded.mUp;
      rawUpload = uploaded.rUp;
      reportUpload = uploaded.repUp;
    } catch (driveErr) {
      const status = Number(driveErr?.status || 0);
      const reason = String(driveErr?.driveReason || '');
      const msg = String(driveErr?.message || '');

      let verifiedValidToken = false;
      let tokenEmail = '';
      if (userDriveToken) {
        try {
          const tInfoRes = await fetch(
            `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(userDriveToken)}`
          );
          if (tInfoRes.ok) {
            const tInfo = await tInfoRes.json();
            tokenEmail = tInfo?.email || '';
            const scopes = String(tInfo?.scope || '');
            if (scopes.includes('https://www.googleapis.com/auth/drive') || scopes.includes('https://www.googleapis.com/auth/drive.file')) {
              verifiedValidToken = true;
            } else {
              const err = createError(
                'تیک اجازهٔ دسترسی به Google Drive در پنجرهٔ گوگل تأیید نشده است؛ لطفاً دوباره متصل شوید و تیک دسترسی درایو را بزنید.',
                401
              );
              err.code = 'DRIVE_SCOPE_MISSING';
              throw err;
            }
          } else {
            const err = createError(
              'نشست گوگل درایو منقضی شده است؛ لطفاً دوباره روی دکمهٔ اتصال به گوگل درایو بزنید.',
              401
            );
            err.code = 'DRIVE_TOKEN_EXPIRED';
            throw err;
          }
        } catch (tErr) {
          if (tErr?.code === 'DRIVE_SCOPE_MISSING' || tErr?.code === 'DRIVE_TOKEN_EXPIRED') {
            throw tErr;
          }
        }
      }

      if (
        userDriveToken &&
        verifiedValidToken &&
        (status === 403 || /storageQuotaExceeded|insufficientFilePermissions|forbidden/i.test(reason) || /storageQuotaExceeded/i.test(msg))
      ) {
        const err = createError(
          `فضای ذخیره‌سازی حساب Google Drive متصل‌شده (${tokenEmail || 'کاربر'}) پر است؛ لطفاً فضای درایو را خالی کنید یا حساب دیگری متصل نمایید.`,
          403
        );
        err.code = 'DRIVE_STORAGE_FULL';
        throw err;
      }

      if (isDriveAuthOrQuotaError(driveErr)) {
        const err = createError(
          'دسترسی ذخیره‌سازی Google Drive ناموفق بود؛ لطفاً در کادر دمو دکمهٔ «اتصال به گوگل درایو» را بزنید و تیک دسترسی را فعال کنید.',
          401
        );
        err.code = 'DRIVE_AUTH_REQUIRED';
        throw err;
      }
      throw createError(`خطا در ذخیره‌سازی فایل‌های دمو در گوگل درایو: ${driveErr.message || 'خطای نامشخص'}`, 500);
    }
  }

  return {
    jobId,
    job,
    archiveId,
    safeFolderName,
    targetFolderId,
    matchUpload: matchUpload || { id: `local-match-${archiveId}`, name: matchFileName },
    rawUpload: rawUpload || { id: `local-raw-${archiveId}`, name: rawFileName },
    reportUpload: reportUpload || { id: `local-report-${archiveId}`, name: 'extraction-report.json' },
    matchFileName,
    rawFileName,
    mapLabel,
    scoreSummary,
    createdAt,
    dossier: primaryDoc,
    deepObj: primaryDoc?.contract === 'cs2-ai-overview' ? safeJson(secondaryText, null) : null,
    rawText: secondaryText,
    report: reportOut,
    matchId: String(matchId),
  };
}

export async function commitDemoArchiveRecord({ token, prepared }) {
  if (!prepared) return;
  const {
    jobId,
    job,
    archiveId,
    safeFolderName,
    targetFolderId,
    matchUpload,
    rawUpload,
    reportUpload,
    matchFileName,
    rawFileName,
    mapLabel,
    scoreSummary,
    createdAt,
    dossier,
    rawText,
    report,
    matchId,
  } = prepared;

  if (token) {
    try {
      const existingRows = await sheetsFetch(token, `/values/${encodeURIComponent('DemoArchives!A:L')}`);
      const rows = existingRows?.values || [];
      const matchSiteMatchIdx = 8;
      const filteredValues = rows.filter((r, idx) => idx === 0 || String(r[matchSiteMatchIdx] || '') !== String(matchId));
      if (filteredValues.length < rows.length) {
        await sheetsFetch(token, `/values/${encodeURIComponent('DemoArchives!A:L')}?valueInputOption=RAW`, {
          method: 'PUT',
          body: JSON.stringify({ values: filteredValues }),
        });
      }
    } catch {}

    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('DemoArchives!A:L')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({
          values: [
            [
              archiveId,
              safeFolderName,
              targetFolderId,
              matchUpload.id,
              matchFileName,
              rawUpload.id,
              rawFileName,
              reportUpload.id,
              String(matchId),
              mapLabel,
              scoreSummary,
              createdAt,
            ],
          ],
        }),
      }
    );
  } else {
    const matchFileId = `local-match-${archiveId}`;
    const rawFileId = `local-raw-${archiveId}`;
    const reportFileId = `local-report-${archiveId}`;
    memoryStore.localDemoFiles.set(matchFileId, dossier);
    memoryStore.localDemoFiles.set(rawFileId, typeof rawText === 'string' ? JSON.parse(rawText) : rawText);
    memoryStore.localDemoFiles.set(reportFileId, report);
    memoryStore.demoArchives = memoryStore.demoArchives.filter((da) => String(da.siteMatchId) !== String(matchId));
    memoryStore.demoArchives.push({
      id: archiveId,
      folderName: safeFolderName,
      folderId: `local-folder-${archiveId}`,
      matchFileId,
      matchFileName,
      rawFileId,
      rawFileName,
      reportFileId,
      siteMatchId: String(matchId),
      mapName: mapLabel,
      scoreSummary,
      createdAt,
      hasOverview: matchFileName.endsWith('.overview.json'),
      hasDeep: rawFileName.endsWith('.deep.json'),
      contractFormat: matchFileName.endsWith('.overview.json') ? 'cs2-ai-v1' : 'legacy-dossier',
    });
  }

  // Only clear cached demo job after match + archive persistence has succeeded.
  demoJobs.delete(jobId);
  if (job?.dir) {
    await fs.promises.rm(job.dir, { recursive: true, force: true }).catch(() => {});
  }
  invalidateDemoCaches();
}

export async function finalizeDemoJobForMatch(params) {
  const prepared = await prepareAndUploadDemoArchive(params);
  await commitDemoArchiveRecord({ token: params.token, prepared });
  return prepared;
}

export async function getDemoArchivesList(data) {
  const token = await getServiceAccessToken();
  return listDriveDemoArchives(token, data?.demoArchives || []);
}

export async function resolveDemoArchiveByFolder(data, folderQuery) {
  const list = await getDemoArchivesList(data);
  const q = String(folderQuery || '').trim().toLowerCase();
  if (!q) return null;
  return (
    list.find((x) => x.folderName.toLowerCase() === q || String(x.siteMatchId) === String(folderQuery || '').trim()) ||
    list.find((x) => x.folderName.toLowerCase().includes(q) || x.mapName.toLowerCase().includes(q)) ||
    null
  );
}
