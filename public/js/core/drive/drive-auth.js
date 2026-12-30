/* CS2 Coach Personal Google Drive (CS2 Data) Manager (v2.0)
 * Strictly holds Google Drive OAuth access tokens in volatile closure RAM (never in localStorage/sessionStorage),
 * schedules proactive background renewal, handles chunked resumable + server->Drive NDJSON uploads,
 * and requires user confirmation before destructive mutations or legacy migrations.
 */
import { get } from '../api.js';
import {
  getActivePlayer,
  getSession,
  getSessionToken,
  isAuthenticated,
  isVerifiedFirebaseSession,
  mustChangePassword,
  registerDriveAuthBridge,
} from '../auth.js';
import { setMatches, setPersonalLineups, setPersonalStrats, setPersonalSummary } from '../state.js';
import { getLocale, t, toast } from '../ui.js';

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const ROOT_FOLDER_NAME = 'CS2 Data';
export const INDEX_FILE_NAME = 'matches-index.json';
export const GOALS_FILE_NAME = 'goals.json';
export const TODOS_FILE_NAME = 'todos.json';
export const LINEUPS_FILE_NAME = 'lineups.json';
export const STRATS_FILE_NAME = 'strats.json';
export const INSIGHTS_CACHE_FILE_NAME = 'match-insights-cache.json';
export const INSIGHTS_ANALYZER_VERSION = '7.0.0';
export const SECRETS_VAULT_FILE_NAME = 'secrets-vault.enc.json';

export const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
export const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
export const CHUNK_SIZE = 4 * 1024 * 1024;
const TOKEN_EXPIRY_MARGIN_MS = 45_000;
export const PROACTIVE_RENEW_BEFORE_MS = 180_000;
const DRIVE_USER_HINT_PREFIX = 'cs2_drive_hint_';

// Strictly RAM-only Google OAuth token cache — never persisted to localStorage or sessionStorage.
export const tokenMem = {
  accessToken: '',
  expiresAt: 0,
  playerId: '',
};

export const authState = {
  initialized: false,
  cfg: null,
  personalDriveEnabled: false,
  connecting: false,
  silentRefreshing: false,
  silentAttempted: false,
  lastSilentAttemptAt: 0,
  user: null,
};

export const driveState = {
  rootFolderId: '',
  rootFolderName: '',
  savedRootFolderId: '',
  needsFolderLink: false,
  rootFolderMissing: false,
  folderConflictCleared: false,
  indexFileId: '',
  indexExists: false,
  indexData: null,
  goalsFileId: '',
  goalsData: null,
  todosFileId: '',
  todosData: null,
  lineupsFileId: '',
  lineupsData: null,
  stratsFileId: '',
  stratsData: null,
  loading: false,
  saving: false,
  error: '',
  errorCode: '',
  lastSyncedAt: '',
  summaryLoading: false,
  summarySaving: false,
  summaryEnabled: false,
  summaryUpdatedAt: '',
  serverSummary: null,
};

let refreshTimer = null;
let silentRefreshPromise = null;
export const drivePromises = {
  rootFolderPromise: null,
  loadIndexPromise: null,
  loadGoalsPromise: null,
  loadTodosPromise: null,
  loadLineupsPromise: null,
  loadStratsPromise: null,
  summaryStatusPromise: null,
  lifecycleBound: false,
};

export const driveRuntimeHooks = {
  ensureCs2DataRootFolder: null,
  loadMatchesIndex: null,
  saveMatchesIndex: null,
  createEmptyIndexObj: null,
  normalizeMatchesIndex: null,
};

export function registerDriveRuntimeHooks(partial = {}) {
  Object.assign(driveRuntimeHooks, partial);
}
let configPromise = null;
let gisPromise = null;
let pickerPromise = null;

const driveListeners = new Set();

export function subscribeDriveState(fn) {
  if (typeof fn !== 'function') return () => {};
  driveListeners.add(fn);
  return () => driveListeners.delete(fn);
}

export function notifyDriveListeners() {
  const snap = getDriveState();
  for (const cb of driveListeners) {
    try {
      cb(snap);
    } catch {}
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof window.CustomEvent === 'function') {
    try {
      window.dispatchEvent(new window.CustomEvent('cs2:drive-state-changed', { detail: snap }));
    } catch {}
  }
}

export function clearProactiveRefreshTimer() {
  if (refreshTimer) {
    clearTimeout(refreshTimer);
    refreshTimer = null;
  }
}

// Stores only non-secret login hint metadata (email & displayName) for seamless GIS silent renewal.
function saveUserHint(userInfo, playerId) {
  const pid = String(playerId || '').trim();
  if (!pid || typeof localStorage === 'undefined') return;
  try {
    if (userInfo && userInfo.email) {
      localStorage.setItem(
        `${DRIVE_USER_HINT_PREFIX}${pid}`,
        JSON.stringify({
          email: String(userInfo.email).trim(),
          displayName: String(userInfo.displayName || '').trim(),
        })
      );
    } else {
      localStorage.removeItem(`${DRIVE_USER_HINT_PREFIX}${pid}`);
    }
  } catch {}
}

function loadUserHint(playerId) {
  const pid = String(playerId || '').trim();
  if (!pid || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${DRIVE_USER_HINT_PREFIX}${pid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.email) return null;
    return {
      email: String(parsed.email).trim(),
      displayName: String(parsed.displayName || '').trim(),
    };
  } catch {
    return null;
  }
}

function scheduleSilentRefresh() {
  clearProactiveRefreshTimer();
  if (!tokenMem.accessToken || !tokenMem.expiresAt || !authState.user?.email) return;
  const remaining = tokenMem.expiresAt - Date.now();
  if (remaining <= TOKEN_EXPIRY_MARGIN_MS) return;
  const msUntilRenew = Math.max(30_000, Math.min(3_600_000, remaining - PROACTIVE_RENEW_BEFORE_MS));
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    const player = getActivePlayer();
    if (!player || player.mustChangePassword || !authState.user?.email) return;
    void tryRefreshDriveTokenSilent(authState.user.email, { forceRenew: true, allowPopup: false }).catch(() => false);
  }, msUntilRenew);
}

export function getDriveAccessToken(firebaseApi = typeof window !== 'undefined' ? window.CS2Firebase : null) {
  const currentPid = String(getActivePlayer()?.id || '');
  if (tokenMem.accessToken) {
    if (tokenMem.playerId && currentPid && tokenMem.playerId !== currentPid) {
      return '';
    }
    if (tokenMem.expiresAt && Date.now() >= tokenMem.expiresAt - TOKEN_EXPIRY_MARGIN_MS) {
      return '';
    }
    return tokenMem.accessToken;
  }
  const session = getSession();
  if (session.authType === 'firebase' && typeof firebaseApi?.getDriveAccessToken === 'function') {
    return firebaseApi.getDriveAccessToken() || '';
  }
  return '';
}

export function setDriveAccessToken({
  token = '',
  expiresInSec = 3300,
  email = '',
  displayName = '',
  playerId = '',
  saveHint = true,
} = {}) {
  const cleanToken = String(token || '').trim();
  const currentPid = String(getActivePlayer()?.id || '').trim();
  const targetPid = String(playerId || currentPid).trim();
  if (!cleanToken || !targetPid || (currentPid && currentPid !== targetPid)) {
    return false;
  }
  const ttlSec = Math.max(60, Number(expiresInSec) || 3300);
  tokenMem.accessToken = cleanToken;
  tokenMem.expiresAt = Date.now() + ttlSec * 1000;
  tokenMem.playerId = targetPid;
  authState.silentAttempted = false;
  authState.silentRefreshing = false;

  const sessionUser = getSession().user;
  if (email || displayName || !authState.user) {
    authState.user = {
      email: String(email || authState.user?.email || sessionUser?.email || '').trim(),
      displayName: String(displayName || authState.user?.displayName || sessionUser?.displayName || '').trim(),
    };
  }
  if (saveHint && authState.user?.email) {
    saveUserHint(authState.user, targetPid);
  }
  scheduleSilentRefresh();
  notifyDriveListeners();
  return true;
}

export function clearDriveSession({ clearPlayer = true, clearUser = true, targetPlayerId = '' } = {}) {
  clearProactiveRefreshTimer();
  tokenMem.accessToken = '';
  tokenMem.expiresAt = 0;
  authState.silentRefreshing = false;
  if (clearUser) {
    const pidToClear = String(targetPlayerId || tokenMem.playerId || getActivePlayer()?.id || '').trim();
    authState.user = null;
    if (pidToClear) saveUserHint(null, pidToClear);
  }
  if (clearPlayer) {
    tokenMem.playerId = '';
    authState.silentAttempted = false;
    authState.lastSilentAttemptAt = 0;
  }
  if (typeof window !== 'undefined' && typeof window.CS2Firebase?.clearDriveAccessToken === 'function') {
    try {
      window.CS2Firebase.clearDriveAccessToken();
    } catch {}
  }
  notifyDriveListeners();
}

export function resetDriveCache() {
  drivePromises.rootFolderPromise = null;
  drivePromises.loadIndexPromise = null;
  drivePromises.loadGoalsPromise = null;
  drivePromises.loadTodosPromise = null;
  drivePromises.loadLineupsPromise = null;
  drivePromises.loadStratsPromise = null;
  drivePromises.summaryStatusPromise = null;
  driveState.rootFolderId = '';
  driveState.rootFolderName = '';
  driveState.savedRootFolderId = '';
  driveState.needsFolderLink = false;
  driveState.rootFolderMissing = false;
  driveState.folderConflictCleared = false;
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
  driveState.loading = false;
  driveState.saving = false;
  driveState.error = '';
  driveState.errorCode = '';
  driveState.lastSyncedAt = '';
  driveState.summaryLoading = false;
  driveState.summarySaving = false;
  driveState.summaryEnabled = false;
  driveState.summaryUpdatedAt = '';
  driveState.serverSummary = null;
  setMatches([]);
  setPersonalLineups([]);
  setPersonalStrats([]);
  setPersonalSummary({ enabled: false, updatedAt: '', summary: null });
  notifyDriveListeners();
}

export function getDriveAuthState() {
  const session = getSession();
  const hasGis = typeof window !== 'undefined' && Boolean(window.google?.accounts?.oauth2?.initTokenClient);
  const hasFbDrive = typeof window !== 'undefined' && Boolean(window.CS2Firebase?.requestDriveAccessWithFirebase);
  return {
    hasToken: Boolean(getDriveAccessToken()),
    hasSignedInUser: Boolean(authState.user?.email || (session.authType === 'firebase' && session.user?.email)),
    email: authState.user?.email || (session.authType === 'firebase' ? session.user?.email || '' : ''),
    displayName: authState.user?.displayName || (session.authType === 'firebase' ? session.user?.displayName || '' : ''),
    playerId: tokenMem.playerId || '',
    connecting: Boolean(authState.connecting),
    silentRefreshing: Boolean(authState.silentRefreshing),
    initialized: Boolean(authState.initialized),
    silentAttempted: Boolean(authState.silentAttempted),
    personalDriveEnabled: Boolean(authState.personalDriveEnabled || hasFbDrive),
    legacyMigrationAvailable: Boolean(
      String(authState.cfg?.oAuthClientId || '').trim() &&
        String(authState.cfg?.personalDriveOAuthClientId || '').trim() &&
        String(authState.cfg?.oAuthClientId || '').trim() !==
          String(authState.cfg?.personalDriveOAuthClientId || '').trim() &&
        hasGis
    ),
  };
}

export function getDriveState() {
  return {
    ...driveState,
    matches: Array.isArray(driveState.indexData?.matches) ? driveState.indexData.matches : [],
    auth: getDriveAuthState(),
  };
}

export function loadGisScript() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return Promise.resolve(false);
  if (window.google?.accounts?.oauth2?.initTokenClient) return Promise.resolve(true);
  if (!gisPromise) {
    gisPromise = new Promise((resolve) => {
      const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
      if (existing) {
        const done = () => resolve(Boolean(window.google?.accounts?.oauth2?.initTokenClient));
        existing.addEventListener('load', done, { once: true });
        existing.addEventListener('error', () => resolve(false), { once: true });
        setTimeout(done, 4500);
        return;
      }
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.defer = true;
      s.onload = () => resolve(Boolean(window.google?.accounts?.oauth2?.initTokenClient));
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
      setTimeout(() => resolve(Boolean(window.google?.accounts?.oauth2?.initTokenClient)), 4500);
    }).then((ok) => {
      if (!ok) gisPromise = null;
      return ok;
    });
  }
  return gisPromise;
}

export function ensureDriveConfigSync() {
  if (authState.initialized && authState.cfg) return authState.cfg;
  if (typeof window !== 'undefined' && window.__CS2_FIREBASE_CONFIG__) {
    const cfg = window.__CS2_FIREBASE_CONFIG__;
    authState.cfg = cfg;
    const hasFb = Boolean(window.CS2Firebase?.requestDriveAccessWithFirebase);
    authState.personalDriveEnabled = Boolean(cfg?.personalDriveOAuthClientId || cfg?.oAuthClientId || hasFb);
    authState.initialized = true;
    if (cfg?.personalDriveOAuthClientId || cfg?.oAuthClientId) {
      void loadGisScript();
    }
    return cfg;
  }
  return null;
}

export function initDriveConfig() {
  const syncCfg = ensureDriveConfigSync();
  if (syncCfg) {
    if (!configPromise) configPromise = Promise.resolve(syncCfg);
    return configPromise;
  }
  if (configPromise) return configPromise;
  configPromise = get('/api/firebase-config', { skipAuth: true })
    .then((cfg) => {
      authState.cfg = cfg || {};
      const hasFb = typeof window !== 'undefined' && Boolean(window.CS2Firebase?.requestDriveAccessWithFirebase);
      authState.personalDriveEnabled = Boolean(cfg?.personalDriveOAuthClientId || cfg?.oAuthClientId || hasFb);
      authState.initialized = true;
      if (cfg?.personalDriveOAuthClientId || cfg?.oAuthClientId) {
        void loadGisScript();
      }
      notifyDriveListeners();
      return cfg;
    })
    .catch((err) => {
      authState.initialized = true;
      console.warn('Drive config could not be loaded:', err);
      notifyDriveListeners();
      return null;
    });
  return configPromise;
}

function requestDriveTokenResponse(clientId, { prompt = '', hint = '', timeoutMs = 0 } = {}) {
  const oauth2 = typeof window !== 'undefined' ? window.google?.accounts?.oauth2 : null;
  if (!oauth2?.initTokenClient || !clientId) {
    return Promise.reject(new Error(t('drive.authNotReadyRefresh', {}, 'Google Identity is still loading.')));
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    let timerId = null;
    const finish = (fn, val) => {
      if (settled) return;
      settled = true;
      if (timerId) clearTimeout(timerId);
      fn(val);
    };
    if (timeoutMs > 0) {
      timerId = setTimeout(() => {
        const err = new Error(t('drive.authTimeout', {}, 'Authorization timed out.'));
        err.type = 'timeout';
        finish(reject, err);
      }, timeoutMs);
    }
    try {
      const client = oauth2.initTokenClient({
        client_id: clientId,
        scope: `openid email profile ${DRIVE_SCOPE}`,
        include_granted_scopes: true,
        hint,
        callback: (resp) => {
          if (resp?.access_token) {
            const expiresInSec = Math.max(60, Number(resp.expires_in) || 3600);
            finish(resolve, { token: resp.access_token, expiresInSec });
          } else {
            const e = new Error(resp?.error_description || resp?.error || t('drive.noTokenReceived', {}, 'No token returned.'));
            e.type = resp?.error || 'token_missing';
            finish(reject, e);
          }
        },
        error_callback: (error) => {
          const e = new Error(error?.message || t('drive.popupOpenFailed', {}, 'Failed to open Google popup.'));
          e.type = error?.type || 'oauth_error';
          finish(reject, e);
        },
      });
      client.requestAccessToken(prompt ? { prompt } : {});
    } catch (err) {
      finish(reject, err);
    }
  });
}

export async function verifyDriveTokenAccess(token) {
  if (!token) return { ok: false, reason: 'missing' };
  try {
    const [driveRes, profileRes] = await Promise.all([
      fetch(`${DRIVE_API_BASE}/files?pageSize=1&fields=files(id)`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
      fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${token}` },
      }),
    ]);
    const profile = profileRes.ok ? await profileRes.json().catch(() => null) : null;
    if (driveRes.ok) {
      return {
        ok: true,
        email: profile?.email || '',
        displayName: profile?.name || '',
      };
    }
    const errJson = await driveRes.json().catch(() => null);
    const errMsg = errJson?.error?.message || '';
    const errReason = errJson?.error?.errors?.[0]?.reason || '';
    if (driveRes.status === 403 && /insufficient/i.test(`${errReason} ${errMsg}`)) {
      return { ok: false, reason: 'scope_missing' };
    }
    return { ok: false, reason: driveRes.status === 401 ? 'expired' : 'error', message: errMsg };
  } catch {
    return { ok: false, reason: 'network' };
  }
}

export async function tryRefreshDriveTokenSilent(emailHint = '', { forceRenew = false, allowPopup = false } = {}) {
  const existing = getDriveAccessToken();
  if (existing && !forceRenew) return true;
  const session = getSession();
  if (!forceRenew && session.authType === 'firebase' && window.CS2Firebase?.getDriveAccessToken) {
    const fbTok = String(window.CS2Firebase.getDriveAccessToken() || '').trim();
    if (fbTok) {
      setDriveAccessToken({
        token: fbTok,
        expiresInSec: 3300,
        email: session.user?.email || '',
        displayName: session.user?.displayName || '',
        playerId: String(getActivePlayer()?.id || ''),
        saveHint: true,
      });
      return true;
    }
  }
  const player = getActivePlayer();
  if (!player || player.mustChangePassword) return false;

  const targetPlayerId = String(player.id || '');
  if (!authState.user?.email && targetPlayerId) {
    const savedHint = loadUserHint(targetPlayerId);
    if (savedHint) {
      authState.user = savedHint;
      tokenMem.playerId = targetPlayerId;
    } else if (session.authType === 'firebase' && session.user?.email) {
      authState.user = { email: session.user.email, displayName: session.user.displayName || '' };
      tokenMem.playerId = targetPlayerId;
    }
  }

  // GIS initTokenClient({ prompt: 'none' }) still opens a browser popup window (`display=popup`).
  // Never call it automatically outside an explicit user gesture or browsers block it and log GSI_LOGGER errors.
  if (!allowPopup) {
    return Boolean(getDriveAccessToken());
  }

  ensureDriveConfigSync();
  if (!authState.initialized) await initDriveConfig();
  if (!window.google?.accounts?.oauth2?.initTokenClient) await loadGisScript();
  if (!authState.initialized || !window.google?.accounts?.oauth2?.initTokenClient) return false;

  const clientId = String(authState.cfg?.personalDriveOAuthClientId || authState.cfg?.oAuthClientId || '').trim();
  const hint = String(emailHint || authState.user?.email || '').trim();
  if (!clientId || !hint) return false;
  if (silentRefreshPromise) return silentRefreshPromise;

  silentRefreshPromise = (async () => {
    authState.silentAttempted = true;
    authState.silentRefreshing = true;
    authState.lastSilentAttemptAt = Date.now();
    notifyDriveListeners();
    try {
      const res = await requestDriveTokenResponse(clientId, {
        prompt: 'none',
        hint,
        timeoutMs: 12_000,
      });
      if (String(getActivePlayer()?.id || '') !== targetPlayerId) return false;
      tokenMem.accessToken = res.token;
      tokenMem.expiresAt = Date.now() + res.expiresInSec * 1000;
      tokenMem.playerId = targetPlayerId;
      authState.silentAttempted = false;
      authState.silentRefreshing = false;
      scheduleSilentRefresh();
      notifyDriveListeners();
      return true;
    } catch {
      if (!forceRenew) {
        tokenMem.accessToken = '';
        tokenMem.expiresAt = 0;
      }
      authState.silentRefreshing = false;
      notifyDriveListeners();
      return Boolean(getDriveAccessToken());
    } finally {
      authState.silentRefreshing = false;
      silentRefreshPromise = null;
    }
  })();

  return silentRefreshPromise;
}

export async function syncPersonalDriveHint({ autoRefresh = false } = {}) {
  const player = getActivePlayer();
  const currentPid = String(player?.id || '').trim();
  if (!currentPid) {
    clearDriveSession({ clearPlayer: true, clearUser: false });
    authState.user = null;
    notifyDriveListeners();
    return false;
  }
  if (tokenMem.playerId && tokenMem.playerId !== currentPid) {
    clearDriveSession({ clearPlayer: true, clearUser: false });
  }
  const session = getSession();
  const saved = loadUserHint(currentPid);
  if (saved) {
    authState.user = saved;
    tokenMem.playerId = currentPid;
  } else if (session.authType === 'firebase' && session.user?.email) {
    authState.user = { email: session.user.email, displayName: session.user.displayName || '' };
    tokenMem.playerId = currentPid;
  } else if (!tokenMem.accessToken || tokenMem.playerId !== currentPid) {
    authState.user = null;
    tokenMem.playerId = currentPid;
  }
  notifyDriveListeners();

  if (autoRefresh && player && !player.mustChangePassword && !getDriveAccessToken() && authState.user?.email) {
    return tryRefreshDriveTokenSilent(authState.user.email).catch(() => false);
  }
  return Boolean(getDriveAccessToken());
}

export async function connectPersonalDrive(switchAccount = false) {
  if (authState.connecting) return false;
  const player = getActivePlayer();
  if (!player || player.mustChangePassword) {
    toast(t('drive.loginFirstToast', {}, 'Please sign in first.'), 'danger');
    return false;
  }

  ensureDriveConfigSync();
  const session = getSession();
  if (!authState.initialized) await initDriveConfig();

  const cfg = authState.cfg || {};
  const fbOAuthClientId = String(cfg.oAuthClientId || '').trim();
  const gisClientId = String(cfg.personalDriveOAuthClientId || cfg.oAuthClientId || '').trim();
  const hasDedicatedPublishedDriveClient = Boolean(
    gisClientId && fbOAuthClientId && gisClientId !== fbOAuthClientId
  );

  if (!window.google?.accounts?.oauth2?.initTokenClient && (hasDedicatedPublishedDriveClient || session.authType !== 'firebase')) {
    await loadGisScript();
  }

  const canUseGis = Boolean(gisClientId && window.google?.accounts?.oauth2?.initTokenClient);
  const canUseFb = Boolean(
    !hasDedicatedPublishedDriveClient &&
      session.authType === 'firebase' &&
      typeof window.CS2Firebase?.requestDriveAccessWithFirebase === 'function'
  );

  if (!canUseFb && !canUseGis) {
    toast(t('drive.authNotReadyWait', {}, 'Google Drive authorization is still loading.'), 'danger');
    return false;
  }

  const currentPid = String(player.id || '');
  authState.connecting = true;
  notifyDriveListeners();

  try {
    let token = '';
    let expiresInSec = 3300;
    if (hasDedicatedPublishedDriveClient && canUseGis) {
      const res = await requestDriveTokenResponse(gisClientId, {
        prompt: switchAccount ? 'select_account' : '',
        hint: switchAccount ? '' : authState.user?.email || session.user?.email || '',
        timeoutMs: 120_000,
      });
      token = res.token;
      expiresInSec = res.expiresInSec;
    } else if (canUseFb) {
      const fbDrive = await window.CS2Firebase.requestDriveAccessWithFirebase({
        switchAccount,
        locale: getLocale(),
      });
      if (fbDrive?.redirecting) {
        return true;
      }
      token = String(fbDrive?.driveAccessToken || '').trim();
      expiresInSec = fbDrive?.driveExpiresInSec || 3300;
    }
    if (!token) {
      if (!authState.initialized) await initDriveConfig();
      if (!window.google?.accounts?.oauth2?.initTokenClient) await loadGisScript();
      const lateGisClientId = String(authState.cfg?.personalDriveOAuthClientId || authState.cfg?.oAuthClientId || '').trim();
      if (lateGisClientId && window.google?.accounts?.oauth2?.initTokenClient) {
        const res = await requestDriveTokenResponse(lateGisClientId, {
          prompt: switchAccount ? 'select_account' : '',
          hint: switchAccount ? '' : authState.user?.email || session.user?.email || '',
          timeoutMs: 120_000,
        });
        token = res.token;
        expiresInSec = res.expiresInSec;
      }
    }

    const check = await verifyDriveTokenAccess(token);
    if (!check.ok) {
      throw new Error(
        check.reason === 'scope_missing'
          ? t('drive.scopeNotGranted', {}, 'Google Drive file permission was not granted.')
          : check.message || t('drive.validateFailed', {}, 'Failed to verify Google Drive token.')
      );
    }
    if (String(getActivePlayer()?.id || '') !== currentPid) {
      throw new Error(t('drive.playerChangedErr', {}, 'Active account changed during authorization.'));
    }

    if (switchAccount) resetDriveCache();

    setDriveAccessToken({
      token,
      expiresInSec,
      email: check.email || authState.user?.email || session.user?.email || '',
      displayName: check.displayName || authState.user?.displayName || session.user?.displayName || '',
      playerId: currentPid,
      saveHint: true,
    });

    const resolvedRootId = await (driveRuntimeHooks.ensureCs2DataRootFolder ? driveRuntimeHooks.ensureCs2DataRootFolder({ forceVerify: true, createIfMissing: true }) : Promise.resolve("")).catch(() => '');
    await (driveRuntimeHooks.loadMatchesIndex ? driveRuntimeHooks.loadMatchesIndex({ forceReload: true, createIfMissing: true }) : Promise.resolve()).catch(() => {});
    if (session.authType === 'firebase' && typeof window.CS2Firebase?.updateUserProfile === 'function') {
      const profilePatch = { driveFolderLinked: true };
      if (resolvedRootId) profilePatch.driveRootFolderId = resolvedRootId;
      void window.CS2Firebase.updateUserProfile(profilePatch).catch(() => {});
    }

    const emailSuffix = authState.user?.email ? ` (${authState.user.email})` : '';
    toast(t('drive.connectedToast', { email: emailSuffix }, 'Google Drive connected.'), 'ok');
    return true;
  } catch (err) {
    const code = String(err?.code || '');
    const msg =
      err?.type === 'popup_closed' || code === 'auth/popup-closed-by-user'
        ? t('drive.popupClosed', {}, 'Google popup was closed.')
        : err?.type === 'popup_failed_to_open' || code === 'auth/popup-blocked'
          ? t('drive.popupBlocked', {}, 'Browser blocked popup.')
          : err?.type === 'timeout'
            ? t('drive.loginTimeout', {}, 'Authorization timed out.')
            : err?.message || t('drive.connectErrorFallback', {}, 'Failed to connect Google Drive.');
    toast(msg, 'danger');
    return false;
  } finally {
    authState.connecting = false;
    notifyDriveListeners();
  }
}

export async function disconnectPersonalDrive({ silent = false, targetPlayerId = '' } = {}) {
  const pid = String(targetPlayerId || tokenMem.playerId || getActivePlayer()?.id || '').trim();
  clearDriveSession({ clearPlayer: true, clearUser: true, targetPlayerId: pid });
  resetDriveCache();
  if (!silent) {
    toast(t('drive.disconnectedToast', {}, 'Google Drive disconnected.'), 'info');
  }
}

export function requestLegacyDriveAccessToken() {
  const legacyClientId = String(authState.cfg?.oAuthClientId || '').trim();
  const newClientId = String(authState.cfg?.personalDriveOAuthClientId || '').trim();
  if (!authState.initialized || !window.google?.accounts?.oauth2?.initTokenClient) {
    return Promise.reject(new Error(t('drive.authNotReadyWait', {}, 'Google Identity not ready.')));
  }
  if (!legacyClientId || !newClientId || legacyClientId === newClientId) {
    return Promise.reject(new Error(t('drive.oauthConfigInvalid', {}, 'Legacy OAuth configuration unavailable.')));
  }
  return requestDriveTokenResponse(legacyClientId, { prompt: 'select_account consent' }).then(async ({ token }) => {
    const check = await verifyDriveTokenAccess(token);
    if (!check.ok) throw new Error(check.message || t('drive.legacyReadDenied', {}, 'Legacy Drive access denied.'));
    return { token, email: String(check.email || '').trim().toLowerCase() };
  });
}

export function requireActivePlayerSession() {
  if (!isAuthenticated()) {
    const err = new Error(t('drive.errAuthRequired', {}, 'Sign-in is required.'));
    err.code = 'PLAYER_AUTH_REQUIRED';
    throw err;
  }
  if (mustChangePassword()) {
    const err = new Error(t('drive.errPwRequired', {}, 'Password change is required first.'));
    err.code = 'PLAYER_PASSWORD_CHANGE_REQUIRED';
    throw err;
  }
}

export async function resolveDriveToken({ interactive = false } = {}) {
  if (!isAuthenticated()) {
    const err = new Error(t('drive.errLoginRequired', {}, 'Sign-in is required.'));
    err.code = 'PLAYER_AUTH_REQUIRED';
    throw err;
  }
  const activePid = String(getActivePlayer()?.id || '');
  if (tokenMem.playerId && tokenMem.playerId !== activePid) {
    clearDriveSession({ clearPlayer: true, clearUser: false });
    resetDriveCache();
  }
  let tok = getDriveAccessToken();
  if (tok) return tok;

  const st = getDriveAuthState();
  if (st.hasSignedInUser && !interactive) {
    await tryRefreshDriveTokenSilent(st.email || '', { allowPopup: false }).catch(() => false);
    tok = getDriveAccessToken();
    if (tok) return tok;
  }
  if (interactive) {
    const ok = await connectPersonalDrive(false);
    if (ok) {
      tok = getDriveAccessToken();
      if (tok) return tok;
    }
  }
  const err = new Error(t('drive.errConnectPrompt', {}, 'Connect Google Drive to continue.'));
  err.code = 'DRIVE_AUTH_REQUIRED';
  throw err;
}

