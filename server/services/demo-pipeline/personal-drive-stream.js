/* Demo Pipeline — Personal Google Drive Streaming Upload & CS2 Data Folder Helpers */
import fs from 'fs';
import {
  DRIVE_DEMO_FOLDER_ID,
  DRIVE_FILES_URL,
  DRIVE_FOLDER_ID,
  DRIVE_UPLOAD_URL,
} from '../../config/env.js';
import { createError } from '../../middleware/security-headers.js';
import { uid } from '../sheets-store.js';

const DRIVE_ID_RE = /^[A-Za-z0-9_-]{10,160}$/;

function isReservedClubDriveFolderId(rawId) {
  const val = String(rawId || '').trim();
  if (!val) return false;
  const clubDemoId = String(DRIVE_DEMO_FOLDER_ID || '1Z0TQT8QzL2oflGgl1qwqFGE-8EVmLEjV').trim();
  const clubDataId = String(DRIVE_FOLDER_ID || '').trim();
  return Boolean((clubDemoId && val === clubDemoId) || (clubDataId && val === clubDataId));
}
export const MAX_REPLAY_ASSET_BYTES = 16 * 1024 * 1024; // 16 MB safety ceiling for replay.bin.gz
export const REPLAY_ASSET_MIME_TYPE = 'application/gzip';

export function validateReplayAssetSize(sizeBytes, { maxBytes = MAX_REPLAY_ASSET_BYTES } = {}) {
  const n = Number(sizeBytes);
  const limit = Math.max(1024, Math.round(Number(maxBytes) || MAX_REPLAY_ASSET_BYTES));
  if (!Number.isFinite(n) || n <= 0) {
    return { ok: false, sizeBytes: 0, maxBytes: limit, reason: 'empty' };
  }
  const rounded = Math.round(n);
  if (rounded > limit) {
    return { ok: false, sizeBytes: rounded, maxBytes: limit, reason: 'too_large' };
  }
  return { ok: true, sizeBytes: rounded, maxBytes: limit, reason: '' };
}

export function cleanPersonalDriveToken(raw, fallbackMsg = 'توکن دسترسی گوگل درایو نامعتبر یا ارسال نشده است.') {
  let token = String(raw || '').trim();
  if (/^Bearer\s+/i.test(token)) token = token.slice(7).trim();
  if (!token || !/^\S{20,4096}$/.test(token)) {
    const err = createError(fallbackMsg, 401);
    err.code = 'DRIVE_TOKEN_EXPIRED';
    throw err;
  }
  return token;
}

export function sanitizePersonalDriveFolderName(value, fallback = 'CS2 Match') {
  const s = String(value ?? '')
    .replace(/[\u0000-\u001F\u007F<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^\.+|\.+$/g, '')
    .trim()
    .slice(0, 80);
  return s.length >= 2 ? s : fallback;
}

function escapePersonalDriveQueryValue(str) {
  return String(str ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function parsePersonalDriveError(res, fallbackPrefix, targetName = '') {
  const errText = await res.text().catch(() => '');
  let parsedErr = null;
  try {
    parsedErr = errText ? JSON.parse(errText) : null;
  } catch {}
  const msg = parsedErr?.error?.message || errText || String(res.status);
  const label = targetName ? `${fallbackPrefix} ${targetName}` : fallbackPrefix;
  const e = createError(`${label}: ${msg}`, res.status || 502);
  if (res.status === 401) e.code = 'DRIVE_TOKEN_EXPIRED';
  e.driveReason = parsedErr?.error?.errors?.[0]?.reason || parsedErr?.error?.status || '';
  return e;
}

export async function ensurePersonalCs2DataMatchFolder(
  driveToken,
  {
    folderId = '',
    rootFolderId = '',
    rootFolderName = 'CS2 Data',
    matchFolderName = 'CS2 Match',
    fetchFn = globalThis.fetch,
  } = {}
) {
  const token = cleanPersonalDriveToken(driveToken);
  const safeMatchName = sanitizePersonalDriveFolderName(matchFolderName, 'CS2 Match');
  const explicitMatchId = String(folderId || '').trim();

  if (explicitMatchId) {
    if (!DRIVE_ID_RE.test(explicitMatchId)) {
      throw createError('شناسهٔ پوشهٔ مقصد در گوگل درایو معتبر نیست.', 400);
    }
    if (isReservedClubDriveFolderId(explicitMatchId)) {
      throw createError('این پوشه برای ذخیرهٔ شخصی مجاز نیست؛ لطفاً یک پوشهٔ «CS2 Data» مجزا انتخاب یا ایجاد کنید.', 400);
    }
    const cleanRoot = String(rootFolderId || '').trim();
    return {
      rootFolderId: DRIVE_ID_RE.test(cleanRoot) && !isReservedClubDriveFolderId(cleanRoot) ? cleanRoot : '',
      folderId: explicitMatchId,
      folderName: safeMatchName,
    };
  }

  let effectiveRootId = String(rootFolderId || '').trim();
  if (effectiveRootId && !DRIVE_ID_RE.test(effectiveRootId)) {
    throw createError('شناسهٔ پوشهٔ CS2 Data معتبر نیست.', 400);
  }
  if (effectiveRootId && isReservedClubDriveFolderId(effectiveRootId)) {
    effectiveRootId = '';
  }

  const findOrCreateSubfolder = async (name, parentRef) => {
    const safeName = sanitizePersonalDriveFolderName(name, 'CS2 Data');
    const q = `name = '${escapePersonalDriveQueryValue(safeName)}' and '${escapePersonalDriveQueryValue(parentRef)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
    const listRes = await fetchFn(
      `${DRIVE_FILES_URL}?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=10&supportsAllDrives=true&includeItemsFromAllDrives=true`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    if (!listRes.ok) {
      throw await parsePersonalDriveError(listRes, 'خطا در جست‌وجوی پوشهٔ گوگل درایو', safeName);
    }
    const listJson = await listRes.json().catch(() => ({}));
    const validMatch = (Array.isArray(listJson?.files) ? listJson.files : []).find(
      (f) => f?.id && !isReservedClubDriveFolderId(f.id)
    );
    if (validMatch?.id) {
      return { id: String(validMatch.id), name: String(validMatch.name || safeName) };
    }

    const createRes = await fetchFn(
      `${DRIVE_FILES_URL}?fields=id,name&supportsAllDrives=true`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json; charset=UTF-8',
        },
        body: JSON.stringify({
          name: safeName,
          mimeType: 'application/vnd.google-apps.folder',
          ...(parentRef === 'root' ? {} : { parents: [parentRef] }),
        }),
      }
    );
    if (!createRes.ok) {
      throw await parsePersonalDriveError(createRes, 'خطا در ساخت پوشهٔ گوگل درایو', safeName);
    }
    const createdJson = await createRes.json().catch(() => ({}));
    if (!createdJson?.id) {
      throw createError(`شناسهٔ پوشهٔ گوگل درایو برای ${safeName} برگردانده نشد.`, 502);
    }
    return { id: String(createdJson.id), name: String(createdJson.name || safeName) };
  };

  if (!effectiveRootId) {
    const rootInfo = await findOrCreateSubfolder(rootFolderName || 'CS2 Data', 'root');
    effectiveRootId = rootInfo.id;
  }

  const matchInfo = await findOrCreateSubfolder(safeMatchName, effectiveRootId);
  return {
    rootFolderId: effectiveRootId,
    folderId: matchInfo.id,
    folderName: matchInfo.name || safeMatchName,
  };
}

export async function streamLocalFileToPersonalDrive(
  driveToken,
  {
    filePath,
    fileName,
    parentId,
    mimeType = 'application/json',
    onBytes = null,
    fetchFn = globalThis.fetch,
  }
) {
  const token = cleanPersonalDriveToken(driveToken);
  const CHUNK_SIZE = 8 * 1024 * 1024; // Exact multiple of 256 KiB required by Google Drive resumable API
  const stat = await fs.promises.stat(filePath);
  const totalSize = stat.size;
  const contentType = String(mimeType || 'application/json').trim() || 'application/json';
  const metadata = JSON.stringify({
    name: fileName,
    parents: [parentId],
    mimeType: contentType,
  });

  if (totalSize < 2 * 1024 * 1024) {
    const bytes = await fs.promises.readFile(filePath);
    const boundary = `-------cs2demo-${uid()}`;
    const isTextMime = /^text\/|json|xml/i.test(contentType);
    const partContentType = isTextMime ? `${contentType}; charset=UTF-8` : contentType;
    const prefix = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${partContentType}\r\n\r\n`,
      'utf8'
    );
    const suffix = Buffer.from(`\r\n--${boundary}--`, 'utf8');
    const body = Buffer.concat([prefix, bytes, suffix]);
    const res = await fetchFn(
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
    if (!res.ok) throw await parsePersonalDriveError(res, 'خطا در آپلود فایل', fileName);
    if (onBytes) onBytes(totalSize);
    return res.json();
  }

  let uploadUrl = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    const initRes = await fetchFn(
      `${DRIVE_UPLOAD_URL}?uploadType=resumable&fields=id,name,webViewLink&supportsAllDrives=true`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': contentType,
          'X-Upload-Content-Length': String(totalSize),
        },
        body: metadata,
      }
    );
    if (!initRes.ok) {
      const err = await parsePersonalDriveError(initRes, 'خطا در شروع آپلود فایل', fileName);
      if (attempt === 1 && initRes.status >= 500) {
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      throw err;
    }
    uploadUrl = initRes.headers.get('location') || '';
    break;
  }
  if (!uploadUrl) {
    throw createError(`آدرس آپلود گوگل درایو برای ${fileName} دریافت نشد.`, 500);
  }

  const fh = await fs.promises.open(filePath, 'r');
  try {
    let offset = 0;
    const chunkBuf = Buffer.allocUnsafe(CHUNK_SIZE);
    while (offset < totalSize) {
      const len = Math.min(CHUNK_SIZE, totalSize - offset);
      const { bytesRead } = await fh.read(chunkBuf, 0, len, offset);
      if (bytesRead <= 0) {
        throw createError(`خواندن فایل ${fileName} از دیسک سرور ناقص ماند.`, 500);
      }
      const slice = bytesRead === chunkBuf.length ? chunkBuf : chunkBuf.subarray(0, bytesRead);
      const end = offset + bytesRead - 1;
      const contentRange = `bytes ${offset}-${end}/${totalSize}`;

      let chunkDone = false;
      for (let attempt = 1; attempt <= 3; attempt++) {
        let putRes;
        try {
          putRes = await fetchFn(uploadUrl, {
            method: 'PUT',
            headers: {
              'Content-Type': contentType,
              'Content-Length': String(bytesRead),
              'Content-Range': contentRange,
            },
            body: slice,
          });
        } catch (netErr) {
          if (attempt === 3) {
            throw createError(`خطای شبکه در انتقال مستقیم ${fileName} به گوگل درایو: ${netErr?.message || netErr}`, 502);
          }
          await new Promise((r) => setTimeout(r, 450 * attempt));
          continue;
        }

        if (putRes.status === 200 || putRes.status === 201) {
          const json = await putRes.json();
          if (onBytes) onBytes(totalSize);
          return json;
        }
        if (putRes.status === 308) {
          const rangeHeader = String(putRes.headers.get('range') || '');
          const m = rangeHeader.match(/bytes=0-(\d+)/i);
          offset = m ? Number(m[1]) + 1 : end + 1;
          if (onBytes) onBytes(Math.min(offset, totalSize));
          chunkDone = true;
          break;
        }
        const err = await parsePersonalDriveError(putRes, 'خطا در ذخیره فایل', fileName);
        if (attempt < 3 && (putRes.status >= 500 || putRes.status === 429)) {
          await new Promise((r) => setTimeout(r, 500 * attempt));
          continue;
        }
        throw err;
      }
      if (!chunkDone) {
        throw createError(`آپلود قطعه‌ای فایل ${fileName} در گوگل درایو متوقف شد.`, 502);
      }
    }
  } finally {
    await fh.close().catch(() => {});
  }
  throw createError(`انتقال مستقیم فایل ${fileName} به گوگل درایو ناقص ماند.`, 502);
}
