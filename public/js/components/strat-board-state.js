/* MatchMind CS2 — UI-Independent Strat Board v2 State & v1->v2 Converter
 * Zero DOM dependencies (v6.0 Phase 5 · Action 5.1.3).
 *
 * Provides:
 *   - Canonical v2 schema constants matching /demo-extractor/data/strat_board/strat.schema.v2.json
 *   - Pure v1 -> v2 converter across all 3 legacy shapes (board, personal Drive, club Sheets)
 *   - Deep-cloned immutable snapshots for Undo/Redo across all 5 layers
 *     (actual, suggested, utility, sightlines, timing)
 *   - Headless layer visibility toggles isolated from Undo/Redo history
 */
import { normalizeMapSlug } from '../core/maps-meta.js';

export const STRAT_SCHEMA_V2_VERSION = '2.0.0';
export const STRAT_CANVAS_MIN = 0;
export const STRAT_CANVAS_MAX = 1024;
export const STRAT_MAX_HISTORY = 50;

export const STRAT_LAYER_KEYS = Object.freeze([
  'actual',
  'suggested',
  'utility',
  'sightlines',
  'timing',
]);

export const DEFAULT_LAYER_VISIBILITY = Object.freeze({
  actual: true,
  suggested: true,
  utility: true,
  sightlines: true,
  timing: true,
});

export const STRAT_COMPARE_MODES_V2 = Object.freeze(['overlay', 'before', 'after']);
export const STRAT_TIMING_PHASES = Object.freeze(['phase_1', 'phase_2', 'phase_3']);
export const STRAT_PHASE_DEFAULT_OFFSETS_SEC = Object.freeze({
  phase_1: 0,
  phase_2: 3,
  phase_3: 6,
});
export const STRAT_CLUB_ROLES = Object.freeze(['entry', 'support', 'awp', 'igl', 'lurk']);
export const STRAT_TOKEN_ROSTER_V2 = Object.freeze([
  'T1', 'T2', 'T3', 'T4', 'T5',
  'CT1', 'CT2', 'CT3', 'CT4', 'CT5',
]);
export const STRAT_MULTI_LEVEL_SLUGS = Object.freeze(['nuke', 'vertigo', 'train']);
export const STRAT_MISTAKE_CODES_V2 = Object.freeze([
  'CAUGHT_WITH_UTILITY',
  'FATAL_TEAM_FLASH',
  'UNTRADED_EARLY_DEATH',
  'WASTED_UTILITY_CLUSTER',
  'TEAM_DAMAGE_EXCESS',
  'EXPOSED_BOMB_PLANT',
  'LATE_RETAKE_NO_TIME',
  'REPEATED_ZONE_DEATH',
]);
export const STRAT_SOURCE_PAGES_V2 = Object.freeze([
  'replay_2d',
  'coach',
  'matches',
  'mistakes',
  'dashboard',
  'radar_overview',
]);

export const STRAT_LIMITS = Object.freeze({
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
  maxAiElements: 18,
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
});

const FORBIDDEN_STRAT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MULTI_LEVEL_SET = new Set(STRAT_MULTI_LEVEL_SLUGS);
const MISTAKE_CODES_SET = new Set(STRAT_MISTAKE_CODES_V2);
const SOURCE_PAGES_SET = new Set(STRAT_SOURCE_PAGES_V2);
const ROLES_SET = new Set(STRAT_CLUB_ROLES);
const PHASES_SET = new Set(STRAT_TIMING_PHASES);
const GRENADE_VEC_TYPES = new Set(['smoke', 'flash', 'molotov', 'he', 'decoy']);
const THROW_STYLES = new Set(['stand', 'jumpthrow', 'runthrow', 'crouch', 'popflash']);
const BOMB_STATES = new Set(['dropped', 'planted', 'carried']);
const GROUNDING_MODES_SET = new Set(['demo_snapshot', 'callout_anchored', 'schematic']);
const INVENTORY_CHECK_SET = new Set(['verified', 'partial', 'template_requires_buy', 'unverified']);
const CONFIDENCE_LEVELS_SET = new Set(['high', 'medium', 'low']);
export const STRAT_TOKEN_ROLE_TAGS_V2 = Object.freeze([
  'victim',
  'killer',
  'trade_candidate',
  'involved_ally',
  'involved_enemy',
  'focus',
]);
const TOKEN_ROLE_TAGS_SET_V2 = new Set(STRAT_TOKEN_ROLE_TAGS_V2);
const TOKEN_INV_SOURCES_SET_V2 = new Set(['snapshot', 'kill_snapshot', 'event_death_inventory']);
const PATCH_SOURCES_SET_V2 = new Set(['frozen_before', 'ai_delta', 'user']);
const AI_PATCH_STATUSES_SET_V2 = new Set(['applied', 'partial', 'rejected', 'unavailable']);
const DELTA_STRATEGY_CHOICES_SET_V2 = new Set([
  'prevent_victim_death',
  'improve_trader_path',
  'combined_friendly_fix',
  'general_friendly_fix',
]);

function sanitizeTokenInventoryV2(raw) {
  if (raw === null) return null;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const hasAny = (
    raw.has_smoke !== undefined ||
    raw.has_flash !== undefined ||
    raw.has_molotov !== undefined ||
    raw.has_he !== undefined
  );
  if (!hasAny) return undefined;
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
  const gc = Number(raw.grenade_count);
  out.grenade_count = Number.isInteger(gc) && gc >= 0 && gc <= 8
    ? gc
    : Math.min(8, (hasSmoke ? 1 : 0) + flashNum + (hasMolotov ? 1 : 0) + (hasHe ? 1 : 0));
  if (typeof raw.source === 'string' && TOKEN_INV_SOURCES_SET_V2.has(raw.source)) {
    out.source = raw.source;
  }
  return out;
}

function cleanText(raw, maxLen = 100) {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function makeFallbackId(prefix = 'el') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function safeId(raw, prefix = 'el', maxLen = 64) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^A-Za-z0-9_.:-]/g, '_')
    .replace(/^[^A-Za-z0-9]+/, '');
  if (!cleaned) return makeFallbackId(prefix).slice(0, maxLen);
  return cleaned.slice(0, maxLen);
}

function clampV2Coord(val, fallback = 512) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(STRAT_CANVAS_MIN, Math.min(STRAT_CANVAS_MAX, Math.round(n * 10) / 10));
}

function clampRange(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n * 100) / 100));
}

export function hasForbiddenStratKey(value, seen = new Set()) {
  if (!value || typeof value !== 'object') return false;
  if (seen.has(value)) return false;
  seen.add(value);
  if (Array.isArray(value)) {
    return value.some((item) => hasForbiddenStratKey(item, seen));
  }
  for (const key of Object.getOwnPropertyNames(value)) {
    if (FORBIDDEN_STRAT_KEYS.has(key)) return true;
    if (hasForbiddenStratKey(value[key], seen)) return true;
  }
  return false;
}

export function validateStratCoordinate(val, field = 'coord') {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    return { ok: false, errorCode: 'INVALID_COORDINATE', reason: `${field} must be a finite number` };
  }
  if (val < STRAT_CANVAS_MIN || val > STRAT_CANVAS_MAX) {
    return {
      ok: false,
      errorCode: 'INVALID_COORDINATE',
      reason: `${field} must be within [${STRAT_CANVAS_MIN}..${STRAT_CANVAS_MAX}]`,
    };
  }
  return { ok: true, value: val };
}

export function isMultiLevelMapSlug(slug) {
  return MULTI_LEVEL_SET.has(normalizeMapSlug(slug || 'mirage', { fallback: 'mirage' }));
}

export function createEmptyStratLayers() {
  return {
    actual: [],
    suggested: [],
    utility: [],
    sightlines: [],
    timing: [],
  };
}

export function normalizeLayerVisibility(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return {
    actual: src.actual === undefined ? true : Boolean(src.actual),
    suggested: src.suggested === undefined ? true : Boolean(src.suggested),
    utility: src.utility === undefined ? true : Boolean(src.utility),
    sightlines: src.sightlines === undefined ? true : Boolean(src.sightlines),
    timing: src.timing === undefined ? true : Boolean(src.timing),
  };
}

export function applyCompareModeToVisibility(mode, currentVisibility = DEFAULT_LAYER_VISIBILITY) {
  const vis = normalizeLayerVisibility(currentVisibility);
  const normMode = String(mode || '').trim().toLowerCase();
  if (normMode === 'before') {
    return { ...vis, actual: true, suggested: false };
  }
  if (normMode === 'after') {
    return { ...vis, actual: false, suggested: true };
  }
  if (normMode === 'overlay') {
    return { ...vis, actual: true, suggested: true };
  }
  return vis;
}

export function deriveCompareModeFromVisibility(visibility, hasBefore = true) {
  if (!hasBefore) return 'after';
  const vis = normalizeLayerVisibility(visibility);
  if (vis.actual && !vis.suggested) return 'before';
  if (!vis.actual && vis.suggested) return 'after';
  return 'overlay';
}

export function cycleCompareMode(currentMode) {
  const normMode = String(currentMode || '').trim().toLowerCase();
  const idx = STRAT_COMPARE_MODES_V2.indexOf(normMode);
  const nextIdx = idx < 0 ? 1 : (idx + 1) % STRAT_COMPARE_MODES_V2.length;
  return STRAT_COMPARE_MODES_V2[nextIdx];
}

export function detectStratVersion(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'unknown';
  if (raw.schema_version === STRAT_SCHEMA_V2_VERSION) return 'v2';
  if (raw.schemaVersion === 1) return 'v1_board';
  if (raw.version === 1 && raw.source === 'personal') return 'v1_personal';
  if (raw.version === 1 && raw.source === 'club') return 'v1_club';
  return 'unknown';
}

export function normalizeSourceContextV2(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  const sp = cleanText(raw.source_page || raw.sourcePage || '', 32);
  if (SOURCE_PAGES_SET.has(sp)) out.source_page = sp;

  const matchId = cleanText(raw.matchId || '', 128).replace(/[^A-Za-z0-9_.:@-]/g, '');
  if (matchId) out.matchId = matchId;

  if (raw.roundNumber !== undefined && raw.roundNumber !== null && raw.roundNumber !== '') {
    const rn = Number(raw.roundNumber);
    if (Number.isFinite(rn)) out.roundNumber = Math.max(1, Math.min(60, Math.round(rn)));
  }
  if (raw.tick !== undefined && raw.tick !== null && raw.tick !== '') {
    const tk = Number(raw.tick);
    if (Number.isFinite(tk)) out.tick = Math.max(0, Math.min(2000000, Math.round(tk)));
  }
  if (raw.sec !== undefined && raw.sec !== null && raw.sec !== '') {
    const sc = Number(raw.sec);
    if (Number.isFinite(sc)) out.sec = Math.max(0, Math.min(180, Math.round(sc * 10) / 10));
  }
  const mistakeCode = cleanText(raw.mistakeCode || '', 48).toUpperCase();
  if (MISTAKE_CODES_SET.has(mistakeCode)) out.mistakeCode = mistakeCode;

  const cmId = cleanText(raw.criticalMomentId || '', 96).replace(/[^A-Za-z0-9_.:-]/g, '');
  if (cmId) out.criticalMomentId = cmId;

  const focusPlayerId = cleanText(raw.focusPlayerId || '', 80);
  if (focusPlayerId) out.focusPlayerId = focusPlayerId;

  const callout = cleanText(raw.callout || '', 60);
  if (callout) out.callout = callout;

  const teamSide = String(raw.teamSide || '').trim().toUpperCase();
  if (teamSide === 'T' || teamSide === 'CT') out.teamSide = teamSide;

  return Object.keys(out).length ? out : null;
}

const COACHING_STEP_KINDS_SET = new Set([
  'move_player',
  'throw_utility',
  'hold_angle',
  'place_marker',
]);

function attachV2MetaFields(target, raw) {
  if (!target || !raw || typeof raw !== 'object') return target;
  if (raw.step_order !== undefined && raw.step_order !== null && raw.step_order !== '') {
    const so = Number(raw.step_order);
    if (Number.isInteger(so) && so >= 1 && so <= STRAT_LIMITS.maxStepOrder) {
      target.step_order = so;
    }
  }
  if (typeof raw.reason === 'string') {
    const reason = cleanText(raw.reason, STRAT_LIMITS.maxReasonLen);
    if (reason) target.reason = reason;
  }
  if (typeof raw.callout_anchor === 'string') {
    const anchor = cleanText(raw.callout_anchor, STRAT_LIMITS.maxCalloutAnchorLen);
    if (anchor) target.callout_anchor = anchor;
  }
  if (!target.actor_id && typeof raw.actor_id === 'string') {
    const aid = cleanText(raw.actor_id, 64);
    if (aid) target.actor_id = aid;
  }
  if (!target.actor_label && typeof raw.actor_label === 'string') {
    const al = cleanText(raw.actor_label, 24);
    if (al) target.actor_label = al;
  }
  if (!target.display_name && typeof raw.display_name === 'string') {
    const dn = cleanText(raw.display_name, 32);
    if (dn) target.display_name = dn;
  }
  if (!target.side) {
    const s = String(raw.side || '').trim().toUpperCase();
    if (s === 'T' || s === 'CT') target.side = s;
  }
  if (!target.role_tag && typeof raw.role_tag === 'string' && TOKEN_ROLE_TAGS_SET_V2.has(raw.role_tag)) {
    target.role_tag = raw.role_tag;
  }
  if (typeof raw.locked === 'boolean') {
    target.locked = raw.locked;
  }
  if (typeof raw.patch_source === 'string' && PATCH_SOURCES_SET_V2.has(raw.patch_source)) {
    target.patch_source = raw.patch_source;
  }
  if (typeof raw.distance_m === 'number' && Number.isFinite(raw.distance_m) && raw.distance_m >= 0 && raw.distance_m <= 200) {
    target.distance_m = Math.round(raw.distance_m * 10) / 10;
  }
  if (typeof raw.walkable_path_m === 'number' && Number.isFinite(raw.walkable_path_m) && raw.walkable_path_m >= 0 && raw.walkable_path_m <= 300) {
    target.walkable_path_m = Math.round(raw.walkable_path_m * 10) / 10;
  }
  if (typeof raw.travel_sec === 'number' && Number.isFinite(raw.travel_sec) && raw.travel_sec >= 0 && raw.travel_sec <= 60) {
    target.travel_sec = Math.round(raw.travel_sec * 100) / 100;
  }
  return target;
}

function sanitizeCoachingStepV2(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (hasForbiddenStratKey(raw)) return null;
  const stepOrder = Number(raw.step_order);
  if (!Number.isInteger(stepOrder) || stepOrder < 1 || stepOrder > STRAT_LIMITS.maxStepOrder) return null;
  const kind = typeof raw.kind === 'string' ? raw.kind.trim().toLowerCase() : '';
  if (!COACHING_STEP_KINDS_SET.has(kind)) return null;
  const actorId = cleanText(raw.actor_id || '', 64);
  const displayName = cleanText(raw.display_name || '', 32);
  const actorLabel = cleanText(raw.actor_label || '', 24) || displayName;
  if (!actorId || !actorLabel || !displayName) return null;
  const step = {
    step_order: stepOrder,
    kind,
    actor_id: actorId,
    actor_label: actorLabel,
    display_name: displayName,
  };
  const roleTagRaw = typeof raw.role_tag === 'string' ? raw.role_tag.trim().toLowerCase() : '';
  if (roleTagRaw && TOKEN_ROLE_TAGS_SET_V2.has(roleTagRaw)) step.role_tag = roleTagRaw;
  const side = String(raw.side || '').trim().toUpperCase();
  if (side === 'T' || side === 'CT') step.side = side;
  if (typeof raw.callout_anchor === 'string') {
    const ca = cleanText(raw.callout_anchor, STRAT_LIMITS.maxCalloutAnchorLen);
    if (ca) step.callout_anchor = ca;
  }
  if (typeof raw.distance_m === 'number' && Number.isFinite(raw.distance_m) && raw.distance_m >= 0 && raw.distance_m <= 200) {
    step.distance_m = Math.round(raw.distance_m * 10) / 10;
  }
  if (typeof raw.walkable_path_m === 'number' && Number.isFinite(raw.walkable_path_m) && raw.walkable_path_m >= 0 && raw.walkable_path_m <= 300) {
    step.walkable_path_m = Math.round(raw.walkable_path_m * 10) / 10;
  }
  if (typeof raw.travel_sec === 'number' && Number.isFinite(raw.travel_sec) && raw.travel_sec >= 0 && raw.travel_sec <= 60) {
    step.travel_sec = Math.round(raw.travel_sec * 100) / 100;
  }
  if (typeof raw.reason === 'string') {
    const r = cleanText(raw.reason, STRAT_LIMITS.maxReasonLen);
    if (r) step.reason = r;
  }
  return step;
}

export function sanitizeCoachingSummaryV2(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (hasForbiddenStratKey(raw)) return null;
  const out = {};
  if (typeof raw.problem_summary === 'string') {
    const s = cleanText(raw.problem_summary, STRAT_LIMITS.maxProblemSummaryLen);
    if (s) out.problem_summary = s;
  }
  if (typeof raw.correction_summary === 'string') {
    const s = cleanText(raw.correction_summary, STRAT_LIMITS.maxCorrectionSummaryLen);
    if (s) out.correction_summary = s;
  }
  if (typeof raw.expected_outcome === 'string') {
    const s = cleanText(raw.expected_outcome, STRAT_LIMITS.maxExpectedOutcomeLen);
    if (s) out.expected_outcome = s;
  }
  if (typeof raw.thinking_summary === 'string') {
    const s = cleanText(raw.thinking_summary, STRAT_LIMITS.maxThinkingSummaryLen);
    if (s) out.thinking_summary = s;
  }
  if (typeof raw.model_used === 'string') {
    const s = cleanText(raw.model_used, STRAT_LIMITS.maxModelUsedLen);
    if (s) out.model_used = s;
  }
  const groundingMode = typeof raw.grounding_mode === 'string' ? raw.grounding_mode.trim().toLowerCase() : '';
  if (GROUNDING_MODES_SET.has(groundingMode)) out.grounding_mode = groundingMode;
  const invCheck = typeof raw.inventory_check === 'string' ? raw.inventory_check.trim().toLowerCase() : '';
  if (INVENTORY_CHECK_SET.has(invCheck)) out.inventory_check = invCheck;
  const conf = typeof raw.confidence === 'string' ? raw.confidence.trim().toLowerCase() : '';
  if (CONFIDENCE_LEVELS_SET.has(conf)) out.confidence = conf;
  if (Array.isArray(raw.steps)) {
    const steps = [];
    for (let i = 0; i < raw.steps.length && steps.length < 12; i += 1) {
      const cleanStep = sanitizeCoachingStepV2(raw.steps[i]);
      if (cleanStep) steps.push(cleanStep);
    }
    if (steps.length) out.steps = steps;
  }
  return Object.keys(out).length ? out : null;
}

export function sanitizeGroundingReportV2(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (hasForbiddenStratKey(raw)) return null;
  const out = {};
  for (const key of ['snapped_count', 'rejected_count', 'astar_routed_count']) {
    const n = raw[key];
    if (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= STRAT_LIMITS.maxGroundingCount) {
      out[key] = n;
    }
  }
  if (Array.isArray(raw.warnings)) {
    const warnings = [];
    for (let i = 0; i < raw.warnings.length && warnings.length < STRAT_LIMITS.maxGroundingWarnings; i += 1) {
      if (typeof raw.warnings[i] !== 'string') continue;
      const w = cleanText(raw.warnings[i], STRAT_LIMITS.maxGroundingWarningLen);
      if (w && !warnings.includes(w)) warnings.push(w);
    }
    out.warnings = warnings;
  }
  const validFrameSources = new Set(['incident_frame', 'deep_snapshot', 'event_partial', 'none']);
  if (typeof raw.frame_source === 'string' && validFrameSources.has(raw.frame_source)) {
    out.frame_source = raw.frame_source;
  }
  const validInvScopes = new Set(['all_alive', 'victim_only', 'unavailable']);
  if (typeof raw.inventory_scope === 'string' && validInvScopes.has(raw.inventory_scope)) {
    out.inventory_scope = raw.inventory_scope;
  }
  if (typeof raw.legacy_reason_code === 'string') {
    const code = raw.legacy_reason_code.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 48);
    if (code) out.legacy_reason_code = code;
  }
  if (typeof raw.inventory_note === 'string') {
    const note = cleanText(raw.inventory_note, 220);
    if (note) out.inventory_note = note;
  }
  return Object.keys(out).length ? out : null;
}

export function sanitizeV2BaseElement(raw, { multiLevel = true } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const kind = String(raw.kind || raw.type || '').trim().toLowerCase();
  const level = multiLevel && raw.level === 'lower' ? 'lower' : 'upper';
  const id = safeId(raw.id, kind || 'it', 64);

  if (kind === 'arrow') {
    const pts = (Array.isArray(raw.points) ? raw.points : [])
      .filter((pt) => pt && (Array.isArray(pt) || typeof pt === 'object'))
      .map((pt) => ({
        x: clampV2Coord(Array.isArray(pt) ? pt[0] : pt.x),
        y: clampV2Coord(Array.isArray(pt) ? pt[1] : pt.y),
      }))
      .slice(0, STRAT_LIMITS.maxArrowPoints);
    if (pts.length < 2) return null;
    const color = /^#[0-9a-fA-F]{6}$/.test(String(raw.color || '')) ? String(raw.color) : '#c8f36b';
    const item = { id, kind: 'arrow', points: pts, color, level };
    if (PHASES_SET.has(raw.phase)) item.phase = raw.phase;
    if (raw.offset_sec !== undefined && Number.isFinite(Number(raw.offset_sec))) {
      item.offset_sec = clampRange(raw.offset_sec, 0, 120, 0);
    }
    if (ROLES_SET.has(raw.role)) item.role = raw.role;
    const label = cleanText(raw.label || '', STRAT_LIMITS.maxLabelLen);
    if (label) item.label = label;
    return attachV2MetaFields(item, raw);
  }

  if (kind === 'smoke' || kind === 'flash' || kind === 'molotov' || kind === 'he') {
    const item = {
      id,
      kind,
      x: clampV2Coord(raw.x),
      y: clampV2Coord(raw.y),
      level,
    };
    if (raw.radius !== undefined && Number.isFinite(Number(raw.radius))) {
      item.radius = clampRange(raw.radius, 6, 120, 28);
    }
    if (PHASES_SET.has(raw.phase)) item.phase = raw.phase;
    if (raw.offset_sec !== undefined && Number.isFinite(Number(raw.offset_sec))) {
      item.offset_sec = clampRange(raw.offset_sec, 0, 120, 0);
    }
    const label = cleanText(raw.label || '', STRAT_LIMITS.maxLabelLen);
    if (label) item.label = label;
    return attachV2MetaFields(item, raw);
  }

  if (kind === 'token') {
    const rawLbl = String(raw.label || 'T1').trim().toUpperCase();
    const label = STRAT_TOKEN_ROSTER_V2.includes(rawLbl) ? rawLbl : 'T1';
    const side = label.startsWith('CT') ? 'CT' : 'T';
    const item = {
      id,
      kind: 'token',
      label,
      side,
      x: clampV2Coord(raw.x),
      y: clampV2Coord(raw.y),
      level,
    };
    if (ROLES_SET.has(raw.role)) item.role = raw.role;
    if (raw.yaw_deg !== undefined && Number.isFinite(Number(raw.yaw_deg))) {
      item.yaw_deg = clampRange(raw.yaw_deg, -360, 360, 0);
    }
    const playerLabel = cleanText(raw.player_label || '', 24);
    if (playerLabel) item.player_label = playerLabel;
    if (typeof raw.actor_id === 'string') {
      const aid = cleanText(raw.actor_id, 64);
      if (aid) item.actor_id = aid;
    }
    if (typeof raw.display_name === 'string') {
      const dname = cleanText(raw.display_name, 32);
      if (dname) item.display_name = dname;
    }
    if (typeof raw.role_tag === 'string' && TOKEN_ROLE_TAGS_SET_V2.has(raw.role_tag)) {
      item.role_tag = raw.role_tag;
    }
    if (raw.inventory === null) {
      item.inventory = null;
    } else if (raw.inventory && typeof raw.inventory === 'object' && !Array.isArray(raw.inventory)) {
      const inv = sanitizeTokenInventoryV2(raw.inventory);
      if (inv !== undefined) item.inventory = inv;
    }
    if (typeof raw.is_bomb_carrier === 'boolean') item.is_bomb_carrier = raw.is_bomb_carrier;
    return attachV2MetaFields(item, raw);
  }

  if (kind === 'text') {
    const text = cleanText(raw.text || '', STRAT_LIMITS.maxTextLen);
    if (!text) return null;
    const color = /^#[0-9a-fA-F]{6}$/.test(String(raw.color || '')) ? String(raw.color) : '#edf2f5';
    return {
      id,
      kind: 'text',
      text,
      color,
      x: clampV2Coord(raw.x),
      y: clampV2Coord(raw.y),
      level,
    };
  }

  if (kind === 'bomb') {
    const item = {
      id,
      kind: 'bomb',
      x: clampV2Coord(raw.x),
      y: clampV2Coord(raw.y),
      level,
    };
    if (BOMB_STATES.has(raw.state)) item.state = raw.state;
    return attachV2MetaFields(item, raw);
  }

  return null;
}

export function sanitizeUtilityVectorItem(raw, { multiLevel = true } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const grenade = String(raw.grenade || 'smoke').trim().toLowerCase();
  if (!GRENADE_VEC_TYPES.has(grenade)) return null;
  if (!raw.origin || !raw.landing) return null;
  const level = multiLevel && raw.level === 'lower' ? 'lower' : 'upper';
  const item = {
    id: safeId(raw.id, 'uvec', 64),
    kind: 'utility_vector',
    grenade,
    origin: { x: clampV2Coord(raw.origin.x), y: clampV2Coord(raw.origin.y) },
    landing: { x: clampV2Coord(raw.landing.x), y: clampV2Coord(raw.landing.y) },
    radius: clampRange(raw.radius, 6, 120, grenade === 'smoke' ? 32 : 24),
    level,
  };
  const side = String(raw.side || '').trim().toUpperCase();
  if (side === 'T' || side === 'CT') item.side = side;
  if (PHASES_SET.has(raw.phase)) item.phase = raw.phase;
  if (raw.offset_sec !== undefined && Number.isFinite(Number(raw.offset_sec))) {
    item.offset_sec = clampRange(raw.offset_sec, 0, 120, 0);
  }
  if (THROW_STYLES.has(raw.throw_style)) item.throw_style = raw.throw_style;
  if (typeof raw.inventory_check === 'string' && INVENTORY_CHECK_SET.has(raw.inventory_check)) {
    item.inventory_check = raw.inventory_check;
  }
  const label = cleanText(raw.label || '', STRAT_LIMITS.maxLabelLen);
  if (label) item.label = label;
  return attachV2MetaFields(item, raw);
}

export function sanitizeSightlineConeItem(raw, { multiLevel = true } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!raw.position) return null;
  const level = multiLevel && raw.level === 'lower' ? 'lower' : 'upper';
  const item = {
    id: safeId(raw.id, 'fov', 64),
    kind: 'sightline_cone',
    position: { x: clampV2Coord(raw.position.x), y: clampV2Coord(raw.position.y) },
    angle_deg: clampRange(raw.angle_deg, -360, 360, 0),
    fov_deg: clampRange(raw.fov_deg, 5, 140, 35),
    length_px: clampRange(raw.length_px, 20, 420, 160),
    opacity: clampRange(raw.opacity, 0.05, 0.9, 0.28),
    level,
  };
  const side = String(raw.side || '').trim().toUpperCase();
  if (side === 'T' || side === 'CT') item.side = side;
  if (/^#[0-9a-fA-F]{6}$/.test(String(raw.color || ''))) item.color = String(raw.color);
  const label = cleanText(raw.label || '', STRAT_LIMITS.maxLabelLen);
  if (label) item.label = label;
  return attachV2MetaFields(item, raw);
}

export function sanitizeTimingMarkerItem(raw, { multiLevel = true } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!raw.position) return null;
  const phase = PHASES_SET.has(raw.phase) ? raw.phase : 'phase_1';
  const level = multiLevel && raw.level === 'lower' ? 'lower' : 'upper';
  const label = cleanText(raw.label || '', STRAT_LIMITS.maxLabelLen) || `+${STRAT_PHASE_DEFAULT_OFFSETS_SEC[phase]}s`;
  const item = {
    id: safeId(raw.id, 'tm', 64),
    kind: 'timing_marker',
    phase,
    offset_sec: clampRange(raw.offset_sec, 0, 120, STRAT_PHASE_DEFAULT_OFFSETS_SEC[phase]),
    position: { x: clampV2Coord(raw.position.x), y: clampV2Coord(raw.position.y) },
    level,
    label,
  };
  const side = String(raw.side || '').trim().toUpperCase();
  if (side === 'T' || side === 'CT') item.side = side;
  if (raw.target_item_id) item.target_item_id = safeId(raw.target_item_id, 'it', 64);
  if (ROLES_SET.has(raw.role)) item.role = raw.role;
  return attachV2MetaFields(item, raw);
}

export function computeSightlineConeGeometry(cone = {}) {
  const cx = clampV2Coord(cone.position?.x, 512);
  const cy = clampV2Coord(cone.position?.y, 512);
  const angleDeg = clampRange(cone.angle_deg, -360, 360, 0);
  const fovDeg = clampRange(cone.fov_deg, 5, 140, 38);
  const lengthPx = clampRange(cone.length_px, 20, 420, 170);
  const opacity = clampRange(cone.opacity, 0.05, 0.9, 0.28);
  const half = fovDeg / 2;
  const startRad = ((angleDeg - half) * Math.PI) / 180;
  const endRad = ((angleDeg + half) * Math.PI) / 180;
  const midRad = (angleDeg * Math.PI) / 180;
  const x1 = cx + Math.cos(startRad) * lengthPx;
  const y1 = cy + Math.sin(startRad) * lengthPx;
  const x2 = cx + Math.cos(endRad) * lengthPx;
  const y2 = cy + Math.sin(endRad) * lengthPx;
  const tipX = cx + Math.cos(midRad) * lengthPx;
  const tipY = cy + Math.sin(midRad) * lengthPx;
  const color = /^#[0-9a-fA-F]{6}$/.test(String(cone.color || ''))
    ? String(cone.color)
    : cone.side === 'CT'
      ? '#38bdf8'
      : '#f59e0b';
  const largeArc = fovDeg > 180 ? 1 : 0;
  const d = `M${cx.toFixed(1)},${cy.toFixed(1)} L${x1.toFixed(1)},${y1.toFixed(1)} A${lengthPx.toFixed(1)},${lengthPx.toFixed(1)} 0 ${largeArc},1 ${x2.toFixed(1)},${y2.toFixed(1)} Z`;
  return { cx, cy, startRad, endRad, midRad, x1, y1, x2, y2, tipX, tipY, lengthPx, fovDeg, angleDeg, opacity, color, largeArc, d };
}

export function computeConeAngleAndLength(origin, targetPt, fallbackLength = 170) {
  const dx = Number(targetPt?.x ?? 0) - Number(origin?.x ?? 0);
  const dy = Number(targetPt?.y ?? 0) - Number(origin?.y ?? 0);
  const dist = Math.hypot(dx, dy);
  if (dist < 10) {
    return { angle_deg: -90, length_px: clampRange(fallbackLength, 20, 420, 170) };
  }
  const angleDeg = Math.round((Math.atan2(dy, dx) * 180) / Math.PI);
  const lengthPx = Math.max(20, Math.min(420, Math.round(dist)));
  return { angle_deg: angleDeg, length_px: lengthPx };
}

export function findSightlineAtPoint(sightlines = [], px, py, levelFilter = 'upper', hitRadius = 22) {
  if (!Array.isArray(sightlines)) return null;
  for (let i = sightlines.length - 1; i >= 0; i -= 1) {
    const s = sightlines[i];
    if (!s || (s.level && s.level !== levelFilter)) continue;
    const dx = Number(px) - Number(s.position?.x ?? 0);
    const dy = Number(py) - Number(s.position?.y ?? 0);
    const dist = Math.hypot(dx, dy);
    if (dist <= hitRadius) return s;
    const lengthPx = clampRange(s.length_px, 20, 420, 170);
    if (dist <= lengthPx) {
      const ptDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
      const centerDeg = clampRange(s.angle_deg, -360, 360, 0);
      const diff = Math.abs((((ptDeg - centerDeg) + 540) % 360) - 180);
      const halfFov = clampRange(s.fov_deg, 5, 140, 38) / 2;
      if (diff <= halfFov) return s;
    }
  }
  return null;
}

export const STRAT_PHASE_BADGE_STYLE = Object.freeze({
  phase_1: Object.freeze({ label: '0s', offsetSec: 0, color: '#c8f36b' }),
  phase_2: Object.freeze({ label: '+3s', offsetSec: 3, color: '#38bdf8' }),
  phase_3: Object.freeze({ label: '+6s', offsetSec: 6, color: '#fbbf24' }),
});

export const STRAT_UTILITY_DEFAULT_RADII = Object.freeze({
  smoke: 36,
  molotov: 32,
  he: 28,
  flash: 22,
  decoy: 18,
});

export function formatPhaseOffsetLabel(phase, offsetSec) {
  if (Number.isFinite(Number(offsetSec))) {
    const n = Math.max(0, Math.min(120, Math.round(Number(offsetSec) * 10) / 10));
    return n === 0 ? '0s' : `+${n}s`;
  }
  if (STRAT_PHASE_BADGE_STYLE[phase]) return STRAT_PHASE_BADGE_STYLE[phase].label;
  return '';
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function findUtilityVectorAtPoint(vectors = [], px, py, levelFilter = 'upper', hitRadius = 22) {
  if (!Array.isArray(vectors)) return null;
  for (let i = vectors.length - 1; i >= 0; i -= 1) {
    const u = vectors[i];
    if (!u || (u.level && u.level !== levelFilter)) continue;
    const ox = Number(u.origin?.x ?? 0);
    const oy = Number(u.origin?.y ?? 0);
    const lx = Number(u.landing?.x ?? 0);
    const ly = Number(u.landing?.y ?? 0);
    const rad = Math.max(hitRadius, Number(u.radius ?? 28));
    if (Math.hypot(px - lx, py - ly) <= rad) return u;
    if (Math.hypot(px - ox, py - oy) <= hitRadius) return u;
    if (distToSegment(px, py, ox, oy, lx, ly) <= 14) return u;
  }
  return null;
}

export function findTimingMarkerAtPoint(markers = [], px, py, levelFilter = 'upper', hitRadius = 26) {
  if (!Array.isArray(markers)) return null;
  for (let i = markers.length - 1; i >= 0; i -= 1) {
    const tm = markers[i];
    if (!tm || (tm.level && tm.level !== levelFilter)) continue;
    if (Math.hypot(px - Number(tm.position?.x ?? 0), py - Number(tm.position?.y ?? 0)) <= hitRadius) {
      return tm;
    }
  }
  return null;
}

function dedupeIdAcross(item, seenIds, prefix) {
  if (!item) return null;
  let id = item.id || safeId('', prefix, 64);
  if (seenIds.has(id)) {
    const base = `${prefix}_${id}`.slice(0, 56);
    let candidate = base;
    let n = 2;
    while (seenIds.has(candidate)) {
      candidate = `${base}_${n}`.slice(0, 64);
      n += 1;
    }
    id = candidate;
  }
  seenIds.add(id);
  return { ...item, id };
}

function cloneBaseItem(it) {
  if (it.kind === 'arrow') return { ...it, points: it.points.map((p) => ({ x: p.x, y: p.y })) };
  return { ...it };
}

function cloneUtilityVector(it) {
  return { ...it, origin: { ...it.origin }, landing: { ...it.landing } };
}

function cloneSightlineCone(it) {
  return { ...it, position: { ...it.position } };
}

function cloneTimingMarker(it) {
  return { ...it, position: { ...it.position } };
}

/**
 * Pure, idempotent converter transforming any v1 (board, personal Drive, club Sheets)
 * or v2 strat document into a clean, schema-valid strat.schema.v2 object.
 */
export function convertStratV1ToV2(raw = {}, { defaultScope = 'solo' } = {}) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const kind = detectStratVersion(src);
  const slug = normalizeMapSlug(src.slug || src.map || 'mirage', { fallback: 'mirage' });
  const multiLevel = isMultiLevelMapSlug(slug);
  const level = multiLevel && src.level === 'lower' ? 'lower' : 'upper';
  const side = String(src.side || 'T').trim().toUpperCase() === 'CT' ? 'CT' : 'T';
  const scope = src.scope === 'club' || kind === 'v1_club' || (src.scope !== 'solo' && defaultScope === 'club')
    ? 'club'
    : 'solo';
  const now = new Date().toISOString();
  const id = safeId(src.id, 'strat', 80);
  const title = cleanText(src.title || '', STRAT_LIMITS.maxTitleLen);
  const notes = cleanText(src.notes || '', STRAT_LIMITS.maxNotesLen);

  const rawActual = kind === 'v2'
    ? (Array.isArray(src.layers?.actual) ? src.layers.actual : [])
    : (Array.isArray(src.beforeItems) ? src.beforeItems : []);
  const rawSuggested = kind === 'v2'
    ? (Array.isArray(src.layers?.suggested) ? src.layers.suggested : [])
    : (Array.isArray(src.items) ? src.items : []);
  const rawUtility = kind === 'v2'
    ? (Array.isArray(src.layers?.utility) ? src.layers.utility : [])
    : (Array.isArray(src.utilityItems) ? src.utilityItems : []);
  const rawSightlines = kind === 'v2'
    ? (Array.isArray(src.layers?.sightlines) ? src.layers.sightlines : [])
    : (Array.isArray(src.sightlineItems) ? src.sightlineItems : []);
  const rawTiming = kind === 'v2'
    ? (Array.isArray(src.layers?.timing) ? src.layers.timing : [])
    : (Array.isArray(src.timingItems) ? src.timingItems : []);

  const seenIds = new Set();
  const actual = rawActual
    .map((it) => sanitizeV2BaseElement(it, { multiLevel }))
    .filter(Boolean)
    .slice(0, STRAT_LIMITS.maxActualItems)
    .map((it) => dedupeIdAcross(it, seenIds, 'act'));

  const suggested = rawSuggested
    .map((it) => sanitizeV2BaseElement(it, { multiLevel }))
    .filter(Boolean)
    .slice(0, STRAT_LIMITS.maxSuggestedItems)
    .map((it) => dedupeIdAcross(it, seenIds, 'sug'));

  const utility = rawUtility
    .map((it) => sanitizeUtilityVectorItem(it, { multiLevel }))
    .filter(Boolean)
    .slice(0, STRAT_LIMITS.maxUtilityVectors)
    .map((it) => dedupeIdAcross(it, seenIds, 'uvec'));

  const sightlines = rawSightlines
    .map((it) => sanitizeSightlineConeItem(it, { multiLevel }))
    .filter(Boolean)
    .slice(0, STRAT_LIMITS.maxSightlines)
    .map((it) => dedupeIdAcross(it, seenIds, 'fov'));

  const timing = rawTiming
    .map((it) => sanitizeTimingMarkerItem(it, { multiLevel }))
    .filter(Boolean)
    .slice(0, STRAT_LIMITS.maxTimingMarkers)
    .map((it) => dedupeIdAcross(it, seenIds, 'tm'))
    .map((tm) => {
      if (tm.target_item_id && !seenIds.has(tm.target_item_id)) {
        const { target_item_id: _drop, ...rest } = tm;
        return rest;
      }
      return tm;
    });

  const sourceContext = normalizeSourceContextV2(src.source_context ?? src.sourceContext);
  const rawCompare = String(src.compare_mode || src.compareMode || '').trim().toLowerCase();
  const compareMode = actual.length > 0 && STRAT_COMPARE_MODES_V2.includes(rawCompare)
    ? rawCompare
    : actual.length > 0
      ? 'overlay'
      : undefined;
  const isCoachDraft = Boolean(src.is_coach_draft ?? src.isCoachDraft);
  const layerVisibility = normalizeLayerVisibility(src.layer_visibility ?? src.layerVisibility);
  const tags = Array.isArray(src.tags)
    ? src.tags.map((tg) => cleanText(tg, 32)).filter(Boolean).slice(0, STRAT_LIMITS.maxTags)
    : [];
  const linkedTodoId = cleanText(src.linked_todo_id || '', 80);

  let author;
  if (scope === 'club') {
    const pid = cleanText(src.author?.playerId ?? src.authorPlayerId ?? '', 80);
    const name = cleanText(src.author?.name ?? src.authorName ?? '', 60);
    if (pid || name) {
      author = {
        ...(pid ? { playerId: pid } : {}),
        ...(name ? { name } : {}),
      };
    }
  }

  const createdAt = cleanText(src.createdAt || src.updatedAt || now, 40) || now;
  const updatedAt = cleanText(src.updatedAt || now, 40) || now;
  const coachingSummary = sanitizeCoachingSummaryV2(src.coaching_summary ?? src.coachingSummary);
  const groundingReport = sanitizeGroundingReportV2(src.grounding_report ?? src.groundingReport);
  const rawAiPatchStatus = typeof (src.ai_patch_status ?? src.aiPatchStatus) === 'string'
    ? String(src.ai_patch_status ?? src.aiPatchStatus).trim().toLowerCase()
    : '';
  const aiPatchStatus = AI_PATCH_STATUSES_SET_V2.has(rawAiPatchStatus) ? rawAiPatchStatus : '';
  const rawStrategyChoice = typeof (src.strategy_choice ?? src.strategyChoice) === 'string'
    ? String(src.strategy_choice ?? src.strategyChoice).trim().toLowerCase()
    : '';
  const strategyChoice = DELTA_STRATEGY_CHOICES_SET_V2.has(rawStrategyChoice) ? rawStrategyChoice : '';
  const unavailableReason = cleanText(src.unavailable_reason ?? src.unavailableReason ?? '', 64);
  const unavailableMessage = cleanText(src.unavailable_message ?? src.unavailableMessage ?? '', 240);

  return {
    schema_version: STRAT_SCHEMA_V2_VERSION,
    id,
    scope,
    title,
    slug,
    map: `de_${slug}`,
    level,
    side,
    ...(sourceContext ? { source_context: sourceContext } : {}),
    ...(compareMode ? { compare_mode: compareMode } : {}),
    ...(isCoachDraft ? { is_coach_draft: true } : {}),
    ...(aiPatchStatus ? { ai_patch_status: aiPatchStatus } : {}),
    ...(strategyChoice ? { strategy_choice: strategyChoice } : {}),
    ...(unavailableReason ? { unavailable_reason: unavailableReason } : {}),
    ...(unavailableMessage ? { unavailable_message: unavailableMessage } : {}),
    layers: { actual, suggested, utility, sightlines, timing },
    layer_visibility: layerVisibility,
    ...(coachingSummary ? { coaching_summary: coachingSummary } : {}),
    ...(groundingReport ? { grounding_report: groundingReport } : {}),
    notes,
    ...(author ? { author } : {}),
    ...(linkedTodoId ? { linked_todo_id: linkedTodoId } : {}),
    ...(tags.length ? { tags } : {}),
    createdAt,
    updatedAt,
  };
}

export function cloneStratV2Snapshot(doc, opts = {}) {
  const norm = convertStratV1ToV2(doc, opts);
  return {
    ...norm,
    ...(norm.source_context ? { source_context: { ...norm.source_context } } : {}),
    ...(norm.coaching_summary ? { coaching_summary: { ...norm.coaching_summary } } : {}),
    ...(norm.grounding_report
      ? {
          grounding_report: {
            ...norm.grounding_report,
            ...(Array.isArray(norm.grounding_report.warnings)
              ? { warnings: [...norm.grounding_report.warnings] }
              : {}),
          },
        }
      : {}),
    layers: {
      actual: norm.layers.actual.map(cloneBaseItem),
      suggested: norm.layers.suggested.map(cloneBaseItem),
      utility: norm.layers.utility.map(cloneUtilityVector),
      sightlines: norm.layers.sightlines.map(cloneSightlineCone),
      timing: norm.layers.timing.map(cloneTimingMarker),
    },
    layer_visibility: { ...norm.layer_visibility },
    ...(norm.author ? { author: { ...norm.author } } : {}),
    ...(norm.tags ? { tags: [...norm.tags] } : {}),
  };
}

/**
 * UI-independent state manager with full Undo/Redo across all 5 v2 layers.
 * Layer visibility toggles never pollute the Undo/Redo history stack.
 */
export function createStratV2StateController(initialDoc = {}, { maxHistory = STRAT_MAX_HISTORY, defaultScope = 'solo' } = {}) {
  let current = cloneStratV2Snapshot(initialDoc, { defaultScope });
  let visibility = normalizeLayerVisibility(current.layer_visibility);
  const past = [];
  const future = [];

  const get = () => {
    const snap = cloneStratV2Snapshot(current, { defaultScope: current.scope });
    snap.layer_visibility = { ...visibility };
    return snap;
  };
  const getVisibility = () => ({ ...visibility });
  const canUndo = () => past.length > 0;
  const canRedo = () => future.length > 0;

  const commit = (updater) => {
    const prev = cloneStratV2Snapshot(current, { defaultScope: current.scope });
    const nextRaw = typeof updater === 'function' ? updater(cloneStratV2Snapshot(current, { defaultScope: current.scope })) : updater;
    const next = cloneStratV2Snapshot(nextRaw, { defaultScope: current.scope });
    next.layer_visibility = { ...visibility };
    past.push(prev);
    if (past.length > maxHistory) past.shift();
    future.length = 0;
    current = next;
    return get();
  };

  const replaceWithoutHistory = (updater) => {
    const nextRaw = typeof updater === 'function' ? updater(cloneStratV2Snapshot(current, { defaultScope: current.scope })) : updater;
    const next = cloneStratV2Snapshot(nextRaw, { defaultScope: current.scope });
    next.layer_visibility = { ...visibility };
    current = next;
    return get();
  };

  const toggleLayer = (layerKey, force) => {
    if (!STRAT_LAYER_KEYS.includes(layerKey)) return getVisibility();
    visibility = {
      ...visibility,
      [layerKey]: typeof force === 'boolean' ? force : !visibility[layerKey],
    };
    current.layer_visibility = { ...visibility };
    return getVisibility();
  };

  const setLayerVisibility = (partial = {}) => {
    const next = { ...visibility };
    for (const key of STRAT_LAYER_KEYS) {
      if (typeof partial[key] === 'boolean') next[key] = partial[key];
    }
    visibility = next;
    current.layer_visibility = { ...visibility };
    return getVisibility();
  };

  const addLayerItem = (layerKey, rawItem) => {
    if (!STRAT_LAYER_KEYS.includes(layerKey)) return get();
    return commit((d) => ({
      ...d,
      layers: {
        ...d.layers,
        [layerKey]: [...d.layers[layerKey], rawItem],
      },
    }));
  };

  const removeLayerItem = (layerKey, itemId) => {
    if (!STRAT_LAYER_KEYS.includes(layerKey)) return get();
    return commit((d) => ({
      ...d,
      layers: {
        ...d.layers,
        [layerKey]: d.layers[layerKey].filter((it) => it.id !== itemId),
      },
    }));
  };

  const updateLayerItem = (layerKey, itemId, patch) => {
    if (!STRAT_LAYER_KEYS.includes(layerKey)) return get();
    return commit((d) => ({
      ...d,
      layers: {
        ...d.layers,
        [layerKey]: d.layers[layerKey].map((it) => {
          if (it.id !== itemId) return it;
          return typeof patch === 'function' ? patch(it) : { ...it, ...patch };
        }),
      },
    }));
  };

  const undo = () => {
    if (!past.length) return get();
    future.push(cloneStratV2Snapshot(current, { defaultScope: current.scope }));
    current = past.pop();
    current.layer_visibility = { ...visibility };
    return get();
  };

  const redo = () => {
    if (!future.length) return get();
    past.push(cloneStratV2Snapshot(current, { defaultScope: current.scope }));
    current = future.pop();
    current.layer_visibility = { ...visibility };
    return get();
  };

  const clear = () =>
    commit((d) => ({
      ...d,
      layers: createEmptyStratLayers(),
      compare_mode: undefined,
      source_context: undefined,
      is_coach_draft: false,
      notes: '',
    }));

  return {
    get,
    getVisibility,
    toggleLayer,
    setLayerVisibility,
    commit,
    replaceWithoutHistory,
    addLayerItem,
    removeLayerItem,
    updateLayerItem,
    undo,
    redo,
    clear,
    canUndo,
    canRedo,
    stats: () => ({ past: past.length, future: future.length }),
    toV2Json: () => JSON.stringify(get(), null, 2),
  };
}

// =========================================================================
// Action 5.3.1 — Pure Replay Moment -> Strat Board v2 Auto-Seeding
// Parity with MAP_RADAR_META / worldToRadarPoint in /public/radar-map.js.
// =========================================================================
export const STRAT_MAP_RADAR_META = Object.freeze({
  de_mirage: Object.freeze({ pos_x: -3230, pos_y: 1713, scale: 5.0, z_threshold: null }),
  de_inferno: Object.freeze({ pos_x: -2087, pos_y: 3870, scale: 4.9, z_threshold: null }),
  de_dust2: Object.freeze({ pos_x: -2476, pos_y: 3239, scale: 4.4, z_threshold: null }),
  de_nuke: Object.freeze({ pos_x: -3453, pos_y: 2887, scale: 7.0, z_threshold: -495 }),
  de_ancient: Object.freeze({ pos_x: -2953, pos_y: 2164, scale: 5.0, z_threshold: null }),
  de_anubis: Object.freeze({ pos_x: -2796, pos_y: 3328, scale: 5.22, z_threshold: null }),
  de_overpass: Object.freeze({ pos_x: -4831, pos_y: 1781, scale: 5.2, z_threshold: null }),
  de_train: Object.freeze({ pos_x: -2308, pos_y: 2078, scale: 4.082, z_threshold: -50 }),
  de_vertigo: Object.freeze({ pos_x: -3168, pos_y: 1762, scale: 4.0, z_threshold: 11700 }),
});

const STRAT_RADAR_EDGE_MARGIN = 128;

export function worldToStratRadarPoint(mapName, x, y, z = null) {
  const slug = normalizeMapSlug(mapName || '', { fallback: '' });
  const meta = slug ? STRAT_MAP_RADAR_META[`de_${slug}`] : null;
  if (!meta) return null;
  const nx = Number(x);
  const ny = Number(y);
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) return null;
  const rawPx = (nx - meta.pos_x) / meta.scale;
  const rawPy = (meta.pos_y - ny) / meta.scale;
  if (
    rawPx < -STRAT_RADAR_EDGE_MARGIN ||
    rawPx > STRAT_CANVAS_MAX + STRAT_RADAR_EDGE_MARGIN ||
    rawPy < -STRAT_RADAR_EDGE_MARGIN ||
    rawPy > STRAT_CANVAS_MAX + STRAT_RADAR_EDGE_MARGIN
  ) {
    return null;
  }
  const px = clampV2Coord(rawPx);
  const py = clampV2Coord(rawPy);
  const nz = z === null || z === undefined || z === '' ? null : Number(z);
  const level = meta.z_threshold !== null && nz !== null && Number.isFinite(nz)
    ? (nz >= meta.z_threshold ? 'upper' : 'lower')
    : 'upper';
  return { x: px, y: py, level };
}

export function worldYawToStratAngleDeg(yawDeg) {
  if (yawDeg === null || yawDeg === undefined || yawDeg === '') return null;
  const n = Number(yawDeg);
  if (!Number.isFinite(n)) return null;
  // World +X = radar +X (right), World +Y = radar -Y (up) -> negate yaw
  let a = ((-n % 360) + 360) % 360;
  if (a > 180) a -= 360;
  return Math.round(a * 10) / 10;
}

function normPlayerIdKey(raw) {
  return String(raw || '').trim().replace(/^steam:/i, '').toLowerCase();
}

function resolveAnyRadarPoint(mapSlug, radarPos, worldPos, explicitLevel = null) {
  const multiLevel = isMultiLevelMapSlug(mapSlug);
  const pickLevel = (lvl) => (multiLevel && lvl === 'lower' ? 'lower' : 'upper');

  if (radarPos && typeof radarPos === 'object') {
    const rx = radarPos.radar_x ?? radarPos.x;
    const ry = radarPos.radar_y ?? radarPos.y;
    if (rx !== undefined && ry !== undefined && Number.isFinite(Number(rx)) && Number.isFinite(Number(ry))) {
      return {
        x: clampV2Coord(rx),
        y: clampV2Coord(ry),
        level: pickLevel(radarPos.level || explicitLevel || worldPos?.level),
      };
    }
  }
  if (worldPos && typeof worldPos === 'object') {
    const wx = worldPos.x ?? worldPos.pos_x;
    const wy = worldPos.y ?? worldPos.pos_y;
    const wz = worldPos.z ?? worldPos.pos_z ?? null;
    const mapped = worldToStratRadarPoint(mapSlug, wx, wy, wz);
    if (mapped) {
      const hasWorldZ = wz !== null && wz !== undefined && wz !== '' && Number.isFinite(Number(wz));
      return {
        x: mapped.x,
        y: mapped.y,
        level: hasWorldZ ? mapped.level : pickLevel(explicitLevel || worldPos.level),
      };
    }
  }
  return null;
}

function normalizeReplaySide(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'CT' || s === 'COUNTERTERRORIST' || s === 'COUNTER-TERRORIST' || s === '3') return 'CT';
  if (s === 'T' || s === 'TERRORIST' || s === '2') return 'T';
  return null;
}

function normalizeUtilityStampKind(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'active_smoke' || s === 'smoke' || s === 'smokegrenade') return 'smoke';
  if (s === 'active_fire' || s === 'molotov' || s === 'molotov_inc' || s === 'incgrenade' || s === 'incendiary' || s === 'fire') {
    return 'molotov';
  }
  if (s === 'flash_wave' || s === 'flash' || s === 'flashbang') return 'flash';
  if (s === 'he' || s === 'hegrenade' || s === 'he_explosion') return 'he';
  return null;
}

/**
 * Pure auto-seeder converting a 2D replay frame or critical moment into a
 * strictly valid strat.schema.v2 document with actual positions, decks,
 * bomb state, active utility, and player sightline cone(s).
 *
 * Zero DOM dependencies, zero AI calls, zero club data leakage in solo scope.
 */
export function buildStratSceneFromReplayMoment(deepDoc, frameOrMoment, focusPlayerId = null, opts = {}) {
  const deep = deepDoc && typeof deepDoc === 'object' && !Array.isArray(deepDoc) ? deepDoc : {};
  const src = frameOrMoment && typeof frameOrMoment === 'object' && !Array.isArray(frameOrMoment)
    ? frameOrMoment
    : {};
  const options = opts && typeof opts === 'object' && !Array.isArray(opts) ? opts : {};

  const rawMap = options.map || src.map || deep?.match?.map || deep?.map || 'de_mirage';
  const slug = normalizeMapSlug(rawMap, { fallback: 'mirage' });
  const mapKey = `de_${slug}`;
  const multiLevel = isMultiLevelMapSlug(slug);
  const scope = options.scope === 'club' ? 'club' : 'solo';

  const tickRate = Number.isFinite(Number(options.tickRate || src.tickRate || deep?.match?.tick_rate || deep?.tick_rate))
    && Number(options.tickRate || src.tickRate || deep?.match?.tick_rate || deep?.tick_rate) > 0
    ? Number(options.tickRate || src.tickRate || deep?.match?.tick_rate || deep?.tick_rate)
    : 64;

  const rawRound = options.roundNumber ?? src.roundNumber ?? src.round_number ?? src.round ?? null;
  const roundNumber = rawRound !== null && Number.isFinite(Number(rawRound))
    ? Math.max(1, Math.min(60, Math.round(Number(rawRound))))
    : undefined;

  const rawTick = options.tick ?? src.tick ?? src.currentTick ?? null;
  const tick = rawTick !== null && Number.isFinite(Number(rawTick))
    ? Math.max(0, Math.min(2000000, Math.round(Number(rawTick))))
    : undefined;

  const rawSec = options.sec ?? src.elapsedSec ?? src.time_sec ?? src.sec ?? null;
  const sec = rawSec !== null && Number.isFinite(Number(rawSec))
    ? Math.max(0, Math.min(180, Math.round(Number(rawSec) * 10) / 10))
    : undefined;

  const focusRaw = focusPlayerId || options.focusPlayerId || src.focusPlayerId || src.focus_player_id || src.actor_id || null;
  const focusKey = focusRaw ? normPlayerIdKey(focusRaw) : '';

  // Build player metadata map from deepDoc.players / deepDoc.player_index
  const metaById = new Map();
  for (const p of [...(Array.isArray(deep.players) ? deep.players : []), ...(Array.isArray(deep.player_index) ? deep.player_index : [])]) {
    if (!p || typeof p !== 'object') continue;
    const pid = p.player_id || p.playerId || p.steamid || '';
    const key = normPlayerIdKey(pid);
    if (key && !metaById.has(key)) metaById.set(key, p);
  }

  const deepRounds = Array.isArray(deep.rounds) ? deep.rounds : [];
  const deepRound = deepRounds.length
    ? (roundNumber !== undefined
        ? deepRounds.find((r) => Number(r?.round_number) === roundNumber) || null
        : (tick !== undefined
            ? deepRounds.find((r) => {
                if (!r || typeof r !== 'object') return false;
                if (r.start_tick != null && r.end_tick != null && tick >= Number(r.start_tick) && tick <= Number(r.end_tick)) return true;
                return Array.isArray(r.events) && r.events.some((ev) => ev && Number.isFinite(Number(ev.tick)) && Math.abs(Number(ev.tick) - tick) <= 256);
              }) || null
            : null))
    : null;
  const qUnits = Number.isFinite(Number(deep?.coordinate_system?.quantization_game_units)) && Number(deep.coordinate_system.quantization_game_units) > 0
    ? Number(deep.coordinate_system.quantization_game_units)
    : 0.25;

  // Gather candidate player entries from frameOrMoment.players (or fallback deepRound snapshots / critical-moment point)
  const includeDead = options.includeDeadPlayers === true;
  const rawPlayers = Array.isArray(src.players) ? src.players : [];
  const resolvedPlayers = [];
  const seenResolvedKeys = new Set();
  for (const p of rawPlayers) {
    if (!p || typeof p !== 'object') continue;
    const alive = p.alive === undefined ? true : Boolean(p.alive);
    if (!includeDead && !alive) continue;
    const pid = String(p.playerId || p.player_id || p.steamid || '').trim();
    const pKey = normPlayerIdKey(pid);
    const meta = pKey ? metaById.get(pKey) : null;
    const side = normalizeReplaySide(p.side || p.team || meta?.side);
    if (!side) continue;
    const pt = resolveAnyRadarPoint(slug, p.radarPos || p.radar_position, p, p.level);
    if (!pt) continue;
    if (pKey) seenResolvedKeys.add(pKey);
    const rawYaw = p.yaw ?? p.yawDeg ?? p.yaw_deg ?? p.view_yaw ?? null;
    const angleDeg = worldYawToStratAngleDeg(rawYaw);
    const displayName = cleanText(p.displayName || p.display_name || p.name || meta?.display_name || meta?.name || '', 24);
    const hasBomb = Boolean(p.hasBomb || p.is_bomb_carrier);
    resolvedPlayers.push({
      pid,
      pKey,
      isFocus: Boolean(focusKey && pKey && pKey === focusKey),
      side,
      x: pt.x,
      y: pt.y,
      level: pt.level,
      angleDeg,
      displayName,
      hasBomb,
      hp: Number.isFinite(Number(p.hp ?? p.health)) ? Number(p.hp ?? p.health) : null,
    });
  }

  // Hydrate full living roster from deepRound.snapshots_by_player when frame players[] is absent
  if (!resolvedPlayers.length && deepRound && Array.isArray(deepRound.snapshots_by_player) && deepRound.snapshots_by_player.length) {
    const sampleTick = tick !== undefined ? Math.max(0, tick - 8) : null;
    for (const ps of deepRound.snapshots_by_player) {
      if (!ps || !Array.isArray(ps.rows) || !ps.rows.length) continue;
      let bestRow = null;
      if (sampleTick === null) {
        bestRow = ps.rows[Math.floor(ps.rows.length / 2)] || ps.rows[0];
      } else {
        let bestDiff = Infinity;
        for (const r of ps.rows) {
          const rt = Number(r?.[0]);
          if (!Number.isFinite(rt)) continue;
          const d = Math.abs(rt - sampleTick);
          if (d <= 320 && d < bestDiff) {
            bestDiff = d;
            bestRow = r;
          }
        }
      }
      if (!bestRow || bestRow.length < 3) continue;
      const c1 = Number(bestRow[1]);
      const c2 = Number(bestRow[2]);
      if (!Number.isFinite(c1) || !Number.isFinite(c2)) continue;
      const isFullRow = bestRow.length >= 7 || Math.abs(c1) > 1024 || Math.abs(c2) > 1024;
      const pt = isFullRow
        ? worldToStratRadarPoint(slug, c1 * qUnits, c2 * qUnits, Number.isFinite(Number(bestRow[3])) ? Number(bestRow[3]) * qUnits : null)
        : resolveAnyRadarPoint(slug, { x: c1, y: c2, level: Number(bestRow[3]) === 1 || String(bestRow[3] || ps.level || '').toLowerCase() === 'lower' ? 'lower' : 'upper' }, null, ps.level);
      if (!pt) continue;
      const hp = isFullRow
        ? (bestRow[6] != null && Number.isFinite(Number(bestRow[6])) ? Math.round(Number(bestRow[6])) : null)
        : (bestRow[4] !== undefined && Number.isFinite(Number(bestRow[4])) ? Math.round(Number(bestRow[4])) : 100);
      const alive = isFullRow ? (bestRow[8] !== false && bestRow[8] !== 0 && (hp === null || hp > 0)) : (hp === null || hp > 0);
      if (!includeDead && !alive) continue;
      const pid = String(ps.player_id || '').trim();
      const pKey = normPlayerIdKey(pid);
      if (pKey && seenResolvedKeys.has(pKey)) continue;
      if (pKey) seenResolvedKeys.add(pKey);
      const meta = pKey ? metaById.get(pKey) : null;
      const side = normalizeReplaySide(ps.side || meta?.side);
      if (!side) continue;
      const rawYaw = isFullRow
        ? (bestRow[4] != null && Number.isFinite(Number(bestRow[4])) ? Number(bestRow[4]) / 10 : null)
        : (bestRow[5] !== undefined && Number.isFinite(Number(bestRow[5])) ? Number(bestRow[5]) : null);
      resolvedPlayers.push({
        pid,
        pKey,
        isFocus: Boolean(focusKey && pKey && pKey === focusKey),
        side,
        x: pt.x,
        y: pt.y,
        level: pt.level,
        angleDeg: worldYawToStratAngleDeg(rawYaw),
        displayName: cleanText(ps.display_name || meta?.display_name || meta?.name || '', 24),
        hasBomb: isFullRow ? Boolean(bestRow[14]) : false,
        hp,
      });
    }
  }

  // Fallback when caller passes a bare critical_moments entry without a players[] snapshot
  if (!resolvedPlayers.length && (src.radar_position || src.position || src.location)) {
    const pt = resolveAnyRadarPoint(slug, src.radar_position || src.radarPos, src.position || src.location, src.level);
    const meta = focusKey ? metaById.get(focusKey) : null;
    const side = normalizeReplaySide(src.actor_side || src.side || meta?.side || options.side) || 'CT';
    if (pt) {
      resolvedPlayers.push({
        pid: String(focusRaw || 'focus'),
        pKey: focusKey || 'focus',
        isFocus: true,
        side,
        x: pt.x,
        y: pt.y,
        level: pt.level,
        angleDeg: worldYawToStratAngleDeg(src.yaw ?? src.yawDeg ?? src.yaw_deg ?? null),
        displayName: cleanText(src.actor_name || meta?.display_name || meta?.name || '', 24),
        hasBomb: false,
        hp: null,
      });
    }
  }

  // Deterministic per-side ordering: focus player gets #1 slot, then alphabetical player id
  const sortSide = (arr) =>
    arr
      .slice()
      .sort((a, b) => (Number(b.isFocus) - Number(a.isFocus)) || a.pKey.localeCompare(b.pKey))
      .slice(0, 5);
  const ctPlayers = sortSide(resolvedPlayers.filter((p) => p.side === 'CT'));
  const tPlayers = sortSide(resolvedPlayers.filter((p) => p.side === 'T'));
  const orderedPlayers = [...ctPlayers, ...tPlayers];

  const seenIds = new Set();
  const actual = [];
  const utility = [];
  const sightlines = [];

  const focusPlayer = orderedPlayers.find((p) => p.isFocus) || null;
  let bombState = src.bombState || src.bomb || null;
  if (!bombState && deepRound && Array.isArray(deepRound.events)) {
    const bombEvents = deepRound.events
      .filter((ev) => ev && ev.type === 'bomb')
      .sort((a, b) => (Number(a.tick) || 0) - (Number(b.tick) || 0));
    let latestBomb = null;
    for (const ev of bombEvents) {
      const evTick = Number(ev.tick);
      if (tick !== undefined && Number.isFinite(evTick) && evTick > tick) continue;
      latestBomb = ev;
    }
    if (!latestBomb && tick === undefined && bombEvents.length > 0) {
      latestBomb = bombEvents[bombEvents.length - 1];
    }
    if (latestBomb) {
      const evAct = String(latestBomb.data?.event || latestBomb.bomb_action || latestBomb.action || '').toLowerCase();
      const bStatus = (evAct.includes('plant') || evAct === 'defused' || evAct === 'exploded')
        ? 'planted'
        : (evAct.includes('drop') ? 'dropped' : 'carried');
      const bPt = resolveAnyRadarPoint(slug, latestBomb.radar_position, latestBomb.position, latestBomb.level);
      if (bPt) {
        bombState = { status: bStatus, radarPos: { radar_x: bPt.x, radar_y: bPt.y, level: bPt.level }, level: bPt.level };
      } else if (bStatus === 'carried') {
        const carrier = orderedPlayers.find((p) => p.hasBomb);
        if (carrier) bombState = { status: 'carried', radarPos: { radar_x: carrier.x, radar_y: carrier.y, level: carrier.level }, carrierId: carrier.pid, level: carrier.level };
      }
    }
  }
  if (!bombState) {
    const carrier = orderedPlayers.find((p) => p.hasBomb);
    if (carrier) {
      bombState = { status: 'carried', radarPos: { radar_x: carrier.x, radar_y: carrier.y, level: carrier.level }, carrierId: carrier.pid, level: carrier.level };
    }
  }
  const bombCarrierKey = normPlayerIdKey(src.bombCarrierId || bombState?.carrierId || bombState?.carrier_id || '');

  // Token items on actual layer
  const pushSideTokens = (list, side) => {
    list.forEach((p, idx) => {
      const slot = idx + 1;
      const tokenRaw = {
        id: `act_${side.toLowerCase()}_${slot}`,
        kind: 'token',
        label: `${side}${slot}`,
        side,
        x: p.x,
        y: p.y,
        level: p.level,
      };
      if (p.angleDeg !== null) tokenRaw.yaw_deg = p.angleDeg;
      if (p.displayName) tokenRaw.player_label = p.displayName;
      if (p.hasBomb || (bombCarrierKey && p.pKey === bombCarrierKey)) {
        tokenRaw.is_bomb_carrier = true;
      }
      const el = sanitizeV2BaseElement(tokenRaw, { multiLevel });
      if (el) actual.push(dedupeIdAcross(el, seenIds, 'act'));
    });
  };
  pushSideTokens(ctPlayers, 'CT');
  pushSideTokens(tPlayers, 'T');

  // Bomb element on actual layer
  let bombLevel = null;
  if (bombState && typeof bombState === 'object') {
    const statusRaw = String(bombState.status || bombState.state || '').trim().toLowerCase();
    const mappedState = statusRaw === 'planted' || statusRaw === 'defused' || statusRaw === 'exploded'
      ? 'planted'
      : statusRaw === 'dropped'
        ? 'dropped'
        : statusRaw === 'carried'
          ? 'carried'
          : null;
    if (mappedState) {
      let bombPt = resolveAnyRadarPoint(slug, bombState.radarPos || bombState.radar_position, bombState.position, bombState.level);
      if (!bombPt && mappedState === 'carried' && bombCarrierKey) {
        const carrier = orderedPlayers.find((p) => p.pKey === bombCarrierKey);
        if (carrier) bombPt = { x: carrier.x, y: carrier.y, level: carrier.level };
      }
      if (bombPt) {
        bombLevel = bombPt.level;
        const bombEl = sanitizeV2BaseElement(
          {
            id: 'act_bomb',
            kind: 'bomb',
            state: mappedState,
            x: bombPt.x,
            y: bombPt.y,
            level: bombPt.level,
          },
          { multiLevel }
        );
        if (bombEl) actual.push(dedupeIdAcross(bombEl, seenIds, 'act'));
      }
    }
  }

  // Active utility effects (smoke / molotov / flash / he) on actual layer (v8.2 Action 8.2.4)
  const UTIL_UNITS_PER_METER = 39.3701;
  const UTIL_SPATIAL_RADIUS_M = 28;
  const utilMapScale = STRAT_MAP_RADAR_META[`de_${slug}`]?.scale || 5.0;
  const utilAllowedLevels = new Set();
  if (multiLevel) {
    for (const p of orderedPlayers) utilAllowedLevels.add(p.level);
  }
  const isUtilPointNearScene = (pt) => {
    if (!pt) return false;
    if (multiLevel && utilAllowedLevels.size > 0 && !utilAllowedLevels.has(pt.level)) return false;
    if (!orderedPlayers.length) return true;
    for (const p of orderedPlayers) {
      if (multiLevel && p.level !== pt.level) continue;
      const distM = (Math.hypot(pt.x - p.x, pt.y - p.y) * utilMapScale) / UTIL_UNITS_PER_METER;
      if (distM <= UTIL_SPATIAL_RADIUS_M) return true;
    }
    return false;
  };
  const finiteUtilTick = (v) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);

  const srcUtilThrows = Array.isArray(src.utilityThrows) ? src.utilityThrows : [];
  const srcThrowById = new Map();
  for (const st of srcUtilThrows) {
    if (st && typeof st === 'object' && st.throw_id) srcThrowById.set(String(st.throw_id), st);
  }
  const rawActiveUtil = (Array.isArray(src.activeUtility)
    ? src.activeUtility
    : Array.isArray(src.active_utility)
      ? src.active_utility
      : []).filter((au) => {
        if (!au || typeof au !== 'object') return false;
        const ap = resolveAnyRadarPoint(slug, au.radarPos || au.end_radar_position || au.radar_position, au.end_position || au.position, au.level);
        const rawTid = String(au.throwId || au.throw_id || '').trim();
        const pairedThrow = srcThrowById.get(rawTid) || srcThrowById.get(rawTid.replace(/_land$/, '')) || null;
        const origPt = resolveAnyRadarPoint(
          slug,
          au.origin_radar_position || pairedThrow?.start_radar_position || (Array.isArray(au.trail) ? au.trail[0] : null),
          au.origin || au.start_position || pairedThrow?.start_position,
          au.level
        );
        if (!ap && !origPt) return true;
        if (String(au.state || '').toLowerCase() === 'in_flight' || pairedThrow) {
          return isUtilPointNearScene(origPt) || isUtilPointNearScene(ap);
        }
        return isUtilPointNearScene(ap);
      });
  const rawUtilThrows = Array.isArray(src.utilityThrows) ? src.utilityThrows.slice() : [];
  if (deepRound && tick !== undefined && Number.isFinite(Number(tick))) {
    const smokeDefaultTicks = Math.round(tickRate * 18);
    const molotovDefaultTicks = Math.round(tickRate * 7);
    const matchTolTicks = Math.round(tickRate * 1.5);
    const transientBeforeTicks = Math.round(tickRate * 3.0);
    const transientAfterTicks = Math.round(tickRate * 0.5);

    const smokeFireEndIndex = [];
    if (Array.isArray(deepRound.events)) {
      for (const ev of deepRound.events) {
        if (!ev || (ev.type !== 'smoke' && ev.type !== 'fire')) continue;
        const evStart = finiteUtilTick(ev.tick);
        const evEnd = finiteUtilTick(ev.end_tick ?? ev.expire_tick ?? ev.data?.end_tick ?? ev.data?.expire_tick);
        if (evStart === null || evEnd === null) continue;
        const evPt = resolveAnyRadarPoint(slug, ev.radar_position, ev.position, ev.level);
        smokeFireEndIndex.push({
          kind: ev.type === 'smoke' ? 'smoke' : 'molotov',
          startTick: evStart,
          endTick: evEnd,
          pt: evPt,
        });
      }
    }
    const findMatchedExpireTick = (kind, detTick, endPt) => {
      if (detTick === null) return null;
      for (const rec of smokeFireEndIndex) {
        if (rec.kind !== kind) continue;
        if (Math.abs(rec.startTick - detTick) > matchTolTicks) continue;
        if (endPt && rec.pt) {
          if (multiLevel && rec.pt.level !== endPt.level) continue;
          if (Math.hypot(rec.pt.x - endPt.x, rec.pt.y - endPt.y) > 36) continue;
        }
        return rec.endTick;
      }
      return null;
    };

    if (Array.isArray(deepRound.utility_throws)) {
      for (const ut of deepRound.utility_throws) {
        if (!ut || typeof ut !== 'object') continue;
        const tTick = finiteUtilTick(ut.throw_tick ?? ut.tick);
        const dTick = finiteUtilTick(ut.detonate_tick);
        if (tTick === null && dTick === null) continue;
        const gKind = normalizeUtilityStampKind(ut.utility_type || ut.subtype);
        if (!gKind) continue;

        const startPt = resolveAnyRadarPoint(slug, ut.start_radar_position, ut.start_position, ut.level);
        const posPt = resolveAnyRadarPoint(slug, ut.end_radar_position, ut.end_position, startPt?.level || ut.level);
        let inFlight = false;
        if (gKind === 'smoke' || gKind === 'molotov') {
          const startT = tTick ?? dTick;
          const baseDet = dTick ?? tTick;
          const explicitExpire = finiteUtilTick(ut.expire_tick ?? ut.end_tick ?? ut.data?.end_tick ?? ut.data?.expire_tick)
            ?? findMatchedExpireTick(gKind, dTick, posPt);
          const expireT = explicitExpire ?? (baseDet + (gKind === 'smoke' ? smokeDefaultTicks : molotovDefaultTicks));
          if (tick < startT || tick > expireT) continue;
          inFlight = tTick !== null && dTick !== null && tick >= tTick && tick < dTick;
        } else {
          // Transient utility (flash / he / decoy) strictly bounded to [anchor - 3.0s .. anchor + 0.5s]
          const minT = tick - transientBeforeTicks;
          const maxT = tick + transientAfterTicks;
          const inWin = (tTick !== null && tTick >= minT && tTick <= maxT) || (dTick !== null && dTick >= minT && dTick <= maxT);
          if (!inWin) continue;
          inFlight = tTick !== null && dTick !== null && tick >= tTick && tick < dTick;
        }

        const nearEnd = isUtilPointNearScene(posPt);
        const nearStart = isUtilPointNearScene(startPt);
        if (!nearEnd && !nearStart) continue;

        rawUtilThrows.push(ut);
        const emitPt = inFlight ? startPt : posPt;
        if ((emitPt || inFlight) && (inFlight || nearEnd) && !rawActiveUtil.some((au) => au.throwId && ut.throw_id && String(au.throwId) === String(ut.throw_id))) {
          rawActiveUtil.push({
            throwId: ut.throw_id || undefined,
            subtype: ut.utility_type || gKind,
            state: inFlight ? 'in_flight' : (gKind === 'smoke' ? 'active_smoke' : gKind === 'molotov' ? 'active_fire' : 'flash_wave'),
            origin: ut.start_position || undefined,
            origin_radar_position: ut.start_radar_position || undefined,
            end_position: ut.end_position || undefined,
            end_radar_position: ut.end_radar_position || undefined,
            radarPos: ut.end_radar_position || ut.start_radar_position || undefined,
            side: ut.side || ut.thrower_side || undefined,
            level: (inFlight ? startPt?.level : posPt?.level) || undefined,
          });
        }
      }
    }
    if (Array.isArray(deepRound.events)) {
      for (const ev of deepRound.events) {
        if (!ev || (ev.type !== 'smoke' && ev.type !== 'fire')) continue;
        const startT = finiteUtilTick(ev.tick);
        if (startT === null) continue;
        const gKind = normalizeUtilityStampKind(ev.type);
        if (!gKind) continue;
        const defaultTicks = gKind === 'smoke' ? smokeDefaultTicks : molotovDefaultTicks;
        const endT = finiteUtilTick(ev.end_tick ?? ev.expire_tick ?? ev.data?.end_tick ?? ev.data?.expire_tick)
          ?? (startT + defaultTicks);
        if (tick < startT || tick > endT) continue;
        const pt = resolveAnyRadarPoint(slug, ev.radar_position, ev.position, ev.level);
        if (!pt || !isUtilPointNearScene(pt)) continue;
        const dup = rawActiveUtil.some((au) => {
          const ap = resolveAnyRadarPoint(slug, au.radarPos || au.end_radar_position || au.radar_position, au.end_position || au.position, au.level);
          return ap && (!multiLevel || ap.level === pt.level) && normalizeUtilityStampKind(au.state || au.subtype || au.kind) === gKind && Math.hypot(ap.x - pt.x, ap.y - pt.y) <= 18;
        });
        if (!dup) {
          rawActiveUtil.push({
            throwId: ev.event_id || undefined,
            subtype: ev.type,
            state: ev.type === 'smoke' ? 'active_smoke' : 'active_fire',
            radarPos: { radar_x: pt.x, radar_y: pt.y, level: pt.level },
            level: pt.level,
          });
        }
      }
    }
  }
  const activeUtil = rawActiveUtil;
  const utilThrows = rawUtilThrows;
  const throwById = new Map();
  for (const ut of utilThrows) {
    if (ut && typeof ut === 'object' && ut.throw_id) throwById.set(String(ut.throw_id), ut);
  }

  for (let i = 0; i < activeUtil.length; i += 1) {
    const u = activeUtil[i];
    if (!u || typeof u !== 'object') continue;
    const stateRaw = String(u.state || '').trim().toLowerCase();
    const stampKind = normalizeUtilityStampKind(stateRaw === 'active_smoke' || stateRaw === 'active_fire' || stateRaw === 'flash_wave' ? stateRaw : (u.subtype || u.grenade || u.type));
    const endPt = resolveAnyRadarPoint(slug, u.radarPos || u.end_radar_position || u.radar_position, u.end_position || u.position, u.level);

    if (stampKind && stateRaw !== 'in_flight' && endPt && actual.length < STRAT_LIMITS.maxActualItems) {
      const stampEl = sanitizeV2BaseElement(
        {
          id: `act_util_${safeId(u.throwId || u.throw_id || i, 'u', 24)}`,
          kind: stampKind,
          x: endPt.x,
          y: endPt.y,
          level: endPt.level,
          radius: STRAT_UTILITY_DEFAULT_RADII[stampKind] || 28,
        },
        { multiLevel }
      );
      if (stampEl) actual.push(dedupeIdAcross(stampEl, seenIds, 'act'));
    }

    // Add full Throw Origin -> Landing vector if origin and landing are both available
    if (
      utility.length < STRAT_LIMITS.maxUtilityVectors &&
      (stateRaw === 'in_flight' || options.includeUtilityVectors === true)
    ) {
      const srcThrow = throwById.get(String(u.throwId || u.throw_id || '')) || null;
      const originPt = resolveAnyRadarPoint(
        slug,
        u.origin_radar_position || srcThrow?.start_radar_position || (Array.isArray(u.trail) ? u.trail[0] : null),
        u.origin || srcThrow?.start_position,
        u.level
      );
      const landPt = resolveAnyRadarPoint(
        slug,
        srcThrow?.end_radar_position || u.end_radar_position || u.radarPos,
        srcThrow?.end_position || u.end_position,
        u.level
      );
      const gType = stampKind || (u.subtype === 'decoy' ? 'decoy' : null);
      if (gType && originPt && landPt) {
        const vecEl = sanitizeUtilityVectorItem(
          {
            id: `act_uvec_${safeId(u.throwId || u.throw_id || i, 'uv', 24)}`,
            kind: 'utility_vector',
            grenade: gType,
            origin: { x: originPt.x, y: originPt.y },
            landing: { x: landPt.x, y: landPt.y },
            radius: STRAT_UTILITY_DEFAULT_RADII[gType] || 28,
            level: landPt.level,
            side: normalizeReplaySide(u.side || srcThrow?.thrower_side) || undefined,
          },
          { multiLevel }
        );
        if (vecEl) utility.push(dedupeIdAcross(vecEl, seenIds, 'uv'));
      }
    }
  }

  // Sightline cone(s) for focus player (or all living players if requested)
  const conePlayers = options.includeAllPlayersSightlines === true
    ? orderedPlayers
    : (focusPlayer ? [focusPlayer] : []);
  const fovDeg = clampRange(options.fovDeg, 5, 140, 48);
  const lengthPx = clampRange(options.sightlineLengthPx, 20, 420, 180);
  const coneOpacity = clampRange(options.sightlineOpacity, 0.05, 0.9, 0.28);

  for (const p of conePlayers) {
    if (sightlines.length >= STRAT_LIMITS.maxSightlines) break;
    if (p.angleDeg === null) continue;
    const coneEl = sanitizeSightlineConeItem(
      {
        id: `sl_${p.side.toLowerCase()}_${safeId(p.pKey, 'p', 24)}`,
        kind: 'sightline_cone',
        position: { x: p.x, y: p.y },
        angle_deg: p.angleDeg,
        fov_deg: fovDeg,
        length_px: lengthPx,
        opacity: coneOpacity,
        level: p.level,
        side: p.side,
        label: p.displayName || undefined,
      },
      { multiLevel }
    );
    if (coneEl) sightlines.push(dedupeIdAcross(coneEl, seenIds, 'sl'));
  }

  // Determine default active deck: explicit opts -> focus player -> bomb -> majority deck -> 'upper'
  let level = 'upper';
  if (multiLevel) {
    if (options.level === 'lower' || options.level === 'upper') {
      level = options.level;
    } else if (focusPlayer) {
      level = focusPlayer.level;
    } else if (bombLevel) {
      level = bombLevel;
    } else if (orderedPlayers.length) {
      const lowerCount = orderedPlayers.filter((p) => p.level === 'lower').length;
      level = lowerCount > orderedPlayers.length / 2 ? 'lower' : 'upper';
    }
  }

  const side = normalizeReplaySide(options.side || focusPlayer?.side || src.teamSide || src.actor_side) || 'CT';
  const compareMode = STRAT_COMPARE_MODES_V2.includes(options.compareMode) ? options.compareMode : 'overlay';

  const sourceCtx = normalizeSourceContextV2({
    source_page: options.sourcePage || 'replay_2d',
    matchId: options.matchId || deep?.match?.match_id || deep?.match_id || '',
    roundNumber,
    tick,
    sec,
    mistakeCode: options.mistakeCode || src.mistakeCode || src.mistake_code || '',
    criticalMomentId: options.criticalMomentId || src.id || src.criticalMomentId || '',
    focusPlayerId: focusRaw ? String(focusRaw) : '',
    callout: options.callout || src.callout || '',
    teamSide: side,
  });

  const nowIso = typeof options.nowIso === 'string' && !Number.isNaN(Date.parse(options.nowIso))
    ? options.nowIso
    : new Date().toISOString();

  const idSeed = `replay_${slug}${roundNumber ? `_r${roundNumber}` : ''}${tick !== undefined ? `_t${tick}` : ''}`;
  const docId = safeId(options.id || idSeed, 'replay', 64);

  const mapTitle = slug.charAt(0).toUpperCase() + slug.slice(1);
  const defaultTitle = [
    mapTitle,
    roundNumber ? `R${roundNumber}` : '',
    sec !== undefined ? `${Math.round(sec)}s` : '',
  ].filter(Boolean).join(' · ');

  const doc = {
    schema_version: STRAT_SCHEMA_V2_VERSION,
    id: docId,
    scope,
    title: cleanText(options.title || defaultTitle || `${mapTitle} Replay`, STRAT_LIMITS.maxTitleLen),
    slug,
    map: mapKey,
    level,
    side,
    compare_mode: compareMode,
    is_coach_draft: false,
    layers: {
      actual,
      suggested: [],
      utility,
      sightlines,
      timing: [],
    },
    layer_visibility: { ...DEFAULT_LAYER_VISIBILITY },
    notes: cleanText(options.notes || '', STRAT_LIMITS.maxNotesLen),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  if (sourceCtx) doc.source_context = sourceCtx;
  if (scope === 'club' && options.author && typeof options.author === 'object') {
    const playerId = cleanText(options.author.playerId || '', 80);
    const name = cleanText(options.author.name || '', 60);
    if (playerId || name) {
      doc.author = {
        ...(playerId ? { playerId } : {}),
        ...(name ? { name } : {}),
      };
    }
  }
  return doc;
}

const REPLAY_RETURN_SAFE_ID_RE = /^[A-Za-z0-9_.:@-]{1,128}$/;

/**
 * Pure helper for Action 5.3.3: Builds the canonical SPA deep-link back from a
 * Strat Board document (v1/v2 or raw sourceContext) to the exact round + tick
 * (or sec / criticalMomentId / focusPlayerId) inside 2D Radar Replay.
 * Returns '' when required matchId or roundNumber (1..60) is unavailable.
 */
export function buildStratReplayReturnUrl(docOrSourceContext) {
  if (!docOrSourceContext || typeof docOrSourceContext !== 'object' || Array.isArray(docOrSourceContext)) {
    return '';
  }
  const rawCtx =
    docOrSourceContext.source_context && typeof docOrSourceContext.source_context === 'object'
      ? docOrSourceContext.source_context
      : docOrSourceContext.sourceContext && typeof docOrSourceContext.sourceContext === 'object'
        ? docOrSourceContext.sourceContext
        : docOrSourceContext;
  const rawMatchId = typeof rawCtx.matchId === 'string' ? rawCtx.matchId.trim() : '';
  if (
    !rawMatchId ||
    rawMatchId.includes('..') ||
    /^(?:javascript|data|vbscript):/i.test(rawMatchId) ||
    !REPLAY_RETURN_SAFE_ID_RE.test(rawMatchId)
  ) {
    return '';
  }
  const ctx = normalizeSourceContextV2(rawCtx);
  if (!ctx || !ctx.matchId || ctx.matchId.includes('..') || !REPLAY_RETURN_SAFE_ID_RE.test(ctx.matchId)) {
    return '';
  }
  const rawRoundNum = rawCtx.roundNumber;
  if (rawRoundNum === undefined || rawRoundNum === null || rawRoundNum === '' || !Number.isFinite(Number(rawRoundNum))) {
    return '';
  }
  const roundInt = Math.round(Number(rawRoundNum));
  if (roundInt < 1 || roundInt > 60) {
    return '';
  }

  const params = new URLSearchParams({
    tab: 'radar',
    replay: '1',
    round: String(roundInt),
  });
  const rawTickNum = rawCtx.tick;
  if (rawTickNum !== undefined && rawTickNum !== null && rawTickNum !== '' && Number.isFinite(Number(rawTickNum))) {
    const tickInt = Math.round(Number(rawTickNum));
    if (tickInt >= 0 && tickInt <= 2000000) {
      params.set('tick', String(tickInt));
    }
  }
  if (typeof ctx.sec === 'number' && Number.isFinite(ctx.sec) && ctx.sec >= 0 && ctx.sec <= 180) {
    params.set('sec', String(ctx.sec));
  }
  if (ctx.criticalMomentId && !ctx.criticalMomentId.includes('..') && REPLAY_RETURN_SAFE_ID_RE.test(ctx.criticalMomentId)) {
    params.set('cm', ctx.criticalMomentId);
  }
  if (ctx.focusPlayerId && !ctx.focusPlayerId.includes('..') && REPLAY_RETURN_SAFE_ID_RE.test(ctx.focusPlayerId)) {
    params.set('focus', ctx.focusPlayerId);
  }
  return `/matches/${encodeURIComponent(ctx.matchId)}?${params.toString()}`;
}

/**
 * Pure helper: Builds the canonical SPA deep-link back from a Strat Board
 * document opened via the Round Mistakes tab to `/matches/:id?tab=mistakes&round=R&code=C`.
 * Returns '' unless source_page is 'mistakes' or mistakeCode is present alongside a safe matchId.
 */
export function buildStratMistakesReturnUrl(docOrSourceContext) {
  if (!docOrSourceContext || typeof docOrSourceContext !== 'object' || Array.isArray(docOrSourceContext)) {
    return '';
  }
  const rawCtx =
    docOrSourceContext.source_context && typeof docOrSourceContext.source_context === 'object'
      ? docOrSourceContext.source_context
      : docOrSourceContext.sourceContext && typeof docOrSourceContext.sourceContext === 'object'
        ? docOrSourceContext.sourceContext
        : docOrSourceContext;
  const rawMatchId = typeof rawCtx.matchId === 'string' ? rawCtx.matchId.trim() : '';
  if (
    !rawMatchId ||
    rawMatchId.includes('..') ||
    /^(?:javascript|data|vbscript):/i.test(rawMatchId) ||
    !REPLAY_RETURN_SAFE_ID_RE.test(rawMatchId)
  ) {
    return '';
  }
  const ctx = normalizeSourceContextV2(rawCtx);
  if (!ctx || !ctx.matchId || ctx.matchId.includes('..') || !REPLAY_RETURN_SAFE_ID_RE.test(ctx.matchId)) {
    return '';
  }
  if (ctx.source_page !== 'mistakes' && !ctx.mistakeCode) {
    return '';
  }
  const params = new URLSearchParams({ tab: 'mistakes' });
  if (typeof ctx.roundNumber === 'number' && Number.isFinite(ctx.roundNumber) && ctx.roundNumber >= 1 && ctx.roundNumber <= 60) {
    params.set('round', String(Math.round(ctx.roundNumber)));
  }
  if (ctx.mistakeCode && MISTAKE_CODES_SET.has(ctx.mistakeCode)) {
    params.set('mistake', ctx.mistakeCode);
  }
  return `/matches/${encodeURIComponent(ctx.matchId)}?${params.toString()}`;
}

/**
 * Pure helper for Action 5.4.1: Compares current suggested items against the
 * original coach draft snapshot (ignoring object reference identity).
 */
export function isSuggestedItemsModified(currentItems = [], originalItems = []) {
  const cur = Array.isArray(currentItems) ? currentItems : [];
  const orig = Array.isArray(originalItems) ? originalItems : [];
  if (cur.length !== orig.length) return true;
  try {
    return JSON.stringify(cur) !== JSON.stringify(orig);
  } catch {
    return true;
  }
}

/**
 * Pure helper for Action 5.4.1: Connects an AI Coach open_strat_board_draft
 * payload onto the `suggested` layer of a Strat Board document while preserving
 * the `actual` replay snapshot (when present), enforcing [0..1024] bounds,
 * schema v2 limits, prototype-pollution protection, and strict solo/club scope isolation.
 */
export function applyCoachDraftToSuggestedLayer(baseDoc = {}, coachDraftDoc = {}, opts = {}) {
  const safeBase =
    baseDoc && typeof baseDoc === 'object' && !Array.isArray(baseDoc) && !hasForbiddenStratKey(baseDoc)
      ? baseDoc
      : {};
  const safeDraft =
    coachDraftDoc && typeof coachDraftDoc === 'object' && !Array.isArray(coachDraftDoc) && !hasForbiddenStratKey(coachDraftDoc)
      ? coachDraftDoc
      : {};

  const requestedScope =
    opts.scope === 'club' || opts.scope === 'solo'
      ? opts.scope
      : safeBase.scope === 'club'
        ? 'club'
        : 'solo';

  const normBase = convertStratV1ToV2(safeBase, { defaultScope: requestedScope });
  const normDraft = convertStratV1ToV2(safeDraft, { defaultScope: requestedScope });

  const slug = normalizeMapSlug(
    opts.mapSlug || normDraft.slug || normBase.slug || 'mirage',
    { fallback: normBase.slug || 'mirage' }
  );
  const multiLevel = isMultiLevelMapSlug(slug);
  const level = multiLevel
    ? (normDraft.level === 'lower' || normBase.level === 'lower' ? 'lower' : 'upper')
    : 'upper';
  const side = normDraft.side || normBase.side || 'T';

  const actualSource = normBase.layers.actual.length > 0
    ? normBase.layers.actual
    : normDraft.layers.actual;
  const suggestedSource = normDraft.layers.suggested;

  const seenIds = new Set();
  const actual = actualSource
    .map((it) => sanitizeV2BaseElement(it, { multiLevel }))
    .filter(Boolean)
    .slice(0, STRAT_LIMITS.maxActualItems)
    .map((it) => dedupeIdAcross(it, seenIds, 'act'));

  const suggested = suggestedSource
    .map((it) => sanitizeV2BaseElement(it, { multiLevel }))
    .filter(Boolean)
    .slice(0, STRAT_LIMITS.maxSuggestedItems)
    .map((it) => dedupeIdAcross(it, seenIds, 'sug'));

  const utility = [...normBase.layers.utility, ...normDraft.layers.utility]
    .map((it) => sanitizeUtilityVectorItem(it, { multiLevel }))
    .filter(Boolean)
    .slice(0, STRAT_LIMITS.maxUtilityVectors)
    .map((it) => dedupeIdAcross(it, seenIds, 'uvec'));

  const sightlines = [...normBase.layers.sightlines, ...normDraft.layers.sightlines]
    .map((it) => sanitizeSightlineConeItem(it, { multiLevel }))
    .filter(Boolean)
    .slice(0, STRAT_LIMITS.maxSightlines)
    .map((it) => dedupeIdAcross(it, seenIds, 'fov'));

  const timing = [...normBase.layers.timing, ...normDraft.layers.timing]
    .map((it) => sanitizeTimingMarkerItem(it, { multiLevel }))
    .filter(Boolean)
    .slice(0, STRAT_LIMITS.maxTimingMarkers)
    .map((it) => dedupeIdAcross(it, seenIds, 'tm'))
    .map((tm) => {
      if (tm.target_item_id && !seenIds.has(tm.target_item_id)) {
        const { target_item_id: _drop, ...rest } = tm;
        return rest;
      }
      return tm;
    });

  const mergedCtxRaw = {
    ...(normDraft.source_context || {}),
    ...(normBase.source_context || {}),
  };
  const sourceContext = Object.keys(mergedCtxRaw).length ? normalizeSourceContextV2(mergedCtxRaw) : undefined;

  const hasActual = actual.length > 0;
  const compareMode = hasActual ? 'overlay' : undefined;
  const layerVisibility = normalizeLayerVisibility({
    ...DEFAULT_LAYER_VISIBILITY,
    ...normBase.layer_visibility,
    actual: hasActual ? true : normBase.layer_visibility.actual,
    suggested: true,
  });

  const title = cleanText(normDraft.title || normBase.title || '', STRAT_LIMITS.maxTitleLen);
  const notes = cleanText(normDraft.notes || normBase.notes || '', STRAT_LIMITS.maxNotesLen);
  const now = new Date().toISOString();

  const coachingSummary = sanitizeCoachingSummaryV2(normDraft.coaching_summary || normBase.coaching_summary);
  const groundingReport = sanitizeGroundingReportV2(normDraft.grounding_report || normBase.grounding_report);
  const aiPatchStatus = normDraft.ai_patch_status || normBase.ai_patch_status || '';
  const strategyChoice = normDraft.strategy_choice || normBase.strategy_choice || '';
  const unavailableReason = normDraft.unavailable_reason || normBase.unavailable_reason || '';
  const unavailableMessage = normDraft.unavailable_message || normBase.unavailable_message || '';

  const out = {
    schema_version: STRAT_SCHEMA_V2_VERSION,
    id: normDraft.id || normBase.id || safeId('', 'strat', 80),
    scope: requestedScope,
    title,
    slug,
    map: `de_${slug}`,
    level,
    side,
    ...(sourceContext ? { source_context: sourceContext } : {}),
    ...(compareMode ? { compare_mode: compareMode } : {}),
    is_coach_draft: true,
    ...(aiPatchStatus ? { ai_patch_status: aiPatchStatus } : {}),
    ...(strategyChoice ? { strategy_choice: strategyChoice } : {}),
    ...(unavailableReason ? { unavailable_reason: unavailableReason } : {}),
    ...(unavailableMessage ? { unavailable_message: unavailableMessage } : {}),
    layers: { actual, suggested, utility, sightlines, timing },
    layer_visibility: layerVisibility,
    ...(coachingSummary ? { coaching_summary: coachingSummary } : {}),
    ...(groundingReport ? { grounding_report: groundingReport } : {}),
    notes,
    ...(normBase.linked_todo_id ? { linked_todo_id: normBase.linked_todo_id } : {}),
    ...(normBase.tags?.length ? { tags: [...normBase.tags] } : {}),
    createdAt: normBase.createdAt || normDraft.createdAt || now,
    updatedAt: now,
  };
  if (requestedScope === 'club' && normBase.author) {
    out.author = { ...normBase.author };
  }
  return out;
}

const VALID_STRAT_LINK_ID_RE = /^[A-Za-z0-9_-]{4,80}$/;
const STRAT_TODO_LINK_RE = /\/lineups\?tab=board&map=([a-z0-9_]+)&stratId=([A-Za-z0-9_-]{4,80})/;
const STRAT_TODO_MAP_ONLY_RE = /\/lineups\?tab=board&map=([a-z0-9_]+)/;

export function buildStratBoardDeepLink(stratDoc = {}, opts = {}) {
  const src = stratDoc && typeof stratDoc === 'object' ? stratDoc : {};
  const slug = normalizeMapSlug(src.slug || src.map || 'mirage') || 'mirage';
  const rawId = String(opts.stratId || src.id || '').trim();
  const safeStratId = VALID_STRAT_LINK_ID_RE.test(rawId) ? rawId : '';
  return safeStratId
    ? `/lineups?tab=board&map=${encodeURIComponent(slug)}&stratId=${encodeURIComponent(safeStratId)}`
    : `/lineups?tab=board&map=${encodeURIComponent(slug)}`;
}

export function buildPracticeTodoFromStrat(stratDoc = {}, { locale = 'fa', stratId = '' } = {}) {
  const src = stratDoc && typeof stratDoc === 'object' && !Array.isArray(stratDoc) ? stratDoc : {};
  const v2 = convertStratV1ToV2({ ...src, scope: 'solo' }, { defaultScope: 'solo' });
  const isFa = locale === 'fa';
  const titleClean = cleanText(v2.title || '', 100);
  const notesClean = cleanText(v2.notes || '', 160);
  const actualCnt = Array.isArray(v2.layers?.actual) ? v2.layers.actual.length : 0;
  const suggestedCnt = Array.isArray(v2.layers?.suggested) ? v2.layers.suggested.length : 0;
  const utilCnt = Array.isArray(v2.layers?.utility) ? v2.layers.utility.length : 0;
  const sightCnt = Array.isArray(v2.layers?.sightlines) ? v2.layers.sightlines.length : 0;
  const timingCnt = Array.isArray(v2.layers?.timing) ? v2.layers.timing.length : 0;
  const totalElements = actualCnt + suggestedCnt + utilCnt + sightCnt + timingCnt;

  if (!titleClean && totalElements === 0) return null;

  const slug = normalizeMapSlug(v2.slug || 'mirage') || 'mirage';
  const mapLabel = slug.charAt(0).toUpperCase() + slug.slice(1);
  const side = v2.side === 'CT' ? 'CT' : 'T';
  const safeIdCandidate = String(stratId || src.id || '').trim();
  const linkedStratId = VALID_STRAT_LINK_ID_RE.test(safeIdCandidate) ? safeIdCandidate : '';
  const stratUrl = buildStratBoardDeepLink(v2, { stratId: linkedStratId });

  const displayTitle = titleClean || (isFa ? `تاکتیک ${mapLabel}` : `${mapLabel} Strat`);
  const text = cleanText(
    isFa
      ? `تمرین تاکتیک «${displayTitle}» (${mapLabel} · ${side})`
      : `Practice strat "${displayTitle}" (${mapLabel} · ${side})`,
    300
  );

  const metaParts = [];
  if (v2.source_context?.roundNumber) {
    metaParts.push(isFa ? `راند ${v2.source_context.roundNumber}` : `R${v2.source_context.roundNumber}`);
  }
  if (suggestedCnt > 0) {
    metaParts.push(isFa ? `${suggestedCnt} المان طرح` : `${suggestedCnt} plan item${suggestedCnt === 1 ? '' : 's'}`);
  }
  if (utilCnt > 0) {
    metaParts.push(isFa ? `${utilCnt} یوتیلیتی` : `${utilCnt} utility`);
  }
  if (sightCnt > 0) {
    metaParts.push(isFa ? `${sightCnt} خط دید` : `${sightCnt} sightline${sightCnt === 1 ? '' : 's'}`);
  }
  if (actualCnt > 0) {
    metaParts.push(isFa ? 'مقایسه قبل/بعد' : 'Before/After');
  }
  if (notesClean) metaParts.push(notesClean);

  const prefix = metaParts.join(' · ');
  const maxPrefixLen = Math.max(0, 500 - stratUrl.length - 3);
  const trimmedPrefix = prefix.length > maxPrefixLen ? `${prefix.slice(0, Math.max(0, maxPrefixLen - 1))}…` : prefix;
  const description = (trimmedPrefix ? `${trimmedPrefix} · ${stratUrl}` : stratUrl).slice(0, 500);

  return {
    text,
    description,
    source: 'manual',
    mapSlug: slug,
    ...(linkedStratId ? { linkedStratId } : {}),
    stratUrl,
  };
}

export function extractStratLinkFromTodo(todoItem = {}) {
  const item = todoItem && typeof todoItem === 'object' ? todoItem : {};
  const rawDesc = String(item.description || '');
  const fullMatch = rawDesc.match(STRAT_TODO_LINK_RE);
  const mapOnlyMatch = !fullMatch ? rawDesc.match(STRAT_TODO_MAP_ONLY_RE) : null;

  const rawSlug = String(item.mapSlug || fullMatch?.[1] || mapOnlyMatch?.[1] || '').trim().toLowerCase();
  const safeSlug = rawSlug ? normalizeMapSlug(rawSlug) : '';
  const rawId = String(item.linkedStratId || fullMatch?.[2] || '').trim();
  const safeStratId = VALID_STRAT_LINK_ID_RE.test(rawId) ? rawId : '';

  if (!safeSlug || (!safeStratId && !fullMatch && !mapOnlyMatch)) {
    return null;
  }

  const url = safeStratId
    ? `/lineups?tab=board&map=${encodeURIComponent(safeSlug)}&stratId=${encodeURIComponent(safeStratId)}`
    : `/lineups?tab=board&map=${encodeURIComponent(safeSlug)}`;

  const cleanDescription = rawDesc
    .replace(/\s*·?\s*\/lineups\?tab=board&map=[a-z0-9_]+(?:&stratId=[A-Za-z0-9_-]{4,80})?/g, '')
    .trim();

  return {
    mapSlug: safeSlug,
    stratId: safeStratId,
    url,
    cleanDescription,
  };
}

export const STRAT_CLUB_ROLE_META = Object.freeze({
  entry: Object.freeze({
    id: 'entry',
    badge: 'ENT',
    color: '#fb7185',
    defaultIndex: 0,
    i18nKey: 'stratBoard.clubRoleEntry',
  }),
  support: Object.freeze({
    id: 'support',
    badge: 'SUP',
    color: '#38bdf8',
    defaultIndex: 1,
    i18nKey: 'stratBoard.clubRoleSupport',
  }),
  awp: Object.freeze({
    id: 'awp',
    badge: 'AWP',
    color: '#facc15',
    defaultIndex: 2,
    i18nKey: 'stratBoard.clubRoleAwp',
  }),
  igl: Object.freeze({
    id: 'igl',
    badge: 'IGL',
    color: '#b4f71e',
    defaultIndex: 3,
    i18nKey: 'stratBoard.clubRoleIgl',
  }),
  lurk: Object.freeze({
    id: 'lurk',
    badge: 'LUR',
    color: '#c084fc',
    defaultIndex: 4,
    i18nKey: 'stratBoard.clubRoleLurk',
  }),
});

export function getDefaultRoleForToken(tokenLabel = 'T1') {
  const clean = String(tokenLabel || '').trim().toUpperCase();
  const match = clean.match(/^(?:CT|T)([1-5])$/);
  if (!match) return 'entry';
  const idx = Number(match[1]) - 1;
  return STRAT_CLUB_ROLES[idx] || 'entry';
}

export function buildClubFiveRolePresetDoc(mapSlug = 'mirage', side = 'T', { level = 'upper', title = '' } = {}) {
  const slug = normalizeMapSlug(mapSlug || 'mirage', { fallback: 'mirage' });
  const multiLevel = MULTI_LEVEL_SET.has(slug);
  const safeLevel = multiLevel && level === 'lower' ? 'lower' : 'upper';
  const safeSide = String(side || 'T').trim().toUpperCase() === 'CT' ? 'CT' : 'T';
  const prefix = safeSide === 'CT' ? 'CT' : 'T';

  const anchorPoints = safeSide === 'CT'
    ? [
        { x: 300, y: 290, arrowTo: { x: 250, y: 390 } },
        { x: 375, y: 350, arrowTo: { x: 320, y: 420 } },
        { x: 510, y: 390, arrowTo: { x: 510, y: 470 } },
        { x: 645, y: 355, arrowTo: { x: 690, y: 430 } },
        { x: 745, y: 295, arrowTo: { x: 780, y: 390 } },
      ]
    : [
        { x: 320, y: 740, arrowTo: { x: 300, y: 560 } },
        { x: 400, y: 790, arrowTo: { x: 380, y: 615 } },
        { x: 512, y: 800, arrowTo: { x: 512, y: 635 } },
        { x: 615, y: 775, arrowTo: { x: 590, y: 605 } },
        { x: 745, y: 720, arrowTo: { x: 760, y: 525 } },
      ];

  const items = [];
  for (let i = 0; i < STRAT_CLUB_ROLES.length; i += 1) {
    const role = STRAT_CLUB_ROLES[i];
    const meta = STRAT_CLUB_ROLE_META[role];
    const anchor = anchorPoints[i];
    const tokenLabel = `${prefix}${i + 1}`;
    items.push({
      id: `club_tk_${role}_${i + 1}`,
      kind: 'token',
      label: tokenLabel,
      side: safeSide,
      role,
      x: anchor.x,
      y: anchor.y,
      level: safeLevel,
    });
    const phase = i === 0 ? 'phase_2' : (i === 1 ? 'phase_1' : (i === 4 ? 'phase_3' : 'phase_2'));
    items.push({
      id: `club_arr_${role}_${i + 1}`,
      kind: 'arrow',
      role,
      phase,
      offset_sec: STRAT_PHASE_DEFAULT_OFFSETS_SEC[phase],
      color: meta.color,
      level: safeLevel,
      points: [
        { x: anchor.x, y: anchor.y },
        { x: anchor.arrowTo.x, y: anchor.arrowTo.y },
      ],
    });
  }

  const utilityItems = safeSide === 'CT'
    ? [
        {
          id: 'club_uv_smoke_1',
          kind: 'utility_vector',
          grenade: 'smoke',
          role: 'support',
          phase: 'phase_1',
          offset_sec: 0,
          throw_style: 'stand',
          radius: 36,
          origin: { x: 375, y: 350 },
          landing: { x: 300, y: 495 },
          level: safeLevel,
        },
        {
          id: 'club_uv_molo_2',
          kind: 'utility_vector',
          grenade: 'molotov',
          role: 'igl',
          phase: 'phase_2',
          offset_sec: 3,
          throw_style: 'runthrow',
          radius: 34,
          origin: { x: 645, y: 355 },
          landing: { x: 700, y: 505 },
          level: safeLevel,
        },
        {
          id: 'club_uv_flash_3',
          kind: 'utility_vector',
          grenade: 'flash',
          role: 'support',
          phase: 'phase_3',
          offset_sec: 6,
          throw_style: 'popflash',
          radius: 26,
          origin: { x: 390, y: 370 },
          landing: { x: 265, y: 465 },
          level: safeLevel,
        },
      ]
    : [
        {
          id: 'club_uv_smoke_1',
          kind: 'utility_vector',
          grenade: 'smoke',
          role: 'support',
          phase: 'phase_1',
          offset_sec: 0,
          throw_style: 'jumpthrow',
          radius: 38,
          origin: { x: 400, y: 790 },
          landing: { x: 360, y: 470 },
          level: safeLevel,
        },
        {
          id: 'club_uv_smoke_2',
          kind: 'utility_vector',
          grenade: 'smoke',
          role: 'igl',
          phase: 'phase_1',
          offset_sec: 0,
          throw_style: 'jumpthrow',
          radius: 38,
          origin: { x: 615, y: 775 },
          landing: { x: 525, y: 455 },
          level: safeLevel,
        },
        {
          id: 'club_uv_flash_3',
          kind: 'utility_vector',
          grenade: 'flash',
          role: 'support',
          phase: 'phase_2',
          offset_sec: 3,
          throw_style: 'popflash',
          radius: 26,
          origin: { x: 410, y: 690 },
          landing: { x: 310, y: 500 },
          level: safeLevel,
        },
        {
          id: 'club_uv_molo_4',
          kind: 'utility_vector',
          grenade: 'molotov',
          role: 'entry',
          phase: 'phase_3',
          offset_sec: 6,
          throw_style: 'runthrow',
          radius: 34,
          origin: { x: 325, y: 600 },
          landing: { x: 270, y: 410 },
          level: safeLevel,
        },
      ];

  const safeTitle = cleanText(title, STRAT_LIMITS.maxTitleLen)
    || `${slug.toUpperCase()} ${safeSide} 5-Role Default`;

  return {
    schemaVersion: 2,
    version: 2,
    scope: 'club',
    source: 'club',
    slug,
    map: `de_${slug}`,
    level: safeLevel,
    side: safeSide,
    title: safeTitle,
    items,
    utilityItems,
    notes: '',
  };
}

export function buildClubUtilityTimingSummary(stratDoc = {}) {
  const src = stratDoc && typeof stratDoc === 'object' ? stratDoc : {};
  const isV2 = src.schema_version === STRAT_SCHEMA_V2_VERSION && src.layers && typeof src.layers === 'object';
  const items = isV2
    ? (Array.isArray(src.layers.suggested) ? src.layers.suggested : [])
    : (Array.isArray(src.items) ? src.items : []);
  const utilityItems = isV2
    ? (Array.isArray(src.layers.utility) ? src.layers.utility : [])
    : (Array.isArray(src.utilityItems) ? src.utilityItems : []);

  const roleMap = new Map();
  for (const it of items) {
    if (!it || it.kind !== 'token') continue;
    const role = String(it.role || '').trim().toLowerCase();
    if (!ROLES_SET.has(role) || roleMap.has(role)) continue;
    roleMap.set(role, {
      tokenLabel: String(it.label || ''),
      itemId: String(it.id || ''),
    });
  }

  const roles = STRAT_CLUB_ROLES.map((role) => {
    const found = roleMap.get(role);
    return {
      role,
      badge: STRAT_CLUB_ROLE_META[role].badge,
      color: STRAT_CLUB_ROLE_META[role].color,
      assigned: Boolean(found),
      tokenLabel: found?.tokenLabel || '',
      itemId: found?.itemId || '',
    };
  });
  const assignedCount = roles.filter((r) => r.assigned).length;

  const phaseBuckets = new Map();
  for (const phase of STRAT_TIMING_PHASES) {
    phaseBuckets.set(phase, {
      phase,
      offsetSec: STRAT_PHASE_DEFAULT_OFFSETS_SEC[phase],
      label: formatPhaseOffsetLabel(phase, STRAT_PHASE_DEFAULT_OFFSETS_SEC[phase]),
      count: 0,
      utilityCount: 0,
      actionCount: 0,
      items: [],
    });
  }

  const pushEntry = (entry, isUtility) => {
    const phase = String(entry?.phase || '').trim().toLowerCase();
    if (!PHASES_SET.has(phase)) return;
    const bucket = phaseBuckets.get(phase);
    const offsetSec = Number.isFinite(Number(entry?.offset_sec))
      ? Math.max(0, Math.min(120, Math.round(Number(entry.offset_sec) * 10) / 10))
      : STRAT_PHASE_DEFAULT_OFFSETS_SEC[phase];
    const role = ROLES_SET.has(String(entry?.role || '').trim().toLowerCase())
      ? String(entry.role).trim().toLowerCase()
      : '';
    bucket.items.push({
      id: String(entry?.id || ''),
      kind: isUtility ? String(entry?.grenade || 'utility_vector') : String(entry?.kind || 'action'),
      isUtility,
      role,
      offsetSec,
      throwStyle: isUtility ? String(entry?.throw_style || 'stand') : '',
    });
    bucket.count += 1;
    if (isUtility) bucket.utilityCount += 1;
    else bucket.actionCount += 1;
  };

  for (const uv of utilityItems) {
    if (uv && typeof uv === 'object') pushEntry(uv, true);
  }
  for (const it of items) {
    if (!it || typeof it !== 'object' || it.kind === 'token') continue;
    const isUtil = it.kind === 'smoke' || it.kind === 'flash' || it.kind === 'molotov' || it.kind === 'he';
    pushEntry(it, isUtil);
  }

  const phases = STRAT_TIMING_PHASES.map((p) => {
    const b = phaseBuckets.get(p);
    b.items.sort((a, c) => a.offsetSec - c.offsetSec);
    return b;
  });
  const totalSyncedUtilities = phases.reduce((acc, p) => acc + p.utilityCount, 0);
  const totalSyncedActions = phases.reduce((acc, p) => acc + p.count, 0);

  return {
    roles,
    assignedCount,
    totalRoles: STRAT_CLUB_ROLES.length,
    phases,
    totalSyncedUtilities,
    totalSyncedActions,
  };
}
