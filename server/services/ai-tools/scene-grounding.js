/* MatchMind CS2 — Server-Side Scene Grounding Builder (v8.0 Phase 1 · Action 1.2.1)
 * (/server/services/ai-tools/scene-grounding.js)
 *
 * Pure, cycle-free module converting live CoachSceneContext snapshots, deep demo
 * frame snapshots (snapshots_by_player), or round events (kill / utility_throws / bomb)
 * into a strictly bounded [0..1024] radar Before-scene compatible with strat.schema.v2.
 *
 * Priority hierarchy:
 *   1. live_snapshot  — Exact matching coachSceneContext.sceneSnapshot
 *   2. deep_snapshot  — Nearest frame in deepDoc.rounds[r].snapshots_by_player
 *   3. event_partial  — Kill / utility_throws / bomb fallback for that round
 *   4. none           — Unavailable fallback ({ available: false, layers: empty, level: null })
 */

import {
  MAP_CALLOUT_ZONES,
  MAP_RADAR_META,
  normalizeMapName as normalizeCalloutMapName,
  resolveAreaCalloutDetailed,
  worldToRadarPoint,
} from '../../../demo-extractor/map_callouts.mjs';
import {
  UNITS_PER_METER,
  isMultiLevelMap,
  resolveDeckLevel,
} from '../../../demo-extractor/tactical_geometry.mjs';
import { computeWalkablePath } from '../../../demo-extractor/tactical_nav.mjs';
import {
  STRAT_LIMITS,
  isMultiLevelStratSlug,
} from '../../../demo-extractor/strat_schema_v2.mjs';
import { normalizeServerLocale, tServer } from '../../locales/registry.js';

export const GROUNDING_FIDELITY_LEVELS = Object.freeze([
  'live_snapshot',
  'deep_snapshot',
  'event_partial',
  'none',
]);

export const SCENE_FRAME_SOURCES = Object.freeze([
  'incident_frame',
  'deep_snapshot',
  'event_partial',
  'none',
]);

export const SCENE_INVENTORY_SCOPES = Object.freeze([
  'all_alive',
  'victim_only',
  'unavailable',
]);

export const TOKEN_ROLE_TAGS = Object.freeze([
  'victim',
  'killer',
  'trade_candidate',
  'involved_ally',
  'involved_enemy',
  'focus',
]);

const VALID_FRAME_SOURCE_SET = new Set(SCENE_FRAME_SOURCES);
const VALID_INVENTORY_SCOPE_SET = new Set(SCENE_INVENTORY_SCOPES);
const VALID_TOKEN_ROLE_TAG_SET = new Set(TOKEN_ROLE_TAGS);

export function resolveSceneFrameSource(groundingFidelity, { fromIncidentFrame = false } = {}) {
  if (fromIncidentFrame === true) return 'incident_frame';
  const raw = typeof groundingFidelity === 'string' ? groundingFidelity.trim().toLowerCase() : '';
  if (raw === 'incident_frame' || raw === 'live_snapshot') return 'incident_frame';
  if (VALID_FRAME_SOURCE_SET.has(raw)) return raw;
  return 'none';
}

export function resolveSceneInventoryScope({
  players = [],
  focusPlayer = null,
  roundObj = null,
  targetTick = null,
  eventEvidence = null,
  explicitScope = null,
} = {}) {
  const safePlayers = Array.isArray(players) ? players.filter((p) => p && typeof p === 'object') : [];
  const playersWithInv = safePlayers.filter((p) => p.inventory != null);
  const nonFocusWithInv = playersWithInv.filter((p) => !p.isFocus);

  let killEventScope = null;
  let hasKillDeathInv = false;
  let hasTeammateUtilMap = false;
  const events = Array.isArray(roundObj?.events) ? roundObj.events : [];
  let bestDiff = Infinity;
  for (const ev of events) {
    if (!ev || ev.type !== 'kill' || !ev.data || typeof ev.data !== 'object') continue;
    const evTick = toFinite(ev.tick);
    const diff = targetTick !== null && evTick !== null ? Math.abs(evTick - targetTick) : 0;
    if (diff < bestDiff || (bestDiff === 0 && !killEventScope)) {
      const s = typeof ev.data.alive_inventories_scope === 'string'
        ? ev.data.alive_inventories_scope.trim().toLowerCase()
        : '';
      if (VALID_INVENTORY_SCOPE_SET.has(s)) {
        killEventScope = s;
        bestDiff = diff;
      }
    }
    if (ev.data.death_inventory != null || Array.isArray(ev.data.victim_utility_items)) {
      hasKillDeathInv = true;
    }
    if (ev.data.teammate_utility_by_id && typeof ev.data.teammate_utility_by_id === 'object' && !Array.isArray(ev.data.teammate_utility_by_id)) {
      if (Object.keys(ev.data.teammate_utility_by_id).length > 0) hasTeammateUtilMap = true;
    }
  }

  const rawExplicit = typeof explicitScope === 'string' ? explicitScope.trim().toLowerCase() : '';
  const hasAliveDataset = Array.isArray(roundObj?.alive_inventories_at_death) && roundObj.alive_inventories_at_death.length > 0;

  // Never upgrade null/missing player inventory to 'all_alive'
  if (safePlayers.length > 0 && playersWithInv.length === safePlayers.length) {
    return 'all_alive';
  }
  if (nonFocusWithInv.length > 0 && (killEventScope === 'all_alive' || hasTeammateUtilMap || hasAliveDataset)) {
    return 'all_alive';
  }
  if (rawExplicit === 'all_alive' && nonFocusWithInv.length > 0) {
    return 'all_alive';
  }

  const hasVictimInv = Boolean(
    focusPlayer?.inventory != null ||
    playersWithInv.length > 0 ||
    killEventScope === 'victim_only' ||
    rawExplicit === 'victim_only' ||
    hasKillDeathInv ||
    (Array.isArray(eventEvidence?.victim_utility_items) && eventEvidence.victim_utility_items.length > 0)
  );
  if (hasVictimInv) return 'victim_only';

  return 'unavailable';
}

export function buildSceneCapabilityFlags({
  frameSource = 'none',
  inventoryScope = 'unavailable',
  groundingFidelity = null,
  fromIncidentFrame = false,
  locale = 'fa',
} = {}) {
  const normLocale = normalizeServerLocale(locale) || 'fa';
  const resolvedFrame = VALID_FRAME_SOURCE_SET.has(frameSource)
    ? frameSource
    : resolveSceneFrameSource(groundingFidelity, { fromIncidentFrame });
  const resolvedScope = VALID_INVENTORY_SCOPE_SET.has(inventoryScope)
    ? inventoryScope
    : 'unavailable';
  const teammateInventoryAvailable = resolvedScope === 'all_alive';
  const isLegacyDemo = resolvedScope === 'victim_only' || (resolvedFrame !== 'none' && !teammateInventoryAvailable);

  let legacyReasonCode = null;
  let legacyReasonText = null;
  if (!teammateInventoryAvailable) {
    if (resolvedScope === 'victim_only') {
      legacyReasonCode = 'LEGACY_DEMO_VICTIM_ONLY_INVENTORY';
      legacyReasonText = tServer(normLocale, 'sceneInvLegacyVictimOnly');
    } else if (resolvedFrame === 'none') {
      legacyReasonCode = 'NO_SCENE_DATA';
      legacyReasonText = tServer(normLocale, 'sceneInvNoSceneData');
    } else {
      legacyReasonCode = 'INVENTORY_UNAVAILABLE';
      legacyReasonText = tServer(normLocale, 'sceneInvUnavailable');
    }
  }

  return {
    frame_source: resolvedFrame,
    inventory_scope: resolvedScope,
    teammate_inventory_available: teammateInventoryAvailable,
    is_legacy_demo: isLegacyDemo,
    legacy_reason_code: legacyReasonCode,
    legacy_reason_text: legacyReasonText,
  };
}

const RADAR_MIN = 0;
const RADAR_MAX = 1024;
const MAX_PLAYERS_PER_SIDE = 5;
const MAX_TOTAL_PLAYERS = 10;
const MAX_ACTIVE_UTILITY = 12;
const MAX_DEEP_SNAPSHOT_DIFF_TICKS = 640; // ~10s at 64Hz
const MAX_INCIDENT_FRAME_DIFF_TICKS = 192; // <= 3s at 64Hz
const INCIDENT_WINDOW_BEFORE_SEC = 3;
const INCIDENT_WINDOW_AFTER_SEC = 1;
const INCIDENT_PLAYER_STRAIGHT_RADIUS_M = 22;
const INCIDENT_PLAYER_WALKABLE_RADIUS_M = 28;
const LIVE_SNAPSHOT_TICK_TOLERANCE = 128; // ~2s at 64Hz
const LIVE_SNAPSHOT_SEC_TOLERANCE = 2.0;
const DEFAULT_SMOKE_ACTIVE_SEC = 18;
const DEFAULT_MOLOTOV_ACTIVE_SEC = 7;
const UTILITY_TRANSIENT_BEFORE_SEC = 3.0;
const UTILITY_TRANSIENT_AFTER_SEC = 0.5;
const UTILITY_SCENE_SPATIAL_RADIUS_M = 28;
const UTILITY_MATCH_EVENT_TICK_TOLERANCE = 96; // ~1.5s at 64Hz
const DEFAULT_SMOKE_RADIUS_PX = 28;
const DEFAULT_MOLOTOV_RADIUS_PX = 24;
const DEFAULT_FLASH_RADIUS_PX = 20;
const DEFAULT_HE_RADIUS_PX = 22;
const STATIC_CLUB_LEAK_RE = /بهار[هة]|فرتن[گك]|bahareh?|fartang/gi;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function computePlayerDistanceMeters(mapName, a, b) {
  if (!a || !b) return Infinity;
  const awx = toFinite(a.worldX);
  const awy = toFinite(a.worldY);
  const bwx = toFinite(b.worldX);
  const bwy = toFinite(b.worldY);
  if (awx !== null && awy !== null && bwx !== null && bwy !== null) {
    return Math.hypot(bwx - awx, bwy - awy) / UNITS_PER_METER;
  }
  const arx = toFinite(a.radarX);
  const ary = toFinite(a.radarY);
  const brx = toFinite(b.radarX);
  const bry = toFinite(b.radarY);
  if (arx !== null && ary !== null && brx !== null && bry !== null) {
    const scale = toFinite(MAP_RADAR_META?.[mapName]?.scale) ?? 5.0;
    return (Math.hypot(brx - arx, bry - ary) * scale) / UNITS_PER_METER;
  }
  return Infinity;
}

function extractIncidentEvidence({
  roundObj = null,
  targetTick = null,
  tickrate = 64,
  focusPlayerId = null,
} = {}) {
  const rate = Number.isFinite(tickrate) && tickrate > 0 ? tickrate : 64;
  const winBeforeTicks = Math.round(INCIDENT_WINDOW_BEFORE_SEC * rate);
  const winAfterTicks = Math.round(INCIDENT_WINDOW_AFTER_SEC * rate);
  const focusKey = focusPlayerId ? normalizePlayerIdKey(focusPlayerId) : '';
  const directlyInvolvedKeys = new Set();
  const supportTeammateIds = new Set();
  const teammateUtilityById = new Map();
  let victimId = null;
  let victimKey = '';
  let killerId = null;
  let killerKey = '';
  let victimDeathInventory = null;
  let victimUtilityItems = [];
  let focusKillEvent = null;

  const events = Array.isArray(roundObj?.events) ? roundObj.events : [];
  let bestKillScore = Infinity;

  for (const ev of events) {
    if (!ev || ev.type !== 'kill') continue;
    const evTick = toFinite(ev.tick);
    const vId = (Array.isArray(ev.target_ids) && ev.target_ids[0]) || ev.victim_id || null;
    const aId = ev.actor_id || null;
    const vKey = vId ? normalizePlayerIdKey(vId) : '';
    const aKey = aId ? normalizePlayerIdKey(aId) : '';
    const involvesFocus = Boolean(focusKey && (vKey === focusKey || aKey === focusKey));

    let inWindow = true;
    let diff = 0;
    if (targetTick !== null && evTick !== null) {
      diff = Math.abs(evTick - targetTick);
      inWindow = evTick >= (targetTick - winBeforeTicks) && evTick <= (targetTick + winAfterTicks);
    }
    if (!inWindow && !(involvesFocus && targetTick !== null && diff <= winBeforeTicks * 2)) continue;

    const score = diff - (involvesFocus ? 1_000_000 : 0);
    if (score < bestKillScore) {
      bestKillScore = score;
      focusKillEvent = ev;
    }
  }

  if (focusKillEvent) {
    victimId = (Array.isArray(focusKillEvent.target_ids) && focusKillEvent.target_ids[0]) || focusKillEvent.victim_id || null;
    killerId = focusKillEvent.actor_id || null;
    victimKey = victimId ? normalizePlayerIdKey(victimId) : '';
    killerKey = killerId ? normalizePlayerIdKey(killerId) : '';
    if (victimKey) directlyInvolvedKeys.add(victimKey);
    if (killerKey) directlyInvolvedKeys.add(killerKey);

    const data = focusKillEvent.data && typeof focusKillEvent.data === 'object' ? focusKillEvent.data : {};
    if (Array.isArray(data.support_teammate_ids)) {
      for (const sid of data.support_teammate_ids) {
        if (!sid) continue;
        supportTeammateIds.add(String(sid));
        directlyInvolvedKeys.add(normalizePlayerIdKey(sid));
      }
    }
    if (Array.isArray(data.support_teammate_context)) {
      for (const sc of data.support_teammate_context) {
        if (!sc?.player_id) continue;
        supportTeammateIds.add(String(sc.player_id));
        directlyInvolvedKeys.add(normalizePlayerIdKey(sc.player_id));
      }
    }
    if (data.teammate_nearest_id) {
      supportTeammateIds.add(String(data.teammate_nearest_id));
      directlyInvolvedKeys.add(normalizePlayerIdKey(data.teammate_nearest_id));
    }
    if (data.teammate_utility_by_id && typeof data.teammate_utility_by_id === 'object' && !Array.isArray(data.teammate_utility_by_id)) {
      for (const [tid, items] of Object.entries(data.teammate_utility_by_id)) {
        if (tid && items != null) {
          teammateUtilityById.set(normalizePlayerIdKey(tid), items);
        }
      }
    }
    const rawDeathInv = data.death_inventory !== undefined
      ? data.death_inventory
      : (Array.isArray(data.victim_utility_items) ? data.victim_utility_items : null);
    if (rawDeathInv != null) {
      victimDeathInventory = normalizeInventory(rawDeathInv, {
        source: 'kill_snapshot',
        activeWeapon: data.victim_active_weapon || null,
      });
    }
    if (Array.isArray(data.victim_utility_items)) {
      victimUtilityItems = data.victim_utility_items
        .map((x) => sanitizePlainText(String(x), 32))
        .filter(Boolean);
    }
  }

  // Pull direct shot/damage/blind/assist links inside [-3s..+1s] around anchor/kill
  const refTick = targetTick ?? toFinite(focusKillEvent?.tick);
  if (refTick !== null) {
    const minT = refTick - winBeforeTicks;
    const maxT = refTick + winAfterTicks;
    for (const ev of events) {
      if (!ev || typeof ev !== 'object') continue;
      if (ev.type !== 'kill' && ev.type !== 'damage' && ev.type !== 'hurt' && ev.type !== 'flash' && ev.type !== 'blind') {
        continue;
      }
      const tk = toFinite(ev.tick);
      if (tk === null || tk < minT || tk > maxT) continue;
      const aKey = ev.actor_id ? normalizePlayerIdKey(ev.actor_id) : '';
      const targets = Array.isArray(ev.target_ids) ? ev.target_ids : (ev.victim_id ? [ev.victim_id] : []);
      const tKeys = targets.filter(Boolean).map((id) => normalizePlayerIdKey(id));
      const touchesCore = (
        (aKey && (aKey === focusKey || aKey === victimKey || aKey === killerKey)) ||
        tKeys.some((tkId) => tkId === focusKey || tkId === victimKey || tkId === killerKey)
      );
      if (touchesCore) {
        if (aKey) directlyInvolvedKeys.add(aKey);
        for (const tkId of tKeys) directlyInvolvedKeys.add(tkId);
      }
    }
  }

  return {
    hasIncidentKill: Boolean(focusKillEvent),
    focusKillEvent,
    incidentAnchorTick: refTick !== null ? Math.round(refTick) : null,
    victimId,
    victimKey,
    killerId,
    killerKey,
    supportTeammateIds: Array.from(supportTeammateIds),
    supportTeammateKeys: new Set(Array.from(supportTeammateIds).map((id) => normalizePlayerIdKey(id))),
    directlyInvolvedKeys,
    teammateUtilityById,
    victimDeathInventory,
    victimUtilityItems,
  };
}

/**
 * Action 8.1.4 — Filters scene players to ONLY those involved in the incident moment:
 *   1. Always keeps: focus/victim, killer, and support/trade_candidate teammates.
 *   2. Keeps players directly linked via damage/shot/blind/assist in [-3s..+1s].
 *   3. Keeps other alive same-deck players within <= 22m straight OR <= 28m walkable A* path.
 *   4. Drops unrelated players far across the map or on a different deck without direct link.
 */
export function selectSceneInvolvedPlayers(players = [], {
  mapName = null,
  isMultiLevel = false,
  focusPlayerId = null,
  incidentEvidence = null,
  straightRadiusM = INCIDENT_PLAYER_STRAIGHT_RADIUS_M,
  walkableRadiusM = INCIDENT_PLAYER_WALKABLE_RADIUS_M,
  useWalkablePath = true,
} = {}) {
  const list = Array.isArray(players) ? players.filter((p) => p && typeof p === 'object') : [];
  if (list.length <= 1) return list;

  const focusKey = focusPlayerId ? normalizePlayerIdKey(focusPlayerId) : '';
  const victimKey = incidentEvidence?.victimKey || '';
  const killerKey = incidentEvidence?.killerKey || '';
  const supportKeys = incidentEvidence?.supportTeammateKeys instanceof Set
    ? incidentEvidence.supportTeammateKeys
    : new Set();
  const directKeys = incidentEvidence?.directlyInvolvedKeys instanceof Set
    ? incidentEvidence.directlyInvolvedKeys
    : new Set();

  const keyOf = (p) => (p?.playerId ? normalizePlayerIdKey(p.playerId) : '');

  const anchorPlayer = list.find((p) => p.isFocus || (focusKey && keyOf(p) === focusKey))
    || (victimKey ? list.find((p) => keyOf(p) === victimKey) : null)
    || (killerKey ? list.find((p) => keyOf(p) === killerKey) : null)
    || list[0];
  if (!anchorPlayer) return list;

  const anchorLevel = isMultiLevel ? (normalizeExplicitLevel(anchorPlayer.level) || 'upper') : 'upper';
  const anchorSide = normalizeSide(anchorPlayer.side);
  const keepSet = new Set();

  // 1. Core actors: focus, victim, killer, explicit support/trade teammates, directly linked actors
  for (const p of list) {
    const k = keyOf(p);
    if (
      p === anchorPlayer ||
      p.isFocus ||
      (focusKey && k === focusKey) ||
      (victimKey && k === victimKey) ||
      (killerKey && k === killerKey) ||
      (k && supportKeys.has(k)) ||
      (k && directKeys.has(k))
    ) {
      keepSet.add(p);
    }
  }

  // 2. If no explicit support teammate exists yet, keep nearest alive same-deck teammate within walkableRadiusM
  const hasAnyTeammateKept = anchorSide
    ? Array.from(keepSet).some((p) => p !== anchorPlayer && normalizeSide(p.side) === anchorSide && p.alive !== false)
    : false;
  if (!hasAnyTeammateKept && anchorSide) {
    let bestMate = null;
    let bestMateDist = Infinity;
    for (const p of list) {
      if (keepSet.has(p) || p.alive === false) continue;
      if (normalizeSide(p.side) !== anchorSide) continue;
      if (isMultiLevel && (normalizeExplicitLevel(p.level) || 'upper') !== anchorLevel) continue;
      const d = computePlayerDistanceMeters(mapName, anchorPlayer, p);
      if (d <= walkableRadiusM && d < bestMateDist) {
        bestMateDist = d;
        bestMate = p;
      }
    }
    if (bestMate) keepSet.add(bestMate);
  }

  // 3. Other alive same-deck players inside tactical radius (<= 22m straight or <= 28m walkable)
  for (const p of list) {
    if (keepSet.has(p) || p.alive === false) continue;
    const pLevel = isMultiLevel ? (normalizeExplicitLevel(p.level) || 'upper') : 'upper';
    if (isMultiLevel && pLevel !== anchorLevel) continue;

    const straightM = computePlayerDistanceMeters(mapName, anchorPlayer, p);
    if (straightM <= straightRadiusM) {
      keepSet.add(p);
      continue;
    }
    if (useWalkablePath && mapName && straightM <= walkableRadiusM * 1.15) {
      try {
        const navRes = computeWalkablePath(
          mapName,
          { radar_x: anchorPlayer.radarX, radar_y: anchorPlayer.radarY, level: anchorLevel },
          { radar_x: p.radarX, radar_y: p.radarY, level: pLevel },
          { space: 'radar', levelA: anchorLevel, levelB: pLevel }
        );
        const pathM = toFinite(navRes?.path_m ?? navRes?.distance_m);
        if (pathM !== null && pathM <= walkableRadiusM) {
          keepSet.add(p);
        }
      } catch {
        // Ignore nav failure gracefully; rely on straight distance threshold
      }
    }
  }

  return list.filter((p) => keepSet.has(p));
}

function toFinite(val) {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function round1(val) {
  const n = toFinite(val);
  if (n === null) return null;
  return Math.round(n * 10) / 10;
}

function sanitizePlainText(val, maxLen = 60) {
  if (typeof val !== 'string') return '';
  let out = '';
  for (let i = 0; i < val.length; i += 1) {
    const code = val.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) out += val[i];
  }
  return out
    .replace(/[<>]/g, '')
    .replace(STATIC_CLUB_LEAK_RE, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizeItemId(raw, prefix = 'bg', maxLen = 56) {
  const base = String(raw || '')
    .replace(/[^A-Za-z0-9_.:-]/g, '_')
    .replace(/^[^A-Za-z0-9]+/, '');
  const trimmed = base.slice(0, maxLen);
  if (!trimmed) return `${prefix}_item`;
  return /^[A-Za-z0-9]/.test(trimmed) ? trimmed : `${prefix}_${trimmed}`.slice(0, maxLen);
}

function normalizePlayerIdKey(raw) {
  return String(raw || '').trim().replace(/^steam:/i, '').toLowerCase();
}

function normalizeSide(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'CT' || s === 'COUNTERTERRORIST' || s === 'COUNTER-TERRORIST' || s === '3') return 'CT';
  if (s === 'T' || s === 'TERRORIST' || s === '2') return 'T';
  return null;
}

function normalizeExplicitLevel(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'upper' || s === 'lower') return s;
  return null;
}

function normalizeAnchorTick(anchor) {
  const n = toFinite(anchor);
  if (n === null || n < 0) return null;
  return Math.round(n);
}

function normalizeAnchorRound(anchor) {
  const n = toFinite(anchor);
  if (n === null) return null;
  const r = Math.round(n);
  return r >= 1 && r <= 60 ? r : null;
}

function normalizeYawToStratAngleDeg(worldYaw) {
  const n = toFinite(worldYaw);
  if (n === null) return null;
  // Source 2 +X = radar +X (right), +Y = radar -Y (up) -> negate world yaw for canvas angle
  let a = ((-n % 360) + 360) % 360;
  if (a > 180) a -= 360;
  const rounded = Math.round(a * 10) / 10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function hasForbiddenKeys(value, seen = new Set()) {
  if (!value || typeof value !== 'object') return false;
  if (seen.has(value)) return false;
  seen.add(value);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      if (hasForbiddenKeys(value[i], seen)) return true;
    }
    return false;
  }
  for (const key of Object.getOwnPropertyNames(value)) {
    if (FORBIDDEN_KEYS.has(key)) return true;
    if (hasForbiddenKeys(value[key], seen)) return true;
  }
  return false;
}

export function resolveSceneMapMeta({
  mapSlug = null,
  deepDoc = null,
  overviewDoc = null,
  coachSceneContext = null,
  anchor = null,
} = {}) {
  const candidates = [
    mapSlug,
    anchor?.mapSlug,
    anchor?.map,
    anchor?.mapName,
    deepDoc?.coordinate_system?.map_name,
    deepDoc?.map_name,
    deepDoc?.match?.map_name,
    overviewDoc?.match?.map_name,
    overviewDoc?.map_name,
    coachSceneContext?.sceneSnapshot?.mapSlug,
  ];

  let normMapName = null;
  for (const cand of candidates) {
    if (typeof cand !== 'string' || !cand.trim()) continue;
    const norm = normalizeCalloutMapName(cand);
    if (norm) {
      normMapName = norm;
      break;
    }
  }

  const resolvedSlug = normMapName
    ? normMapName.replace(/^de_/i, '').toLowerCase()
    : (typeof mapSlug === 'string' && mapSlug.trim()
        ? mapSlug.trim().replace(/^de_/i, '').toLowerCase()
        : null);
  const multiLevel = normMapName
    ? isMultiLevelMap(normMapName)
    : isMultiLevelStratSlug(resolvedSlug);

  return {
    mapName: normMapName,
    mapSlug: resolvedSlug,
    isMultiLevel: Boolean(multiLevel),
  };
}

function resolvePointLevel(mapName, isMultiLevel, zOrLevel, fallbackLevel = 'upper') {
  if (!isMultiLevel) return 'upper';
  const explicit = normalizeExplicitLevel(zOrLevel);
  if (explicit) return explicit;
  const nz = toFinite(zOrLevel);
  if (nz !== null && mapName) {
    const resolved = resolveDeckLevel(mapName, nz);
    if (resolved === 'upper' || resolved === 'lower') return resolved;
  }
  const fb = normalizeExplicitLevel(fallbackLevel);
  return fb || 'upper';
}

function toValidRadarPoint(mapName, isMultiLevel, { worldPos = null, radarPos = null, levelHint = null, fallbackLevel = 'upper' } = {}) {
  if (worldPos && typeof worldPos === 'object') {
    const wx = toFinite(worldPos.x ?? worldPos.pos_x);
    const wy = toFinite(worldPos.y ?? worldPos.pos_y);
    const wz = toFinite(worldPos.z ?? worldPos.pos_z);
    if (wx !== null && wy !== null && mapName) {
      const pt = worldToRadarPoint(mapName, wx, wy, wz);
      if (pt) {
        const rx = round1(pt.radar_x);
        const ry = round1(pt.radar_y);
        if (rx !== null && ry !== null && rx >= RADAR_MIN && rx <= RADAR_MAX && ry >= RADAR_MIN && ry <= RADAR_MAX) {
          const level = resolvePointLevel(mapName, isMultiLevel, wz ?? pt.level ?? levelHint, fallbackLevel);
          const callout = resolveAreaCalloutDetailed(mapName, wx, wy, wz)?.area_callout || null;
          return { x: rx, y: ry, level, callout, worldX: round1(wx), worldY: round1(wy), worldZ: round1(wz) };
        }
      }
    }
  }

  if (radarPos && typeof radarPos === 'object') {
    const rx = round1(radarPos.radar_x ?? radarPos.radarX ?? radarPos.x);
    const ry = round1(radarPos.radar_y ?? radarPos.radarY ?? radarPos.y);
    if (rx !== null && ry !== null && rx >= RADAR_MIN && rx <= RADAR_MAX && ry >= RADAR_MIN && ry <= RADAR_MAX) {
      const level = resolvePointLevel(mapName, isMultiLevel, radarPos.level ?? levelHint, fallbackLevel);
      return { x: rx, y: ry, level, callout: null, worldX: null, worldY: null, worldZ: null };
    }
  }

  return null;
}

function resolveCalloutCenterRadarPoint(mapName, isMultiLevel, calloutName, levelHint = null) {
  if (!mapName || typeof calloutName !== 'string' || !calloutName.trim()) return null;
  const zones = MAP_CALLOUT_ZONES[mapName];
  if (!Array.isArray(zones) || zones.length === 0) return null;
  const target = calloutName.trim().toLowerCase();
  const matches = zones.filter((z) => String(z.name || '').trim().toLowerCase() === target);
  if (!matches.length) return null;

  let chosen = matches[0];
  if (matches.length > 1 && levelHint) {
    const byLvl = matches.find((z) => {
      if (!Array.isArray(z.z)) return false;
      const midZ = (z.z[0] + z.z[1]) / 2;
      return resolveDeckLevel(mapName, midZ) === levelHint;
    });
    if (byLvl) chosen = byLvl;
  }

  const wx = (chosen.x[0] + chosen.x[1]) / 2;
  const wy = (chosen.y[0] + chosen.y[1]) / 2;
  const wz = Array.isArray(chosen.z) ? (chosen.z[0] + chosen.z[1]) / 2 : null;
  return toValidRadarPoint(mapName, isMultiLevel, {
    worldPos: { x: wx, y: wy, z: wz },
    levelHint: levelHint || (wz !== null ? resolveDeckLevel(mapName, wz) : null),
  });
}

function classifyGrenadeBucket(itemName) {
  const s = String(itemName || '').trim().toLowerCase();
  if (!s) return null;
  if (s.includes('smoke')) return 'smoke';
  if (s.includes('flash')) return 'flash';
  if (s.includes('molotov') || s.includes('incgrenade') || s.includes('incendiary') || s === 'fire') return 'molotov';
  if (s === 'he' || s.includes('hegrenade')) return 'he';
  if (s.includes('decoy')) return 'decoy';
  if (s.includes('defuser') || s.includes('defuse')) return 'defuser';
  if (s === 'c4' || s.includes('weapon_c4') || s.includes('planted_c4')) return 'c4';
  return null;
}

function normalizeGrenadeVectorKind(raw) {
  const b = classifyGrenadeBucket(raw);
  if (b === 'smoke' || b === 'flash' || b === 'molotov' || b === 'he' || b === 'decoy') return b;
  return null;
}

function normalizeUtilityStampKind(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'active_smoke' || s.includes('smoke')) return 'smoke';
  if (s === 'active_fire' || s.includes('molotov') || s.includes('incgrenade') || s.includes('incendiary') || s === 'fire') {
    return 'molotov';
  }
  if (s === 'flash_wave' || s.includes('flash')) return 'flash';
  if (s === 'he' || s.includes('hegrenade') || s === 'he_explosion') return 'he';
  return null;
}

function defaultUtilityRadiusPx(kind) {
  if (kind === 'smoke') return DEFAULT_SMOKE_RADIUS_PX;
  if (kind === 'molotov') return DEFAULT_MOLOTOV_RADIUS_PX;
  if (kind === 'flash') return DEFAULT_FLASH_RADIUS_PX;
  return DEFAULT_HE_RADIUS_PX;
}

function normalizeInventory(rawInventory, opts = {}) {
  if (rawInventory == null) return null;
  const source = opts.source === 'kill_snapshot'
    ? 'kill_snapshot'
    : (opts.source === 'event_death_inventory' ? 'event_death_inventory' : 'snapshot');
  const activeWeaponLower = String(opts.activeWeapon || '').trim().toLowerCase();

  let smokeCount = 0;
  let flashCount = 0;
  let molotovCount = 0;
  let heCount = 0;
  let decoyCount = 0;
  let foundDefuser = false;
  let foundC4 = false;

  if (Array.isArray(rawInventory)) {
    for (const item of rawInventory) {
      const bucket = classifyGrenadeBucket(
        typeof item === 'object' && item !== null
          ? (item.name || item.weapon || item.item_name || item.id)
          : item
      );
      if (bucket === 'smoke') smokeCount += 1;
      else if (bucket === 'flash') flashCount += 1;
      else if (bucket === 'molotov') molotovCount += 1;
      else if (bucket === 'he') heCount += 1;
      else if (bucket === 'decoy') decoyCount += 1;
      else if (bucket === 'defuser') foundDefuser = true;
      else if (bucket === 'c4') foundC4 = true;
    }
    const hasDefuser = typeof opts.hasDefuser === 'boolean' ? opts.hasDefuser : (foundDefuser ? true : null);
    const isBombCarrier = typeof opts.isBombCarrier === 'boolean'
      ? opts.isBombCarrier
      : ((activeWeaponLower === 'c4' || foundC4) ? true : null);
    return {
      has_smoke: smokeCount > 0,
      has_flash: flashCount,
      has_molotov: molotovCount > 0,
      has_he: heCount > 0,
      has_defuser: hasDefuser,
      is_bomb_carrier: isBombCarrier,
      grenade_count: smokeCount + flashCount + molotovCount + heCount + decoyCount,
      source,
    };
  }

  if (typeof rawInventory === 'object') {
    if (Array.isArray(rawInventory.items)) {
      return normalizeInventory(rawInventory.items, {
        source,
        activeWeapon: opts.activeWeapon,
        hasDefuser: typeof opts.hasDefuser === 'boolean' ? opts.hasDefuser : rawInventory.has_defuser,
        isBombCarrier: typeof opts.isBombCarrier === 'boolean' ? opts.isBombCarrier : rawInventory.is_bomb_carrier,
      });
    }
    const smokeVal = rawInventory.has_smoke ?? rawInventory.smoke ?? rawInventory.smokegrenade;
    const flashVal = rawInventory.has_flash ?? rawInventory.flash ?? rawInventory.flashbang;
    const moloVal = rawInventory.has_molotov ?? rawInventory.molotov ?? rawInventory.molotov_inc ?? rawInventory.incgrenade;
    const heVal = rawInventory.has_he ?? rawInventory.he ?? rawInventory.hegrenade;
    const decoyVal = rawInventory.decoy ?? 0;

    if (smokeVal === undefined && flashVal === undefined && moloVal === undefined && heVal === undefined) {
      return null;
    }

    const toCount = (v) => {
      if (typeof v === 'boolean') return v ? 1 : 0;
      const n = toFinite(v);
      return n !== null && n > 0 ? Math.round(n) : 0;
    };

    smokeCount = toCount(smokeVal);
    flashCount = toCount(flashVal);
    molotovCount = toCount(moloVal);
    heCount = toCount(heVal);
    decoyCount = toCount(decoyVal);

    const defRaw = opts.hasDefuser ?? rawInventory.has_defuser ?? rawInventory.defuser;
    const bombRaw = opts.isBombCarrier ?? rawInventory.is_bomb_carrier ?? rawInventory.bomb_carrier;
    const hasDefuser = typeof defRaw === 'boolean' ? defRaw : null;
    const isBombCarrier = typeof bombRaw === 'boolean'
      ? bombRaw
      : (activeWeaponLower === 'c4' ? true : null);
    const explicitCount = toFinite(rawInventory.grenade_count);
    const total = explicitCount !== null && explicitCount >= 0
      ? Math.round(explicitCount)
      : (smokeCount + flashCount + molotovCount + heCount + decoyCount);

    const invSource = rawInventory.source === 'kill_snapshot'
      ? 'kill_snapshot'
      : (rawInventory.source === 'event_death_inventory' ? 'event_death_inventory' : source);

    return {
      has_smoke: smokeCount > 0,
      has_flash: flashCount,
      has_molotov: molotovCount > 0,
      has_he: heCount > 0,
      has_defuser: hasDefuser,
      is_bomb_carrier: isBombCarrier,
      grenade_count: total,
      source: invSource,
    };
  }

  return null;
}

export function assignPlayerSlotLabels(rawPlayers = [], focusPlayerId = null) {
  const focusKey = focusPlayerId ? normalizePlayerIdKey(focusPlayerId) : '';
  const valid = [];

  for (const p of Array.isArray(rawPlayers) ? rawPlayers : []) {
    if (!p || typeof p !== 'object') continue;
    const side = normalizeSide(p.side);
    if (!side) continue;
    const pid = p.playerId ? String(p.playerId).trim() : null;
    const pKey = pid ? normalizePlayerIdKey(pid) : '';
    const isFocus = Boolean(p.isFocus || (focusKey && pKey && pKey === focusKey));
    valid.push({ ...p, side, playerId: pid, _pKey: pKey, isFocus });
  }

  const orderSide = (side) => {
    const arr = valid.filter((p) => p.side === side);
    arr.sort((a, b) => {
      if (a.isFocus !== b.isFocus) return a.isFocus ? -1 : 1;
      return (a._pKey || '').localeCompare(b._pKey || '');
    });
    const capped = arr.slice(0, MAX_PLAYERS_PER_SIDE);
    const usedSlots = new Set();
    const assigned = new Array(capped.length);

    // Respect explicit valid slotLabel ONLY when its prefix matches true side
    for (let i = 0; i < capped.length; i += 1) {
      const p = capped[i];
      if (p.isFocus) continue; // focus player always takes slot 1 of their own side when possible
      const candidate = typeof p.slotLabel === 'string' ? p.slotLabel.trim().toUpperCase() : '';
      const m = candidate.match(/^(CT|T)([1-5])$/);
      if (m && m[1] === side && !usedSlots.has(candidate)) {
        usedSlots.add(candidate);
        assigned[i] = candidate;
      }
    }

    let nextSlot = 1;
    for (let i = 0; i < capped.length; i += 1) {
      if (assigned[i]) continue;
      while (usedSlots.has(`${side}${nextSlot}`) && nextSlot <= MAX_PLAYERS_PER_SIDE) {
        nextSlot += 1;
      }
      const label = `${side}${Math.min(MAX_PLAYERS_PER_SIDE, nextSlot)}`;
      usedSlots.add(label);
      assigned[i] = label;
    }

    return capped.map((p, idx) => {
      const { _pKey, ...rest } = p;
      void _pKey;
      return {
        ...rest,
        slotLabel: assigned[idx],
      };
    });
  };

  return [...orderSide('CT'), ...orderSide('T')].slice(0, MAX_TOTAL_PLAYERS);
}

function dedupePushElement(targetList, seenIds, element, maxItems) {
  if (!element || !element.id || targetList.length >= maxItems) return null;
  let candidateId = element.id;
  let suffix = 1;
  while (seenIds.has(candidateId)) {
    candidateId = `${element.id.slice(0, 56)}_${suffix}`;
    suffix += 1;
  }
  seenIds.add(candidateId);
  const finalEl = candidateId === element.id ? element : { ...element, id: candidateId };
  targetList.push(finalEl);
  return finalEl;
}

export function compactTokenInventory(inv) {
  if (!inv || typeof inv !== 'object') return null;
  const hasSmoke = Boolean(inv.has_smoke);
  const flashNum = typeof inv.has_flash === 'number' && Number.isFinite(inv.has_flash)
    ? Math.max(0, Math.min(4, Math.round(inv.has_flash)))
    : (inv.has_flash === true ? 1 : 0);
  const hasMolotov = Boolean(inv.has_molotov);
  const hasHe = Boolean(inv.has_he);
  const out = {
    has_smoke: hasSmoke,
    has_flash: flashNum,
    has_molotov: hasMolotov,
    has_he: hasHe,
  };
  if (inv.has_defuser === true || inv.has_defuser === false || inv.has_defuser === null) {
    out.has_defuser = inv.has_defuser;
  }
  if (inv.is_bomb_carrier === true || inv.is_bomb_carrier === false || inv.is_bomb_carrier === null) {
    out.is_bomb_carrier = inv.is_bomb_carrier;
  }
  const gc = toFinite(inv.grenade_count);
  out.grenade_count = gc !== null && gc >= 0 && gc <= 8
    ? Math.round(gc)
    : Math.min(8, (hasSmoke ? 1 : 0) + flashNum + (hasMolotov ? 1 : 0) + (hasHe ? 1 : 0));
  if (inv.source === 'snapshot' || inv.source === 'kill_snapshot' || inv.source === 'event_death_inventory') {
    out.source = inv.source;
  }
  return out;
}

export function assignPlayerRoleTags(players = [], {
  incidentEvidence = null,
  focusPlayerId = null,
  mapName = null,
  isMultiLevel = false,
} = {}) {
  if (!Array.isArray(players) || !players.length) return [];
  const victimKey = incidentEvidence?.victimKey || '';
  const killerKey = incidentEvidence?.killerKey || '';
  const supportKeys = incidentEvidence?.supportTeammateKeys instanceof Set
    ? incidentEvidence.supportTeammateKeys
    : new Set();
  const focusKey = focusPlayerId ? normalizePlayerIdKey(focusPlayerId) : '';
  const keyOf = (p) => (p?.playerId ? normalizePlayerIdKey(p.playerId) : '');

  const victimPlayer = victimKey ? players.find((p) => keyOf(p) === victimKey) : null;
  const focusPlayer = players.find((p) => p.isFocus || (focusKey && keyOf(p) === focusKey)) || null;
  const refPlayer = victimPlayer || focusPlayer || players[0];
  const refSide = normalizeSide(refPlayer?.side) || 'T';
  const refLevel = isMultiLevel ? (normalizeExplicitLevel(refPlayer?.level) || 'upper') : 'upper';

  // First pass: assign explicit core tags
  const tagged = players.map((p) => {
    const k = keyOf(p);
    let roleTag = null;
    if (victimKey && k && k === victimKey) {
      roleTag = 'victim';
    } else if (killerKey && k && k === killerKey) {
      roleTag = 'killer';
    } else if (k && supportKeys.has(k)) {
      roleTag = 'trade_candidate';
    } else if (p.isFocus || (focusKey && k && k === focusKey)) {
      roleTag = 'focus';
    } else if (VALID_TOKEN_ROLE_TAG_SET.has(p.roleTag)) {
      roleTag = p.roleTag;
    } else {
      roleTag = normalizeSide(p.side) === refSide ? 'involved_ally' : 'involved_enemy';
    }
    return { ...p, roleTag };
  });

  // If incident has a kill and no explicit trade_candidate exists yet, promote nearest alive same-deck ally
  const hasExplicitTrader = tagged.some((p) => p.roleTag === 'trade_candidate');
  if (!hasExplicitTrader && incidentEvidence?.hasIncidentKill && refPlayer) {
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < tagged.length; i += 1) {
      const p = tagged[i];
      if (p.roleTag !== 'involved_ally' || p.alive === false) continue;
      if (normalizeSide(p.side) !== refSide) continue;
      if (isMultiLevel && (normalizeExplicitLevel(p.level) || 'upper') !== refLevel) continue;
      const d = computePlayerDistanceMeters(mapName, refPlayer, p);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      tagged[bestIdx] = { ...tagged[bestIdx], roleTag: 'trade_candidate' };
    }
  }

  return tagged;
}

function buildV2LayersFromNormalized({
  players = [],
  bomb = null,
  activeUtility = [],
  utilityVectors = [],
  isMultiLevel = false,
}) {
  const actual = [];
  const utility = [];
  const sightlines = [];
  const seenIds = new Set();

  for (let i = 0; i < players.length; i += 1) {
    const p = players[i];
    const side = normalizeSide(p.side);
    if (!side) continue;
    const level = isMultiLevel ? (normalizeExplicitLevel(p.level) || 'upper') : 'upper';
    const cleanDisplayName = sanitizePlainText(p.displayName || '', 24);
    const fullDisplayName = sanitizePlainText(p.displayName || '', 32) || p.slotLabel;
    const roleTag = VALID_TOKEN_ROLE_TAG_SET.has(p.roleTag) ? p.roleTag : (p.isFocus ? 'focus' : 'involved_ally');
    const token = {
      id: sanitizeItemId(`bg_tok_${p.slotLabel.toLowerCase()}`),
      kind: 'token',
      label: p.slotLabel,
      actor_id: p.slotLabel,
      display_name: fullDisplayName,
      role_tag: roleTag,
      side,
      x: p.radarX,
      y: p.radarY,
      level,
      inventory: compactTokenInventory(p.inventory),
    };
    if (p.yawDeg !== null) {
      token.yaw_deg = p.yawDeg;
    }
    if (cleanDisplayName) {
      token.player_label = cleanDisplayName;
    }
    if (p.isBombCarrier === true) {
      token.is_bomb_carrier = true;
    }
    dedupePushElement(actual, seenIds, token, STRAT_LIMITS.maxActualItems);

    if (p.yawDeg !== null) {
      const cone = {
        id: sanitizeItemId(`bg_sight_${p.slotLabel.toLowerCase()}`),
        kind: 'sightline_cone',
        position: { x: p.radarX, y: p.radarY },
        angle_deg: p.yawDeg,
        fov_deg: 65,
        length_px: p.isFocus ? 150 : 120,
        opacity: p.isFocus ? 0.28 : 0.16,
        level,
        side,
        label: p.slotLabel,
      };
      dedupePushElement(sightlines, seenIds, cone, STRAT_LIMITS.maxSightlines);
    }
  }

  if (bomb && toFinite(bomb.radarX) !== null && toFinite(bomb.radarY) !== null) {
    const bombEl = {
      id: 'bg_bomb',
      kind: 'bomb',
      state: bomb.state || 'dropped',
      x: bomb.radarX,
      y: bomb.radarY,
      level: isMultiLevel ? (normalizeExplicitLevel(bomb.level) || 'upper') : 'upper',
    };
    dedupePushElement(actual, seenIds, bombEl, STRAT_LIMITS.maxActualItems);
  }

  for (let i = 0; i < activeUtility.length; i += 1) {
    const u = activeUtility[i];
    const kind = normalizeUtilityStampKind(u.kind);
    if (!kind) continue;
    const radius = Math.max(6, Math.min(120, toFinite(u.radiusPx) ?? defaultUtilityRadiusPx(kind)));
    const stamp = {
      id: sanitizeItemId(`bg_ustamp_${u.throwId || i}`),
      kind,
      x: u.radarX,
      y: u.radarY,
      level: isMultiLevel ? (normalizeExplicitLevel(u.level) || 'upper') : 'upper',
      radius,
    };
    dedupePushElement(actual, seenIds, stamp, STRAT_LIMITS.maxActualItems);
  }

  for (let i = 0; i < utilityVectors.length; i += 1) {
    const uv = utilityVectors[i];
    const grenade = normalizeGrenadeVectorKind(uv.grenade);
    if (!grenade) continue;
    const radius = Math.max(6, Math.min(120, toFinite(uv.radius) ?? defaultUtilityRadiusPx(grenade)));
    const vec = {
      id: sanitizeItemId(`bg_uvec_${uv.throwId || i}`),
      kind: 'utility_vector',
      grenade,
      origin: { x: uv.origin.x, y: uv.origin.y },
      landing: { x: uv.landing.x, y: uv.landing.y },
      radius,
      level: isMultiLevel ? (normalizeExplicitLevel(uv.level) || 'upper') : 'upper',
    };
    if (uv.side === 'CT' || uv.side === 'T') {
      vec.side = uv.side;
    }
    dedupePushElement(utility, seenIds, vec, STRAT_LIMITS.maxUtilityVectors);
  }

  return { actual, utility, sightlines };
}

function buildRosterMaps(deepDoc, overviewDoc, roundObj) {
  const playerMeta = new Map();
  const teamSideMap = new Map();

  const registerTeamSide = (teamId, sideVal) => {
    const side = normalizeSide(sideVal);
    if (teamId && side) teamSideMap.set(String(teamId), side);
  };

  if (roundObj?.side_by_team && typeof roundObj.side_by_team === 'object') {
    for (const [tid, side] of Object.entries(roundObj.side_by_team)) {
      registerTeamSide(tid, side);
    }
  }

  const consumePlayerList = (list) => {
    for (const p of Array.isArray(list) ? list : []) {
      if (!p || typeof p !== 'object') continue;
      const pid = p.player_id || p.playerId || p.steamid;
      if (!pid) continue;
      const key = normalizePlayerIdKey(pid);
      const existing = playerMeta.get(key) || {};
      const teamId = p.team_id || p.teamId || existing.teamId || null;
      const side = normalizeSide(p.side)
        || (teamId ? teamSideMap.get(String(teamId)) : null)
        || existing.side
        || null;
      const displayName = sanitizePlainText(p.display_name || p.displayName || p.name || existing.displayName || '', 24);
      playerMeta.set(key, {
        playerId: String(pid),
        teamId,
        side,
        displayName,
      });
    }
  };

  consumePlayerList(overviewDoc?.players);
  consumePlayerList(deepDoc?.players);

  // Refine side from round events where explicit attacker_side/victim_side/side appear
  for (const ev of Array.isArray(roundObj?.events) ? roundObj.events : []) {
    if (!ev || typeof ev !== 'object') continue;
    const actorKey = ev.actor_id ? normalizePlayerIdKey(ev.actor_id) : '';
    const actorSide = normalizeSide(ev.side || ev.data?.attacker_side || (ev.team_id ? teamSideMap.get(String(ev.team_id)) : null));
    if (actorKey && actorSide) {
      const prev = playerMeta.get(actorKey) || { playerId: String(ev.actor_id), teamId: ev.team_id || null, displayName: '' };
      playerMeta.set(actorKey, { ...prev, side: actorSide });
    }
    const targetId = Array.isArray(ev.target_ids) ? ev.target_ids[0] : (ev.victim_id || null);
    const victimSide = normalizeSide(ev.data?.victim_side);
    if (targetId && victimSide) {
      const vKey = normalizePlayerIdKey(targetId);
      const prev = playerMeta.get(vKey) || { playerId: String(targetId), teamId: null, displayName: '' };
      playerMeta.set(vKey, { ...prev, side: victimSide });
    }
  }

  for (const ut of Array.isArray(roundObj?.utility_throws) ? roundObj.utility_throws : []) {
    if (!ut || typeof ut !== 'object' || !ut.player_id) continue;
    const uKey = normalizePlayerIdKey(ut.player_id);
    const uSide = normalizeSide(ut.side || ut.thrower_side);
    if (uKey && uSide) {
      const prev = playerMeta.get(uKey) || { playerId: String(ut.player_id), teamId: null, displayName: '' };
      playerMeta.set(uKey, { ...prev, side: prev.side || uSide });
    }
  }

  // Fallback team_id prefix heuristic only if side_by_team wasn't available
  for (const [key, meta] of playerMeta.entries()) {
    if (!meta.side && meta.teamId) {
      const tid = String(meta.teamId).toLowerCase();
      if (tid.includes('ct')) meta.side = 'CT';
      else if (tid.includes('-t') || tid === 't' || tid.includes('terrorist')) meta.side = 'T';
      playerMeta.set(key, meta);
    }
  }

  return { playerMeta, teamSideMap };
}

function resolveRoundObject(deepDoc, targetRound) {
  const rounds = Array.isArray(deepDoc?.rounds) ? deepDoc.rounds : [];
  if (!rounds.length) return null;
  if (targetRound !== null) {
    return rounds.find((r) => Number(r?.round_number) === targetRound) || null;
  }
  return rounds.find((r) => (Array.isArray(r?.snapshots_by_player) && r.snapshots_by_player.length > 0))
    || rounds.find((r) => (Array.isArray(r?.events) && r.events.length > 0) || (Array.isArray(r?.utility_throws) && r.utility_throws.length > 0))
    || rounds[0];
}

function resolveTickRate(deepDoc, overviewDoc) {
  const d = toFinite(deepDoc?.replay_asset?.tickrate ?? deepDoc?.tick_rate);
  if (d !== null && d > 0) return d;
  const o = toFinite(overviewDoc?.match?.tick_rate ?? overviewDoc?.tick_rate);
  if (o !== null && o > 0) return o;
  return 64;
}

function buildKillDeathInventoryIndex(roundObj) {
  const byVictim = new Map();
  for (const ev of Array.isArray(roundObj?.events) ? roundObj.events : []) {
    if (!ev || ev.type !== 'kill') continue;
    const tk = toFinite(ev.tick);
    if (tk === null) continue;
    const victimId = (Array.isArray(ev.target_ids) && ev.target_ids[0]) || ev.victim_id || null;
    if (!victimId) continue;
    const rawInv = ev.data?.death_inventory !== undefined
      ? ev.data.death_inventory
      : (Array.isArray(ev.data?.victim_utility_items) ? ev.data.victim_utility_items : null);
    if (rawInv == null) continue;
    const key = normalizePlayerIdKey(victimId);
    const list = byVictim.get(key) || [];
    list.push({ tick: tk, rawInv });
    byVictim.set(key, list);
  }
  return byVictim;
}

function extractBombStateFromRoundEvents({
  roundObj,
  anchorTick,
  mapName,
  isMultiLevel,
  players = [],
}) {
  const events = Array.isArray(roundObj?.events) ? roundObj.events : [];
  const bombEvents = events
    .filter((ev) => ev && ev.type === 'bomb')
    .sort((a, b) => (toFinite(a.tick) ?? 0) - (toFinite(b.tick) ?? 0));

  let latestBombEv = null;
  for (const ev of bombEvents) {
    const evTick = toFinite(ev.tick);
    if (anchorTick !== null && evTick !== null && evTick > anchorTick) continue;
    latestBombEv = ev;
  }
  if (!latestBombEv && anchorTick === null && bombEvents.length > 0) {
    latestBombEv = bombEvents[bombEvents.length - 1];
  }

  const carrier = players.find((p) => p.isBombCarrier === true);
  if (latestBombEv) {
    const evName = String(latestBombEv.data?.event || '').trim().toLowerCase();
    const state = (evName.includes('plant') || evName === 'defused' || evName === 'exploded')
      ? 'planted'
      : (evName.includes('drop') ? 'dropped' : 'carried');

    if (state === 'carried' && carrier) {
      return {
        state: 'carried',
        radarX: carrier.radarX,
        radarY: carrier.radarY,
        level: carrier.level,
        callout: carrier.callout || null,
      };
    }

    let pt = toValidRadarPoint(mapName, isMultiLevel, {
      worldPos: latestBombEv.position,
      radarPos: latestBombEv.radar_position,
      fallbackLevel: carrier?.level || 'upper',
    });
    if (!pt && latestBombEv.area_callout) {
      pt = resolveCalloutCenterRadarPoint(mapName, isMultiLevel, latestBombEv.area_callout);
    } else if (!pt && latestBombEv.data?.bombsite) {
      const siteHint = String(latestBombEv.data.bombsite).trim().toUpperCase();
      if (siteHint === 'A' || siteHint === 'B') {
        pt = resolveCalloutCenterRadarPoint(mapName, isMultiLevel, `${siteHint} Site`);
      }
    }
    if (pt) {
      return {
        state,
        radarX: pt.x,
        radarY: pt.y,
        level: pt.level,
        callout: pt.callout || latestBombEv.area_callout || null,
      };
    }
  }

  if (carrier) {
    return {
      state: 'carried',
      radarX: carrier.radarX,
      radarY: carrier.radarY,
      level: carrier.level,
      callout: carrier.callout || null,
    };
  }
  return null;
}

/**
 * Action 8.1.5 — Hard temporal & spatial filter for round utility at an incident moment.
 *   1. When anchorTick is missing/null, NEVER dumps the whole round; returns empty + warning.
 *   2. Temporal windows are split by grenade type:
 *        - smoke / molotov: active at anchorTick (throw_tick <= anchorTick <= expire_tick)
 *        - flash / he / decoy: throw_tick or detonate_tick within [anchorTick - 3.0s .. anchorTick + 0.5s]
 *   3. Spatial filter keeps only throws whose start or landing/effect overlaps involved players'
 *      tactical zone (<= 28m) on a matching deck level (on multi-level maps).
 */
export function collectRoundUtilityForMoment({
  roundObj,
  anchorTick,
  tickrate = 64,
  mapName = null,
  isMultiLevel = false,
  rosterMeta = new Map(),
  involvedPlayers = [],
  sceneLevel = null,
}) {
  const activeUtility = [];
  const utilityVectors = [];
  const warnings = [];

  const resolvedAnchor = toFinite(anchorTick);
  if (resolvedAnchor === null || resolvedAnchor < 0) {
    return { activeUtility, utilityVectors, warnings: ['UTILITY_ANCHOR_TICK_MISSING'] };
  }

  const rate = Number.isFinite(tickrate) && tickrate > 0 ? tickrate : 64;
  const smokeDefaultTicks = Math.round(rate * DEFAULT_SMOKE_ACTIVE_SEC);
  const molotovDefaultTicks = Math.round(rate * DEFAULT_MOLOTOV_ACTIVE_SEC);
  const transientBeforeTicks = Math.round(rate * UTILITY_TRANSIENT_BEFORE_SEC);
  const transientAfterTicks = Math.round(rate * UTILITY_TRANSIENT_AFTER_SEC);
  const metaMap = rosterMeta instanceof Map ? rosterMeta : new Map();

  const validPlayers = Array.isArray(involvedPlayers)
    ? involvedPlayers.filter((p) => p && typeof p === 'object' && (
        (toFinite(p.worldX) !== null && toFinite(p.worldY) !== null) ||
        (toFinite(p.radarX) !== null && toFinite(p.radarY) !== null)
      ))
    : [];
  const allowedLevels = new Set();
  if (isMultiLevel) {
    const explicitSceneLevel = normalizeExplicitLevel(sceneLevel);
    if (explicitSceneLevel) {
      allowedLevels.add(explicitSceneLevel);
    } else {
      for (const p of validPlayers) {
        const lv = normalizeExplicitLevel(p.level);
        if (lv) allowedLevels.add(lv);
      }
    }
  }

  const isPointNearScene = (pt) => {
    if (!pt) return false;
    if (isMultiLevel && allowedLevels.size > 0 && !allowedLevels.has(pt.level)) {
      return false;
    }
    if (!validPlayers.length) return true;
    const ptCoords = {
      worldX: pt.worldX,
      worldY: pt.worldY,
      radarX: pt.x,
      radarY: pt.y,
    };
    for (const p of validPlayers) {
      if (isMultiLevel) {
        const pLvl = normalizeExplicitLevel(p.level) || 'upper';
        if (pLvl !== pt.level) continue;
      }
      const distM = computePlayerDistanceMeters(mapName, ptCoords, p);
      if (distM <= UTILITY_SCENE_SPATIAL_RADIUS_M) return true;
    }
    return false;
  };

  // Index explicit smoke/fire event end_ticks so extinguished smokes/mollies expire accurately
  const events = Array.isArray(roundObj?.events) ? roundObj.events : [];
  const smokeFireEndIndex = [];
  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i];
    if (!ev || (ev.type !== 'smoke' && ev.type !== 'fire')) continue;
    const evStart = toFinite(ev.tick);
    const evEnd = toFinite(ev.data?.end_tick ?? ev.data?.expire_tick);
    if (evStart === null || evEnd === null) continue;
    const evKind = normalizeUtilityStampKind(ev.type);
    const evPt = toValidRadarPoint(mapName, isMultiLevel, {
      worldPos: ev.position,
      radarPos: ev.radar_position,
    });
    if (evKind) {
      smokeFireEndIndex.push({ kind: evKind, startTick: evStart, endTick: evEnd, pt: evPt });
    }
  }

  const findMatchedExpireTick = (kind, detTick, endPt) => {
    if (detTick === null) return null;
    for (const rec of smokeFireEndIndex) {
      if (rec.kind !== kind) continue;
      if (Math.abs(rec.startTick - detTick) > UTILITY_MATCH_EVENT_TICK_TOLERANCE) continue;
      if (endPt && rec.pt) {
        if (isMultiLevel && rec.pt.level !== endPt.level) continue;
        if (Math.hypot(rec.pt.x - endPt.x, rec.pt.y - endPt.y) > 36) continue;
      }
      return rec.endTick;
    }
    return null;
  };

  const throws = Array.isArray(roundObj?.utility_throws) ? roundObj.utility_throws : [];
  for (let i = 0; i < throws.length; i += 1) {
    const ut = throws[i];
    if (!ut || typeof ut !== 'object') continue;
    const gKind = normalizeGrenadeVectorKind(ut.utility_type);
    if (!gKind) continue;

    const tTick = toFinite(ut.throw_tick);
    const dTick = toFinite(ut.detonate_tick);
    // Reject throws without any timestamp so unrelated undated utility never leaks in
    if (tTick === null && dTick === null) continue;

    const startPt = toValidRadarPoint(mapName, isMultiLevel, {
      worldPos: ut.start_position,
      radarPos: ut.start_radar_position,
    });
    const endPt = toValidRadarPoint(mapName, isMultiLevel, {
      worldPos: ut.end_position,
      radarPos: ut.end_radar_position,
      fallbackLevel: startPt?.level || 'upper',
    });

    let isActiveStampAllowed = false;
    if (gKind === 'smoke' || gKind === 'molotov') {
      const startT = tTick ?? dTick;
      const baseDet = dTick ?? tTick;
      const explicitExpire = toFinite(ut.expire_tick ?? ut.end_tick) ?? findMatchedExpireTick(gKind, dTick, endPt);
      const expireT = explicitExpire ?? (baseDet + (gKind === 'smoke' ? smokeDefaultTicks : molotovDefaultTicks));
      if (resolvedAnchor < startT || resolvedAnchor > expireT) continue;
      isActiveStampAllowed = (dTick === null || dTick <= resolvedAnchor) && resolvedAnchor <= expireT;
    } else {
      // Transient utility: flashbang / hegrenade / decoy -> strictly [anchor - 3.0s .. anchor + 0.5s]
      const minT = resolvedAnchor - transientBeforeTicks;
      const maxT = resolvedAnchor + transientAfterTicks;
      const throwInWin = tTick !== null && tTick >= minT && tTick <= maxT;
      const detInWin = dTick !== null && dTick >= minT && dTick <= maxT;
      if (!throwInWin && !detInWin) continue;
    }

    // Spatial relevance check against involved players' zone & deck
    const nearEnd = isPointNearScene(endPt);
    const nearStart = isPointNearScene(startPt);
    if (!nearEnd && !nearStart) continue;

    const pMeta = ut.player_id ? metaMap.get(normalizePlayerIdKey(ut.player_id)) : null;
    const side = normalizeSide(ut.side || ut.thrower_side || pMeta?.side);

    if (startPt && endPt && utilityVectors.length < STRAT_LIMITS.maxUtilityVectors) {
      utilityVectors.push({
        throwId: ut.throw_id || `u_${i}`,
        grenade: gKind,
        origin: { x: startPt.x, y: startPt.y },
        landing: { x: endPt.x, y: endPt.y },
        radius: defaultUtilityRadiusPx(gKind),
        level: endPt.level || startPt.level,
        side,
      });
    }

    if (isActiveStampAllowed && (gKind === 'smoke' || gKind === 'molotov') && endPt && nearEnd && activeUtility.length < MAX_ACTIVE_UTILITY) {
      activeUtility.push({
        kind: gKind,
        radarX: endPt.x,
        radarY: endPt.y,
        level: endPt.level,
        radiusPx: defaultUtilityRadiusPx(gKind),
        throwId: ut.throw_id || null,
      });
    }
  }

  // Supplement with active smoke / fire events when not covered by utility_throws
  for (let i = 0; i < events.length && activeUtility.length < MAX_ACTIVE_UTILITY; i += 1) {
    const ev = events[i];
    if (!ev || (ev.type !== 'smoke' && ev.type !== 'fire')) continue;
    const startTick = toFinite(ev.tick);
    if (startTick === null) continue;
    const kind = normalizeUtilityStampKind(ev.type);
    if (!kind) continue;
    const defaultActiveTicks = kind === 'smoke' ? smokeDefaultTicks : molotovDefaultTicks;
    const endTick = toFinite(ev.data?.end_tick ?? ev.data?.expire_tick) ?? (startTick + defaultActiveTicks);
    if (resolvedAnchor < startTick || resolvedAnchor > endTick) continue;

    const pt = toValidRadarPoint(mapName, isMultiLevel, {
      worldPos: ev.position,
      radarPos: ev.radar_position,
    });
    if (!pt || !isPointNearScene(pt)) continue;

    const alreadyNear = activeUtility.some(
      (a) => a.kind === kind && (!isMultiLevel || a.level === pt.level) && Math.hypot(a.radarX - pt.x, a.radarY - pt.y) <= 18
    );
    if (!alreadyNear) {
      activeUtility.push({
        kind,
        radarX: pt.x,
        radarY: pt.y,
        level: pt.level,
        radiusPx: defaultUtilityRadiusPx(kind),
        throwId: ev.event_id || null,
      });
    }
  }

  return { activeUtility, utilityVectors, warnings };
}

const TEAM_OR_DUEL_MISTAKE_PATTERNS = [
  'MISSED_TRADE',
  'UNTRADED',
  'UNTADED',
  'NO_TRADE',
  'TRADE_OPPORTUNITY',
  'LATE_TRADE',
  'FATAL_TEAM_FLASH',
  'TEAM_FLASH',
  'CROSSFIRE',
  'BAD_SPACING',
  'ISOLATED_DEATH',
  'DRY_PEEK',
  'BAITING',
];

export function isTeamOrDuelMistakeCode(rawCode) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return false;
  return TEAM_OR_DUEL_MISTAKE_PATTERNS.some((pat) => code.includes(pat));
}

function tryBuildFromLiveSnapshot({
  mapInfo,
  coachSceneContext,
  anchor,
  targetRound,
  targetTick,
  targetSec,
  focusPlayerId,
  deepRound,
  tickrate,
  rosterMeta,
  mistakeCode = null,
  onReject = null,
}) {
  const snap = coachSceneContext?.sceneSnapshot;
  if (!snap || typeof snap !== 'object' || Array.isArray(snap)) return null;
  if (hasForbiddenKeys(snap)) return null;
  if (snap.hasRealSnapshot !== true) return null;

  // Verify anchor match if caller anchored to a specific match/round/tick/map
  if (mapInfo.mapName && snap.mapSlug) {
    const snapMap = normalizeCalloutMapName(snap.mapSlug);
    if (snapMap && snapMap !== mapInfo.mapName) return null;
  }
  if (anchor?.matchId && coachSceneContext?.matchId && String(anchor.matchId) !== String(coachSceneContext.matchId)) {
    return null;
  }
  const snapRound = normalizeAnchorRound(snap.roundNumber);
  if (targetRound !== null && snapRound !== null && targetRound !== snapRound) {
    return null;
  }
  const snapTick = normalizeAnchorTick(snap.tick);
  if (anchor?.tick != null && snapTick !== null) {
    const reqTick = normalizeAnchorTick(anchor.tick);
    if (reqTick !== null && Math.abs(reqTick - snapTick) > LIVE_SNAPSHOT_TICK_TOLERANCE) {
      return null;
    }
  } else if (anchor?.sec != null && toFinite(snap.sec) !== null) {
    const reqSec = toFinite(anchor.sec);
    if (reqSec !== null && Math.abs(reqSec - Number(snap.sec)) > LIVE_SNAPSHOT_SEC_TOLERANCE) {
      return null;
    }
  }

  const rawPlayers = [];
  const seenKeys = new Set();

  const pushSnapPlayer = (rawP, isFocusFlag = false) => {
    if (!rawP || typeof rawP !== 'object') return;
    const pid = rawP.playerId ? String(rawP.playerId).trim() : null;
    const key = pid ? normalizePlayerIdKey(pid) : '';
    const meta = key ? rosterMeta.get(key) : null;
    const side = normalizeSide(rawP.side || meta?.side);
    if (!side) return;
    const hp = toFinite(rawP.hp ?? rawP.health);
    if (hp !== null && hp <= 0) return;

    const pt = toValidRadarPoint(mapInfo.mapName, mapInfo.isMultiLevel, {
      radarPos: { x: rawP.radarX, y: rawP.radarY, level: rawP.level || snap.level },
      fallbackLevel: snap.level || 'upper',
    });
    if (!pt) return;

    if (key && seenKeys.has(key)) return;
    if (key) seenKeys.add(key);

    const worldYaw = toFinite(rawP.yawDeg ?? rawP.yaw_deg ?? rawP.yaw);
    const inv = rawP.inventory != null ? normalizeInventory(rawP.inventory, {
      source: rawP.inventory?.source || 'snapshot',
      activeWeapon: rawP.activeWeapon,
      isBombCarrier: typeof rawP.isBombCarrier === 'boolean' ? rawP.isBombCarrier : undefined,
    }) : null;

    rawPlayers.push({
      playerId: pid,
      slotLabel: typeof rawP.slotLabel === 'string' ? rawP.slotLabel : '',
      displayName: sanitizePlainText(rawP.displayName || meta?.displayName || '', 24) || null,
      side,
      radarX: pt.x,
      radarY: pt.y,
      level: pt.level,
      yawDeg: normalizeYawToStratAngleDeg(worldYaw),
      worldYawDeg: round1(worldYaw),
      hp: hp !== null ? Math.round(hp) : null,
      alive: true,
      activeWeapon: sanitizePlainText(rawP.activeWeapon || '', 32) || null,
      isBombCarrier: Boolean(rawP.isBombCarrier || inv?.is_bomb_carrier),
      isFocus: Boolean(isFocusFlag || (focusPlayerId && key && key === normalizePlayerIdKey(focusPlayerId))),
      callout: sanitizePlainText(rawP.callout || '', 48) || null,
      inventory: inv,
    });
  };

  if (snap.focusPlayer && typeof snap.focusPlayer === 'object') {
    pushSnapPlayer(snap.focusPlayer, true);
  }
  for (const sp of Array.isArray(snap.players) ? snap.players : []) {
    pushSnapPlayer(sp, false);
  }

  const players = assignPlayerRoleTags(
    assignPlayerSlotLabels(rawPlayers, focusPlayerId || snap.focusPlayer?.playerId || null),
    { focusPlayerId: focusPlayerId || snap.focusPlayer?.playerId || null, mapName: mapInfo.mapName, isMultiLevel: mapInfo.isMultiLevel }
  );
  if (!players.length) return null;
  const effectiveMistakeCode = mistakeCode || anchor?.mistakeCode || anchor?.mistake_code || coachSceneContext?.mistakeCode || null;
  if (isTeamOrDuelMistakeCode(effectiveMistakeCode) && players.length < 2) {
    if (typeof onReject === 'function') onReject('INCOMPLETE_SCENE_SNAPSHOT');
    return null;
  }

  const focusPlayer = players.find((p) => p.isFocus)
    || (focusPlayerId ? null : players[0])
    || null;
  const focusInventory = focusPlayer?.inventory
    || (snap.focusPlayer?.inventory != null
      ? normalizeInventory(snap.focusPlayer.inventory, {
          source: snap.focusPlayer.inventory?.source || 'snapshot',
          activeWeapon: snap.focusPlayer.activeWeapon,
        })
      : null);

  let bomb = null;
  if (snap.bomb && typeof snap.bomb === 'object') {
    const bPt = toValidRadarPoint(mapInfo.mapName, mapInfo.isMultiLevel, {
      radarPos: { x: snap.bomb.radarX, y: snap.bomb.radarY, level: snap.bomb.level || snap.level },
      fallbackLevel: snap.level || 'upper',
    });
    if (bPt) {
      const stateRaw = String(snap.bomb.state || '').trim().toLowerCase();
      bomb = {
        state: ['carried', 'dropped', 'planted'].includes(stateRaw) ? stateRaw : 'carried',
        radarX: bPt.x,
        radarY: bPt.y,
        level: bPt.level,
        callout: sanitizePlainText(snap.bomb.callout || '', 48) || null,
      };
    }
  }
  if (!bomb && deepRound) {
    bomb = extractBombStateFromRoundEvents({
      roundObj: deepRound,
      anchorTick: snapTick ?? targetTick,
      mapName: mapInfo.mapName,
      isMultiLevel: mapInfo.isMultiLevel,
      players,
    });
  }

  const sceneLevel = mapInfo.isMultiLevel
    ? (focusPlayer?.level || normalizeExplicitLevel(snap.level) || bomb?.level || players[0].level || 'upper')
    : 'upper';

  const anchorForUtil = snapTick ?? targetTick;
  const roundUtility = deepRound
    ? collectRoundUtilityForMoment({
        roundObj: deepRound,
        anchorTick: anchorForUtil,
        tickrate,
        mapName: mapInfo.mapName,
        isMultiLevel: mapInfo.isMultiLevel,
        rosterMeta,
        involvedPlayers: players,
        sceneLevel,
      })
    : { activeUtility: [], utilityVectors: [], warnings: [] };

  const hasRoundUtilityEvidence = Boolean(
    deepRound && (
      (Array.isArray(deepRound.utility_throws) && deepRound.utility_throws.length > 0) ||
      (Array.isArray(deepRound.events) && deepRound.events.some((ev) => ev && (ev.type === 'smoke' || ev.type === 'fire')))
    )
  );
  const rate = Number.isFinite(tickrate) && tickrate > 0 ? tickrate : 64;
  const smokeDefTicks = Math.round(rate * DEFAULT_SMOKE_ACTIVE_SEC);
  const mollyDefTicks = Math.round(rate * DEFAULT_MOLOTOV_ACTIVE_SEC);
  const transBeforeTicks = Math.round(rate * UTILITY_TRANSIENT_BEFORE_SEC);
  const transAfterTicks = Math.round(rate * UTILITY_TRANSIENT_AFTER_SEC);
  const isSnapUtilNearPlayers = (uPt) => {
    if (mapInfo.isMultiLevel && uPt.level !== sceneLevel) return false;
    for (const p of players) {
      if (mapInfo.isMultiLevel && p.level !== uPt.level) continue;
      const distM = computePlayerDistanceMeters(mapInfo.mapName, { radarX: uPt.x, radarY: uPt.y }, p);
      if (distM <= UTILITY_SCENE_SPATIAL_RADIUS_M) return true;
    }
    return false;
  };
  let droppedUnverifiedUtil = false;
  const activeUtility = [];
  for (const u of Array.isArray(snap.activeUtility) ? snap.activeUtility.slice(0, MAX_ACTIVE_UTILITY) : []) {
    if (!u || typeof u !== 'object') continue;
    const kind = normalizeUtilityStampKind(u.kind);
    const uPt = toValidRadarPoint(mapInfo.mapName, mapInfo.isMultiLevel, {
      radarPos: { x: u.radarX, y: u.radarY, level: u.level || snap.level },
      fallbackLevel: snap.level || 'upper',
    });
    if (!kind || !uPt) continue;
    if (!isSnapUtilNearPlayers(uPt)) {
      droppedUnverifiedUtil = true;
      continue;
    }
    const uThrowT = toFinite(u.throw_tick ?? u.throwTick ?? u.tick);
    const uDetT = toFinite(u.detonate_tick ?? u.detonateTick);
    const uEndT = toFinite(u.end_tick ?? u.endTick ?? u.expire_tick ?? u.expireTick);
    const hasOwnTimestamp = uThrowT !== null || uDetT !== null || uEndT !== null;
    if (anchorForUtil !== null && hasOwnTimestamp) {
      if (kind === 'smoke' || kind === 'molotov') {
        const startT = uThrowT ?? uDetT ?? (uEndT !== null ? uEndT - (kind === 'smoke' ? smokeDefTicks : mollyDefTicks) : null);
        const baseDet = uDetT ?? uThrowT;
        const expireT = uEndT ?? (baseDet !== null ? baseDet + (kind === 'smoke' ? smokeDefTicks : mollyDefTicks) : null);
        if ((startT !== null && anchorForUtil < startT) || (uDetT !== null && anchorForUtil < uDetT) || (expireT !== null && anchorForUtil > expireT)) {
          droppedUnverifiedUtil = true;
          continue;
        }
      } else {
        const minT = anchorForUtil - transBeforeTicks;
        const maxT = anchorForUtil + transAfterTicks;
        const inWin = (uThrowT !== null && uThrowT >= minT && uThrowT <= maxT) || (uDetT !== null && uDetT >= minT && uDetT <= maxT);
        if (!inWin) {
          droppedUnverifiedUtil = true;
          continue;
        }
      }
    } else if (hasRoundUtilityEvidence && anchorForUtil !== null) {
      // Cross-check timestamp-less snapshot utility against round utility evidence so expired smokes cannot sneak through
      const activeMatch = (roundUtility.activeUtility || []).find(
        (ru) => ru.kind === kind && (!mapInfo.isMultiLevel || ru.level === uPt.level) && Math.hypot(ru.radarX - uPt.x, ru.radarY - uPt.y) <= 18
      );
      if (!activeMatch) {
        droppedUnverifiedUtil = true;
        continue;
      }
      // If deepRound also has an explicitly expired throw/event closer to uPt than the active smoke, reject it
      const activeDist = Math.hypot(activeMatch.radarX - uPt.x, activeMatch.radarY - uPt.y);
      const closerExpired = (Array.isArray(deepRound?.events) ? deepRound.events : []).some((ev) => {
        if (!ev || (ev.type !== 'smoke' && ev.type !== 'fire')) return false;
        if (normalizeUtilityStampKind(ev.type) !== kind) return false;
        const evEnd = toFinite(ev.end_tick ?? ev.expire_tick ?? ev.data?.end_tick ?? ev.data?.expire_tick);
        if (evEnd === null || anchorForUtil <= evEnd) return false;
        const evPt = toValidRadarPoint(mapInfo.mapName, mapInfo.isMultiLevel, {
          worldPos: ev.position,
          radarPos: ev.radar_position,
        });
        if (!evPt || (mapInfo.isMultiLevel && evPt.level !== uPt.level)) return false;
        return Math.hypot(evPt.x - uPt.x, evPt.y - uPt.y) < activeDist;
      });
      if (closerExpired) {
        droppedUnverifiedUtil = true;
        continue;
      }
    }
    activeUtility.push({
      kind,
      radarX: uPt.x,
      radarY: uPt.y,
      level: uPt.level,
      radiusPx: Math.max(6, Math.min(120, toFinite(u.radiusPx) ?? defaultUtilityRadiusPx(kind))),
      throwId: null,
    });
  }

  for (const ru of roundUtility.activeUtility || []) {
    if (activeUtility.length >= MAX_ACTIVE_UTILITY) break;
    const dup = activeUtility.some(
      (au) => au.kind === ru.kind && (!mapInfo.isMultiLevel || au.level === ru.level) && Math.hypot(au.radarX - ru.radarX, au.radarY - ru.radarY) <= 18
    );
    if (!dup) activeUtility.push(ru);
  }

  const snapWarnings = [...(roundUtility.warnings || [])];
  if (droppedUnverifiedUtil && !snapWarnings.includes('UNVERIFIED_SNAPSHOT_UTILITY_DROPPED')) {
    snapWarnings.push('UNVERIFIED_SNAPSHOT_UTILITY_DROPPED');
  }

  const layers = buildV2LayersFromNormalized({
    players,
    bomb,
    activeUtility,
    utilityVectors: roundUtility.utilityVectors,
    isMultiLevel: mapInfo.isMultiLevel,
  });

  return {
    available: true,
    grounding_fidelity: 'live_snapshot',
    mapSlug: mapInfo.mapSlug,
    mapName: mapInfo.mapName,
    isMultiLevel: mapInfo.isMultiLevel,
    level: sceneLevel,
    roundNumber: snapRound ?? targetRound ?? null,
    tick: snapTick ?? targetTick ?? null,
    sec: round1(snap.sec) ?? targetSec ?? null,
    focusPlayerId: focusPlayer?.playerId || focusPlayerId || null,
    focusPlayer,
    focusInventory: focusInventory || null,
    players,
    bomb,
    activeUtility,
    warnings: snapWarnings,
    eventEvidence: null,
    layers,
  };
}

function tryBuildFromDeepSnapshots({
  mapInfo,
  deepDoc,
  roundObj,
  targetTick,
  targetSec,
  focusPlayerId,
  tickrate,
  rosterMeta,
}) {
  if (!roundObj || !Array.isArray(roundObj.snapshots_by_player) || roundObj.snapshots_by_player.length === 0) {
    return null;
  }

  const quant = toFinite(deepDoc?.coordinate_system?.quantization_game_units) ?? 1;
  const maxKillWindowTicks = Math.max(1, Math.round(tickrate * 0.5));
  const killInvIndex = buildKillDeathInventoryIndex(roundObj);
  const startTick = toFinite(roundObj.boundaries?.live_start_tick ?? roundObj.boundaries?.freeze_start_tick);

  let desiredTick = targetTick;
  if (desiredTick === null && targetSec !== null && startTick !== null) {
    desiredTick = Math.round(startTick + targetSec * tickrate);
  }
  if (desiredTick === null) {
    // Pick median/first valid snapshot tick from focus player or first player with rows
    const focusKey = focusPlayerId ? normalizePlayerIdKey(focusPlayerId) : '';
    const refPs = (focusKey
      ? roundObj.snapshots_by_player.find((ps) => normalizePlayerIdKey(ps?.player_id) === focusKey)
      : null) || roundObj.snapshots_by_player.find((ps) => Array.isArray(ps?.rows) && ps.rows.length > 0);
    if (refPs && Array.isArray(refPs.rows) && refPs.rows.length > 0) {
      const midRow = refPs.rows[Math.floor(refPs.rows.length / 2)];
      desiredTick = toFinite(midRow?.[0]);
    }
  }

  const rawPlayers = [];
  let chosenTick = desiredTick;
  let bestFocusTickDiff = Infinity;

  for (const ps of roundObj.snapshots_by_player) {
    if (!ps || !Array.isArray(ps.rows) || ps.rows.length === 0) continue;
    let bestRow = null;
    let bestDiff = Infinity;
    for (const row of ps.rows) {
      const tk = toFinite(row?.[0]);
      if (tk === null) continue;
      if (desiredTick === null) {
        bestRow = row;
        bestDiff = 0;
        break;
      }
      const diff = Math.abs(tk - desiredTick);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestRow = row;
      }
    }
    if (!bestRow || (desiredTick !== null && bestDiff > MAX_DEEP_SNAPSHOT_DIFF_TICKS)) continue;

    const tk = Math.round(Number(bestRow[0]));
    const pid = ps.player_id != null ? String(ps.player_id) : null;
    const pKey = pid ? normalizePlayerIdKey(pid) : '';
    const isFocus = Boolean(focusPlayerId && pKey && pKey === normalizePlayerIdKey(focusPlayerId));
    if (isFocus && bestDiff < bestFocusTickDiff) {
      bestFocusTickDiff = bestDiff;
      chosenTick = tk;
    } else if (chosenTick === null) {
      chosenTick = tk;
    }

    const hp = toFinite(bestRow[6]);
    const alive = bestRow[8] === false || bestRow[8] === 0 || (hp !== null && hp <= 0) ? false : true;
    if (!alive) continue;

    const wx = toFinite(bestRow[1]) !== null ? Number(bestRow[1]) * quant : null;
    const wy = toFinite(bestRow[2]) !== null ? Number(bestRow[2]) * quant : null;
    const wz = toFinite(bestRow[3]) !== null ? Number(bestRow[3]) * quant : null;
    const pt = toValidRadarPoint(mapInfo.mapName, mapInfo.isMultiLevel, {
      worldPos: wx !== null && wy !== null ? { x: wx, y: wy, z: wz } : null,
      fallbackLevel: 'upper',
    });
    if (!pt) continue;

    const meta = pKey ? rosterMeta.get(pKey) : null;
    const side = normalizeSide(ps.side || meta?.side);
    if (!side) continue;

    const rawYaw = toFinite(bestRow[4]) !== null ? Number(bestRow[4]) / 10 : null;
    const activeWeapon = bestRow[9] != null ? sanitizePlainText(String(bestRow[9]), 32) || null : null;

    // Null-safe inventory from frame or <= 0.5s kill snapshot
    let inv = null;
    const frameInv = (bestRow.length > 12 && bestRow[12] != null)
      ? bestRow[12]
      : (ps.inventory_by_tick?.[String(tk)] ?? roundObj.snapshot_inventories?.[String(pid)]?.[String(tk)] ?? null);
    if (frameInv != null) {
      inv = normalizeInventory(frameInv, {
        source: 'snapshot',
        activeWeapon,
        hasDefuser: bestRow[13],
        isBombCarrier: bestRow[14],
      });
    } else if (pKey && killInvIndex.has(pKey)) {
      let bestKill = null;
      let bestKillDiff = Infinity;
      for (const cand of killInvIndex.get(pKey)) {
        const diff = Math.abs(tk - cand.tick);
        if (diff <= maxKillWindowTicks && diff < bestKillDiff) {
          bestKillDiff = diff;
          bestKill = cand;
        }
      }
      if (bestKill) {
        inv = normalizeInventory(bestKill.rawInv, {
          source: 'kill_snapshot',
          activeWeapon,
          hasDefuser: bestRow[13],
          isBombCarrier: bestRow[14],
        });
      }
    }

    const isCarrier = bestRow[14] === true
      || inv?.is_bomb_carrier === true
      || String(activeWeapon || '').toLowerCase() === 'c4';

    rawPlayers.push({
      playerId: pid,
      slotLabel: '',
      displayName: meta?.displayName || null,
      side,
      radarX: pt.x,
      radarY: pt.y,
      level: pt.level,
      yawDeg: normalizeYawToStratAngleDeg(rawYaw),
      worldYawDeg: round1(rawYaw),
      hp: hp !== null ? Math.round(hp) : null,
      alive: true,
      activeWeapon,
      isBombCarrier: isCarrier,
      isFocus,
      callout: pt.callout,
      inventory: inv,
    });
  }

  const players = assignPlayerRoleTags(
    assignPlayerSlotLabels(rawPlayers, focusPlayerId),
    { focusPlayerId, mapName: mapInfo.mapName, isMultiLevel: mapInfo.isMultiLevel }
  );
  if (!players.length) return null;

  const focusPlayer = players.find((p) => p.isFocus) || (focusPlayerId ? null : players[0]) || null;
  const focusInventory = focusPlayer?.inventory || null;

  const bomb = extractBombStateFromRoundEvents({
    roundObj,
    anchorTick: chosenTick,
    mapName: mapInfo.mapName,
    isMultiLevel: mapInfo.isMultiLevel,
    players,
  });

  const sceneLevel = mapInfo.isMultiLevel
    ? (focusPlayer?.level || bomb?.level || players[0].level || 'upper')
    : 'upper';

  const { activeUtility, utilityVectors, warnings: utilityWarnings } = collectRoundUtilityForMoment({
    roundObj,
    anchorTick: chosenTick,
    tickrate,
    mapName: mapInfo.mapName,
    isMultiLevel: mapInfo.isMultiLevel,
    rosterMeta,
    involvedPlayers: players,
    sceneLevel,
  });

  const resolvedSec = targetSec !== null
    ? targetSec
    : (chosenTick !== null && startTick !== null && chosenTick >= startTick
        ? round1((chosenTick - startTick) / tickrate)
        : null);

  const layers = buildV2LayersFromNormalized({
    players,
    bomb,
    activeUtility,
    utilityVectors,
    isMultiLevel: mapInfo.isMultiLevel,
  });

  return {
    available: true,
    grounding_fidelity: 'deep_snapshot',
    mapSlug: mapInfo.mapSlug,
    mapName: mapInfo.mapName,
    isMultiLevel: mapInfo.isMultiLevel,
    level: sceneLevel,
    roundNumber: roundObj.round_number ?? null,
    tick: chosenTick ?? null,
    sec: resolvedSec,
    focusPlayerId: focusPlayer?.playerId || focusPlayerId || null,
    focusPlayer,
    focusInventory,
    players,
    bomb,
    activeUtility,
    warnings: utilityWarnings || [],
    eventEvidence: null,
    layers,
  };
}

function tryBuildFromRoundEvents({
  mapInfo,
  roundObj,
  anchor,
  targetTick,
  targetSec,
  focusPlayerId,
  tickrate,
  rosterMeta,
}) {
  if (!roundObj) return null;
  const events = Array.isArray(roundObj.events) ? roundObj.events : [];
  const throws = Array.isArray(roundObj.utility_throws) ? roundObj.utility_throws : [];
  if (!events.length && !throws.length) return null;

  const startTick = toFinite(roundObj.boundaries?.live_start_tick ?? roundObj.boundaries?.freeze_start_tick);
  let resolvedAnchorTick = targetTick;
  if (resolvedAnchorTick === null && targetSec !== null && startTick !== null) {
    resolvedAnchorTick = Math.round(startTick + targetSec * tickrate);
  }

  const focusKey = focusPlayerId ? normalizePlayerIdKey(focusPlayerId) : '';
  const playerMap = new Map();
  let focusDeathInventory = null;
  const supportTeammateIds = new Set();
  const victimUtilityItems = [];

  const upsertCandidate = (pid, sideVal, pt, yawVal, eventTick, opts = {}) => {
    if (!pt) return;
    const rawId = pid ? String(pid).trim() : null;
    const pKey = rawId ? normalizePlayerIdKey(rawId) : `anon_${sideVal || 'u'}_${pt.x}_${pt.y}`;
    const meta = rawId ? rosterMeta.get(pKey) : null;
    const side = normalizeSide(sideVal || meta?.side);
    if (!side) return;

    const tickDiff = resolvedAnchorTick !== null && eventTick !== null
      ? Math.abs(eventTick - resolvedAnchorTick)
      : 0;
    const priorityScore = tickDiff - (opts.isFocusEvent ? 100000 : 0);

    const prev = playerMap.get(pKey);
    if (prev && prev._priority <= priorityScore) return;

    playerMap.set(pKey, {
      playerId: rawId,
      slotLabel: '',
      displayName: meta?.displayName || null,
      side,
      radarX: pt.x,
      radarY: pt.y,
      level: pt.level,
      yawDeg: normalizeYawToStratAngleDeg(yawVal),
      worldYawDeg: round1(yawVal),
      hp: opts.isVictimAtTick ? 0 : null,
      alive: !opts.isVictimAtTick,
      activeWeapon: opts.activeWeapon ? sanitizePlainText(String(opts.activeWeapon), 32) : null,
      isBombCarrier: Boolean(opts.isBombCarrier),
      isFocus: Boolean(focusKey && pKey === focusKey),
      callout: pt.callout || opts.callout || null,
      inventory: opts.inventory || null,
      _priority: priorityScore,
    });
  };

  const incidentWindowBeforeTicks = Math.round(INCIDENT_WINDOW_BEFORE_SEC * tickrate);
  const incidentWindowAfterTicks = Math.round(INCIDENT_WINDOW_AFTER_SEC * tickrate);
  const isInIncidentWindow = (tk) => {
    if (resolvedAnchorTick === null || tk === null) return true;
    return tk >= (resolvedAnchorTick - incidentWindowBeforeTicks) && tk <= (resolvedAnchorTick + incidentWindowAfterTicks);
  };

  for (const ev of events) {
    if (!ev || typeof ev !== 'object') continue;
    const evTick = toFinite(ev.tick);
    if (ev.type === 'kill') {
      const attackerId = ev.actor_id || null;
      const victimId = (Array.isArray(ev.target_ids) && ev.target_ids[0]) || ev.victim_id || null;
      const isVictimFocus = Boolean(focusKey && victimId && normalizePlayerIdKey(victimId) === focusKey);
      const isAttackerFocus = Boolean(focusKey && attackerId && normalizePlayerIdKey(attackerId) === focusKey);
      if (!isInIncidentWindow(evTick) && !(isVictimFocus || isAttackerFocus)) continue;

      const attackerSide = ev.data?.attacker_side || ev.side || null;
      const attackerPt = toValidRadarPoint(mapInfo.mapName, mapInfo.isMultiLevel, {
        worldPos: ev.position,
        radarPos: ev.radar_position,
        fallbackLevel: anchor?.level || 'upper',
      });
      if (attackerId && attackerPt) {
        upsertCandidate(
          attackerId,
          attackerSide,
          attackerPt,
          ev.data?.attacker_yaw ?? ev.yaw ?? null,
          evTick,
          {
            activeWeapon: ev.weapon_id || null,
            callout: ev.area_callout || null,
            isFocusEvent: isAttackerFocus,
          }
        );
      }

      const victimSide = ev.data?.victim_side || (normalizeSide(attackerSide) === 'CT' ? 'T' : (normalizeSide(attackerSide) === 'T' ? 'CT' : null));
      const victimPt = toValidRadarPoint(mapInfo.mapName, mapInfo.isMultiLevel, {
        worldPos: ev.target_position,
        radarPos: ev.target_radar_position,
        fallbackLevel: anchor?.level || 'upper',
      });

      const rawDeathInv = ev.data?.death_inventory !== undefined
        ? ev.data.death_inventory
        : (Array.isArray(ev.data?.victim_utility_items) ? ev.data.victim_utility_items : null);
      const normDeathInv = rawDeathInv != null
        ? normalizeInventory(rawDeathInv, {
            source: 'kill_snapshot',
            activeWeapon: ev.data?.victim_active_weapon || null,
          })
        : null;

      if (isVictimFocus || (!focusKey && rawDeathInv != null && !focusDeathInventory)) {
        if (normDeathInv) focusDeathInventory = normDeathInv;
        if (Array.isArray(ev.data?.victim_utility_items)) {
          for (const item of ev.data.victim_utility_items) {
            const cleanItem = sanitizePlainText(String(item), 32);
            if (cleanItem && !victimUtilityItems.includes(cleanItem)) victimUtilityItems.push(cleanItem);
          }
        }
        if (Array.isArray(ev.data?.support_teammate_ids)) {
          for (const sid of ev.data.support_teammate_ids) {
            if (sid) supportTeammateIds.add(String(sid));
          }
        }
      }

      if (victimId && victimPt) {
        upsertCandidate(
          victimId,
          victimSide,
          victimPt,
          ev.data?.victim_yaw ?? null,
          evTick,
          {
            activeWeapon: ev.data?.victim_active_weapon || null,
            callout: ev.target_area_callout || null,
            inventory: normDeathInv,
            isVictimAtTick: resolvedAnchorTick !== null && evTick !== null && resolvedAnchorTick > evTick,
            isFocusEvent: isVictimFocus,
          }
        );
      }
    } else if (ev.type === 'bomb' && ev.actor_id) {
      if (!isInIncidentWindow(evTick) && !(focusKey && normalizePlayerIdKey(ev.actor_id) === focusKey)) continue;
      const planterPt = toValidRadarPoint(mapInfo.mapName, mapInfo.isMultiLevel, {
        worldPos: ev.position,
        radarPos: ev.radar_position,
        fallbackLevel: anchor?.level || 'upper',
      }) || (ev.area_callout ? resolveCalloutCenterRadarPoint(mapInfo.mapName, mapInfo.isMultiLevel, ev.area_callout) : null);
      if (planterPt) {
        upsertCandidate(ev.actor_id, ev.side || 'T', planterPt, null, evTick, {
          isBombCarrier: String(ev.data?.event || '').toLowerCase() !== 'planted',
          callout: ev.area_callout || null,
          isFocusEvent: Boolean(focusKey && normalizePlayerIdKey(ev.actor_id) === focusKey),
        });
      }
    }
  }

  for (const ut of throws) {
    if (!ut || typeof ut !== 'object' || !ut.player_id) continue;
    const tTick = toFinite(ut.throw_tick);
    const isFocusThrow = Boolean(focusKey && normalizePlayerIdKey(ut.player_id) === focusKey);
    if (!isInIncidentWindow(tTick) && !isFocusThrow) continue;
    const startPt = toValidRadarPoint(mapInfo.mapName, mapInfo.isMultiLevel, {
      worldPos: ut.start_position,
      radarPos: ut.start_radar_position,
      fallbackLevel: anchor?.level || 'upper',
    });
    if (startPt) {
      upsertCandidate(ut.player_id, ut.side || ut.thrower_side, startPt, null, tTick, {
        callout: ut.start_area_callout || null,
        isFocusEvent: isFocusThrow,
      });
    }
  }

  const incidentEvidence = extractIncidentEvidence({
    roundObj,
    targetTick: resolvedAnchorTick,
    tickrate,
    focusPlayerId,
  });
  const candidatePlayers = Array.from(playerMap.values()).map(({ _priority, ...rest }) => {
    void _priority;
    return rest;
  });
  const filteredPlayers = (resolvedAnchorTick !== null || incidentEvidence.hasIncidentKill)
    ? selectSceneInvolvedPlayers(candidatePlayers, {
        mapName: mapInfo.mapName,
        isMultiLevel: mapInfo.isMultiLevel,
        focusPlayerId,
        incidentEvidence,
      })
    : candidatePlayers;
  const players = assignPlayerRoleTags(
    assignPlayerSlotLabels(filteredPlayers, focusPlayerId),
    { incidentEvidence, focusPlayerId, mapName: mapInfo.mapName, isMultiLevel: mapInfo.isMultiLevel }
  );

  const bomb = extractBombStateFromRoundEvents({
    roundObj,
    anchorTick: resolvedAnchorTick,
    mapName: mapInfo.mapName,
    isMultiLevel: mapInfo.isMultiLevel,
    players,
  });

  const preliminaryFocus = players.find((p) => p.isFocus) || (focusPlayerId ? null : players[0]) || null;
  const preliminaryLevel = mapInfo.isMultiLevel
    ? (preliminaryFocus?.level || normalizeExplicitLevel(anchor?.level) || bomb?.level || players[0]?.level || 'upper')
    : 'upper';

  const { activeUtility, utilityVectors, warnings: utilityWarnings } = collectRoundUtilityForMoment({
    roundObj,
    anchorTick: resolvedAnchorTick,
    tickrate,
    mapName: mapInfo.mapName,
    isMultiLevel: mapInfo.isMultiLevel,
    rosterMeta,
    involvedPlayers: players,
    sceneLevel: preliminaryLevel,
  });

  if (!players.length && !bomb && !activeUtility.length && !utilityVectors.length) {
    return null;
  }

  const focusPlayer = preliminaryFocus;
  const focusInventory = focusPlayer?.inventory || focusDeathInventory || null;

  const sceneLevel = mapInfo.isMultiLevel
    ? (focusPlayer?.level || normalizeExplicitLevel(anchor?.level) || bomb?.level || players[0]?.level || activeUtility[0]?.level || 'upper')
    : 'upper';

  const layers = buildV2LayersFromNormalized({
    players,
    bomb,
    activeUtility,
    utilityVectors,
    isMultiLevel: mapInfo.isMultiLevel,
  });

  const resolvedSec = targetSec !== null
    ? targetSec
    : (resolvedAnchorTick !== null && startTick !== null && resolvedAnchorTick >= startTick
        ? round1((resolvedAnchorTick - startTick) / tickrate)
        : null);

  return {
    available: true,
    grounding_fidelity: 'event_partial',
    mapSlug: mapInfo.mapSlug,
    mapName: mapInfo.mapName,
    isMultiLevel: mapInfo.isMultiLevel,
    level: sceneLevel,
    roundNumber: roundObj.round_number ?? null,
    tick: resolvedAnchorTick ?? null,
    sec: resolvedSec,
    focusPlayerId: focusPlayer?.playerId || focusPlayerId || null,
    focusPlayer,
    focusInventory,
    players,
    bomb,
    activeUtility,
    warnings: utilityWarnings || [],
    eventEvidence: {
      victim_utility_items: victimUtilityItems,
      support_teammate_ids: Array.from(supportTeammateIds),
      events_checked: events.length,
      utility_throws_checked: throws.length,
      warnings: utilityWarnings || [],
    },
    layers,
  };
}

/**
 * Deterministically builds a grounded Before scene (players, deck level, bomb,
 * active utility, focus inventory, and strat.schema.v2 compatible layers)
 * without any LLM call or external side effects.
 */
function tryBuildFromIncidentFrame({
  mapInfo,
  incidentFrame,
  anchor,
  targetRound,
  targetTick,
  targetSec,
  focusPlayerId,
  roundObj,
  tickrate,
  rosterMeta,
}) {
  if (!incidentFrame || typeof incidentFrame !== 'object' || Array.isArray(incidentFrame)) return null;
  if (hasForbiddenKeys(incidentFrame)) return null;
  if (!Array.isArray(incidentFrame.players) || incidentFrame.players.length === 0) return null;

  const frameMap = normalizeCalloutMapName(incidentFrame.mapName);
  if (mapInfo.mapName && frameMap && frameMap !== mapInfo.mapName) return null;
  const frameRound = normalizeAnchorRound(incidentFrame.roundNumber);
  if (targetRound !== null && frameRound !== null && targetRound !== frameRound) return null;
  if (anchor?.matchId && incidentFrame.matchId && String(anchor.matchId) !== String(incidentFrame.matchId)) {
    return null;
  }

  const effectiveRate = toFinite(incidentFrame.tickrate) ?? tickrate;
  const resolvedAnchorTick = targetTick ?? normalizeAnchorTick(incidentFrame.anchorTick);
  if (resolvedAnchorTick === null) return null;

  const evidence = extractIncidentEvidence({
    roundObj,
    targetTick: resolvedAnchorTick,
    tickrate: effectiveRate,
    focusPlayerId,
  });
  const focusKey = focusPlayerId ? normalizePlayerIdKey(focusPlayerId) : '';
  const startTick = toFinite(roundObj?.boundaries?.live_start_tick ?? roundObj?.boundaries?.freeze_start_tick);

  // Optional alive_inventories_at_death lookup from Action 8.1.1
  const aliveDatasetByPlayer = new Map();
  if (Array.isArray(roundObj?.alive_inventories_at_death)) {
    for (const entry of roundObj.alive_inventories_at_death) {
      if (!entry || typeof entry !== 'object') continue;
      const eTick = toFinite(entry.tick);
      if (eTick !== null && Math.abs(eTick - resolvedAnchorTick) > Math.round(effectiveRate * 1.0)) continue;
      const pid = entry.player_id || entry.steamid;
      if (!pid || !Array.isArray(entry.inventory)) continue;
      aliveDatasetByPlayer.set(normalizePlayerIdKey(pid), entry.inventory);
    }
  }

  const rawPlayers = [];
  let chosenTick = resolvedAnchorTick;

  for (const pEntry of incidentFrame.players) {
    if (!pEntry || typeof pEntry !== 'object' || !Array.isArray(pEntry.frames) || !pEntry.frames.length) continue;
    const pid = pEntry.player_id ? String(pEntry.player_id).trim() : null;
    if (!pid) continue;
    const pKey = normalizePlayerIdKey(pid);
    const isIncidentVictim = Boolean(evidence.victimKey && pKey === evidence.victimKey);
    const isFocus = Boolean(focusKey && pKey === focusKey);

    // Prefer exact/pre-death frame (<= resolvedAnchorTick) for victim or exact match; otherwise nearest within 3s
    let bestFrame = null;
    let bestDiff = Infinity;
    let bestIsPreOrAt = false;
    for (const f of pEntry.frames) {
      if (!f || typeof f !== 'object') continue;
      const fTick = toFinite(f.tick);
      if (fTick === null) continue;
      const diff = Math.abs(fTick - resolvedAnchorTick);
      if (diff > MAX_INCIDENT_FRAME_DIFF_TICKS) continue;
      const isPreOrAt = fTick <= resolvedAnchorTick && f.alive !== false;
      const preferThis = (isIncidentVictim || isFocus)
        ? (isPreOrAt && !bestIsPreOrAt) || (isPreOrAt === bestIsPreOrAt && diff < bestDiff)
        : diff < bestDiff;
      if (preferThis) {
        bestFrame = f;
        bestDiff = diff;
        bestIsPreOrAt = isPreOrAt;
      }
    }
    if (!bestFrame) continue;

    // Keep incident victim (even if killed at anchorTick) with pre-death position; drop unrelated corpses
    const hp = toFinite(bestFrame.health);
    const frameAlive = bestFrame.alive !== false && (hp === null || hp > 0);
    if (!frameAlive && !isIncidentVictim && !isFocus) continue;

    const pt = toValidRadarPoint(mapInfo.mapName, mapInfo.isMultiLevel, {
      worldPos: { x: bestFrame.x, y: bestFrame.y, z: bestFrame.z },
      levelHint: bestFrame.level || null,
      fallbackLevel: anchor?.level || 'upper',
    });
    if (!pt) continue;

    const meta = rosterMeta.get(pKey) || null;
    const side = normalizeSide(pEntry.side || meta?.side);
    if (!side) continue;

    if (isFocus) chosenTick = Math.round(Number(bestFrame.tick));

    const activeWeapon = bestFrame.active_weapon ? sanitizePlainText(String(bestFrame.active_weapon), 32) || null : null;

    // Strict null-safe inventory hydration from Action 8.1.1 datasets
    let inv = null;
    if (evidence.teammateUtilityById.has(pKey)) {
      inv = normalizeInventory(evidence.teammateUtilityById.get(pKey), { source: 'kill_snapshot', activeWeapon });
    } else if (aliveDatasetByPlayer.has(pKey)) {
      inv = normalizeInventory(aliveDatasetByPlayer.get(pKey), { source: 'kill_snapshot', activeWeapon });
    } else if (isIncidentVictim && evidence.victimDeathInventory) {
      inv = evidence.victimDeathInventory;
    }

    const yawRaw = toFinite(bestFrame.yaw);
    rawPlayers.push({
      playerId: pid,
      slotLabel: '',
      displayName: sanitizePlainText(pEntry.name || meta?.displayName || '', 24) || null,
      side,
      radarX: pt.x,
      radarY: pt.y,
      worldX: pt.worldX,
      worldY: pt.worldY,
      worldZ: pt.worldZ,
      level: pt.level,
      yawDeg: normalizeYawToStratAngleDeg(yawRaw),
      worldYawDeg: round1(yawRaw),
      hp: isIncidentVictim && !frameAlive ? 0 : (hp !== null ? Math.round(hp) : null),
      alive: isIncidentVictim ? frameAlive : true,
      activeWeapon,
      isBombCarrier: Boolean(inv?.is_bomb_carrier || String(activeWeapon || '').toLowerCase() === 'c4'),
      isFocus,
      callout: pt.callout,
      inventory: inv,
    });
  }

  if (!rawPlayers.length) return null;

  const filtered = selectSceneInvolvedPlayers(rawPlayers, {
    mapName: mapInfo.mapName,
    isMultiLevel: mapInfo.isMultiLevel,
    focusPlayerId,
    incidentEvidence: evidence,
  });
  const players = assignPlayerRoleTags(
    assignPlayerSlotLabels(filtered, focusPlayerId),
    { incidentEvidence: evidence, focusPlayerId, mapName: mapInfo.mapName, isMultiLevel: mapInfo.isMultiLevel }
  );
  if (!players.length) return null;

  const focusPlayer = players.find((p) => p.isFocus)
    || (evidence.victimKey ? players.find((p) => normalizePlayerIdKey(p.playerId) === evidence.victimKey) : null)
    || (focusPlayerId ? null : players[0])
    || null;
  const focusInventory = focusPlayer?.inventory || (focusPlayer && evidence.victimKey === normalizePlayerIdKey(focusPlayer.playerId) ? evidence.victimDeathInventory : null) || null;

  const bomb = extractBombStateFromRoundEvents({
    roundObj,
    anchorTick: chosenTick,
    mapName: mapInfo.mapName,
    isMultiLevel: mapInfo.isMultiLevel,
    players,
  });

  const sceneLevel = mapInfo.isMultiLevel
    ? (focusPlayer?.level || normalizeExplicitLevel(anchor?.level) || bomb?.level || players[0].level || 'upper')
    : 'upper';

  const { activeUtility, utilityVectors, warnings: utilityWarnings } = roundObj
    ? collectRoundUtilityForMoment({
        roundObj,
        anchorTick: chosenTick,
        tickrate: effectiveRate,
        mapName: mapInfo.mapName,
        isMultiLevel: mapInfo.isMultiLevel,
        rosterMeta,
        involvedPlayers: players,
        sceneLevel,
      })
    : { activeUtility: [], utilityVectors: [], warnings: [] };

  const resolvedSec = targetSec !== null
    ? targetSec
    : (startTick !== null && chosenTick >= startTick ? round1((chosenTick - startTick) / effectiveRate) : null);

  const layers = buildV2LayersFromNormalized({
    players,
    bomb,
    activeUtility,
    utilityVectors,
    isMultiLevel: mapInfo.isMultiLevel,
  });

  return {
    available: true,
    grounding_fidelity: 'live_snapshot',
    mapSlug: mapInfo.mapSlug,
    mapName: mapInfo.mapName,
    isMultiLevel: mapInfo.isMultiLevel,
    level: sceneLevel,
    roundNumber: frameRound ?? targetRound ?? null,
    tick: chosenTick,
    sec: resolvedSec,
    focusPlayerId: focusPlayer?.playerId || focusPlayerId || null,
    focusPlayer,
    focusInventory,
    players,
    bomb,
    activeUtility,
    warnings: utilityWarnings || [],
    eventEvidence: evidence.hasIncidentKill ? {
      victim_utility_items: evidence.victimUtilityItems,
      support_teammate_ids: evidence.supportTeammateIds,
      victim_id: evidence.victimId,
      killer_id: evidence.killerId,
      warnings: utilityWarnings || [],
    } : null,
    layers,
  };
}

export function buildGroundedBeforeScene({
  mapSlug = null,
  deepDoc = null,
  overviewDoc = null,
  coachSceneContext = null,
  incidentFrame = null,
  anchor = null,
  locale = 'fa',
  isFrozenStrictMode = false,
  mistakeCode = null,
} = {}) {
  const effectiveMistakeCode = mistakeCode
    || anchor?.mistakeCode
    || anchor?.mistake_code
    || coachSceneContext?.mistakeCode
    || null;
  const mapInfo = resolveSceneMapMeta({
    mapSlug,
    deepDoc,
    overviewDoc,
    coachSceneContext,
    anchor,
  });

  const targetRound = normalizeAnchorRound(
    anchor?.roundNumber ?? anchor?.round_number ?? coachSceneContext?.roundNumber ?? coachSceneContext?.sceneSnapshot?.roundNumber ?? incidentFrame?.roundNumber
  );
  const targetTick = normalizeAnchorTick(
    anchor?.tick ?? coachSceneContext?.tick ?? coachSceneContext?.sceneSnapshot?.tick ?? incidentFrame?.anchorTick
  );
  const targetSec = toFinite(
    anchor?.sec ?? coachSceneContext?.sec ?? coachSceneContext?.sceneSnapshot?.sec
  );
  const focusPlayerIdRaw = anchor?.focusPlayerId
    ?? anchor?.focus_player_id
    ?? coachSceneContext?.focusPlayerId
    ?? coachSceneContext?.sceneSnapshot?.focusPlayer?.playerId
    ?? null;
  const focusPlayerId = focusPlayerIdRaw != null && String(focusPlayerIdRaw).trim()
    ? String(focusPlayerIdRaw).trim()
    : null;

  const roundObj = resolveRoundObject(deepDoc, targetRound);
  const tickrate = resolveTickRate(deepDoc, overviewDoc);
  const { playerMeta } = buildRosterMaps(deepDoc, overviewDoc, roundObj);

  const attachCapabilities = (scene, explicitScope = null, fromIncidentFrame = false) => {
    const frameSource = resolveSceneFrameSource(scene.grounding_fidelity, { fromIncidentFrame });
    const inventoryScope = resolveSceneInventoryScope({
      players: scene.players,
      focusPlayer: scene.focusPlayer,
      roundObj,
      targetTick: scene.tick ?? targetTick,
      eventEvidence: scene.eventEvidence,
      explicitScope,
    });
    const caps = buildSceneCapabilityFlags({
      frameSource,
      inventoryScope,
      groundingFidelity: scene.grounding_fidelity,
      fromIncidentFrame,
      locale,
    });
    return {
      ...scene,
      ...caps,
    };
  };

  const makeStrictFailure = (errorCode) => ({
    ...attachCapabilities({
      available: false,
      grounding_fidelity: 'none',
      mapSlug: mapInfo.mapSlug,
      mapName: mapInfo.mapName,
      isMultiLevel: mapInfo.isMultiLevel,
      level: null,
      roundNumber: targetRound ?? null,
      tick: targetTick ?? null,
      sec: targetSec ?? null,
      focusPlayerId,
      focusPlayer: null,
      focusInventory: null,
      players: [],
      bomb: null,
      activeUtility: [],
      eventEvidence: null,
      layers: { actual: [], utility: [], sightlines: [] },
    }),
    error_code: errorCode,
    http_status: 422,
    is_frozen_strict_mode: true,
    warnings: [errorCode],
  });

  // Priority 1: Short replay.bin.gz slice (`incidentFrame`) matching anchor
  const incidentMarkedUnfrozen = incidentFrame && incidentFrame.is_frozen_snapshot === false;
  const incidentScene = incidentMarkedUnfrozen
    ? null
    : tryBuildFromIncidentFrame({
        mapInfo,
        incidentFrame,
        anchor,
        targetRound,
        targetTick,
        targetSec,
        focusPlayerId,
        roundObj,
        tickrate,
        rosterMeta: playerMeta,
      });
  if (incidentScene) {
    const hasRealYaw = incidentScene.players.some((p) => p.worldYawDeg !== null || p.yawDeg !== null);
    if (isFrozenStrictMode) {
      if (!hasRealYaw) {
        return makeStrictFailure('REPLAY_FRAMES_REQUIRED');
      }
      if (isTeamOrDuelMistakeCode(effectiveMistakeCode) && incidentScene.players.length < 2) {
        return makeStrictFailure('INCOMPLETE_SCENE_SNAPSHOT');
      }
      const enriched = attachCapabilities(incidentScene, null, true);
      return {
        ...enriched,
        is_frozen_strict_mode: true,
        is_frozen_snapshot: true,
        ...(incidentFrame?.window_reason ? { window_reason: incidentFrame.window_reason } : {}),
        ...(incidentFrame?.window_before_sec != null ? { window_before_sec: incidentFrame.window_before_sec } : {}),
        ...(incidentFrame?.window_after_sec != null ? { window_after_sec: incidentFrame.window_after_sec } : {}),
        ...(Array.isArray(incidentFrame?.causal_events) ? { causal_events: incidentFrame.causal_events } : {}),
      };
    }
    return attachCapabilities(incidentScene, null, true);
  }

  // Strict v8.2 frozen mode NEVER falls back to live_snapshot / deep_snapshot / event guess
  if (isFrozenStrictMode) {
    return makeStrictFailure('REPLAY_FRAMES_REQUIRED');
  }

  // Priority 2: Live Replay CoachSceneContext snapshot matching the target anchor
  const liveRejectReasons = [];
  const liveScene = tryBuildFromLiveSnapshot({
    mapInfo,
    coachSceneContext,
    anchor,
    targetRound,
    targetTick,
    targetSec,
    focusPlayerId,
    deepRound: roundObj,
    tickrate,
    rosterMeta: playerMeta,
    mistakeCode: effectiveMistakeCode,
    onReject: (code) => liveRejectReasons.push(code),
  });
  if (liveScene) {
    return attachCapabilities(liveScene, coachSceneContext?.sceneSnapshot?.inventory_scope ?? null);
  }

  // Priority 3: Closest deepDoc snapshot frame (snapshots_by_player)
  const deepScene = tryBuildFromDeepSnapshots({
    mapInfo,
    deepDoc,
    roundObj,
    targetTick,
    targetSec,
    focusPlayerId,
    tickrate,
    rosterMeta: playerMeta,
  });
  if (deepScene) return attachCapabilities(deepScene);

  // Priority 4: Light event fallback from round kill / utility_throws / bomb events
  const eventScene = tryBuildFromRoundEvents({
    mapInfo,
    roundObj,
    anchor,
    targetTick,
    targetSec,
    focusPlayerId,
    tickrate,
    rosterMeta: playerMeta,
  });
  if (eventScene) {
    const out = attachCapabilities(eventScene);
    if (liveRejectReasons.length) {
      out.warnings = [...new Set([...(out.warnings || []), ...liveRejectReasons])];
    }
    return out;
  }

  // Priority 5: Explicit unavailable fallback (no fabrication)
  const unavail = attachCapabilities({
    available: false,
    grounding_fidelity: 'none',
    mapSlug: mapInfo.mapSlug,
    mapName: mapInfo.mapName,
    isMultiLevel: mapInfo.isMultiLevel,
    level: null,
    roundNumber: targetRound ?? null,
    tick: targetTick ?? null,
    sec: targetSec ?? null,
    focusPlayerId,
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
  });
  if (liveRejectReasons.length) {
    unavail.error_code = liveRejectReasons[0];
    unavail.warnings = [...new Set([...(unavail.warnings || []), ...liveRejectReasons])];
  }
  return unavail;
}
