/* MatchMind CS2 — Server-Side Semantic Strat Compiler Core (v8.0 Phase 3 · Action 3.2.2)
 * (/server/services/ai-tools/strat-compiler.js)
 *
 * Pure, cycle-free semantic-to-spatial resolution layer:
 *   1. Injects the real grounded `Before` scene via `buildGroundedBeforeScene()`
 *      when `sourceAnchor`, `sourceContext`, or matching `coachSceneContext.sceneSnapshot` is present.
 *   2. Resolves each item in `draw_strat_diagram.actions[]` with strict location priority:
 *        (a) Callout anchor from `callout-catalog.js` (`fromCallout`/`toCallout`/`atCallout`/`aimAtCallout`)
 *        (b) Grounded player position from `Before` scene (`actorLabel` match)
 *        (c) Explicit numeric radar coordinates (`fromX/Y`, `toX/Y`, `atX/Y`, `aimAtX/Y`, `x/y`)
 *   3. Computes exact `angle_deg` for `hold_angle` via `resolveAngleDegBetweenPoints`.
 *
 * Never clamps out-of-bounds coordinates silently and never mutates caller inputs.
 * Downstream `spatial-validator.js` integration & v2.1 `compiledBoardDoc` assembly live in Action 3.2.3.
 */

import {
  TOKEN_ROLE_TAGS,
  buildGroundedBeforeScene,
  compactTokenInventory,
  resolveSceneMapMeta,
} from './scene-grounding.js';
import { getMapCalloutEntries, resolveAngleDegBetweenPoints, resolveCalloutAnchor } from './callout-catalog.js';
import {
  MAX_GROUNDING_WARNINGS,
  SIGHTLINE_IMMEDIATE_BLOCK_PX,
  SPATIAL_ERROR_CODES,
  SPATIAL_WARNING_CODES,
  UTILITY_MODES,
  doesSegmentCrossBlockingWall,
  findFirstClearWaypointAlongPath,
  resolveChokePointById,
  validateSpatialElements,
} from './spatial-validator.js';
import { normalizeServerLocale, tServer } from '../../locales/registry.js';
import {
  DEFAULT_STRAT_LAYER_VISIBILITY,
  STRAT_LIMITS,
  STRAT_PHASE_DEFAULT_OFFSETS_SEC,
  STRAT_SCHEMA_V2_VERSION,
  sanitizeStratCoachingSummary,
  sanitizeStratGroundingReport,
} from '../../../demo-extractor/strat_schema_v2.mjs';
import { UNITS_PER_METER, loadMapTactics } from '../../../demo-extractor/tactical_geometry.mjs';
import { DEFAULT_COMBAT_SPEED_U_PER_S } from '../../../demo-extractor/tactical_nav.mjs';
import {
  buildImmutableLocksSnapshot,
  enforceDeltaPatchLocks,
  normalizeLockPlayerId,
} from './delta-patch-validator.js';

export const STRAT_COMPILER_VERSION = '1.5.0';

const CS2_MAX_SPRINT_SPEED_U_PER_S = 250.0;
const CS2_MIN_ACCEL_REACTION_SEC = 0.16;
const DEFAULT_FALLBACK_RADAR_SCALE = 5.0;
const STEP_TELEMETRY_LOCKED_WARNING = 'STEP_TELEMETRY_LOCKED';

const DEFAULT_SIGHTLINE_FOV_DEG = 45;
const MIN_SIGHTLINE_LENGTH_PX = 80;
const MAX_SIGHTLINE_LENGTH_PX = 320;
const DEFAULT_SIGHTLINE_LENGTH_PX = 170;

const FOCUS_ACTOR_ALIASES = new Set(['focus', 'focus_player', 'you', 'self', 'me', 'player']);

function toFiniteNumber(val) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  return val;
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function normalizeAsciiDigits(str) {
  return String(str || '')
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/٫/g, '.');
}

function getMapRadarScale(mapName) {
  try {
    const tactics = loadMapTactics(mapName);
    const scale = Number(tactics?.radar_meta?.scale);
    if (Number.isFinite(scale) && scale > 0) return scale;
  } catch {
    // Fallback below when tactics JSON is unavailable
  }
  return DEFAULT_FALLBACK_RADAR_SCALE;
}

function computeLockedMoveTelemetry(el, mapName) {
  const scale = getMapRadarScale(mapName);
  const rawPts = Array.isArray(el?.points) && el.points.length >= 2
    ? el.points
    : [
        { x: el?.fromX, y: el?.fromY },
        { x: el?.toX, y: el?.toY },
      ];
  const pts = rawPts.filter((pt) => pt && toFiniteNumber(pt.x) !== null && toFiniteNumber(pt.y) !== null);
  if (pts.length < 2) {
    return { distance_m: null, walkable_path_m: null, travel_sec: null };
  }
  const start = pts[0];
  const end = pts[pts.length - 1];
  const straightPx = Math.hypot(end.x - start.x, end.y - start.y);
  const distanceM = Math.max(0, Math.min(200, round1((straightPx * scale) / UNITS_PER_METER)));

  let polyPx = 0;
  for (let i = 1; i < pts.length; i += 1) {
    polyPx += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  const polyM = (polyPx * scale) / UNITS_PER_METER;
  const validatorPathM = toFiniteNumber(el?.path_m);
  const walkableM = Math.max(
    distanceM,
    Math.min(300, round1(validatorPathM !== null && validatorPathM > 0 ? Math.max(validatorPathM, polyM) : polyM))
  );

  const combatSec = (walkableM * UNITS_PER_METER) / DEFAULT_COMBAT_SPEED_U_PER_S;
  const sprintFloorSec = walkableM >= 0.5
    ? (walkableM * UNITS_PER_METER) / CS2_MAX_SPRINT_SPEED_U_PER_S + CS2_MIN_ACCEL_REACTION_SEC
    : 0;
  const validatorSec = toFiniteNumber(el?.est_travel_sec);
  const rawSec = Math.max(validatorSec !== null && validatorSec > 0 ? validatorSec : 0, combatSec, sprintFloorSec);
  const travelSec = Math.max(0, Math.min(60, Math.ceil(rawSec * 100) / 100));

  return {
    distance_m: distanceM,
    walkable_path_m: walkableM,
    travel_sec: round2(travelSec),
  };
}

function resolveLockedActorIdentity(el, groundedPlayers = [], defaultSide = 'T') {
  const safePlayers = Array.isArray(groundedPlayers) ? groundedPlayers : [];
  const side = normalizeSide(el?.side, defaultSide);
  const lookupSlot = String(el?.actor_id || el?.actorSlot || el?.actorLabel || el?.label || '').trim().toUpperCase();
  const lookupId = String(el?.player_id || el?.playerId || '').trim().toLowerCase();
  const lookupName = String(el?.display_name || el?.player_label || '').trim().toLowerCase();

  const matched = safePlayers.find((p) => {
    if (!p) return false;
    if (lookupSlot && String(p.slotLabel || '').trim().toUpperCase() === lookupSlot) return true;
    if (lookupId && String(p.playerId || '').trim().toLowerCase() === lookupId) return true;
    if (lookupName && String(p.displayName || '').trim().toLowerCase() === lookupName) return true;
    return false;
  }) || null;

  const actorLabelRaw = matched?.slotLabel || el?.actor_label || el?.actorSlot || el?.actorLabel || el?.label || `${side}1`;
  const actorLabel = sanitizeShortLabel(String(actorLabelRaw), 24) || `${side}1`;
  const actorId = sanitizeShortLabel(String(matched?.playerId || el?.player_id || el?.actor_id || matched?.slotLabel || actorLabel), 64) || actorLabel;
  const displayName = sanitizeShortLabel(String(matched?.displayName || el?.display_name || el?.player_label || actorLabel), 32) || actorLabel;
  return {
    actor_id: actorId,
    actor_label: actorLabel,
    display_name: displayName,
    side: matched?.side || side,
  };
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function minRealisticSecForMeters(meters) {
  if (!Number.isFinite(meters) || meters <= 0) return 0;
  return ((meters * UNITS_PER_METER) / CS2_MAX_SPRINT_SPEED_U_PER_S) + (meters >= 0.5 ? CS2_MIN_ACCEL_REACTION_SEC : 0);
}

/**
 * Rewrites physically impossible distance/time claims (e.g., "3m / 0.5s") and
 * contradictory map callout names (e.g., "Hut" in a grounded "Trophy" step)
 * using server-verified A* telemetry and callout catalog entries.
 */
function lockTelemetryClaimsInText(text, {
  mapSlug = '',
  level = null,
  distance_m = null,
  walkable_path_m = null,
  travel_sec = null,
  callout_anchor = '',
  allowedCallouts = [],
  hasGroundedCallout = false,
} = {}) {
  if (typeof text !== 'string' || !text.trim()) {
    return { text: typeof text === 'string' ? text : '', locked: false };
  }

  let out = text;
  let locked = false;

  // 1. Distance + travel-time pairs: "3m / 0.5s", "3 m in 0.4s", "3m (0.5s)", "۳ متر در ۰.۵ ثانیه"
  const pairRe = /([0-9\u06F0-\u06F9]+(?:[.,٫][0-9\u06F0-\u06F9]+)?)\s*(m|meters?|متر)\s*(?:\/|\(|-|in|در|با)\s*([0-9\u06F0-\u06F9]+(?:[.,٫][0-9\u06F0-\u06F9]+)?)\s*(s|sec|seconds?|ثانیه)(\)?)/gi;
  out = out.replace(pairRe, (fullMatch, rawDist, distUnit, rawTime, timeUnit, closeParen) => {
    const claimedDist = Number(normalizeAsciiDigits(rawDist).replace(',', '.'));
    const claimedSec = Number(normalizeAsciiDigits(rawTime).replace(',', '.'));
    if (!Number.isFinite(claimedDist) || !Number.isFinite(claimedSec) || claimedDist <= 0 || claimedSec < 0) {
      return fullMatch;
    }

    const minPossible = minRealisticSecForMeters(claimedDist);
    const impossible = claimedSec + 0.001 < minPossible;
    const hasVerified = walkable_path_m !== null && travel_sec !== null && walkable_path_m >= 0 && travel_sec >= 0;
    const contradictsVerified = hasVerified && (
      (walkable_path_m >= 0.5 && Math.abs(claimedDist - walkable_path_m) / Math.max(walkable_path_m, 1) > 0.4) ||
      (travel_sec >= 0.3 && Math.abs(claimedSec - travel_sec) / Math.max(travel_sec, 0.5) > 0.4)
    );

    if (!impossible && !contradictsVerified) return fullMatch;

    locked = true;
    const lockedDist = hasVerified ? walkable_path_m : claimedDist;
    const lockedSec = hasVerified
      ? Math.max(travel_sec, round2(minRealisticSecForMeters(lockedDist)))
      : round2(minPossible);
    const isFa = distUnit === 'متر' || timeUnit === 'ثانیه';
    if (isFa) {
      return `${lockedDist.toFixed(1)} متر در ${lockedSec.toFixed(2)} ثانیه${closeParen || ''}`;
    }
    return `${lockedDist.toFixed(1)}m / ${lockedSec.toFixed(2)}s${closeParen || ''}`;
  });

  // 2. Contradictory callout names on grounded scenes (e.g. mentioning "Hut" in a grounded "Trophy" step)
  const cleanAnchor = typeof callout_anchor === 'string' ? callout_anchor.trim() : '';
  if (hasGroundedCallout && cleanAnchor && mapSlug) {
    const allowedNorms = new Set(
      [cleanAnchor, ...(Array.isArray(allowedCallouts) ? allowedCallouts : [])]
        .filter((s) => typeof s === 'string' && s.trim())
        .map((s) => s.trim().toLowerCase())
    );
    const anchorLower = cleanAnchor.toLowerCase();
    const entries = getMapCalloutEntries(mapSlug, level || null) || [];
    const seenNorms = new Set();
    const sorted = entries
      .filter((e) => e && typeof e.name === 'string' && e.name.trim().length >= 3)
      .filter((e) => {
        const n = e.name.trim().toLowerCase();
        if (seenNorms.has(n)) return false;
        seenNorms.add(n);
        if (allowedNorms.has(n)) return false;
        if (anchorLower.includes(n) || n.includes(anchorLower)) return false;
        // Skip overly generic single tokens that appear in normal prose
        if (['top', 'mid', 'main', 'door', 'wall', 'box', 'long', 'back', 'side', 'left', 'right', 'lower', 'upper'].includes(n)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.name.length - a.name.length);

    for (const entry of sorted) {
      const re = new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(entry.name.trim())}(?![A-Za-z0-9_])`, 'gi');
      if (re.test(out)) {
        out = out.replace(re, cleanAnchor);
        locked = true;
      }
    }
  }

  return { text: out, locked };
}

function normalizeStepKind(rawKind) {
  const k = String(rawKind || '').trim().toLowerCase();
  if (k === 'move_player' || k === 'arrow') return 'move_player';
  if (k === 'utility_vector' || k === 'throw_utility') return 'throw_utility';
  if (k === 'sightline_cone' || k === 'hold_angle') return 'hold_angle';
  return 'place_marker';
}

function buildLockedCoachingSteps(acceptedElements, {
  groundedBefore = null,
  mapInfo = null,
  defaultSide = 'T',
  effectiveLevel = 'upper',
  pushWarning = () => {},
} = {}) {
  const groundedPlayers = Array.isArray(groundedBefore?.players) ? groundedBefore.players : [];
  const hasGroundedScene = Boolean(groundedBefore?.available === true);
  const mapSlug = mapInfo?.mapSlug || '';
  const mapName = mapInfo?.mapName || '';
  const steps = [];

  for (let i = 0; i < acceptedElements.length && steps.length < 12; i += 1) {
    const el = acceptedElements[i];
    if (!el || typeof el !== 'object') continue;
    const stepOrder = Number.isInteger(el.step_order) && el.step_order >= 1 && el.step_order <= STRAT_LIMITS.maxStepOrder
      ? el.step_order
      : i + 1;
    const kind = normalizeStepKind(el.kind || el.type);
    const identity = resolveLockedActorIdentity(el, groundedPlayers, defaultSide);
    const stepLevel = mapInfo?.isMultiLevel ? (normalizeLevel(el.level) || effectiveLevel) : 'upper';

    const calloutAnchor = sanitizeShortLabel(
      el.callout_anchor || el.toCallout || el.aimAtCallout || el.fromCallout || '',
      STRAT_LIMITS.maxCalloutAnchorLen
    );

    const step = {
      step_order: stepOrder,
      kind,
      actor_id: identity.actor_id,
      actor_label: identity.actor_label,
      display_name: identity.display_name,
      side: identity.side,
      ...(calloutAnchor ? { callout_anchor: calloutAnchor } : {}),
    };

    if (kind === 'move_player') {
      const tel = computeLockedMoveTelemetry(el, mapName);
      if (tel.distance_m !== null) step.distance_m = tel.distance_m;
      if (tel.walkable_path_m !== null) step.walkable_path_m = tel.walkable_path_m;
      if (tel.travel_sec !== null) step.travel_sec = tel.travel_sec;
    }

    if (typeof el.reason === 'string' && el.reason.trim()) {
      const allowedCallouts = [
        calloutAnchor,
        el.fromCallout,
        el.toCallout,
        el.aimAtCallout,
      ].filter(Boolean);
      const lockedReason = lockTelemetryClaimsInText(el.reason, {
        mapSlug,
        level: stepLevel,
        distance_m: step.distance_m ?? null,
        walkable_path_m: step.walkable_path_m ?? null,
        travel_sec: step.travel_sec ?? null,
        callout_anchor: calloutAnchor,
        allowedCallouts,
        hasGroundedCallout: hasGroundedScene && Boolean(calloutAnchor),
      });
      if (lockedReason.locked) {
        pushWarning(STEP_TELEMETRY_LOCKED_WARNING);
        el.reason = lockedReason.text;
      }
      const cleanReason = sanitizeShortLabel(lockedReason.text, STRAT_LIMITS.maxReasonLen);
      if (cleanReason) step.reason = cleanReason;
    }

    steps.push(step);
  }

  return steps;
}

function normalizeLevel(lvl) {
  if (typeof lvl !== 'string') return null;
  const s = lvl.trim().toLowerCase();
  if (s === 'upper' || s === 'lower') return s;
  return null;
}

function normalizeSide(raw, fallback = 'T') {
  const s = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (s === 'T' || s === 'CT') return s;
  return fallback === 'CT' ? 'CT' : 'T';
}

function normalizeActorKey(raw) {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function makeEmptyBeforeScene(mapInfo, anchor = null) {
  return {
    available: false,
    grounding_fidelity: 'none',
    frame_source: 'none',
    inventory_scope: 'unavailable',
    teammate_inventory_available: false,
    is_legacy_demo: false,
    legacy_reason_code: 'NO_SCENE_DATA',
    legacy_reason_text: null,
    mapSlug: mapInfo.mapSlug,
    mapName: mapInfo.mapName,
    isMultiLevel: mapInfo.isMultiLevel,
    level: null,
    roundNumber: anchor?.roundNumber ?? null,
    tick: anchor?.tick ?? null,
    sec: anchor?.sec ?? null,
    focusPlayerId: anchor?.focusPlayerId ?? null,
    focusPlayer: null,
    focusInventory: null,
    players: [],
    bomb: null,
    activeUtility: [],
    eventEvidence: null,
    layers: {
      actual: [],
      utility: [],
      sightlines: [],
    },
  };
}

/**
 * Finds the matching player inside a grounded `Before` scene by slotLabel (T1..CT5),
 * displayName, playerId, or focus alias. Never silently substitutes an unrelated teammate.
 */
export function resolveActorFromBefore(groundedBefore, actorLabel, side = null, { fallbackToFocusOnSameSide = false } = {}) {
  const players = Array.isArray(groundedBefore?.players) ? groundedBefore.players : [];
  if (!players.length) return null;

  const targetSide = side === 'T' || side === 'CT' ? side : null;
  const key = normalizeActorKey(actorLabel);

  if (key) {
    // 1. Exact slotLabel (e.g. T1, CT2) — enforce matching side if explicitly given
    const slotMatch = players.find(
      (p) => normalizeActorKey(p.slotLabel) === key && (!targetSide || p.side === targetSide)
    );
    if (slotMatch) return slotMatch;

    // 2. Focus player aliases (only when on matching side if specified)
    if (FOCUS_ACTOR_ALIASES.has(key)) {
      const fp = groundedBefore.focusPlayer;
      if (fp && (!targetSide || fp.side === targetSide)) return fp;
    }

    // 3. Exact displayName or playerId match
    const identityMatch = players.find(
      (p) =>
        (!targetSide || p.side === targetSide) &&
        (normalizeActorKey(p.displayName) === key || normalizeActorKey(p.playerId) === key)
    );
    if (identityMatch) return identityMatch;
  }

  // 4. Optional focus fallback ONLY when actorLabel was omitted (e.g., throw_utility without actorLabel)
  if (!key && fallbackToFocusOnSameSide) {
    const fp = groundedBefore.focusPlayer;
    if (fp && (!targetSide || fp.side === targetSide)) return fp;
  }

  return null;
}

/**
 * Action 8.1.9: Resolves a threat/target actor from the grounded `Before` scene by
 * slotLabel (e.g. CT1), actor_id, playerId, or displayName, preferring opposing-side actors.
 */
function resolveThreatActorFromBefore(groundedBefore, targetActorId, actorSide = null) {
  const players = Array.isArray(groundedBefore?.players) ? groundedBefore.players : [];
  const key = normalizeActorKey(targetActorId);
  if (!key || players.length === 0) return null;

  const matchesKey = (p) => {
    if (!p) return false;
    return [p.slotLabel, p.actor_id, p.playerId, p.displayName]
      .map(normalizeActorKey)
      .some((k) => k && k === key);
  };

  if (actorSide === 'T' || actorSide === 'CT') {
    const enemySide = actorSide === 'T' ? 'CT' : 'T';
    const enemyMatch = players.find((p) => p && p.side === enemySide && matchesKey(p));
    if (enemyMatch) return enemyMatch;
  }
  return players.find(matchesKey) || null;
}

/**
 * Resolves a single semantic location with strict priority:
 *   1. `callout` via `callout-catalog.js`
 *   2. `fallbackPlayer` position from grounded `Before` scene
 *   3. explicit finite numeric coordinates (`x`, `y`)
 */
export function resolveActionLocation({
  callout = null,
  x = null,
  y = null,
  mapSlug = null,
  preferredLevel = null,
  isMultiLevel = false,
  fallbackPlayer = null,
} = {}) {
  const cleanCallout = typeof callout === 'string' ? callout.trim() : '';
  const nx = toFiniteNumber(x);
  const ny = toFiniteNumber(y);
  const hasCoords = nx !== null && ny !== null;
  const prefLvl = isMultiLevel ? normalizeLevel(preferredLevel) : null;

  // Priority 1: Callout catalog lookup
  if (cleanCallout) {
    const anchor = resolveCalloutAnchor(mapSlug, cleanCallout, prefLvl);
    if (anchor) {
      return {
        ok: true,
        x: anchor.radarX,
        y: anchor.radarY,
        level: isMultiLevel ? (anchor.level || prefLvl || 'upper') : 'upper',
        callout_anchor: anchor.name,
        source: 'callout_catalog',
        matchType: anchor.matchType,
        warning: null,
      };
    }
    if (hasCoords) {
      return {
        ok: true,
        x: round1(nx),
        y: round1(ny),
        level: isMultiLevel ? (prefLvl || 'upper') : 'upper',
        callout_anchor: cleanCallout.slice(0, 48),
        source: 'numeric_coords',
        matchType: null,
        warning: 'CALLOUT_FALLBACK_TO_COORDS',
      };
    }
    return {
      ok: false,
      errorCode: 'UNKNOWN_CALLOUT',
      reason: `Callout "${cleanCallout.slice(0, 48)}" could not be resolved on map "${mapSlug || 'unknown'}"`,
      callout: cleanCallout.slice(0, 48),
    };
  }

  // Priority 2: Grounded Before player position (when callout omitted)
  const px = toFiniteNumber(fallbackPlayer?.radarX);
  const py = toFiniteNumber(fallbackPlayer?.radarY);
  if (px !== null && py !== null) {
    const playerLvl = isMultiLevel ? (normalizeLevel(fallbackPlayer.level) || prefLvl || 'upper') : 'upper';
    return {
      ok: true,
      x: round1(px),
      y: round1(py),
      level: playerLvl,
      callout_anchor: typeof fallbackPlayer.callout === 'string' && fallbackPlayer.callout.trim()
        ? fallbackPlayer.callout.trim().slice(0, 48)
        : null,
      source: 'before_player',
      actorSlot: fallbackPlayer.slotLabel || null,
      matchType: null,
      warning: null,
    };
  }

  // Priority 3: Explicit numeric radar coordinates (validated downstream without clamping)
  if (hasCoords) {
    return {
      ok: true,
      x: round1(nx),
      y: round1(ny),
      level: isMultiLevel ? (prefLvl || 'upper') : 'upper',
      callout_anchor: null,
      source: 'numeric_coords',
      matchType: null,
      warning: null,
    };
  }

  return {
    ok: false,
    errorCode: 'MISSING_LOCATION',
    reason: 'Action location could not be resolved from callout, Before scene, or coordinates',
  };
}

/**
 * Resolves the grounded Before scene and canonical map/level metadata for a tool call.
 */
export function resolveBeforeSceneForStrat({
  toolArgs = {},
  deepDoc = null,
  overviewDoc = null,
  coachSceneContext = null,
  incidentFrame = null,
  locale = 'fa',
  isFrozenStrictMode = false,
  mistakeCode = null,
} = {}) {
  const anchor = toolArgs?.sourceAnchor || toolArgs?.sourceContext || null;
  const mapInfo = resolveSceneMapMeta({
    mapSlug: toolArgs?.mapSlug || null,
    deepDoc,
    overviewDoc,
    coachSceneContext,
    anchor,
  });

  const shouldGround = Boolean(
    isFrozenStrictMode ||
      anchor ||
      incidentFrame ||
      coachSceneContext?.sceneSnapshot?.hasRealSnapshot ||
      (deepDoc && (anchor?.roundNumber || coachSceneContext?.roundNumber))
  );

  const groundedBefore = shouldGround
    ? buildGroundedBeforeScene({
        mapSlug: mapInfo.mapSlug,
        deepDoc,
        overviewDoc,
        coachSceneContext,
        incidentFrame,
        anchor,
        locale,
        isFrozenStrictMode: Boolean(isFrozenStrictMode),
        mistakeCode: mistakeCode || null,
      })
    : makeEmptyBeforeScene(mapInfo, anchor);

  const effectiveLevel = mapInfo.isMultiLevel
    ? (normalizeLevel(toolArgs?.level) ||
        normalizeLevel(anchor?.level) ||
        normalizeLevel(groundedBefore?.level) ||
        'upper')
    : 'upper';

  return {
    mapInfo,
    groundedBefore,
    effectiveLevel,
    anchor,
  };
}

/**
 * Compiles semantic `draw_strat_diagram.actions[]` into raw spatial elements
 * (with resolved callout/Before positions and computed `angle_deg`) ready for
 * `spatial-validator.js` (Action 3.2.3).
 */
export function resolveSemanticActionsToRawElements({
  toolArgs = {},
  groundedBefore = null,
  preferredLevel = null,
} = {}) {
  const mapInfo = resolveSceneMapMeta({
    mapSlug: toolArgs?.mapSlug || groundedBefore?.mapSlug || null,
  });
  const mapSlug = mapInfo.mapSlug;
  const isMultiLevel = mapInfo.isMultiLevel;
  const defaultSide = normalizeSide(toolArgs?.side, 'T');
  const baseLevel = isMultiLevel
    ? (normalizeLevel(preferredLevel) || normalizeLevel(toolArgs?.level) || normalizeLevel(groundedBefore?.level) || 'upper')
    : 'upper';

  const actions = Array.isArray(toolArgs?.actions) ? toolArgs.actions : [];
  const rawElements = [];
  const unresolvedActions = [];
  const warnings = [];
  const pushWarning = (code) => {
    if (code && !warnings.includes(code)) warnings.push(code);
  };

  for (let i = 0; i < actions.length; i += 1) {
    const act = actions[i];
    if (!act || typeof act !== 'object') {
      unresolvedActions.push({
        index: i,
        step: i + 1,
        kind: 'unknown',
        errorCode: 'INVALID_ACTION',
        reason: `actions[${i}] is not an object`,
      });
      continue;
    }

    const step = Number.isInteger(act.step) ? act.step : i + 1;
    const kind = typeof act.kind === 'string' ? act.kind.trim().toLowerCase() : '';
    const actSide = normalizeSide(act.side, defaultSide);
    const actPrefLevel = isMultiLevel ? (normalizeLevel(act.level) || baseLevel) : 'upper';
    const actPhase = typeof act.phase === 'string' && act.phase.trim() ? act.phase.trim().toLowerCase() : undefined;
    const actReason = typeof act.reason === 'string' ? act.reason.trim() : '';

    if (kind === 'move_player') {
      const actor = resolveActorFromBefore(groundedBefore, act.actorLabel, actSide, {
        fallbackToFocusOnSameSide: false,
      });
      const fromRes = resolveActionLocation({
        callout: act.fromCallout,
        x: act.fromX,
        y: act.fromY,
        mapSlug,
        preferredLevel: actPrefLevel,
        isMultiLevel,
        fallbackPlayer: actor,
      });
      if (!fromRes.ok) {
        unresolvedActions.push({
          index: i,
          step,
          kind,
          errorCode: fromRes.errorCode,
          reason: `move_player origin unresolved: ${fromRes.reason}`,
        });
        continue;
      }
      if (fromRes.warning) pushWarning(fromRes.warning);

      const toRes = resolveActionLocation({
        callout: act.toCallout,
        x: act.toX,
        y: act.toY,
        mapSlug,
        preferredLevel: actPrefLevel,
        isMultiLevel,
        fallbackPlayer: null,
      });
      if (!toRes.ok) {
        unresolvedActions.push({
          index: i,
          step,
          kind,
          errorCode: toRes.errorCode,
          reason: `move_player destination unresolved: ${toRes.reason}`,
        });
        continue;
      }
      if (toRes.warning) pushWarning(toRes.warning);

      rawElements.push({
        id: `act_move_${step}_${i + 1}`,
        type: 'move_player',
        step_order: step,
        side: actSide,
        actorLabel: act.actorLabel || actor?.slotLabel || `${actSide}1`,
        ...(actor?.slotLabel ? { actorSlot: actor.slotLabel, actor_id: actor.slotLabel } : {}),
        ...(actor?.displayName ? { display_name: actor.displayName } : {}),
        ...(actor?.playerId ? { player_id: actor.playerId } : {}),
        fromX: fromRes.x,
        fromY: fromRes.y,
        toX: toRes.x,
        toY: toRes.y,
        level: isMultiLevel ? (fromRes.level || normalizeLevel(act.level) || baseLevel) : 'upper',
        toLevel: isMultiLevel ? (toRes.level || fromRes.level || baseLevel) : 'upper',
        targetLevel: isMultiLevel ? (toRes.level || fromRes.level || baseLevel) : 'upper',
        ...(actPhase ? { phase: actPhase } : {}),
        ...(toRes.callout_anchor || fromRes.callout_anchor
          ? { callout_anchor: toRes.callout_anchor || fromRes.callout_anchor }
          : {}),
        ...(fromRes.callout_anchor ? { fromCallout: fromRes.callout_anchor } : {}),
        ...(toRes.callout_anchor ? { toCallout: toRes.callout_anchor } : {}),
        reason: actReason,
        location_source: `${fromRes.source}->${toRes.source}`,
      });
      continue;
    }

    if (kind === 'throw_utility') {
      const actor = resolveActorFromBefore(groundedBefore, act.actorLabel, actSide, {
        fallbackToFocusOnSameSide: !act.actorLabel,
      });
      const fromRes = resolveActionLocation({
        callout: act.fromCallout,
        x: act.fromX,
        y: act.fromY,
        mapSlug,
        preferredLevel: actPrefLevel,
        isMultiLevel,
        fallbackPlayer: actor,
      });
      if (!fromRes.ok) {
        unresolvedActions.push({
          index: i,
          step,
          kind,
          errorCode: fromRes.errorCode,
          reason: `throw_utility origin unresolved: ${fromRes.reason}`,
        });
        continue;
      }
      if (fromRes.warning) pushWarning(fromRes.warning);

      const toRes = resolveActionLocation({
        callout: act.toCallout,
        x: act.toX,
        y: act.toY,
        mapSlug,
        preferredLevel: actPrefLevel,
        isMultiLevel,
        fallbackPlayer: null,
      });
      if (!toRes.ok) {
        unresolvedActions.push({
          index: i,
          step,
          kind,
          errorCode: toRes.errorCode,
          reason: `throw_utility landing unresolved: ${toRes.reason}`,
        });
        continue;
      }
      if (toRes.warning) pushWarning(toRes.warning);

      rawElements.push({
        id: `act_util_${step}_${i + 1}`,
        type: 'utility_vector',
        step_order: step,
        side: actSide,
        grenade: act.grenade,
        ...(act.actorLabel || actor?.slotLabel ? { actorLabel: act.actorLabel || actor.slotLabel, actor_label: act.actorLabel || actor.slotLabel } : {}),
        ...(actor?.slotLabel ? { actorSlot: actor.slotLabel, actor_id: actor.slotLabel } : {}),
        ...(actor?.playerId ? { player_id: actor.playerId } : {}),
        ...(actor?.displayName ? { display_name: actor.displayName } : {}),
        ...(actor ? { isFocus: Boolean(actor.isFocus) } : {}),
        ...(act.throwStyle ? { throw_style: act.throwStyle } : {}),
        fromX: fromRes.x,
        fromY: fromRes.y,
        toX: toRes.x,
        toY: toRes.y,
        level: isMultiLevel ? (fromRes.level || normalizeLevel(act.level) || baseLevel) : 'upper',
        toLevel: isMultiLevel ? (toRes.level || fromRes.level || baseLevel) : 'upper',
        landingLevel: isMultiLevel ? (toRes.level || fromRes.level || baseLevel) : 'upper',
        ...(actPhase ? { phase: actPhase } : {}),
        ...(toRes.callout_anchor || fromRes.callout_anchor
          ? { callout_anchor: toRes.callout_anchor || fromRes.callout_anchor }
          : {}),
        ...(fromRes.callout_anchor ? { fromCallout: fromRes.callout_anchor } : {}),
        ...(toRes.callout_anchor ? { toCallout: toRes.callout_anchor } : {}),
        reason: actReason,
        location_source: `${fromRes.source}->${toRes.source}`,
      });
      continue;
    }

    if (kind === 'hold_angle') {
      const actor = resolveActorFromBefore(groundedBefore, act.actorLabel, actSide, {
        fallbackToFocusOnSameSide: false,
      });
      const atRes = resolveActionLocation({
        callout: act.atCallout,
        x: act.atX,
        y: act.atY,
        mapSlug,
        preferredLevel: actPrefLevel,
        isMultiLevel,
        fallbackPlayer: actor,
      });
      if (!atRes.ok) {
        unresolvedActions.push({
          index: i,
          step,
          kind,
          errorCode: atRes.errorCode,
          reason: `hold_angle position unresolved: ${atRes.reason}`,
        });
        continue;
      }
      if (atRes.warning) pushWarning(atRes.warning);

      const hasTargetActorId = typeof act.targetActorId === 'string' && act.targetActorId.trim().length > 0;
      const hasChokePointId = typeof act.chokePointId === 'string' && act.chokePointId.trim().length > 0;
      const isGroundedMoment = Boolean(groundedBefore?.available === true);

      let aimRes = null;
      let resolvedTargetActor = null;
      let resolvedChoke = null;

      if (hasTargetActorId) {
        resolvedTargetActor = resolveThreatActorFromBefore(groundedBefore, act.targetActorId, actSide);
        const tx = toFiniteNumber(resolvedTargetActor?.radarX);
        const ty = toFiniteNumber(resolvedTargetActor?.radarY);
        if (!resolvedTargetActor || tx === null || ty === null) {
          unresolvedActions.push({
            index: i,
            step,
            kind,
            errorCode: 'UNKNOWN_TARGET_ACTOR',
            reason: `hold_angle targetActorId "${act.targetActorId.slice(0, 48)}" was not found in the grounded Before scene`,
          });
          continue;
        }
        aimRes = {
          ok: true,
          x: round1(tx),
          y: round1(ty),
          level: isMultiLevel ? (normalizeLevel(resolvedTargetActor.level) || atRes.level || baseLevel) : 'upper',
          callout_anchor: typeof resolvedTargetActor.callout === 'string' && resolvedTargetActor.callout.trim()
            ? resolvedTargetActor.callout.trim().slice(0, 48)
            : (resolvedTargetActor.slotLabel || resolvedTargetActor.displayName || null),
          source: 'target_actor',
        };
      } else if (hasChokePointId) {
        resolvedChoke = resolveChokePointById(mapInfo.mapName, act.chokePointId, atRes.level);
        if (!resolvedChoke) {
          unresolvedActions.push({
            index: i,
            step,
            kind,
            errorCode: 'UNKNOWN_CHOKE_POINT',
            reason: `hold_angle chokePointId "${act.chokePointId.slice(0, 48)}" does not exist on map "${mapSlug || 'unknown'}"`,
          });
          continue;
        }
        aimRes = {
          ok: true,
          x: resolvedChoke.center.x,
          y: resolvedChoke.center.y,
          level: resolvedChoke.level,
          callout_anchor: resolvedChoke.callout || resolvedChoke.name.slice(0, 48),
          source: 'choke_point',
        };
      } else if (isGroundedMoment) {
        unresolvedActions.push({
          index: i,
          step,
          kind,
          errorCode: SPATIAL_ERROR_CODES.HOLD_ANGLE_TARGET_REQUIRED,
          reason: 'Grounded hold_angle requires targetActorId (actual scene threat like CT1) or chokePointId; never aim blindly at a static site center.',
        });
        continue;
      } else {
        aimRes = resolveActionLocation({
          callout: act.aimAtCallout,
          x: act.aimAtX,
          y: act.aimAtY,
          mapSlug,
          preferredLevel: atRes.level,
          isMultiLevel,
          fallbackPlayer: null,
        });
        if (!aimRes.ok) {
          unresolvedActions.push({
            index: i,
            step,
            kind,
            errorCode: aimRes.errorCode,
            reason: `hold_angle target unresolved: ${aimRes.reason}`,
          });
          continue;
        }
        if (aimRes.warning) pushWarning(aimRes.warning);
      }

      const holdLevel = isMultiLevel ? (normalizeLevel(act.level) || atRes.level || baseLevel) : 'upper';
      let redirectedToOpening = false;
      let aimTargetPt = { x: aimRes.x, y: aimRes.y, level: aimRes.level || holdLevel };

      // Check blocking occlusion_walls between holding spot and threat/choke; redirect to first clear A* corner/opening
      const blockingWall = doesSegmentCrossBlockingWall(mapInfo.mapName, atRes, aimTargetPt, holdLevel, {
        forSight: true,
        marginPx: 1,
      });
      if (blockingWall) {
        const opening = findFirstClearWaypointAlongPath(mapInfo.mapName, atRes, aimTargetPt, holdLevel);
        if (opening && opening.point) {
          aimTargetPt = { x: opening.point.x, y: opening.point.y, level: opening.point.level || holdLevel };
          if (opening.chokeCallout) aimRes.callout_anchor = opening.chokeCallout;
          redirectedToOpening = true;
          pushWarning(SPATIAL_WARNING_CODES.HOLD_ANGLE_REDIRECTED_TO_OPENING);
        } else if (blockingWall.distPx < SIGHTLINE_IMMEDIATE_BLOCK_PX) {
          unresolvedActions.push({
            index: i,
            step,
            kind,
            errorCode: SPATIAL_ERROR_CODES.HOLD_ANGLE_BLOCKED_BY_WALL,
            reason: `hold_angle line-of-sight is immediately blocked by wall "${blockingWall.wallId}" (${round1(blockingWall.distPx)}px) with no clear A* opening from (${atRes.x}, ${atRes.y}).`,
          });
          continue;
        }
      }

      const angleDeg = resolveAngleDegBetweenPoints(
        { x: atRes.x, y: atRes.y },
        { x: aimTargetPt.x, y: aimTargetPt.y }
      );
      if (angleDeg === null) {
        unresolvedActions.push({
          index: i,
          step,
          kind,
          errorCode: 'ZERO_LENGTH_SIGHTLINE',
          reason: 'hold_angle position and aimAt target coincide; angle_deg cannot be computed',
        });
        continue;
      }

      const rawDist = Math.hypot(aimTargetPt.x - atRes.x, aimTargetPt.y - atRes.y);
      const lengthPx = Number.isFinite(rawDist)
        ? Math.max(MIN_SIGHTLINE_LENGTH_PX, Math.min(MAX_SIGHTLINE_LENGTH_PX, Math.round(rawDist)))
        : DEFAULT_SIGHTLINE_LENGTH_PX;

      rawElements.push({
        id: `act_hold_${step}_${i + 1}`,
        type: 'sightline_cone',
        step_order: step,
        side: actSide,
        actorLabel: act.actorLabel || actor?.slotLabel || `${actSide}1`,
        ...(actor?.slotLabel ? { actorSlot: actor.slotLabel, actor_id: actor.slotLabel } : {}),
        ...(actor?.displayName ? { display_name: actor.displayName } : {}),
        ...(actor?.playerId ? { player_id: actor.playerId } : {}),
        ...(resolvedTargetActor?.slotLabel ? { targetActorId: resolvedTargetActor.slotLabel } : {}),
        ...(resolvedChoke?.id ? { chokePointId: resolvedChoke.id } : {}),
        ...(redirectedToOpening ? { redirected_to_opening: true } : {}),
        x: atRes.x,
        y: atRes.y,
        aimAtX: aimTargetPt.x,
        aimAtY: aimTargetPt.y,
        angle_deg: angleDeg,
        fov_deg: toFiniteNumber(act.fovDeg) ?? DEFAULT_SIGHTLINE_FOV_DEG,
        length_px: lengthPx,
        level: holdLevel,
        ...(actPhase ? { phase: actPhase } : {}),
        ...(atRes.callout_anchor || aimRes.callout_anchor
          ? { callout_anchor: atRes.callout_anchor || aimRes.callout_anchor }
          : {}),
        ...(aimRes.callout_anchor ? { aimAtCallout: aimRes.callout_anchor } : {}),
        reason: actReason,
        location_source: `${atRes.source}->${aimRes.source}${redirectedToOpening ? ':astar_opening' : ''}`,
      });
      continue;
    }

    if (kind === 'place_marker') {
      const posRes = resolveActionLocation({
        callout: act.atCallout,
        x: act.x,
        y: act.y,
        mapSlug,
        preferredLevel: actPrefLevel,
        isMultiLevel,
        fallbackPlayer: null,
      });
      if (!posRes.ok) {
        unresolvedActions.push({
          index: i,
          step,
          kind,
          errorCode: posRes.errorCode,
          reason: `place_marker location unresolved: ${posRes.reason}`,
        });
        continue;
      }
      if (posRes.warning) pushWarning(posRes.warning);

      rawElements.push({
        id: `act_mark_${step}_${i + 1}`,
        type: act.markerKind,
        step_order: step,
        side: defaultSide,
        x: posRes.x,
        y: posRes.y,
        label: act.label,
        level: isMultiLevel ? (normalizeLevel(act.level) || posRes.level || baseLevel) : 'upper',
        ...(actPhase ? { phase: actPhase } : {}),
        ...(posRes.callout_anchor ? { callout_anchor: posRes.callout_anchor } : {}),
        reason: actReason,
        location_source: posRes.source,
      });
      continue;
    }

    unresolvedActions.push({
      index: i,
      step,
      kind,
      errorCode: 'UNSUPPORTED_ACTION_KIND',
      reason: `Unsupported action kind "${kind}"`,
    });
  }

  return {
    ok: unresolvedActions.length === 0 && rawElements.length > 0,
    mapSlug,
    mapName: mapInfo.mapName,
    isMultiLevel,
    level: baseLevel,
    groundedBefore,
    rawElements,
    unresolvedActions,
    warnings,
  };
}

/**
 * Convenience entry point combining Before-scene grounding and semantic action
 * resolution prior to `spatial-validator.js` validation (Action 3.2.3).
 */
export function prepareStratCompilationContext({
  toolArgs = {},
  deepDoc = null,
  overviewDoc = null,
  coachSceneContext = null,
} = {}) {
  const { mapInfo, groundedBefore, effectiveLevel, anchor } = resolveBeforeSceneForStrat({
    toolArgs,
    deepDoc,
    overviewDoc,
    coachSceneContext,
  });

  const resolved = resolveSemanticActionsToRawElements({
    toolArgs: { ...toolArgs, mapSlug: toolArgs?.mapSlug || mapInfo.mapSlug },
    groundedBefore,
    preferredLevel: effectiveLevel,
  });

  return {
    ...resolved,
    anchor,
  };
}

const TOKEN_ROSTER_SET = new Set([
  'T1', 'T2', 'T3', 'T4', 'T5',
  'CT1', 'CT2', 'CT3', 'CT4', 'CT5',
]);
const GRENADE_DEFAULT_RADII = Object.freeze({
  smoke: 36,
  molotov: 32,
  he: 28,
  flash: 22,
  decoy: 18,
});
const VALID_PHASES_SET = new Set(['phase_1', 'phase_2', 'phase_3']);
const VALID_INVENTORY_ENUM_SET = new Set(['verified', 'partial', 'template_requires_buy', 'unverified']);
const VALID_THROW_STYLES_SET = new Set(['stand', 'jumpthrow', 'runthrow', 'crouch', 'popflash']);
const VALID_SOURCE_PAGES_SET = new Set(['replay_2d', 'coach', 'matches', 'dashboard', 'radar_overview']);
const SAFE_ID_RE = /^[A-Za-z0-9_.:-]{1,64}$/;

function sanitizeIdToken(raw, fallback) {
  const clean = String(raw || '')
    .trim()
    .replace(/[^A-Za-z0-9_.:-]/g, '_')
    .replace(/^[^A-Za-z0-9]+/, '')
    .slice(0, 64);
  if (!clean || !SAFE_ID_RE.test(clean)) return fallback;
  return clean;
}

function dedupePush(list, seenIds, item, maxItems) {
  if (!item || !item.id || list.length >= maxItems) return;
  let id = item.id;
  let n = 1;
  while (seenIds.has(id)) {
    id = `${item.id.slice(0, 56)}_${n}`;
    n += 1;
  }
  seenIds.add(id);
  list.push(id === item.id ? item : { ...item, id });
}

function sanitizeShortLabel(raw, maxLen = STRAT_LIMITS.maxLabelLen) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function attachOptionalV2Meta(target, el) {
  if (Number.isInteger(el.step_order) && el.step_order >= 1 && el.step_order <= STRAT_LIMITS.maxStepOrder) {
    target.step_order = el.step_order;
  }
  const reason = sanitizeShortLabel(el.reason, STRAT_LIMITS.maxReasonLen);
  if (reason) target.reason = reason;
  const anchor = sanitizeShortLabel(el.callout_anchor, STRAT_LIMITS.maxCalloutAnchorLen);
  if (anchor) target.callout_anchor = anchor;
  return target;
}

function resolveCanonicalTokenLabel(rawLabel, side, fallbackIdx = 1) {
  const upper = String(rawLabel || '').trim().toUpperCase();
  if (TOKEN_ROSTER_SET.has(upper)) {
    const matchesSide = upper.startsWith(side);
    if (matchesSide) return upper;
  }
  const slot = Math.max(1, Math.min(5, fallbackIdx));
  return `${side}${slot}`;
}

function normalizeLegacyElementsToRaw(elements = [], defaultSide = 'T', defaultLevel = 'upper', isMultiLevel = false) {
  const out = [];
  for (let i = 0; i < elements.length; i += 1) {
    const el = elements[i];
    if (!el || typeof el !== 'object') continue;
    const type = String(el.type || el.kind || '').trim().toLowerCase();
    const level = isMultiLevel ? (normalizeLevel(el.level) || defaultLevel) : 'upper';
    const side = normalizeSide(el.side, defaultSide);
    const label = sanitizeShortLabel(el.label || '');

    if (type === 'arrow') {
      const fx = toFiniteNumber(el.x);
      const fy = toFiniteNumber(el.y);
      const tx = toFiniteNumber(el.x2);
      const ty = toFiniteNumber(el.y2);
      if (fx === null || fy === null || tx === null || ty === null) continue;
      out.push({
        id: `leg_move_${i + 1}`,
        type: 'move_player',
        side,
        fromX: fx,
        fromY: fy,
        toX: tx,
        toY: ty,
        level,
        targetLevel: level,
        ...(label ? { label } : {}),
        location_source: 'numeric_coords',
      });
      continue;
    }

    if (type === 'player' || type === 'token') {
      const x = toFiniteNumber(el.x);
      const y = toFiniteNumber(el.y);
      if (x === null || y === null) continue;
      out.push({
        id: `leg_tok_${i + 1}`,
        type: 'token',
        side,
        x,
        y,
        level,
        label: label || `${side}1`,
        location_source: 'numeric_coords',
      });
      continue;
    }

    if (type === 'smoke' || type === 'flash' || type === 'molotov' || type === 'he') {
      const x = toFiniteNumber(el.x);
      const y = toFiniteNumber(el.y);
      if (x === null || y === null) continue;
      out.push({
        id: `leg_${type}_${i + 1}`,
        type,
        side,
        x,
        y,
        level,
        radius: GRENADE_DEFAULT_RADII[type] || 28,
        ...(label ? { label } : {}),
        location_source: 'numeric_coords',
      });
      continue;
    }

    out.push({
      id: `leg_el_${i + 1}`,
      ...el,
      level,
    });
  }
  return out;
}

function packValidatedElementIntoLayers(el, layers, seenIds, { isMultiLevel, mapName = '', defaultSide, tokenCounter, groundedPlayers = [] }) {
  const kind = String(el.kind || el.type || '').trim().toLowerCase();
  const level = isMultiLevel ? (normalizeLevel(el.level) || 'upper') : 'upper';
  const side = normalizeSide(el.side, defaultSide);
  const phase = VALID_PHASES_SET.has(el.phase) ? el.phase : undefined;
  const offsetSec = phase ? STRAT_PHASE_DEFAULT_OFFSETS_SEC[phase] : undefined;
  const identity = resolveLockedActorIdentity(el, groundedPlayers, side);

  if (kind === 'move_player') {
    const rawPts = Array.isArray(el.points) && el.points.length >= 2
      ? el.points
      : [
          { x: el.fromX, y: el.fromY },
          { x: el.toX, y: el.toY },
        ];
    const pts = rawPts
      .filter((pt) => pt && toFiniteNumber(pt.x) !== null && toFiniteNumber(pt.y) !== null)
      .map((pt) => ({
        x: Math.max(0, Math.min(1024, round1(pt.x))),
        y: Math.max(0, Math.min(1024, round1(pt.y))),
      }))
      .slice(0, STRAT_LIMITS.maxArrowPoints);
    if (pts.length < 2) return;

    const tel = computeLockedMoveTelemetry({ ...el, points: pts }, mapName);
    const arrow = {
      id: sanitizeIdToken(el.id, `sug_arr_${layers.suggested.length + 1}`),
      kind: 'arrow',
      points: pts,
      color: side === 'CT' ? '#38bdf8' : '#c8f36b',
      level,
      actor_id: identity.actor_id,
      actor_label: identity.actor_label,
      display_name: identity.display_name,
      ...(tel.distance_m !== null ? { distance_m: tel.distance_m } : {}),
      ...(tel.walkable_path_m !== null ? { walkable_path_m: tel.walkable_path_m } : {}),
      ...(tel.travel_sec !== null ? { travel_sec: tel.travel_sec } : {}),
    };
    if (phase) {
      arrow.phase = phase;
      arrow.offset_sec = offsetSec;
    }
    const label = sanitizeShortLabel(el.label || el.actorLabel || '');
    if (label) arrow.label = label;
    attachOptionalV2Meta(arrow, el);
    dedupePush(layers.suggested, seenIds, arrow, STRAT_LIMITS.maxSuggestedItems);
    return;
  }

  if (kind === 'utility_vector' || kind === 'throw_utility') {
    const fx = toFiniteNumber(el.fromX ?? el.origin?.x);
    const fy = toFiniteNumber(el.fromY ?? el.origin?.y);
    const tx = toFiniteNumber(el.toX ?? el.landing?.x);
    const ty = toFiniteNumber(el.toY ?? el.landing?.y);
    if (fx === null || fy === null || tx === null || ty === null) return;
    const grenade = ['smoke', 'flash', 'molotov', 'he', 'decoy'].includes(el.grenade)
      ? el.grenade
      : 'smoke';
    const vec = {
      id: sanitizeIdToken(el.id, `sug_uvec_${layers.utility.length + 1}`),
      kind: 'utility_vector',
      grenade,
      origin: { x: Math.max(0, Math.min(1024, round1(fx))), y: Math.max(0, Math.min(1024, round1(fy))) },
      landing: { x: Math.max(0, Math.min(1024, round1(tx))), y: Math.max(0, Math.min(1024, round1(ty))) },
      radius: GRENADE_DEFAULT_RADII[grenade] || 28,
      level,
      side,
      actor_id: identity.actor_id,
      actor_label: identity.actor_label,
      display_name: identity.display_name,
    };
    if (phase) {
      vec.phase = phase;
      vec.offset_sec = offsetSec;
    }
    if (VALID_THROW_STYLES_SET.has(el.throw_style)) {
      vec.throw_style = el.throw_style;
    }
    if (VALID_INVENTORY_ENUM_SET.has(el.inventory_check)) {
      vec.inventory_check = el.inventory_check;
    }
    const label = sanitizeShortLabel(el.label || el.toCallout || grenade);
    if (label) vec.label = label;
    attachOptionalV2Meta(vec, el);
    dedupePush(layers.utility, seenIds, vec, STRAT_LIMITS.maxUtilityVectors);
    return;
  }

  if (kind === 'sightline_cone' || kind === 'hold_angle') {
    const px = toFiniteNumber(el.x ?? el.position?.x);
    const py = toFiniteNumber(el.y ?? el.position?.y);
    if (px === null || py === null) return;
    const rawLen = toFiniteNumber(el.length_px) ?? DEFAULT_SIGHTLINE_LENGTH_PX;
    const cone = {
      id: sanitizeIdToken(el.id, `sug_fov_${layers.sightlines.length + 1}`),
      kind: 'sightline_cone',
      position: { x: Math.max(0, Math.min(1024, round1(px))), y: Math.max(0, Math.min(1024, round1(py))) },
      angle_deg: Math.max(-360, Math.min(360, round1(toFiniteNumber(el.angle_deg) ?? 0))),
      fov_deg: Math.max(5, Math.min(140, round1(toFiniteNumber(el.fov_deg) ?? DEFAULT_SIGHTLINE_FOV_DEG))),
      length_px: Math.max(20, Math.min(420, round1(rawLen))),
      opacity: 0.28,
      level,
      side,
      color: side === 'CT' ? '#38bdf8' : '#f59e0b',
      actor_id: identity.actor_id,
      actor_label: identity.actor_label,
      display_name: identity.display_name,
    };
    const label = sanitizeShortLabel(el.label || el.aimAtCallout || el.actorLabel || '');
    if (label) cone.label = label;
    attachOptionalV2Meta(cone, el);
    dedupePush(layers.sightlines, seenIds, cone, STRAT_LIMITS.maxSightlines);
    return;
  }

  if (kind === 'token' || kind === 'player') {
    const x = toFiniteNumber(el.x);
    const y = toFiniteNumber(el.y);
    if (x === null || y === null) return;
    const safeGroundedPlayers = Array.isArray(groundedPlayers) ? groundedPlayers : [];
    const lookupKey = String(el.actor_id || el.label || el.actorSlot || el.actorLabel || '').trim().toUpperCase();
    const lookupId = String(el.player_id || el.playerId || '').trim().toLowerCase();
    const lookupName = String(el.display_name || el.player_label || '').trim().toLowerCase();
    const matched = safeGroundedPlayers.find((p) => {
      if (!p) return false;
      if (lookupKey && String(p.slotLabel || '').toUpperCase() === lookupKey) return true;
      if (lookupId && String(p.playerId || '').trim().toLowerCase() === lookupId) return true;
      if (lookupName && String(p.displayName || '').trim().toLowerCase() === lookupName) return true;
      return false;
    }) || null;

    const effectiveSide = matched?.side || side;
    tokenCounter[effectiveSide] += 1;
    const tokLabel = matched?.slotLabel || resolveCanonicalTokenLabel(el.actor_id || el.label || el.actorSlot, effectiveSide, tokenCounter[effectiveSide]);
    const tokSide = tokLabel.startsWith('CT') ? 'CT' : 'T';
    const rawRoleTag = String(matched?.roleTag || el.role_tag || '').trim().toLowerCase();
    const roleTag = TOKEN_ROLE_TAGS.includes(rawRoleTag)
      ? rawRoleTag
      : (tokSide === defaultSide ? 'involved_ally' : 'involved_enemy');
    const displayName = sanitizeShortLabel(matched?.displayName || el.display_name || el.player_label || tokLabel, 32) || tokLabel;
    const playerLabel = sanitizeShortLabel(matched?.displayName || el.player_label || el.display_name || '', 24);
    const inv = matched ? compactTokenInventory(matched.inventory) : (el.inventory ? compactTokenInventory(el.inventory) : null);

    const token = {
      id: sanitizeIdToken(el.id, `sug_tok_${layers.suggested.length + 1}`),
      kind: 'token',
      label: tokLabel,
      actor_id: tokLabel,
      display_name: displayName,
      role_tag: roleTag,
      side: tokSide,
      x: Math.max(0, Math.min(1024, round1(x))),
      y: Math.max(0, Math.min(1024, round1(y))),
      level,
      inventory: inv,
    };
    if (playerLabel) token.player_label = playerLabel;
    attachOptionalV2Meta(token, el);
    dedupePush(layers.suggested, seenIds, token, STRAT_LIMITS.maxSuggestedItems);
    return;
  }

  if (kind === 'timing_marker') {
    const x = toFiniteNumber(el.x ?? el.position?.x);
    const y = toFiniteNumber(el.y ?? el.position?.y);
    if (x === null || y === null) return;
    const tmPhase = phase || 'phase_1';
    const tm = {
      id: sanitizeIdToken(el.id, `sug_tm_${layers.timing.length + 1}`),
      kind: 'timing_marker',
      phase: tmPhase,
      offset_sec: STRAT_PHASE_DEFAULT_OFFSETS_SEC[tmPhase],
      position: { x: Math.max(0, Math.min(1024, round1(x))), y: Math.max(0, Math.min(1024, round1(y))) },
      level,
      side,
      label: sanitizeShortLabel(el.label || `+${STRAT_PHASE_DEFAULT_OFFSETS_SEC[tmPhase]}s`) || '+0s',
    };
    attachOptionalV2Meta(tm, el);
    dedupePush(layers.timing, seenIds, tm, STRAT_LIMITS.maxTimingMarkers);
    return;
  }

  if (kind === 'bomb') {
    const x = toFiniteNumber(el.x);
    const y = toFiniteNumber(el.y);
    if (x === null || y === null) return;
    const bomb = {
      id: sanitizeIdToken(el.id, `sug_bomb_${layers.suggested.length + 1}`),
      kind: 'bomb',
      x: Math.max(0, Math.min(1024, round1(x))),
      y: Math.max(0, Math.min(1024, round1(y))),
      level,
      state: ['dropped', 'planted', 'carried'].includes(el.state) ? el.state : 'dropped',
    };
    attachOptionalV2Meta(bomb, el);
    dedupePush(layers.suggested, seenIds, bomb, STRAT_LIMITS.maxSuggestedItems);
    return;
  }

  if (kind === 'text') {
    const x = toFiniteNumber(el.x);
    const y = toFiniteNumber(el.y);
    const text = sanitizeShortLabel(el.text || el.label || '', STRAT_LIMITS.maxTextLen);
    if (x === null || y === null || !text) return;
    dedupePush(
      layers.suggested,
      seenIds,
      {
        id: sanitizeIdToken(el.id, `sug_txt_${layers.suggested.length + 1}`),
        kind: 'text',
        text,
        color: '#edf2f5',
        x: Math.max(0, Math.min(1024, round1(x))),
        y: Math.max(0, Math.min(1024, round1(y))),
        level,
      },
      STRAT_LIMITS.maxSuggestedItems
    );
    return;
  }

  if (kind === 'smoke' || kind === 'flash' || kind === 'molotov' || kind === 'he') {
    const x = toFiniteNumber(el.x);
    const y = toFiniteNumber(el.y);
    if (x === null || y === null) return;
    const stamp = {
      id: sanitizeIdToken(el.id, `sug_${kind}_${layers.suggested.length + 1}`),
      kind,
      x: Math.max(0, Math.min(1024, round1(x))),
      y: Math.max(0, Math.min(1024, round1(y))),
      level,
      radius: Math.max(6, Math.min(120, toFiniteNumber(el.radius) ?? GRENADE_DEFAULT_RADII[kind] ?? 28)),
    };
    if (phase) {
      stamp.phase = phase;
      stamp.offset_sec = offsetSec;
    }
    const label = sanitizeShortLabel(el.label || '');
    if (label) stamp.label = label;
    dedupePush(layers.suggested, seenIds, stamp, STRAT_LIMITS.maxSuggestedItems);
  }
}

function aggregateInventoryCheck(utilityItems, rejectedReasons) {
  if (
    rejectedReasons.some(
      (r) => r.errorCode === 'UTILITY_NOT_IN_INVENTORY' || r.errorCode === 'UTILITY_INVENTORY_UNVERIFIED_BLOCKED'
    )
  ) {
    const hasVerified = utilityItems.some((u) => u.inventory_check === 'verified');
    return hasVerified ? 'partial' : 'unverified';
  }
  if (!utilityItems.length) return 'unverified';
  const states = utilityItems.map((u) => u.inventory_check || 'unverified');
  const hasVerified = states.includes('verified');
  const hasTemplate = states.includes('template_requires_buy');
  const hasUnverified = states.includes('unverified');
  if (hasVerified && !hasTemplate && !hasUnverified) return 'verified';
  if (hasVerified && (hasTemplate || hasUnverified)) return 'partial';
  if (hasTemplate) return 'template_requires_buy';
  return 'unverified';
}

function buildSourceContextV2(anchor, groundedBefore) {
  if (!anchor && !groundedBefore?.available) return null;
  const ctx = {};
  const sourcePage = VALID_SOURCE_PAGES_SET.has(anchor?.source_page)
    ? anchor.source_page
    : (groundedBefore?.grounding_fidelity === 'live_snapshot' ? 'replay_2d' : 'coach');
  ctx.source_page = sourcePage;
  if (typeof anchor?.matchId === 'string' && anchor.matchId.trim()) {
    ctx.matchId = anchor.matchId.trim().slice(0, 128);
  }
  const rn = anchor?.roundNumber ?? groundedBefore?.roundNumber;
  if (Number.isInteger(rn) && rn >= 1 && rn <= 60) ctx.roundNumber = rn;
  const tk = anchor?.tick ?? groundedBefore?.tick;
  if (Number.isInteger(tk) && tk >= 0 && tk <= 2000000) ctx.tick = tk;
  const sc = anchor?.sec ?? groundedBefore?.sec;
  if (typeof sc === 'number' && Number.isFinite(sc) && sc >= 0 && sc <= 180) {
    ctx.sec = round1(sc);
  }
  if (typeof anchor?.criticalMomentId === 'string' && SAFE_ID_RE.test(anchor.criticalMomentId.trim())) {
    ctx.criticalMomentId = anchor.criticalMomentId.trim().slice(0, 96);
  }
  const focusId = anchor?.focusPlayerId ?? groundedBefore?.focusPlayerId;
  if (typeof focusId === 'string' && focusId.trim()) {
    ctx.focusPlayerId = focusId.trim().slice(0, 80);
  }
  const callout = sanitizeShortLabel(anchor?.callout || '', 60);
  if (callout) ctx.callout = callout;
  return Object.keys(ctx).length ? ctx : null;
}

/**
 * Action 3.2.3 — Full deterministic compiler pipeline:
 *   1. Injects real `Before` scene (`buildGroundedBeforeScene`).
 *   2. Resolves semantic `actions[]` (or legacy `elements[]` for backward compat).
 *   3. Runs `spatial-validator.js` (bounds, snap, A* + RDP, sightline clipping,
 *      utility inventory guard, rotation duration & dead-player guards).
 *   4. Emits a `strat.schema.v2` (`v2.1`) `compiledBoardDoc` + structured `rejectedReasons[]`
 *      for the Phase 4 Self-Correction loop.
 */
export function enrichCompiledSuggestedScene(boardDoc, actions = [], { criticalMomentKind = '' } = {}) {
  if (!boardDoc || typeof boardDoc !== 'object' || !boardDoc.layers) return boardDoc;
  const actual = Array.isArray(boardDoc.layers.actual) ? boardDoc.layers.actual : [];
  if (!actual.length) return boardDoc;

  const suggested = Array.isArray(boardDoc.layers.suggested) ? boardDoc.layers.suggested.slice() : [];
  const utility = Array.isArray(boardDoc.layers.utility) ? boardDoc.layers.utility.slice() : [];
  const sightlines = Array.isArray(boardDoc.layers.sightlines) ? boardDoc.layers.sightlines.slice() : [];
  const seenIds = new Set(
    [
      ...actual.map((x) => x?.id),
      ...suggested.map((x) => x?.id),
      ...utility.map((x) => x?.id),
      ...sightlines.map((x) => x?.id),
    ].filter(Boolean)
  );

  const uniqueId = (base) => {
    const cleanBase = sanitizeIdToken(base, 'sug_ctx').slice(0, 60);
    let cand = cleanBase;
    let n = 2;
    while (seenIds.has(cand)) {
      cand = `${cleanBase.slice(0, 52)}_${n}`;
      n += 1;
    }
    seenIds.add(cand);
    return cand;
  };

  // Map actorLabel -> Delta move destination & hold angle from compiled actions / suggested layer
  const movedByActor = new Map();
  const aimAngleByActor = new Map();
  for (const act of Array.isArray(actions) ? actions : []) {
    if (!act || typeof act !== 'object') continue;
    const actor = String(act.actor_id || act.actorLabel || act.label || '').trim().toUpperCase();
    if (!actor) continue;
    const kind = String(act.kind || act.type || '').trim().toLowerCase();
    if (kind === 'move_player') {
      const toX = toFiniteNumber(act.toX ?? act.points?.[act.points.length - 1]?.x);
      const toY = toFiniteNumber(act.toY ?? act.points?.[act.points.length - 1]?.y);
      const fromX = toFiniteNumber(act.fromX ?? act.points?.[0]?.x);
      const fromY = toFiniteNumber(act.fromY ?? act.points?.[0]?.y);
      if (toX !== null && toY !== null) {
        movedByActor.set(actor, {
          x: Math.max(0, Math.min(1024, round1(toX))),
          y: Math.max(0, Math.min(1024, round1(toY))),
          level: act.level ? normalizeLevel(act.level) : null,
          fromX,
          fromY,
        });
      }
    } else if (kind === 'hold_angle' || kind === 'sightline_cone') {
      const explicitAng = toFiniteNumber(act.angle_deg);
      const atX = toFiniteNumber(act.atX ?? act.x ?? act.position?.x);
      const atY = toFiniteNumber(act.atY ?? act.y ?? act.position?.y);
      const aimX = toFiniteNumber(act.aimAtX);
      const aimY = toFiniteNumber(act.aimAtY);
      if (explicitAng !== null) {
        aimAngleByActor.set(actor, Math.max(-360, Math.min(360, round1(explicitAng))));
      } else if (atX !== null && atY !== null && aimX !== null && aimY !== null && (atX !== aimX || atY !== aimY)) {
        const ang = Math.round(((Math.atan2(aimY - atY, aimX - atX) * 180) / Math.PI) * 10) / 10;
        aimAngleByActor.set(actor, ang);
      }
    }
  }
  for (const el of suggested) {
    if (el?.kind === 'arrow' && Array.isArray(el.points) && el.points.length >= 2 && el.label) {
      const actor = String(el.label).trim().toUpperCase();
      if (!movedByActor.has(actor)) {
        const end = el.points[el.points.length - 1];
        const prev = el.points[el.points.length - 2];
        movedByActor.set(actor, {
          x: end.x,
          y: end.y,
          level: el.level || null,
          fromX: prev.x,
          fromY: prev.y,
        });
      }
    }
  }

  const suggestedTokLabels = new Set(
    suggested
      .filter((el) => el?.kind === 'token' && (el.actor_id || el.label))
      .map((el) => String(el.actor_id || el.label).trim().toUpperCase())
  );
  const suggestedConeLabels = new Set(
    sightlines
      .filter((s) => s && s.kind === 'sightline_cone' && !String(s.id || '').startsWith('bg_sight_') && !String(s.id || '').startsWith('sl_'))
      .map((s) => String(s.label || '').trim().toUpperCase())
      .filter(Boolean)
  );

  let carrierAfterPos = null;
  for (const actEl of actual) {
    if (!actEl || typeof actEl !== 'object') continue;
    if (actEl.kind === 'token' && suggested.length < STRAT_LIMITS.maxSuggestedItems) {
      const lbl = String(actEl.actor_id || actEl.label || '').trim().toUpperCase();
      if (!lbl || suggestedTokLabels.has(lbl)) continue;
      const move = movedByActor.get(lbl) || null;
      const nextX = move ? move.x : actEl.x;
      const nextY = move ? move.y : actEl.y;
      const nextLevel = move?.level || actEl.level || 'upper';
      let nextYaw = aimAngleByActor.has(lbl) ? aimAngleByActor.get(lbl) : actEl.yaw_deg;
      if (nextYaw === undefined && move && move.fromX != null && move.fromY != null && Math.hypot(nextX - move.fromX, nextY - move.fromY) >= 8) {
        nextYaw = Math.round(((Math.atan2(nextY - move.fromY, nextX - move.fromX) * 180) / Math.PI) * 10) / 10;
      }
      const tokSide = actEl.side === 'CT' || actEl.side === 'T'
        ? actEl.side
        : (lbl.startsWith('CT') ? 'CT' : 'T');
      const sugTok = {
        id: uniqueId(`sug_tok_${lbl.toLowerCase()}`),
        kind: 'token',
        label: actEl.label,
        actor_id: actEl.actor_id || actEl.label,
        display_name: actEl.display_name || actEl.player_label || actEl.label,
        role_tag: TOKEN_ROLE_TAGS.includes(actEl.role_tag) ? actEl.role_tag : 'involved_ally',
        side: tokSide,
        x: nextX,
        y: nextY,
        level: nextLevel,
        inventory: actEl.inventory != null ? compactTokenInventory(actEl.inventory) : null,
        ...(nextYaw !== undefined && Number.isFinite(Number(nextYaw)) ? { yaw_deg: nextYaw } : {}),
        ...(actEl.player_label ? { player_label: actEl.player_label } : {}),
        ...(actEl.is_bomb_carrier === true ? { is_bomb_carrier: true } : {}),
      };
      if (actEl.is_bomb_carrier === true) {
        carrierAfterPos = { x: nextX, y: nextY, level: nextLevel };
      }
      suggested.push(sugTok);
      suggestedTokLabels.add(lbl);

      if (
        nextYaw !== undefined &&
        Number.isFinite(Number(nextYaw)) &&
        !suggestedConeLabels.has(lbl) &&
        sightlines.length < STRAT_LIMITS.maxSightlines
      ) {
        sightlines.push({
          id: uniqueId(`sug_fov_ctx_${lbl.toLowerCase()}`),
          kind: 'sightline_cone',
          position: { x: nextX, y: nextY },
          angle_deg: Number(nextYaw),
          fov_deg: 65,
          length_px: 120,
          opacity: 0.16,
          level: nextLevel,
          side: tokSide,
          label: actEl.label,
        });
        suggestedConeLabels.add(lbl);
      }
    }
  }

  // Carry bomb into After layer (if carrier moved, track carrier's After position)
  const hasSuggestedBomb = suggested.some((el) => el?.kind === 'bomb');
  if (!hasSuggestedBomb && suggested.length < STRAT_LIMITS.maxSuggestedItems) {
    const actBomb = actual.find((el) => el?.kind === 'bomb');
    if (actBomb) {
      const bx = actBomb.state === 'carried' && carrierAfterPos ? carrierAfterPos.x : actBomb.x;
      const by = actBomb.state === 'carried' && carrierAfterPos ? carrierAfterPos.y : actBomb.y;
      const blvl = actBomb.state === 'carried' && carrierAfterPos ? carrierAfterPos.level : (actBomb.level || 'upper');
      suggested.push({
        id: uniqueId('sug_bomb_ctx'),
        kind: 'bomb',
        x: bx,
        y: by,
        level: blvl,
        ...(actBomb.state ? { state: actBomb.state } : {}),
      });
    }
  }

  // Carry active contextual utility stamps (smoke / molotov) into After layer unless Coach replaced them
  const sugUtilCenters = [
    ...suggested.filter((el) => ['smoke', 'flash', 'molotov', 'he'].includes(el?.kind)).map((el) => ({ x: el.x, y: el.y, kind: el.kind })),
    ...utility.filter((u) => u?.landing && !String(u.id || '').startsWith('bg_uvec_')).map((u) => ({ x: u.landing.x, y: u.landing.y, kind: u.grenade })),
  ];
  if (criticalMomentKind !== 'utility_fail') {
    for (const actEl of actual) {
      if (suggested.length >= STRAT_LIMITS.maxSuggestedItems) break;
      if (!actEl || !['smoke', 'molotov'].includes(actEl.kind)) continue;
      const nearSug = sugUtilCenters.some((c) => c.kind === actEl.kind && Math.hypot(c.x - actEl.x, c.y - actEl.y) <= 45);
      if (!nearSug) {
        suggested.push({
          id: uniqueId(`sug_ustamp_${actEl.kind}`),
          kind: actEl.kind,
          x: actEl.x,
          y: actEl.y,
          level: actEl.level || 'upper',
          ...(actEl.radius != null ? { radius: actEl.radius } : {}),
        });
      }
    }
  }

  return {
    ...boardDoc,
    layers: {
      ...boardDoc.layers,
      suggested: suggested.slice(0, STRAT_LIMITS.maxSuggestedItems),
      sightlines: sightlines.slice(0, STRAT_LIMITS.maxSightlines),
      utility: utility.slice(0, STRAT_LIMITS.maxUtilityVectors),
    },
  };
}

export function compileStratDiagramToolCall({
  toolArgs = {},
  deepDoc = null,
  overviewDoc = null,
  coachSceneContext = null,
  incidentFrame = null,
  scope = 'solo',
  locale = 'fa',
  nowIso = null,
  criticalMomentKind = '',
} = {}) {
  const safeScope = scope === 'club' ? 'club' : 'solo';
  const { mapInfo, groundedBefore, effectiveLevel, anchor } = resolveBeforeSceneForStrat({
    toolArgs,
    deepDoc,
    overviewDoc,
    coachSceneContext,
    incidentFrame,
    locale,
  });

  const hasSemanticActions = Array.isArray(toolArgs?.actions) && toolArgs.actions.length > 0;
  const hasLegacyElements = Array.isArray(toolArgs?.elements) && toolArgs.elements.length > 0;
  const defaultSide = normalizeSide(toolArgs?.side, 'T');

  let rawElements = [];
  const rejectedReasons = [];
  const collectedWarnings = [];
  const pushWarning = (w) => {
    const clean = sanitizeShortLabel(w, STRAT_LIMITS.maxGroundingWarningLen);
    if (clean && !collectedWarnings.includes(clean) && collectedWarnings.length < MAX_GROUNDING_WARNINGS) {
      collectedWarnings.push(clean);
    }
  };

  if (hasSemanticActions) {
    const resolved = resolveSemanticActionsToRawElements({
      toolArgs: { ...toolArgs, mapSlug: toolArgs?.mapSlug || mapInfo.mapSlug },
      groundedBefore,
      preferredLevel: effectiveLevel,
    });
    rawElements = resolved.rawElements;
    for (const u of resolved.unresolvedActions) {
      rejectedReasons.push({
        source: 'semantic_resolver',
        id: `action_${u.step}_${u.index + 1}`,
        step: u.step,
        kind: u.kind,
        errorCode: u.errorCode,
        reason: u.reason,
      });
    }
    for (const w of resolved.warnings) pushWarning(w);
  } else if (hasLegacyElements) {
    rawElements = normalizeLegacyElementsToRaw(
      toolArgs.elements,
      defaultSide,
      effectiveLevel,
      mapInfo.isMultiLevel
    );
  } else {
    rejectedReasons.push({
      source: 'compiler',
      id: 'actions',
      step: null,
      kind: 'actions',
      errorCode: 'MISSING_REQUIRED_FIELD',
      reason: 'Neither actions[] nor legacy elements[] were provided to strat-compiler.',
    });
  }

  const isGroundedMoment = Boolean(groundedBefore?.available === true);
  const rawRequestedMode = String(toolArgs?.mode || '').trim().toLowerCase();
  const isNextRoundTemplate = rawRequestedMode === UTILITY_MODES.NEXT_ROUND_TEMPLATE;
  // Action 8.1.8 (Product Decision #2): template_requires_buy is DISABLED for grounded current-moment After scenes
  const strictActualInventoryOnly = isGroundedMoment || !isNextRoundTemplate;
  const validatorMode = isNextRoundTemplate && !isGroundedMoment
    ? UTILITY_MODES.NEXT_ROUND_TEMPLATE
    : UTILITY_MODES.STRICT_CURRENT_MOMENT;

  const spatialRes = validateSpatialElements(mapInfo.mapName, rawElements, {
    mode: validatorMode,
    strictActualInventoryOnly,
    allowTemplateRequiresBuy: !strictActualInventoryOnly,
    defaultLevel: effectiveLevel,
    groundedBefore,
    focusInventory: groundedBefore?.focusInventory ?? null,
    focusPlayerId: groundedBefore?.focusPlayerId ?? null,
    focusSlot: groundedBefore?.focusPlayer?.slotLabel ?? null,
    routeAStar: true,
  });

  for (const r of spatialRes.rejected) {
    rejectedReasons.push({
      source: 'spatial_validator',
      id: r.id || `el_${r.index ?? 0}`,
      kind: r.kind || 'unknown',
      errorCode: r.code || 'SPATIAL_REJECTED',
      reason: r.reason || 'Rejected by spatial-validator',
      ...(r.field ? { field: r.field } : {}),
    });
  }
  for (const w of spatialRes.grounding_report?.warnings || []) {
    pushWarning(w);
  }

  const seenIds = new Set();
  const layers = {
    actual: [],
    suggested: [],
    utility: [],
    sightlines: [],
    timing: [],
  };

  // Inject grounded Before scene layers (actual players/bomb/stamps + Before utility/sightlines)
  for (const el of groundedBefore?.layers?.actual || []) {
    dedupePush(layers.actual, seenIds, { ...el }, STRAT_LIMITS.maxActualItems);
  }
  for (const el of groundedBefore?.layers?.utility || []) {
    dedupePush(layers.utility, seenIds, { ...el }, STRAT_LIMITS.maxUtilityVectors);
  }
  for (const el of groundedBefore?.layers?.sightlines || []) {
    dedupePush(layers.sightlines, seenIds, { ...el }, STRAT_LIMITS.maxSightlines);
  }

  // Action 8.1.10 — Build server-locked steps[] with canonical actor identity & CS2 physics telemetry
  // BEFORE packing layers so rewritten step reasons carry cleanly onto packed elements.
  const lockedSteps = buildLockedCoachingSteps(spatialRes.accepted, {
    groundedBefore,
    mapInfo,
    defaultSide,
    effectiveLevel,
    pushWarning,
  });

  // Pack validated After elements into exact strat.schema.v2 v2.1 layers
  const tokenCounter = { T: 0, CT: 0 };
  const suggestedUtilityStart = layers.utility.length;
  for (const el of spatialRes.accepted) {
    packValidatedElementIntoLayers(el, layers, seenIds, {
      isMultiLevel: mapInfo.isMultiLevel,
      mapName: mapInfo.mapName,
      defaultSide,
      tokenCounter,
      groundedPlayers: groundedBefore?.players || [],
    });
  }

  const newAfterUtility = layers.utility.slice(suggestedUtilityStart);
  const usedCalloutAnchor = rawElements.some(
    (el) => typeof el.location_source === 'string' && el.location_source.includes('callout_catalog')
  );
  const groundingMode =
    groundedBefore?.grounding_fidelity === 'live_snapshot' || groundedBefore?.grounding_fidelity === 'deep_snapshot'
      ? 'demo_snapshot'
      : usedCalloutAnchor
        ? 'callout_anchored'
        : 'schematic';

  const invCheck = aggregateInventoryCheck(newAfterUtility, rejectedReasons);
  const hasRealGrounding = groundingMode === 'demo_snapshot' || groundingMode === 'callout_anchored';
  const confidence =
    rejectedReasons.length > 0 || !hasRealGrounding
      ? 'low'
      : collectedWarnings.length > 0
        ? 'medium'
        : 'high';

  const primaryMoveStep = lockedSteps.find((s) => s.kind === 'move_player') || null;
  const primaryAnchor = sanitizeShortLabel(
    anchor?.callout || groundedBefore?.focusPlayer?.callout || lockedSteps[0]?.callout_anchor || '',
    STRAT_LIMITS.maxCalloutAnchorLen
  );
  const summaryAllowedCallouts = [
    anchor?.callout,
    ...((groundedBefore?.players || []).map((p) => p?.callout)),
    ...spatialRes.accepted.flatMap((el) => [el?.callout_anchor, el?.fromCallout, el?.toCallout, el?.aimAtCallout]),
  ].filter(Boolean);

  const rawProblemSummary = toolArgs?.problemSummary || '';
  const rawCorrectionSummary = toolArgs?.correctionSummary || toolArgs?.notes || toolArgs?.title || '';
  const lockedProblem = lockTelemetryClaimsInText(rawProblemSummary, {
    mapSlug: mapInfo.mapSlug,
    level: effectiveLevel,
    distance_m: primaryMoveStep?.distance_m ?? null,
    walkable_path_m: primaryMoveStep?.walkable_path_m ?? null,
    travel_sec: primaryMoveStep?.travel_sec ?? null,
    callout_anchor: primaryAnchor,
    allowedCallouts: summaryAllowedCallouts,
    hasGroundedCallout: Boolean(groundedBefore?.available && primaryAnchor),
  });
  const lockedCorrection = lockTelemetryClaimsInText(rawCorrectionSummary, {
    mapSlug: mapInfo.mapSlug,
    level: effectiveLevel,
    distance_m: primaryMoveStep?.distance_m ?? null,
    walkable_path_m: primaryMoveStep?.walkable_path_m ?? null,
    travel_sec: primaryMoveStep?.travel_sec ?? null,
    callout_anchor: primaryAnchor,
    allowedCallouts: summaryAllowedCallouts,
    hasGroundedCallout: Boolean(groundedBefore?.available && primaryAnchor),
  });
  if (lockedProblem.locked || lockedCorrection.locked) {
    pushWarning(STEP_TELEMETRY_LOCKED_WARNING);
  }

  const coachingSummary = sanitizeStratCoachingSummary({
    ...(lockedProblem.text ? { problem_summary: lockedProblem.text } : {}),
    ...(lockedCorrection.text ? { correction_summary: lockedCorrection.text } : {}),
    ...(toolArgs?.expectedOutcome ? { expected_outcome: toolArgs.expectedOutcome } : {}),
    grounding_mode: groundingMode,
    inventory_check: invCheck,
    confidence,
    ...(lockedSteps.length > 0 ? { steps: lockedSteps } : {}),
  });

  const normLocale = normalizeServerLocale(locale) || 'fa';
  const blockedUnverifiedUtil = rejectedReasons.some((r) => r.errorCode === 'UTILITY_INVENTORY_UNVERIFIED_BLOCKED');
  const blockedMissingUtil = rejectedReasons.some((r) => r.errorCode === 'UTILITY_NOT_IN_INVENTORY');
  if (blockedUnverifiedUtil) pushWarning('UTILITY_INVENTORY_UNVERIFIED_BLOCKED');
  if (blockedMissingUtil) pushWarning('UTILITY_NOT_IN_INVENTORY');

  let inventoryNoteText = groundedBefore?.legacy_reason_text || null;
  if (blockedUnverifiedUtil) {
    inventoryNoteText = tServer(normLocale, 'sceneInvBlockedUnverified');
  } else if (blockedMissingUtil) {
    inventoryNoteText = tServer(normLocale, 'sceneInvBlockedMissing');
  }

  const groundingReport = sanitizeStratGroundingReport({
    snapped_count: Math.min(STRAT_LIMITS.maxGroundingCount, spatialRes.grounding_report?.snapped_count ?? 0),
    rejected_count: Math.min(STRAT_LIMITS.maxGroundingCount, rejectedReasons.length),
    astar_routed_count: Math.min(STRAT_LIMITS.maxGroundingCount, spatialRes.grounding_report?.astar_routed_count ?? 0),
    warnings: collectedWarnings,
    frame_source: groundedBefore?.frame_source || 'none',
    inventory_scope: groundedBefore?.inventory_scope || 'unavailable',
    ...(groundedBefore?.legacy_reason_code ? { legacy_reason_code: groundedBefore.legacy_reason_code } : {}),
    ...(inventoryNoteText ? { inventory_note: inventoryNoteText } : {}),
  });

  const ts = typeof nowIso === 'string' && nowIso.trim() ? nowIso.trim() : new Date().toISOString();
  const docId = sanitizeIdToken(
    `strat_coach_${mapInfo.mapSlug}_${anchor?.roundNumber ?? 0}_${(anchor?.tick ?? 0) % 100000}`,
    'strat_coach_draft'
  );
  const sourceContext = buildSourceContextV2(anchor, groundedBefore);
  const hasActual = layers.actual.length > 0;
  const compiledCount = spatialRes.accepted.length;

  let compiledBoardDoc = {
    schema_version: STRAT_SCHEMA_V2_VERSION,
    id: docId,
    scope: safeScope,
    title: sanitizeShortLabel(toolArgs?.title || `${mapInfo.mapSlug} Tactical Plan`, STRAT_LIMITS.maxTitleLen),
    slug: mapInfo.mapSlug,
    map: mapInfo.mapName,
    level: mapInfo.isMultiLevel ? effectiveLevel : 'upper',
    side: defaultSide,
    source_context: sourceContext,
    ...(hasActual ? { compare_mode: 'overlay' } : {}),
    is_coach_draft: true,
    layers,
    layer_visibility: { ...DEFAULT_STRAT_LAYER_VISIBILITY },
    ...(coachingSummary ? { coaching_summary: coachingSummary } : {}),
    ...(groundingReport ? { grounding_report: groundingReport } : {}),
    notes: sanitizeShortLabel(toolArgs?.notes || '', STRAT_LIMITS.maxNotesLen),
    createdAt: ts,
    updatedAt: ts,
  };

  // Action 8.1.7 — Single unified Delta-on-Before engine for both AI Coach & Handoff paths
  if (hasActual) {
    compiledBoardDoc = enrichCompiledSuggestedScene(compiledBoardDoc, spatialRes.accepted, {
      criticalMomentKind,
    });
  }

  const ok = compiledCount > 0 && rejectedReasons.length === 0;
  const needsCorrection = rejectedReasons.length > 0;
  const status = ok
    ? 'compiled'
    : compiledCount > 0
      ? 'partial_with_rejections'
      : 'needs_correction';

  return {
    ok,
    needsCorrection,
    status,
    compilerVersion: STRAT_COMPILER_VERSION,
    compiledBoardDoc: compiledCount > 0 || hasActual ? compiledBoardDoc : null,
    rejectedReasons,
    groundingReport,
    coachingSummary,
    groundedBefore,
    warnings: collectedWarnings,
  };
}

function deltaSideColor(side) {
  return side === 'CT' ? '#38bdf8' : '#f59e0b';
}

function defaultDeltaUtilRadius(grenade) {
  if (grenade === 'smoke') return 28;
  if (grenade === 'molotov') return 24;
  if (grenade === 'flash') return 20;
  return 22;
}

/**
 * v8.2 Action 8.2.8 — Applies a validated Minimal Delta Patch onto an untouched copy
 * of a frozen real Before scene. Never fabricates center-of-map moves or auto-FOV cones,
 * never modifies locked opponents or active world utility/bomb, and locks CS2 physics
 * telemetry + real display_name values inside coaching_summary.steps[].
 */
export function applyDeltaPatchToFrozenScene({
  groundedBefore = null,
  deltaPatch = null,
  mapInfo = null,
  effectiveLevel = null,
  anchor = null,
  scope = 'solo',
  locale = 'fa',
  title = '',
  problemSummary = '',
  expectedOutcome = '',
  nowIso = null,
} = {}) {
  const safeScope = scope === 'club' ? 'club' : 'solo';
  const normLocale = normalizeServerLocale(locale) || 'fa';
  const resolvedMapInfo = mapInfo && mapInfo.mapName && mapInfo.mapSlug
    ? mapInfo
    : resolveSceneMapMeta({
        mapSlug: groundedBefore?.mapSlug || anchor?.mapSlug || null,
        anchor,
      });
  const isMulti = Boolean(groundedBefore?.isMultiLevel ?? resolvedMapInfo.isMultiLevel);
  const resolvedLevel = isMulti
    ? normalizeLevel(effectiveLevel || groundedBefore?.level || anchor?.level || 'upper')
    : 'upper';
  const ts = typeof nowIso === 'string' && nowIso.trim() ? nowIso.trim() : new Date().toISOString();

  if (!groundedBefore || groundedBefore.available !== true) {
    return {
      ok: false,
      aiPatchStatus: 'unavailable',
      strategyChoice: null,
      compilerVersion: STRAT_COMPILER_VERSION,
      compiledBoardDoc: null,
      acceptedPatches: [],
      rejectedReasons: [{
        source: 'delta_compiler',
        id: 'before_scene',
        errorCode: groundedBefore?.error_code || 'REPLAY_FRAMES_REQUIRED',
        reason: 'Frozen real Before scene is required before applying a deltaPatch.',
      }],
      locks: null,
      groundingReport: null,
      coachingSummary: null,
      groundedBefore,
      warnings: [groundedBefore?.error_code || 'REPLAY_FRAMES_REQUIRED'],
    };
  }

  const locks = buildImmutableLocksSnapshot(groundedBefore);
  const hasPatchInput = Boolean(deltaPatch && typeof deltaPatch === 'object');
  const enforcement = hasPatchInput
    ? enforceDeltaPatchLocks(deltaPatch, {
        groundedBefore,
        locks,
        mapName: resolvedMapInfo.mapName || groundedBefore.mapName,
      })
    : null;

  const acceptedPatches = enforcement ? enforcement.acceptedPatches : [];
  const rejectedPatches = enforcement ? enforcement.rejectedPatches : [];
  const rejectedReasons = (enforcement?.errors || []).map((err, i) => ({
    source: 'delta_lock',
    id: err.player_id || err.field || `delta_${err.index ?? i}`,
    kind: err.op || err.kind || 'delta_patch',
    errorCode: err.code || 'INVALID_DELTA_PATCH_SCHEMA',
    reason: err.message || 'Rejected by v8.2 immutable reality lock.',
  }));
  const warnings = [];
  const pushWarn = (w) => {
    const clean = sanitizeShortLabel(w, STRAT_LIMITS.maxGroundingWarningLen);
    if (clean && !warnings.includes(clean) && warnings.length < MAX_GROUNDING_WARNINGS) {
      warnings.push(clean);
    }
  };
  for (const w of groundedBefore.warnings || []) pushWarn(w);
  for (const w of enforcement?.warnings || []) pushWarn(w);

  const friendlySide = locks.friendly_side || normalizeSide(groundedBefore.focusPlayer?.side, 'T');
  const friendlyKeySet = new Set(locks.friendly_player_ids.map((id) => normalizeLockPlayerId(id)));
  const opponentKeySet = new Set(locks.lockedOpponents.map((o) => o.player_key || normalizeLockPlayerId(o.player_id)));

  // Map normalized slotLabel / playerId -> player metadata from frozen Before
  const playerBySlot = new Map();
  const playerByKey = new Map();
  for (const p of Array.isArray(groundedBefore.players) ? groundedBefore.players : []) {
    if (!p || typeof p !== 'object') continue;
    const pid = String(p.playerId || p.player_id || p.slotLabel || '').trim();
    const key = normalizeLockPlayerId(pid);
    const slot = String(p.slotLabel || p.label || '').trim().toUpperCase();
    const displayName = sanitizeShortLabel(p.displayName || p.display_name || p.player_label || slot || pid, STRAT_LIMITS.maxDisplayNameLen) || slot || pid;
    const side = normalizeSide(p.side, friendlySide);
    const info = {
      playerId: pid,
      key,
      slotLabel: slot || `${side}1`,
      displayName,
      side,
      roleTag: TOKEN_ROLE_TAGS.includes(p.roleTag || p.role_tag) ? (p.roleTag || p.role_tag) : (side === friendlySide ? 'involved_ally' : 'involved_enemy'),
      isOpponent: opponentKeySet.has(key) || side !== friendlySide,
      isBombCarrier: Boolean(p.isBombCarrier),
      inventory: p.inventory != null ? compactTokenInventory(p.inventory) : null,
      yawDeg: toFiniteNumber(p.yawDeg ?? p.yaw_deg),
      level: isMulti ? normalizeLevel(p.level || resolvedLevel) : 'upper',
    };
    if (key) playerByKey.set(key, info);
    if (slot) playerBySlot.set(slot, info);
  }

  const seenIds = new Set();
  const layers = {
    actual: [],
    suggested: [],
    utility: [],
    sightlines: [],
    timing: [],
  };

  // 1. Copy frozen Before verbatim into layers.actual (with patch_source: 'frozen_before')
  for (const el of groundedBefore.layers?.actual || []) {
    if (!el || typeof el !== 'object') continue;
    dedupePush(layers.actual, seenIds, {
      ...el,
      locked: true,
      patch_source: 'frozen_before',
    }, STRAT_LIMITS.maxActualItems);
  }
  for (const el of groundedBefore.layers?.utility || []) {
    if (!el || typeof el !== 'object') continue;
    dedupePush(layers.utility, seenIds, {
      ...el,
      locked: true,
      patch_source: 'frozen_before',
    }, STRAT_LIMITS.maxUtilityVectors);
  }
  for (const el of groundedBefore.layers?.sightlines || []) {
    if (!el || typeof el !== 'object') continue;
    dedupePush(layers.sightlines, seenIds, {
      ...el,
      locked: true,
      patch_source: 'frozen_before',
    }, STRAT_LIMITS.maxSightlines);
  }

  // 2. Seed layers.suggested as an EXACT copy of frozen Before (tokens, bomb, active world utility)
  const suggestedTokenByKey = new Map();
  let carrierKey = null;
  for (const el of groundedBefore.layers?.actual || []) {
    if (!el || typeof el !== 'object') continue;
    if (el.kind === 'token') {
      const slot = String(el.label || el.actor_id || '').trim().toUpperCase();
      const meta = playerBySlot.get(slot) || playerByKey.get(normalizeLockPlayerId(el.actor_id || el.label)) || null;
      const key = meta?.key || normalizeLockPlayerId(el.actor_id || el.label);
      const isOpp = meta ? meta.isOpponent : !friendlyKeySet.has(key);
      const copiedToken = {
        ...el,
        id: sanitizeIdToken(`sug_tok_${(slot || key || 'p').toLowerCase()}`, 'sug_tok'),
        display_name: meta?.displayName || el.display_name || el.player_label || el.label,
        role_tag: meta?.roleTag || (TOKEN_ROLE_TAGS.includes(el.role_tag) ? el.role_tag : (isOpp ? 'involved_enemy' : 'involved_ally')),
        side: meta?.side || normalizeSide(el.side, isOpp ? (friendlySide === 'T' ? 'CT' : 'T') : friendlySide),
        level: isMulti ? normalizeLevel(el.level || resolvedLevel) : 'upper',
        locked: isOpp,
        patch_source: 'frozen_before',
      };
      if (copiedToken.is_bomb_carrier === true && key) carrierKey = key;
      dedupePush(layers.suggested, seenIds, copiedToken, STRAT_LIMITS.maxSuggestedItems);
      const storedTok = layers.suggested[layers.suggested.length - 1];
      if (key) suggestedTokenByKey.set(key, storedTok);
      if (slot && !suggestedTokenByKey.has(slot)) suggestedTokenByKey.set(slot, storedTok);
    } else if (el.kind === 'smoke' || el.kind === 'molotov' || el.kind === 'flash' || el.kind === 'he') {
      dedupePush(layers.suggested, seenIds, {
        ...el,
        id: sanitizeIdToken(`sug_${el.kind}_${el.id || 'w'}`, `sug_${el.kind}`),
        level: isMulti ? normalizeLevel(el.level || resolvedLevel) : 'upper',
        locked: true,
        patch_source: 'frozen_before',
      }, STRAT_LIMITS.maxSuggestedItems);
    } else if (el.kind === 'bomb') {
      dedupePush(layers.suggested, seenIds, {
        ...el,
        id: sanitizeIdToken('sug_bomb_locked', 'sug_bomb_locked'),
        level: isMulti ? normalizeLevel(el.level || resolvedLevel) : 'upper',
        locked: true,
        patch_source: 'frozen_before',
      }, STRAT_LIMITS.maxSuggestedItems);
    }
  }

  // 3. Apply ONLY validated friendly patches; NEVER touch locked opponents or world state
  const lockedSteps = [];
  let stepOrder = 0;
  let movedCarrierPos = null;
  let anyAStar = 0;

  for (let i = 0; i < acceptedPatches.length; i += 1) {
    const patch = acceptedPatches[i];
    const pKey = normalizeLockPlayerId(patch.player_id);
    const meta = playerByKey.get(pKey) || playerBySlot.get(String(patch.slot_label || '').toUpperCase()) || null;
    const tok = suggestedTokenByKey.get(pKey) || (meta?.slotLabel ? suggestedTokenByKey.get(meta.slotLabel) : null) || null;
    const side = meta?.side || normalizeSide(patch.side, friendlySide);
    const displayName = sanitizeShortLabel(meta?.displayName || patch.display_name || patch.slot_label || patch.player_id, STRAT_LIMITS.maxDisplayNameLen);
    const actorLabel = meta?.slotLabel || patch.slot_label || `${side}1`;
    const color = deltaSideColor(side);
    stepOrder += 1;

    if (patch.op === 'move_friendly') {
      const routePts = Array.isArray(patch.route_points) && patch.route_points.length >= 2
        ? patch.route_points.map((pt) => ({ x: round1(pt.x), y: round1(pt.y) }))
        : [{ x: round1(patch.from.x), y: round1(patch.from.y) }, { x: round1(patch.to.x), y: round1(patch.to.y) }];
      const tele = computeLockedMoveTelemetry(
        { points: routePts, path_m: patch.path_m },
        resolvedMapInfo.mapName || groundedBefore.mapName
      );
      if (patch.astar_routed) anyAStar += 1;

      if (tok) {
        tok.x = round1(patch.to.x);
        tok.y = round1(patch.to.y);
        tok.level = isMulti ? normalizeLevel(patch.level || tok.level) : 'upper';
        tok.locked = false;
        tok.patch_source = 'ai_delta';
        tok.step_order = Math.min(STRAT_LIMITS.maxStepOrder, stepOrder);
        tok.reason = sanitizeShortLabel(patch.reason, STRAT_LIMITS.maxReasonLen);
        if (carrierKey && pKey === carrierKey) {
          movedCarrierPos = { x: tok.x, y: tok.y, level: tok.level };
        }
      }

      const arrEl = {
        id: sanitizeIdToken(`delta_arr_${actorLabel.toLowerCase()}_${stepOrder}`, 'delta_arr'),
        kind: 'arrow',
        points: routePts,
        color,
        level: isMulti ? normalizeLevel(patch.level || resolvedLevel) : 'upper',
        actor_id: patch.player_id,
        actor_label: actorLabel,
        display_name: displayName,
        ...(tele.distance_m !== null ? { distance_m: tele.distance_m } : {}),
        ...(tele.walkable_path_m !== null ? { walkable_path_m: tele.walkable_path_m } : {}),
        ...(tele.travel_sec !== null ? { travel_sec: tele.travel_sec } : {}),
        step_order: Math.min(STRAT_LIMITS.maxStepOrder, stepOrder),
        reason: sanitizeShortLabel(patch.reason, STRAT_LIMITS.maxReasonLen),
        locked: false,
        patch_source: 'ai_delta',
      };
      dedupePush(layers.suggested, seenIds, arrEl, STRAT_LIMITS.maxSuggestedItems);

      lockedSteps.push({
        step_order: Math.min(STRAT_LIMITS.maxStepOrder, stepOrder),
        kind: 'move_player',
        actor_id: patch.player_id,
        actor_label: actorLabel,
        display_name: displayName,
        side,
        ...(tele.distance_m !== null ? { distance_m: tele.distance_m } : {}),
        ...(tele.walkable_path_m !== null ? { walkable_path_m: tele.walkable_path_m } : {}),
        ...(tele.travel_sec !== null ? { travel_sec: tele.travel_sec } : {}),
        reason: sanitizeShortLabel(patch.reason, STRAT_LIMITS.maxReasonLen),
      });
      continue;
    }

    if (patch.op === 'reaim_friendly') {
      const originX = tok ? tok.x : round1(patch.origin.x);
      const originY = tok ? tok.y : round1(patch.origin.y);
      const coneLevel = isMulti ? normalizeLevel(tok?.level || patch.origin.level || resolvedLevel) : 'upper';
      if (tok) {
        tok.yaw_deg = round1(patch.angle_deg);
        tok.locked = false;
        tok.patch_source = 'ai_delta';
      }
      const coneEl = {
        id: sanitizeIdToken(`delta_fov_${actorLabel.toLowerCase()}_${stepOrder}`, 'delta_fov'),
        kind: 'sightline_cone',
        position: { x: originX, y: originY },
        angle_deg: round1(patch.angle_deg),
        fov_deg: Math.max(5, Math.min(140, round1(patch.fov_deg || DEFAULT_SIGHTLINE_FOV_DEG))),
        length_px: DEFAULT_SIGHTLINE_LENGTH_PX,
        opacity: 0.30,
        level: coneLevel,
        side,
        color,
        actor_id: patch.player_id,
        actor_label: actorLabel,
        display_name: displayName,
        label: sanitizeShortLabel(displayName, STRAT_LIMITS.maxLabelLen),
        step_order: Math.min(STRAT_LIMITS.maxStepOrder, stepOrder),
        reason: sanitizeShortLabel(patch.reason, STRAT_LIMITS.maxReasonLen),
        locked: false,
        patch_source: 'ai_delta',
      };
      dedupePush(layers.sightlines, seenIds, coneEl, STRAT_LIMITS.maxSightlines);

      lockedSteps.push({
        step_order: Math.min(STRAT_LIMITS.maxStepOrder, stepOrder),
        kind: 'hold_angle',
        actor_id: patch.player_id,
        actor_label: actorLabel,
        display_name: displayName,
        side,
        reason: sanitizeShortLabel(patch.reason, STRAT_LIMITS.maxReasonLen),
      });
      continue;
    }

    if (patch.op === 'use_owned_utility') {
      const originX = tok ? tok.x : round1(patch.origin.x);
      const originY = tok ? tok.y : round1(patch.origin.y);
      const utilLevel = isMulti ? normalizeLevel(patch.level || tok?.level || resolvedLevel) : 'upper';
      const uVecEl = {
        id: sanitizeIdToken(`delta_util_${patch.grenade}_${stepOrder}`, 'delta_util'),
        kind: 'utility_vector',
        grenade: patch.grenade,
        origin: { x: originX, y: originY },
        landing: { x: round1(patch.landing.x), y: round1(patch.landing.y) },
        radius: defaultDeltaUtilRadius(patch.grenade),
        level: utilLevel,
        side,
        inventory_check: 'verified',
        ...(patch.throw_style ? { throw_style: patch.throw_style } : {}),
        actor_id: patch.player_id,
        actor_label: actorLabel,
        display_name: displayName,
        label: sanitizeShortLabel(`${displayName} ${patch.grenade}`, STRAT_LIMITS.maxLabelLen),
        step_order: Math.min(STRAT_LIMITS.maxStepOrder, stepOrder),
        reason: sanitizeShortLabel(patch.reason, STRAT_LIMITS.maxReasonLen),
        locked: false,
        patch_source: 'ai_delta',
      };
      dedupePush(layers.utility, seenIds, uVecEl, STRAT_LIMITS.maxUtilityVectors);

      lockedSteps.push({
        step_order: Math.min(STRAT_LIMITS.maxStepOrder, stepOrder),
        kind: 'throw_utility',
        actor_id: patch.player_id,
        actor_label: actorLabel,
        display_name: displayName,
        side,
        reason: sanitizeShortLabel(patch.reason, STRAT_LIMITS.maxReasonLen),
      });
      continue;
    }

    if (patch.op === 'hold_timing') {
      const tPos = tok ? { x: tok.x, y: tok.y } : { x: 512, y: 512 };
      const tLevel = isMulti ? normalizeLevel(tok?.level || resolvedLevel) : 'upper';
      const tmLabel = sanitizeShortLabel(`+${patch.wait_sec}s ${displayName}`, STRAT_LIMITS.maxLabelLen) || `+${patch.wait_sec}s`;
      const tmEl = {
        id: sanitizeIdToken(`delta_tm_${actorLabel.toLowerCase()}_${stepOrder}`, 'delta_tm'),
        kind: 'timing_marker',
        phase: 'phase_1',
        offset_sec: Math.max(0, Math.min(120, round2(patch.wait_sec))),
        position: tPos,
        level: tLevel,
        side,
        ...(tok?.id ? { target_item_id: tok.id } : {}),
        label: tmLabel,
        step_order: Math.min(STRAT_LIMITS.maxStepOrder, stepOrder),
        reason: sanitizeShortLabel(patch.reason, STRAT_LIMITS.maxReasonLen),
        locked: false,
        patch_source: 'ai_delta',
      };
      dedupePush(layers.timing, seenIds, tmEl, STRAT_LIMITS.maxTimingMarkers);

      lockedSteps.push({
        step_order: Math.min(STRAT_LIMITS.maxStepOrder, stepOrder),
        kind: 'place_marker',
        actor_id: patch.player_id,
        actor_label: actorLabel,
        display_name: displayName,
        side,
        reason: sanitizeShortLabel(patch.reason, STRAT_LIMITS.maxReasonLen),
      });
    }
  }

  // Carry bomb only when state is 'carried' and the carrier actually moved
  if (movedCarrierPos) {
    const sugBomb = layers.suggested.find((el) => el?.kind === 'bomb' && el.state === 'carried');
    if (sugBomb) {
      sugBomb.x = movedCarrierPos.x;
      sugBomb.y = movedCarrierPos.y;
      sugBomb.level = movedCarrierPos.level;
    }
  }

  const aiPatchStatus = !hasPatchInput
    ? 'unavailable'
    : acceptedPatches.length > 0 && rejectedReasons.length === 0
      ? 'applied'
      : acceptedPatches.length > 0
        ? 'partial'
        : 'rejected';

  const blockedUnverifiedUtil = rejectedReasons.some((r) => r.errorCode === 'UTILITY_INVENTORY_UNVERIFIED_BLOCKED');
  const blockedMissingUtil = rejectedReasons.some((r) => r.errorCode === 'UTILITY_NOT_IN_INVENTORY');
  let inventoryNoteText = groundedBefore.legacy_reason_text || null;
  if (blockedUnverifiedUtil) {
    inventoryNoteText = tServer(normLocale, 'sceneInvBlockedUnverified');
  } else if (blockedMissingUtil) {
    inventoryNoteText = tServer(normLocale, 'sceneInvBlockedMissing');
  }

  const hasUtilPatch = acceptedPatches.some((p) => p.op === 'use_owned_utility');
  const invCheck = hasUtilPatch
    ? 'verified'
    : (blockedMissingUtil || blockedUnverifiedUtil ? 'unverified' : (groundedBefore.inventory_scope === 'all_alive' ? 'verified' : 'partial'));
  const confidence = aiPatchStatus === 'applied' && warnings.length === 0
    ? 'high'
    : (aiPatchStatus === 'applied' || aiPatchStatus === 'partial' ? 'medium' : 'low');

  const correctionSummary = enforcement?.summary_reason
    ? sanitizeShortLabel(enforcement.summary_reason, STRAT_LIMITS.maxCorrectionSummaryLen)
    : '';
  const coachingSummary = sanitizeStratCoachingSummary({
    ...(problemSummary ? { problem_summary: problemSummary } : {}),
    ...(correctionSummary ? { correction_summary: correctionSummary } : {}),
    ...(expectedOutcome ? { expected_outcome: expectedOutcome } : {}),
    grounding_mode: 'demo_snapshot',
    inventory_check: invCheck,
    confidence,
    ...(lockedSteps.length > 0 ? { steps: lockedSteps.slice(0, STRAT_LIMITS.maxStepOrder) } : {}),
  });

  const groundingReport = sanitizeStratGroundingReport({
    snapped_count: Math.min(STRAT_LIMITS.maxGroundingCount, enforcement?.groundingDelta?.snapped_count ?? 0),
    rejected_count: Math.min(STRAT_LIMITS.maxGroundingCount, rejectedReasons.length),
    astar_routed_count: Math.min(STRAT_LIMITS.maxGroundingCount, anyAStar),
    warnings,
    frame_source: groundedBefore.frame_source || 'incident_frame',
    inventory_scope: groundedBefore.inventory_scope || 'unavailable',
    ...(groundedBefore.legacy_reason_code ? { legacy_reason_code: groundedBefore.legacy_reason_code } : {}),
    ...(inventoryNoteText ? { inventory_note: inventoryNoteText } : {}),
  });

  const mapSlug = resolvedMapInfo.mapSlug || groundedBefore.mapSlug || 'mirage';
  const mapName = resolvedMapInfo.mapName || groundedBefore.mapName || `de_${mapSlug}`;
  const docId = sanitizeIdToken(
    `strat_delta_${mapSlug}_${anchor?.roundNumber ?? groundedBefore.roundNumber ?? 0}_${(anchor?.tick ?? groundedBefore.tick ?? 0) % 100000}`,
    'strat_delta_draft'
  );
  const compiledBoardDoc = {
    schema_version: STRAT_SCHEMA_V2_VERSION,
    id: docId,
    scope: safeScope,
    title: sanitizeShortLabel(title || `${mapSlug} Frozen Delta`, STRAT_LIMITS.maxTitleLen),
    slug: mapSlug,
    map: mapName,
    level: resolvedLevel,
    side: friendlySide,
    source_context: buildSourceContextV2(anchor, groundedBefore),
    compare_mode: 'overlay',
    is_coach_draft: true,
    layers,
    layer_visibility: { ...DEFAULT_STRAT_LAYER_VISIBILITY },
    ...(coachingSummary ? { coaching_summary: coachingSummary } : {}),
    ...(groundingReport ? { grounding_report: groundingReport } : {}),
    notes: correctionSummary ? sanitizeShortLabel(correctionSummary, STRAT_LIMITS.maxNotesLen) : '',
    createdAt: ts,
    updatedAt: ts,
  };

  return {
    ok: aiPatchStatus === 'applied',
    aiPatchStatus,
    strategyChoice: enforcement?.strategy_choice || null,
    compilerVersion: STRAT_COMPILER_VERSION,
    compiledBoardDoc,
    acceptedPatches,
    rejectedReasons,
    locks,
    groundingReport,
    coachingSummary,
    groundedBefore,
    warnings,
  };
}


