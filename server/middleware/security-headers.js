import { resolveRequestLocale, tServer, localizeServerMessage } from '../locales/registry.js';

export function createError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function extractFrameAncestorsFromCspHeader(headerVal) {
  const directives = String(headerVal || '')
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean);
  for (const dir of directives) {
    const match = /^frame-ancestors\s+(.+)$/i.exec(dir);
    if (match && match[1]) return match[1].trim();
  }
  return '';
}

function resolveSafeFrameAncestors(override) {
  const rawSource =
    override !== undefined
      ? override
      : process.env.CSP_FRAME_ANCESTORS || extractFrameAncestorsFromCspHeader(process.env.CSP_HEADER_VALUE);
  const raw = String(rawSource || '').trim();
  if (!raw) return "'none'";
  const tokens = raw.split(/\s+/).filter(Boolean);
  const safe = tokens.filter(
    (tok) => tok === "'none'" || tok === "'self'" || /^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(tok)
  );
  if (!safe.length || safe.length !== tokens.length) return "'none'";
  if (safe.length > 1 && safe.includes("'none'")) return "'none'";
  return safe.join(' ');
}

export function buildContentSecurityPolicy({ frameAncestors } = {}) {
  const ancestors = resolveSafeFrameAncestors(frameAncestors);
  const directives = [
    "default-src 'self'",
    "script-src 'self' https://www.gstatic.com https://apis.google.com https://accounts.google.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https:",
    "connect-src 'self' https://www.googleapis.com https://apis.google.com https://accounts.google.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://www.gstatic.com https://*.firebaseio.com wss://*.firebaseio.com https://firebaseinstallations.googleapis.com",
    "frame-src 'self' https://accounts.google.com https://apis.google.com https://docs.google.com https://drive.google.com https://*.firebaseapp.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://accounts.google.com",
    `frame-ancestors ${ancestors}`,
  ];
  return { policy: directives.join('; '), frameAncestors: ancestors };
}

export function applySecurityHeaders(app) {
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    const { policy, frameAncestors } = buildContentSecurityPolicy();
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Security-Policy', policy);
    res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    res.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    if (frameAncestors === "'none'") {
      res.set('X-Frame-Options', 'DENY');
    }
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
