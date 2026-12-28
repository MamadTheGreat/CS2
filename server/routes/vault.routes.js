/* CS2 Coach Encrypted User Vault API Routes (/server/routes/vault.routes.js)
 * Persists and restores per-user SteamID64, personal Drive folder ID, and (via BYOK routes)
 * personal Gemini API key inside Admin's Google Drive as AES-256-GCM encrypted envelopes.
 */
import { resolveRequestLocale, tServer } from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';
import { createPolicyRouter } from '../middleware/route-policy.js';
import { resolveUserQuotaKey, getUserQuotaSnapshot, deleteUserQuotaRecord } from '../services/quota.js';
import { getUserByokMeta, removeUserByokSecret } from '../services/byok.js';
import { getUserSyncVaultMeta, removeUserSyncCredentials } from '../services/sync-vault.js';
import { clearUserDiscoveredReplayCache, resolveDemoOwnerKey } from '../services/auto-sync.js';
import { purgeDemoJobsForOwner } from '../services/demo-pipeline.js';
import {
  deleteUserVaultRecord,
  hydrateUserVaultIntoSession,
  updateUserVaultRecord,
} from '../services/user-vault.js';

export function registerVaultRoutes(app, { requirePlayerAuth }) {
  const policy = createPolicyRouter(app, { requirePlayerAuth });

  policy.get(
    '/api/player/vault',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      rateLimitBucket: 'user_vault_read',
      rateLimitMax: 60,
      rateLimitWindowMs: 60_000,
      description: 'Read authenticated user encrypted vault metadata',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
        const qUid = resolveUserQuotaKey(auth);
        const forceRefresh = req.query?.refresh === '1' || req.query?.refresh === 'true';
      const vault = await hydrateUserVaultIntoSession(qUid, { forceRefresh });
      const byok = getUserByokMeta(qUid);
      const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });
      res.json({ ok: true, vault, byok, quota });
    } catch (err) {
      next(err);
    }
    }
  );

  policy.post(
    '/api/player/vault',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      rateLimitBucket: 'user_vault_write',
      rateLimitMax: 40,
      rateLimitWindowMs: 60_000,
      maxBodyBytes: 64 * 1024,
      description: 'Update authenticated user encrypted vault fields',
    },
    async (req, res, next) => {
      try {
        const locale = resolveRequestLocale(req);
        const auth = req.authContext;
        if (auth.mustChangePassword) {
          throw createError(tServer(locale, 'mustChangePassword'), 403);
        }
        const qUid = resolveUserQuotaKey(auth);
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
    }
  );

  policy.post(
    '/api/player/delete-account',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      rateLimitBucket: 'user_account_delete',
      rateLimitMax: 5,
      rateLimitWindowMs: 60_000,
      maxBodyBytes: 32 * 1024,
      description: 'Delete authenticated user server vault, BYOK, sync credentials, caches, demo jobs, and quota records',
    },
    async (req, res, next) => {
      try {
        const locale = resolveRequestLocale(req);
        const auth = req.authContext;
        const qUid = resolveUserQuotaKey(auth);
        if (!qUid || qUid === 'anon') {
          throw createError('Authentication required.', 401);
        }
        const ownerKey = resolveDemoOwnerKey(auth);
        // Strictly erase only the authenticated caller's own server & Admin Drive records.
        const vaultOut = await deleteUserVaultRecord(qUid);
        const byokRemoved = removeUserByokSecret(qUid);
        const quotaRemoved = deleteUserQuotaRecord(qUid);
        const prevSyncMeta = getUserSyncVaultMeta(qUid);
        const hadSyncVault = Boolean(
          prevSyncMeta?.hasAuthCode ||
          prevSyncMeta?.hasShareCode ||
          prevSyncMeta?.steamId64 ||
          prevSyncMeta?.faceitLinked
        );
        removeUserSyncCredentials(qUid);
        const discoveryCacheCleared = clearUserDiscoveredReplayCache(qUid);
        const shouldPurgeDemoJobs = ownerKey.startsWith('user:') || ownerKey.startsWith('player:');
        const demoJobsPurged = shouldPurgeDemoJobs
          ? await purgeDemoJobsForOwner(ownerKey)
          : { purgedMemory: 0, purgedDisk: 0, total: 0 };

        res.json({
          ok: true,
          deleted: {
            adminVault: Boolean(vaultOut?.deleted),
            adminVaultStorage: vaultOut?.storage || 'none',
            byok: Boolean(byokRemoved),
            quota: Boolean(quotaRemoved),
            syncVault: hadSyncVault,
            discoveryCache: Number(discoveryCacheCleared || 0),
            demoJobs: Number(demoJobsPurged?.total || 0),
          },
          personalDrive: {
            managedClientSide: true,
            messageKey: 'driveFilesRetainedNotice',
            notice: tServer(locale, 'driveFilesRetainedNotice'),
          },
        });
      } catch (err) {
        next(err);
      }
    }
  );
}
