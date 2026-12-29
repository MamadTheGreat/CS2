/* Sheets Store — 5v5 Club Tactical Strategies Validation & Row Serialization (/server/services/sheets-store/strats.js)
 * Strictly handles shared 5v5 Club strategies (never leaked into GET /api/data).
 */
import { createError } from '../../middleware/security-headers.js';
import { tServer } from '../../locales/registry.js';
import { clean, safeJson, uid } from './constants.js';

export const CLUB_STRAT_CANVAS_MIN = 0;
export const CLUB_STRAT_CANVAS_MAX = 1024;
export const CLUB_STRAT_MAX_BYTES = 150 * 1024;
export const CLUB_STRAT_MAX_ITEMS = 200;
export const CLUB_STRAT_MAX_BEFORE_ITEMS = 120;
export const CLUB_STRAT_MAX_UTILITY_ITEMS = 64;
export const CLUB_STRAT_MAX_SIGHTLINE_ITEMS = 48;
export const CLUB_STRAT_MAX_TIMING_ITEMS = 64;
export const CLUB_STRAT_MAX_ARROW_POINTS = 180;
export const CLUB_STRAT_MAX_RECORDS = 200;

export const CLUB_STRAT_VALID_ROLES = new Set(['entry', 'support', 'awp', 'igl', 'lurk']);
export const CLUB_STRAT_VALID_PHASES = new Set(['phase_1', 'phase_2', 'phase_3']);
export const CLUB_STRAT_VALID_GRENADES = new Set(['smoke', 'flash', 'molotov', 'he', 'decoy']);
const CLUB_STRAT_VALID_THROW_STYLES = new Set(['stand', 'jumpthrow', 'runthrow', 'crouch', 'popflash']);
const CLUB_STRAT_VALID_COMPARE_MODES = new Set(['overlay', 'before', 'after']);
const CLUB_STRAT_PHASE_OFFSETS = Object.freeze({ phase_1: 0, phase_2: 3, phase_3: 6 });
const CLUB_STRAT_LAYER_KEYS = ['actual', 'suggested', 'utility', 'sightlines', 'timing'];

const FORBIDDEN_STRAT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function hasForbiddenStratKey(value, seen = new Set()) {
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

function isValidCanvasCoord(val) {
  return typeof val === 'number' && Number.isFinite(val) && val >= CLUB_STRAT_CANVAS_MIN && val <= CLUB_STRAT_CANVAS_MAX;
}

function assertValidItemListBounds(rawItems, maxCount, locale) {
  if (rawItems === undefined) return;
  if (!Array.isArray(rawItems)) {
    throw createError(tServer(locale, 'stratInvalidPayload'), 400);
  }
  if (rawItems.length > maxCount) {
    throw createError(tServer(locale, 'stratTooManyItems'), 400);
  }
  for (let i = 0; i < rawItems.length; i += 1) {
    const it = rawItems[i];
    if (!it || typeof it !== 'object' || Array.isArray(it)) {
      throw createError(tServer(locale, 'stratInvalidPayload'), 400);
    }
    const kind = String(it.kind || it.type || '').trim().toLowerCase();
    if (kind === 'arrow') {
      const pts = Array.isArray(it.points) ? it.points : [];
      if (pts.length > CLUB_STRAT_MAX_ARROW_POINTS) {
        throw createError(tServer(locale, 'stratTooManyItems'), 400);
      }
      for (const pt of pts) {
        const px = Array.isArray(pt) ? pt[0] : pt?.x;
        const py = Array.isArray(pt) ? pt[1] : pt?.y;
        if (!isValidCanvasCoord(px) || !isValidCanvasCoord(py)) {
          throw createError(tServer(locale, 'stratInvalidBounds'), 400);
        }
      }
    } else if (kind === 'smoke' || kind === 'flash' || kind === 'molotov' || kind === 'he' || kind === 'token' || kind === 'text' || kind === 'bomb') {
      if (!isValidCanvasCoord(it.x) || !isValidCanvasCoord(it.y)) {
        throw createError(tServer(locale, 'stratInvalidBounds'), 400);
      }
    }
  }
}

function assertValidPointLayerBounds(rawItems, maxCount, pointKeys, locale) {
  if (rawItems === undefined) return;
  if (!Array.isArray(rawItems)) {
    throw createError(tServer(locale, 'stratInvalidPayload'), 400);
  }
  if (rawItems.length > maxCount) {
    throw createError(tServer(locale, 'stratTooManyItems'), 400);
  }
  for (let i = 0; i < rawItems.length; i += 1) {
    const it = rawItems[i];
    if (!it || typeof it !== 'object' || Array.isArray(it)) {
      throw createError(tServer(locale, 'stratInvalidPayload'), 400);
    }
    for (const key of pointKeys) {
      const pt = it[key];
      if (!pt || typeof pt !== 'object' || !isValidCanvasCoord(pt.x) || !isValidCanvasCoord(pt.y)) {
        throw createError(tServer(locale, 'stratInvalidBounds'), 400);
      }
    }
  }
}

function assertValidClubStratInput(input, locale) {
  if (hasForbiddenStratKey(input)) {
    throw createError(tServer(locale, 'stratInvalidPayload'), 400);
  }
  const hasLayersObj = input.layers && typeof input.layers === 'object' && !Array.isArray(input.layers);
  const rawItems = input.items !== undefined ? input.items : (hasLayersObj ? input.layers.suggested : undefined);
  const rawBefore = input.beforeItems !== undefined ? input.beforeItems : (hasLayersObj ? input.layers.actual : undefined);
  const rawUtility = input.utilityItems !== undefined ? input.utilityItems : (hasLayersObj ? input.layers.utility : undefined);
  const rawSightlines = input.sightlineItems !== undefined ? input.sightlineItems : (hasLayersObj ? input.layers.sightlines : undefined);
  const rawTiming = input.timingItems !== undefined ? input.timingItems : (hasLayersObj ? input.layers.timing : undefined);

  assertValidItemListBounds(rawItems, CLUB_STRAT_MAX_ITEMS, locale);
  assertValidItemListBounds(rawBefore, CLUB_STRAT_MAX_BEFORE_ITEMS, locale);
  assertValidPointLayerBounds(rawUtility, CLUB_STRAT_MAX_UTILITY_ITEMS, ['origin', 'landing'], locale);
  assertValidPointLayerBounds(rawSightlines, CLUB_STRAT_MAX_SIGHTLINE_ITEMS, ['position'], locale);
  assertValidPointLayerBounds(rawTiming, CLUB_STRAT_MAX_TIMING_ITEMS, ['position'], locale);
}

export const CLUB_STRAT_VALID_MAPS = new Set([
  'mirage',
  'inferno',
  'dust2',
  'nuke',
  'ancient',
  'anubis',
  'overpass',
  'vertigo',
  'train',
]);

const CLUB_STRAT_VALID_TOKENS = new Set([
  'T1', 'T2', 'T3', 'T4', 'T5',
  'CT1', 'CT2', 'CT3', 'CT4', 'CT5',
]);

export function normalizeClubStratSlug(raw) {
  const s = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^de_/, '')
    .replace(/[\s_-]+/g, '');
  if (s === 'dustii' || s === 'dust2') return 'dust2';
  if (CLUB_STRAT_VALID_MAPS.has(s)) return s;
  return 'mirage';
}

function clampCoord(val, fallback = 512) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(8, Math.min(1016, Math.round(n * 10) / 10));
}

function clampNum(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n * 100) / 100));
}

function sanitizeRole(raw) {
  const r = String(raw || '').trim().toLowerCase();
  return CLUB_STRAT_VALID_ROLES.has(r) ? r : undefined;
}

function sanitizePhase(raw) {
  const p = String(raw || '').trim().toLowerCase();
  return CLUB_STRAT_VALID_PHASES.has(p) ? p : undefined;
}

function sanitizeOffsetSec(raw, fallbackPhase = undefined) {
  if (raw !== undefined && raw !== null && raw !== '') {
    const n = Number(raw);
    if (Number.isFinite(n)) {
      return Math.max(0, Math.min(120, Math.round(n * 10) / 10));
    }
  }
  return fallbackPhase ? CLUB_STRAT_PHASE_OFFSETS[fallbackPhase] : undefined;
}

function sanitizeLayerVisibility(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const out = {};
  for (const key of CLUB_STRAT_LAYER_KEYS) {
    out[key] = src[key] !== false;
  }
  return out;
}

export function sanitizeClubStratItems(rawItems, maxCount = CLUB_STRAT_MAX_ITEMS) {
  const list = Array.isArray(rawItems) ? rawItems : [];
  const cap = Math.max(1, Math.min(CLUB_STRAT_MAX_ITEMS, Number(maxCount) || CLUB_STRAT_MAX_ITEMS));
  const out = [];
  for (let idx = 0; idx < list.length && out.length < cap; idx += 1) {
    const raw = list[idx];
    if (!raw || typeof raw !== 'object') continue;
    const kind = String(raw.kind || raw.type || '').trim().toLowerCase();
    const level = raw.level === 'lower' ? 'lower' : 'upper';
    const id = clean(raw.id || `it_${Date.now().toString(36)}_${idx}`, 64) || `it_${idx}`;
    const role = sanitizeRole(raw.role);
    const phase = sanitizePhase(raw.phase);
    const offsetSec = sanitizeOffsetSec(raw.offset_sec ?? raw.offsetSec, phase);

    if (kind === 'arrow') {
      const pts = (Array.isArray(raw.points) ? raw.points : [])
        .filter((pt) => pt && (Array.isArray(pt) || typeof pt === 'object'))
        .map((pt) => ({
          x: clampCoord(Array.isArray(pt) ? pt[0] : pt.x),
          y: clampCoord(Array.isArray(pt) ? pt[1] : pt.y),
        }))
        .slice(0, CLUB_STRAT_MAX_ARROW_POINTS);
      if (pts.length < 2) continue;
      const color = /^#[0-9a-fA-F]{6}$/.test(String(raw.color || '')) ? String(raw.color) : '#c8f36b';
      const item = { id, kind: 'arrow', points: pts, color, level };
      if (role) item.role = role;
      if (phase) item.phase = phase;
      if (offsetSec !== undefined) item.offset_sec = offsetSec;
      out.push(item);
    } else if (kind === 'smoke' || kind === 'flash' || kind === 'molotov' || kind === 'he') {
      const item = { id, kind, x: clampCoord(raw.x), y: clampCoord(raw.y), level };
      if (role) item.role = role;
      if (phase) item.phase = phase;
      if (offsetSec !== undefined) item.offset_sec = offsetSec;
      out.push(item);
    } else if (kind === 'token') {
      const rawLbl = String(raw.label || 'T1').trim().toUpperCase();
      const label = CLUB_STRAT_VALID_TOKENS.has(rawLbl) ? rawLbl : 'T1';
      const item = {
        id,
        kind: 'token',
        label,
        side: label.startsWith('CT') ? 'CT' : 'T',
        x: clampCoord(raw.x),
        y: clampCoord(raw.y),
        level,
      };
      if (role) item.role = role;
      out.push(item);
    } else if (kind === 'text') {
      const text = clean(raw.text, 48);
      if (!text) continue;
      const color = /^#[0-9a-fA-F]{6}$/.test(String(raw.color || '')) ? String(raw.color) : '#edf2f5';
      const item = { id, kind: 'text', text, color, x: clampCoord(raw.x), y: clampCoord(raw.y), level };
      if (phase) item.phase = phase;
      if (offsetSec !== undefined) item.offset_sec = offsetSec;
      out.push(item);
    } else if (kind === 'bomb') {
      const stateRaw = String(raw.state || '').trim().toLowerCase();
      const item = { id, kind: 'bomb', x: clampCoord(raw.x), y: clampCoord(raw.y), level };
      if (stateRaw === 'dropped' || stateRaw === 'planted' || stateRaw === 'carried') item.state = stateRaw;
      out.push(item);
    }
  }
  return out;
}

export function sanitizeClubUtilityItems(rawItems) {
  const list = Array.isArray(rawItems) ? rawItems : [];
  const out = [];
  for (let idx = 0; idx < list.length && out.length < CLUB_STRAT_MAX_UTILITY_ITEMS; idx += 1) {
    const raw = list[idx];
    if (!raw || typeof raw !== 'object') continue;
    const gRaw = String(raw.grenade || 'smoke').trim().toLowerCase();
    const grenade = CLUB_STRAT_VALID_GRENADES.has(gRaw) ? gRaw : 'smoke';
    const tsRaw = String(raw.throw_style || 'stand').trim().toLowerCase();
    const throwStyle = CLUB_STRAT_VALID_THROW_STYLES.has(tsRaw) ? tsRaw : 'stand';
    const phase = sanitizePhase(raw.phase);
    const offsetSec = sanitizeOffsetSec(raw.offset_sec ?? raw.offsetSec, phase);
    const role = sanitizeRole(raw.role);
    const label = clean(raw.label, 40);
    const item = {
      id: clean(raw.id || `uv_${Date.now().toString(36)}_${idx}`, 64) || `uv_${idx}`,
      kind: 'utility_vector',
      grenade,
      origin: { x: clampCoord(raw.origin?.x), y: clampCoord(raw.origin?.y) },
      landing: { x: clampCoord(raw.landing?.x), y: clampCoord(raw.landing?.y) },
      radius: clampNum(raw.radius, 6, 120, grenade === 'flash' ? 28 : 36),
      throw_style: throwStyle,
      level: raw.level === 'lower' ? 'lower' : 'upper',
    };
    if (phase) item.phase = phase;
    if (offsetSec !== undefined) item.offset_sec = offsetSec;
    if (role) item.role = role;
    if (label) item.label = label;
    if (/^#[0-9a-fA-F]{6}$/.test(String(raw.color || ''))) item.color = String(raw.color);
    out.push(item);
  }
  return out;
}

export function sanitizeClubSightlineItems(rawItems) {
  const list = Array.isArray(rawItems) ? rawItems : [];
  const out = [];
  for (let idx = 0; idx < list.length && out.length < CLUB_STRAT_MAX_SIGHTLINE_ITEMS; idx += 1) {
    const raw = list[idx];
    if (!raw || typeof raw !== 'object') continue;
    const role = sanitizeRole(raw.role);
    const label = clean(raw.label, 40);
    const item = {
      id: clean(raw.id || `sl_${Date.now().toString(36)}_${idx}`, 64) || `sl_${idx}`,
      kind: 'sightline_cone',
      position: { x: clampCoord(raw.position?.x), y: clampCoord(raw.position?.y) },
      angle_deg: clampNum(raw.angle_deg, -180, 180, -90),
      fov_deg: clampNum(raw.fov_deg, 5, 140, 38),
      length_px: clampNum(raw.length_px, 20, 420, 170),
      opacity: clampNum(raw.opacity, 0.05, 0.9, 0.28),
      level: raw.level === 'lower' ? 'lower' : 'upper',
    };
    if (role) item.role = role;
    if (label) item.label = label;
    if (/^#[0-9a-fA-F]{6}$/.test(String(raw.color || ''))) item.color = String(raw.color);
    out.push(item);
  }
  return out;
}

export function sanitizeClubTimingItems(rawItems) {
  const list = Array.isArray(rawItems) ? rawItems : [];
  const out = [];
  for (let idx = 0; idx < list.length && out.length < CLUB_STRAT_MAX_TIMING_ITEMS; idx += 1) {
    const raw = list[idx];
    if (!raw || typeof raw !== 'object') continue;
    const phase = sanitizePhase(raw.phase) || 'phase_1';
    const offsetSec = sanitizeOffsetSec(raw.offset_sec ?? raw.offsetSec, phase) ?? CLUB_STRAT_PHASE_OFFSETS[phase];
    const role = sanitizeRole(raw.role);
    const label = clean(raw.label, 40) || `+${offsetSec}s`;
    const item = {
      id: clean(raw.id || `tm_${Date.now().toString(36)}_${idx}`, 64) || `tm_${idx}`,
      kind: 'timing_marker',
      phase,
      offset_sec: offsetSec,
      position: { x: clampCoord(raw.position?.x), y: clampCoord(raw.position?.y) },
      level: raw.level === 'lower' ? 'lower' : 'upper',
      label,
    };
    if (role) item.role = role;
    if (/^#[0-9a-fA-F]{6}$/.test(String(raw.color || ''))) item.color = String(raw.color);
    out.push(item);
  }
  return out;
}

function hasClubV2ItemFields(items) {
  return Array.isArray(items) && items.some((it) => it && (it.role || it.phase || it.offset_sec !== undefined || it.kind === 'bomb'));
}

function buildPackedClubStratDoc(s) {
  const slug = normalizeClubStratSlug(s.slug || s.map || 'mirage');
  const side = s.side === 'CT' ? 'CT' : 'T';
  const level = s.level === 'lower' ? 'lower' : 'upper';
  const items = sanitizeClubStratItems(s.items, CLUB_STRAT_MAX_ITEMS);
  const beforeItems = sanitizeClubStratItems(s.beforeItems, CLUB_STRAT_MAX_BEFORE_ITEMS);
  const utilityItems = sanitizeClubUtilityItems(s.utilityItems);
  const sightlineItems = sanitizeClubSightlineItems(s.sightlineItems);
  const timingItems = sanitizeClubTimingItems(s.timingItems);
  const rawCmp = String(s.compare_mode || s.compareMode || '').trim().toLowerCase();
  const compareMode = beforeItems.length && CLUB_STRAT_VALID_COMPARE_MODES.has(rawCmp) ? rawCmp : '';
  const hasLayerVis = Boolean(s.layer_visibility || s.layerVisibility);
  const isV2 = Number(s.version) >= 2
    || hasClubV2ItemFields(items)
    || beforeItems.length > 0
    || utilityItems.length > 0
    || sightlineItems.length > 0
    || timingItems.length > 0
    || Boolean(compareMode)
    || hasLayerVis;
  const packed = {
    version: isV2 ? 2 : 1,
    ...(isV2 ? { scope: 'club' } : {}),
    slug,
    map: `de_${slug}`,
    side,
    level,
    title: clean(s.title, 100),
    items,
    notes: clean(s.notes, 600),
  };
  if (beforeItems.length) packed.beforeItems = beforeItems;
  if (utilityItems.length) packed.utilityItems = utilityItems;
  if (sightlineItems.length) packed.sightlineItems = sightlineItems;
  if (timingItems.length) packed.timingItems = timingItems;
  if (compareMode) packed.compare_mode = compareMode;
  if (hasLayerVis) {
    packed.layer_visibility = sanitizeLayerVisibility(s.layer_visibility || s.layerVisibility);
  }
  return packed;
}

export function normalizeClubStratPayload(input, authorMeta = {}, { existingRecord = null, locale = 'fa' } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw createError(tServer(locale, 'invalidRequest'), 400);
  }
  const rawBytes = Buffer.byteLength(JSON.stringify(input), 'utf8');
  if (rawBytes > CLUB_STRAT_MAX_BYTES) {
    throw createError(tServer(locale, 'stratPayloadTooLarge'), 400);
  }
  assertValidClubStratInput(input, locale);

  const hasLayersObj = input.layers && typeof input.layers === 'object' && !Array.isArray(input.layers);
  const now = new Date().toISOString();
  const rawId = clean(input.id, 80).replace(/[^a-zA-Z0-9_-]/g, '');
  const id = rawId || existingRecord?.id || `clubstrat_${uid()}`;
  const slug = normalizeClubStratSlug(input.slug || input.map || input.mapSlug || 'mirage');
  const side = String(input.side || '').trim().toUpperCase() === 'CT' ? 'CT' : 'T';
  const level = input.level === 'lower' ? 'lower' : 'upper';
  const rawTitle = clean(input.title, 100);
  const title = rawTitle || `${slug.toUpperCase()} ${side}`;
  const notes = clean(input.notes, 600);
  const items = sanitizeClubStratItems(
    input.items !== undefined ? input.items : (hasLayersObj ? input.layers.suggested : []),
    CLUB_STRAT_MAX_ITEMS
  );
  const beforeItems = sanitizeClubStratItems(
    input.beforeItems !== undefined ? input.beforeItems : (hasLayersObj ? input.layers.actual : []),
    CLUB_STRAT_MAX_BEFORE_ITEMS
  );
  const utilityItems = sanitizeClubUtilityItems(
    input.utilityItems !== undefined ? input.utilityItems : (hasLayersObj ? input.layers.utility : [])
  );
  const sightlineItems = sanitizeClubSightlineItems(
    input.sightlineItems !== undefined ? input.sightlineItems : (hasLayersObj ? input.layers.sightlines : [])
  );
  const timingItems = sanitizeClubTimingItems(
    input.timingItems !== undefined ? input.timingItems : (hasLayersObj ? input.layers.timing : [])
  );
  const rawCmp = String(input.compare_mode || input.compareMode || '').trim().toLowerCase();
  const compareMode = beforeItems.length && CLUB_STRAT_VALID_COMPARE_MODES.has(rawCmp) ? rawCmp : '';
  const layerVisibility = input.layer_visibility || input.layerVisibility
    ? sanitizeLayerVisibility(input.layer_visibility || input.layerVisibility)
    : undefined;

  const authorPlayerId = clean(
    authorMeta.authorPlayerId ?? existingRecord?.authorPlayerId ?? '',
    80
  );
  const authorName = clean(
    authorMeta.authorName ?? existingRecord?.authorName ?? '',
    60
  );
  const createdAt = clean(existingRecord?.createdAt || input.createdAt, 40) || now;

  const isV2Record = Number(input.version) >= 2
    || hasLayersObj
    || hasClubV2ItemFields(items)
    || beforeItems.length > 0
    || utilityItems.length > 0
    || sightlineItems.length > 0
    || timingItems.length > 0
    || Boolean(compareMode)
    || Boolean(layerVisibility);

  const record = {
    id,
    version: isV2Record ? 2 : 1,
    ...(isV2Record ? { scope: 'club' } : {}),
    source: 'club',
    slug,
    map: `de_${slug}`,
    side,
    level,
    title,
    items,
    ...(beforeItems.length ? { beforeItems } : {}),
    ...(utilityItems.length ? { utilityItems } : {}),
    ...(sightlineItems.length ? { sightlineItems } : {}),
    ...(timingItems.length ? { timingItems } : {}),
    ...(compareMode ? { compareMode, compare_mode: compareMode } : {}),
    ...(layerVisibility ? { layer_visibility: layerVisibility } : {}),
    notes,
    authorPlayerId,
    authorName,
    createdAt,
    updatedAt: now,
  };

  const packedJson = JSON.stringify(buildPackedClubStratDoc(record));
  if (Buffer.byteLength(packedJson, 'utf8') > CLUB_STRAT_MAX_BYTES) {
    throw createError(tServer(locale, 'stratPayloadTooLarge'), 400);
  }

  return record;
}

export function serializeClubStratRow(strat) {
  const s = strat && typeof strat === 'object' ? strat : {};
  const packedJson = JSON.stringify(buildPackedClubStratDoc(s));
  return [
    clean(s.id, 80),
    normalizeClubStratSlug(s.slug || s.map || 'mirage'),
    s.side === 'CT' ? 'CT' : 'T',
    clean(s.title, 100),
    packedJson,
    clean(s.authorPlayerId, 80),
    clean(s.authorName, 60),
    clean(s.createdAt, 40),
    clean(s.updatedAt, 40),
  ];
}

export function parseClubStratsFromSheetValues(values, mapFilter = '') {
  if (!Array.isArray(values) || values.length < 2) return [];
  const wantedMap = mapFilter && String(mapFilter).trim().toLowerCase() !== 'all'
    ? normalizeClubStratSlug(mapFilter)
    : '';
  const list = [];
  const seen = new Set();

  for (let i = 1; i < values.length; i += 1) {
    const row = values[i];
    if (!Array.isArray(row) || !row[0]) continue;
    const id = clean(row[0], 80);
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const parsedDoc = safeJson(row[4], {});
    const slug = normalizeClubStratSlug(parsedDoc?.slug || row[1] || 'mirage');
    if (wantedMap && slug !== wantedMap) continue;
    const side = String(parsedDoc?.side || row[2] || '').trim().toUpperCase() === 'CT' ? 'CT' : 'T';
    const level = parsedDoc?.level === 'lower' ? 'lower' : 'upper';
    const title = clean(parsedDoc?.title || row[3], 100) || `${slug.toUpperCase()} ${side}`;
    const hasLayersObj = parsedDoc?.layers && typeof parsedDoc.layers === 'object' && !Array.isArray(parsedDoc.layers);
    const items = sanitizeClubStratItems(
      parsedDoc?.items !== undefined ? parsedDoc.items : (hasLayersObj ? parsedDoc.layers.suggested : []),
      CLUB_STRAT_MAX_ITEMS
    );
    const beforeItems = sanitizeClubStratItems(
      parsedDoc?.beforeItems !== undefined ? parsedDoc.beforeItems : (hasLayersObj ? parsedDoc.layers.actual : []),
      CLUB_STRAT_MAX_BEFORE_ITEMS
    );
    const utilityItems = sanitizeClubUtilityItems(
      parsedDoc?.utilityItems !== undefined ? parsedDoc.utilityItems : (hasLayersObj ? parsedDoc.layers.utility : [])
    );
    const sightlineItems = sanitizeClubSightlineItems(
      parsedDoc?.sightlineItems !== undefined ? parsedDoc.sightlineItems : (hasLayersObj ? parsedDoc.layers.sightlines : [])
    );
    const timingItems = sanitizeClubTimingItems(
      parsedDoc?.timingItems !== undefined ? parsedDoc.timingItems : (hasLayersObj ? parsedDoc.layers.timing : [])
    );
    const rawCmp = String(parsedDoc?.compare_mode || parsedDoc?.compareMode || '').trim().toLowerCase();
    const compareMode = beforeItems.length && CLUB_STRAT_VALID_COMPARE_MODES.has(rawCmp) ? rawCmp : '';
    const layerVisibility = parsedDoc?.layer_visibility || parsedDoc?.layerVisibility
      ? sanitizeLayerVisibility(parsedDoc.layer_visibility || parsedDoc.layerVisibility)
      : undefined;

    const isV2Parsed = Number(parsedDoc?.version) >= 2
      || hasLayersObj
      || hasClubV2ItemFields(items)
      || beforeItems.length > 0
      || utilityItems.length > 0
      || sightlineItems.length > 0
      || timingItems.length > 0
      || Boolean(compareMode)
      || Boolean(layerVisibility);

    list.push({
      id,
      version: isV2Parsed ? 2 : 1,
      ...(isV2Parsed ? { scope: 'club' } : {}),
      source: 'club',
      slug,
      map: `de_${slug}`,
      side,
      level,
      title,
      items,
      ...(beforeItems.length ? { beforeItems } : {}),
      ...(utilityItems.length ? { utilityItems } : {}),
      ...(sightlineItems.length ? { sightlineItems } : {}),
      ...(timingItems.length ? { timingItems } : {}),
      ...(compareMode ? { compareMode, compare_mode: compareMode } : {}),
      ...(layerVisibility ? { layer_visibility: layerVisibility } : {}),
      notes: clean(parsedDoc?.notes, 600),
      authorPlayerId: clean(row[5], 80),
      authorName: clean(row[6], 60),
      createdAt: clean(row[7], 40),
      updatedAt: clean(row[8], 40),
    });
  }

  list.sort((a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime());
  return list.slice(0, CLUB_STRAT_MAX_RECORDS);
}
