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
import { getState, setActiveGoals, setMatches, setPersonalSummary, setQuota, setTodos } from '../state.js';
import { getLocale, showConfirmModal, t } from '../ui.js';
import {
  ROOT_FOLDER_NAME,
  INDEX_FILE_NAME,
  GOALS_FILE_NAME,
  TODOS_FILE_NAME,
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
          contractFormat: String(src.demoArchive.contractFormat || 'cs2-ai-v1'),
          matchTimeIso: String(src.demoArchive.matchTimeIso || ''),
        }
      : null;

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

function normalizeMatchesIndex(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const list = Array.isArray(src.matches) ? src.matches.map(normalizeMatchRecord) : [];
  const seen = new Set();
  const deduped = [];
  for (const m of list) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    deduped.push(m);
  }
  deduped.sort((a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime());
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

export async function syncDrivePracticeState({ forceReload = false } = {}) {
  if (!getDriveAccessToken()) return null;
  const [goals, todos] = await Promise.all([
    loadDriveGoals({ forceReload }).catch(() => null),
    loadDriveTodos({ forceReload }).catch(() => null),
  ]);
  return { goals, todos };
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
      return {
        folderId: donePayload.folderId || folder.id,
        folderName: donePayload.folderName || folder.name,
        overviewFileId: donePayload.overviewFileId,
        overviewFileName: donePayload.overviewFileName || '',
        deepFileId: donePayload.deepFileId,
        deepFileName: donePayload.deepFileName || '',
        reportFileId: donePayload.reportFileId || '',
        contractFormat: donePayload.contractFormat || manifest.contractFormat || 'cs2-ai-v1',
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
  const nextMatches = [record, ...currentIndex.matches.filter((m) => String(m.id) !== String(record.id))];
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
    for (const key of ['overviewFileId', 'deepFileId', 'reportFileId']) {
      const fid = String(archive?.[key] || '');
      if (!fid || filesToCopy.has(fid)) continue;
      const file = await getLegacyMeta(fid);
      if (
        !(file.parents || []).map(String).includes(folderId) ||
        file.mimeType === folderMime ||
        !(file.mimeType === 'application/json' || /\.json$/i.test(file.name || ''))
      ) {
        throw new Error(t('drive.migBadJson', { name: String(raw.mapName || raw.id) }, 'Invalid archive JSON file.'));
      }
      filesToCopy.set(fid, file);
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
    const uploaded = await driveSmartUpload({
      metadata: {
        name: file.name,
        mimeType: 'application/json',
        parents: [targetParentId],
        appProperties: { cs2LegacySourceId: String(file.id) },
      },
      blobOrText: blob,
      contentType: 'application/json',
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
