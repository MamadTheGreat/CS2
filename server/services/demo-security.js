/* CS2 Coach Demo Security Guards (/server/services/demo-security.js)
 * Magic binary header verification (CS2 PBDEMS2 / CS:GO HL2DEMO / BZh1-BZh9),
 * .bz2 decompression bomb protection, jobId & filename sanitization,
 * path confinement, and SSRF-safe Steam replay download URL validation.
 */

import fs from 'fs';
import path from 'path';
import dns from 'dns';
import net from 'net';
import {
  DEMO_MAX_DECOMPRESSED_BYTES,
  DEMO_MAX_BZ2_RATIO,
  MIN_BZ2_RATIO_CHECK_BYTES,
  MAX_TINY_BZ2_DECOMPRESSED_BYTES,
} from '../config/env.js';
import { normalizeServerLocale } from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';

export const DEMO_URL_IDLE_TIMEOUT_MS = 120_000;
export const DEMO_URL_TOTAL_TIMEOUT_MS = 15 * 60_000;
export const DEMO_URL_MAX_REDIRECTS = 3;

export function validateDemoJobId(jobId) {
  const id = String(jobId ?? '').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw createError('شناسه پردازش دمو معتبر نیست.', 400);
  }
  return id;
}

export function sanitizeDemoUploadName(name) {
  const base = path.basename(String(name ?? '').trim());
  if (!/\.(?:dem|bz2)$/i.test(base)) {
    throw createError('فقط فایل با پسوند .dem یا .bz2 (.dem.bz2) مجاز است.', 400);
  }
  const isCompressed = /\.bz2$/i.test(base);
  const stem = base
    .replace(/(?:\.dem)?\.bz2$/i, '')
    .replace(/\.dem$/i, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 48) || 'match';
  const safeDemFileName = `${stem}.dem`;
  const uploadFileName = isCompressed ? `${stem}.dem.bz2` : safeDemFileName;
  return { isCompressed, safeDemFileName, uploadFileName };
}

export function isPathInsideDir(targetPath, baseDir) {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget.startsWith(resolvedBase + path.sep);
}

export function inspectDemoMagicHeader(buf, isCompressed, locale = 'fa') {
  const isEn = normalizeServerLocale(locale) === 'en';
  if (!Buffer.isBuffer(buf) || buf.length === 0) {
    return {
      ok: false,
      code: 'INVALID_DEMO_HEADER',
      error: isEn ? 'Demo file header is empty or unreadable.' : 'هدر فایل دمو خالی یا غیرقابل خواندن است.',
    };
  }
  if (isCompressed) {
    if (buf.length < 4) {
      return {
        ok: false,
        code: 'INVALID_DEMO_HEADER',
        error: isEn ? 'Compressed archive is too short to be a valid .bz2 demo.' : 'حجم فایل فشرده برای یک آرشیو معتبر .bz2 بیش از حد کم است.',
      };
    }
    const validBz2 = buf[0] === 0x42 && buf[1] === 0x5a && buf[2] === 0x68 && buf[3] >= 0x31 && buf[3] <= 0x39;
    if (!validBz2) {
      return {
        ok: false,
        code: 'INVALID_DEMO_HEADER',
        error: isEn ? 'Invalid .bz2 archive header (expected BZh1–BZh9).' : 'فایل آپلودشده یک آرشیو معتبر bzip2 (.bz2) نیست.',
      };
    }
    return { ok: true, format: `BZh${String.fromCharCode(buf[3])}` };
  }
  if (buf.length < 8) {
    return {
      ok: false,
      code: 'INVALID_DEMO_HEADER',
      error: isEn ? 'Demo file is too short to contain a valid CS2/CS:GO header.' : 'فایل دمو بیش از حد کوتاه است و هدر معتبر ندارد.',
    };
  }
  const sig = buf.subarray(0, 7).toString('ascii');
  if (buf[7] === 0x00 && (sig === 'PBDEMS2' || sig === 'HL2DEMO')) {
    return { ok: true, format: sig };
  }
  return {
    ok: false,
    code: 'INVALID_DEMO_HEADER',
    error: isEn
      ? 'Invalid demo file header. Only genuine CS2 (PBDEMS2) or CS:GO (HL2DEMO) demos are accepted.'
      : 'هدر فایل دمو نامعتبر است. فقط فایل‌های واقعی دمو CS2 (PBDEMS2) یا CS:GO (HL2DEMO) مجاز هستند.',
  };
}

export function checkBz2ExpansionRatio(compressedBytes, decompressedBytes, locale = 'fa') {
  const isEn = normalizeServerLocale(locale) === 'en';
  const cBytes = Math.max(0, Number(compressedBytes) || 0);
  const dBytes = Math.max(0, Number(decompressedBytes) || 0);
  if (dBytes > DEMO_MAX_DECOMPRESSED_BYTES) {
    const err = createError(
      isEn ? 'Decompressed demo exceeds the 1 GB safety limit.' : 'حجم فایل دمو پس از باز شدن از سقف امنیتی ۱ گیگابایت بیشتر است.',
      422
    );
    err.code = 'DEMO_BZ2_BOMB_DETECTED';
    throw err;
  }
  if (cBytes > 0 && cBytes < MIN_BZ2_RATIO_CHECK_BYTES && dBytes > MAX_TINY_BZ2_DECOMPRESSED_BYTES) {
    const err = createError(
      isEn ? 'Rejected suspicious .bz2 expansion ratio (bomb protection).' : 'نسبت بازشدن فایل .bz2 غیرمجاز و مشکوک تشخیص داده شد.',
      422
    );
    err.code = 'DEMO_BZ2_BOMB_DETECTED';
    throw err;
  }
  if (cBytes >= MIN_BZ2_RATIO_CHECK_BYTES && dBytes / cBytes > DEMO_MAX_BZ2_RATIO) {
    const err = createError(
      isEn ? 'Rejected .bz2 file exceeding maximum safe compression ratio.' : 'نسبت فشرده‌سازی فایل .bz2 از سقف امنیتی مجاز فراتر رفت.',
      422
    );
    err.code = 'DEMO_BZ2_BOMB_DETECTED';
    throw err;
  }
  return { ok: true, ratio: cBytes > 0 ? Number((dBytes / cBytes).toFixed(2)) : 1 };
}

export async function validateDemoFileHeaderOnDisk(filePath, isCompressed, locale = 'fa') {
  let fh = null;
  try {
    fh = await fs.promises.open(filePath, 'r');
    const hdr = Buffer.alloc(16);
    const { bytesRead } = await fh.read(hdr, 0, 16, 0);
    const check = inspectDemoMagicHeader(hdr.subarray(0, bytesRead), isCompressed, locale);
    if (!check.ok) {
      const err = createError(check.error, 422);
      err.code = check.code;
      throw err;
    }
    return check;
  } finally {
    if (fh) await fh.close().catch(() => {});
  }
}

export function isPrivateOrReservedIpv4(ip) {
  const parts = String(ip || '').split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 169 && b === 254) return true; // Link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && parts[2] === 0) return true;
  if (a === 192 && b === 0 && parts[2] === 2) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true; // Multicast / reserved
  return false;
}

export function isPrivateOrReservedIp(ip) {
  const raw = String(ip || '').trim().toLowerCase();
  const v = net.isIP(raw);
  if (!v) return true;
  if (v === 4) return isPrivateOrReservedIpv4(raw);
  if (raw === '::' || raw === '::1') return true;
  if (raw.startsWith('::ffff:')) {
    const mapped = raw.slice(7);
    if (net.isIP(mapped) === 4) return isPrivateOrReservedIpv4(mapped);
  }
  if (raw.startsWith('fc') || raw.startsWith('fd')) return true; // Unique local
  if (/^fe[89ab][0-9a-f]:/.test(raw) || raw.startsWith('fe80:')) return true; // Link-local
  if (raw.startsWith('ff')) return true; // Multicast
  return false;
}

export function isAllowedDemoRemoteHost(hostname) {
  const host = String(hostname || '').trim().toLowerCase().replace(/\.$/, '');
  if (!host || net.isIP(host)) return false;
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;
  const extraHosts = String(process.env.DEMO_ALLOWED_URL_HOSTS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  if (extraHosts.includes(host)) return true;
  return (
    /^replay[a-z0-9-]*\.valve\.net$/.test(host) ||
    /^[a-z0-9-]+\.valve\.net$/.test(host)
  );
}

export async function validateDemoDownloadUrl(rawUrl, { skipDnsLookup = false } = {}) {
  const input = String(rawUrl || '').trim();
  if (!input || input.length > 2048) {
    throw createError('لینک فایل دمو معتبر نیست.', 400);
  }
  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    throw createError('فرمت لینک دمو نامعتبر است؛ لطفاً لینک کامل http یا https را وارد کنید.', 400);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw createError('فقط لینک‌های با پروتکل http یا https مجاز هستند.', 400);
  }
  if (parsed.username || parsed.password) {
    throw createError('لینک دمو نباید شامل نام کاربری یا رمز عبور باشد.', 400);
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    throw createError('پورت لینک دمو مجاز نیست.', 400);
  }
  if (!isAllowedDemoRemoteHost(parsed.hostname)) {
    throw createError('فقط لینک‌های دانلود دمو استیم (سرورهای replay*.valve.net) پشتیبانی می‌شوند.', 400);
  }
  const { isCompressed, safeDemFileName, uploadFileName } = sanitizeDemoUploadName(parsed.pathname || '');
  if (!skipDnsLookup) {
    let records;
    try {
      records = await dns.promises.lookup(parsed.hostname, { all: true });
    } catch {
      throw createError('آدرس سرور دانلود دمو قابل شناسایی نیست؛ لطفاً لینک را بررسی کنید.', 400);
    }
    if (!Array.isArray(records) || !records.length) {
      throw createError('آدرس شبکه سرور دانلود دمو یافت نشد.', 400);
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec?.address)) {
        throw createError('دسترسی به آدرس شبکه غیرمجاز مسدود شد.', 400);
      }
    }
  }
  return {
    url: parsed.toString(),
    isCompressed,
    safeDemFileName,
    uploadFileName,
  };
}

export async function fetchDemoUrlFollowingSafeRedirects(
  initialUrl,
  signal,
  { fetchFn = globalThis.fetch, extraHeaders = {} } = {}
) {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= DEMO_URL_MAX_REDIRECTS; hop++) {
    await validateDemoDownloadUrl(currentUrl);
    const res = await fetchFn(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      signal,
      headers: {
        'User-Agent': 'Valve/Steam HTTP Client 1.0 (730)',
        Accept: 'application/octet-stream, application/x-bzip2, */*',
        'Accept-Encoding': 'identity',
        Connection: 'close',
        ...extraHeaders,
      },
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      try { await res.body?.cancel(); } catch {}
      if (!loc || hop >= DEMO_URL_MAX_REDIRECTS) {
        throw createError('تغییر مسیر بیش از حد یا نامعتبر هنگام دانلود دمو از استیم.', 502);
      }
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }
    return res;
  }
  throw createError('دریافت فایل دمو از لینک استیم ناموفق بود.', 502);
}
