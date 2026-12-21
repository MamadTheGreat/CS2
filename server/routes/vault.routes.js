/* CS2 Coach Encrypted User Vault API Routes (/server/routes/vault.routes.js)
 * Persists and restores per-user SteamID64, personal Drive folder ID, and (via BYOK routes)
 * personal Gemini API key inside Admin's Google Drive as AES-256-GCM encrypted envelopes.
 */
import { resolveRequestLocale, tServer } from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';
import { checkPublicRouteRateLimit } from '../middleware/rate-limit.js';
import { resolveUserQuotaKey, getUserQuotaSnapshot, deleteUserQuotaRecord } from '../services/quota.js';
import { getUserByokMeta, removeUserByokSecret } from '../services/byok.js';
import {
  deleteUserVaultRecord,
  hydrateUserVaultIntoSession,
  updateUserVaultRecord,
} from '../services/user-vault.js';

export function registerVaultRoutes(app, { requirePlayerAuth }) {
  app.get('/api/player/vault', async (req, res, next) => {
    try {
      const auth = await requirePlayerAuth(req);
      const qUid = resolveUserQuotaKey(auth);
      checkPublicRouteRateLimit(req, {
        bucket: 'user_vault_read',
        maxCount: 60,
        windowMs: 60_000,
        userKey: qUid,
      });
      const forceRefresh = req.query?.refresh === '1' || req.query?.refresh === 'true';
      const vault = await hydrateUserVaultIntoSession(qUid, { forceRefresh });
      const byok = getUserByokMeta(qUid);
      const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });
      res.json({ ok: true, vault, byok, quota });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/player/vault', async (req, res, next) => {
    try {
      const locale = resolveRequestLocale(req);
      const auth = await requirePlayerAuth(req);
      if (auth.mustChangePassword) {
        throw createError(tServer(locale, 'mustChangePassword'), 403);
      }
      const qUid = resolveUserQuotaKey(auth);
      checkPublicRouteRateLimit(req, {
        bucket: 'user_vault_write',
        maxCount: 40,
        windowMs: 60_000,
        userKey: qUid,
      });
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const patch = {};
      if (Object.prototype.hasOwnProperty.call(body, 'steamId64')) {
        patch.steamId64 = body.steamId64;
      }
      if (Object.prototype.hasOwnProperty.call(body, 'personalDriveFolderId')) {
        patch.personalDriveFolderId = body.personalDriveFolderId;
      }
      if (Object.prototype.hasOwnProperty.call(body, 'personalDriveFolderName')) {
        patch.personalDriveFolderName = body.personalDriveFolderName;
      }
      // Note: personalAiKey is intentionally accepted ONLY via /api/player/byok where format & live test run.
      if (!Object.keys(patch).length) {
        throw createError('هیچ داده‌ای برای ذخیره‌سازی ارسال نشده است.', 400);
      }
      const out = await updateUserVaultRecord(qUid, patch);
      const byok = getUserByokMeta(qUid);
      const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });
      res.json({ ok: true, vault: out.vault, byok, quota });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/player/delete-account', async (req, res, next) => {
    try {
      const auth = await requirePlayerAuth(req);
      const qUid = resolveUserQuotaKey(auth);
      if (!qUid || qUid === 'anon') {
        throw createError('Authentication required.', 401);
      }
      checkPublicRouteRateLimit(req, {
        bucket: 'user_account_delete',
        maxCount: 5,
        windowMs: 60_000,
        userKey: qUid,
      });
      // Strictly erase only the authenticated caller's own server & Admin Drive records.
      const vaultOut = await deleteUserVaultRecord(qUid);
      const byokRemoved = removeUserByokSecret(qUid);
      const quotaRemoved = deleteUserQuotaRecord(qUid);
      res.json({
        ok: true,
        deleted: {
          adminVault: Boolean(vaultOut?.deleted),
          adminVaultStorage: vaultOut?.storage || 'none',
          byok: Boolean(byokRemoved),
          quota: Boolean(quotaRemoved),
        },
      });
    } catch (err) {
      next(err);
    }
  });
}
