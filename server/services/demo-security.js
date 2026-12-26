/* CS2 Coach Demo Security Guards (/server/services/demo-security.js)
 * Magic binary header verification (CS2 PBDEMS2 / CS:GO HL2DEMO / BZh1-BZh9),
 * .bz2 decompression bomb protection, jobId & filename sanitization,
 * path confinement, and SSRF-safe Steam replay download URL validation.
 */

import fs from 'fs';
import path from 'path';
import dns from 'dns';
import net from 'net';
import zlib from 'zlib';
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

export function sanitizeDemoUploadName(name, { allowGzip = false } = {}) {
  const base = path.basename(String(name ?? '').trim());
  const validExtRe = allowGzip ? /\.(?:dem|bz2|gz)$/i : /\.(?:dem|bz2)$/i;
  if (!validExtRe.test(base)) {
    throw createError(
      allowGzip
        ? 'فقط فایل با پسوند .dem، .dem.bz2 یا .dem.gz مجاز است.'
        : 'فقط فایل با پسوند .dem یا .bz2 (.dem.bz2) مجاز است.',
      400
    );
  }
  const isBz2 = /\.bz2$/i.test(base);
  const isGz = allowGzip && /\.gz$/i.test(base);
  const compression = isBz2 ? 'bz2' : (isGz ? 'gz' : 'none');
  const isCompressed = compression !== 'none';
  const stem = base
    .replace(/(?:\.dem)?\.(?:bz2|gz)$/i, '')
    .replace(/\.dem$/i, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 48) || 'match';
  const safeDemFileName = `${stem}.dem`;
  const uploadFileName = isBz2 ? `${stem}.dem.bz2` : (isGz ? `${stem}.dem.gz` : safeDemFileName);
  return { isCompressed, compression, safeDemFileName, uploadFileName };
}

export function isPathInsideDir(targetPath, baseDir) {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget.startsWith(resolvedBase + path.sep);
}

export function inspectDemoMagicHeader(buf, isCompressedOrMode, locale = 'fa') {
  const isEn = normalizeServerLocale(locale) === 'en';
  if (!Buffer.isBuffer(buf) || buf.length === 0) {
    return {
      ok: false,
      code: 'INVALID_DEMO_HEADER',
      error: isEn ? 'Demo file header is empty or unreadable.' : 'هدر فایل دمو خالی یا غیرقابل خواندن است.',
    };
  }
  const mode = typeof isCompressedOrMode === 'string'
    ? isCompressedOrMode
    : (isCompressedOrMode ? 'bz2' : 'none');
  if (mode === 'gz') {
    if (buf.length < 2 || buf[0] !== 0x1f || buf[1] !== 0x8b) {
      return {
        ok: false,
        code: 'INVALID_DEMO_HEADER',
        error: isEn ? 'Invalid .gz archive header (expected 1F 8B).' : 'فایل دریافتی یک آرشیو معتبر gzip (.gz) نیست.',
      };
    }
    return { ok: true, format: 'GZIP' };
  }
  if (mode === 'bz2') {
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

export async function validateDemoFileHeaderOnDisk(filePath, isCompressedOrMode, locale = 'fa') {
  let fh = null;
  try {
    fh = await fs.promises.open(filePath, 'r');
    const hdr = Buffer.alloc(16);
    const { bytesRead } = await fh.read(hdr, 0, 16, 0);
    const check = inspectDemoMagicHeader(hdr.subarray(0, bytesRead), isCompressedOrMode, locale);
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

export async function gunzipDemoFileWithBombGuard({ srcPath, destPath, locale = 'fa' }) {
  await validateDemoFileHeaderOnDisk(srcPath, 'gz', locale);
  const srcStat = await fs.promises.stat(srcPath);
  const compressedBytes = Math.max(0, Number(srcStat?.size || 0));
  let decompressedBytes = 0;

  await new Promise((resolve, reject) => {
    let settled = false;
    const rs = fs.createReadStream(srcPath);
    const gz = zlib.createGunzip();
    const ws = fs.createWriteStream(destPath);
    const fail = (err) => {
      if (settled) return;
      settled = true;
      try { rs.destroy(); } catch {}
      try { gz.destroy(); } catch {}
      try { ws.destroy(); } catch {}
      reject(err);
    };

    rs.on('error', fail);
    gz.on('error', () => {
      const e = createError(
        normalizeServerLocale(locale) === 'en'
          ? 'Corrupted or invalid .dem.gz archive.'
          : 'فایل فشرده .dem.gz خراب یا نامعتبر است.',
        422
      );
      e.code = 'INVALID_DEMO_HEADER';
      fail(e);
    });
    gz.on('data', (chunk) => {
      decompressedBytes += chunk.length;
      try {
        checkBz2ExpansionRatio(compressedBytes, decompressedBytes, locale);
      } catch (bombErr) {
        fail(bombErr);
      }
    });
    ws.on('error', fail);
    ws.on('finish', () => {
      if (settled) return;
      settled = true;
      resolve();
    });
    rs.pipe(gz).pipe(ws);
  }).catch(async (err) => {
    await fs.promises.rm(destPath, { force: true }).catch(() => {});
    throw err;
  });

  const magic = await validateDemoFileHeaderOnDisk(destPath, false, locale).catch(async (err) => {
    await fs.promises.rm(destPath, { force: true }).catch(() => {});
    throw err;
  });

  return {
    compressedBytes,
    decompressedBytes,
    ratio: compressedBytes > 0 ? Number((decompressedBytes / compressedBytes).toFixed(2)) : 1,
    format: magic.format,
  };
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

function expandIpv6ToGroups(addr) {
  const clean = String(addr || '').trim().toLowerCase();
  if (!clean || clean.includes('%')) return null;
  // Convert trailing dotted-quad IPv4 (e.g. ::ffff:169.254.169.254) into two hex groups
  let normalized = clean;
  const lastColon = normalized.lastIndexOf(':');
  if (lastColon >= 0 && normalized.slice(lastColon + 1).includes('.')) {
    const v4Part = normalized.slice(lastColon + 1);
    if (net.isIP(v4Part) !== 4) return null;
    const octets = v4Part.split('.').map(Number);
    const g6 = ((octets[0] << 8) | octets[1]).toString(16);
    const g7 = ((octets[2] << 8) | octets[3]).toString(16);
    normalized = `${normalized.slice(0, lastColon + 1)}${g6}:${g7}`;
  }

  const halves = normalized.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':').filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':').filter(Boolean) : [];
  const missing = 8 - (left.length + right.length);
  if (halves.length === 1 ? missing !== 0 : missing < 0) return null;

  const full = halves.length === 2
    ? [...left, ...Array(missing).fill('0'), ...right]
    : left;
  if (full.length !== 8) return null;
  const groups = full.map((g) => {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return NaN;
    return parseInt(g, 16);
  });
  return groups.some((n) => !Number.isInteger(n) || n < 0 || n > 0xffff) ? null : groups;
}

function ipv6GroupsToIpv4(high, low) {
  return `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`;
}

export function isPrivateOrReservedIp(ip) {
  const raw = String(ip || '').trim().toLowerCase();
  if (!raw || raw.includes('%')) return true;
  const v = net.isIP(raw);
  if (!v) return true;
  if (v === 4) return isPrivateOrReservedIpv4(raw);

  const g = expandIpv6ToGroups(raw);
  if (!g) return true;
  const [g0, g1, g2, g3, g4, g5, g6, g7] = g;

  // Unspecified (::) & loopback (::1) & deprecated IPv4-compatible (::/96)
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    if (g6 === 0 && (g7 === 0 || g7 === 1)) return true;
    return isPrivateOrReservedIpv4(ipv6GroupsToIpv4(g6, g7));
  }
  // IPv4-mapped IPv6 (::ffff:0:0/96) — handles both dotted and hex forms
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
    return isPrivateOrReservedIpv4(ipv6GroupsToIpv4(g6, g7));
  }
  // NAT64 well-known prefix (64:ff9b::/96)
  if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    return isPrivateOrReservedIpv4(ipv6GroupsToIpv4(g6, g7));
  }
  // 6to4 (2002::/16) wrapping IPv4 in groups 1..2
  if (g0 === 0x2002) {
    return isPrivateOrReservedIpv4(ipv6GroupsToIpv4(g1, g2));
  }
  if ((g0 & 0xfe00) === 0xfc00) return true; // Unique local fc00::/7
  if ((g0 & 0xffc0) === 0xfe80) return true; // Link-local fe80::/10
  if ((g0 & 0xff00) === 0xff00) return true; // Multicast ff00::/8
  if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) return true; // Discard-only 100::/64
  if (g0 === 0x2001 && g1 === 0x0db8) return true; // Documentation 2001:db8::/32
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
      const dnsErr = createError('آدرس سرور دانلود دمو قابل شناسایی نیست؛ لطفاً لینک را بررسی کنید.', 400);
      dnsErr.code = 'DEMO_DNS_NOT_FOUND';
      throw dnsErr;
    }
    if (!Array.isArray(records) || !records.length) {
      const emptyErr = createError('آدرس شبکه سرور دانلود دمو یافت نشد.', 400);
      emptyErr.code = 'DEMO_DNS_NOT_FOUND';
      throw emptyErr;
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec?.address)) {
        const ssrfErr = createError('دسترسی به آدرس شبکه غیرمجاز مسدود شد.', 400);
        ssrfErr.code = 'SSRF_PRIVATE_IP_BLOCKED';
        throw ssrfErr;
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
  {
    fetchFn = globalThis.fetch,
    extraHeaders = {},
    validateUrlFn = null,
    skipDnsLookup = false,
    userAgent = 'Valve/Steam HTTP Client 1.0 (730)',
  } = {}
) {
  const validator = typeof validateUrlFn === 'function' ? validateUrlFn : validateDemoDownloadUrl;
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= DEMO_URL_MAX_REDIRECTS; hop++) {
    await validator(currentUrl, { skipDnsLookup });
    const res = await fetchFn(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      signal,
      headers: {
        'User-Agent': userAgent,
        Accept: 'application/octet-stream, application/x-bzip2, application/gzip, */*',
        'Accept-Encoding': 'identity',
        Connection: 'close',
        ...extraHeaders,
      },
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      try { await res.body?.cancel(); } catch {}
      if (!loc || hop >= DEMO_URL_MAX_REDIRECTS) {
        throw createError('تغییر مسیر بیش از حد یا نامعتبر هنگام دانلود دمو.', 502);
      }
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }
    return res;
  }
  throw createError('دریافت فایل دمو از لینک خارجی ناموفق بود.', 502);
}
