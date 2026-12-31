/* CS2 Coach Agentic AI Allowlisted Tool Registry & Strict Validator (/server/services/ai-tools/registry.js)
 * Implements Phase 5 Action 5.1.1:
 *   - Strict JSON-Schema declarations for the 6 allowlisted tools (`ALLOWLISTED_COACH_TOOLS`)
 *   - Zero-tolerance unknown tool / unknown field / prototype-pollution rejection
 *   - Strict bounds enforcement (including [0..1024] strat board coordinates — never silently clamped)
 *   - Untrusted string sanitization and bounded per-turn batch validation (<= 3 calls)
 *
 * Strictly read-only / dry-run proposal schemas: execution/persistence always requires explicit
 * Human-in-the-Loop approval in downstream routes/UI (Actions 5.1.2 - 5.2.2).
 */
import { MISTAKE_CODES } from '../demo-insights/mistakes.js';
import { SERVER_MAP_ALIASES, normalizeServerMapSlug } from '../../config/maps.js';

export const MAX_COACH_TOOL_CALLS_PER_TURN = 3;
export const STRAT_CANVAS_MIN = 0;
export const STRAT_CANVAS_MAX = 1024;
export const MIN_ROUND_NUMBER = 1;
export const MAX_ROUND_NUMBER = 60;
export const MIN_START_SEC = 0;
export const MAX_START_SEC = 180;
export const MIN_TICK = 0;
export const MAX_TICK = 2000000;
export const MAX_STRAT_ELEMENTS = 18;
export const MAX_PRACTICE_TODO_ITEMS = 5;
export const MAX_COMPARE_FOCUS_METRICS = 8;

export const STRAT_DOCUMENT_LIMITS = Object.freeze({
  canvasMin: STRAT_CANVAS_MIN,
  canvasMax: STRAT_CANVAS_MAX,
  maxBytes: 150 * 1024,
  maxTotalElements: 320,
  maxActualItems: 120,
  maxSuggestedItems: 200,
  maxUtilityVectors: 64,
  maxSightlines: 48,
  maxTimingMarkers: 64,
  maxArrowPoints: 180,
  maxAiElements: MAX_STRAT_ELEMENTS,
  maxTags: 10,
  maxTitleLen: 100,
  maxNotesLen: 600,
  maxTextLen: 48,
  maxLabelLen: 40,
});

const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SAFE_MATCH_ID_RE = /^[A-Za-z0-9_.:@-]{1,128}$/;

export const COACH_SUPPORTED_MAP_SLUGS = Object.freeze(
  Array.from(
    new Set(
      Object.values(SERVER_MAP_ALIASES)
        .map((label) => normalizeServerMapSlug(label))
        .filter(Boolean)
    )
  )
);
const SUPPORTED_MAP_SLUGS_SET = new Set(COACH_SUPPORTED_MAP_SLUGS);

export const COACH_ALLOWED_MISTAKE_CODES = Object.freeze([...MISTAKE_CODES]);
const ALLOWED_MISTAKE_CODES_SET = new Set(COACH_ALLOWED_MISTAKE_CODES);

export const COACH_ALLOWED_SIDES = Object.freeze(['T', 'CT']);
const ALLOWED_SIDES_SET = new Set(COACH_ALLOWED_SIDES);

export const COACH_ALLOWED_STRAT_ELEMENT_TYPES = Object.freeze([
  'arrow',
  'smoke',
  'flash',
  'molotov',
  'player',
]);
const ALLOWED_STRAT_ELEMENT_TYPES_SET = new Set(COACH_ALLOWED_STRAT_ELEMENT_TYPES);

export const COACH_ALLOWED_GOAL_TIMEFRAMES = Object.freeze([3, 5, 10]);
const ALLOWED_GOAL_TIMEFRAMES_SET = new Set(COACH_ALLOWED_GOAL_TIMEFRAMES);

export const COACH_ALLOWED_GOAL_METRICS = Object.freeze([
  'adr',
  'kd',
  'kd_ratio',
  'hs_pct',
  'kast_pct',
  'opening_win_pct',
  'opening_duel_win_pct',
  'untraded_death_pct',
  'early_death_pct',
  'utility_damage_per_round',
  'friendly_blind_pct',
  'unused_utility_per_death',
  'clutch_win_pct',
  'ef_per_game',
  'match_rating',
  'aim_rating',
  'time_to_damage_ms',
  'counter_strafe_pct',
  'crosshair_placement_deg',
  'custom',
]);
const ALLOWED_GOAL_METRICS_SET = new Set(COACH_ALLOWED_GOAL_METRICS);

const PERCENT_METRICS_SET = new Set([
  'hs_pct',
  'kast_pct',
  'opening_win_pct',
  'opening_duel_win_pct',
  'untraded_death_pct',
  'early_death_pct',
  'friendly_blind_pct',
  'clutch_win_pct',
  'counter_strafe_pct',
]);

export const COACH_ALLOWED_TODO_CATEGORIES = Object.freeze([
  'aim',
  'utility',
  'positioning',
  'movement',
  'communication',
  'decision',
  'economy',
  'retake',
  'clutch',
  'review',
  'discipline',
  'objective',
  'timing',
]);
const ALLOWED_TODO_CATEGORIES_SET = new Set(COACH_ALLOWED_TODO_CATEGORIES);

export const COACH_ALLOWED_TODO_PRIORITIES = Object.freeze(['high', 'med', 'low']);
const ALLOWED_TODO_PRIORITIES_SET = new Set(COACH_ALLOWED_TODO_PRIORITIES);

export const COACH_ALLOWED_COMPARE_METRICS = Object.freeze([
  'match_rating',
  'swing_avg',
  'adr',
  'kd',
  'kd_ratio',
  'hs_pct',
  'kast_pct',
  'aim_rating',
  'time_to_damage_ms',
  'time_to_first_shot_ms',
  'counter_strafe_pct',
  'crosshair_placement_deg',
  'opening_win_pct',
  'opening_duel_win_pct',
  'untraded_death_pct',
  'early_death_pct',
  'utility_damage',
  'flash_assists',
  'clutch_win_pct',
]);
const ALLOWED_COMPARE_METRICS_SET = new Set(COACH_ALLOWED_COMPARE_METRICS);

function failValidation(errorCode, reason, details = null) {
  return {
    ok: false,
    errorCode: String(errorCode || 'INVALID_TOOL_CALL'),
    reason: String(reason || 'Invalid tool call'),
    ...(details && typeof details === 'object' ? { details } : {}),
  };
}

function inspectStrictPlainObject(raw, allowedKeys, label = 'arguments') {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return failValidation('INVALID_OBJECT', `${label} must be a plain object`);
  }
  const proto = Object.getPrototypeOf(raw);
  if (proto !== Object.prototype && proto !== null) {
    return failValidation('INVALID_PROTOTYPE', `${label} has a non-plain prototype`);
  }
  const ownKeys = Object.getOwnPropertyNames(raw);
  for (const key of ownKeys) {
    if (FORBIDDEN_OBJECT_KEYS.has(key)) {
      return failValidation('FORBIDDEN_KEY', `Forbidden prototype key "${key}" in ${label}`, { field: key });
    }
    if (!allowedKeys.has(key)) {
      return failValidation('UNKNOWN_FIELD', `Unknown field "${key}" in ${label}`, { field: key });
    }
  }
  return { ok: true, keys: ownKeys };
}

function parseFiniteStrictNumber(raw, { min = -Infinity, max = Infinity, integer = false, field = 'value' } = {}) {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return failValidation('INVALID_NUMBER', `"${field}" must be a finite number`, { field });
  }
  if (integer && !Number.isInteger(raw)) {
    return failValidation('INVALID_INTEGER', `"${field}" must be an integer`, { field });
  }
  if (raw < min || raw > max) {
    return failValidation('OUT_OF_RANGE', `"${field}" must be between ${min} and ${max}`, {
      field,
      min,
      max,
      received: raw,
    });
  }
  return { ok: true, value: raw };
}

function sanitizeUntrustedText(raw, { minLen = 0, maxLen = 160, field = 'text', required = false } = {}) {
  if (raw === undefined || raw === null) {
    if (required) {
      return failValidation('MISSING_REQUIRED_FIELD', `"${field}" is required`, { field });
    }
    return { ok: true, value: '' };
  }
  if (typeof raw !== 'string') {
    return failValidation('INVALID_STRING', `"${field}" must be a string`, { field });
  }
  // Strip ASCII control chars, bidi overrides, and angle brackets to block HTML/script injection.
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);

  if (required && cleaned.length < Math.max(1, minLen)) {
    return failValidation('INVALID_STRING_LENGTH', `"${field}" must be at least ${Math.max(1, minLen)} characters`, {
      field,
      minLen: Math.max(1, minLen),
    });
  }
  if (!required && cleaned.length > 0 && cleaned.length < minLen) {
    return failValidation('INVALID_STRING_LENGTH', `"${field}" is shorter than ${minLen} characters`, {
      field,
      minLen,
    });
  }
  return { ok: true, value: cleaned };
}

function validateMatchId(raw, field = 'matchId') {
  if (typeof raw !== 'string') {
    return failValidation('INVALID_MATCH_ID', `"${field}" must be a string`, { field });
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 128 || trimmed.includes('..') || !SAFE_MATCH_ID_RE.test(trimmed)) {
    return failValidation('INVALID_MATCH_ID', `"${field}" is not a valid match identifier`, { field });
  }
  return { ok: true, value: trimmed };
}

function validateMapSlug(raw, { required = true, field = 'mapSlug' } = {}) {
  if (raw === undefined || raw === null || raw === '') {
    if (required) {
      return failValidation('MISSING_REQUIRED_FIELD', `"${field}" is required`, { field });
    }
    return { ok: true, value: null };
  }
  if (typeof raw !== 'string') {
    return failValidation('INVALID_MAP_SLUG', `"${field}" must be a string`, { field });
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    if (required) {
      return failValidation('INVALID_MAP_SLUG', `"${field}" cannot be empty`, { field });
    }
    return { ok: true, value: null };
  }
  const slug = normalizeServerMapSlug(trimmed);
  if (!slug || !SUPPORTED_MAP_SLUGS_SET.has(slug)) {
    return failValidation('INVALID_MAP_SLUG', `"${field}" is not a supported CS2 map`, {
      field,
      received: trimmed.slice(0, 40),
    });
  }
  return { ok: true, value: slug };
}

const OPEN_RADAR_KEYS = new Set([
  'matchId',
  'roundNumber',
  'startSec',
  'tick',
  'criticalMomentId',
  'focusPlayerId',
]);
function validateOpenRadarReplayArgs(rawArgs) {
  const objCheck = inspectStrictPlainObject(rawArgs, OPEN_RADAR_KEYS, 'open_radar_replay.arguments');
  if (!objCheck.ok) return objCheck;

  const matchIdRes = validateMatchId(rawArgs.matchId, 'matchId');
  if (!matchIdRes.ok) return matchIdRes;

  const roundRes = parseFiniteStrictNumber(rawArgs.roundNumber, {
    min: MIN_ROUND_NUMBER,
    max: MAX_ROUND_NUMBER,
    integer: true,
    field: 'roundNumber',
  });
  if (!roundRes.ok) return roundRes;

  let tickVal = null;
  if (rawArgs.tick !== undefined && rawArgs.tick !== null && rawArgs.tick !== '') {
    const tickRes = parseFiniteStrictNumber(rawArgs.tick, {
      min: MIN_TICK,
      max: MAX_TICK,
      integer: true,
      field: 'tick',
    });
    if (!tickRes.ok) return tickRes;
    tickVal = tickRes.value;
  }

  const hasStartSec = rawArgs.startSec !== undefined && rawArgs.startSec !== null && rawArgs.startSec !== '';
  let startSecVal = 0;
  if (hasStartSec || tickVal === null) {
    const secRes = parseFiniteStrictNumber(rawArgs.startSec, {
      min: MIN_START_SEC,
      max: MAX_START_SEC,
      integer: false,
      field: 'startSec',
    });
    if (!secRes.ok) return secRes;
    startSecVal = Math.round(secRes.value * 10) / 10;
  }

  let criticalMomentId = null;
  if (rawArgs.criticalMomentId !== undefined && rawArgs.criticalMomentId !== null && rawArgs.criticalMomentId !== '') {
    const cmRes = sanitizeUntrustedText(rawArgs.criticalMomentId, {
      minLen: 1,
      maxLen: 128,
      field: 'criticalMomentId',
      required: false,
    });
    if (!cmRes.ok) return cmRes;
    if (cmRes.value && !SAFE_MATCH_ID_RE.test(cmRes.value)) {
      return failValidation('INVALID_CRITICAL_MOMENT_ID', '"criticalMomentId" contains unsupported characters', {
        field: 'criticalMomentId',
      });
    }
    criticalMomentId = cmRes.value || null;
  }

  let focusPlayerId = null;
  if (rawArgs.focusPlayerId !== undefined && rawArgs.focusPlayerId !== null && rawArgs.focusPlayerId !== '') {
    const fpRes = sanitizeUntrustedText(rawArgs.focusPlayerId, {
      minLen: 1,
      maxLen: 80,
      field: 'focusPlayerId',
      required: false,
    });
    if (!fpRes.ok) return fpRes;
    focusPlayerId = fpRes.value || null;
  }

  return {
    ok: true,
    value: {
      matchId: matchIdRes.value,
      roundNumber: roundRes.value,
      startSec: startSecVal,
      ...(tickVal !== null ? { tick: tickVal } : {}),
      ...(criticalMomentId ? { criticalMomentId } : {}),
      ...(focusPlayerId ? { focusPlayerId } : {}),
    },
  };
}

const HIGHLIGHT_MISTAKE_KEYS = new Set(['matchId', 'roundNumber', 'mistakeCode']);
function validateHighlightMistakeEvidenceArgs(rawArgs) {
  const objCheck = inspectStrictPlainObject(rawArgs, HIGHLIGHT_MISTAKE_KEYS, 'highlight_mistake_evidence.arguments');
  if (!objCheck.ok) return objCheck;

  const matchIdRes = validateMatchId(rawArgs.matchId, 'matchId');
  if (!matchIdRes.ok) return matchIdRes;

  const roundRes = parseFiniteStrictNumber(rawArgs.roundNumber, {
    min: MIN_ROUND_NUMBER,
    max: MAX_ROUND_NUMBER,
    integer: true,
    field: 'roundNumber',
  });
  if (!roundRes.ok) return roundRes;

  if (typeof rawArgs.mistakeCode !== 'string') {
    return failValidation('INVALID_MISTAKE_CODE', '"mistakeCode" must be a string', { field: 'mistakeCode' });
  }
  const code = rawArgs.mistakeCode.trim().toUpperCase();
  if (!ALLOWED_MISTAKE_CODES_SET.has(code)) {
    return failValidation('INVALID_MISTAKE_CODE', `"mistakeCode" is not allowlisted`, {
      field: 'mistakeCode',
      received: code.slice(0, 48),
    });
  }

  return {
    ok: true,
    value: {
      matchId: matchIdRes.value,
      roundNumber: roundRes.value,
      mistakeCode: code,
    },
  };
}

const DRAW_STRAT_KEYS = new Set(['mapSlug', 'side', 'title', 'notes', 'elements', 'beforeElements', 'sourceContext']);
const DRAW_STRAT_ELEMENT_KEYS = new Set(['type', 'x', 'y', 'x2', 'y2', 'label']);
const DRAW_STRAT_SOURCE_CONTEXT_KEYS = new Set(['matchId', 'roundNumber', 'tick', 'callout', 'criticalMomentId']);

export function validateStratRadarCoordinate(raw, field = 'coord') {
  const numRes = parseFiniteStrictNumber(raw, {
    min: STRAT_CANVAS_MIN,
    max: STRAT_CANVAS_MAX,
    integer: false,
    field,
  });
  if (!numRes.ok) {
    return failValidation('INVALID_COORDINATE', `OUT_OF_MAP_BOUNDS: ${numRes.reason}`, {
      ...(numRes.details || {}),
      boundsCode: 'OUT_OF_MAP_BOUNDS',
      min: STRAT_CANVAS_MIN,
      max: STRAT_CANVAS_MAX,
    });
  }
  return {
    ok: true,
    value: Math.round(numRes.value * 10) / 10,
  };
}

export function validateStratRadarPoint(rawPoint, field = 'point') {
  if (!rawPoint || (typeof rawPoint !== 'object' && !Array.isArray(rawPoint))) {
    return failValidation(
      'INVALID_COORDINATE',
      `OUT_OF_MAP_BOUNDS: "${field}" must be a {x, y} point within [${STRAT_CANVAS_MIN}..${STRAT_CANVAS_MAX}]`,
      { field, boundsCode: 'OUT_OF_MAP_BOUNDS', min: STRAT_CANVAS_MIN, max: STRAT_CANVAS_MAX }
    );
  }
  if (!Array.isArray(rawPoint)) {
    const proto = Object.getPrototypeOf(rawPoint);
    if (proto !== Object.prototype && proto !== null) {
      return failValidation('INVALID_PROTOTYPE', `${field} has a non-plain prototype`);
    }
    for (const key of Object.getOwnPropertyNames(rawPoint)) {
      if (FORBIDDEN_OBJECT_KEYS.has(key)) {
        return failValidation('FORBIDDEN_KEY', `Forbidden prototype key "${key}" in ${field}`, { field: key });
      }
    }
  }
  const px = Array.isArray(rawPoint) ? rawPoint[0] : rawPoint.x;
  const py = Array.isArray(rawPoint) ? rawPoint[1] : rawPoint.y;
  const xRes = validateStratRadarCoordinate(px, `${field}.x`);
  if (!xRes.ok) return xRes;
  const yRes = validateStratRadarCoordinate(py, `${field}.y`);
  if (!yRes.ok) return yRes;
  return { ok: true, value: { x: xRes.value, y: yRes.value } };
}

function validateStratElementList(rawList, fieldName, { min = 1, max = MAX_STRAT_ELEMENTS } = {}) {
  if (!Array.isArray(rawList)) {
    return failValidation('INVALID_ELEMENTS', `"${fieldName}" must be an array`, { field: fieldName });
  }
  if (rawList.length < min || rawList.length > max) {
    return failValidation(
      'INVALID_ELEMENTS_COUNT',
      `"${fieldName}" must contain ${min} to ${max} items`,
      { field: fieldName, count: rawList.length, max }
    );
  }

  const cleanElements = [];
  for (let i = 0; i < rawList.length; i++) {
    const el = rawList[i];
    const elCheck = inspectStrictPlainObject(el, DRAW_STRAT_ELEMENT_KEYS, `${fieldName}[${i}]`);
    if (!elCheck.ok) return elCheck;

    if (typeof el.type !== 'string') {
      return failValidation('INVALID_ELEMENT_TYPE', `${fieldName}[${i}].type must be a string`, { field: fieldName, index: i });
    }
    const type = el.type.trim().toLowerCase();
    if (!ALLOWED_STRAT_ELEMENT_TYPES_SET.has(type)) {
      return failValidation('INVALID_ELEMENT_TYPE', `${fieldName}[${i}].type "${type}" is not allowed`, {
        field: fieldName,
        index: i,
        type,
      });
    }

    const xRes = validateStratRadarCoordinate(el.x, `${fieldName}[${i}].x`);
    if (!xRes.ok) return xRes;

    const yRes = validateStratRadarCoordinate(el.y, `${fieldName}[${i}].y`);
    if (!yRes.ok) return yRes;

    let x2Val;
    let y2Val;
    const requiresEndpoint = type === 'arrow';
    if (el.x2 !== undefined && el.x2 !== null) {
      const x2Res = validateStratRadarCoordinate(el.x2, `${fieldName}[${i}].x2`);
      if (!x2Res.ok) return x2Res;
      x2Val = x2Res.value;
    } else if (requiresEndpoint) {
      return failValidation('MISSING_COORDINATE', `${fieldName}[${i}].x2 is required for arrow`, { field: fieldName, index: i, fieldKey: 'x2' });
    }

    if (el.y2 !== undefined && el.y2 !== null) {
      const y2Res = validateStratRadarCoordinate(el.y2, `${fieldName}[${i}].y2`);
      if (!y2Res.ok) return y2Res;
      y2Val = y2Res.value;
    } else if (requiresEndpoint) {
      return failValidation('MISSING_COORDINATE', `${fieldName}[${i}].y2 is required for arrow`, { field: fieldName, index: i, fieldKey: 'y2' });
    }

    const labelRes = sanitizeUntrustedText(el.label, {
      minLen: 0,
      maxLen: 40,
      field: `${fieldName}[${i}].label`,
      required: false,
    });
    if (!labelRes.ok) return labelRes;

    cleanElements.push({
      type,
      x: xRes.value,
      y: yRes.value,
      ...(x2Val !== undefined ? { x2: x2Val } : {}),
      ...(y2Val !== undefined ? { y2: y2Val } : {}),
      ...(labelRes.value ? { label: labelRes.value } : {}),
    });
  }

  return { ok: true, value: cleanElements };
}

function validateDrawStratSourceContext(rawCtx) {
  if (rawCtx === undefined || rawCtx === null) return { ok: true, value: undefined };
  const objCheck = inspectStrictPlainObject(rawCtx, DRAW_STRAT_SOURCE_CONTEXT_KEYS, 'draw_strat_diagram.arguments.sourceContext');
  if (!objCheck.ok) return objCheck;

  const out = {};
  if (rawCtx.matchId !== undefined && rawCtx.matchId !== null && rawCtx.matchId !== '') {
    const matchRes = validateMatchId(rawCtx.matchId, 'sourceContext.matchId');
    if (!matchRes.ok) return matchRes;
    if (matchRes.value) out.matchId = matchRes.value;
  }
  if (rawCtx.roundNumber !== undefined && rawCtx.roundNumber !== null) {
    const rRes = parseFiniteStrictNumber(rawCtx.roundNumber, {
      min: MIN_ROUND_NUMBER,
      max: MAX_ROUND_NUMBER,
      integer: true,
      field: 'sourceContext.roundNumber',
    });
    if (!rRes.ok) return failValidation('INVALID_ROUND_NUMBER', rRes.reason, rRes.details);
    out.roundNumber = rRes.value;
  }
  if (rawCtx.tick !== undefined && rawCtx.tick !== null) {
    const tRes = parseFiniteStrictNumber(rawCtx.tick, {
      min: MIN_TICK,
      max: MAX_TICK,
      integer: true,
      field: 'sourceContext.tick',
    });
    if (!tRes.ok) return failValidation('INVALID_TICK', tRes.reason, tRes.details);
    out.tick = tRes.value;
  }
  if (rawCtx.callout !== undefined && rawCtx.callout !== null) {
    const cRes = sanitizeUntrustedText(rawCtx.callout, {
      minLen: 0,
      maxLen: 60,
      field: 'sourceContext.callout',
      required: false,
    });
    if (!cRes.ok) return cRes;
    if (cRes.value) out.callout = cRes.value;
  }
  if (rawCtx.criticalMomentId !== undefined && rawCtx.criticalMomentId !== null && rawCtx.criticalMomentId !== '') {
    const cmRes = sanitizeUntrustedText(rawCtx.criticalMomentId, {
      minLen: 1,
      maxLen: 96,
      field: 'sourceContext.criticalMomentId',
      required: false,
    });
    if (!cmRes.ok) return cmRes;
    if (!/^[A-Za-z0-9_.:-]{1,96}$/.test(cmRes.value)) {
      return failValidation('INVALID_CRITICAL_MOMENT_ID', '"sourceContext.criticalMomentId" contains invalid characters', {
        field: 'sourceContext.criticalMomentId',
      });
    }
    out.criticalMomentId = cmRes.value;
  }

  return { ok: true, value: Object.keys(out).length ? out : undefined };
}

function validateDrawStratDiagramArgs(rawArgs) {
  const objCheck = inspectStrictPlainObject(rawArgs, DRAW_STRAT_KEYS, 'draw_strat_diagram.arguments');
  if (!objCheck.ok) return objCheck;

  const mapRes = validateMapSlug(rawArgs.mapSlug, { required: true, field: 'mapSlug' });
  if (!mapRes.ok) return mapRes;

  if (typeof rawArgs.side !== 'string') {
    return failValidation('INVALID_SIDE', '"side" must be "T" or "CT"', { field: 'side' });
  }
  const side = rawArgs.side.trim().toUpperCase();
  if (!ALLOWED_SIDES_SET.has(side)) {
    return failValidation('INVALID_SIDE', '"side" must be strictly "T" or "CT"', {
      field: 'side',
      received: side.slice(0, 12),
    });
  }

  const titleRes = sanitizeUntrustedText(rawArgs.title, {
    minLen: 1,
    maxLen: 80,
    field: 'title',
    required: true,
  });
  if (!titleRes.ok) return titleRes;

  const notesRes = sanitizeUntrustedText(rawArgs.notes, {
    minLen: 0,
    maxLen: 320,
    field: 'notes',
    required: false,
  });
  if (!notesRes.ok) return notesRes;

  const afterRes = validateStratElementList(rawArgs.elements, 'elements', {
    min: 1,
    max: MAX_STRAT_ELEMENTS,
  });
  if (!afterRes.ok) return afterRes;

  let cleanBeforeElements;
  if (rawArgs.beforeElements !== undefined && rawArgs.beforeElements !== null) {
    const beforeRes = validateStratElementList(rawArgs.beforeElements, 'beforeElements', {
      min: 0,
      max: MAX_STRAT_ELEMENTS,
    });
    if (!beforeRes.ok) return beforeRes;
    if (beforeRes.value.length > 0) cleanBeforeElements = beforeRes.value;
  }

  const srcRes = validateDrawStratSourceContext(rawArgs.sourceContext);
  if (!srcRes.ok) return srcRes;

  return {
    ok: true,
    value: {
      mapSlug: mapRes.value,
      side,
      title: titleRes.value,
      ...(notesRes.value ? { notes: notesRes.value } : {}),
      elements: afterRes.value,
      ...(cleanBeforeElements ? { beforeElements: cleanBeforeElements } : {}),
      ...(srcRes.value ? { sourceContext: srcRes.value } : {}),
    },
  };
}

const PROPOSE_GOAL_KEYS = new Set(['title', 'metricKey', 'targetValue', 'timeframeMatches']);
function validateProposeGoalArgs(rawArgs) {
  const objCheck = inspectStrictPlainObject(rawArgs, PROPOSE_GOAL_KEYS, 'propose_goal.arguments');
  if (!objCheck.ok) return objCheck;

  const titleRes = sanitizeUntrustedText(rawArgs.title, {
    minLen: 2,
    maxLen: 160,
    field: 'title',
    required: true,
  });
  if (!titleRes.ok) return titleRes;

  if (typeof rawArgs.metricKey !== 'string') {
    return failValidation('INVALID_METRIC_KEY', '"metricKey" must be a string', { field: 'metricKey' });
  }
  const metricKey = rawArgs.metricKey.trim().toLowerCase();
  if (!ALLOWED_GOAL_METRICS_SET.has(metricKey)) {
    return failValidation('INVALID_METRIC_KEY', `"metricKey" "${metricKey}" is not allowlisted`, {
      field: 'metricKey',
    });
  }

  const targetBounds = PERCENT_METRICS_SET.has(metricKey)
    ? { min: 0, max: 100 }
    : { min: -100, max: 10000 };
  const targetRes = parseFiniteStrictNumber(rawArgs.targetValue, {
    ...targetBounds,
    integer: false,
    field: 'targetValue',
  });
  if (!targetRes.ok) return targetRes;

  const tfRes = parseFiniteStrictNumber(rawArgs.timeframeMatches, {
    min: 3,
    max: 10,
    integer: true,
    field: 'timeframeMatches',
  });
  if (!tfRes.ok) return tfRes;
  if (!ALLOWED_GOAL_TIMEFRAMES_SET.has(tfRes.value)) {
    return failValidation('INVALID_TIMEFRAME', '"timeframeMatches" must be 3, 5, or 10', {
      field: 'timeframeMatches',
      received: tfRes.value,
    });
  }

  return {
    ok: true,
    value: {
      title: titleRes.value,
      metricKey,
      targetValue: Math.round(targetRes.value * 100) / 100,
      timeframeMatches: tfRes.value,
    },
  };
}

const PROPOSE_TODOS_KEYS = new Set(['items']);
const PROPOSE_TODO_ITEM_KEYS = new Set(['title', 'category', 'mapSlug', 'priority']);
function validateProposePracticeTodosArgs(rawArgs) {
  const objCheck = inspectStrictPlainObject(rawArgs, PROPOSE_TODOS_KEYS, 'propose_practice_todos.arguments');
  if (!objCheck.ok) return objCheck;

  if (!Array.isArray(rawArgs.items)) {
    return failValidation('INVALID_ITEMS', '"items" must be an array', { field: 'items' });
  }
  if (rawArgs.items.length < 1 || rawArgs.items.length > MAX_PRACTICE_TODO_ITEMS) {
    return failValidation(
      'INVALID_ITEMS_COUNT',
      `"items" must contain 1 to ${MAX_PRACTICE_TODO_ITEMS} items`,
      { field: 'items', count: rawArgs.items.length, max: MAX_PRACTICE_TODO_ITEMS }
    );
  }

  const cleanItems = [];
  for (let i = 0; i < rawArgs.items.length; i++) {
    const item = rawArgs.items[i];
    const itemCheck = inspectStrictPlainObject(item, PROPOSE_TODO_ITEM_KEYS, `items[${i}]`);
    if (!itemCheck.ok) return itemCheck;

    const titleRes = sanitizeUntrustedText(item.title, {
      minLen: 2,
      maxLen: 140,
      field: `items[${i}].title`,
      required: true,
    });
    if (!titleRes.ok) return titleRes;

    if (typeof item.category !== 'string') {
      return failValidation('INVALID_CATEGORY', `items[${i}].category must be a string`, { index: i });
    }
    const category = item.category.trim().toLowerCase();
    if (!ALLOWED_TODO_CATEGORIES_SET.has(category)) {
      return failValidation('INVALID_CATEGORY', `items[${i}].category "${category}" is not allowlisted`, {
        index: i,
        category,
      });
    }

    const mapRes = validateMapSlug(item.mapSlug, {
      required: false,
      field: `items[${i}].mapSlug`,
    });
    if (!mapRes.ok) return mapRes;

    if (typeof item.priority !== 'string') {
      return failValidation('INVALID_PRIORITY', `items[${i}].priority must be a string`, { index: i });
    }
    const priority = item.priority.trim().toLowerCase();
    if (!ALLOWED_TODO_PRIORITIES_SET.has(priority)) {
      return failValidation('INVALID_PRIORITY', `items[${i}].priority must be high, med, or low`, {
        index: i,
        priority,
      });
    }

    cleanItems.push({
      title: titleRes.value,
      category,
      ...(mapRes.value ? { mapSlug: mapRes.value } : {}),
      priority,
    });
  }

  return {
    ok: true,
    value: {
      items: cleanItems,
    },
  };
}

const COMPARE_MATCHES_KEYS = new Set(['matchIdA', 'matchIdB', 'focusMetrics']);
function validateCompareTwoMatchesArgs(rawArgs) {
  const objCheck = inspectStrictPlainObject(rawArgs, COMPARE_MATCHES_KEYS, 'compare_two_matches.arguments');
  if (!objCheck.ok) return objCheck;

  const idARes = validateMatchId(rawArgs.matchIdA, 'matchIdA');
  if (!idARes.ok) return idARes;

  const idBRes = validateMatchId(rawArgs.matchIdB, 'matchIdB');
  if (!idBRes.ok) return idBRes;

  if (idARes.value === idBRes.value) {
    return failValidation('DUPLICATE_MATCH_ID', 'matchIdA and matchIdB must be two distinct matches', {
      field: 'matchIdB',
    });
  }

  if (!Array.isArray(rawArgs.focusMetrics)) {
    return failValidation('INVALID_FOCUS_METRICS', '"focusMetrics" must be an array', { field: 'focusMetrics' });
  }
  if (rawArgs.focusMetrics.length < 1 || rawArgs.focusMetrics.length > MAX_COMPARE_FOCUS_METRICS) {
    return failValidation(
      'INVALID_FOCUS_METRICS_COUNT',
      `"focusMetrics" must contain 1 to ${MAX_COMPARE_FOCUS_METRICS} items`,
      { field: 'focusMetrics', count: rawArgs.focusMetrics.length, max: MAX_COMPARE_FOCUS_METRICS }
    );
  }

  const seen = new Set();
  const cleanMetrics = [];
  for (let i = 0; i < rawArgs.focusMetrics.length; i++) {
    const rawMetric = rawArgs.focusMetrics[i];
    if (typeof rawMetric !== 'string') {
      return failValidation('INVALID_METRIC_KEY', `focusMetrics[${i}] must be a string`, { index: i });
    }
    const metric = rawMetric.trim().toLowerCase();
    if (!ALLOWED_COMPARE_METRICS_SET.has(metric)) {
      return failValidation('INVALID_METRIC_KEY', `focusMetrics[${i}] "${metric}" is not allowlisted`, {
        index: i,
        metric,
      });
    }
    if (!seen.has(metric)) {
      seen.add(metric);
      cleanMetrics.push(metric);
    }
  }

  return {
    ok: true,
    value: {
      matchIdA: idARes.value,
      matchIdB: idBRes.value,
      focusMetrics: cleanMetrics,
    },
  };
}

export const ALLOWLISTED_COACH_TOOLS = Object.freeze({
  open_radar_replay: Object.freeze({
    name: 'open_radar_replay',
    kind: 'navigation',
    requiresConfirmation: false,
    mutating: false,
    previewImmediately: false,
    description:
      'Open the 2D radar replay viewer directly at a specific round and timestamp in a verified match.',
    parameters: Object.freeze({
      type: 'object',
      additionalProperties: false,
      properties: Object.freeze({
        matchId: { type: 'string', description: 'Verified match identifier from user archive' },
        roundNumber: { type: 'integer', minimum: MIN_ROUND_NUMBER, maximum: MAX_ROUND_NUMBER },
        startSec: { type: 'number', minimum: MIN_START_SEC, maximum: MAX_START_SEC },
        tick: {
          type: 'integer',
          minimum: MIN_TICK,
          maximum: MAX_TICK,
          description: 'Optional exact demo tick to seek to inside the target round',
        },
        criticalMomentId: {
          type: 'string',
          description: 'Optional critical moment identifier from tactical context to focus',
        },
        focusPlayerId: { type: 'string', description: 'Optional SteamID64 or player id to highlight' },
      }),
      required: Object.freeze(['matchId', 'roundNumber', 'startSec']),
    }),
    validate: validateOpenRadarReplayArgs,
  }),

  highlight_mistake_evidence: Object.freeze({
    name: 'highlight_mistake_evidence',
    kind: 'inspection',
    requiresConfirmation: false,
    mutating: false,
    previewImmediately: false,
    description:
      'Open a match round detail panel highlighting deterministic evidence for a specific CS2 mistake code.',
    parameters: Object.freeze({
      type: 'object',
      additionalProperties: false,
      properties: Object.freeze({
        matchId: { type: 'string', description: 'Verified match identifier from user archive' },
        roundNumber: { type: 'integer', minimum: MIN_ROUND_NUMBER, maximum: MAX_ROUND_NUMBER },
        mistakeCode: { type: 'string', enum: COACH_ALLOWED_MISTAKE_CODES },
      }),
      required: Object.freeze(['matchId', 'roundNumber', 'mistakeCode']),
    }),
    validate: validateHighlightMistakeEvidenceArgs,
  }),

  draw_strat_diagram: Object.freeze({
    name: 'draw_strat_diagram',
    kind: 'proposal_preview',
    requiresConfirmation: true,
    mutating: true,
    previewImmediately: true,
    description:
      'Render a tactical Before/After diagram preview on the 1024x1024 CS2 Strat Board (elements = suggested After plan, optional beforeElements = actual Before snapshot, optional sourceContext). Saving requires explicit user click.',
    parameters: Object.freeze({
      type: 'object',
      additionalProperties: false,
      properties: Object.freeze({
        mapSlug: { type: 'string', enum: COACH_SUPPORTED_MAP_SLUGS },
        side: { type: 'string', enum: COACH_ALLOWED_SIDES },
        title: { type: 'string', minLength: 1, maxLength: 80 },
        notes: { type: 'string', maxLength: 320 },
        elements: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_STRAT_ELEMENTS,
          items: {
            type: 'object',
            additionalProperties: false,
            properties: Object.freeze({
              type: { type: 'string', enum: COACH_ALLOWED_STRAT_ELEMENT_TYPES },
              x: { type: 'number', minimum: STRAT_CANVAS_MIN, maximum: STRAT_CANVAS_MAX },
              y: { type: 'number', minimum: STRAT_CANVAS_MIN, maximum: STRAT_CANVAS_MAX },
              x2: { type: 'number', minimum: STRAT_CANVAS_MIN, maximum: STRAT_CANVAS_MAX },
              y2: { type: 'number', minimum: STRAT_CANVAS_MIN, maximum: STRAT_CANVAS_MAX },
              label: { type: 'string', maxLength: 40 },
            }),
            required: Object.freeze(['type', 'x', 'y']),
          },
        },
        beforeElements: {
          type: 'array',
          minItems: 0,
          maxItems: MAX_STRAT_ELEMENTS,
          items: {
            type: 'object',
            additionalProperties: false,
            properties: Object.freeze({
              type: { type: 'string', enum: COACH_ALLOWED_STRAT_ELEMENT_TYPES },
              x: { type: 'number', minimum: STRAT_CANVAS_MIN, maximum: STRAT_CANVAS_MAX },
              y: { type: 'number', minimum: STRAT_CANVAS_MIN, maximum: STRAT_CANVAS_MAX },
              x2: { type: 'number', minimum: STRAT_CANVAS_MIN, maximum: STRAT_CANVAS_MAX },
              y2: { type: 'number', minimum: STRAT_CANVAS_MIN, maximum: STRAT_CANVAS_MAX },
              label: { type: 'string', maxLength: 40 },
            }),
            required: Object.freeze(['type', 'x', 'y']),
          },
        },
        sourceContext: Object.freeze({
          type: 'object',
          additionalProperties: false,
          properties: Object.freeze({
            matchId: { type: 'string', minLength: 1, maxLength: 128 },
            roundNumber: { type: 'integer', minimum: MIN_ROUND_NUMBER, maximum: MAX_ROUND_NUMBER },
            tick: { type: 'integer', minimum: MIN_TICK, maximum: MAX_TICK },
            callout: { type: 'string', maxLength: 60 },
            criticalMomentId: { type: 'string', minLength: 1, maxLength: 96 },
          }),
        }),
      }),
      required: Object.freeze(['mapSlug', 'side', 'title', 'elements']),
    }),
    validate: validateDrawStratDiagramArgs,
  }),

  propose_goal: Object.freeze({
    name: 'propose_goal',
    kind: 'proposal',
    requiresConfirmation: true,
    mutating: true,
    previewImmediately: false,
    description:
      'Propose a measurable next-match performance goal card. Never saved unless the user clicks confirm.',
    parameters: Object.freeze({
      type: 'object',
      additionalProperties: false,
      properties: Object.freeze({
        title: { type: 'string', minLength: 2, maxLength: 160 },
        metricKey: { type: 'string', enum: COACH_ALLOWED_GOAL_METRICS },
        targetValue: { type: 'number', minimum: -100, maximum: 10000 },
        timeframeMatches: { type: 'integer', enum: COACH_ALLOWED_GOAL_TIMEFRAMES },
      }),
      required: Object.freeze(['title', 'metricKey', 'targetValue', 'timeframeMatches']),
    }),
    validate: validateProposeGoalArgs,
  }),

  propose_practice_todos: Object.freeze({
    name: 'propose_practice_todos',
    kind: 'proposal',
    requiresConfirmation: true,
    mutating: true,
    previewImmediately: false,
    description:
      'Propose up to 5 concrete CS2 practice to-do items. Never saved unless the user clicks confirm.',
    parameters: Object.freeze({
      type: 'object',
      additionalProperties: false,
      properties: Object.freeze({
        items: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_PRACTICE_TODO_ITEMS,
          items: {
            type: 'object',
            additionalProperties: false,
            properties: Object.freeze({
              title: { type: 'string', minLength: 2, maxLength: 140 },
              category: { type: 'string', enum: COACH_ALLOWED_TODO_CATEGORIES },
              mapSlug: { type: 'string', enum: COACH_SUPPORTED_MAP_SLUGS },
              priority: { type: 'string', enum: COACH_ALLOWED_TODO_PRIORITIES },
            }),
            required: Object.freeze(['title', 'category', 'priority']),
          },
        },
      }),
      required: Object.freeze(['items']),
    }),
    validate: validateProposePracticeTodosArgs,
  }),

  compare_two_matches: Object.freeze({
    name: 'compare_two_matches',
    kind: 'read',
    requiresConfirmation: false,
    mutating: false,
    previewImmediately: false,
    description:
      'Build a read-only structured comparison card contrasting two verified matches across chosen metrics.',
    parameters: Object.freeze({
      type: 'object',
      additionalProperties: false,
      properties: Object.freeze({
        matchIdA: { type: 'string', description: 'First verified match identifier' },
        matchIdB: { type: 'string', description: 'Second verified match identifier (distinct from matchIdA)' },
        focusMetrics: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_COMPARE_FOCUS_METRICS,
          items: { type: 'string', enum: COACH_ALLOWED_COMPARE_METRICS },
        },
      }),
      required: Object.freeze(['matchIdA', 'matchIdB', 'focusMetrics']),
    }),
    validate: validateCompareTwoMatchesArgs,
  }),
});

export const ALLOWLISTED_COACH_TOOL_NAMES = Object.freeze(Object.keys(ALLOWLISTED_COACH_TOOLS));

export function isAllowlistedCoachTool(toolName) {
  if (typeof toolName !== 'string') return false;
  const trimmed = toolName.trim();
  return Object.prototype.hasOwnProperty.call(ALLOWLISTED_COACH_TOOLS, trimmed);
}

export function getCoachGeminiFunctionDeclarations({ allowMutatingProposals = true } = {}) {
  return ALLOWLISTED_COACH_TOOL_NAMES
    .map((name) => ALLOWLISTED_COACH_TOOLS[name])
    .filter((def) => allowMutatingProposals || !def.mutating)
    .map((def) => ({
      type: 'function',
      name: def.name,
      description: def.description,
      parameters: def.parameters,
    }));
}

export function validateCoachToolCall(rawCall) {
  if (!rawCall || typeof rawCall !== 'object' || Array.isArray(rawCall)) {
    return {
      ok: false,
      errorCode: 'INVALID_TOOL_CALL',
      reason: 'Tool call payload must be a plain object',
      toolName: '',
    };
  }
  const rawName = rawCall.name ?? rawCall.toolName;
  if (typeof rawName !== 'string' || !rawName.trim()) {
    return {
      ok: false,
      errorCode: 'MISSING_TOOL_NAME',
      reason: 'Tool name is required',
      toolName: '',
    };
  }
  const toolName = rawName.trim();
  if (FORBIDDEN_OBJECT_KEYS.has(toolName) || !isAllowlistedCoachTool(toolName)) {
    return {
      ok: false,
      errorCode: 'UNKNOWN_TOOL',
      reason: `Tool "${toolName.slice(0, 64)}" is not in ALLOWLISTED_COACH_TOOLS`,
      toolName: toolName.slice(0, 64),
    };
  }

  let parsedArgs = rawCall.arguments !== undefined ? rawCall.arguments : rawCall.args;
  if (typeof parsedArgs === 'string') {
    try {
      parsedArgs = JSON.parse(parsedArgs);
    } catch {
      return {
        ok: false,
        errorCode: 'INVALID_ARGUMENTS_JSON',
        reason: `Arguments JSON for "${toolName}" could not be parsed`,
        toolName,
      };
    }
  }

  const def = ALLOWLISTED_COACH_TOOLS[toolName];
  const validated = def.validate(parsedArgs);
  if (!validated.ok) {
    return {
      ok: false,
      errorCode: validated.errorCode,
      reason: validated.reason,
      toolName,
      ...(validated.details ? { details: validated.details } : {}),
    };
  }

  return {
    ok: true,
    toolName: def.name,
    kind: def.kind,
    requiresConfirmation: def.requiresConfirmation,
    mutating: def.mutating,
    previewImmediately: def.previewImmediately,
    executionMode: def.requiresConfirmation ? 'proposal' : 'client_action',
    ...(typeof rawCall.id === 'string' && rawCall.id.trim() ? { callId: rawCall.id.trim().slice(0, 80) } : {}),
    args: validated.value,
  };
}

export function validateCoachToolCallsBatch(rawCalls, { maxCalls = MAX_COACH_TOOL_CALLS_PER_TURN } = {}) {
  const limit = Number.isInteger(maxCalls) && maxCalls > 0 ? Math.min(10, maxCalls) : MAX_COACH_TOOL_CALLS_PER_TURN;
  const list = Array.isArray(rawCalls) ? rawCalls : [];
  const accepted = [];
  const rejected = [];
  let truncatedCount = 0;

  for (let i = 0; i < list.length; i++) {
    const result = validateCoachToolCall(list[i]);
    if (!result.ok) {
      rejected.push({ index: i, ...result });
      continue;
    }
    if (accepted.length >= limit) {
      truncatedCount += 1;
      rejected.push({
        index: i,
        ok: false,
        errorCode: 'TOOL_CALL_LIMIT_EXCEEDED',
        reason: `Exceeded max ${limit} tool calls per turn`,
        toolName: result.toolName,
      });
      continue;
    }
    accepted.push(result);
  }

  return {
    accepted,
    rejected,
    truncatedCount,
    maxCalls: limit,
  };
}
