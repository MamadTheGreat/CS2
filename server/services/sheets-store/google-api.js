/* Sheets Store — Google Service Account Auth, Drive Helpers, Lobby Engine & Sheets CRUD */
import crypto from 'crypto';
import {
  DRIVE_FOLDER_ID,
  DRIVE_DEMO_FOLDER_ID,
  SHEETS_BASE,
  DRIVE_FILES_URL,
  DRIVE_UPLOAD_URL,
  DRIVE_DEMO_ROOT_NAME,
  TOKEN_URL,
  SERVICE_SCOPES,
} from '../../config/env.js';
import { createError } from '../../middleware/security-headers.js';
import {
  base64Url,
  normalizeUsername,
  canonicalUsername,
  validateUsernameFormat,
  hashPassword,
  isSyntheticPublicUserId,
} from '../../middleware/auth.js';
import {
  SHEET_TABS,
  SHEET_HEADERS,
  DEFAULT_TEAMS,
  DEFAULT_MAPS,
  BO3_MAP_NAMES,
  uid,
  clean,
  num,
  safeJson,
} from './constants.js';
import {
  computeMatchMedalRecords,
  computeWeeklyMedalRecords,
  upsertMedalsScope,
} from './medals-goals.js';
import {
  normalizeLinkedEmail,
  sanitizePlayersWithAccounts,
} from './invites.js';
import {
  normalizeClubStratPayload,
  parseClubStratsFromSheetValues,
  serializeClubStratRow,
} from './strats.js';

export const localDemoFiles = new Map();

export function getServiceAccountCreds() {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.client_email && parsed?.private_key) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

let cachedServiceToken = { token: null, expiresAt: 0 };

export async function getServiceAccessToken() {
  const creds = getServiceAccountCreds();
  if (!creds) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (cachedServiceToken.token && cachedServiceToken.expiresAt > nowSec + 60) {
    return cachedServiceToken.token;
  }

  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64Url(
    JSON.stringify({
      iss: creds.client_email,
      scope: SERVICE_SCOPES,
      aud: TOKEN_URL,
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const unsigned = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  const signature = base64Url(signer.sign(creds.private_key));
  const assertion = `${unsigned}.${signature}`;

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw createError(`خطا در احراز هویت سرویس‌اکانت گوگل: ${text || res.status}`, 500);
  }
  const data = await res.json();
  cachedServiceToken = {
    token: data.access_token,
    expiresAt: nowSec + (Number(data.expires_in) || 3600),
  };
  return cachedServiceToken.token;
}

export async function googleApiFetch(url, token, options = {}, serviceName = 'Google Workspace') {
  const headers = {
    Authorization: `Bearer ${token}`,
    ...(options.headers || {}),
  };
  const res = await fetch(url, { ...options, headers });
  if (!res.ok) {
    let detail = '';
    let driveReason = '';
    try {
      const json = await res.json();
      detail = json?.error?.message || '';
      driveReason = json?.error?.errors?.[0]?.reason || json?.error?.status || '';
    } catch {
      detail = await res.text().catch(() => '');
    }
    const err = createError(detail || `خطا در ارتباط با ${serviceName}`, res.status);
    err.driveReason = driveReason;
    err.rawDetail = detail;
    throw err;
  }
  if (res.status === 204) return null;
  return res.json();
}

export function sheetsFetch(token, suffix, options = {}) {
  return googleApiFetch(
    `${SHEETS_BASE}${suffix}`,
    token,
    {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    },
    'Google Sheets'
  );
}

export function validateImageDataUrl(dataUrl) {
  if (!dataUrl) return '';
  if (typeof dataUrl === 'string' && /^https?:\/\//i.test(dataUrl)) {
    return dataUrl;
  }
  if (
    typeof dataUrl !== 'string' ||
    dataUrl.length > 2200000 ||
    !/^data:image\/(png|jpeg|webp|gif);base64,/.test(dataUrl)
  ) {
    throw createError('تصویر معتبر نیست یا حجم آن زیاد است (حداکثر حدود ۱.۵ مگابایت).', 400);
  }
  return dataUrl;
}

export async function uploadImageToDrive(token, dataUrl) {
  const valid = validateImageDataUrl(dataUrl);
  if (!valid || /^https?:\/\//i.test(valid)) return valid;

  const parts = valid.split(',');
  const mimeMatch = parts[0].match(/data:(.*);base64/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const ext = mime.split('/')[1] === 'jpeg' ? 'jpg' : mime.split('/')[1] || 'png';
  const bytes = Buffer.from(parts[1], 'base64');

  const boundary = `-------cs2lobby-${uid()}`;
  const metadata = JSON.stringify({
    name: `cs2-${uid()}.${ext}`,
    parents: [DRIVE_FOLDER_ID],
  });

  const prefix = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`,
    'utf8'
  );
  const suffix = Buffer.from(`\r\n--${boundary}--`, 'utf8');
  const body = Buffer.concat([prefix, bytes, suffix]);

  const uploaded = await googleApiFetch(
    `${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=id,name,webViewLink&supportsAllDrives=true`,
    token,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    },
    'Google Drive'
  );

  return `https://drive.google.com/thumbnail?id=${uploaded.id}&sz=w400`;
}

export function sanitizeDriveFolderName(value) {
  const s = String(value ?? '')
    .replace(/[\u0000-\u001F\u007F<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^\.+|\.+$/g, '')
    .trim()
    .slice(0, 80);
  if (!s || s.length < 2) {
    throw createError('نام پوشه گوگل درایو باید حداقل ۲ کاراکتر معتبر داشته باشد.', 400);
  }
  return s;
}

export function escapeDriveQueryValue(str) {
  return String(str ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export async function findOrCreateDriveFolder(token, folderName, parentId) {
  const safeName = sanitizeDriveFolderName(folderName);
  const q = `name = '${escapeDriveQueryValue(safeName)}' and '${escapeDriveQueryValue(parentId)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const searchRes = await googleApiFetch(
    `${DRIVE_FILES_URL}?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=5&supportsAllDrives=true&includeItemsFromAllDrives=true`,
    token,
    { method: 'GET' },
    'Google Drive'
  );
  if (Array.isArray(searchRes?.files) && searchRes.files.length) {
    return searchRes.files[0].id;
  }
  const created = await googleApiFetch(
    `${DRIVE_FILES_URL}?fields=id,name&supportsAllDrives=true`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: safeName,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentId],
      }),
    },
    'Google Drive'
  );
  return created.id;
}

export function formatMatchFolderWithId(baseName, tagId) {
  const stripped = String(baseName || '')
    .replace(/\s*\(\d{3,6}\)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'CS2 Match';
  const scoreMatch = stripped.match(/^(.+?)\s+(\d+\s*[-:]\s*\d+(?:\s*[^]*)?)$/);
  if (scoreMatch) {
    const mapPart = scoreMatch[1].trim().slice(0, 56);
    const scorePart = scoreMatch[2].trim().replace(/\s+/g, ' ').slice(0, 18);
    return `${mapPart} (${tagId}) ${scorePart}`.trim();
  }
  return `${stripped.slice(0, 70)} (${tagId})`.trim();
}

export async function createUniqueMatchDriveFolder(token, folderName, parentId) {
  const baseName = sanitizeDriveFolderName(folderName);
  const existingNames = [];
  let pageToken = '';
  const q = `'${escapeDriveQueryValue(parentId)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  for (let page = 0; page < 10; page++) {
    const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
    const res = await googleApiFetch(
      `${DRIVE_FILES_URL}?q=${encodeURIComponent(q)}&fields=nextPageToken,files(id,name)&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true${tokenParam}`,
      token,
      { method: 'GET' },
      'Google Drive'
    );
    const files = Array.isArray(res?.files) ? res.files : [];
    for (const f of files) {
      if (f?.name) existingNames.push(String(f.name).trim());
    }
    pageToken = String(res?.nextPageToken || '').trim();
    if (!pageToken) break;
  }

  const taken = new Set(existingNames.map((n) => n.toLowerCase()));
  const usedIds = new Set();
  for (const n of existingNames) {
    const m = n.match(/\((\d{3,6})\)/);
    if (m) usedIds.add(m[1]);
  }

  const existingTagMatch = baseName.match(/\((\d{3,6})\)/);
  let finalName = '';
  if (existingTagMatch && !usedIds.has(existingTagMatch[1]) && !taken.has(baseName.toLowerCase())) {
    finalName = baseName;
  } else {
    for (let i = 0; i < 64; i++) {
      const id = String(1000 + Math.floor(Math.random() * 9000));
      if (usedIds.has(id)) continue;
      usedIds.add(id);
      const candidate = formatMatchFolderWithId(baseName, id);
      if (!taken.has(candidate.toLowerCase())) {
        finalName = candidate;
        break;
      }
    }
    if (!finalName) {
      for (let n = 1000; n <= 99999; n++) {
        const id = String(n);
        if (usedIds.has(id)) continue;
        const candidate = formatMatchFolderWithId(baseName, id);
        if (!taken.has(candidate.toLowerCase())) {
          finalName = candidate;
          break;
        }
      }
    }
    if (!finalName) {
      finalName = formatMatchFolderWithId(baseName, String(Date.now()).slice(-6));
    }
  }

  const created = await googleApiFetch(
    `${DRIVE_FILES_URL}?fields=id,name&supportsAllDrives=true`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: finalName,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentId],
      }),
    },
    'Google Drive'
  );
  return { id: created.id, name: created.name || finalName };
}

export async function uploadJsonToDrive(token, { fileName, jsonData, parentId }) {
  const text = typeof jsonData === 'string' ? jsonData : JSON.stringify(jsonData);
  const bytes = Buffer.from(text, 'utf8');
  const metadata = JSON.stringify({
    name: fileName,
    parents: [parentId],
    mimeType: 'application/json',
  });

  if (bytes.length < 5 * 1024 * 1024) {
    const boundary = `-------cs2demo-${uid()}`;
    const prefix = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
      'utf8'
    );
    const suffix = Buffer.from(`\r\n--${boundary}--`, 'utf8');
    const body = Buffer.concat([prefix, bytes, suffix]);

    const res = await fetch(
      `${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=id,name,webViewLink&supportsAllDrives=true`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      }
    );
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      let parsedErr = null;
      try { parsedErr = errText ? JSON.parse(errText) : null; } catch {}
      const msg = parsedErr?.error?.message || errText || String(res.status);
      const e = createError(`خطا در آپلود فایل ${fileName} به گوگل درایو: ${msg}`, res.status);
      e.driveReason = parsedErr?.error?.errors?.[0]?.reason || parsedErr?.error?.status || '';
      e.rawDetail = errText;
      throw e;
    }
    return res.json();
  }

  const initRes = await fetch(
    `${DRIVE_UPLOAD_URL}?uploadType=resumable&fields=id,name,webViewLink&supportsAllDrives=true`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': 'application/json',
        'X-Upload-Content-Length': String(bytes.length),
      },
      body: metadata,
    }
  );
  if (!initRes.ok) {
    const errText = await initRes.text().catch(() => '');
    let parsedErr = null;
    try { parsedErr = errText ? JSON.parse(errText) : null; } catch {}
    const msg = parsedErr?.error?.message || errText || String(initRes.status);
    const e = createError(`خطا در شروع آپلود فایل ${fileName} به گوگل درایو: ${msg}`, initRes.status);
    e.driveReason = parsedErr?.error?.errors?.[0]?.reason || parsedErr?.error?.status || '';
    e.rawDetail = errText;
    throw e;
  }
  const uploadUrl = initRes.headers.get('location');
  if (!uploadUrl) {
    throw createError(`آدرس آپلود گوگل درایو برای ${fileName} دریافت نشد.`, 500);
  }

  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': String(bytes.length),
    },
    body: bytes,
  });
  if (!putRes.ok) {
    const errText = await putRes.text().catch(() => '');
    let parsedErr = null;
    try { parsedErr = errText ? JSON.parse(errText) : null; } catch {}
    const msg = parsedErr?.error?.message || errText || String(putRes.status);
    const e = createError(`خطا در ذخیره فایل ${fileName} در گوگل درایو: ${msg}`, putRes.status);
    e.driveReason = parsedErr?.error?.errors?.[0]?.reason || parsedErr?.error?.status || '';
    e.rawDetail = errText;
    throw e;
  }
  return putRes.json();
}

export async function uploadBinaryToDrive(token, { fileName, buffer, mimeType = 'application/gzip', parentId }) {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  const safeMime = String(mimeType || 'application/octet-stream').trim();
  const metadata = JSON.stringify({
    name: fileName,
    parents: [parentId],
    mimeType: safeMime,
  });

  if (bytes.length < 5 * 1024 * 1024) {
    const boundary = `-------cs2bin-${uid()}`;
    const prefix = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${safeMime}\r\n\r\n`,
      'utf8'
    );
    const suffix = Buffer.from(`\r\n--${boundary}--`, 'utf8');
    const body = Buffer.concat([prefix, bytes, suffix]);

    const res = await fetch(
      `${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=id,name,size,webViewLink&supportsAllDrives=true`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      }
    );
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      let parsedErr = null;
      try { parsedErr = errText ? JSON.parse(errText) : null; } catch {}
      const msg = parsedErr?.error?.message || errText || String(res.status);
      const e = createError(`خطا در آپلود فایل ${fileName} به گوگل درایو: ${msg}`, res.status);
      e.driveReason = parsedErr?.error?.errors?.[0]?.reason || parsedErr?.error?.status || '';
      e.rawDetail = errText;
      throw e;
    }
    return res.json();
  }

  const initRes = await fetch(
    `${DRIVE_UPLOAD_URL}?uploadType=resumable&fields=id,name,size,webViewLink&supportsAllDrives=true`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': safeMime,
        'X-Upload-Content-Length': String(bytes.length),
      },
      body: metadata,
    }
  );
  if (!initRes.ok) {
    const errText = await initRes.text().catch(() => '');
    let parsedErr = null;
    try { parsedErr = errText ? JSON.parse(errText) : null; } catch {}
    const msg = parsedErr?.error?.message || errText || String(initRes.status);
    const e = createError(`خطا در شروع آپلود فایل ${fileName} به گوگل درایو: ${msg}`, initRes.status);
    e.driveReason = parsedErr?.error?.errors?.[0]?.reason || parsedErr?.error?.status || '';
    e.rawDetail = errText;
    throw e;
  }
  const uploadUrl = initRes.headers.get('location');
  if (!uploadUrl) {
    throw createError(`آدرس آپلود گوگل درایو برای ${fileName} دریافت نشد.`, 500);
  }

  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': safeMime,
      'Content-Length': String(bytes.length),
    },
    body: bytes,
  });
  if (!putRes.ok) {
    const errText = await putRes.text().catch(() => '');
    let parsedErr = null;
    try { parsedErr = errText ? JSON.parse(errText) : null; } catch {}
    const msg = parsedErr?.error?.message || errText || String(putRes.status);
    const e = createError(`خطا در ذخیره فایل ${fileName} در گوگل درایو: ${msg}`, putRes.status);
    e.driveReason = parsedErr?.error?.errors?.[0]?.reason || parsedErr?.error?.status || '';
    e.rawDetail = errText;
    throw e;
  }
  return putRes.json();
}

const demoDriveJsonCache = new Map();
let driveDemoIndexCache = { items: null, at: 0 };

export function invalidateDemoCaches() {
  driveDemoIndexCache = { items: null, at: 0 };
  demoDriveJsonCache.clear();
}

export async function downloadDriveJsonFile(token, fileId) {
  if (!fileId) return null;
  const localFile = localDemoFiles.get(String(fileId));
  if (localFile) return localFile;
  if (!token) return null;

  const cached = demoDriveJsonCache.get(String(fileId));
  if (cached && Date.now() - cached.at < 15 * 60_000) {
    return cached.data;
  }

  const res = await fetch(
    `${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw createError(`خطا در خواندن فایل دمو از گوگل درایو: ${errText || res.status}`, res.status);
  }
  const parsed = await res.json();
  if (demoDriveJsonCache.size >= 24) {
    const oldestKey = demoDriveJsonCache.keys().next().value;
    if (oldestKey) demoDriveJsonCache.delete(oldestKey);
  }
  demoDriveJsonCache.set(String(fileId), { data: parsed, at: Date.now() });
  return parsed;
}

export async function lookupDriveFileIdInFolder(token, folderId, fileName = 'replay.bin.gz') {
  if (!token || !isValidDriveFileId(folderId) || !fileName) return '';
  try {
    const q = `'${escapeDriveQueryValue(folderId)}' in parents and name = '${escapeDriveQueryValue(fileName)}' and trashed = false`;
    const res = await googleApiFetch(
      `${DRIVE_FILES_URL}?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=5&supportsAllDrives=true&includeItemsFromAllDrives=true`,
      token,
      { method: 'GET' },
      'Google Drive'
    );
    const hit = Array.isArray(res?.files) ? res.files[0] : null;
    if (isValidDriveFileId(hit?.id)) return hit.id.trim();

    if (fileName === 'replay.bin.gz') {
      const qSuffix = `'${escapeDriveQueryValue(folderId)}' in parents and name contains 'replay.bin.gz' and trashed = false`;
      const resSuffix = await googleApiFetch(
        `${DRIVE_FILES_URL}?q=${encodeURIComponent(qSuffix)}&fields=files(id,name)&pageSize=10&supportsAllDrives=true&includeItemsFromAllDrives=true`,
        token,
        { method: 'GET' },
        'Google Drive'
      );
      const list = Array.isArray(resSuffix?.files) ? resSuffix.files : [];
      const match = list.find((f) => {
        const nm = String(f?.name || '');
        return nm === 'replay.bin.gz' || nm.endsWith('.replay.bin.gz');
      });
      return isValidDriveFileId(match?.id) ? match.id.trim() : '';
    }
    return '';
  } catch {
    return '';
  }
}

export async function downloadDriveBinaryFile(token, fileId, { maxBytes = 16 * 1024 * 1024 } = {}) {
  if (!fileId) return null;
  const localFile = localDemoFiles.get(String(fileId));
  if (localFile instanceof Uint8Array || Buffer.isBuffer(localFile)) {
    return Buffer.from(localFile);
  }
  if (!token) return null;
  const safeId = isValidDriveFileId(fileId) ? fileId.trim() : '';
  if (!safeId) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(
      `${DRIVE_FILES_URL}/${encodeURIComponent(safeId)}?alt=media&supportsAllDrives=true`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      }
    );
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw createError(`خطا در خواندن فایل باینری دمو از گوگل درایو: ${errText || res.status}`, res.status);
    }
    const contentLen = Number(res.headers?.get?.('content-length') || 0);
    if (Number.isFinite(contentLen) && contentLen > maxBytes) {
      throw createError(`Replay binary exceeds ${Math.round(maxBytes / 1048576)} MB limit.`, 413);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > maxBytes) {
      throw createError(`Replay binary exceeds ${Math.round(maxBytes / 1048576)} MB limit.`, 413);
    }
    return buf;
  } finally {
    clearTimeout(timer);
  }
}

export function isValidDriveFileId(fileId) {
  return typeof fileId === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(fileId.trim());
}

export async function downloadPersonalDriveJsonFile(personalToken, fileId, requestCacheMap = null) {
  const safeToken = typeof personalToken === 'string' ? personalToken.trim() : '';
  const safeId = isValidDriveFileId(fileId) ? fileId.trim() : '';
  if (!safeToken || !safeId) return null;

  if (requestCacheMap && requestCacheMap.has(safeId)) {
    return requestCacheMap.get(safeId);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);
  try {
    const res = await fetch(
      `${DRIVE_FILES_URL}/${encodeURIComponent(safeId)}?alt=media`,
      {
        headers: { Authorization: `Bearer ${safeToken}` },
        signal: controller.signal,
      }
    );
    if (res.status === 401 || res.status === 403) {
      throw createError('نشست گوگل درایو شخصی منقضی شده یا مجوز فایل کافی نیست؛ لطفاً دوباره به گوگل درایو متصل شوید.', res.status);
    }
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw createError(`خطا در خواندن فایل دمو از درایو شخصی: ${errText || res.status}`, res.status);
    }
    const parsed = await res.json();
    if (requestCacheMap) requestCacheMap.set(safeId, parsed);
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

export async function listDriveDemoArchives(token, sheetDemoArchives = []) {
  const fromSheet = (Array.isArray(sheetDemoArchives) ? sheetDemoArchives : []).map((row) => {
    const mName = String(row.matchFileName || '');
    const rName = String(row.rawFileName || '');
    return {
      id: String(row.id || ''),
      folderName: String(row.folderName || ''),
      folderId: String(row.folderId || ''),
      matchFileId: String(row.matchFileId || ''),
      matchFileName: mName,
      rawFileId: String(row.rawFileId || ''),
      rawFileName: rName,
      reportFileId: String(row.reportFileId || ''),
      replayFileId: String(row.replayFileId || ''),
      replayFileName: String(row.replayFileName || ''),
      replayBytes: Number(row.replayBytes) > 0 ? Number(row.replayBytes) : 0,
      siteMatchId: String(row.siteMatchId || ''),
      mapName: String(row.mapName || ''),
      scoreSummary: String(row.scoreSummary || ''),
      createdAt: String(row.createdAt || ''),
      hasOverview: mName.endsWith('.overview.json'),
      hasDeep: rName.endsWith('.deep.json'),
      hasReplay: Boolean(row.replayFileId || row.replayFileName),
      contractFormat: mName.endsWith('.overview.json') ? 'cs2-ai-v1' : (mName.endsWith('.match.json') ? 'legacy-dossier' : ''),
    };
  });

  if (!token) {
    return fromSheet;
  }

  if (driveDemoIndexCache.items && Date.now() - driveDemoIndexCache.at < 5 * 60_000) {
    return driveDemoIndexCache.items;
  }

  try {
    const folders = [];
    const seenFolderIds = new Set();
    const pushFolders = (list) => {
      (Array.isArray(list) ? list : []).forEach((f) => {
        if (f?.id && !seenFolderIds.has(f.id)) {
          seenFolderIds.add(f.id);
          folders.push(f);
        }
      });
    };

    try {
      const clubRootQ = `'${escapeDriveQueryValue(DRIVE_FOLDER_ID)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
      const clubRootRes = await googleApiFetch(
        `${DRIVE_FILES_URL}?q=${encodeURIComponent(clubRootQ)}&fields=files(id,name,createdTime)&orderBy=createdTime desc&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true`,
        token,
        { method: 'GET' },
        'Google Drive'
      );
      const clubDirectFolders = (Array.isArray(clubRootRes?.files) ? clubRootRes.files : []).filter(
        (f) => String(f?.name || '').trim().toLowerCase() !== String(DRIVE_DEMO_ROOT_NAME || '').trim().toLowerCase()
      );
      pushFolders(clubDirectFolders);
    } catch {}

    if (DRIVE_DEMO_FOLDER_ID && DRIVE_DEMO_FOLDER_ID !== DRIVE_FOLDER_ID) {
      try {
        const directQ = `'${escapeDriveQueryValue(DRIVE_DEMO_FOLDER_ID)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
        const directRes = await googleApiFetch(
          `${DRIVE_FILES_URL}?q=${encodeURIComponent(directQ)}&fields=files(id,name,createdTime)&orderBy=createdTime desc&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true`,
          token,
          { method: 'GET' },
          'Google Drive'
        );
        pushFolders(directRes?.files);
      } catch {}
    }

    try {
      const rootQ = `name = '${escapeDriveQueryValue(DRIVE_DEMO_ROOT_NAME)}' and '${escapeDriveQueryValue(DRIVE_FOLDER_ID)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
      const rootRes = await googleApiFetch(
        `${DRIVE_FILES_URL}?q=${encodeURIComponent(rootQ)}&fields=files(id,name)&pageSize=5&supportsAllDrives=true&includeItemsFromAllDrives=true`,
        token,
        { method: 'GET' },
        'Google Drive'
      );
      const rootFolder = rootRes?.files?.[0];
      if (rootFolder?.id) {
        const subQ = `'${escapeDriveQueryValue(rootFolder.id)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
        const subRes = await googleApiFetch(
          `${DRIVE_FILES_URL}?q=${encodeURIComponent(subQ)}&fields=files(id,name,createdTime)&orderBy=createdTime desc&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true`,
          token,
          { method: 'GET' },
          'Google Drive'
        );
        pushFolders(subRes?.files);
      }
    } catch {}

    const byFolderId = new Map(fromSheet.filter((x) => x.folderId).map((x) => [x.folderId, { ...x }]));
    const byFolderName = new Map(fromSheet.filter((x) => x.folderName).map((x) => [x.folderName.toLowerCase(), { ...x }]));

    const merged = [...fromSheet];
    const missingFolders = folders.filter(
      (f) => !byFolderId.has(f.id) && !byFolderName.has(String(f.name || '').toLowerCase())
    );

    for (const folder of missingFolders.slice(0, 25)) {
      const filesQ = `'${escapeDriveQueryValue(folder.id)}' in parents and trashed = false`;
      const filesRes = await googleApiFetch(
        `${DRIVE_FILES_URL}?q=${encodeURIComponent(filesQ)}&fields=files(id,name,mimeType)&pageSize=20&supportsAllDrives=true&includeItemsFromAllDrives=true`,
        token,
        { method: 'GET' },
        'Google Drive'
      );
      const files = Array.isArray(filesRes?.files) ? filesRes.files : [];
      const overviewFile = files.find((x) => String(x.name || '').endsWith('.overview.json'));
      const deepFile = files.find((x) => String(x.name || '').endsWith('.deep.json'));
      const legacyMatchFile = files.find((x) => String(x.name || '').endsWith('.match.json'));
      const legacyRawFile = files.find((x) => String(x.name || '').endsWith('.raw.json'));
      const matchFile = overviewFile || legacyMatchFile;
      const rawFile = deepFile || legacyRawFile;
      const reportFile = files.find((x) => String(x.name || '') === 'extraction-report.json');
      const replayFile = files.find((x) => {
        const nm = String(x.name || '');
        return nm === 'replay.bin.gz' || nm.endsWith('.replay.bin.gz');
      });
      if (matchFile || rawFile) {
        merged.push({
          id: `drive-${folder.id}`,
          folderName: folder.name,
          folderId: folder.id,
          matchFileId: matchFile?.id || '',
          matchFileName: matchFile?.name || '',
          rawFileId: rawFile?.id || '',
          rawFileName: rawFile?.name || '',
          reportFileId: reportFile?.id || '',
          replayFileId: replayFile?.id || '',
          replayFileName: replayFile?.name || '',
          replayBytes: Number(replayFile?.size) > 0 ? Number(replayFile.size) : 0,
          siteMatchId: '',
          mapName: '',
          scoreSummary: '',
          createdAt: folder.createdTime || '',
          hasOverview: Boolean(overviewFile),
          hasDeep: Boolean(deepFile),
          hasReplay: Boolean(replayFile?.id),
          contractFormat: overviewFile ? 'cs2-ai-v1' : (legacyMatchFile ? 'legacy-dossier' : ''),
        });
      }
    }

    driveDemoIndexCache = { items: merged, at: Date.now() };
    return merged;
  } catch {
    return fromSheet;
  }
}

export function parseSheetRows(values) {
  if (!Array.isArray(values) || values.length < 2) return [];
  const headers = values[0].map((h) => String(h || '').trim());
  return values
    .slice(1)
    .filter((row) => Array.isArray(row) && row[0])
    .map((row) => {
      const obj = {};
      headers.forEach((h, idx) => {
        if (h) obj[h] = row[idx] !== undefined ? row[idx] : '';
      });
      return obj;
    });
}

export function createInitialLobby(mode = 'bo5', extra = {}) {
  const safeMode = mode === 'bo3' ? 'bo3' : 'bo5';
  const first = Math.random() < 0.5 ? 'A' : 'B';
  if (safeMode === 'bo3') {
    return {
      mode: 'bo3',
      vetoVersion: 2,
      step: 'ban1',
      turn: first,
      firstPicker: first,
      picks: { A: [], B: [] },
      bans: [],
      bannedBy: {},
      actions: [],
      ...extra,
    };
  }
  return {
    mode: 'bo5',
    step: 'pick',
    turn: first,
    firstPicker: first,
    submitted: { A: false, B: false },
    secretPicks: {},
    picks: { A: [], B: [] },
    bans: [],
    ...extra,
  };
}

export function publicLobby(state) {
  if (!state || (!state.step && !state.teamAssignment)) return {};
  const out = JSON.parse(JSON.stringify(state));
  if (out.mode === 'bo3') {
    if (out.vetoVersion !== 2) {
      const first = out.firstPicker === 'B' ? 'B' : 'A';
      return {
        mode: 'bo3',
        vetoVersion: 2,
        step: 'ban1',
        turn: first,
        firstPicker: first,
        picks: { A: [], B: [] },
        bans: [],
        bannedBy: {},
        actions: [],
        ...(out.teamAssignment ? { teamAssignment: out.teamAssignment } : {}),
      };
    }
    delete out.secretPicks;
    delete out.secretBans;
    return out;
  }
  if (out.step === 'pick' && !(out.submitted && out.submitted.A && out.submitted.B)) {
    out.picks = { A: [], B: [] };
    out.bans = [];
    delete out.secretPicks;
  }
  return out;
}

export function weightedDraw(items, weight) {
  const total = items.reduce((sum, item) => sum + weight(item), 0);
  if (!items.length || total <= 0) return null;
  let roll = Math.random() * total;
  for (let i = 0; i < items.length; i++) {
    roll -= weight(items[i]);
    if (roll < 0) return items[i];
  }
  return items[items.length - 1];
}

export function resolveLobby(s) {
  const picks = s.picks;
  const bans = s.bans || [];
  const unique = (side) =>
    picks[side].filter((id) => !picks[side === 'A' ? 'B' : 'A'].includes(id) && !bans.includes(id));
  const drawTwo = (side) => {
    const pool = unique(side);
    const out = [];
    while (pool.length && out.length < 2) {
      const id = weightedDraw(pool, (x) => 5 - picks[side].indexOf(x));
      out.push(id);
      pool.splice(pool.indexOf(id), 1);
    }
    return out.sort((x, y) => picks[side].indexOf(x) - picks[side].indexOf(y));
  };
  const a = drawTwo('A');
  const b = drawTwo('B');
  const shared = picks.A.filter((id) => picks.B.includes(id) && !bans.includes(id));
  if (a.length !== 2 || b.length !== 2 || !shared.length) {
    throw createError('ترکیب باقی‌مانده برای 5 مپ کامل نیست.', 400);
  }
  const common = weightedDraw(shared, (id) => 5 - picks.A.indexOf(id) + (5 - picks.B.indexOf(id)));
  const start = Math.random() < 0.5 ? 'A' : 'B';
  const other = start === 'A' ? 'B' : 'A';
  const first = start === 'A' ? a : b;
  const second = start === 'A' ? b : a;
  s.result = [first[0], second[0], first[1], second[1], common];
  s.resultSides = [start, other, start, other, 'shared'];
  s.orderStart = start;
  s.step = 'done';
}

export function resolveBo3Lobby(s, bo3MapIds) {
  const first = s.firstPicker === 'B' ? 'B' : 'A';
  const second = first === 'A' ? 'B' : 'A';
  const pickFirst = s.picks?.[first]?.[0];
  const pickSecond = s.picks?.[second]?.[0];
  const bans = s.bans || [];
  const remaining = bo3MapIds.filter(
    (id) => id !== pickFirst && id !== pickSecond && !bans.includes(id)
  );
  if (!pickFirst || !pickSecond || pickFirst === pickSecond || remaining.length !== 1) {
    throw createError('ترکیب باقی‌مانده برای 3 مپ کامل نیست.', 400);
  }
  const decider = remaining[0];
  s.result = [pickFirst, pickSecond, decider];
  s.resultSides = [first, second, 'decider'];
  s.orderStart = first;
  s.decider = decider;
  s.step = 'done';
}

export function lobbyAction(current, action, activeMaps) {
  const parsePoolFlag = (val, fallback) => {
    if (typeof val === 'boolean') return val;
    if (val !== undefined && val !== null && val !== '') return String(val).toLowerCase() !== 'false';
    return fallback;
  };
  const mapsList = (Array.isArray(activeMaps) ? activeMaps : []).map((m) => {
    if (typeof m === 'string') {
      return { id: String(m), name: String(m), active: true, bo3Active: true, bo5Active: true };
    }
    const isAct = m?.active !== undefined && m?.active !== '' ? parsePoolFlag(m.active, true) : true;
    const isBo3 = m?.bo3Active !== undefined && m?.bo3Active !== '' ? parsePoolFlag(m.bo3Active, isAct) : isAct;
    const isBo5 = m?.bo5Active !== undefined && m?.bo5Active !== '' ? parsePoolFlag(m.bo5Active, isAct) : isAct;
    return {
      id: String(m.id),
      name: String(m.name || ''),
      active: isAct,
      bo3Active: isBo3,
      bo5Active: isBo5,
    };
  });
  const bo3MapIds = mapsList.filter((m) => m.bo3Active !== false).map((m) => m.id);
  const activeMapIds = mapsList.filter((m) => m.bo5Active !== false).map((m) => m.id);

  let s = JSON.parse(JSON.stringify(current || {}));
  const act = action?.action;

  if (act === 'reset') {
    const nextMode = action?.mode || s.mode || 'bo5';
    return createInitialLobby(nextMode, s.teamAssignment ? { teamAssignment: s.teamAssignment } : {});
  }

  if (act === 'assignTeams') {
    const base = s.step ? s : createInitialLobby(s.mode || 'bo5');
    const a = Array.isArray(action?.teamA) ? action.teamA.map((id) => clean(id, 80)).filter(Boolean).slice(0, 5) : [];
    const b = Array.isArray(action?.teamB) ? action.teamB.map((id) => clean(id, 80)).filter(Boolean).slice(0, 5) : [];
    if (!a.length || a.length !== b.length) {
      throw createError('تعداد بازیکنان دو تیم باید برابر و حداقل یک نفر باشد.', 400);
    }
    const overlap = a.some((id) => b.includes(id));
    if (overlap) {
      throw createError('یک بازیکن نمی‌تواند هم‌زمان در هر دو تیم باشد.', 400);
    }
    base.teamAssignment = {
      teamA: a,
      teamB: b,
      weightLabel: clean(action?.weightLabel, 80),
      weekLabel: clean(action?.weekLabel, 80),
      avgCombinedA: num(action?.avgCombinedA),
      avgCombinedB: num(action?.avgCombinedB),
      avgWeeklyA: num(action?.avgWeeklyA),
      avgWeeklyB: num(action?.avgWeeklyB),
      avgOverallA: num(action?.avgOverallA),
      avgOverallB: num(action?.avgOverallB),
      balancePct: Math.min(100, Math.round(num(action?.balancePct))),
      updatedAt: new Date().toISOString(),
    };
    return base;
  }

  if (act === 'clearTeams') {
    const base = s.step ? s : createInitialLobby(s.mode || 'bo5');
    delete base.teamAssignment;
    return base;
  }

  if (s.mode === 'bo3') {
    if (s.vetoVersion !== 2) {
      const first = s.firstPicker === 'B' ? 'B' : 'A';
      s = {
        mode: 'bo3',
        vetoVersion: 2,
        step: 'ban1',
        turn: first,
        firstPicker: first,
        picks: { A: [], B: [] },
        bans: [],
        bannedBy: {},
        actions: [],
      };
    }

    const side = action.side;
    if (!['A', 'B'].includes(side)) {
      throw createError('تیم انتخاب‌شده معتبر نیست.', 400);
    }
    if (side !== s.turn) {
      throw createError('اکنون نوبت تیم دیگر است.', 400);
    }

    const pickedSet = new Set([...(s.picks?.A || []), ...(s.picks?.B || [])]);
    const bannedSet = new Set(s.bans || []);
    const mapId = String(action.mapId || action.picks?.[0] || '');

    if (!bo3MapIds.includes(mapId)) {
      throw createError('مپ انتخاب‌شده در مجموعهٔ مپ‌های فعال معتبر نیست.', 400);
    }
    if (pickedSet.has(mapId) || bannedSet.has(mapId)) {
      throw createError('این مپ قبلاً انتخاب یا بن شده است.', 400);
    }

    s.picks = s.picks || { A: [], B: [] };
    s.bans = s.bans || [];
    s.bannedBy = s.bannedBy || {};
    s.actions = s.actions || [];
    const first = s.firstPicker === 'B' ? 'B' : 'A';
    const other = side === 'A' ? 'B' : 'A';

    if (act === 'ban') {
      if (s.step !== 'ban1' && s.step !== 'ban2') {
        throw createError('در این مرحله امکان بن وجود ندارد.', 400);
      }
      s.bans.push(mapId);
      s.bannedBy[mapId] = side;
      s.actions.push({ step: s.step, side, mapId });

      if (s.step === 'ban1') {
        if (s.bans.length === 1) {
          s.turn = other;
        } else {
          s.step = 'pick';
          s.turn = first;
        }
      } else {
        if (s.bans.length === 3) {
          s.turn = other;
        } else {
          resolveBo3Lobby(s, bo3MapIds);
        }
      }
      return s;
    }

    if (act === 'pick' || act === 'submit') {
      if (s.step !== 'pick') {
        throw createError('در این مرحله نوبت پیک مپ نیست.', 400);
      }
      if (s.picks[side]?.length) {
        throw createError('این تیم قبلاً مپ خود را انتخاب کرده است.', 400);
      }
      s.picks[side] = [mapId];
      s.actions.push({ step: 'pick', side, mapId });
      if (!s.picks.A.length || !s.picks.B.length) {
        s.turn = other;
      } else {
        s.step = 'ban2';
        s.turn = first;
      }
      return s;
    }

    throw createError('درخواست درفت نامعتبر است.', 400);
  }

  if (act === 'submit') {
    const side = action.side;
    const p = action.picks;
    if (
      !['A', 'B'].includes(side) ||
      !Array.isArray(p) ||
      p.length !== 5 ||
      new Set(p).size !== 5 ||
      p.some((id) => !activeMapIds.includes(String(id)))
    ) {
      throw createError('برای هر تیم باید 5 مپ یکتای معتبر ثبت شود.', 400);
    }
    if (s.step && s.step !== 'pick') {
      throw createError('مرحله انتخاب تمام شده است.', 400);
    }
    if (s.turn && side !== s.turn) {
      throw createError('نوبت انتخاب تیم دیگر است.', 400);
    }
    s.mode = 'bo5';
    s.step = 'pick';
    s.secretPicks = s.secretPicks || {};
    s.submitted = s.submitted || { A: false, B: false };
    if (s.submitted[side]) {
      throw createError('انتخاب این تیم قبلا ثبت شده است.', 400);
    }
    s.firstPicker = s.firstPicker || s.turn || side;
    s.secretPicks[side] = p.map(String);
    s.submitted[side] = true;
    s.turn = side === 'A' ? 'B' : 'A';

    if (s.submitted.A && s.submitted.B) {
      s.picks = s.secretPicks;
      s.overlap = s.picks.A.filter((id) => s.picks.B.includes(id)).length;
      s.bans = [];
      s.bannedBy = {};
      if (s.overlap > 3) {
        s.step = 'repair';
        s.repairRemaining = s.overlap - 3;
        const other = s.firstPicker === 'A' ? 'B' : 'A';
        s.repairQueue = s.overlap === 4 ? [s.firstPicker] : [s.firstPicker, other];
        s.replaceTurn = s.repairQueue[0];
      } else {
        s.step = 'ban';
        s.turn = s.firstPicker;
      }
    }
  } else if (act === 'replace') {
    if (s.step !== 'repair' || action.side !== s.replaceTurn) {
      throw createError('جایگزینی در این مرحله مجاز نیست.', 400);
    }
    const i = s.picks[s.replaceTurn].indexOf(action.remove);
    const shared = s.picks.A.includes(action.remove) && s.picks.B.includes(action.remove);
    if (
      i < 0 ||
      !shared ||
      !activeMapIds.includes(String(action.add)) ||
      s.picks.A.includes(action.add) ||
      s.picks.B.includes(action.add)
    ) {
      throw createError('یک مپ مشترک و یک مپ انتخاب‌نشده را انتخاب کنید.', 400);
    }
    s.picks[s.replaceTurn][i] = String(action.add);
    s.repairQueue.shift();
    s.repairRemaining--;
    s.overlap = s.picks.A.filter((id) => s.picks.B.includes(id)).length;
    if (!s.repairRemaining) {
      s.step = 'ban';
      s.turn = s.firstPicker;
      delete s.replaceTurn;
    } else {
      s.replaceTurn = s.repairQueue[0];
    }
  } else if (act === 'ban') {
    if (s.step !== 'ban' || action.side !== s.turn) {
      throw createError('اکنون نوبت این تیم برای بن نیست.', 400);
    }
    const id = String(action.mapId);
    const shared = s.picks.A.filter((x) => s.picks.B.includes(x));
    const other = s.turn === 'A' ? 'B' : 'A';
    const opponentOnly = s.picks[other].filter((x) => !s.picks[s.turn].includes(x));
    const commonBans = s.bans.filter((x) => shared.includes(x)).length;
    const legal =
      shared.length === 1
        ? opponentOnly.includes(id)
        : shared.length === 2
          ? opponentOnly.includes(id) || (shared.includes(id) && commonBans < 1)
          : shared.includes(id);
    if (!legal || s.bans.includes(id)) {
      throw createError('این بن ترکیب نهایی را نامتوازن می‌کند.', 400);
    }
    s.bans.push(id);
    s.bannedBy[id] = s.turn;
    if (s.bans.length === 1) {
      s.turn = other;
    } else {
      resolveLobby(s);
    }
  } else {
    throw createError('درخواست درفت نامعتبر است.', 400);
  }

  return s;
}

export async function getSpreadsheetMeta(token) {
  return sheetsFetch(token, '?fields=properties.title,sheets(properties(sheetId,title))');
}

export async function ensureTabsAndSetup(token) {
  let meta = await getSpreadsheetMeta(token);
  const existingSheets = new Map(
    (meta.sheets || []).map((s) => [s.properties.title, s.properties.sheetId])
  );
  const requiredTabs = Object.keys(SHEET_HEADERS);
  const missingTabs = requiredTabs.filter((t) => !existingSheets.has(t));

  if (missingTabs.length) {
    await sheetsFetch(token, ':batchUpdate', {
      method: 'POST',
      body: JSON.stringify({
        requests: missingTabs.map((title) => ({ addSheet: { properties: { title } } })),
      }),
    });
    meta = await getSpreadsheetMeta(token);
  }

  const sheetIds = new Map(
    (meta.sheets || []).map((s) => [s.properties.title, s.properties.sheetId])
  );

  const query = requiredTabs.map((t) => `ranges=${encodeURIComponent(`${t}!A:Z`)}`).join('&');
  const batch = await sheetsFetch(token, `/values:batchGet?${query}`);
  const tabValues = {};
  (batch.valueRanges || []).forEach((vr, idx) => {
    tabValues[requiredTabs[idx]] = vr.values || [];
  });

  for (const tab of requiredTabs) {
    const vals = tabValues[tab] || [];
    if (!vals.length) {
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent(`${tab}!A1`)}?valueInputOption=RAW`,
        {
          method: 'PUT',
          body: JSON.stringify({ values: [SHEET_HEADERS[tab]] }),
        }
      );
      tabValues[tab] = [SHEET_HEADERS[tab]];
    }
  }

  const matchHeader = tabValues.Matches?.[0] || [];
  if (matchHeader.length && !matchHeader.includes('categoryId')) {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Matches!O1')}?valueInputOption=RAW`,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [['categoryId']] }),
      }
    );
  }

  const accHeader = tabValues.PlayerAccounts?.[0] || [];
  if (accHeader.length && !accHeader.includes('mustChangePassword')) {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('PlayerAccounts!E1')}?valueInputOption=RAW`,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [['mustChangePassword']] }),
      }
    );
  }
  const linkCols = ['linkedEmail', 'linkedAt', 'inviteTokenHash', 'inviteExpiresAt'];
  if (accHeader.length && linkCols.some((c) => !accHeader.includes(c))) {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('PlayerAccounts!F1:I1')}?valueInputOption=RAW`,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [linkCols] }),
      }
    );
  }

  const now = new Date().toISOString();
  const teamRows = parseSheetRows(tabValues.Teams);
  for (const defTeam of DEFAULT_TEAMS) {
    if (!teamRows.some((t) => String(t.id) === defTeam.id)) {
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent('Teams!A:E')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          body: JSON.stringify({ values: [[defTeam.id, defTeam.name, defTeam.tag, '', now]] }),
        }
      );
    }
  }

  const rawMapValues = tabValues.Maps || [];
  const vertigoRowIndices = [];
  for (let i = 1; i < rawMapValues.length; i++) {
    const rowId = String(rawMapValues[i][0] || '');
    const rowName = String(rawMapValues[i][1] || '').toLowerCase();
    if (rowId === 'map-vertigo' || rowName === 'vertigo') {
      vertigoRowIndices.push(i);
    }
  }
  if (vertigoRowIndices.length) {
    const mapSheetId = sheetIds.get('Maps');
    await sheetsFetch(token, ':batchUpdate', {
      method: 'POST',
      body: JSON.stringify({
        requests: vertigoRowIndices
          .sort((a, b) => b - a)
          .map((rowIndex) => ({
            deleteDimension: {
              range: {
                sheetId: mapSheetId,
                dimension: 'ROWS',
                startIndex: rowIndex,
                endIndex: rowIndex + 1,
              },
            },
          })),
      }),
    });
  }

  const mapsHeader = rawMapValues?.[0] || [];
  if (mapsHeader.length && (!mapsHeader.includes('bo3Active') || !mapsHeader.includes('bo5Active'))) {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Maps!F1:G1')}?valueInputOption=RAW`,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [['bo3Active', 'bo5Active']] }),
      }
    );
  }

  const currentMaps = parseSheetRows(rawMapValues).filter(
    (m) => String(m.id) !== 'map-vertigo' && String(m.name).toLowerCase() !== 'vertigo'
  );
  for (const defMap of DEFAULT_MAPS) {
    const exists = currentMaps.some(
      (m) => String(m.id) === defMap.id || String(m.name).toLowerCase() === defMap.name.toLowerCase()
    );
    if (!exists) {
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent('Maps!A:G')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          body: JSON.stringify({
            values: [[defMap.id, defMap.name, defMap.image || '', true, now, true, true]],
          }),
        }
      );
    }
  }

  const lobbyRows = parseSheetRows(tabValues.Lobby);
  if (!lobbyRows.length) {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Lobby!A:C')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({
          values: [['active', JSON.stringify(createInitialLobby()), now]],
        }),
      }
    );
  }
}

let sheetsBootstrapped = false;

export async function ensureSheetsBootstrapped(token) {
  if (!sheetsBootstrapped && token) {
    await ensureTabsAndSetup(token);
    sheetsBootstrapped = true;
  }
}

let storeHandlers = {
  prepareAndUploadDemoArchive: async () => null,
  commitDemoArchiveRecord: async () => {},
  onInvalidateAiCache: () => {},
};

export function configureSheetsStoreHandlers(handlers = {}) {
  if (typeof handlers.prepareAndUploadDemoArchive === 'function') {
    storeHandlers.prepareAndUploadDemoArchive = handlers.prepareAndUploadDemoArchive;
  }
  if (typeof handlers.commitDemoArchiveRecord === 'function') {
    storeHandlers.commitDemoArchiveRecord = handlers.commitDemoArchiveRecord;
  }
  if (typeof handlers.onInvalidateAiCache === 'function') {
    storeHandlers.onInvalidateAiCache = handlers.onInvalidateAiCache;
  }
}

export function notifyInvalidateAiCache() {
  storeHandlers.onInvalidateAiCache();
}

export async function getAppDataFromSheets(token) {
  if (!sheetsBootstrapped) {
    await ensureTabsAndSetup(token);
    sheetsBootstrapped = true;
  }

  const tabs = Object.values(SHEET_TABS);
  const query = tabs.map((t) => `ranges=${encodeURIComponent(`${t}!A:Z`)}`).join('&');
  const batch = await sheetsFetch(token, `/values:batchGet?${query}`);
  const tabValues = {};
  (batch.valueRanges || []).forEach((vr, idx) => {
    tabValues[tabs[idx]] = vr.values || [];
  });

  const rawPlayers = parseSheetRows(tabValues[SHEET_TABS.players]);
  const accountRows = parseSheetRows(tabValues[SHEET_TABS.playerAccounts]);
  const personalSummaryRows = parseSheetRows(tabValues[SHEET_TABS.personalSummaries]);
  const playerGoalRows = parseSheetRows(tabValues[SHEET_TABS.playerGoals]);
  const players = sanitizePlayersWithAccounts(rawPlayers, accountRows, personalSummaryRows, playerGoalRows);
  const rawTeams = parseSheetRows(tabValues[SHEET_TABS.teams]);
  const rawMaps = parseSheetRows(tabValues[SHEET_TABS.maps]).map((m) => {
    const isAct = String(m.active).toLowerCase() !== 'false';
    const isBo3 = m.bo3Active !== undefined && String(m.bo3Active).trim() !== ''
      ? String(m.bo3Active).toLowerCase() !== 'false'
      : isAct;
    const isBo5 = m.bo5Active !== undefined && String(m.bo5Active).trim() !== ''
      ? String(m.bo5Active).toLowerCase() !== 'false'
      : isAct;
    return {
      ...m,
      active: isAct,
      bo3Active: isBo3,
      bo5Active: isBo5,
    };
  });
  const categories = parseSheetRows(tabValues[SHEET_TABS.categories]);
  const matches = parseSheetRows(tabValues[SHEET_TABS.matches]).map((m) => ({
    ...m,
    score1: num(m.score1),
    score2: num(m.score2),
    categoryId: String(m.categoryId || ''),
    stats: safeJson(m.statsJson, []),
  }));
  const rounds = parseSheetRows(tabValues[SHEET_TABS.rounds]).map((r) => ({
    ...r,
    roundNo: num(r.roundNo),
  }));
  const lobbyRows = parseSheetRows(tabValues[SHEET_TABS.lobby]);
  const lobbyState = lobbyRows.length ? publicLobby(safeJson(lobbyRows[0].stateJson, {})) : {};
  let medals = parseSheetRows(tabValues[SHEET_TABS.medals]);

  const existingMedalKeys = new Set(medals.map((m) => String(m.id)));
  const missingMedals = [];
  matches.forEach((match) => {
    const hasMatchMedal = medals.some((m) => m.scope === 'match' && String(m.refId) === String(match.id));
    if (!hasMatchMedal) {
      computeMatchMedalRecords(match, medals).forEach((rec) => {
        if (!existingMedalKeys.has(rec.id)) {
          existingMedalKeys.add(rec.id);
          missingMedals.push(rec);
        }
      });
    }
  });
  categories.forEach((cat) => {
    const catMatches = matches.filter((m) => String(m.categoryId || '') === String(cat.id));
    if (!catMatches.length) return;
    const hasWeeklyMedal = medals.some((m) => m.scope === 'weekly' && String(m.refId) === String(cat.id));
    if (!hasWeeklyMedal) {
      computeWeeklyMedalRecords(cat, catMatches, medals).forEach((rec) => {
        if (!existingMedalKeys.has(rec.id)) {
          existingMedalKeys.add(rec.id);
          missingMedals.push(rec);
        }
      });
    }
  });
  if (missingMedals.length) {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Medals!A:I')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({
          values: missingMedals.map((r) => [
            r.id,
            r.medalKey,
            r.scope,
            r.playerId,
            r.refId,
            r.refLabel,
            r.refDate,
            r.awardedAt,
            r.valueLabel,
          ]),
        }),
      }
    );
    medals = [...medals, ...missingMedals];
  }

  const demoArchives = parseSheetRows(tabValues[SHEET_TABS.demoArchives]);

  return {
    players,
    teams: rawTeams.length ? rawTeams : DEFAULT_TEAMS,
    maps: rawMaps.length ? rawMaps : DEFAULT_MAPS,
    categories,
    matches,
    rounds,
    medals,
    demoArchives,
    lobbyState,
  };
}

export function resolveAccountMutation({ targetPlayerId, existingAccount, usernameInput, passwordInput, clearAccount }) {
  if (clearAccount) {
    return { action: 'delete' };
  }
  const hasUsername = usernameInput !== undefined;
  const hasPassword = passwordInput !== undefined && String(passwordInput) !== '';
  if (!hasUsername && !hasPassword) {
    return { action: 'keep' };
  }
  const username = normalizeUsername(hasUsername ? usernameInput : existingAccount?.username || '');
  if (!username) {
    if (hasPassword) {
      throw createError('برای تنظیم رمز عبور، نام کاربری را هم وارد کنید.', 400);
    }
    return { action: 'keep' };
  }
  validateUsernameFormat(username);
  let passwordHash = existingAccount?.passwordHash || '';
  let mustChangePassword =
    String(existingAccount?.mustChangePassword || '').toLowerCase() === 'true' ? 'true' : 'false';
  if (hasPassword) {
    passwordHash = hashPassword(passwordInput);
    mustChangePassword = 'true';
  } else if (!passwordHash) {
    throw createError('برای ساخت حساب ورود بازیکن، رمز عبور (حداقل ۴ کاراکتر) وارد کنید.', 400);
  }
  return {
    action: 'upsert',
    record: {
      playerId: String(targetPlayerId),
      username,
      passwordHash,
      updatedAt: new Date().toISOString(),
      mustChangePassword,
      linkedEmail: normalizeLinkedEmail(existingAccount?.linkedEmail || ''),
      linkedAt: normalizeLinkedEmail(existingAccount?.linkedEmail || '') ? String(existingAccount?.linkedAt || '') : '',
      inviteTokenHash: String(existingAccount?.inviteTokenHash || ''),
      inviteExpiresAt: String(existingAccount?.inviteExpiresAt || ''),
    },
  };
}

export async function savePlayerToSheet(token, item) {
  const name = clean(item.name, 60);
  const teamId = clean(item.teamId, 80);
  if (!name) throw createError('نام بازیکن را وارد کنید.', 400);

  const batch = await sheetsFetch(
    token,
    `/values:batchGet?ranges=${encodeURIComponent('Players!A:E')}&ranges=${encodeURIComponent('PlayerAccounts!A:I')}`
  );
  const rows = batch.valueRanges?.[0]?.values || [];
  const rawAccRows = batch.valueRanges?.[1]?.values || [];
  const accountObjs = parseSheetRows(rawAccRows);
  const now = new Date().toISOString();

  let targetPlayerId = item.id ? clean(item.id, 80) : '';
  if (isSyntheticPublicUserId(targetPlayerId)) {
    throw createError('شناسهٔ کاربر عمومی نمی‌تواند به فهرست بازیکنان کلاب اضافه شود.', 400);
  }
  let foundRowIndex = -1;
  if (targetPlayerId) {
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]) === targetPlayerId) {
        foundRowIndex = i;
        break;
      }
    }
    if (foundRowIndex < 0) {
      targetPlayerId = '';
    }
  }
  if (!targetPlayerId) {
    targetPlayerId = uid();
  }

  const existingAcc = accountObjs.find((a) => String(a.playerId) === String(targetPlayerId)) || null;
  const mutation = resolveAccountMutation({
    targetPlayerId,
    existingAccount: existingAcc,
    usernameInput: item.username,
    passwordInput: item.password,
    clearAccount: Boolean(item.clearAccount),
  });

  if (mutation.action === 'upsert') {
    const conflict = accountObjs.find(
      (a) =>
        String(a.playerId) !== String(targetPlayerId) &&
        canonicalUsername(a.username) === canonicalUsername(mutation.record.username)
    );
    if (conflict) {
      throw createError('این نام کاربری قبلاً برای بازیکن دیگری ثبت شده است.', 400);
    }
  }

  if (foundRowIndex >= 0) {
    const image = item.image ? await uploadImageToDrive(token, item.image) : rows[foundRowIndex][3] || '';
    const createdAt = rows[foundRowIndex][4] || now;
    const rowNum = foundRowIndex + 1;
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent(`Players!A${rowNum}:E${rowNum}`)}?valueInputOption=RAW`,
      {
        method: 'PUT',
        body: JSON.stringify({
          values: [[targetPlayerId, name, teamId, image, createdAt]],
        }),
      }
    );
  } else {
    const imageUrl = await uploadImageToDrive(token, item.image);
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Players!A:E')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({
          values: [[targetPlayerId, name, teamId, imageUrl, now]],
        }),
      }
    );
  }

  await applyPlayerAccountSheetMutation(token, rawAccRows, targetPlayerId, mutation);
}

export async function applyPlayerAccountSheetMutation(token, rawAccRows, targetPlayerId, mutation) {
  if (mutation.action === 'delete') {
    const deleteIndices = [];
    for (let i = 1; i < rawAccRows.length; i++) {
      if (String(rawAccRows[i][0] || '') === String(targetPlayerId)) {
        deleteIndices.push(i);
      }
    }
    if (deleteIndices.length) {
      const meta = await getSpreadsheetMeta(token);
      const accSheetId = (meta.sheets || []).find((s) => s.properties.title === SHEET_TABS.playerAccounts)?.properties?.sheetId;
      if (accSheetId !== undefined) {
        await sheetsFetch(token, ':batchUpdate', {
          method: 'POST',
          body: JSON.stringify({
            requests: deleteIndices
              .sort((a, b) => b - a)
              .map((rowIndex) => ({
                deleteDimension: {
                  range: {
                    sheetId: accSheetId,
                    dimension: 'ROWS',
                    startIndex: rowIndex,
                    endIndex: rowIndex + 1,
                  },
                },
              })),
          }),
        });
      }
    }
  } else if (mutation.action === 'upsert') {
    let accRowIndex = -1;
    for (let i = 1; i < rawAccRows.length; i++) {
      if (String(rawAccRows[i][0] || '') === String(targetPlayerId)) {
        accRowIndex = i;
        break;
      }
    }
    const r = mutation.record;
    if (accRowIndex >= 0) {
      const rowNum = accRowIndex + 1;
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent(`PlayerAccounts!A${rowNum}:I${rowNum}`)}?valueInputOption=RAW`,
        {
          method: 'PUT',
          body: JSON.stringify({
            values: [[
              r.playerId,
              r.username,
              r.passwordHash,
              r.updatedAt,
              r.mustChangePassword || 'false',
              normalizeLinkedEmail(r.linkedEmail || ''),
              r.linkedAt || '',
              r.inviteTokenHash || '',
              r.inviteExpiresAt || '',
            ]],
          }),
        }
      );
    } else {
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent('PlayerAccounts!A:I')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          body: JSON.stringify({
            values: [[
              r.playerId,
              r.username,
              r.passwordHash,
              r.updatedAt,
              r.mustChangePassword || 'false',
              normalizeLinkedEmail(r.linkedEmail || ''),
              r.linkedAt || '',
              r.inviteTokenHash || '',
              r.inviteExpiresAt || '',
            ]],
          }),
        }
      );
    }
  }
}

export async function savePlayerAccountToSheet(token, item) {
  const targetPlayerId = clean(item?.playerId, 80);
  if (!targetPlayerId || isSyntheticPublicUserId(targetPlayerId)) throw createError('بازیکن را انتخاب کنید.', 400);

  const batch = await sheetsFetch(
    token,
    `/values:batchGet?ranges=${encodeURIComponent('Players!A:E')}&ranges=${encodeURIComponent('PlayerAccounts!A:I')}`
  );
  const playerRows = batch.valueRanges?.[0]?.values || [];
  const rawAccRows = batch.valueRanges?.[1]?.values || [];
  const playerExists = playerRows.slice(1).some((r) => String(r[0] || '') === targetPlayerId);
  if (!playerExists) throw createError('بازیکن مورد نظر یافت نشد.', 404);

  const accountObjs = parseSheetRows(rawAccRows);
  const existingAcc = accountObjs.find((a) => String(a.playerId) === targetPlayerId) || null;
  const mutation = resolveAccountMutation({
    targetPlayerId,
    existingAccount: existingAcc,
    usernameInput: item.username,
    passwordInput: item.password,
    clearAccount: Boolean(item.clearAccount),
  });

  if (mutation.action === 'upsert') {
    const conflict = accountObjs.find(
      (a) =>
        String(a.playerId) !== targetPlayerId &&
        canonicalUsername(a.username) === canonicalUsername(mutation.record.username)
    );
    if (conflict) {
      throw createError('این نام کاربری قبلاً برای بازیکن دیگری ثبت شده است.', 400);
    }
  }

  await applyPlayerAccountSheetMutation(token, rawAccRows, targetPlayerId, mutation);
}

export async function syncScopesToMedalsSheet(token, scopeRefs) {
  const validRefs = (scopeRefs || []).filter((x) => x && x.scope && x.refId);
  if (!validRefs.length) return;

  const query = ['Matches!A:O', 'Categories!A:D', 'Medals!A:I']
    .map((r) => `ranges=${encodeURIComponent(r)}`)
    .join('&');
  const batch = await sheetsFetch(token, `/values:batchGet?${query}`);
  const matchRows = parseSheetRows(batch.valueRanges?.[0]?.values || []).map((m) => ({
    ...m,
    score1: num(m.score1),
    score2: num(m.score2),
    categoryId: String(m.categoryId || ''),
    stats: safeJson(m.statsJson, []),
  }));
  const catRows = parseSheetRows(batch.valueRanges?.[1]?.values || []);
  const rawMedalValues = batch.valueRanges?.[2]?.values || [];
  const existingMedals = parseSheetRows(rawMedalValues);

  let nextMedals = [...existingMedals];
  const replaceSet = new Set(validRefs.map((x) => `${x.scope}:${x.refId}`));

  validRefs.forEach(({ scope, refId }) => {
    if (scope === 'match') {
      const m = matchRows.find((item) => String(item.id) === String(refId));
      const computed = m ? computeMatchMedalRecords(m, existingMedals) : [];
      nextMedals = upsertMedalsScope(nextMedals, 'match', refId, computed);
    } else if (scope === 'weekly') {
      const cat = catRows.find((c) => String(c.id) === String(refId));
      const catMatches = cat ? matchRows.filter((item) => String(item.categoryId || '') === String(cat.id)) : [];
      const computed = cat ? computeWeeklyMedalRecords(cat, catMatches, existingMedals) : [];
      nextMedals = upsertMedalsScope(nextMedals, 'weekly', refId, computed);
    }
  });

  const meta = await getSpreadsheetMeta(token);
  const medalsSheetId = (meta.sheets || []).find((s) => s.properties.title === SHEET_TABS.medals)?.properties?.sheetId;
  const deleteIndices = [];
  for (let i = 1; i < rawMedalValues.length; i++) {
    const rScope = String(rawMedalValues[i][2] || '');
    const rRefId = String(rawMedalValues[i][4] || '');
    if (replaceSet.has(`${rScope}:${rRefId}`)) {
      deleteIndices.push(i);
    }
  }
  if (medalsSheetId !== undefined && deleteIndices.length) {
    await sheetsFetch(token, ':batchUpdate', {
      method: 'POST',
      body: JSON.stringify({
        requests: deleteIndices
          .sort((a, b) => b - a)
          .map((rowIndex) => ({
            deleteDimension: {
              range: {
                sheetId: medalsSheetId,
                dimension: 'ROWS',
                startIndex: rowIndex,
                endIndex: rowIndex + 1,
              },
            },
          })),
      }),
    });
  }

  const toAppend = nextMedals.filter((m) => replaceSet.has(`${m.scope}:${m.refId}`));
  if (toAppend.length) {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Medals!A:I')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({
          values: toAppend.map((r) => [
            r.id,
            r.medalKey,
            r.scope,
            r.playerId,
            r.refId,
            r.refLabel,
            r.refDate,
            r.awardedAt,
            r.valueLabel,
          ]),
        }),
      }
    );
  }
}

export async function saveCategoryToSheet(token, item) {
  const name = clean(item.name, 80);
  const description = clean(item.description, 300);
  if (!name) throw createError('نام دسته را وارد کنید.', 400);

  const res = await sheetsFetch(token, `/values/${encodeURIComponent('Categories!A:D')}`);
  const rows = res.values || [];
  const now = new Date().toISOString();
  let catId = item.id ? clean(item.id, 80) : '';
  let updatedExisting = false;

  if (catId) {
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0] || '') === catId) {
        const createdAt = rows[i][3] || now;
        const rowNum = i + 1;
        await sheetsFetch(
          token,
          `/values/${encodeURIComponent(`Categories!A${rowNum}:D${rowNum}`)}?valueInputOption=RAW`,
          {
            method: 'PUT',
            body: JSON.stringify({
              values: [[catId, name, description, createdAt]],
            }),
          }
        );
        updatedExisting = true;
        break;
      }
    }
  }

  if (!updatedExisting) {
    catId = catId || uid();
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Categories!A:D')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({
          values: [[catId, name, description, now]],
        }),
      }
    );
  }

  const affectedCats = new Set([catId]);
  if (Array.isArray(item.matchIds)) {
    const selected = new Set(item.matchIds.map((x) => String(x)));
    const matchRes = await sheetsFetch(token, `/values/${encodeURIComponent('Matches!A:O')}`);
    const matchRows = matchRes.values || [];
    const data = [];
    for (let i = 1; i < matchRows.length; i++) {
      const mId = String(matchRows[i][0] || '');
      const currentCat = String(matchRows[i][14] || '');
      if (selected.has(mId) && currentCat !== catId) {
        if (currentCat) affectedCats.add(currentCat);
        data.push({ range: `Matches!O${i + 1}`, values: [[catId]] });
      } else if (!selected.has(mId) && currentCat === catId) {
        data.push({ range: `Matches!O${i + 1}`, values: [['']] });
      }
    }
    if (data.length) {
      await sheetsFetch(token, '/values:batchUpdate', {
        method: 'POST',
        body: JSON.stringify({ valueInputOption: 'RAW', data }),
      });
    }
  }
  await syncScopesToMedalsSheet(
    token,
    Array.from(affectedCats).map((id) => ({ scope: 'weekly', refId: id }))
  );
}

export async function saveMapToSheet(token, item) {
  const mapId = item?.id ? clean(item.id, 80) : '';
  const now = new Date().toISOString();
  const parseFlag = (val, fallback) => {
    if (typeof val === 'boolean') return val;
    if (val !== undefined && val !== null && val !== '') return String(val).toLowerCase() !== 'false';
    return fallback;
  };
  if (mapId) {
    const res = await sheetsFetch(token, `/values/${encodeURIComponent('Maps!A:G')}`);
    const rows = res.values || [];
    const header = rows[0] || [];
    if (!header.includes('bo3Active') || !header.includes('bo5Active')) {
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent('Maps!F1:G1')}?valueInputOption=RAW`,
        {
          method: 'PUT',
          body: JSON.stringify({ values: [['bo3Active', 'bo5Active']] }),
        }
      );
    }
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0] || '') === mapId) {
        const existingName = String(rows[i][1] || '');
        const existingImage = String(rows[i][2] || '');
        const existingActive = String(rows[i][3]).toLowerCase() !== 'false';
        const createdAt = rows[i][4] || now;
        const existingBo3 = rows[i][5] !== undefined && String(rows[i][5]).trim() !== ''
          ? String(rows[i][5]).toLowerCase() !== 'false'
          : existingActive;
        const existingBo5 = rows[i][6] !== undefined && String(rows[i][6]).trim() !== ''
          ? String(rows[i][6]).toLowerCase() !== 'false'
          : existingActive;
        const nextName = item.name !== undefined && clean(item.name, 60) ? clean(item.name, 60) : existingName;
        const nextImage = item.image !== undefined && String(item.image || '').trim()
          ? await uploadImageToDrive(token, item.image)
          : existingImage;
        const hasPoolField = item.bo3Active !== undefined || item.bo5Active !== undefined;
        let nextBo3 = existingBo3;
        let nextBo5 = existingBo5;
        let nextActive = existingActive;
        if (hasPoolField) {
          nextBo3 = parseFlag(item.bo3Active, existingBo3);
          nextBo5 = parseFlag(item.bo5Active, existingBo5);
          nextActive = Boolean(nextBo3 || nextBo5);
        } else if (item.active !== undefined) {
          nextActive = parseFlag(item.active, existingActive);
          nextBo3 = nextActive;
          nextBo5 = nextActive;
        }
        const rowNum = i + 1;
        await sheetsFetch(
          token,
          `/values/${encodeURIComponent(`Maps!A${rowNum}:G${rowNum}`)}?valueInputOption=RAW`,
          {
            method: 'PUT',
            body: JSON.stringify({
              values: [[mapId, nextName, nextImage, nextActive, createdAt, nextBo3, nextBo5]],
            }),
          }
        );
        return { id: mapId, active: nextActive, bo3Active: nextBo3, bo5Active: nextBo5 };
      }
    }
    throw createError('مپ مورد نظر یافت نشد.', 404);
  }
  const name = clean(item?.name, 60);
  if (!name) throw createError('نام مپ را وارد کنید.', 400);
  const imageUrl = await uploadImageToDrive(token, item?.image);
  const baseActive = item?.active !== undefined ? parseFlag(item.active, true) : true;
  const hasBo3 = item?.bo3Active !== undefined;
  const hasBo5 = item?.bo5Active !== undefined;
  const nextBo3 = hasBo3 ? parseFlag(item.bo3Active, true) : baseActive;
  const nextBo5 = hasBo5 ? parseFlag(item.bo5Active, true) : baseActive;
  const nextActive = hasBo3 || hasBo5 ? Boolean(nextBo3 || nextBo5) : baseActive;
  const newId = uid();
  await sheetsFetch(
    token,
    `/values/${encodeURIComponent('Maps!A:G')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      body: JSON.stringify({
        values: [[newId, name, imageUrl, nextActive, now, nextBo3, nextBo5]],
      }),
    }
  );
  return { id: newId, active: nextActive, bo3Active: nextBo3, bo5Active: nextBo5 };
}

export async function saveMatchToSheet(token, m, driveToken = '') {
  const isEdit = Boolean(m.id);
  const id = isEdit ? clean(m.id, 80) : uid();
  const t1 = clean(m.team1Id, 80);
  const t2 = clean(m.team2Id, 80);
  const categoryId = clean(m.categoryId, 80);
  const score1 = num(m.score1);
  const score2 = num(m.score2);
  const players = Array.isArray(m.players) ? m.players : [];
  const stats = players.map((p) => ({
    playerId: clean(p.playerId, 80),
    kills: num(p.kills ?? p.k),
    deaths: num(p.deaths ?? p.d),
    assists: num(p.assists ?? p.a),
    hs: num(p.hs ?? p.hsPct),
    ...(p.headshots != null ? { headshots: num(p.headshots) } : {}),
    damage: num(p.damage ?? p.dmg),
    adr: num(p.adr),
    ef: num(p.ef ?? p.enemiesFlashed),
    ud: num(p.ud ?? p.utilityDamage),
    mvp: typeof (p.mvp ?? p.mvps) === 'boolean' ? ((p.mvp ?? p.mvps) ? 1 : 0) : num(p.mvp ?? p.mvps),
    teamId: clean(p.teamId, 80),
  }));
  const now = new Date().toISOString();
  const parsedDate = new Date(m.date || Date.now());
  const matchDate = Number.isNaN(parsedDate.getTime()) ? now : parsedDate.toISOString();
  const winnerId = score1 === score2 ? '' : score1 > score2 ? t1 : t2;
  const rounds = Array.isArray(m.rounds) ? m.rounds : [];

  if (isEdit) {
    const existingRes = await sheetsFetch(token, `/values/${encodeURIComponent('Matches!A:O')}`);
    const rows = existingRes.values || [];
    let foundRowIndex = -1;
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0] || '') === id) {
        foundRowIndex = i;
        break;
      }
    }
    if (foundRowIndex < 0) {
      throw createError('مسابقه مورد نظر برای ویرایش پیدا نشد.', 404);
    }

    const preparedDemo = m.demoJobId
      ? await storeHandlers.prepareAndUploadDemoArchive({
          token,
          driveToken,
          matchId: id,
          matchInput: m,
          score1,
          score2,
          t1,
          t2,
          matchDate,
        })
      : null;

    const prevCategoryId = String(rows[foundRowIndex][14] || '');
    const createdAt = rows[foundRowIndex][13] || now;
    const rowNum = foundRowIndex + 1;
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent(`Matches!A${rowNum}:O${rowNum}`)}?valueInputOption=RAW`,
      {
        method: 'PUT',
        body: JSON.stringify({
          values: [
            [
              id,
              matchDate,
              clean(m.mapId, 80),
              clean(m.mapName, 60),
              t1,
              clean(m.team1Name, 60),
              t2,
              clean(m.team2Name, 60),
              score1,
              score2,
              winnerId,
              clean(m.notes, 300),
              JSON.stringify(stats),
              createdAt,
              categoryId,
            ],
          ],
        }),
      }
    );

    const meta = await getSpreadsheetMeta(token);
    const roundsSheetId = (meta.sheets || []).find(
      (s) => s.properties.title === SHEET_TABS.rounds
    )?.properties?.sheetId;
    if (roundsSheetId !== undefined) {
      const roundsCol = await sheetsFetch(token, `/values/${encodeURIComponent('Rounds!A:B')}`);
      const rRows = roundsCol.values || [];
      const roundIndices = [];
      for (let i = 1; i < rRows.length; i++) {
        if (String(rRows[i][1] || '') === id) {
          roundIndices.push(i);
        }
      }
      if (roundIndices.length) {
        await sheetsFetch(token, ':batchUpdate', {
          method: 'POST',
          body: JSON.stringify({
            requests: roundIndices
              .sort((a, b) => b - a)
              .map((rowIndex) => ({
                deleteDimension: {
                  range: {
                    sheetId: roundsSheetId,
                    dimension: 'ROWS',
                    startIndex: rowIndex,
                    endIndex: rowIndex + 1,
                  },
                },
              })),
          }),
        });
      }
    }

    if (rounds.length) {
      const roundValues = rounds.map((r, i) => [uid(), id, i + 1, clean(r.winnerId, 80), now]);
      await sheetsFetch(
        token,
        `/values/${encodeURIComponent('Rounds!A:E')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          body: JSON.stringify({ values: roundValues }),
        }
      );
    }

    const medalScopes = [{ scope: 'match', refId: id }];
    if (categoryId) medalScopes.push({ scope: 'weekly', refId: categoryId });
    if (prevCategoryId && prevCategoryId !== categoryId) medalScopes.push({ scope: 'weekly', refId: prevCategoryId });
    await syncScopesToMedalsSheet(token, medalScopes);
    if (preparedDemo) {
      await storeHandlers.commitDemoArchiveRecord({ token, prepared: preparedDemo });
    }
    return { id, preparedDemo };
  }

  const preparedDemo = m.demoJobId
    ? await storeHandlers.prepareAndUploadDemoArchive({
        token,
        driveToken,
        matchId: id,
        matchInput: m,
        score1,
        score2,
        t1,
        t2,
        matchDate,
      })
    : null;

  await sheetsFetch(
    token,
    `/values/${encodeURIComponent('Matches!A:O')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      body: JSON.stringify({
        values: [
          [
            id,
            matchDate,
            clean(m.mapId, 80),
            clean(m.mapName, 60),
            t1,
            clean(m.team1Name, 60),
            t2,
            clean(m.team2Name, 60),
            score1,
            score2,
            winnerId,
            clean(m.notes, 300),
            JSON.stringify(stats),
            now,
            categoryId,
          ],
        ],
      }),
    }
  );

  if (rounds.length) {
    const roundValues = rounds.map((r, i) => [uid(), id, i + 1, clean(r.winnerId, 80), now]);
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Rounds!A:E')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({ values: roundValues }),
      }
    );
  }

  const medalScopes = [{ scope: 'match', refId: id }];
  if (categoryId) medalScopes.push({ scope: 'weekly', refId: categoryId });
  await syncScopesToMedalsSheet(token, medalScopes);

  if (preparedDemo) {
    await storeHandlers.commitDemoArchiveRecord({ token, prepared: preparedDemo });
  }
  return { id, preparedDemo };
}

export async function deleteFromSheet(token, key, targetId) {
  const tabName = SHEET_TABS[key];
  const meta = await getSpreadsheetMeta(token);
  const sheetMap = new Map(
    (meta.sheets || []).map((s) => [s.properties.title, s.properties.sheetId])
  );
  const sheetId = sheetMap.get(tabName);
  if (sheetId === undefined) return;

  const colRes = await sheetsFetch(token, `/values/${encodeURIComponent(`${tabName}!A:A`)}`);
  const rows = colRes.values || [];
  const rowIndices = [];
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0] || '') === String(targetId)) {
      rowIndices.push(i);
    }
  }

  let deletedMatchCategoryId = '';
  if (key === 'matches' && sheetMap.has(SHEET_TABS.matches)) {
    const mRes = await sheetsFetch(token, `/values/${encodeURIComponent('Matches!A:O')}`);
    const mRows = mRes.values || [];
    for (let i = 1; i < mRows.length; i++) {
      if (String(mRows[i][0] || '') === String(targetId)) {
        deletedMatchCategoryId = String(mRows[i][14] || '');
        break;
      }
    }
  }

  if (rowIndices.length) {
    await sheetsFetch(token, ':batchUpdate', {
      method: 'POST',
      body: JSON.stringify({
        requests: rowIndices
          .sort((a, b) => b - a)
          .map((rowIndex) => ({
            deleteDimension: {
              range: {
                sheetId,
                dimension: 'ROWS',
                startIndex: rowIndex,
                endIndex: rowIndex + 1,
              },
            },
          })),
      }),
    });
  }

  if (key === 'categories' && sheetMap.has(SHEET_TABS.matches)) {
    const matchRes = await sheetsFetch(token, `/values/${encodeURIComponent('Matches!A:O')}`);
    const mRows = matchRes.values || [];
    const data = [];
    for (let i = 1; i < mRows.length; i++) {
      if (String(mRows[i][14] || '') === String(targetId)) {
        data.push({ range: `Matches!O${i + 1}`, values: [['']] });
      }
    }
    if (data.length) {
      await sheetsFetch(token, '/values:batchUpdate', {
        method: 'POST',
        body: JSON.stringify({ valueInputOption: 'RAW', data }),
      });
    }
    if (sheetMap.has(SHEET_TABS.medals)) {
      await syncScopesToMedalsSheet(token, [{ scope: 'weekly', refId: targetId }]);
    }
  }

  if (key === 'matches') {
    if (sheetMap.has(SHEET_TABS.rounds)) {
      const roundsCol = await sheetsFetch(token, `/values/${encodeURIComponent('Rounds!A:B')}`);
      const rRows = roundsCol.values || [];
      const roundIndices = [];
      for (let i = 1; i < rRows.length; i++) {
        if (String(rRows[i][1] || '') === String(targetId)) {
          roundIndices.push(i);
        }
      }
      if (roundIndices.length) {
        const roundsSheetId = sheetMap.get(SHEET_TABS.rounds);
        await sheetsFetch(token, ':batchUpdate', {
          method: 'POST',
          body: JSON.stringify({
            requests: roundIndices
              .sort((a, b) => b - a)
              .map((rowIndex) => ({
                deleteDimension: {
                  range: {
                    sheetId: roundsSheetId,
                    dimension: 'ROWS',
                    startIndex: rowIndex,
                    endIndex: rowIndex + 1,
                  },
                },
              })),
          }),
        });
      }
    }
    if (sheetMap.has(SHEET_TABS.medals)) {
      const medalScopes = [{ scope: 'match', refId: targetId }];
      if (deletedMatchCategoryId) medalScopes.push({ scope: 'weekly', refId: deletedMatchCategoryId });
      await syncScopesToMedalsSheet(token, medalScopes);
    }
    if (sheetMap.has(SHEET_TABS.demoArchives)) {
      const daSheetId = sheetMap.get(SHEET_TABS.demoArchives);
      const daRes = await sheetsFetch(token, `/values/${encodeURIComponent('DemoArchives!A:I')}`);
      const daRows = daRes.values || [];
      const daIndices = [];
      for (let i = 1; i < daRows.length; i++) {
        if (String(daRows[i][8] || '') === String(targetId)) {
          daIndices.push(i);
        }
      }
      if (daIndices.length) {
        await sheetsFetch(token, ':batchUpdate', {
          method: 'POST',
          body: JSON.stringify({
            requests: daIndices
              .sort((a, b) => b - a)
              .map((rowIndex) => ({
                deleteDimension: {
                  range: {
                    sheetId: daSheetId,
                    dimension: 'ROWS',
                    startIndex: rowIndex,
                    endIndex: rowIndex + 1,
                  },
                },
              })),
          }),
        });
      }
    }
  }

  if (key === 'players' && sheetMap.has(SHEET_TABS.medals)) {
    const medalsSheetId = sheetMap.get(SHEET_TABS.medals);
    const mRes = await sheetsFetch(token, `/values/${encodeURIComponent('Medals!A:D')}`);
    const mRows = mRes.values || [];
    const medalIndices = [];
    for (let i = 1; i < mRows.length; i++) {
      if (String(mRows[i][3] || '') === String(targetId)) {
        medalIndices.push(i);
      }
    }
    if (medalIndices.length) {
      await sheetsFetch(token, ':batchUpdate', {
        method: 'POST',
        body: JSON.stringify({
          requests: medalIndices
            .sort((a, b) => b - a)
            .map((rowIndex) => ({
              deleteDimension: {
                range: {
                  sheetId: medalsSheetId,
                  dimension: 'ROWS',
                  startIndex: rowIndex,
                  endIndex: rowIndex + 1,
                },
              },
            })),
        }),
      });
    }
  }

  if (key === 'players' && sheetMap.has(SHEET_TABS.playerAccounts)) {
    const accSheetId = sheetMap.get(SHEET_TABS.playerAccounts);
    const aRes = await sheetsFetch(token, `/values/${encodeURIComponent('PlayerAccounts!A:A')}`);
    const aRows = aRes.values || [];
    const accIndices = [];
    for (let i = 1; i < aRows.length; i++) {
      if (String(aRows[i][0] || '') === String(targetId)) {
        accIndices.push(i);
      }
    }
    if (accIndices.length) {
      await sheetsFetch(token, ':batchUpdate', {
        method: 'POST',
        body: JSON.stringify({
          requests: accIndices
            .sort((a, b) => b - a)
            .map((rowIndex) => ({
              deleteDimension: {
                range: {
                  sheetId: accSheetId,
                  dimension: 'ROWS',
                  startIndex: rowIndex,
                  endIndex: rowIndex + 1,
                },
              },
            })),
        }),
      });
    }
  }

  if (key === 'players' && sheetMap.has(SHEET_TABS.personalSummaries)) {
    const psSheetId = sheetMap.get(SHEET_TABS.personalSummaries);
    const psRes = await sheetsFetch(token, `/values/${encodeURIComponent('PersonalSummaries!A:A')}`);
    const psRows = psRes.values || [];
    const psIndices = [];
    for (let i = 1; i < psRows.length; i++) {
      if (String(psRows[i][0] || '') === String(targetId)) {
        psIndices.push(i);
      }
    }
    if (psIndices.length) {
      await sheetsFetch(token, ':batchUpdate', {
        method: 'POST',
        body: JSON.stringify({
          requests: psIndices
            .sort((a, b) => b - a)
            .map((rowIndex) => ({
              deleteDimension: {
                range: {
                  sheetId: psSheetId,
                  dimension: 'ROWS',
                  startIndex: rowIndex,
                  endIndex: rowIndex + 1,
                },
              },
            })),
        }),
      });
    }
  }

  if (key === 'players' && sheetMap.has(SHEET_TABS.playerGoals)) {
    const pgSheetId = sheetMap.get(SHEET_TABS.playerGoals);
    const pgRes = await sheetsFetch(token, `/values/${encodeURIComponent('PlayerGoals!A:A')}`);
    const pgRows = pgRes.values || [];
    const pgIndices = [];
    for (let i = 1; i < pgRows.length; i++) {
      if (String(pgRows[i][0] || '') === String(targetId)) {
        pgIndices.push(i);
      }
    }
    if (pgIndices.length) {
      await sheetsFetch(token, ':batchUpdate', {
        method: 'POST',
        body: JSON.stringify({
          requests: pgIndices
            .sort((a, b) => b - a)
            .map((rowIndex) => ({
              deleteDimension: {
                range: {
                  sheetId: pgSheetId,
                  dimension: 'ROWS',
                  startIndex: rowIndex,
                  endIndex: rowIndex + 1,
                },
              },
            })),
        }),
      });
    }
  }
}

export async function saveLobbyToSheet(token, action) {
  if (!sheetsBootstrapped) {
    await ensureTabsAndSetup(token);
    sheetsBootstrapped = true;
  }

  const query = [`${SHEET_TABS.lobby}!A:C`, `${SHEET_TABS.maps}!A:G`]
    .map((r) => `ranges=${encodeURIComponent(r)}`)
    .join('&');
  const batch = await sheetsFetch(token, `/values:batchGet?${query}`);

  const lobbyVals = batch.valueRanges?.[0]?.values || [];
  const mapVals = batch.valueRanges?.[1]?.values || [];
  const parsedMaps = parseSheetRows(mapVals).map((m) => {
    const isAct = String(m.active).toLowerCase() !== 'false';
    const isBo3 = m.bo3Active !== undefined && String(m.bo3Active).trim() !== ''
      ? String(m.bo3Active).toLowerCase() !== 'false'
      : isAct;
    const isBo5 = m.bo5Active !== undefined && String(m.bo5Active).trim() !== ''
      ? String(m.bo5Active).toLowerCase() !== 'false'
      : isAct;
    return {
      ...m,
      active: isAct,
      bo3Active: isBo3,
      bo5Active: isBo5,
    };
  });
  const activeMaps = parsedMaps.length ? parsedMaps : DEFAULT_MAPS;

  const currentLobby = lobbyVals.length > 1 ? safeJson(lobbyVals[1][1], {}) : {};
  const next = lobbyAction(currentLobby, action || {}, activeMaps);
  const now = new Date().toISOString();
  const json = JSON.stringify(next);

  if (lobbyVals.length > 1) {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Lobby!A2:C2')}?valueInputOption=RAW`,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [['active', json, now]] }),
      }
    );
  } else {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent('Lobby!A:C')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({ values: [['active', json, now]] }),
      }
    );
  }

  return getAppDataFromSheets(token);
}

export async function loadClubStratsFromSheet(token, mapFilter = '') {
  if (!sheetsBootstrapped) {
    await ensureTabsAndSetup(token);
    sheetsBootstrapped = true;
  }
  const res = await sheetsFetch(token, `/values/${encodeURIComponent(`${SHEET_TABS.lobbyStrats}!A:I`)}`);
  return parseClubStratsFromSheetValues(res.values || [], mapFilter);
}

export async function saveClubStratToSheet(token, input, authorMeta = {}, locale = 'fa') {
  if (!sheetsBootstrapped) {
    await ensureTabsAndSetup(token);
    sheetsBootstrapped = true;
  }
  const existingRes = await sheetsFetch(token, `/values/${encodeURIComponent(`${SHEET_TABS.lobbyStrats}!A:I`)}`);
  const values = existingRes.values || [];
  const allExisting = parseClubStratsFromSheetValues(values);
  const candidateId = clean(input?.id, 80).replace(/[^a-zA-Z0-9_-]/g, '');
  const existingRecord = candidateId ? allExisting.find((item) => item.id === candidateId) || null : null;
  const savedRecord = normalizeClubStratPayload(input, authorMeta, { existingRecord, locale });

  let foundRowIndex = -1;
  for (let i = 1; i < values.length; i += 1) {
    if (clean(values[i]?.[0], 80) === savedRecord.id) {
      foundRowIndex = i;
      break;
    }
  }

  const rowValues = serializeClubStratRow(savedRecord);
  if (foundRowIndex >= 0) {
    const rowNum = foundRowIndex + 1;
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent(`${SHEET_TABS.lobbyStrats}!A${rowNum}:I${rowNum}`)}?valueInputOption=RAW`,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [rowValues] }),
      }
    );
  } else {
    await sheetsFetch(
      token,
      `/values/${encodeURIComponent(`${SHEET_TABS.lobbyStrats}!A:I`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        body: JSON.stringify({ values: [rowValues] }),
      }
    );
  }

  const strats = await loadClubStratsFromSheet(token);
  return { strat: savedRecord, strats };
}

export async function deleteClubStratFromSheet(token, stratId) {
  if (!sheetsBootstrapped) {
    await ensureTabsAndSetup(token);
    sheetsBootstrapped = true;
  }
  const targetId = clean(stratId, 80);
  if (!targetId) {
    return { deleted: false, id: '', strats: await loadClubStratsFromSheet(token) };
  }
  const meta = await getSpreadsheetMeta(token);
  const sheetId = (meta.sheets || []).find((s) => s.properties.title === SHEET_TABS.lobbyStrats)?.properties?.sheetId;
  if (sheetId === undefined) {
    return { deleted: false, id: targetId, strats: [] };
  }
  const colRes = await sheetsFetch(token, `/values/${encodeURIComponent(`${SHEET_TABS.lobbyStrats}!A:A`)}`);
  const rows = colRes.values || [];
  const rowIndices = [];
  for (let i = 1; i < rows.length; i += 1) {
    if (clean(rows[i]?.[0], 80) === targetId) {
      rowIndices.push(i);
    }
  }
  if (rowIndices.length) {
    await sheetsFetch(token, ':batchUpdate', {
      method: 'POST',
      body: JSON.stringify({
        requests: rowIndices
          .sort((a, b) => b - a)
          .map((rowIndex) => ({
            deleteDimension: {
              range: {
                sheetId,
                dimension: 'ROWS',
                startIndex: rowIndex,
                endIndex: rowIndex + 1,
              },
            },
          })),
      }),
    });
  }
  const strats = await loadClubStratsFromSheet(token);
  return { deleted: rowIndices.length > 0, id: targetId, strats };
}

