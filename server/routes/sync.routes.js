/* CS2 Coach Auto-Sync API Routes (/server/routes/sync.routes.js)
 * Exposes authenticated, rate-limited endpoints for encrypted Steam/FACEIT sync setup,
 * background auto-sync triggering, and streaming completed demos to personal Drive ("CS2 Data").
 */
import { resolveRequestLocale, tServer } from '../locales/registry.js';
import { getFaceitWebhookSecret } from '../config/env.js';
import { createError } from '../middleware/security-headers.js';
import { checkToolsRateLimit } from '../middleware/rate-limit.js';
import { createPolicyRouter } from '../middleware/route-policy.js';
import {
  archiveSyncedDemoJobToPersonalDrive,
  configureUserSteamSync,
  connectUserFaceitSync,
  disconnectUserSync,
  getUserSyncStatus,
  inspectUserSyncMatches,
  resolveSyncUserKey,
  restoreUserSyncVault,
  runUserAutoSync,
} from '../services/auto-sync.js';
import {
  extractFaceitWebhookEvent,
  faceitWebhookDedupeCache,
  syncPollingScheduler,
  verifyFaceitWebhookSignature,
} from '../services/sync-scheduler.js';

function extractPersonalDriveToken(req) {
  const headerToken = String(
    req?.headers?.['x-drive-access-token'] ||
      req?.headers?.['x-personal-drive-token'] ||
      ''
  ).trim();
  const bodyToken = typeof req?.body?.personalDriveToken === 'string'
    ? req.body.personalDriveToken.trim()
    : '';
  return headerToken || bodyToken;
}

const SAFE_REPLAY_MAP_KEY_RE = /^(?:CSGO-[A-Za-z0-9]{5}(?:-[A-Za-z0-9]{5}){4}|steam_share:\d{10,24})$/;

export function sanitizeExplicitReplayUrls(raw) {
  const out = Object.create(null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  let count = 0;
  for (const key of Object.keys(raw)) {
    if (count >= 10) break;
    if (!Object.prototype.hasOwnProperty.call(raw, key)) continue;
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    if (!SAFE_REPLAY_MAP_KEY_RE.test(key)) continue;
    const val = raw[key];
    if (typeof val !== 'string') continue;
    const trimmed = val.trim();
    if (!trimmed || trimmed.length > 2048) continue;
    out[key] = trimmed;
    count += 1;
  }
  return out;
}

export function registerSyncRoutes(
  app,
  {
    requirePlayerAuth,
    getWebhookSecretFn = getFaceitWebhookSecret,
    webhookDedupeCache = faceitWebhookDedupeCache,
    onFaceitWebhookMatch = (evt) => syncPollingScheduler.scheduleWebhookTrigger(evt),
  } = {}
) {
  const policy = createPolicyRouter(app, { requirePlayerAuth });

  policy.get(
    '/api/sync/status',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      rateLimitBucket: 'sync_status',
      rateLimitMax: 60,
      rateLimitWindowMs: 60_000,
      description: 'Read authenticated user auto-sync status',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
        const locale = resolveRequestLocale(req, auth.locale);
        res.json(getUserSyncStatus({ auth, locale }));
      } catch (err) {
        next(err);
      }
    }
  );

  policy.post(
    '/api/sync/restore-vault',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      rateLimitBucket: 'sync_vault_restore',
      rateLimitMax: 30,
      rateLimitWindowMs: 60_000,
      maxBodyBytes: 256 * 1024,
      description: 'Restore encrypted sync vault for authenticated user',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
        const locale = resolveRequestLocale(req, auth.locale);
        if (auth.mustChangePassword) {
          throw createError(tServer(locale, 'mustChangePassword'), 403);
        }
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const out = restoreUserSyncVault({
          auth,
          syncVault: body.syncVault || body.vault || null,
          locale,
        });
        res.json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  policy.post(
    '/api/sync/steam-config',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      rateLimitBucket: 'sync_steam_cfg',
      rateLimitMax: 20,
      rateLimitWindowMs: 60_000,
      maxBodyBytes: 32 * 1024,
      description: 'Configure encrypted Steam auto-sync credentials',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
        const locale = resolveRequestLocale(req, auth.locale);
        if (auth.mustChangePassword) {
          throw createError(tServer(locale, 'mustChangePassword'), 403);
        }
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const out = configureUserSteamSync({
          auth,
          steamAuthCode: body.steamAuthCode,
          lastShareCode: body.lastShareCode,
          steamId64: body.steamId64,
          locale,
        });
        res.json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  policy.post(
    '/api/sync/faceit-connect',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      rateLimitBucket: 'sync_faceit_cfg',
      rateLimitMax: 20,
      rateLimitWindowMs: 60_000,
      maxBodyBytes: 32 * 1024,
      description: 'Connect FACEIT account for auto-sync',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
        const locale = resolveRequestLocale(req, auth.locale);
        if (auth.mustChangePassword) {
          throw createError(tServer(locale, 'mustChangePassword'), 403);
        }
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const out = await connectUserFaceitSync({
          auth,
          steamId64: body.steamId64 || '',
          nickname: body.nickname || '',
          locale,
        });
        res.json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  policy.delete(
    '/api/sync/config',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      rateLimitBucket: 'sync_cfg_del',
      rateLimitMax: 20,
      rateLimitWindowMs: 60_000,
      description: 'Disconnect auto-sync provider configuration',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
        const locale = resolveRequestLocale(req, auth.locale);
        if (auth.mustChangePassword) {
          throw createError(tServer(locale, 'mustChangePassword'), 403);
        }
        const provider = String(req.query?.provider || req.body?.provider || 'all').trim();
        res.json(disconnectUserSync({ auth, provider, locale }));
      } catch (err) {
        next(err);
      }
    }
  );

  policy.post(
    '/api/sync/unlink',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      rateLimitBucket: 'sync_cfg_del',
      rateLimitMax: 20,
      rateLimitWindowMs: 60_000,
      maxBodyBytes: 32 * 1024,
      description: 'Unlink auto-sync provider configuration',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
        const locale = resolveRequestLocale(req, auth.locale);
        if (auth.mustChangePassword) {
          throw createError(tServer(locale, 'mustChangePassword'), 403);
        }
        const provider = String(req.body?.provider || 'all').trim();
        res.json(disconnectUserSync({ auth, provider, locale }));
      } catch (err) {
        next(err);
      }
    }
  );

  policy.post(
    '/api/sync/discover',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      rateLimitBucket: 'sync_discover',
      rateLimitMax: 25,
      rateLimitWindowMs: 5 * 60_000,
      maxBodyBytes: 2 * 1024 * 1024,
      description: 'Discover new Steam/FACEIT matches for authenticated user',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
        const locale = resolveRequestLocale(req, auth.locale);
        if (auth.mustChangePassword) {
          throw createError(tServer(locale, 'mustChangePassword'), 403);
        }
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const out = await inspectUserSyncMatches({
          auth,
          existingMatches: Array.isArray(body.existingMatches) ? body.existingMatches : [],
          providers: body.providers || ['steam', 'faceit'],
          maxSteam: body.maxSteam,
          maxFaceit: body.maxFaceit,
          clusterHints: Array.isArray(body.clusterHints) ? body.clusterHints : [],
          explicitReplayUrls: sanitizeExplicitReplayUrls(body.explicitReplayUrls),
          locale,
        });
        res.json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  policy.post(
    '/api/sync/run',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      rateLimitBucket: 'sync_run',
      rateLimitMax: 15,
      rateLimitWindowMs: 5 * 60_000,
      maxBodyBytes: 2 * 1024 * 1024,
      description: 'Trigger auto-sync demo ingestion jobs for authenticated user',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
        const locale = resolveRequestLocale(req, auth.locale);
        if (auth.mustChangePassword) {
          throw createError(tServer(locale, 'mustChangePassword'), 403);
        }
        const syncUid = resolveSyncUserKey(auth, locale);
        checkToolsRateLimit(req, syncUid, 'sync_run', 12, 5 * 60_000);

        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const out = await runUserAutoSync({
          auth,
          existingMatches: Array.isArray(body.existingMatches) ? body.existingMatches : [],
          providers: body.providers || ['steam', 'faceit'],
          selectedKeys: Array.isArray(body.selectedKeys) ? body.selectedKeys.slice(0, 50) : null,
          maxEnqueue: body.maxEnqueue,
          maxSteam: body.maxSteam,
          maxFaceit: body.maxFaceit,
          clusterHints: Array.isArray(body.clusterHints) ? body.clusterHints : [],
          explicitReplayUrls: sanitizeExplicitReplayUrls(body.explicitReplayUrls),
          locale,
        });
        res.json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  policy.post(
    '/api/sync/save-to-drive',
    {
      access: 'solo_owner',
      rateLimitProfile: 'user',
      rateLimitBucket: 'sync_save_drive',
      rateLimitMax: 25,
      rateLimitWindowMs: 5 * 60_000,
      maxBodyBytes: 256 * 1024,
      description: 'Stream completed synced demo artifacts to user personal Drive',
    },
    async (req, res, next) => {
      try {
        const auth = req.authContext;
        const locale = resolveRequestLocale(req, auth.locale);
        if (auth.mustChangePassword) {
          throw createError(tServer(locale, 'mustChangePassword'), 403);
        }
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const out = await archiveSyncedDemoJobToPersonalDrive({
          auth,
          jobId: body.jobId,
          driveToken: extractPersonalDriveToken(req),
          folderId: body.folderId || '',
          rootFolderId: body.rootFolderId || '',
          folderName: body.folderName || '',
          locale,
        });
        res.json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  // Optional FACEIT webhook endpoint (fail-closed HMAC-SHA256 verification + 24h dedupe)
  policy.post(
    '/api/sync/webhooks/faceit',
    {
      access: 'public_read',
      rateLimitProfile: 'public',
      rateLimitBucket: 'sync_webhook_faceit',
      rateLimitMax: 60,
      rateLimitWindowMs: 60_000,
      requireOriginCheck: false,
      maxBodyBytes: 256 * 1024,
      description: 'HMAC-SHA256 signed FACEIT match webhook receiver',
    },
    async (req, res, next) => {
      try {
        const signatureHeader = String(
        req?.headers?.['x-faceit-signature'] ||
          req?.headers?.['faceit-signature'] ||
          req?.headers?.['x-hub-signature-256'] ||
          ''
      ).trim();
      const timestampHeader = String(
        req?.headers?.['x-faceit-timestamp'] ||
          req?.headers?.['x-webhook-timestamp'] ||
          ''
      ).trim();
      const deliveryIdHeader = String(
        req?.headers?.['x-faceit-delivery'] ||
          req?.headers?.['x-webhook-id'] ||
          ''
      ).trim();

      const rawBody = Buffer.isBuffer(req?.rawBody) || typeof req?.rawBody === 'string'
        ? req.rawBody
        : null;

      const sigCheck = verifyFaceitWebhookSignature({
        rawBody,
        signatureHeader,
        timestampHeader,
        secret: getWebhookSecretFn(),
      });
      if (!sigCheck.ok) {
        return res.status(sigCheck.status).json({
          ok: false,
          code: sigCheck.code,
        });
      }

      const body = req.body && typeof req.body === 'object' ? req.body : null;
      const evt = extractFaceitWebhookEvent(body, { deliveryIdHeader });
      if (!evt.ok) {
        return res.status(400).json({
          ok: false,
          code: evt.code,
        });
      }
      if (evt.ignored) {
        return res.status(200).json({
          ok: true,
          status: 'ignored',
          code: evt.code,
        });
      }

      const isNew = webhookDedupeCache.markIfNew(evt.dedupeKey);
      if (!isNew) {
        return res.status(200).json({
          ok: true,
          status: 'duplicate_skipped',
          code: 'DUPLICATE_WEBHOOK_DELIVERY',
          matchId: evt.matchId,
          provider: evt.provider,
        });
      }

      if (typeof onFaceitWebhookMatch === 'function') {
        await Promise.resolve(onFaceitWebhookMatch(evt));
      }

      return res.status(200).json({
        ok: true,
        status: 'accepted',
        code: 'WEBHOOK_ACCEPTED',
        provider: evt.provider,
        matchId: evt.matchId,
        externalMatchKey: evt.externalMatchKey,
      });
    } catch (err) {
      next(err);
    }
    }
  );
}
