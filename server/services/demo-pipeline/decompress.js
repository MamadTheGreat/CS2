/* Safe Native lbzip2/bzip2 Decompression with Anti-BZ2-Bomb Guard & unbzip2-stream Fallback
 * (/server/services/demo-pipeline/decompress.js)
 *
 * - Probes OS PATH once for lbzip2 -> pbzip2 -> bzip2 -> bunzip2 (no shell execution).
 * - Uses child_process.spawn(..., { shell: false }) so paths are never interpreted by a shell.
 * - Enforces byte-exact checkBz2ExpansionRatio(compressedBytes, decompressedBytes) on every chunk
 *   before writing to disk, killing the child immediately with SIGKILL on bomb detection.
 * - Falls back automatically to pure-JS unbzip2-stream when native tools are absent or disabled,
 *   while NEVER masking security/bomb errors.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { createRequire } from 'module';
import { ALLOW_NATIVE_BZIP2 } from '../../config/env.js';
import { normalizeServerLocale } from '../../locales/registry.js';
import { createError } from '../../middleware/security-headers.js';
import {
  checkBz2ExpansionRatio,
  validateDemoFileHeaderOnDisk,
} from '../demo-security.js';

const require = createRequire(import.meta.url);
const unbzip2Stream = require('unbzip2-stream');

export const NATIVE_BZIP2_PRIORITY = Object.freeze(['lbzip2', 'pbzip2', 'bzip2', 'bunzip2']);

let cachedToolProbe = null;

export function resetNativeBzip2Cache() {
  cachedToolProbe = null;
}

function findExecutableInPath(binName, envPath = process.env.PATH || '') {
  if (!binName || binName.includes('/') || binName.includes('\\')) return null;
  const dirs = String(envPath || '').split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const candidate = path.join(dir, binName);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      const st = fs.statSync(candidate);
      if (st.isFile()) return candidate;
    } catch {
      // Continue scanning PATH entries
    }
  }
  return null;
}

export function detectNativeBzip2Tools({ forceRefresh = false, envPath } = {}) {
  if (cachedToolProbe && !forceRefresh && envPath === undefined) {
    return cachedToolProbe;
  }
  const resolvedPath = envPath !== undefined ? envPath : (process.env.PATH || '');
  const detected = {};
  for (const tool of NATIVE_BZIP2_PRIORITY) {
    detected[tool] = findExecutableInPath(tool, resolvedPath);
  }
  const preferred = NATIVE_BZIP2_PRIORITY.find((t) => Boolean(detected[t])) || null;
  const result = {
    lbzip2: detected.lbzip2 || null,
    pbzip2: detected.pbzip2 || null,
    bzip2: detected.bzip2 || null,
    bunzip2: detected.bunzip2 || null,
    preferred,
    available: NATIVE_BZIP2_PRIORITY.filter((t) => Boolean(detected[t])),
  };
  if (envPath === undefined) {
    cachedToolProbe = result;
  }
  return result;
}

export function buildNativeBzip2Args(engine, srcPath, threads = 1) {
  const safeThreads = Math.max(1, Math.min(32, Math.floor(Number(threads) || 1)));
  if (engine === 'lbzip2') return ['-d', '-c', '-n', String(safeThreads), srcPath];
  if (engine === 'pbzip2') return ['-d', '-c', `-p${safeThreads}`, srcPath];
  if (engine === 'bzip2') return ['-d', '-c', srcPath];
  if (engine === 'bunzip2') return ['-c', srcPath];
  throw new Error(`Unsupported native bzip2 engine: ${engine}`);
}

export function selectBz2DecompressEngine({
  allowNative = ALLOW_NATIVE_BZIP2,
  forceEngine = '',
  envPath,
  threads,
} = {}) {
  const cpuCount = Math.max(1, Math.min(16, Math.floor(Number(threads) || os.cpus()?.length || 1)));
  const tools = detectNativeBzip2Tools({ envPath });
  const forced = String(forceEngine || '').trim().toLowerCase();

  if (forced === 'unbzip2-stream' || forced === 'js') {
    return {
      engine: 'unbzip2-stream',
      native: false,
      binPath: null,
      threads: 1,
      detectedTools: tools,
    };
  }

  if (forced && NATIVE_BZIP2_PRIORITY.includes(forced)) {
    const binPath = tools[forced];
    if (binPath) {
      return {
        engine: forced,
        native: true,
        binPath,
        threads: cpuCount,
        detectedTools: tools,
      };
    }
    return {
      engine: 'unbzip2-stream',
      native: false,
      binPath: null,
      threads: 1,
      detectedTools: tools,
      requestedMissingEngine: forced,
    };
  }

  if (allowNative && tools.preferred && tools[tools.preferred]) {
    return {
      engine: tools.preferred,
      native: true,
      binPath: tools[tools.preferred],
      threads: cpuCount,
      detectedTools: tools,
    };
  }

  return {
    engine: 'unbzip2-stream',
    native: false,
    binPath: null,
    threads: 1,
    detectedTools: tools,
  };
}

export async function decompressBz2WithNativeCli({
  srcPath,
  destPath,
  compressedBytes,
  engine,
  binPath,
  args,
  locale = 'fa',
  signal = null,
  onProgress = null,
  spawnFn = spawn,
} = {}) {
  const isEn = normalizeServerLocale(locale) === 'en';
  const cliArgs = Array.isArray(args) ? args : buildNativeBzip2Args(engine || 'bzip2', srcPath, 1);
  const exePath = binPath || engine;
  if (!exePath) {
    throw createError(
      isEn ? 'Native bzip2 executable path is missing.' : 'مسیر ابزار بومی bzip2 مشخص نیست.',
      500
    );
  }

  let decompressedBytes = 0;
  let lastProgressAt = 0;

  await new Promise((resolve, reject) => {
    let settled = false;
    let child = null;
    let outStream = null;
    let childExitCode = null;
    let streamFinished = false;
    let stderrTail = '';

    const cleanupStreamsAndKill = () => {
      try {
        if (child && !child.killed) child.kill('SIGKILL');
      } catch {}
      try { outStream?.destroy(); } catch {}
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      if (signal && onAbort) {
        try { signal.removeEventListener('abort', onAbort); } catch {}
      }
      cleanupStreamsAndKill();
      reject(err);
    };

    const tryFinish = () => {
      if (settled) return;
      if (childExitCode === null || !streamFinished) return;
      if (childExitCode !== 0 || decompressedBytes <= 0) {
        const err = createError(
          isEn
            ? `Native ${engine || 'bzip2'} decompression failed (code ${childExitCode})${stderrTail ? `: ${stderrTail}` : ''}`
            : `بازگشایی بومی ${engine || 'bzip2'} با کد ${childExitCode} ناموفق بود.`,
          422
        );
        err.code = 'NATIVE_BZIP2_FAILED';
        fail(err);
        return;
      }
      settled = true;
      if (signal && onAbort) {
        try { signal.removeEventListener('abort', onAbort); } catch {}
      }
      resolve();
    };

    const onAbort = () => {
      const err = createError(isEn ? 'Decompression aborted.' : 'بازگشایی فایل لغو شد.', 499);
      err.code = 'ABORT_ERR';
      fail(err);
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    try {
      outStream = fs.createWriteStream(destPath, { highWaterMark: 4 * 1024 * 1024 });
    } catch (err) {
      fail(err);
      return;
    }

    try {
      child = spawnFn(exePath, cliArgs, {
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      fail(err);
      return;
    }

    child.stderr?.on('data', (chunk) => {
      if (stderrTail.length < 512) {
        stderrTail += chunk.toString('utf8');
      }
    });

    child.stdout?.on('data', (chunk) => {
      if (settled) return;
      decompressedBytes += chunk.length;
      try {
        checkBz2ExpansionRatio(compressedBytes, decompressedBytes, locale);
      } catch (bombErr) {
        fail(bombErr);
        return;
      }
      if (!outStream.write(chunk)) {
        child.stdout.pause();
      }
      if (typeof onProgress === 'function') {
        const now = Date.now();
        if (now - lastProgressAt >= 250) {
          lastProgressAt = now;
          onProgress({ compressedBytes, decompressedBytes, engine: engine || 'native' });
        }
      }
    });

    outStream.on('drain', () => {
      if (!settled) {
        try { child.stdout?.resume(); } catch {}
      }
    });
    outStream.on('error', fail);
    outStream.on('finish', () => {
      streamFinished = true;
      tryFinish();
    });

    child.stdout?.on('end', () => {
      if (!settled) {
        outStream.end();
      }
    });
    child.on('error', (err) => {
      err.code = err.code || 'NATIVE_BZIP2_SPAWN_ERROR';
      fail(err);
    });
    child.on('close', (code) => {
      childExitCode = code ?? 1;
      if (settled) return;
      if (childExitCode !== 0 && !streamFinished) {
        tryFinish();
      } else {
        tryFinish();
      }
    });
  }).catch(async (err) => {
    await fs.promises.rm(destPath, { force: true }).catch(() => {});
    throw err;
  });

  // Final authoritative ratio validation on written size
  const dstStat = await fs.promises.stat(destPath);
  const ratioRes = checkBz2ExpansionRatio(compressedBytes, dstStat.size, locale);
  return {
    compressedBytes,
    decompressedBytes: dstStat.size,
    ratio: ratioRes.ratio,
    engine: engine || 'native',
    native: true,
  };
}

export async function decompressBz2WithJsStream({
  srcPath,
  destPath,
  compressedBytes,
  locale = 'fa',
  signal = null,
  onProgress = null,
  bz2StreamFactory = unbzip2Stream,
} = {}) {
  const isEn = normalizeServerLocale(locale) === 'en';
  let decompressedBytes = 0;
  let lastProgressAt = 0;

  await new Promise((resolve, reject) => {
    let settled = false;
    const rs = fs.createReadStream(srcPath, { highWaterMark: 1024 * 1024 });
    const bz = bz2StreamFactory();
    const ws = fs.createWriteStream(destPath, { highWaterMark: 4 * 1024 * 1024 });

    const fail = (err) => {
      if (settled) return;
      settled = true;
      if (signal && onAbort) {
        try { signal.removeEventListener('abort', onAbort); } catch {}
      }
      try { rs.destroy(); } catch {}
      try { bz.destroy(); } catch {}
      try { ws.destroy(); } catch {}
      reject(err);
    };

    const onAbort = () => {
      const err = createError(isEn ? 'Decompression aborted.' : 'بازگشایی فایل لغو شد.', 499);
      err.code = 'ABORT_ERR';
      fail(err);
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    rs.on('error', fail);
    bz.on('error', (err) => {
      if (err?.code === 'DEMO_BZ2_BOMB_DETECTED') {
        fail(err);
        return;
      }
      const wrapped = createError(
        isEn
          ? `Corrupted or invalid .bz2 archive: ${err?.message || err}`
          : `فایل فشرده .bz2 خراب یا نامعتبر است: ${err?.message || err}`,
        422
      );
      wrapped.code = 'INVALID_BZ2_STREAM';
      fail(wrapped);
    });
    bz.on('data', (chunk) => {
      if (settled) return;
      decompressedBytes += chunk.length;
      try {
        checkBz2ExpansionRatio(compressedBytes, decompressedBytes, locale);
      } catch (bombErr) {
        fail(bombErr);
        return;
      }
      if (!ws.write(chunk)) {
        bz.pause();
      }
      if (typeof onProgress === 'function') {
        const now = Date.now();
        if (now - lastProgressAt >= 250) {
          lastProgressAt = now;
          onProgress({ compressedBytes, decompressedBytes, engine: 'unbzip2-stream' });
        }
      }
    });
    bz.on('end', () => {
      if (!settled) ws.end();
    });
    ws.on('drain', () => {
      if (!settled) {
        try { bz.resume(); } catch {}
      }
    });
    ws.on('error', fail);
    ws.on('finish', () => {
      if (settled) return;
      settled = true;
      if (signal && onAbort) {
        try { signal.removeEventListener('abort', onAbort); } catch {}
      }
      if (decompressedBytes <= 0) {
        const emptyErr = createError(
          isEn ? 'Compressed .bz2 archive produced an empty output.' : 'آرشیو .bz2 خروجی خالی تولید کرد.',
          422
        );
        emptyErr.code = 'INVALID_BZ2_STREAM';
        reject(emptyErr);
        return;
      }
      resolve();
    });

    rs.pipe(bz);
  }).catch(async (err) => {
    await fs.promises.rm(destPath, { force: true }).catch(() => {});
    throw err;
  });

  const dstStat = await fs.promises.stat(destPath);
  const ratioRes = checkBz2ExpansionRatio(compressedBytes, dstStat.size, locale);
  return {
    compressedBytes,
    decompressedBytes: dstStat.size,
    ratio: ratioRes.ratio,
    engine: 'unbzip2-stream',
    native: false,
  };
}

export async function decompressBz2File(srcPath, destPath, options = {}) {
  const {
    locale = 'fa',
    allowNative = ALLOW_NATIVE_BZIP2,
    forceEngine = '',
    threads,
    envPath,
    signal = null,
    verifyDemMagic = false,
    onProgress = null,
    spawnFn = spawn,
    bz2StreamFactory = unbzip2Stream,
  } = options || {};

  const isEn = normalizeServerLocale(locale) === 'en';
  if (!srcPath || !destPath) {
    throw createError(isEn ? 'Source and destination paths are required.' : 'مسیر فایل مبدأ و مقصد الزامی است.', 400);
  }
  const resolvedSrc = path.resolve(String(srcPath));
  const resolvedDst = path.resolve(String(destPath));
  if (resolvedSrc === resolvedDst) {
    throw createError(isEn ? 'Destination path must differ from source path.' : 'مسیر مقصد نباید با مبدأ یکسان باشد.', 400);
  }

  const startedAt = Date.now();
  await fs.promises.mkdir(path.dirname(resolvedDst), { recursive: true });
  await validateDemoFileHeaderOnDisk(resolvedSrc, 'bz2', locale);
  const srcStat = await fs.promises.stat(resolvedSrc);
  const compressedBytes = Math.max(0, Number(srcStat?.size || 0));

  const selection = selectBz2DecompressEngine({
    allowNative,
    forceEngine,
    envPath,
    threads,
  });

  let result = null;
  let fallbackUsed = false;
  let fallbackReason = null;

  if (selection.native && selection.binPath) {
    const cliArgs = buildNativeBzip2Args(selection.engine, resolvedSrc, selection.threads);
    try {
      result = await decompressBz2WithNativeCli({
        srcPath: resolvedSrc,
        destPath: resolvedDst,
        compressedBytes,
        engine: selection.engine,
        binPath: selection.binPath,
        args: cliArgs,
        locale,
        signal,
        onProgress,
        spawnFn,
      });
    } catch (nativeErr) {
      if (nativeErr?.code === 'DEMO_BZ2_BOMB_DETECTED' || nativeErr?.code === 'ABORT_ERR') {
        throw nativeErr;
      }
      fallbackUsed = true;
      fallbackReason = nativeErr?.code || nativeErr?.message || 'NATIVE_FAILED';
      await fs.promises.rm(resolvedDst, { force: true }).catch(() => {});
    }
  }

  if (!result) {
    result = await decompressBz2WithJsStream({
      srcPath: resolvedSrc,
      destPath: resolvedDst,
      compressedBytes,
      locale,
      signal,
      onProgress,
      bz2StreamFactory,
    });
  }

  let format = null;
  if (verifyDemMagic) {
    const magic = await validateDemoFileHeaderOnDisk(resolvedDst, false, locale).catch(async (err) => {
      await fs.promises.rm(resolvedDst, { force: true }).catch(() => {});
      throw err;
    });
    format = magic.format;
  }

  return {
    ok: true,
    ...result,
    fallbackUsed,
    fallbackReason,
    format,
    elapsedMs: Math.max(0, Date.now() - startedAt),
  };
}
