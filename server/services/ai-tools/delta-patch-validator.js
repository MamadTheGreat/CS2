/* MatchMind CS2 — Minimal Delta Patch Schema & Immutable Locks Builder (v8.2 · Action 8.2.6)
 * (/server/services/ai-tools/delta-patch-validator.js)
 *
 * Pure, cycle-free module defining the canonical v8.2 Minimal Delta Patch contract
 * and constructing the 4 immutable reality locks snapshot from a frozen Before scene:
 *   1. lockedOpponents[]            — opposing side positions/angles cannot be modified
 *   2. lockedInventoriesByPlayerId  — real per-player grenade inventory at anchorTick
 *   3. lockedActiveWorldElements[]  — active smoke/molotov/flash/he/bomb world state
 *   4. mapGeometryMeta              — fixed radar bounds, deck rules & nav-grid flags
 *
 * Enforces strict plain-object allowlists, prototype-pollution protection, coordinate
 * bounds [0..1024], and forbids full scene rewrites (beforeElements / layers / actual).
 * Lock-rule runtime enforcement against A* / occlusion walls is added in Action 8.2.7.
 */

import { UNITS_PER_METER } from '../../../demo-extractor/tactical_geometry.mjs';
import {
  STRAT_LIMITS,
  isMultiLevelStratSlug,
} from '../../../demo-extractor/strat_schema_v2.mjs';
import {
  SPATIAL_ERROR_CODES,
  SPATIAL_WARNING_CODES,
  doesSegmentCrossBlockingWall,
  findFirstClearWaypointAlongPath,
  resolveChokePointById,
  validateMovePlayerElement,
  validateUtilityVectorElement,
  verifyWorldStateElementsPreserved,
} from './spatial-validator.js';

export const DELTA_PATCH_SCHEMA_VERSION = '1.0.0';

export const DELTA_STRATEGY_CHOICES = Object.freeze([
  'prevent_victim_death',
  'improve_trader_path',
  'combined_friendly_fix',
  'general_friendly_fix',
]);

export const DELTA_ALLOWED_OPS = Object.freeze([
  'move_friendly',
  'reaim_friendly',
  'use_owned_utility',
  'hold_timing',
]);

export const DELTA_OWNED_GRENADES = Object.freeze([
  'smoke',
  'flash',
  'molotov',
  'he',
  'decoy',
]);

export const DELTA_THROW_STYLES = Object.freeze([
  'stand',
  'jumpthrow',
  'runthrow',
  'crouch',
  'popflash',
]);

export const DELTA_PATCH_SOURCES = Object.freeze([
  'frozen_before',
  'ai_delta',
  'user',
]);

export const DELTA_LOCK_ERROR_CODES = Object.freeze({
  INVALID_DELTA_PATCH_SCHEMA: 'INVALID_DELTA_PATCH_SCHEMA',
  FORBIDDEN_SCENE_REWRITE: 'FORBIDDEN_SCENE_REWRITE',
  LOCKED_OPPONENT_VIOLATION: 'LOCKED_OPPONENT_VIOLATION',
  UTILITY_NOT_IN_INVENTORY: 'UTILITY_NOT_IN_INVENTORY',
  UTILITY_INVENTORY_UNVERIFIED_BLOCKED: 'UTILITY_INVENTORY_UNVERIFIED_BLOCKED',
  LOCKED_WORLD_STATE_VIOLATION: 'LOCKED_WORLD_STATE_VIOLATION',
  PATH_BLOCKED_BY_WALL: 'PATH_BLOCKED_BY_WALL',
  HOLD_ANGLE_BLOCKED_BY_WALL: 'HOLD_ANGLE_BLOCKED_BY_WALL',
  UNKNOWN_FRIENDLY_ACTOR: 'UNKNOWN_FRIENDLY_ACTOR',
  INVALID_TARGET_ENEMY: 'INVALID_TARGET_ENEMY',
});

export const DELTA_LIMITS = Object.freeze({
  canvasMin: STRAT_LIMITS.canvasMin,
  canvasMax: STRAT_LIMITS.canvasMax,
  maxPatches: 8,
  maxReasonLen: STRAT_LIMITS.maxReasonLen,
  maxSummaryReasonLen: 280,
  maxDisplayNameLen: STRAT_LIMITS.maxDisplayNameLen,
  maxPlayerIdLen: STRAT_LIMITS.maxActorIdLen,
  maxChokePointIdLen: 48,
  fovDegMin: 10,
  fovDegMax: 120,
  defaultFovDeg: 40,
  waitSecMin: 0.3,
  waitSecMax: 4.0,
});

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const FORBIDDEN_REWRITE_KEYS = new Set([
  'beforeElements',
  'before_elements',
  'beforeItems',
  'before_items',
  'afterItems',
  'layers',
  'actual',
  'suggested',
  'players',
  'activeUtility',
  'active_utility',
  'active_world_utility',
  'items',
  'bomb',
]);
const WORLD_MUTATION_KEYS = new Set([
  'remove_world_ids',
  'delete_world_ids',
  'clear_active_utility',
  'remove_active_utility',
  'remove_utility',
  'clear_smoke',
  'remove_smoke',
  'remove_molotov',
  'move_bomb',
]);
const WORLD_MUTATION_OPS = new Set([
  'remove_utility',
  'clear_smoke',
  'delete_smoke',
  'remove_smoke',
  'move_smoke',
  'clear_fire',
  'remove_molotov',
  'move_bomb',
  'remove_bomb',
  'delete_world_element',
  'clear_world_state',
]);

const STRATEGY_CHOICE_SET = new Set(DELTA_STRATEGY_CHOICES);
const ALLOWED_OP_SET = new Set(DELTA_ALLOWED_OPS);
const OWNED_GRENADE_SET = new Set(DELTA_OWNED_GRENADES);
const THROW_STYLE_SET = new Set(DELTA_THROW_STYLES);

const TOP_LEVEL_KEYS = new Set([
  'schema_version',
  'strategy_choice',
  'summary_reason',
  'patches',
]);

const OP_ALLOWED_KEYS = Object.freeze({
  move_friendly: new Set(['op', 'player_id', 'display_name', 'to_x', 'to_y', 'to', 'level', 'reason']),
  reaim_friendly: new Set(['op', 'player_id', 'display_name', 'target_enemy_id', 'choke_point_id', 'fov_deg', 'reason']),
  use_owned_utility: new Set(['op', 'player_id', 'display_name', 'grenade', 'to_x', 'to_y', 'to', 'level', 'throw_style', 'reason']),
  hold_timing: new Set(['op', 'player_id', 'display_name', 'wait_sec', 'reason']),
});

const STATIC_CLUB_LEAK_RE = /بهار[هة]|فرتن[گك]|bahareh?|fartang/gi;

function isPlainObjectSafe(val) {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

function findForbiddenKeys(value, loc = '$', seen = new Set()) {
  if (!value || typeof value !== 'object') return [];
  if (seen.has(value)) return [];
  seen.add(value);
  const hits = [];
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      hits.push(...findForbiddenKeys(value[i], `${loc}[${i}]`, seen));
    }
    return hits;
  }
  for (const key of Object.getOwnPropertyNames(value)) {
    if (FORBIDDEN_KEYS.has(key)) {
      hits.push(`${loc}.${key}`);
      continue;
    }
    hits.push(...findForbiddenKeys(value[key], `${loc}.${key}`, seen));
  }
  return hits;
}

function toFinite(val) {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function round1(val) {
  const n = toFinite(val);
  if (n === null) return null;
  const r = Math.round(n * 10) / 10;
  return Object.is(r, -0) ? 0 : r;
}

function round2(val) {
  const n = toFinite(val);
  if (n === null) return null;
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

function sanitizeCleanText(raw, maxLen) {
  if (typeof raw !== 'string') return '';
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if ((code >= 0 && code <= 31) || code === 127) {
      out += ' ';
      continue;
    }
    if ((code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)) {
      continue;
    }
    const ch = raw[i];
    if (ch === '<' || ch === '>') continue;
    out += ch;
  }
  return out
    .replace(STATIC_CLUB_LEAK_RE, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function normalizeSide(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'CT' || s === 'COUNTERTERRORIST' || s === 'COUNTER-TERRORIST' || s === '3') return 'CT';
  if (s === 'T' || s === 'TERRORIST' || s === '2') return 'T';
  return null;
}

function normalizeLevel(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'upper' || s === 'lower') return s;
  return null;
}

function normalizeGrenadeKind(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'smoke' || s.includes('smokegrenade')) return 'smoke';
  if (s === 'flash' || s.includes('flashbang')) return 'flash';
  if (s === 'molotov' || s === 'incgrenade' || s === 'incendiary' || s === 'fire') return 'molotov';
  if (s === 'he' || s.includes('hegrenade')) return 'he';
  if (s === 'decoy') return 'decoy';
  return null;
}

export function normalizeLockPlayerId(raw) {
  return String(raw || '').trim().replace(/^steam:/i, '').toLowerCase();
}

function getRawPlayerId(p) {
  const v = p?.playerId ?? p?.player_id ?? null;
  return v !== null && v !== undefined && String(v).trim() ? String(v).trim() : null;
}

function getRawPlayerDisplayName(p) {
  const raw = p?.displayName ?? p?.display_name ?? p?.player_label ?? p?.name ?? '';
  return sanitizeCleanText(String(raw || ''), DELTA_LIMITS.maxDisplayNameLen) || null;
}

function getRawPlayerRadarPos(p) {
  const rx = toFinite(p?.radarX ?? p?.radar_x ?? p?.x);
  const ry = toFinite(p?.radarY ?? p?.radar_y ?? p?.y);
  if (rx === null || ry === null) return null;
  return { x: round1(rx), y: round1(ry) };
}

function normalizeLockedInventoryEntry(player, rawInv) {
  const pid = getRawPlayerId(player) || '';
  const slotLabel = typeof (player?.slotLabel ?? player?.label) === 'string'
    ? String(player.slotLabel ?? player.label).trim().toUpperCase()
    : null;
  const displayName = getRawPlayerDisplayName(player) || slotLabel || null;
  const side = normalizeSide(player?.side);

  if (!rawInv || typeof rawInv !== 'object' || Array.isArray(rawInv)) {
    return Object.freeze({
      player_id: pid,
      slot_label: slotLabel,
      display_name: displayName,
      side,
      verified: false,
      source: 'unavailable',
      has_smoke: null,
      has_flash: null,
      has_molotov: null,
      has_he: null,
      has_decoy: null,
      has_defuser: null,
      is_bomb_carrier: typeof player?.isBombCarrier === 'boolean' ? player.isBombCarrier : null,
      grenade_count: null,
    });
  }

  const hasSmoke = typeof rawInv.has_smoke === 'boolean' ? rawInv.has_smoke : false;
  const flashNum = typeof rawInv.has_flash === 'number' && Number.isFinite(rawInv.has_flash)
    ? Math.max(0, Math.min(4, Math.round(rawInv.has_flash)))
    : (rawInv.has_flash === true ? 1 : 0);
  const hasMolotov = typeof rawInv.has_molotov === 'boolean' ? rawInv.has_molotov : false;
  const hasHe = typeof rawInv.has_he === 'boolean' ? rawInv.has_he : false;
  const hasDecoy = typeof rawInv.has_decoy === 'boolean'
    ? rawInv.has_decoy
    : (typeof rawInv.decoy === 'number' && Number.isFinite(rawInv.decoy) ? rawInv.decoy > 0 : false);
  const source = typeof rawInv.source === 'string' && rawInv.source.trim()
    ? rawInv.source.trim()
    : 'snapshot';
  const explicitCount = toFinite(rawInv.grenade_count);
  const grenadeCount = explicitCount !== null && explicitCount >= 0 && explicitCount <= 8
    ? Math.round(explicitCount)
    : Math.min(8, (hasSmoke ? 1 : 0) + flashNum + (hasMolotov ? 1 : 0) + (hasHe ? 1 : 0) + (hasDecoy ? 1 : 0));

  return Object.freeze({
    player_id: pid,
    slot_label: slotLabel,
    display_name: displayName,
    side,
    verified: true,
    source,
    has_smoke: hasSmoke,
    has_flash: flashNum,
    has_molotov: hasMolotov,
    has_he: hasHe,
    has_decoy: hasDecoy,
    has_defuser: typeof rawInv.has_defuser === 'boolean' ? rawInv.has_defuser : null,
    is_bomb_carrier: typeof rawInv.is_bomb_carrier === 'boolean'
      ? rawInv.is_bomb_carrier
      : (typeof player?.isBombCarrier === 'boolean' ? player.isBombCarrier : null),
    grenade_count: grenadeCount,
  });
}

/**
 * Resolves the friendly side for a grounded Before scene.
 * Prioritizes focusPlayer / victim / trade_candidate, falling back to first player's side.
 */
export function resolveFriendlySideFromScene(groundedBefore) {
  if (!groundedBefore || typeof groundedBefore !== 'object') return null;
  const focusSide = normalizeSide(groundedBefore.focusPlayer?.side);
  if (focusSide) return focusSide;

  const players = Array.isArray(groundedBefore.players) ? groundedBefore.players : [];
  const victim = players.find((p) => (p?.roleTag ?? p?.role_tag) === 'victim');
  if (victim && normalizeSide(victim.side)) return normalizeSide(victim.side);

  const focusKey = groundedBefore.focusPlayerId ? normalizeLockPlayerId(groundedBefore.focusPlayerId) : '';
  if (focusKey) {
    const matched = players.find((p) => normalizeLockPlayerId(getRawPlayerId(p)) === focusKey);
    if (matched && normalizeSide(matched.side)) return normalizeSide(matched.side);
  }

  const trader = players.find((p) => (p?.roleTag ?? p?.role_tag) === 'trade_candidate');
  if (trader && normalizeSide(trader.side)) return normalizeSide(trader.side);

  const firstValid = players.find((p) => normalizeSide(p?.side));
  return firstValid ? normalizeSide(firstValid.side) : null;
}

/**
 * Builds an immutable snapshot of the 4 reality locks from a grounded Before scene.
 * Never mutates the input scene.
 */
export function buildImmutableLocksSnapshot(groundedBefore) {
  const safeScene = isPlainObjectSafe(groundedBefore) ? groundedBefore : {};
  const players = Array.isArray(safeScene.players) ? safeScene.players.filter((p) => p && typeof p === 'object') : [];
  const friendlySide = resolveFriendlySideFromScene(safeScene);

  const mapSlugRaw = typeof safeScene.mapSlug === 'string' && safeScene.mapSlug.trim()
    ? safeScene.mapSlug.trim().replace(/^de_/i, '').toLowerCase()
    : (typeof safeScene.mapName === 'string' && safeScene.mapName.trim()
        ? safeScene.mapName.trim().replace(/^de_/i, '').toLowerCase()
        : null);
  const mapNameRaw = typeof safeScene.mapName === 'string' && safeScene.mapName.trim()
    ? safeScene.mapName.trim().toLowerCase()
    : (mapSlugRaw ? `de_${mapSlugRaw}` : null);
  const isMultiLevel = typeof safeScene.isMultiLevel === 'boolean'
    ? safeScene.isMultiLevel
    : isMultiLevelStratSlug(mapSlugRaw);
  const effectiveLevel = isMultiLevel ? (normalizeLevel(safeScene.level) || 'upper') : 'upper';

  const friendlyPlayerIds = [];
  const lockedOpponents = [];
  const lockedInventoriesByPlayerId = {};

  for (const p of players) {
    const pid = getRawPlayerId(p);
    const pKey = normalizeLockPlayerId(pid);
    const side = normalizeSide(p.side);
    const pos = getRawPlayerRadarPos(p);
    const slotLabel = typeof (p.slotLabel ?? p.label) === 'string'
      ? String(p.slotLabel ?? p.label).trim().toUpperCase()
      : null;
    const displayName = getRawPlayerDisplayName(p) || slotLabel || null;
    const roleTag = typeof (p.roleTag ?? p.role_tag) === 'string'
      ? String(p.roleTag ?? p.role_tag).trim()
      : null;
    const level = isMultiLevel ? (normalizeLevel(p.level) || effectiveLevel) : 'upper';

    if (pKey) {
      lockedInventoriesByPlayerId[pKey] = normalizeLockedInventoryEntry(p, p.inventory);
    }

    if (friendlySide && side && side === friendlySide) {
      if (pid) friendlyPlayerIds.push(pid);
    } else if (friendlySide && side && side !== friendlySide) {
      lockedOpponents.push(Object.freeze({
        player_id: pid,
        player_key: pKey,
        slot_label: slotLabel,
        display_name: displayName,
        side,
        role_tag: roleTag,
        radar_x: pos ? pos.x : null,
        radar_y: pos ? pos.y : null,
        level,
        yaw_deg: round1(p.yawDeg ?? p.yaw_deg),
        world_yaw_deg: round1(p.worldYawDeg ?? p.world_yaw_deg),
        locked: true,
      }));
    }
  }

  const lockedActiveWorldElements = [];
  const activeUtil = Array.isArray(safeScene.activeUtility) ? safeScene.activeUtility : [];
  for (let i = 0; i < activeUtil.length; i += 1) {
    const u = activeUtil[i];
    if (!u || typeof u !== 'object') continue;
    const kind = normalizeGrenadeKind(u.kind) || String(u.kind || '').trim().toLowerCase();
    const pos = getRawPlayerRadarPos(u);
    if (!kind || !pos) continue;
    const radiusPx = toFinite(u.radiusPx ?? u.radius);
    lockedActiveWorldElements.push(Object.freeze({
      id: typeof (u.id ?? u.throwId) === 'string' && String(u.id ?? u.throwId).trim()
        ? String(u.id ?? u.throwId).trim()
        : `world_util_${i}`,
      kind,
      radar_x: pos.x,
      radar_y: pos.y,
      level: isMultiLevel ? (normalizeLevel(u.level) || effectiveLevel) : 'upper',
      radius_px: radiusPx !== null ? round1(radiusPx) : null,
      throw_id: typeof u.throwId === 'string' && u.throwId.trim() ? u.throwId.trim() : null,
      end_tick: toFinite(u.end_tick ?? u.endTick ?? u.expire_tick ?? u.expireTick),
      locked: true,
    }));
  }

  if (safeScene.bomb && typeof safeScene.bomb === 'object') {
    const bPos = getRawPlayerRadarPos(safeScene.bomb);
    if (bPos) {
      const stateRaw = String(safeScene.bomb.state || '').trim().toLowerCase();
      lockedActiveWorldElements.push(Object.freeze({
        id: 'world_bomb',
        kind: 'bomb',
        state: ['carried', 'dropped', 'planted'].includes(stateRaw) ? stateRaw : 'dropped',
        radar_x: bPos.x,
        radar_y: bPos.y,
        level: isMultiLevel ? (normalizeLevel(safeScene.bomb.level) || effectiveLevel) : 'upper',
        radius_px: null,
        throw_id: null,
        end_tick: null,
        locked: true,
      }));
    }
  }

  const mapGeometryMeta = Object.freeze({
    map_name: mapNameRaw,
    map_slug: mapSlugRaw,
    is_multi_level: isMultiLevel,
    effective_level: effectiveLevel,
    canvas_min: DELTA_LIMITS.canvasMin,
    canvas_max: DELTA_LIMITS.canvasMax,
    nav_grid_required: true,
    occlusion_walls_required: true,
    units_per_meter: UNITS_PER_METER,
  });

  const inventoryScope = typeof safeScene.inventory_scope === 'string' && safeScene.inventory_scope.trim()
    ? safeScene.inventory_scope.trim()
    : 'unavailable';

  return Object.freeze({
    friendly_side: friendlySide,
    friendly_player_ids: Object.freeze(friendlyPlayerIds),
    inventory_scope: inventoryScope,
    lockedOpponents: Object.freeze(lockedOpponents),
    lockedInventoriesByPlayerId: Object.freeze(lockedInventoriesByPlayerId),
    lockedActiveWorldElements: Object.freeze(lockedActiveWorldElements),
    mapGeometryMeta,
    lock_count: Object.freeze({
      opponents: lockedOpponents.length,
      inventories: Object.keys(lockedInventoriesByPlayerId).length,
      world_elements: lockedActiveWorldElements.length,
    }),
  });
}

function buildActorIndex(groundedBefore) {
  const byKey = new Map();
  if (!groundedBefore || !Array.isArray(groundedBefore.players)) return byKey;
  for (const p of groundedBefore.players) {
    if (!p || typeof p !== 'object') continue;
    const pid = getRawPlayerId(p);
    if (!pid) continue;
    const key = normalizeLockPlayerId(pid);
    const pos = getRawPlayerRadarPos(p);
    byKey.set(key, {
      player_id: pid,
      display_name: getRawPlayerDisplayName(p) || (p.slotLabel ? String(p.slotLabel).trim().toUpperCase() : null),
      side: normalizeSide(p.side),
      level: normalizeLevel(p.level) || 'upper',
      from: pos ? { x: pos.x, y: pos.y } : null,
    });
  }
  return byKey;
}

function extractPatchTargetCoords(patch) {
  const hasFlat = patch.to_x !== undefined || patch.to_y !== undefined;
  const hasObj = patch.to !== undefined;
  if (hasObj && !isPlainObjectSafe(patch.to)) {
    return { error: 'field "to" must be a plain { x, y } object' };
  }
  if (hasObj) {
    for (const k of Object.getOwnPropertyNames(patch.to)) {
      if (k !== 'x' && k !== 'y') {
        return { error: `field "to" contains unknown key "${k}"` };
      }
    }
  }
  const rawX = hasObj ? patch.to.x : patch.to_x;
  const rawY = hasObj ? patch.to.y : patch.to_y;
  const x = toFinite(rawX);
  const y = toFinite(rawY);
  if (x === null || y === null) {
    return { error: hasFlat || hasObj ? 'target coordinates must be finite numbers' : 'missing target coordinates (to_x/to_y or to)' };
  }
  if (
    x < DELTA_LIMITS.canvasMin ||
    x > DELTA_LIMITS.canvasMax ||
    y < DELTA_LIMITS.canvasMin ||
    y > DELTA_LIMITS.canvasMax
  ) {
    return { error: `target coordinates must stay within [${DELTA_LIMITS.canvasMin}..${DELTA_LIMITS.canvasMax}]` };
  }
  return { x: round1(x), y: round1(y) };
}

/**
 * Validates and normalizes a v8.2 Minimal Delta Patch payload structure.
 * Rejects full scene rewrites, unknown ops/keys, prototype pollution, and out-of-bounds values.
 * Server-owned `from` coordinates for move_friendly / use_owned_utility are derived from groundedBefore.
 */
export function validateDeltaPatchSchema(rawPatch, { groundedBefore = null } = {}) {
  const errors = [];
  const rejectedPatches = [];

  if (!isPlainObjectSafe(rawPatch)) {
    return {
      valid: false,
      errors: [{ code: DELTA_LOCK_ERROR_CODES.INVALID_DELTA_PATCH_SCHEMA, message: 'deltaPatch must be a plain object' }],
      rejectedPatches,
      normalizedPatch: null,
    };
  }

  const protoHits = findForbiddenKeys(rawPatch);
  if (protoHits.length > 0) {
    return {
      valid: false,
      errors: [{ code: DELTA_LOCK_ERROR_CODES.INVALID_DELTA_PATCH_SCHEMA, message: `forbidden prototype key(s): ${protoHits.join(', ')}` }],
      rejectedPatches,
      normalizedPatch: null,
    };
  }

  for (const key of Object.getOwnPropertyNames(rawPatch)) {
    if (WORLD_MUTATION_KEYS.has(key)) {
      errors.push({
        code: DELTA_LOCK_ERROR_CODES.LOCKED_WORLD_STATE_VIOLATION,
        field: key,
        message: `AI deltaPatch cannot mutate locked world state via "${key}"`,
      });
      continue;
    }
    if (FORBIDDEN_REWRITE_KEYS.has(key)) {
      errors.push({
        code: DELTA_LOCK_ERROR_CODES.FORBIDDEN_SCENE_REWRITE,
        field: key,
        message: `AI deltaPatch must not rewrite scene field "${key}"`,
      });
      continue;
    }
    if (!TOP_LEVEL_KEYS.has(key)) {
      errors.push({
        code: DELTA_LOCK_ERROR_CODES.INVALID_DELTA_PATCH_SCHEMA,
        field: key,
        message: `unknown top-level field "${key}" in deltaPatch`,
      });
    }
  }

  let schemaVersion = DELTA_PATCH_SCHEMA_VERSION;
  if (rawPatch.schema_version !== undefined) {
    if (rawPatch.schema_version !== DELTA_PATCH_SCHEMA_VERSION) {
      errors.push({
        code: DELTA_LOCK_ERROR_CODES.INVALID_DELTA_PATCH_SCHEMA,
        field: 'schema_version',
        message: `unsupported deltaPatch schema_version "${String(rawPatch.schema_version)}"`,
      });
    } else {
      schemaVersion = rawPatch.schema_version;
    }
  }

  const strategyChoice = typeof rawPatch.strategy_choice === 'string'
    ? rawPatch.strategy_choice.trim().toLowerCase()
    : '';
  if (!STRATEGY_CHOICE_SET.has(strategyChoice)) {
    errors.push({
      code: DELTA_LOCK_ERROR_CODES.INVALID_DELTA_PATCH_SCHEMA,
      field: 'strategy_choice',
      message: `invalid strategy_choice "${String(rawPatch.strategy_choice ?? '')}"`,
    });
  }

  let summaryReason = '';
  if (rawPatch.summary_reason !== undefined) {
    if (typeof rawPatch.summary_reason !== 'string') {
      errors.push({
        code: DELTA_LOCK_ERROR_CODES.INVALID_DELTA_PATCH_SCHEMA,
        field: 'summary_reason',
        message: 'summary_reason must be a string',
      });
    } else {
      summaryReason = sanitizeCleanText(rawPatch.summary_reason, DELTA_LIMITS.maxSummaryReasonLen);
    }
  }

  if (!Array.isArray(rawPatch.patches)) {
    errors.push({
      code: DELTA_LOCK_ERROR_CODES.INVALID_DELTA_PATCH_SCHEMA,
      field: 'patches',
      message: 'patches must be an array',
    });
  } else if (rawPatch.patches.length > DELTA_LIMITS.maxPatches) {
    errors.push({
      code: DELTA_LOCK_ERROR_CODES.INVALID_DELTA_PATCH_SCHEMA,
      field: 'patches',
      message: `patches count ${rawPatch.patches.length} exceeds limit ${DELTA_LIMITS.maxPatches}`,
    });
  }

  if (errors.length > 0) {
    return {
      valid: false,
      errors,
      rejectedPatches,
      normalizedPatch: null,
    };
  }

  const actorIndex = buildActorIndex(groundedBefore);
  const mapSlug = typeof groundedBefore?.mapSlug === 'string'
    ? groundedBefore.mapSlug.trim().replace(/^de_/i, '').toLowerCase()
    : (typeof groundedBefore?.mapName === 'string'
        ? groundedBefore.mapName.trim().replace(/^de_/i, '').toLowerCase()
        : null);
  const isMultiLevel = typeof groundedBefore?.isMultiLevel === 'boolean'
    ? groundedBefore.isMultiLevel
    : (mapSlug ? isMultiLevelStratSlug(mapSlug) : true);

  const normalizedPatches = [];

  for (let i = 0; i < rawPatch.patches.length; i += 1) {
    const p = rawPatch.patches[i];
    const rejectOp = (message, code = DELTA_LOCK_ERROR_CODES.INVALID_DELTA_PATCH_SCHEMA) => {
      const err = { index: i, code, message };
      errors.push(err);
      rejectedPatches.push({ index: i, op: typeof p?.op === 'string' ? p.op : null, code, message });
    };

    if (!isPlainObjectSafe(p)) {
      rejectOp(`patches[${i}] must be a plain object`);
      continue;
    }

    const op = typeof p.op === 'string' ? p.op.trim().toLowerCase() : '';
    if (WORLD_MUTATION_OPS.has(op)) {
      rejectOp(
        `patches[${i}] (${op}) violates locked active world state (smoke/molotov/bomb cannot be removed or moved)`,
        DELTA_LOCK_ERROR_CODES.LOCKED_WORLD_STATE_VIOLATION
      );
      continue;
    }
    if (!ALLOWED_OP_SET.has(op)) {
      rejectOp(`patches[${i}] has unsupported op "${String(p.op ?? '')}"`);
      continue;
    }

    const allowedKeys = OP_ALLOWED_KEYS[op];
    let unknownKeyHit = null;
    for (const k of Object.getOwnPropertyNames(p)) {
      if (!allowedKeys.has(k)) {
        unknownKeyHit = k;
        break;
      }
    }
    if (unknownKeyHit) {
      rejectOp(`patches[${i}] (${op}) contains unknown or forbidden field "${unknownKeyHit}"`);
      continue;
    }

    if (typeof p.player_id !== 'string' || !p.player_id.trim() || p.player_id.trim().length > DELTA_LIMITS.maxPlayerIdLen) {
      rejectOp(`patches[${i}] (${op}) requires a non-empty player_id <= ${DELTA_LIMITS.maxPlayerIdLen} chars`);
      continue;
    }
    const rawPlayerId = p.player_id.trim();
    const actorMeta = actorIndex.get(normalizeLockPlayerId(rawPlayerId)) || null;
    const playerId = actorMeta?.player_id || rawPlayerId;

    let displayName = actorMeta?.display_name || null;
    if (p.display_name !== undefined) {
      if (typeof p.display_name !== 'string') {
        rejectOp(`patches[${i}] (${op}) display_name must be a string`);
        continue;
      }
      const cleanedName = sanitizeCleanText(p.display_name, DELTA_LIMITS.maxDisplayNameLen);
      if (!displayName && cleanedName) displayName = cleanedName;
    }

    if (typeof p.reason !== 'string' || !sanitizeCleanText(p.reason, DELTA_LIMITS.maxReasonLen)) {
      rejectOp(`patches[${i}] (${op}) requires a non-empty reason string`);
      continue;
    }
    const reason = sanitizeCleanText(p.reason, DELTA_LIMITS.maxReasonLen);

    if (op === 'move_friendly') {
      const coords = extractPatchTargetCoords(p);
      if (coords.error) {
        rejectOp(`patches[${i}] (move_friendly) ${coords.error}`);
        continue;
      }
      const level = normalizeLevel(p.level);
      if (!level) {
        rejectOp(`patches[${i}] (move_friendly) requires level "upper" or "lower"`);
        continue;
      }
      if (!isMultiLevel && level === 'lower') {
        rejectOp(`patches[${i}] (move_friendly) cannot use level "lower" on single-level map "${mapSlug}"`);
        continue;
      }
      normalizedPatches.push({
        op,
        player_id: playerId,
        display_name: displayName,
        from: actorMeta?.from ? { x: actorMeta.from.x, y: actorMeta.from.y } : null,
        to: { x: coords.x, y: coords.y },
        to_x: coords.x,
        to_y: coords.y,
        level,
        reason,
      });
      continue;
    }

    if (op === 'reaim_friendly') {
      const targetEnemyId = typeof p.target_enemy_id === 'string' && p.target_enemy_id.trim()
        ? p.target_enemy_id.trim().slice(0, DELTA_LIMITS.maxPlayerIdLen)
        : null;
      const chokePointId = typeof p.choke_point_id === 'string' && p.choke_point_id.trim()
        ? sanitizeCleanText(p.choke_point_id, DELTA_LIMITS.maxChokePointIdLen)
        : null;
      if (!targetEnemyId && !chokePointId) {
        rejectOp(`patches[${i}] (reaim_friendly) requires target_enemy_id or choke_point_id`);
        continue;
      }
      let fovDeg = DELTA_LIMITS.defaultFovDeg;
      if (p.fov_deg !== undefined) {
        const f = toFinite(p.fov_deg);
        if (f === null || f < DELTA_LIMITS.fovDegMin || f > DELTA_LIMITS.fovDegMax) {
          rejectOp(`patches[${i}] (reaim_friendly) fov_deg must be between ${DELTA_LIMITS.fovDegMin} and ${DELTA_LIMITS.fovDegMax}`);
          continue;
        }
        fovDeg = round1(f);
      }
      normalizedPatches.push({
        op,
        player_id: playerId,
        display_name: displayName,
        ...(targetEnemyId ? { target_enemy_id: targetEnemyId } : {}),
        ...(chokePointId ? { choke_point_id: chokePointId } : {}),
        fov_deg: fovDeg,
        reason,
      });
      continue;
    }

    if (op === 'use_owned_utility') {
      const grenade = normalizeGrenadeKind(p.grenade);
      if (!grenade || !OWNED_GRENADE_SET.has(grenade)) {
        rejectOp(`patches[${i}] (use_owned_utility) has invalid grenade "${String(p.grenade ?? '')}"`);
        continue;
      }
      const coords = extractPatchTargetCoords(p);
      if (coords.error) {
        rejectOp(`patches[${i}] (use_owned_utility) ${coords.error}`);
        continue;
      }
      const level = normalizeLevel(p.level);
      if (!level) {
        rejectOp(`patches[${i}] (use_owned_utility) requires level "upper" or "lower"`);
        continue;
      }
      if (!isMultiLevel && level === 'lower') {
        rejectOp(`patches[${i}] (use_owned_utility) cannot use level "lower" on single-level map "${mapSlug}"`);
        continue;
      }
      let throwStyle = null;
      if (p.throw_style !== undefined) {
        const ts = typeof p.throw_style === 'string' ? p.throw_style.trim().toLowerCase() : '';
        if (!THROW_STYLE_SET.has(ts)) {
          rejectOp(`patches[${i}] (use_owned_utility) has invalid throw_style "${String(p.throw_style)}"`);
          continue;
        }
        throwStyle = ts;
      }
      normalizedPatches.push({
        op,
        player_id: playerId,
        display_name: displayName,
        grenade,
        from: actorMeta?.from ? { x: actorMeta.from.x, y: actorMeta.from.y } : null,
        to: { x: coords.x, y: coords.y },
        to_x: coords.x,
        to_y: coords.y,
        level,
        ...(throwStyle ? { throw_style: throwStyle } : {}),
        reason,
      });
      continue;
    }

    if (op === 'hold_timing') {
      const waitSec = toFinite(p.wait_sec);
      if (waitSec === null || waitSec < DELTA_LIMITS.waitSecMin || waitSec > DELTA_LIMITS.waitSecMax) {
        rejectOp(`patches[${i}] (hold_timing) wait_sec must be between ${DELTA_LIMITS.waitSecMin} and ${DELTA_LIMITS.waitSecMax}`);
        continue;
      }
      normalizedPatches.push({
        op,
        player_id: playerId,
        display_name: displayName,
        wait_sec: round2(waitSec),
        reason,
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    rejectedPatches,
    normalizedPatch: {
      schema_version: schemaVersion,
      strategy_choice: strategyChoice,
      summary_reason: summaryReason,
      patches: normalizedPatches,
    },
  };
}

function consumeRemainingGrenade(invState, grenade) {
  if (!invState || invState.verified !== true) {
    return { ok: false, code: DELTA_LOCK_ERROR_CODES.UTILITY_INVENTORY_UNVERIFIED_BLOCKED, reason: 'inventory is unverified' };
  }
  if (grenade === 'smoke') {
    if (invState.has_smoke !== true) return { ok: false, code: DELTA_LOCK_ERROR_CODES.UTILITY_NOT_IN_INVENTORY, reason: 'no smoke in inventory' };
    invState.has_smoke = false;
    return { ok: true };
  }
  if (grenade === 'flash') {
    const count = typeof invState.has_flash === 'number' ? invState.has_flash : 0;
    if (count <= 0) return { ok: false, code: DELTA_LOCK_ERROR_CODES.UTILITY_NOT_IN_INVENTORY, reason: 'no flashbang left in inventory' };
    invState.has_flash = count - 1;
    return { ok: true };
  }
  if (grenade === 'molotov') {
    if (invState.has_molotov !== true) return { ok: false, code: DELTA_LOCK_ERROR_CODES.UTILITY_NOT_IN_INVENTORY, reason: 'no molotov/incendiary in inventory' };
    invState.has_molotov = false;
    return { ok: true };
  }
  if (grenade === 'he') {
    if (invState.has_he !== true) return { ok: false, code: DELTA_LOCK_ERROR_CODES.UTILITY_NOT_IN_INVENTORY, reason: 'no HE grenade in inventory' };
    invState.has_he = false;
    return { ok: true };
  }
  if (grenade === 'decoy') {
    if (invState.has_decoy !== true) return { ok: false, code: DELTA_LOCK_ERROR_CODES.UTILITY_NOT_IN_INVENTORY, reason: 'no decoy in inventory' };
    invState.has_decoy = false;
    return { ok: true };
  }
  return { ok: false, code: DELTA_LOCK_ERROR_CODES.UTILITY_INVENTORY_UNVERIFIED_BLOCKED, reason: `grenade "${grenade}" is not trackable` };
}

/**
 * Action 8.2.7 — Enforces all 4 immutable reality locks on a deltaPatch against a frozen Before scene:
 *   1. Locked Inventory (`UTILITY_NOT_IN_INVENTORY` / `UTILITY_INVENTORY_UNVERIFIED_BLOCKED`)
 *   2. Locked Active World State (`LOCKED_WORLD_STATE_VIOLATION`)
 *   3. Locked Opponents (`LOCKED_OPPONENT_VIOLATION`)
 *   4. Locked Map Geometry (`A*` + `Nav-Grid` + `occlusion_walls` -> `PATH_BLOCKED_BY_WALL` / `HOLD_ANGLE_BLOCKED_BY_WALL`)
 *
 * Returns only verified friendly patches without ever mutating `groundedBefore`.
 */
export function enforceDeltaPatchLocks(rawPatch, {
  groundedBefore = null,
  locks = null,
  mapName = null,
  candidateWorldElements = null,
  maxSnapRadiusPx = 52,
} = {}) {
  const effectiveLocks = locks || buildImmutableLocksSnapshot(groundedBefore);
  const schemaRes = validateDeltaPatchSchema(rawPatch, { groundedBefore });
  const warnings = [];
  const addWarning = (w) => {
    if (w && !warnings.includes(w)) warnings.push(w);
  };

  const errors = [...(schemaRes.errors || [])];
  const rejectedPatches = [...(schemaRes.rejectedPatches || [])];
  const acceptedPatches = [];
  let worldLockViolations = [];

  if (Array.isArray(candidateWorldElements)) {
    const worldRes = verifyWorldStateElementsPreserved(effectiveLocks.lockedActiveWorldElements, candidateWorldElements);
    if (!worldRes.ok) {
      worldLockViolations = worldRes.violations;
      for (const v of worldRes.violations) {
        errors.push({ code: v.code, message: v.reason, id: v.id, kind: v.kind });
      }
    }
  }

  if (!schemaRes.normalizedPatch) {
    return {
      valid: false,
      strategy_choice: null,
      summary_reason: '',
      acceptedPatches: [],
      rejectedPatches,
      warnings,
      errors,
      locks: effectiveLocks,
      preservedWorldElements: effectiveLocks.lockedActiveWorldElements,
      groundingDelta: {
        accepted_count: 0,
        rejected_count: rejectedPatches.length,
        astar_routed_count: 0,
        snapped_count: 0,
        world_lock_violations: worldLockViolations.length,
        warnings,
      },
    };
  }

  const effectiveMapName = mapName
    || effectiveLocks.mapGeometryMeta.map_name
    || (effectiveLocks.mapGeometryMeta.map_slug ? `de_${effectiveLocks.mapGeometryMeta.map_slug}` : null);

  const opponentByKey = new Map();
  for (const opp of effectiveLocks.lockedOpponents) {
    const key = opp.player_key || normalizeLockPlayerId(opp.player_id);
    if (key) opponentByKey.set(key, opp);
  }

  const friendlyByKey = new Map();
  const projectedPosByKey = new Map();
  const remainingInvByKey = new Map();
  const players = Array.isArray(groundedBefore?.players) ? groundedBefore.players : [];
  for (const p of players) {
    if (!p || typeof p !== 'object') continue;
    const pid = getRawPlayerId(p);
    const key = normalizeLockPlayerId(pid);
    if (!key) continue;
    const side = normalizeSide(p.side);
    if (!effectiveLocks.friendly_side || side !== effectiveLocks.friendly_side) continue;
    const pos = getRawPlayerRadarPos(p);
    const level = effectiveLocks.mapGeometryMeta.is_multi_level
      ? (normalizeLevel(p.level) || effectiveLocks.mapGeometryMeta.effective_level)
      : 'upper';
    friendlyByKey.set(key, {
      player: p,
      player_id: pid,
      slot_label: typeof (p.slotLabel ?? p.label) === 'string' ? String(p.slotLabel ?? p.label).trim().toUpperCase() : null,
      display_name: getRawPlayerDisplayName(p) || (p.slotLabel ? String(p.slotLabel).trim().toUpperCase() : pid),
      side,
      level,
      from: pos ? { x: pos.x, y: pos.y, level } : null,
    });
    if (pos) {
      projectedPosByKey.set(key, { x: pos.x, y: pos.y, level });
    }
    const lockedInv = effectiveLocks.lockedInventoriesByPlayerId[key];
    if (lockedInv) {
      remainingInvByKey.set(key, { ...lockedInv });
    }
  }

  let astarRoutedCount = 0;
  let snappedCount = 0;

  for (let i = 0; i < schemaRes.normalizedPatch.patches.length; i += 1) {
    const patch = schemaRes.normalizedPatch.patches[i];
    const actorKey = normalizeLockPlayerId(patch.player_id);
    const reject = (code, message, extra = {}) => {
      const entry = {
        index: i,
        op: patch.op,
        player_id: patch.player_id,
        display_name: patch.display_name || null,
        code,
        message,
        ...extra,
      };
      rejectedPatches.push(entry);
      errors.push({ index: i, code, message, op: patch.op, player_id: patch.player_id });
    };

    // Lock 3: Never allow modifying any opponent
    if (opponentByKey.has(actorKey)) {
      const opp = opponentByKey.get(actorKey);
      reject(
        DELTA_LOCK_ERROR_CODES.LOCKED_OPPONENT_VIOLATION,
        `Cannot apply "${patch.op}" to locked opponent "${opp.display_name || opp.player_id}"`
      );
      continue;
    }

    const actor = friendlyByKey.get(actorKey);
    if (!actor || !actor.from) {
      reject(
        DELTA_LOCK_ERROR_CODES.UNKNOWN_FRIENDLY_ACTOR,
        `Actor "${patch.player_id}" is not a valid friendly player with frozen position in Before scene`
      );
      continue;
    }

    const currentOrigin = projectedPosByKey.get(actorKey) || actor.from;

    // Operation 1: move_friendly (Lock 4: Nav-Grid + A* + occlusion_walls)
    if (patch.op === 'move_friendly') {
      const moveRes = validateMovePlayerElement(
        effectiveMapName,
        {
          id: `delta_move_${i}`,
          kind: 'move_player',
          from: { x: actor.from.x, y: actor.from.y, level: actor.from.level },
          to: { x: patch.to.x, y: patch.to.y, level: patch.level },
          level: actor.from.level,
        },
        {
          level: actor.from.level,
          defaultLevel: actor.from.level,
          maxRadiusPx: maxSnapRadiusPx,
          routeAStar: true,
          respectWalls: true,
        }
      );

      if (!moveRes.ok) {
        const mappedCode = (
          moveRes.code === SPATIAL_ERROR_CODES.UNREACHABLE_PATH ||
          moveRes.code === SPATIAL_ERROR_CODES.OFF_MAP_VOID ||
          moveRes.code === SPATIAL_ERROR_CODES.PATH_BLOCKED_BY_WALL
        )
          ? DELTA_LOCK_ERROR_CODES.PATH_BLOCKED_BY_WALL
          : (moveRes.code || DELTA_LOCK_ERROR_CODES.PATH_BLOCKED_BY_WALL);
        reject(mappedCode, moveRes.reason || 'move_friendly path is blocked or off walkable map', {
          spatial_code: moveRes.code,
        });
        continue;
      }

      const routePts = Array.isArray(moveRes.points) && moveRes.points.length >= 2
        ? moveRes.points
        : [
            { x: actor.from.x, y: actor.from.y, level: actor.from.level },
            { x: moveRes.element?.to?.x ?? patch.to.x, y: moveRes.element?.to?.y ?? patch.to.y, level: patch.level },
          ];
      const finalPt = routePts[routePts.length - 1];
      if (moveRes.astarRouted) astarRoutedCount += 1;
      if (moveRes.snapped) snappedCount += 1;
      for (const w of moveRes.warnings || []) addWarning(w);

      projectedPosByKey.set(actorKey, { x: finalPt.x, y: finalPt.y, level: finalPt.level || patch.level });
      acceptedPatches.push({
        op: patch.op,
        player_id: actor.player_id,
        slot_label: actor.slot_label,
        display_name: actor.display_name,
        side: actor.side,
        from: { x: routePts[0].x, y: routePts[0].y, level: routePts[0].level || actor.from.level },
        to: { x: finalPt.x, y: finalPt.y, level: finalPt.level || patch.level },
        level: finalPt.level || patch.level,
        route_points: routePts,
        path_m: moveRes.path_m ?? null,
        est_travel_sec: moveRes.est_travel_sec ?? null,
        cross_deck: Boolean(moveRes.cross_deck),
        astar_routed: Boolean(moveRes.astarRouted),
        snapped: Boolean(moveRes.snapped),
        reason: patch.reason,
        patch_source: 'ai_delta',
        locked: false,
      });
      continue;
    }

    // Operation 2: reaim_friendly (Lock 4: occlusion_walls + real threat/choke_point + A* opening redirect)
    if (patch.op === 'reaim_friendly') {
      let targetPt = null;
      let targetKind = null;
      let resolvedTargetId = null;

      if (patch.target_enemy_id) {
        const opp = opponentByKey.get(normalizeLockPlayerId(patch.target_enemy_id));
        if (!opp || opp.radar_x === null || opp.radar_y === null) {
          reject(
            DELTA_LOCK_ERROR_CODES.INVALID_TARGET_ENEMY,
            `reaim_friendly target_enemy_id "${patch.target_enemy_id}" does not match a locked opponent`
          );
          continue;
        }
        targetPt = { x: opp.radar_x, y: opp.radar_y, level: opp.level || currentOrigin.level };
        targetKind = 'enemy';
        resolvedTargetId = opp.player_id;
      } else if (patch.choke_point_id) {
        const choke = resolveChokePointById(effectiveMapName, patch.choke_point_id, currentOrigin.level);
        if (!choke) {
          reject(
            DELTA_LOCK_ERROR_CODES.INVALID_TARGET_ENEMY,
            `reaim_friendly choke_point_id "${patch.choke_point_id}" was not found on "${effectiveMapName}"`
          );
          continue;
        }
        targetPt = { x: choke.center.x, y: choke.center.y, level: choke.level || currentOrigin.level };
        targetKind = 'choke_point';
        resolvedTargetId = choke.id;
      }

      const wallHit = effectiveMapName
        ? doesSegmentCrossBlockingWall(effectiveMapName, currentOrigin, targetPt, currentOrigin.level, { forSight: true })
        : null;

      let aimPt = targetPt;
      let angleDeg = round1((Math.atan2(targetPt.y - currentOrigin.y, targetPt.x - currentOrigin.x) * 180) / Math.PI);
      let redirectedToOpening = false;
      let openingChokeId = null;

      if (wallHit) {
        const opening = findFirstClearWaypointAlongPath(effectiveMapName, currentOrigin, targetPt, currentOrigin.level);
        if (!opening || !opening.point) {
          reject(
            DELTA_LOCK_ERROR_CODES.HOLD_ANGLE_BLOCKED_BY_WALL,
            `reaim_friendly for "${actor.display_name}" is blocked by wall "${wallHit.wallId}" with no clear A* opening`,
            { wall_id: wallHit.wallId }
          );
          continue;
        }
        aimPt = opening.point;
        angleDeg = opening.angleDeg;
        redirectedToOpening = true;
        openingChokeId = opening.chokeId || null;
        addWarning(SPATIAL_WARNING_CODES.HOLD_ANGLE_REDIRECTED_TO_OPENING);
      }

      acceptedPatches.push({
        op: patch.op,
        player_id: actor.player_id,
        slot_label: actor.slot_label,
        display_name: actor.display_name,
        side: actor.side,
        origin: { x: currentOrigin.x, y: currentOrigin.y, level: currentOrigin.level },
        aim_point: { x: aimPt.x, y: aimPt.y, level: aimPt.level || currentOrigin.level },
        angle_deg: angleDeg,
        fov_deg: patch.fov_deg,
        target_kind: targetKind,
        target_id: resolvedTargetId,
        redirected_to_opening: redirectedToOpening,
        ...(openingChokeId ? { opening_choke_id: openingChokeId } : {}),
        reason: patch.reason,
        patch_source: 'ai_delta',
        locked: false,
      });
      continue;
    }

    // Operation 3: use_owned_utility (Lock 1: strict actual inventory + spatial throw check)
    if (patch.op === 'use_owned_utility') {
      const invSnapshot = effectiveLocks.lockedInventoriesByPlayerId[actorKey];
      if (!invSnapshot || invSnapshot.verified !== true) {
        reject(
          DELTA_LOCK_ERROR_CODES.UTILITY_INVENTORY_UNVERIFIED_BLOCKED,
          `Blocked ${patch.grenade} for "${actor.display_name}": inventory is unverified (${invSnapshot?.source || 'unavailable'})`
        );
        continue;
      }

      const remInv = remainingInvByKey.get(actorKey);
      const consumeRes = consumeRemainingGrenade(remInv, patch.grenade);
      if (!consumeRes.ok) {
        reject(
          consumeRes.code,
          `Blocked ${patch.grenade} for "${actor.display_name}": ${consumeRes.reason}`
        );
        continue;
      }

      const utilRes = validateUtilityVectorElement(
        effectiveMapName,
        {
          id: `delta_util_${i}`,
          kind: 'utility_vector',
          grenade: patch.grenade,
          actor_id: actor.player_id,
          actor_label: actor.slot_label || actor.player_id,
          display_name: actor.display_name,
          origin: { x: currentOrigin.x, y: currentOrigin.y, level: currentOrigin.level },
          landing: { x: patch.to.x, y: patch.to.y, level: patch.level },
          level: currentOrigin.level,
          side: actor.side,
          ...(patch.throw_style ? { throw_style: patch.throw_style } : {}),
        },
        {
          groundedBefore,
          players,
          strictActualInventoryOnly: true,
          allowTemplateRequiresBuy: false,
          maxOriginRadiusPx: maxSnapRadiusPx,
        }
      );

      if (!utilRes.ok) {
        // Restore consumed grenade count on spatial rejection
        if (patch.grenade === 'smoke') remInv.has_smoke = true;
        else if (patch.grenade === 'flash') remInv.has_flash = (remInv.has_flash || 0) + 1;
        else if (patch.grenade === 'molotov') remInv.has_molotov = true;
        else if (patch.grenade === 'he') remInv.has_he = true;
        else if (patch.grenade === 'decoy') remInv.has_decoy = true;

        reject(
          utilRes.code || DELTA_LOCK_ERROR_CODES.UTILITY_NOT_IN_INVENTORY,
          utilRes.reason || `use_owned_utility ${patch.grenade} failed spatial or inventory verification`
        );
        continue;
      }

      if (utilRes.snapped) snappedCount += 1;
      for (const w of utilRes.warnings || []) addWarning(w);

      acceptedPatches.push({
        op: patch.op,
        player_id: actor.player_id,
        slot_label: actor.slot_label,
        display_name: actor.display_name,
        side: actor.side,
        grenade: patch.grenade,
        origin: utilRes.element?.origin || { x: currentOrigin.x, y: currentOrigin.y, level: currentOrigin.level },
        landing: utilRes.element?.landing || { x: patch.to.x, y: patch.to.y, level: patch.level },
        level: utilRes.element?.level || patch.level,
        throw_style: patch.throw_style || null,
        throw_dist_px: utilRes.throwDistPx ?? null,
        inventory_check: utilRes.inventory_check || 'verified',
        reason: patch.reason,
        patch_source: 'ai_delta',
        locked: false,
      });
      continue;
    }

    // Operation 4: hold_timing
    if (patch.op === 'hold_timing') {
      acceptedPatches.push({
        op: patch.op,
        player_id: actor.player_id,
        slot_label: actor.slot_label,
        display_name: actor.display_name,
        side: actor.side,
        wait_sec: patch.wait_sec,
        reason: patch.reason,
        patch_source: 'ai_delta',
        locked: false,
      });
    }
  }

  return {
    valid: rejectedPatches.length === 0 && errors.length === 0,
    strategy_choice: schemaRes.normalizedPatch.strategy_choice,
    summary_reason: schemaRes.normalizedPatch.summary_reason,
    acceptedPatches,
    rejectedPatches,
    warnings,
    errors,
    locks: effectiveLocks,
    preservedWorldElements: effectiveLocks.lockedActiveWorldElements,
    groundingDelta: {
      accepted_count: acceptedPatches.length,
      rejected_count: rejectedPatches.length,
      astar_routed_count: astarRoutedCount,
      snapped_count: snappedCount,
      world_lock_violations: worldLockViolations.length,
      warnings,
    },
  };
}
