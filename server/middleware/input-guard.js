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
