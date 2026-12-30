/* CS2 Coach Encrypted Per-User Vault on Admin Google Drive (/server/services/user-vault.js)
 * Encrypts per-user persistent settings (SteamID64, personal Gemini API key, personal Drive folder ID)
 * using AES-256-GCM with per-UID AAD binding and stores only opaque ciphertext envelopes in Admin's
 * configured Google Drive folder (cs2-coach-user-vaults.enc.json).
 * Falls back to .data/cs2-coach-user-vaults.enc.json (0600) only when service-account Drive is unconfigured.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  DRIVE_AUDIT_FOLDER_ID,
  DRIVE_DEMO_FOLDER_ID,
  DRIVE_FOLDER_ID,
  DRIVE_FILES_URL,
  DRIVE_UPLOAD_URL,
  SPREADSHEET_ID,
} from '../config/env.js';
import { SESSION_SECRET } from '../middleware/auth.js';
import { createError } from '../middleware/security-headers.js';
import {
  clean,
  escapeDriveQueryValue,
  getServiceAccessToken,
  getSpreadsheetMeta,
  googleApiFetch,
  parseSheetRows,
  sheetsFetch,
  uploadJsonToDrive,
} from './sheets-store.js';
import {
  resolveUserByokForKey,
  saveUserByokSecret,
  validateGeminiApiKeyFormat,
} from './byok.js';

const VAULT_DRIVE_FILE_NAME = 'cs2-coach-user-vaults.enc.json';
const VAULT_SHEET_TAB = 'UserVaults';
const VAULT_SHEET_HEADERS = ['slotKey', 'envelopeJson', 'updatedAt'];
const VAULT_LOCAL_PATH =
  String(process.env.USER_VAULT_STORE_PATH || '').trim() ||
  path.resolve(typeof process?.cwd === 'function' ? process.cwd() : '/tmp', '.data', VAULT_DRIVE_FILE_NAME);
const VAULT_CACHE_TTL_MS = 30_000;
const VAULT_READ_TIMEOUT_MS = 6_000;
const STEAM_ID64_RE = /^7656119[0-9]{10}$/;
const DRIVE_FOLDER_ID_RE = /^[A-Za-z0-9_-]{4,128}$/;

let cachedDoc = null;
let cachedDriveFileId = '';
let cachedAt = 0;
let cachedStorage = 'none';
let driveCreateDenied = false;
let vaultSheetReady = false;
let writeQueue = Promise.resolve();

function isServiceAccountDriveQuotaError(err) {
  const status = Number(err?.status || err?.httpStatus || 0);
  const reason = String(err?.driveReason || '');
  const msg = String(err?.message || err?.rawDetail || '');
  return (
    /Service Accounts do not have storage quota|storageQuotaExceeded|insufficientPermissions|insufficientFilePermissions/i.test(msg) ||
    /storageQuotaExceeded|insufficientPermissions|insufficientFilePermissions/i.test(reason) ||
    status === 403
  );
}

async function ensureUserVaultSheetReady(token) {
  if (!token || !SPREADSHEET_ID) return { ready: false, sheetId: null };
  const meta = await getSpreadsheetMeta(token);
  const existing = (meta.sheets || []).find((s) => s.properties?.title === VAULT_SHEET_TAB);
  let sheetId = existing?.properties?.sheetId ?? null;
  if (sheetId === null) {
    const added = await sheetsFetch(token, ':batchUpdate', {
      method: 'POST',
      body: JSON.stringify({
        requests: [{ addSheet: { properties: { title: VAULT_SHEET_TAB } } }],
      }),
    });
    sheetId = added?.replies?.[0]?.addSheet?.properties?.sheetId ?? null;
  }
  if (!vaultSheetReady) {
    const headerRes = await sheetsFetch(token, `/values/${encodeURIComponent(`${VAULT_SHEET_TAB}!A1:C1`)}`);
    const firstRow = Array.isArray(headerRes?.values?.[0]) ? headerRes.values[0] : [];
    if (!firstRow.length || String(firstRow[0] || '') !== VAULT_SHEET_HEADERS[0]) {
      await sheetsFetch(token, `/values/${encodeURIComponent(`${VAULT_SHEET_TAB}!A1:C1`)}?valueInputOption=RAW`, {
        method: 'PUT',
        body: JSON.stringify({ values: [VAULT_SHEET_HEADERS] }),
      });
    }
    vaultSheetReady = true;
  }
  return { ready: true, sheetId };
}

async function loadVaultEntriesFromAdminSheet(token) {
  if (!token || !SPREADSHEET_ID) return null;
  const meta = await getSpreadsheetMeta(token);
  const exists = (meta.sheets || []).some((s) => s.properties?.title === VAULT_SHEET_TAB);
  if (!exists) return emptyVaultDoc();
  const res = await sheetsFetch(token, `/values/${encodeURIComponent(`${VAULT_SHEET_TAB}!A:C`)}`);
  const rows = parseSheetRows(res?.values || []);
  const entries = {};
  let latestUpdated = '';
  for (const r of rows) {
    const slotKey = String(r.slotKey || '').trim();
    const rawEnv = String(r.envelopeJson || '').trim();
    if (!slotKey || !rawEnv) continue;
    try {
      const env = JSON.parse(rawEnv);
      if (env && typeof env === 'object' && env.ct) {
        entries[slotKey] = env;
        const ts = String(r.updatedAt || env.updatedAt || '');
        if (ts && ts > latestUpdated) latestUpdated = ts;
      }
    } catch {}
  }
  return {
    version: 1,
    updatedAt: latestUpdated || new Date().toISOString(),
    entries,
  };
}

async function saveVaultDocToAdminSheet(token, doc) {
  if (!token || !SPREADSHEET_ID) return false;
  await ensureUserVaultSheetReady(token);
  const entries = doc && typeof doc.entries === 'object' ? doc.entries : {};
  const rows = [VAULT_SHEET_HEADERS];
  for (const [slotKey, env] of Object.entries(entries)) {
    if (!slotKey || !env || typeof env !== 'object') continue;
    rows.push([
      slotKey,
      JSON.stringify(env),
      String(env.updatedAt || doc.updatedAt || new Date().toISOString()),
    ]);
  }
  await sheetsFetch(token, `/values/${encodeURIComponent(`${VAULT_SHEET_TAB}!A:C`)}:clear`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  await sheetsFetch(token, `/values/${encodeURIComponent(`${VAULT_SHEET_TAB}!A1:C${rows.length}`)}?valueInputOption=RAW`, {
    method: 'PUT',
    body: JSON.stringify({ values: rows }),
  });
  return true;
}

function getUserVaultEncryptionKey() {
  const base =
    String(process.env.USER_VAULT_SECRET || '').trim() ||
    String(process.env.BYOK_ENCRYPTION_SECRET || '').trim() ||
    SESSION_SECRET;
  return crypto.createHash('sha256').update(`cs2-coach-user-vault-key-v1:${base}`).digest();
}

function deriveVaultSlotKey(qUid) {
  const safeUid = String(qUid || '').trim().slice(0, 128);
  const key = getUserVaultEncryptionKey();
  return crypto.createHmac('sha256', key).update(`cs2-vault-slot-v1:${safeUid}`).digest('hex');
}

export function encryptUserVaultPayload(payload, qUid) {
  const safeUid = String(qUid || '').trim().slice(0, 128);
  if (!safeUid) throw new Error('Missing user ID for vault encryption');
  const key = getUserVaultEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(`cs2-user-vault-v1:${safeUid}`, 'utf8'));
  const jsonText = JSON.stringify(payload && typeof payload === 'object' ? payload : {});
  const ct = Buffer.concat([cipher.update(jsonText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: ct.toString('base64'),
    updatedAt: new Date().toISOString(),
  };
}

export function decryptUserVaultPayload(envelope, qUid) {
  const safeUid = String(qUid || '').trim().slice(0, 128);
  if (!safeUid || !envelope || typeof envelope !== 'object') return null;
  if (Number(envelope.v) !== 1 || !envelope.iv || !envelope.tag || !envelope.ct) return null;
  try {
    const key = getUserVaultEncryptionKey();
    const iv = Buffer.from(String(envelope.iv), 'base64');
    const tag = Buffer.from(String(envelope.tag), 'base64');
    const ct = Buffer.from(String(envelope.ct), 'base64');
    if (iv.length !== 12 || tag.length !== 16 || ct.length === 0) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(`cs2-user-vault-v1:${safeUid}`, 'utf8'));
    decipher.setAuthTag(tag);
    const pt = Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(pt);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function emptyVaultDoc() {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    entries: {},
  };
}

function normalizeVaultDoc(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyVaultDoc();
  const entries =
    raw.entries && typeof raw.entries === 'object' && !Array.isArray(raw.entries)
      ? { ...raw.entries }
      : {};
  return {
    version: 1,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    entries,
  };
}

function readLocalVaultDoc() {
  try {
    if (!fs.existsSync(VAULT_LOCAL_PATH)) return emptyVaultDoc();
    const raw = fs.readFileSync(VAULT_LOCAL_PATH, 'utf8');
    const parsed = raw ? JSON.parse(raw) : null;
    return normalizeVaultDoc(parsed);
  } catch {
    return emptyVaultDoc();
  }
}

function writeLocalVaultDoc(doc) {
  const dir = path.dirname(VAULT_LOCAL_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${VAULT_LOCAL_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(doc), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, VAULT_LOCAL_PATH);
  try {
    fs.chmodSync(VAULT_LOCAL_PATH, 0o600);
  } catch {}
}

function fetchWithTimeout(url, options = {}, timeoutMs = VAULT_READ_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
}

async function findDriveVaultFileId(token) {
  if (cachedDriveFileId) return cachedDriveFileId;
  const q = `name = '${escapeDriveQueryValue(VAULT_DRIVE_FILE_NAME)}' and '${escapeDriveQueryValue(DRIVE_FOLDER_ID)}' in parents and trashed = false`;
  const searchRes = await googleApiFetch(
    `${DRIVE_FILES_URL}?q=${encodeURIComponent(q)}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime%20desc&pageSize=5&supportsAllDrives=true&includeItemsFromAllDrives=true`,
    token,
    { method: 'GET' },
    'Google Drive'
  );
  const id = Array.isArray(searchRes?.files) && searchRes.files[0]?.id ? String(searchRes.files[0].id) : '';
  if (id) cachedDriveFileId = id;
  return id;
}

async function loadVaultDoc({ forceRefresh = false } = {}) {
  if (!forceRefresh && cachedDoc && Date.now() - cachedAt < VAULT_CACHE_TTL_MS) {
    return { doc: cachedDoc, storage: cachedStorage, fileId: cachedDriveFileId };
  }

  let token = null;
  try {
    token = await getServiceAccessToken();
  } catch {
    token = null;
  }

  if (token && DRIVE_FOLDER_ID) {
    try {
      const fileId = await findDriveVaultFileId(token);
      if (fileId) {
        const res = await fetchWithTimeout(
          `${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
          { headers: { Authorization: `Bearer ${token}` } },
          VAULT_READ_TIMEOUT_MS
        );
        if (res.status === 404) {
          cachedDriveFileId = '';
        } else if (res.ok) {
          const parsed = await res.json();
          cachedDoc = normalizeVaultDoc(parsed);
          cachedStorage = 'admin_drive';
          cachedAt = Date.now();
          return { doc: cachedDoc, storage: 'admin_drive', fileId };
        }
      }
    } catch {
      // Fall through to Admin Sheets / local fallback
    }
  }

  if (token && SPREADSHEET_ID) {
    try {
      const sheetDoc = await loadVaultEntriesFromAdminSheet(token);
      if (sheetDoc && Object.keys(sheetDoc.entries).length) {
        cachedDoc = sheetDoc;
        cachedStorage = 'admin_sheets';
        cachedAt = Date.now();
        try {
          writeLocalVaultDoc(sheetDoc);
        } catch {}
        return { doc: sheetDoc, storage: 'admin_sheets', fileId: '' };
      }
    } catch {
      // Fall through to local fallback
    }
  }

  const localDoc = readLocalVaultDoc();
  cachedDoc = localDoc;
  cachedStorage = 'local_fallback';
  cachedAt = Date.now();
  return { doc: localDoc, storage: 'local_fallback', fileId: '' };
}

async function saveVaultDoc(doc, { skipCreateNewDriveFile = false } = {}) {
  const nextDoc = {
    version: 1,
    updatedAt: new Date().toISOString(),
    entries: doc && typeof doc.entries === 'object' ? doc.entries : {},
  };

  // Always keep local encrypted copy updated so deletes/updates never lose consistency
  try {
    writeLocalVaultDoc(nextDoc);
  } catch {}

  let token = null;
  try {
    token = await getServiceAccessToken();
  } catch {
    token = null;
  }

  let savedToDrive = false;
  let storage = 'local_fallback';

  if (token && DRIVE_FOLDER_ID) {
    try {
      let fileId = await findDriveVaultFileId(token);
      if (fileId) {
        const res = await fetchWithTimeout(
          `${DRIVE_UPLOAD_URL}/${encodeURIComponent(fileId)}?uploadType=media&fields=id,name&supportsAllDrives=true`,
          {
            method: 'PATCH',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json; charset=UTF-8',
            },
            body: JSON.stringify(nextDoc),
          },
          12_000
        );
        if (res.status === 404) {
          cachedDriveFileId = '';
          fileId = '';
        } else if (res.ok) {
          savedToDrive = true;
          storage = 'admin_drive';
        } else {
          const text = await res.text().catch(() => '');
          if (res.status === 403 || /storageQuotaExceeded|Service Accounts do not have storage quota|insufficientPermissions/i.test(text)) {
            driveCreateDenied = true;
          } else {
            throw createError(`خطا در ذخیره‌سازی گاوصندوق رمزنگاری‌شده در گوگل درایو: ${text || res.status}`, 502);
          }
        }
      }
      if (!fileId && !skipCreateNewDriveFile && !driveCreateDenied && Object.keys(nextDoc.entries).length > 0) {
        try {
          const created = await uploadJsonToDrive(token, {
            fileName: VAULT_DRIVE_FILE_NAME,
            jsonData: nextDoc,
            parentId: DRIVE_FOLDER_ID,
          });
          if (created?.id) {
            cachedDriveFileId = String(created.id);
            savedToDrive = true;
            storage = 'admin_drive';
          }
        } catch (err) {
          if (isServiceAccountDriveQuotaError(err)) {
            driveCreateDenied = true;
          } else {
            throw err;
          }
        }
      }
    } catch (err) {
      if (isServiceAccountDriveQuotaError(err)) {
        driveCreateDenied = true;
      } else {
        throw err;
      }
    }
  }

  // Persist encrypted envelopes in Admin's Google Spreadsheet whenever Drive isn't available
  // (e.g. Service Accounts lack personal Drive quota on regular My Drive folders).
  if (token && SPREADSHEET_ID && (!savedToDrive || skipCreateNewDriveFile)) {
    try {
      const sheetSaved = await saveVaultDocToAdminSheet(token, nextDoc);
      if (sheetSaved && !savedToDrive) {
        storage = 'admin_sheets';
      }
    } catch {
      // Keep local encrypted store intact
    }
  }

  cachedDoc = nextDoc;
  cachedStorage = storage;
  cachedAt = Date.now();
  return { storage, fileId: cachedDriveFileId };
}

function enqueueVaultWrite(fn) {
  const next = writeQueue.then(fn, fn);
  writeQueue = next.catch(() => {});
  return next;
}

export function sanitizeVaultSteamId(raw) {
  const val = String(raw ?? '').trim();
  if (!val) return '';
  if (!STEAM_ID64_RE.test(val)) {
    throw createError('فرمت SteamID64 نامعتبر است (باید ۱۷ رقم و با 7656119 شروع شود).', 400);
  }
  return val;
}

export function isReservedClubDriveFolderId(rawId) {
  const val = String(rawId || '').trim();
  if (!val) return false;
  const clubDemoId = String(DRIVE_DEMO_FOLDER_ID || '1Z0TQT8QzL2oflGgl1qwqFGE-8EVmLEjV').trim();
  const clubDataId = String(DRIVE_FOLDER_ID || '').trim();
  const auditId = String(DRIVE_AUDIT_FOLDER_ID || '').trim();
  return Boolean(
    (clubDemoId && val === clubDemoId) ||
    (clubDataId && val === clubDataId) ||
    (auditId && val === auditId)
  );
}

export function sanitizeVaultDriveFolderId(raw) {
  const val = String(raw ?? '').trim();
  if (!val) return '';
  if (!DRIVE_FOLDER_ID_RE.test(val)) {
    throw createError('شناسهٔ پوشه گوگل درایو نامعتبر است.', 400);
  }
  if (isReservedClubDriveFolderId(val)) {
    throw createError('این پوشه برای ذخیرهٔ شخصی مجاز نیست؛ لطفاً در گوگل درایو یک پوشهٔ «CS2 Data» مجزا انتخاب یا ایجاد کنید.', 400);
  }
  return val;
}

function normalizeBonusDemoParses(raw) {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(1000, n);
}

function normalizeAuditedMatchKeys(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    const k = String(item || '').trim().replace(/[^a-zA-Z0-9_:.-]/g, '').slice(0, 128);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(k);
    if (out.length >= 500) break;
  }
  return out;
}

export function toPublicUserVaultView(entry, { storage = cachedStorage, clubFolderConflict = false } = {}) {
  const src = entry && typeof entry === 'object' ? entry : {};
  const normalizedStorage =
    storage === 'admin_drive' || storage === 'admin_sheets' ? storage : 'local_fallback';
  const rawFolderId = String(src.personalDriveFolderId || '').trim();
  const conflict = Boolean(clubFolderConflict || isReservedClubDriveFolderId(rawFolderId));
  const safeFolderId = !conflict && DRIVE_FOLDER_ID_RE.test(rawFolderId) ? rawFolderId : '';
  return {
    steamId64: STEAM_ID64_RE.test(String(src.steamId64 || '')) ? String(src.steamId64) : '',
    personalDriveFolderId: safeFolderId,
    personalDriveFolderName: safeFolderId ? clean(src.personalDriveFolderName || '', 80) : '',
    clubFolderConflict: conflict,
    hasPersonalAiKey: Boolean(src.personalAiKey && String(src.personalAiKey).trim()),
    bonusDemoParses: normalizeBonusDemoParses(src.bonusDemoParses),
    auditedMatchesCount: normalizeAuditedMatchKeys(src.auditedMatchKeys).length,
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt : '',
    storage: normalizedStorage,
  };
}

export async function readUserVaultRecord(qUid, { forceRefresh = false } = {}) {
  const safeUid = String(qUid || '').trim().slice(0, 128);
  if (!safeUid || safeUid === 'anon') {
    return { entry: null, storage: 'none' };
  }
  const { doc, storage } = await loadVaultDoc({ forceRefresh });
  const slotKey = deriveVaultSlotKey(safeUid);
  const env = doc.entries?.[slotKey];
  if (!env) return { entry: null, storage };
  const entry = decryptUserVaultPayload(env, safeUid);
  return { entry: entry || null, storage };
}

export async function updateUserVaultRecord(qUid, patch = {}) {
  const safeUid = String(qUid || '').trim().slice(0, 128);
  if (!safeUid || safeUid === 'anon') {
    throw createError('احراز هویت برای ذخیره‌سازی تنظیمات الزامی است.', 401);
  }
  return enqueueVaultWrite(async () => {
    const { doc } = await loadVaultDoc({ forceRefresh: true });
    const slotKey = deriveVaultSlotKey(safeUid);
    const existing = doc.entries?.[slotKey] ? decryptUserVaultPayload(doc.entries[slotKey], safeUid) || {} : {};
    const nowIso = new Date().toISOString();

    const existingFolderReserved = isReservedClubDriveFolderId(existing.personalDriveFolderId);
    const next = {
      steamId64: existing.steamId64 || '',
      personalDriveFolderId: existingFolderReserved ? '' : (existing.personalDriveFolderId || ''),
      personalDriveFolderName: existingFolderReserved ? '' : (existing.personalDriveFolderName || ''),
      personalAiKey: existing.personalAiKey || '',
      personalAiKeyLastTestOk: existing.personalAiKeyLastTestOk !== false,
      personalAiKeyLastTestedAt: existing.personalAiKeyLastTestedAt || '',
      bonusDemoParses: normalizeBonusDemoParses(existing.bonusDemoParses),
      auditedMatchKeys: normalizeAuditedMatchKeys(existing.auditedMatchKeys),
      updatedAt: nowIso,
    };

    if (Object.prototype.hasOwnProperty.call(patch, 'steamId64')) {
      next.steamId64 = sanitizeVaultSteamId(patch.steamId64);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'personalDriveFolderId')) {
      next.personalDriveFolderId = sanitizeVaultDriveFolderId(patch.personalDriveFolderId);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'personalDriveFolderName')) {
      next.personalDriveFolderName = clean(patch.personalDriveFolderName || '', 80);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'bonusDemoParses')) {
      next.bonusDemoParses = normalizeBonusDemoParses(patch.bonusDemoParses);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'auditedMatchKeys')) {
      next.auditedMatchKeys = normalizeAuditedMatchKeys(patch.auditedMatchKeys);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'personalAiKey')) {
      const rawKey = String(patch.personalAiKey || '').trim();
      if (!rawKey) {
        next.personalAiKey = '';
        next.personalAiKeyLastTestOk = false;
        next.personalAiKeyLastTestedAt = '';
      } else {
        validateGeminiApiKeyFormat(rawKey, 'fa');
        next.personalAiKey = rawKey;
        next.personalAiKeyLastTestOk =
          patch.personalAiKeyLastTestOk !== undefined ? Boolean(patch.personalAiKeyLastTestOk) : true;
        next.personalAiKeyLastTestedAt = clean(patch.personalAiKeyLastTestedAt || nowIso, 40);
      }
    } else {
      if (patch.personalAiKeyLastTestOk !== undefined) {
        next.personalAiKeyLastTestOk = Boolean(patch.personalAiKeyLastTestOk);
      }
      if (patch.personalAiKeyLastTestedAt !== undefined) {
        next.personalAiKeyLastTestedAt = clean(patch.personalAiKeyLastTestedAt || '', 40);
      }
    }

    const updatedEntries = { ...(doc.entries || {}) };
    if (
      !next.steamId64 &&
      !next.personalDriveFolderId &&
      !next.personalAiKey &&
      !next.bonusDemoParses &&
      (!next.auditedMatchKeys || !next.auditedMatchKeys.length)
    ) {
      delete updatedEntries[slotKey];
    } else {
      updatedEntries[slotKey] = encryptUserVaultPayload(next, safeUid);
    }

    const { storage } = await saveVaultDoc({
      version: 1,
      updatedAt: nowIso,
      entries: updatedEntries,
    });

    return {
      entry: next,
      vault: toPublicUserVaultView(next, { storage }),
      storage,
    };
  });
}

export async function saveUserVaultByokKey(qUid, rawKey, { lastTestOk = true, lastTestedAt = new Date().toISOString() } = {}) {
  return updateUserVaultRecord(qUid, {
    personalAiKey: rawKey,
    personalAiKeyLastTestOk: lastTestOk,
    personalAiKeyLastTestedAt: lastTestedAt,
  });
}

export async function removeUserVaultByokKey(qUid) {
  return updateUserVaultRecord(qUid, {
    personalAiKey: '',
    personalAiKeyLastTestOk: false,
    personalAiKeyLastTestedAt: '',
  });
}

export async function grantUserVaultAuditBonusQuota(qUid, rawMatchKey) {
  const safeUid = String(qUid || '').trim().slice(0, 128);
  const matchKey = String(rawMatchKey || '').trim().replace(/[^a-zA-Z0-9_:.-]/g, '').slice(0, 128);
  if (!safeUid || safeUid === 'anon') {
    throw createError('احراز هویت برای دریافت سهمیهٔ هدیه الزامی است.', 401);
  }
  if (!matchKey || matchKey.length < 3) {
    throw createError('شناسهٔ مسابقه برای ثبت بازرسی نامعتبر است.', 400);
  }
  return enqueueVaultWrite(async () => {
    const { doc } = await loadVaultDoc({ forceRefresh: true });
    const slotKey = deriveVaultSlotKey(safeUid);
    const existing = doc.entries?.[slotKey] ? decryptUserVaultPayload(doc.entries[slotKey], safeUid) || {} : {};
    const auditedKeys = normalizeAuditedMatchKeys(existing.auditedMatchKeys);
    const currentBonus = normalizeBonusDemoParses(existing.bonusDemoParses);
    if (auditedKeys.includes(matchKey)) {
      return {
        granted: false,
        alreadyAudited: true,
        bonusDemoParses: currentBonus,
        auditedMatchKeys: auditedKeys,
      };
    }
    const nextBonus = Math.min(1000, currentBonus + 1);
    const nextAudited = normalizeAuditedMatchKeys([...auditedKeys, matchKey]);
    const nowIso = new Date().toISOString();
    const existingFolderReserved = isReservedClubDriveFolderId(existing.personalDriveFolderId);
    const next = {
      steamId64: existing.steamId64 || '',
      personalDriveFolderId: existingFolderReserved ? '' : (existing.personalDriveFolderId || ''),
      personalDriveFolderName: existingFolderReserved ? '' : (existing.personalDriveFolderName || ''),
      personalAiKey: existing.personalAiKey || '',
      personalAiKeyLastTestOk: existing.personalAiKeyLastTestOk !== false,
      personalAiKeyLastTestedAt: existing.personalAiKeyLastTestedAt || '',
      bonusDemoParses: nextBonus,
      auditedMatchKeys: nextAudited,
      updatedAt: nowIso,
    };
    const updatedEntries = { ...(doc.entries || {}) };
    updatedEntries[slotKey] = encryptUserVaultPayload(next, safeUid);
    await saveVaultDoc({
      version: 1,
      updatedAt: nowIso,
      entries: updatedEntries,
    });
    return {
      granted: true,
      alreadyAudited: false,
      bonusDemoParses: nextBonus,
      auditedMatchKeys: nextAudited,
    };
  });
}

export async function consumeUserVaultBonusDemoQuota(qUid, amount = 1) {
  const safeUid = String(qUid || '').trim().slice(0, 128);
  if (!safeUid || safeUid === 'anon') return { consumed: false, bonusDemoParses: 0 };
  const dec = Math.max(1, Math.floor(Number(amount) || 1));
  return enqueueVaultWrite(async () => {
    const { doc } = await loadVaultDoc({ forceRefresh: true });
    const slotKey = deriveVaultSlotKey(safeUid);
    const existing = doc.entries?.[slotKey] ? decryptUserVaultPayload(doc.entries[slotKey], safeUid) || {} : {};
    const currentBonus = normalizeBonusDemoParses(existing.bonusDemoParses);
    if (currentBonus <= 0) {
      return { consumed: false, bonusDemoParses: 0 };
    }
    const nextBonus = Math.max(0, currentBonus - dec);
    const nowIso = new Date().toISOString();
    const existingFolderReserved = isReservedClubDriveFolderId(existing.personalDriveFolderId);
    const next = {
      steamId64: existing.steamId64 || '',
      personalDriveFolderId: existingFolderReserved ? '' : (existing.personalDriveFolderId || ''),
      personalDriveFolderName: existingFolderReserved ? '' : (existing.personalDriveFolderName || ''),
      personalAiKey: existing.personalAiKey || '',
      personalAiKeyLastTestOk: existing.personalAiKeyLastTestOk !== false,
      personalAiKeyLastTestedAt: existing.personalAiKeyLastTestedAt || '',
      bonusDemoParses: nextBonus,
      auditedMatchKeys: normalizeAuditedMatchKeys(existing.auditedMatchKeys),
      updatedAt: nowIso,
    };
    const updatedEntries = { ...(doc.entries || {}) };
    updatedEntries[slotKey] = encryptUserVaultPayload(next, safeUid);
    await saveVaultDoc({
      version: 1,
      updatedAt: nowIso,
      entries: updatedEntries,
    });
    return { consumed: true, bonusDemoParses: nextBonus };
  });
}

export async function refundUserVaultBonusDemoQuota(qUid, amount = 1) {
  const safeUid = String(qUid || '').trim().slice(0, 128);
  if (!safeUid || safeUid === 'anon') return { refunded: false, bonusDemoParses: 0 };
  const inc = Math.max(1, Math.floor(Number(amount) || 1));
  return enqueueVaultWrite(async () => {
    const { doc } = await loadVaultDoc({ forceRefresh: true });
    const slotKey = deriveVaultSlotKey(safeUid);
    const existing = doc.entries?.[slotKey] ? decryptUserVaultPayload(doc.entries[slotKey], safeUid) || {} : {};
    const currentBonus = normalizeBonusDemoParses(existing.bonusDemoParses);
    const nextBonus = Math.min(1000, currentBonus + inc);
    const nowIso = new Date().toISOString();
    const existingFolderReserved = isReservedClubDriveFolderId(existing.personalDriveFolderId);
    const next = {
      steamId64: existing.steamId64 || '',
      personalDriveFolderId: existingFolderReserved ? '' : (existing.personalDriveFolderId || ''),
      personalDriveFolderName: existingFolderReserved ? '' : (existing.personalDriveFolderName || ''),
      personalAiKey: existing.personalAiKey || '',
      personalAiKeyLastTestOk: existing.personalAiKeyLastTestOk !== false,
      personalAiKeyLastTestedAt: existing.personalAiKeyLastTestedAt || '',
      bonusDemoParses: nextBonus,
      auditedMatchKeys: normalizeAuditedMatchKeys(existing.auditedMatchKeys),
      updatedAt: nowIso,
    };
    const updatedEntries = { ...(doc.entries || {}) };
    updatedEntries[slotKey] = encryptUserVaultPayload(next, safeUid);
    await saveVaultDoc({
      version: 1,
      updatedAt: nowIso,
      entries: updatedEntries,
    });
    return { refunded: true, bonusDemoParses: nextBonus };
  });
}

export async function deleteUserVaultRecord(qUid) {
  const safeUid = String(qUid || '').trim().slice(0, 128);
  if (!safeUid || safeUid === 'anon') {
    return { deleted: false, storage: 'none' };
  }
  return enqueueVaultWrite(async () => {
    const { doc } = await loadVaultDoc({ forceRefresh: true });
    const slotKey = deriveVaultSlotKey(safeUid);
    const updatedEntries = { ...(doc.entries || {}) };
    const existed = Object.prototype.hasOwnProperty.call(updatedEntries, slotKey);
    if (existed) {
      delete updatedEntries[slotKey];
    }
    const { storage } = await saveVaultDoc(
      {
        version: 1,
        updatedAt: new Date().toISOString(),
        entries: updatedEntries,
      },
      { skipCreateNewDriveFile: true }
    );
    return { deleted: existed, storage };
  });
}

export async function hydrateUserVaultIntoSession(qUid, { forceRefresh = false } = {}) {
  const safeUid = String(qUid || '').trim().slice(0, 128);
  if (!safeUid || safeUid === 'anon') {
    return toPublicUserVaultView(null, { storage: 'none' });
  }
  try {
    const { entry, storage } = await readUserVaultRecord(safeUid, { forceRefresh });
    const currentByok = resolveUserByokForKey(safeUid);
    if (entry?.personalAiKey && !currentByok.active) {
      try {
        validateGeminiApiKeyFormat(entry.personalAiKey, 'en');
        saveUserByokSecret(safeUid, entry.personalAiKey, {
          lastTestOk: entry.personalAiKeyLastTestOk !== false,
          lastTestedAt: entry.personalAiKeyLastTestedAt || entry.updatedAt || '',
        });
      } catch {
        // Ignore invalid persisted key format; user can re-save
      }
    }
    if (entry?.personalDriveFolderId && isReservedClubDriveFolderId(entry.personalDriveFolderId)) {
      try {
        const cleaned = await updateUserVaultRecord(safeUid, {
          personalDriveFolderId: '',
          personalDriveFolderName: '',
        });
        return toPublicUserVaultView(cleaned.entry, { storage: cleaned.storage, clubFolderConflict: true });
      } catch {
        return toPublicUserVaultView(entry, { storage, clubFolderConflict: true });
      }
    }
    return toPublicUserVaultView(entry, { storage });
  } catch {
    return toPublicUserVaultView(null, { storage: 'local_fallback' });
  }
}

export function resetUserVaultCacheForTest() {
  cachedDoc = null;
  cachedDriveFileId = '';
  cachedAt = 0;
  cachedStorage = 'none';
  driveCreateDenied = false;
  vaultSheetReady = false;
}
