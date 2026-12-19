/* CS2 Coach Workspace Authentication & Role Guards (v2.0)
 * Coordinates Google/Firebase Auth, server HttpOnly/Bearer sessions, legacy lobby credentials,
 * admin PIN verification, and strict role isolation between public_user and community_member.
 */
import { post, rpc, setSessionExpiredHandler, setTokenProvider } from './api.js';
import {
  getState,
  resetAll,
  setActiveGoal,
  setAdminActive,
  setAuthReady,
  setByokState,
  setQuota,
  setSession,
} from './state.js';
import { getLocale, t, toast } from './ui.js';

const REMEMBER_USER_KEY = 'cs2_remember_username';
const REMEMBER_PREF_KEY = 'cs2_remember_me_pref';

let bootPromise = null;
let syncedUserId = '';
let firebaseUnsubscribe = null;
let inMemoryAdminPin = '';

const driveBridge = {
  onTokenGranted: null,
  onSyncHint: null,
  onClearSession: null,
  onResetCache: null,
};

export function registerDriveAuthBridge(hooks = {}) {
  if (typeof hooks.onTokenGranted === 'function') driveBridge.onTokenGranted = hooks.onTokenGranted;
  if (typeof hooks.onSyncHint === 'function') driveBridge.onSyncHint = hooks.onSyncHint;
  if (typeof hooks.onClearSession === 'function') driveBridge.onClearSession = hooks.onClearSession;
  if (typeof hooks.onResetCache === 'function') driveBridge.onResetCache = hooks.onResetCache;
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
  if (!isVerifiedFirebaseSession(firebaseApi) || typeof firebaseApi?.loadActiveUserGoal !== 'function') {
    return null;
  }
  const pid = String(getActivePlayer()?.id || '');
  try {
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

function handleUserSwitchCleanup(prevPid, nextPid) {
  if (prevPid && nextPid && prevPid !== nextPid) {
    syncedUserId = '';
    if (typeof driveBridge.onClearSession === 'function') {
      driveBridge.onClearSession({ targetPlayerId: prevPid, clearUser: true });
    }
  }
  if (typeof driveBridge.onResetCache === 'function') {
    driveBridge.onResetCache();
  }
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
      if (typeof driveBridge.onClearSession === 'function') {
        driveBridge.onClearSession({ targetPlayerId: String(session?.player?.id || ''), clearUser: true });
      }
      if (typeof driveBridge.onResetCache === 'function') {
        driveBridge.onResetCache();
      }
    }
    prevEmail = nextEmail;
  });
  return firebaseUnsubscribe;
}

export async function restoreSession({ force = false } = {}) {
  if (bootPromise && !force) return bootPromise;
  attachFirebaseAuthListener();

  bootPromise = (async () => {
    try {
      const data = await rpc('playerMe');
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
        });
        if (!data.player.mustChangePassword && typeof driveBridge.onSyncHint === 'function') {
          void driveBridge.onSyncHint({ autoRefresh: true }).catch(() => {});
        }
        return true;
      }
      setSession(null);
      return false;
    } catch (err) {
      if (Number(err?.httpStatus) === 401) {
        setSession(null);
      }
      return false;
    } finally {
      setAuthReady(true);
      bootPromise = null;
    }
  })();

  return bootPromise;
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
  });
  setAuthReady(true);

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
  });
  setAuthReady(true);
  setRememberedUsername(cleanUser, Boolean(remember));

  if (!res.player?.mustChangePassword) {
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
  resetAll();

  if (!silent && hadSession) {
    toast(t('authFlow.loggedOutToast', {}, 'Signed out cleanly.'), 'info');
  }
}

setTokenProvider(() => getSessionToken());

setSessionExpiredHandler((hadToken) => {
  const prevPid = String(getActivePlayer()?.id || '');
  if (typeof driveBridge.onClearSession === 'function') {
    driveBridge.onClearSession({ targetPlayerId: prevPid, clearUser: false });
  }
  if (typeof driveBridge.onResetCache === 'function') {
    driveBridge.onResetCache();
  }
  syncedUserId = '';
  if (hadToken) {
    resetAll();
  } else {
    setSession(null);
  }
});
