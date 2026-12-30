/* CS2 Coach Quota & Encrypted BYOK API Routes (/server/routes/quota-byok.routes.js) */
import { normalizeServerLocale, resolveRequestLocale, tServer } from '../locales/registry.js';
import { createError } from '../middleware/security-headers.js';
import { checkAiRateLimit, checkPublicRouteRateLimit } from '../middleware/rate-limit.js';
import {
  resolveUserQuotaKey,
  getUserQuotaSnapshot,
  syncQuotaRecordBonusState,
} from '../services/quota.js';
import {
  maskGeminiApiKey,
  validateGeminiApiKeyFormat,
  getUserByokMeta,
  recordUserByokError,
  clearUserByokError,
  resolveUserByokForKey,
  saveUserByokSecret,
  removeUserByokSecret,
  exportEncryptedByokVaultRecord,
  restoreEncryptedByokVaultRecord,
  attachByokRecoveryMeta,
} from '../services/byok.js';
import { verifyGeminiApiKeyLive } from '../services/gemini.js';
import {
  hydrateUserVaultIntoSession,
  saveUserVaultByokKey,
  removeUserVaultByokKey,
} from '../services/user-vault.js';

export function registerQuotaByokRoutes(app, { requirePlayerAuth }) {
  app.get('/api/player/quota', async (req, res, next) => {
    try {
      const auth = await requirePlayerAuth(req);
      const qUid = resolveUserQuotaKey(auth);
      const vault = await hydrateUserVaultIntoSession(qUid).catch(() => null);
      if (vault && typeof vault.bonusDemoParses === 'number') {
        syncQuotaRecordBonusState(qUid, vault.bonusDemoParses);
      }
      const byok = getUserByokMeta(qUid);
      const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });
      res.json({ ok: true, quota, byok });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/player/byok', async (req, res, next) => {
    try {
      const auth = await requirePlayerAuth(req);
      const qUid = resolveUserQuotaKey(auth);
      const vault = await hydrateUserVaultIntoSession(qUid);
      const byok = getUserByokMeta(qUid);
      const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });
      const byokVault = byok.enabled ? exportEncryptedByokVaultRecord(qUid) : null;
      res.json({ ok: true, byok, quota, byokVault, vault });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/player/byok/test', async (req, res, next) => {
    try {
      const locale = resolveRequestLocale(req);
      const auth = await requirePlayerAuth(req);
      if (auth.mustChangePassword) {
        throw createError(tServer(locale, 'mustChangePassword'), 403);
      }
      checkAiRateLimit(req, locale);
      const qUid = resolveUserQuotaKey(auth);
      const candidateRaw = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
      let keyToTest = '';
      let testingSaved = false;
      if (candidateRaw) {
        keyToTest = validateGeminiApiKeyFormat(candidateRaw, locale);
      } else {
        const saved = resolveUserByokForKey(qUid);
        if (!saved.active || !saved.apiKey) {
          throw createError(
            normalizeServerLocale(locale) === 'en'
              ? 'No saved personal API key found. Enter a key to test.'
              : 'کلید شخصی ذخیره‌شده‌ای یافت نشد. لطفاً یک کلید برای تست وارد کنید.',
            400
          );
        }
        keyToTest = saved.apiKey;
        testingSaved = true;
      }
      let check;
      try {
        check = await verifyGeminiApiKeyLive(keyToTest, locale);
      } catch (testErr) {
        if (testingSaved) {
          recordUserByokError(qUid, testErr?.code || 'BYOK_TEST_FAILED');
          attachByokRecoveryMeta(testErr, { uid: qUid, kind: 'aiChats', maskedKey: maskGeminiApiKey(keyToTest) });
        }
        throw testErr;
      }
      if (testingSaved) {
        clearUserByokError(qUid, check.verifiedAt);
        await saveUserVaultByokKey(qUid, keyToTest, { lastTestOk: true, lastTestedAt: check.verifiedAt }).catch(() => null);
      }
      const byok = getUserByokMeta(qUid);
      const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: byok.enabled });
      const byokVault = testingSaved && byok.enabled ? exportEncryptedByokVaultRecord(qUid) : null;
      res.json({
        ok: true,
        testedMaskedKey: maskGeminiApiKey(keyToTest),
        testedSaved: testingSaved,
        verifiedAt: check.verifiedAt,
        model: check.model,
        byok,
        quota,
        ...(byokVault ? { byokVault } : {}),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/player/byok', async (req, res, next) => {
    try {
      const locale = resolveRequestLocale(req);
      const auth = await requirePlayerAuth(req);
      if (auth.mustChangePassword) {
        throw createError(tServer(locale, 'mustChangePassword'), 403);
      }
      checkAiRateLimit(req, locale);
      const qUid = resolveUserQuotaKey(auth);
      const validKey = validateGeminiApiKeyFormat(req.body?.apiKey, locale);
      const check = await verifyGeminiApiKeyLive(validKey, locale);
      const byok = saveUserByokSecret(qUid, validKey, {
        lastTestOk: true,
        lastTestedAt: check.verifiedAt,
      });
      const vaultOut = await saveUserVaultByokKey(qUid, validKey, {
        lastTestOk: true,
        lastTestedAt: check.verifiedAt,
      }).catch(() => null);
      const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: true });
      const byokVault = exportEncryptedByokVaultRecord(qUid);
      res.json({
        ok: true,
        verifiedAt: check.verifiedAt,
        byok,
        quota,
        byokVault,
        ...(vaultOut?.vault ? { vault: vaultOut.vault } : {}),
        vaultSynced: Boolean(vaultOut),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/player/byok/restore', async (req, res, next) => {
    try {
      const locale = resolveRequestLocale(req);
      const auth = await requirePlayerAuth(req);
      if (auth.mustChangePassword) {
        throw createError(tServer(locale, 'mustChangePassword'), 403);
      }
      const qUid = resolveUserQuotaKey(auth);
      checkPublicRouteRateLimit(req, {
        bucket: 'byok_restore',
        maxCount: 30,
        windowMs: 60_000,
        userKey: qUid,
      });
      const out = restoreEncryptedByokVaultRecord(qUid, req.body?.vault);
      const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: out.meta.enabled });
      res.json({
        ok: true,
        restored: Boolean(out.restored),
        byok: out.meta,
        quota,
      });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/player/byok', async (req, res, next) => {
    try {
      const locale = resolveRequestLocale(req);
      const auth = await requirePlayerAuth(req);
      if (auth.mustChangePassword) {
        throw createError(tServer(locale, 'mustChangePassword'), 403);
      }
      const qUid = resolveUserQuotaKey(auth);
      const byok = removeUserByokSecret(qUid);
      const vaultOut = await removeUserVaultByokKey(qUid).catch(() => null);
      const quota = getUserQuotaSnapshot({ uid: qUid, byokActive: false });
      res.json({
        ok: true,
        byok,
        quota,
        ...(vaultOut?.vault ? { vault: vaultOut.vault } : {}),
        vaultSynced: Boolean(vaultOut),
      });
    } catch (err) {
      next(err);
    }
  });
}
