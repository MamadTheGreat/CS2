/* CS2 Coach Workspace Core API Client (v2.0)
 * Centralizes fetch headers (X-CS2-Locale, X-Requested-With, Bearer token),
 * forwards quota / byokError / byokRecovery metadata, and mirrors Index.html RPC contracts.
 */
import { getLocale, t, toast } from './ui.js';

let tokenProvider = () => '';
let sessionExpiredHandler = null;
const quotaListeners = new Set();
const byokListeners = new Set();

export function setTokenProvider(fn) {
  tokenProvider = typeof fn === 'function' ? fn : () => '';
}

export function setSessionExpiredHandler(fn) {
  sessionExpiredHandler = typeof fn === 'function' ? fn : null;
}

export function onQuotaMeta(cb) {
  if (typeof cb !== 'function') return () => {};
  quotaListeners.add(cb);
  return () => quotaListeners.delete(cb);
}

export function onByokError(cb) {
  if (typeof cb !== 'function') return () => {};
  byokListeners.add(cb);
  return () => byokListeners.delete(cb);
}

function emitQuota(quota) {
  if (!quota || typeof quota !== 'object') return;
  for (const cb of quotaListeners) {
    try {
      cb(quota);
    } catch {}
  }
}

function emitByokError(payload) {
  if (!payload || !payload.byokError) return;
  for (const cb of byokListeners) {
    try {
      cb(payload);
    } catch {}
  }
}

const AUTH_CHECK_PATHS = [
  '/api/player/me',
  '/api/player/quota',
  '/api/player/byok',
  '/api/player/goal',
  '/api/player/personal-summary',
  '/api/player/update-profile',
  '/api/player/change-password',
  '/api/player/link-lobby-invite',
  '/api/player/unlink-lobby-google',
  '/api/personal/',
  '/api/demo/',
  '/api/ai/',
  '/api/sync/',
];

function shouldHandle401(url) {
  const path = String(url || '');
  return AUTH_CHECK_PATHS.some((prefix) => path.includes(prefix));
}

export async function apiFetch(url, options = {}) {
  const {
    method = 'GET',
    body = undefined,
    headers: extraHeaders = {},
    skipAuth = false,
    signal = undefined,
    rawBody = false,
  } = options || {};

  const headers = {
    'X-Requested-With': 'XMLHttpRequest',
    'X-CS2-Locale': getLocale(),
    ...extraHeaders,
  };

  if (!rawBody && body !== undefined && !(body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const token = !skipAuth ? String(tokenProvider() || '').trim() : '';
  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }

  const serializedBody =
    body === undefined
      ? undefined
      : rawBody || body instanceof FormData || typeof body === 'string'
        ? body
        : JSON.stringify(body);

  const response = await fetch(url, {
    method,
    cache: 'no-store',
    credentials: 'same-origin',
    headers,
    body: serializedBody,
    signal,
  });

  const rawText = await response.text();
  let data = null;
  try {
    data = rawText ? JSON.parse(rawText) : null;
  } catch {}

  if (response.status === 401 && shouldHandle401(url)) {
    const hadToken = Boolean(token);
    if (typeof sessionExpiredHandler === 'function') {
      try {
        sessionExpiredHandler(hadToken);
      } catch {}
    }
    if (hadToken) {
      toast(t('shellExtra.rpcSessionExpired', {}, 'Your session expired. Please sign in again.'), 'danger');
    }
  }

  if (data === null || (typeof data !== 'object' && data !== true)) {
    if (response.status === 413) {
      throw new Error(t('shellExtra.rpcPayloadTooLarge', {}, 'Payload too large.'));
    }
    if (response.status === 502 || response.status === 503 || response.status === 504) {
      throw new Error(
        t('shellExtra.rpcUnavailable', { status: response.status }, `Service unavailable (${response.status})`)
      );
    }
    if (/^\s*<!doctype|^\s*<html/i.test(rawText)) {
      const title = (rawText.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '')
        .replace(/\s+/g, ' ')
        .trim();
      const snippet = rawText
        .replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 120);
      const dest = response.url ? response.url.replace(/^https?:\/\/[^/]+/, '') : url;
      const extra =
        (response.redirected ? t('shellExtra.rpcRedirectSuffix', { dest }) : '') +
        (title ? t('shellExtra.rpcTitleSuffix', { title }) : '') +
        (snippet ? t('shellExtra.rpcSnippetSuffix', { snippet }) : '');
      throw new Error(
        t('shellExtra.rpcHtmlInsteadOfJson', { status: response.status, extra }, `Unexpected HTML (${response.status})`)
      );
    }
    throw new Error(t('shellExtra.rpcInvalidResponse', { status: response.status }, `Invalid JSON (${response.status})`));
  }

  if (data && typeof data === 'object' && data.quota) {
    emitQuota(data.quota);
  }

  if (!response.ok) {
    const err = new Error(data.error || t('shellExtra.rpcGenericError', {}, 'Request failed'));
    err.httpStatus = response.status;
    err.data = data;
    if (data.code) err.code = data.code;
    if (data.quota) err.quota = data.quota;
    if (data.byokError) err.byokError = Boolean(data.byokError);
    if (data.byokRecovery) err.byokRecovery = data.byokRecovery;
    if (err.byokError) {
      emitByokError({
        code: err.code || '',
        message: err.message,
        byokError: true,
        byokRecovery: err.byokRecovery || null,
      });
    }
    throw err;
  }

  return data;
}

export function get(url, opts = {}) {
  return apiFetch(url, { ...opts, method: 'GET' });
}

export function post(url, body, opts = {}) {
  return apiFetch(url, { ...opts, method: 'POST', body });
}

export function del(url, opts = {}) {
  return apiFetch(url, { ...opts, method: 'DELETE' });
}

export function rpc(name, arg) {
  const routes = {
    getAppData: ['GET', '/api/data', null],
    saveLobby: ['POST', '/api/lobby', { state: arg }],
    parseScoreboard: ['POST', '/api/parse-scoreboard', arg],
    authGoogle: ['POST', '/api/auth/google', arg],
    playerLogin: ['POST', '/api/player/login', arg],
    playerMe: ['GET', '/api/player/me', null],
    playerQuota: ['GET', '/api/player/quota', null],
    playerByokGet: ['GET', '/api/player/byok', null],
    playerSaveByok: ['POST', '/api/player/byok', arg],
    playerTestByok: ['POST', '/api/player/byok/test', arg || {}],
    playerRestoreByok: ['POST', '/api/player/byok/restore', arg],
    playerDeleteByok: ['DELETE', '/api/player/byok', null],
    playerVaultGet: ['GET', '/api/player/vault', null],
    playerVaultSave: ['POST', '/api/player/vault', arg],
    playerLogout: ['POST', '/api/player/logout', {}],
    playerChangePassword: ['POST', '/api/player/change-password', arg],
    playerLinkLobbyInvite: ['POST', '/api/player/link-lobby-invite', arg],
    playerUnlinkLobbyGoogle: ['POST', '/api/player/unlink-lobby-google', arg || {}],
    playerGetPersonalSummary: ['GET', '/api/player/personal-summary', null],
    playerSavePersonalSummary: ['POST', '/api/player/personal-summary', arg],
    playerGetGoal: ['GET', '/api/player/goal', null],
    playerSaveGoal: ['POST', '/api/player/goal', arg],
    playerDeleteGoal: ['DELETE', '/api/player/goal', arg || null],
    playerEvaluateGoal: ['POST', '/api/player/goal/evaluate', arg],
    playerUpdateProfile: ['POST', '/api/player/update-profile', arg],
    personalRankBenchmark: ['POST', '/api/personal/rank-benchmark', arg],
    personalMapAdvice: ['POST', '/api/personal/map-advice', arg],
    personalMatchRecap: ['POST', '/api/personal/match-recap', arg],
    personalMatchMistakes: ['POST', '/api/personal/match-mistakes', arg],
    demoInstantReport: ['POST', '/api/demo/instant-report', arg],
    aiPlayerAnalysis: ['POST', '/api/ai/player-analysis', arg],
    aiChat: ['POST', '/api/ai/chat', arg],
    aiCompileStratHandoff: ['POST', '/api/ai/compile-strat-handoff', arg],
    syncStatus: ['GET', '/api/sync/status', null],
    syncRestoreVault: ['POST', '/api/sync/restore-vault', arg],
    syncSteamConfig: ['POST', '/api/sync/steam-config', arg],
    syncFaceitConnect: ['POST', '/api/sync/faceit-connect', arg],
    syncDisconnect: ['DELETE', `/api/sync/config?provider=${encodeURIComponent(String(arg?.provider || 'all'))}`, null],
    syncUnlink: ['POST', '/api/sync/unlink', arg || { provider: 'all' }],
    syncDiscover: ['POST', '/api/sync/discover', arg || {}],
    syncRun: ['POST', '/api/sync/run', arg || {}],
    syncSaveToDrive: ['POST', '/api/sync/save-to-drive', arg || {}],
    steamPlayerBans: ['POST', '/api/steam/player-bans', arg || {}],
  };

  const route = routes[name];
  if (!route) {
    return Promise.reject(new Error(t('shellExtra.rpcUnknown', { name }, `Unknown RPC: ${name}`)));
  }

  return apiFetch(route[1], {
    method: route[0],
    body: route[2] === null ? undefined : route[2],
  });
}
