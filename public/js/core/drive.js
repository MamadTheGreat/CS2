/* CS2 Coach Personal Google Drive (CS2 Data) Manager (v2.0)
 * Strictly holds Google Drive OAuth access tokens in volatile closure RAM (never in localStorage/sessionStorage),
 * schedules proactive background renewal, handles chunked resumable + server->Drive NDJSON uploads,
 * and requires user confirmation before destructive mutations or legacy migrations.
 */
import { get, post, rpc } from './api.js';
import {
  getActivePlayer,
  getSession,
  getSessionToken,
  isAuthenticated,
  isVerifiedFirebaseSession,
  mustChangePassword,
  registerDriveAuthBridge,
} from './auth.js';
import { setMatches, setPersonalSummary, setQuota } from './state.js';
import { getLocale, showConfirmModal, t, toast } from './ui.js';

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const ROOT_FOLDER_NAME = 'CS2 Data';
export const INDEX_FILE_NAME = 'matches-index.json';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const CHUNK_SIZE = 4 * 1024 * 1024;
const TOKEN_EXPIRY_MARGIN_MS = 45_000;
const PROACTIVE_RENEW_BEFORE_MS = 180_000;
const DRIVE_USER_HINT_PREFIX = 'cs2_drive_hint_';

// Strictly RAM-only Google OAuth token cache — never persisted to localStorage or sessionStorage.
const tokenMem = {
  accessToken: '',
  expiresAt: 0,
  playerId: '',
};

const authState = {
  initialized: false,
  cfg: null,
  personalDriveEnabled: false,
  connecting: false,
  silentRefreshing: false,
  silentAttempted: false,
  lastSilentAttemptAt: 0,
  user: null,
};

const driveState = {
  rootFolderId: '',
  savedRootFolderId: '',
  needsFolderLink: false,
  rootFolderMissing: false,
  indexFileId: '',
  indexExists: false,
  indexData: null,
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
let rootFolderPromise = null;
let loadIndexPromise = null;
let summaryStatusPromise = null;
let configPromise = null;
let gisPromise = null;
let pickerPromise = null;
let lifecycleBound = false;

const driveListeners = new Set();

export function subscribeDriveState(fn) {
  if (typeof fn !== 'function') return () => {};
  driveListeners.add(fn);
  return () => driveListeners.delete(fn);
}

function notifyDriveListeners() {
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

function clearProactiveRefreshTimer() {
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
    void tryRefreshDriveTokenSilent(authState.user.email, { forceRenew: true }).catch(() => false);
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
  rootFolderPromise = null;
  loadIndexPromise = null;
  summaryStatusPromise = null;
  driveState.rootFolderId = '';
  driveState.savedRootFolderId = '';
  driveState.needsFolderLink = false;
  driveState.rootFolderMissing = false;
  driveState.indexFileId = '';
  driveState.indexExists = false;
  driveState.indexData = null;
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

function loadGisScript() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return Promise.resolve(false);
  if (window.google?.accounts?.oauth2) return Promise.resolve(true);
  if (!gisPromise) {
    gisPromise = new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.defer = true;
      s.onload = () => resolve(Boolean(window.google?.accounts?.oauth2));
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
      setTimeout(() => resolve(Boolean(window.google?.accounts?.oauth2)), 4500);
    });
  }
  return gisPromise;
}

function ensureDriveConfigSync() {
  if (authState.initialized && authState.cfg) return authState.cfg;
  if (typeof window !== 'undefined' && window.__CS2_FIREBASE_CONFIG__) {
    const cfg = window.__CS2_FIREBASE_CONFIG__;
    authState.cfg = cfg;
    const hasFb = Boolean(window.CS2Firebase?.requestDriveAccessWithFirebase);
    authState.personalDriveEnabled = Boolean(cfg?.personalDriveOAuthClientId || cfg?.oAuthClientId || hasFb);
    authState.initialized = true;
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
        scope: `openid email ${DRIVE_SCOPE}`,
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

export async function tryRefreshDriveTokenSilent(emailHint = '', { forceRenew = false } = {}) {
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

  ensureDriveConfigSync();
  if (!authState.initialized) await initDriveConfig();
  if (!window.google?.accounts?.oauth2?.initTokenClient) await loadGisScript();
  if (!authState.initialized || !window.google?.accounts?.oauth2?.initTokenClient) return false;

  const clientId = String(authState.cfg?.personalDriveOAuthClientId || authState.cfg?.oAuthClientId || '').trim();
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
  const canUseFb = Boolean(
    session.authType === 'firebase' && typeof window.CS2Firebase?.requestDriveAccessWithFirebase === 'function'
  );
  // Only await config/GIS when Firebase Drive auth isn't ready yet so mobile popup/redirect gesture stays synchronous!
  if (!canUseFb) {
    if (!authState.initialized) await initDriveConfig();
    if (!window.google?.accounts?.oauth2?.initTokenClient) await loadGisScript();
  }

  const cfg = authState.cfg || {};
  const gisClientId = String(cfg.personalDriveOAuthClientId || cfg.oAuthClientId || '').trim();
  const canUseGis = Boolean(gisClientId && window.google?.accounts?.oauth2?.initTokenClient);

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
    if (canUseFb) {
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

    const resolvedRootId = await ensureCs2DataRootFolder({ forceVerify: true, createIfMissing: true }).catch(() => '');
    await loadMatchesIndex({ forceReload: true, createIfMissing: true }).catch(() => {});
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

function requireActivePlayerSession() {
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
  if (st.hasSignedInUser) {
    await tryRefreshDriveTokenSilent(st.email || '').catch(() => false);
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

function driveQueryEscape(val) {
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

async function driveFetch(pathOrUrl, opts = {}, retried = false) {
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

async function driveMultipartUpload({ fileId = '', metadata = {}, blobOrText, contentType = 'application/json' }, retried = false) {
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

async function driveResumableUpload({ metadata = {}, blob, contentType = 'application/json', onProgress = null }, retried = false) {
  const tok = await resolveDriveToken({ interactive: false });
  const totalSize = Number(blob?.size || 0);
  if (!totalSize) {
    return driveMultipartUpload({ metadata, blobOrText: blob, contentType }, retried);
  }
  const initRes = await fetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=resumable&fields=id,name,size,modifiedTime,parents,trashed`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tok}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': contentType,
        'X-Upload-Content-Length': String(totalSize),
      },
      body: JSON.stringify(metadata),
    }
  );

  if (initRes.status === 401) {
    clearDriveSession({ clearPlayer: false, clearUser: false });
    if (!retried) {
      const ok = await tryRefreshDriveTokenSilent().catch(() => false);
      if (ok && getDriveAccessToken()) {
        return driveResumableUpload({ metadata, blob, contentType, onProgress }, true);
      }
    }
    const err = new Error(t('drive.errSessionExpiredShort', {}, 'Drive token expired.'));
    err.code = 'DRIVE_AUTH_REQUIRED';
    err.httpStatus = 401;
    throw err;
  }
  if (!initRes.ok) {
    const info = await parseDriveError(initRes);
    throw new Error(info.msg);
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
    throw err;
  }
  throw new Error(t('drive.uploadIncomplete', {}, 'Resumable upload did not finish cleanly.'));
}

async function driveSmartUpload({ fileId = '', metadata = {}, blobOrText, blob = null, contentType = 'application/json', onProgress = null }) {
  const rawContent = blobOrText !== undefined ? blobOrText : blob;
  const resolvedBlob =
    rawContent instanceof Blob
      ? rawContent
      : new Blob([typeof rawContent === 'string' ? rawContent : JSON.stringify(rawContent)], { type: contentType });
  if (!fileId && resolvedBlob.size >= CHUNK_SIZE) {
    return driveResumableUpload({ metadata, blob: resolvedBlob, contentType, onProgress });
  }
  const out = await driveMultipartUpload({ fileId, metadata, blobOrText: resolvedBlob, contentType });
  if (onProgress) onProgress(100);
  return out;
}

async function getSavedDriveRootFolderId() {
  try {
    const authMod = await import('./auth.js');
    const vaultId = String(authMod.getUserVault?.()?.personalDriveFolderId || '').trim();
    if (/^[a-zA-Z0-9_-]{4,128}$/.test(vaultId)) return vaultId;
    if (authMod.isAuthenticated?.()) {
      const apiMod = await import('./api.js');
      const stateMod = await import('./state.js');
      const vaultRes = await apiMod.rpc('playerVaultGet').catch(() => null);
      if (vaultRes?.ok && vaultRes.vault) {
        stateMod.setUserVault?.(vaultRes.vault);
        const fetchedId = String(vaultRes.vault.personalDriveFolderId || '').trim();
        if (/^[a-zA-Z0-9_-]{4,128}$/.test(fetchedId)) return fetchedId;
      }
    }
  } catch {}
  if (typeof window === 'undefined' || !window.CS2Firebase) return '';
  try {
    const fb = window.CS2Firebase;
    if (!fb.getState?.()?.authReady && typeof fb.init === 'function') {
      await Promise.race([fb.init().catch(() => null), new Promise((r) => setTimeout(r, 1500))]);
    }
    if (!fb.getState?.()?.profileReady && typeof fb.waitForProfileReady === 'function') {
      await fb.waitForProfileReady(1800).catch(() => null);
    }
    const id = String(fb.getState?.()?.profile?.driveRootFolderId || '').trim();
    return /^[a-zA-Z0-9_-]{4,128}$/.test(id) ? id : '';
  } catch {
    return '';
  }
}

async function persistSavedDriveRootFolderId(folderId) {
  const cleanId = String(folderId || '').trim();
  if (!/^[a-zA-Z0-9_-]{4,128}$/.test(cleanId)) return;
  try {
    const authMod = await import('./auth.js');
    const curVaultId = String(authMod.getUserVault?.()?.personalDriveFolderId || '').trim();
    if (authMod.isAuthenticated?.() && curVaultId !== cleanId) {
      void authMod.saveUserVaultPatch?.({
        personalDriveFolderId: cleanId,
        personalDriveFolderName: ROOT_FOLDER_NAME,
      });
    }
  } catch {}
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

  if (driveState.rootFolderId && !forceVerify) return driveState.rootFolderId;
  if (rootFolderPromise) {
    const id = await rootFolderPromise;
    if (id && (!forceVerify || driveState.rootFolderId === id)) return id;
  }

  const run = (async () => {
    const savedId = await getSavedDriveRootFolderId();
    let savedIdDenied = false;

    if (savedId) {
      try {
        const verified = await driveFetch(
          `/files/${encodeURIComponent(savedId)}?fields=id,name,trashed,parents`
        );
        if (verified?.id && !verified?.trashed) {
          const idxFile = await folderHasIndexFile(verified.id);
          if (idxFile) {
            driveState.rootFolderId = verified.id;
            driveState.savedRootFolderId = '';
            driveState.needsFolderLink = false;
            driveState.rootFolderMissing = false;
            return verified.id;
          }
          // Saved folder exists cleanly, check if another populated CS2 Data folder exists before committing
          const probeQ = `name = '${driveQueryEscape(ROOT_FOLDER_NAME)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
          const probeList = await driveFetch(
            `/files?q=${encodeURIComponent(probeQ)}&spaces=drive&orderBy=modifiedTime%20desc&pageSize=25&fields=files(id,name,parents,createdTime,modifiedTime)`
          ).catch(() => null);
          const others = (probeList?.files || []).filter((f) => f?.id && f.id !== verified.id);
          if (!others.length) {
            driveState.rootFolderId = verified.id;
            driveState.savedRootFolderId = '';
            driveState.needsFolderLink = false;
            driveState.rootFolderMissing = false;
            return verified.id;
          }
        } else if (verified?.trashed) {
          savedIdDenied = true;
        }
      } catch (err) {
        if (Number(err?.httpStatus) === 404 || Number(err?.httpStatus) === 403) {
          savedIdDenied = true;
        } else {
          throw err;
        }
      }
    }

    const q = `name = '${driveQueryEscape(ROOT_FOLDER_NAME)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
    const list = await driveFetch(
      `/files?q=${encodeURIComponent(q)}&spaces=drive&orderBy=modifiedTime%20desc&pageSize=25&fields=files(id,name,parents,createdTime,modifiedTime)`
    );
    const candidates = Array.isArray(list?.files) ? list.files.filter((f) => f?.id) : [];

    if (candidates.length > 0) {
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
      if (chosen?.id) {
        driveState.rootFolderId = chosen.id;
        driveState.savedRootFolderId = '';
        driveState.needsFolderLink = false;
        driveState.rootFolderMissing = false;
        void persistSavedDriveRootFolderId(chosen.id);
        return chosen.id;
      }
    }

    // If no accessible CS2 Data folder exists (first-time user or previous ID removed/inaccessible),
    // automatically create a fresh CS2 Data folder when createIfMissing is enabled.
    if (!createIfMissing) {
      driveState.rootFolderId = '';
      driveState.savedRootFolderId = '';
      driveState.needsFolderLink = false;
      driveState.rootFolderMissing = false;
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
    driveState.savedRootFolderId = '';
    driveState.needsFolderLink = false;
    driveState.rootFolderMissing = false;
    driveState.error = '';
    driveState.errorCode = '';
    void persistSavedDriveRootFolderId(created.id);
    return created.id;
  })();

  rootFolderPromise = run;
  try {
    return await run;
  } finally {
    if (rootFolderPromise === run) rootFolderPromise = null;
  }
}

export async function createNewDriveRootFolder({ allowReplaceSaved = true } = {}) {
  requireActivePlayerSession();
  await resolveDriveToken({ interactive: true });
  const folderId = await ensureCs2DataRootFolder({
    forceVerify: true,
    createIfMissing: true,
    allowReplaceSaved,
  });
  if (!folderId) {
    throw new Error(t('drive.createRootFailed', {}, 'Failed to create CS2 Data folder.'));
  }
  await loadMatchesIndex({ forceReload: true, createIfMissing: true });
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
  const appId = String(
    cfg.messagingSenderId || (cfg.oAuthClientId ? String(cfg.oAuthClientId).split('-')[0] : '') || ''
  ).trim();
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
      const parsed = rawText ? JSON.parse(rawText) : createEmptyIndexObj();
      const normalized = normalizeMatchesIndex(parsed);
      const freshRoot = await ensureCs2DataRootFolder({
        forceVerify: true,
        createIfMissing: true,
        allowReplaceSaved: true,
      });
      await saveMatchesIndex(normalized);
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

  driveState.rootFolderId = verifiedFolder.id;
  driveState.savedRootFolderId = '';
  driveState.needsFolderLink = false;
  driveState.rootFolderMissing = false;
  driveState.error = '';
  driveState.errorCode = '';
  await persistSavedDriveRootFolderId(verifiedFolder.id);
  const loaded = await loadMatchesIndex({ forceReload: true, createIfMissing: false });
  return {
    ok: true,
    folderId: verifiedFolder.id,
    folderName: verifiedFolder.name || ROOT_FOLDER_NAME,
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

async function resolveUniqueSubfolderName(rootId, desiredName, { forceTag = false } = {}) {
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

async function createMatchSubfolder(desiredName) {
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
  if (loadIndexPromise) {
    const prior = loadIndexPromise;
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
  loadIndexPromise = entry;
  try {
    return await work;
  } finally {
    if (loadIndexPromise === entry) loadIndexPromise = null;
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
  if (summaryStatusPromise) return summaryStatusPromise;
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
  summaryStatusPromise = run;
  try {
    return await run;
  } finally {
    if (summaryStatusPromise === run) summaryStatusPromise = null;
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
  if (lifecycleBound || typeof document === 'undefined' || typeof window === 'undefined') return () => {};
  lifecycleBound = true;

  const tryRenewOnReturn = () => {
    if (document.visibilityState && document.visibilityState !== 'visible') return;
    const player = getActivePlayer();
    if (!player || player.mustChangePassword) return;
    if (!authState.user?.email || authState.connecting || authState.silentRefreshing) return;

    if (getDriveAccessToken()) {
      const remaining = tokenMem.expiresAt ? tokenMem.expiresAt - Date.now() : Infinity;
      if (remaining < PROACTIVE_RENEW_BEFORE_MS) {
        void tryRefreshDriveTokenSilent(authState.user.email, { forceRenew: true }).catch(() => false);
      }
      return;
    }

    if (Date.now() - Number(authState.lastSilentAttemptAt || 0) < 60_000) return;
    void tryRefreshDriveTokenSilent(authState.user.email).catch(() => false);
  };

  document.addEventListener('visibilitychange', tryRenewOnReturn);
  window.addEventListener('focus', tryRenewOnReturn);

  void Promise.all([initDriveConfig(), loadGisScript()]).then(async () => {
    await syncPersonalDriveHint({ autoRefresh: true });
  });

  return () => {
    document.removeEventListener('visibilitychange', tryRenewOnReturn);
    window.removeEventListener('focus', tryRenewOnReturn);
    clearProactiveRefreshTimer();
    lifecycleBound = false;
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
