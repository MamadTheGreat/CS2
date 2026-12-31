/* CS2 Coach Personal Matches Index, Summary Sharing, Demo Uploads & Legacy Migration */
import { get, post, rpc } from '../api.js';
import {
  getActivePlayer,
  getSessionToken,
  isVerifiedFirebaseSession,
  mustChangePassword,
  registerDriveAuthBridge,
  writeLocalTodosFallback,
} from '../auth.js';
import { getState, setActiveGoals, setMatches, setPersonalLineups, setPersonalStrats, setPersonalSummary, setQuota, setTodos } from '../state.js';
import { getLocale, showConfirmModal, t } from '../ui.js';
import { normalizeMapSlug } from '../maps-meta.js';
import { STRAT_SCHEMA_V2_VERSION, convertStratV1ToV2 } from '../../components/strat-board-state.js';
import {
  ROOT_FOLDER_NAME,
  INDEX_FILE_NAME,
  GOALS_FILE_NAME,
  TODOS_FILE_NAME,
  LINEUPS_FILE_NAME,
  STRATS_FILE_NAME,
  INSIGHTS_CACHE_FILE_NAME,
  INSIGHTS_ANALYZER_VERSION,
  DRIVE_API_BASE,
  PROACTIVE_RENEW_BEFORE_MS,
  tokenMem,
  authState,
  driveState,
  drivePromises,
  registerDriveRuntimeHooks,
  notifyDriveListeners,
  clearProactiveRefreshTimer,
  getDriveAccessToken,
  setDriveAccessToken,
  clearDriveSession,
  resetDriveCache,
  getDriveAuthState,
  loadGisScript,
  initDriveConfig,
  verifyDriveTokenAccess,
  tryRefreshDriveTokenSilent,
  syncPersonalDriveHint,
  requireActivePlayerSession,
  resolveDriveToken,
} from './drive-auth.js';
import {
  driveQueryEscape,
  driveFetch,
  driveMultipartUpload,
  driveSmartUpload,
  ensureCs2DataRootFolder,
  resolveUniqueSubfolderName,
  createMatchSubfolder,
  normalizeReplayAssetMeta,
  REPLAY_ASSET_MIME_TYPE,
  loadPersonalSecretsVaultFromDrive,
  savePersonalSecretsVaultToDrive,
} from './drive-fs.js';

export function scoreForMatch(stat = {}) {
  const kills = Math.max(0, Number(stat.kills) || 0);
  const deaths = Math.max(0, Number(stat.deaths) || 0);
  const kd = deaths ? kills / deaths : kills;
  const hsPct = Math.max(0, Math.min(100, Number(stat.hs) || 0));
  const assists = Math.max(0, Number(stat.assists) || 0);
  const damage = Math.max(0, Number(stat.damage) || 0);
  const adr = Math.max(0, Number(stat.adr) || 0);
  const ud = Math.max(0, Number(stat.ud) || 0);
  const mvp = stat.mvp === true ? 1 : Math.max(0, Number(stat.mvp) || 0);
  const score =
    Math.min(kd / 2, 1) * 3 +
    Math.min(damage / 3000, 1) * 2.2 +
    Math.min(mvp / 5, 1) * 1.5 +
    Math.min(adr / 150, 1) * 1.2 +
    Math.min(assists / 10, 1) * 0.8 +
    Math.min(ud / 350, 1) * 0.8 +
    (hsPct / 100) * 0.5;
  return Math.round(score * 10) / 10;
}

const DRIVE_EXT_KEY_RE = /^[a-zA-Z0-9_.:-]{4,96}$/;
const DRIVE_SHA256_RE = /^[a-f0-9]{64}$/;
const DRIVE_SHARE_CODE_RE = /^CSGO(?:-[ABCDEFGHJKLMNOPQRSTUVWXYZabcdefhijkmnopqrstuvwxyz23456789]{5}){5}$/;

export function normalizeExternalMatchKey(rawKey) {
  const s = String(rawKey || '').trim();
  if (!s || s.length > 96 || !DRIVE_EXT_KEY_RE.test(s)) return '';
  if (/^steam_share:/i.test(s)) {
    const rest = s.slice('steam_share:'.length);
    return /^[0-9]{1,20}$/.test(rest) ? `steam_share:${rest}` : '';
  }
  if (/^faceit:/i.test(s)) {
    const rest = s.slice('faceit:'.length);
    return rest.length >= 3 ? `faceit:${rest}` : '';
  }
  if (/^sha256:/i.test(s)) {
    const rest = s.slice('sha256:'.length).toLowerCase();
    return DRIVE_SHA256_RE.test(rest) ? `sha256:${rest}` : '';
  }
  return s;
}

export function normalizeSourceSha256(rawHash) {
  const s = String(rawHash || '').trim().toLowerCase();
  return DRIVE_SHA256_RE.test(s) ? s : '';
}

export function findDuplicateMatchRecord(matches = [], candidate = {}) {
  const list = Array.isArray(matches) ? matches : [];
  const candId = String(candidate?.id || '').trim();
  const candExtKey = normalizeExternalMatchKey(candidate?.externalMatchKey || candidate?.external_match_key || '');
  const candSha = normalizeSourceSha256(candidate?.sourceSha256 || candidate?.source_sha256 || '');
  const candShare = DRIVE_SHARE_CODE_RE.test(String(candidate?.shareCode || '').trim())
    ? String(candidate.shareCode).trim()
    : '';

  for (const m of list) {
    if (!m || typeof m !== 'object') continue;
    if (candId && String(m.id || '') === candId) return m;
    if (candExtKey && normalizeExternalMatchKey(m.externalMatchKey || '') === candExtKey) return m;
    if (candSha && normalizeSourceSha256(m.sourceSha256 || '') === candSha) return m;
    if (candShare && String(m.shareCode || '').trim() === candShare) return m;
  }
  return null;
}

export function hasProcessedExternalMatchKey(matches = [], externalMatchKey = '') {
  const cleanKey = normalizeExternalMatchKey(externalMatchKey);
  if (!cleanKey) return false;
  return Boolean(findDuplicateMatchRecord(matches, { externalMatchKey: cleanKey }));
}

export function normalizeMatchRecord(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const s1 = Math.max(0, Math.round(Number(src.team1Score ?? src.score1 ?? 0) || 0));
  const s2 = Math.max(0, Math.round(Number(src.team2Score ?? src.score2 ?? 0) || 0));
  let result = String(src.result || '').toUpperCase();
  if (!['W', 'L', 'T'].includes(result)) {
    result = s1 > s2 ? 'W' : s1 < s2 ? 'L' : 'T';
  }
  const stRaw = src.stats && typeof src.stats === 'object' ? src.stats : {};
  const stats = {
    kills: Math.max(0, Math.round(Number(stRaw.kills) || 0)),
    deaths: Math.max(0, Math.round(Number(stRaw.deaths) || 0)),
    assists: Math.max(0, Math.round(Number(stRaw.assists) || 0)),
    hs: Math.max(0, Math.min(100, Math.round(Number(stRaw.hs) || 0))),
    damage: Math.max(0, Math.round(Number(stRaw.damage) || 0)),
    adr: Math.max(0, Math.round((Number(stRaw.adr) || 0) * 10) / 10),
    ef: Math.max(0, Math.round(Number(stRaw.ef) || 0)),
    ud: Math.max(0, Math.round(Number(stRaw.ud) || 0)),
    mvp: Math.max(0, Math.round(Number(stRaw.mvp) || 0)),
  };
  const rawReplayFlag = src.demoArchive?.hasReplayFrames;
  const rawReplayCount = src.demoArchive?.replayFrameCount;
  const rawDeepBytes = src.demoArchive?.deepBytes;
  const rawReplayBytes = src.demoArchive?.replayBytes;
  const rawReplayAsset = normalizeReplayAssetMeta(src.demoArchive?.replayAsset || src.demoArchive?.replay_asset || null);
  const rawReplayFileId = String(src.demoArchive?.replayFileId || '').trim();
  const rawReplayFileName = String(src.demoArchive?.replayFileName || '').trim();
  const rawInsightsFileId = String(src.demoArchive?.insightsFileId || '').trim();
  const rawInsightsFileName = String(src.demoArchive?.insightsFileName || '').trim();
  const da =
    src.demoArchive && typeof src.demoArchive === 'object' && src.demoArchive.folderId
      ? {
          folderId: String(src.demoArchive.folderId || ''),
          folderName: String(src.demoArchive.folderName || ''),
          overviewFileId: String(src.demoArchive.overviewFileId || ''),
          overviewFileName: String(src.demoArchive.overviewFileName || ''),
          deepFileId: String(src.demoArchive.deepFileId || ''),
          deepFileName: String(src.demoArchive.deepFileName || ''),
          reportFileId: String(src.demoArchive.reportFileId || ''),
          ...(rawReplayFileId ? { replayFileId: rawReplayFileId } : {}),
          ...(rawReplayFileName ? { replayFileName: rawReplayFileName } : {}),
          ...(rawInsightsFileId ? { insightsFileId: rawInsightsFileId } : {}),
          ...(rawInsightsFileName ? { insightsFileName: rawInsightsFileName } : {}),
          contractFormat: String(src.demoArchive.contractFormat || 'cs2-ai-v1'),
          matchTimeIso: String(src.demoArchive.matchTimeIso || ''),
          ...(typeof rawReplayFlag === 'boolean' ? { hasReplayFrames: rawReplayFlag } : {}),
          ...(rawReplayCount != null && Number.isFinite(Number(rawReplayCount)) && Number(rawReplayCount) >= 0
            ? { replayFrameCount: Math.round(Number(rawReplayCount)) }
            : {}),
          ...(rawDeepBytes != null && Number.isFinite(Number(rawDeepBytes)) && Number(rawDeepBytes) >= 0
            ? { deepBytes: Math.round(Number(rawDeepBytes)) }
            : {}),
          ...(rawReplayBytes != null && Number.isFinite(Number(rawReplayBytes)) && Number(rawReplayBytes) >= 0
            ? { replayBytes: Math.round(Number(rawReplayBytes)) }
            : {}),
          ...(rawReplayAsset ? { replayAsset: rawReplayAsset } : {}),
        }
      : null;

  const externalMatchKey = normalizeExternalMatchKey(
    src.externalMatchKey || src.external_match_key || ''
  );
  const sourceSha256 = normalizeSourceSha256(src.sourceSha256 || src.source_sha256 || '');
  const shareCodeRaw = String(src.shareCode || '').trim();
  const shareCode = DRIVE_SHARE_CODE_RE.test(shareCodeRaw) ? shareCodeRaw : '';
  const syncStatusRaw = String(src.syncStatus || '').trim().toLowerCase();
  const syncStatus = ['synced', 'demo_expired'].includes(syncStatusRaw) ? syncStatusRaw : '';

  const nowIso = new Date().toISOString();
  return {
    id: String(src.id || `pm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`),
    title: String(src.title || '').trim().slice(0, 120),
    date: String(src.date || nowIso),
    mapName: String(src.mapName || 'Unknown'),
    mode: ['competitive', 'premier', 'faceit', 'wingman', 'casual', 'other'].includes(String(src.mode))
      ? String(src.mode)
      : 'premier',
    team1Score: s1,
    team2Score: s2,
    result,
    rounds: Array.isArray(src.rounds) ? src.rounds.slice(0, 60) : [],
    source: ['manual', 'ocr', 'demo'].includes(String(src.source)) ? String(src.source) : da ? 'demo' : 'manual',
    myTeamSide: Number(src.myTeamSide) === 2 ? 2 : 1,
    stats,
    score10: scoreForMatch(stats),
    steamPlayerName: String(src.steamPlayerName || '').slice(0, 64),
    steamId: String(src.steamId || '').slice(0, 40),
    notes: String(src.notes || '').slice(0, 500),
    ...(externalMatchKey ? { externalMatchKey } : {}),
    ...(sourceSha256 ? { sourceSha256 } : {}),
    ...(shareCode ? { shareCode } : {}),
    ...(syncStatus ? { syncStatus } : {}),
    demoArchive: da,
    createdAt: String(src.createdAt || nowIso),
    updatedAt: String(src.updatedAt || nowIso),
  };
}

function createEmptyIndexObj() {
  const player = getActivePlayer();
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    playerId: String(player?.id || ''),
    playerName: String(player?.name || ''),
    matches: [],
  };
}

export function normalizeMatchesIndex(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const list = Array.isArray(src.matches) ? src.matches.map(normalizeMatchRecord) : [];
  const seenIds = new Set();
  const seenExternalKeys = new Set();
  const seenSha256 = new Set();
  const deduped = [];
  for (const m of list) {
    if (seenIds.has(m.id)) continue;
    if (m.externalMatchKey && seenExternalKeys.has(m.externalMatchKey)) continue;
    if (m.sourceSha256 && seenSha256.has(m.sourceSha256)) continue;
    seenIds.add(m.id);
    if (m.externalMatchKey) seenExternalKeys.add(m.externalMatchKey);
    if (m.sourceSha256) seenSha256.add(m.sourceSha256);
    deduped.push(m);
  }
  const dayKey = (m) => {
    const raw = String(m?.date || '').trim();
    const iso = raw.match(/^(\d{4}-\d{2}-\d{2})/);
    if (iso) return iso[1];
    const fallback = new Date(m?.date || m?.createdAt || m?.uploadedAt || m?.updatedAt || 0);
    return Number.isNaN(fallback.getTime()) ? '' : fallback.toISOString().slice(0, 10);
  };
  const uploadMs = (m) => new Date(m?.createdAt || m?.uploadedAt || m?.updatedAt || m?.date || 0).getTime() || 0;
  deduped.sort((a, b) => {
    const da = dayKey(a);
    const db = dayKey(b);
    if (db !== da) return db.localeCompare(da);
    const diff = uploadMs(b) - uploadMs(a);
    if (diff !== 0) return diff;
    return String(b?.id || '').localeCompare(String(a?.id || ''));
  });
  const player = getActivePlayer();
  return {
    version: 1,
    updatedAt: String(src.updatedAt || new Date().toISOString()),
    playerId: String(src.playerId || player?.id || ''),
    playerName: String(src.playerName || player?.name || ''),
    matches: deduped,
  };
}

export async function loadMatchesIndex({ forceReload = false, createIfMissing = true } = {}) {
  requireActivePlayerSession();
  if (!forceReload && driveState.indexData && driveState.rootFolderId && (!createIfMissing || driveState.indexFileId)) {
    return {
      status: 'ready',
      indexExists: driveState.indexExists,
      folderId: driveState.rootFolderId,
      indexFileId: driveState.indexFileId,
      index: driveState.indexData,
      matches: driveState.indexData.matches,
    };
  }
  if (drivePromises.loadIndexPromise) {
    const prior = drivePromises.loadIndexPromise;
    const priorRes = await prior.promise;
    if (!forceReload && (!createIfMissing || driveState.indexFileId || priorRes?.status === 'needs_auth')) {
      return priorRes;
    }
    if (forceReload && prior.forceReload && (!createIfMissing || driveState.indexFileId || priorRes?.status === 'needs_auth')) {
      return priorRes;
    }
  }

  const work = (async () => {
    driveState.loading = true;
    driveState.error = '';
    driveState.errorCode = '';
    notifyDriveListeners();
    try {
      const tok = await resolveDriveToken({ interactive: false }).catch((e) => {
        if (e?.code === 'DRIVE_AUTH_REQUIRED') return '';
        throw e;
      });
      if (!tok) {
        driveState.loading = false;
        notifyDriveListeners();
        return {
          status: 'needs_auth',
          indexExists: false,
          folderId: '',
          indexFileId: '',
          index: null,
          matches: [],
        };
      }

      const rootId = await ensureCs2DataRootFolder({ forceVerify: forceReload, createIfMissing });
      if (!rootId) {
        driveState.indexFileId = '';
        driveState.indexExists = false;
        driveState.loading = false;
        setMatches([]);
        notifyDriveListeners();
        return {
          status: driveState.needsFolderLink ? 'needs_folder_link' : 'no_folder',
          indexExists: false,
          folderId: '',
          savedFolderId: driveState.savedRootFolderId || '',
          indexFileId: '',
          index: null,
          matches: [],
        };
      }
      const q = `'${driveQueryEscape(rootId)}' in parents and name = '${driveQueryEscape(INDEX_FILE_NAME)}' and trashed = false`;
      let list;
      try {
        list = await driveFetch(
          `/files?q=${encodeURIComponent(q)}&spaces=drive&orderBy=modifiedTime%20desc&pageSize=5&fields=files(id,name,modifiedTime)`
        );
      } catch (err) {
        if (Number(err?.httpStatus) === 404) {
          driveState.rootFolderId = '';
          const freshRoot = await ensureCs2DataRootFolder({ forceVerify: true, createIfMissing });
          if (!freshRoot) {
            driveState.loading = false;
            notifyDriveListeners();
            return {
              status: driveState.needsFolderLink ? 'needs_folder_link' : 'no_folder',
              indexExists: false,
              folderId: '',
              savedFolderId: driveState.savedRootFolderId || '',
              indexFileId: '',
              index: null,
              matches: [],
            };
          }
          const q2 = `'${driveQueryEscape(freshRoot)}' in parents and name = '${driveQueryEscape(INDEX_FILE_NAME)}' and trashed = false`;
          list = await driveFetch(
            `/files?q=${encodeURIComponent(q2)}&spaces=drive&orderBy=modifiedTime%20desc&pageSize=5&fields=files(id,name,modifiedTime)`
          );
        } else {
          throw err;
        }
      }

      const found = Array.isArray(list?.files) ? list.files[0] : null;
      if (!found?.id) {
        const emptyIdx = createEmptyIndexObj();
        if (createIfMissing) {
          const saved = await saveMatchesIndex(emptyIdx);
          driveState.loading = false;
          notifyDriveListeners();
          return {
            status: 'ready',
            indexExists: true,
            created: true,
            folderId: driveState.rootFolderId,
            indexFileId: driveState.indexFileId,
            index: saved,
            matches: saved.matches,
          };
        }
        driveState.indexFileId = '';
        driveState.indexExists = false;
        driveState.indexData = emptyIdx;
        driveState.lastSyncedAt = new Date().toISOString();
        driveState.loading = false;
        setMatches([]);
        notifyDriveListeners();
        return {
          status: 'ready',
          indexExists: false,
          folderId: driveState.rootFolderId,
          indexFileId: '',
          index: emptyIdx,
          matches: [],
        };
      }

      const rawText = await driveFetch(`/files/${encodeURIComponent(found.id)}?alt=media`, { responseType: 'text' });
      let parsed = null;
      try {
        parsed = rawText ? JSON.parse(rawText) : createEmptyIndexObj();
      } catch {
        throw new Error(t('drive.invalidIndexJson', {}, 'Invalid matches-index.json format.'));
      }
      const normalized = normalizeMatchesIndex(parsed);
      driveState.indexFileId = found.id;
      driveState.indexExists = true;
      driveState.indexData = normalized;
      driveState.lastSyncedAt = new Date().toISOString();
      driveState.loading = false;
      setMatches(normalized.matches);

      if (isVerifiedFirebaseSession() && normalized.matches.length && typeof window.CS2Firebase?.syncPersonalMatchSummaries === 'function') {
        void window.CS2Firebase.syncPersonalMatchSummaries(normalized.matches).catch(() => {});
      }

      notifyDriveListeners();
      return {
        status: 'ready',
        indexExists: true,
        folderId: driveState.rootFolderId,
        indexFileId: found.id,
        index: normalized,
        matches: normalized.matches,
      };
    } catch (err) {
      driveState.loading = false;
      driveState.error = err?.message || t('drive.readFolderError', {}, 'Failed to read Google Drive CS2 Data.');
      driveState.errorCode = err?.code || '';
      notifyDriveListeners();
      throw err;
    }
  })();

  const entry = { promise: work, forceReload: Boolean(forceReload) };
  drivePromises.loadIndexPromise = entry;
  try {
    return await work;
  } finally {
    if (drivePromises.loadIndexPromise === entry) drivePromises.loadIndexPromise = null;
  }
}

export async function saveMatchesIndex(nextIndex) {
  requireActivePlayerSession();
  const rootId = await ensureCs2DataRootFolder();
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
  const player = getActivePlayer();
  const normalized = normalizeMatchesIndex({
    ...nextIndex,
    updatedAt: new Date().toISOString(),
    playerId: String(player?.id || nextIndex?.playerId || ''),
    playerName: String(player?.name || nextIndex?.playerName || ''),
  });
  const text = JSON.stringify(normalized, null, 2);
  driveState.saving = true;
  notifyDriveListeners();
  try {
    let uploaded;
    if (driveState.indexFileId) {
      try {
        uploaded = await driveMultipartUpload({
          fileId: driveState.indexFileId,
          metadata: { name: INDEX_FILE_NAME },
          blobOrText: text,
          contentType: 'application/json',
        });
      } catch (patchErr) {
        if (Number(patchErr?.httpStatus) === 404) {
          driveState.indexFileId = '';
        } else {
          throw patchErr;
        }
      }
    }
    if (!uploaded) {
      uploaded = await driveMultipartUpload({
        metadata: {
          name: INDEX_FILE_NAME,
          mimeType: 'application/json',
          parents: [rootId],
        },
        blobOrText: text,
        contentType: 'application/json',
      });
    }
    driveState.indexFileId = uploaded.id;
    driveState.indexExists = true;
    driveState.indexData = normalized;
    driveState.lastSyncedAt = new Date().toISOString();
    driveState.error = '';
    driveState.errorCode = '';
    setMatches(normalized.matches);
    return normalized;
  } finally {
    driveState.saving = false;
    notifyDriveListeners();
  }
}

async function readDriveRootJsonFile(fileName, fileIdKey) {
  const token = getDriveAccessToken();
  if (!token) return { found: false, fileId: '', data: null };
  const rootId = await ensureCs2DataRootFolder({ createIfMissing: false });
  if (!rootId) return { found: false, fileId: '', data: null };

  let fileId = String(driveState[fileIdKey] || '').trim();
  if (!fileId) {
    const q = encodeURIComponent(
      `'${driveQueryEscape(rootId)}' in parents and name = '${driveQueryEscape(fileName)}' and trashed = false`
    );
    const list = await driveFetch(`/files?q=${q}&pageSize=5&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc`);
    const found = Array.isArray(list?.files) ? list.files[0] : null;
    fileId = found?.id ? String(found.id) : '';
  }
  if (!fileId) {
    return { found: false, fileId: '', data: null };
  }

  try {
    const rawText = await driveFetch(`/files/${encodeURIComponent(fileId)}?alt=media`, { responseType: 'text' });
    const parsed = rawText ? JSON.parse(rawText) : null;
    driveState[fileIdKey] = fileId;
    return { found: true, fileId, data: parsed };
  } catch (err) {
    if (Number(err?.httpStatus) === 404) {
      driveState[fileIdKey] = '';
      return { found: false, fileId: '', data: null };
    }
    throw err;
  }
}

async function writeDriveRootJsonFile(fileName, fileIdKey, payload) {
  const token = getDriveAccessToken();
  if (!token) return null;
  const rootId = await ensureCs2DataRootFolder({ createIfMissing: true });
  if (!rootId) return null;

  const text = JSON.stringify(payload, null, 2);
  let uploaded = null;
  const existingId = String(driveState[fileIdKey] || '').trim();
  if (existingId) {
    try {
      uploaded = await driveMultipartUpload({
        fileId: existingId,
        metadata: { name: fileName },
        blobOrText: text,
        contentType: 'application/json',
      });
    } catch (patchErr) {
      if (Number(patchErr?.httpStatus) === 404) {
        driveState[fileIdKey] = '';
      } else {
        throw patchErr;
      }
    }
  }
  if (!uploaded) {
    uploaded = await driveMultipartUpload({
      metadata: {
        name: fileName,
        mimeType: 'application/json',
        parents: [rootId],
      },
      blobOrText: text,
      contentType: 'application/json',
    });
  }
  if (uploaded?.id) {
    driveState[fileIdKey] = String(uploaded.id);
  }
  return uploaded;
}

export async function saveDriveGoals(goalsList, historyList = undefined) {
  const token = getDriveAccessToken();
  if (!token) return null;
  const items = (Array.isArray(goalsList) ? goalsList : [])
    .filter((g) => g && typeof g === 'object' && String(g.text || '').trim());
  const rawHistory = historyList !== undefined
    ? historyList
    : (Array.isArray(getState().goals?.history) ? getState().goals.history : driveState.goalsData?.history);
  const history = (Array.isArray(rawHistory) ? rawHistory : [])
    .filter((h) => h && typeof h === 'object' && String(h.text || '').trim())
    .slice(0, 100);
  const payload = {
    schemaVersion: 2,
    updatedAt: new Date().toISOString(),
    goals: items,
    history,
  };
  await writeDriveRootJsonFile(GOALS_FILE_NAME, 'goalsFileId', payload);
  driveState.goalsData = payload;
  notifyDriveListeners();
  return payload;
}

export async function loadDriveGoals({ forceReload = false } = {}) {
  const token = getDriveAccessToken();
  if (!token) return null;
  if (drivePromises.loadGoalsPromise && !forceReload) {
    return drivePromises.loadGoalsPromise;
  }
  const work = (async () => {
    const res = await readDriveRootJsonFile(GOALS_FILE_NAME, 'goalsFileId');
    if (res.found && res.data && typeof res.data === 'object') {
      const goals = Array.isArray(res.data.goals)
        ? res.data.goals.filter((g) => g && typeof g === 'object' && String(g.text || '').trim())
        : [];
      const history = Array.isArray(res.data.history)
        ? res.data.history.filter((h) => h && typeof h === 'object' && String(h.text || '').trim()).slice(0, 100)
        : [];
      driveState.goalsData = { ...res.data, goals, history };
      setActiveGoals(goals, history);
      notifyDriveListeners();
      return goals;
    }
    const localGoals = Array.isArray(getState().goals?.items)
      ? getState().goals.items.filter((g) => g && typeof g === 'object' && String(g.text || '').trim())
      : [];
    const localHistory = Array.isArray(getState().goals?.history)
      ? getState().goals.history.filter((h) => h && typeof h === 'object' && String(h.text || '').trim())
      : [];
    if (localGoals.length || localHistory.length) {
      await saveDriveGoals(localGoals, localHistory).catch(() => null);
    }
    return localGoals;
  })();
  drivePromises.loadGoalsPromise = work;
  try {
    return await work;
  } finally {
    if (drivePromises.loadGoalsPromise === work) drivePromises.loadGoalsPromise = null;
  }
}

export async function saveDriveTodos(todoList) {
  const token = getDriveAccessToken();
  if (!token) return null;
  const items = (Array.isArray(todoList) ? todoList : [])
    .filter((it) => it && typeof it === 'object' && it.id && String(it.text || '').trim());
  const payload = {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    todos: items,
  };
  await writeDriveRootJsonFile(TODOS_FILE_NAME, 'todosFileId', payload);
  driveState.todosData = payload;
  notifyDriveListeners();
  return payload;
}

export async function loadDriveTodos({ forceReload = false } = {}) {
  const token = getDriveAccessToken();
  if (!token) return null;
  if (drivePromises.loadTodosPromise && !forceReload) {
    return drivePromises.loadTodosPromise;
  }
  const work = (async () => {
    const pid = String(getActivePlayer()?.id || '');
    const res = await readDriveRootJsonFile(TODOS_FILE_NAME, 'todosFileId');
    if (res.found && res.data && typeof res.data === 'object') {
      const todos = Array.isArray(res.data.todos)
        ? res.data.todos.filter((it) => it && typeof it === 'object' && it.id && String(it.text || '').trim())
        : [];
      driveState.todosData = { ...res.data, todos };
      setTodos(todos);
      if (pid) writeLocalTodosFallback(todos, pid);
      notifyDriveListeners();
      return todos;
    }
    const localTodos = Array.isArray(getState().todos?.items)
      ? getState().todos.items.filter((it) => it && typeof it === 'object' && it.id && String(it.text || '').trim())
      : [];
    if (localTodos.length) {
      await saveDriveTodos(localTodos).catch(() => null);
    }
    return localTodos;
  })();
  drivePromises.loadTodosPromise = work;
  try {
    return await work;
  } finally {
    if (drivePromises.loadTodosPromise === work) drivePromises.loadTodosPromise = null;
  }
}

function normalizeRadarPointInput(raw) {
  if (!raw || typeof raw !== 'object') return { radar_x: 512, radar_y: 512, level: null };
  const rx = Number(raw.radar_x ?? raw.px ?? raw.x);
  const ry = Number(raw.radar_y ?? raw.py ?? raw.y);
  const clampPx = (val) => (Number.isFinite(val) ? Math.max(0, Math.min(1024, Math.round(val * 10) / 10)) : 512);
  const lvlRaw = String(raw.level || '').trim().toLowerCase();
  const level = lvlRaw === 'upper' || lvlRaw === 'lower' ? lvlRaw : null;
  return {
    radar_x: clampPx(rx),
    radar_y: clampPx(ry),
    level,
  };
}

function normalizeWorldCoordInput(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const x = Number(raw.x);
  const y = Number(raw.y);
  const z = Number(raw.z);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return {
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
    z: Number.isFinite(z) ? Math.round(z * 10) / 10 : 0,
  };
}

export function normalizePersonalLineupRecord(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const slug = normalizeMapSlug(src.slug || src.map || src.mapName || 'mirage', { fallback: 'mirage' });
  const mapKey = `de_${slug}`;
  const sideRaw = String(src.side || '').trim().toUpperCase();
  const side = sideRaw === 'CT' ? 'CT' : 'T';
  const utilRaw = String(src.utility_type || src.utilityType || src.grenade || 'smoke').trim().toLowerCase();
  const utilityType = ['smoke', 'flash', 'molotov', 'he'].includes(utilRaw)
    ? utilRaw
    : utilRaw === 'incgrenade' || utilRaw === 'molly'
      ? 'molotov'
      : utilRaw === 'flashbang'
        ? 'flash'
        : utilRaw === 'hegrenade'
          ? 'he'
          : 'smoke';
  const throwRaw = String(src.throw_type || src.throwType || 'standing').trim().toLowerCase();
  const throwType = ['jumpthrow', 'standing', 'running', 'w_jumpthrow', 'crouch'].includes(throwRaw) ? throwRaw : 'standing';
  const standWorld = normalizeWorldCoordInput(src.stand_world_pos || src.standWorldPos);
  const landWorld = normalizeWorldCoordInput(src.land_world_pos || src.landWorldPos);
  const standRadar = normalizeRadarPointInput(src.stand_radar_pos || src.standRadarPos);
  const landRadar = normalizeRadarPointInput(src.land_radar_pos || src.landRadarPos);
  let practiceCmd = String(src.practice_cmd || src.practiceCmd || '').trim().slice(0, 180);
  if (!practiceCmd && standWorld) {
    const yawDeg =
      landWorld && (landWorld.x !== standWorld.x || landWorld.y !== standWorld.y)
        ? Math.round((Math.atan2(landWorld.y - standWorld.y, landWorld.x - standWorld.x) * 180) / Math.PI * 100) / 100
        : 0;
    practiceCmd = `setpos ${standWorld.x} ${standWorld.y} ${standWorld.z}; setang -20.00 ${yawDeg.toFixed(2)} 0;`;
  }
  const titleBase = String(src.title || src.title_fa || src.title_en || '').trim().slice(0, 120);
  const titleFa = String(src.title_fa || titleBase).trim().slice(0, 120);
  const titleEn = String(src.title_en || titleBase).trim().slice(0, 120);
  const aimBase = String(src.aim_cue || src.aim_cue_fa || src.aim_cue_en || '').trim().slice(0, 300);
  const aimFa = String(src.aim_cue_fa || aimBase).trim().slice(0, 300);
  const aimEn = String(src.aim_cue_en || aimBase).trim().slice(0, 300);
  const refRaw = src.demoRef && typeof src.demoRef === 'object' ? src.demoRef : null;
  const demoRef = refRaw
    ? {
        matchId: String(refRaw.matchId || '').slice(0, 80),
        roundNumber: refRaw.roundNumber != null && Number.isFinite(Number(refRaw.roundNumber)) ? Number(refRaw.roundNumber) : null,
        tick: refRaw.tick != null && Number.isFinite(Number(refRaw.tick)) ? Number(refRaw.tick) : null,
        enemiesBlinded: refRaw.enemiesBlinded != null && Number.isFinite(Number(refRaw.enemiesBlinded)) ? Number(refRaw.enemiesBlinded) : null,
        damage: refRaw.damage != null && Number.isFinite(Number(refRaw.damage)) ? Number(refRaw.damage) : null,
        eventKey: String(refRaw.eventKey || '').slice(0, 140),
      }
    : null;
  const nowIso = new Date().toISOString();
  return {
    id: String(src.id || `lp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`).slice(0, 96),
    source: 'personal',
    map: mapKey,
    slug,
    side,
    utility_type: utilityType,
    title: titleBase || titleEn || titleFa,
    title_fa: titleFa || titleBase,
    title_en: titleEn || titleBase,
    from_callout: String(src.from_callout || src.fromCallout || '').trim().slice(0, 80),
    to_callout: String(src.to_callout || src.toCallout || '').trim().slice(0, 80),
    stand_radar_pos: standRadar,
    land_radar_pos: landRadar,
    ...(standWorld ? { stand_world_pos: standWorld } : {}),
    ...(landWorld ? { land_world_pos: landWorld } : {}),
    throw_type: throwType,
    tickrate_note: String(src.tickrate_note || src.tickrateNote || 'CS2 Subtick').trim().slice(0, 60),
    practice_cmd: practiceCmd,
    aim_cue: aimBase || aimEn || aimFa,
    aim_cue_fa: aimFa || aimBase,
    aim_cue_en: aimEn || aimBase,
    notes: String(src.notes || '').trim().slice(0, 400),
    ...(demoRef ? { demoRef } : {}),
    createdAt: String(src.createdAt || nowIso),
    updatedAt: String(src.updatedAt || nowIso),
  };
}

function normalizePersonalLineupsList(list) {
  const arr = Array.isArray(list) ? list : [];
  const seen = new Set();
  const deduped = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== 'object') continue;
    const norm = normalizePersonalLineupRecord(raw);
    if (!norm.id || seen.has(norm.id)) continue;
    seen.add(norm.id);
    deduped.push(norm);
    if (deduped.length >= 250) break;
  }
  deduped.sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime());
  return deduped;
}

export async function saveDriveLineups(lineupsList, { interactiveAuth = false } = {}) {
  requireActivePlayerSession();
  if (!getDriveAccessToken()) {
    await resolveDriveToken({ interactive: Boolean(interactiveAuth) });
  }
  const items = normalizePersonalLineupsList(lineupsList);
  const payload = {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    lineups: items,
  };
  const uploaded = await writeDriveRootJsonFile(LINEUPS_FILE_NAME, 'lineupsFileId', payload);
  if (!uploaded) {
    const err = new Error(
      getLocale() === 'fa'
        ? 'ابتدا پوشهٔ CS2 Data در گوگل درایو را متصل کنید.'
        : 'Please connect your CS2 Data folder in Google Drive first.'
    );
    err.code = 'DRIVE_FOLDER_LINK_REQUIRED';
    throw err;
  }
  driveState.lineupsData = payload;
  setPersonalLineups(items);
  notifyDriveListeners();
  return payload;
}

export async function loadDriveLineups({ forceReload = false, resolveToken = false } = {}) {
  let token = getDriveAccessToken();
  if (!token && resolveToken) {
    token = await resolveDriveToken({ interactive: false }).catch(() => '');
  }
  if (!token) return null;
  if (!forceReload && Array.isArray(driveState.lineupsData?.lineups) && driveState.lineupsFileId) {
    return driveState.lineupsData.lineups;
  }
  if (drivePromises.loadLineupsPromise && !forceReload) {
    return drivePromises.loadLineupsPromise;
  }
  const work = (async () => {
    const res = await readDriveRootJsonFile(LINEUPS_FILE_NAME, 'lineupsFileId');
    if (res.found && res.data && typeof res.data === 'object') {
      const rawItems = Array.isArray(res.data.lineups) ? res.data.lineups : [];
      const lineups = normalizePersonalLineupsList(rawItems);
      driveState.lineupsData = { schemaVersion: 1, updatedAt: String(res.data.updatedAt || new Date().toISOString()), lineups };
      setPersonalLineups(lineups);
      notifyDriveListeners();
      return lineups;
    }
    const localItems = Array.isArray(getState().lineups?.items)
      ? normalizePersonalLineupsList(getState().lineups.items)
      : [];
    driveState.lineupsData = { schemaVersion: 1, updatedAt: new Date().toISOString(), lineups: localItems };
    setPersonalLineups(localItems);
    notifyDriveListeners();
    return localItems;
  })();
  drivePromises.loadLineupsPromise = work;
  try {
    return await work;
  } finally {
    if (drivePromises.loadLineupsPromise === work) drivePromises.loadLineupsPromise = null;
  }
}

export async function upsertDriveLineup(lineupInput, opts = {}) {
  requireActivePlayerSession();
  if (!getDriveAccessToken()) {
    await resolveDriveToken({ interactive: Boolean(opts.interactiveAuth) });
  }
  const loaded = await loadDriveLineups({ forceReload: Boolean(opts.forceReload), resolveToken: false }).catch(() => null);
  const current = Array.isArray(loaded)
    ? loaded
    : Array.isArray(driveState.lineupsData?.lineups)
      ? driveState.lineupsData.lineups
      : [];
  const nextRecord = normalizePersonalLineupRecord({
    ...(lineupInput && typeof lineupInput === 'object' ? lineupInput : {}),
    updatedAt: new Date().toISOString(),
  });
  const evKey = String(nextRecord.demoRef?.eventKey || '').trim();
  const filtered = current.filter((item) => {
    if (String(item.id) === String(nextRecord.id)) return false;
    if (evKey && String(item.demoRef?.eventKey || '').trim() === evKey && !opts.allowDuplicateEvent) return false;
    return true;
  });
  const savedPayload = await saveDriveLineups([nextRecord, ...filtered], opts);
  const savedRecord = savedPayload.lineups.find((it) => it.id === nextRecord.id) || nextRecord;
  return {
    ok: true,
    lineup: savedRecord,
    lineups: savedPayload.lineups,
    total: savedPayload.lineups.length,
  };
}

export async function deleteDriveLineup(lineupId, opts = {}) {
  requireActivePlayerSession();
  if (!getDriveAccessToken()) {
    await resolveDriveToken({ interactive: Boolean(opts.interactiveAuth) });
  }
  const targetId = String(lineupId || '').trim();
  if (!targetId) {
    return { ok: true, deleted: false, id: '', lineups: Array.isArray(driveState.lineupsData?.lineups) ? driveState.lineupsData.lineups : [] };
  }
  const loaded = await loadDriveLineups({ forceReload: Boolean(opts.forceReload), resolveToken: false }).catch(() => null);
  const current = Array.isArray(loaded)
    ? loaded
    : Array.isArray(driveState.lineupsData?.lineups)
      ? driveState.lineupsData.lineups
      : [];
  const filtered = current.filter((item) => String(item.id) !== targetId);
  const deleted = filtered.length !== current.length;
  const savedPayload = deleted
    ? await saveDriveLineups(filtered, opts)
    : { lineups: current };
  return {
    ok: true,
    deleted,
    id: targetId,
    lineups: savedPayload.lineups,
    total: savedPayload.lineups.length,
  };
}

const VALID_STRAT_TOKENS = new Set(['T1', 'T2', 'T3', 'T4', 'T5', 'CT1', 'CT2', 'CT3', 'CT4', 'CT5']);
const STRAT_CANVAS_MIN = 0;
const STRAT_CANVAS_MAX = 1024;
const STRAT_MAX_BYTES = 150 * 1024;
const FORBIDDEN_DRIVE_STRAT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function hasForbiddenStratPrototypeKey(value, seen = new Set()) {
  if (!value || typeof value !== 'object') return false;
  if (seen.has(value)) return false;
  seen.add(value);
  if (Array.isArray(value)) {
    return value.some((it) => hasForbiddenStratPrototypeKey(it, seen));
  }
  for (const key of Object.getOwnPropertyNames(value)) {
    if (FORBIDDEN_DRIVE_STRAT_KEYS.has(key)) return true;
    if (hasForbiddenStratPrototypeKey(value[key], seen)) return true;
  }
  return false;
}

function measureUtf8Bytes(text) {
  if (typeof TextEncoder === 'function') return new TextEncoder().encode(text).length;
  return String(text || '').length;
}

function clampStratCoord(val, fallback = 512) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(Math.max(8, STRAT_CANVAS_MIN), Math.min(Math.min(1016, STRAT_CANVAS_MAX), Math.round(n * 10) / 10));
}

function sanitizePersonalStratItem(raw, idx = 0) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = String(raw.kind || raw.type || '').trim().toLowerCase();
  const level = raw.level === 'lower' ? 'lower' : 'upper';
  const id = String(raw.id || `it_${Date.now().toString(36)}_${idx}`).slice(0, 64);
  if (kind === 'arrow') {
    const pts = (Array.isArray(raw.points) ? raw.points : [])
      .filter((pt) => pt && (Array.isArray(pt) || typeof pt === 'object'))
      .map((pt) => ({
        x: clampStratCoord(Array.isArray(pt) ? pt[0] : pt.x),
        y: clampStratCoord(Array.isArray(pt) ? pt[1] : pt.y),
      }))
      .slice(0, 180);
    if (pts.length < 2) return null;
    const color = /^#[0-9a-fA-F]{6}$/.test(String(raw.color || '')) ? String(raw.color) : '#c8f36b';
    return { id, kind: 'arrow', points: pts, color, level };
  }
  if (kind === 'smoke' || kind === 'flash' || kind === 'molotov' || kind === 'he') {
    return { id, kind, x: clampStratCoord(raw.x), y: clampStratCoord(raw.y), level };
  }
  if (kind === 'token') {
    const rawLbl = String(raw.label || 'T1').trim().toUpperCase();
    const label = VALID_STRAT_TOKENS.has(rawLbl) ? rawLbl : 'T1';
    return {
      id,
      kind: 'token',
      label,
      side: label.startsWith('CT') ? 'CT' : 'T',
      x: clampStratCoord(raw.x),
      y: clampStratCoord(raw.y),
      level,
    };
  }
  if (kind === 'text') {
    const text = String(raw.text || '').replace(/[<>]/g, '').trim().slice(0, 48);
    if (!text) return null;
    const color = /^#[0-9a-fA-F]{6}$/.test(String(raw.color || '')) ? String(raw.color) : '#edf2f5';
    return { id, kind: 'text', text, color, x: clampStratCoord(raw.x), y: clampStratCoord(raw.y), level };
  }
  return null;
}

export function normalizePersonalStratRecord(raw = {}) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const v2 = convertStratV1ToV2({ ...src, scope: 'solo' }, { defaultScope: 'solo' });
  const now = new Date().toISOString();
  const id = String(v2.id || `strat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`).slice(0, 80);
  const title = String(v2.title || '').replace(/[<>]/g, '').trim().slice(0, 100);
  const notes = String(v2.notes || '').replace(/[<>]/g, '').trim().slice(0, 600);
  const actual = Array.isArray(v2.layers?.actual) ? v2.layers.actual : [];
  const suggested = Array.isArray(v2.layers?.suggested) ? v2.layers.suggested : [];
  const utility = Array.isArray(v2.layers?.utility) ? v2.layers.utility : [];
  const sightlines = Array.isArray(v2.layers?.sightlines) ? v2.layers.sightlines : [];
  const timing = Array.isArray(v2.layers?.timing) ? v2.layers.timing : [];
  const out = {
    schema_version: STRAT_SCHEMA_V2_VERSION,
    version: 2,
    id,
    scope: 'solo',
    source: 'personal',
    slug: v2.slug,
    map: `de_${v2.slug}`,
    side: v2.side,
    level: v2.level,
    title,
    items: suggested,
    ...(actual.length ? { beforeItems: actual } : {}),
    ...(utility.length ? { utilityItems: utility } : {}),
    ...(sightlines.length ? { sightlineItems: sightlines } : {}),
    ...(timing.length ? { timingItems: timing } : {}),
    ...(v2.source_context ? { source_context: v2.source_context, sourceContext: v2.source_context } : {}),
    ...(v2.compare_mode ? { compare_mode: v2.compare_mode, compareMode: v2.compare_mode } : {}),
    ...(v2.is_coach_draft ? { is_coach_draft: true, isCoachDraft: true } : {}),
    ...(v2.coaching_summary ? { coaching_summary: v2.coaching_summary } : {}),
    ...(v2.grounding_report ? { grounding_report: v2.grounding_report } : {}),
    ...(v2.linked_todo_id ? { linked_todo_id: v2.linked_todo_id } : {}),
    ...(Array.isArray(v2.tags) && v2.tags.length ? { tags: [...v2.tags] } : {}),
    layers: { actual, suggested, utility, sightlines, timing },
    layer_visibility: v2.layer_visibility,
    notes,
    createdAt: String(v2.createdAt || src.createdAt || now),
    updatedAt: String(v2.updatedAt || src.updatedAt || now),
  };
  return out;
}

function normalizePersonalStratsList(list) {
  const seenIds = new Set();
  const deduped = [];
  for (const item of Array.isArray(list) ? list : []) {
    if (!item || typeof item !== 'object') continue;
    const norm = normalizePersonalStratRecord(item);
    if (!norm.id || seenIds.has(norm.id)) continue;
    seenIds.add(norm.id);
    deduped.push(norm);
    if (deduped.length >= 200) break;
  }
  deduped.sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime());
  return deduped;
}

export async function saveDriveStrats(stratsList, { interactiveAuth = false } = {}) {
  requireActivePlayerSession();
  if (!getDriveAccessToken()) {
    await resolveDriveToken({ interactive: Boolean(interactiveAuth) });
  }
  for (const rawStrat of Array.isArray(stratsList) ? stratsList : []) {
    if (hasForbiddenStratPrototypeKey(rawStrat)) {
      const err = new Error(
        getLocale() === 'fa'
          ? 'دادهٔ استراتژی شامل کلید غیرمجاز است.'
          : 'Strategy payload contains forbidden keys.'
      );
      err.code = 'INVALID_STRAT_PAYLOAD';
      throw err;
    }
    if (measureUtf8Bytes(JSON.stringify(rawStrat || {})) > STRAT_MAX_BYTES) {
      const err = new Error(
        getLocale() === 'fa'
          ? 'حجم یکی از استراتژی‌ها از حد مجاز (۱۵۰ کیلوبایت) بیشتر است.'
          : 'A strategy payload exceeds the 150 KB size limit.'
      );
      err.code = 'STRAT_PAYLOAD_TOO_LARGE';
      throw err;
    }
  }
  const items = normalizePersonalStratsList(stratsList);
  const payload = {
    schemaVersion: 2,
    updatedAt: new Date().toISOString(),
    strats: items,
  };
  const uploaded = await writeDriveRootJsonFile(STRATS_FILE_NAME, 'stratsFileId', payload);
  if (!uploaded) {
    const err = new Error(
      getLocale() === 'fa'
        ? 'ابتدا پوشهٔ CS2 Data در گوگل درایو را متصل کنید.'
        : 'Please connect your CS2 Data folder in Google Drive first.'
    );
    err.code = 'DRIVE_FOLDER_LINK_REQUIRED';
    throw err;
  }
  driveState.stratsData = payload;
  setPersonalStrats(items);
  notifyDriveListeners();
  return payload;
}

export async function loadDriveStrats({ forceReload = false, resolveToken = false } = {}) {
  let token = getDriveAccessToken();
  if (!token && resolveToken) {
    token = await resolveDriveToken({ interactive: false }).catch(() => '');
  }
  if (!token) return null;
  if (!forceReload && Array.isArray(driveState.stratsData?.strats) && driveState.stratsFileId) {
    return driveState.stratsData.strats;
  }
  if (drivePromises.loadStratsPromise && !forceReload) {
    return drivePromises.loadStratsPromise;
  }
  const work = (async () => {
    const res = await readDriveRootJsonFile(STRATS_FILE_NAME, 'stratsFileId');
    if (res.found && res.data && typeof res.data === 'object') {
      const rawItems = Array.isArray(res.data.strats) ? res.data.strats : [];
      const strats = normalizePersonalStratsList(rawItems);
      driveState.stratsData = { schemaVersion: 2, updatedAt: String(res.data.updatedAt || new Date().toISOString()), strats };
      setPersonalStrats(strats);
      notifyDriveListeners();
      return strats;
    }
    const localItems = Array.isArray(getState().strats?.items)
      ? normalizePersonalStratsList(getState().strats.items)
      : [];
    driveState.stratsData = { schemaVersion: 2, updatedAt: new Date().toISOString(), strats: localItems };
    setPersonalStrats(localItems);
    notifyDriveListeners();
    return localItems;
  })();
  drivePromises.loadStratsPromise = work;
  try {
    return await work;
  } finally {
    if (drivePromises.loadStratsPromise === work) drivePromises.loadStratsPromise = null;
  }
}

export async function upsertDriveStrat(stratInput, opts = {}) {
  requireActivePlayerSession();
  if (!getDriveAccessToken()) {
    await resolveDriveToken({ interactive: Boolean(opts.interactiveAuth) });
  }
  const loaded = await loadDriveStrats({ forceReload: Boolean(opts.forceReload), resolveToken: false }).catch(() => null);
  const current = Array.isArray(loaded)
    ? loaded
    : Array.isArray(driveState.stratsData?.strats)
      ? driveState.stratsData.strats
      : [];
  const nextRecord = normalizePersonalStratRecord({
    ...(stratInput && typeof stratInput === 'object' ? stratInput : {}),
    updatedAt: new Date().toISOString(),
  });
  const filtered = current.filter((item) => String(item.id) !== String(nextRecord.id));
  const savedPayload = await saveDriveStrats([nextRecord, ...filtered], opts);
  const savedRecord = savedPayload.strats.find((it) => it.id === nextRecord.id) || nextRecord;
  return {
    ok: true,
    strat: savedRecord,
    strats: savedPayload.strats,
    total: savedPayload.strats.length,
  };
}

export async function deleteDriveStrat(stratId, opts = {}) {
  requireActivePlayerSession();
  if (!getDriveAccessToken()) {
    await resolveDriveToken({ interactive: Boolean(opts.interactiveAuth) });
  }
  const targetId = String(stratId || '').trim();
  if (!targetId) {
    return { ok: true, deleted: false, id: '', strats: Array.isArray(driveState.stratsData?.strats) ? driveState.stratsData.strats : [] };
  }
  const loaded = await loadDriveStrats({ forceReload: Boolean(opts.forceReload), resolveToken: false }).catch(() => null);
  const current = Array.isArray(loaded)
    ? loaded
    : Array.isArray(driveState.stratsData?.strats)
      ? driveState.stratsData.strats
      : [];
  const filtered = current.filter((item) => String(item.id) !== targetId);
  const deleted = filtered.length !== current.length;
  const savedPayload = deleted
    ? await saveDriveStrats(filtered, opts)
    : { strats: current };
  return {
    ok: true,
    deleted,
    id: targetId,
    strats: savedPayload.strats,
    total: savedPayload.strats.length,
  };
}

export async function renameDriveStrat(stratId, nextTitle, opts = {}) {
  requireActivePlayerSession();
  if (!getDriveAccessToken()) {
    await resolveDriveToken({ interactive: Boolean(opts.interactiveAuth) });
  }
  const targetId = String(stratId || '').trim();
  const cleanTitle = String(nextTitle || '').replace(/[<>]/g, '').trim().slice(0, 100);
  if (!cleanTitle) {
    const err = new Error(
      getLocale() === 'fa'
        ? 'عنوان استراتژی نمی‌تواند خالی باشد.'
        : 'Strategy title cannot be empty.'
    );
    err.code = 'INVALID_STRAT_TITLE';
    throw err;
  }
  const loaded = await loadDriveStrats({ forceReload: Boolean(opts.forceReload), resolveToken: false }).catch(() => null);
  const current = Array.isArray(loaded)
    ? loaded
    : Array.isArray(driveState.stratsData?.strats)
      ? driveState.stratsData.strats
      : [];
  const existing = current.find((item) => String(item.id) === targetId);
  if (!existing) {
    const err = new Error(
      getLocale() === 'fa'
        ? 'استراتژی موردنظر در Google Drive یافت نشد.'
        : 'Strategy not found in Google Drive.'
    );
    err.code = 'STRAT_NOT_FOUND';
    throw err;
  }
  const updated = normalizePersonalStratRecord({
    ...existing,
    title: cleanTitle,
    updatedAt: new Date().toISOString(),
  });
  const rest = current.filter((item) => String(item.id) !== targetId);
  const savedPayload = await saveDriveStrats([updated, ...rest], opts);
  const savedRecord = savedPayload.strats.find((it) => it.id === updated.id) || updated;
  return {
    ok: true,
    strat: savedRecord,
    strats: savedPayload.strats,
    total: savedPayload.strats.length,
  };
}

export async function syncDrivePracticeState({ forceReload = false } = {}) {
  if (!getDriveAccessToken()) return null;
  const [goals, todos, lineups, strats] = await Promise.all([
    loadDriveGoals({ forceReload }).catch(() => null),
    loadDriveTodos({ forceReload }).catch(() => null),
    loadDriveLineups({ forceReload }).catch(() => null),
    loadDriveStrats({ forceReload }).catch(() => null),
  ]);
  return { goals, todos, lineups, strats };
}

export async function uploadDemoJobFilesToPersonalDrive({ jobId, folderName = '', onProgress = null } = {}) {
  requireActivePlayerSession();
  let driveToken = await resolveDriveToken({ interactive: false });
  const manifest = await get(`/api/demo/files/${encodeURIComponent(String(jobId || ''))}`);
  const files = Array.isArray(manifest?.files) ? manifest.files : [];
  if (!files.length) throw new Error(t('drive.noServerFiles', {}, 'No parsed demo files available on server.'));

  if (onProgress) onProgress({ step: 'folder', pct: 10, detail: t('drive.progCreateFolder', {}, 'Creating Drive folder...') });
  const folder = await createMatchSubfolder(folderName || manifest.defaultFolderName || 'CS2 Match');
  const totalMb = (files.reduce((s, f) => s + (Number(f?.sizeBytes) || 0), 0) / (1024 * 1024)).toFixed(1);

  for (let attempt = 1; attempt <= 2; attempt++) {
    if (onProgress) {
      onProgress({
        step: 'upload',
        pct: attempt === 1 ? 16 : 20,
        detail: t('drive.progDirectStart', { mb: totalMb }, `Uploading ${totalMb} MB to Google Drive...`),
      });
    }

    const directRes = await fetch('/api/demo/upload-to-drive', {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'X-CS2-Locale': getLocale(),
        Authorization: `Bearer ${getSessionToken()}`,
        'X-Drive-Access-Token': driveToken,
      },
      body: JSON.stringify({
        jobId,
        folderId: folder.id,
        folderName: folder.name,
      }),
    });

    const contentType = String(directRes.headers.get('Content-Type') || '').toLowerCase();
    let donePayload = null;
    let streamErr = null;

    if (directRes.ok && contentType.includes('application/x-ndjson') && directRes.body) {
      const reader = directRes.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let lineBuf = '';
      const handleLine = (raw) => {
        const line = raw.trim();
        if (!line) return;
        let ev = null;
        try {
          ev = JSON.parse(line);
        } catch {
          return;
        }
        if (ev.type === 'progress' && onProgress) {
          onProgress({
            step: 'upload',
            pct: Math.max(16, Math.min(97, Math.round(Number(ev.pct) || 18))),
            detail: String(ev.detail || t('drive.progDirectDefault', {}, 'Uploading to Drive...')),
          });
        } else if (ev.type === 'done' && ev.ok) {
          donePayload = ev;
        } else if (ev.type === 'error') {
          streamErr = ev;
        }
      };
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        lineBuf += decoder.decode(value, { stream: true });
        const lines = lineBuf.split('\n');
        lineBuf = lines.pop() ?? '';
        for (const l of lines) handleLine(l);
      }
      lineBuf += decoder.decode();
      if (lineBuf.trim()) handleLine(lineBuf);
    } else {
      const directJson = await directRes.json().catch(() => null);
      if (directRes.ok && directJson?.ok) {
        donePayload = directJson;
      } else {
        streamErr = {
          status: directRes.status,
          code: directJson?.code || '',
          error: directJson?.error || t('drive.progDirectErr', { status: directRes.status }, `Upload failed (${directRes.status})`),
        };
      }
    }

    if (donePayload && donePayload.overviewFileId && donePayload.deepFileId) {
      if (donePayload.quota) setQuota(donePayload.quota);
      const secs = donePayload.elapsedMs ? t('drive.progDoneSecs', { secs: (donePayload.elapsedMs / 1000).toFixed(1) }, '') : '';
      if (onProgress) onProgress({ step: 'done', pct: 98, detail: t('drive.progDoneDetail', { secs }, 'Saved to Drive') });
      const normReplayAsset = normalizeReplayAssetMeta(donePayload.replayAsset || null);
      return {
        folderId: donePayload.folderId || folder.id,
        folderName: donePayload.folderName || folder.name,
        overviewFileId: donePayload.overviewFileId,
        overviewFileName: donePayload.overviewFileName || '',
        deepFileId: donePayload.deepFileId,
        deepFileName: donePayload.deepFileName || '',
        reportFileId: donePayload.reportFileId || '',
        ...(donePayload.replayFileId ? { replayFileId: String(donePayload.replayFileId) } : {}),
        ...(donePayload.replayFileName ? { replayFileName: String(donePayload.replayFileName) } : {}),
        ...(donePayload.insightsFileId ? { insightsFileId: String(donePayload.insightsFileId) } : {}),
        ...(donePayload.insightsFileName ? { insightsFileName: String(donePayload.insightsFileName) } : {}),
        contractFormat: donePayload.contractFormat || manifest.contractFormat || 'cs2-ai-v1',
        ...(typeof donePayload.hasReplayFrames === 'boolean' ? { hasReplayFrames: donePayload.hasReplayFrames } : {}),
        ...(donePayload.replayFrameCount != null && Number.isFinite(Number(donePayload.replayFrameCount)) && Number(donePayload.replayFrameCount) >= 0
          ? { replayFrameCount: Math.round(Number(donePayload.replayFrameCount)) }
          : {}),
        ...(donePayload.deepBytes != null && Number.isFinite(Number(donePayload.deepBytes)) && Number(donePayload.deepBytes) >= 0
          ? { deepBytes: Math.round(Number(donePayload.deepBytes)) }
          : {}),
        ...(donePayload.replayBytes != null && Number.isFinite(Number(donePayload.replayBytes)) && Number(donePayload.replayBytes) >= 0
          ? { replayBytes: Math.round(Number(donePayload.replayBytes)) }
          : {}),
        ...(normReplayAsset ? { replayAsset: normReplayAsset } : {}),
      };
    }

    const errStatus = Number(streamErr?.status || directRes.status || 500);
    const errMsg = String(streamErr?.error || t('drive.progStreamErr', { status: errStatus }, `Upload failed (${errStatus})`));
    if (errStatus === 401 && attempt === 1) {
      const st = getDriveAuthState();
      if (st.hasSignedInUser) {
        await tryRefreshDriveTokenSilent(st.email || '').catch(() => false);
        const refreshed = getDriveAccessToken();
        if (refreshed) {
          driveToken = refreshed;
          continue;
        }
      }
    }
    throw new Error(errMsg);
  }
  throw new Error(t('drive.directUploadFailed', {}, 'Direct Drive upload failed.'));
}

export function computePersonalSummary(matchesInput = null) {
  const list = Array.isArray(matchesInput)
    ? matchesInput
    : Array.isArray(driveState.indexData?.matches)
      ? driveState.indexData.matches
      : [];
  const count = list.length;
  if (!count) {
    return {
      matchesCount: 0,
      wins: 0,
      losses: 0,
      ties: 0,
      winRate: 0,
      kills: 0,
      deaths: 0,
      assists: 0,
      avgKills: 0,
      kd: 0,
      avgAdr: 0,
      avgHs: 0,
      avgScore: 0,
      mvpTotal: 0,
      favoriteMap: '',
      recentMatches: [],
      updatedAt: new Date().toISOString(),
    };
  }
  let wins = 0;
  let losses = 0;
  let ties = 0;
  let kills = 0;
  let deaths = 0;
  let assists = 0;
  let adrSum = 0;
  let hsSum = 0;
  let scoreSum = 0;
  let mvpTotal = 0;
  const mapCounts = {};
  list.forEach((m) => {
    if (m.result === 'W') wins++;
    else if (m.result === 'L') losses++;
    else ties++;
    const st = m.stats || {};
    kills += Number(st.kills) || 0;
    deaths += Number(st.deaths) || 0;
    assists += Number(st.assists) || 0;
    adrSum += Number(st.adr) || 0;
    hsSum += Number(st.hs) || 0;
    mvpTotal += Number(st.mvp) || 0;
    scoreSum += scoreForMatch(st);
    const mn = String(m.mapName || '').trim();
    if (mn) mapCounts[mn] = (mapCounts[mn] || 0) + 1;
  });
  const favoriteMap = Object.entries(mapCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  const kd = deaths > 0 ? Math.round((kills / deaths) * 100) / 100 : kills;
  return {
    matchesCount: count,
    wins,
    losses,
    ties,
    winRate: Math.round((wins / count) * 100),
    kills,
    deaths,
    assists,
    avgKills: Math.round((kills / count) * 10) / 10,
    kd,
    avgAdr: Math.round((adrSum / count) * 10) / 10,
    avgHs: Math.round(hsSum / count),
    avgScore: Math.round((scoreSum / count) * 10) / 10,
    mvpTotal,
    favoriteMap,
    recentMatches: list.slice(0, 8).map((m) => ({
      id: m.id,
      date: m.date,
      mapName: m.mapName,
      mode: m.mode,
      score1: m.team1Score,
      score2: m.team2Score,
      result: m.result,
      kills: m.stats?.kills || 0,
      deaths: m.stats?.deaths || 0,
      assists: m.stats?.assists || 0,
      adr: m.stats?.adr || 0,
      hs: m.stats?.hs || 0,
      score: scoreForMatch(m.stats || {}),
      hasDemo: Boolean(m.demoArchive?.overviewFileId),
    })),
    updatedAt: new Date().toISOString(),
  };
}

export async function loadServerSummaryStatus() {
  requireActivePlayerSession();
  if (drivePromises.summaryStatusPromise) return drivePromises.summaryStatusPromise;
  driveState.summaryLoading = true;
  notifyDriveListeners();
  const run = (async () => {
    try {
      const res = await rpc('playerGetPersonalSummary');
      driveState.summaryEnabled = Boolean(res?.enabled);
      driveState.summaryUpdatedAt = String(res?.updatedAt || '');
      driveState.serverSummary = res?.summary || null;
      setPersonalSummary({
        enabled: driveState.summaryEnabled,
        updatedAt: driveState.summaryUpdatedAt,
        summary: driveState.serverSummary,
      });
      return res;
    } finally {
      driveState.summaryLoading = false;
      notifyDriveListeners();
    }
  })();
  drivePromises.summaryStatusPromise = run;
  try {
    return await run;
  } finally {
    if (drivePromises.summaryStatusPromise === run) drivePromises.summaryStatusPromise = null;
  }
}

export async function setPersonalSummarySharing(enabled, { syncMatches = true } = {}) {
  requireActivePlayerSession();
  driveState.summarySaving = true;
  notifyDriveListeners();
  try {
    const nextEnabled = Boolean(enabled);
    const summary =
      nextEnabled && syncMatches && driveState.indexData
        ? computePersonalSummary(driveState.indexData.matches)
        : nextEnabled
          ? driveState.serverSummary
          : undefined;
    const res = await rpc('playerSavePersonalSummary', {
      enabled: nextEnabled,
      ...(summary ? { summary } : {}),
    });
    driveState.summaryEnabled = Boolean(res?.enabled);
    driveState.summaryUpdatedAt = String(res?.updatedAt || '');
    driveState.serverSummary = res?.summary || null;
    setPersonalSummary({
      enabled: driveState.summaryEnabled,
      updatedAt: driveState.summaryUpdatedAt,
      summary: driveState.serverSummary,
    });
    return res;
  } finally {
    driveState.summarySaving = false;
    notifyDriveListeners();
  }
}

export async function savePersonalMatch(matchInput, opts = {}) {
  requireActivePlayerSession();
  await resolveDriveToken({ interactive: Boolean(opts.interactiveAuth) });
  const loaded = await loadMatchesIndex({ createIfMissing: true });
  const currentIndex = loaded.index || createEmptyIndexObj();
  if (opts.skipIfDuplicate) {
    const existingDup = findDuplicateMatchRecord(currentIndex.matches, matchInput);
    if (existingDup) {
      return { ok: true, skippedDuplicate: true, match: existingDup, index: currentIndex, summarySynced: false, goalEvaluation: null };
    }
  }
  let demoArchive = matchInput?.demoArchive || null;
  if (opts.demoJobId) {
    demoArchive = await uploadDemoJobFilesToPersonalDrive({
      jobId: opts.demoJobId,
      folderName: opts.demoFolderName || '',
      onProgress: opts.onProgress,
    });
    demoArchive.matchTimeIso = matchInput?.date || new Date().toISOString();
  }
  const record = normalizeMatchRecord({
    ...matchInput,
    demoArchive,
    updatedAt: new Date().toISOString(),
  });
  const nextMatches = [
    record,
    ...currentIndex.matches.filter((m) => {
      if (String(m.id) === String(record.id)) return false;
      if (record.externalMatchKey && m.externalMatchKey === record.externalMatchKey) return false;
      if (record.sourceSha256 && m.sourceSha256 === record.sourceSha256) return false;
      return true;
    }),
  ];
  const savedIndex = await saveMatchesIndex({ ...currentIndex, matches: nextMatches });

  if (isVerifiedFirebaseSession() && typeof window.CS2Firebase?.upsertPersonalMatchSummary === 'function') {
    void window.CS2Firebase.upsertPersonalMatchSummary(record).catch(() => {});
  }

  let goalEvaluation = null;
  if (typeof opts.evaluateGoal === 'function') {
    if (typeof opts.onStage === 'function') opts.onStage('evaluating_goal');
    goalEvaluation = await opts.evaluateGoal({
      match: record,
      demoJobId: opts.demoJobId || '',
      steamPlayerName: matchInput?.steamPlayerName || '',
      driveToken: getDriveAccessToken(),
    }).catch(() => null);
    if (typeof opts.onStage === 'function') opts.onStage('goal_evaluated', goalEvaluation);
  }

  if (opts.demoJobId && !opts.skipDiscardDemoJob) {
    await post('/api/demo/discard', { jobId: opts.demoJobId }).catch(() => {});
  }

  let summarySynced = false;
  const shouldSyncSummary =
    typeof opts.syncPublicSummary === 'boolean' ? opts.syncPublicSummary : driveState.summaryEnabled;
  if (shouldSyncSummary) {
    await setPersonalSummarySharing(true, { syncMatches: true }).catch(() => {});
    summarySynced = true;
  }

  return { ok: true, match: record, index: savedIndex, summarySynced, goalEvaluation };
}

export async function deletePersonalMatch(matchId, { requireConfirm = true } = {}) {
  requireActivePlayerSession();
  await resolveDriveToken({ interactive: false });
  const loaded = await loadMatchesIndex({ createIfMissing: false });
  const currentIndex = loaded.index || createEmptyIndexObj();
  const target = currentIndex.matches.find((m) => String(m.id) === String(matchId));
  if (!target) throw new Error(t('drive.deleteNotFound', {}, 'Match not found.'));

  if (requireConfirm) {
    const details = [
      { label: t('drive.deleteMapLabel', {}, 'Map'), value: target.mapName || '—', ltr: true },
      { label: t('drive.deleteResultLabel', {}, 'Score'), value: `${target.team1Score}:${target.team2Score} (${target.result})` },
      {
        label: t('drive.deleteStatsLabel', {}, 'K/D/A'),
        value: `${target.stats?.kills ?? 0}/${target.stats?.deaths ?? 0}/${target.stats?.assists ?? 0}`,
      },
      target.demoArchive?.folderName
        ? { label: t('drive.deleteFolderLabel', {}, 'Drive Folder'), value: `CS2 Data / ${target.demoArchive.folderName}`, ltr: true }
        : t('drive.deleteNoFolderNote', {}, 'No demo archive folder attached.'),
    ];
    const ok = await showConfirmModal({
      title: t('drive.deleteConfirmTitle', {}, 'Delete Match?'),
      description: target.demoArchive?.folderId
        ? t('drive.deleteConfirmWithDemo', {}, 'This will move the match demo folder in Google Drive to Trash.')
        : t('drive.deleteConfirmNoDemo', {}, 'This removes the match from matches-index.json.'),
      details,
      confirmLabel: t('drive.deleteConfirmBtn', {}, 'Delete'),
      danger: true,
    });
    if (!ok) return { cancelled: true };
  }

  if (target.demoArchive?.folderId) {
    try {
      await driveFetch(`/files/${encodeURIComponent(target.demoArchive.folderId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trashed: true }),
      });
    } catch (err) {
      if (Number(err?.httpStatus) !== 404) throw err;
    }
  }

  const nextMatches = currentIndex.matches.filter((m) => String(m.id) !== String(matchId));
  const savedIndex = await saveMatchesIndex({ ...currentIndex, matches: nextMatches });

  if (isVerifiedFirebaseSession() && typeof window.CS2Firebase?.deletePersonalMatchSummary === 'function') {
    void window.CS2Firebase.deletePersonalMatchSummary(matchId).catch(() => {});
  }
  if (driveState.summaryEnabled) {
    await setPersonalSummarySharing(true, { syncMatches: true }).catch(() => {});
  }
  return { deleted: true, index: savedIndex };
}

export async function updatePersonalMatch(matchId, patch = {}) {
  requireActivePlayerSession();
  await resolveDriveToken({ interactive: false });
  const loaded = await loadMatchesIndex({ createIfMissing: false });
  const currentIndex = loaded.index || createEmptyIndexObj();
  const idx = currentIndex.matches.findIndex((m) => String(m.id) === String(matchId));
  if (idx < 0) throw new Error(t('drive.deleteNotFound', {}, 'Match not found.'));

  const existing = currentIndex.matches[idx];
  const nextTitle =
    patch.title !== undefined
      ? String(patch.title || '').trim().slice(0, 120)
      : String(existing.title || '').trim().slice(0, 120);

  let nextDate = existing.date;
  if (patch.date !== undefined && String(patch.date || '').trim()) {
    const rawDate = String(patch.date).trim();
    const ymdMatch = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (ymdMatch) {
      // Pin to noon UTC so calendar date stays identical across all timezones
      nextDate = `${ymdMatch[1]}-${ymdMatch[2]}-${ymdMatch[3]}T12:00:00.000Z`;
    } else {
      const parsed = new Date(rawDate);
      if (!Number.isNaN(parsed.getTime())) nextDate = parsed.toISOString();
    }
  }

  const updated = normalizeMatchRecord({
    ...existing,
    title: nextTitle,
    date: nextDate,
    updatedAt: new Date().toISOString(),
  });

  const nextMatches = currentIndex.matches.slice();
  nextMatches[idx] = updated;
  const savedIndex = await saveMatchesIndex({ ...currentIndex, matches: nextMatches });

  if (isVerifiedFirebaseSession() && typeof window.CS2Firebase?.upsertPersonalMatchSummary === 'function') {
    void window.CS2Firebase.upsertPersonalMatchSummary(updated).catch(() => {});
  }
  if (driveState.summaryEnabled) {
    await setPersonalSummarySharing(true, { syncMatches: true }).catch(() => {});
  }

  return { ok: true, match: updated, index: savedIndex };
}

export async function readPersonalDemoFileJson(fileId) {
  requireActivePlayerSession();
  await resolveDriveToken({ interactive: false });
  const rawText = await driveFetch(`/files/${encodeURIComponent(fileId)}?alt=media`, { responseType: 'text' });
  return JSON.parse(rawText);
}

export function isInsightsRecapFresh(recapEntry, expectedVersion = INSIGHTS_ANALYZER_VERSION) {
  if (!recapEntry || typeof recapEntry !== 'object' || Array.isArray(recapEntry)) return false;
  const target = String(expectedVersion || INSIGHTS_ANALYZER_VERSION).trim();
  const ver = String(
    recapEntry.verdict_engine_version ||
    recapEntry.verdictEngineVersion ||
    recapEntry?.roundKeyMoments?.verdictEngineVersion ||
    ''
  ).trim();
  return Boolean(ver && ver === target);
}

export function isInsightsMistakesFresh(mistakesEntry, expectedVersion = INSIGHTS_ANALYZER_VERSION) {
  if (!mistakesEntry || typeof mistakesEntry !== 'object' || Array.isArray(mistakesEntry)) return false;
  if (mistakesEntry.status !== 'available' && mistakesEntry.status !== 'limited') return false;
  const target = String(expectedVersion || INSIGHTS_ANALYZER_VERSION).trim();
  const ver = String(mistakesEntry.verdict_engine_version || '').trim();
  return Boolean(ver && ver === target);
}

export function mergeVersionedMatchInsightsCacheDoc(
  baseDoc,
  partialPatch = {},
  matchId = '',
  expectedVersion = INSIGHTS_ANALYZER_VERSION
) {
  const cleanMatchId = String(matchId || baseDoc?.matchId || '').trim();
  const target = String(expectedVersion || INSIGHTS_ANALYZER_VERSION).trim() || '7.0.0';
  const prev = baseDoc && typeof baseDoc === 'object' && !Array.isArray(baseDoc) ? baseDoc : {};

  const nextRecapByLocale = {};
  const prevRecaps = prev.recapByLocale && typeof prev.recapByLocale === 'object' && !Array.isArray(prev.recapByLocale)
    ? prev.recapByLocale
    : {};
  for (const [k, entry] of Object.entries(prevRecaps)) {
    if (isInsightsRecapFresh(entry, target)) {
      nextRecapByLocale[k] = entry;
    }
  }
  const patchRecaps = partialPatch?.recapByLocale && typeof partialPatch.recapByLocale === 'object' && !Array.isArray(partialPatch.recapByLocale)
    ? partialPatch.recapByLocale
    : {};
  for (const [k, entry] of Object.entries(patchRecaps)) {
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const entryVer = String(entry.verdict_engine_version || entry.verdictEngineVersion || target).trim() || target;
      nextRecapByLocale[k] = {
        ...entry,
        verdict_engine_version: entryVer,
        verdictEngineVersion: entryVer,
      };
    }
  }

  const nextMistakesByLocale = {};
  const prevMistakes = prev.mistakesByLocale && typeof prev.mistakesByLocale === 'object' && !Array.isArray(prev.mistakesByLocale)
    ? prev.mistakesByLocale
    : {};
  for (const [k, entry] of Object.entries(prevMistakes)) {
    if (isInsightsMistakesFresh(entry, target)) {
      nextMistakesByLocale[k] = entry;
    }
  }
  const patchMistakes = partialPatch?.mistakesByLocale && typeof partialPatch.mistakesByLocale === 'object' && !Array.isArray(partialPatch.mistakesByLocale)
    ? partialPatch.mistakesByLocale
    : {};
  for (const [k, entry] of Object.entries(patchMistakes)) {
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const entryVer = String(entry.verdict_engine_version || target).trim() || target;
      nextMistakesByLocale[k] = {
        ...entry,
        verdict_engine_version: entryVer,
      };
    }
  }

  return {
    version: 1,
    analyzerVersion: target,
    verdict_engine_version: target,
    matchId: cleanMatchId,
    updatedAt: new Date().toISOString(),
    recapByLocale: nextRecapByLocale,
    mistakesByLocale: nextMistakesByLocale,
  };
}

/**
 * Persists immutable match detail tab results (recap, mistakes) once inside the
 * match's personal Google Drive folder (`CS2 Data/<match>/match-insights-cache.json`)
 * stamped with INSIGHTS_ANALYZER_VERSION (`7.0.0`) so stale pre-v7 caches auto-invalidate.
 */
export async function saveMatchInsightsCacheToDrive(matchId, partialPatch = {}, existingDoc = null) {
  const cleanMatchId = String(matchId || '').trim();
  if (!cleanMatchId) return null;
  requireActivePlayerSession();
  await resolveDriveToken({ interactive: false });

  const loaded = await loadMatchesIndex({ createIfMissing: false });
  const currentIndex = loaded.index || createEmptyIndexObj();
  const idx = currentIndex.matches.findIndex((m) => String(m.id) === cleanMatchId);
  if (idx < 0) return null;
  const match = currentIndex.matches[idx];
  const folderId = String(match?.demoArchive?.folderId || '').trim();
  if (!folderId) return null;

  let baseDoc = existingDoc && typeof existingDoc === 'object' ? { ...existingDoc } : null;
  let targetFileId = String(match.demoArchive.insightsFileId || '').trim();
  if (!baseDoc && targetFileId) {
    try {
      const remote = await readPersonalDemoFileJson(targetFileId);
      if (remote && typeof remote === 'object') baseDoc = remote;
    } catch (err) {
      if (Number(err?.httpStatus) === 404) {
        targetFileId = '';
      } else {
        throw err;
      }
    }
  }
  if (!targetFileId) {
    // Check if an existing cache file already lives in this folder before creating a duplicate
    const params = new URLSearchParams({
      q: `'${driveQueryEscape(folderId)}' in parents and name = '${driveQueryEscape(INSIGHTS_CACHE_FILE_NAME)}' and trashed = false`,
      spaces: 'drive',
      pageSize: '5',
      fields: 'files(id,name,modifiedTime)',
      orderBy: 'modifiedTime desc',
    });
    const foundRes = await driveFetch(`/files?${params}`).catch(() => null);
    const firstFile = Array.isArray(foundRes?.files) ? foundRes.files[0] : null;
    if (firstFile?.id) {
      targetFileId = String(firstFile.id);
      if (!baseDoc) {
        try {
          const remote = await readPersonalDemoFileJson(targetFileId);
          if (remote && typeof remote === 'object') baseDoc = remote;
        } catch {}
      }
    }
  }

  const merged = mergeVersionedMatchInsightsCacheDoc(
    baseDoc,
    partialPatch,
    cleanMatchId,
    INSIGHTS_ANALYZER_VERSION
  );

  const metadata = targetFileId
    ? { name: INSIGHTS_CACHE_FILE_NAME, mimeType: 'application/json' }
    : { name: INSIGHTS_CACHE_FILE_NAME, mimeType: 'application/json', parents: [folderId] };

  const uploaded = await driveSmartUpload({
    fileId: targetFileId || '',
    metadata,
    blobOrText: JSON.stringify(merged),
    contentType: 'application/json',
  });
  const savedFileId = String(uploaded?.id || targetFileId || '').trim();
  if (!savedFileId) return null;

  if (match.demoArchive.insightsFileId !== savedFileId || !match.demoArchive.insightsFileName) {
    const nextMatch = normalizeMatchRecord({
      ...match,
      demoArchive: {
        ...match.demoArchive,
        insightsFileId: savedFileId,
        insightsFileName: INSIGHTS_CACHE_FILE_NAME,
      },
      updatedAt: new Date().toISOString(),
    });
    const nextMatches = currentIndex.matches.slice();
    nextMatches[idx] = nextMatch;
    await saveMatchesIndex({ ...currentIndex, matches: nextMatches }).catch(() => {});
  }

  return { fileId: savedFileId, fileName: INSIGHTS_CACHE_FILE_NAME, doc: merged };
}

export async function migrateLegacyDriveData({ token: legacyToken, email: legacyEmail } = {}) {
  requireActivePlayerSession();
  await resolveDriveToken({ interactive: false });
  const targetPlayerId = String(getActivePlayer()?.id || '');
  const targetEmail = String(getDriveAuthState().email || '').trim().toLowerCase();
  const normalizedLegacyEmail = String(legacyEmail || '').trim().toLowerCase();
  if (!legacyToken || !normalizedLegacyEmail || !targetEmail || normalizedLegacyEmail !== targetEmail) {
    throw new Error(t('drive.migAccountMismatch', {}, 'Selected Google account does not match your current Drive account.'));
  }

  const legacyFetch = async (url) => {
    const res = await fetch(url.startsWith('http') ? url : `${DRIVE_API_BASE}${url}`, {
      headers: { Authorization: `Bearer ${legacyToken}` },
    });
    if (!res.ok) {
      const payload = await res.json().catch(() => null);
      throw new Error(payload?.error?.message || t('drive.migReadFailed', { status: res.status }, `Drive read failed (${res.status})`));
    }
    return res;
  };

  const searchLegacyFiles = async ({ parentId, name, mimeType, orderBy = '' }) => {
    const params = new URLSearchParams({
      q: `'${driveQueryEscape(parentId)}' in parents and name = '${driveQueryEscape(name)}' and mimeType = '${driveQueryEscape(mimeType)}' and trashed = false`,
      spaces: 'drive',
      pageSize: '10',
      fields: 'files(id,name,mimeType)',
    });
    if (orderBy) params.set('orderBy', orderBy);
    const res = await legacyFetch(`${DRIVE_API_BASE}/files?${params}`);
    const out = await res.json();
    return Array.isArray(out?.files) ? out.files : [];
  };

  const oldRoots = await searchLegacyFiles({
    parentId: 'root',
    name: ROOT_FOLDER_NAME,
    mimeType: 'application/vnd.google-apps.folder',
    orderBy: 'createdTime asc',
  });
  if (!oldRoots.length) throw new Error(t('drive.migOldRootMissing', {}, 'Legacy CS2 Data folder not found.'));

  let oldRoot = null;
  let oldIndexFile = null;
  for (const root of oldRoots) {
    const idxFiles = await searchLegacyFiles({
      parentId: root.id,
      name: INDEX_FILE_NAME,
      mimeType: 'application/json',
      orderBy: 'modifiedTime desc',
    });
    if (idxFiles.length) {
      oldRoot = root;
      oldIndexFile = idxFiles[0];
      break;
    }
  }
  if (!oldRoot || !oldIndexFile) throw new Error(t('drive.migOldIndexMissing', {}, 'Legacy matches-index.json not found.'));

  const oldIndex = JSON.parse(
    await legacyFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(oldIndexFile.id)}?alt=media`).then((r) => r.text())
  );
  if (!oldIndex?.playerId || String(oldIndex.playerId) !== targetPlayerId) {
    throw new Error(t('drive.migPlayerMismatch', {}, 'Legacy data belongs to a different player account.'));
  }

  const current = await loadMatchesIndex({ forceReload: true, createIfMissing: false });
  const existingIds = new Set((current.matches || []).map((m) => String(m.id)));
  const seenLegacyIds = new Set();
  const candidates = (Array.isArray(oldIndex?.matches) ? oldIndex.matches : []).filter((raw) => {
    if (!raw || typeof raw !== 'object' || !raw.id) return false;
    const id = String(raw.id);
    if (seenLegacyIds.has(id)) return false;
    seenLegacyIds.add(id);
    return !existingIds.has(id);
  });

  const folderMime = 'application/vnd.google-apps.folder';
  const foldersToCopy = new Map();
  const filesToCopy = new Map();
  const getLegacyMeta = async (id) =>
    legacyFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(id)}?fields=id,name,mimeType,parents`).then((r) => r.json());

  for (const raw of candidates) {
    const archive = raw.demoArchive && typeof raw.demoArchive === 'object' ? raw.demoArchive : null;
    const folderId = String(archive?.folderId || '');
    if (!folderId) continue;
    if (!foldersToCopy.has(folderId)) {
      const folder = await getLegacyMeta(folderId);
      if (folder.mimeType !== folderMime) {
        throw new Error(t('drive.migBadFolder', { name: String(raw.mapName || raw.id) }, 'Invalid folder metadata.'));
      }
      foldersToCopy.set(folderId, folder);
    }
    for (const key of ['overviewFileId', 'deepFileId', 'reportFileId', 'replayFileId']) {
      const fid = String(archive?.[key] || '');
      if (!fid || filesToCopy.has(fid)) continue;
      const file = await getLegacyMeta(fid);
      const isReplayKey = key === 'replayFileId';
      const validMimeOrExt = isReplayKey
        ? (file.mimeType === REPLAY_ASSET_MIME_TYPE || file.mimeType === 'application/x-gzip' || /\.bin\.gz$/i.test(file.name || ''))
        : (file.mimeType === 'application/json' || /\.json$/i.test(file.name || ''));
      if (
        !(file.parents || []).map(String).includes(folderId) ||
        file.mimeType === folderMime ||
        !validMimeOrExt
      ) {
        if (isReplayKey) continue; // Optional replay binary must never block legacy JSON migration
        throw new Error(t('drive.migBadJson', { name: String(raw.mapName || raw.id) }, 'Invalid archive JSON file.'));
      }
      filesToCopy.set(fid, { ...file, __isReplayBinary: isReplayKey });
    }
  }

  const skippedCount = Math.max(0, (Array.isArray(oldIndex?.matches) ? oldIndex.matches.length : 0) - candidates.length);
  if (!candidates.length) {
    return { copiedMatches: 0, copiedFolders: 0, copiedFiles: 0, skippedMatches: skippedCount, upToDate: true };
  }

  const approved = await showConfirmModal({
    title: t('drive.migConfirmTitle', {}, 'Migrate Legacy Drive Data?'),
    description: t('drive.migConfirmDesc', {}, 'Copy older matches into your active CS2 Data Drive folder.'),
    details: [
      { label: t('drive.migDetailAccount', {}, 'Account'), value: normalizedLegacyEmail, ltr: true },
      { label: t('drive.migDetailNew', {}, 'New matches'), value: String(candidates.length) },
      { label: t('drive.migDetailSkipped', {}, 'Skipped'), value: String(skippedCount) },
      { label: t('drive.migDetailFolders', {}, 'Folders'), value: String(foldersToCopy.size) },
      { label: t('drive.migDetailFiles', {}, 'Files'), value: String(filesToCopy.size) },
    ],
    confirmLabel: t('drive.migConfirmBtn', {}, 'Migrate'),
    danger: false,
  });
  if (!approved) return { cancelled: true };

  const newRootId = await ensureCs2DataRootFolder();
  const idMap = new Map();
  const targetFolderBySourceId = new Map();

  const findPreviousCopy = async (sourceId) => {
    const q = `appProperties has { key='cs2LegacySourceId' and value='${driveQueryEscape(sourceId)}' } and trashed = false`;
    const found = await driveFetch(`/files?q=${encodeURIComponent(q)}&spaces=drive&pageSize=1&fields=files(id,name)`);
    return found?.files?.[0] || null;
  };

  for (const folder of foldersToCopy.values()) {
    requireActivePlayerSession();
    if (String(getActivePlayer()?.id || '') !== targetPlayerId) {
      throw new Error(t('drive.migPlayerChanged', {}, 'Active player changed during migration.'));
    }
    const existing = await findPreviousCopy(folder.id);
    if (existing?.id) {
      idMap.set(String(folder.id), existing.id);
      targetFolderBySourceId.set(String(folder.id), { id: existing.id, name: existing.name || folder.name || 'CS2 Match' });
      continue;
    }
    const name = await resolveUniqueSubfolderName(newRootId, folder.name || 'CS2 Match');
    const created = await driveFetch('/files?fields=id,name', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        mimeType: folderMime,
        parents: [newRootId],
        appProperties: { cs2LegacySourceId: String(folder.id) },
      }),
    });
    idMap.set(String(folder.id), created.id);
    targetFolderBySourceId.set(String(folder.id), { id: created.id, name: created.name || name });
  }

  for (const file of filesToCopy.values()) {
    requireActivePlayerSession();
    const existing = await findPreviousCopy(file.id);
    if (existing?.id) {
      idMap.set(String(file.id), existing.id);
      continue;
    }
    const media = await legacyFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(file.id)}?alt=media`);
    const blob = await media.blob();
    const targetParentId = idMap.get(String(file.parents?.[0] || ''));
    if (!targetParentId) throw new Error(t('drive.migDestFolderFailed', { name: file.name || '' }, 'Destination folder missing.'));
    const targetContentType = file.__isReplayBinary ? REPLAY_ASSET_MIME_TYPE : 'application/json';
    const uploaded = await driveSmartUpload({
      metadata: {
        name: file.name,
        mimeType: targetContentType,
        parents: [targetParentId],
        appProperties: { cs2LegacySourceId: String(file.id) },
      },
      blobOrText: blob,
      contentType: targetContentType,
    });
    idMap.set(String(file.id), uploaded.id);
  }

  const imported = candidates.map((raw) => {
    const match = normalizeMatchRecord(raw);
    if (match.demoArchive?.folderId) {
      const srcFolderId = String(match.demoArchive.folderId);
      const mappedFolderId = idMap.get(srcFolderId);
      if (!mappedFolderId) throw new Error(t('drive.migDestIdMissing', { name: String(match.mapName || match.id) }, 'Missing copied folder.'));
      match.demoArchive.folderId = mappedFolderId;
      match.demoArchive.folderName = targetFolderBySourceId.get(srcFolderId)?.name || match.demoArchive.folderName;
      for (const key of ['overviewFileId', 'deepFileId', 'reportFileId']) {
        if (match.demoArchive[key]) {
          const srcFileId = String(match.demoArchive[key]);
          const mappedFileId = idMap.get(srcFileId);
          if (!mappedFileId) throw new Error(t('drive.migDestFileMissing', { key, name: String(match.mapName || match.id) }, 'Missing copied file.'));
          match.demoArchive[key] = mappedFileId;
        }
      }
      if (match.demoArchive.replayFileId) {
        const mappedReplayId = idMap.get(String(match.demoArchive.replayFileId));
        if (mappedReplayId) match.demoArchive.replayFileId = mappedReplayId;
        else delete match.demoArchive.replayFileId;
      }
    }
    return match;
  });

  const latest = await loadMatchesIndex({ forceReload: true, createIfMissing: false });
  const merged = new Map((latest.matches || []).map((m) => [String(m.id), m]));
  for (const m of imported) {
    if (!merged.has(String(m.id))) merged.set(String(m.id), m);
  }
  await saveMatchesIndex({ ...(latest.index || {}), matches: [...merged.values()] });
  return {
    copiedMatches: imported.length,
    copiedFolders: foldersToCopy.size,
    copiedFiles: filesToCopy.size,
    skippedMatches: skippedCount,
  };
}

export function bindDriveLifecycle() {
  if (drivePromises.lifecycleBound || typeof document === 'undefined' || typeof window === 'undefined') return () => {};
  drivePromises.lifecycleBound = true;

  const tryRenewOnReturn = () => {
    if (document.visibilityState && document.visibilityState !== 'visible') return;
    const player = getActivePlayer();
    if (!player || player.mustChangePassword) return;
    if (!authState.user?.email || authState.connecting || authState.silentRefreshing) return;

    if (getDriveAccessToken()) {
      const remaining = tokenMem.expiresAt ? tokenMem.expiresAt - Date.now() : Infinity;
      if (remaining < PROACTIVE_RENEW_BEFORE_MS) {
        void tryRefreshDriveTokenSilent(authState.user.email, { forceRenew: true, allowPopup: false }).catch(() => false);
      }
      return;
    }

    if (Date.now() - Number(authState.lastSilentAttemptAt || 0) < 60_000) return;
    void tryRefreshDriveTokenSilent(authState.user.email, { allowPopup: false }).catch(() => false);
  };

  document.addEventListener('visibilitychange', tryRenewOnReturn);
  window.addEventListener('focus', tryRenewOnReturn);

  void Promise.all([initDriveConfig(), loadGisScript()]).then(async () => {
    await syncPersonalDriveHint({ autoRefresh: false });
  });

  return () => {
    document.removeEventListener('visibilitychange', tryRenewOnReturn);
    window.removeEventListener('focus', tryRenewOnReturn);
    clearProactiveRefreshTimer();
    drivePromises.lifecycleBound = false;
  };
}

registerDriveAuthBridge({
  onTokenGranted: async ({ token, expiresInSec, email, displayName, playerId }) => {
    const check = await verifyDriveTokenAccess(token).catch(() => ({ ok: false }));
    if (!check.ok) return false;
    const stored = setDriveAccessToken({
      token,
      expiresInSec,
      email: email || check.email || '',
      displayName: displayName || check.displayName || '',
      playerId,
      saveHint: true,
    });
    if (stored) {
      const rootId = await ensureCs2DataRootFolder({ forceVerify: true, createIfMissing: false }).catch(() => '');
      void loadMatchesIndex({ forceReload: true, createIfMissing: false }).catch(() => {});
      void syncDrivePracticeState({ forceReload: true }).catch(() => {});
      if (typeof window !== 'undefined' && typeof window.CS2Firebase?.updateUserProfile === 'function') {
        const patch = { driveFolderLinked: true };
        if (rootId) patch.driveRootFolderId = rootId;
        void window.CS2Firebase.updateUserProfile(patch).catch(() => {});
      }
    }
    return stored;
  },
  onSyncHint: syncPersonalDriveHint,
  onClearSession: ({ targetPlayerId = '', clearUser = true } = {}) =>
    clearDriveSession({ clearPlayer: true, clearUser, targetPlayerId }),
  onResetCache: resetDriveCache,
  onLoadSecretsVault: loadPersonalSecretsVaultFromDrive,
  onSaveSecretsVault: savePersonalSecretsVaultToDrive,
});

if (typeof document !== 'undefined' && document.getElementById('app-main')) {
  bindDriveLifecycle();
}

registerDriveRuntimeHooks({
  createEmptyIndexObj,
  normalizeMatchesIndex,
  loadMatchesIndex,
  saveMatchesIndex,
});
