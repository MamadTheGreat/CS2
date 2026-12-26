import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { GoogleGenAI, Type } from '@google/genai';
import {
  DEMO_TEMP_ROOT,
  DEMO_MAX_UPLOAD_MB,
  DEMO_MAX_BYTES,
  DEMO_MAX_ACTIVE_PER_OWNER,
  DEMO_CHUNK_BYTES,
} from '../config/env.js';
import { normalizeServerMapName } from '../config/maps.js';
import {
  resolveRequestLocale,
  tServer,
} from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';
import { checkToolsRateLimit } from '../middleware/rate-limit.js';
import {
  resolveUserQuotaKey,
  getUserQuotaSnapshot,
  checkAndConsumeUserQuota,
  refundUserQuota,
} from '../services/quota.js';
import {
  validateDemoJobId,
  sanitizeDemoUploadName,
  isPathInsideDir,
  inspectDemoMagicHeader,
  validateDemoFileHeaderOnDisk,
  validateDemoDownloadUrl,
} from '../services/demo-security.js';
import { detectDemoSourceProvider } from '../services/providers/registry.js';
import {
  getDemoQueueStats,
  removeJobFromDemoQueue,
  enqueueDemoProcessingJob,
} from '../services/demo-queue.js';
import {
  demoJobs,
  updateJobProgress,
  demoJobMatchesOwner,
  assertDemoJobAccess,
  persistDemoJobMeta,
  getOrRestoreDemoJob,
  findLatestReadyDemoJob,
  cleanupExpiredDemoJobs,
  refundDemoJobQuotaOnce,
  chargeDemoJobQuotaOnce,
  MAX_REPLAY_ASSET_BYTES,
  REPLAY_ASSET_MIME_TYPE,
  validateReplayAssetSize,
  normalizeReplayAssetMeta,
  downloadAndProcessDemoFromUrl,
  streamLocalFileToPersonalDrive,
  refreshPreviewClubPlayerMatches,
  getClubSteamPlayerMap,
} from '../services/demo-pipeline.js';
import { buildInstantDemoCoachReport } from '../services/demo-insights.js';
import {
  DEFAULT_MAPS,
  uid,
  clean,
  num,
  safeJson,
  loadCurrentAppData,
} from '../services/sheets-store.js';

export function registerDemoRoutes(app, { express, requireAdminOrPlayer }) {
  app.post('/api/parse-scoreboard', async (req, res, next) => {
    try {
      const payload = req.body || {};
      const auth = await requireAdminOrPlayer(req, payload.pin, { allowPublicUser: true });
      checkToolsRateLimit(req, auth.ownerKey, 'ocr', 18, 60_000);

      const rawImages = Array.isArray(payload.images)
        ? payload.images.filter((x) => typeof x === 'string' && x.trim())
        : payload.image
          ? [String(payload.image)]
          : [];

      if (!rawImages.length) {
        throw createError('حداقل یک تصویر اسکوربورد انتخاب کنید.', 400);
      }
      if (rawImages.length > 2) {
        throw createError('حداکثر ۲ تصویر (صفحه اول و صفحه Cycle stats) قابل ارسال است.', 400);
      }

      let totalApproxBytes = 0;
      const validatedImages = rawImages.map((item, idx) => {
        const dataUrl = String(item || '').trim();
        const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
        if (!match) {
          throw createError(`فرمت تصویر شماره ${idx + 1} معتبر نیست. لطفاً PNG، JPG یا WebP آپلود کنید.`, 400);
        }
        const mimeType = match[1];
        const base64Data = match[2];
        const approxBytes = Math.floor((base64Data.length * 3) / 4);
        if (approxBytes > 8 * 1024 * 1024) {
          throw createError(`حجم تصویر شماره ${idx + 1} بیش از ۸ مگابایت است.`, 400);
        }
        totalApproxBytes += approxBytes;
        return { mimeType, base64Data };
      });

      if (totalApproxBytes > 16 * 1024 * 1024) {
        throw createError('مجموع حجم تصاویر بیش از حد مجاز است (حداکثر ۱۶ مگابایت).', 400);
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        throw createError(tServer(auth.locale || resolveRequestLocale(req), 'geminiKeyMissing'), 503);
      }

      const knownPlayers = Array.isArray(payload.knownPlayers)
        ? payload.knownPlayers.map((p) => clean(p, 60)).filter(Boolean).slice(0, 60)
        : [];

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const playerRowSchema = {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          kills: { type: Type.INTEGER },
          deaths: { type: Type.INTEGER },
          assists: { type: Type.INTEGER },
          hs: { type: Type.INTEGER },
          damage: { type: Type.INTEGER },
          adr: { type: Type.NUMBER },
          ef: { type: Type.INTEGER },
          ud: { type: Type.INTEGER },
          mvp: { type: Type.INTEGER },
        },
        required: ['name', 'kills', 'deaths', 'assists', 'hs', 'damage', 'adr', 'ef', 'ud', 'mvp'],
      };

      const promptText = [
        `You are reading ${validatedImages.length === 2 ? 'two screenshots' : 'a screenshot'} of the SAME Counter-Strike 2 (CS2) end-of-match scoreboard.`,
        'CS2 splits match stats across two views using the "Cycle stats" button:',
        '- Standard view shows columns: Kills, Deaths, Assists, HS%, DMG.',
        '- Cycle stats view shows columns: MVPs, UD (Utility Damage), EF (Enemies Flashed), KDR, ADR, DMG.',
        'The user may upload both screenshots in ANY order (Standard first + Cycle stats second, or Cycle stats first + Standard second), or only one screenshot.',
        'Your task is to read all visible columns accurately and merge every player across the images into ONE unified JSON object.',
        'Strict rules:',
        '1. Top team section in the scoreboard is team1 (team1Score and team1Players). Bottom team section is team2 (team2Score and team2Players).',
        '2. Cross-match each player across the two screenshots using their team section (top vs bottom), row order, player name, and the shared DMG column (which appears in both views). Output each player ONCE in team1Players or team2Players with all merged fields.',
        '3. Read exact numbers for: name (exact in-game text including clan tag if shown; if a player name is completely unreadable/obscured, output "" for name instead of guessing, while STILL extracting all numeric stats for that row), kills (Kills), deaths (Deaths), assists (Assists), hs (HS% integer 0-100 without % sign), damage (DMG total damage integer), adr (ADR number), ef (EF integer), ud (UD integer), mvp (integer).',
        '4. CRITICAL for MVPs column in Cycle stats view: each star icon has a small white superscript digit at its top-right corner (e.g. star with 3 = 3, star with 4 = 4, star with 2 = 2, star with 1 = 1). If the MVPs cell is completely empty (no star), output 0. Never ignore the superscript digit!',
        '5. Normalize mapName if visible to one of: Dust II, Mirage, Train, Nuke, Overpass, Inferno, Ancient, Cache, Anubis. Otherwise empty string "".',
        '6. Set detectedStandardPage=true if Kills/Deaths/Assists/HS% columns are visible in at least one image; set detectedCycleStatsPage=true if MVPs/UD/EF/ADR columns are visible in at least one image.',
        '7. If a column is missing (for instance only one of the two pages was uploaded), output 0 for those unseen fields and add one concise Persian sentence in warnings noting which scoreboard page/columns were not visible. If both views are present and readable, keep warnings empty [].',
        knownPlayers.length
          ? `8. Known community player names for reference to disambiguate blurry characters (only use to resolve noisy OCR letters, preserve actual scoreboard names): ${knownPlayers.join(', ')}.`
          : '',
      ]
        .filter(Boolean)
        .join('\n');

      const contents = [
        ...validatedImages.map((img) => ({ inlineData: { mimeType: img.mimeType, data: img.base64Data } })),
        { text: promptText },
      ];

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              mapName: { type: Type.STRING },
              team1Score: { type: Type.INTEGER },
              team2Score: { type: Type.INTEGER },
              team1Label: { type: Type.STRING },
              team2Label: { type: Type.STRING },
              detectedStandardPage: { type: Type.BOOLEAN },
              detectedCycleStatsPage: { type: Type.BOOLEAN },
              team1Players: { type: Type.ARRAY, items: playerRowSchema },
              team2Players: { type: Type.ARRAY, items: playerRowSchema },
              warnings: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: [
              'mapName',
              'team1Score',
              'team2Score',
              'detectedStandardPage',
              'detectedCycleStatsPage',
              'team1Players',
              'team2Players',
              'warnings',
            ],
          },
        },
      });

      const rawText = typeof response.text === 'string' ? response.text : '';
      const parsed = safeJson(rawText, null);
      if (!parsed || typeof parsed !== 'object') {
        throw createError('تشخیص ساختار اسکوربورد از این تصاویر ناموفق بود.', 422);
      }

      const resolvedMapName = normalizeServerMapName(parsed.mapName, DEFAULT_MAPS, 40);

      const team1Score = Math.round(num(parsed.team1Score));
      const team2Score = Math.round(num(parsed.team2Score));
      const totalRounds = team1Score + team2Score;

      const sanitizePlayer = (p) => {
        const damage = Math.round(num(p?.damage));
        let adr = Math.round(num(p?.adr) * 10) / 10;
        if (adr === 0 && damage > 0 && totalRounds > 0) {
          adr = Math.round((damage / totalRounds) * 10) / 10;
        }
        return {
          name: clean(p?.name, 60),
          kills: Math.max(0, Math.round(num(p?.kills))),
          deaths: Math.max(0, Math.round(num(p?.deaths))),
          assists: Math.max(0, Math.round(num(p?.assists))),
          hs: Math.max(0, Math.min(100, Math.round(num(p?.hs)))),
          damage: Math.max(0, damage),
          adr: Math.max(0, adr),
          ef: Math.max(0, Math.round(num(p?.ef))),
          ud: Math.max(0, Math.round(num(p?.ud))),
          mvp: Math.max(0, Math.round(num(p?.mvp))),
        };
      };

      res.json({
        mapName: resolvedMapName,
        team1Score,
        team2Score,
        team1Label: clean(parsed.team1Label, 40),
        team2Label: clean(parsed.team2Label, 40),
        detectedPages: {
          standard: Boolean(parsed.detectedStandardPage),
          cycleStats: Boolean(parsed.detectedCycleStatsPage),
        },
        team1Players: (Array.isArray(parsed.team1Players) ? parsed.team1Players : []).map(sanitizePlayer).filter((p) => p.name || p.kills || p.deaths || p.assists || p.damage || p.adr || p.ef || p.ud || p.mvp || p.hs),
        team2Players: (Array.isArray(parsed.team2Players) ? parsed.team2Players : []).map(sanitizePlayer).filter((p) => p.name || p.kills || p.deaths || p.assists || p.damage || p.adr || p.ef || p.ud || p.mvp || p.hs),
        warnings: Array.isArray(parsed.warnings) ? parsed.warnings.map((w) => clean(w, 220)).filter(Boolean) : [],
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/demo/upload-init', async (req, res, next) => {
    try {
      await cleanupExpiredDemoJobs();
      const payload = req.body || {};
      const auth = await requireAdminOrPlayer(req, payload.pin, { allowPublicUser: true });
      checkToolsRateLimit(req, auth.ownerKey, 'demo_init', 12, 10 * 60_000);

      let activeOwnerJobs = 0;
      for (const j of demoJobs.values()) {
        if (
          !j.aborted &&
          (j.status === 'uploading' || j.status === 'queued' || j.status === 'processing') &&
          demoJobMatchesOwner(j, auth.ownerKey)
        ) {
          activeOwnerJobs += 1;
        }
      }
      if (activeOwnerJobs >= DEMO_MAX_ACTIVE_PER_OWNER) {
        throw createError('تعداد پردازش‌های فعال شما به حد مجاز رسیده است؛ ابتدا پردازش قبلی را تکمیل یا لغو کنید.', 429);
      }

      const initLocale411 = resolveRequestLocale(req);
      const initQKey411 = resolveUserQuotaKey(auth);
      checkAndConsumeUserQuota({
        uid: initQKey411,
        kind: 'demoParses',
        isAdminBypass: Boolean(auth?.isAdmin && auth?.role === 'admin'),
        locale: initLocale411,
        dryRun: true,
      });

      const { isCompressed, safeDemFileName, uploadFileName } = sanitizeDemoUploadName(payload.fileName);
      const fileSize = Number(payload.fileSize || 0);
      const totalChunks = Number(payload.totalChunks || 0);

      if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > DEMO_MAX_BYTES) {
        throw createError(`حجم فایل دمو باید بین ۱ بایت تا ${DEMO_MAX_UPLOAD_MB} مگابایت باشد.`, 413);
      }
      const expectedChunks = Math.ceil(fileSize / DEMO_CHUNK_BYTES);
      if (!Number.isInteger(totalChunks) || totalChunks !== expectedChunks || totalChunks > 200) {
        throw createError('تعداد تکه‌های آپلود دمو معتبر نیست.', 400);
      }

      const jobId = uid();
      const dir = path.join(DEMO_TEMP_ROOT, jobId);
      const uploadPath = path.join(dir, uploadFileName);
      const demPath = path.join(dir, safeDemFileName);
      const outDir = path.join(dir, 'out');
      await fs.promises.mkdir(outDir, { recursive: true });
      await fs.promises.writeFile(uploadPath, Buffer.alloc(0));

      const now = Date.now();
      const job = {
        id: jobId,
        ownerKey: auth.ownerKey,
        dir,
        uploadPath,
        demPath,
        outDir,
        isCompressed,
        sourceFileName: safeDemFileName,
        syncSource: detectDemoSourceProvider({
          explicitProvider: typeof payload.sourceProvider === 'string' ? payload.sourceProvider : '',
          fileName: safeDemFileName,
        }),
        fileSize,
        totalChunks,
        receivedChunks: 0,
        receivedBytes: 0,
        receivedChunkSet: new Set(),
        receivedChunkSizes: {},
        status: 'uploading',
        aborted: false,
        childProcess: null,
        chunkLock: Promise.resolve(),
        preview: null,
        error: '',
        progress: {
          stage: 'uploading',
          stagePct: 0,
          overallPct: 0,
          detail: 'آماده دریافت تکه‌های فایل دمو...',
          stages: { uploading: 0 },
        },
        createdAt: now,
        updatedAt: now,
        locale: resolveRequestLocale(req),
        quotaMeta: null,
      };
      demoJobs.set(jobId, job);
      await persistDemoJobMeta(job);

      res.json({
        jobId,
        chunkBytes: DEMO_CHUNK_BYTES,
        totalChunks,
        isCompressed,
        progress: job.progress,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/demo/from-url', async (req, res, next) => {
    try {
      await cleanupExpiredDemoJobs();
      const payload = req.body || {};
      const auth = await requireAdminOrPlayer(req, payload.pin, { allowPublicUser: true });
      await validateDemoDownloadUrl(payload.url, { skipDnsLookup: true });
      checkToolsRateLimit(req, auth.ownerKey, 'demo_url', 12, 10 * 60_000);

      let activeOwnerJobs = 0;
      for (const j of demoJobs.values()) {
        if (
          !j.aborted &&
          (j.status === 'uploading' || j.status === 'queued' || j.status === 'processing') &&
          demoJobMatchesOwner(j, auth.ownerKey)
        ) {
          activeOwnerJobs += 1;
        }
      }
      if (activeOwnerJobs >= DEMO_MAX_ACTIVE_PER_OWNER) {
        throw createError('تعداد پردازش‌های فعال شما به حد مجاز رسیده است؛ ابتدا پردازش قبلی را تکمیل یا لغو کنید.', 429);
      }

      const localeUrl411 = resolveRequestLocale(req);
      const qKeyUrl411 = resolveUserQuotaKey(auth);
      const urlQuotaRes = checkAndConsumeUserQuota({
        uid: qKeyUrl411,
        kind: 'demoParses',
        isAdminBypass: Boolean(auth?.isAdmin && auth?.role === 'admin'),
        locale: localeUrl411,
        dryRun: true,
      });

      const validated = await validateDemoDownloadUrl(payload.url);

      const jobId = uid();
      const dir = path.join(DEMO_TEMP_ROOT, jobId);
      const uploadPath = path.join(dir, validated.uploadFileName);
      const demPath = path.join(dir, validated.safeDemFileName);
      const outDir = path.join(dir, 'out');
      await fs.promises.mkdir(outDir, { recursive: true });

      const now = Date.now();
      const job = {
        id: jobId,
        ownerKey: auth.ownerKey,
        dir,
        uploadPath,
        demPath,
        outDir,
        isCompressed: validated.isCompressed,
        sourceFileName: validated.uploadFileName,
        fileSize: 0,
        totalChunks: 1,
        receivedChunks: 0,
        receivedBytes: 0,
        status: 'processing',
        aborted: false,
        downloadAbortController: null,
        childProcess: null,
        chunkLock: Promise.resolve(),
        preview: null,
        error: '',
        locale: localeUrl411,
        quotaMeta: {
          uid: qKeyUrl411,
          kind: 'demoParses',
          dateUtc: urlQuotaRes.dateUtc,
          adminBypass: Boolean(urlQuotaRes.adminBypass),
          charged: false,
          refunded: false,
        },
        progress: {
          stage: 'uploading',
          stagePct: 0,
          overallPct: 0,
          detail: localeUrl411 === 'en'
            ? 'Preparing direct demo download from Steam...'
            : 'در حال آماده‌سازی دانلود مستقیم دمو از سرور استیم...',
          stages: { uploading: 0 },
        },
        createdAt: now,
        updatedAt: now,
      };
      demoJobs.set(jobId, job);
      await persistDemoJobMeta(job);

      void downloadAndProcessDemoFromUrl(job, validated.url);

      res.json({
        ok: true,
        jobId: job.id,
        status: job.status,
        isCompressed: job.isCompressed,
        sourceFileName: job.sourceFileName,
        progress: job.progress,
        quota: urlQuotaRes.snapshot,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/demo/upload-chunk',
    express.raw({ type: 'application/octet-stream', limit: '6mb' }),
    async (req, res, next) => {
      try {
        const auth = await requireAdminOrPlayer(req, req.headers['x-admin-pin'], { allowPublicUser: true });
        const jobId = validateDemoJobId(req.headers['x-demo-job-id']);
        const chunkIndex = Number(req.headers['x-chunk-index']);
        const job = await getOrRestoreDemoJob(jobId);
        if (!job) {
          throw createError('نشست آپلود دمو یافت نشد یا منقضی شده است.', 404);
        }
        assertDemoJobAccess(job, auth);
        if (!Buffer.isBuffer(req.body) || req.body.length === 0 || req.body.length > DEMO_CHUNK_BYTES + 4096) {
          throw createError('محتوای تکه دمو نامعتبر است.', 400);
        }

        const writeChunk = async () => {
          if (job.aborted) {
            throw createError('آپلود فایل دمو لغو شده است.', 499);
          }
          if (job.status !== 'uploading') {
            throw createError('این فایل دمو در حال آپلود نیست.', 400);
          }
          if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= job.totalChunks) {
            throw createError('شماره تکه آپلود دمو نامعتبر است.', 400);
          }
          if (!(job.receivedChunkSet instanceof Set)) {
            job.receivedChunkSet = new Set();
            for (let i = 0; i < Number(job.receivedChunks || 0); i += 1) {
              job.receivedChunkSet.add(i);
            }
          }
          if (!job.receivedChunkSizes || typeof job.receivedChunkSizes !== 'object') {
            job.receivedChunkSizes = {};
          }
          // Idempotent retry handling for parallel uploads and mobile/Chrome network drops
          if (job.receivedChunkSet.has(chunkIndex)) {
            job.updatedAt = Date.now();
            return;
          }
          if (chunkIndex < job.totalChunks - 1 && req.body.length !== DEMO_CHUNK_BYTES) {
            throw createError('اندازه تکه میانی آپلود دمو نامعتبر است.', 400);
          }
          if (req.body.length > DEMO_CHUNK_BYTES) {
            throw createError('اندازه تکه آپلود دمو بیش از حد مجاز است.', 400);
          }
          const writeOffset = chunkIndex * DEMO_CHUNK_BYTES;
          if (writeOffset + req.body.length > DEMO_MAX_BYTES || job.receivedBytes + req.body.length > DEMO_MAX_BYTES) {
            throw createError('مجموع حجم فایل از حد مجاز بیشتر است.', 413);
          }
          if (chunkIndex === 0) {
            const hdrCheck = inspectDemoMagicHeader(req.body, job.isCompressed, resolveRequestLocale(req));
            if (!hdrCheck.ok) {
              job.aborted = true;
              demoJobs.delete(job.id);
              if (job.dir) {
                await fs.promises.rm(job.dir, { recursive: true, force: true }).catch(() => {});
              }
              const hdrErr = createError(hdrCheck.error, 422);
              hdrErr.code = hdrCheck.code;
              throw hdrErr;
            }
          }

          const fh = await fs.promises.open(job.uploadPath, 'r+');
          try {
            await fh.write(req.body, 0, req.body.length, writeOffset);
          } finally {
            await fh.close().catch(() => {});
          }
          job.receivedChunkSet.add(chunkIndex);
          job.receivedChunkSizes[chunkIndex] = req.body.length;
          job.receivedChunks = job.receivedChunkSet.size;
          job.receivedBytes = Object.values(job.receivedChunkSizes).reduce((sum, n) => sum + Number(n || 0), 0);
          const uploadPct = Math.round((job.receivedChunks / job.totalChunks) * 100);
          updateJobProgress(job, {
            stage: 'uploading',
            stagePct: uploadPct,
            detail: `آپلود بخش ${job.receivedChunks} از ${job.totalChunks}`,
          });
          if (job.receivedChunks === job.totalChunks || job.receivedChunks % 4 === 0) {
            await persistDemoJobMeta(job);
          }
        };

        const run = (job.chunkLock || Promise.resolve()).then(writeChunk);
        job.chunkLock = run.catch(() => {});
        await run;

        res.json({
          ok: true,
          receivedChunks: job.receivedChunks,
          totalChunks: job.totalChunks,
          receivedBytes: job.receivedBytes,
          progress: job.progress,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post('/api/demo/extract', async (req, res, next) => {
    try {
      const payload = req.body || {};
      const auth = await requireAdminOrPlayer(req, payload.pin, { allowPublicUser: true });
      const jobId = validateDemoJobId(payload.jobId);
      const job = await getOrRestoreDemoJob(jobId);
      if (!job) {
        throw createError('پرونده دمو یافت نشد یا منقضی شده است.', 404);
      }
      assertDemoJobAccess(job, auth);
      if (job.status === 'uploading') {
        checkToolsRateLimit(req, auth.ownerKey, 'demo_extract', 12, 10 * 60_000);
        const hasAllChunks = job.receivedChunks === job.totalChunks
          && (!(job.receivedChunkSet instanceof Set) || job.receivedChunkSet.size === job.totalChunks);
        if (!hasAllChunks) {
          throw createError('آپلود فایل دمو هنوز کامل نشده است.', 400);
        }
        const locale411 = resolveRequestLocale(req);
        // Verify real magic header BEFORE consuming daily demo quota or queuing CPU work
        try {
          await validateDemoFileHeaderOnDisk(job.uploadPath, job.isCompressed, locale411);
        } catch (hdrErr) {
          await fs.promises.rm(job.uploadPath, { force: true }).catch(() => {});
          job.status = 'error';
          job.error = clean(hdrErr?.message || 'هدر فایل دمو نامعتبر است.', 300);
          updateJobProgress(job, { stage: 'error', stagePct: 0, detail: job.error });
          await persistDemoJobMeta(job).catch(() => {});
          throw hdrErr;
        }
        const qKey411 = resolveUserQuotaKey(auth);
        const quotaRes = checkAndConsumeUserQuota({
          uid: qKey411,
          kind: 'demoParses',
          isAdminBypass: Boolean(auth?.isAdmin && auth?.role === 'admin'),
          locale: locale411,
          dryRun: true,
        });
        job.locale = locale411;
        job.quotaMeta = {
          uid: qKey411,
          kind: 'demoParses',
          dateUtc: quotaRes.dateUtc,
          adminBypass: Boolean(quotaRes.adminBypass),
          charged: false,
          refunded: false,
        };
        let queueInfo;
        try {
          queueInfo = enqueueDemoProcessingJob(job, { locale: locale411 });
        } catch (queueErr) {
          refundDemoJobQuotaOnce(job);
          throw queueErr;
        }
        await persistDemoJobMeta(job);
        return res.json({
          ok: true,
          jobId: job.id,
          status: job.status,
          isCompressed: job.isCompressed,
          progress: job.progress,
          queue: queueInfo.queue,
          queuePosition: queueInfo.queuePosition,
          preview: null,
          error: '',
          quota: quotaRes.snapshot,
        });
      }

      let readyPreview = job.status === 'ready' ? job.preview : null;
      if (readyPreview && auth?.isAdmin && auth?.role === 'admin' && Array.isArray(readyPreview.players) && readyPreview.players.length) {
        const appData = await loadCurrentAppData().catch(() => ({ players: [] }));
        readyPreview = refreshPreviewClubPlayerMatches(readyPreview, appData.players || [], {
          knownSteamMap: getClubSteamPlayerMap(),
        });
      }
      res.json({
        ok: true,
        jobId: job.id,
        status: job.status,
        isCompressed: job.isCompressed,
        progress: job.progress,
        preview: readyPreview,
        error: job.status === 'error' ? job.error : '',
        quota: getUserQuotaSnapshot({
          uid: resolveUserQuotaKey(auth),
          isAdminBypass: Boolean(auth?.isAdmin && auth?.role === 'admin'),
        }),
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/demo/status/:jobId', async (req, res, next) => {
    try {
      const auth = await requireAdminOrPlayer(req, req.headers['x-admin-pin'], { allowPublicUser: true });
      const jobId = validateDemoJobId(req.params.jobId);
      const job = await getOrRestoreDemoJob(jobId);
      if (!job) {
        throw createError('پرونده دمو یافت نشد یا منقضی شده است.', 404);
      }
      assertDemoJobAccess(job, auth);
      if (job.status === 'processing' || job.status === 'ready') {
        job.updatedAt = Date.now();
      }
      let readyPreview = job.status === 'ready' ? job.preview : null;
      if (readyPreview && auth?.isAdmin && auth?.role === 'admin' && Array.isArray(readyPreview.players) && readyPreview.players.length) {
        const appData = await loadCurrentAppData().catch(() => ({ players: [] }));
        readyPreview = refreshPreviewClubPlayerMatches(readyPreview, appData.players || [], {
          knownSteamMap: getClubSteamPlayerMap(),
        });
      }
      res.json({
        ok: true,
        jobId: job.id,
        status: job.status,
        isCompressed: job.isCompressed,
        sourceFileName: job.sourceFileName || '',
        fileSize: Number(job.fileSize || 0),
        progress: job.progress,
        queuePosition: job.status === 'queued' ? (job.queuePosition || 0) : 0,
        queue: getDemoQueueStats(),
        preview: readyPreview,
        error: job.status === 'error' ? job.error : '',
        errorCode: job.status === 'error' ? (job.errorCode || '') : '',
        syncStatus: job.syncStatus || '',
        syncSource: job.syncSource || '',
        externalMatchKey: job.externalMatchKey || '',
        sourceSha256: job.sourceSha256 || '',
        matchHash: job.matchHash || '',
        dedupeHit: Boolean(job.dedupeHit),
        quota: getUserQuotaSnapshot({
          uid: resolveUserQuotaKey(auth),
          isAdminBypass: Boolean(auth?.isAdmin && auth?.role === 'admin'),
        }),
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/demo/files/:jobId', async (req, res, next) => {
    try {
      const auth = await requireAdminOrPlayer(req, req.headers['x-admin-pin'], { allowPublicUser: true });
      const jobId = validateDemoJobId(req.params.jobId);
      const job = await getOrRestoreDemoJob(jobId);
      if (!job) {
        throw createError('پرونده دمو یافت نشد یا منقضی شده است.', 404);
      }
      assertDemoJobAccess(job, auth);
      if (job.status !== 'ready') {
        throw createError('فایل‌های خروجی این دمو هنوز آماده نشده‌اند.', 400);
      }

      const primaryPath = job.overviewPath || job.matchPath || '';
      const secondaryPath = job.deepPath || job.rawPath || '';
      const reportPath = job.reportPath || '';
      if (
        !primaryPath ||
        !secondaryPath ||
        !reportPath ||
        !isPathInsideDir(primaryPath, job.dir) ||
        !isPathInsideDir(secondaryPath, job.dir) ||
        !isPathInsideDir(reportPath, job.dir)
      ) {
        throw createError('مسیر فایل‌های خروجی دمو معتبر نیست.', 500);
      }

      const [stPrimary, stSecondary, stReport] = await Promise.all([
        fs.promises.stat(primaryPath).catch(() => null),
        fs.promises.stat(secondaryPath).catch(() => null),
        fs.promises.stat(reportPath).catch(() => null),
      ]);
      if (!stPrimary || !stSecondary || !stReport) {
        throw createError('یکی از فایل‌های خروجی دمو روی سرور یافت نشد.', 404);
      }

      const primaryFileName = path.basename(primaryPath);
      const secondaryFileName = path.basename(secondaryPath);
      const reportFileName = path.basename(reportPath);

      const filesList = [
        { kind: 'primary', fileName: primaryFileName, sizeBytes: stPrimary.size },
        { kind: 'secondary', fileName: secondaryFileName, sizeBytes: stSecondary.size },
        { kind: 'report', fileName: reportFileName, sizeBytes: stReport.size },
      ];
      const replayPath = job.replayPath || '';
      if (replayPath && isPathInsideDir(replayPath, job.dir)) {
        const stReplay = await fs.promises.stat(replayPath).catch(() => null);
        if (stReplay?.isFile() && validateReplayAssetSize(stReplay.size).ok) {
          filesList.push({
            kind: 'replay',
            fileName: path.basename(replayPath),
            sizeBytes: stReplay.size,
            mimeType: REPLAY_ASSET_MIME_TYPE,
          });
        }
      }

      res.json({
        ok: true,
        jobId: job.id,
        defaultFolderName: job.defaultFolderName || job.preview?.defaultFolderName || 'CS2 Match',
        contractFormat: primaryFileName.endsWith('.overview.json') ? 'cs2-ai-v1' : 'legacy-dossier',
        files: filesList,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/demo/files/:jobId/:kind', async (req, res, next) => {
    try {
      const auth = await requireAdminOrPlayer(req, req.headers['x-admin-pin'], { allowPublicUser: true });
      const jobId = validateDemoJobId(req.params.jobId);
      const kind = String(req.params.kind || '').trim();
      if (!['primary', 'secondary', 'report', 'replay'].includes(kind)) {
        throw createError('نوع فایل درخواستی معتبر نیست.', 400);
      }
      const job = await getOrRestoreDemoJob(jobId);
      if (!job) {
        throw createError('پرونده دمو یافت نشد یا منقضی شده است.', 404);
      }
      assertDemoJobAccess(job, auth);
      if (job.status !== 'ready') {
        throw createError('فایل‌های خروجی این دمو هنوز آماده نشده‌اند.', 400);
      }

      const targetPath = kind === 'primary'
        ? (job.overviewPath || job.matchPath || '')
        : kind === 'secondary'
          ? (job.deepPath || job.rawPath || '')
          : kind === 'replay'
            ? (job.replayPath || '')
            : (job.reportPath || '');

      const resolvedPath = path.resolve(targetPath);
      if (!targetPath || !isPathInsideDir(targetPath, job.dir)) {
        throw createError('فایل خروجی مورد نظر یافت نشد.', 404);
      }

      const stat = await fs.promises.stat(resolvedPath).catch(() => null);
      if (!stat || !stat.isFile()) {
        throw createError('فایل خروجی مورد نظر روی سرور یافت نشد.', 404);
      }
      if (kind === 'replay') {
        const sizeCheck = validateReplayAssetSize(stat.size);
        if (!sizeCheck.ok) {
          throw createError(`حجم فایل ریپلی باینری از سقف مجاز (${Math.round(MAX_REPLAY_ASSET_BYTES / 1048576)} مگابایت) بیشتر است.`, 413);
        }
      }

      job.updatedAt = Date.now();
      const totalSize = stat.size;
      const fileName = path.basename(resolvedPath);

      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('X-Total-Size', String(totalSize));
      res.setHeader('X-File-Name', encodeURIComponent(fileName));

      const hasChunkQuery = req.query.offset !== undefined || req.query.length !== undefined;
      if (hasChunkQuery) {
        const offset = Number(req.query.offset ?? 0);
        const maxChunk = Math.max(DEMO_CHUNK_BYTES, 8 * 1024 * 1024);
        const rawLength = req.query.length !== undefined ? Number(req.query.length) : DEMO_CHUNK_BYTES;
        if (!Number.isInteger(offset) || offset < 0) {
          throw createError('مقدار offset نامعتبر است.', 400);
        }
        if (!Number.isInteger(rawLength) || rawLength <= 0) {
          throw createError('مقدار length نامعتبر است.', 400);
        }
        if (totalSize === 0) {
          res.setHeader('Content-Type', 'application/octet-stream');
          res.setHeader('Content-Length', '0');
          res.setHeader('X-Chunk-Start', '0');
          res.setHeader('X-Chunk-End', '0');
          return res.status(200).end();
        }
        if (offset >= totalSize) {
          throw createError('مقدار offset خارج از محدوده فایل است.', 416);
        }
        const chunkLen = Math.min(rawLength, maxChunk, totalSize - offset);
        const end = offset + chunkLen - 1;
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Length', String(chunkLen));
        res.setHeader('X-Chunk-Start', String(offset));
        res.setHeader('X-Chunk-End', String(end));
        const sliceStream = fs.createReadStream(resolvedPath, { start: offset, end });
        sliceStream.on('error', (streamErr) => {
          console.error('[DemoDownload] Chunk stream error:', streamErr?.message || streamErr);
          if (!res.headersSent) {
            res.status(500).json({ error: 'خطا در خواندن بخش فایل از سرور.' });
          } else if (!res.writableEnded) {
            res.destroy(streamErr);
          }
        });
        res.on('close', () => {
          if (!res.writableEnded && !sliceStream.destroyed) sliceStream.destroy();
        });
        return sliceStream.pipe(res);
      }

      res.setHeader('Content-Type', kind === 'replay' ? REPLAY_ASSET_MIME_TYPE : 'application/json; charset=utf-8');
      res.setHeader('X-Accel-Buffering', 'no');

      const acceptEnc = String(req.headers['accept-encoding'] || '');
      // Never double-gzip an already gzipped replay.bin.gz binary asset.
      const useGzip = kind !== 'replay' && totalSize > 64 * 1024 && /\bgzip\b/i.test(acceptEnc);
      const fileStream = fs.createReadStream(resolvedPath);
      fileStream.on('error', (streamErr) => {
        console.error('[DemoDownload] File stream error:', streamErr?.message || streamErr);
        if (!res.headersSent) {
          res.status(500).json({ error: 'خطا در خواندن فایل از سرور.' });
        } else if (!res.writableEnded) {
          res.destroy(streamErr);
        }
      });

      if (useGzip) {
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        const gzipStream = zlib.createGzip({ level: 6 });
        gzipStream.on('error', (gzErr) => {
          console.error('[DemoDownload] Gzip error:', gzErr?.message || gzErr);
          if (!res.writableEnded) res.destroy(gzErr);
        });
        res.on('close', () => {
          if (!res.writableEnded) {
            if (!fileStream.destroyed) fileStream.destroy();
            if (!gzipStream.destroyed) gzipStream.destroy();
          }
        });
        return fileStream.pipe(gzipStream).pipe(res);
      }

      res.setHeader('Content-Length', String(totalSize));
      res.on('close', () => {
        if (!res.writableEnded && !fileStream.destroyed) fileStream.destroy();
      });
      return fileStream.pipe(res);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/demo/upload-to-drive', async (req, res, next) => {
    try {
      const auth = await requireAdminOrPlayer(req, req.headers['x-admin-pin'], { allowPublicUser: true });
      const driveToken = String(req.headers['x-drive-access-token'] || '').trim();
      if (!driveToken || !/^\S{20,4096}$/.test(driveToken)) {
        const err = createError('توکن دسترسی گوگل درایو نامعتبر یا ارسال نشده است.', 401);
        err.code = 'DRIVE_TOKEN_EXPIRED';
        throw err;
      }

      const jobId = validateDemoJobId(req.body?.jobId);
      const folderId = String(req.body?.folderId || '').trim();
      const folderName = String(req.body?.folderName || '').trim();
      if (!folderId || !/^[A-Za-z0-9_-]{10,160}$/.test(folderId)) {
        throw createError('شناسهٔ پوشهٔ مقصد در گوگل درایو معتبر نیست.', 400);
      }

      const job = await getOrRestoreDemoJob(jobId);
      if (!job) {
        throw createError('پرونده دمو یافت نشد یا منقضی شده است.', 404);
      }
      assertDemoJobAccess(job, auth);
      if (job.status !== 'ready') {
        throw createError('فایل‌های خروجی این دمو هنوز آماده نشده‌اند.', 400);
      }

      const primaryPath = job.overviewPath || job.matchPath || '';
      const secondaryPath = job.deepPath || job.rawPath || '';
      const reportPath = job.reportPath || '';
      if (
        !primaryPath ||
        !secondaryPath ||
        !reportPath ||
        !isPathInsideDir(primaryPath, job.dir) ||
        !isPathInsideDir(secondaryPath, job.dir) ||
        !isPathInsideDir(reportPath, job.dir)
      ) {
        throw createError('مسیر فایل‌های خروجی دمو معتبر نیست.', 500);
      }

      const [stPrimary, stSecondary, stReport] = await Promise.all([
        fs.promises.stat(primaryPath).catch(() => null),
        fs.promises.stat(secondaryPath).catch(() => null),
        fs.promises.stat(reportPath).catch(() => null),
      ]);
      if (!stPrimary?.isFile() || !stSecondary?.isFile() || !stReport?.isFile()) {
        throw createError('یکی از فایل‌های خروجی دمو روی سرور یافت نشد.', 404);
      }

      job.updatedAt = Date.now();
      const primaryFileName = path.basename(primaryPath);
      const secondaryFileName = path.basename(secondaryPath);
      const reportFileName = path.basename(reportPath);

      let validReplayPath = '';
      let replayFileName = '';
      let replaySizeBytes = 0;
      const candidateReplayPath = job.replayPath || '';
      if (candidateReplayPath && isPathInsideDir(candidateReplayPath, job.dir)) {
        const stReplay = await fs.promises.stat(candidateReplayPath).catch(() => null);
        if (stReplay?.isFile() && validateReplayAssetSize(stReplay.size).ok) {
          validReplayPath = candidateReplayPath;
          replayFileName = path.basename(candidateReplayPath);
          replaySizeBytes = stReplay.size;
        }
      }

      const fileCount = validReplayPath ? 4 : 3;
      const totalBytes = Math.max(1, stPrimary.size + stSecondary.size + stReport.size + replaySizeBytes);
      const progressByFile = { primary: 0, secondary: 0, report: 0, replay: 0 };

      // Stream NDJSON progress events so the client sees live server->Drive transfer
      // and proxy idle timeouts never interrupt large demo uploads.
      res.status(200);
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Accel-Buffering', 'no');
      if (typeof res.flushHeaders === 'function') res.flushHeaders();

      const writeEvent = (obj) => {
        if (!res.writableEnded) res.write(`${JSON.stringify(obj)}\n`);
      };

      const startedAt = Date.now();
      const emitTransferProgress = () => {
        const done = progressByFile.primary + progressByFile.secondary + progressByFile.report + progressByFile.replay;
        const pct = Math.min(96, Math.max(18, 18 + Math.round((done / totalBytes) * 78)));
        writeEvent({
          type: 'progress',
          pct,
          uploadedBytes: done,
          totalBytes,
          detail: `انتقال مستقیم سرور به گوگل درایو (بدون مصرف نت شما): ${(done / 1048576).toFixed(1)} از ${(totalBytes / 1048576).toFixed(1)} MB`,
        });
      };

      writeEvent({
        type: 'progress',
        pct: 18,
        uploadedBytes: 0,
        totalBytes,
        detail: `شروع انتقال مستقیم ${fileCount} فایل دمو (${(totalBytes / 1048576).toFixed(1)} MB) از سرور به گوگل درایو...`,
      });

      try {
        const uploadTasks = [
          streamLocalFileToPersonalDrive(driveToken, {
            filePath: primaryPath,
            fileName: primaryFileName,
            parentId: folderId,
            onBytes: (b) => { progressByFile.primary = b; emitTransferProgress(); },
          }),
          streamLocalFileToPersonalDrive(driveToken, {
            filePath: secondaryPath,
            fileName: secondaryFileName,
            parentId: folderId,
            onBytes: (b) => { progressByFile.secondary = b; emitTransferProgress(); },
          }),
          streamLocalFileToPersonalDrive(driveToken, {
            filePath: reportPath,
            fileName: reportFileName,
            parentId: folderId,
            onBytes: (b) => { progressByFile.report = b; emitTransferProgress(); },
          }),
        ];
        if (validReplayPath) {
          uploadTasks.push(
            streamLocalFileToPersonalDrive(driveToken, {
              filePath: validReplayPath,
              fileName: replayFileName,
              parentId: folderId,
              mimeType: REPLAY_ASSET_MIME_TYPE,
              onBytes: (b) => { progressByFile.replay = b; emitTransferProgress(); },
            })
          );
        }
        const [uploadedPrimary, uploadedSecondary, uploadedReport, uploadedReplay = null] = await Promise.all(uploadTasks);

        const finalQuota = chargeDemoJobQuotaOnce(job);
        await persistDemoJobMeta(job).catch(() => {});

        let hasReplayFrames = false;
        let replayFrameCount = 0;
        let deepBytes = stSecondary.size;
        let rawReplayAsset = null;
        try {
          const repRaw = await fs.promises.readFile(reportPath, 'utf8');
          const repJson = JSON.parse(repRaw);
          const firstRes = Array.isArray(repJson?.results) ? repJson.results[0] : repJson;
          if (firstRes?.replay_asset && typeof firstRes.replay_asset === 'object') {
            rawReplayAsset = firstRes.replay_asset;
          }
          const snapRows = Number(firstRes?.dataset_record_counts?.replay_snapshots);
          const stage = String(firstRes?.budget_compaction_stage || '');
          if (Number.isFinite(snapRows) && snapRows > 0 && stage !== 'snapshots_omitted_budget') {
            hasReplayFrames = true;
            replayFrameCount = Math.round(snapRows);
          }
          const repDeepBytes = Number(firstRes?.deep_bytes);
          if (Number.isFinite(repDeepBytes) && repDeepBytes > 0) {
            deepBytes = Math.round(repDeepBytes);
          }
        } catch {}
        try {
          const ovRaw = await fs.promises.readFile(primaryPath, 'utf8');
          const ovJson = JSON.parse(ovRaw);
          if (!rawReplayAsset && (ovJson?.replay_asset || ovJson?.provenance?.replay_asset)) {
            rawReplayAsset = ovJson.replay_asset || ovJson.provenance.replay_asset;
          }
          if (!hasReplayFrames) {
            const posCov = ovJson?.coverage?.player_positions;
            if (posCov && Number(posCov.record_count) > 0 && (posCov.status === 'available' || posCov.status === 'partial')) {
              hasReplayFrames = true;
              replayFrameCount = Math.round(Number(posCov.record_count));
            }
          }
        } catch {}
        const replayAsset = normalizeReplayAssetMeta(
          rawReplayAsset
            ? {
                ...rawReplayAsset,
                ...(replayFileName ? { file: uploadedReplay?.name || replayFileName } : {}),
                ...(replaySizeBytes > 0 ? { size_bytes: replaySizeBytes } : {}),
              }
            : null
        );
        if (replayAsset && Number(replayAsset.frame_count) > 0) {
          hasReplayFrames = true;
          replayFrameCount = replayAsset.frame_count;
        }

        writeEvent({
          type: 'done',
          ok: true,
          folderId,
          folderName: folderName || job.defaultFolderName || job.preview?.defaultFolderName || 'CS2 Match',
          overviewFileId: uploadedPrimary.id || '',
          overviewFileName: uploadedPrimary.name || primaryFileName,
          deepFileId: uploadedSecondary.id || '',
          deepFileName: uploadedSecondary.name || secondaryFileName,
          reportFileId: uploadedReport.id || '',
          ...(uploadedReplay?.id ? { replayFileId: uploadedReplay.id, replayFileName: uploadedReplay.name || replayFileName, replayBytes: replaySizeBytes } : {}),
          ...(replayAsset ? { replayAsset } : {}),
          contractFormat: primaryFileName.endsWith('.overview.json') ? 'cs2-ai-v1' : 'legacy-dossier',
          hasReplayFrames,
          replayFrameCount,
          deepBytes,
          totalBytes,
          elapsedMs: Date.now() - startedAt,
          externalMatchKey: job.externalMatchKey || '',
          sourceSha256: job.sourceSha256 || '',
          syncSource: job.syncSource || '',
          ...(finalQuota ? { quota: finalQuota } : {}),
        });
        res.end();
      } catch (uploadErr) {
        console.error('[DirectDriveUpload] Failed:', uploadErr?.status || uploadErr?.statusCode || 500, uploadErr?.code || '', uploadErr?.message || uploadErr);
        writeEvent({
          type: 'error',
          status: Number(uploadErr?.status || uploadErr?.statusCode || 502),
          code: uploadErr?.code || '',
          error: uploadErr?.message || 'انتقال مستقیم فایل‌های دمو به گوگل درایو ناموفق بود.',
        });
        res.end();
      }
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/demo/instant-report', async (req, res, next) => {
    try {
      const payload = req.body || {};
      const auth = await requireAdminOrPlayer(req, payload.pin, { allowPublicUser: true });
      const locale = resolveRequestLocale(req, payload.locale);

      let primaryDoc = null;
      let secondaryDoc = null;
      let reportDoc = null;
      let secondarySize = 0;

      const rawJobId = String(payload.jobId || '').trim();
      if (rawJobId) {
        const jobId = validateDemoJobId(rawJobId);
        const job = await getOrRestoreDemoJob(jobId);
        if (job && job.status === 'ready') {
          assertDemoJobAccess(job, auth);
          const primaryPath = job.overviewPath || job.matchPath || '';
          const secondaryPath = job.deepPath || job.rawPath || '';
          if (primaryPath && isPathInsideDir(primaryPath, job.dir)) {
            primaryDoc = safeJson(await fs.promises.readFile(primaryPath, 'utf8').catch(() => ''), null);
          }
          if (secondaryPath && isPathInsideDir(secondaryPath, job.dir)) {
            const st = await fs.promises.stat(secondaryPath).catch(() => null);
            secondarySize = Number(st?.size || 0);
            if (secondarySize > 0 && secondarySize <= 18 * 1024 * 1024) {
              secondaryDoc = safeJson(await fs.promises.readFile(secondaryPath, 'utf8').catch(() => ''), null);
            }
          }
          if (job.reportPath && isPathInsideDir(job.reportPath, job.dir)) {
            reportDoc = safeJson(await fs.promises.readFile(job.reportPath, 'utf8').catch(() => ''), null);
          }
        }
      }

      const report = buildInstantDemoCoachReport({
        primaryDoc,
        secondaryDoc,
        reportDoc,
        match: payload.match || null,
        player: auth.player,
        calibration: payload.playerCalibration || null,
        steamId: payload.steamId || '',
        steamPlayerName: payload.steamPlayerName || '',
        goalEvaluation: payload.goalEvaluation || null,
        locale,
      });

      const includeRadar = Boolean(payload.includeRadarPayloads);
      res.json({
        ok: true,
        report,
        overviewDoc: includeRadar ? primaryDoc : null,
        deepDoc: (includeRadar && secondaryDoc && secondarySize > 0 && secondarySize <= 6_500_000) ? secondaryDoc : null,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/demo/cached', async (req, res, next) => {
    try {
      const auth = await requireAdminOrPlayer(req, req.headers['x-admin-pin'], { allowPublicUser: true });
      await cleanupExpiredDemoJobs();
      const job = await findLatestReadyDemoJob(auth.ownerKey);
      if (!job) {
        return res.json({ ok: true, job: null });
      }
      res.json({
        ok: true,
        job: {
          jobId: job.id,
          status: job.status,
          isCompressed: Boolean(job.isCompressed),
          sourceFileName: job.sourceFileName || '',
          fileSize: Number(job.fileSize || 0),
          progress: job.progress || null,
          preview: job.status === 'ready' ? (job.preview || null) : null,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/demo/discard', async (req, res, next) => {
    try {
      const payload = req.body || {};
      const auth = await requireAdminOrPlayer(req, payload.pin, { allowPublicUser: true });
      const jobId = validateDemoJobId(payload.jobId);
      const job = await getOrRestoreDemoJob(jobId);
      if (job) {
        assertDemoJobAccess(job, auth);
        if (job.status !== 'ready') {
          refundDemoJobQuotaOnce(job);
        }
        job.aborted = true;
        removeJobFromDemoQueue(jobId);
        if (job.downloadAbortController) {
          try { job.downloadAbortController.abort(createError('دریافت فایل دمو لغو شد.', 499)); } catch {}
        }
        if (job.childProcess && !job.childProcess.killed) {
          try { job.childProcess.kill('SIGKILL'); } catch {}
        }
        demoJobs.delete(jobId);
        if (job.dir) {
          await fs.promises.rm(job.dir, { recursive: true, force: true }).catch(() => {});
        }
      } else if (auth.role === 'admin') {
        const targetDir = path.join(DEMO_TEMP_ROOT, jobId);
        await fs.promises.rm(targetDir, { recursive: true, force: true }).catch(() => {});
      }
      res.json({
        ok: true,
        quota: getUserQuotaSnapshot({
          uid: resolveUserQuotaKey(auth),
          isAdminBypass: Boolean(auth?.isAdmin && auth?.role === 'admin'),
        }),
      });
    } catch (err) {
      next(err);
    }
  });
}
