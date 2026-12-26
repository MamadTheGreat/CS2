/* CS2 Coach Personal Gemini API Key (BYOK) Encrypted Store (/server/services/byok.js)
 * AES-256-GCM + per-UID AAD binding, masking, secret redaction, 7 bilingual error classes,
 * key health metadata, and safe site-quota recovery metadata.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { SESSION_SECRET } from '../middleware/auth.js';
import { normalizeServerLocale } from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';
import { getUserQuotaSnapshot, syncQuotaRecordByokState } from './quota.js';

const LEGACY_BYOK_STORE_PATH = '/tmp/cs2-coach-byok.json';
const DEFAULT_BYOK_STORE_PATH = path.resolve(
  typeof process?.cwd === 'function' ? process.cwd() : '/tmp',
  '.data',
  'cs2-coach-byok.json'
);
const BYOK_STORE_PATH = String(process.env.BYOK_STORE_PATH || '').trim() || DEFAULT_BYOK_STORE_PATH;
const byokMemoryMap = new Map();
let byokStoreLoaded = false;

export function getByokEncryptionKey() {
  const base = String(process.env.BYOK_ENCRYPTION_SECRET || '').trim() || SESSION_SECRET;
  return crypto.createHash('sha256').update(`cs2-coach-byok-v1:${base}`).digest();
}

export function maskGeminiApiKey(rawKey) {
  const k = String(rawKey || '').trim();
  if (!k) return '';
  if (k.length <= 8) return '••••';
  if (k.length < 14) return `••••${k.slice(-4)}`;
  return `${k.slice(0, 4)}••••${k.slice(-4)}`;
}

export function redactApiKeySecrets(text, explicitSecret = '') {
  let out = String(text || '');
  if (!out) return '';
  const sec = String(explicitSecret || '').trim();
  if (sec && sec.length >= 8) {
    out = out.split(sec).join('[REDACTED_KEY]');
  }
  return out
    .replace(/AQ\.[0-9A-Za-z._-]{10,}/g, 'AQ.••••[REDACTED]')
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, 'AIza••••[REDACTED]')
    .replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]');
}

export function validateGeminiApiKeyFormat(rawKey, locale = 'fa') {
  const isEn = normalizeServerLocale(locale) === 'en';
  const k = String(rawKey || '').trim();
  if (!k) {
    throw createError(
      isEn ? 'Please enter your Gemini API key.' : 'لطفاً کلید Gemini API خود را وارد کنید.',
      400
    );
  }
  if (/[\s\r\n]/.test(k) || !/^[\x21-\x7e]+$/.test(k) || k.length < 20 || k.length > 140) {
    throw createError(
      isEn
        ? 'API key format is invalid. Copy the full key from Google AI Studio without spaces.'
        : 'فرمت کلید نامعتبر است. لطفاً کلید کامل را بدون فاصله از Google AI Studio کپی کنید.',
      400
    );
  }
  if (!/^(?:AQ\.[0-9A-Za-z._-]{16,}|AIza[0-9A-Za-z_-]{16,}|[A-Za-z0-9._-]{24,140})$/.test(k)) {
    throw createError(
      isEn
        ? 'This does not look like a valid Gemini API key (expected a Google AI Studio key starting with AQ. or AIza).'
        : 'این مقدار شبیه یک کلید معتبر Gemini API نیست (کلیدهای Google AI Studio با AQ. یا AIza شروع می‌شوند).',
      400
    );
  }
  return k;
}

export function encryptByokSecret(plaintext, uid) {
  const key = getByokEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(String(uid), 'utf8'));
  const ct = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: ct.toString('base64'),
  };
}

export function decryptByokSecret(envelope, uid) {
  if (!envelope || typeof envelope !== 'object' || !envelope.iv || !envelope.tag || !envelope.ct) {
    return '';
  }
  try {
    const key = getByokEncryptionKey();
    const iv = Buffer.from(String(envelope.iv), 'base64');
    const tag = Buffer.from(String(envelope.tag), 'base64');
    const ct = Buffer.from(String(envelope.ct), 'base64');
    if (iv.length !== 12 || tag.length !== 16 || ct.length === 0) return '';
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(String(uid), 'utf8'));
    decipher.setAuthTag(tag);
    const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
    return pt.toString('utf8');
  } catch {
    return '';
  }
}

export function ensureByokStoreLoaded() {
  if (byokStoreLoaded) return;
  byokStoreLoaded = true;
  try {
    let sourcePath = BYOK_STORE_PATH;
    let migratedFromLegacy = false;
    if (
      !fs.existsSync(sourcePath) &&
      BYOK_STORE_PATH === DEFAULT_BYOK_STORE_PATH &&
      fs.existsSync(LEGACY_BYOK_STORE_PATH)
    ) {
      sourcePath = LEGACY_BYOK_STORE_PATH;
      migratedFromLegacy = true;
    }
    if (!fs.existsSync(sourcePath)) return;
    const raw = fs.readFileSync(sourcePath, 'utf8');
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    for (const [uid, rec] of Object.entries(parsed)) {
      if (!uid || !rec || typeof rec !== 'object' || !rec.enc) continue;
      byokMemoryMap.set(uid, {
        enc: rec.enc,
        maskedKey: typeof rec.maskedKey === 'string' ? rec.maskedKey.slice(0, 24) : '',
        updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : '',
        lastTestedAt: typeof rec.lastTestedAt === 'string' ? rec.lastTestedAt : '',
        lastTestOk: Boolean(rec.lastTestOk),
        lastErrorCode: typeof rec.lastErrorCode === 'string' ? rec.lastErrorCode.slice(0, 48) : '',
        lastErrorAt: typeof rec.lastErrorAt === 'string' ? rec.lastErrorAt : '',
      });
    }
    if (migratedFromLegacy && byokMemoryMap.size > 0) {
      persistByokStoreSafe();
    }
  } catch {
    // Keep memory store functional if encrypted file is absent or unreadable
  }
}

export function persistByokStoreSafe() {
  try {
    const dir = path.dirname(BYOK_STORE_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const out = {};
    for (const [uid, rec] of byokMemoryMap.entries()) {
      if (uid && rec && rec.enc) out[uid] = rec;
    }
    const tmpPath = `${BYOK_STORE_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(out), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, BYOK_STORE_PATH);
    try { fs.chmodSync(BYOK_STORE_PATH, 0o600); } catch {}
  } catch {
    // Non-fatal persistence failure; in-memory state remains authoritative
  }
}

export function syncByokMetaIntoQuotaRecord(uid, active, maskedKey = '') {
  syncQuotaRecordByokState(uid, active, maskedKey);
}

export function getUserByokMeta(uid) {
  ensureByokStoreLoaded();
  const safeUid = String(uid || '').trim().slice(0, 128);
  if (!safeUid) {
    return {
      enabled: false,
      maskedKey: '',
      updatedAt: '',
      lastTestedAt: '',
      lastTestOk: false,
      lastErrorCode: '',
      lastErrorAt: '',
    };
  }
  const rec = byokMemoryMap.get(safeUid);
  if (!rec) {
    syncByokMetaIntoQuotaRecord(safeUid, false, '');
    return {
      enabled: false,
      maskedKey: '',
      updatedAt: '',
      lastTestedAt: '',
      lastTestOk: false,
      lastErrorCode: '',
      lastErrorAt: '',
    };
  }
  const decrypted = decryptByokSecret(rec.enc, safeUid);
  if (!decrypted) {
    byokMemoryMap.delete(safeUid);
    persistByokStoreSafe();
    syncByokMetaIntoQuotaRecord(safeUid, false, '');
    return {
      enabled: false,
      maskedKey: '',
      updatedAt: '',
      lastTestedAt: '',
      lastTestOk: false,
      lastErrorCode: '',
      lastErrorAt: '',
    };
  }
  const maskedKey = rec.maskedKey || maskGeminiApiKey(decrypted);
  syncByokMetaIntoQuotaRecord(safeUid, true, maskedKey);
  return {
    enabled: true,
    maskedKey,
    updatedAt: rec.updatedAt || '',
    lastTestedAt: rec.lastTestedAt || '',
    lastTestOk: Boolean(rec.lastTestOk),
    lastErrorCode: rec.lastErrorCode || '',
    lastErrorAt: rec.lastErrorAt || '',
  };
}

export function recordUserByokError(uid, errorCode = 'BYOK_TEST_FAILED') {
  ensureByokStoreLoaded();
  const safeUid = String(uid || '').trim().slice(0, 128);
  if (!safeUid) return;
  const rec = byokMemoryMap.get(safeUid);
  if (!rec) return;
  rec.lastTestOk = false;
  rec.lastErrorCode = String(errorCode || 'BYOK_TEST_FAILED').slice(0, 48);
  rec.lastErrorAt = new Date().toISOString();
  byokMemoryMap.set(safeUid, rec);
  persistByokStoreSafe();
}

export function clearUserByokError(uid, verifiedAt = new Date().toISOString()) {
  ensureByokStoreLoaded();
  const safeUid = String(uid || '').trim().slice(0, 128);
  if (!safeUid) return;
  const rec = byokMemoryMap.get(safeUid);
  if (!rec) return;
  rec.lastTestOk = true;
  rec.lastTestedAt = verifiedAt;
  rec.lastErrorCode = '';
  rec.lastErrorAt = '';
  byokMemoryMap.set(safeUid, rec);
  persistByokStoreSafe();
}

export function resolveUserByokForKey(uid) {
  ensureByokStoreLoaded();
  const safeUid = String(uid || '').trim().slice(0, 128);
  if (!safeUid) return { active: false, apiKey: '', maskedKey: '' };
  const rec = byokMemoryMap.get(safeUid);
  if (!rec) {
    syncByokMetaIntoQuotaRecord(safeUid, false, '');
    return { active: false, apiKey: '', maskedKey: '' };
  }
  const apiKey = decryptByokSecret(rec.enc, safeUid);
  if (!apiKey) {
    byokMemoryMap.delete(safeUid);
    persistByokStoreSafe();
    syncByokMetaIntoQuotaRecord(safeUid, false, '');
    return { active: false, apiKey: '', maskedKey: '' };
  }
  const maskedKey = rec.maskedKey || maskGeminiApiKey(apiKey);
  syncByokMetaIntoQuotaRecord(safeUid, true, maskedKey);
  return { active: true, apiKey, maskedKey };
}

export function saveUserByokSecret(
  uid,
  rawKey,
  { lastTestOk = true, lastTestedAt = new Date().toISOString() } = {}
) {
  ensureByokStoreLoaded();
  const safeUid = String(uid || '').trim().slice(0, 128);
  if (!safeUid) throw new Error('Missing uid for BYOK key storage');
  const maskedKey = maskGeminiApiKey(rawKey);
  const nowIso = new Date().toISOString();
  const rec = {
    enc: encryptByokSecret(rawKey, safeUid),
    maskedKey,
    updatedAt: nowIso,
    lastTestedAt,
    lastTestOk: Boolean(lastTestOk),
    lastErrorCode: '',
    lastErrorAt: '',
  };
  byokMemoryMap.set(safeUid, rec);
  persistByokStoreSafe();
  syncByokMetaIntoQuotaRecord(safeUid, true, maskedKey);
  return {
    enabled: true,
    maskedKey,
    updatedAt: nowIso,
    lastTestedAt,
    lastTestOk: Boolean(lastTestOk),
    lastErrorCode: '',
    lastErrorAt: '',
  };
}

export function removeUserByokSecret(uid) {
  ensureByokStoreLoaded();
  const safeUid = String(uid || '').trim().slice(0, 128);
  if (!safeUid) {
    return {
      enabled: false,
      maskedKey: '',
      updatedAt: '',
      lastTestedAt: '',
      lastTestOk: false,
      lastErrorCode: '',
      lastErrorAt: '',
    };
  }
  const existed = byokMemoryMap.delete(safeUid);
  if (existed) persistByokStoreSafe();
  syncByokMetaIntoQuotaRecord(safeUid, false, '');
  return {
    enabled: false,
    maskedKey: '',
    updatedAt: '',
    lastTestedAt: '',
    lastTestOk: false,
    lastErrorCode: '',
    lastErrorAt: '',
  };
}

const VAULT_B64_RE = /^[A-Za-z0-9+/=]+$/;

export function validateByokVaultEnvelope(vault) {
  if (!vault || typeof vault !== 'object' || Array.isArray(vault)) return null;
  if (Number(vault.v) !== 1) return null;
  const iv = String(vault.iv || '').trim();
  const tag = String(vault.tag || '').trim();
  const ct = String(vault.ct || '').trim();
  if (
    iv.length < 12 || iv.length > 32 || !VAULT_B64_RE.test(iv) ||
    tag.length < 16 || tag.length > 40 || !VAULT_B64_RE.test(tag) ||
    ct.length < 16 || ct.length > 512 || !VAULT_B64_RE.test(ct)
  ) {
    return null;
  }
  return { v: 1, iv, tag, ct };
}

export function exportEncryptedByokVaultRecord(uid) {
  ensureByokStoreLoaded();
  const safeUid = String(uid || '').trim().slice(0, 128);
  if (!safeUid) return null;
  const rec = byokMemoryMap.get(safeUid);
  if (!rec || !rec.enc) return null;
  const decrypted = decryptByokSecret(rec.enc, safeUid);
  if (!decrypted) return null;
  const enc = validateByokVaultEnvelope({ v: 1, ...rec.enc });
  if (!enc) return null;
  const maskedKey = String(rec.maskedKey || maskGeminiApiKey(decrypted)).slice(0, 24);
  return {
    v: 1,
    iv: enc.iv,
    tag: enc.tag,
    ct: enc.ct,
    maskedKey,
    lastTestOk: Boolean(rec.lastTestOk),
    lastTestedAt: String(rec.lastTestedAt || '').slice(0, 40),
  };
}

export function restoreEncryptedByokVaultRecord(uid, vault) {
  ensureByokStoreLoaded();
  const safeUid = String(uid || '').trim().slice(0, 128);
  if (!safeUid) {
    return { restored: false, meta: getUserByokMeta(safeUid) };
  }
  const existing = byokMemoryMap.get(safeUid);
  if (existing && decryptByokSecret(existing.enc, safeUid)) {
    return { restored: true, alreadyActive: true, meta: getUserByokMeta(safeUid) };
  }
  const env = validateByokVaultEnvelope(vault);
  if (!env) {
    return { restored: false, meta: getUserByokMeta(safeUid) };
  }
  const decrypted = decryptByokSecret(env, safeUid);
  if (!decrypted) {
    return { restored: false, meta: getUserByokMeta(safeUid) };
  }
  try {
    validateGeminiApiKeyFormat(decrypted, 'en');
  } catch {
    return { restored: false, meta: getUserByokMeta(safeUid) };
  }
  const maskedKey = maskGeminiApiKey(decrypted).slice(0, 24);
  const nowIso = new Date().toISOString();
  const lastTestedAt = String(vault?.lastTestedAt || '').trim().slice(0, 40);
  byokMemoryMap.set(safeUid, {
    enc: env,
    maskedKey,
    updatedAt: nowIso,
    lastTestedAt,
    lastTestOk: vault?.lastTestOk !== undefined ? Boolean(vault.lastTestOk) : true,
    lastErrorCode: '',
    lastErrorAt: '',
  });
  persistByokStoreSafe();
  syncByokMetaIntoQuotaRecord(safeUid, true, maskedKey);
  return { restored: true, alreadyActive: false, meta: getUserByokMeta(safeUid) };
}

export function extractGeminiErrorInfo(err, explicitSecret = '') {
  const status = Number(
    err?.status ||
    err?.statusCode ||
    err?.cause?.statusCode ||
    err?.cause?.status ||
    err?.code ||
    0
  );
  const rawBodyCandidates = [err?.body, err?.cause?.body, err?.error, err?.cause?.error];
  let googleStatus = '';
  let googleReason = '';
  let googleMessage = '';
  for (const cand of rawBodyCandidates) {
    if (!cand) continue;
    let parsed = null;
    if (typeof cand === 'string') {
      try {
        parsed = JSON.parse(cand);
      } catch {
        if (!googleMessage) googleMessage = cand;
      }
    } else if (typeof cand === 'object') {
      parsed = cand;
    }
    if (parsed) {
      const root = Array.isArray(parsed) ? parsed[0] : parsed;
      const errObj = root?.error && typeof root.error === 'object' ? root.error : root;
      if (!googleStatus && typeof errObj?.status === 'string') googleStatus = errObj.status;
      if (!googleMessage && typeof errObj?.message === 'string') googleMessage = errObj.message;
      const details = Array.isArray(errObj?.details) ? errObj.details : [];
      for (const d of details) {
        if (!googleReason && typeof d?.reason === 'string') googleReason = d.reason;
        if (!googleMessage && typeof d?.message === 'string') googleMessage = d.message;
      }
    }
  }
  const combinedRaw = [
    err?.message || '',
    err?.cause?.message || '',
    googleStatus,
    googleReason,
    googleMessage,
  ].filter(Boolean).join(' | ');
  return {
    status: Number.isFinite(status) ? status : 0,
    googleStatus: redactApiKeySecrets(googleStatus, explicitSecret),
    googleReason: redactApiKeySecrets(googleReason, explicitSecret),
    googleMessage: redactApiKeySecrets(googleMessage || err?.message || '', explicitSecret),
    combined: redactApiKeySecrets(combinedRaw, explicitSecret),
  };
}

export function mapByokUpstreamError(err, locale = 'fa', rawKey = '') {
  const isEn = normalizeServerLocale(locale) === 'en';
  const info = extractGeminiErrorInfo(err, rawKey);
  const safeMsg = info.combined;
  const status = info.status;
  console.warn(
    `[byok] upstream error status=${status || 0} gStatus=${info.googleStatus || '-'} reason=${info.googleReason || '-'} msg=${info.googleMessage.slice(0, 180)}`
  );
  let out;
  if (/location is not supported|FAILED_PRECONDITION|region|country/i.test(safeMsg)) {
    out = createError(
      isEn
        ? 'Gemini API reported a regional restriction for this key or network. You can switch to the site daily quota if available.'
        : 'سرویس Gemini برای این کلید یا موقعیت شبکه محدودیت منطقه‌ای گزارش کرد. در صورت موجود بودن سهمیهٔ سایت می‌توانید از آن استفاده کنید.',
      403
    );
    out.code = 'BYOK_REGION_BLOCKED';
  } else if (/API_KEY_INVALID|API key not valid|invalid api key/i.test(safeMsg)) {
    out = createError(
      isEn
        ? 'This Gemini API key was rejected by Google as invalid. Double-check the key copied from Google AI Studio.'
        : 'کلید Gemini API توسط گوگل نامعتبر تشخیص داده شد. لطفاً کلید کپی‌شده از Google AI Studio را دوباره بررسی کنید.',
      400
    );
    out.code = 'BYOK_INVALID_KEY';
  } else if (/INVALID_ARGUMENT/i.test(safeMsg) || status === 400) {
    out = createError(
      isEn
        ? 'Gemini API rejected the request format (not an API key error). Please try again or switch to the site daily quota.'
        : 'درخواست ارسالی توسط Gemini API رد شد (این خطا مربوط به نامعتبر بودن کلید نیست). لطفاً دوباره تلاش کنید یا از سهمیهٔ روزانهٔ سایت استفاده کنید.',
      400
    );
    out.code = 'BYOK_INVALID_REQUEST';
  } else if (/PERMISSION_DENIED/i.test(safeMsg) || status === 403) {
    out = createError(
      isEn
        ? 'This API key does not have permission for Gemini API. Ensure the key is active in Google AI Studio.'
        : 'این کلید مجوز دسترسی به Gemini API را ندارد. فعال بودن کلید را در Google AI Studio بررسی کنید.',
      403
    );
    out.code = 'BYOK_PERMISSION_DENIED';
  } else if (/RESOURCE_EXHAUSTED|quota|rate limit/i.test(safeMsg) || status === 429) {
    out = createError(
      isEn
        ? 'Your personal Gemini API key has hit its quota or rate limit in Google AI Studio. You can wait or switch to the site daily quota.'
        : 'سهمیه یا محدودیت نرخ کلید شخصی Gemini شما در Google AI Studio پر شده است. می‌توانید منتظر بمانید یا از سهمیهٔ روزانهٔ سایت استفاده کنید.',
      429
    );
    out.code = 'BYOK_QUOTA_EXCEEDED';
  } else if (/NOT_FOUND|model.*not found/i.test(safeMsg) || status === 404) {
    out = createError(
      isEn
        ? 'The requested Gemini model is unavailable for this personal API key.'
        : 'مدل درخواستی Gemini برای این کلید شخصی در دسترس نیست.',
      404
    );
    out.code = 'BYOK_MODEL_UNAVAILABLE';
  } else if (/timeout|timed out|ETIMEDOUT|ECONNRESET|ENOTFOUND|fetch failed/i.test(safeMsg) || status === 503 || status === 504) {
    out = createError(
      isEn
        ? 'Connection to Gemini API with your personal key timed out. Try again or use the site daily quota.'
        : 'اتصال به Gemini API با کلید شخصی با وقفه مواجه شد. دوباره تلاش کنید یا از سهمیهٔ روزانهٔ سایت استفاده کنید.',
      503
    );
    out.code = 'BYOK_TIMEOUT';
  } else {
    out = createError(
      isEn
        ? 'Could not complete the request with your personal Gemini API key. Check your key or use the site daily quota.'
        : 'انجام درخواست با کلید شخصی Gemini ممکن نشد. کلید خود را بررسی کنید یا از سهمیهٔ روزانهٔ سایت استفاده کنید.',
      502
    );
    out.code = 'BYOK_TEST_FAILED';
  }
  out.isMappedGeminiError = true;
  out.byokError = true;
  return out;
}

export function attachByokRecoveryMeta(err, { uid = '', kind = 'aiChats', maskedKey = '', isAdminBypass = false } = {}) {
  if (!err || !err.byokError) return err;
  const safeKind = ['aiChats', 'aiAnalyses'].includes(kind) ? kind : 'aiChats';
  const siteQuota = getUserQuotaSnapshot({ uid, byokActive: false, isAdminBypass, ignoreSavedByok: true });
  const siteRemaining = siteQuota?.remaining?.[safeKind];
  const canFallbackToSiteQuota = Boolean(isAdminBypass || (typeof siteRemaining === 'number' && siteRemaining > 0));
  err.byokRecovery = {
    kind: safeKind,
    maskedKey: String(maskedKey || ''),
    canFallbackToSiteQuota,
    siteQuotaRemaining: isAdminBypass ? null : (typeof siteRemaining === 'number' ? siteRemaining : 0),
    siteQuotaLimit: siteQuota?.limits?.[safeKind] ?? null,
    resetAtUtc: siteQuota?.resetAtUtc || '',
    recommendedAction: canFallbackToSiteQuota ? 'fallback_site_quota' : 'manage_key',
  };
  return err;
}
