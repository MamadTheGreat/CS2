import crypto from 'node:crypto';
import {
  ADMIN_PIN,
  SPREADSHEET_ID,
  DRIVE_FOLDER_ID,
  DRIVE_DEMO_FOLDER_ID,
} from '../config/env.js';
import {
  GOOGLE_SECURETOKEN_CERTS_URL,
  readRawFirebaseAppletConfig,
  loadPublicFirebaseConfig,
  getAllowedGoogleOAuthClientIds,
  normalizeOAuthClientId,
} from '../config/firebase-config.js';
import { DEFAULT_SERVER_LOCALE, resolveRequestLocale, tServer } from '../locales/registry.js';
import { createError } from './security-headers.js';

export function base64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

export function requireAdmin(pin, locale = DEFAULT_SERVER_LOCALE) {
  const candidate = String(pin ?? '');
  const expected = String(ADMIN_PIN ?? '');
  if (!candidate || !expected) {
    throw createError(tServer(locale, 'invalidAdminPin'), 401);
  }
  const candDigest = crypto.createHash('sha256').update(candidate, 'utf8').digest();
  const expDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();
  if (!crypto.timingSafeEqual(candDigest, expDigest)) {
    throw createError(tServer(locale, 'invalidAdminPin'), 401);
  }
}

export function resolveSessionSecret() {
  const explicit = String(process.env.SESSION_SECRET || '').trim();
  if (explicit) return explicit;
  const cfg = readRawFirebaseAppletConfig();
  const firebaseSeed = `${cfg?.projectId || ''}|${cfg?.appId || ''}|${cfg?.apiKey || ''}`;
  return crypto
    .createHmac('sha256', 'cs2-lobby-session-secret-v1')
    .update([
      ADMIN_PIN,
      SPREADSHEET_ID,
      DRIVE_FOLDER_ID,
      DRIVE_DEMO_FOLDER_ID,
      process.env.GOOGLE_CLIENT_SECRET || '',
      process.env.GOOGLE_PERSONAL_DRIVE_OAUTH_CLIENT_ID || '',
      firebaseSeed,
    ].join('|'))
    .digest('hex');
}

export const SESSION_SECRET = resolveSessionSecret();
export const PLAYER_COOKIE_NAME = 'cs2_player_session';
export const PLAYER_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
export const PLAYER_REMEMBER_TTL_MS = 90 * 24 * 60 * 60 * 1000;
export const PLAYER_REMEMBER_REFRESH_WINDOW_MS = 60 * 24 * 60 * 60 * 1000;

export function parseCookies(req) {
  const header = String(req?.headers?.cookie || '');
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function isHttpsRequest(req) {
  if (req?.secure) return true;
  const fwd = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (fwd === 'https') return true;
  const origin = String(req?.headers?.origin || '').trim().toLowerCase();
  return origin.startsWith('https://');
}

export function formatPlayerCookieHeader(req, value, maxAgeSec = null) {
  const parts = [`${PLAYER_COOKIE_NAME}=${encodeURIComponent(String(value || ''))}`, 'Path=/', 'HttpOnly'];
  if (typeof maxAgeSec === 'number' && Number.isFinite(maxAgeSec)) {
    parts.push(`Max-Age=${Math.max(0, Math.floor(maxAgeSec))}`);
  }
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

export function setPlayerSessionCookie(res, req, token, { remember = false } = {}) {
  const maxAgeSec = remember ? Math.floor(PLAYER_REMEMBER_TTL_MS / 1000) : null;
  res.setHeader('Set-Cookie', formatPlayerCookieHeader(req, token, maxAgeSec));
}

export function clearPlayerSessionCookie(res, req) {
  res.setHeader('Set-Cookie', formatPlayerCookieHeader(req, '', 0));
}

export function verifyOriginOrAjaxForCookie(req) {
  const xrw = String(req?.headers?.['x-requested-with'] || '').trim().toLowerCase();
  if (xrw === 'xmlhttprequest') return;
  const origin = String(req?.headers?.origin || '').trim();
  const reqHost = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').split(',')[0].trim().toLowerCase();
  if (origin && reqHost) {
    try {
      const parsedOrigin = new URL(origin);
      if (parsedOrigin.host.toLowerCase() === reqHost) return;
    } catch {}
  }
  throw createError(tServer(resolveRequestLocale(req), 'badOrigin'), 403);
}

export function normalizeUsername(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
}

export function canonicalUsername(value) {
  return normalizeUsername(value)
    .replace(/\u064a/g, '\u06cc')
    .replace(/\u0643/g, '\u06a9')
    .toLowerCase();
}

export function validateUsernameFormat(username) {
  if (!username || username.length < 2 || username.length > 40 || !/^[\p{L}\p{N}._\-\s]{2,40}$/u.test(username)) {
    throw createError('نام کاربری باید بین ۲ تا ۴۰ کاراکتر (حروف فارسی یا انگلیسی، عدد، فاصله، نقطه، _ یا -) باشد.', 400);
  }
}

export function hashPassword(password) {
  const pw = String(password ?? '');
  if (pw.length < 4 || pw.length > 128) {
    throw createError('رمز عبور بازیکن باید بین ۴ تا ۱۲۸ کاراکتر باشد.', 400);
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!password || !storedHash || !String(storedHash).includes(':')) return false;
  const [salt, hashHex] = String(storedHash).split(':');
  if (!salt || !hashHex) return false;
  try {
    const expected = Buffer.from(hashHex, 'hex');
    const derived = crypto.scryptSync(String(password), salt, expected.length);
    return expected.length === derived.length && crypto.timingSafeEqual(expected, derived);
  } catch {
    return false;
  }
}

const firebaseCertsCache = {
  certs: null,
  expiresAt: 0,
  lastFetchedAt: 0,
};

export function decodeBase64UrlToBuffer(segment) {
  const normalized = String(segment || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  const padded = pad ? normalized + '='.repeat(4 - pad) : normalized;
  return Buffer.from(padded, 'base64');
}

export function parseMaxAgeFromCacheControl(headerVal) {
  const match = String(headerVal || '').match(/max-age\s*=\s*(\d+)/i);
  if (!match) return 3600;
  const sec = Number(match[1]);
  if (!Number.isFinite(sec)) return 3600;
  return Math.max(60, Math.min(21600, sec));
}

export async function fetchGoogleSecureTokenCerts(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && firebaseCertsCache.certs && now < firebaseCertsCache.expiresAt) {
    return firebaseCertsCache.certs;
  }
  if (forceRefresh && firebaseCertsCache.certs && now - firebaseCertsCache.lastFetchedAt < 30_000) {
    return firebaseCertsCache.certs;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch(GOOGLE_SECURETOKEN_CERTS_URL, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!resp.ok) {
      if (firebaseCertsCache.certs) return firebaseCertsCache.certs;
      throw new Error(`HTTP ${resp.status}`);
    }
    const json = await resp.json();
    if (!json || typeof json !== 'object' || !Object.keys(json).length) {
      throw new Error('Empty Google X.509 certificate set');
    }
    const maxAgeSec = parseMaxAgeFromCacheControl(resp.headers.get('cache-control'));
    firebaseCertsCache.certs = json;
    firebaseCertsCache.lastFetchedAt = now;
    firebaseCertsCache.expiresAt = now + maxAgeSec * 1000;
    return json;
  } finally {
    clearTimeout(timer);
  }
}

export async function verifyFirebaseIdToken(idToken, locale = DEFAULT_SERVER_LOCALE, options = {}) {
  const rawToken = String(idToken || '').trim();
  if (!rawToken) {
    throw createError(tServer(locale, 'missingGoogleToken'), 400);
  }
  const parts = rawToken.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  }
  const [headerB64, payloadB64, sigB64] = parts;

  let header;
  let payload;
  try {
    header = JSON.parse(decodeBase64UrlToBuffer(headerB64).toString('utf8'));
    payload = JSON.parse(decodeBase64UrlToBuffer(payloadB64).toString('utf8'));
  } catch {
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  }

  if (!header || header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid.trim()) {
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  }

  const projectId = String(options.projectIdOverride || loadPublicFirebaseConfig()?.projectId || '').trim();
  if (!projectId) {
    throw createError(tServer(locale, 'firebaseConfigMissing'), 503);
  }

  let certs = options.certsOverride || await fetchGoogleSecureTokenCerts(false).catch(() => null);
  let certPem = certs?.[header.kid];
  if (!certPem && !options.certsOverride) {
    certs = await fetchGoogleSecureTokenCerts(true).catch(() => null);
    certPem = certs?.[header.kid];
  }
  if (!certPem || typeof certPem !== 'string') {
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  }

  let sigValid = false;
  try {
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    sigValid = verifier.verify(certPem, decodeBase64UrlToBuffer(sigB64));
  } catch {
    sigValid = false;
  }
  if (!sigValid) {
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  }

  const nowSec = Number.isFinite(Number(options.nowSecOverride))
    ? Number(options.nowSecOverride)
    : Math.floor(Date.now() / 1000);
  const exp = Number(payload?.exp);
  const iat = Number(payload?.iat);
  const authTime = payload?.auth_time !== undefined ? Number(payload.auth_time) : iat;

  if (!Number.isFinite(exp) || exp <= nowSec) {
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  }
  if (!Number.isFinite(iat) || iat > nowSec + 300) {
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  }
  if (!Number.isFinite(authTime) || authTime > nowSec + 300) {
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  }

  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  if (String(payload?.aud || '') !== projectId || String(payload?.iss || '') !== expectedIssuer) {
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  }

  const uid = String(payload?.sub || payload?.user_id || '').trim();
  if (!uid || uid.length < 6 || uid.length > 128 || !/^[a-zA-Z0-9_:-]+$/.test(uid)) {
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  }

  const email = String(payload?.email || '').trim().toLowerCase();
  if (!email || email.length < 5 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  }
  if (payload?.email_verified !== true) {
    throw createError(tServer(locale, 'unverifiedGoogleEmail'), 403);
  }

  const rawName = String(payload?.name || email.split('@')[0] || 'CS2 Player')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const displayName = rawName.length >= 2 ? rawName.slice(0, 40) : 'CS2 Player';
  const rawAvatar = String(payload?.picture || '').trim();
  const avatarUrl = /^https:\/\/.+/.test(rawAvatar) && rawAvatar.length <= 512 ? rawAvatar : '';

  return {
    uid,
    email,
    emailVerified: true,
    displayName,
    avatarUrl,
    signInProvider: String(payload?.firebase?.sign_in_provider || 'google.com'),
    authTime,
    iat,
    exp,
    projectId,
  };
}

export async function verifyGoogleOAuthAccessToken(accessToken, locale = DEFAULT_SERVER_LOCALE, options = {}) {
  const rawToken = String(accessToken || '').trim();
  if (!rawToken) {
    throw createError(tServer(locale, 'missingGoogleToken'), 400);
  }
  if (rawToken.length > 4096 || /[\s\u0000-\u001F\u007F]/.test(rawToken)) {
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  }

  const cfg = loadPublicFirebaseConfig();
  const allowedClientIds = Array.isArray(options.allowedClientIdsOverride)
    ? options.allowedClientIdsOverride.map((id) => normalizeOAuthClientId(id)).filter(Boolean)
    : getAllowedGoogleOAuthClientIds(cfg);
  if (!allowedClientIds.length) {
    throw createError(tServer(locale, 'firebaseConfigMissing'), 503);
  }

  const fetchImpl = typeof options.fetchOverride === 'function' ? options.fetchOverride : fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const tokenInfoResp = await fetchImpl(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(rawToken)}`,
      {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      }
    );
    if (!tokenInfoResp?.ok) {
      throw createError(tServer(locale, 'invalidGoogleToken'), 401);
    }
    const tokenInfo = await tokenInfoResp.json().catch(() => null);
    if (!tokenInfo || typeof tokenInfo !== 'object') {
      throw createError(tServer(locale, 'invalidGoogleToken'), 401);
    }

    const audClient = normalizeOAuthClientId(tokenInfo.aud || '');
    const azpClient = normalizeOAuthClientId(tokenInfo.azp || '');
    const matchedClient = [audClient, azpClient].find((c) => c && allowedClientIds.includes(c)) || '';
    if (!matchedClient) {
      throw createError(tServer(locale, 'invalidGoogleToken'), 401);
    }

    const nowSec = Number.isFinite(Number(options.nowSecOverride))
      ? Number(options.nowSecOverride)
      : Math.floor(Date.now() / 1000);
    const expiresInNum = Number(tokenInfo.expires_in);
    const expClaim = Number(tokenInfo.exp);
    const expSec = Number.isFinite(expClaim) && expClaim > 0
      ? expClaim
      : Number.isFinite(expiresInNum) && expiresInNum > 0
        ? nowSec + Math.floor(expiresInNum)
        : 0;
    if (!expSec || expSec <= nowSec) {
      throw createError(tServer(locale, 'invalidGoogleToken'), 401);
    }

    const tokenEmail = String(tokenInfo.email || '').trim().toLowerCase();
    const tokenEmailVerified =
      tokenInfo.email_verified === true || String(tokenInfo.email_verified || '').toLowerCase() === 'true';
    if (tokenEmail && !tokenEmailVerified) {
      throw createError(tServer(locale, 'unverifiedGoogleEmail'), 403);
    }

    const userInfoResp = await fetchImpl('https://www.googleapis.com/oauth2/v3/userinfo', {
      method: 'GET',
      cache: 'no-store',
      headers: { Authorization: `Bearer ${rawToken}` },
      signal: controller.signal,
    });
    if (!userInfoResp?.ok) {
      throw createError(tServer(locale, 'invalidGoogleToken'), 401);
    }
    const userInfo = await userInfoResp.json().catch(() => null);
    if (!userInfo || typeof userInfo !== 'object') {
      throw createError(tServer(locale, 'invalidGoogleToken'), 401);
    }

    const rawSub = String(userInfo.sub || tokenInfo.sub || '').trim().replace(/[^a-zA-Z0-9_:-]/g, '');
    const uid = rawSub ? `g_${rawSub}`.slice(0, 128) : '';
    if (!uid || uid.length < 6 || !/^[a-zA-Z0-9_:-]+$/.test(uid)) {
      throw createError(tServer(locale, 'invalidGoogleToken'), 401);
    }

    const email = String(userInfo.email || tokenEmail || '').trim().toLowerCase();
    if (!email || email.length < 5 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw createError(tServer(locale, 'invalidGoogleToken'), 401);
    }
    if (tokenEmail && tokenEmail !== email) {
      throw createError(tServer(locale, 'invalidGoogleToken'), 401);
    }
    const infoEmailVerified =
      userInfo.email_verified === true || String(userInfo.email_verified || '').toLowerCase() === 'true';
    if (!infoEmailVerified) {
      throw createError(tServer(locale, 'unverifiedGoogleEmail'), 403);
    }

    const rawName = String(userInfo.name || email.split('@')[0] || 'CS2 Player')
      .replace(/[\u0000-\u001F\u007F<>]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const displayName = rawName.length >= 2 ? rawName.slice(0, 40) : 'CS2 Player';
    const rawAvatar = String(userInfo.picture || '').trim();
    const avatarUrl = /^https:\/\/.+/.test(rawAvatar) && rawAvatar.length <= 512 ? rawAvatar : '';

    return {
      uid,
      email,
      emailVerified: true,
      displayName,
      avatarUrl,
      signInProvider: 'google.com',
      oauthClientId: matchedClient,
      authTime: nowSec,
      iat: nowSec,
      exp: expSec,
      projectId: String(cfg?.projectId || ''),
    };
  } catch (err) {
    if (err?.status || err?.statusCode) throw err;
    throw createError(tServer(locale, 'invalidGoogleToken'), 401);
  } finally {
    clearTimeout(timer);
  }
}

export function signPlayerToken(playerId, { remember = false } = {}) {
  const now = Date.now();
  const ttl = remember ? PLAYER_REMEMBER_TTL_MS : PLAYER_TOKEN_TTL_MS;
  const payload = base64Url(
    JSON.stringify({
      authType: 'lobby',
      sub: String(playerId),
      rem: Boolean(remember),
      iat: now,
      exp: now + ttl,
    })
  );
  const sig = base64Url(crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest());
  return `${payload}.${sig}`;
}

export function signFirebaseSessionToken(claims, { remember = false } = {}) {
  const now = Date.now();
  const ttl = remember ? PLAYER_REMEMBER_TTL_MS : PLAYER_TOKEN_TTL_MS;
  const payload = base64Url(
    JSON.stringify({
      authType: 'firebase',
      sub: String(claims?.uid || ''),
      uid: String(claims?.uid || ''),
      email: String(claims?.email || '').slice(0, 254),
      name: String(claims?.displayName || '').slice(0, 40),
      img: String(claims?.avatarUrl || '').slice(0, 512),
      rem: Boolean(remember),
      iat: now,
      exp: now + ttl,
    })
  );
  const sig = base64Url(crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest());
  return `${payload}.${sig}`;
}

export function verifyPlayerTokenMeta(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;
  try {
    const expectedSig = base64Url(crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest());
    const a = Buffer.from(sigB64, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const raw = Buffer.from(payloadB64.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    const parsed = JSON.parse(raw);
    if (!parsed?.sub || !parsed?.exp || Number(parsed.exp) <= Date.now()) return null;
    if (parsed.authType === 'firebase') {
      return {
        authType: 'firebase',
        uid: String(parsed.uid || parsed.sub),
        email: String(parsed.email || ''),
        displayName: String(parsed.name || ''),
        avatarUrl: String(parsed.img || ''),
        remember: Boolean(parsed.rem),
        iat: Number(parsed.iat || 0),
        exp: Number(parsed.exp),
      };
    }
    return {
      authType: 'lobby',
      playerId: String(parsed.sub),
      remember: Boolean(parsed.rem),
      iat: Number(parsed.iat || 0),
      exp: Number(parsed.exp),
    };
  } catch {
    return null;
  }
}

export function verifyPlayerToken(token) {
  const meta = verifyPlayerTokenMeta(token);
  if (!meta) return null;
  return meta.authType === 'firebase' ? meta.uid : meta.playerId;
}

export function isSyntheticPublicUserId(id) {
  return String(id || '').trim().toLowerCase().startsWith('fb_');
}

export function createAuthGuards({
  loadCurrentAppData,
  loadPlayerAccountsForAuth,
  buildFirebasePlayerContext,
}) {
  async function requirePlayerAuth(req) {
    const locale = resolveRequestLocale(req);
    const authHeader = String(req.headers?.authorization || '');
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const cookieToken = !bearer ? String(parseCookies(req)[PLAYER_COOKIE_NAME] || '').trim() : '';
    const rawToken = bearer || cookieToken;
    if (!rawToken) {
      throw createError(tServer(locale, 'authRequired'), 401);
    }
    const method = String(req?.method || 'GET').toUpperCase();
    if (!bearer && cookieToken && !['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      verifyOriginOrAjaxForCookie(req);
    }

    if (bearer && bearer.split('.').length === 3) {
      const claims = await verifyFirebaseIdToken(bearer, locale);
      const [data, accounts] = await Promise.all([
        loadCurrentAppData(),
        loadPlayerAccountsForAuth(),
      ]);
      const ctx = buildFirebasePlayerContext(claims, data, accounts);
      return {
        locale,
        authType: 'firebase',
        uid: claims.uid,
        email: claims.email,
        role: ctx.role,
        isLobbyMember: ctx.isLobbyMember,
        linkedLobbyPlayerId: ctx.linkedLobbyPlayerId,
        user: ctx.user,
        player: ctx.player,
        data,
        mustChangePassword: false,
        token: bearer,
        remember: false,
        exp: Number(claims.exp || 0) * 1000,
        fromCookie: false,
      };
    }

    const meta = verifyPlayerTokenMeta(rawToken);
    if (!meta) {
      throw createError(tServer(locale, 'authRequired'), 401);
    }

    if (meta.authType === 'firebase') {
      const [data, accounts] = await Promise.all([
        loadCurrentAppData(),
        loadPlayerAccountsForAuth(),
      ]);
      const ctx = buildFirebasePlayerContext(meta, data, accounts);
      return {
        locale,
        authType: 'firebase',
        uid: meta.uid,
        email: meta.email,
        role: ctx.role,
        isLobbyMember: ctx.isLobbyMember,
        linkedLobbyPlayerId: ctx.linkedLobbyPlayerId,
        user: ctx.user,
        player: ctx.player,
        data,
        mustChangePassword: false,
        token: rawToken,
        remember: Boolean(meta.remember),
        exp: Number(meta.exp || 0),
        fromCookie: !bearer && Boolean(cookieToken),
      };
    }

    if (!meta.playerId) {
      throw createError(tServer(locale, 'authRequired'), 401);
    }
    const playerId = meta.playerId;
    const [data, accounts] = await Promise.all([
      loadCurrentAppData(),
      loadPlayerAccountsForAuth(),
    ]);
    const player = (data.players || []).find((p) => String(p.id) === String(playerId) && p.hasAccount);
    if (!player) {
      throw createError(tServer(locale, 'sessionInvalid'), 401);
    }
    const acc = (accounts || []).find((a) => String(a.playerId) === String(playerId)) || null;
    const mustChangePassword = String(acc?.mustChangePassword || '').toLowerCase() === 'true';
    return {
      locale,
      authType: 'lobby',
      uid: '',
      email: '',
      role: 'community_member',
      isLobbyMember: true,
      linkedLobbyPlayerId: String(player.id),
      user: null,
      player,
      data,
      mustChangePassword,
      token: rawToken,
      remember: Boolean(meta.remember),
      exp: Number(meta.exp || 0),
      fromCookie: !bearer && Boolean(cookieToken),
    };
  }

  async function requireAdminOrPlayer(req, explicitPin, { allowPublicUser = false } = {}) {
    const locale = resolveRequestLocale(req);
    const hasPin = explicitPin !== undefined && explicitPin !== null && String(explicitPin).trim() !== '';
    if (hasPin) {
      requireAdmin(explicitPin, locale);
      return {
        locale,
        role: 'admin',
        isAdmin: true,
        isLobbyMember: true,
        ownerKey: 'admin',
        player: null,
        mustChangePassword: false,
      };
    }
    const auth = await requirePlayerAuth(req);
    if (auth.role === 'public_user') {
      if (!allowPublicUser) {
        throw createError(tServer(locale, 'publicLobbyForbidden'), 403);
      }
      return {
        locale: auth.locale || locale,
        role: 'public_user',
        isLobbyMember: false,
        ownerKey: `user:${String(auth.uid || auth.player?.id || '')}`,
        uid: String(auth.uid || ''),
        player: auth.player,
        data: auth.data,
        mustChangePassword: false,
      };
    }
    if (auth.mustChangePassword) {
      throw createError(tServer(locale, 'mustChangePassword'), 403);
    }
    return {
      locale: auth.locale || locale,
      role: 'player',
      isLobbyMember: true,
      ownerKey: `player:${String(auth.player.id)}`,
      player: auth.player,
      data: auth.data,
      mustChangePassword: false,
    };
  }

  return { requirePlayerAuth, requireAdminOrPlayer };
}
