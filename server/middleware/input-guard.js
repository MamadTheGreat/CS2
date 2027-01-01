/**
 * MatchMind CS2 — Centralized Deterministic Input Validation Guard (/server/middleware/input-guard.js)
 * Implements v6.0 Phase 1 Action 1.2.1:
 *   - Strict schema validation for Express `body`, `query`, and `params`
 *   - Rejects unknown fields by default (fail-closed allowlist)
 *   - Deep prototype-pollution protection (`__proto__`, `constructor`, `prototype`)
 *   - Depth/node budgets to prevent recursive JSON DoS
 *   - Deterministic normalizers for CS2 identifiers (`matchId`, `roundNumber`, `steamId64`, `mapKey`)
 *   - Zero secret/value echoing in error messages
 */
import { createError } from './security-headers.js';

export const FORBIDDEN_OBJECT_KEYS = Object.freeze([
  '__proto__',
  'constructor',
  'prototype',
]);
const FORBIDDEN_KEYS_SET = new Set(FORBIDDEN_OBJECT_KEYS);

const SAFE_ID_RE = /^[A-Za-z0-9:_-]+$/;
const SAFE_ID_DOT_RE = /^[A-Za-z0-9.:_-]+$/;
const SAFE_MAP_KEY_RE = /^[a-z0-9_-]{2,40}$/;
const STEAM_ID_64_RE = /^7656119\d{10}$/;
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function safeLabel(raw, fallback = 'field') {
  const s = String(raw ?? '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64);
  return s || fallback;
}

function makeInputError(code, message, field = '', source = '') {
  const err = createError(message, 400);
  err.code = code;
  if (field) err.field = safeLabel(field);
  if (source) err.source = safeLabel(source, 'input');
  return err;
}

function isPlainObject(val) {
  if (val === null || typeof val !== 'object' || Array.isArray(val)) return false;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

function setSafeOwnProperty(target, key, value) {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

/**
 * Recursively scans an input tree for forbidden prototype-pollution keys and
 * excessive nesting depth / node count (guards against crafted recursive payloads).
 */
export function inspectObjectSafety(value, options = {}) {
  const maxDepth = Number.isInteger(options.maxDepth) && options.maxDepth > 0 ? options.maxDepth : 10;
  const maxNodes = Number.isInteger(options.maxNodes) && options.maxNodes > 0 ? options.maxNodes : 5000;
  const visited = new WeakSet();
  let nodes = 0;

  function walk(node, depth) {
    if (node === null || typeof node !== 'object') return null;
    if (depth > maxDepth) {
      return { code: 'INPUT_DEPTH_EXCEEDED', message: 'Input nesting exceeds allowed depth.' };
    }
    if (visited.has(node)) {
      return { code: 'INPUT_CIRCULAR_REF', message: 'Circular input structure is not allowed.' };
    }
    visited.add(node);

    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        nodes += 1;
        if (nodes > maxNodes) {
          return { code: 'INPUT_SIZE_EXCEEDED', message: 'Input structure exceeds allowed complexity.' };
        }
        const issue = walk(node[i], depth + 1);
        if (issue) return issue;
      }
      return null;
    }

    const keys = Object.keys(node);
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      if (FORBIDDEN_KEYS_SET.has(k)) {
        return {
          code: 'INVALID_INPUT_KEY',
          key: safeLabel(k, 'forbidden'),
          message: 'Forbidden object key rejected.',
        };
      }
      nodes += 1;
      if (nodes > maxNodes) {
        return { code: 'INPUT_SIZE_EXCEEDED', message: 'Input structure exceeds allowed complexity.' };
      }
      const issue = walk(node[k], depth + 1);
      if (issue) return issue;
    }
    return null;
  }

  return walk(value, 0);
}

/**
 * Throws HTTP 400 if `value` contains prototype-pollution keys or exceeds depth/node budgets.
 */
export function assertNoPrototypePollution(value, source = 'input', options = {}) {
  const issue = inspectObjectSafety(value, options);
  if (issue) {
    throw makeInputError(issue.code, issue.message, issue.key || '', source);
  }
  return true;
}

/**
 * Normalizes a safe identifier string (rejects traversal, control chars, whitespace, and bad characters).
 * Returns normalized string or `null` when invalid.
 */
export function normalizeIdentifier(raw, options = {}) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const maxLen = Number.isInteger(options.maxLen) && options.maxLen > 0 ? options.maxLen : 120;
  const minLen = Number.isInteger(options.minLen) && options.minLen >= 0 ? options.minLen : 1;
  const allowDots = Boolean(options.allowDots);
  const pattern = options.pattern instanceof RegExp
    ? options.pattern
    : (allowDots ? SAFE_ID_DOT_RE : SAFE_ID_RE);

  const s = String(raw).trim();
  if (!s || s.length < minLen || s.length > maxLen) return null;
  if (CONTROL_CHARS_RE.test(s)) return null;
  CONTROL_CHARS_RE.lastIndex = 0;
  if (s.includes('..') || s.includes('/') || s.includes('\\')) return null;
  if (FORBIDDEN_KEYS_SET.has(s)) return null;
  if (!pattern.test(s)) return null;
  return s;
}

/**
 * Deterministic CS2 match identifier normalizer.
 */
export function normalizeMatchId(raw, options = {}) {
  return normalizeIdentifier(raw, {
    minLen: 1,
    maxLen: Number.isInteger(options.maxLen) && options.maxLen > 0 ? options.maxLen : 120,
    allowDots: Boolean(options.allowDots),
  });
}

/**
 * Deterministic CS2 round number normalizer (strict integer within [min..max]).
 */
export function normalizeRoundNumber(raw, options = {}) {
  const min = Number.isInteger(options.min) ? options.min : 1;
  const max = Number.isInteger(options.max) ? options.max : 99;
  if (raw === null || raw === undefined || raw === '' || typeof raw === 'boolean') return null;

  let n;
  if (typeof raw === 'number') {
    n = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!/^-?\d+$/.test(trimmed)) return null;
    n = Number(trimmed);
  } else {
    return null;
  }

  if (!Number.isSafeInteger(n) || n < min || n > max) return null;
  return n;
}

/**
 * Deterministic SteamID64 validator/normalizer.
 */
export function normalizeSteamId64(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const s = String(raw).trim();
  return STEAM_ID_64_RE.test(s) ? s : null;
}

/**
 * Deterministic CS2 map key normalizer (e.g. `de_anubis`, `nuke`, `de_mirage`).
 */
export function normalizeMapKey(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.trim().toLowerCase();
  if (!SAFE_MAP_KEY_RE.test(s) || s.includes('..')) return null;
  return s;
}

function validateFieldValue(raw, rule, fieldPath, source, depth, maxDepth) {
  if (raw === undefined || raw === null) {
    if (rule.default !== undefined) {
      return typeof rule.default === 'function' ? rule.default() : rule.default;
    }
    if (rule.required) {
      throw makeInputError('MISSING_REQUIRED_FIELD', `Missing required field: ${safeLabel(fieldPath)}.`, fieldPath, source);
    }
    return rule.nullable === true && raw === null ? null : undefined;
  }

  const type = String(rule.type || 'string').trim();
  let val;

  switch (type) {
    case 'string': {
      if (typeof raw !== 'string') {
        throw makeInputError('INVALID_FIELD_TYPE', `Field ${safeLabel(fieldPath)} must be a string.`, fieldPath, source);
      }
      val = rule.stripControlChars === false ? raw : raw.replace(CONTROL_CHARS_RE, '');
      if (rule.trim !== false) val = val.trim();
      const minLen = Number.isInteger(rule.minLen) ? rule.minLen : (rule.allowEmpty ? 0 : 1);
      const maxLen = Number.isInteger(rule.maxLen) ? rule.maxLen : 1024;
      if (val.length < minLen || val.length > maxLen) {
        throw makeInputError('INVALID_FIELD_LENGTH', `Field ${safeLabel(fieldPath)} length is out of bounds.`, fieldPath, source);
      }
      if (rule.pattern instanceof RegExp && !rule.pattern.test(val)) {
        throw makeInputError('INVALID_FIELD_FORMAT', `Field ${safeLabel(fieldPath)} has an invalid format.`, fieldPath, source);
      }
      if (Array.isArray(rule.enum) && !rule.enum.includes(val)) {
        throw makeInputError('INVALID_FIELD_VALUE', `Field ${safeLabel(fieldPath)} value is not allowed.`, fieldPath, source);
      }
      break;
    }

    case 'number':
    case 'integer': {
      if (typeof raw === 'boolean') {
        throw makeInputError('INVALID_FIELD_TYPE', `Field ${safeLabel(fieldPath)} must be a number.`, fieldPath, source);
      }
      let n;
      if (typeof raw === 'number') {
        n = raw;
      } else if (rule.coerce && typeof raw === 'string' && raw.trim() !== '') {
        const trimmed = raw.trim();
        if (type === 'integer' && !/^-?\d+$/.test(trimmed)) {
          throw makeInputError('INVALID_FIELD_TYPE', `Field ${safeLabel(fieldPath)} must be an integer.`, fieldPath, source);
        }
        n = Number(trimmed);
      } else {
        throw makeInputError('INVALID_FIELD_TYPE', `Field ${safeLabel(fieldPath)} must be a number.`, fieldPath, source);
      }
      if (!Number.isFinite(n)) {
        throw makeInputError('INVALID_FIELD_VALUE', `Field ${safeLabel(fieldPath)} must be finite.`, fieldPath, source);
      }
      if (type === 'integer' && !Number.isSafeInteger(n)) {
        throw makeInputError('INVALID_FIELD_TYPE', `Field ${safeLabel(fieldPath)} must be an integer.`, fieldPath, source);
      }
      if (typeof rule.min === 'number' && n < rule.min) {
        throw makeInputError('INVALID_FIELD_RANGE', `Field ${safeLabel(fieldPath)} is below minimum.`, fieldPath, source);
      }
      if (typeof rule.max === 'number' && n > rule.max) {
        throw makeInputError('INVALID_FIELD_RANGE', `Field ${safeLabel(fieldPath)} exceeds maximum.`, fieldPath, source);
      }
      val = n;
      break;
    }

    case 'boolean': {
      if (typeof raw === 'boolean') {
        val = raw;
      } else if (rule.coerce && typeof raw === 'string') {
        const low = raw.trim().toLowerCase();
        if (low === 'true' || low === '1') val = true;
        else if (low === 'false' || low === '0') val = false;
        else throw makeInputError('INVALID_FIELD_TYPE', `Field ${safeLabel(fieldPath)} must be a boolean.`, fieldPath, source);
      } else {
        throw makeInputError('INVALID_FIELD_TYPE', `Field ${safeLabel(fieldPath)} must be a boolean.`, fieldPath, source);
      }
      break;
    }

    case 'enum': {
      if (!Array.isArray(rule.values) || !rule.values.includes(raw)) {
        throw makeInputError('INVALID_FIELD_VALUE', `Field ${safeLabel(fieldPath)} value is not allowed.`, fieldPath, source);
      }
      val = raw;
      break;
    }

    case 'id': {
      const normalized = normalizeIdentifier(raw, rule);
      if (normalized === null) {
        throw makeInputError('INVALID_IDENTIFIER', `Field ${safeLabel(fieldPath)} is not a valid identifier.`, fieldPath, source);
      }
      val = normalized;
      break;
    }

    case 'matchId': {
      const normalized = normalizeMatchId(raw, rule);
      if (normalized === null) {
        throw makeInputError('INVALID_MATCH_ID', `Field ${safeLabel(fieldPath)} is not a valid match ID.`, fieldPath, source);
      }
      val = normalized;
      break;
    }

    case 'roundNumber': {
      const normalized = normalizeRoundNumber(raw, rule);
      if (normalized === null) {
        throw makeInputError('INVALID_ROUND_NUMBER', `Field ${safeLabel(fieldPath)} is not a valid round number.`, fieldPath, source);
      }
      val = normalized;
      break;
    }

    case 'steamId64': {
      const normalized = normalizeSteamId64(raw);
      if (normalized === null) {
        throw makeInputError('INVALID_STEAM_ID', `Field ${safeLabel(fieldPath)} is not a valid SteamID64.`, fieldPath, source);
      }
      val = normalized;
      break;
    }

    case 'mapKey': {
      const normalized = normalizeMapKey(raw);
      if (normalized === null) {
        throw makeInputError('INVALID_MAP_KEY', `Field ${safeLabel(fieldPath)} is not a valid map key.`, fieldPath, source);
      }
      val = normalized;
      break;
    }

    case 'array': {
      if (!Array.isArray(raw)) {
        throw makeInputError('INVALID_FIELD_TYPE', `Field ${safeLabel(fieldPath)} must be an array.`, fieldPath, source);
      }
      const minItems = Number.isInteger(rule.minItems) ? rule.minItems : 0;
      const maxItems = Number.isInteger(rule.maxItems) ? rule.maxItems : 100;
      if (raw.length < minItems || raw.length > maxItems) {
        throw makeInputError('INVALID_ARRAY_LENGTH', `Field ${safeLabel(fieldPath)} item count is out of bounds.`, fieldPath, source);
      }
      if (depth + 1 > maxDepth) {
        throw makeInputError('INPUT_DEPTH_EXCEEDED', 'Input nesting exceeds allowed depth.', fieldPath, source);
      }
      val = raw.map((item, idx) => (
        rule.itemRule
          ? validateFieldValue(item, rule.itemRule, `${fieldPath}.${idx}`, source, depth + 1, maxDepth)
          : item
      ));
      break;
    }

    case 'object': {
      if (depth + 1 > maxDepth) {
        throw makeInputError('INPUT_DEPTH_EXCEEDED', 'Input nesting exceeds allowed depth.', fieldPath, source);
      }
      val = validateObjectInternal(raw, rule.schema || {}, {
        allowUnknown: Boolean(rule.allowUnknown),
        source,
        pathPrefix: fieldPath,
        depth: depth + 1,
        maxDepth,
      });
      break;
    }

    case 'record': {
      if (!isPlainObject(raw)) {
        throw makeInputError('INVALID_INPUT_OBJECT', `Field ${safeLabel(fieldPath)} must be a plain object.`, fieldPath, source);
      }
      if (depth + 1 > maxDepth) {
        throw makeInputError('INPUT_DEPTH_EXCEEDED', 'Input nesting exceeds allowed depth.', fieldPath, source);
      }
      const keys = Object.keys(raw);
      const maxKeys = Number.isInteger(rule.maxKeys) ? rule.maxKeys : 50;
      if (keys.length > maxKeys) {
        throw makeInputError('INVALID_RECORD_SIZE', `Field ${safeLabel(fieldPath)} contains too many keys.`, fieldPath, source);
      }
      const out = Object.create(null);
      for (const k of keys) {
        if (FORBIDDEN_KEYS_SET.has(k)) {
          throw makeInputError('INVALID_INPUT_KEY', 'Forbidden object key rejected.', `${fieldPath}.${k}`, source);
        }
        if (rule.keyPattern instanceof RegExp && !rule.keyPattern.test(k)) {
          throw makeInputError('INVALID_RECORD_KEY', `Field ${safeLabel(fieldPath)} contains an invalid key.`, fieldPath, source);
        }
        const childVal = rule.valueRule
          ? validateFieldValue(raw[k], rule.valueRule, `${fieldPath}.${k}`, source, depth + 1, maxDepth)
          : raw[k];
        if (childVal !== undefined) {
          setSafeOwnProperty(out, k, childVal);
        }
      }
      val = out;
      break;
    }

    default:
      throw makeInputError('INVALID_SCHEMA_RULE', `Unsupported validation rule type for ${safeLabel(fieldPath)}.`, fieldPath, source);
  }

  if (typeof rule.transform === 'function') {
    val = rule.transform(val);
  }
  return val;
}

function validateObjectInternal(raw, schema, options = {}) {
  const {
    allowUnknown = false,
    source = 'body',
    pathPrefix = '',
    depth = 0,
    maxDepth = 8,
  } = options;

  if (!isPlainObject(raw)) {
    throw makeInputError('INVALID_INPUT_OBJECT', `Expected a plain object for ${safeLabel(source)}.`, pathPrefix, source);
  }
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    throw makeInputError('INVALID_SCHEMA', 'Validation schema must be an object.', pathPrefix, source);
  }

  const keys = Object.keys(raw);
  for (const k of keys) {
    if (FORBIDDEN_KEYS_SET.has(k)) {
      throw makeInputError('INVALID_INPUT_KEY', 'Forbidden object key rejected.', k, source);
    }
    if (!allowUnknown && !Object.prototype.hasOwnProperty.call(schema, k)) {
      throw makeInputError('UNKNOWN_INPUT_FIELD', 'Unknown input field rejected.', pathPrefix || 'input', source);
    }
  }

  const out = Object.create(null);
  for (const fieldName of Object.keys(schema)) {
    if (FORBIDDEN_KEYS_SET.has(fieldName)) {
      throw makeInputError('INVALID_SCHEMA_KEY', 'Forbidden schema key rejected.', fieldName, source);
    }
    const rule = schema[fieldName];
    if (!rule || typeof rule !== 'object') {
      throw makeInputError('INVALID_SCHEMA_RULE', `Invalid schema rule for ${safeLabel(fieldName)}.`, fieldName, source);
    }
    const fullPath = pathPrefix ? `${pathPrefix}.${fieldName}` : fieldName;
    const rawVal = Object.prototype.hasOwnProperty.call(raw, fieldName) ? raw[fieldName] : undefined;
    const validatedVal = validateFieldValue(rawVal, rule, fullPath, source, depth, maxDepth);
    if (validatedVal !== undefined) {
      setSafeOwnProperty(out, fieldName, validatedVal);
    }
  }

  if (allowUnknown) {
    for (const k of keys) {
      if (!Object.prototype.hasOwnProperty.call(schema, k)) {
        setSafeOwnProperty(out, k, raw[k]);
      }
    }
  }

  return out;
}

/**
 * Validates and normalizes a plain object against a strict schema.
 * Rejects unknown fields by default and blocks all prototype-pollution keys.
 */
export function validateObject(raw, schema, options = {}) {
  const source = options.source || 'input';
  const maxDepth = Number.isInteger(options.maxDepth) && options.maxDepth > 0 ? options.maxDepth : 8;
  const maxNodes = Number.isInteger(options.maxNodes) && options.maxNodes > 0 ? options.maxNodes : 4000;

  assertNoPrototypePollution(raw, source, { maxDepth, maxNodes });
  return validateObjectInternal(raw, schema, {
    allowUnknown: Boolean(options.allowUnknown),
    source,
    pathPrefix: '',
    depth: 0,
    maxDepth,
  });
}

/**
 * Pure request validation helper for `params`, `query`, and `body`.
 */
export function validateRequestInput(req, schemas = {}) {
  const cfg = schemas && typeof schemas === 'object' ? schemas : {};
  const maxDepth = Number.isInteger(cfg.maxDepth) && cfg.maxDepth > 0 ? cfg.maxDepth : 8;
  const maxNodes = Number.isInteger(cfg.maxNodes) && cfg.maxNodes > 0 ? cfg.maxNodes : 4000;

  const paramsRaw = req?.params ?? {};
  const queryRaw = req?.query ?? {};
  const bodyRaw = req?.body ?? {};

  assertNoPrototypePollution(paramsRaw, 'params', { maxDepth, maxNodes });
  assertNoPrototypePollution(queryRaw, 'query', { maxDepth, maxNodes });
  assertNoPrototypePollution(bodyRaw, 'body', { maxDepth, maxNodes });

  const params = cfg.params
    ? validateObjectInternal(paramsRaw, cfg.params, {
        allowUnknown: Boolean(cfg.allowUnknownParams),
        source: 'params',
        maxDepth,
      })
    : paramsRaw;

  const query = cfg.query
    ? validateObjectInternal(queryRaw, cfg.query, {
        allowUnknown: Boolean(cfg.allowUnknownQuery),
        source: 'query',
        maxDepth,
      })
    : queryRaw;

  const body = cfg.body
    ? validateObjectInternal(bodyRaw, cfg.body, {
        allowUnknown: Boolean(cfg.allowUnknownBody),
        source: 'body',
        maxDepth,
      })
    : bodyRaw;

  return { params, query, body };
}

/**
 * Express middleware factory enforcing deterministic input validation on `params`, `query`, and `body`.
 * Attaches sanitized values to `req.validated` (and replaces `req.*` only when `replace: true`).
 */
export function createInputGuard(schemas = {}) {
  const cfg = schemas && typeof schemas === 'object' ? schemas : {};
  const replace = Boolean(cfg.replace);

  return function inputGuardMiddleware(req, res, next) {
    try {
      const validated = validateRequestInput(req, cfg);
      req.validated = validated;
      if (replace) {
        if (cfg.params) req.params = validated.params;
        if (cfg.query) req.query = validated.query;
        if (cfg.body) req.body = validated.body;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export const MAX_INCIDENT_FRAME_BYTES = 64 * 1024;
export const MAX_INCIDENT_FRAME_PLAYERS = 16;
export const MAX_INCIDENT_FRAME_FRAMES_PER_PLAYER = 24;

const INCIDENT_TOP_KEYS = new Set([
  'matchId',
  'mapName',
  'roundNumber',
  'anchorTick',
  'tickrate',
  'windowStartTick',
  'windowEndTick',
  'players',
  // v8.2 adaptive incident_frame_v2 optional metadata
  'schema_version',
  'window_reason',
  'window_before_sec',
  'window_after_sec',
  'is_frozen_snapshot',
  'causal_events',
]);
const INCIDENT_SCHEMA_VERSIONS = new Set(['incident_frame_v1', 'incident_frame_v2']);
const INCIDENT_CAUSAL_EVENT_KEYS = new Set([
  'tick',
  'type',
  'actor_id',
  'target_id',
  'detonate_tick',
  'end_tick',
  'active_at_anchor',
]);
const MAX_INCIDENT_CAUSAL_EVENTS = 16;
const SAFE_WINDOW_REASON_RE = /^[a-z0-9_:-]{1,64}$/i;
const SAFE_CAUSAL_TYPE_RE = /^[a-z0-9_:-]{1,40}$/i;
const INCIDENT_PLAYER_KEYS = new Set(['player_id', 'steamid', 'name', 'side', 'frames']);
const INCIDENT_FRAME_KEYS = new Set([
  'tick',
  'x',
  'y',
  'z',
  'yaw',
  'pitch',
  'health',
  'armor',
  'alive',
  'active_weapon',
  'radar_x',
  'radar_y',
  'level',
]);
const INCIDENT_DECK_LEVELS = new Set(['upper', 'lower', 'shared']);
const SAFE_WEAPON_RE = /^[A-Za-z0-9_ -]{1,48}$/;

function assertAllowedKeysOnly(obj, allowSet, fieldPath) {
  const keys = Object.keys(obj);
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    if (FORBIDDEN_KEYS_SET.has(k)) {
      throw makeInputError('INVALID_INPUT_KEY', 'Forbidden object key rejected.', k, 'incidentFrame');
    }
    if (!allowSet.has(k)) {
      throw makeInputError('INVALID_INCIDENT_FRAME', 'Unexpected field in incidentFrame.', `${fieldPath}.${k}`, 'incidentFrame');
    }
  }
}

function readBoundedNumber(val, min, max, fieldPath, { nullable = false, integer = false } = {}) {
  if (val === null || val === undefined) {
    if (nullable) return null;
    throw makeInputError('INVALID_INCIDENT_FRAME', 'Missing required numeric value in incidentFrame.', fieldPath, 'incidentFrame');
  }
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    throw makeInputError('INVALID_INCIDENT_FRAME', 'Invalid numeric value in incidentFrame.', fieldPath, 'incidentFrame');
  }
  if (integer && !Number.isSafeInteger(val)) {
    throw makeInputError('INVALID_INCIDENT_FRAME', 'Integer value required in incidentFrame.', fieldPath, 'incidentFrame');
  }
  if (val < min || val > max) {
    throw makeInputError('INVALID_INCIDENT_FRAME', 'Numeric value out of allowed range in incidentFrame.', fieldPath, 'incidentFrame');
  }
  return val;
}

/**
 * Fail-closed deterministic validator for browser-extracted `incidentFrame` payloads (v8.1 Action 8.1.2).
 * Returns `null` when omitted, a sanitized clone when valid, or throws HTTP 400 on malformed/tampered input.
 */
export function validateIncidentFrameInput(raw, options = {}) {
  if (raw === undefined || raw === null) return null;
  if (!isPlainObject(raw)) {
    throw makeInputError('INVALID_INCIDENT_FRAME', 'incidentFrame must be a plain object.', 'incidentFrame', 'incidentFrame');
  }

  const maxBytes = Number.isInteger(options.maxBytes) && options.maxBytes > 0
    ? options.maxBytes
    : MAX_INCIDENT_FRAME_BYTES;
  const maxPlayers = Number.isInteger(options.maxPlayers) && options.maxPlayers > 0
    ? options.maxPlayers
    : MAX_INCIDENT_FRAME_PLAYERS;
  const maxFramesPerPlayer = Number.isInteger(options.maxFramesPerPlayer) && options.maxFramesPerPlayer > 0
    ? options.maxFramesPerPlayer
    : MAX_INCIDENT_FRAME_FRAMES_PER_PLAYER;

  assertNoPrototypePollution(raw, 'incidentFrame', { maxDepth: 6, maxNodes: 6000 });
  let byteLen = 0;
  try {
    byteLen = Buffer.byteLength(JSON.stringify(raw), 'utf8');
  } catch {
    throw makeInputError('INVALID_INCIDENT_FRAME', 'incidentFrame is not serializable.', 'incidentFrame', 'incidentFrame');
  }
  if (byteLen > maxBytes) {
    throw makeInputError('INCIDENT_FRAME_TOO_LARGE', 'incidentFrame exceeds maximum allowed size.', 'incidentFrame', 'incidentFrame');
  }

  assertAllowedKeysOnly(raw, INCIDENT_TOP_KEYS, 'incidentFrame');

  const mapName = normalizeMapKey(raw.mapName);
  if (!mapName) {
    throw makeInputError('INVALID_INCIDENT_FRAME', 'Invalid mapName in incidentFrame.', 'incidentFrame.mapName', 'incidentFrame');
  }
  const roundNumber = normalizeRoundNumber(raw.roundNumber, { min: 1, max: 200 });
  if (roundNumber === null) {
    throw makeInputError('INVALID_INCIDENT_FRAME', 'Invalid roundNumber in incidentFrame.', 'incidentFrame.roundNumber', 'incidentFrame');
  }
  const anchorTick = readBoundedNumber(raw.anchorTick, 0, 10_000_000, 'incidentFrame.anchorTick', { integer: true });
  const tickrate = raw.tickrate !== undefined && raw.tickrate !== null
    ? readBoundedNumber(raw.tickrate, 16, 256, 'incidentFrame.tickrate', { integer: true })
    : 64;
  const windowStartTick = raw.windowStartTick !== undefined && raw.windowStartTick !== null
    ? readBoundedNumber(raw.windowStartTick, 0, 10_000_000, 'incidentFrame.windowStartTick', { integer: true })
    : Math.max(0, anchorTick - tickrate * 3);
  const windowEndTick = raw.windowEndTick !== undefined && raw.windowEndTick !== null
    ? readBoundedNumber(raw.windowEndTick, windowStartTick, 10_000_000, 'incidentFrame.windowEndTick', { integer: true })
    : anchorTick + tickrate;
  const matchId = raw.matchId !== undefined && raw.matchId !== null && raw.matchId !== ''
    ? normalizeMatchId(raw.matchId, { allowDots: true })
    : null;
  if (raw.matchId !== undefined && raw.matchId !== null && raw.matchId !== '' && !matchId) {
    throw makeInputError('INVALID_INCIDENT_FRAME', 'Invalid matchId in incidentFrame.', 'incidentFrame.matchId', 'incidentFrame');
  }

  if (!Array.isArray(raw.players) || raw.players.length === 0 || raw.players.length > maxPlayers) {
    throw makeInputError('INVALID_INCIDENT_FRAME', 'incidentFrame players must contain 1..16 entries.', 'incidentFrame.players', 'incidentFrame');
  }

  const players = [];
  for (let i = 0; i < raw.players.length; i += 1) {
    const p = raw.players[i];
    if (!isPlainObject(p)) {
      throw makeInputError('INVALID_INCIDENT_FRAME', 'Each incidentFrame player must be an object.', `incidentFrame.players[${i}]`, 'incidentFrame');
    }
    assertAllowedKeysOnly(p, INCIDENT_PLAYER_KEYS, `incidentFrame.players[${i}]`);

    const rawPid = p.player_id ?? (p.steamid ? `steam:${p.steamid}` : '');
    const pid = normalizeIdentifier(rawPid, { maxLen: 80 });
    if (!pid) {
      throw makeInputError('INVALID_INCIDENT_FRAME', 'Invalid player_id in incidentFrame.', `incidentFrame.players[${i}].player_id`, 'incidentFrame');
    }
    let cleanName = null;
    if (p.name !== undefined && p.name !== null && p.name !== '') {
      if (typeof p.name !== 'string') {
        throw makeInputError('INVALID_INCIDENT_FRAME', 'Invalid player name in incidentFrame.', `incidentFrame.players[${i}].name`, 'incidentFrame');
      }
      cleanName = p.name.replace(CONTROL_CHARS_RE, '').trim().slice(0, 64) || null;
    }
    let side = null;
    if (p.side !== undefined && p.side !== null && p.side !== '') {
      const s = typeof p.side === 'string' ? p.side.trim().toUpperCase() : '';
      if (s !== 'CT' && s !== 'T') {
        throw makeInputError('INVALID_INCIDENT_FRAME', 'Invalid side in incidentFrame.', `incidentFrame.players[${i}].side`, 'incidentFrame');
      }
      side = s;
    }
    if (!Array.isArray(p.frames) || p.frames.length === 0 || p.frames.length > maxFramesPerPlayer) {
      throw makeInputError('INVALID_INCIDENT_FRAME', 'Each player frames array must contain 1..24 entries.', `incidentFrame.players[${i}].frames`, 'incidentFrame');
    }

    const frames = [];
    for (let j = 0; j < p.frames.length; j += 1) {
      const f = p.frames[j];
      const fPath = `incidentFrame.players[${i}].frames[${j}]`;
      if (!isPlainObject(f)) {
        throw makeInputError('INVALID_INCIDENT_FRAME', 'Each frame must be an object.', fPath, 'incidentFrame');
      }
      assertAllowedKeysOnly(f, INCIDENT_FRAME_KEYS, fPath);

      const tick = readBoundedNumber(f.tick, 0, 10_000_000, `${fPath}.tick`, { integer: true });
      const x = readBoundedNumber(f.x, -16384, 16384, `${fPath}.x`);
      const y = readBoundedNumber(f.y, -16384, 16384, `${fPath}.y`);
      const z = readBoundedNumber(f.z, -16384, 16384, `${fPath}.z`);
      const yaw = readBoundedNumber(f.yaw, -360, 360, `${fPath}.yaw`, { nullable: true });
      const pitch = readBoundedNumber(f.pitch, -180, 180, `${fPath}.pitch`, { nullable: true });
      const health = readBoundedNumber(f.health, 0, 100, `${fPath}.health`, { nullable: true, integer: true });
      const armor = readBoundedNumber(f.armor, 0, 100, `${fPath}.armor`, { nullable: true, integer: true });
      if (typeof f.alive !== 'boolean') {
        throw makeInputError('INVALID_INCIDENT_FRAME', 'alive must be boolean in incidentFrame.', `${fPath}.alive`, 'incidentFrame');
      }

      let activeWeapon = null;
      if (f.active_weapon !== undefined && f.active_weapon !== null && f.active_weapon !== '') {
        if (typeof f.active_weapon !== 'string' || !SAFE_WEAPON_RE.test(f.active_weapon.trim())) {
          throw makeInputError('INVALID_INCIDENT_FRAME', 'Invalid active_weapon in incidentFrame.', `${fPath}.active_weapon`, 'incidentFrame');
        }
        activeWeapon = f.active_weapon.trim().slice(0, 40);
      }

      const cleanFrame = {
        tick,
        x,
        y,
        z,
        yaw,
        pitch,
        health,
        armor,
        alive: f.alive,
        active_weapon: activeWeapon,
      };
      if (f.radar_x !== undefined && f.radar_x !== null) {
        cleanFrame.radar_x = readBoundedNumber(f.radar_x, -64, 1088, `${fPath}.radar_x`);
      }
      if (f.radar_y !== undefined && f.radar_y !== null) {
        cleanFrame.radar_y = readBoundedNumber(f.radar_y, -64, 1088, `${fPath}.radar_y`);
      }
      if (f.level !== undefined && f.level !== null && f.level !== '') {
        const lvl = typeof f.level === 'string' ? f.level.trim().toLowerCase() : '';
        if (!INCIDENT_DECK_LEVELS.has(lvl)) {
          throw makeInputError('INVALID_INCIDENT_FRAME', 'Invalid level in incidentFrame.', `${fPath}.level`, 'incidentFrame');
        }
        cleanFrame.level = lvl;
      }
      frames.push(cleanFrame);
    }

    players.push({
      player_id: pid,
      name: cleanName,
      side,
      frames,
    });
  }

  const result = {
    matchId,
    mapName,
    roundNumber,
    anchorTick,
    tickrate,
    windowStartTick,
    windowEndTick,
    players,
  };

  // Optional v8.2 adaptive window metadata (omitted if absent to preserve v8.1 shape)
  if (raw.schema_version !== undefined && raw.schema_version !== null && raw.schema_version !== '') {
    if (typeof raw.schema_version !== 'string' || !INCIDENT_SCHEMA_VERSIONS.has(raw.schema_version.trim())) {
      throw makeInputError('INVALID_INCIDENT_FRAME', 'Invalid schema_version in incidentFrame.', 'incidentFrame.schema_version', 'incidentFrame');
    }
    result.schema_version = raw.schema_version.trim();
  }
  if (raw.window_reason !== undefined && raw.window_reason !== null && raw.window_reason !== '') {
    if (typeof raw.window_reason !== 'string' || !SAFE_WINDOW_REASON_RE.test(raw.window_reason.trim())) {
      throw makeInputError('INVALID_INCIDENT_FRAME', 'Invalid window_reason in incidentFrame.', 'incidentFrame.window_reason', 'incidentFrame');
    }
    result.window_reason = raw.window_reason.trim();
  }
  if (raw.window_before_sec !== undefined && raw.window_before_sec !== null) {
    result.window_before_sec = readBoundedNumber(raw.window_before_sec, 0, 12, 'incidentFrame.window_before_sec');
  }
  if (raw.window_after_sec !== undefined && raw.window_after_sec !== null) {
    result.window_after_sec = readBoundedNumber(raw.window_after_sec, 0, 12, 'incidentFrame.window_after_sec');
  }
  if (raw.is_frozen_snapshot !== undefined && raw.is_frozen_snapshot !== null) {
    if (typeof raw.is_frozen_snapshot !== 'boolean') {
      throw makeInputError('INVALID_INCIDENT_FRAME', 'is_frozen_snapshot must be boolean in incidentFrame.', 'incidentFrame.is_frozen_snapshot', 'incidentFrame');
    }
    result.is_frozen_snapshot = raw.is_frozen_snapshot;
  }
  if (raw.causal_events !== undefined && raw.causal_events !== null) {
    if (!Array.isArray(raw.causal_events) || raw.causal_events.length > MAX_INCIDENT_CAUSAL_EVENTS) {
      throw makeInputError('INVALID_INCIDENT_FRAME', 'causal_events must be an array of at most 16 entries.', 'incidentFrame.causal_events', 'incidentFrame');
    }
    const cleanEvents = [];
    for (let i = 0; i < raw.causal_events.length; i += 1) {
      const ev = raw.causal_events[i];
      const ePath = `incidentFrame.causal_events[${i}]`;
      if (!isPlainObject(ev)) {
        throw makeInputError('INVALID_INCIDENT_FRAME', 'Each causal_event must be a plain object.', ePath, 'incidentFrame');
      }
      assertAllowedKeysOnly(ev, INCIDENT_CAUSAL_EVENT_KEYS, ePath);
      const tick = readBoundedNumber(ev.tick, 0, 10_000_000, `${ePath}.tick`, { integer: true });
      if (typeof ev.type !== 'string' || !SAFE_CAUSAL_TYPE_RE.test(ev.type.trim())) {
        throw makeInputError('INVALID_INCIDENT_FRAME', 'Invalid type in causal_events.', `${ePath}.type`, 'incidentFrame');
      }
      const cleanEv = { tick, type: ev.type.trim().toLowerCase() };
      if (ev.actor_id !== undefined && ev.actor_id !== null && ev.actor_id !== '') {
        const actorId = normalizeIdentifier(ev.actor_id, { maxLen: 80 });
        if (!actorId) throw makeInputError('INVALID_INCIDENT_FRAME', 'Invalid actor_id in causal_events.', `${ePath}.actor_id`, 'incidentFrame');
        cleanEv.actor_id = actorId;
      }
      if (ev.target_id !== undefined && ev.target_id !== null && ev.target_id !== '') {
        const targetId = normalizeIdentifier(ev.target_id, { maxLen: 80 });
        if (!targetId) throw makeInputError('INVALID_INCIDENT_FRAME', 'Invalid target_id in causal_events.', `${ePath}.target_id`, 'incidentFrame');
        cleanEv.target_id = targetId;
      }
      if (ev.detonate_tick !== undefined && ev.detonate_tick !== null) {
        cleanEv.detonate_tick = readBoundedNumber(ev.detonate_tick, tick, 10_000_000, `${ePath}.detonate_tick`, { integer: true });
      }
      if (ev.end_tick !== undefined && ev.end_tick !== null) {
        cleanEv.end_tick = readBoundedNumber(ev.end_tick, tick, 10_000_000, `${ePath}.end_tick`, { integer: true });
      }
      if (ev.active_at_anchor !== undefined && ev.active_at_anchor !== null) {
        if (typeof ev.active_at_anchor !== 'boolean') {
          throw makeInputError('INVALID_INCIDENT_FRAME', 'active_at_anchor must be boolean in causal_events.', `${ePath}.active_at_anchor`, 'incidentFrame');
        }
        cleanEv.active_at_anchor = ev.active_at_anchor;
      }
      cleanEvents.push(cleanEv);
    }
    result.causal_events = cleanEvents;
  }

  return result;
}

