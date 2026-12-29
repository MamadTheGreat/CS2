/**
 * MatchMind CS2 v6.0 — Action 4.1.1
 * Shared isomorphic `CoachSceneContext` contract (browser + Node.js).
 *
 * Single source of truth for passing structured scene context from Dashboard,
 * Match Detail, Round Mistakes, Overview Radar, 2D Replay, Strat Board, Maps,
 * Lineups, and Coach chat into the unified Coach Master Prompt (Phase 4).
 *
 * Zero external dependencies. Zero DOM globals. Zero club coupling.
 * Strictly null-safe and hardened against Prototype Pollution & control-char injection.
 */

export const COACH_SCENE_CONTEXT_VERSION = '6.0.0';
export const MAX_NEARBY_EVENTS = 8;

export const COACH_SCENE_SOURCE_PAGES = Object.freeze([
  'dashboard',
  'match_detail',
  'match_mistakes',
  'radar_overview',
  'replay_2d',
  'strat_board',
  'coach',
  'maps',
  'lineups',
]);

const SOURCE_PAGE_SET = new Set(COACH_SCENE_SOURCE_PAGES);
const VALID_UTILITY_TIERS = new Set([
  'direct_impact',
  'tactical_denial',
  'neutral_insufficient',
  'wasted_failed',
]);
const VALID_SIDES = new Set(['CT', 'T']);
const VALID_LOCALES = new Set(['fa', 'en']);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function cleanText(val, maxLen = 80) {
  if (typeof val !== 'string') return null;
  const cleaned = val
    .replace(/[\u0000-\u001F\u007F<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  return cleaned.slice(0, maxLen);
}

function cleanId(val, maxLen = 128) {
  if (val === null || val === undefined) return null;
  const raw = String(val)
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .trim();
  if (!raw) return null;
  const safe = raw.replace(/[^a-zA-Z0-9_.:@/-]/g, '');
  if (!safe) return null;
  return safe.slice(0, maxLen);
}

function cleanMistakeCode(val) {
  if (typeof val !== 'string') return null;
  const safe = val.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '');
  return safe ? safe.slice(0, 64) : null;
}

function cleanOutcomeReason(val) {
  if (typeof val !== 'string') return null;
  const safe = val.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
  return safe ? safe.slice(0, 48) : null;
}

function cleanMapName(val) {
  if (typeof val !== 'string') return null;
  const safe = val.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
  return safe ? safe.slice(0, 64) : null;
}

function cleanPositiveInt(val, max = Number.MAX_SAFE_INTEGER) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 1) return null;
  const rounded = Math.round(n);
  return rounded <= max ? rounded : max;
}

function cleanNonNegativeInt(val, max = Number.MAX_SAFE_INTEGER) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return null;
  const rounded = Math.round(n);
  return rounded <= max ? rounded : max;
}

function cleanNonNegativeSec(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 10) / 10;
}

function normalizeLocale(val, fallback = 'fa') {
  const s = typeof val === 'string' ? val.trim().toLowerCase() : '';
  if (VALID_LOCALES.has(s)) return s;
  return VALID_LOCALES.has(fallback) ? fallback : 'fa';
}

function normalizeSourcePage(val, fallback = 'coach') {
  const s = typeof val === 'string' ? val.trim().toLowerCase() : '';
  if (SOURCE_PAGE_SET.has(s)) return s;
  return SOURCE_PAGE_SET.has(fallback) ? fallback : 'coach';
}

function sanitizeNearbyEvent(ev) {
  if (!ev || typeof ev !== 'object' || Array.isArray(ev)) return null;
  const type = cleanOutcomeReason(ev.type || ev.event_type || ev.kind);
  if (!type) return null;
  const sideRaw = typeof ev.side === 'string' ? ev.side.trim().toUpperCase() : '';
  const summaryKey = cleanId(ev.summary_key || ev.summaryKey, 96);
  return {
    event_id: cleanId(ev.event_id ?? ev.eventId, 128),
    type,
    tick: cleanNonNegativeInt(ev.tick),
    sec: cleanNonNegativeSec(ev.sec ?? ev.elapsed_seconds),
    callout: cleanText(ev.callout ?? ev.area_callout, 80),
    player_id: cleanId(ev.player_id ?? ev.playerId, 128),
    side: VALID_SIDES.has(sideRaw) ? sideRaw : null,
    ...(summaryKey ? { summary_key: summaryKey } : {}),
  };
}

/**
 * Normalizes and validates an untrusted CoachSceneContext payload.
 * Returns `null` if input is not a plain object or carries no usable scene data.
 *
 * @param {object|null|undefined} raw
 * @param {object} [opts]
 * @param {'fa'|'en'} [opts.defaultLocale='fa']
 * @param {string} [opts.defaultSourcePage='coach']
 * @returns {object|null}
 */
export function sanitizeCoachSceneContext(
  raw,
  { defaultLocale = 'fa', defaultSourcePage = 'coach' } = {}
) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_KEYS.has(key)) return null;
  }

  const rawSourcePage = raw.source_page ?? raw.sourcePage;
  const hasExplicitSource = typeof rawSourcePage === 'string' && SOURCE_PAGE_SET.has(rawSourcePage.trim().toLowerCase());
  const sourcePage = normalizeSourcePage(rawSourcePage, defaultSourcePage);

  const matchId = cleanId(raw.matchId ?? raw.match_id, 128);
  const roundNumber = cleanPositiveInt(raw.roundNumber ?? raw.round_number, 200);
  const tick = cleanNonNegativeInt(raw.tick);
  const sec = cleanNonNegativeSec(raw.sec ?? raw.elapsed_seconds);
  const eventId = cleanId(raw.eventId ?? raw.event_id, 128);
  const mistakeCode = cleanMistakeCode(raw.mistakeCode ?? raw.mistake_code);
  const focusPlayerId = cleanId(raw.focusPlayerId ?? raw.focus_player_id, 128);
  const mapName = cleanMapName(raw.mapName ?? raw.map_name);
  const callout = cleanText(raw.callout ?? raw.area_callout, 80);
  const tierRaw = typeof (raw.utilityImpactTier ?? raw.utility_impact_tier) === 'string'
    ? String(raw.utilityImpactTier ?? raw.utility_impact_tier).trim().toLowerCase()
    : '';
  const utilityImpactTier = VALID_UTILITY_TIERS.has(tierRaw) ? tierRaw : null;
  const roundOutcomeReason = cleanOutcomeReason(raw.roundOutcomeReason ?? raw.round_outcome_reason);
  const criticalMomentId = cleanId(raw.criticalMomentId ?? raw.critical_moment_id, 128);

  const nearbyEvents = [];
  if (Array.isArray(raw.nearbyEvents ?? raw.nearby_events)) {
    for (const item of raw.nearbyEvents ?? raw.nearby_events) {
      if (nearbyEvents.length >= MAX_NEARBY_EVENTS) break;
      const clean = sanitizeNearbyEvent(item);
      if (clean) nearbyEvents.push(clean);
    }
  }

  const locale = normalizeLocale(raw.locale, defaultLocale);

  const hasAnyAnchor = Boolean(
    hasExplicitSource ||
    matchId ||
    roundNumber !== null ||
    tick !== null ||
    eventId ||
    mistakeCode ||
    focusPlayerId ||
    mapName ||
    callout ||
    utilityImpactTier ||
    roundOutcomeReason ||
    criticalMomentId ||
    nearbyEvents.length > 0
  );
  if (!hasAnyAnchor) return null;

  return {
    schema_version: COACH_SCENE_CONTEXT_VERSION,
    source_page: sourcePage,
    matchId,
    roundNumber,
    tick,
    sec,
    eventId,
    mistakeCode,
    focusPlayerId,
    mapName,
    callout,
    utilityImpactTier,
    roundOutcomeReason,
    criticalMomentId,
    nearbyEvents,
    locale,
  };
}

/**
 * Convenience builder matching the shared contract naming.
 */
export function buildCoachSceneContext(input, opts = {}) {
  return sanitizeCoachSceneContext(input, opts);
}

/**
 * Validates whether an object strictly conforms to the CoachSceneContext shape.
 *
 * @param {unknown} ctx
 * @returns {boolean}
 */
export function isValidCoachSceneContext(ctx) {
  if (!ctx || typeof ctx !== 'object' || Array.isArray(ctx)) return false;
  if (ctx.schema_version !== COACH_SCENE_CONTEXT_VERSION) return false;
  if (!SOURCE_PAGE_SET.has(ctx.source_page)) return false;
  if (!VALID_LOCALES.has(ctx.locale)) return false;
  if (!Array.isArray(ctx.nearbyEvents) || ctx.nearbyEvents.length > MAX_NEARBY_EVENTS) return false;
  if (ctx.roundNumber !== null && (!Number.isInteger(ctx.roundNumber) || ctx.roundNumber < 1)) return false;
  if (ctx.tick !== null && (!Number.isInteger(ctx.tick) || ctx.tick < 0)) return false;
  if (ctx.sec !== null && (typeof ctx.sec !== 'number' || !Number.isFinite(ctx.sec) || ctx.sec < 0)) return false;
  if (ctx.utilityImpactTier !== null && !VALID_UTILITY_TIERS.has(ctx.utilityImpactTier)) return false;
  return true;
}

/**
 * Safely merges a base page-level context with a more specific moment/event override
 * and re-sanitizes the resulting CoachSceneContext.
 */
export function mergeCoachSceneContexts(base, override, opts = {}) {
  const b = sanitizeCoachSceneContext(base, opts) || {};
  const o = override && typeof override === 'object' && !Array.isArray(override) ? override : {};
  const merged = { ...b };
  for (const [k, v] of Object.entries(o)) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    if (v !== undefined && v !== null) merged[k] = v;
  }
  return sanitizeCoachSceneContext(merged, opts);
}
