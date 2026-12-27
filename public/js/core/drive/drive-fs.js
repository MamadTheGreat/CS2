/* CS2 Coach Google Drive Filesystem, Upload & Picker Helpers */
import { get, rpc } from '../api.js';
import { isAuthenticated } from '../auth.js';
import { getLocale, t } from '../ui.js';
import {
  ROOT_FOLDER_NAME,
  INDEX_FILE_NAME,
  SECRETS_VAULT_FILE_NAME,
  DRIVE_API_BASE,
  DRIVE_UPLOAD_BASE,
  CHUNK_SIZE,
  authState,
  driveState,
  drivePromises,
  driveRuntimeHooks,
  registerDriveRuntimeHooks,
  notifyDriveListeners,
  getDriveAccessToken,
  clearDriveSession,
  resetDriveCache,
  ensureDriveConfigSync,
  initDriveConfig,
  tryRefreshDriveTokenSilent,
  requireActivePlayerSession,
  resolveDriveToken,
} from './drive-auth.js';

export function driveQueryEscape(val) {
  return String(val || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function sanitizeDriveName(name, fallback = 'CS2 Match') {
  const cleaned = String(name || '')
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned.length >= 2 ? cleaned : fallback;
}

async function parseDriveError(res) {
  const raw = await res.text().catch(() => '');
  let json = null;
  try {
    json = raw ? JSON.parse(raw) : null;
  } catch {}
  const msg = json?.error?.message || raw || t('drive.errHttpStatus', { status: res.status }, `HTTP ${res.status}`);
  const reason = json?.error?.errors?.[0]?.reason || '';
  return { status: res.status, msg, reason };
}

export async function driveFetch(pathOrUrl, opts = {}, retried = false) {
  const tok = await resolveDriveToken({ interactive: false });
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${DRIVE_API_BASE}${pathOrUrl}`;
  const res = await fetch(url, {
    ...opts,
    headers: {
      ...(opts.headers || {}),
      Authorization: `Bearer ${tok}`,
    },
  });
  if (res.status === 401) {
    clearDriveSession({ clearPlayer: false, clearUser: false });
    if (!retried) {
      const ok = await tryRefreshDriveTokenSilent().catch(() => false);
      if (ok && getDriveAccessToken()) {
        return driveFetch(pathOrUrl, opts, true);
      }
    }
    const err = new Error(t('drive.errSessionExpired', {}, 'Google Drive session expired.'));
    err.code = 'DRIVE_AUTH_REQUIRED';
    err.httpStatus = 401;
    throw err;
  }
  if (res.status === 403) {
    const info = await parseDriveError(res);
    if (/insufficient/i.test(`${info.reason} ${info.msg}`)) {
      const err = new Error(t('drive.errScopeMissing', {}, 'Drive permission missing.'));
      err.code = 'DRIVE_SCOPE_MISSING';
      err.httpStatus = 403;
      throw err;
    }
    if (/storageQuotaExceeded/i.test(`${info.reason} ${info.msg}`)) {
      const err = new Error(t('drive.errStorageFull', {}, 'Google Drive storage quota exceeded.'));
      err.code = 'DRIVE_STORAGE_FULL';
      err.httpStatus = 403;
      throw err;
    }
    const err = new Error(t('drive.errForbidden', { msg: info.msg }, info.msg));
    err.httpStatus = 403;
    throw err;
  }
  if (!res.ok) {
    const info = await parseDriveError(res);
    const err = new Error(info.msg);
    err.httpStatus = res.status;
    err.driveReason = info.reason;
    throw err;
  }
  if (opts.rawResponse) return res;
  if (opts.responseType === 'text') return res.text();
  return res.json();
}

export async function driveMultipartUpload({ fileId = '', metadata = {}, blobOrText, contentType = 'application/json' }, retried = false) {
  const tok = await resolveDriveToken({ interactive: false });
  const boundary = `cs2_personal_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const bodyBlob =
    blobOrText instanceof Blob
      ? blobOrText
      : new Blob([typeof blobOrText === 'string' ? blobOrText : JSON.stringify(blobOrText)], { type: contentType });

  const metaPart = new Blob(
    [
      `--${boundary}\r\n`,
      'Content-Type: application/json; charset=UTF-8\r\n\r\n',
      JSON.stringify(metadata),
      '\r\n',
      `--${boundary}\r\n`,
      `Content-Type: ${contentType}\r\n\r\n`,
    ],
    { type: 'text/plain' }
  );
  const tailPart = new Blob([`\r\n--${boundary}--`], { type: 'text/plain' });
  const payloadBlob = new Blob([metaPart, bodyBlob, tailPart], { type: `multipart/related; boundary=${boundary}` });

  const isUpdate = Boolean(fileId);
  const endpoint = isUpdate
    ? `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(fileId)}?uploadType=multipart&fields=id,name,size,modifiedTime,parents,trashed`
    : `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,size,modifiedTime,parents,trashed`;

  const res = await fetch(endpoint, {
    method: isUpdate ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${tok}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: payloadBlob,
  });

  if (res.status === 401) {
    clearDriveSession({ clearPlayer: false, clearUser: false });
    if (!retried) {
      const ok = await tryRefreshDriveTokenSilent().catch(() => false);
      if (ok && getDriveAccessToken()) {
        return driveMultipartUpload({ fileId, metadata, blobOrText, contentType }, true);
      }
    }
    const err = new Error(t('drive.errSessionExpiredShort', {}, 'Drive token expired.'));
    err.code = 'DRIVE_AUTH_REQUIRED';
    err.httpStatus = 401;
    throw err;
  }
  if (!res.ok) {
    const info = await parseDriveError(res);
    const err = new Error(info.msg);
    err.httpStatus = res.status;
    err.driveReason = info.reason;
    if (res.status === 403 && /storageQuotaExceeded/i.test(`${info.reason} ${info.msg}`)) {
      err.code = 'DRIVE_STORAGE_FULL';
    }
    throw err;
  }
  return res.json();
}

async function driveResumableUpload({ fileId = '', metadata = {}, blob, contentType = 'application/json', onProgress = null }, retried = false) {
  const tok = await resolveDriveToken({ interactive: false });
  const totalSize = Number(blob?.size || 0);
  if (!totalSize) {
    return driveMultipartUpload({ fileId, metadata, blobOrText: blob, contentType }, retried);
  }
  const isUpdate = Boolean(fileId);
  const initEndpoint = isUpdate
    ? `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(fileId)}?uploadType=resumable&fields=id,name,size,modifiedTime,parents,trashed`
    : `${DRIVE_UPLOAD_BASE}/files?uploadType=resumable&fields=id,name,size,modifiedTime,parents,trashed`;
  const initRes = await fetch(initEndpoint, {
    method: isUpdate ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${tok}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': contentType,
      'X-Upload-Content-Length': String(totalSize),
    },
    body: JSON.stringify(metadata),
  });

  if (initRes.status === 401) {
    clearDriveSession({ clearPlayer: false, clearUser: false });
    if (!retried) {
      const ok = await tryRefreshDriveTokenSilent().catch(() => false);
      if (ok && getDriveAccessToken()) {
        return driveResumableUpload({ fileId, metadata, blob, contentType, onProgress }, true);
      }
    }
    const err = new Error(t('drive.errSessionExpiredShort', {}, 'Drive token expired.'));
    err.code = 'DRIVE_AUTH_REQUIRED';
    err.httpStatus = 401;
    throw err;
  }
  if (!initRes.ok) {
    const info = await parseDriveError(initRes);
    const err = new Error(info.msg);
    err.httpStatus = initRes.status;
    err.driveReason = info.reason;
    if (initRes.status === 403 && /storageQuotaExceeded/i.test(`${info.reason} ${info.msg}`)) {
      err.code = 'DRIVE_STORAGE_FULL';
    }
    throw err;
  }
  const uploadUri = initRes.headers.get('Location');
  if (!uploadUri) throw new Error(t('drive.errResumableUri', {}, 'Missing Drive upload URI.'));

  let offset = 0;
  while (offset < totalSize) {
    const end = Math.min(totalSize, offset + CHUNK_SIZE);
    const chunk = blob.slice(offset, end);
    let putRes = null;
    let lastChunkErr = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        putRes = await fetch(uploadUri, {
          method: 'PUT',
          headers: {
            'Content-Type': contentType,
            'Content-Range': `bytes ${offset}-${end - 1}/${totalSize}`,
          },
          body: chunk,
        });
        if (putRes.status < 500) break;
        lastChunkErr = null;
      } catch (netErr) {
        lastChunkErr = netErr;
        putRes = null;
      }
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      }
    }
    if (!putRes) throw lastChunkErr || new Error(t('drive.errTempNetwork', {}, 'Temporary network error.'));
    if (putRes.status === 308) {
      const rangeHdr = putRes.headers.get('Range') || '';
      const m = rangeHdr.match(/bytes=0-(\d+)/i);
      offset = m ? Number(m[1]) + 1 : end;
      if (onProgress) onProgress(Math.round((offset / totalSize) * 100));
      continue;
    }
    if (putRes.status === 200 || putRes.status === 201) {
      if (onProgress) onProgress(100);
      return putRes.json();
    }
    const info = await parseDriveError(putRes);
    const err = new Error(info.msg);
    err.httpStatus = putRes.status;
    err.driveReason = info.reason;
    if (putRes.status === 403 && /storageQuotaExceeded/i.test(`${info.reason} ${info.msg}`)) {
      err.code = 'DRIVE_STORAGE_FULL';
    }
    throw err;
  }
  throw new Error(t('drive.uploadIncomplete', {}, 'Resumable upload did not finish cleanly.'));
}

export const MAX_REPLAY_ASSET_BYTES = 16 * 1024 * 1024; // 16 MB safety ceiling for replay.bin.gz
export const REPLAY_ASSET_MIME_TYPE = 'application/gzip';

export function normalizeReplayAssetMeta(raw, { maxBytes = MAX_REPLAY_ASSET_BYTES } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const formatRaw = String(raw.format || '').trim().toLowerCase();
  const format = ['mmr1', 'legacy_json'].includes(formatRaw) ? formatRaw : null;
  const fileRaw = String(raw.file || '').trim().slice(0, 180);
  const sizeNum = raw.size_bytes != null && Number.isFinite(Number(raw.size_bytes)) && Number(raw.size_bytes) >= 0
    ? Math.round(Number(raw.size_bytes))
    : null;
  if (sizeNum != null && sizeNum > maxBytes) return null;
  const uncompNum = raw.uncompressed_bytes != null && Number.isFinite(Number(raw.uncompressed_bytes)) && Number(raw.uncompressed_bytes) >= 0
    ? Math.round(Number(raw.uncompressed_bytes))
    : null;
  const shaRaw = String(raw.sha256 || '').trim().toLowerCase();
  const sha256 = /^[a-f0-9]{64}$/.test(shaRaw) ? shaRaw : null;
  const versionNum = raw.version != null && Number.isInteger(Number(raw.version)) && Number(raw.version) >= 1
    ? Number(raw.version)
    : null;
  const tickrateNum = raw.tickrate != null && Number.isFinite(Number(raw.tickrate)) && Number(raw.tickrate) > 0
    ? Number(raw.tickrate)
    : null;
  const frameCountNum = raw.frame_count != null && Number.isFinite(Number(raw.frame_count)) && Number(raw.frame_count) >= 0
    ? Math.round(Number(raw.frame_count))
    : null;
  const burstCountNum = raw.combat_burst_frames != null && Number.isFinite(Number(raw.combat_burst_frames)) && Number(raw.combat_burst_frames) >= 0
    ? Math.round(Number(raw.combat_burst_frames))
    : null;
  const roundCountNum = raw.round_count != null && Number.isFinite(Number(raw.round_count)) && Number(raw.round_count) >= 0
    ? Math.round(Number(raw.round_count))
    : null;
  const adaptiveHz = typeof raw.adaptive_hz === 'boolean' ? raw.adaptive_hz : null;

  if (!fileRaw && !format && frameCountNum == null) return null;
  return {
    file: fileRaw || null,
    format,
    version: versionNum,
    adaptive_hz: adaptiveHz,
    tickrate: tickrateNum,
    size_bytes: sizeNum,
    uncompressed_bytes: uncompNum,
    sha256,
    frame_count: frameCountNum,
    combat_burst_frames: burstCountNum,
    round_count: roundCountNum,
  };
}

export async function uploadPersonalReplayBinary({
  fileId = '',
  fileName = 'replay.bin.gz',
  parentId = '',
  bytesOrBlob,
  onProgress = null,
  maxBytes = MAX_REPLAY_ASSET_BYTES,
} = {}) {
  const safeName = sanitizeDriveName(fileName, 'replay.bin.gz');
  const blob = bytesOrBlob instanceof Blob
    ? bytesOrBlob
    : new Blob([bytesOrBlob], { type: REPLAY_ASSET_MIME_TYPE });
  if (!blob.size || blob.size > maxBytes) {
    const err = new Error(
      blob.size > maxBytes
        ? `Replay binary exceeds ${Math.round(maxBytes / 1048576)} MB limit.`
        : 'Replay binary payload is empty.'
    );
    err.code = blob.size > maxBytes ? 'REPLAY_ASSET_TOO_LARGE' : 'REPLAY_ASSET_EMPTY';
    throw err;
  }
  const metadata = {
    name: safeName,
    mimeType: REPLAY_ASSET_MIME_TYPE,
    ...(!fileId && parentId ? { parents: [parentId] } : {}),
  };
  return driveSmartUpload({
    fileId,
    metadata,
    blob,
    contentType: REPLAY_ASSET_MIME_TYPE,
    onProgress,
  });
}

export async function readPersonalReplayBinary(fileId, { maxBytes = MAX_REPLAY_ASSET_BYTES } = {}) {
  const cleanId = String(fileId || '').trim();
  if (!cleanId) {
    const err = new Error('Missing Drive replay file ID.');
    err.code = 'REPLAY_ASSET_MISSING_ID';
    throw err;
  }
  const res = await driveFetch(`/files/${encodeURIComponent(cleanId)}?alt=media`, { rawResponse: true });
  const contentLen = Number(res.headers?.get?.('content-length') || 0);
  if (Number.isFinite(contentLen) && contentLen > maxBytes) {
    const err = new Error(`Replay binary exceeds ${Math.round(maxBytes / 1048576)} MB limit.`);
    err.code = 'REPLAY_ASSET_TOO_LARGE';
    throw err;
  }
  const buf = await res.arrayBuffer();
  if (buf.byteLength > maxBytes) {
    const err = new Error(`Replay binary exceeds ${Math.round(maxBytes / 1048576)} MB limit.`);
    err.code = 'REPLAY_ASSET_TOO_LARGE';
    throw err;
  }
  return new Uint8Array(buf);
}

export function hasReplayFramesInDeepDoc(doc) {
  if (!doc || typeof doc !== 'object') return false;
  const asset = doc.replay_asset || doc.provenance?.replay_asset;
  if (asset && typeof asset === 'object' && asset.format === 'mmr1' && Number(asset.frame_count) > 0) {
    return true;
  }
  if (Array.isArray(doc.rounds)) {
    for (const r of doc.rounds) {
      if (!r || !Array.isArray(r.snapshots_by_player)) continue;
      for (const ps of r.snapshots_by_player) {
        if (Array.isArray(ps?.rows) && ps.rows.length > 0) return true;
      }
    }
  }
  const snapCov = doc.coverage?.snapshots;
  if (snapCov && Number(snapCov.record_count) > 0 && (snapCov.status === 'complete' || snapCov.status === 'partial')) {
    return true;
  }
  const posCov = doc.coverage?.player_positions;
  if (posCov && Number(posCov.record_count) > 0 && (posCov.status === 'available' || posCov.status === 'partial')) {
    return true;
  }
  return false;
}

export async function driveSmartUpload({ fileId = '', metadata = {}, blobOrText, blob = null, contentType = 'application/json', onProgress = null }) {
  const rawContent = blobOrText !== undefined ? blobOrText : blob;
  const resolvedBlob =
    rawContent instanceof Blob
      ? rawContent
      : new Blob([typeof rawContent === 'string' ? rawContent : JSON.stringify(rawContent)], { type: contentType });
  if (resolvedBlob.size >= CHUNK_SIZE) {
    return driveResumableUpload({ fileId, metadata, blob: resolvedBlob, contentType, onProgress });
  }
  const out = await driveMultipartUpload({ fileId, metadata, blobOrText: resolvedBlob, contentType });
  if (onProgress) onProgress(100);
  return out;
}

function isLikelyAdminOrRenamedFolder(verified) {
  const folderName = String(verified?.name || '').trim();
  if (!folderName) return false;
  return /^cs2[\s_-]*data[\s_-]*admin$/i.test(folderName);
}

function resetDriveFolderFileCaches() {
  driveState.indexFileId = '';
  driveState.indexExists = false;
  driveState.indexData = null;
  driveState.goalsFileId = '';
  driveState.goalsData = null;
  driveState.todosFileId = '';
  driveState.todosData = null;
  driveState.lineupsFileId = '';
  driveState.lineupsData = null;
  driveState.stratsFileId = '';
  driveState.stratsData = null;
  drivePromises.loadIndexPromise = null;
  drivePromises.loadGoalsPromise = null;
  drivePromises.loadTodosPromise = null;
  drivePromises.loadLineupsPromise = null;
  drivePromises.loadStratsPromise = null;
}

async function getSavedDriveRootFolderMeta() {
  let vaultId = '';
  let vaultName = '';
  let clubFolderConflict = false;
  try {
    const authMod = await import('../auth.js');
    const existingVault = authMod.getUserVault?.() || {};
    vaultId = String(existingVault.personalDriveFolderId || '').trim();
    vaultName = String(existingVault.personalDriveFolderName || '').trim();
    clubFolderConflict = Boolean(existingVault.clubFolderConflict);
    if (/^[a-zA-Z0-9_-]{4,128}$/.test(vaultId)) {
      return { folderId: vaultId, savedName: vaultName, source: 'vault', clubFolderConflict };
    }
    if (authMod.isAuthenticated?.()) {
      const apiMod = await import('../api.js');
      const stateMod = await import('../state.js');
      const vaultRes = await apiMod.rpc('playerVaultGet').catch(() => null);
      if (vaultRes?.ok && vaultRes.vault) {
        stateMod.setUserVault?.(vaultRes.vault);
        vaultId = String(vaultRes.vault.personalDriveFolderId || '').trim();
        vaultName = String(vaultRes.vault.personalDriveFolderName || '').trim();
        clubFolderConflict = Boolean(vaultRes.vault.clubFolderConflict);
        if (/^[a-zA-Z0-9_-]{4,128}$/.test(vaultId)) {
          return { folderId: vaultId, savedName: vaultName, source: 'vault', clubFolderConflict };
        }
      }
    }
  } catch {}
  if (clubFolderConflict) {
    // Vault explicitly cleared a conflicting folder ID; do not re-hydrate it from Firestore profile.
    return { folderId: '', savedName: '', source: 'conflict_cleared', clubFolderConflict: true };
  }
  if (typeof window === 'undefined' || !window.CS2Firebase) {
    return { folderId: '', savedName: '', source: 'none', clubFolderConflict: false };
  }
  try {
    const fb = window.CS2Firebase;
    if (!fb.getState?.()?.authReady && typeof fb.init === 'function') {
      await Promise.race([fb.init().catch(() => null), new Promise((r) => setTimeout(r, 1500))]);
    }
    if (!fb.getState?.()?.profileReady && typeof fb.waitForProfileReady === 'function') {
      await fb.waitForProfileReady(1800).catch(() => null);
    }
    const id = String(fb.getState?.()?.profile?.driveRootFolderId || '').trim();
    return {
      folderId: /^[a-zA-Z0-9_-]{4,128}$/.test(id) ? id : '',
      savedName: '',
      source: 'firebase',
      clubFolderConflict: false,
    };
  } catch {
    return { folderId: '', savedName: '', source: 'none', clubFolderConflict: false };
  }
}

async function getSavedDriveRootFolderId() {
  const meta = await getSavedDriveRootFolderMeta();
  return meta.folderId || '';
}

async function persistSavedDriveRootFolderId(folderId, folderName = ROOT_FOLDER_NAME) {
  const cleanId = String(folderId || '').trim();
  const cleanName = sanitizeDriveName(folderName, ROOT_FOLDER_NAME);
  if (!/^[a-zA-Z0-9_-]{4,128}$/.test(cleanId)) return;
  try {
    const authMod = await import('../auth.js');
    const curVault = authMod.getUserVault?.() || {};
    const curVaultId = String(curVault.personalDriveFolderId || '').trim();
    const curVaultName = String(curVault.personalDriveFolderName || '').trim();
    if (authMod.isAuthenticated?.() && (curVaultId !== cleanId || curVaultName !== cleanName)) {
      const apiMod = await import('../api.js');
      const stateMod = await import('../state.js');
      const res = await apiMod.rpc('playerVaultSave', {
        personalDriveFolderId: cleanId,
        personalDriveFolderName: cleanName,
      });
      if (res?.ok && res.vault) {
        stateMod.setUserVault?.(res.vault);
      }
    }
  } catch (err) {
    throw err;
  }
  if (typeof window === 'undefined' || !window.CS2Firebase?.updateUserProfile) return;
  try {
    const state = window.CS2Firebase.getState?.();
    if (!state?.user?.emailVerified) return;
    if (state?.profile?.driveRootFolderId === cleanId && state?.profile?.driveFolderLinked === true) return;
    await window.CS2Firebase.updateUserProfile({
      driveFolderLinked: true,
      driveRootFolderId: cleanId,
    });
  } catch {}
}

async function folderHasIndexFile(folderId) {
  const q = `'${driveQueryEscape(folderId)}' in parents and name = '${driveQueryEscape(INDEX_FILE_NAME)}' and trashed = false`;
  const list = await driveFetch(
    `/files?q=${encodeURIComponent(q)}&spaces=drive&orderBy=modifiedTime%20desc&pageSize=3&fields=files(id,name,size,modifiedTime)`
  ).catch(() => null);
  const file = Array.isArray(list?.files) ? list.files[0] : null;
  return file || null;
}

export async function pickCanonicalRootFolderCandidate(candidates = [], inspectCandidate = null) {
  const list = Array.isArray(candidates) ? candidates.filter((f) => f && f.id) : [];
  if (!list.length) return null;
  if (list.length === 1 || typeof inspectCandidate !== 'function') return list[0];

  const scored = await Promise.all(
    list.slice(0, 12).map(async (f, idx) => {
      const info = await inspectCandidate(f).catch(() => ({
        matchesCount: 0,
        hasIndex: false,
        hasSubfolders: false,
        isRoot: Array.isArray(f.parents) ? f.parents.includes('root') : false,
      }));
      const score =
        Number(info.matchesCount || 0) * 1_000_000 +
        (info.hasIndex ? 10_000 : 0) +
        (info.hasSubfolders ? 1_000 : 0) +
        (info.isRoot ? 100 : 0);
      return { f, idx, score };
    })
  );

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const tA = Date.parse(a.f.createdTime || 0) || 0;
    const tB = Date.parse(b.f.createdTime || 0) || 0;
    if (tA !== tB) return tA - tB;
    return a.idx - b.idx;
  });

  return scored[0]?.f || list[0];
}

export async function ensureCs2DataRootFolder(optsOrForce = false) {
  const opts =
    typeof optsOrForce === 'object' && optsOrForce !== null
      ? optsOrForce
      : { forceVerify: Boolean(optsOrForce), createIfMissing: true };
  const forceVerify = Boolean(opts.forceVerify);
  const createIfMissing = opts.createIfMissing !== undefined ? Boolean(opts.createIfMissing) : true;
  const allowReplaceSaved = Boolean(opts.allowReplaceSaved);
  const forceCreateNew = Boolean(opts.forceCreateNew);

  if (driveState.rootFolderId && !forceVerify && !forceCreateNew && !allowReplaceSaved) {
    return driveState.rootFolderId;
  }
  if (drivePromises.rootFolderPromise && !forceCreateNew && !allowReplaceSaved) {
    const id = await drivePromises.rootFolderPromise;
    if (id && (!forceVerify || driveState.rootFolderId === id)) return id;
  }

  const run = (async () => {
    const savedMeta = allowReplaceSaved || forceCreateNew
      ? { folderId: '', savedName: '', source: 'replaced', clubFolderConflict: false }
      : await getSavedDriveRootFolderMeta();
    const savedId = savedMeta.folderId || '';
    const rejectedIds = new Set();
    let conflictCleared = Boolean(savedMeta.clubFolderConflict);

    if (!forceCreateNew && savedId) {
      try {
        const verified = await driveFetch(
          `/files/${encodeURIComponent(savedId)}?fields=id,name,trashed,parents`
        );
        if (verified?.id && !verified?.trashed) {
          if (isLikelyAdminOrRenamedFolder(verified)) {
            rejectedIds.add(verified.id);
            conflictCleared = true;
          } else {
            let vaultRejected = false;
            if (savedMeta.source !== 'vault' || String(verified.name || '').trim() !== savedMeta.savedName) {
              try {
                await persistSavedDriveRootFolderId(verified.id, verified.name || ROOT_FOLDER_NAME);
              } catch (saveErr) {
                if (Number(saveErr?.status || saveErr?.httpStatus) === 400) {
                  vaultRejected = true;
                  rejectedIds.add(verified.id);
                  conflictCleared = true;
                }
              }
            }
            if (!vaultRejected) {
              const idxFile = await folderHasIndexFile(verified.id);
              if (idxFile) {
                driveState.rootFolderId = verified.id;
                driveState.rootFolderName = String(verified.name || ROOT_FOLDER_NAME).trim() || ROOT_FOLDER_NAME;
                driveState.savedRootFolderId = '';
                driveState.needsFolderLink = false;
                driveState.rootFolderMissing = false;
                driveState.folderConflictCleared = conflictCleared;
                notifyDriveListeners();
                return verified.id;
              }
              // Saved folder exists cleanly, check if another populated CS2 Data folder exists before committing
              const probeQ = `name = '${driveQueryEscape(ROOT_FOLDER_NAME)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
              const probeList = await driveFetch(
                `/files?q=${encodeURIComponent(probeQ)}&spaces=drive&orderBy=modifiedTime%20desc&pageSize=25&fields=files(id,name,parents,createdTime,modifiedTime)`
              ).catch(() => null);
              const others = (probeList?.files || []).filter(
                (f) => f?.id && f.id !== verified.id && !rejectedIds.has(f.id) && !isLikelyAdminOrRenamedFolder(f)
              );
              if (!others.length) {
                driveState.rootFolderId = verified.id;
                driveState.rootFolderName = String(verified.name || ROOT_FOLDER_NAME).trim() || ROOT_FOLDER_NAME;
                driveState.savedRootFolderId = '';
                driveState.needsFolderLink = false;
                driveState.rootFolderMissing = false;
                driveState.folderConflictCleared = conflictCleared;
                notifyDriveListeners();
                return verified.id;
              }
            }
          }
        }
      } catch (err) {
        if (Number(err?.httpStatus) !== 404 && Number(err?.httpStatus) !== 403) {
          throw err;
        }
      }
    }

    if (!forceCreateNew) {
      const q = `name = '${driveQueryEscape(ROOT_FOLDER_NAME)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
      const list = await driveFetch(
        `/files?q=${encodeURIComponent(q)}&spaces=drive&orderBy=modifiedTime%20desc&pageSize=25&fields=files(id,name,parents,createdTime,modifiedTime)`
      );
      let candidates = (Array.isArray(list?.files) ? list.files : []).filter(
        (f) => f?.id && !rejectedIds.has(f.id) && !isLikelyAdminOrRenamedFolder(f)
      );

      while (candidates.length > 0) {
        const chosen = await pickCanonicalRootFolderCandidate(candidates, async (folder) => {
          const idxFile = await folderHasIndexFile(folder.id);
          let matchesCount = 0;
          if (idxFile?.id) {
            try {
              const raw = await driveFetch(`/files/${encodeURIComponent(idxFile.id)}?alt=media`, { responseType: 'text' });
              const parsed = raw ? JSON.parse(raw) : null;
              matchesCount = Array.isArray(parsed?.matches) ? parsed.matches.length : 0;
            } catch {}
          }
          const subQ = `'${driveQueryEscape(folder.id)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
          const subRes = await driveFetch(`/files?q=${encodeURIComponent(subQ)}&spaces=drive&pageSize=1&fields=files(id)`).catch(() => null);
          return {
            matchesCount,
            hasIndex: Boolean(idxFile?.id),
            hasSubfolders: Boolean(Array.isArray(subRes?.files) && subRes.files.length > 0),
            isRoot: Array.isArray(folder.parents) ? folder.parents.includes('root') : true,
          };
        });
        if (!chosen?.id) break;
        try {
          await persistSavedDriveRootFolderId(chosen.id, chosen.name || ROOT_FOLDER_NAME);
        } catch (saveErr) {
          if (Number(saveErr?.status || saveErr?.httpStatus) === 400) {
            rejectedIds.add(chosen.id);
            conflictCleared = true;
            candidates = candidates.filter((f) => f.id !== chosen.id);
            continue;
          }
        }
        driveState.rootFolderId = chosen.id;
        driveState.rootFolderName = String(chosen.name || ROOT_FOLDER_NAME).trim() || ROOT_FOLDER_NAME;
        driveState.savedRootFolderId = '';
        driveState.needsFolderLink = false;
        driveState.rootFolderMissing = false;
        driveState.folderConflictCleared = conflictCleared;
        notifyDriveListeners();
        return chosen.id;
      }
    }

    // If no accessible CS2 Data folder exists (or forceCreateNew requested),
    // automatically create a fresh CS2 Data folder when createIfMissing is enabled.
    if (!createIfMissing) {
      driveState.rootFolderId = '';
      driveState.rootFolderName = '';
      driveState.savedRootFolderId = '';
      driveState.needsFolderLink = false;
      driveState.rootFolderMissing = false;
      driveState.folderConflictCleared = conflictCleared;
      notifyDriveListeners();
      return '';
    }

    const created = await driveFetch('/files?fields=id,name,modifiedTime', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: ROOT_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
        parents: ['root'],
        appProperties: { cs2CoachRoot: '1' },
      }),
    });
    if (!created?.id) throw new Error(t('drive.createRootFailed', {}, 'Failed to create CS2 Data folder.'));
    driveState.rootFolderId = created.id;
    driveState.rootFolderName = String(created.name || ROOT_FOLDER_NAME).trim() || ROOT_FOLDER_NAME;
    driveState.savedRootFolderId = '';
    driveState.needsFolderLink = false;
    driveState.rootFolderMissing = false;
    driveState.folderConflictCleared = false;
    driveState.error = '';
    driveState.errorCode = '';
    await persistSavedDriveRootFolderId(created.id, driveState.rootFolderName).catch(() => {});
    notifyDriveListeners();
    return created.id;
  })();

  drivePromises.rootFolderPromise = run;
  try {
    return await run;
  } finally {
    if (drivePromises.rootFolderPromise === run) drivePromises.rootFolderPromise = null;
  }
}

export async function createNewDriveRootFolder({ allowReplaceSaved = true, forceCreateNew = true } = {}) {
  requireActivePlayerSession();
  await resolveDriveToken({ interactive: true });
  resetDriveFolderFileCaches();
  const folderId = await ensureCs2DataRootFolder({
    forceVerify: true,
    createIfMissing: true,
    allowReplaceSaved,
    forceCreateNew,
  });
  if (!folderId) {
    throw new Error(t('drive.createRootFailed', {}, 'Failed to create CS2 Data folder.'));
  }
  await driveRuntimeHooks.loadMatchesIndex({ forceReload: true, createIfMissing: true });
  notifyDriveListeners();
  return folderId;
}

export async function deletePersonalDriveCs2DataFolder() {
  const token = getDriveAccessToken();
  if (!token) {
    return { ok: false, skipped: true, deletedFolders: 0 };
  }
  const folderIds = new Set();
  if (driveState.rootFolderId) folderIds.add(String(driveState.rootFolderId));
  if (driveState.savedRootFolderId) folderIds.add(String(driveState.savedRootFolderId));
  try {
    const savedId = await getSavedDriveRootFolderId();
    if (savedId) folderIds.add(String(savedId));
  } catch {}

  try {
    const q = `name = '${driveQueryEscape(ROOT_FOLDER_NAME)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
    const list = await driveFetch(
      `/files?q=${encodeURIComponent(q)}&spaces=drive&pageSize=50&fields=files(id,name)`
    );
    for (const f of list?.files || []) {
      if (f?.id) folderIds.add(String(f.id));
    }
  } catch {}

  let deletedFolders = 0;
  for (const id of folderIds) {
    try {
      await driveFetch(`/files/${encodeURIComponent(id)}`, { method: 'DELETE' });
      deletedFolders += 1;
    } catch {
      try {
        await driveFetch(`/files/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ trashed: true }),
        });
        deletedFolders += 1;
      } catch {}
    }
  }

  resetDriveCache();
  clearDriveSession({ clearPlayer: true, clearUser: true });
  notifyDriveListeners();
  return { ok: true, skipped: false, deletedFolders };
}

function loadGooglePickerApi() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Google Picker is only available in browser.'));
  }
  if (window.google?.picker?.PickerBuilder) return Promise.resolve(true);
  if (pickerPromise) return pickerPromise;
  pickerPromise = new Promise((resolve, reject) => {
    const loadPickerModule = () => {
      if (!window.gapi?.load) {
        reject(new Error('Google API loader failed to initialize.'));
        return;
      }
      window.gapi.load('picker', {
        callback: () => {
          if (window.google?.picker?.PickerBuilder) resolve(true);
          else reject(new Error('Google Picker library failed to load.'));
        },
        onerror: () => reject(new Error('Google Picker module failed to load.')),
        timeout: 8000,
        ontimeout: () => reject(new Error('Google Picker timed out while loading.')),
      });
    };
    if (window.gapi?.load) {
      loadPickerModule();
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://apis.google.com/js/api.js';
    script.async = true;
    script.defer = true;
    script.onload = loadPickerModule;
    script.onerror = () => reject(new Error('Failed to load Google Picker script.'));
    document.head.appendChild(script);
  }).catch((err) => {
    pickerPromise = null;
    throw err;
  });
  return pickerPromise;
}

export async function linkExistingDriveFolderWithPicker() {
  requireActivePlayerSession();
  const isFa = getLocale() === 'fa';
  ensureDriveConfigSync();
  if (!authState.initialized) await initDriveConfig();

  const token = await resolveDriveToken({ interactive: true });
  try {
    await loadGooglePickerApi();
  } catch (loadErr) {
    throw new Error(
      isFa
        ? `ابزار انتخاب پوشهٔ گوگل (Google Picker) بارگذاری نشد: ${loadErr?.message || ''}`
        : `Could not load Google Picker: ${loadErr?.message || 'Unavailable'}`
    );
  }

  const cfg = authState.cfg || {};
  const activeClientId = String(cfg.personalDriveOAuthClientId || cfg.oAuthClientId || '').trim();
  const clientProjMatch = activeClientId.match(/^(\d{6,})-/);
  const appId = String(clientProjMatch?.[1] || cfg.messagingSenderId || '').trim();
  const pickerNs = window.google?.picker;
  if (!pickerNs?.PickerBuilder || !appId) {
    throw new Error(
      isFa
        ? 'پیکربندی Google Picker کامل نیست (App ID یافت نشد).'
        : 'Google Picker configuration is incomplete (missing App ID).'
    );
  }

  const pickedDoc = await new Promise((resolve, reject) => {
    try {
      const folderView = new pickerNs.DocsView(pickerNs.ViewId.FOLDERS)
        .setIncludeFolders(true)
        .setSelectFolderEnabled(true)
        .setMode(pickerNs.DocsViewMode.LIST);

      const indexView = new pickerNs.DocsView(pickerNs.ViewId.DOCS)
        .setMimeTypes('application/json')
        .setQuery(INDEX_FILE_NAME)
        .setMode(pickerNs.DocsViewMode.LIST);

      const pickerOrigin =
        window.location?.ancestorOrigins && window.location.ancestorOrigins.length > 0
          ? window.location.ancestorOrigins[window.location.ancestorOrigins.length - 1]
          : window.location?.origin || '';
      const builder = new pickerNs.PickerBuilder()
        .setAppId(appId)
        .setOAuthToken(token)
        .setLocale(isFa ? 'fa' : 'en')
        .setTitle(
          isFa
            ? 'پوشهٔ قبلی CS2 Data (یا فایل matches-index.json) را انتخاب کنید'
            : 'Select your existing CS2 Data folder (or matches-index.json)'
        )
        .addView(folderView)
        .addView(indexView)
        .setCallback((data) => {
          if (!data) return;
          if (data[pickerNs.Response.ACTION] === pickerNs.Action.PICKED) {
            const doc = Array.isArray(data[pickerNs.Response.DOCUMENTS]) ? data[pickerNs.Response.DOCUMENTS][0] : null;
            resolve(doc || null);
          } else if (data[pickerNs.Response.ACTION] === pickerNs.Action.CANCEL) {
            resolve(null);
          }
        });
      if (pickerOrigin && typeof builder.setOrigin === 'function') {
        builder.setOrigin(pickerOrigin);
      }

      const picker = builder.build();
      picker.setVisible(true);
    } catch (err) {
      reject(err);
    }
  });

  if (!pickedDoc?.id) {
    return { cancelled: true };
  }

  const folderMime = 'application/vnd.google-apps.folder';
  let targetFolderId = '';
  let directIndexFileId = '';

  if (pickedDoc.mimeType === folderMime) {
    targetFolderId = String(pickedDoc.id);
  } else {
    const fileMeta = await driveFetch(
      `/files/${encodeURIComponent(pickedDoc.id)}?fields=id,name,parents,mimeType`
    );
    directIndexFileId = String(fileMeta?.id || pickedDoc.id);
    const parentId = Array.isArray(fileMeta?.parents) ? String(fileMeta.parents[0] || '') : '';
    if (parentId) {
      try {
        const parentMeta = await driveFetch(`/files/${encodeURIComponent(parentId)}?fields=id,name,trashed`);
        if (parentMeta?.id && !parentMeta.trashed) targetFolderId = parentMeta.id;
      } catch {}
    }
    if (!targetFolderId) {
      const rawText = await driveFetch(`/files/${encodeURIComponent(directIndexFileId)}?alt=media`, {
        responseType: 'text',
      });
      const parsed = rawText ? JSON.parse(rawText) : driveRuntimeHooks.createEmptyIndexObj();
      const normalized = driveRuntimeHooks.normalizeMatchesIndex(parsed);
      const freshRoot = await ensureCs2DataRootFolder({
        forceVerify: true,
        createIfMissing: true,
        allowReplaceSaved: true,
      });
      await driveRuntimeHooks.saveMatchesIndex(normalized);
      return {
        ok: true,
        importedFromFile: true,
        folderId: freshRoot,
        matchesCount: normalized.matches.length,
      };
    }
  }

  const verifiedFolder = await driveFetch(
    `/files/${encodeURIComponent(targetFolderId)}?fields=id,name,mimeType,trashed`
  );
  if (!verifiedFolder?.id || verifiedFolder.trashed || verifiedFolder.mimeType !== folderMime) {
    throw new Error(
      isFa ? 'مورد انتخاب‌شده یک پوشهٔ معتبر در گوگل درایو نیست.' : 'Selected item is not a valid Drive folder.'
    );
  }
  if (isLikelyAdminOrRenamedFolder(verifiedFolder)) {
    throw new Error(
      isFa
        ? 'این پوشه برای استفادهٔ شخصی «CS2 Data» مجاز نیست؛ لطفاً پوشهٔ شخصی دیگری انتخاب کنید یا از دکمهٔ ساخت پوشهٔ مجزا استفاده کنید.'
        : 'This folder cannot be used as your personal CS2 Data folder. Please choose another personal folder or create a new CS2 Data folder.'
    );
  }

  await persistSavedDriveRootFolderId(verifiedFolder.id, verifiedFolder.name || ROOT_FOLDER_NAME);
  resetDriveFolderFileCaches();
  driveState.rootFolderId = verifiedFolder.id;
  driveState.rootFolderName = String(verifiedFolder.name || ROOT_FOLDER_NAME).trim() || ROOT_FOLDER_NAME;
  driveState.savedRootFolderId = '';
  driveState.needsFolderLink = false;
  driveState.rootFolderMissing = false;
  driveState.folderConflictCleared = false;
  driveState.error = '';
  driveState.errorCode = '';
  const loaded = await driveRuntimeHooks.loadMatchesIndex({ forceReload: true, createIfMissing: false });
  notifyDriveListeners();
  return {
    ok: true,
    folderId: verifiedFolder.id,
    folderName: driveState.rootFolderName,
    indexExists: Boolean(loaded?.indexExists),
    matchesCount: Array.isArray(loaded?.matches) ? loaded.matches.length : 0,
  };
}

function extractFolderTagId(name) {
  const m = String(name || '').match(/\((\d{3,6})\)/);
  return m ? m[1] : '';
}

function buildTaggedFolderName(base, tagId) {
  const stripped = String(base || '')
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

function pickUniqueNumericTag(usedIds) {
  for (let i = 0; i < 64; i++) {
    const id = String(1000 + Math.floor(Math.random() * 9000));
    if (!usedIds.has(id)) return id;
  }
  for (let n = 1000; n <= 9999; n++) {
    const id = String(n);
    if (!usedIds.has(id)) return id;
  }
  for (let n = 10000; n <= 99999; n++) {
    const id = String(n);
    if (!usedIds.has(id)) return id;
  }
  return String(Date.now()).slice(-6);
}

async function listChildFolderNames(rootId) {
  const names = [];
  let pageToken = '';
  const q = `'${driveQueryEscape(rootId)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  for (let page = 0; page < 10; page++) {
    const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
    const list = await driveFetch(`/files?q=${encodeURIComponent(q)}&spaces=drive&pageSize=200&fields=nextPageToken,files(id,name)${tokenParam}`);
    const files = Array.isArray(list?.files) ? list.files : [];
    for (const f of files) {
      if (f?.name) names.push(String(f.name).trim());
    }
    pageToken = String(list?.nextPageToken || '').trim();
    if (!pageToken) break;
  }
  return names;
}

export async function resolveUniqueSubfolderName(rootId, desiredName, { forceTag = false } = {}) {
  const base = sanitizeDriveName(desiredName, `CS2 Match ${new Date().toISOString().slice(0, 10)}`);
  const existingNames = await listChildFolderNames(rootId);
  const taken = new Set(existingNames.map((n) => n.toLowerCase()));
  const usedIds = new Set();
  for (const n of existingNames) {
    const tag = extractFolderTagId(n);
    if (tag) usedIds.add(tag);
  }
  const existingTag = extractFolderTagId(base);
  if (!forceTag && !taken.has(base.toLowerCase())) return base;
  if (existingTag && !usedIds.has(existingTag) && !taken.has(base.toLowerCase())) return base;

  for (let attempt = 0; attempt < 25; attempt++) {
    const tagId = pickUniqueNumericTag(usedIds);
    usedIds.add(tagId);
    const candidate = buildTaggedFolderName(base, tagId);
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return buildTaggedFolderName(base, String(Date.now()).slice(-6));
}

export async function createMatchSubfolder(desiredName) {
  let rootId = await ensureCs2DataRootFolder();
  if (!rootId) {
    const err = new Error(
      driveState.error ||
        (getLocale() === 'fa'
          ? 'ابتدا پوشهٔ قبلی CS2 Data را از درایو متصل کنید یا پوشهٔ جدید بسازید.'
          : 'Please link your existing CS2 Data folder or create one in Settings -> Google Drive.')
    );
    err.code = 'DRIVE_FOLDER_LINK_REQUIRED';
    throw err;
  }
  let finalName;
  try {
    finalName = await resolveUniqueSubfolderName(rootId, desiredName, { forceTag: true });
  } catch (err) {
    if (Number(err?.httpStatus) === 404) {
      driveState.rootFolderId = '';
      rootId = await ensureCs2DataRootFolder(true);
      if (!rootId) {
        const linkErr = new Error(
          driveState.error || 'CS2 Data folder link required.'
        );
        linkErr.code = 'DRIVE_FOLDER_LINK_REQUIRED';
        throw linkErr;
      }
      finalName = await resolveUniqueSubfolderName(rootId, desiredName, { forceTag: true });
    } else {
      throw err;
    }
  }
  const created = await driveFetch('/files?fields=id,name,modifiedTime', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: finalName,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [rootId],
    }),
  });
  if (!created?.id) throw new Error(t('drive.createMatchFolderFailed', {}, 'Failed to create match folder.'));
  return { id: created.id, name: created.name || finalName };
}


const ENVELOPE_B64_RE = /^[A-Za-z0-9+/=]+$/;
const VAULT_STEAM_ID64_RE = /^7656119[0-9]{10}$/;
const VAULT_ISO_RE = /^[0-9T:+.Z-]+$/;
const VAULT_SYNC_STATUS_SET = new Set(['idle', 'synced', 'up_to_date', 'demo_expired', 'auth_error', 'error']);

function sanitizeBaseEncryptedEnvelope(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (Number(raw.v) !== 1) return null;
  const iv = String(raw.iv || '').trim();
  const tag = String(raw.tag || '').trim();
  const ct = String(raw.ct || '').trim();
  if (
    iv.length < 12 || iv.length > 32 || !ENVELOPE_B64_RE.test(iv) ||
    tag.length < 16 || tag.length > 40 || !ENVELOPE_B64_RE.test(tag) ||
    ct.length < 16 || ct.length > 2048 || !ENVELOPE_B64_RE.test(ct)
  ) {
    return null;
  }
  return { v: 1, iv, tag, ct };
}

export function sanitizeEncryptedByokEnvelope(raw) {
  const base = sanitizeBaseEncryptedEnvelope(raw);
  if (!base) return null;
  const lastTestedRaw = String(raw.lastTestedAt || '').trim().slice(0, 40);
  return {
    ...base,
    maskedKey: String(raw.maskedKey || '').trim().slice(0, 24),
    lastTestOk: Boolean(raw.lastTestOk),
    lastTestedAt: lastTestedRaw && VAULT_ISO_RE.test(lastTestedRaw) ? lastTestedRaw : '',
  };
}

export function sanitizeEncryptedSyncEnvelope(raw) {
  const base = sanitizeBaseEncryptedEnvelope(raw);
  if (!base) return null;
  const steamRaw = String(raw.steamId64 || '').trim();
  const statusRaw = String(raw.lastSyncStatus || 'idle').trim();
  const lastSyncRaw = String(raw.lastSyncAt || '').trim().slice(0, 40);
  return {
    ...base,
    maskedAuthCode: String(raw.maskedAuthCode || '').trim().slice(0, 24),
    hasAuthCode: Boolean(raw.hasAuthCode),
    hasShareCode: Boolean(raw.hasShareCode),
    steamId64: VAULT_STEAM_ID64_RE.test(steamRaw) ? steamRaw : '',
    faceitLinked: Boolean(raw.faceitLinked),
    lastSyncStatus: VAULT_SYNC_STATUS_SET.has(statusRaw) ? statusRaw : 'idle',
    lastSyncAt: lastSyncRaw && VAULT_ISO_RE.test(lastSyncRaw) ? lastSyncRaw : '',
  };
}

async function findSecretsVaultFileInDrive(rootId) {
  const q = `name = '${driveQueryEscape(SECRETS_VAULT_FILE_NAME)}' and '${driveQueryEscape(rootId)}' in parents and trashed = false`;
  const list = await driveFetch(`/files?q=${encodeURIComponent(q)}&fields=files(id,name,modifiedTime)&pageSize=5`);
  return Array.isArray(list?.files) && list.files.length ? list.files[0] : null;
}

export async function loadPersonalSecretsVaultFromDrive({ allowCreateFolder = false } = {}) {
  if (!getDriveAccessToken()) return null;
  try {
    const rootId = await ensureCs2DataRootFolder({ createIfMissing: allowCreateFolder });
    if (!rootId) return null;
    const file = await findSecretsVaultFileInDrive(rootId);
    if (!file?.id) return null;
    const rawText = await driveFetch(`/files/${encodeURIComponent(file.id)}?alt=media`, { responseType: 'text' });
    const parsed = rawText ? JSON.parse(rawText) : null;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      v: 1,
      fileId: file.id,
      byokVault: sanitizeEncryptedByokEnvelope(parsed.byokVault),
      syncVault: sanitizeEncryptedSyncEnvelope(parsed.syncVault),
      updatedAt: String(parsed.updatedAt || file.modifiedTime || ''),
    };
  } catch (err) {
    console.warn('Could not read secrets-vault.enc.json from Google Drive:', err?.message || err);
    return null;
  }
}

export async function savePersonalSecretsVaultToDrive({
  byokVault = undefined,
  syncVault = undefined,
  removeByok = false,
  removeSync = false,
} = {}) {
  if (!getDriveAccessToken()) return { ok: false, skipped: true, reason: 'drive_disconnected' };
  try {
    const rootId = await ensureCs2DataRootFolder({ createIfMissing: true });
    if (!rootId) return { ok: false, skipped: true, reason: 'no_root_folder' };
    const existingFile = await findSecretsVaultFileInDrive(rootId);
    let existing = { byokVault: null, syncVault: null };
    if (existingFile?.id) {
      try {
        const rawText = await driveFetch(`/files/${encodeURIComponent(existingFile.id)}?alt=media`, { responseType: 'text' });
        const parsed = rawText ? JSON.parse(rawText) : null;
        if (parsed && typeof parsed === 'object') {
          existing = {
            byokVault: sanitizeEncryptedByokEnvelope(parsed.byokVault),
            syncVault: sanitizeEncryptedSyncEnvelope(parsed.syncVault),
          };
        }
      } catch {}
    }

    const nextByok = removeByok
      ? null
      : (byokVault !== undefined ? sanitizeEncryptedByokEnvelope(byokVault) : existing.byokVault);
    const nextSync = removeSync
      ? null
      : (syncVault !== undefined ? sanitizeEncryptedSyncEnvelope(syncVault) : existing.syncVault);

    const payload = {
      v: 1,
      byokVault: nextByok || null,
      syncVault: nextSync || null,
      updatedAt: new Date().toISOString(),
    };
    const meta = existingFile?.id
      ? { name: SECRETS_VAULT_FILE_NAME }
      : { name: SECRETS_VAULT_FILE_NAME, mimeType: 'application/json', parents: [rootId] };
    const uploaded = await driveMultipartUpload({
      fileId: existingFile?.id || '',
      metadata: meta,
      blobOrText: JSON.stringify(payload),
      contentType: 'application/json',
    });
    return { ok: true, fileId: uploaded?.id || existingFile?.id || '', payload };
  } catch (err) {
    console.warn('Could not save secrets-vault.enc.json to Google Drive:', err?.message || err);
    return { ok: false, error: err?.message || 'drive_vault_save_failed' };
  }
}

registerDriveRuntimeHooks({ ensureCs2DataRootFolder });
