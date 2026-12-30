import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  PORT,
  APP_ROLE,
  QUEUE_DRIVER,
  SYNC_POLLING_ENABLED,
  shouldRunWebServer,
  shouldRunQueueWorker,
} from './server/config/env.js';
import {
  applySecurityHeaders,
  createApiNotFoundHandler,
  createCentralErrorHandler,
  redactGenericSecrets,
} from './server/middleware/security-headers.js';
import { createGlobalApiRateLimiter } from './server/middleware/rate-limit.js';
import { createAuthGuards } from './server/middleware/auth.js';
import { redactApiKeySecrets } from './server/services/byok.js';
import { redactAllGeminiEnvSecrets } from './server/services/gemini.js';
import { redactSyncSecrets } from './server/services/sync-vault.js';
import { redactFaceitSecrets } from './server/services/faceit.js';
import { redactSteamApiKey } from './server/services/steam.js';
import { syncPollingScheduler } from './server/services/sync-scheduler.js';
import {
  prepareAndUploadDemoArchive,
  commitDemoArchiveRecord,
} from './server/services/demo-pipeline.js';
import { configureDemoInsightsHandlers } from './server/services/demo-insights.js';
import {
  invalidateDemoCaches,
  configureSheetsStoreHandlers,
  clearAppDataSnapshot,
  loadCurrentAppData,
  loadPlayerAccountsForAuth,
  buildFirebasePlayerContext,
} from './server/services/sheets-store.js';
import { computeRankBenchmarkComparison } from './server/services/rank-engine.js';
import { sanitizePlayerCalibrationContext } from './server/services/ai-context.js';
import { registerPageRoutes } from './server/routes/pages.routes.js';
import { registerPublicRoutes } from './server/routes/public.routes.js';
import { registerAuthRoutes } from './server/routes/auth.routes.js';
import { registerQuotaByokRoutes } from './server/routes/quota-byok.routes.js';
import { registerVaultRoutes } from './server/routes/vault.routes.js';
import { registerLobbyRoutes } from './server/routes/lobby.routes.js';
import { registerDemoRoutes } from './server/routes/demo.routes.js';
import { registerPersonalRoutes } from './server/routes/personal.routes.js';
import { registerSyncRoutes } from './server/routes/sync.routes.js';
import { registerAiRoutes } from './server/routes/ai.routes.js';
import { registerAuditRoutes } from './server/routes/audit.routes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
applySecurityHeaders(app);
app.use('/api', createGlobalApiRateLimiter({ bucket: 'api_global', maxCount: 180, windowMs: 60_000 }));
app.use(express.json({
  limit: '18mb',
  verify: (req, _res, buf) => {
    if (req?.originalUrl && req.originalUrl.startsWith('/api/sync/webhooks/')) {
      req.rawBody = Buffer.from(buf);
    }
  },
}));

const aiCache = new Map();
const aiInFlight = new Map();
function invalidateAiCache() {
  aiCache.clear();
  clearAppDataSnapshot();
  invalidateDemoCaches();
}

configureSheetsStoreHandlers({
  prepareAndUploadDemoArchive,
  commitDemoArchiveRecord,
  onInvalidateAiCache: () => aiCache.clear(),
});

configureDemoInsightsHandlers({
  sanitizePlayerCalibrationContext,
  computeRankBenchmarkComparison,
});

const { requirePlayerAuth, requireAdminOrPlayer } = createAuthGuards({
  loadCurrentAppData,
  loadPlayerAccountsForAuth,
  buildFirebasePlayerContext,
});

registerPageRoutes(app, { rootDir: __dirname, express });
registerPublicRoutes(app, { rootDir: __dirname, requirePlayerAuth });
registerAuthRoutes(app, { requirePlayerAuth });
registerQuotaByokRoutes(app, { requirePlayerAuth });
registerVaultRoutes(app, { requirePlayerAuth });
registerLobbyRoutes(app, { requirePlayerAuth, requireAdminOrPlayer, invalidateAiCache });
registerDemoRoutes(app, { express, requireAdminOrPlayer });
registerPersonalRoutes(app, { requirePlayerAuth });
registerSyncRoutes(app, { requirePlayerAuth });
registerAiRoutes(app, { requirePlayerAuth, aiCache, aiInFlight });
registerAuditRoutes(app, { requirePlayerAuth });

const redactAllServerSecrets = (val) =>
  redactGenericSecrets(
    redactSteamApiKey(
      redactFaceitSecrets(
        redactSyncSecrets(
          redactAllGeminiEnvSecrets(
            redactApiKeySecrets(val)
          )
        )
      )
    )
  );

app.use('/api', createApiNotFoundHandler());
app.use(createCentralErrorHandler({ redactSecrets: redactAllServerSecrets }));

if (shouldRunQueueWorker(APP_ROLE) && SYNC_POLLING_ENABLED) {
  syncPollingScheduler.start();
}

if (shouldRunWebServer(APP_ROLE)) {
  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`MatchMind CS2 server running at http://0.0.0.0:${PORT} (role=${APP_ROLE}, queue=${QUEUE_DRIVER})`);
  });
  httpServer.requestTimeout = 60 * 60 * 1000;
  httpServer.timeout = 60 * 60 * 1000;
  httpServer.headersTimeout = 5 * 60 * 1000;
  httpServer.keepAliveTimeout = 120 * 1000;
} else if (shouldRunQueueWorker(APP_ROLE)) {
  console.log(`MatchMind CS2 demo worker started (role=${APP_ROLE}, queue=${QUEUE_DRIVER})`);
  const shutdown = () => {
    syncPollingScheduler.stop();
    process.exit(0);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
