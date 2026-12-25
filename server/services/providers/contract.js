/* MatchMind CS2 — Unified Provider Adapter & Option A Pending Import Contract
 * (/server/services/providers/contract.js)
 *
 * Defines the zero-dependency contract shared by all match/demo providers
 * (Steam, FACEIT, ESEA via FACEIT, Renown, Gamers Club, Esportal) and the
 * Option A encrypted pending_imports queue schema (7-day TTL, AES-256-GCM + AAD
 * bound to UID, strictly ZERO Google Drive Refresh Tokens stored server-side).
 */

export const PROVIDER_CONTRACT_VERSION = 1;

export const PROVIDER_IDS = Object.freeze([
  'steam',
  'faceit',
  'esea',
  'renown',
  'gamersclub',
  'esportal',
]);

export const PROVIDER_SUPPORT_TIERS = Object.freeze([
  'official_api',
  'via_partner',
  'partner_required',
  'manual_import',
]);

export const PENDING_IMPORT_VERSION = 1;
export const PENDING_IMPORT_TTL_DAYS = 7;
export const PENDING_IMPORT_TTL_MS = PENDING_IMPORT_TTL_DAYS * 24 * 60 * 60 * 1000;
export const PENDING_IMPORT_MAX_REPLAY_BYTES = 10 * 1024 * 1024; // 10 MiB

export const PENDING_IMPORT_STATUSES = Object.freeze([
  'pending',
  'transferring',
  'transferred',
  'expired',
  'failed',
]);

export const PENDING_IMPORT_TERMINAL_STATUSES = Object.freeze([
  'transferred',
  'expired',
]);

export const PENDING_IMPORT_MAP_IDS = Object.freeze([
  'mirage',
  'inferno',
  'dust2',
  'nuke',
  'ancient',
  'anubis',
  'overpass',
  'train',
  'vertigo',
]);

/**
 * Default v5.0 Phase 6 sync storage decision (Option A):
 * - Server background workers store encrypted lightweight import envelopes in
 *   /users/{uid}/pending_imports/{importId} with a strict 7-day TTL.
 * - Upon opening the app (RAM-only drive.file token), the client transfers
 *   ready matches straight into the user's personal Google Drive "CS2 Data"
 *   folder with zero clicks and deletes the temporary queue item.
 * - Zero Google Drive Refresh Tokens are ever stored on the server.
 */
export const SYNC_STORAGE_ARCHITECTURE = Object.freeze({
  mode: 'option_a_pending_queue',
  defaultOption: 'A',
  storesDriveRefreshToken: false,
  storesDriveAccessToken: false,
  ttlDays: PENDING_IMPORT_TTL_DAYS,
  ttlMs: PENDING_IMPORT_TTL_MS,
  encryptionScheme: 'AES-256-GCM+AAD(uid)',
  collectionTemplate: '/users/{uid}/pending_imports/{importId}',
  targetDriveFolder: 'CS2 Data',
});

// Exact validation regexes mirrored verbatim in firebase-blueprint.json & firestore.rules
export const PENDING_IMPORT_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;
export const PENDING_IMPORT_UID_RE = /^[a-zA-Z0-9_:-]{6,128}$/;
export const PENDING_IMPORT_EXTERNAL_KEY_RE = /^[a-zA-Z0-9_.:-]{4,96}$/;
export const PENDING_IMPORT_B64_RE = /^[A-Za-z0-9+/=]+$/;
export const PENDING_IMPORT_SHA256_RE = /^([a-fA-F0-9]{64})?$/;
export const PENDING_IMPORT_ERROR_CODE_RE = /^[a-zA-Z0-9_-]*$/;

export const PENDING_IMPORT_REQUIRED_KEYS = Object.freeze([
  'id',
  'ownerUid',
  'provider',
  'externalMatchKey',
  'status',
  'v',
  'iv',
  'tag',
  'ct',
  'createdAt',
  'updatedAt',
  'expiresAt',
]);

export const PENDING_IMPORT_OPTIONAL_KEYS = Object.freeze([
  'mapId',
  'sourceSha256',
  'replaySizeBytes',
  'errorCode',
]);

export const PENDING_IMPORT_ALLOWED_KEYS = Object.freeze([
  ...PENDING_IMPORT_REQUIRED_KEYS,
  ...PENDING_IMPORT_OPTIONAL_KEYS,
]);

export const FORBIDDEN_SECRET_KEYS = Object.freeze([
  'refreshToken',
  'refresh_token',
  'driveRefreshToken',
  'drive_refresh_token',
  'driveAccessToken',
  'drive_access_token',
  'driveToken',
  'drive_token',
  'accessToken',
  'access_token',
  'idToken',
  'id_token',
  'steamAuthCode',
  'steam_auth_code',
  'authCode',
  'auth_code',
  'lastShareCode',
  'shareCode',
  'steamApiKey',
  'steam_api_key',
  'faceitApiKey',
  'faceit_api_key',
  'webhookSecret',
  'webhook_secret',
  'apiKey',
  'api_key',
  'byokKey',
  'clientSecret',
  'client_secret',
]);

const PROVIDER_ID_SET = new Set(PROVIDER_IDS);
const SUPPORT_TIER_SET = new Set(PROVIDER_SUPPORT_TIERS);
const STATUS_SET = new Set(PENDING_IMPORT_STATUSES);
const MAP_ID_SET = new Set(PENDING_IMPORT_MAP_IDS);
const ALLOWED_KEY_SET = new Set(PENDING_IMPORT_ALLOWED_KEYS);
const FORBIDDEN_KEY_SET = new Set(FORBIDDEN_SECRET_KEYS.map((k) => k.toLowerCase()));

const REQUIRED_ADAPTER_METHODS = Object.freeze([
  'isConfigured',
  'resolveAccount',
  'fetchNewMatches',
  'resolveDemoDownload',
  'fetchScoreboardFallback',
]);

// Patterns for plaintext tokens/keys that must never appear in pending_imports records
const FORBIDDEN_SECRET_VALUE_PATTERNS = Object.freeze([
  /\b1\/\/[A-Za-z0-9_-]{20,}/, // Google OAuth2 refresh token
  /\bya29\.[A-Za-z0-9_-]{20,}/, // Google OAuth2 access token
  /\bAIza[0-9A-Za-z_-]{20,}/, // Google/Gemini API key
  /\bCSGO(?:-[A-Za-z0-9]{5}){5}\b/, // Plaintext Valve Match Sharing Code
  /\b[A-Z0-9]{4}-[A-Z0-9]{5}-[A-Z0-9]{4}\b/, // Plaintext Steam Auth Code
]);

const SAFE_HOSTNAME_RE = /^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;
const IPV4_LIKE_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;

export function isForbiddenSecretKey(key) {
  return FORBIDDEN_KEY_SET.has(String(key || '').trim().toLowerCase());
}

/**
 * Recursively detects forbidden Drive tokens, OAuth credentials, API keys,
 * or plaintext Steam auth/share codes anywhere inside a record object.
 */
export function containsForbiddenDriveOrApiSecret(value, { maxDepth = 6 } = {}) {
  if (maxDepth < 0 || value == null) return null;
  if (typeof value === 'string') {
    for (const pattern of FORBIDDEN_SECRET_VALUE_PATTERNS) {
      if (pattern.test(value)) {
        return `forbidden_secret_value_pattern:${pattern.source.slice(0, 24)}`;
      }
    }
    return null;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = containsForbiddenDriveOrApiSecret(value[i], { maxDepth: maxDepth - 1 });
      if (hit) return hit;
    }
    return null;
  }
  if (typeof value === 'object' && !(value instanceof Date)) {
    for (const [key, val] of Object.entries(value)) {
      if (isForbiddenSecretKey(key)) {
        return `forbidden_secret_key:${key}`;
      }
      const hit = containsForbiddenDriveOrApiSecret(val, { maxDepth: maxDepth - 1 });
      if (hit) return hit;
    }
  }
  return null;
}

/**
 * Validates and normalizes an adapter's HTTPS hostname allowlist (exact domain or *.domain).
 * Rejects schemes, paths, ports, IP literals, localhost, and bare wildcards.
 */
export function normalizeProviderHostnameAllowlist(hosts) {
  if (!Array.isArray(hosts)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of hosts) {
    const host = String(raw || '').trim().toLowerCase();
    if (!host || host.length > 128) continue;
    if (host.includes('/') || host.includes(':') || host.includes('?') || host.includes('#')) continue;
    if (host === 'localhost' || host.endsWith('.localhost') || IPV4_LIKE_RE.test(host)) continue;
    if (!SAFE_HOSTNAME_RE.test(host)) continue;
    if (!seen.has(host)) {
      seen.add(host);
      out.push(host);
    }
  }
  return out;
}

/**
 * Validates a ProviderAdapter object against the v5.0 Phase 6 contract.
 * Returns { ok: boolean, errors: string[], summary: object | null }.
 */
export function validateProviderAdapter(adapter) {
  const errors = [];
  if (!adapter || typeof adapter !== 'object' || Array.isArray(adapter)) {
    return { ok: false, errors: ['Adapter must be a non-null object.'], summary: null };
  }

  const id = typeof adapter.id === 'string' ? adapter.id.trim() : '';
  if (!PROVIDER_ID_SET.has(id)) {
    errors.push(`Invalid adapter.id "${id}". Allowed: ${PROVIDER_IDS.join(', ')}.`);
  }

  const supportTier = typeof adapter.supportTier === 'string' ? adapter.supportTier.trim() : '';
  if (!SUPPORT_TIER_SET.has(supportTier)) {
    errors.push(`Invalid adapter.supportTier "${supportTier}". Allowed: ${PROVIDER_SUPPORT_TIERS.join(', ')}.`);
  }

  if (adapter.label !== undefined && (typeof adapter.label !== 'string' || adapter.label.trim().length < 2 || adapter.label.length > 64)) {
    errors.push('Optional adapter.label must be a string between 2 and 64 characters.');
  }

  for (const methodName of REQUIRED_ADAPTER_METHODS) {
    if (typeof adapter[methodName] !== 'function') {
      errors.push(`Missing required adapter method "${methodName}()".`);
    }
  }

  let allowedHosts = [];
  if (adapter.allowedHosts !== undefined) {
    if (!Array.isArray(adapter.allowedHosts)) {
      errors.push('Optional adapter.allowedHosts must be an array of domain strings.');
    } else {
      allowedHosts = normalizeProviderHostnameAllowlist(adapter.allowedHosts);
      if (allowedHosts.length !== adapter.allowedHosts.length) {
        errors.push('One or more entries in adapter.allowedHosts are invalid (must be exact HTTPS host or *.domain).');
      }
    }
  }

  const secretHit = containsForbiddenDriveOrApiSecret({
    id: adapter.id,
    label: adapter.label,
    allowedHosts: adapter.allowedHosts,
    capabilities: adapter.capabilities,
  });
  if (secretHit) {
    errors.push(`Adapter metadata must not include secrets (${secretHit}).`);
  }

  if (errors.length > 0) {
    return { ok: false, errors, summary: null };
  }

  return {
    ok: true,
    errors: [],
    summary: {
      id,
      supportTier,
      label: typeof adapter.label === 'string' ? adapter.label.trim() : id,
      allowedHosts,
      contractVersion: PROVIDER_CONTRACT_VERSION,
    },
  };
}

export function assertValidProviderAdapter(adapter) {
  const result = validateProviderAdapter(adapter);
  if (!result.ok) {
    throw new TypeError(`Invalid ProviderAdapter: ${result.errors.join(' ')}`);
  }
  return result.summary;
}

function toTimestampMs(value) {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : NaN;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : NaN;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return NaN;
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) ? ms : NaN;
  }
  if (value && typeof value.toMillis === 'function') {
    const ms = value.toMillis();
    return Number.isFinite(ms) ? ms : NaN;
  }
  return NaN;
}

export function buildPendingImportExpiresAt(createdAtMs = Date.now(), ttlMs = PENDING_IMPORT_TTL_MS) {
  const baseMs = Number.isFinite(Number(createdAtMs)) ? Number(createdAtMs) : Date.now();
  const safeTtlMs = Math.max(1000, Math.min(PENDING_IMPORT_TTL_MS, Number(ttlMs) || PENDING_IMPORT_TTL_MS));
  return new Date(baseMs + safeTtlMs);
}

export function isPendingImportExpired(record, nowMs = Date.now()) {
  if (!record || typeof record !== 'object') return true;
  if (record.status === 'expired') return true;
  const expiresMs = toTimestampMs(record.expiresAt);
  if (!Number.isFinite(expiresMs)) return true;
  return expiresMs <= nowMs;
}

/**
 * Validates a pending_imports Firestore document strictly against Option A rules:
 * - Exact required & allowed keys (rejects shadow fields)
 * - Zero Google Drive Refresh Tokens, access tokens, API keys, or plaintext auth codes
 * - Bounded AES-256-GCM envelope (v === 1, base64 iv/tag/ct)
 * - Strict 7-day maximum TTL window (expiresAt > createdAt && expiresAt - createdAt <= 7 days)
 */
export function validatePendingImportRecord(record, { expectedUid = '', expectedId = '' } = {}) {
  const errors = [];
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return { ok: false, errors: ['Pending import record must be a plain object.'] };
  }

  const secretHit = containsForbiddenDriveOrApiSecret(record);
  if (secretHit) {
    errors.push(`Pending import contains forbidden secret (${secretHit}).`);
  }

  for (const key of PENDING_IMPORT_REQUIRED_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(record, key)) {
      errors.push(`Missing required field "${key}".`);
    }
  }
  for (const key of Object.keys(record)) {
    if (!ALLOWED_KEY_SET.has(key)) {
      errors.push(`Unexpected field "${key}" rejected by Option A schema.`);
    }
  }

  if (typeof record.id !== 'string' || !PENDING_IMPORT_ID_RE.test(record.id)) {
    errors.push('Field "id" must match ^[a-zA-Z0-9_-]{4,64}$.');
  } else if (expectedId && record.id !== expectedId) {
    errors.push(`Field "id" (${record.id}) does not match expected document ID (${expectedId}).`);
  }

  if (typeof record.ownerUid !== 'string' || !PENDING_IMPORT_UID_RE.test(record.ownerUid)) {
    errors.push('Field "ownerUid" must match ^[a-zA-Z0-9_:-]{6,128}$.');
  } else if (expectedUid && record.ownerUid !== expectedUid) {
    errors.push('Field "ownerUid" does not match expected owner UID.');
  }

  if (typeof record.provider !== 'string' || !PROVIDER_ID_SET.has(record.provider)) {
    errors.push(`Field "provider" must be one of: ${PROVIDER_IDS.join(', ')}.`);
  }

  if (typeof record.externalMatchKey !== 'string' || !PENDING_IMPORT_EXTERNAL_KEY_RE.test(record.externalMatchKey)) {
    errors.push('Field "externalMatchKey" must match ^[a-zA-Z0-9_.:-]{4,96}$.');
  }

  if (typeof record.status !== 'string' || !STATUS_SET.has(record.status)) {
    errors.push(`Field "status" must be one of: ${PENDING_IMPORT_STATUSES.join(', ')}.`);
  }

  if (typeof record.v !== 'number' || !Number.isInteger(record.v) || record.v !== PENDING_IMPORT_VERSION) {
    errors.push(`Field "v" must be integer ${PENDING_IMPORT_VERSION}.`);
  }

  if (typeof record.iv !== 'string' || record.iv.length < 12 || record.iv.length > 32 || !PENDING_IMPORT_B64_RE.test(record.iv)) {
    errors.push('Field "iv" must be base64 string of length 12..32.');
  }

  if (typeof record.tag !== 'string' || record.tag.length < 16 || record.tag.length > 40 || !PENDING_IMPORT_B64_RE.test(record.tag)) {
    errors.push('Field "tag" must be base64 string of length 16..40.');
  }

  if (typeof record.ct !== 'string' || record.ct.length < 16 || record.ct.length > 32768 || !PENDING_IMPORT_B64_RE.test(record.ct)) {
    errors.push('Field "ct" must be base64 string of length 16..32768.');
  }

  if (Object.prototype.hasOwnProperty.call(record, 'mapId')) {
    if (typeof record.mapId !== 'string' || (record.mapId !== '' && !MAP_ID_SET.has(record.mapId))) {
      errors.push('Optional field "mapId" must be a valid Active Duty map ID or empty string.');
    }
  }

  if (Object.prototype.hasOwnProperty.call(record, 'sourceSha256')) {
    if (typeof record.sourceSha256 !== 'string' || record.sourceSha256.length > 64 || !PENDING_IMPORT_SHA256_RE.test(record.sourceSha256)) {
      errors.push('Optional field "sourceSha256" must be a 64-char hex SHA-256 or empty string.');
    }
  }

  if (Object.prototype.hasOwnProperty.call(record, 'replaySizeBytes')) {
    if (
      typeof record.replaySizeBytes !== 'number' ||
      !Number.isInteger(record.replaySizeBytes) ||
      record.replaySizeBytes < 0 ||
      record.replaySizeBytes > PENDING_IMPORT_MAX_REPLAY_BYTES
    ) {
      errors.push(`Optional field "replaySizeBytes" must be integer 0..${PENDING_IMPORT_MAX_REPLAY_BYTES}.`);
    }
  }

  if (Object.prototype.hasOwnProperty.call(record, 'errorCode')) {
    if (typeof record.errorCode !== 'string' || record.errorCode.length > 48 || !PENDING_IMPORT_ERROR_CODE_RE.test(record.errorCode)) {
      errors.push('Optional field "errorCode" must match ^[a-zA-Z0-9_-]*$ (max 48 chars).');
    }
  }

  const createdMs = toTimestampMs(record.createdAt);
  const updatedMs = toTimestampMs(record.updatedAt);
  const expiresMs = toTimestampMs(record.expiresAt);
  if (!Number.isFinite(createdMs)) errors.push('Field "createdAt" must be a valid timestamp.');
  if (!Number.isFinite(updatedMs)) errors.push('Field "updatedAt" must be a valid timestamp.');
  if (!Number.isFinite(expiresMs)) {
    errors.push('Field "expiresAt" must be a valid timestamp.');
  } else if (Number.isFinite(createdMs)) {
    const ttl = expiresMs - createdMs;
    if (ttl <= 0 || ttl > PENDING_IMPORT_TTL_MS) {
      errors.push(`Field "expiresAt" must enforce TTL within (0, ${PENDING_IMPORT_TTL_DAYS} days].`);
    }
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Constructs a validated Option A pending_imports record descriptor from an
 * already-encrypted AES-256-GCM envelope. Throws if invalid or any secret leaks.
 */
export function createPendingImportDescriptor(input = {}) {
  const now = input.createdAt instanceof Date ? input.createdAt : new Date(input.createdAt || Date.now());
  const updated = input.updatedAt instanceof Date ? input.updatedAt : now;
  const expires = input.expiresAt instanceof Date
    ? input.expiresAt
    : buildPendingImportExpiresAt(now.getTime(), input.ttlMs);

  const envelope = input.envelope && typeof input.envelope === 'object' ? input.envelope : input;
  const rec = {
    id: String(input.id || '').trim(),
    ownerUid: String(input.ownerUid || '').trim(),
    provider: String(input.provider || '').trim(),
    externalMatchKey: String(input.externalMatchKey || '').trim(),
    status: input.status ? String(input.status).trim() : 'pending',
    v: Number(envelope.v ?? PENDING_IMPORT_VERSION),
    iv: String(envelope.iv || '').trim(),
    tag: String(envelope.tag || '').trim(),
    ct: String(envelope.ct || '').trim(),
    createdAt: now.toISOString(),
    updatedAt: updated.toISOString(),
    expiresAt: expires.toISOString(),
  };

  if (input.mapId !== undefined) rec.mapId = String(input.mapId || '').trim().toLowerCase();
  if (input.sourceSha256 !== undefined) rec.sourceSha256 = String(input.sourceSha256 || '').trim().toLowerCase();
  if (input.replaySizeBytes !== undefined) rec.replaySizeBytes = Number(input.replaySizeBytes);
  if (input.errorCode !== undefined) rec.errorCode = String(input.errorCode || '').trim();

  const check = validatePendingImportRecord(rec, {
    expectedUid: rec.ownerUid,
    expectedId: rec.id,
  });
  if (!check.ok) {
    throw new TypeError(`Invalid pending_imports record: ${check.errors.join(' ')}`);
  }
  return rec;
}
