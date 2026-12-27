/* MatchMind CS2 Shared Auto-Sync Bar Component (/public/js/components/auto-sync-bar.js)
 * Renders the live "Check & Sync New Matches" control + discovery summary,
 * active queue progress cards, and honest "Demo Expired" badges on /dashboard and /matches.
 * Zero secrets stored in browser storage; Drive token stays strictly in RAM headers.
 */
import { apiFetch, get, rpc } from '../core/api.js';
import { getActivePlayer, getUserVault, isAuthenticated } from '../core/auth.js';
import {
  connectPersonalDrive,
  getDriveAccessToken,
  getDriveState,
  loadMatchesIndex,
  loadPersonalSecretsVaultFromDrive,
  savePersonalMatch,
  savePersonalSecretsVaultToDrive,
} from '../core/drive.js';
import { getState, setQuota } from '../core/state.js';
import { esc, fmtDate, fmtDigits, getLocale, t, toast } from '../core/ui.js';
import { formatMapLabel } from '../core/maps-meta.js';
import { buildMatchPayloadFromPreview, matchPreviewPlayer } from '../pages/upload.js';

const POLL_INTERVAL_MS = 3200;
const ACTIVE_JOB_STATUSES = new Set(['uploading', 'queued', 'processing']);

function pick(en, fa, locale = getLocale()) {
  return locale === 'fa' ? fa : en;
}

function emptySyncState() {
  return {
    loaded: false,
    loading: false,
    discovering: false,
    confirming: false,
    running: false,
    discoverChecked: false,
    lastDiscoveredAt: '',
    lastCheckedAt: '',
    status: 'idle',
    syncMeta: {
      enabled: false,
      hasAuthCode: false,
      hasShareCode: false,
      steamId64: '',
      faceitLinked: false,
      faceitNickname: '',
      lastSyncStatus: 'idle',
      lastSyncAt: '',
      lastErrorCode: '',
    },
    capabilities: {
      steamApiConfigured: true,
      faceitApiConfigured: true,
    },
    providers: [],
    pendingImports: {
      mode: 'option_a_pending_queue',
      count: 0,
      transferredCount: 0,
      ttlDays: 7,
      storesDriveRefreshToken: false,
    },
    jobs: [],
    queue: null,
    summary: null, // { discovered, enqueued, skippedDuplicates, deferred, expiredCount }
    discoveredMatches: [],
    selectedMatchKeys: new Set(),
    expiredMatches: [],
    errors: [],
    readyNeedsDrive: new Set(),
    readyNeedsPlayerPick: new Set(),
    archivedJobIds: new Set(),
    archivingJobIds: new Set(),
    message: '',
    tone: '',
  };
}

let sharedState = emptySyncState();
let pollTimer = null;
let hydratePromise = null;
let activeOwnerUid = '';
const listeners = new Set();

function notifyListeners() {
  for (const fn of listeners) {
    try {
      fn(getAutoSyncBarSnapshot());
    } catch {}
  }
}

export function subscribeAutoSyncBar(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getAutoSyncBarSnapshot() {
  return {
    ...sharedState,
    syncMeta: { ...sharedState.syncMeta },
    capabilities: { ...sharedState.capabilities },
    providers: Array.isArray(sharedState.providers) ? sharedState.providers.map((p) => ({ ...p })) : [],
    pendingImports: { ...sharedState.pendingImports },
    jobs: sharedState.jobs.map((j) => ({ ...j })),
    discoveredMatches: Array.isArray(sharedState.discoveredMatches)
      ? sharedState.discoveredMatches.map((m) => ({
          ...m,
          ...(m?.matchSummary ? { matchSummary: { ...m.matchSummary } } : {}),
        }))
      : [],
    selectedMatchKeys: new Set(sharedState.selectedMatchKeys),
    expiredMatches: sharedState.expiredMatches.map((e) => ({ ...e })),
    errors: sharedState.errors.map((e) => ({ ...e })),
    readyNeedsDrive: new Set(sharedState.readyNeedsDrive),
    readyNeedsPlayerPick: new Set(sharedState.readyNeedsPlayerPick),
    archivedJobIds: new Set(sharedState.archivedJobIds),
    archivingJobIds: new Set(sharedState.archivingJobIds),
  };
}

export function resetAutoSyncBarStateForTest() {
  stopPolling();
  sharedState = emptySyncState();
  activeOwnerUid = '';
  hydratePromise = null;
}

function getEffectiveUid() {
  const s = getState().session || {};
  return String(s.user?.uid || s.player?.id || '').trim();
}

function getEffectiveSteamId64() {
  const metaSid = String(sharedState.syncMeta?.steamId64 || '').trim();
  const fbSid = typeof window !== 'undefined'
    ? String(window.CS2Firebase?.getState?.()?.profile?.steamId64 || '').trim()
    : '';
  const vaultSid = String(getUserVault?.()?.steamId64 || '').trim();
  const spSid = String(getState().steamProfile?.steamId64 || '').trim();
  return metaSid || fbSid || vaultSid || spSid || '';
}

function hasActiveJobs(jobs = sharedState.jobs) {
  return Array.isArray(jobs) && jobs.some((j) => j && ACTIVE_JOB_STATUSES.has(String(j.status || '')));
}

function stopPolling() {
  if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
}

function schedulePolling() {
  stopPolling();
  if (!isAuthenticated() || !hasActiveJobs()) return;
  pollTimer = setTimeout(() => {
    pollTimer = null;
    if (!isAuthenticated() || listeners.size === 0) return;
    void refreshAutoSyncStatus({ silent: true });
  }, POLL_INTERVAL_MS);
}

function applyStatusResponse(res) {
  if (!res || typeof res !== 'object') return;
  if (res.sync && typeof res.sync === 'object') {
    sharedState.syncMeta = { ...sharedState.syncMeta, ...res.sync };
  }
  if (res.capabilities && typeof res.capabilities === 'object') {
    sharedState.capabilities = { ...sharedState.capabilities, ...res.capabilities };
  }
  if (Array.isArray(res.providers)) {
    sharedState.providers = res.providers;
  }
  if (res.pendingImports && typeof res.pendingImports === 'object') {
    sharedState.pendingImports = { ...sharedState.pendingImports, ...res.pendingImports };
  }
  if (Array.isArray(res.jobs)) {
    sharedState.jobs = res.jobs;
    for (const j of res.jobs) {
      if (j?.jobId && j.syncStatus === 'archived') {
        sharedState.archivedJobIds.add(j.jobId);
        sharedState.readyNeedsDrive.delete(j.jobId);
        sharedState.readyNeedsPlayerPick.delete(j.jobId);
      }
    }
  }
  if (res.queue && typeof res.queue === 'object') {
    sharedState.queue = res.queue;
  }
  if (res.quota && typeof res.quota === 'object') {
    setQuota(res.quota);
  }
  if (res.syncVault?.ct) {
    if (
      typeof window !== 'undefined' &&
      typeof window.CS2Firebase?.saveSyncVault === 'function' &&
      window.CS2Firebase?.getState?.()?.syncVault?.ct !== res.syncVault.ct
    ) {
      void window.CS2Firebase.saveSyncVault(res.syncVault).catch(() => {});
    }
    void savePersonalSecretsVaultToDrive({ syncVault: res.syncVault }).catch(() => {});
  }
}

export function syncExternalAutoSyncMeta(meta, syncVault = null) {
  if (meta && typeof meta === 'object') {
    sharedState.syncMeta = { ...sharedState.syncMeta, ...meta };
    sharedState.loaded = true;
    if (meta.lastSyncStatus === 'idle' || meta.lastSyncStatus === 'up_to_date' || meta.lastSyncStatus === 'synced') {
      sharedState.errors = [];
    }
    if (!meta.hasAuthCode || !meta.hasShareCode) {
      sharedState.discoveredMatches = sharedState.discoveredMatches.filter((m) => m?.provider !== 'steam');
      const validKeys = new Set(sharedState.discoveredMatches.map(getDiscoveredMatchKey).filter(Boolean));
      sharedState.selectedMatchKeys = new Set(Array.from(sharedState.selectedMatchKeys).filter((k) => validKeys.has(k)));
      sharedState.expiredMatches = sharedState.expiredMatches.filter((m) => m?.provider !== 'steam');
    }
  }
  if (syncVault?.ct) {
    applyStatusResponse({ syncVault });
  }
  notifyListeners();
  return getAutoSyncBarSnapshot();
}

async function maybeRestoreVaultIfEmpty(statusRes = null) {
  if (statusRes?.sync?.enabled || sharedState.syncMeta?.enabled) return false;
  let candidateVault = typeof window !== 'undefined' ? window.CS2Firebase?.getState?.()?.syncVault || null : null;
  if (!candidateVault?.ct) {
    const driveDoc = await loadPersonalSecretsVaultFromDrive({ allowCreateFolder: false }).catch(() => null);
    candidateVault = driveDoc?.syncVault || null;
  }
  if (!candidateVault?.ct) return false;
  const restored = await rpc('syncRestoreVault', { syncVault: candidateVault }).catch(() => null);
  if (restored?.ok && restored.sync) {
    sharedState.syncMeta = { ...sharedState.syncMeta, ...restored.sync };
    return true;
  }
  return false;
}

let fbAuthListenerBound = false;
function ensureFirebaseSyncVaultListener() {
  if (fbAuthListenerBound || typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return;
  }
  fbAuthListenerBound = true;
  window.addEventListener('cs2:firebase-auth-changed', (ev) => {
    const fbVault = ev?.detail?.syncVault || window.CS2Firebase?.getState?.()?.syncVault || null;
    if (!fbVault?.ct || sharedState.syncMeta?.enabled || !isAuthenticated() || listeners.size === 0) return;
    void maybeRestoreVaultIfEmpty({ sync: sharedState.syncMeta }).then((restored) => {
      if (restored) {
        void refreshAutoSyncStatus({ silent: true });
      }
    });
  });
}

async function archiveReadyJobIfPossible(job) {
  const jobId = String(job?.jobId || '').trim();
  if (!jobId || job?.status !== 'ready') return false;
  if (job?.syncStatus === 'archived' || sharedState.archivedJobIds.has(jobId)) {
    sharedState.archivedJobIds.add(jobId);
    return false;
  }
  if (sharedState.archivingJobIds.has(jobId)) return false;

  const driveToken = getDriveAccessToken();
  if (!driveToken) {
    sharedState.readyNeedsDrive.add(jobId);
    return false;
  }
  sharedState.readyNeedsDrive.delete(jobId);

  sharedState.archivingJobIds.add(jobId);
  notifyListeners();
  try {
    const st = await get(`/api/demo/status/${encodeURIComponent(jobId)}`);
    const pv = st?.preview || job?.preview || null;
    const players = Array.isArray(pv?.players) ? pv.players : [];
    const activePlayer = getActivePlayer();
    const matchRes = matchPreviewPlayer(players, {
      steamId64: getEffectiveSteamId64(),
      displayName: String(activePlayer?.name || ''),
    });
    const selected = players[matchRes.index];
    if (!selected || (matchRes.confidence !== 'high' && players.length > 1)) {
      sharedState.readyNeedsPlayerPick.add(jobId);
      return false;
    }
    sharedState.readyNeedsPlayerPick.delete(jobId);

    const matchPayload = buildMatchPayloadFromPreview(pv, selected, {
      steamId64: getEffectiveSteamId64(),
    });
    const providerMode = job.syncSource === 'faceit' ? 'faceit' : matchPayload.mode;
    const rootFolderId = String(getDriveState()?.rootFolderId || '').trim();
    const folderName = `${matchPayload.mapName} ${matchPayload.team1Score}-${matchPayload.team2Score}`;

    const archiveRes = await apiFetch('/api/sync/save-to-drive', {
      method: 'POST',
      headers: { 'X-Drive-Access-Token': driveToken },
      body: {
        jobId,
        rootFolderId,
        folderName,
      },
    });
    if (!archiveRes?.ok) {
      throw new Error(archiveRes?.error || pick('Failed to archive synced demo to Drive.', 'ذخیرهٔ دموی همگام‌شده در گوگل درایو ناموفق بود.'));
    }
    if (archiveRes.quota) {
      setQuota(archiveRes.quota);
    }

    const saved = await savePersonalMatch(
      {
        ...matchPayload,
        mode: providerMode,
        externalMatchKey: archiveRes.externalMatchKey || job.externalMatchKey || '',
        sourceSha256: archiveRes.sourceSha256 || job.sourceSha256 || '',
        demoArchive: {
          rootFolderId: archiveRes.rootFolderId || rootFolderId,
          folderId: archiveRes.folderId || '',
          folderName: archiveRes.folderName || folderName,
          overviewFileId: archiveRes.overviewFileId || '',
          overviewFileName: archiveRes.overviewFileName || '',
          deepFileId: archiveRes.deepFileId || '',
          deepFileName: archiveRes.deepFileName || '',
          reportFileId: archiveRes.reportFileId || '',
          contractFormat: archiveRes.contractFormat || 'cs2-ai-v1',
          hasReplayFrames: Boolean(archiveRes.hasReplayFrames),
          replayFrameCount: Number(archiveRes.replayFrameCount || 0),
          deepBytes: Number(archiveRes.deepBytes || 0),
          totalBytes: Number(archiveRes.totalBytes || 0),
          matchTimeIso: matchPayload.date,
        },
      },
      { skipIfDuplicate: true, skipDiscardDemoJob: true }
    );

    sharedState.archivedJobIds.add(jobId);
    const mapLabel = formatMapLabel(matchPayload.mapName);
    toast(
      saved?.skippedDuplicate
        ? pick(`Match already indexed (${mapLabel}).`, `این مسابقه قبلاً در آرشیو ثبت شده بود (${mapLabel}).`)
        : pick(`Synced & saved ${mapLabel} (${matchPayload.team1Score}:${matchPayload.team2Score}) to Drive.`, `بازی ${mapLabel} (${fmtDigits(`${matchPayload.team1Score}:${matchPayload.team2Score}`)}) همگام و در درایو ذخیره شد.`),
      'success'
    );
    return true;
  } catch (err) {
    sharedState.message = err?.message || pick('Could not save synced demo to Drive.', 'ذخیرهٔ دموی همگام‌شده در درایو ناموفق بود.');
    sharedState.tone = 'danger';
    return false;
  } finally {
    sharedState.archivingJobIds.delete(jobId);
    notifyListeners();
  }
}

async function processReadyJobs() {
  const readyJobs = sharedState.jobs.filter(
    (j) => j?.status === 'ready' && j.syncStatus !== 'archived' && !sharedState.archivedJobIds.has(j.jobId)
  );
  if (!readyJobs.length) return;
  for (const job of readyJobs) {
    await archiveReadyJobIfPossible(job);
  }
}

export async function processPendingAutoSyncDriveJobs() {
  await processReadyJobs();
  return getAutoSyncBarSnapshot();
}

export async function refreshAutoSyncStatus({ silent = false } = {}) {
  if (!isAuthenticated()) return getAutoSyncBarSnapshot();
  const uid = getEffectiveUid();
  if (uid && activeOwnerUid && uid !== activeOwnerUid) {
    sharedState = emptySyncState();
  }
  activeOwnerUid = uid;

  if (!silent) {
    sharedState.loading = true;
    notifyListeners();
  }
  try {
    const res = await rpc('syncStatus');
    if (res?.ok) {
      applyStatusResponse(res);
      await maybeRestoreVaultIfEmpty(res);
      sharedState.loaded = true;
      await processReadyJobs();
    }
  } catch {
    // Non-fatal: keep page usable if sync endpoint is temporarily unavailable
  } finally {
    sharedState.loading = false;
    notifyListeners();
    schedulePolling();
  }
  return getAutoSyncBarSnapshot();
}

function getDiscoveredMatchKey(item) {
  return String(item?.externalMatchKey || item?.shareCode || item?.matchId || '').trim();
}

async function collectExistingMatchesForSync() {
  const storeMatches = Array.isArray(getState().matches) ? getState().matches : [];
  let driveMatches = [];
  if (!storeMatches.length && getDriveAccessToken()) {
    try {
      const idxRes = await loadMatchesIndex({ createIfMissing: false });
      if (Array.isArray(idxRes?.index?.matches)) driveMatches = idxRes.index.matches;
    } catch {}
  }
  const fbSummaries =
    typeof window !== 'undefined' && Array.isArray(window.CS2Firebase?.getState?.()?.matchSummaries)
      ? window.CS2Firebase.getState().matchSummaries
      : [];

  const combined = [...storeMatches, ...driveMatches, ...fbSummaries];
  const seenIds = new Set();
  const deduped = [];
  for (const m of combined) {
    if (!m || typeof m !== 'object') continue;
    const mid = String(m.id || '').trim();
    const ext = String(m.externalMatchKey || m.external_match_key || '').trim();
    const key = ext || mid;
    if (key && seenIds.has(key)) continue;
    if (key) seenIds.add(key);
    deduped.push({
      id: mid,
      externalMatchKey: ext,
      sourceSha256: m.sourceSha256 || '',
      shareCode: m.shareCode || '',
      date: m.date || '',
      mapName: m.mapName || '',
    });
    if (deduped.length >= 160) break;
  }
  return deduped;
}

export function toggleDiscoveredMatchSelection(rawKey, checked = null) {
  const key = String(rawKey || '').trim();
  if (!key) return getAutoSyncBarSnapshot();
  const nextSelected = new Set(sharedState.selectedMatchKeys);
  const shouldSelect = checked === null ? !nextSelected.has(key) : Boolean(checked);
  if (shouldSelect) nextSelected.add(key);
  else nextSelected.delete(key);
  sharedState.selectedMatchKeys = nextSelected;
  notifyListeners();
  return getAutoSyncBarSnapshot();
}

export function selectAllDiscoveredMatches(checked = true) {
  if (checked) {
    const allKeys = sharedState.discoveredMatches.map(getDiscoveredMatchKey).filter(Boolean);
    sharedState.selectedMatchKeys = new Set(allKeys);
  } else {
    sharedState.selectedMatchKeys = new Set();
  }
  notifyListeners();
  return getAutoSyncBarSnapshot();
}

export async function discoverAutoSyncMatches({
  providers = ['steam', 'faceit'],
  silent = false,
  autoSelectAll = true,
} = {}) {
  if (sharedState.discovering || sharedState.running || !isAuthenticated()) {
    return getAutoSyncBarSnapshot();
  }
  const locale = getLocale();

  sharedState.discovering = true;
  if (!silent) {
    sharedState.message = '';
    sharedState.tone = '';
  }
  notifyListeners();

  try {
    await maybeRestoreVaultIfEmpty();
    const existingMatches = await collectExistingMatchesForSync();
    const res = await rpc('syncDiscover', {
      providers,
      existingMatches,
    });

    if (res?.ok) {
      applyStatusResponse(res);
      sharedState.loaded = true;
      sharedState.discoverChecked = true;
      sharedState.status = String(res.status || 'idle');
      sharedState.lastDiscoveredAt = res.checkedAt || new Date().toISOString();

      const foundList = Array.isArray(res.discoveredMatches)
        ? res.discoveredMatches
        : Array.isArray(res.availableMatches)
          ? res.availableMatches
          : [];
      const dupList = Array.isArray(res.duplicateSkipped) ? res.duplicateSkipped : [];
      const expiredList = Array.isArray(res.expiredMatches) ? res.expiredMatches : [];
      const errList = Array.isArray(res.errors) ? res.errors : [];

      sharedState.discoveredMatches = foundList;
      if (autoSelectAll) {
        sharedState.selectedMatchKeys = new Set(foundList.map(getDiscoveredMatchKey).filter(Boolean));
      } else {
        const validSet = new Set(foundList.map(getDiscoveredMatchKey).filter(Boolean));
        sharedState.selectedMatchKeys = new Set(
          Array.from(sharedState.selectedMatchKeys).filter((k) => validSet.has(k))
        );
      }
      sharedState.expiredMatches = expiredList;
      sharedState.errors = errList;
      sharedState.summary = {
        discovered: foundList.length + dupList.length + expiredList.length,
        enqueued: sharedState.summary?.enqueued || 0,
        skippedDuplicates: dupList.length,
        deferred: 0,
        expiredCount: expiredList.length,
      };

      if (foundList.length > 0) {
        const msg = t(
          'sync.discoveredFoundMsg',
          { count: fmtDigits(foundList.length) },
          pick(
            `Found ${foundList.length} new match(es) ready on Steam/FACEIT — confirm below to download and process.`,
            `${fmtDigits(foundList.length)} بازی جدید روی سرور استیم/FACEIT پیدا شد — برای دریافت و پردازش، بازی‌های مورد نظر را تأیید کنید.`,
            locale
          )
        );
        sharedState.message = msg;
        sharedState.tone = 'ok';
        if (!silent) toast(msg, 'ok');
      } else if (res.status === 'not_configured') {
        if (!silent) {
          sharedState.message = pick(
            'Enter both Steam Authentication Code and latest Share Code (plus SteamID64) to scan your recent matches.',
            'برای بررسی خودکار بازی‌های جدید استیم، هر دو کد Authentication Code و آخرین Share Code (به‌همراه SteamID64) را ثبت کنید.',
            locale
          );
          sharedState.tone = 'warn';
          toast(sharedState.message, 'warning');
        }
      } else if (res.status === 'key_missing') {
        sharedState.message = errList[0]?.error || pick(
          'Automatic provider polling is not enabled on this server yet.',
          'دریافت خودکار از سرورهای استیم و FACEIT هنوز روی این سرور فعال نشده است.',
          locale
        );
        sharedState.tone = 'warn';
        if (!silent) toast(sharedState.message, 'warning');
      } else if (res.status === 'auth_error') {
        sharedState.message = pick(
          'Steam rejected your Authentication Code. Update it in Settings → Auto-Sync.',
          'کد احراز هویت استیم رد شد. لطفاً آن را در تنظیمات ← همگام‌سازی خودکار بروزرسانی کنید.',
          locale
        );
        sharedState.tone = 'danger';
        if (!silent) toast(sharedState.message, 'danger');
      } else if (errList.length > 0) {
        sharedState.message = errList[0]?.error || pick('Auto-sync check encountered an error.', 'بررسی همگام‌سازی با خطا مواجه شد.', locale);
        sharedState.tone = 'danger';
        if (!silent) toast(sharedState.message, 'danger');
      } else if (expiredList.length > 0) {
        sharedState.message = pick(
          `${expiredList.length} recent match demo(s) already expired on provider servers.`,
          `دموی ${fmtDigits(expiredList.length)} بازی اخیر روی سرورهای مبدأ منقضی شده است.`,
          locale
        );
        sharedState.tone = 'warn';
        if (!silent) toast(sharedState.message, 'warning');
      } else if (!silent) {
        sharedState.message = pick(
          dupList.length > 0
            ? `Up to date — ${dupList.length} match(es) already synced.`
            : 'Up to date — no new matches found since your Share Code.',
          dupList.length > 0
            ? `همه‌چیز به‌روز است — ${fmtDigits(dupList.length)} بازی قبلاً همگام شده بود.`
            : 'بازی جدیدتری پس از Share Code فعلی شما پیدا نشد.',
          locale
        );
        sharedState.tone = 'ok';
        toast(sharedState.message, 'info');
      }
    }
  } catch (err) {
    if (!silent) {
      sharedState.message = err?.message || pick('Could not check recent matches.', 'بررسی بازی‌های جدید ناموفق بود.', locale);
      sharedState.tone = 'danger';
      toast(sharedState.message, 'danger');
    }
  } finally {
    sharedState.discovering = false;
    notifyListeners();
  }
  return getAutoSyncBarSnapshot();
}

export async function confirmSelectedAutoSyncMatches({ providers = ['steam', 'faceit'] } = {}) {
  const keys = Array.from(sharedState.selectedMatchKeys).filter(Boolean);
  if (!keys.length) {
    const locale = getLocale();
    toast(
      pick(
        'Select at least one discovered match to download and process.',
        'حداقل یک بازی را برای دریافت و پردازش از سرور استیم انتخاب کنید.',
        locale
      ),
      'warning'
    );
    return getAutoSyncBarSnapshot();
  }
  sharedState.confirming = true;
  notifyListeners();
  try {
    return await triggerManualAutoSync({ selectedKeys: keys, providers });
  } finally {
    sharedState.confirming = false;
    notifyListeners();
  }
}

export async function triggerManualAutoSync({ selectedKeys = null, providers = ['steam', 'faceit'] } = {}) {
  if (sharedState.running || !isAuthenticated()) return getAutoSyncBarSnapshot();
  const locale = getLocale();

  sharedState.running = true;
  sharedState.message = '';
  sharedState.tone = '';
  notifyListeners();

  try {
    await maybeRestoreVaultIfEmpty();
    const existingMatches = await collectExistingMatchesForSync();
    const payload = {
      providers,
      existingMatches,
    };
    if (Array.isArray(selectedKeys) && selectedKeys.length > 0) {
      payload.selectedKeys = selectedKeys.slice(0, 50);
    }

    const res = await rpc('syncRun', payload);

    if (res?.ok) {
      applyStatusResponse(res);
      sharedState.discoverChecked = true;
      sharedState.status = String(res.status || 'idle');
      sharedState.lastCheckedAt = new Date().toISOString();

      const enqueuedList = Array.isArray(res.enqueuedJobs) ? res.enqueuedJobs : [];
      const dupList = Array.isArray(res.duplicateSkipped) ? res.duplicateSkipped : [];
      const expiredList = Array.isArray(res.expiredMatches) ? res.expiredMatches : [];
      const deferredList = Array.isArray(res.deferredMatches) ? res.deferredMatches : [];
      const errList = Array.isArray(res.errors) ? res.errors : [];

      if (enqueuedList.length > 0) {
        const queuedKeys = new Set();
        for (const ej of enqueuedList) {
          if (ej?.externalMatchKey) queuedKeys.add(String(ej.externalMatchKey));
          if (ej?.shareCode) queuedKeys.add(String(ej.shareCode));
          if (ej?.matchId) queuedKeys.add(String(ej.matchId));
        }
        sharedState.discoveredMatches = sharedState.discoveredMatches.filter((dm) => {
          const k = getDiscoveredMatchKey(dm);
          return (
            k &&
            !queuedKeys.has(k) &&
            !(dm.shareCode && queuedKeys.has(String(dm.shareCode))) &&
            !(dm.matchId && queuedKeys.has(String(dm.matchId)))
          );
        });
        sharedState.selectedMatchKeys = new Set(
          Array.from(sharedState.selectedMatchKeys).filter((k) => !queuedKeys.has(k))
        );
      }

      if (deferredList.length > 0) {
        const existingKeys = new Set(sharedState.discoveredMatches.map(getDiscoveredMatchKey).filter(Boolean));
        const nextDiscovered = [...sharedState.discoveredMatches];
        const nextSelected = new Set(sharedState.selectedMatchKeys);
        for (const dm of deferredList) {
          const k = getDiscoveredMatchKey(dm);
          if (!k || existingKeys.has(k)) continue;
          existingKeys.add(k);
          nextDiscovered.push(dm);
          nextSelected.add(k);
        }
        sharedState.discoveredMatches = nextDiscovered;
        sharedState.selectedMatchKeys = nextSelected;
      }

      sharedState.expiredMatches = expiredList;
      sharedState.errors = errList;
      sharedState.summary = {
        discovered: enqueuedList.length + dupList.length + expiredList.length + deferredList.length,
        enqueued: enqueuedList.length,
        skippedDuplicates: dupList.length,
        deferred: deferredList.length,
        expiredCount: expiredList.length,
      };

      const hasKeyMissing = errList.some((e) => e?.code === 'STEAM_KEY_MISSING' || e?.code === 'FACEIT_KEY_MISSING');

      if (enqueuedList.length > 0) {
        const mergedJobs = [...sharedState.jobs];
        for (const ej of enqueuedList) {
          if (!ej?.jobId || mergedJobs.some((j) => j.jobId === ej.jobId)) continue;
          mergedJobs.unshift({
            jobId: ej.jobId,
            status: ej.status || 'processing',
            syncSource: ej.provider || '',
            externalMatchKey: ej.externalMatchKey || '',
            progress: ej.progress || { overallPct: 0, stage: 'uploading', detail: '' },
            queuePosition: 0,
            updatedAt: Date.now(),
          });
        }
        sharedState.jobs = mergedJobs.slice(0, 20);
        sharedState.message = deferredList.length > 0
          ? pick(
              `Found ${enqueuedList.length + deferredList.length} new match(es) — ${enqueuedList.length} processing now, ${deferredList.length} queued below for next batch.`,
              `${fmtDigits(enqueuedList.length + deferredList.length)} بازی جدید پیدا شد — ${fmtDigits(enqueuedList.length)} بازی در حال پردازش و ${fmtDigits(deferredList.length)} بازی در نوبت بعدی پایین فهرست شد.`,
              locale
            )
          : pick(
              `Found ${enqueuedList.length} new match(es) — processing in queue.`,
              `${fmtDigits(enqueuedList.length)} بازی جدید کشف شد و در صف پردازش قرار گرفت.`,
              locale
            );
        sharedState.tone = 'ok';
        toast(sharedState.message, 'ok');
      } else if (res.status === 'auth_error') {
        sharedState.message = pick(
          'Steam rejected your Authentication Code. Update it in Settings → Auto-Sync.',
          'کد احراز هویت استیم رد شد. لطفاً آن را در تنظیمات ← همگام‌سازی خودکار بروزرسانی کنید.',
          locale
        );
        sharedState.tone = 'danger';
        toast(sharedState.message, 'danger');
      } else if (res.status === 'key_missing' || hasKeyMissing) {
        sharedState.message = errList[0]?.error || pick(
          'Automatic provider polling is not enabled on this server yet.',
          'دریافت خودکار از سرورهای استیم و FACEIT هنوز روی این سرور فعال نشده است.',
          locale
        );
        sharedState.tone = 'warn';
        toast(sharedState.message, 'warning');
      } else if (errList.length > 0) {
        sharedState.message = errList[0]?.error || pick('Auto-sync check encountered an error.', 'بررسی همگام‌سازی با خطا مواجه شد.', locale);
        sharedState.tone = 'danger';
        toast(sharedState.message, 'danger');
      } else if (expiredList.length > 0) {
        sharedState.message = pick(
          `${expiredList.length} recent match demo(s) already expired on provider servers.`,
          `دموی ${fmtDigits(expiredList.length)} بازی اخیر روی سرورهای مبدأ منقضی شده است.`,
          locale
        );
        sharedState.tone = 'warn';
        toast(sharedState.message, 'warning');
      } else {
        sharedState.message = pick(
          dupList.length > 0
            ? `Up to date — ${dupList.length} match(es) already synced.`
            : 'Up to date — no new matches found.',
          dupList.length > 0
            ? `همه‌چیز به‌روز است — ${fmtDigits(dupList.length)} بازی قبلاً همگام شده بود.`
            : 'همه‌چیز به‌روز است — بازی جدیدی پیدا نشد.',
          locale
        );
        sharedState.tone = 'ok';
        toast(sharedState.message, 'info');
      }

      if (hasActiveJobs()) {
        schedulePolling();
      }
      await refreshAutoSyncStatus({ silent: true });
    }
  } catch (err) {
    sharedState.message = err?.message || pick('Could not run auto-sync check.', 'اجرای همگام‌سازی خودکار ناموفق بود.', locale);
    sharedState.tone = 'danger';
    toast(sharedState.message, 'danger');
  } finally {
    sharedState.running = false;
    notifyListeners();
  }
  return getAutoSyncBarSnapshot();
}

const PROVIDER_DISPLAY_LABELS = Object.freeze({
  steam: 'Steam',
  faceit: 'FACEIT',
  esea: 'ESEA',
  renown: 'Renown',
  gamersclub: 'Gamers Club',
  esportal: 'Esportal',
});

function formatProviderLabel(raw) {
  const key = String(raw || '').trim().toLowerCase();
  return PROVIDER_DISPLAY_LABELS[key] || 'Steam';
}

function summarizeExpiredItem(item, locale) {
  const isFa = locale === 'fa';
  const provider = formatProviderLabel(item?.provider);
  const ms = item?.matchSummary && typeof item.matchSummary === 'object' ? item.matchSummary : null;
  const mapRaw = ms?.map || ms?.mapName || '';
  const mapLabel = mapRaw ? formatMapLabel(mapRaw) : '';
  const dateRaw = ms?.date || ms?.finishedAt || '';
  const dateLabel = dateRaw ? fmtDate(dateRaw) : '';
  const ref = String(item?.matchId || item?.externalMatchKey || '').slice(-10);
  const parts = [provider];
  if (mapLabel) parts.push(mapLabel);
  if (dateLabel) parts.push(dateLabel);
  if (!mapLabel && ref) parts.push(`#${ref}`);
  return {
    title: parts.join(' · '),
    badge: isFa ? 'دمو منقضی شده' : 'Demo Expired',
    note: isFa
      ? 'فایل بازپخش از سرور مبدأ حذف شده است؛ آماری جعل نمی‌شود.'
      : 'Replay file expired on provider servers; no stats fabricated.',
  };
}

function formatBytesLabel(bytes, locale = getLocale()) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return '';
  const mb = n / (1024 * 1024);
  const rounded = mb >= 10 ? mb.toFixed(0) : mb.toFixed(1);
  return locale === 'fa' ? `${fmtDigits(rounded)} MB` : `${rounded} MB`;
}

export function renderDiscoveredMatchesPanelHtml(
  snap = getAutoSyncBarSnapshot(),
  { locale = getLocale(), variant = 'bar', providerFilter = '' } = {}
) {
  const isFa = locale === 'fa';
  const allFound = Array.isArray(snap?.discoveredMatches) ? snap.discoveredMatches : [];
  const list = providerFilter
    ? allFound.filter((m) => String(m?.provider || '').toLowerCase() === String(providerFilter).toLowerCase())
    : allFound;
  const busyNow = Boolean(snap?.running || snap?.confirming);
  const scanningNow = Boolean(snap?.discovering);

  if (scanningNow && !list.length) {
    return `<div class="autosync-discover autosync-discover--${esc(variant)} is-loading" aria-busy="true">
      <div class="autosync-discover__empty">${esc(t('sync.discoverScanning', {}, pick('Scanning Steam/FACEIT servers for new matches...', 'در حال بررسی سرورهای استیم برای یافتن بازی‌های جدید...', locale)))}</div>
    </div>`;
  }

  if (!list.length) {
    if (variant !== 'settings' || !snap?.discoverChecked) return '';
    const errList = Array.isArray(snap?.errors) ? snap.errors : [];
    const expList = Array.isArray(snap?.expiredMatches) ? snap.expiredMatches : [];
    if (snap?.capabilities?.steamApiConfigured === false || snap?.status === 'key_missing') {
      return `<div class="autosync-feedback is-warn" role="status">${esc(pick('Automatic provider polling is not enabled on this server yet.', 'دریافت خودکار از سرورهای استیم و FACEIT هنوز روی این سرور فعال نشده است.', locale))}</div>`;
    }
    if (expList.length > 0) {
      return `<div class="autosync-expired-list" role="status">
        ${expList.slice(0, 5).map((item) => {
          const info = summarizeExpiredItem(item, locale);
          return `<div class="autosync-expired-item">
            <span class="autosync-expired-badge">${esc(info.badge)}</span>
            <span class="autosync-expired-title dir-ltr">${esc(info.title)}</span>
            <span class="autosync-expired-note">${esc(info.note)}</span>
          </div>`;
        }).join('')}
        <p class="text-xs text-muted" style="margin:6px 0 0;">${esc(pick(
          'Valve only scans matches played AFTER your pasted Share Code. If you have newer unimported Premier/Competitive games, paste a Share Code from before them (or the oldest unimported match).',
          'سرویس Valve فقط بازی‌های انجام‌شده بعد از Share Code واردشده را بررسی می‌کند. اگر بازی Premier یا Competitive جدیدتری دارید که وارد نشده، Share Code یک بازی قدیمی‌تر از آن‌ها (یا قدیمی‌ترین بازی واردنشده) را وارد و دوباره بررسی کنید.',
          locale
        ))}</p>
      </div>`;
    }
    if (errList.length > 0) {
      return `<div class="autosync-feedback is-danger" role="alert">${esc(errList[0]?.error || pick('Could not scan Steam matches.', 'بررسی بازی‌های جدید استیم ناموفق بود.', locale))}</div>`;
    }
    return `<div class="autosync-feedback is-ok" role="status">${esc(t('sync.discoverEmpty', {}, pick('No newer matches awaiting confirmation since your latest Share Code.', 'بازی جدیدتری پس از آخرین Share Code شما در انتظار تأیید نیست.', locale)))}</div>`;
  }

  const selectedSet = snap?.selectedMatchKeys instanceof Set ? snap.selectedMatchKeys : new Set();
  const keys = list.map(getDiscoveredMatchKey).filter(Boolean);
  const selectedCount = keys.filter((k) => selectedSet.has(k)).length;
  const allSelected = keys.length > 0 && selectedCount === keys.length;

  const titleText = t(
    'sync.discoverTitle',
    { count: fmtDigits(list.length) },
    pick(
      `${list.length} new match(es) ready for download & processing`,
      `${fmtDigits(list.length)} بازی جدید آمادهٔ تأیید و پردازش`,
      locale
    )
  );
  const selectAllLabel = t('sync.discoverSelectAll', {}, pick('Select all', 'انتخاب همه', locale));
  const confirmLabel = busyNow
    ? t('sync.discoverUploading', {}, pick('Downloading & Queueing...', 'در حال دریافت و ارسال به صف...', locale))
    : t(
        'sync.discoverConfirmBtn',
        { count: fmtDigits(selectedCount) },
        pick(
          `Confirm & Process (${selectedCount})`,
          `تأیید و دریافت دمو از استیم (${fmtDigits(selectedCount)})`,
          locale
        )
      );

  const itemsHtml = list.map((item) => {
    const key = getDiscoveredMatchKey(item);
    const checked = selectedSet.has(key);
    const provLbl = formatProviderLabel(item.provider);
    const ms = item.matchSummary && typeof item.matchSummary === 'object' ? item.matchSummary : null;
    const mapRaw = ms?.map || ms?.mapName || '';
    const mapLabel = mapRaw ? formatMapLabel(mapRaw) : '';
    const dateRaw = ms?.date || ms?.finishedAt || '';
    const dateLabel = dateRaw ? fmtDate(dateRaw, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
    const scoreStr = ms?.score ? String(ms.score) : '';
    const sizeStr = formatBytesLabel(item.contentLength, locale);
    const primaryTitle = mapLabel
      ? `${mapLabel}${scoreStr ? ` · ${isFa ? fmtDigits(scoreStr) : scoreStr}` : ''}`
      : (item.provider === 'steam'
          ? pick('CS2 Steam Match', 'مسابقهٔ CS2 استیم', locale)
          : `${provLbl} Match`);
    const refText = item.shareCode || (item.matchId ? `#${item.matchId}` : key);

    return `<label class="autosync-discover__item${checked ? ' is-selected' : ''}" data-discovered-key="${esc(key)}">
      <input
        type="checkbox"
        class="autosync-discover__check"
        data-autosync-select-key="${esc(key)}"
        ${checked ? 'checked' : ''}
        ${busyNow ? 'disabled' : ''}
      >
      <div class="autosync-discover__info">
        <div class="autosync-discover__row">
          <span class="autosync-job__prov dir-ltr">${esc(provLbl)}</span>
          <strong class="autosync-discover__name">${esc(primaryTitle)}</strong>
          ${sizeStr ? `<span class="autosync-discover__size dir-ltr num">${esc(sizeStr)}</span>` : ''}
        </div>
        <div class="autosync-discover__meta">
          <span class="dir-ltr settings-sync-mono-sm">${esc(refText)}</span>
          ${dateLabel ? `<span> · ${esc(dateLabel)}</span>` : ''}
        </div>
      </div>
      <span class="status-label status-label--ok">${esc(t('sync.discoverReadyTag', {}, pick('Ready on CDN', 'آمادهٔ دریافت', locale)))}</span>
    </label>`;
  }).join('');

  return `<section class="autosync-discover autosync-discover--${esc(variant)}" aria-label="${esc(titleText)}" dir="${isFa ? 'rtl' : 'ltr'}">
    <div class="autosync-discover__head">
      <div class="autosync-discover__titles">
        <strong class="autosync-discover__title">${esc(titleText)}</strong>
        <label class="autosync-discover__select-all">
          <input type="checkbox" data-autosync-select-all${allSelected ? ' checked' : ''}${busyNow ? ' disabled' : ''}>
          <span>${esc(selectAllLabel)}</span>
        </label>
      </div>
      <button
        type="button"
        class="btn btn--primary btn--sm"
        data-sync-bar-action="confirm-selected"
        ${busyNow || selectedCount === 0 ? 'disabled' : ''}
      >${esc(confirmLabel)}</button>
    </div>
    <div class="autosync-discover__list">${itemsHtml}</div>
  </section>`;
}

export function renderAutoSyncJobsHtml(
  snap = getAutoSyncBarSnapshot(),
  { locale = getLocale(), providerFilter = '' } = {}
) {
  const filterKey = String(providerFilter || '').trim().toLowerCase();
  const jobs = (Array.isArray(snap?.jobs) ? snap.jobs : []).filter(
    (j) => !filterKey || String(j?.syncSource || '').trim().toLowerCase() === filterKey
  );
  const activeJobs = jobs.filter((j) => ACTIVE_JOB_STATUSES.has(String(j?.status || '')));
  const pendingArchiveJobs = jobs.filter(
    (j) =>
      j?.status === 'ready' &&
      j.syncStatus !== 'archived' &&
      !snap?.archivedJobIds?.has?.(j.jobId)
  );
  if (!activeJobs.length && !pendingArchiveJobs.length) return '';

  const pendingCount = pendingArchiveJobs.length;
  const pendingNeedsDriveCount = pendingArchiveJobs.filter((j) => snap?.readyNeedsDrive?.has?.(j.jobId)).length;
  const pendingArchivingCount = pendingArchiveJobs.filter((j) => snap?.archivingJobIds?.has?.(j.jobId)).length;
  const pendingTtlDays = Math.max(1, Number(snap?.pendingImports?.ttlDays || 7));
  const pendingHandoffHtml = pendingCount > 0
    ? `<div class="autosync-pending-handoff" role="status">
         <span class="autosync-pending-handoff__copy">${esc(
           pendingArchivingCount > 0
             ? t('sync.pendingTransferring', { count: fmtDigits(pendingArchivingCount) }, pick(`Transferring ${pendingArchivingCount} match(es) to Google Drive (CS2 Data)...`, `در حال انتقال بی‌کلیک ${fmtDigits(pendingArchivingCount)} بازی به گوگل درایو (CS2 Data)...`, locale))
             : pendingNeedsDriveCount > 0
               ? t('sync.pendingNeedsDrive', { count: fmtDigits(pendingCount), days: fmtDigits(pendingTtlDays) }, pick(`${pendingCount} synced match(es) ready in encrypted queue (${pendingTtlDays}d TTL). Connect Google Drive for zero-click transfer.`, `${fmtDigits(pendingCount)} بازی همگام‌شده در صف رمزنگاری‌شده (نگهداری ${fmtDigits(pendingTtlDays)} روزه) آمادهٔ انتقال بی‌کلیک به گوگل درایو است.`, locale))
               : t('sync.pendingQueuedReady', { count: fmtDigits(pendingCount) }, pick(`${pendingCount} match(es) ready for zero-click save to CS2 Data.`, `${fmtDigits(pendingCount)} بازی آمادهٔ انتقال خودکار به پوشهٔ CS2 Data است.`, locale))
         )}</span>
         ${pendingNeedsDriveCount > 0 ? `<button type="button" class="btn btn--ct btn--xs" data-sync-bar-action="connect-drive">${esc(t('sync.connectDriveBtn', {}, pick('Connect Drive', 'اتصال Drive', locale)))}</button>` : ''}
       </div>`
    : '';

  const jobsHtml = [...activeJobs, ...pendingArchiveJobs].slice(0, 4).map((job) => {
    const jid = String(job.jobId || '');
    const providerLabel = formatProviderLabel(job.syncSource);
    const pct = Math.max(0, Math.min(100, Math.round(Number(job.progress?.overallPct || (job.status === 'ready' ? 100 : 8)))));
    const isQueued = job.status === 'queued';
    const isReady = job.status === 'ready';
    const isArchiving = Boolean(snap.archivingJobIds?.has?.(jid));
    const needsDrive = Boolean(snap.readyNeedsDrive?.has?.(jid));
    const needsPick = Boolean(snap.readyNeedsPlayerPick?.has?.(jid));

    let detailText = String(job.progress?.detail || '').trim();
    if (!detailText) {
      if (isQueued) detailText = pick(`Waiting in queue${job.queuePosition ? ` (#${job.queuePosition})` : ''}...`, `در صف پردازش${job.queuePosition ? ` (نفر ${fmtDigits(job.queuePosition)})` : ''}...`, locale);
      else if (isArchiving) detailText = pick('Archiving to Google Drive (CS2 Data)...', 'در حال ذخیره در گوگل درایو (CS2 Data)...', locale);
      else if (needsDrive) detailText = pick('Ready — connect Google Drive to save.', 'آماده — برای ذخیره، گوگل درایو را متصل کنید.', locale);
      else if (needsPick) detailText = pick('Ready — select your player in Upload to save.', 'آماده — برای انتخاب نام بازیکن و ذخیره به صفحهٔ آپلود بروید.', locale);
      else detailText = pick('Processing demo...', 'در حال پردازش دمو...', locale);
    }

    const actionHtml = needsDrive
      ? `<button type="button" class="btn btn--ct btn--xs" data-sync-bar-action="connect-drive">${esc(pick('Connect Drive', 'اتصال Drive', locale))}</button>`
      : needsPick
        ? `<a class="btn btn--outline btn--xs" href="/upload?jobId=${encodeURIComponent(jid)}" data-nav-link>${esc(pick('Select Player', 'انتخاب بازیکن', locale))}</a>`
        : `<span class="autosync-job__pct dir-ltr num">${esc(fmtDigits(`${pct}%`))}</span>`;

    return `<div class="autosync-job${isReady ? ' is-ready' : ''}" data-sync-job-id="${esc(jid)}">
      <div class="autosync-job__head">
        <div class="autosync-job__title">
          <span class="autosync-job__prov dir-ltr">${esc(providerLabel)}</span>
          <span class="autosync-job__detail">${esc(detailText)}</span>
        </div>
        ${actionHtml}
      </div>
      <div class="autosync-job__track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
        <div class="autosync-job__fill" style="width:${pct}%"></div>
      </div>
    </div>`;
  }).join('');

  return `${pendingHandoffHtml}${jobsHtml ? `<div class="autosync-jobs">${jobsHtml}</div>` : ''}`;
}

export function renderAutoSyncBarHtml(snap = getAutoSyncBarSnapshot(), { locale = getLocale(), variant = 'dashboard' } = {}) {
  const isFa = locale === 'fa';
  const meta = snap?.syncMeta || {};
  const caps = snap?.capabilities || {};
  const steamReady = Boolean(meta.hasAuthCode || meta.hasShareCode);
  const faceitReady = Boolean(meta.faceitLinked);
  const rawSteamId64 = String(
    meta.steamId64 ||
    (typeof window !== 'undefined' ? window.CS2Firebase?.getState?.()?.profile?.steamId64 : '') ||
    getUserVault?.()?.steamId64 ||
    getState()?.steamProfile?.steamId64 ||
    ''
  ).trim();
  const hasSteamId64 = /^7656119[0-9]{10}$/.test(rawSteamId64);
  const hasAnyLinkedAccount = Boolean(steamReady || faceitReady || hasSteamId64);
  const configured = Boolean(meta.enabled && (steamReady || faceitReady));
  const serverMissingBoth = snap?.loaded && caps.steamApiConfigured === false && caps.faceitApiConfigured === false;
  const jobs = Array.isArray(snap?.jobs) ? snap.jobs : [];
  const activeJobs = jobs.filter((j) => ACTIVE_JOB_STATUSES.has(String(j?.status || '')));
  const pendingArchiveJobs = jobs.filter(
    (j) =>
      j?.status === 'ready' &&
      j.syncStatus !== 'archived' &&
      !snap?.archivedJobIds?.has?.(j.jobId)
  );
  const discoveredList = Array.isArray(snap?.discoveredMatches) ? snap.discoveredMatches : [];
  const expiredList = Array.isArray(snap?.expiredMatches) ? snap.expiredMatches : [];
  const errorList = Array.isArray(snap?.errors) ? snap.errors : [];
  const summary = snap?.summary || null;

  if (!snap?.loaded && !configured && !hasAnyLinkedAccount && !activeJobs.length) {
    return `<div class="autosync-bar autosync-bar--${esc(variant)} autosync-bar--loading" aria-busy="true">
      <div class="autosync-bar__main">
        <span class="autosync-bar__icon" aria-hidden="true">🔄</span>
        <span class="text-xs text-muted">${esc(pick('Checking Auto-Sync status...', 'در حال بررسی وضعیت همگام‌سازی خودکار...', locale))}</span>
      </div>
    </div>`;
  }

  const hasActiveOrPendingJobs = activeJobs.length > 0 || pendingArchiveJobs.length > 0;
  const hasAuthError = meta.lastSyncStatus === 'auth_error';
  const hasDiscoveredMatches = discoveredList.length > 0;
  const hasFeedback = Boolean(
    snap?.message ||
    summary ||
    errorList.length > 0 ||
    expiredList.length > 0 ||
    hasDiscoveredMatches ||
    snap?.discoverChecked ||
    meta.lastSyncStatus === 'error' ||
    serverMissingBoth
  );
  if (
    variant === 'dashboard' &&
    !configured &&
    hasAnyLinkedAccount &&
    !hasActiveOrPendingJobs &&
    !hasAuthError &&
    !hasFeedback &&
    !snap?.running &&
    !snap?.discovering
  ) {
    return '';
  }

  if (!configured && !hasAnyLinkedAccount && !hasActiveOrPendingJobs) {
    return `<section class="autosync-bar autosync-bar--${esc(variant)} autosync-bar--idle" aria-label="${esc(pick('Auto-Sync', 'همگام‌سازی خودکار', locale))}">
      <div class="autosync-bar__main">
        <span class="autosync-bar__icon" aria-hidden="true">🔄</span>
        <div class="autosync-bar__copy">
          <strong class="autosync-bar__title">${esc(pick('Auto-Sync Steam or FACEIT', 'همگام‌سازی خودکار Steam یا FACEIT', locale))}</strong>
          <span class="autosync-bar__sub">${esc(pick('Link either your Steam account or FACEIT account (one is enough) to pull new demos automatically.', 'کافی است یکی از حساب‌های استیم یا FACEIT خود را متصل کنید تا بازی‌های جدید خودکار دریافت شوند.', locale))}</span>
        </div>
      </div>
      <div class="autosync-bar__actions">
        <a class="btn btn--outline btn--sm" href="/settings?tab=sync" data-nav-link>${esc(pick('Setup Auto-Sync', 'راه‌اندازی همگام‌سازی', locale))}</a>
      </div>
    </section>`;
  }

  const providerTags = [];
  if (steamReady) {
    const steamWarn = meta.lastSyncStatus === 'auth_error';
    providerTags.push(
      `<span class="autosync-provider${steamWarn ? ' is-warn' : ' is-ok'}"><span class="autosync-dot" aria-hidden="true"></span>Steam</span>`
    );
  }
  if (faceitReady) {
    const nick = meta.faceitNickname ? ` · ${meta.faceitNickname}` : '';
    providerTags.push(
      `<span class="autosync-provider is-ok"><span class="autosync-dot" aria-hidden="true"></span><span class="dir-ltr">FACEIT${esc(nick)}</span></span>`
    );
  }

  const showLastTime = meta.lastSyncAt
    ? `<span class="autosync-meta-item">${esc(pick('Last check:', 'آخرین بررسی:', locale))} ${esc(fmtDate(meta.lastSyncAt, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }))}</span>`
    : '';

  const summaryHtml = summary
    ? `<div class="autosync-summary" role="status">
         <span class="autosync-stat"><b>${esc(fmtDigits(summary.discovered))}</b> ${esc(pick('discovered', 'کشف‌شده', locale))}</span>
         <span class="autosync-stat"><b>${esc(fmtDigits(summary.enqueued))}</b> ${esc(pick('queued', 'در صف پردازش', locale))}</span>
         ${summary.skippedDuplicates > 0 ? `<span class="autosync-stat"><b>${esc(fmtDigits(summary.skippedDuplicates))}</b> ${esc(pick('already synced', 'تکراری/ثبت‌شده', locale))}</span>` : ''}
         ${summary.deferred > 0 ? `<span class="autosync-stat"><b>${esc(fmtDigits(summary.deferred))}</b> ${esc(pick('deferred', 'در نوبت بعدی', locale))}</span>` : ''}
         ${summary.expiredCount > 0 ? `<span class="autosync-stat is-expired"><b>${esc(fmtDigits(summary.expiredCount))}</b> ${esc(pick('Demo Expired', 'دمو منقضی شده', locale))}</span>` : ''}
       </div>`
    : '';

  const msgToneCls = snap.tone === 'ok' ? 'is-ok' : snap.tone === 'danger' ? 'is-danger' : snap.tone === 'warn' ? 'is-warn' : '';
  const messageHtml = snap.message
    ? `<div class="autosync-feedback ${msgToneCls}" role="status">${esc(snap.message)}</div>`
    : '';

  const capNoticeHtml = serverMissingBoth
    ? `<div class="autosync-feedback is-warn" role="status">${esc(pick('Automatic provider polling is not enabled on this server yet.', 'دریافت خودکار از سرورهای استیم و FACEIT هنوز روی این سرور فعال نشده است.', locale))}</div>`
    : '';

  const authErrBannerHtml =
    meta.lastSyncStatus === 'auth_error'
      ? `<div class="autosync-feedback is-danger" role="alert">
           <span>${esc(pick('Steam Authentication Code was rejected. Update it to resume automatic syncing.', 'کد احراز هویت استیم رد شده است. برای ادامهٔ همگام‌سازی آن را در تنظیمات بروزرسانی کنید.', locale))}</span>
           <a href="/settings?tab=sync" data-nav-link>${esc(pick('Open Sync Settings', 'باز کردن تنظیمات', locale))}</a>
         </div>`
      : '';

  const jobsBlockHtml = renderAutoSyncJobsHtml(snap, { locale });

  const expiredHtml = expiredList.length
    ? `<div class="autosync-expired-list" role="status">
         ${expiredList.slice(0, 5).map((item) => {
           const info = summarizeExpiredItem(item, locale);
           return `<div class="autosync-expired-item">
             <span class="autosync-expired-badge">${esc(info.badge)}</span>
             <span class="autosync-expired-title dir-ltr">${esc(info.title)}</span>
             <span class="autosync-expired-note">${esc(info.note)}</span>
           </div>`;
         }).join('')}
       </div>`
    : '';

  const firstErrText = String(errorList[0]?.error || '').trim();
  const isDuplicateErrBanner = Boolean(firstErrText && String(snap.message || '').trim() === firstErrText);
  const errNoteHtml =
    errorList.length > 0 && meta.lastSyncStatus !== 'auth_error' && !isDuplicateErrBanner
      ? `<div class="autosync-feedback is-danger" role="alert">${esc(firstErrText || pick('Some matches could not be checked.', 'بررسی برخی بازی‌ها ناموفق بود.', locale))}</div>`
      : '';

  const busyNow = Boolean(snap.running || snap.discovering || snap.confirming);
  const btnText = snap.discovering || snap.running
    ? pick('Checking...', 'در حال بررسی...', locale)
    : pick('Check & Sync New Matches', 'بررسی و همگام‌سازی بازی‌های جدید', locale);
  const discoverPanelHtml = renderDiscoveredMatchesPanelHtml(snap, { locale, variant });

  return `<section class="autosync-bar autosync-bar--${esc(variant)}${busyNow ? ' is-busy' : ''}" aria-label="${esc(pick('Auto-Sync Controls', 'کنترل همگام‌سازی خودکار', locale))}" dir="${isFa ? 'rtl' : 'ltr'}">
    <div class="autosync-bar__top">
      <div class="autosync-bar__main">
        <span class="autosync-bar__icon${busyNow ? ' is-spinning' : ''}" aria-hidden="true">🔄</span>
        <div class="autosync-bar__copy">
          <div class="autosync-bar__title-row">
            <strong class="autosync-bar__title">${esc(pick('Auto-Sync', 'همگام‌سازی خودکار', locale))}</strong>
            <div class="autosync-providers">${providerTags.join('')}</div>
          </div>
          <div class="autosync-bar__meta">${showLastTime || esc(pick('Pulls new demos directly into CS2 Data.', 'دموهای جدید را مستقیم در پوشهٔ CS2 Data ذخیره می‌کند.', locale))}</div>
        </div>
      </div>
      <div class="autosync-bar__actions">
        <button type="button" class="btn btn--outline btn--sm" data-sync-bar-action="discover"${busyNow ? ' disabled' : ''}>${esc(btnText)}</button>
        <a class="btn btn--ghost btn--sm" href="/settings?tab=sync" data-nav-link title="${esc(pick('Manage Auto-Sync settings', 'تنظیمات همگام‌سازی خودکار', locale))}">${esc(pick('Manage', 'تنظیمات', locale))}</a>
      </div>
    </div>
    ${capNoticeHtml}
    ${authErrBannerHtml}
    ${messageHtml}
    ${summaryHtml}
    ${discoverPanelHtml}
    ${jobsBlockHtml}
    ${expiredHtml}
    ${errNoteHtml}
  </section>`;
}

export function mountAutoSyncBar(host, { variant = 'dashboard', onMatchesUpdated = null } = {}) {
  if (!host) return { destroy: () => {} };
  let destroyed = false;

  const paint = (snap = getAutoSyncBarSnapshot()) => {
    if (destroyed || !host) return;
    host.innerHTML = renderAutoSyncBarHtml(snap, { locale: getLocale(), variant });
  };

  const onClick = async (ev) => {
    const btn = ev.target?.closest?.('[data-sync-bar-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-sync-bar-action');
    if (action === 'discover') {
      await discoverAutoSyncMatches({ silent: false });
    } else if (action === 'discover-steam') {
      await discoverAutoSyncMatches({ providers: ['steam'], silent: false });
    } else if (action === 'confirm-selected') {
      await confirmSelectedAutoSyncMatches();
      if (typeof onMatchesUpdated === 'function') onMatchesUpdated();
    } else if (action === 'run') {
      await triggerManualAutoSync();
      if (typeof onMatchesUpdated === 'function') onMatchesUpdated();
    } else if (action === 'connect-drive') {
      try {
        await connectPersonalDrive(false);
        await processReadyJobs();
        if (typeof onMatchesUpdated === 'function') onMatchesUpdated();
      } catch (err) {
        toast(err?.message || pick('Could not connect Google Drive.', 'اتصال گوگل درایو ناموفق بود.'), 'danger');
      }
    }
  };

  const onChange = (ev) => {
    const target = ev.target;
    if (!target) return;
    if (target.matches?.('[data-autosync-select-all]')) {
      selectAllDiscoveredMatches(Boolean(target.checked));
      return;
    }
    if (target.matches?.('[data-autosync-select-key]')) {
      const key = target.getAttribute('data-autosync-select-key') || '';
      toggleDiscoveredMatchSelection(key, Boolean(target.checked));
    }
  };

  listeners.add(paint);
  host.addEventListener('click', onClick);
  host.addEventListener('change', onChange);
  ensureFirebaseSyncVaultListener();
  paint();

  if (isAuthenticated()) {
    const uid = getEffectiveUid();
    if (!sharedState.loaded || uid !== activeOwnerUid) {
      if (!hydratePromise) {
        hydratePromise = refreshAutoSyncStatus({ silent: sharedState.loaded }).finally(() => {
          hydratePromise = null;
        });
      }
    } else {
      schedulePolling();
    }
  }

  return {
    destroy: () => {
      destroyed = true;
      listeners.delete(paint);
      host.removeEventListener('click', onClick);
      host.removeEventListener('change', onChange);
      if (listeners.size === 0) {
        stopPolling();
      }
    },
  };
}
