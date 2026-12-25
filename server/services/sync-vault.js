/* CS2 Coach Auto-Sync Encrypted Vault (/server/services/sync-vault.js)
 * Encrypts per-user Steam Match History Authentication Code (steamAuthCode),
 * latest Match Sharing Code (lastShareCode), SteamID64, and FACEIT player link
 * using AES-256-GCM with per-UID AAD binding (cs2-sync-vault-v1:<uid>).
 * Zero plaintext secrets are ever exposed in public metadata, Firestore envelopes,
 * client storage, or error logs.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { SESSION_SECRET } from '../middleware/auth.js';
import { normalizeServerLocale } from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';

export const SYNC_VAULT_VERSION = 1;
export const SYNC_VAULT_VALID_STATUSES = Object.freeze([
  'idle',
  'synced',
  'up_to_date',
  'demo_expired',
  'auth_error',
  'error',
]);

const VAULT_UID_RE = /^[a-zA-Z0-9_:-]{6,128}$/;
const VAULT_B64_RE = /^[A-Za-z0-9+/=]+$/;
const STEAM_ID64_RE = /^7656119[0-9]{10}$/;
// Valve CS2 Steam Authentication Codes look like XXXX-XXXXX-XXXX (uppercase alphanumeric groups with hyphens)
const STEAM_AUTH_CODE_RE = /^[A-Z0-9]{3,8}(?:-[A-Z0-9]{3,8}){1,4}$/;
// Valve CS2 Match Sharing Codes look like CSGO-xxxxx-xxxxx-xxxxx-xxxxx-xxxxx (case-sensitive Base57)
const MATCH_SHARE_CODE_RE = /^CSGO(?:-[A-Za-z0-9]{5}){5}$/;
const ISO_TS_RE = /^[0-9T:+.Z-]+$/;
const VALID_STATUS_SET = new Set(SYNC_VAULT_VALID_STATUSES);

const syncVaultMemoryMap = new Map();
let syncVaultStoreLoaded = false;
let syncVaultLoadedPath = '';

export function resolveSyncVaultStorePath() {
  const override = String(process.env.SYNC_VAULT_STORE_PATH || '').trim();
  if (override) return override;
  const baseDir = typeof process?.cwd === 'function' ? process.cwd() : '/tmp';
  return path.resolve(baseDir, '.data', 'cs2-coach-sync-vault.json');
}

export function normalizeSyncVaultUid(uid) {
  const safe = String(uid || '').trim();
  if (!safe || !VAULT_UID_RE.test(safe)) return '';
  return safe;
}

export function getSyncVaultEncryptionKey() {
  const base =
    String(
      process.env.SYNC_VAULT_SECRET ||
        process.env.USER_VAULT_SECRET ||
        process.env.BYOK_ENCRYPTION_SECRET ||
        ''
    ).trim() || SESSION_SECRET;
  return crypto.createHash('sha256').update(`cs2-coach-sync-vault-v1:${base}`).digest();
}

function buildSyncVaultAad(uid) {
  const safeUid = normalizeSyncVaultUid(uid);
  if (!safeUid) throw new Error('Valid uid is required for sync vault AAD');
  return Buffer.from(`cs2-sync-vault-v1:${safeUid}`, 'utf8');
}

export function maskSteamAuthCode(rawCode) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return '';
  if (code.length < 6) return '••••';
  return `••••-••••-${code.slice(-4)}`.slice(0, 24);
}

export function redactSyncSecrets(text, explicitSecret = '') {
  let out = String(text || '');
  if (!out) return '';
  const sec = String(explicitSecret || '').trim();
  if (sec && sec.length >= 6) {
    out = out.split(sec).join('[REDACTED_AUTH_CODE]');
  }
  return out
    .replace(/([?&](?:steamidkey|key)=)[^&\s"']+/gi, '$1[REDACTED]')
    .replace(/\b[A-Z0-9]{4}-[A-Z0-9]{5}-[A-Z0-9]{4}\b/g, '••••-••••-[REDACTED]');
}

export function validateSteamAuthCode(rawCode, locale = 'fa') {
  const isEn = normalizeServerLocale(locale) === 'en';
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) {
    throw createError(
      isEn
        ? 'Please enter your CS2 Steam Authentication Code.'
        : 'لطفاً کد احراز هویت تاریخچهٔ بازی (Steam Authentication Code) را وارد کنید.',
      400
    );
  }
  if (/[\s\r\n]/.test(code) || code.length < 8 || code.length > 32 || !STEAM_AUTH_CODE_RE.test(code)) {
    throw createError(
      isEn
        ? 'Invalid Steam Authentication Code format (expected hyphenated alphanumeric code like XXXX-XXXXX-XXXX).'
        : 'فرمت کد احراز هویت استیم نامعتبر است (قالب استاندارد شبیه XXXX-XXXXX-XXXX بدون فاصله انتظار می‌رود).',
      400
    );
  }
  return code;
}

export function validateMatchShareCode(rawCode, locale = 'fa') {
  const isEn = normalizeServerLocale(locale) === 'en';
  const code = String(rawCode || '').trim();
  if (!code) {
    throw createError(
      isEn
        ? 'Please enter a valid CS2 Match Sharing Code (CSGO-...).'
        : 'لطفاً یک کد اشتراک‌گذاری مچ CS2 معتبر (با پیشوند CSGO-) وارد کنید.',
      400
    );
  }
  if (/[\s\r\n]/.test(code) || !MATCH_SHARE_CODE_RE.test(code)) {
    throw createError(
      isEn
        ? 'Invalid Match Sharing Code format (expected CSGO-xxxxx-xxxxx-xxxxx-xxxxx-xxxxx).'
        : 'فرمت Match Sharing Code نامعتبر است (قالب استاندارد CSGO-xxxxx-xxxxx-xxxxx-xxxxx-xxxxx انتظار می‌رود).',
      400
    );
  }
  return code;
}

export function validateSyncSteamId64(rawSteamId64, locale = 'fa') {
  const isEn = normalizeServerLocale(locale) === 'en';
  const sid = String(rawSteamId64 || '').trim();
  if (!sid) return '';
  if (!STEAM_ID64_RE.test(sid)) {
    throw createError(
      isEn
        ? 'Invalid SteamID64 format (must be a 17-digit ID starting with 7656119).'
        : 'فرمت SteamID64 نامعتبر است (باید شناسهٔ ۱۷رقمی با پیشوند 7656119 باشد).',
      400
    );
  }
  return sid;
}

function normalizeSyncStatus(rawStatus) {
  const s = String(rawStatus || '').trim();
  return VALID_STATUS_SET.has(s) ? s : 'idle';
}

function normalizeIsoTs(rawTs) {
  const s = String(rawTs || '').trim().slice(0, 40);
  if (!s) return '';
  return ISO_TS_RE.test(s) ? s : '';
}

function sanitizeDecryptedPayload(rawPayload) {
  if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
    return null;
  }
  const steamAuthCodeRaw = String(rawPayload.steamAuthCode || '').trim().toUpperCase();
  const lastShareCodeRaw = String(rawPayload.lastShareCode || '').trim();
  const steamId64Raw = String(rawPayload.steamId64 || '').trim();
  const faceitPlayerId = String(rawPayload.faceitPlayerId || '').trim().slice(0, 80);
  const faceitNickname = String(rawPayload.faceitNickname || '').trim().slice(0, 64);

  if (steamAuthCodeRaw && !STEAM_AUTH_CODE_RE.test(steamAuthCodeRaw)) return null;
  if (lastShareCodeRaw && !MATCH_SHARE_CODE_RE.test(lastShareCodeRaw)) return null;
  if (steamId64Raw && !STEAM_ID64_RE.test(steamId64Raw)) return null;

  return {
    steamAuthCode: steamAuthCodeRaw,
    lastShareCode: lastShareCodeRaw,
    steamId64: steamId64Raw,
    faceitPlayerId,
    faceitNickname,
  };
}

export function encryptSyncVaultSecret(payload, uid) {
  const safeUid = normalizeSyncVaultUid(uid);
  if (!safeUid) {
    throw new Error('Valid uid is required to encrypt sync vault payload');
  }
  const normalized = sanitizeDecryptedPayload(
    typeof payload === 'string' ? { steamAuthCode: payload } : payload
  );
  if (!normalized) {
    throw new Error('Invalid sync vault payload');
  }
  const key = getSyncVaultEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(buildSyncVaultAad(safeUid));
  const plaintext = JSON.stringify(normalized);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: SYNC_VAULT_VERSION,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: ct.toString('base64'),
  };
}

export function decryptSyncVaultSecret(envelope, uid) {
  const safeUid = normalizeSyncVaultUid(uid);
  if (!safeUid || !envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
    return null;
  }
  if (Number(envelope.v) !== SYNC_VAULT_VERSION) return null;
  if (!envelope.iv || !envelope.tag || !envelope.ct) return null;
  try {
    const key = getSyncVaultEncryptionKey();
    const iv = Buffer.from(String(envelope.iv), 'base64');
    const tag = Buffer.from(String(envelope.tag), 'base64');
    const ct = Buffer.from(String(envelope.ct), 'base64');
    if (iv.length !== 12 || tag.length !== 16 || ct.length === 0) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(buildSyncVaultAad(safeUid));
    decipher.setAuthTag(tag);
    const pt = Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(pt);
    return sanitizeDecryptedPayload(parsed);
  } catch {
    return null;
  }
}

export function validateSyncVaultEnvelope(vault) {
  if (!vault || typeof vault !== 'object' || Array.isArray(vault)) return null;
  if (Number(vault.v) !== SYNC_VAULT_VERSION) return null;
  const iv = String(vault.iv || '').trim();
  const tag = String(vault.tag || '').trim();
  const ct = String(vault.ct || '').trim();
  if (
    iv.length < 12 ||
    iv.length > 32 ||
    !VAULT_B64_RE.test(iv) ||
    tag.length < 16 ||
    tag.length > 40 ||
    !VAULT_B64_RE.test(tag) ||
    ct.length < 16 ||
    ct.length > 1024 ||
    !VAULT_B64_RE.test(ct)
  ) {
    return null;
  }
  return { v: SYNC_VAULT_VERSION, iv, tag, ct };
}

function emptySyncMeta() {
  return {
    enabled: false,
    hasAuthCode: false,
    maskedAuthCode: '',
    hasShareCode: false,
    lastShareCode: '',
    steamId64: '',
    faceitLinked: false,
    faceitPlayerId: '',
    faceitNickname: '',
    lastSyncStatus: 'idle',
    lastSyncAt: '',
    lastErrorCode: '',
    updatedAt: '',
  };
}

function ensureSyncVaultStoreLoaded() {
  const storePath = resolveSyncVaultStorePath();
  if (syncVaultStoreLoaded && syncVaultLoadedPath === storePath) return;
  syncVaultMemoryMap.clear();
  syncVaultStoreLoaded = true;
  syncVaultLoadedPath = storePath;
  try {
    if (!fs.existsSync(storePath)) return;
    const raw = fs.readFileSync(storePath, 'utf8');
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    for (const [uid, rec] of Object.entries(parsed)) {
      const safeUid = normalizeSyncVaultUid(uid);
      if (!safeUid || !rec || typeof rec !== 'object' || !rec.enc) continue;
      const env = validateSyncVaultEnvelope(rec.enc);
      if (!env) continue;
      syncVaultMemoryMap.set(safeUid, {
        enc: env,
        maskedAuthCode: typeof rec.maskedAuthCode === 'string' ? rec.maskedAuthCode.slice(0, 24) : '',
        hasAuthCode: Boolean(rec.hasAuthCode),
        hasShareCode: Boolean(rec.hasShareCode),
        steamId64: STEAM_ID64_RE.test(String(rec.steamId64 || '')) ? String(rec.steamId64) : '',
        faceitLinked: Boolean(rec.faceitLinked),
        lastSyncStatus: normalizeSyncStatus(rec.lastSyncStatus),
        lastSyncAt: normalizeIsoTs(rec.lastSyncAt),
        lastErrorCode: typeof rec.lastErrorCode === 'string' ? rec.lastErrorCode.slice(0, 48) : '',
        updatedAt: normalizeIsoTs(rec.updatedAt),
      });
    }
  } catch {
    // Keep memory store functional if encrypted file is absent or unreadable
  }
}

function persistSyncVaultStoreSafe() {
  const storePath = resolveSyncVaultStorePath();
  try {
    const dir = path.dirname(storePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    const out = {};
    for (const [uid, rec] of syncVaultMemoryMap.entries()) {
      if (uid && rec && rec.enc) out[uid] = rec;
    }
    const tmpPath = `${storePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(out), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, storePath);
    try {
      fs.chmodSync(storePath, 0o600);
    } catch {}
  } catch {
    // Non-fatal persistence failure; in-memory state remains authoritative
  }
}

function buildMetaFromDecrypted(rec, decrypted) {
  const hasAuthCode = Boolean(decrypted.steamAuthCode);
  const hasShareCode = Boolean(decrypted.lastShareCode);
  const steamId64 = decrypted.steamId64 || rec.steamId64 || '';
  const faceitLinked = Boolean(decrypted.faceitPlayerId);
  return {
    enabled: Boolean(hasAuthCode || hasShareCode || faceitLinked || steamId64),
    hasAuthCode,
    maskedAuthCode: hasAuthCode ? maskSteamAuthCode(decrypted.steamAuthCode) : '',
    hasShareCode,
    lastShareCode: decrypted.lastShareCode || '',
    steamId64,
    faceitLinked,
    faceitPlayerId: decrypted.faceitPlayerId || '',
    faceitNickname: decrypted.faceitNickname || '',
    lastSyncStatus: normalizeSyncStatus(rec.lastSyncStatus),
    lastSyncAt: normalizeIsoTs(rec.lastSyncAt),
    lastErrorCode: String(rec.lastErrorCode || '').slice(0, 48),
    updatedAt: normalizeIsoTs(rec.updatedAt),
  };
}

export function getUserSyncVaultMeta(uid) {
  ensureSyncVaultStoreLoaded();
  const safeUid = normalizeSyncVaultUid(uid);
  if (!safeUid) return emptySyncMeta();
  const rec = syncVaultMemoryMap.get(safeUid);
  if (!rec) return emptySyncMeta();
  const decrypted = decryptSyncVaultSecret(rec.enc, safeUid);
  if (!decrypted) {
    syncVaultMemoryMap.delete(safeUid);
    persistSyncVaultStoreSafe();
    return emptySyncMeta();
  }
  return buildMetaFromDecrypted(rec, decrypted);
}

/**
 * Server-only internal credential resolver. Never serialize the return value to HTTP responses.
 */
export function resolveUserSyncCredentials(uid) {
  ensureSyncVaultStoreLoaded();
  const safeUid = normalizeSyncVaultUid(uid);
  if (!safeUid) {
    return {
      active: false,
      uid: '',
      steamAuthCode: '',
      lastShareCode: '',
      steamId64: '',
      faceitPlayerId: '',
      faceitNickname: '',
      lastSyncStatus: 'idle',
      lastSyncAt: '',
    };
  }
  const rec = syncVaultMemoryMap.get(safeUid);
  if (!rec) {
    return {
      active: false,
      uid: safeUid,
      steamAuthCode: '',
      lastShareCode: '',
      steamId64: '',
      faceitPlayerId: '',
      faceitNickname: '',
      lastSyncStatus: 'idle',
      lastSyncAt: '',
    };
  }
  const decrypted = decryptSyncVaultSecret(rec.enc, safeUid);
  if (!decrypted) {
    syncVaultMemoryMap.delete(safeUid);
    persistSyncVaultStoreSafe();
    return {
      active: false,
      uid: safeUid,
      steamAuthCode: '',
      lastShareCode: '',
      steamId64: '',
      faceitPlayerId: '',
      faceitNickname: '',
      lastSyncStatus: 'idle',
      lastSyncAt: '',
    };
  }
  return {
    active: Boolean(decrypted.steamAuthCode || decrypted.lastShareCode || decrypted.faceitPlayerId),
    uid: safeUid,
    steamAuthCode: decrypted.steamAuthCode,
    lastShareCode: decrypted.lastShareCode,
    steamId64: decrypted.steamId64 || rec.steamId64 || '',
    faceitPlayerId: decrypted.faceitPlayerId,
    faceitNickname: decrypted.faceitNickname,
    lastSyncStatus: normalizeSyncStatus(rec.lastSyncStatus),
    lastSyncAt: normalizeIsoTs(rec.lastSyncAt),
  };
}

export function saveUserSyncCredentials(uid, patch = {}, { locale = 'fa' } = {}) {
  ensureSyncVaultStoreLoaded();
  const safeUid = normalizeSyncVaultUid(uid);
  if (!safeUid) {
    throw createError('Valid authenticated uid is required for sync vault storage.', 401);
  }
  const existingRec = syncVaultMemoryMap.get(safeUid);
  const existingDecrypted = existingRec ? decryptSyncVaultSecret(existingRec.enc, safeUid) : null;
  const basePayload = existingDecrypted || {
    steamAuthCode: '',
    lastShareCode: '',
    steamId64: '',
    faceitPlayerId: '',
    faceitNickname: '',
  };

  const nextPayload = { ...basePayload };
  const body = patch && typeof patch === 'object' ? patch : {};

  if (Object.prototype.hasOwnProperty.call(body, 'steamAuthCode')) {
    if (body.steamAuthCode === null || body.steamAuthCode === '') {
      nextPayload.steamAuthCode = '';
    } else {
      nextPayload.steamAuthCode = validateSteamAuthCode(body.steamAuthCode, locale);
    }
  }
  if (Object.prototype.hasOwnProperty.call(body, 'lastShareCode')) {
    if (body.lastShareCode === null || body.lastShareCode === '') {
      nextPayload.lastShareCode = '';
    } else {
      nextPayload.lastShareCode = validateMatchShareCode(body.lastShareCode, locale);
    }
  }
  if (Object.prototype.hasOwnProperty.call(body, 'steamId64')) {
    nextPayload.steamId64 = validateSyncSteamId64(body.steamId64, locale);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'faceitPlayerId')) {
    nextPayload.faceitPlayerId = String(body.faceitPlayerId || '').trim().slice(0, 80);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'faceitNickname')) {
    nextPayload.faceitNickname = String(body.faceitNickname || '').trim().slice(0, 64);
  }

  const nowIso = new Date().toISOString();
  const enc = encryptSyncVaultSecret(nextPayload, safeUid);
  const maskedAuthCode = maskSteamAuthCode(nextPayload.steamAuthCode);
  const hasAuthCode = Boolean(nextPayload.steamAuthCode);
  const hasShareCode = Boolean(nextPayload.lastShareCode);
  const faceitLinked = Boolean(nextPayload.faceitPlayerId);
  const nextStatus = Object.prototype.hasOwnProperty.call(body, 'lastSyncStatus')
    ? normalizeSyncStatus(body.lastSyncStatus)
    : normalizeSyncStatus(existingRec?.lastSyncStatus);
  const nextSyncAt = Object.prototype.hasOwnProperty.call(body, 'lastSyncAt')
    ? normalizeIsoTs(body.lastSyncAt)
    : normalizeIsoTs(existingRec?.lastSyncAt);
  const nextErrorCode = Object.prototype.hasOwnProperty.call(body, 'lastErrorCode')
    ? String(body.lastErrorCode || '').trim().slice(0, 48)
    : String(existingRec?.lastErrorCode || '').slice(0, 48);

  const storedRec = {
    enc,
    maskedAuthCode,
    hasAuthCode,
    hasShareCode,
    steamId64: nextPayload.steamId64,
    faceitLinked,
    lastSyncStatus: nextStatus,
    lastSyncAt: nextSyncAt,
    lastErrorCode: nextErrorCode,
    updatedAt: nowIso,
  };
  syncVaultMemoryMap.set(safeUid, storedRec);
  persistSyncVaultStoreSafe();

  return {
    meta: buildMetaFromDecrypted(storedRec, nextPayload),
    syncVault: exportEncryptedSyncVaultRecord(safeUid),
  };
}

export function updateSyncVaultShareState(uid, patch = {}, { locale = 'fa' } = {}) {
  const safePatch = {};
  if (Object.prototype.hasOwnProperty.call(patch, 'lastShareCode')) {
    safePatch.lastShareCode = patch.lastShareCode;
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'lastSyncStatus')) {
    safePatch.lastSyncStatus = patch.lastSyncStatus;
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'lastSyncAt')) {
    safePatch.lastSyncAt = patch.lastSyncAt;
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'lastErrorCode')) {
    safePatch.lastErrorCode = patch.lastErrorCode;
  }
  return saveUserSyncCredentials(uid, safePatch, { locale });
}

export function removeUserSyncCredentials(uid) {
  ensureSyncVaultStoreLoaded();
  const safeUid = normalizeSyncVaultUid(uid);
  if (!safeUid) return emptySyncMeta();
  const existed = syncVaultMemoryMap.delete(safeUid);
  if (existed) persistSyncVaultStoreSafe();
  return emptySyncMeta();
}

export function exportEncryptedSyncVaultRecord(uid) {
  ensureSyncVaultStoreLoaded();
  const safeUid = normalizeSyncVaultUid(uid);
  if (!safeUid) return null;
  const rec = syncVaultMemoryMap.get(safeUid);
  if (!rec || !rec.enc) return null;
  const decrypted = decryptSyncVaultSecret(rec.enc, safeUid);
  if (!decrypted) return null;
  const env = validateSyncVaultEnvelope(rec.enc);
  if (!env) return null;
  return {
    v: SYNC_VAULT_VERSION,
    iv: env.iv,
    tag: env.tag,
    ct: env.ct,
    maskedAuthCode: maskSteamAuthCode(decrypted.steamAuthCode),
    hasAuthCode: Boolean(decrypted.steamAuthCode),
    hasShareCode: Boolean(decrypted.lastShareCode),
    steamId64: decrypted.steamId64 || '',
    faceitLinked: Boolean(decrypted.faceitPlayerId),
    lastSyncStatus: normalizeSyncStatus(rec.lastSyncStatus),
    lastSyncAt: normalizeIsoTs(rec.lastSyncAt),
  };
}

export function restoreEncryptedSyncVaultRecord(uid, vault) {
  ensureSyncVaultStoreLoaded();
  const safeUid = normalizeSyncVaultUid(uid);
  if (!safeUid) {
    return { restored: false, alreadyActive: false, meta: emptySyncMeta() };
  }
  const existing = syncVaultMemoryMap.get(safeUid);
  if (existing && decryptSyncVaultSecret(existing.enc, safeUid)) {
    return { restored: true, alreadyActive: true, meta: getUserSyncVaultMeta(safeUid) };
  }
  const env = validateSyncVaultEnvelope(vault);
  if (!env) {
    return { restored: false, alreadyActive: false, meta: getUserSyncVaultMeta(safeUid) };
  }
  const decrypted = decryptSyncVaultSecret(env, safeUid);
  if (!decrypted) {
    return { restored: false, alreadyActive: false, meta: getUserSyncVaultMeta(safeUid) };
  }
  const nowIso = new Date().toISOString();
  const storedRec = {
    enc: env,
    maskedAuthCode: maskSteamAuthCode(decrypted.steamAuthCode),
    hasAuthCode: Boolean(decrypted.steamAuthCode),
    hasShareCode: Boolean(decrypted.lastShareCode),
    steamId64: decrypted.steamId64 || '',
    faceitLinked: Boolean(decrypted.faceitPlayerId),
    lastSyncStatus: normalizeSyncStatus(vault?.lastSyncStatus),
    lastSyncAt: normalizeIsoTs(vault?.lastSyncAt),
    lastErrorCode: '',
    updatedAt: nowIso,
  };
  syncVaultMemoryMap.set(safeUid, storedRec);
  persistSyncVaultStoreSafe();
  return {
    restored: true,
    alreadyActive: false,
    meta: buildMetaFromDecrypted(storedRec, decrypted),
  };
}

export function listActiveSyncVaultUserUids() {
  ensureSyncVaultStoreLoaded();
  const out = [];
  for (const [uid, rec] of syncVaultMemoryMap.entries()) {
    if (!uid || !rec || !rec.enc) continue;
    if (rec.hasAuthCode || rec.hasShareCode || rec.faceitLinked) {
      out.push(uid);
    }
  }
  return out;
}

export function resetSyncVaultCacheForTest() {
  syncVaultMemoryMap.clear();
  syncVaultStoreLoaded = false;
  syncVaultLoadedPath = '';
}
