import { resolveRequestLocale, tServer, localizeServerMessage } from '../locales/registry.js';

export function createError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export function applySecurityHeaders(app) {
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    next();
  });
}

export function createApiNotFoundHandler() {
  return (req, res) => {
    const locale = resolveRequestLocale(req);
    res.status(404).json({ error: tServer(locale, 'apiNotFound'), locale });
  };
}

export function createCentralErrorHandler({ redactSecrets = (val) => val } = {}) {
  return (err, req, res, next) => {
    const locale = resolveRequestLocale(req);
    const status = err?.status || err?.statusCode || 400;
    if (err?.retryAfterSec && (status === 429 || status === 503)) {
      res.set('Retry-After', String(err.retryAfterSec));
    }
    res.status(status).json({
      error: redactSecrets(localizeServerMessage(err?.message, locale)),
      locale,
      ...(err?.code ? { code: err.code } : {}),
      ...(err?.retryAfterSec ? { retryAfterSec: err.retryAfterSec } : {}),
      ...(err?.quotaKind ? { quotaKind: err.quotaKind } : {}),
      ...(err?.quota ? { quota: err.quota } : {}),
      ...(err?.byokError ? { byokError: true } : {}),
      ...(err?.byokRecovery ? { byokRecovery: err.byokRecovery } : {}),
    });
  };
}
