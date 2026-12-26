/* CS2 Coach Authentication & Session API Routes (/server/routes/auth.routes.js) */
import { resolveRequestLocale, tServer } from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';
import { checkAuthRateLimit } from '../middleware/rate-limit.js';
import {
  requireAdmin,
  PLAYER_COOKIE_NAME,
  PLAYER_REMEMBER_REFRESH_WINDOW_MS,
  parseCookies,
  setPlayerSessionCookie,
  clearPlayerSessionCookie,
  verifyOriginOrAjaxForCookie,
  canonicalUsername,
  verifyPassword,
  verifyFirebaseIdToken,
  verifyGoogleOAuthAccessToken,
  signPlayerToken,
  signFirebaseSessionToken,
} from '../middleware/auth.js';
import { resolveUserQuotaKey, getUserQuotaSnapshot } from '../services/quota.js';
import { getUserByokMeta } from '../services/byok.js';
import { hydrateUserVaultIntoSession } from '../services/user-vault.js';
import {
  clean,
  loadCurrentAppData,
  loadPlayerAccountsForAuth,
  persistPlayerPasswordUpdate,
  buildFirebasePlayerContext,
} from '../services/sheets-store.js';

export function registerAuthRoutes(app, { requirePlayerAuth }) {
  app.post('/api/verify', (req, res) => {
    requireAdmin(req.body?.pin, resolveRequestLocale(req));
    res.json(true);
  });

  app.post('/api/auth/google', async (req, res, next) => {
    try {
      checkAuthRateLimit(req);
      verifyOriginOrAjaxForCookie(req);
      const locale = resolveRequestLocale(req);
      const authHeader = String(req.headers?.authorization || '');
      const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const idToken = String(req.body?.idToken || bearerToken || '').trim();
      const googleAccessToken = String(req.body?.googleAccessToken || req.body?.accessToken || '').trim();
      const remember = req.body?.remember !== undefined ? Boolean(req.body.remember) : true;

      const claims = idToken
        ? await verifyFirebaseIdToken(idToken, locale)
        : await verifyGoogleOAuthAccessToken(googleAccessToken, locale);
      const [data, accounts] = await Promise.all([
        loadCurrentAppData(),
        loadPlayerAccountsForAuth(),
      ]);
      const ctx = buildFirebasePlayerContext(claims, data, accounts);
      const token = signFirebaseSessionToken(claims, { remember });
      setPlayerSessionCookie(res, req, token, { remember });

      const qUid = resolveUserQuotaKey({ authType: 'firebase', uid: claims.uid, user: ctx.user });
      const vault = await hydrateUserVaultIntoSession(qUid, { forceRefresh: true });
      const byok = getUserByokMeta(qUid);
      const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });

      res.json({
        ok: true,
        token,
        remember,
        authType: 'firebase',
        role: ctx.role,
        isLobbyMember: ctx.isLobbyMember,
        linkedLobbyPlayerId: ctx.linkedLobbyPlayerId,
        user: ctx.user,
        player: ctx.player,
        byok,
        quota,
        vault,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/player/login', async (req, res, next) => {
    try {
      checkAuthRateLimit(req);
      const username = canonicalUsername(req.body?.username);
      const password = String(req.body?.password ?? '');
      if (!username || !password) {
        throw createError('نام کاربری و رمز عبور را وارد کنید.', 400);
      }

      const accounts = await loadPlayerAccountsForAuth();
      const matched = (accounts || []).find(
        (a) => canonicalUsername(a.username) === username
      );
      if (!matched || !verifyPassword(password, matched.passwordHash)) {
        throw createError('نام کاربری یا رمز عبور اشتباه است.', 401);
      }

      const data = await loadCurrentAppData();
      const player = (data.players || []).find(
        (p) => String(p.id) === String(matched.playerId) && p.hasAccount
      );
      if (!player) {
        throw createError('حساب کاربری این بازیکن یافت نشد.', 401);
      }

      const mustChangePassword = String(matched.mustChangePassword || '').toLowerCase() === 'true';
      const remember = Boolean(req.body?.remember);
      const token = signPlayerToken(player.id, { remember });
      setPlayerSessionCookie(res, req, token, { remember });
      const qUid = resolveUserQuotaKey({ authType: 'lobby', player: { id: String(player.id) } });
      const vault = await hydrateUserVaultIntoSession(qUid, { forceRefresh: true });
      const byok = getUserByokMeta(qUid);
      const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });
      res.json({
        token,
        remember,
        authType: 'lobby',
        role: 'community_member',
        isLobbyMember: true,
        player: {
          id: String(player.id),
          name: clean(player.name, 60),
          teamId: String(player.teamId || ''),
          image: String(player.image || ''),
          username: matched.username,
          mustChangePassword,
          authType: 'lobby',
          role: 'community_member',
          isLobbyMember: true,
        },
        byok,
        quota,
        vault,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/player/me', async (req, res, next) => {
    try {
      const auth = await requirePlayerAuth(req);
      let activeToken = auth.token;
      const remainingMs = Number(auth.exp || 0) - Date.now();
      if (auth.remember && remainingMs < PLAYER_REMEMBER_REFRESH_WINDOW_MS) {
        if (auth.authType === 'firebase' && auth.user?.uid) {
          activeToken = signFirebaseSessionToken(auth.user, { remember: true });
          setPlayerSessionCookie(res, req, activeToken, { remember: true });
        } else if (auth.player?.id) {
          activeToken = signPlayerToken(auth.player.id, { remember: true });
          setPlayerSessionCookie(res, req, activeToken, { remember: true });
        }
      }
      if (auth.authType === 'firebase') {
        const qUid = resolveUserQuotaKey(auth);
        const vault = await hydrateUserVaultIntoSession(qUid);
        const byok = getUserByokMeta(qUid);
        const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });
        return res.json({
          token: activeToken,
          remember: Boolean(auth.remember),
          authType: 'firebase',
          role: auth.role,
          isLobbyMember: Boolean(auth.isLobbyMember),
          linkedLobbyPlayerId: auth.linkedLobbyPlayerId || '',
          user: auth.user,
          player: auth.player,
          byok,
          quota,
          vault,
        });
      }
      const qUid = resolveUserQuotaKey(auth);
      const vault = await hydrateUserVaultIntoSession(qUid);
      const byok = getUserByokMeta(qUid);
      const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });
      res.json({
        token: activeToken,
        remember: Boolean(auth.remember),
        authType: 'lobby',
        role: 'community_member',
        isLobbyMember: true,
        player: {
          id: String(auth.player.id),
          name: clean(auth.player.name, 60),
          teamId: String(auth.player.teamId || ''),
          image: String(auth.player.image || ''),
          username: auth.player.username || '',
          mustChangePassword: Boolean(auth.mustChangePassword),
          authType: 'lobby',
          role: 'community_member',
          isLobbyMember: true,
        },
        byok,
        quota,
        vault,
      });
    } catch (err) {
      if ((err?.status === 401 || err?.statusCode === 401) && parseCookies(req)[PLAYER_COOKIE_NAME]) {
        clearPlayerSessionCookie(res, req);
      }
      next(err);
    }
  });

  app.post('/api/player/logout', (req, res, next) => {
    try {
      verifyOriginOrAjaxForCookie(req);
      clearPlayerSessionCookie(res, req);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/player/change-password', async (req, res, next) => {
    try {
      checkAuthRateLimit(req);
      const auth = await requirePlayerAuth(req);
      if (auth.authType === 'firebase' || auth.role === 'public_user' || !auth.isLobbyMember) {
        throw createError(tServer(auth.locale, 'publicLobbyForbidden'), 403);
      }
      const currentPassword = String(req.body?.currentPassword ?? '');
      const newPassword = String(req.body?.newPassword ?? '');
      const confirmPassword = String(req.body?.confirmPassword ?? '');

      if (!newPassword || newPassword.length < 4 || newPassword.length > 128) {
        throw createError('رمز عبور جدید باید بین ۴ تا ۱۲۸ کاراکتر باشد.', 400);
      }
      if (newPassword !== confirmPassword) {
        throw createError('تکرار رمز عبور جدید با رمز عبور جدید مطابقت ندارد.', 400);
      }

      await persistPlayerPasswordUpdate({
        playerId: auth.player.id,
        currentPassword,
        newPassword,
      });

      const remember = Boolean(auth.remember);
      const token = signPlayerToken(auth.player.id, { remember });
      setPlayerSessionCookie(res, req, token, { remember });
      res.json({
        ok: true,
        token,
        remember,
        player: {
          id: String(auth.player.id),
          name: clean(auth.player.name, 60),
          teamId: String(auth.player.teamId || ''),
          image: String(auth.player.image || ''),
          username: auth.player.username || '',
          mustChangePassword: false,
        },
      });
    } catch (err) {
      next(err);
    }
  });
}
