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
export const MAX_SCENE_SNAPSHOT_PLAYERS = 10;
export const MAX_SCENE_SNAPSHOT_UTILITY = 12;
export const MAX_SCENE_SNAPSHOT_BYTES = 3072;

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
const VALID_DECK_LEVELS = new Set(['upper', 'lower']);
const VALID_BOMB_STATES = new Set(['carried', 'dropped', 'planted']);
const VALID_ROLE_TAGS = new Set([
  'victim',
  'killer',
  'trade_candidate',
  'involved_ally',
  'involved_enemy',
  'focus',
]);
const VALID_LOCALES = new Set(['fa', 'en']);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const UTF8_ENCODER = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

function hasForbiddenOwnKeys(obj) {
  if (!obj || typeof obj !== 'object') return false;
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_KEYS.has(key)) return true;
  }
  return false;
}

function measureUtf8Bytes(value) {
  const json = JSON.stringify(value);
  if (!UTF8_ENCODER) return json.length * 2;
  return UTF8_ENCODER.encode(json).length;
}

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
  if (hasForbiddenOwnKeys(ev)) return null;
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

function cleanDeckLevel(val) {
  const s = typeof val === 'string' ? val.trim().toLowerCase() : '';
  return VALID_DECK_LEVELS.has(s) ? s : null;
}

function cleanSide(val) {
  const s = typeof val === 'string' ? val.trim().toUpperCase() : '';
  return VALID_SIDES.has(s) ? s : null;
}

function cleanRadarCoord(val) {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0 || n > 1024) return null;
  return Math.round(n * 10) / 10;
}

function cleanYawDeg(val) {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < -360 || n > 360) return null;
  return Math.round(n * 10) / 10;
}

function cleanHp(val) {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return Math.round(n);
}

function cleanRadiusPx(val) {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0 || n > 512) return null;
  return Math.round(n * 10) / 10;
}

function sanitizeSnapshotInventory(rawInv) {
  if (!rawInv || typeof rawInv !== 'object' || Array.isArray(rawInv)) return null;
  if (hasForbiddenOwnKeys(rawInv)) return null;

  const rawSmoke = rawInv.has_smoke ?? rawInv.hasSmoke ?? rawInv.smoke;
  const rawFlash = rawInv.has_flash ?? rawInv.hasFlash ?? rawInv.flash;
  const rawMolo = rawInv.has_molotov ?? rawInv.hasMolotov ?? rawInv.molotov;
  const rawHe = rawInv.has_he ?? rawInv.hasHe ?? rawInv.he;
  if (
    rawSmoke === undefined &&
    rawFlash === undefined &&
    rawMolo === undefined &&
    rawHe === undefined
  ) {
    return null;
  }

  const toBool = (v) => {
    if (typeof v === 'boolean') return v;
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n > 0 : null;
  };
  const toCount = (v) => {
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.min(4, Math.round(n)) : null;
  };

  const hasSmoke = toBool(rawSmoke);
  const hasFlash = toCount(rawFlash);
  const hasMolotov = toBool(rawMolo);
  const hasHe = toBool(rawHe);
  if (hasSmoke === null && hasFlash === null && hasMolotov === null && hasHe === null) {
    return null;
  }

  const rawDefuser = rawInv.has_defuser ?? rawInv.hasDefuser;
  const rawBomb = rawInv.is_bomb_carrier ?? rawInv.isBombCarrier;
  const hasDefuser = typeof rawDefuser === 'boolean' ? rawDefuser : null;
  const isBombCarrier = typeof rawBomb === 'boolean' ? rawBomb : null;
  const grenadeCount = cleanNonNegativeInt(rawInv.grenade_count ?? rawInv.grenadeCount, 12);
  const rawSource = typeof rawInv.source === 'string' ? rawInv.source.trim().toLowerCase() : '';
  const source = rawSource === 'kill_snapshot' ? 'kill_snapshot' : 'snapshot';

  return {
    has_smoke: hasSmoke ?? false,
    has_flash: hasFlash ?? 0,
    has_molotov: hasMolotov ?? false,
    has_he: hasHe ?? false,
    has_defuser: hasDefuser,
    is_bomb_carrier: isBombCarrier,
    grenade_count: grenadeCount ?? ((hasSmoke ? 1 : 0) + (hasFlash || 0) + (hasMolotov ? 1 : 0) + (hasHe ? 1 : 0)),
    source,
  };
}

function sanitizeSnapshotFocusPlayer(rawFp) {
  if (!rawFp || typeof rawFp !== 'object' || Array.isArray(rawFp)) return null;
  if (hasForbiddenOwnKeys(rawFp)) return null;

  const playerId = cleanId(rawFp.playerId ?? rawFp.player_id, 128);
  const displayName = cleanText(rawFp.displayName ?? rawFp.display_name, 32);
  const rawRoleTag = typeof (rawFp.roleTag ?? rawFp.role_tag) === 'string'
    ? String(rawFp.roleTag ?? rawFp.role_tag).trim().toLowerCase()
    : '';
  const roleTag = VALID_ROLE_TAGS.has(rawRoleTag) ? rawRoleTag : null;
  const side = cleanSide(rawFp.side);
  const rx = cleanRadarCoord(rawFp.radarX ?? rawFp.radar_x ?? rawFp.x);
  const ry = cleanRadarCoord(rawFp.radarY ?? rawFp.radar_y ?? rawFp.y);
  const hasCoords = rx !== null && ry !== null;
  const callout = cleanText(rawFp.callout ?? rawFp.area_callout, 64);
  const inventory = sanitizeSnapshotInventory(rawFp.inventory);

  if (!playerId && !displayName && !side && !hasCoords && !callout && !inventory) return null;

  return {
    playerId,
    ...(displayName ? { displayName } : {}),
    ...(roleTag ? { roleTag } : {}),
    side,
    radarX: hasCoords ? rx : null,
    radarY: hasCoords ? ry : null,
    yawDeg: cleanYawDeg(rawFp.yawDeg ?? rawFp.yaw_deg ?? rawFp.yaw),
    hp: cleanHp(rawFp.hp ?? rawFp.health),
    activeWeapon: cleanText(rawFp.activeWeapon ?? rawFp.active_weapon, 40),
    callout,
    inventory,
  };
}

function sanitizeSnapshotPlayer(rawP, index) {
  if (!rawP || typeof rawP !== 'object' || Array.isArray(rawP)) return null;
  if (hasForbiddenOwnKeys(rawP)) return null;

  const side = cleanSide(rawP.side);
  const rx = cleanRadarCoord(rawP.radarX ?? rawP.radar_x ?? rawP.x);
  const ry = cleanRadarCoord(rawP.radarY ?? rawP.radar_y ?? rawP.y);
  const hasCoords = rx !== null && ry !== null;
  const playerId = cleanId(rawP.playerId ?? rawP.player_id, 128);
  const displayName = cleanText(rawP.displayName ?? rawP.display_name, 32);
  const rawRoleTag = typeof (rawP.roleTag ?? rawP.role_tag) === 'string'
    ? String(rawP.roleTag ?? rawP.role_tag).trim().toLowerCase()
    : '';
  const roleTag = VALID_ROLE_TAGS.has(rawRoleTag) ? rawRoleTag : null;
  const inventory = sanitizeSnapshotInventory(rawP.inventory);

  if (!side && !hasCoords && !playerId) return null;

  const slotLabel = cleanText(rawP.slotLabel ?? rawP.slot_label ?? rawP.label, 24)
    || (side ? `${side}${index + 1}` : `P${index + 1}`);
  const carrierRaw = rawP.isBombCarrier ?? rawP.is_bomb_carrier;

  const item = {
    slotLabel,
    ...(playerId ? { playerId } : {}),
    ...(displayName ? { displayName } : {}),
    ...(roleTag ? { roleTag } : {}),
    side,
    radarX: hasCoords ? rx : null,
    radarY: hasCoords ? ry : null,
    level: cleanDeckLevel(rawP.level),
    yawDeg: cleanYawDeg(rawP.yawDeg ?? rawP.yaw_deg ?? rawP.yaw),
    hp: cleanHp(rawP.hp ?? rawP.health),
    isBombCarrier: typeof carrierRaw === 'boolean' ? carrierRaw : false,
    activeWeapon: cleanText(rawP.activeWeapon ?? rawP.active_weapon, 32),
    callout: cleanText(rawP.callout ?? rawP.area_callout, 48),
    ...(inventory ? { inventory } : {}),
  };
  return item;
}

function sanitizeSnapshotBomb(rawBomb) {
  if (!rawBomb || typeof rawBomb !== 'object' || Array.isArray(rawBomb)) return null;
  if (hasForbiddenOwnKeys(rawBomb)) return null;

  const rawState = typeof rawBomb.state === 'string' ? rawBomb.state.trim().toLowerCase() : '';
  const state = VALID_BOMB_STATES.has(rawState) ? rawState : null;
  const rx = cleanRadarCoord(rawBomb.radarX ?? rawBomb.radar_x ?? rawBomb.x);
  const ry = cleanRadarCoord(rawBomb.radarY ?? rawBomb.radar_y ?? rawBomb.y);
  const hasCoords = rx !== null && ry !== null;
  const callout = cleanText(rawBomb.callout ?? rawBomb.area_callout, 64);

  if (!state && !hasCoords && !callout) return null;

  return {
    state,
    radarX: hasCoords ? rx : null,
    radarY: hasCoords ? ry : null,
    level: cleanDeckLevel(rawBomb.level),
    callout,
  };
}

function sanitizeSnapshotUtilityItem(rawUtil) {
  if (!rawUtil || typeof rawUtil !== 'object' || Array.isArray(rawUtil)) return null;
  if (hasForbiddenOwnKeys(rawUtil)) return null;

  const kind = cleanOutcomeReason(rawUtil.kind ?? rawUtil.utility_type ?? rawUtil.type);
  const rx = cleanRadarCoord(rawUtil.radarX ?? rawUtil.radar_x ?? rawUtil.x);
  const ry = cleanRadarCoord(rawUtil.radarY ?? rawUtil.radar_y ?? rawUtil.y);
  if (!kind || rx === null || ry === null) return null;

  return {
    kind: kind.slice(0, 24),
    radarX: rx,
    radarY: ry,
    level: cleanDeckLevel(rawUtil.level),
    radiusPx: cleanRadiusPx(rawUtil.radiusPx ?? rawUtil.radius_px ?? rawUtil.radius),
  };
}

function compactSceneSnapshotToBudget(snapshot, maxBytes = MAX_SCENE_SNAPSHOT_BYTES) {
  if (measureUtf8Bytes(snapshot) <= maxBytes) return snapshot;

  for (const p of snapshot.players) {
    if (p.callout && p.callout.length > 20) p.callout = p.callout.slice(0, 20);
    if (p.activeWeapon && p.activeWeapon.length > 16) p.activeWeapon = p.activeWeapon.slice(0, 16);
  }
  if (measureUtf8Bytes(snapshot) <= maxBytes) return snapshot;

  while (snapshot.activeUtility.length > 0 && measureUtf8Bytes(snapshot) > maxBytes) {
    snapshot.activeUtility.pop();
  }
  if (measureUtf8Bytes(snapshot) <= maxBytes) return snapshot;

  for (const p of snapshot.players) {
    p.callout = null;
    p.activeWeapon = null;
    if (p.inventory) delete p.inventory;
  }
  if (measureUtf8Bytes(snapshot) <= maxBytes) return snapshot;

  while (snapshot.players.length > 0 && measureUtf8Bytes(snapshot) > maxBytes) {
    snapshot.players.pop();
  }
  if (measureUtf8Bytes(snapshot) <= maxBytes) return snapshot;

  if (snapshot.focusPlayer && snapshot.focusPlayer.callout) {
    snapshot.focusPlayer.callout = snapshot.focusPlayer.callout.slice(0, 24);
  }
  if (snapshot.focusPlayer && snapshot.focusPlayer.inventory && measureUtf8Bytes(snapshot) > maxBytes) {
    snapshot.focusPlayer.inventory = null;
  }
  return snapshot;
}

/**
 * Normalizes and compacts a live replay `sceneSnapshot` payload to <= 3KB.
 * Returns `null` when input is empty, invalid, or lacks any usable scene data.
 */
export function sanitizeSceneSnapshot(rawSnap) {
  if (!rawSnap || typeof rawSnap !== 'object' || Array.isArray(rawSnap)) return null;
  if (hasForbiddenOwnKeys(rawSnap)) return null;

  const hasRealSnapshot = Boolean(rawSnap.hasRealSnapshot ?? rawSnap.has_real_snapshot);
  const mapSlug = cleanMapName(rawSnap.mapSlug ?? rawSnap.map_slug ?? rawSnap.mapName ?? rawSnap.map_name);
  const level = cleanDeckLevel(rawSnap.level);
  const roundNumber = cleanPositiveInt(rawSnap.roundNumber ?? rawSnap.round_number, 200);
  const tick = cleanNonNegativeInt(rawSnap.tick);
  const sec = cleanNonNegativeSec(rawSnap.sec ?? rawSnap.elapsed_seconds);
  const focusPlayer = sanitizeSnapshotFocusPlayer(rawSnap.focusPlayer ?? rawSnap.focus_player);

  const players = [];
  const rawPlayers = Array.isArray(rawSnap.players) ? rawSnap.players : [];
  for (let i = 0; i < rawPlayers.length && players.length < MAX_SCENE_SNAPSHOT_PLAYERS; i += 1) {
    const cleanP = sanitizeSnapshotPlayer(rawPlayers[i], players.length);
    if (cleanP) players.push(cleanP);
  }

  const bomb = sanitizeSnapshotBomb(rawSnap.bomb);

  const activeUtility = [];
  const rawUtil = Array.isArray(rawSnap.activeUtility ?? rawSnap.active_utility)
    ? (rawSnap.activeUtility ?? rawSnap.active_utility)
    : [];
  for (let i = 0; i < rawUtil.length && activeUtility.length < MAX_SCENE_SNAPSHOT_UTILITY; i += 1) {
    const cleanU = sanitizeSnapshotUtilityItem(rawUtil[i]);
    if (cleanU) activeUtility.push(cleanU);
  }

  const hasUsableData = Boolean(
    hasRealSnapshot ||
    focusPlayer ||
    players.length > 0 ||
    bomb ||
    activeUtility.length > 0 ||
    (mapSlug && (roundNumber !== null || tick !== null))
  );
  if (!hasUsableData) return null;

  return compactSceneSnapshotToBudget({
    hasRealSnapshot,
    mapSlug,
    level,
    roundNumber,
    tick,
    sec,
    focusPlayer,
    players,
    bomb,
    activeUtility,
  });
}

export function buildCompactSceneSnapshot(rawSnap) {
  return sanitizeSceneSnapshot(rawSnap);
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
  const level = cleanDeckLevel(raw.level);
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

  const sceneSnapshot = sanitizeSceneSnapshot(raw.sceneSnapshot ?? raw.scene_snapshot ?? null);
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
    level ||
    callout ||
    utilityImpactTier ||
    roundOutcomeReason ||
    criticalMomentId ||
    nearbyEvents.length > 0 ||
    sceneSnapshot !== null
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
    ...(level ? { level } : {}),
    callout,
    utilityImpactTier,
    roundOutcomeReason,
    criticalMomentId,
    nearbyEvents,
    sceneSnapshot,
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
  if (ctx.sceneSnapshot !== undefined && ctx.sceneSnapshot !== null) {
    const snap = ctx.sceneSnapshot;
    if (typeof snap !== 'object' || Array.isArray(snap)) return false;
    if (typeof snap.hasRealSnapshot !== 'boolean') return false;
    if (snap.level !== null && !VALID_DECK_LEVELS.has(snap.level)) return false;
    if (!Array.isArray(snap.players) || snap.players.length > MAX_SCENE_SNAPSHOT_PLAYERS) return false;
    if (!Array.isArray(snap.activeUtility) || snap.activeUtility.length > MAX_SCENE_SNAPSHOT_UTILITY) return false;
    if (measureUtf8Bytes(snap) > MAX_SCENE_SNAPSHOT_BYTES) return false;
  }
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
