/* MatchMind CS2 — Strat Board Schema v2 Contract & Semantic Validator
 * Zero-dependency pure module (v6.0 Phase 5 · Action 5.1.1).
 *
 * Defines the canonical constants, version detector, and strict semantic invariants
 * aligned with /demo-extractor/data/strat_board/strat.schema.v2.json, supporting:
 *   - schema_version: "2.0.0" (scope: "solo" | "club", source_context, 5 layers)
 *   - Full backward compatibility with v1 documents:
 *       1. strat-board.js (`schemaVersion: 1`)
 *       2. CS2 Data/strats.json (`version: 1`, `source: "personal"`)
 *       3. /api/lobby/strats (`version: 1`, `source: "club"`)
 */

export const STRAT_SCHEMA_V2_VERSION = '2.0.0';
export const STRAT_SCHEMA_V1_VERSION = 1;

export const STRAT_SCOPES = Object.freeze(['solo', 'club']);
export const STRAT_SIDES = Object.freeze(['T', 'CT']);
export const STRAT_LEVELS = Object.freeze(['upper', 'lower']);
export const STRAT_COMPARE_MODES_V2 = Object.freeze(['overlay', 'before', 'after']);
export const STRAT_LAYER_KEYS = Object.freeze([
  'actual',
  'suggested',
  'utility',
  'sightlines',
  'timing',
]);
export const STRAT_TIMING_PHASES = Object.freeze(['phase_1', 'phase_2', 'phase_3']);
export const STRAT_PHASE_DEFAULT_OFFSETS_SEC = Object.freeze({
  phase_1: 0,
  phase_2: 3,
  phase_3: 6,
});
export const STRAT_CLUB_ROLES = Object.freeze(['entry', 'support', 'awp', 'igl', 'lurk']);
export const STRAT_TOKEN_ROLE_TAGS = Object.freeze([
  'victim',
  'killer',
  'trade_candidate',
  'involved_ally',
  'involved_enemy',
  'focus',
]);
export const STRAT_TOKEN_INV_SOURCES = Object.freeze([
  'snapshot',
  'kill_snapshot',
  'event_death_inventory',
]);
export const STRAT_PATCH_SOURCES = Object.freeze([
  'frozen_before',
  'ai_delta',
  'user',
]);
export const STRAT_SUPPORTED_MAP_SLUGS = Object.freeze([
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
export const STRAT_MULTI_LEVEL_MAP_SLUGS = Object.freeze(['nuke', 'vertigo', 'train']);
export const STRAT_MISTAKE_CODES = Object.freeze([
  'CAUGHT_WITH_UTILITY',
  'FATAL_TEAM_FLASH',
  'UNTRADED_EARLY_DEATH',
  'WASTED_UTILITY_CLUSTER',
  'TEAM_DAMAGE_EXCESS',
  'EXPOSED_BOMB_PLANT',
  'LATE_RETAKE_NO_TIME',
  'REPEATED_ZONE_DEATH',
]);
export const STRAT_SOURCE_PAGES = Object.freeze([
  'replay_2d',
  'coach',
  'matches',
  'dashboard',
  'radar_overview',
]);
export const STRAT_GROUNDING_MODES = Object.freeze([
  'demo_snapshot',
  'callout_anchored',
  'schematic',
]);
export const STRAT_INVENTORY_CHECK_VALUES = Object.freeze([
  'verified',
  'partial',
  'template_requires_buy',
  'unverified',
]);
export const STRAT_CONFIDENCE_LEVELS = Object.freeze(['high', 'medium', 'low']);
export const STRAT_FRAME_SOURCES = Object.freeze([
  'incident_frame',
  'deep_snapshot',
  'event_partial',
  'none',
]);
export const STRAT_INVENTORY_SCOPES = Object.freeze([
  'all_alive',
  'victim_only',
  'unavailable',
]);
export const STRAT_LIMITS = Object.freeze({
  canvasMin: 0,
  canvasMax: 1024,
  maxBytes: 150 * 1024,
  maxTotalElements: 320,
  maxActualItems: 120,
  maxSuggestedItems: 200,
  maxUtilityVectors: 64,
  maxSightlines: 48,
  maxTimingMarkers: 64,
  maxArrowPoints: 180,
  maxTags: 10,
  maxTitleLen: 100,
  maxNotesLen: 600,
  maxTextLen: 48,
  maxLabelLen: 40,
  maxStepOrder: 12,
  maxReasonLen: 160,
  maxCalloutAnchorLen: 48,
  maxProblemSummaryLen: 220,
  maxCorrectionSummaryLen: 280,
  maxExpectedOutcomeLen: 200,
  maxThinkingSummaryLen: 2400,
  maxModelUsedLen: 64,
  maxGroundingWarnings: 8,
  maxGroundingWarningLen: 64,
  maxGroundingCount: 500,
  maxGroundingReasonCodeLen: 48,
  maxGroundingInventoryNoteLen: 220,
  maxActorIdLen: 64,
  maxDisplayNameLen: 32,
});

const MULTI_LEVEL_SET = new Set(STRAT_MULTI_LEVEL_MAP_SLUGS);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const GROUNDING_MODE_SET = new Set(STRAT_GROUNDING_MODES);
const INVENTORY_CHECK_SET = new Set(STRAT_INVENTORY_CHECK_VALUES);
const CONFIDENCE_LEVEL_SET = new Set(STRAT_CONFIDENCE_LEVELS);
const FRAME_SOURCE_SET = new Set(STRAT_FRAME_SOURCES);
const INVENTORY_SCOPE_SET = new Set(STRAT_INVENTORY_SCOPES);
const TOKEN_ROLE_TAG_SET = new Set(STRAT_TOKEN_ROLE_TAGS);
const TOKEN_INV_SOURCE_SET = new Set(STRAT_TOKEN_INV_SOURCES);
const PATCH_SOURCE_SET = new Set(STRAT_PATCH_SOURCES);
const TOKEN_INV_KEYS = new Set([
  'has_smoke',
  'has_flash',
  'has_molotov',
  'has_he',
  'has_defuser',
  'is_bomb_carrier',
  'grenade_count',
  'source',
]);
const COACHING_SUMMARY_KEYS = new Set([
  'problem_summary',
  'correction_summary',
  'expected_outcome',
  'thinking_summary',
  'model_used',
  'grounding_mode',
  'inventory_check',
  'confidence',
  'steps',
]);
const COACHING_STEP_KEYS = new Set([
  'step_order',
  'kind',
  'actor_id',
  'actor_label',
  'display_name',
  'side',
  'callout_anchor',
  'distance_m',
  'walkable_path_m',
  'travel_sec',
  'reason',
]);
const COACHING_STEP_KINDS = new Set([
  'move_player',
  'throw_utility',
  'hold_angle',
  'place_marker',
]);
const GROUNDING_REPORT_KEYS = new Set([
  'snapped_count',
  'rejected_count',
  'astar_routed_count',
  'warnings',
  'frame_source',
  'inventory_scope',
  'legacy_reason_code',
  'inventory_note',
]);

function stripUnsafeControlChars(str) {
  let out = '';
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if ((code >= 0 && code <= 31) || code === 127) {
      out += ' ';
      continue;
    }
    if ((code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)) {
      continue;
    }
    const ch = str[i];
    if (ch === '<' || ch === '>') continue;
    out += ch;
  }
  return out.replace(/\s+/g, ' ');
}

function isPlainObjectSafe(val) {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

export function sanitizeStratCoachingSummary(raw) {
  if (!isPlainObjectSafe(raw)) return null;
  if (findForbiddenPrototypeKeys(raw).length > 0) return null;
  const out = {};
  if (typeof raw.problem_summary === 'string') {
    const s = stripUnsafeControlChars(raw.problem_summary).trim().slice(0, STRAT_LIMITS.maxProblemSummaryLen);
    if (s) out.problem_summary = s;
  }
  if (typeof raw.correction_summary === 'string') {
    const s = stripUnsafeControlChars(raw.correction_summary).trim().slice(0, STRAT_LIMITS.maxCorrectionSummaryLen);
    if (s) out.correction_summary = s;
  }
  if (typeof raw.expected_outcome === 'string') {
    const s = stripUnsafeControlChars(raw.expected_outcome).trim().slice(0, STRAT_LIMITS.maxExpectedOutcomeLen);
    if (s) out.expected_outcome = s;
  }
  if (typeof raw.thinking_summary === 'string') {
    const s = stripUnsafeControlChars(raw.thinking_summary).trim().slice(0, STRAT_LIMITS.maxThinkingSummaryLen);
    if (s) out.thinking_summary = s;
  }
  if (typeof raw.model_used === 'string') {
    const s = stripUnsafeControlChars(raw.model_used).trim().slice(0, STRAT_LIMITS.maxModelUsedLen);
    if (s) out.model_used = s;
  }
  if (typeof raw.grounding_mode === 'string' && GROUNDING_MODE_SET.has(raw.grounding_mode)) {
    out.grounding_mode = raw.grounding_mode;
  }
  if (typeof raw.inventory_check === 'string' && INVENTORY_CHECK_SET.has(raw.inventory_check)) {
    out.inventory_check = raw.inventory_check;
  }
  if (typeof raw.confidence === 'string' && CONFIDENCE_LEVEL_SET.has(raw.confidence)) {
    out.confidence = raw.confidence;
  }
  if (Array.isArray(raw.steps)) {
    const allowedKinds = new Set(['move_player', 'throw_utility', 'hold_angle', 'place_marker']);
    const cleanSteps = [];
    for (let i = 0; i < raw.steps.length && cleanSteps.length < 12; i += 1) {
      const st = raw.steps[i];
      if (!isPlainObjectSafe(st) || findForbiddenPrototypeKeys(st).length > 0) continue;
      if (!Number.isInteger(st.step_order) || st.step_order < 1 || st.step_order > STRAT_LIMITS.maxStepOrder) continue;
      const kind = typeof st.kind === 'string' ? st.kind.trim().toLowerCase() : '';
      if (!allowedKinds.has(kind)) continue;
      const actorId = typeof st.actor_id === 'string' ? stripUnsafeControlChars(st.actor_id).trim().slice(0, 64) : '';
      const actorLabel = typeof st.actor_label === 'string' ? stripUnsafeControlChars(st.actor_label).trim().slice(0, 24) : '';
      const displayName = typeof st.display_name === 'string' ? stripUnsafeControlChars(st.display_name).trim().slice(0, 32) : '';
      if (!actorId || !actorLabel || !displayName) continue;
      const clean = {
        step_order: st.step_order,
        kind,
        actor_id: actorId,
        actor_label: actorLabel,
        display_name: displayName,
      };
      if (st.side === 'T' || st.side === 'CT') clean.side = st.side;
      if (typeof st.callout_anchor === 'string') {
        const ca = stripUnsafeControlChars(st.callout_anchor).trim().slice(0, STRAT_LIMITS.maxCalloutAnchorLen);
        if (ca) clean.callout_anchor = ca;
      }
      if (typeof st.distance_m === 'number' && Number.isFinite(st.distance_m) && st.distance_m >= 0 && st.distance_m <= 200) {
        clean.distance_m = Math.round(st.distance_m * 10) / 10;
      }
      if (typeof st.walkable_path_m === 'number' && Number.isFinite(st.walkable_path_m) && st.walkable_path_m >= 0 && st.walkable_path_m <= 300) {
        clean.walkable_path_m = Math.round(st.walkable_path_m * 10) / 10;
      }
      if (typeof st.travel_sec === 'number' && Number.isFinite(st.travel_sec) && st.travel_sec >= 0 && st.travel_sec <= 60) {
        clean.travel_sec = Math.round(st.travel_sec * 100) / 100;
      }
      if (typeof st.reason === 'string') {
        const r = stripUnsafeControlChars(st.reason).trim().slice(0, STRAT_LIMITS.maxReasonLen);
        if (r) clean.reason = r;
      }
      cleanSteps.push(clean);
    }
    if (cleanSteps.length > 0) out.steps = cleanSteps;
  }
  return Object.keys(out).length > 0 ? out : null;
}

export function sanitizeStratGroundingReport(raw) {
  if (!isPlainObjectSafe(raw)) return null;
  if (findForbiddenPrototypeKeys(raw).length > 0) return null;
  const out = {};
  for (const key of ['snapped_count', 'rejected_count', 'astar_routed_count']) {
    const v = raw[key];
    if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= STRAT_LIMITS.maxGroundingCount) {
      out[key] = v;
    }
  }
  if (Array.isArray(raw.warnings)) {
    const warnings = [];
    for (let i = 0; i < raw.warnings.length && warnings.length < STRAT_LIMITS.maxGroundingWarnings; i += 1) {
      const w = raw.warnings[i];
      if (typeof w !== 'string') continue;
      const clean = stripUnsafeControlChars(w).trim().slice(0, STRAT_LIMITS.maxGroundingWarningLen);
      if (clean && !warnings.includes(clean)) warnings.push(clean);
    }
    out.warnings = warnings;
  }
  if (typeof raw.frame_source === 'string' && FRAME_SOURCE_SET.has(raw.frame_source)) {
    out.frame_source = raw.frame_source;
  }
  if (typeof raw.inventory_scope === 'string' && INVENTORY_SCOPE_SET.has(raw.inventory_scope)) {
    out.inventory_scope = raw.inventory_scope;
  }
  if (typeof raw.legacy_reason_code === 'string') {
    const code = raw.legacy_reason_code.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, STRAT_LIMITS.maxGroundingReasonCodeLen);
    if (code) out.legacy_reason_code = code;
  }
  if (typeof raw.inventory_note === 'string') {
    const note = stripUnsafeControlChars(raw.inventory_note).trim().slice(0, STRAT_LIMITS.maxGroundingInventoryNoteLen);
    if (note) out.inventory_note = note;
  }
  return Object.keys(out).length > 0 ? out : null;
}

export function sanitizeStratTokenInventory(raw) {
  if (raw === null || raw === undefined) return null;
  if (!isPlainObjectSafe(raw)) return null;
  if (findForbiddenPrototypeKeys(raw).length > 0) return null;
  const hasAnyKey = (
    raw.has_smoke !== undefined ||
    raw.has_flash !== undefined ||
    raw.has_molotov !== undefined ||
    raw.has_he !== undefined
  );
  if (!hasAnyKey) return null;
  const hasSmoke = Boolean(raw.has_smoke);
  const flashNum = typeof raw.has_flash === 'number' && Number.isFinite(raw.has_flash)
    ? Math.max(0, Math.min(4, Math.round(raw.has_flash)))
    : (raw.has_flash === true ? 1 : 0);
  const hasMolotov = Boolean(raw.has_molotov);
  const hasHe = Boolean(raw.has_he);
  const out = {
    has_smoke: hasSmoke,
    has_flash: flashNum,
    has_molotov: hasMolotov,
    has_he: hasHe,
  };
  if (raw.has_defuser === true || raw.has_defuser === false || raw.has_defuser === null) {
    out.has_defuser = raw.has_defuser;
  }
  if (raw.is_bomb_carrier === true || raw.is_bomb_carrier === false || raw.is_bomb_carrier === null) {
    out.is_bomb_carrier = raw.is_bomb_carrier;
  }
  const gc = raw.grenade_count;
  out.grenade_count = (typeof gc === 'number' && Number.isInteger(gc) && gc >= 0 && gc <= 8)
    ? gc
    : Math.min(8, (hasSmoke ? 1 : 0) + flashNum + (hasMolotov ? 1 : 0) + (hasHe ? 1 : 0));
  if (typeof raw.source === 'string' && TOKEN_INV_SOURCE_SET.has(raw.source)) {
    out.source = raw.source;
  }
  return out;
}

export const DEFAULT_STRAT_LAYER_VISIBILITY = Object.freeze({
  actual: true,
  suggested: true,
  utility: true,
  sightlines: true,
  timing: true,
});

export function detectStratSchemaVersion(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return 'unknown';
  if (doc.schema_version === STRAT_SCHEMA_V2_VERSION) return 'v2';
  if (doc.schemaVersion === 1) return 'v1_board';
  if (doc.version === 1 && doc.source === 'personal') return 'v1_personal';
  if (doc.version === 1 && doc.source === 'club') return 'v1_club';
  return 'unknown';
}

export function findForbiddenPrototypeKeys(value, loc = '$', seen = new Set()) {
  if (!value || typeof value !== 'object') return [];
  if (seen.has(value)) return [];
  seen.add(value);
  const found = [];
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      found.push(...findForbiddenPrototypeKeys(value[i], `${loc}[${i}]`, seen));
    }
    return found;
  }
  for (const key of Object.getOwnPropertyNames(value)) {
    if (FORBIDDEN_KEYS.has(key)) {
      found.push(`${loc}.${key}`);
      continue;
    }
    found.push(...findForbiddenPrototypeKeys(value[key], `${loc}.${key}`, seen));
  }
  return found;
}

export function isMultiLevelStratSlug(slug) {
  return MULTI_LEVEL_SET.has(String(slug || '').trim().toLowerCase());
}

export function createEmptyStratLayersV2() {
  return {
    actual: [],
    suggested: [],
    utility: [],
    sightlines: [],
    timing: [],
  };
}

export function validateStratSemanticInvariants(doc) {
  const errs = [];
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    return ['strat document must be a plain object'];
  }

  const protoHits = findForbiddenPrototypeKeys(doc);
  if (protoHits.length > 0) {
    errs.push(`forbidden prototype key(s): ${protoHits.join(', ')}`);
  }

  const kind = detectStratSchemaVersion(doc);
  if (kind === 'unknown') {
    errs.push('unrecognized strat schema version (expected v2 "2.0.0" or supported v1 format)');
    return errs;
  }

  if (doc.slug && doc.map && doc.map !== `de_${doc.slug}`) {
    errs.push(`map "${doc.map}" must match "de_${doc.slug}"`);
  }

  const multi = isMultiLevelStratSlug(doc.slug);
  if (!multi && doc.level === 'lower') {
    errs.push(`single-level map "${doc.slug}" cannot use document level "lower"`);
  }

  let byteSize = 0;
  try {
    byteSize = Buffer.byteLength(JSON.stringify(doc), 'utf8');
  } catch {
    errs.push('strat document is not JSON-serializable');
    return errs;
  }
  if (byteSize > STRAT_LIMITS.maxBytes) {
    errs.push(`strat document size ${byteSize} bytes exceeds limit ${STRAT_LIMITS.maxBytes}`);
  }

  const validateItemList = (items, section, seenIds, checkGlobal) => {
    const localIds = new Set();
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      if (!it || typeof it !== 'object') continue;
      if (it.id) {
        if (localIds.has(it.id)) {
          errs.push(`duplicate element id "${it.id}" in ${section}`);
        }
        localIds.add(it.id);
        if (checkGlobal) {
          if (seenIds.has(it.id)) {
            errs.push(`duplicate element id "${it.id}" across v2 layers (seen again in ${section})`);
          }
          seenIds.add(it.id);
        }
      }
      if (!multi && it.level === 'lower') {
        errs.push(`single-level map "${doc.slug}" element "${it.id || i}" in ${section} cannot use level "lower"`);
      }
      if (it.kind === 'token') {
        if (typeof it.label === 'string') {
          const expectedSide = it.label.startsWith('CT') ? 'CT' : 'T';
          if (it.side !== expectedSide) {
            errs.push(`token "${it.label}" in ${section} must have side "${expectedSide}", got "${it.side}"`);
          }
        }
        if (it.actor_id !== undefined && (typeof it.actor_id !== 'string' || it.actor_id.length < 1 || it.actor_id.length > STRAT_LIMITS.maxActorIdLen)) {
          errs.push(`token "${it.id || i}" in ${section} has invalid actor_id (string 1..${STRAT_LIMITS.maxActorIdLen} chars)`);
        }
        if (it.display_name !== undefined && (typeof it.display_name !== 'string' || it.display_name.length > STRAT_LIMITS.maxDisplayNameLen)) {
          errs.push(`token "${it.id || i}" in ${section} has invalid display_name (string <= ${STRAT_LIMITS.maxDisplayNameLen} chars)`);
        }
        if (it.role_tag !== undefined && (typeof it.role_tag !== 'string' || !TOKEN_ROLE_TAG_SET.has(it.role_tag))) {
          errs.push(`token "${it.id || i}" in ${section} has invalid role_tag "${String(it.role_tag)}"`);
        }
        if (it.inventory !== undefined && it.inventory !== null) {
          if (!isPlainObjectSafe(it.inventory)) {
            errs.push(`token "${it.id || i}" in ${section} inventory must be null or a plain object`);
          } else {
            for (const k of Object.getOwnPropertyNames(it.inventory)) {
              if (!TOKEN_INV_KEYS.has(k)) {
                errs.push(`token "${it.id || i}" in ${section} inventory contains unknown field "${k}"`);
              }
            }
          }
        }
      }
      if (it.step_order !== undefined) {
        if (
          typeof it.step_order !== 'number'
          || !Number.isInteger(it.step_order)
          || it.step_order < 1
          || it.step_order > STRAT_LIMITS.maxStepOrder
        ) {
          errs.push(`element "${it.id || i}" in ${section} has invalid step_order (must be integer 1..${STRAT_LIMITS.maxStepOrder})`);
        }
      }
      if (it.reason !== undefined) {
        if (typeof it.reason !== 'string' || it.reason.length > STRAT_LIMITS.maxReasonLen) {
          errs.push(`element "${it.id || i}" in ${section} has invalid reason (string <= ${STRAT_LIMITS.maxReasonLen} chars)`);
        }
      }
      if (it.callout_anchor !== undefined) {
        if (typeof it.callout_anchor !== 'string' || it.callout_anchor.length > STRAT_LIMITS.maxCalloutAnchorLen) {
          errs.push(`element "${it.id || i}" in ${section} has invalid callout_anchor (string <= ${STRAT_LIMITS.maxCalloutAnchorLen} chars)`);
        }
      }
      if (it.kind === 'utility_vector' && it.inventory_check !== undefined) {
        if (typeof it.inventory_check !== 'string' || !INVENTORY_CHECK_SET.has(it.inventory_check)) {
          errs.push(`utility_vector "${it.id || i}" in ${section} has invalid inventory_check "${String(it.inventory_check)}"`);
        }
      }
      if (it.locked !== undefined && typeof it.locked !== 'boolean') {
        errs.push(`element "${it.id || i}" in ${section} has invalid locked flag (expected boolean)`);
      }
      if (it.patch_source !== undefined) {
        if (typeof it.patch_source !== 'string' || !PATCH_SOURCE_SET.has(it.patch_source)) {
          errs.push(`element "${it.id || i}" in ${section} has invalid patch_source "${String(it.patch_source)}"`);
        }
      }
    }
  };

  if (kind === 'v2') {
    if (doc.scope === 'solo' && doc.author !== undefined) {
      errs.push('scope "solo" must not include club "author" metadata');
    }

    if (doc.coaching_summary !== undefined) {
      if (!isPlainObjectSafe(doc.coaching_summary)) {
        errs.push('coaching_summary must be a plain object');
      } else {
        for (const k of Object.getOwnPropertyNames(doc.coaching_summary)) {
          if (!COACHING_SUMMARY_KEYS.has(k)) {
            errs.push(`coaching_summary contains unknown field "${k}"`);
          }
        }
        const cs = doc.coaching_summary;
        if (cs.problem_summary !== undefined && (typeof cs.problem_summary !== 'string' || cs.problem_summary.length > STRAT_LIMITS.maxProblemSummaryLen)) {
          errs.push(`coaching_summary.problem_summary must be a string <= ${STRAT_LIMITS.maxProblemSummaryLen} chars`);
        }
        if (cs.correction_summary !== undefined && (typeof cs.correction_summary !== 'string' || cs.correction_summary.length > STRAT_LIMITS.maxCorrectionSummaryLen)) {
          errs.push(`coaching_summary.correction_summary must be a string <= ${STRAT_LIMITS.maxCorrectionSummaryLen} chars`);
        }
        if (cs.expected_outcome !== undefined && (typeof cs.expected_outcome !== 'string' || cs.expected_outcome.length > STRAT_LIMITS.maxExpectedOutcomeLen)) {
          errs.push(`coaching_summary.expected_outcome must be a string <= ${STRAT_LIMITS.maxExpectedOutcomeLen} chars`);
        }
        if (cs.thinking_summary !== undefined && (typeof cs.thinking_summary !== 'string' || cs.thinking_summary.length > STRAT_LIMITS.maxThinkingSummaryLen)) {
          errs.push(`coaching_summary.thinking_summary must be a string <= ${STRAT_LIMITS.maxThinkingSummaryLen} chars`);
        }
        if (cs.model_used !== undefined && (typeof cs.model_used !== 'string' || cs.model_used.length > STRAT_LIMITS.maxModelUsedLen)) {
          errs.push(`coaching_summary.model_used must be a string <= ${STRAT_LIMITS.maxModelUsedLen} chars`);
        }
        if (cs.grounding_mode !== undefined && (typeof cs.grounding_mode !== 'string' || !GROUNDING_MODE_SET.has(cs.grounding_mode))) {
          errs.push(`coaching_summary.grounding_mode "${String(cs.grounding_mode)}" is invalid`);
        }
        if (cs.inventory_check !== undefined && (typeof cs.inventory_check !== 'string' || !INVENTORY_CHECK_SET.has(cs.inventory_check))) {
          errs.push(`coaching_summary.inventory_check "${String(cs.inventory_check)}" is invalid`);
        }
        if (cs.confidence !== undefined && (typeof cs.confidence !== 'string' || !CONFIDENCE_LEVEL_SET.has(cs.confidence))) {
          errs.push(`coaching_summary.confidence "${String(cs.confidence)}" is invalid`);
        }
        if (cs.steps !== undefined) {
          if (!Array.isArray(cs.steps) || cs.steps.length > 12) {
            errs.push('coaching_summary.steps must be an array <= 12 items');
          } else {
            for (let si = 0; si < cs.steps.length; si += 1) {
              const st = cs.steps[si];
              if (!isPlainObjectSafe(st)) {
                errs.push(`coaching_summary.steps[${si}] must be a plain object`);
                continue;
              }
              for (const sk of Object.getOwnPropertyNames(st)) {
                if (!COACHING_STEP_KEYS.has(sk)) {
                  errs.push(`coaching_summary.steps[${si}] contains unknown field "${sk}"`);
                }
              }
              if (!Number.isInteger(st.step_order) || st.step_order < 1 || st.step_order > STRAT_LIMITS.maxStepOrder) {
                errs.push(`coaching_summary.steps[${si}].step_order must be an integer 1..${STRAT_LIMITS.maxStepOrder}`);
              }
              if (typeof st.kind !== 'string' || !COACHING_STEP_KINDS.has(st.kind)) {
                errs.push(`coaching_summary.steps[${si}].kind "${String(st.kind)}" is invalid`);
              }
              if (typeof st.actor_id !== 'string' || !st.actor_id.trim() || st.actor_id.length > 64) {
                errs.push(`coaching_summary.steps[${si}].actor_id must be a non-empty string <= 64 chars`);
              }
              if (typeof st.actor_label !== 'string' || !st.actor_label.trim() || st.actor_label.length > 24) {
                errs.push(`coaching_summary.steps[${si}].actor_label must be a non-empty string <= 24 chars`);
              }
              if (typeof st.display_name !== 'string' || !st.display_name.trim() || st.display_name.length > 32) {
                errs.push(`coaching_summary.steps[${si}].display_name must be a non-empty string <= 32 chars`);
              }
              if (st.side !== undefined && st.side !== 'T' && st.side !== 'CT') {
                errs.push(`coaching_summary.steps[${si}].side must be T or CT`);
              }
              if (st.callout_anchor !== undefined && (typeof st.callout_anchor !== 'string' || st.callout_anchor.length > STRAT_LIMITS.maxCalloutAnchorLen)) {
                errs.push(`coaching_summary.steps[${si}].callout_anchor invalid`);
              }
              if (st.distance_m !== undefined && (typeof st.distance_m !== 'number' || !Number.isFinite(st.distance_m) || st.distance_m < 0 || st.distance_m > 200)) {
                errs.push(`coaching_summary.steps[${si}].distance_m invalid`);
              }
              if (st.walkable_path_m !== undefined && (typeof st.walkable_path_m !== 'number' || !Number.isFinite(st.walkable_path_m) || st.walkable_path_m < 0 || st.walkable_path_m > 300)) {
                errs.push(`coaching_summary.steps[${si}].walkable_path_m invalid`);
              }
              if (st.travel_sec !== undefined && (typeof st.travel_sec !== 'number' || !Number.isFinite(st.travel_sec) || st.travel_sec < 0 || st.travel_sec > 60)) {
                errs.push(`coaching_summary.steps[${si}].travel_sec invalid`);
              }
              if (st.reason !== undefined && (typeof st.reason !== 'string' || st.reason.length > STRAT_LIMITS.maxReasonLen)) {
                errs.push(`coaching_summary.steps[${si}].reason invalid`);
              }
            }
          }
        }
      }
    }

    if (doc.grounding_report !== undefined) {
      if (!isPlainObjectSafe(doc.grounding_report)) {
        errs.push('grounding_report must be a plain object');
      } else {
        for (const k of Object.getOwnPropertyNames(doc.grounding_report)) {
          if (!GROUNDING_REPORT_KEYS.has(k)) {
            errs.push(`grounding_report contains unknown field "${k}"`);
          }
        }
        const gr = doc.grounding_report;
        for (const countKey of ['snapped_count', 'rejected_count', 'astar_routed_count']) {
          if (gr[countKey] !== undefined) {
            if (typeof gr[countKey] !== 'number' || !Number.isInteger(gr[countKey]) || gr[countKey] < 0 || gr[countKey] > STRAT_LIMITS.maxGroundingCount) {
              errs.push(`grounding_report.${countKey} must be an integer 0..${STRAT_LIMITS.maxGroundingCount}`);
            }
          }
        }
        if (gr.warnings !== undefined) {
          if (!Array.isArray(gr.warnings) || gr.warnings.length > STRAT_LIMITS.maxGroundingWarnings) {
            errs.push(`grounding_report.warnings must be an array with <= ${STRAT_LIMITS.maxGroundingWarnings} items`);
          } else {
            for (let i = 0; i < gr.warnings.length; i += 1) {
              const w = gr.warnings[i];
              if (typeof w !== 'string' || w.length < 1 || w.length > STRAT_LIMITS.maxGroundingWarningLen) {
                errs.push(`grounding_report.warnings[${i}] must be a non-empty string <= ${STRAT_LIMITS.maxGroundingWarningLen} chars`);
              }
            }
          }
        }
        if (gr.frame_source !== undefined && (typeof gr.frame_source !== 'string' || !FRAME_SOURCE_SET.has(gr.frame_source))) {
          errs.push(`grounding_report.frame_source "${String(gr.frame_source)}" is invalid`);
        }
        if (gr.inventory_scope !== undefined && (typeof gr.inventory_scope !== 'string' || !INVENTORY_SCOPE_SET.has(gr.inventory_scope))) {
          errs.push(`grounding_report.inventory_scope "${String(gr.inventory_scope)}" is invalid`);
        }
        if (gr.legacy_reason_code !== undefined) {
          if (typeof gr.legacy_reason_code !== 'string' || gr.legacy_reason_code.length < 1 || gr.legacy_reason_code.length > STRAT_LIMITS.maxGroundingReasonCodeLen) {
            errs.push(`grounding_report.legacy_reason_code must be a non-empty string <= ${STRAT_LIMITS.maxGroundingReasonCodeLen} chars`);
          }
        }
        if (gr.inventory_note !== undefined) {
          if (typeof gr.inventory_note !== 'string' || gr.inventory_note.length < 1 || gr.inventory_note.length > STRAT_LIMITS.maxGroundingInventoryNoteLen) {
            errs.push(`grounding_report.inventory_note must be a non-empty string <= ${STRAT_LIMITS.maxGroundingInventoryNoteLen} chars`);
          }
        }
      }
    }

    const layers = doc.layers && typeof doc.layers === 'object' ? doc.layers : {};
    const allIds = new Set();
    let totalCount = 0;
    for (const layerKey of STRAT_LAYER_KEYS) {
      const arr = Array.isArray(layers[layerKey]) ? layers[layerKey] : [];
      totalCount += arr.length;
      validateItemList(arr, `layers.${layerKey}`, allIds, true);
    }
    if (totalCount > STRAT_LIMITS.maxTotalElements) {
      errs.push(`total v2 element count ${totalCount} exceeds max ${STRAT_LIMITS.maxTotalElements}`);
    }

    const timingItems = Array.isArray(layers.timing) ? layers.timing : [];
    for (const tm of timingItems) {
      if (tm?.target_item_id && !allIds.has(tm.target_item_id)) {
        errs.push(`timing_marker "${tm.id}" references missing target_item_id "${tm.target_item_id}"`);
      }
    }
    return errs;
  }

  // Backward-compatible v1 semantic checks
  const items = Array.isArray(doc.items) ? doc.items : [];
  validateItemList(items, 'items', new Set(), false);
  if (kind === 'v1_board' && Array.isArray(doc.beforeItems)) {
    validateItemList(doc.beforeItems, 'beforeItems', new Set(), false);
  }
  return errs;
}
