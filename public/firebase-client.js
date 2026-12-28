import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  reauthenticateWithPopup,
  reauthenticateWithRedirect,
  getRedirectResult,
  deleteUser,
  signOut as firebaseSignOut,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';

export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GIS_CLIENT_SRC = 'https://accounts.google.com/gsi/client';
let gisPreloadPromise = null;
let hadVerifiedFirebaseUser = false;
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  getDocFromServer,
  query,
  where,
  limit,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js';

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
});

// Validation Synchronicity: mirrored verbatim from /firebase-blueprint.json
export const BLUEPRINT_LIMITS = Object.freeze({
  uidMin: 6,
  uidMax: 128,
  uidPattern: /^[a-zA-Z0-9_:-]+$/,
  emailMin: 5,
  emailMax: 254,
  emailPattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  displayNameMin: 2,
  displayNameMax: 40,
  avatarUrlMax: 512,
  avatarUrlPattern: /^(https:\/\/.+)?$/,
  steamId64Length: 17,
  steamId64Pattern: /^(7656119[0-9]{10})?$/,
  rankSystems: ['premier', 'faceit', 'unranked'],
  rankLabelMax: 32,
  rankLabelPattern: /^[a-zA-Z0-9_-]*$/,
  rankTiers: ['tier_1', 'tier_2', 'tier_3', 'tier_4', 'tier_5', 'tier_6', 'tier_7', 'unranked'],
  mainRoles: ['entry', 'awper', 'support', 'lurker', 'igl', 'flex'],
  preferredMapsMax: 9,
  allowedMaps: ['mirage', 'inferno', 'dust2', 'nuke', 'ancient', 'anubis', 'overpass', 'train', 'vertigo'],
  allowedLocales: ['fa', 'en'],
  // UserMatchGoal
  goalIdMin: 4,
  goalIdMax: 64,
  goalIdPattern: /^[a-zA-Z0-9_-]+$/,
  goalTextMin: 2,
  goalTextMax: 200,
  goalMetricKeyMin: 2,
  goalMetricKeyMax: 40,
  goalMetricKeyPattern: /^[a-zA-Z0-9_]+$/,
  goalStatuses: ['active', 'achieved', 'missed', 'archived'],
  goalEvaluationNoteMax: 280,
  // PersonalMatchSummary
  matchIdMin: 4,
  matchIdMax: 80,
  matchIdPattern: /^[a-zA-Z0-9_:-]+$/,
  playedAtMin: 4,
  playedAtMax: 40,
  playedAtPattern: /^[0-9T:+.Z-]+$/,
  matchResults: ['W', 'L', 'T'],
  driveFileIdMax: 128,
  driveFileIdPattern: /^[a-zA-Z0-9_-]*$/,
  externalMatchKeyMax: 96,
  externalMatchKeyPattern: /^[a-zA-Z0-9_.:-]*$/,
  sourceSha256Max: 64,
  sourceSha256Pattern: /^([a-fA-F0-9]{64})?$/,
  // UserPracticeTodo
  todoIdMin: 4,
  todoIdMax: 64,
  todoIdPattern: /^[a-zA-Z0-9_-]+$/,
  todoTextMin: 2,
  todoTextMax: 300,
  todoDescMax: 500,
  todoSources: ['manual', 'ai_report'],
});

const state = {
  initialized: false,
  authReady: false,
  profileReady: false,
  config: null,
  app: null,
  auth: null,
  db: null,
  googleProvider: null,
  user: null,
  profile: null,
  membership: null,
  quota: null,
  byokVault: null,
  syncVault: null,
  activeGoal: null,
  todos: [],
  matchSummaries: [],
  matchSummaryFingerprints: new Map(),
  lastError: null,
  connectionChecked: false,
};

let initPromise = null;
let redirectCheckPromise = null;
let pendingRedirectAuth = null;
let googlePopupPromise = null;
let profileWaiters = [];
const authListeners = new Set();
const REDIRECT_INTENT_KEY = 'cs2_fb_redirect_intent';

// In-memory-only Google Drive OAuth token cache (never stored in localStorage/sessionStorage)
let cachedDriveAccessToken = '';
let cachedDriveTokenExpiresAt = 0;
let cachedDriveUserEmail = '';

export function clearDriveAccessToken() {
  cachedDriveAccessToken = '';
  cachedDriveTokenExpiresAt = 0;
  cachedDriveUserEmail = '';
}

function setCachedDriveToken(token, email = '', expiresInSec = 3300) {
  const cleanTok = String(token || '').trim();
  if (!cleanTok) {
    clearDriveAccessToken();
    return '';
  }
  const ttlSec = Math.max(60, Number(expiresInSec) || 3300);
  cachedDriveAccessToken = cleanTok;
  cachedDriveTokenExpiresAt = Date.now() + ttlSec * 1000;
  cachedDriveUserEmail = String(email || '').trim().toLowerCase();
  return cleanTok;
}

export function getDriveAccessToken() {
  if (!cachedDriveAccessToken) return '';
  if (cachedDriveTokenExpiresAt && Date.now() >= cachedDriveTokenExpiresAt - 45_000) {
    return '';
  }
  return cachedDriveAccessToken;
}

function resolveProfileWaiters() {
  if (!profileWaiters.length) return;
  const waiters = profileWaiters.splice(0, profileWaiters.length);
  waiters.forEach((fn) => {
    try { fn(state.profile); } catch {}
  });
}

export function waitForProfileReady(timeoutMs = 2000) {
  if (state.profileReady || (state.authReady && !state.user)) {
    return Promise.resolve(state.profile);
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(state.profile), Math.max(200, Number(timeoutMs) || 2000));
    profileWaiters.push((prof) => {
      clearTimeout(timer);
      resolve(prof);
    });
  });
}

function isTopLevelWindow() {
  try {
    return typeof window !== 'undefined' && window.top === window.self;
  } catch {
    return false;
  }
}

function isLikelyMobileBrowser() {
  if (typeof navigator === 'undefined') return false;
  const ua = String(navigator.userAgent || '');
  if (/Android|iPhone|iPad|iPod|Mobile|CriOS|FxiOS|EdgiOS/i.test(ua)) return true;
  try {
    return Boolean(typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)')?.matches);
  } catch {
    return false;
  }
}

function saveRedirectIntent(intent = {}) {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.setItem(REDIRECT_INTENT_KEY, JSON.stringify({ ...intent, ts: Date.now() }));
  } catch {}
}

function peekRedirectIntent() {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(REDIRECT_INTENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.ts && Date.now() - Number(parsed.ts) > 10 * 60_000) {
      sessionStorage.removeItem(REDIRECT_INTENT_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function consumeRedirectIntent() {
  const intent = peekRedirectIntent();
  try {
    if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(REDIRECT_INTENT_KEY);
  } catch {}
  return intent;
}

function shouldFallbackToRedirect(err, startedAt = 0) {
  if (!isTopLevelWindow()) return false;
  const code = String(err?.code || '');
  const msg = String(err?.message || '');
  if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
    return true;
  }
  if (
    isLikelyMobileBrowser() &&
    (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request' || /popup/i.test(msg))
  ) {
    return startedAt > 0 && Date.now() - startedAt < 2200;
  }
  return false;
}

function buildFriendlyPopupError(err, locale = 'en') {
  const code = String(err?.code || err?.type || '');
  const isFa = locale === 'fa';
  if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment' || code === 'popup_failed_to_open') {
    if (!isTopLevelWindow()) {
      return new Error(
        isFa
          ? 'مرورگر داخل این قاب اجازهٔ باز شدن پنجرهٔ گوگل را نداد. لطفاً سایت را در تب مستقیم مرورگر باز کنید یا Pop-up را مجاز نمایید.'
          : 'Pop-up was blocked inside the embedded frame. Open the app in a direct browser tab or allow pop-ups and try again.'
      );
    }
    return new Error(
      isFa
        ? 'مرورگر اجازهٔ باز شدن پنجرهٔ گوگل را نداد. لطفاً Pop-up را برای این سایت فعال کنید.'
        : 'Browser blocked the Google sign-in window. Please allow pop-ups and try again.'
    );
  }
  if (code === 'auth/popup-closed-by-user' || code === 'popup_closed') {
    if (isLikelyMobileBrowser()) {
      return new Error(
        isFa
          ? 'پنجرهٔ ورود گوگل روی مرورگر موبایل بسته شد. اگر داخل مرورگر تلگرام/اینستاگرام هستید، لینک را در Chrome یا Safari باز کنید.'
          : 'The Google sign-in window closed on mobile. If using an in-app browser, open this link in Chrome or Safari.'
      );
    }
    return new Error(isFa ? 'پنجرهٔ ورود گوگل بسته شد.' : 'The Google sign-in window was closed.');
  }
  return err instanceof Error ? err : new Error(String(err || 'Google authentication failed'));
}

function normalizeClientId(raw) {
  return String(raw || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
}

function hasSeparatePublishedOAuthClient(cfg) {
  const personalClient = normalizeClientId(cfg?.personalDriveOAuthClientId || '');
  const fbClient = normalizeClientId(cfg?.oAuthClientId || '');
  return Boolean(personalClient && fbClient && personalClient !== fbClient);
}

function preloadGisScript() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return Promise.resolve(false);
  if (window.google?.accounts?.oauth2?.initTokenClient) return Promise.resolve(true);
  if (!gisPreloadPromise) {
    gisPreloadPromise = new Promise((resolve) => {
      const existing = document.querySelector(`script[src="${GIS_CLIENT_SRC}"]`);
      if (existing) {
        const done = () => resolve(Boolean(window.google?.accounts?.oauth2?.initTokenClient));
        existing.addEventListener('load', done, { once: true });
        existing.addEventListener('error', () => resolve(false), { once: true });
        setTimeout(done, 4500);
        return;
      }
      const s = document.createElement('script');
      s.src = GIS_CLIENT_SRC;
      s.async = true;
      s.defer = true;
      s.onload = () => resolve(Boolean(window.google?.accounts?.oauth2?.initTokenClient));
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
      setTimeout(() => resolve(Boolean(window.google?.accounts?.oauth2?.initTokenClient)), 4500);
    }).then((ok) => {
      if (!ok) gisPreloadPromise = null;
      return ok;
    });
  }
  return gisPreloadPromise;
}

function requestPublishedGisAccessToken(clientId, { prompt = 'select_account', hint = '', timeoutMs = 120_000 } = {}) {
  const oauth2 = typeof window !== 'undefined' ? window.google?.accounts?.oauth2 : null;
  if (!oauth2?.initTokenClient || !clientId) {
    return Promise.reject(new Error('Google Identity Services is unavailable'));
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
        const err = new Error('Google sign-in timed out');
        err.type = 'timeout';
        finish(reject, err);
      }, timeoutMs);
    }
    try {
      const client = oauth2.initTokenClient({
        client_id: clientId,
        scope: `openid email profile ${DRIVE_FILE_SCOPE}`,
        include_granted_scopes: true,
        hint,
        callback: (resp) => {
          if (resp?.access_token) {
            const expiresInSec = Math.max(60, Number(resp.expires_in) || 3300);
            finish(resolve, { token: resp.access_token, expiresInSec });
          } else {
            const err = new Error(resp?.error_description || resp?.error || 'Google sign-in did not return an access token');
            err.type = resp?.error || 'token_missing';
            finish(reject, err);
          }
        },
        error_callback: (error) => {
          const err = new Error(error?.message || 'Google sign-in window failed');
          err.type = error?.type || 'oauth_error';
          finish(reject, err);
        },
      });
      client.requestAccessToken(prompt ? { prompt } : {});
    } catch (err) {
      finish(reject, err);
    }
  });
}

function setupFirebaseWithConfig(cfg) {
  if (!cfg || !cfg.projectId || !cfg.apiKey || !cfg.firestoreDatabaseId) {
    return false;
  }
  if (state.initialized && state.app && state.db && state.auth && state.googleProvider) {
    if (hasSeparatePublishedOAuthClient(cfg)) void preloadGisScript();
    return true;
  }
  const app = getApps().length
    ? getApp()
    : initializeApp({
        projectId: cfg.projectId,
        appId: cfg.appId,
        apiKey: cfg.apiKey,
        authDomain: cfg.authDomain,
        storageBucket: cfg.storageBucket,
        messagingSenderId: cfg.messagingSenderId,
        measurementId: cfg.measurementId || undefined,
      });
  // CRITICAL: Always pass firestoreDatabaseId explicitly (never default to '(default)')
  const db = getFirestore(app, cfg.firestoreDatabaseId);
  const auth = getAuth(app);
  const googleProvider = new GoogleAuthProvider();
  // When Drive uses a separate published OAuth client (e.g. cs2-coach-4d3e0), never bundle drive.file onto Firebase's Auth client.
  if (!hasSeparatePublishedOAuthClient(cfg)) {
    googleProvider.addScope(DRIVE_FILE_SCOPE);
  } else {
    void preloadGisScript();
  }
  googleProvider.setCustomParameters({
    prompt: 'select_account',
    include_granted_scopes: 'true',
  });

  state.config = cfg;
  state.app = app;
  state.db = db;
  state.auth = auth;
  state.googleProvider = googleProvider;
  state.initialized = true;
  return true;
}

function notifyListeners() {
  const snapshot = getState();
  authListeners.forEach((cb) => {
    try { cb(snapshot); } catch (err) {
      console.warn('CS2Firebase listener error:', err);
    }
  });
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof window.CustomEvent === 'function') {
    try {
      window.dispatchEvent(new window.CustomEvent('cs2:firebase-auth-changed', { detail: snapshot }));
    } catch {}
  }
}

export function getState() {
  return {
    initialized: state.initialized,
    authReady: state.authReady,
    profileReady: state.profileReady,
    config: state.config,
    user: state.user,
    profile: state.profile,
    membership: state.membership,
    quota: state.quota,
    byokVault: state.byokVault,
    syncVault: state.syncVault,
    activeGoal: state.activeGoal,
    todos: state.todos,
    matchSummaries: state.matchSummaries,
    lastError: state.lastError,
  };
}

export function handleFirestoreError(error, operationType, path) {
  const currentUser = state.auth?.currentUser || null;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid ?? null,
      email: currentUser?.email ?? null,
      emailVerified: currentUser?.emailVerified ?? null,
      isAnonymous: currentUser?.isAnonymous ?? null,
      tenantId: currentUser?.tenantId ?? null,
      providerInfo: (currentUser?.providerData || []).map((provider) => ({
        providerId: provider.providerId ?? null,
        email: provider.email ?? null,
      })),
    },
    operationType,
    path: path ?? null,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function getActiveLocale() {
  try {
    const loc = window.CS2I18n?.getLocale?.() || document.documentElement?.lang || 'en';
    return BLUEPRINT_LIMITS.allowedLocales.includes(loc) ? loc : 'en';
  } catch {
    return 'en';
  }
}

function sanitizeDisplayName(rawName, email) {
  const cleaned = String(rawName || '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length >= BLUEPRINT_LIMITS.displayNameMin) {
    return cleaned.slice(0, BLUEPRINT_LIMITS.displayNameMax);
  }
  const emailPrefix = String(email || '').split('@')[0].replace(/[\u0000-\u001F\u007F<>]/g, '').trim();
  if (emailPrefix.length >= BLUEPRINT_LIMITS.displayNameMin) {
    return emailPrefix.slice(0, BLUEPRINT_LIMITS.displayNameMax);
  }
  return 'CS2 Player';
}

export function sanitizePublicUserProfileInput(user, existingProfile = null, overrides = {}) {
  const uid = String(user?.uid || existingProfile?.uid || '').trim();
  const email = String(user?.email || existingProfile?.email || '').trim();
  const resetToGoogle = Boolean(overrides.resetToGoogleIdentity);
  const googleDisplayName =
    user?.displayName ||
    (Array.isArray(user?.providerData) ? user.providerData.find((p) => p?.displayName)?.displayName : '') ||
    '';
  const googlePhotoUrl =
    user?.photoURL ||
    (Array.isArray(user?.providerData) ? user.providerData.find((p) => p?.photoURL)?.photoURL : '') ||
    '';
  const displayName = sanitizeDisplayName(
    resetToGoogle
      ? (overrides.displayName ?? googleDisplayName)
      : (overrides.displayName ?? existingProfile?.displayName ?? user?.displayName),
    email
  );

  const rawAvatar = String(
    resetToGoogle
      ? (overrides.avatarUrl ?? googlePhotoUrl)
      : (overrides.avatarUrl ?? existingProfile?.avatarUrl ?? user?.photoURL ?? '')
  ).trim();
  const avatarUrl =
    rawAvatar.length <= BLUEPRINT_LIMITS.avatarUrlMax && BLUEPRINT_LIMITS.avatarUrlPattern.test(rawAvatar)
      ? rawAvatar
      : '';

  const rawSteam = String(overrides.steamId64 ?? existingProfile?.steamId64 ?? '').trim();
  const steamId64 = BLUEPRINT_LIMITS.steamId64Pattern.test(rawSteam) ? rawSteam : '';

  const rawRankSys = String(overrides.rankSystem ?? existingProfile?.rankSystem ?? 'unranked').trim();
  const rankSystem = BLUEPRINT_LIMITS.rankSystems.includes(rawRankSys) ? rawRankSys : 'unranked';

  const rawRankLabel = String(overrides.rankLabel ?? existingProfile?.rankLabel ?? '').trim();
  const rankLabel =
    rawRankLabel.length <= BLUEPRINT_LIMITS.rankLabelMax && BLUEPRINT_LIMITS.rankLabelPattern.test(rawRankLabel)
      ? rawRankLabel
      : '';

  const rawTier = String(overrides.rankTierId ?? existingProfile?.rankTierId ?? 'unranked').trim();
  const rankTierId = BLUEPRINT_LIMITS.rankTiers.includes(rawTier) ? rawTier : 'unranked';

  const rawRole = String(overrides.mainRole ?? existingProfile?.mainRole ?? 'flex').trim();
  const mainRole = BLUEPRINT_LIMITS.mainRoles.includes(rawRole) ? rawRole : 'flex';

  const rawMaps = Array.isArray(overrides.preferredMaps ?? existingProfile?.preferredMaps)
    ? (overrides.preferredMaps ?? existingProfile?.preferredMaps)
    : [];
  const preferredMaps = [...new Set(rawMaps.map((m) => String(m || '').trim().toLowerCase()))]
    .filter((m) => BLUEPRINT_LIMITS.allowedMaps.includes(m))
    .slice(0, BLUEPRINT_LIMITS.preferredMapsMax);

  const rawLocale = String(overrides.preferredLocale ?? existingProfile?.preferredLocale ?? getActiveLocale()).trim();
  const preferredLocale = BLUEPRINT_LIMITS.allowedLocales.includes(rawLocale) ? rawLocale : 'en';

  const rawDriveRootId = String(overrides.driveRootFolderId ?? existingProfile?.driveRootFolderId ?? '').trim();
  const driveRootFolderId =
    rawDriveRootId.length <= BLUEPRINT_LIMITS.driveFileIdMax && BLUEPRINT_LIMITS.driveFileIdPattern.test(rawDriveRootId)
      ? rawDriveRootId
      : '';

  return {
    uid,
    email,
    displayName,
    avatarUrl,
    steamId64,
    rankSystem,
    rankLabel,
    rankTierId,
    mainRole,
    preferredMaps,
    preferredLocale,
    onboardingCompleted: Boolean(overrides.onboardingCompleted ?? existingProfile?.onboardingCompleted ?? false),
    driveFolderLinked: Boolean(overrides.driveFolderLinked ?? existingProfile?.driveFolderLinked ?? false),
    driveRootFolderId,
  };
}

export function normalizeBlueprintMapId(rawMap) {
  const s = String(rawMap || '').trim().toLowerCase()
    .replace(/^map[-_]/, '')
    .replace(/^de_/, '')
    .replace(/\s+/g, '');
  if (!s) return '';
  if (s === 'dustii' || s === 'dust-ii' || s === 'dust_ii' || s === 'dust_2' || s === 'dust-2' || s === 'dust2') return 'dust2';
  return BLUEPRINT_LIMITS.allowedMaps.includes(s) ? s : '';
}

export function sanitizeGoalId(rawId) {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, BLUEPRINT_LIMITS.goalIdMax);
  if (cleaned.length >= BLUEPRINT_LIMITS.goalIdMin && BLUEPRINT_LIMITS.goalIdPattern.test(cleaned)) {
    return cleaned;
  }
  return `goal_${Date.now().toString(36)}`;
}

export function sanitizeUserGoalInput(rawGoal, ownerUid, goalIdOverride = '') {
  const uid = String(ownerUid || '').trim();
  const id = sanitizeGoalId(goalIdOverride || rawGoal?.id || '');
  const textRaw = String(rawGoal?.text || '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, BLUEPRINT_LIMITS.goalTextMax);
  if (textRaw.length < BLUEPRINT_LIMITS.goalTextMin) {
    throw new Error('Goal text must be at least 2 characters');
  }
  const metricRaw = String(rawGoal?.metricKey || 'custom')
    .trim()
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .slice(0, BLUEPRINT_LIMITS.goalMetricKeyMax);
  const metricKey =
    metricRaw.length >= BLUEPRINT_LIMITS.goalMetricKeyMin && BLUEPRINT_LIMITS.goalMetricKeyPattern.test(metricRaw)
      ? metricRaw
      : 'custom';
  const rawStatus = String(rawGoal?.status || rawGoal?.evaluation?.status || 'active').trim().toLowerCase();
  let status = 'active';
  if (rawStatus === 'achieved') status = 'achieved';
  else if (rawStatus === 'missed' || rawStatus === 'retry' || rawStatus === 'close') status = 'missed';
  else if (rawStatus === 'archived') status = 'archived';

  const docData = {
    id,
    ownerUid: uid,
    text: textRaw,
    metricKey,
    status,
  };
  if (rawGoal?.targetValue !== null && rawGoal?.targetValue !== undefined && rawGoal?.targetValue !== '') {
    const tv = Number(rawGoal.targetValue);
    if (Number.isFinite(tv)) docData.targetValue = tv;
  }
  if (rawGoal?.baselineValue !== null && rawGoal?.baselineValue !== undefined && rawGoal?.baselineValue !== '') {
    const bv = Number(rawGoal.baselineValue);
    if (Number.isFinite(bv)) docData.baselineValue = bv;
  }
  const noteRaw = String(rawGoal?.evaluationNote ?? rawGoal?.evaluation?.summary ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, BLUEPRINT_LIMITS.goalEvaluationNoteMax);
  if (noteRaw) docData.evaluationNote = noteRaw;
  return docData;
}

export function sanitizeMatchSummaryId(rawId) {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_:-]/g, '_')
    .slice(0, BLUEPRINT_LIMITS.matchIdMax);
  if (cleaned.length >= BLUEPRINT_LIMITS.matchIdMin && BLUEPRINT_LIMITS.matchIdPattern.test(cleaned)) {
    return cleaned;
  }
  return '';
}

function clampInt(val, min, max) {
  const n = Math.round(Number(val) || 0);
  return Math.max(min, Math.min(max, n));
}

function clampNum(val, min, max, decimals = 2) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  const f = Math.pow(10, decimals);
  return Math.max(min, Math.min(max, Math.round(n * f) / f));
}

export function sanitizePersonalMatchSummaryInput(rawMatch, ownerUid) {
  const uid = String(ownerUid || '').trim();
  const id = sanitizeMatchSummaryId(rawMatch?.id || '');
  const mapId = normalizeBlueprintMapId(rawMatch?.mapId || rawMatch?.mapName || '');
  if (!id || !mapId) return null;

  const rawPlayed = String(rawMatch?.playedAt || rawMatch?.date || new Date().toISOString())
    .trim()
    .replace(/[^0-9T:+.Z-]/g, '')
    .slice(0, BLUEPRINT_LIMITS.playedAtMax);
  const playedAt =
    rawPlayed.length >= BLUEPRINT_LIMITS.playedAtMin && BLUEPRINT_LIMITS.playedAtPattern.test(rawPlayed)
      ? rawPlayed
      : new Date().toISOString();

  const scoreTeam = clampInt(rawMatch?.scoreTeam ?? rawMatch?.team1Score ?? 0, 0, 100);
  const scoreEnemy = clampInt(rawMatch?.scoreEnemy ?? rawMatch?.team2Score ?? 0, 0, 100);

  const rawResult = String(rawMatch?.result || '').trim().toUpperCase();
  let result = 'T';
  if (rawResult === 'W' || rawResult === 'WIN') result = 'W';
  else if (rawResult === 'L' || rawResult === 'LOSS') result = 'L';
  else if (scoreTeam > scoreEnemy) result = 'W';
  else if (scoreEnemy > scoreTeam) result = 'L';

  const st = rawMatch?.stats && typeof rawMatch.stats === 'object' ? rawMatch.stats : rawMatch;
  const kills = clampInt(st?.kills ?? 0, 0, 200);
  const deaths = clampInt(st?.deaths ?? 0, 0, 200);
  const assists = clampInt(st?.assists ?? 0, 0, 200);
  const adr = clampNum(st?.adr ?? 0, 0, 1000, 1);
  const kdRaw = st?.kd !== undefined && st?.kd !== null && st?.kd !== ''
    ? Number(st.kd)
    : (deaths > 0 ? kills / deaths : kills);
  const kd = clampNum(kdRaw, 0, 200, 2);

  const rawDriveId = String(rawMatch?.driveFileId || rawMatch?.demoArchive?.overviewFileId || '').trim();
  const driveFileId =
    rawDriveId.length <= BLUEPRINT_LIMITS.driveFileIdMax && BLUEPRINT_LIMITS.driveFileIdPattern.test(rawDriveId)
      ? rawDriveId
      : '';

  const rawExternalMatchKey = String(rawMatch?.externalMatchKey || rawMatch?.external_match_key || '').trim();
  const externalMatchKey =
    rawExternalMatchKey.length >= 4 &&
    rawExternalMatchKey.length <= BLUEPRINT_LIMITS.externalMatchKeyMax &&
    BLUEPRINT_LIMITS.externalMatchKeyPattern.test(rawExternalMatchKey)
      ? rawExternalMatchKey
      : '';

  const rawSourceSha256 = String(rawMatch?.sourceSha256 || rawMatch?.source_sha256 || '').trim().toLowerCase();
  const sourceSha256 =
    rawSourceSha256.length === BLUEPRINT_LIMITS.sourceSha256Max && BLUEPRINT_LIMITS.sourceSha256Pattern.test(rawSourceSha256)
      ? rawSourceSha256
      : '';

  const out = {
    id,
    ownerUid: uid,
    mapId,
    playedAt,
    scoreTeam,
    scoreEnemy,
    result,
    kills,
    deaths,
    assists,
    adr,
    kd,
  };
  if (driveFileId) out.driveFileId = driveFileId;
  if (externalMatchKey) out.externalMatchKey = externalMatchKey;
  if (sourceSha256) out.sourceSha256 = sourceSha256;
  return out;
}

function matchSummaryFingerprint(s) {
  return [
    s.mapId,
    s.playedAt,
    s.scoreTeam,
    s.scoreEnemy,
    s.result,
    s.kills,
    s.deaths,
    s.assists,
    s.adr,
    s.kd,
    s.driveFileId || '',
    s.externalMatchKey || '',
    s.sourceSha256 || '',
  ].join('|');
}

function requireVerifiedFirebaseUser() {
  const user = state.auth?.currentUser;
  if (!state.db || !state.authReady || !user || !user.uid || !user.emailVerified) {
    return null;
  }
  return user;
}

export async function loadActiveUserGoals() {
  const user = requireVerifiedFirebaseUser();
  if (!user) return [];
  const uid = user.uid;
  const colPath = `users/${uid}/goals`;
  try {
    const q = query(
      collection(state.db, 'users', uid, 'goals'),
      where('ownerUid', '==', uid),
      limit(20)
    );
    const snap = await getDocs(q);
    const docs = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
    const activeList = docs
      .filter((g) => g.status === 'active')
      .sort((a, b) => {
        const ta = a.updatedAt?.toMillis ? a.updatedAt.toMillis() : Date.parse(a.updatedAt || 0) || 0;
        const tb = b.updatedAt?.toMillis ? b.updatedAt.toMillis() : Date.parse(b.updatedAt || 0) || 0;
        return tb - ta;
      });
    state.activeGoal = activeList[0] || null;
    state.activeGoals = activeList;
    return activeList;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function loadActiveUserGoal() {
  const list = await loadActiveUserGoals();
  return list[0] || null;
}

export async function saveUserGoal(rawGoal) {
  const user = requireVerifiedFirebaseUser();
  if (!user) throw new Error('Verified authenticated Firebase user is required');
  const uid = user.uid;
  await ensureUserProfile(user);

  const sanitized = sanitizeUserGoalInput({ ...rawGoal, status: 'active' }, uid, rawGoal?.id || '');
  const docPath = `users/${uid}/goals/${sanitized.id}`;
  const ref = doc(state.db, 'users', uid, 'goals', sanitized.id);

  let existing = null;
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) existing = snap.data();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }

  if (existing && existing.status === 'active') {
    const patch = {
      text: sanitized.text,
      metricKey: sanitized.metricKey,
      status: 'active',
      updatedAt: serverTimestamp(),
    };
    if (Object.prototype.hasOwnProperty.call(sanitized, 'targetValue')) patch.targetValue = sanitized.targetValue;
    if (Object.prototype.hasOwnProperty.call(sanitized, 'baselineValue')) patch.baselineValue = sanitized.baselineValue;
    if (Object.prototype.hasOwnProperty.call(sanitized, 'evaluationNote')) patch.evaluationNote = sanitized.evaluationNote;
    try {
      await updateDoc(ref, patch);
      const saved = { ...existing, ...patch, updatedAt: new Date().toISOString() };
      state.activeGoal = saved;
      notifyListeners();
      return saved;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, docPath);
    }
  }

  const createId = existing ? `goal_${Date.now().toString(36)}` : sanitized.id;
  const createRef = doc(state.db, 'users', uid, 'goals', createId);
  const createPath = `users/${uid}/goals/${createId}`;
  const createPayload = {
    ...sanitized,
    id: createId,
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(createRef, createPayload);
    const nowIso = new Date().toISOString();
    const saved = { ...createPayload, createdAt: nowIso, updatedAt: nowIso };
    state.activeGoal = saved;
    notifyListeners();
    return saved;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, createPath);
  }
}

export async function updateUserGoalEvaluation(goalId, { status = 'active', evaluationNote = '' } = {}) {
  const user = requireVerifiedFirebaseUser();
  if (!user) return null;
  const uid = user.uid;
  const cleanId = sanitizeGoalId(goalId || state.activeGoal?.id || '');
  const ref = doc(state.db, 'users', uid, 'goals', cleanId);
  const docPath = `users/${uid}/goals/${cleanId}`;
  let existing = null;
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    existing = snap.data();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }
  if (!existing || existing.status !== 'active') return null;

  const rawStatus = String(status || 'active').trim().toLowerCase();
  const nextStatus = rawStatus === 'achieved' ? 'achieved' : (rawStatus === 'archived' ? 'archived' : 'missed');
  const note = String(evaluationNote || '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, BLUEPRINT_LIMITS.goalEvaluationNoteMax);
  const patch = { status: nextStatus, updatedAt: serverTimestamp() };
  if (note) patch.evaluationNote = note;
  try {
    await updateDoc(ref, patch);
    const updated = { ...existing, ...patch, updatedAt: new Date().toISOString() };
    state.activeGoal = nextStatus === 'active' ? updated : null;
    notifyListeners();
    return updated;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

export async function deleteUserGoal(goalId = '') {
  const user = requireVerifiedFirebaseUser();
  if (!user) throw new Error('Verified authenticated Firebase user is required');
  const uid = user.uid;
  const targetIds = new Set();
  if (goalId) {
    const cleaned = sanitizeGoalId(goalId);
    if (cleaned) targetIds.add(cleaned);
  } else {
    if (state.activeGoal?.id) targetIds.add(String(state.activeGoal.id));
    try {
      const q = query(
        collection(state.db, 'users', uid, 'goals'),
        where('ownerUid', '==', uid),
        limit(20)
      );
      const snap = await getDocs(q);
      snap.docs.forEach((d) => {
        if (d.data()?.status === 'active') targetIds.add(d.id);
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, `users/${uid}/goals`);
    }
  }
  for (const id of targetIds) {
    const docPath = `users/${uid}/goals/${id}`;
    try {
      await deleteDoc(doc(state.db, 'users', uid, 'goals', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, docPath);
    }
  }
  state.activeGoal = null;
  notifyListeners();
  return true;
}

export function sanitizeTodoId(rawId) {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, BLUEPRINT_LIMITS.todoIdMax);
  if (cleaned.length >= BLUEPRINT_LIMITS.todoIdMin && BLUEPRINT_LIMITS.todoIdPattern.test(cleaned)) {
    return cleaned;
  }
  return `todo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function sanitizeUserTodoInput(rawTodo, ownerUid, todoIdOverride = '') {
  const uid = String(ownerUid || '').trim();
  const id = sanitizeTodoId(todoIdOverride || rawTodo?.id || '');
  const textRaw = String(rawTodo?.text || '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, BLUEPRINT_LIMITS.todoTextMax);
  if (textRaw.length < BLUEPRINT_LIMITS.todoTextMin) {
    throw new Error('Todo text must be at least 2 characters');
  }
  const descRaw = String(rawTodo?.description || '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, BLUEPRINT_LIMITS.todoDescMax);
  const srcRaw = String(rawTodo?.source || 'manual').trim().toLowerCase();
  const source = BLUEPRINT_LIMITS.todoSources.includes(srcRaw) ? srcRaw : 'manual';
  const payload = { id, ownerUid: uid, text: textRaw, source };
  if (descRaw) payload.description = descRaw;
  return payload;
}

export async function loadUserTodos() {
  const user = requireVerifiedFirebaseUser();
  if (!user) return [];
  const uid = user.uid;
  const colPath = `users/${uid}/todos`;
  try {
    const q = query(
      collection(state.db, 'users', uid, 'todos'),
      where('ownerUid', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    const items = snap.docs
      .map((d) => ({ ...d.data(), id: d.id }))
      .sort((a, b) => {
        const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : Date.parse(a.createdAt || 0) || 0;
        const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : Date.parse(b.createdAt || 0) || 0;
        return tb - ta;
      });
    state.todos = items;
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function saveUserTodo(rawTodo) {
  const user = requireVerifiedFirebaseUser();
  if (!user) throw new Error('Verified authenticated Firebase user is required');
  const uid = user.uid;
  await ensureUserProfile(user);

  const sanitized = sanitizeUserTodoInput(rawTodo, uid, rawTodo?.id || '');
  const ref = doc(state.db, 'users', uid, 'todos', sanitized.id);
  const docPath = `users/${uid}/todos/${sanitized.id}`;
  const payload = {
    ...sanitized,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(ref, payload);
    const nowIso = new Date().toISOString();
    const saved = { ...payload, createdAt: nowIso, updatedAt: nowIso };
    state.todos = [saved, ...state.todos.filter((t) => String(t.id) !== saved.id)];
    notifyListeners();
    return saved;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function deleteUserTodo(todoId) {
  const user = requireVerifiedFirebaseUser();
  if (!user) throw new Error('Verified authenticated Firebase user is required');
  const uid = user.uid;
  const cleanId = sanitizeTodoId(todoId);
  if (!cleanId) return false;
  const docPath = `users/${uid}/todos/${cleanId}`;
  try {
    await deleteDoc(doc(state.db, 'users', uid, 'todos', cleanId));
    state.todos = state.todos.filter((t) => String(t.id) !== cleanId);
    notifyListeners();
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function listPersonalMatchSummaries({ forceReload = false } = {}) {
  const user = requireVerifiedFirebaseUser();
  if (!user) return [];
  if (!forceReload && state.matchSummaries.length > 0 && state.matchSummaryFingerprints.size > 0) {
    return state.matchSummaries;
  }
  const uid = user.uid;
  const colPath = `users/${uid}/matches`;
  try {
    const q = query(
      collection(state.db, 'users', uid, 'matches'),
      where('ownerUid', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    const items = snap.docs
      .map((d) => ({ ...d.data(), id: d.id }))
      .sort((a, b) => String(b.playedAt || '').localeCompare(String(a.playedAt || '')));
    const nextFp = new Map();
    items.forEach((m) => nextFp.set(String(m.id), matchSummaryFingerprint(m)));
    state.matchSummaries = items;
    state.matchSummaryFingerprints = nextFp;
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function upsertPersonalMatchSummary(rawMatch) {
  const user = requireVerifiedFirebaseUser();
  if (!user) return null;
  const uid = user.uid;
  const sanitized = sanitizePersonalMatchSummaryInput(rawMatch, uid);
  if (!sanitized) return null;

  const fp = matchSummaryFingerprint(sanitized);
  if (state.matchSummaryFingerprints.get(sanitized.id) === fp) {
    return sanitized;
  }

  // Prevent creating duplicate PersonalMatchSummary docs for the same externalMatchKey or sourceSha256
  if (sanitized.externalMatchKey || sanitized.sourceSha256) {
    const duplicate = state.matchSummaries.find(
      (m) =>
        String(m.id) !== sanitized.id &&
        ((sanitized.externalMatchKey && m.externalMatchKey === sanitized.externalMatchKey) ||
          (sanitized.sourceSha256 && m.sourceSha256 === sanitized.sourceSha256))
    );
    if (duplicate) {
      return duplicate;
    }
  }

  await ensureUserProfile(user);
  const docPath = `users/${uid}/matches/${sanitized.id}`;
  const ref = doc(state.db, 'users', uid, 'matches', sanitized.id);
  let exists = false;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }

  if (exists) {
    const patch = {
      mapId: sanitized.mapId,
      playedAt: sanitized.playedAt,
      scoreTeam: sanitized.scoreTeam,
      scoreEnemy: sanitized.scoreEnemy,
      result: sanitized.result,
      kills: sanitized.kills,
      deaths: sanitized.deaths,
      assists: sanitized.assists,
      adr: sanitized.adr,
      kd: sanitized.kd,
      driveFileId: sanitized.driveFileId || '',
      externalMatchKey: sanitized.externalMatchKey || '',
      sourceSha256: sanitized.sourceSha256 || '',
      updatedAt: serverTimestamp(),
    };
    try {
      await updateDoc(ref, patch);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, docPath);
    }
  } else {
    try {
      await setDoc(ref, {
        ...sanitized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, docPath);
    }
  }

  state.matchSummaryFingerprints.set(sanitized.id, fp);
  state.matchSummaries = [
    sanitized,
    ...state.matchSummaries.filter((m) => String(m.id) !== sanitized.id),
  ].sort((a, b) => String(b.playedAt || '').localeCompare(String(a.playedAt || '')));
  return sanitized;
}

export async function deletePersonalMatchSummary(matchId) {
  const user = requireVerifiedFirebaseUser();
  if (!user) return false;
  const uid = user.uid;
  const id = sanitizeMatchSummaryId(matchId);
  if (!id) return false;
  const docPath = `users/${uid}/matches/${id}`;
  try {
    await deleteDoc(doc(state.db, 'users', uid, 'matches', id));
    state.matchSummaryFingerprints.delete(id);
    state.matchSummaries = state.matchSummaries.filter((m) => String(m.id) !== id);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function syncPersonalMatchSummaries(matches = []) {
  const user = requireVerifiedFirebaseUser();
  if (!user || !Array.isArray(matches) || !matches.length) return { synced: 0, skipped: 0 };
  if (state.matchSummaryFingerprints.size === 0) {
    await listPersonalMatchSummaries({ forceReload: true }).catch(() => []);
  }
  let synced = 0;
  let skipped = 0;
  // Bound batch sync to the 50 most recent matches for Firestore free-tier quota efficiency
  for (const raw of matches.slice(0, 50)) {
    const sanitized = sanitizePersonalMatchSummaryInput(raw, user.uid);
    if (!sanitized) {
      skipped += 1;
      continue;
    }
    if (state.matchSummaryFingerprints.get(sanitized.id) === matchSummaryFingerprint(sanitized)) {
      skipped += 1;
      continue;
    }
    await upsertPersonalMatchSummary(raw);
    synced += 1;
  }
  return { synced, skipped };
}

export async function testConnection() {
  if (!state.db) return false;
  try {
    await getDocFromServer(doc(state.db, 'test', 'connection'));
    state.connectionChecked = true;
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    state.connectionChecked = true;
    return false;
  }
}

export async function loadUserSystemState(uid) {
  if (!state.db || !state.authReady || !state.auth?.currentUser || state.auth.currentUser.uid !== uid) {
    return { membership: null, quota: null, byokVault: null, syncVault: null };
  }
  const membershipPath = `users/${uid}/system/membership`;
  const quotaPath = `users/${uid}/system/quota`;
  const vaultPath = `users/${uid}/vault/gemini`;
  const syncVaultPath = `users/${uid}/vault/sync`;
  let membership = null;
  let quota = null;
  let byokVault = null;
  let syncVault = null;
  try {
    const snap = await getDoc(doc(state.db, 'users', uid, 'system', 'membership'));
    membership = snap.exists() ? snap.data() : { isLobbyMember: false, linkedLobbyPlayerId: '' };
  } catch (err) {
    if (String(err?.code || '').includes('permission-denied')) {
      handleFirestoreError(err, OperationType.GET, membershipPath);
    }
  }
  try {
    const snap = await getDoc(doc(state.db, 'users', uid, 'system', 'quota'));
    quota = snap.exists() ? snap.data() : null;
  } catch (err) {
    if (String(err?.code || '').includes('permission-denied')) {
      handleFirestoreError(err, OperationType.GET, quotaPath);
    }
  }
  try {
    const snap = await getDoc(doc(state.db, 'users', uid, 'vault', 'gemini'));
    byokVault = snap.exists() ? snap.data() : null;
  } catch (err) {
    if (String(err?.code || '').includes('permission-denied')) {
      handleFirestoreError(err, OperationType.GET, vaultPath);
    }
  }
  try {
    const snap = await getDoc(doc(state.db, 'users', uid, 'vault', 'sync'));
    syncVault = snap.exists() ? snap.data() : null;
  } catch (err) {
    if (String(err?.code || '').includes('permission-denied')) {
      handleFirestoreError(err, OperationType.GET, syncVaultPath);
    }
  }
  state.membership = membership;
  state.quota = quota;
  state.byokVault = byokVault;
  state.syncVault = syncVault;
  return { membership, quota, byokVault, syncVault };
}

export async function saveByokVault(vault) {
  const user = requireVerifiedFirebaseUser();
  if (!user) throw new Error('Verified authenticated Firebase user is required');
  if (!vault || !vault.iv || !vault.tag || !vault.ct) {
    throw new Error('Encrypted BYOK vault payload is incomplete');
  }
  const uid = user.uid;
  await ensureUserProfile(user);
  const docPath = `users/${uid}/vault/gemini`;
  const ref = doc(state.db, 'users', uid, 'vault', 'gemini');
  const payload = {
    ownerUid: uid,
    v: 1,
    iv: String(vault.iv || '').trim(),
    tag: String(vault.tag || '').trim(),
    ct: String(vault.ct || '').trim(),
    maskedKey: String(vault.maskedKey || '').trim().slice(0, 24),
    lastTestOk: Boolean(vault.lastTestOk),
    lastTestedAt: String(vault.lastTestedAt || '').trim().slice(0, 40),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(ref, payload);
    state.byokVault = { ...payload, updatedAt: new Date().toISOString() };
    notifyListeners();
    return state.byokVault;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function deleteByokVault() {
  const user = requireVerifiedFirebaseUser();
  if (!user) return false;
  const uid = user.uid;
  const docPath = `users/${uid}/vault/gemini`;
  try {
    await deleteDoc(doc(state.db, 'users', uid, 'vault', 'gemini'));
  } catch (error) {
    if (!String(error?.code || '').includes('not-found')) {
      handleFirestoreError(error, OperationType.DELETE, docPath);
    }
  }
  state.byokVault = null;
  notifyListeners();
  return true;
}

const VALID_SYNC_VAULT_STATUSES = new Set([
  'idle',
  'synced',
  'up_to_date',
  'demo_expired',
  'auth_error',
  'error',
]);
const SYNC_VAULT_STEAM_RE = /^7656119[0-9]{10}$/;
const SYNC_VAULT_ISO_RE = /^[0-9T:+.Z-]+$/;

export async function saveSyncVault(vault) {
  const user = requireVerifiedFirebaseUser();
  if (!user) throw new Error('Verified authenticated Firebase user is required');
  if (!vault || !vault.iv || !vault.tag || !vault.ct) {
    throw new Error('Encrypted Sync vault payload is incomplete');
  }
  const uid = user.uid;
  await ensureUserProfile(user);
  const docPath = `users/${uid}/vault/sync`;
  const ref = doc(state.db, 'users', uid, 'vault', 'sync');
  const rawStatus = String(vault.lastSyncStatus || 'idle').trim();
  const safeStatus = VALID_SYNC_VAULT_STATUSES.has(rawStatus) ? rawStatus : 'idle';
  const rawLastSyncAt = String(vault.lastSyncAt || '').trim().slice(0, 40);
  const safeLastSyncAt = rawLastSyncAt && SYNC_VAULT_ISO_RE.test(rawLastSyncAt) ? rawLastSyncAt : '';
  const rawSteam = String(vault.steamId64 || '').trim();
  const safeSteam = SYNC_VAULT_STEAM_RE.test(rawSteam) ? rawSteam : '';
  const payload = {
    ownerUid: uid,
    v: 1,
    iv: String(vault.iv || '').trim(),
    tag: String(vault.tag || '').trim(),
    ct: String(vault.ct || '').trim(),
    maskedAuthCode: String(vault.maskedAuthCode || '').trim().slice(0, 24),
    hasAuthCode: Boolean(vault.hasAuthCode),
    hasShareCode: Boolean(vault.hasShareCode),
    steamId64: safeSteam,
    faceitLinked: Boolean(vault.faceitLinked),
    lastSyncStatus: safeStatus,
    lastSyncAt: safeLastSyncAt,
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(ref, payload);
    state.syncVault = { ...payload, updatedAt: new Date().toISOString() };
    notifyListeners();
    return state.syncVault;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function deleteSyncVault() {
  const user = requireVerifiedFirebaseUser();
  if (!user) return false;
  const uid = user.uid;
  const docPath = `users/${uid}/vault/sync`;
  try {
    await deleteDoc(doc(state.db, 'users', uid, 'vault', 'sync'));
  } catch (error) {
    if (!String(error?.code || '').includes('not-found')) {
      handleFirestoreError(error, OperationType.DELETE, docPath);
    }
  }
  state.syncVault = null;
  notifyListeners();
  return true;
}

export async function deleteCurrentUserAccountData() {
  const user = state.auth?.currentUser;
  if (!user || !user.uid || !state.db) {
    return { ok: false, authDeleted: false, reason: 'not_signed_in' };
  }
  const uid = user.uid;

  // Delete owner-scoped subcollections cleanly (bounded multi-batch cap prevents runaway loops)
  const deleteSubcol = async (subName) => {
    let deletedCount = 0;
    try {
      const colRef = collection(state.db, 'users', uid, subName);
      for (let batchIdx = 0; batchIdx < 5; batchIdx += 1) {
        const q = query(colRef, where('ownerUid', '==', uid), limit(500));
        const snap = await getDocs(q);
        if (!snap || snap.empty) break;
        for (const d of snap.docs) {
          await deleteDoc(doc(state.db, 'users', uid, subName, d.id)).catch(() => {});
          deletedCount += 1;
        }
        if (snap.size < 500) break;
      }
    } catch {}
    return deletedCount;
  };

  const goalsPurged = await deleteSubcol('goals');
  const todosPurged = await deleteSubcol('todos');
  const matchesPurged = await deleteSubcol('matches');
  const pendingImportsPurged = await deleteSubcol('pending_imports');
  await deleteDoc(doc(state.db, 'users', uid, 'vault', 'gemini')).catch(() => {});
  await deleteDoc(doc(state.db, 'users', uid, 'vault', 'sync')).catch(() => {});
  await deleteDoc(doc(state.db, 'users', uid)).catch(() => {});

  state.profile = null;
  state.byokVault = null;
  state.syncVault = null;
  state.membership = null;
  state.quota = null;

  let authDeleted = false;
  let code = '';
  try {
    await deleteUser(user);
    authDeleted = true;
  } catch (err) {
    code = String(err?.code || '');
    await firebaseSignOut(state.auth).catch(() => {});
  }
  notifyListeners();
  return {
    ok: true,
    authDeleted,
    code,
    purgedCollections: {
      goals: goalsPurged,
      todos: todosPurged,
      matches: matchesPurged,
      pending_imports: pendingImportsPurged,
      vaults: 2,
    },
  };
}

export async function ensureUserProfile(user = state.auth?.currentUser, overrides = {}) {
  if (!state.db || !user || !user.uid) return null;
  if (!user.emailVerified) return null;
  const uid = user.uid;
  const docPath = `users/${uid}`;
  const ref = doc(state.db, 'users', uid);

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }

  if (snap && snap.exists()) {
    state.profile = snap.data();
    return state.profile;
  }

  const sanitized = sanitizePublicUserProfileInput(user, null, overrides);
  if (!BLUEPRINT_LIMITS.uidPattern.test(sanitized.uid) || sanitized.uid.length < BLUEPRINT_LIMITS.uidMin) {
    throw new Error('Invalid Firebase UID');
  }
  if (!BLUEPRINT_LIMITS.emailPattern.test(sanitized.email) || sanitized.email.length < BLUEPRINT_LIMITS.emailMin) {
    throw new Error('Verified Google email is required');
  }

  const payload = {
    ...sanitized,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }

  try {
    const createdSnap = await getDoc(ref);
    state.profile = createdSnap.exists() ? createdSnap.data() : sanitized;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }
  return state.profile;
}

export async function updateUserProfile(patch = {}) {
  const user = state.auth?.currentUser;
  if (!state.db || !state.authReady || !user || !user.uid || !user.emailVerified) {
    throw new Error('Verified authenticated Firebase user is required');
  }
  const uid = user.uid;
  const docPath = `users/${uid}`;
  const ref = doc(state.db, 'users', uid);
  const baseProfile = state.profile || (await ensureUserProfile(user));
  const sanitized = sanitizePublicUserProfileInput(user, baseProfile, patch);
  const allowedUpdate = {
    displayName: sanitized.displayName,
    avatarUrl: sanitized.avatarUrl,
    steamId64: sanitized.steamId64,
    rankSystem: sanitized.rankSystem,
    rankLabel: sanitized.rankLabel,
    rankTierId: sanitized.rankTierId,
    mainRole: sanitized.mainRole,
    preferredMaps: sanitized.preferredMaps,
    preferredLocale: sanitized.preferredLocale,
    onboardingCompleted: sanitized.onboardingCompleted,
    driveFolderLinked: sanitized.driveFolderLinked,
    driveRootFolderId: sanitized.driveRootFolderId,
    updatedAt: serverTimestamp(),
  };
  try {
    await updateDoc(ref, allowedUpdate);
    const updatedSnap = await getDoc(ref);
    state.profile = updatedSnap.exists() ? updatedSnap.data() : { ...baseProfile, ...allowedUpdate };
    notifyListeners();
    return state.profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

async function exchangeServerGoogleSession(tokenOrPayload, { remember = true, locale = '' } = {}) {
  const payload =
    tokenOrPayload && typeof tokenOrPayload === 'object'
      ? {
          ...(tokenOrPayload.idToken ? { idToken: tokenOrPayload.idToken } : {}),
          ...(tokenOrPayload.googleAccessToken ? { googleAccessToken: tokenOrPayload.googleAccessToken } : {}),
          remember: Boolean(tokenOrPayload.remember ?? remember),
          locale: tokenOrPayload.locale || locale,
        }
      : {
          idToken: String(tokenOrPayload || ''),
          remember: Boolean(remember),
          locale,
        };
  const activeLocale = BLUEPRINT_LIMITS.allowedLocales.includes(payload.locale) ? payload.locale : getActiveLocale();
  const resp = await fetch('/api/auth/google', {
    method: 'POST',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      'X-CS2-Locale': activeLocale,
    },
    body: JSON.stringify({
      ...(payload.idToken ? { idToken: payload.idToken } : {}),
      ...(payload.googleAccessToken ? { googleAccessToken: payload.googleAccessToken } : {}),
      remember: Boolean(payload.remember),
      locale: activeLocale,
    }),
  });
  const data = await resp.json().catch(() => null);
  if (!resp.ok || !data?.ok) {
    throw new Error(data?.error || 'Server Google authentication failed');
  }
  return data;
}

async function processRedirectResultIfAny() {
  if (!state.auth) return null;
  if (redirectCheckPromise) return redirectCheckPromise;
  redirectCheckPromise = (async () => {
    const intent = peekRedirectIntent();
    try {
      const result = await getRedirectResult(state.auth);
      if (!result?.user) {
        if (intent) consumeRedirectIntent();
        return null;
      }
      const user = result.user;
      if (!user.emailVerified) {
        if (intent) consumeRedirectIntent();
        return null;
      }
      consumeRedirectIntent();
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const driveAccessToken = setCachedDriveToken(credential?.accessToken || '', user.email || '', 3300);
      const activeLocale = BLUEPRINT_LIMITS.allowedLocales.includes(intent?.locale)
        ? intent.locale
        : getActiveLocale();

      try {
        await ensureUserProfile(user, activeLocale ? { preferredLocale: activeLocale } : {});
        await loadUserSystemState(user.uid);
        state.profileReady = true;
        resolveProfileWaiters();
      } catch (err) {
        state.lastError = err instanceof Error ? err.message : String(err);
      }

      let serverSession = null;
      if (!intent || intent.mode !== 'drive') {
        const idToken = await user.getIdToken();
        serverSession = await exchangeServerGoogleSession(idToken, {
          remember: intent?.remember !== undefined ? Boolean(intent.remember) : true,
          locale: activeLocale,
        }).catch(() => null);
      }

      pendingRedirectAuth = {
        mode: intent?.mode || 'signin',
        user,
        driveAccessToken,
        driveExpiresInSec: driveAccessToken ? 3300 : 0,
        profile: state.profile,
        membership: state.membership,
        serverSession,
      };
      notifyListeners();
      return pendingRedirectAuth;
    } catch (err) {
      if (intent) consumeRedirectIntent();
      state.lastError = err instanceof Error ? err.message : String(err);
      return null;
    }
  })();
  return redirectCheckPromise;
}

export async function waitForRedirectResult() {
  if (!state.initialized) {
    const inlineCfg = typeof window !== 'undefined' ? window.__CS2_FIREBASE_CONFIG__ : null;
    if (inlineCfg) setupFirebaseWithConfig(inlineCfg);
  }
  if (!state.auth) {
    await init().catch(() => null);
  }
  return processRedirectResultIfAny();
}

export function consumePendingRedirectAuth() {
  const out = pendingRedirectAuth;
  pendingRedirectAuth = null;
  return out;
}

export function hasPendingRedirectIntent() {
  return Boolean(peekRedirectIntent() || pendingRedirectAuth);
}

export async function init() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    if (!state.initialized) {
      let cfg = typeof window !== 'undefined' ? window.__CS2_FIREBASE_CONFIG__ : null;
      if (!cfg || !cfg.projectId || !cfg.apiKey || !cfg.firestoreDatabaseId) {
        const res = await fetch('/api/firebase-config', { cache: 'no-store' });
        if (!res.ok) throw new Error('Failed to load Firebase configuration');
        cfg = await res.json();
      }
      if (!setupFirebaseWithConfig(cfg)) {
        throw new Error('Incomplete Firebase client configuration');
      }
    }

    void testConnection().catch(() => {});

    const redirectPromise = processRedirectResultIfAny();

    await new Promise((resolve) => {
      let resolvedFirst = false;
      onAuthStateChanged(
        state.auth,
        async (firebaseUser) => {
          state.authReady = true;
          state.user = firebaseUser || null;
          state.lastError = null;
          if (firebaseUser && firebaseUser.emailVerified) {
            hadVerifiedFirebaseUser = true;
            state.profileReady = false;
            const nextEmail = String(firebaseUser.email || '').trim().toLowerCase();
            if (cachedDriveUserEmail && nextEmail && cachedDriveUserEmail !== nextEmail) {
              clearDriveAccessToken();
            }
            try {
              await ensureUserProfile(firebaseUser);
              await loadUserSystemState(firebaseUser.uid);
            } catch (err) {
              state.lastError = err instanceof Error ? err.message : String(err);
            }
            state.profileReady = true;
            resolveProfileWaiters();
          } else {
            if (hadVerifiedFirebaseUser) {
              clearDriveAccessToken();
              hadVerifiedFirebaseUser = false;
            }
            state.profile = null;
            state.profileReady = true;
            state.membership = null;
            state.quota = null;
            state.byokVault = null;
            state.syncVault = null;
            state.activeGoal = null;
            state.todos = [];
            state.matchSummaries = [];
            state.matchSummaryFingerprints.clear();
            resolveProfileWaiters();
          }
          notifyListeners();
          if (!resolvedFirst) {
            resolvedFirst = true;
            resolve();
          }
        },
        (error) => {
          state.authReady = true;
          state.profileReady = true;
          state.lastError = error instanceof Error ? error.message : String(error);
          resolveProfileWaiters();
          notifyListeners();
          if (!resolvedFirst) {
            resolvedFirst = true;
            resolve();
          }
        }
      );
    });

    await redirectPromise.catch(() => null);
    return getState();
  })();
  return initPromise;
}

export async function signInWithGoogle({ syncServer = true, remember = true, locale = '' } = {}) {
  if (googlePopupPromise) return googlePopupPromise;
  // Ensure Firebase Auth is instantiated synchronously before any await so mobile popup activation stays intact.
  if (!state.auth || !state.googleProvider) {
    const inlineCfg = typeof window !== 'undefined' ? window.__CS2_FIREBASE_CONFIG__ : null;
    if (inlineCfg) setupFirebaseWithConfig(inlineCfg);
  }
  googlePopupPromise = (async () => {
    if (!state.auth || !state.googleProvider) {
      await init();
    }
    if (!state.auth || !state.googleProvider) {
      throw new Error('Firebase Auth is not initialized');
    }
    const activeLocale = BLUEPRINT_LIMITS.allowedLocales.includes(locale) ? locale : getActiveLocale();
    state.auth.languageCode = activeLocale;

    // When a dedicated published OAuth client (e.g. cs2-coach-4d3e0) is configured separately from Firebase's Testing client,
    // authenticate through the published GIS OAuth client first so public Gmail users are never blocked by Testing mode.
    if (hasSeparatePublishedOAuthClient(state.config)) {
      const publishedClientId = normalizeClientId(state.config.personalDriveOAuthClientId);
      if (!window.google?.accounts?.oauth2?.initTokenClient) {
        await preloadGisScript();
      }
      if (publishedClientId && window.google?.accounts?.oauth2?.initTokenClient) {
        let gisRes;
        try {
          gisRes = await requestPublishedGisAccessToken(publishedClientId, {
            prompt: 'select_account',
          });
        } catch (gisErr) {
          throw buildFriendlyPopupError(gisErr, activeLocale);
        }

        const driveAccessToken = setCachedDriveToken(gisRes.token, '', gisRes.expiresInSec);
        let user = null;
        let idToken = '';
        try {
          const credResult = await signInWithCredential(
            state.auth,
            GoogleAuthProvider.credential(null, gisRes.token)
          );
          if (credResult?.user?.emailVerified) {
            user = credResult.user;
            idToken = await user.getIdToken();
            try {
              await ensureUserProfile(user, locale ? { preferredLocale: locale } : {});
              await loadUserSystemState(user.uid);
              state.profileReady = true;
              resolveProfileWaiters();
            } catch (err) {
              state.lastError = err instanceof Error ? err.message : String(err);
            }
          }
        } catch {
          // Firebase external OAuth client safelist may not include published Drive project; server tokeninfo flow handles login safely.
        }

        let serverSession = null;
        if (syncServer) {
          serverSession = await exchangeServerGoogleSession({
            ...(idToken ? { idToken } : { googleAccessToken: gisRes.token }),
            remember: Boolean(remember),
            locale: activeLocale,
          });
        }
        const resolvedEmail = user?.email || serverSession?.user?.email || '';
        setCachedDriveToken(gisRes.token, resolvedEmail, gisRes.expiresInSec);

        notifyListeners();
        return {
          user: user || serverSession?.user || null,
          idToken,
          driveAccessToken,
          driveExpiresInSec: driveAccessToken ? gisRes.expiresInSec : 0,
          profile: state.profile,
          membership: state.membership,
          serverSession,
        };
      }
    }

    const startedAt = Date.now();
    let result;
    try {
      result = await signInWithPopup(state.auth, state.googleProvider);
    } catch (popupErr) {
      if (shouldFallbackToRedirect(popupErr, startedAt)) {
        saveRedirectIntent({ mode: 'signin', remember: Boolean(remember), locale: activeLocale });
        await signInWithRedirect(state.auth, state.googleProvider);
        return { redirecting: true };
      }
      throw buildFriendlyPopupError(popupErr, activeLocale);
    }
    const user = result?.user;
    if (!user) throw new Error('Google sign-in did not return a user');
    if (!user.emailVerified) {
      throw new Error('Google email address must be verified');
    }

    const credential = GoogleAuthProvider.credentialFromResult(result);
    const driveAccessToken = setCachedDriveToken(credential?.accessToken || '', user.email || '', 3300);

    const idToken = await user.getIdToken();
    try {
      await ensureUserProfile(user, locale ? { preferredLocale: locale } : {});
      await loadUserSystemState(user.uid);
      state.profileReady = true;
      resolveProfileWaiters();
    } catch (err) {
      state.lastError = err instanceof Error ? err.message : String(err);
    }

    let serverSession = null;
    if (syncServer) {
      serverSession = await exchangeServerGoogleSession(idToken, {
        remember: Boolean(remember),
        locale: activeLocale,
      });
    }

    notifyListeners();
    return {
      user,
      idToken,
      driveAccessToken,
      driveExpiresInSec: driveAccessToken ? 3300 : 0,
      profile: state.profile,
      membership: state.membership,
      serverSession,
    };
  })().finally(() => {
    googlePopupPromise = null;
  });
  return googlePopupPromise;
}

export async function requestDriveAccessWithFirebase({ switchAccount = false, locale = '' } = {}) {
  if (googlePopupPromise) return googlePopupPromise;
  if (!state.auth || !state.googleProvider) {
    const inlineCfg = typeof window !== 'undefined' ? window.__CS2_FIREBASE_CONFIG__ : null;
    if (inlineCfg) setupFirebaseWithConfig(inlineCfg);
  }
  googlePopupPromise = (async () => {
    if (!state.auth || !state.googleProvider) {
      await init();
    }
    if (!state.auth || !state.googleProvider) {
      throw new Error('Firebase Auth is not initialized');
    }
    const activeLocale = BLUEPRINT_LIMITS.allowedLocales.includes(locale) ? locale : getActiveLocale();
    state.auth.languageCode = activeLocale;

    const provider = new GoogleAuthProvider();
    provider.addScope(DRIVE_FILE_SCOPE);
    const currentEmail = String(state.auth.currentUser?.email || '').trim();
    const customParams = { include_granted_scopes: 'true' };
    if (switchAccount || !currentEmail) {
      customParams.prompt = 'select_account';
    } else {
      customParams.login_hint = currentEmail;
    }
    provider.setCustomParameters(customParams);

    const startedAt = Date.now();
    let result;
    try {
      result =
        state.auth.currentUser && !switchAccount
          ? await reauthenticateWithPopup(state.auth.currentUser, provider)
          : await signInWithPopup(state.auth, provider);
    } catch (popupErr) {
      if (shouldFallbackToRedirect(popupErr, startedAt)) {
        saveRedirectIntent({ mode: 'drive', locale: activeLocale });
        if (state.auth.currentUser && !switchAccount) {
          await reauthenticateWithRedirect(state.auth.currentUser, provider);
        } else {
          await signInWithRedirect(state.auth, provider);
        }
        return { redirecting: true, driveAccessToken: '' };
      }
      throw buildFriendlyPopupError(popupErr, activeLocale);
    }

    const user = result?.user;
    if (!user) throw new Error('Google authorization did not return a user');
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const driveAccessToken = setCachedDriveToken(credential?.accessToken || '', user.email || '', 3300);
    return {
      user,
      driveAccessToken,
      driveExpiresInSec: driveAccessToken ? 3300 : 0,
    };
  })().finally(() => {
    googlePopupPromise = null;
  });
  return googlePopupPromise;
}

export async function signOut() {
  clearDriveAccessToken();
  if (!state.auth) return;
  await firebaseSignOut(state.auth);
  state.user = null;
  state.profile = null;
  state.profileReady = true;
  state.membership = null;
  state.quota = null;
  state.byokVault = null;
  state.syncVault = null;
  state.activeGoal = null;
  state.todos = [];
  state.matchSummaries = [];
  state.matchSummaryFingerprints.clear();
  notifyListeners();
}

export async function getIdToken(forceRefresh = false) {
  await init();
  const user = state.auth?.currentUser;
  if (!user) return '';
  return user.getIdToken(Boolean(forceRefresh));
}

export function onAuthChange(cb) {
  if (typeof cb !== 'function') return () => {};
  authListeners.add(cb);
  if (state.authReady) {
    try { cb(getState()); } catch {}
  }
  return () => {
    authListeners.delete(cb);
  };
}

const api = {
  OperationType,
  BLUEPRINT_LIMITS,
  DRIVE_FILE_SCOPE,
  init,
  waitForProfileReady,
  waitForRedirectResult,
  consumePendingRedirectAuth,
  hasPendingRedirectIntent,
  getState,
  onAuthChange,
  signInWithGoogle,
  requestDriveAccessWithFirebase,
  getDriveAccessToken,
  clearDriveAccessToken,
  signOut,
  getIdToken,
  ensureUserProfile,
  updateUserProfile,
  loadUserSystemState,
  saveByokVault,
  deleteByokVault,
  saveSyncVault,
  deleteSyncVault,
  deleteCurrentUserAccountData,
  loadActiveUserGoal,
  loadActiveUserGoals,
  saveUserGoal,
  updateUserGoalEvaluation,
  deleteUserGoal,
  loadUserTodos,
  saveUserTodo,
  deleteUserTodo,
  listPersonalMatchSummaries,
  upsertPersonalMatchSummary,
  deletePersonalMatchSummary,
  syncPersonalMatchSummaries,
  normalizeBlueprintMapId,
  sanitizeUserGoalInput,
  sanitizeUserTodoInput,
  sanitizePersonalMatchSummaryInput,
  testConnection,
  sanitizePublicUserProfileInput,
  handleFirestoreError,
};

if (typeof window !== 'undefined') {
  if (!window.__CS2_FIREBASE_CONFIG__ && typeof document !== 'undefined') {
    try {
      const cfgEl = document.getElementById('cs2-firebase-config');
      const rawCfg = cfgEl?.textContent?.trim();
      if (rawCfg) {
        const parsedCfg = JSON.parse(rawCfg);
        if (parsedCfg && typeof parsedCfg === 'object' && !Array.isArray(parsedCfg)) {
          window.__CS2_FIREBASE_CONFIG__ = parsedCfg;
        }
      }
    } catch {}
  }
  if (window.__CS2_FIREBASE_CONFIG__) {
    setupFirebaseWithConfig(window.__CS2_FIREBASE_CONFIG__);
  }
  window.CS2Firebase = api;
  void init().catch((err) => {
    console.warn('CS2Firebase init warning:', err);
  });
}

export default api;
