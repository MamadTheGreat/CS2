/* Demo Pipeline — Python/Node Runner, Quota Settlement, Queue Execution & Safe URL Download */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { Readable } from 'stream';
import { spawn, spawnSync } from 'child_process';
import { DEMO_EXTRACTOR_DIR, DEMO_MAX_BYTES, ALLOW_NATIVE_BZIP2 } from '../../config/env.js';
import { detectNativeBzip2Tools } from './decompress.js';
import { createError } from '../../middleware/security-headers.js';
import {
  checkAndConsumeUserQuota,
  getUserQuotaSnapshot,
  refundUserQuota,
  syncQuotaRecordBonusState,
} from '../quota.js';
import {
  consumeUserVaultBonusDemoQuota,
  refundUserVaultBonusDemoQuota,
} from '../user-vault.js';
import {
  DEMO_URL_IDLE_TIMEOUT_MS,
  DEMO_URL_TOTAL_TIMEOUT_MS,
  inspectDemoMagicHeader,
  validateDemoFileHeaderOnDisk,
  gunzipDemoFileWithBombGuard,
  fetchDemoUrlFollowingSafeRedirects,
} from '../demo-security.js';
import {
  configureDemoQueueHandlers,
  enqueueDemoProcessingJob,
} from '../demo-queue.js';
import {
  recordPipelineJobCompleted,
  recordPipelineJobError,
} from '../pipeline-telemetry.js';
import { uid, clean, loadCurrentAppData } from '../sheets-store.js';
import {
  DEMO_PIPELINE_MAX_MS,
  DEMO_PIPELINE_STALL_MS,
  DEMO_BOOTSTRAP_VENV_DIR,
  demoJobs,
  updateJobProgress,
  persistDemoJobMeta,
} from './job-store.js';
import { verifyAiPairConsistency, buildMatchPreviewFromExtraction } from './preview-builder.js';
import { getClubSteamPlayerMap } from './club-steam-map.js';
import { validateReplayAssetSize } from './personal-drive-stream.js';
import {
  computeAnonymousMatchHashCandidates,
  lookupMatchDedupeEntry,
  materializeMatchDedupeToOutDir,
  storeMatchDedupeEntry,
} from './match-dedupe.js';

let demoVenvSetupPromise = null;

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
    const isEn = String(job?.locale || '').toLowerCase().startsWith('en');
    updateJobProgress(job, {
      stage: job.progress?.stage || 'decoding',
      stagePct: job.progress?.stagePct || 2,
      detail: isEn
        ? 'Preparing Python & Awpy environment for first run...'
        : 'در حال آماده‌سازی محیط Python و Awpy برای اولین بار...',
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

    const isEn = String(job?.locale || '').toLowerCase().startsWith('en');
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
              detail: localizePipelineProgressDetail(parsed.stage, parsed.detail, isEn ? 'en' : 'fa'),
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
  else if (job.sourceSha256 && /^[a-f0-9]{64}$/i.test(job.sourceSha256)) {
    args.push('--source-sha256', job.sourceSha256);
  }
  return spawnPipelineProcess({
    bin: process.execPath,
    args,
    cwd: DEMO_EXTRACTOR_DIR,
    env: {
      ...process.env,
      ALLOW_NATIVE_BZIP2: ALLOW_NATIVE_BZIP2 ? '1' : '0',
      DEMO_LOCALE: String(job?.locale || 'fa').toLowerCase().startsWith('en') ? 'en' : 'fa',
    },
    job,
  });
}

export function getDemoDecompressionCapabilities() {
  const tools = detectNativeBzip2Tools();
  return {
    allowNativeBzip2: ALLOW_NATIVE_BZIP2,
    preferredEngine: ALLOW_NATIVE_BZIP2 && tools.preferred ? tools.preferred : 'unbzip2-stream',
    nativeTools: tools.available,
  };
}

export async function runDemoPipeline(job) {
  const preferPython = /^(1|true|yes|on)$/i.test(String(process.env.DEMO_PREFER_PYTHON || '').trim());
  const pythonBin = preferPython ? await resolveDemoPython() : null;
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
      const isEnFallback = String(job?.locale || '').toLowerCase().startsWith('en');
      updateJobProgress(job, {
        stage: job.isCompressed ? 'decompressing' : 'decoding',
        stagePct: 2,
        detail: isEnFallback
          ? 'Continuing extraction with high-speed built-in Node.js engine...'
          : 'در حال ادامه پردازش با موتور داخلی پرسرعت Node.js...',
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
  const usedBonus = Boolean(qm.usedBonus);
  const refunded = refundUserQuota({
    uid: qm.uid,
    kind: qm.kind || 'demoParses',
    dateUtc: qm.dateUtc || '',
    usedBonus,
  });
  if (usedBonus && refunded && qm.uid) {
    refundUserVaultBonusDemoQuota(qm.uid, 1)
      .then((res) => {
        if (res && typeof res.bonusDemoParses === 'number') {
          syncQuotaRecordBonusState(qm.uid, res.bonusDemoParses);
        }
      })
      .catch(() => {});
  }
  return refunded;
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
    qm.usedBonus = Boolean(res.usedBonus);
    qm.dateUtc = res.dateUtc || qm.dateUtc || '';
    if (res.usedBonus && qm.uid) {
      consumeUserVaultBonusDemoQuota(qm.uid, 1)
        .then((vRes) => {
          if (vRes && typeof vRes.bonusDemoParses === 'number') {
            syncQuotaRecordBonusState(qm.uid, vRes.bonusDemoParses);
          }
        })
        .catch(() => {});
    }
    return res.snapshot;
  } catch {
    return getUserQuotaSnapshot({ uid: qm.uid, isAdminBypass: Boolean(qm.adminBypass) });
  }
}

async function computeFileSha256(filePath) {
  return new Promise((resolve) => {
    try {
      const hash = crypto.createHash('sha256');
      const rs = fs.createReadStream(filePath);
      rs.on('data', (chunk) => hash.update(chunk));
      rs.on('end', () => resolve(hash.digest('hex')));
      rs.on('error', () => resolve(''));
    } catch {
      resolve('');
    }
  });
}

export async function processDemoJobInBackground(job) {
  const parseStartedAtMs = Date.now();
  try {
    const initialMode = job.compression || (job.isCompressed ? 'bz2' : 'none');
    const isEnJob = String(job?.locale || '').toLowerCase().startsWith('en');
    let dedupeHit = null;
    try {
      const mode = initialMode;
      await validateDemoFileHeaderOnDisk(job.uploadPath, mode, job.locale || 'fa');
      if (!job.sourceSha256) {
        job.sourceSha256 = await computeFileSha256(job.uploadPath);
      }

      const filePrefix = path.basename(String(job.demPath || job.sourceFileName || 'match'), '.dem') || 'match';
      const initialCandidates = computeAnonymousMatchHashCandidates({
        sourceSha256: job.sourceSha256,
        mode,
      });
      if (initialCandidates.length) {
        dedupeHit = await lookupMatchDedupeEntry(initialCandidates).catch(() => null);
      }

      if (!dedupeHit && mode === 'gz') {
        updateJobProgress(job, {
          stage: 'decompressing',
          stagePct: 5,
          detail: isEnJob
            ? 'Verifying & decompressing .dem.gz archive (bomb guard)...'
            : 'در حال بررسی امنیتی و باز کردن آرشیو .dem.gz...',
        });
        await gunzipDemoFileWithBombGuard({
          srcPath: job.uploadPath,
          destPath: job.demPath,
          locale: job.locale || 'fa',
        });
        await fs.promises.rm(job.uploadPath, { force: true }).catch(() => {});
        job.uploadPath = job.demPath;
        job.isCompressed = false;
        job.compression = 'none';
        const demSha256 = await computeFileSha256(job.demPath);
        const demCandidates = computeAnonymousMatchHashCandidates({ demSha256, mode: 'none' });
        if (demCandidates.length) {
          dedupeHit = await lookupMatchDedupeEntry(demCandidates).catch(() => null);
        }
      }

      if (dedupeHit && !job.aborted) {
        await materializeMatchDedupeToOutDir(dedupeHit, job.outDir, { filePrefix });
        job.dedupeHit = true;
        job.matchHash = dedupeHit.matchHash;
        updateJobProgress(job, {
          stage: 'finalizing',
          stagePct: 30,
          detail: isEnJob
            ? 'Reusing verified anonymous match cache...'
            : 'بازیابی ساختار مسابقه از کش ناشناس بدون پردازش تکراری...',
        });
      } else {
        job.dedupeHit = false;
        if (initialCandidates.length && !job.matchHash) {
          job.matchHash = initialCandidates[0];
        }
        await runDemoPipeline(job);
      }
    } finally {
      // Never retain compressed .bz2/.gz or raw .dem binaries after extraction completes or fails.
      await fs.promises.rm(job.uploadPath, { force: true }).catch(() => {});
      await fs.promises.rm(job.demPath, { force: true }).catch(() => {});
    }

    if (job.aborted) return;

    updateJobProgress(job, {
      stage: 'finalizing',
      stagePct: 35,
      detail: isEnJob
        ? 'Reading generated JSON outputs and matching players...'
        : 'در حال خواندن فایل‌های خروجی JSON و تطبیق بازیکنان...',
    });

    const files = await fs.promises.readdir(job.outDir);
    const overviewName = files.find((f) => f.endsWith('.overview.json'));
    const deepName = files.find((f) => f.endsWith('.deep.json'));
    const legacyMatchName = files.find((f) => f.endsWith('.match.json'));
    const legacyRawName = files.find((f) => f.endsWith('.raw.json'));
    const primaryName = overviewName || legacyMatchName;
    const secondaryName = deepName || legacyRawName;
    const reportName = files.find((f) => f === 'extraction-report.json');
    const replayName = files.find((f) => f.endsWith('.replay.bin.gz') || f === 'replay.bin.gz') || '';

    if (!primaryName || !secondaryName || !reportName) {
      throw createError('خروجی‌های استاندارد برنامه demo-extractor (.overview.json / .deep.json) تولید نشدند.', 500);
    }

    const matchPath = path.join(job.outDir, primaryName);
    const rawPath = path.join(job.outDir, secondaryName);
    const reportPath = path.join(job.outDir, reportName);
    let replayPath = replayName ? path.join(job.outDir, replayName) : '';
    let replaySizeBytes = 0;

    const [matchStat, rawStat, replayStat, primaryDoc, secondaryDoc, report, appData] = await Promise.all([
      fs.promises.stat(matchPath),
      fs.promises.stat(rawPath),
      replayPath ? fs.promises.stat(replayPath).catch(() => null) : Promise.resolve(null),
      fs.promises.readFile(matchPath, 'utf8').then((t) => JSON.parse(t)),
      fs.promises.readFile(rawPath, 'utf8').then((t) => JSON.parse(t)),
      fs.promises.readFile(reportPath, 'utf8').then((t) => JSON.parse(t)),
      loadCurrentAppData().catch(() => ({ players: [] })),
    ]);

    if (replayPath && replayStat?.isFile()) {
      const sizeCheck = validateReplayAssetSize(replayStat.size);
      if (sizeCheck.ok) {
        replaySizeBytes = sizeCheck.sizeBytes;
      } else {
        console.warn(`[DemoPipeline] Skipping replay.bin.gz (${replayStat.size} bytes, reason=${sizeCheck.reason}) for job ${job.id}`);
        replayPath = '';
      }
    } else {
      replayPath = '';
    }

    if (job.aborted) return;

    updateJobProgress(job, {
      stage: 'finalizing',
      stagePct: 80,
      detail: isEnJob
        ? 'Preparing match scoreboard and round analytics...'
        : 'در حال آماده‌سازی جدول آمار مسابقه و راندها...',
    });

    const isAiPair = primaryDoc?.contract === 'cs2-ai-overview' || secondaryDoc?.contract === 'cs2-ai-deep';
    if (isAiPair) {
      const pairCheck = verifyAiPairConsistency(primaryDoc, secondaryDoc);
      if (!pairCheck.ok) {
        throw createError(`تطابق فایل‌های overview و deep برقرار نیست: ${pairCheck.error}`, 422);
      }
    }

    if (!dedupeHit) {
      const extractedDemSha256 = String(
        primaryDoc?.provenance?.source_files?.[0]?.sha256 ||
        (initialMode === 'none' ? job.sourceSha256 : '')
      ).trim().toLowerCase();
      const storeHashes = computeAnonymousMatchHashCandidates({
        demSha256: extractedDemSha256,
        sourceSha256: job.sourceSha256,
        mode: initialMode,
      });
      if (storeHashes.length) {
        job.matchHash = storeHashes[0];
        await storeMatchDedupeEntry({
          matchHashes: storeHashes,
          overviewPath: matchPath,
          deepPath: rawPath,
          reportPath,
          replayPath,
          mapName: primaryDoc?.match?.map_name || '',
          matchDate: primaryDoc?.match?.date || '',
          totalRounds: primaryDoc?.match?.total_rounds || 0,
          contractFormat: isAiPair ? 'cs2-ai-v1' : 'legacy-dossier',
        }).catch(() => {});
      }
    }

    const isAdminClubJob = Boolean(job.quotaMeta?.adminBypass === true || job.ownerKey === 'admin');
    const preview = buildMatchPreviewFromExtraction({
      jobId: job.id,
      overview: isAiPair ? primaryDoc : null,
      deep: isAiPair ? secondaryDoc : null,
      dossier: !isAiPair ? primaryDoc : null,
      raw: !isAiPair ? secondaryDoc : null,
      report,
      sourceFileName: job.sourceFileName,
      sitePlayers: isAdminClubJob ? (appData.players || []) : [],
      knownSteamMap: isAdminClubJob ? getClubSteamPlayerMap() : null,
      matchFileSizeBytes: matchStat?.size || 0,
      rawFileSizeBytes: rawStat?.size || 0,
      replayFileSizeBytes: replaySizeBytes,
      replayFileName: replayPath ? path.basename(replayPath) : '',
    });
    if (job.externalMatchKey) preview.externalMatchKey = job.externalMatchKey;
    if (job.sourceSha256) preview.sourceSha256 = job.sourceSha256;
    if (job.syncSource) preview.syncSource = job.syncSource;
    if (job.matchHash) preview.matchHash = job.matchHash;
    if (job.dedupeHit) preview.dedupeHit = true;

    job.overviewPath = overviewName ? matchPath : '';
    job.deepPath = deepName ? rawPath : '';
    job.replayPath = replayPath;
    job.matchPath = matchPath;
    job.rawPath = rawPath;
    job.reportPath = reportPath;
    job.defaultFolderName = preview.defaultFolderName;
    job.preview = preview;
    job.status = 'ready';
    recordPipelineJobCompleted({
      durationMs: Math.max(0, Date.now() - parseStartedAtMs),
      replaySizeBytes: replaySizeBytes > 0 ? replaySizeBytes : null,
      dedupeHit: Boolean(job.dedupeHit),
    });
    updateJobProgress(job, {
      stage: 'ready',
      stagePct: 100,
      detail: isEnJob
        ? 'Demo processed successfully and cached temporarily until you save it.'
        : 'فایل دمو با موفقیت پردازش شد و تا زمان ثبت نتایج در کش موقت نگه داشته می‌شود.',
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
    job.errorCode = clean(String(err?.code || ''), 64);
    job.syncStatus = clean(
      String(err?.syncStatus || (job.errorCode === 'DEMO_EXPIRED' ? 'demo_expired' : '')),
      32
    );
    job.error = clean(err?.message || 'خطا در پردازش فایل دمو', 300);
    recordPipelineJobError({
      errorCode: job.errorCode,
      syncStatus: job.syncStatus,
      providerId: job.syncSource || '',
    });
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

function localizePipelineProgressDetail(stage, rawDetail, locale = 'fa') {
  const detail = String(rawDetail || '').trim();
  const isEn = String(locale || '').toLowerCase().startsWith('en');
  if (!isEn) return detail;
  if (!detail || !/[\u0600-\u06FF]/.test(detail)) return detail;

  const mbMatch = detail.match(/(\d+(?:\.\d+)?)\s*(?:MB|مگابایت)/i);
  const mbSuffix = mbMatch ? ` (${mbMatch[1]} MB)` : '';

  if (/شروع استخراج پرسرعت|شروع استخراج/.test(detail)) {
    return 'Starting high-speed .bz2 demo extraction...';
  }
  if (/کامل شد/.test(detail) && /\.dem/i.test(detail)) {
    return `Extracted .dem file${mbSuffix}`;
  }
  if (/آزاد شد|در حال استخراج فایل \.dem/.test(detail)) {
    return `Decompressing .dem from .bz2 archive${mbSuffix}...`;
  }
  if (/باز کردن فایل دمو|خواندن هدر/.test(detail)) {
    return 'Opening demo file and reading CS2 header...';
  }
  if (/آماده‌سازی دیکدر/.test(detail)) {
    return 'Validating demo file and initializing Node.js decoder...';
  }
  if (/فهرست‌برداری رویدادها/.test(detail)) {
    return 'Indexing demo events...';
  }
  if (/دیکدینگ کامل کیل‌ها/.test(detail)) {
    return 'Decoding kills, damage, utility, and rounds...';
  }
  if (/مسیر حرکت نیدها|اسموک‌ها/.test(detail)) {
    return 'Extracting grenade and smoke trajectories...';
  }
  if (/دسته‌بندی رویدادها|بازسازی جدول راندها/.test(detail)) {
    return 'Categorizing events and rebuilding round timeline...';
  }
  if (/فریم‌های بازپخش|بردار حرکت/.test(detail)) {
    return 'Extracting movement vectors and 2D replay frames...';
  }
  if (/replay\.bin\.gz|فشرده‌سازی ریپلی/.test(detail)) {
    return 'Compressing binary replay (replay.bin.gz)...';
  }
  if (/ساخت فایل شواهد عمیق/.test(detail)) {
    return 'Building deep.json and overview.json analytics...';
  }
  if (/ذخیره فایل شواهد عمیق/.test(detail)) {
    return 'Saving deep evidence archive (deep.json)...';
  }
  if (/ذخیره فایل خلاصه/.test(detail)) {
    return 'Saving match summary (overview.json)...';
  }
  if (/با موفقیت آماده شدند/.test(detail)) {
    return 'overview.json and deep.json are ready.';
  }
  if (/خطا/.test(detail)) {
    return 'Demo processing failed.';
  }
  const s = String(stage || '').toLowerCase();
  if (s === 'uploading') return 'Downloading demo file...';
  if (s === 'decompressing') return `Decompressing demo archive${mbSuffix}...`;
  if (s === 'decoding') return 'Decoding demo events & rounds...';
  if (s === 'generating') return 'Generating match analytics...';
  if (s === 'finalizing') return 'Finalizing demo outputs...';
  if (s === 'ready') return 'Demo processed and ready.';
  return 'Processing demo...';
}

function isRetryableSteamDownloadError(err, job, outerController) {
  if (job?.aborted || outerController?.signal?.aborted) return false;
  const code = String(err?.code || '').toUpperCase();
  if (
    code === 'INVALID_DEMO_HEADER' ||
    code === 'DEMO_BZ2_BOMB_DETECTED' ||
    code === 'DEMO_QUEUE_FULL' ||
    code === 'DEMO_EXPIRED'
  ) {
    return false;
  }
  const status = Number(err?.status || err?.statusCode || 0);
  if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
    return false;
  }
  if (code === 'TRUNCATED_STREAM' || code === 'ATTEMPT_IDLE_TIMEOUT' || code === 'TRANSIENT_CDN_ERROR') {
    return true;
  }
  const msg = `${err?.name || ''} ${err?.message || ''} ${err?.cause?.code || ''} ${err?.cause?.message || ''}`.toLowerCase();
  return /terminated|econnreset|etimedout|epipe|eai_again|socket hang up|und_err|fetch failed|premature close|network error|connection closed|other side closed|aborted/.test(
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

export async function downloadAndProcessDemoFromUrl(
  job,
  initialUrl,
  {
    fetchFn = globalThis.fetch,
    validateUrlFn = null,
    skipDnsLookup = false,
    userAgent = 'Valve/Steam HTTP Client 1.0 (730)',
  } = {}
) {
  const MAX_DOWNLOAD_ATTEMPTS = 4;
  const isEn = String(job?.locale || '').toLowerCase().startsWith('en');
  const outerController = new AbortController();
  job.downloadAbortController = outerController;
  let totalTimer = null;
  let attemptIdleTimer = null;
  const clearAttemptIdle = () => {
    if (attemptIdleTimer) {
      clearTimeout(attemptIdleTimer);
      attemptIdleTimer = null;
    }
  };
  totalTimer = setTimeout(
    () =>
      outerController.abort(
        createError(
          isEn ? 'Demo download exceeded the maximum allowed duration.' : 'دانلود فایل دمو بیش از حد مجاز طول کشید.',
          504
        )
      ),
    DEMO_URL_TOTAL_TIMEOUT_MS
  );

  try {
    let totalBytes = 0;
    let downloadedBytes = 0;
    let headerChecked = false;
    let headerChunks = [];
    let lastProgressAt = 0;
    let forceFreshNextAttempt = false;
    let expiredStatusHits = 0;

    for (let attempt = 1; attempt <= MAX_DOWNLOAD_ATTEMPTS; attempt++) {
      if (job.aborted || outerController.signal.aborted) {
        throw outerController.signal.reason instanceof Error
          ? outerController.signal.reason
          : createError(isEn ? 'Demo download was cancelled.' : 'دریافت فایل دمو لغو شد.', 499);
      }

      // Measure actual flushed bytes on disk before deciding Range offset so buffered-but-unflushed chunks never corrupt resume.
      let diskBytes = 0;
      if (!forceFreshNextAttempt && attempt > 1 && downloadedBytes > 0) {
        const st = await fs.promises.stat(job.uploadPath).catch(() => null);
        diskBytes = st && st.isFile() ? Math.max(0, Number(st.size) || 0) : 0;
      }
      const resumeOffset = !forceFreshNextAttempt && diskBytes > 0 ? diskBytes : 0;
      if (resumeOffset === 0 && (forceFreshNextAttempt || attempt > 1)) {
        downloadedBytes = 0;
        headerChecked = false;
        headerChunks = [];
        await fs.promises.rm(job.uploadPath, { force: true }).catch(() => {});
      } else {
        downloadedBytes = resumeOffset;
      }
      forceFreshNextAttempt = false;

      // Per-attempt AbortController prevents a single stalled CDN edge hit from poisoning all retry attempts.
      const attemptController = new AbortController();
      const onOuterAbort = () => attemptController.abort(outerController.signal.reason);
      outerController.signal.addEventListener('abort', onOuterAbort, { once: true });
      const resetIdleTimer = () => {
        clearAttemptIdle();
        attemptIdleTimer = setTimeout(() => {
          const idleErr = createError(
            isEn
              ? 'Timed out waiting for data from the Steam server.'
              : 'زمان انتظار برای دریافت داده از سرور استیم به پایان رسید.',
            504
          );
          idleErr.code = 'ATTEMPT_IDLE_TIMEOUT';
          attemptController.abort(idleErr);
        }, DEMO_URL_IDLE_TIMEOUT_MS);
      };

      updateJobProgress(job, {
        stage: 'uploading',
        stagePct: resumeOffset > 0 && totalBytes > 0
          ? Math.min(99, Math.max(2, Math.round((resumeOffset / totalBytes) * 100)))
          : Math.max(2, Number(job.progress?.stagePct || 2)),
        detail: resumeOffset > 0
          ? (isEn
              ? `Connection dropped — resuming demo download (${(resumeOffset / 1048576).toFixed(1)} MB, attempt ${attempt}/${MAX_DOWNLOAD_ATTEMPTS})...`
              : `ارتباط قطع شد؛ در حال ادامهٔ دانلود دمو (${(resumeOffset / 1048576).toFixed(1)} مگابایت، تلاش ${attempt} از ${MAX_DOWNLOAD_ATTEMPTS})...`)
          : (isEn
              ? attempt > 1
                ? `Retrying demo download from Steam (attempt ${attempt}/${MAX_DOWNLOAD_ATTEMPTS})...`
                : 'Connecting to replay server...'
              : attempt > 1
                ? `در حال تلاش مجدد برای دانلود دمو از استیم (تلاش ${attempt} از ${MAX_DOWNLOAD_ATTEMPTS})...`
                : 'در حال برقراری ارتباط با سرور دانلود دمو...'),
      });
      await persistDemoJobMeta(job);

      try {
        resetIdleTimer();
        const extraHeaders = resumeOffset > 0 ? { Range: `bytes=${resumeOffset}-` } : {};
        const res = await fetchDemoUrlFollowingSafeRedirects(initialUrl, attemptController.signal, {
          fetchFn,
          extraHeaders,
          validateUrlFn,
          skipDnsLookup,
          userAgent,
        });

        if (!res.ok) {
          try { await res.body?.cancel(); } catch {}
          if (res.status === 416 && totalBytes > 0 && resumeOffset >= totalBytes) {
            break;
          }
          // If a Range resume fails with 416/404/410/403, restart cleanly from byte 0 before concluding failure.
          if (resumeOffset > 0 && (res.status === 416 || res.status === 404 || res.status === 410 || res.status === 403)) {
            forceFreshNextAttempt = true;
            const retryErr = createError(
              isEn ? 'Steam rejected partial resume; restarting download...' : 'سرور استیم ادامهٔ دانلود را نپذیرفت؛ در حال شروع مجدد...',
              502
            );
            retryErr.code = 'TRANSIENT_CDN_ERROR';
            throw retryErr;
          }
          if (res.status === 404 || res.status === 410) {
            expiredStatusHits += 1;
            // Allow 1 quick retry for transient cold Valve CDN edge 404/410 glitches before reporting DEMO_EXPIRED.
            if (expiredStatusHits < 2 && attempt < MAX_DOWNLOAD_ATTEMPTS) {
              forceFreshNextAttempt = true;
              const glitchErr = createError(
                isEn ? 'Transient 404 from Steam CDN; retrying...' : 'پاسخ موقت ۴۰۴ از سرور استیم؛ در حال تلاش مجدد...',
                502
              );
              glitchErr.code = 'TRANSIENT_CDN_ERROR';
              throw glitchErr;
            }
            const expiredErr = createError(
              isEn
                ? 'Demo file was not found or has expired on Steam (replay links typically stay live for ~2 weeks).'
                : 'فایل دمو در این لینک استیم یافت نشد یا منقضی شده است (لینک‌های استیم معمولاً حدود ۲ هفته فعال می‌مانند).',
              404
            );
            expiredErr.code = 'DEMO_EXPIRED';
            expiredErr.syncStatus = 'demo_expired';
            throw expiredErr;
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
          if (resumeOffset > 0) {
            forceFreshNextAttempt = true;
            const retryErr = createError(
              isEn ? 'Steam returned an unexpected response on resume; restarting download...' : 'پاسخ نامعتبر در ادامهٔ دانلود؛ در حال شروع مجدد...',
              502
            );
            retryErr.code = 'TRANSIENT_CDN_ERROR';
            throw retryErr;
          }
          expiredStatusHits += 1;
          if (expiredStatusHits < 2 && attempt < MAX_DOWNLOAD_ATTEMPTS) {
            forceFreshNextAttempt = true;
            const glitchErr = createError(
              isEn ? 'Steam returned a temporary page; retrying...' : 'سرور استیم پاسخ متنی موقت داد؛ در حال تلاش مجدد...',
              502
            );
            glitchErr.code = 'TRANSIENT_CDN_ERROR';
            throw glitchErr;
          }
          const expiredErr = createError(
            isEn
              ? 'The link returned a web page instead of a demo file; the replay may have expired.'
              : 'لینک واردشده به جای فایل دمو یک صفحه متنی برگرداند؛ احتمالاً دمو در استیم منقضی شده است.',
            422
          );
          expiredErr.code = 'DEMO_EXPIRED';
          expiredErr.syncStatus = 'demo_expired';
          throw expiredErr;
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
            // Flush any already-accepted chunks cleanly so resumeOffset stays accurate on disk.
            try { writeStream.end(); } catch {}
            reject(err);
          };

          writeStream.on('error', (err) =>
            fail(
              createError(
                isEn
                  ? `Failed to save temporary demo file: ${err.message}`
                  : `خطا در ذخیره موقت فایل دمو: ${err.message}`,
                500
              )
            )
          );
          writeStream.on('finish', () => {
            if (done) return;
            done = true;
            resolve();
          });

          nodeStream.on('error', (err) => {
            if (job.aborted) return fail(createError(isEn ? 'Demo download was cancelled.' : 'دریافت فایل دمو لغو شد.', 499));
            const reason = attemptController.signal.reason || outerController.signal.reason;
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
                const hdrMode = job.compression || (job.isCompressed ? 'bz2' : 'none');
                const hdrCheck = inspectDemoMagicHeader(merged, hdrMode, job.locale || 'fa');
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

        // Allow brief flush settle before verifying final disk size vs Content-Length
        const finalStat = await fs.promises.stat(job.uploadPath).catch(() => null);
        const finalDiskBytes = finalStat?.isFile() ? Number(finalStat.size || 0) : downloadedBytes;
        if (totalBytes > 0 && finalDiskBytes < totalBytes) {
          const truncErr = new Error('terminated');
          truncErr.code = 'TRUNCATED_STREAM';
          throw truncErr;
        }
        downloadedBytes = finalDiskBytes;
        break;
      } catch (attemptErr) {
        if (attempt < MAX_DOWNLOAD_ATTEMPTS && isRetryableSteamDownloadError(attemptErr, job, outerController)) {
          const delayMs = 800 * attempt;
          await new Promise((r) => setTimeout(r, delayMs));
          continue;
        }
        throw attemptErr;
      } finally {
        clearAttemptIdle();
        outerController.signal.removeEventListener('abort', onOuterAbort);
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
    job.errorCode = clean(String(err?.code || ''), 64);
    job.syncStatus = clean(
      String(err?.syncStatus || (job.errorCode === 'DEMO_EXPIRED' ? 'demo_expired' : '')),
      32
    );
    job.error = clean(formatSteamDownloadErrorMessage(err, job.locale || 'fa'), 300);
    recordPipelineJobError({
      errorCode: job.errorCode,
      syncStatus: job.syncStatus,
      providerId: job.syncSource || '',
    });
    updateJobProgress(job, {
      stage: 'error',
      stagePct: 0,
      detail: job.error,
    });
    await persistDemoJobMeta(job);
  } finally {
    job.downloadAbortController = null;
    clearAttemptIdle();
    if (totalTimer) clearTimeout(totalTimer);
  }
}

