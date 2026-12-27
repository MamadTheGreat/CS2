/* CS2 Coach Workspace Authentication & Role Guards (v2.0)
 * Coordinates Google/Firebase Auth, server HttpOnly/Bearer sessions, legacy lobby credentials,
 * admin PIN verification, and strict role isolation between public_user and community_member.
 */
import { get, onQuotaMeta, post, rpc, setSessionExpiredHandler, setTokenProvider } from './api.js';
import {
  getState,
  resetAll,
  setActiveGoal,
  setActiveGoals,
  setAdminActive,
  setAuthReady,
  setByokState,
  setClubMatches,
  setQuota,
  setSession,
  setSteamProfile,
  setTodos,
  setUserVault,
} from './state.js';
import { getLocale, t, toast } from './ui.js';

const REMEMBER_USER_KEY = 'cs2_remember_username';
const REMEMBER_PREF_KEY = 'cs2_remember_me_pref';
const SIGNED_IN_HINT_KEY = 'cs2_signed_in_hint_v1';
const STEAM_ID64_RE = /^7656119[0-9]{10}$/;

function syncSignedInHint(active) {
  try {
    if (typeof localStorage === 'undefined') return;
    if (active) localStorage.setItem(SIGNED_IN_HINT_KEY, '1');
    else localStorage.removeItem(SIGNED_IN_HINT_KEY);
  } catch {}
}

let bootPromise = null;
let syncedUserId = '';
let firebaseUnsubscribe = null;
let inMemoryAdminPin = '';
let steamSyncPromise = null;
let steamSyncKey = '';
let byokRestorePromise = null;
let failedRestoreCt = '';
let syncVaultRestorePromise = null;
let failedSyncRestoreCt = '';
let clubMatchesSyncPromise = null;
let clubMatchesSyncKey = '';

const driveBridge = {
  onTokenGranted: null,
  onSyncHint: null,
  onClearSession: null,
  onResetCache: null,
  onLoadSecretsVault: null,
  onSaveSecretsVault: null,
};

export function registerDriveAuthBridge(hooks = {}) {
  if (typeof hooks.onTokenGranted === 'function') driveBridge.onTokenGranted = hooks.onTokenGranted;
  if (typeof hooks.onSyncHint === 'function') driveBridge.onSyncHint = hooks.onSyncHint;
  if (typeof hooks.onClearSession === 'function') driveBridge.onClearSession = hooks.onClearSession;
  if (typeof hooks.onResetCache === 'function') driveBridge.onResetCache = hooks.onResetCache;
  if (typeof hooks.onLoadSecretsVault === 'function') driveBridge.onLoadSecretsVault = hooks.onLoadSecretsVault;
  if (typeof hooks.onSaveSecretsVault === 'function') driveBridge.onSaveSecretsVault = hooks.onSaveSecretsVault;
}

export function getSession() {
  return getState().session;
}

export function getSessionToken() {
  return String(getState().session?.token || '');
}

export function getActivePlayer() {
  return getState().session?.player || null;
}

export function isAuthenticated() {
  const s = getState().session;
  return Boolean(s?.token && s?.player);
}

export function mustChangePassword() {
  const s = getState().session;
  return Boolean(s?.token && s?.player?.mustChangePassword);
}

export function isVerifiedFirebaseSession(firebaseApi = typeof window !== 'undefined' ? window.CS2Firebase : null) {
  const s = getState().session;
  if (s?.authType !== 'firebase') return false;
  const fbState = firebaseApi?.getState?.();
  return Boolean(fbState?.user?.uid && fbState?.user?.emailVerified);
}

export function isPublicUserSession() {
  const s = getState().session;
  if (!s?.token || !s?.player) return false;
  return Boolean(
    s.role === 'public_user' ||
      (!s.isLobbyMember && String(s.player?.id || '').startsWith('fb_'))
  );
}

export function isLobbyMemberSession() {
  const s = getState().session;
  if (!s?.token || !s?.player) return false;
  return Boolean(s.isLobbyMember && s.role !== 'public_user');
}

export function isAdminSession() {
  return Boolean(getState().ui?.adminActive || inMemoryAdminPin);
}

export function canMutateLobby() {
  return Boolean(isAdminSession() || (isLobbyMemberSession() && !mustChangePassword()));
}

export function getRememberedUsername() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(REMEMBER_USER_KEY) || '' : '';
  } catch {
    return '';
  }
}

export function getRememberMePref() {
  try {
    if (typeof localStorage === 'undefined') return true;
    const val = localStorage.getItem(REMEMBER_PREF_KEY);
    if (val === '0') return false;
    if (val === '1') return true;
    return Boolean(getRememberedUsername());
  } catch {
    return true;
  }
}

export function setRememberedUsername(username, remember) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(REMEMBER_PREF_KEY, remember ? '1' : '0');
    if (remember && username) {
      localStorage.setItem(REMEMBER_USER_KEY, String(username).trim());
    } else if (!remember) {
      localStorage.removeItem(REMEMBER_USER_KEY);
    }
  } catch {}
}

export function getPlayerCalibrationPayload(firebaseApi = typeof window !== 'undefined' ? window.CS2Firebase : null) {
  if (!isVerifiedFirebaseSession(firebaseApi)) return null;
  const prof = firebaseApi?.getState?.()?.profile || null;
  if (!prof) return null;

  const rankSystem = ['premier', 'faceit', 'unranked'].includes(prof.rankSystem) ? prof.rankSystem : 'unranked';
  const rankLabel = String(prof.rankLabel || '').trim();
  const rankTierId = String(prof.rankTierId || 'unranked').trim();
  const mainRole = ['entry', 'awper', 'support', 'lurker', 'igl', 'flex'].includes(prof.mainRole)
    ? prof.mainRole
    : 'flex';
  const preferredMaps = Array.isArray(prof.preferredMaps) ? prof.preferredMaps.slice(0, 9) : [];
  const steamLinked = Boolean(prof.steamId64 && /^7656119[0-9]{10}$/.test(String(prof.steamId64)));
  const onboardingCompleted = Boolean(prof.onboardingCompleted);

  if (!onboardingCompleted && rankSystem === 'unranked' && mainRole === 'flex' && preferredMaps.length === 0 && !steamLinked) {
    return null;
  }
  return { rankSystem, rankLabel, rankTierId, mainRole, preferredMaps, steamLinked, onboardingCompleted };
}

export function hydrateGoalFromFirestoreRecord(fbGoal, pid = '') {
  if (!fbGoal || !fbGoal.text) return null;
  const createdAt = fbGoal.createdAt?.toDate
    ? fbGoal.createdAt.toDate().toISOString()
    : String(fbGoal.createdAt || new Date().toISOString());
  const updatedAt = fbGoal.updatedAt?.toDate
    ? fbGoal.updatedAt.toDate().toISOString()
    : String(fbGoal.updatedAt || createdAt);

  return {
    id: String(fbGoal.id || ''),
    playerId: String(pid || getActivePlayer()?.id || ''),
    text: String(fbGoal.text || ''),
    metricKey: String(fbGoal.metricKey || 'custom'),
    source: 'personal',
    baselineValue: fbGoal.baselineValue !== undefined ? fbGoal.baselineValue : null,
    targetValue: fbGoal.targetValue !== undefined ? fbGoal.targetValue : null,
    status: String(fbGoal.status || 'active'),
    evaluationNote: String(fbGoal.evaluationNote || ''),
    createdAt,
    updatedAt,
    storage: 'firestore',
    evaluation: fbGoal.evaluationNote
      ? { status: String(fbGoal.status || 'active'), summary: String(fbGoal.evaluationNote || '') }
      : null,
  };
}

export async function syncActiveGoalFromFirestore(firebaseApi = typeof window !== 'undefined' ? window.CS2Firebase : null) {
  if (!isVerifiedFirebaseSession(firebaseApi)) {
    return null;
  }
  const pid = String(getActivePlayer()?.id || '');
  try {
    if (typeof firebaseApi?.loadActiveUserGoals === 'function') {
      const fbGoals = await firebaseApi.loadActiveUserGoals();
      if (String(getActivePlayer()?.id || '') !== pid) return null;
      const hydratedList = (Array.isArray(fbGoals) ? fbGoals : [])
        .filter((g) => g && g.text)
        .map((g) => hydrateGoalFromFirestoreRecord(g, pid));
      if (hydratedList.length) {
        setActiveGoals(hydratedList);
        return hydratedList[0];
      }
      return null;
    }
    if (typeof firebaseApi?.loadActiveUserGoal !== 'function') return null;
    const fbGoal = await firebaseApi.loadActiveUserGoal();
    if (String(getActivePlayer()?.id || '') !== pid) return null;
    if (fbGoal && fbGoal.text) {
      const hydrated = hydrateGoalFromFirestoreRecord(fbGoal, pid);
      setActiveGoal(hydrated);
      return hydrated;
    }
    return null;
  } catch {
    return null;
  }
}

export function hydrateTodoFromFirestoreRecord(fbTodo) {
  if (!fbTodo || !fbTodo.text) return null;
  const createdAt = fbTodo.createdAt?.toDate
    ? fbTodo.createdAt.toDate().toISOString()
    : String(fbTodo.createdAt || new Date().toISOString());
  const updatedAt = fbTodo.updatedAt?.toDate
    ? fbTodo.updatedAt.toDate().toISOString()
    : String(fbTodo.updatedAt || createdAt);
  return {
    id: String(fbTodo.id || ''),
    text: String(fbTodo.text || ''),
    description: String(fbTodo.description || ''),
    source: fbTodo.source === 'ai_report' ? 'ai_report' : 'manual',
    createdAt,
    updatedAt,
    storage: 'firestore',
  };
}

export function getLocalTodosStorageKey(pid = '') {
  const cleanPid = String(pid || getActivePlayer()?.id || 'guest').replace(/[^a-zA-Z0-9_:-]/g, '_');
  return `cs2_practice_todos_v1:${cleanPid}`;
}

export function readLocalTodosFallback(pid = '') {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(getLocalTodosStorageKey(pid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((t) => t && t.id && t.text) : [];
  } catch {
    return [];
  }
}

export function writeLocalTodosFallback(items = [], pid = '') {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(getLocalTodosStorageKey(pid), JSON.stringify(Array.isArray(items) ? items.slice(0, 100) : []));
  } catch {}
}

export async function syncPracticeTodos(firebaseApi = typeof window !== 'undefined' ? window.CS2Firebase : null) {
  const pid = String(getActivePlayer()?.id || '');
  if (!pid) return [];
  if (isVerifiedFirebaseSession(firebaseApi) && typeof firebaseApi?.loadUserTodos === 'function') {
    try {
      const fbTodos = await firebaseApi.loadUserTodos();
      if (String(getActivePlayer()?.id || '') !== pid) return [];
      const hydrated = (Array.isArray(fbTodos) ? fbTodos : [])
        .map((item) => hydrateTodoFromFirestoreRecord(item))
        .filter(Boolean);
      setTodos(hydrated);
      return hydrated;
    } catch {
      return [];
    }
  }
  const localItems = readLocalTodosFallback(pid);
  setTodos(localItems);
  return localItems;
}

function handleUserSwitchCleanup(prevPid, nextPid) {
  if (prevPid && nextPid && prevPid !== nextPid) {
    syncedUserId = '';
    steamSyncPromise = null;
    steamSyncKey = '';
    byokRestorePromise = null;
    failedRestoreCt = '';
    clubMatchesSyncPromise = null;
    clubMatchesSyncKey = '';
    if (typeof driveBridge.onClearSession === 'function') {
      driveBridge.onClearSession({ targetPlayerId: prevPid, clearUser: true });
    }
  }
  if (typeof driveBridge.onResetCache === 'function') {
    driveBridge.onResetCache();
  }
}

const preSteamIdentityByPid = new Map();

function rememberBaseIdentityForSession(curSession) {
  const pid = String(curSession?.player?.id || '');
  if (!pid || preSteamIdentityByPid.has(pid)) return;
  const baseName = String(curSession?.user?.displayName || curSession?.player?.name || '').trim();
  const baseAvatar = String(
    curSession?.user?.photoURL || curSession?.player?.avatarUrl || curSession?.player?.image || ''
  ).trim();
  preSteamIdentityByPid.set(pid, { name: baseName, avatarUrl: baseAvatar });
}

export async function clearSteamPersonaFromSession(
  firebaseApi = typeof window !== 'undefined' ? window.CS2Firebase : null
) {
  setSteamProfile({ loading: false, steamId64: '', profile: null, error: '', fetchedAt: 0 });
  const curSession = getSession();
  const pid = String(curSession?.player?.id || '');
  const savedBase = pid ? preSteamIdentityByPid.get(pid) : null;
  const fbUser = firebaseApi?.getState?.()?.user || null;
  const fbProviderName = Array.isArray(fbUser?.providerData)
    ? fbUser.providerData.find((p) => p?.displayName)?.displayName
    : '';
  const fbProviderPhoto = Array.isArray(fbUser?.providerData)
    ? fbUser.providerData.find((p) => p?.photoURL)?.photoURL
    : '';
  const emailPrefix = String(fbUser?.email || curSession?.user?.email || '').split('@')[0].trim();

  const restoredName = String(
    fbUser?.displayName || fbProviderName || savedBase?.name || emailPrefix || curSession?.player?.name || 'Player'
  ).trim().slice(0, 40);
  const restoredAvatar = String(
    fbUser?.photoURL ?? fbProviderPhoto ?? savedBase?.avatarUrl ?? ''
  ).trim();

  if (curSession) {
    setSession({
      ...curSession,
      user: curSession.user
        ? {
            ...curSession.user,
            displayName: restoredName,
            photoURL: restoredAvatar,
            avatarUrl: restoredAvatar,
          }
        : curSession.user,
      player: curSession.player
        ? {
            ...curSession.player,
            name: restoredName,
            avatarUrl: restoredAvatar,
            image: restoredAvatar,
          }
        : curSession.player,
    });
  }

  if (
    isVerifiedFirebaseSession(firebaseApi) &&
    typeof firebaseApi?.updateUserProfile === 'function'
  ) {
    try {
      await firebaseApi.updateUserProfile({
        steamId64: '',
        resetToGoogleIdentity: true,
      });
    } catch {}
  }
}

export async function applySteamPersonaToSession(
  sp,
  firebaseApi = typeof window !== 'undefined' ? window.CS2Firebase : null
) {
  const rawPersona = String(sp?.personaName || '').replace(/\s+/g, ' ').trim();
  if (rawPersona.length < 2) return;
  const safeName = rawPersona.slice(0, 40);
  const safeAvatar = /^https:\/\//i.test(String(sp?.avatarUrl || '')) ? String(sp.avatarUrl) : '';
  const curSession = getSession();
  rememberBaseIdentityForSession(curSession);
  const curName = String(curSession?.player?.name || curSession?.user?.displayName || '').trim();
  const curAvatar = String(
    curSession?.user?.photoURL || curSession?.player?.avatarUrl || curSession?.player?.image || ''
  ).trim();
  const changedName = safeName !== curName;
  const changedAvatar = Boolean(safeAvatar && safeAvatar !== curAvatar);

  if (curSession && (changedName || changedAvatar)) {
    setSession({
      ...curSession,
      user: curSession.user
        ? {
            ...curSession.user,
            displayName: safeName,
            ...(safeAvatar ? { photoURL: safeAvatar, avatarUrl: safeAvatar } : {}),
          }
        : curSession.user,
      player: curSession.player
        ? {
            ...curSession.player,
            name: safeName,
            ...(safeAvatar ? { avatarUrl: safeAvatar, image: safeAvatar } : {}),
          }
        : curSession.player,
    });
  }

  if (
    (changedName || changedAvatar) &&
    isVerifiedFirebaseSession(firebaseApi) &&
    typeof firebaseApi?.updateUserProfile === 'function'
  ) {
    try {
      await firebaseApi.updateUserProfile({
        displayName: safeName,
        ...(safeAvatar ? { avatarUrl: safeAvatar } : {}),
      });
    } catch {}
  }
}

export function getUserVault() {
  return getState().userVault || {
    steamId64: '',
    personalDriveFolderId: '',
    personalDriveFolderName: '',
    clubFolderConflict: false,
    hasPersonalAiKey: false,
    updatedAt: '',
    storage: '',
  };
}

export async function saveUserVaultPatch(patch = {}) {
  if (!isAuthenticated() || mustChangePassword()) return null;
  if (!patch || typeof patch !== 'object' || !Object.keys(patch).length) return null;
  try {
    const res = await rpc('playerVaultSave', patch);
    if (res?.ok && res.vault) {
      setUserVault(res.vault);
      if (res.byok) setByokState(res.byok);
      if (res.quota) setQuota(res.quota);
      return res.vault;
    }
  } catch {}
  return null;
}

export async function syncSteamProfileForCurrentUser(
  { steamId64 = '', force = false } = {},
  firebaseApi = typeof window !== 'undefined' ? window.CS2Firebase : null
) {
  if (!isAuthenticated() || mustChangePassword()) return null;
  const pidAtStart = String(getActivePlayer()?.id || '');
  if (!pidAtStart) return null;

  const fbProfile = firebaseApi?.getState?.()?.profile || null;
  const vaultSteamId = String(getState().userVault?.steamId64 || '').trim();
  const resolvedId = String(steamId64 || fbProfile?.steamId64 || vaultSteamId || '').trim();
  if (!STEAM_ID64_RE.test(resolvedId)) {
    const cur = getState().steamProfile;
    if (cur?.steamId64 || cur?.profile || cur?.error || cur?.loading) {
      setSteamProfile({ loading: false, steamId64: '', profile: null, error: '', fetchedAt: 0 });
    }
    return null;
  }

  const cur = getState().steamProfile;
  if (!force && cur?.profile && cur.steamId64 === resolvedId) {
    await applySteamPersonaToSession(cur.profile, firebaseApi);
    return cur.profile;
  }

  const reqKey = `${pidAtStart}|${resolvedId}|${force ? '1' : '0'}`;
  if (steamSyncPromise && steamSyncKey === reqKey) {
    return steamSyncPromise;
  }

  setSteamProfile({
    loading: true,
    steamId64: resolvedId,
    error: '',
    ...(cur?.steamId64 && cur.steamId64 !== resolvedId ? { profile: null, fetchedAt: 0 } : {}),
  });

  steamSyncKey = reqKey;
  const run = (async () => {
    try {
      const qs = `steamId64=${encodeURIComponent(resolvedId)}${force ? '&force=1' : ''}`;
      const res = await get(`/api/steam/profile?${qs}`);
      if (!isAuthenticated() || String(getActivePlayer()?.id || '') !== pidAtStart) {
        return null;
      }
      if (res?.ok && res.profile) {
        setSteamProfile({
          loading: false,
          steamId64: resolvedId,
          profile: res.profile,
          error: '',
          fetchedAt: Date.now(),
        });
        await applySteamPersonaToSession(res.profile, firebaseApi);
        return res.profile;
      }
      setSteamProfile({
        loading: false,
        steamId64: resolvedId,
        error:
          res?.error ||
          (getLocale() === 'fa'
            ? 'دریافت پروفایل عمومی استیم ناموفق بود.'
            : 'Could not load public Steam profile.'),
      });
      return null;
    } catch (err) {
      if (!isAuthenticated() || String(getActivePlayer()?.id || '') !== pidAtStart) {
        return null;
      }
      setSteamProfile({
        loading: false,
        steamId64: resolvedId,
        error:
          err?.message ||
          (getLocale() === 'fa'
            ? 'دریافت پروفایل عمومی استیم ناموفق بود.'
            : 'Could not load public Steam profile.'),
      });
      return null;
    } finally {
      if (steamSyncPromise === run) {
        steamSyncPromise = null;
        steamSyncKey = '';
      }
    }
  })();

  steamSyncPromise = run;
  return run;
}

export async function ensureByokRestoredFromVault(
  { force = false } = {},
  firebaseApi = typeof window !== 'undefined' ? window.CS2Firebase : null
) {
  if (!isAuthenticated() || mustChangePassword()) {
    return false;
  }
  if (!force && getState().byok?.enabled) return true;
  if (byokRestorePromise && !force) return byokRestorePromise;

  const pidAtStart = String(getActivePlayer()?.id || '');
  const run = (async () => {
    try {
      const verifiedFb = isVerifiedFirebaseSession(firebaseApi);
      const fbVault = verifiedFb ? (firebaseApi?.getState?.()?.byokVault || null) : null;
      let candidate = fbVault?.ct ? { vault: fbVault, source: 'firestore' } : null;

      if (!candidate && typeof driveBridge.onLoadSecretsVault === 'function') {
        const driveDoc = await driveBridge.onLoadSecretsVault({ allowCreateFolder: false }).catch(() => null);
        if (driveDoc?.byokVault?.ct) {
          candidate = { vault: driveDoc.byokVault, source: 'drive' };
        }
      }

      const tryRestore = async (item) => {
        const ct = String(item?.vault?.ct || '').trim();
        if (!ct) return false;
        if (!force && failedRestoreCt === ct) return false;
        const res = await rpc('playerRestoreByok', { vault: item.vault });
        if (!isAuthenticated() || String(getActivePlayer()?.id || '') !== pidAtStart) {
          return false;
        }
        if (res?.restored && res?.byok?.enabled) {
          failedRestoreCt = '';
          setByokState(res.byok);
          if (res.quota) setQuota(res.quota);
          if (item.source === 'drive' && verifiedFb && typeof firebaseApi?.saveByokVault === 'function' && !fbVault?.ct) {
            void firebaseApi.saveByokVault(item.vault).catch(() => {});
          }
          if (item.source === 'firestore' && typeof driveBridge.onSaveSecretsVault === 'function') {
            void driveBridge.onSaveSecretsVault({ byokVault: item.vault }).catch(() => {});
          }
          return true;
        }
        failedRestoreCt = ct;
        return false;
      };

      if (candidate) {
        const ok = await tryRestore(candidate);
        if (ok) return true;
        // If Firestore envelope failed decryption/restore, also try Drive backup copy.
        if (candidate.source === 'firestore' && typeof driveBridge.onLoadSecretsVault === 'function') {
          const driveDoc = await driveBridge.onLoadSecretsVault({ allowCreateFolder: false }).catch(() => null);
          if (driveDoc?.byokVault?.ct && driveDoc.byokVault.ct !== candidate.vault.ct) {
            return await tryRestore({ vault: driveDoc.byokVault, source: 'drive' });
          }
        }
      }
      return false;
    } catch {
      return false;
    } finally {
      if (byokRestorePromise === run) {
        byokRestorePromise = null;
      }
    }
  })();

  byokRestorePromise = run;
  return run;
}

export async function ensureSyncRestoredFromVault(
  { force = false } = {},
  firebaseApi = typeof window !== 'undefined' ? window.CS2Firebase : null
) {
  if (!isAuthenticated() || mustChangePassword()) {
    return false;
  }
  if (syncVaultRestorePromise && !force) return syncVaultRestorePromise;

  const pidAtStart = String(getActivePlayer()?.id || '');
  const run = (async () => {
    try {
      const verifiedFb = isVerifiedFirebaseSession(firebaseApi);
      const fbVault = verifiedFb ? (firebaseApi?.getState?.()?.syncVault || null) : null;
      let candidate = fbVault?.ct ? { vault: fbVault, source: 'firestore' } : null;

      if (!candidate && typeof driveBridge.onLoadSecretsVault === 'function') {
        const driveDoc = await driveBridge.onLoadSecretsVault({ allowCreateFolder: false }).catch(() => null);
        if (driveDoc?.syncVault?.ct) {
          candidate = { vault: driveDoc.syncVault, source: 'drive' };
        }
      }

      const tryRestore = async (item) => {
        const ct = String(item?.vault?.ct || '').trim();
        if (!ct) return false;
        if (!force && failedSyncRestoreCt === ct) return false;
        const res = await rpc('syncRestoreVault', { syncVault: item.vault }).catch(() => null);
        if (!isAuthenticated() || String(getActivePlayer()?.id || '') !== pidAtStart) {
          return false;
        }
        if (res?.ok && res?.restored && res?.sync?.enabled) {
          failedSyncRestoreCt = '';
          const nextEnv = res.syncVault?.ct ? res.syncVault : item.vault;
          if (item.source === 'drive' && verifiedFb && typeof firebaseApi?.saveSyncVault === 'function' && !fbVault?.ct) {
            void firebaseApi.saveSyncVault(nextEnv).catch(() => {});
          }
          if (item.source === 'firestore' && typeof driveBridge.onSaveSecretsVault === 'function') {
            void driveBridge.onSaveSecretsVault({ syncVault: nextEnv }).catch(() => {});
          }
          return true;
        }
        failedSyncRestoreCt = ct;
        return false;
      };

      if (candidate) {
        const ok = await tryRestore(candidate);
        if (ok) return true;
        if (candidate.source === 'firestore' && typeof driveBridge.onLoadSecretsVault === 'function') {
          const driveDoc = await driveBridge.onLoadSecretsVault({ allowCreateFolder: false }).catch(() => null);
          if (driveDoc?.syncVault?.ct && driveDoc.syncVault.ct !== candidate.vault.ct) {
            return await tryRestore({ vault: driveDoc.syncVault, source: 'drive' });
          }
        }
      }
      return false;
    } catch {
      return false;
    } finally {
      if (syncVaultRestorePromise === run) {
        syncVaultRestorePromise = null;
      }
    }
  })();

  syncVaultRestorePromise = run;
  return run;
}

export function attachFirebaseAuthListener(firebaseApi = typeof window !== 'undefined' ? window.CS2Firebase : null) {
  if (firebaseUnsubscribe || !firebaseApi || typeof firebaseApi.onAuthChange !== 'function') {
    return firebaseUnsubscribe || (() => {});
  }
  let prevEmail = String(firebaseApi.getState?.()?.user?.email || '').trim().toLowerCase();
  firebaseUnsubscribe = firebaseApi.onAuthChange((fbSnapshot) => {
    const nextEmail = String(fbSnapshot?.user?.email || '').trim().toLowerCase();
    const session = getSession();
    if (prevEmail && nextEmail && prevEmail !== nextEmail) {
      failedRestoreCt = '';
      if (typeof driveBridge.onClearSession === 'function') {
        driveBridge.onClearSession({ targetPlayerId: String(session?.player?.id || ''), clearUser: true });
      }
      if (typeof driveBridge.onResetCache === 'function') {
        driveBridge.onResetCache();
      }
    }
    prevEmail = nextEmail;

    if (fbSnapshot?.user?.emailVerified && isAuthenticated() && !mustChangePassword()) {
      const fbSteamId = String(fbSnapshot?.profile?.steamId64 || '').trim();
      const vaultSteamId = String(getState().userVault?.steamId64 || '').trim();
      const preferredSteamId = STEAM_ID64_RE.test(fbSteamId) ? fbSteamId : vaultSteamId;
      const curSteam = getState().steamProfile;
      if (STEAM_ID64_RE.test(preferredSteamId)) {
        if (curSteam?.steamId64 !== preferredSteamId || (!curSteam?.profile && !curSteam?.loading && !curSteam?.error)) {
          void syncSteamProfileForCurrentUser({ steamId64: preferredSteamId, force: false }, firebaseApi);
        }
      } else if (curSteam?.steamId64 || curSteam?.profile) {
        setSteamProfile({ loading: false, steamId64: '', profile: null, error: '', fetchedAt: 0 });
      }
      if (fbSnapshot?.byokVault?.ct && !getState().byok?.enabled && failedRestoreCt !== fbSnapshot.byokVault.ct) {
        void ensureByokRestoredFromVault({}, firebaseApi);
      }
    }
  });
  return firebaseUnsubscribe;
}

export async function restoreSession({ force = false } = {}) {
  if (bootPromise && !force) return bootPromise;
  attachFirebaseAuthListener();

  bootPromise = (async () => {
    try {
      const fbApi = typeof window !== 'undefined' ? window.CS2Firebase : null;
      let redirectAuth = null;
      if (fbApi && typeof fbApi.waitForRedirectResult === 'function' && fbApi.hasPendingRedirectIntent?.()) {
        redirectAuth = await fbApi.waitForRedirectResult().catch(() => null);
      }
      if (!redirectAuth && typeof fbApi?.consumePendingRedirectAuth === 'function') {
        redirectAuth = fbApi.consumePendingRedirectAuth();
      } else if (redirectAuth && typeof fbApi?.consumePendingRedirectAuth === 'function') {
        fbApi.consumePendingRedirectAuth();
      }

      const data = redirectAuth?.serverSession?.player
        ? redirectAuth.serverSession
        : await rpc('playerMe');

      if (data?.player) {
        const currentPid = String(getActivePlayer()?.id || '');
        const nextPid = String(data.player.id || '');
        if (currentPid && nextPid && currentPid !== nextPid) {
          handleUserSwitchCleanup(currentPid, nextPid);
        }
        setSession({
          token: data.token || '',
          player: data.player,
          remember: Boolean(data.remember),
          authType: data.authType || 'lobby',
          role: data.role || 'community_member',
          isLobbyMember: data.isLobbyMember,
          user: data.user || null,
          quota: data.quota || null,
          byok: data.byok || undefined,
          vault: data.vault || undefined,
        });
        if (!data.player.mustChangePassword) {
          syncSignedInHint(true);
          const rawRedirectDriveToken = String(
            redirectAuth?.driveAccessToken || fbApi?.getDriveAccessToken?.() || ''
          ).trim();
          if (rawRedirectDriveToken && typeof driveBridge.onTokenGranted === 'function') {
            void driveBridge
              .onTokenGranted({
                token: rawRedirectDriveToken,
                expiresInSec: redirectAuth?.driveExpiresInSec || 3300,
                email: data.user?.email || '',
                displayName: data.user?.displayName || data.player?.name || '',
                playerId: nextPid,
              })
              .then(() => {
                if (!data.byok?.enabled) void ensureByokRestoredFromVault();
                void ensureSyncRestoredFromVault();
              })
              .catch(() => false);
          } else if (typeof driveBridge.onSyncHint === 'function') {
            void driveBridge
              .onSyncHint({ autoRefresh: true })
              .then(() => {
                if (!data.byok?.enabled) void ensureByokRestoredFromVault();
                void ensureSyncRestoredFromVault();
              })
              .catch(() => {});
          }
          void syncSteamProfileForCurrentUser({ steamId64: data.vault?.steamId64 || '', force: false });
          if (!data.byok?.enabled) {
            void ensureByokRestoredFromVault();
          }
          void ensureSyncRestoredFromVault();
          void syncClubMatches();
        }
        return true;
      }
      setSession(null);
      syncSignedInHint(false);
      return false;
    } catch (err) {
      if (Number(err?.httpStatus) === 401) {
        setSession(null);
        syncSignedInHint(false);
      }
      return false;
    } finally {
      setAuthReady(true);
      bootPromise = null;
    }
  })();

  return bootPromise;
}

export async function syncClubMatches({ force = false } = {}) {
  if (!isAuthenticated() || mustChangePassword() || !isLobbyMemberSession() || isPublicUserSession()) {
    setClubMatches([]);
    return [];
  }
  const pid = String(getActivePlayer()?.id || '');
  if (!pid) return [];
  if (!force && clubMatchesSyncPromise && clubMatchesSyncKey === pid) {
    return clubMatchesSyncPromise;
  }
  if (!force && clubMatchesSyncKey === pid && Array.isArray(getState().clubMatches) && getState().clubMatches.length) {
    return getState().clubMatches;
  }

  const run = (async () => {
    try {
      const res = await get('/api/personal/club-matches');
      if (!isAuthenticated() || String(getActivePlayer()?.id || '') !== pid || !isLobbyMemberSession() || isPublicUserSession()) {
        setClubMatches([]);
        return [];
      }
      const list = Array.isArray(res?.matches) ? res.matches : [];
      setClubMatches(list);
      return list;
    } catch {
      return [];
    } finally {
      if (clubMatchesSyncPromise === run) {
        clubMatchesSyncPromise = null;
      }
    }
  })();

  clubMatchesSyncKey = pid;
  clubMatchesSyncPromise = run;
  return run;
}

export async function bootstrapWorkspaceSession(pid = '') {
  const player = getActivePlayer();
  const resolvedPid = String(pid || player?.id || '');
  if (!isAuthenticated() || mustChangePassword() || !resolvedPid) return;
  if (syncedUserId === resolvedPid) return;
  syncedUserId = resolvedPid;

  if (isVerifiedFirebaseSession()) {
    void syncActiveGoalFromFirestore();
    if (typeof window !== 'undefined' && typeof window.CS2Firebase?.listPersonalMatchSummaries === 'function') {
      void window.CS2Firebase.listPersonalMatchSummaries({ forceReload: false }).catch(() => {});
    }
  }
  void syncPracticeTodos();
  void syncClubMatches();
}

export async function signInWithGoogle({
  remember = true,
  locale = getLocale(),
  firebaseApi = typeof window !== 'undefined' ? window.CS2Firebase : null,
} = {}) {
  if (!firebaseApi || typeof firebaseApi.signInWithGoogle !== 'function') {
    throw new Error(
      locale === 'en'
        ? 'Google authentication service is still loading; please try again in a moment.'
        : 'سرویس ورود Google هنوز آماده نشده است؛ چند لحظه دیگر دوباره تلاش کنید.'
    );
  }

  attachFirebaseAuthListener(firebaseApi);
  const prevPid = String(getActivePlayer()?.id || '');
  const fbRes = await firebaseApi.signInWithGoogle({
    syncServer: true,
    remember: Boolean(remember),
    locale,
  });
  if (fbRes?.redirecting) {
    return { redirecting: true };
  }

  const serverRes = fbRes?.serverSession;
  if (!serverRes?.player) {
    throw new Error(t('entry.loginFailedErr', {}, 'Google sign-in failed.'));
  }

  const nextPid = String(serverRes.player.id || '');
  handleUserSwitchCleanup(prevPid, nextPid);
  syncedUserId = '';

  setSession({
    token: serverRes.token,
    player: serverRes.player,
    remember: Boolean(serverRes.remember ?? remember),
    authType: 'firebase',
    role: serverRes.role || 'public_user',
    isLobbyMember: Boolean(serverRes.isLobbyMember),
    user: serverRes.user || null,
    quota: serverRes.quota || null,
    byok: serverRes.byok || undefined,
    vault: serverRes.vault || undefined,
  });
  setAuthReady(true);
  if (!serverRes.player?.mustChangePassword) {
    syncSignedInHint(true);
  }
  failedRestoreCt = '';
  failedSyncRestoreCt = '';

  const fbSteamId = String(fbRes?.profile?.steamId64 || '').trim();
  const effectiveSteamId = STEAM_ID64_RE.test(fbSteamId) ? fbSteamId : String(serverRes.vault?.steamId64 || '').trim();
  if (STEAM_ID64_RE.test(effectiveSteamId)) {
    void syncSteamProfileForCurrentUser({ steamId64: effectiveSteamId, force: true }, firebaseApi);
  }

  const rawDriveToken = String(fbRes?.driveAccessToken || '').trim();
  let driveConnected = false;
  if (rawDriveToken && typeof driveBridge.onTokenGranted === 'function') {
    driveConnected = Boolean(
      await driveBridge.onTokenGranted({
        token: rawDriveToken,
        expiresInSec: fbRes?.driveExpiresInSec || 3300,
        email: serverRes.user?.email || '',
        displayName: serverRes.user?.displayName || serverRes.player?.name || '',
        playerId: nextPid,
      })
    );
  } else if (typeof driveBridge.onSyncHint === 'function') {
    void driveBridge.onSyncHint({ autoRefresh: true }).catch(() => {});
  }

  if (!serverRes.byok?.enabled) {
    void ensureByokRestoredFromVault({ force: true }, firebaseApi);
  }
  void ensureSyncRestoredFromVault({ force: true }, firebaseApi);

  await bootstrapWorkspaceSession(nextPid);

  return {
    session: getSession(),
    driveConnected,
    rawDriveTokenPresent: Boolean(rawDriveToken),
    profile: fbRes?.profile || null,
  };
}

export async function loginWithCredentials({ username, password, remember = true } = {}) {
  const cleanUser = String(username || '').trim();
  const cleanPass = String(password || '');
  if (!cleanUser || !cleanPass) {
    throw new Error(t('authFlow.loginFieldsRequired', {}, 'Username and password are required.'));
  }

  const prevPid = String(getActivePlayer()?.id || '');
  const res = await rpc('playerLogin', {
    username: cleanUser,
    password: cleanPass,
    remember: Boolean(remember),
  });

  const nextPid = String(res?.player?.id || '');
  handleUserSwitchCleanup(prevPid, nextPid);
  syncedUserId = '';

  setSession({
    token: res.token,
    player: res.player,
    remember: Boolean(res.remember ?? remember),
    authType: res.authType || 'lobby',
    role: res.role || res.player?.role || 'community_member',
    isLobbyMember: res.isLobbyMember !== undefined ? Boolean(res.isLobbyMember) : true,
    user: res.user || null,
    quota: res.quota || null,
    byok: res.byok || undefined,
    vault: res.vault || undefined,
  });
  setAuthReady(true);
  setRememberedUsername(cleanUser, Boolean(remember));
  if (!res.player?.mustChangePassword) {
    syncSignedInHint(true);
  }

  if (!res.player?.mustChangePassword) {
    if (res.vault?.steamId64 && STEAM_ID64_RE.test(String(res.vault.steamId64))) {
      void syncSteamProfileForCurrentUser({ steamId64: String(res.vault.steamId64), force: true });
    }
    if (typeof driveBridge.onSyncHint === 'function') {
      void driveBridge.onSyncHint({ autoRefresh: true }).catch(() => {});
    }
    await bootstrapWorkspaceSession(nextPid);
  }

  return getSession();
}

export async function changePassword({ currentPassword = '', newPassword = '', confirmPassword = '' } = {}) {
  if (newPassword.length < 4 || newPassword.length > 128) {
    throw new Error(t('authFlow.pwLengthErr', {}, 'Password must be between 4 and 128 characters.'));
  }
  if (newPassword !== confirmPassword) {
    throw new Error(t('authFlow.pwMismatchErr', {}, 'Passwords do not match.'));
  }

  const res = await rpc('playerChangePassword', { currentPassword, newPassword, confirmPassword });
  setSession({
    ...getSession(),
    token: res.token || getSessionToken(),
    player: res.player,
    remember: Boolean(res.remember ?? getSession().remember),
  });
  if (!res.player?.mustChangePassword) {
    syncSignedInHint(true);
  }

  if (typeof driveBridge.onSyncHint === 'function') {
    void driveBridge.onSyncHint({ autoRefresh: true }).catch(() => {});
  }
  await bootstrapWorkspaceSession();
  return getSession();
}

export async function linkLobbyInvite(inviteCode) {
  const code = String(inviteCode || '').trim();
  if (!code) throw new Error('Invite code is required');
  const res = await rpc('playerLinkLobbyInvite', { code });
  if (res?.player) {
    setSession({
      ...getSession(),
      token: res.token || getSessionToken(),
      player: res.player,
      role: res.role || 'community_member',
      isLobbyMember: Boolean(res.isLobbyMember ?? true),
    });
    void syncClubMatches({ force: true });
  }
  return res;
}

export async function unlinkLobbyGoogle() {
  const res = await rpc('playerUnlinkLobbyGoogle', {});
  if (res?.player) {
    setSession({
      ...getSession(),
      token: res.token || getSessionToken(),
      player: res.player,
      role: res.role || 'public_user',
      isLobbyMember: Boolean(res.isLobbyMember ?? false),
    });
    setClubMatches([]);
    clubMatchesSyncPromise = null;
    clubMatchesSyncKey = '';
  }
  return res;
}

export async function verifyAdminPin(pin) {
  const cleanPin = String(pin || '').trim();
  if (!cleanPin) throw new Error('Admin PIN is required');
  const res = await post('/api/verify', { pin: cleanPin }, { skipAuth: true });
  if (res === true || res?.ok === true) {
    inMemoryAdminPin = cleanPin;
    setAdminActive(true);
  }
  return res;
}

export function getInMemoryAdminPin() {
  return inMemoryAdminPin;
}

export function clearAdminSession() {
  inMemoryAdminPin = '';
  setAdminActive(false);
}

export async function refreshQuotaAndByok() {
  if (!getSessionToken()) return null;
  try {
    const res = await rpc('playerQuota');
    if (res?.ok) {
      if (res.byok) setByokState(res.byok);
      if (res.quota) setQuota(res.quota);
      if (!res.byok?.enabled) {
        const restored = await ensureByokRestoredFromVault();
        if (restored) {
          return { ok: true, byok: getState().byok, quota: getState().quota };
        }
      }
      return res;
    }
  } catch {}
  return null;
}

export async function logout({ silent = false } = {}) {
  const prevPid = String(getActivePlayer()?.id || '');
  const hadSession = isAuthenticated();

  try {
    await rpc('playerLogout');
  } catch {}

  if (typeof window !== 'undefined' && typeof window.CS2Firebase?.signOut === 'function') {
    try {
      await window.CS2Firebase.signOut();
    } catch {}
  }

  if (typeof driveBridge.onClearSession === 'function') {
    driveBridge.onClearSession({ targetPlayerId: prevPid, clearUser: true });
  }
  if (typeof driveBridge.onResetCache === 'function') {
    driveBridge.onResetCache();
  }

  syncedUserId = '';
  inMemoryAdminPin = '';
  steamSyncPromise = null;
  steamSyncKey = '';
  byokRestorePromise = null;
  failedRestoreCt = '';
  syncVaultRestorePromise = null;
  failedSyncRestoreCt = '';
  clubMatchesSyncPromise = null;
  clubMatchesSyncKey = '';
  try {
    if (typeof sessionStorage !== 'undefined') {
      const drop = [];
      for (let i = 0; i < sessionStorage.length; i += 1) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith('cs2_tour_remind_later_v1:')) drop.push(k);
      }
      for (const k of drop) sessionStorage.removeItem(k);
    }
  } catch {}
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent('cs2:auth-logout'));
    }
  } catch {}
  resetAll();
  syncSignedInHint(false);

  if (!silent && hadSession) {
    toast(t('authFlow.loggedOutToast', {}, 'Signed out cleanly.'), 'info');
  }
}

setTokenProvider(() => getSessionToken());

onQuotaMeta((quota) => {
  if (
    quota &&
    quota.byokEnabled === false &&
    isAuthenticated() &&
    !mustChangePassword() &&
    typeof window !== 'undefined' &&
    window.CS2Firebase?.getState?.()?.byokVault?.ct &&
    failedRestoreCt !== window.CS2Firebase.getState().byokVault.ct
  ) {
    void ensureByokRestoredFromVault();
  }
});

setSessionExpiredHandler((hadToken) => {
  const prevPid = String(getActivePlayer()?.id || '');
  if (typeof driveBridge.onClearSession === 'function') {
    driveBridge.onClearSession({ targetPlayerId: prevPid, clearUser: false });
  }
  if (typeof driveBridge.onResetCache === 'function') {
    driveBridge.onResetCache();
  }
  syncedUserId = '';
  steamSyncPromise = null;
  steamSyncKey = '';
  byokRestorePromise = null;
  failedRestoreCt = '';
  syncVaultRestorePromise = null;
  failedSyncRestoreCt = '';
  clubMatchesSyncPromise = null;
  clubMatchesSyncKey = '';
  if (hadToken) {
    resetAll();
  } else {
    setSession(null);
  }
  syncSignedInHint(false);
});
