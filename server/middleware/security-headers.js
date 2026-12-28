import { resolveRequestLocale, tServer, localizeServerMessage } from '../locales/registry.js';

export function createError(message, status = 400, meta = null) {
  const err = new Error(message);
  err.status = status;
  if (meta && typeof meta === 'object') {
    if (meta.code) err.code = String(meta.code).trim();
    if (meta.messageKey || meta.message_key) err.messageKey = String(meta.messageKey || meta.message_key).trim();
  }
  return err;
}

const DEFAULT_ERROR_META_BY_STATUS = Object.freeze({
  400: { code: 'BAD_REQUEST', messageKey: 'invalidRequest' },
  401: { code: 'UNAUTHORIZED', messageKey: 'unauthorized' },
  403: { code: 'FORBIDDEN', messageKey: 'forbidden' },
  404: { code: 'NOT_FOUND', messageKey: 'apiNotFound' },
  405: { code: 'METHOD_NOT_ALLOWED', messageKey: 'invalidRequest' },
  408: { code: 'REQUEST_TIMEOUT', messageKey: 'requestTimeout' },
  409: { code: 'CONFLICT', messageKey: 'conflict' },
  413: { code: 'PAYLOAD_TOO_LARGE', messageKey: 'payloadTooLarge' },
  415: { code: 'UNSUPPORTED_MEDIA_TYPE', messageKey: 'invalidRequest' },
  422: { code: 'UNPROCESSABLE_ENTITY', messageKey: 'invalidRequest' },
  429: { code: 'RATE_LIMITED', messageKey: 'rateLimited' },
  500: { code: 'INTERNAL_ERROR', messageKey: 'serverError' },
  502: { code: 'BAD_GATEWAY', messageKey: 'serverError' },
  503: { code: 'SERVICE_UNAVAILABLE', messageKey: 'serviceUnavailable' },
  504: { code: 'GATEWAY_TIMEOUT', messageKey: 'serverError' },
});

const SAFE_ERR_CODE_RE = /^[A-Z0-9][A-Z0-9_-]{1,63}$/;
const SAFE_MSG_KEY_RE = /^[a-zA-Z0-9_.-]{2,80}$/;

/**
 * Scrubs generic credentials, API keys, OAuth tokens, query secrets, PEM blocks,
 * stack-trace lines, and absolute server paths from outgoing error messages.
 */
export function redactGenericSecrets(rawVal) {
  if (rawVal === undefined || rawVal === null) return '';
  let text = String(rawVal);
  // Remove stack-trace frames if any leaked into err.message
  text = text.replace(/\r?\n\s*at\s+.+$/gm, '');
  // Scrub PEM private keys
  text = text.replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, '[REDACTED_KEY]');
  // Scrub Google API keys & OAuth access tokens & Firebase JWTs
  text = text.replace(/\bAIza[0-9A-Za-z_-]{16,}\b/g, 'AIza••••[REDACTED]');
  text = text.replace(/\bya29\.[0-9A-Za-z._-]{16,}\b/g, 'ya29••••[REDACTED]');
  text = text.replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[REDACTED_TOKEN]');
  // Scrub Bearer authorization headers
  text = text.replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[REDACTED]');
  // Scrub sensitive URL/query or key=value pairs
  text = text.replace(
    /\b((?:api[_-]?key|apikey|key|access[_-]?token|refresh[_-]?token|id[_-]?token|token|client[_-]?secret|steamidkey|steam[_-]?auth[_-]?code|secret|password|pin|x-admin-pin)\s*[=:]\s*)["']?[^\s&"',;)]+["']?/gi,
    '$1[REDACTED]'
  );
  // Scrub server filesystem paths & file:// URIs
  text = text.replace(/file:\/\/\/[^\s"'`)]+/g, '[INTERNAL_PATH]');
  text = text.replace(/(?:\/app\/applet|\/home\/[^\s/]+|\/root\/[^\s/]+)\/[^\s"'`):,]+/g, '[INTERNAL_PATH]');
  return text.trim();
}

export function sanitizeErrorMessage(rawMessage, redactSecrets = (v) => v, fallback = 'Server error') {
  const customRedacted = typeof redactSecrets === 'function' ? redactSecrets(String(rawMessage ?? '')) : String(rawMessage ?? '');
  const scrubbed = redactGenericSecrets(customRedacted);
  if (!scrubbed) return fallback;
  return scrubbed.length > 500 ? `${scrubbed.slice(0, 497)}...` : scrubbed;
}

export function resolveStandardErrorMeta(err, status = 400) {
  const fallback = DEFAULT_ERROR_META_BY_STATUS[status] || (
    status >= 500
      ? { code: 'INTERNAL_ERROR', messageKey: 'serverError' }
      : { code: 'BAD_REQUEST', messageKey: 'invalidRequest' }
  );
  const rawCode = typeof err?.code === 'string' ? err.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_') : '';
  const code = SAFE_ERR_CODE_RE.test(rawCode) ? rawCode : fallback.code;
  const rawMsgKey = typeof err?.messageKey === 'string'
    ? err.messageKey.trim()
    : (typeof err?.message_key === 'string' ? err.message_key.trim() : '');
  const messageKey = SAFE_MSG_KEY_RE.test(rawMsgKey) ? rawMsgKey : fallback.messageKey;
  return { code, message_key: messageKey };
}

export function buildStandardErrorResponse({ err, status, locale, redactSecrets }) {
  const rawStatus = Number(status ?? err?.status ?? err?.statusCode);
  const safeStatus = Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 400;
  const localized = localizeServerMessage(err?.message, locale);
  const fallbackMsg = tServer(locale, safeStatus >= 500 ? 'serverError' : 'invalidRequest');
  const message = sanitizeErrorMessage(localized, redactSecrets, fallbackMsg);
  const meta = resolveStandardErrorMeta(err, safeStatus);

  const body = {
    error: message,
    code: meta.code,
    message_key: meta.message_key,
    locale,
  };
  if (err?.field) body.field = String(err.field).replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64);
  if (err?.retryAfterSec) body.retryAfterSec = err.retryAfterSec;
  if (err?.quotaKind) body.quotaKind = err.quotaKind;
  if (err?.quota) body.quota = err.quota;
  if (err?.byokError) body.byokError = true;
  if (err?.byokRecovery) body.byokRecovery = err.byokRecovery;
  return { status: safeStatus, body };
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
    res.status(404).json({
      error: tServer(locale, 'apiNotFound'),
      code: 'NOT_FOUND',
      message_key: 'apiNotFound',
      locale,
    });
  };
}

export function createCentralErrorHandler({ redactSecrets = (val) => val } = {}) {
  return (err, req, res, next) => {
    if (res?.headersSent) {
      return next(err);
    }
    const locale = resolveRequestLocale(req);
    const { status, body } = buildStandardErrorResponse({ err, locale, redactSecrets });
    if (body.retryAfterSec && (status === 429 || status === 503)) {
      res.set('Retry-After', String(body.retryAfterSec));
    }
    res.status(status).json(body);
  };
}
