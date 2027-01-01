/* MatchMind CS2 Interactive Tactical Strat Board Component (/public/js/components/strat-board.js)
 * Reusable 1024x1024 calibrated CS2 tactical canvas supporting:
 *   - Map selector (9 Active Duty maps) & Upper/Lower floor toggle (Nuke, Vertigo, Train)
 *   - Colored movement path arrows (mouse & touch smooth pointer capture), Smoke/Flash/Molotov/HE stamps
 *   - T1..T5 / CT1..CT5 player tokens, short map text labels, Eraser, Select/Drag move
 *   - Round tactic notes, Undo/Redo history stack (up to 50 steps, Ctrl+Z / Ctrl+Shift+Z)
 *   - Lightweight JSON export/import and high-res 1024px PNG image export
 * Strictly isolated from 5v5 club names/data and free of window.alert/confirm/prompt/open.
 */
import { ACTIVE_DUTY_MAPS, formatMapLabel, normalizeMapSlug } from '../core/maps-meta.js';
import { esc, getLocale, t, toast } from '../core/ui.js';
import {
  DEFAULT_LAYER_VISIBILITY,
  STRAT_CANVAS_MAX,
  STRAT_CANVAS_MIN,
  STRAT_CLUB_ROLES,
  STRAT_CLUB_ROLE_META,
  STRAT_LAYER_KEYS,
  STRAT_LIMITS,
  STRAT_MAP_RADAR_META,
  STRAT_MAX_HISTORY,
  STRAT_PHASE_BADGE_STYLE,
  STRAT_PHASE_DEFAULT_OFFSETS_SEC,
  STRAT_SCHEMA_V2_VERSION,
  STRAT_TIMING_PHASES,
  STRAT_UTILITY_DEFAULT_RADII,
  applyCoachDraftToSuggestedLayer,
  buildClubFiveRolePresetDoc,
  buildClubUtilityTimingSummary,
  buildStratMistakesReturnUrl,
  buildStratReplayReturnUrl,
  buildStratSceneFromReplayMoment,
  cloneStratV2Snapshot,
  computeConeAngleAndLength,
  computeSightlineConeGeometry,
  convertStratV1ToV2,
  createEmptyStratLayers,
  createStratV2StateController,
  cycleCompareMode,
  deriveCompareModeFromVisibility,
  detectStratVersion,
  findSightlineAtPoint,
  findTimingMarkerAtPoint,
  findUtilityVectorAtPoint,
  formatPhaseOffsetLabel,
  getDefaultRoleForToken,
  hasForbiddenStratKey,
  isSuggestedItemsModified,
  normalizeLayerVisibility,
  normalizeSourceContextV2,
  applyCompareModeToVisibility,
  sanitizeCoachingSummaryV2,
  sanitizeSightlineConeItem,
  sanitizeTimingMarkerItem,
  sanitizeUtilityVectorItem,
  sanitizeV2BaseElement,
  validateStratCoordinate,
  worldToStratRadarPoint,
  worldYawToStratAngleDeg,
} from './strat-board-state.js';

export {
  DEFAULT_LAYER_VISIBILITY,
  STRAT_CANVAS_MAX,
  STRAT_CANVAS_MIN,
  STRAT_CLUB_ROLES,
  STRAT_CLUB_ROLE_META,
  STRAT_LAYER_KEYS,
  STRAT_LIMITS,
  STRAT_MAP_RADAR_META,
  STRAT_MAX_HISTORY,
  STRAT_PHASE_BADGE_STYLE,
  STRAT_PHASE_DEFAULT_OFFSETS_SEC,
  STRAT_SCHEMA_V2_VERSION,
  STRAT_TIMING_PHASES,
  STRAT_UTILITY_DEFAULT_RADII,
  applyCoachDraftToSuggestedLayer,
  applyCompareModeToVisibility,
  buildClubFiveRolePresetDoc,
  buildClubUtilityTimingSummary,
  buildStratMistakesReturnUrl,
  buildStratReplayReturnUrl,
  buildStratSceneFromReplayMoment,
  cloneStratV2Snapshot,
  computeConeAngleAndLength,
  computeSightlineConeGeometry,
  convertStratV1ToV2,
  createEmptyStratLayers,
  createStratV2StateController,
  cycleCompareMode,
  deriveCompareModeFromVisibility,
  detectStratVersion,
  findSightlineAtPoint,
  findTimingMarkerAtPoint,
  findUtilityVectorAtPoint,
  formatPhaseOffsetLabel,
  getDefaultRoleForToken,
  hasForbiddenStratKey,
  isSuggestedItemsModified,
  normalizeLayerVisibility,
  normalizeSourceContextV2,
  validateStratCoordinate,
  worldToStratRadarPoint,
  worldYawToStratAngleDeg,
};

function trBoard(locale, key, fallback, vars = null) {
  try {
    if (typeof t === 'function' && typeof getLocale === 'function' && getLocale() === locale) {
      const out = t(key, vars || {}, fallback);
      if (out && out !== key) return out;
    }
  } catch {}
  return fallback;
}

export const STRAT_CANVAS_SIZE = STRAT_CANVAS_MAX;
export const STRAT_PNG_FOOTER_H = 96;
export const STRAT_PNG_COACH_FOOTER_EXTRA_H = 44;

const PNG_RTL_CHAR_RE = /[\u0600-\u06FF]/;

function hasCoachFooterSummary(doc) {
  const cs = doc?.coaching_summary;
  if (!cs || typeof cs !== 'object') return false;
  return Boolean(String(cs.problem_summary || '').trim() || String(cs.correction_summary || '').trim());
}

export function computeStratPngFooterHeight(doc) {
  return hasCoachFooterSummary(doc) ? STRAT_PNG_FOOTER_H + STRAT_PNG_COACH_FOOTER_EXTRA_H : STRAT_PNG_FOOTER_H;
}

function isBeforeSightlineItem(s) {
  return /^(sl_|bg_sight_|act_fov_|act_sight_)/i.test(String(s?.id || ''));
}

function isBeforeUtilityItem(u) {
  return /^(bg_uvec_|act_uvec_|uvec_raw_)/i.test(String(u?.id || ''));
}

function isSuggestedLayerItem(item) {
  const id = String(item?.id || '');
  if (/^(sug_|ai_|mistake_|coach_)|_after_(uvec|fov)_/i.test(id)) return true;
  const ord = Number(item?.step_order);
  return Number.isInteger(ord) && ord >= 1;
}

function truncateCanvasText(ctx, text, maxWidth) {
  const raw = String(text || '').replace(/\s+/g, ' ').trim();
  if (!raw) return '';
  const measureWidth = (s) => (typeof ctx.measureText === 'function' ? (ctx.measureText(s)?.width || s.length * 6.8) : s.length * 6.8);
  if (measureWidth(raw) <= maxWidth) return raw;
  let lo = 0;
  let hi = raw.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measureWidth(raw.slice(0, mid) + '…') <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? raw.slice(0, lo).trimEnd() + '…' : '…';
}
export const STRAT_COMPARE_MODES = Object.freeze(['overlay', 'before', 'after']);

const VALID_STRAT_IMPORT_ITEM_KINDS = new Set([
  'arrow',
  'smoke',
  'flash',
  'molotov',
  'he',
  'token',
  'text',
  'bomb',
]);



function validateStratImportPoint(pt, field) {
  if (!pt || (typeof pt !== 'object' && !Array.isArray(pt))) {
    return { ok: false, errorCode: 'INVALID_COORDINATE', reason: `${field} must be a point` };
  }
  const px = Array.isArray(pt) ? pt[0] : pt.x;
  const py = Array.isArray(pt) ? pt[1] : pt.y;
  const xr = validateStratCoordinate(px, `${field}.x`);
  if (!xr.ok) return xr;
  const yr = validateStratCoordinate(py, `${field}.y`);
  if (!yr.ok) return yr;
  return { ok: true };
}

function validateStratImportItems(list, field, maxCount) {
  if (!Array.isArray(list)) {
    return { ok: false, errorCode: 'INVALID_OBJECT', reason: `${field} must be an array` };
  }
  if (list.length > maxCount) {
    return {
      ok: false,
      errorCode: 'TOO_MANY_ITEMS',
      reason: `${field} exceeds maximum ${maxCount} items`,
    };
  }
  for (let i = 0; i < list.length; i += 1) {
    const it = list[i];
    if (!it || typeof it !== 'object' || Array.isArray(it)) {
      return { ok: false, errorCode: 'INVALID_OBJECT', reason: `${field}[${i}] must be an object` };
    }
    const kind = String(it.kind || it.type || '').trim().toLowerCase();
    if (!VALID_STRAT_IMPORT_ITEM_KINDS.has(kind)) {
      return { ok: false, errorCode: 'INVALID_ELEMENT_TYPE', reason: `${field}[${i}] has invalid kind "${kind}"` };
    }
    if (kind === 'arrow') {
      const pts = Array.isArray(it.points) ? it.points : [];
      if (pts.length > STRAT_LIMITS.maxArrowPoints) {
        return {
          ok: false,
          errorCode: 'INVALID_ARROW_POINTS',
          reason: `${field}[${i}].points exceeds maximum ${STRAT_LIMITS.maxArrowPoints}`,
        };
      }
      for (let j = 0; j < pts.length; j += 1) {
        const pr = validateStratImportPoint(pts[j], `${field}[${i}].points[${j}]`);
        if (!pr.ok) return pr;
      }
    } else {
      const xr = validateStratCoordinate(it.x, `${field}[${i}].x`);
      if (!xr.ok) return xr;
      const yr = validateStratCoordinate(it.y, `${field}[${i}].y`);
      if (!yr.ok) return yr;
    }
  }
  return { ok: true };
}

export function validateStratImportPayload(rawParsed, byteLength = 0) {
  if (typeof byteLength === 'number' && byteLength > STRAT_LIMITS.maxBytes) {
    return {
      ok: false,
      errorCode: 'PAYLOAD_TOO_LARGE',
      reason: `Strat JSON exceeds ${STRAT_LIMITS.maxBytes} bytes`,
    };
  }
  if (!rawParsed || typeof rawParsed !== 'object' || Array.isArray(rawParsed)) {
    return { ok: false, errorCode: 'INVALID_OBJECT', reason: 'Strat JSON must be a plain object' };
  }
  if (hasForbiddenStratKey(rawParsed)) {
    return { ok: false, errorCode: 'FORBIDDEN_KEY', reason: 'Strat JSON contains forbidden prototype key' };
  }

  // v2 layered document bounds validation
  if (rawParsed.layers && typeof rawParsed.layers === 'object' && !Array.isArray(rawParsed.layers)) {
    const layers = rawParsed.layers;
    let totalCount = 0;
    if (layers.actual !== undefined) {
      const r = validateStratImportItems(layers.actual, 'layers.actual', STRAT_LIMITS.maxActualItems);
      if (!r.ok) return r;
      totalCount += layers.actual.length;
    }
    if (layers.suggested !== undefined) {
      const r = validateStratImportItems(layers.suggested, 'layers.suggested', STRAT_LIMITS.maxSuggestedItems);
      if (!r.ok) return r;
      totalCount += layers.suggested.length;
    }
    if (layers.utility !== undefined) {
      if (!Array.isArray(layers.utility)) return { ok: false, errorCode: 'INVALID_OBJECT', reason: 'layers.utility must be an array' };
      if (layers.utility.length > STRAT_LIMITS.maxUtilityVectors) {
        return { ok: false, errorCode: 'TOO_MANY_ITEMS', reason: `layers.utility exceeds ${STRAT_LIMITS.maxUtilityVectors}` };
      }
      for (let i = 0; i < layers.utility.length; i += 1) {
        const u = layers.utility[i];
        const or = validateStratImportPoint(u?.origin, `layers.utility[${i}].origin`);
        if (!or.ok) return or;
        const lr = validateStratImportPoint(u?.landing, `layers.utility[${i}].landing`);
        if (!lr.ok) return lr;
      }
      totalCount += layers.utility.length;
    }
    if (layers.sightlines !== undefined) {
      if (!Array.isArray(layers.sightlines)) return { ok: false, errorCode: 'INVALID_OBJECT', reason: 'layers.sightlines must be an array' };
      if (layers.sightlines.length > STRAT_LIMITS.maxSightlines) {
        return { ok: false, errorCode: 'TOO_MANY_ITEMS', reason: `layers.sightlines exceeds ${STRAT_LIMITS.maxSightlines}` };
      }
      for (let i = 0; i < layers.sightlines.length; i += 1) {
        const pr = validateStratImportPoint(layers.sightlines[i]?.position, `layers.sightlines[${i}].position`);
        if (!pr.ok) return pr;
      }
      totalCount += layers.sightlines.length;
    }
    if (layers.timing !== undefined) {
      if (!Array.isArray(layers.timing)) return { ok: false, errorCode: 'INVALID_OBJECT', reason: 'layers.timing must be an array' };
      if (layers.timing.length > STRAT_LIMITS.maxTimingMarkers) {
        return { ok: false, errorCode: 'TOO_MANY_ITEMS', reason: `layers.timing exceeds ${STRAT_LIMITS.maxTimingMarkers}` };
      }
      for (let i = 0; i < layers.timing.length; i += 1) {
        const pr = validateStratImportPoint(layers.timing[i]?.position, `layers.timing[${i}].position`);
        if (!pr.ok) return pr;
      }
      totalCount += layers.timing.length;
    }
    if (totalCount > STRAT_LIMITS.maxTotalElements) {
      return {
        ok: false,
        errorCode: 'TOO_MANY_ITEMS',
        reason: `Total strat elements (${totalCount}) exceed ${STRAT_LIMITS.maxTotalElements}`,
      };
    }
    return { ok: true, errorCode: null, reason: '' };
  }

  // v1 document bounds validation
  if (rawParsed.items !== undefined) {
    const r = validateStratImportItems(rawParsed.items, 'items', STRAT_LIMITS.maxSuggestedItems);
    if (!r.ok) return r;
  }
  if (rawParsed.beforeItems !== undefined) {
    const r = validateStratImportItems(rawParsed.beforeItems, 'beforeItems', STRAT_LIMITS.maxActualItems);
    if (!r.ok) return r;
  }
  return { ok: true, errorCode: null, reason: '' };
}

export const STRAT_PALETTE = Object.freeze([
  Object.freeze({ id: 'lime', hex: '#c8f36b', labelEn: 'Lime', labelFa: 'سبز', i18nKey: 'stratBoard.colorLime' }),
  Object.freeze({ id: 'cyan', hex: '#38bdf8', labelEn: 'Cyan', labelFa: 'آبی', i18nKey: 'stratBoard.colorCyan' }),
  Object.freeze({ id: 'amber', hex: '#f59e0b', labelEn: 'Amber', labelFa: 'نارنجی', i18nKey: 'stratBoard.colorAmber' }),
  Object.freeze({ id: 'coral', hex: '#f87171', labelEn: 'Red', labelFa: 'قرمز', i18nKey: 'stratBoard.colorRed' }),
  Object.freeze({ id: 'white', hex: '#f1f5f9', labelEn: 'White', labelFa: 'سفید', i18nKey: 'stratBoard.colorWhite' }),
]);

export const STRAT_TOOLS = Object.freeze([
  'arrow',
  'smoke',
  'flash',
  'molotov',
  'he',
  'token',
  'text',
  'select',
  'eraser',
]);

export const STRAT_TOKEN_ROSTER = Object.freeze([
  'T1', 'T2', 'T3', 'T4', 'T5',
  'CT1', 'CT2', 'CT3', 'CT4', 'CT5',
]);

const RADAR_FALLBACK_IMAGES = Object.freeze({
  de_mirage: { upper: '/assets/radars/svg/de_mirage.svg', preview: '/assets/radars/preview/de_mirage.png' },
  de_inferno: { upper: '/assets/radars/svg/de_inferno.svg', preview: '/assets/radars/preview/de_inferno.png' },
  de_dust2: { upper: '/assets/radars/svg/de_dust2.svg', preview: '/assets/radars/preview/de_dust2.png' },
  de_ancient: { upper: '/assets/radars/svg/de_ancient.svg', preview: '/assets/radars/preview/de_ancient.png' },
  de_anubis: { upper: '/assets/radars/svg/de_anubis.svg', preview: '/assets/radars/preview/de_anubis.png' },
  de_overpass: { upper: '/assets/radars/hd/de_overpass.png', preview: '/assets/radars/preview/de_overpass.png' },
  de_nuke: {
    upper: '/assets/radars/svg/de_nuke.svg',
    lower: '/assets/radars/hd/de_nuke_lower.png',
    preview: '/assets/radars/preview/de_nuke.png',
    previewLower: '/assets/radars/preview/de_nuke_lower.png',
  },
  de_vertigo: {
    upper: '/assets/radars/hd/de_vertigo.png',
    lower: '/assets/radars/hd/de_vertigo_lower.png',
    preview: '/assets/radars/preview/de_vertigo.png',
    previewLower: '/assets/radars/preview/de_vertigo_lower.png',
  },
  de_train: {
    upper: '/assets/radars/hd/de_train.png',
    lower: '/assets/radars/hd/de_train_lower.png',
    preview: '/assets/radars/preview/de_train.png',
    previewLower: '/assets/radars/preview/de_train_lower.png',
  },
});

const STRAT_INLINE_RADAR_SVG_CACHE = new Map();
const STRAT_INLINE_RADAR_INFLIGHT = new Map();

function sanitizeRadarSvgInner(rawSvgText) {
  if (typeof rawSvgText !== 'string' || !rawSvgText.includes('<svg')) return null;
  const match = rawSvgText.match(/<svg\b([^>]*)>([\s\S]*?)<\/svg>/i);
  if (!match) return null;
  const attrsStr = match[1] || '';
  const vbMatch = attrsStr.match(/\bviewBox\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
  const rawVb = (vbMatch ? (vbMatch[1] || vbMatch[2] || '') : '').trim();
  const vbNums = rawVb ? rawVb.split(/\s+/).map(Number) : [];
  const viewBox = vbNums.length === 4 && vbNums.every(Number.isFinite) && vbNums[2] > 0 && vbNums[3] > 0
    ? vbNums.join(' ')
    : '0 0 1024 1024';

  let inner = String(match[2] || '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<iframe\b[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '');
  if (!inner.trim()) return null;
  return { viewBox, rawInner: inner };
}

function scopeRadarSvgInnerIds(rawInner, scopePrefix = 'cs2SbClip') {
  if (!rawInner) return '';
  const prefix = String(scopePrefix || 'cs2SbClip').replace(/[^a-zA-Z0-9_-]/g, '') || 'cs2SbClip';
  const ids = new Set();
  rawInner.replace(/\bid\s*=\s*"([^"]+)"/g, (_, id) => {
    ids.add(id);
    return _;
  });
  if (ids.size === 0) return rawInner;
  let out = rawInner;
  for (const id of ids) {
    const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const scopedId = `${prefix}_${id}`;
    out = out
      .replace(new RegExp(`\\bid="${escapedId}"`, 'g'), `id="${scopedId}"`)
      .replace(new RegExp(`url\\(#${escapedId}\\)`, 'g'), `url(#${scopedId})`)
      .replace(new RegExp(`(xlink:href|href)="#${escapedId}"`, 'g'), `$1="#${scopedId}"`);
  }
  return out;
}

const UTILITY_STYLE = Object.freeze({
  smoke: Object.freeze({ fill: 'rgba(148, 163, 184, 0.34)', stroke: '#cbd5e1', glyph: 'S', r: 28 }),
  flash: Object.freeze({ fill: 'rgba(250, 204, 21, 0.28)', stroke: '#facc15', glyph: 'F', r: 18 }),
  molotov: Object.freeze({ fill: 'rgba(249, 115, 22, 0.32)', stroke: '#fb923c', glyph: 'M', r: 25 }),
  he: Object.freeze({ fill: 'rgba(248, 113, 113, 0.30)', stroke: '#f87171', glyph: 'HE', r: 20 }),
});

function clampCoord(val, fallback = 512) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(8, Math.min(STRAT_CANVAS_SIZE - 8, Math.round(n * 10) / 10));
}

function makeItemId(prefix = 'it') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function resolveStratRadarBgUrl(mapSlug, levelFilter = 'upper') {
  const slug = normalizeMapSlug(mapSlug || 'mirage');
  const mapKey = `de_${slug}`;
  if (typeof window !== 'undefined' && typeof window.CS2RadarMap?.getRadarImageUrl === 'function') {
    const url = window.CS2RadarMap.getRadarImageUrl(mapKey, levelFilter === 'lower' ? 'lower' : 'upper', 'hd');
    if (url) return url;
  }
  const entry = RADAR_FALLBACK_IMAGES[mapKey];
  if (!entry) return '/assets/radars/svg/de_mirage.svg';
  if (levelFilter === 'lower' && entry.lower) return entry.lower;
  return entry.upper || entry.preview || '';
}

export function resolveStratRadarPreviewUrl(mapSlug, levelFilter = 'upper') {
  const slug = normalizeMapSlug(mapSlug || 'mirage');
  const mapKey = `de_${slug}`;
  const entry = RADAR_FALLBACK_IMAGES[mapKey];
  if (!entry) return '/assets/radars/preview/de_mirage.png';
  if (levelFilter === 'lower' && (entry.previewLower || entry.lower)) {
    return entry.previewLower || entry.lower;
  }
  return entry.preview || '';
}

export function preloadStratRadarAsset(mapSlug, levelFilter = 'upper', onReady = null) {
  const url = resolveStratRadarBgUrl(mapSlug, levelFilter);
  if (!url || typeof fetch !== 'function') {
    return Promise.resolve(false);
  }
  if (/\.svg(?:\?|$)/i.test(url)) {
    if (STRAT_INLINE_RADAR_SVG_CACHE.has(url)) {
      if (typeof onReady === 'function') onReady(url);
      return Promise.resolve(true);
    }
    let rec = STRAT_INLINE_RADAR_INFLIGHT.get(url);
    if (!rec) {
      const callbacks = new Set();
      if (typeof onReady === 'function') callbacks.add(onReady);
      const promise = fetch(url, { credentials: 'same-origin' })
        .then((res) => (res.ok ? res.text() : ''))
        .then((txt) => {
          const parsed = sanitizeRadarSvgInner(txt);
          if (parsed) {
            STRAT_INLINE_RADAR_SVG_CACHE.set(url, parsed);
          }
          return Boolean(parsed);
        })
        .catch(() => false)
        .finally(() => {
          STRAT_INLINE_RADAR_INFLIGHT.delete(url);
          for (const cb of callbacks) {
            try { cb(url); } catch {}
          }
          callbacks.clear();
        });
      rec = { promise, callbacks };
      STRAT_INLINE_RADAR_INFLIGHT.set(url, rec);
    } else if (typeof onReady === 'function') {
      rec.callbacks.add(onReady);
    }
    return rec.promise;
  }
  if (typeof Image === 'function') {
    try {
      const img = new Image();
      img.decoding = 'async';
      if (typeof onReady === 'function') {
        img.onload = () => {
          try { onReady(url); } catch {}
        };
      }
      img.src = url;
    } catch {}
  }
  return Promise.resolve(true);
}

export function isMultiLevelStratMap(mapSlug) {
  const slug = normalizeMapSlug(mapSlug || 'mirage');
  return slug === 'nuke' || slug === 'vertigo' || slug === 'train';
}

const STRAT_STEP_BADGE_GLYPHS = Object.freeze(['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩']);

function formatStratStepBadgeGlyph(stepOrder) {
  const n = Math.round(Number(stepOrder));
  if (Number.isInteger(n) && n >= 1 && n <= 10) return STRAT_STEP_BADGE_GLYPHS[n - 1];
  return '';
}

function attachV2StepMeta(target, raw) {
  if (!target || !raw || typeof raw !== 'object') return target;
  const rawStep = Number(raw.step_order);
  if (Number.isInteger(rawStep) && rawStep >= 1 && rawStep <= 10) {
    target.step_order = rawStep;
  }
  if (typeof raw.reason === 'string') {
    const r = raw.reason.replace(/[<>]/g, '').trim().slice(0, STRAT_LIMITS.maxReasonLen || 160);
    if (r) target.reason = r;
  }
  if (typeof raw.callout_anchor === 'string') {
    const ca = raw.callout_anchor.replace(/[<>]/g, '').trim().slice(0, STRAT_LIMITS.maxCalloutAnchorLen || 60);
    if (ca) target.callout_anchor = ca;
  }
  if (!target.actor_id && typeof raw.actor_id === 'string') {
    const aid = cleanCoachDiagramText(raw.actor_id, 64);
    if (aid) target.actor_id = aid;
  }
  if (!target.actor_label && typeof raw.actor_label === 'string') {
    const al = cleanCoachDiagramText(raw.actor_label, 24);
    if (al) target.actor_label = al;
  }
  if (!target.display_name && typeof raw.display_name === 'string') {
    const dn = cleanCoachDiagramText(raw.display_name, 32);
    if (dn) target.display_name = dn;
  }
  if (!target.side) {
    const s = String(raw.side || '').trim().toUpperCase();
    if (s === 'T' || s === 'CT') target.side = s;
  }
  if (!target.role_tag && typeof raw.role_tag === 'string') {
    const rt = String(raw.role_tag).trim().toLowerCase();
    if (['victim', 'killer', 'trade_candidate', 'involved_ally', 'involved_enemy', 'focus'].includes(rt)) {
      target.role_tag = rt;
    }
  }
  if (typeof raw.locked === 'boolean') {
    target.locked = raw.locked;
  }
  if (typeof raw.patch_source === 'string') {
    const ps = raw.patch_source.trim().toLowerCase();
    if (ps === 'frozen_before' || ps === 'ai_delta' || ps === 'user') {
      target.patch_source = ps;
    }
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
export function sanitizeStratItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = String(raw.kind || raw.type || '').trim().toLowerCase();
  const level = raw.level === 'lower' ? 'lower' : 'upper';
  const id = String(raw.id || makeItemId(kind || 'it')).slice(0, 64);

  if (kind === 'arrow') {
    const rawPts = Array.isArray(raw.points) ? raw.points : [];
    const points = rawPts
      .filter((pt) => pt && (Array.isArray(pt) || typeof pt === 'object'))
      .map((pt) => ({
        x: clampCoord(Array.isArray(pt) ? pt[0] : pt.x),
        y: clampCoord(Array.isArray(pt) ? pt[1] : pt.y),
      }))
      .slice(0, 180);
    if (points.length < 2) return null;
    const color = /^#[0-9a-fA-F]{6}$/.test(String(raw.color || '')) ? String(raw.color) : '#c8f36b';
    const item = { id, kind: 'arrow', points, color, level };
    const roleRaw = String(raw.role || '').trim().toLowerCase();
    if (STRAT_CLUB_ROLES.includes(roleRaw)) item.role = roleRaw;
    if (STRAT_TIMING_PHASES.includes(raw.phase)) item.phase = raw.phase;
    if (raw.offset_sec !== undefined && Number.isFinite(Number(raw.offset_sec))) {
      item.offset_sec = Math.max(0, Math.min(120, Math.round(Number(raw.offset_sec) * 10) / 10));
    }
    return attachV2StepMeta(item, raw);
  }

  if (kind === 'smoke' || kind === 'flash' || kind === 'molotov' || kind === 'he') {
    const item = {
      id,
      kind,
      x: clampCoord(raw.x),
      y: clampCoord(raw.y),
      level,
    };
    if (raw.radius !== undefined && Number.isFinite(Number(raw.radius))) {
      item.radius = Math.max(6, Math.min(120, Math.round(Number(raw.radius) * 100) / 100));
    }
    const roleRaw = String(raw.role || '').trim().toLowerCase();
    if (STRAT_CLUB_ROLES.includes(roleRaw)) item.role = roleRaw;
    if (STRAT_TIMING_PHASES.includes(raw.phase)) item.phase = raw.phase;
    if (raw.offset_sec !== undefined && Number.isFinite(Number(raw.offset_sec))) {
      item.offset_sec = Math.max(0, Math.min(120, Math.round(Number(raw.offset_sec) * 10) / 10));
    }
    if (typeof raw.label === 'string') {
      const lbl = cleanCoachDiagramText(raw.label, 40);
      if (lbl) item.label = lbl;
    }
    return attachV2StepMeta(item, raw);
  }

  if (kind === 'token') {
    const rawSideStr = typeof raw.side === 'string' ? raw.side.trim().toUpperCase() : '';
    const explicitSide = rawSideStr === 'CT' || rawSideStr === 'T' ? rawSideStr : null;
    const rawLabelClean = cleanCoachDiagramText(raw.label || '', 28);
    const rawLabel = rawLabelClean.toUpperCase();
    const prefixSide = /^CT(?:[1-5]|\b)/i.test(rawLabelClean)
      ? 'CT'
      : (/^T(?:[1-5]|\b)/i.test(rawLabelClean) ? 'T' : null);
    let label = '';
    if (STRAT_TOKEN_ROSTER.includes(rawLabel) && (!explicitSide || rawLabel.startsWith(explicitSide))) {
      label = rawLabel;
    } else if (explicitSide) {
      label = `${explicitSide}1`;
    } else if (prefixSide) {
      label = `${prefixSide}1`;
    } else {
      label = 'T1';
    }
    const side = explicitSide || prefixSide || (label.startsWith('CT') ? 'CT' : 'T');
    const roleRaw = String(raw.role || '').trim().toLowerCase();
    const item = {
      id,
      kind: 'token',
      label,
      side,
      x: clampCoord(raw.x),
      y: clampCoord(raw.y),
      level,
    };
    if (STRAT_CLUB_ROLES.includes(roleRaw)) item.role = roleRaw;
    if (raw.yaw_deg !== undefined && raw.yaw_deg !== null && raw.yaw_deg !== '' && Number.isFinite(Number(raw.yaw_deg))) {
      item.yaw_deg = Math.max(-360, Math.min(360, Math.round(Number(raw.yaw_deg) * 10) / 10));
    }
    if (typeof raw.player_label === 'string') {
      const pLbl = cleanCoachDiagramText(raw.player_label, 24);
      if (pLbl) item.player_label = pLbl;
    } else if (typeof raw.display_name === 'string' && raw.display_name.trim()) {
      const dLbl = cleanCoachDiagramText(raw.display_name, 24);
      if (dLbl) item.player_label = dLbl;
    } else if (rawLabelClean && !STRAT_TOKEN_ROSTER.includes(rawLabel)) {
      item.player_label = rawLabelClean.slice(0, 24);
    }
    if (typeof raw.actor_id === 'string' && raw.actor_id.trim()) {
      item.actor_id = cleanCoachDiagramText(raw.actor_id, 64);
    }
    if (typeof raw.display_name === 'string' && raw.display_name.trim()) {
      item.display_name = cleanCoachDiagramText(raw.display_name, 32);
    }
    if (typeof raw.role_tag === 'string' && raw.role_tag.trim()) {
      item.role_tag = cleanCoachDiagramText(raw.role_tag, 32);
    }
    if (typeof raw.is_bomb_carrier === 'boolean') {
      item.is_bomb_carrier = raw.is_bomb_carrier;
    }
    return attachV2StepMeta(item, raw);
  }

  if (kind === 'text') {
    const text = String(raw.text || '').trim().slice(0, 48);
    if (!text) return null;
    const color = /^#[0-9a-fA-F]{6}$/.test(String(raw.color || '')) ? String(raw.color) : '#edf2f5';
    return attachV2StepMeta({
      id,
      kind: 'text',
      text,
      color,
      x: clampCoord(raw.x),
      y: clampCoord(raw.y),
      level,
    }, raw);
  }

  return null;
}

export function normalizeStratSourceContext(raw) {
  return normalizeSourceContextV2(raw);
}

export function normalizeStratDocument(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const isV2 = src.schema_version === STRAT_SCHEMA_V2_VERSION && src.layers && typeof src.layers === 'object';
  const slug = normalizeMapSlug(src.slug || src.map || 'mirage', { fallback: 'mirage' });
  const multiLevel = isMultiLevelStratMap(slug);
  const level = multiLevel && src.level === 'lower' ? 'lower' : 'upper';
  const sideRaw = String(src.side || 'T').trim().toUpperCase();
  const side = sideRaw === 'CT' ? 'CT' : 'T';

  const rawItems = isV2 ? (Array.isArray(src.layers.suggested) ? src.layers.suggested : []) : (Array.isArray(src.items) ? src.items : []);
  const rawBefore = isV2 ? (Array.isArray(src.layers.actual) ? src.layers.actual : []) : (Array.isArray(src.beforeItems) ? src.beforeItems : []);
  const rawUtility = isV2 ? (Array.isArray(src.layers.utility) ? src.layers.utility : []) : (Array.isArray(src.utilityItems) ? src.utilityItems : []);
  const rawSightlines = isV2 ? (Array.isArray(src.layers.sightlines) ? src.layers.sightlines : []) : (Array.isArray(src.sightlineItems) ? src.sightlineItems : []);
  const rawTiming = isV2 ? (Array.isArray(src.layers.timing) ? src.layers.timing : []) : (Array.isArray(src.timingItems) ? src.timingItems : []);

  const items = rawItems
    .map((it) => (it?.kind === 'bomb' ? sanitizeV2BaseElement(it, { multiLevel }) : sanitizeStratItem(it)))
    .filter(Boolean)
    .slice(0, STRAT_LIMITS.maxSuggestedItems);
  const beforeItems = rawBefore
    .map((it) => (it?.kind === 'bomb' ? sanitizeV2BaseElement(it, { multiLevel }) : sanitizeStratItem(it)))
    .filter(Boolean)
    .slice(0, STRAT_LIMITS.maxActualItems);
  const utilityItems = rawUtility
    .map((it) => sanitizeUtilityVectorItem(it, { multiLevel }))
    .filter(Boolean)
    .slice(0, STRAT_LIMITS.maxUtilityVectors);
  const sightlineItems = rawSightlines
    .map((it) => sanitizeSightlineConeItem(it, { multiLevel }))
    .filter(Boolean)
    .slice(0, STRAT_LIMITS.maxSightlines);
  const timingItems = rawTiming
    .map((it) => sanitizeTimingMarkerItem(it, { multiLevel }))
    .filter(Boolean)
    .slice(0, STRAT_LIMITS.maxTimingMarkers);

  const rawCompareMode = String((isV2 ? src.compare_mode : src.compareMode) || '').trim().toLowerCase();
  const compareMode = beforeItems.length
    ? (STRAT_COMPARE_MODES.includes(rawCompareMode) ? rawCompareMode : 'overlay')
    : '';
  const sourceContext = normalizeStratSourceContext(
    isV2 ? (src.source_context ?? src.sourceContext) : (src.sourceContext ?? src.source_context)
  );
  const isCoachDraft = Boolean(isV2 ? src.is_coach_draft : src.isCoachDraft);

  const isClubScope = src.scope === 'club' || src.source === 'club';
  const groundingReport = sanitizeBoardGroundingReport(src.grounding_report ?? src.groundingReport);
  const coachingSummary = sanitizeCoachingSummaryV2(src.coaching_summary ?? src.coachingSummary);
  const rawLayerVis = src.layer_visibility ?? src.layerVisibility;
  const layerVisibility =
    rawLayerVis && typeof rawLayerVis === 'object' && !Array.isArray(rawLayerVis) && !hasForbiddenStratKey(rawLayerVis)
      ? normalizeLayerVisibility(rawLayerVis)
      : null;
  const rawAiPatchStatus = typeof (src.ai_patch_status ?? src.aiPatchStatus) === 'string'
    ? String(src.ai_patch_status ?? src.aiPatchStatus).trim().toLowerCase()
    : '';
  const aiPatchStatus = ['applied', 'partial', 'rejected', 'unavailable'].includes(rawAiPatchStatus)
    ? rawAiPatchStatus
    : '';
  const rawStrategyChoice = typeof (src.strategy_choice ?? src.strategyChoice) === 'string'
    ? String(src.strategy_choice ?? src.strategyChoice).trim().toLowerCase()
    : '';
  const strategyChoice = ['prevent_victim_death', 'improve_trader_path', 'combined_friendly_fix', 'general_friendly_fix'].includes(rawStrategyChoice)
    ? rawStrategyChoice
    : '';
  const unavailableReason = cleanCoachDiagramText(src.unavailable_reason ?? src.unavailableReason ?? '', 64);
  const unavailableMessage = cleanCoachDiagramText(src.unavailable_message ?? src.unavailableMessage ?? '', 240);

  return {
    schemaVersion: 1,
    ...(isClubScope ? { scope: 'club', source: 'club' } : {}),
    id: String(src.id || makeItemId('strat')).slice(0, 80),
    title: String(src.title || '').replace(/[<>]/g, '').trim().slice(0, 100),
    slug,
    map: `de_${slug}`,
    level,
    side,
    items,
    ...(beforeItems.length ? { beforeItems } : {}),
    ...(utilityItems.length ? { utilityItems } : {}),
    ...(sightlineItems.length ? { sightlineItems } : {}),
    ...(timingItems.length ? { timingItems } : {}),
    ...(compareMode ? { compareMode } : {}),
    ...(layerVisibility ? { layer_visibility: layerVisibility } : {}),
    ...(sourceContext ? { sourceContext } : {}),
    ...(isCoachDraft ? { isCoachDraft: true } : {}),
    ...(aiPatchStatus ? { ai_patch_status: aiPatchStatus } : {}),
    ...(strategyChoice ? { strategy_choice: strategyChoice } : {}),
    ...(unavailableReason ? { unavailable_reason: unavailableReason } : {}),
    ...(unavailableMessage ? { unavailable_message: unavailableMessage } : {}),
    ...(coachingSummary ? { coaching_summary: coachingSummary } : {}),
    ...(groundingReport ? { grounding_report: groundingReport } : {}),
    notes: String(src.notes || '').replace(/[<>]/g, '').trim().slice(0, 600),
    updatedAt: String(src.updatedAt || new Date().toISOString()),
  };
}

function parseStrictAiRadarCoord(raw) {
  if (raw === null || raw === undefined || raw === '' || typeof raw === 'boolean') return null;
  if (typeof raw !== 'number' && typeof raw !== 'string') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < STRAT_CANVAS_MIN || n > STRAT_CANVAS_SIZE) return null;
  return Math.round(n * 10) / 10;
}

function keepTextLabelInsideCanvas(val) {
  return Math.max(8, Math.min(STRAT_CANVAS_SIZE - 8, Math.round(val * 10) / 10));
}

function sanitizeBoardGroundingReport(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || hasForbiddenStratKey(raw)) return null;
  const rejectedRaw = Array.isArray(raw.rejected) ? raw.rejected : [];
  const rejected = [];
  for (let i = 0; i < rejectedRaw.length && rejected.length < 60; i += 1) {
    const r = rejectedRaw[i];
    if (!r || typeof r !== 'object' || Array.isArray(r)) continue;
    const errorCode =
      cleanCoachDiagramText(r.errorCode || r.code || 'OUT_OF_MAP_BOUNDS', 48)
        .toUpperCase()
        .replace(/[^A-Z0-9_]/g, '') || 'OUT_OF_MAP_BOUNDS';
    const layerClean = r.layer ? cleanCoachDiagramText(r.layer, 16) : '';
    const labelClean = r.label ? cleanCoachDiagramText(r.label, 28) : '';
    rejected.push({
      ...(Number.isInteger(r.index) && r.index >= 0 ? { index: r.index } : {}),
      ...(layerClean ? { layer: layerClean } : {}),
      type: cleanCoachDiagramText(r.type || 'unknown', 32) || 'unknown',
      errorCode,
      reason: cleanCoachDiagramText(r.reason || 'Coordinates out of [0..1024] bounds', 140),
      ...(labelClean ? { label: labelClean } : {}),
    });
  }
  const rejectedCountRaw = Number(raw.rejected_count);
  const rejectedCount = Number.isInteger(rejectedCountRaw) && rejectedCountRaw >= 0
    ? rejectedCountRaw
    : rejected.length;
  const warnings = Array.isArray(raw.warnings)
    ? raw.warnings.map((w) => cleanCoachDiagramText(w, 48)).filter(Boolean).slice(0, 8)
    : [];
  const out = {
    rejected_count: rejectedCount,
    rejected,
    ...(warnings.length ? { warnings } : {}),
  };
  if (Number.isInteger(raw.snapped_count) && raw.snapped_count >= 0) out.snapped_count = raw.snapped_count;
  if (Number.isInteger(raw.astar_routed_count) && raw.astar_routed_count >= 0) out.astar_routed_count = raw.astar_routed_count;
  if (Array.isArray(raw.snappedItems)) out.snappedItems = raw.snappedItems.slice(0, 32);
  return out;
}

function cleanCoachDiagramText(raw, maxLen = 100) {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

let pendingBoardDraft = null;

/**
 * In-memory RAM handoff (zero browser storage) for opening an AI-proposed
 * strat diagram inside the active Strat Board editor without auto-saving.
 */
export function setPendingStratBoardDraft(rawDoc, { target = 'personal' } = {}) {
  if (!rawDoc || typeof rawDoc !== 'object' || Array.isArray(rawDoc) || hasForbiddenStratKey(rawDoc)) {
    pendingBoardDraft = null;
    return null;
  }
  const normalizedTarget = target === 'club_lobby' ? 'club_lobby' : 'personal';
  const doc = cloneStratDocSnapshot(rawDoc);
  pendingBoardDraft = {
    doc,
    target: normalizedTarget,
    createdAt: Date.now(),
  };
  return cloneStratDocSnapshot(doc);
}

export function consumePendingStratBoardDraft(expectedTarget = 'personal') {
  if (!pendingBoardDraft) return null;
  const want = expectedTarget === 'club_lobby' ? 'club_lobby' : 'personal';
  if (pendingBoardDraft.target !== want) return null;
  const out = cloneStratDocSnapshot(pendingBoardDraft.doc);
  pendingBoardDraft = null;
  return out;
}

export function clearPendingStratBoardDraft() {
  pendingBoardDraft = null;
}

function parseExplicitStratLevel(raw) {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return s === 'lower' || s === 'upper' ? s : null;
}

function resolveMajorityStratElementLevel(elements = []) {
  if (!Array.isArray(elements) || !elements.length) return null;
  let upperCount = 0;
  let lowerCount = 0;
  for (const el of elements) {
    if (!el || typeof el !== 'object') continue;
    const lvl = parseExplicitStratLevel(el.level);
    if (lvl === 'lower') lowerCount += 1;
    else if (lvl === 'upper') upperCount += 1;
  }
  if (lowerCount > upperCount) return 'lower';
  if (upperCount > 0) return 'upper';
  return null;
}

function convertStratElementsToItems(
  rawElements,
  {
    side = 'T',
    idPrefix = 'ai',
    layer = 'after',
    defaultLevel = 'upper',
    multiLevel = true,
    rejected = null,
    utilityOut = null,
    sightlinesOut = null,
  } = {}
) {
  const list = Array.isArray(rawElements) ? rawElements : [];
  const items = [];
  const usedSideSlots = new Set();
  const isBefore = layer === 'before';
  const defaultArrowColor = isBefore ? '#fb7185' : (side === 'CT' ? '#38bdf8' : '#c8f36b');
  const defaultLabelColor = isBefore ? '#fecdd3' : '#edf2f5';
  const safeElId = cleanCoachDiagramText(idPrefix || 'ai', 20).replace(/[^a-zA-Z0-9_-]/g, '') || 'ai';
  const layerTag = isBefore ? 'bef' : 'aft';
  const fallbackLevel = multiLevel && defaultLevel === 'lower' ? 'lower' : 'upper';

  const pushRejected = (index, elType, reason, rawLabel = '', errorCode = 'OUT_OF_MAP_BOUNDS') => {
    if (!Array.isArray(rejected)) return;
    const cleanLbl = cleanCoachDiagramText(rawLabel || '', 24);
    rejected.push({
      index,
      layer,
      type: String(elType || 'unknown').slice(0, 32) || 'unknown',
      errorCode,
      reason,
      ...(cleanLbl ? { label: cleanLbl } : {}),
    });
  };

  const pickNextToken = (preferSide) => {
    const pfx = preferSide === 'CT' ? 'CT' : 'T';
    for (let n = 1; n <= 5; n += 1) {
      const candidate = `${pfx}${n}`;
      if (!usedSideSlots.has(candidate)) {
        usedSideSlots.add(candidate);
        return candidate;
      }
    }
    return `${pfx}1`;
  };

  for (let i = 0; i < list.length && items.length < 60; i += 1) {
    const el = list[i];
    if (!el || typeof el !== 'object') continue;
    const type = String(el.type || el.kind || '').trim().toLowerCase();
    const elLevel = multiLevel
      ? (parseExplicitStratLevel(el.level) || fallbackLevel)
      : 'upper';

    if (type === 'utility_vector') {
      const rawOrigin = el.origin && typeof el.origin === 'object' ? el.origin : el;
      const rawLanding = el.landing && typeof el.landing === 'object'
        ? el.landing
        : { x: el.x2, y: el.y2 };
      const ox = parseStrictAiRadarCoord(rawOrigin.x);
      const oy = parseStrictAiRadarCoord(rawOrigin.y);
      const lx = parseStrictAiRadarCoord(rawLanding.x);
      const ly = parseStrictAiRadarCoord(rawLanding.y);
      if (ox === null || oy === null || lx === null || ly === null) {
        pushRejected(
          i,
          'utility_vector',
          'Utility vector origin and landing must be finite numbers within [0..1024]',
          el.label
        );
        continue;
      }
      if (Math.hypot(lx - ox, ly - oy) < 4) continue;
      if (Array.isArray(utilityOut)) {
        const grenadeRaw = String(el.grenade || 'smoke').trim().toLowerCase();
        const grenade = ['smoke', 'flash', 'molotov', 'he', 'decoy'].includes(grenadeRaw)
          ? grenadeRaw
          : 'smoke';
        const cleanLbl = cleanCoachDiagramText(el.label || '', 36);
        const uId = isBefore
          ? (isBeforeUtilityItem({ id: el.id }) ? String(el.id).slice(0, 64) : `act_uvec_${safeElId}_${i + 1}`)
          : `${safeElId}_${layerTag}_uvec_${i + 1}`;
        const vecObj = {
          id: uId,
          kind: 'utility_vector',
          grenade,
          origin: { x: ox, y: oy },
          landing: { x: lx, y: ly },
          level: elLevel,
          ...(Number.isFinite(Number(el.radius)) ? { radius: Math.max(6, Math.min(120, Number(el.radius))) } : {}),
          ...(el.side === 'CT' || el.side === 'T' ? { side: el.side } : {}),
          ...(cleanLbl ? { label: cleanLbl } : {}),
        };
        utilityOut.push(attachV2StepMeta(vecObj, el));
      }
      continue;
    }

    if (type === 'sightline_cone') {
      const rawPos = el.position && typeof el.position === 'object' ? el.position : el;
      const cx = parseStrictAiRadarCoord(rawPos.x);
      const cy = parseStrictAiRadarCoord(rawPos.y);
      if (cx === null || cy === null) {
        pushRejected(
          i,
          'sightline_cone',
          'Sightline cone coordinates x/y must be finite numbers within [0..1024]',
          el.label
        );
        continue;
      }
      if (Array.isArray(sightlinesOut)) {
        const coneId = isBefore
          ? (isBeforeSightlineItem({ id: el.id }) ? String(el.id).slice(0, 64) : `act_fov_${safeElId}_${i + 1}`)
          : `${safeElId}_${layerTag}_fov_${i + 1}`;
        const coneObj = {
          id: coneId,
          kind: 'sightline_cone',
          position: { x: cx, y: cy },
          angle_deg: Number.isFinite(Number(el.angle_deg)) ? Math.max(-360, Math.min(360, Number(el.angle_deg))) : 0,
          fov_deg: Number.isFinite(Number(el.fov_deg)) ? Math.max(5, Math.min(140, Number(el.fov_deg))) : 38,
          length_px: Number.isFinite(Number(el.length_px)) ? Math.max(20, Math.min(420, Number(el.length_px))) : 150,
          opacity: Number.isFinite(Number(el.opacity)) ? Math.max(0.05, Math.min(0.9, Number(el.opacity))) : 0.24,
          level: elLevel,
          ...(el.side === 'CT' || el.side === 'T' ? { side: el.side } : {}),
          ...(/^#[0-9a-fA-F]{6}$/.test(String(el.color || '')) ? { color: String(el.color) } : {}),
          ...(el.label ? { label: cleanCoachDiagramText(el.label, 36) } : {}),
        };
        sightlinesOut.push(attachV2StepMeta(coneObj, el));
      }
      continue;
    }

    const x = parseStrictAiRadarCoord(el.x);
    const y = parseStrictAiRadarCoord(el.y);
    if (x === null || y === null) {
      pushRejected(
        i,
        type || 'element',
        'Coordinates x/y must be finite numbers within [0..1024]',
        el.label
      );
      continue;
    }

    if (type === 'bomb') {
      const bombState = ['carried', 'dropped', 'planted'].includes(String(el.state || '').trim().toLowerCase())
        ? String(el.state).trim().toLowerCase()
        : 'dropped';
      items.push(
        attachV2StepMeta(
          {
            id: `${safeElId}_${layerTag}_bomb_${i + 1}`,
            kind: 'bomb',
            x,
            y,
            state: bombState,
            level: elLevel,
          },
          el
        )
      );
      continue;
    }

    if (type === 'arrow') {
      const x2 = parseStrictAiRadarCoord(el.x2);
      const y2 = parseStrictAiRadarCoord(el.y2);
      if (x2 === null || y2 === null) {
        pushRejected(
          i,
          'arrow',
          'Arrow destination coordinates x2/y2 must be finite numbers within [0..1024]',
          el.label
        );
        continue;
      }
      if (Math.hypot(x2 - x, y2 - y) < 6) continue;
      const explicitColor = /^#[0-9a-fA-F]{6}$/.test(String(el.color || '').trim())
        ? String(el.color).trim()
        : defaultArrowColor;
      items.push(
        attachV2StepMeta(
          {
            id: `${safeElId}_${layerTag}_arr_${i + 1}`,
            kind: 'arrow',
            points: [
              { x, y },
              { x: x2, y: y2 },
            ],
            color: explicitColor,
            level: elLevel,
          },
          el
        )
      );
      const lbl = cleanCoachDiagramText(el.label || '', 24);
      if (lbl) {
        items.push({
          id: `${safeElId}_${layerTag}_lbl_${i + 1}`,
          kind: 'text',
          text: lbl,
          color: defaultLabelColor,
          x: keepTextLabelInsideCanvas((x + x2) / 2),
          y: keepTextLabelInsideCanvas((y + y2) / 2 - 20),
          level: elLevel,
        });
      }
      continue;
    }

    if (type === 'smoke' || type === 'flash' || type === 'molotov' || type === 'he') {
      const utilItem = {
        id: `${safeElId}_${layerTag}_${type}_${i + 1}`,
        kind: type,
        x,
        y,
        level: elLevel,
        ...(Number.isFinite(Number(el.radius)) ? { radius: Math.max(6, Math.min(120, Number(el.radius))) } : {}),
      };
      const lbl = cleanCoachDiagramText(el.label || '', 24);
      if (lbl) utilItem.label = lbl;
      items.push(attachV2StepMeta(utilItem, el));
      if (lbl && !el.hideTextLabel) {
        items.push({
          id: `${safeElId}_${layerTag}_ulbl_${i + 1}`,
          kind: 'text',
          text: lbl,
          color: isBefore ? '#fecdd3' : '#f1f5f9',
          x,
          y: keepTextLabelInsideCanvas(y + 38),
          level: elLevel,
        });
      }
      continue;
    }

    if (type === 'player' || type === 'token') {
      const rawLbl = cleanCoachDiagramText(el.label || el.display_name || '', 28);
      const upperLbl = rawLbl.toUpperCase();
      const explicitSideRaw = typeof el.side === 'string' ? el.side.trim().toUpperCase() : '';
      const explicitSide = explicitSideRaw === 'CT' || explicitSideRaw === 'T' ? explicitSideRaw : null;
      const actorHint = String(el.actor_id || '').trim().toUpperCase();
      const prefixSide = /^CT(?:[1-5]|\b)/i.test(rawLbl) || /^CT[1-5]$/.test(actorHint)
        ? 'CT'
        : (/^T(?:[1-5]|\b)/i.test(rawLbl) || /^T[1-5]$/.test(actorHint) ? 'T' : null);

      const resolvedSide = explicitSide || prefixSide;
      if (!resolvedSide) {
        // Action 8.1.11: Remove silent boardSide fallback that turned enemy CT tokens into T1.
        pushRejected(
          i,
          'token',
          'Token is missing an explicit side (T/CT) and has no T/CT slot prefix; silent fallback to boardSide is disabled.',
          rawLbl,
          'MISSING_TOKEN_SIDE'
        );
        continue;
      }

      let tokenLabel = '';
      let extraText = '';
      if (STRAT_TOKEN_ROSTER.includes(upperLbl) && upperLbl.startsWith(resolvedSide)) {
        tokenLabel = upperLbl;
        usedSideSlots.add(tokenLabel);
      } else if (STRAT_TOKEN_ROSTER.includes(actorHint) && actorHint.startsWith(resolvedSide)) {
        tokenLabel = actorHint;
        usedSideSlots.add(tokenLabel);
        if (rawLbl && !STRAT_TOKEN_ROSTER.includes(upperLbl)) extraText = rawLbl.slice(0, 24);
      } else {
        tokenLabel = pickNextToken(resolvedSide);
        if (rawLbl && !STRAT_TOKEN_ROSTER.includes(upperLbl)) extraText = rawLbl.slice(0, 24);
      }
      const tokenSide = resolvedSide;
      const tokenItem = {
        id: `${safeElId}_${layerTag}_tok_${i + 1}`,
        kind: 'token',
        label: tokenLabel,
        side: tokenSide,
        x,
        y,
        level: elLevel,
      };
      if (el.yaw_deg !== undefined && el.yaw_deg !== null && el.yaw_deg !== '' && Number.isFinite(Number(el.yaw_deg))) {
        tokenItem.yaw_deg = Math.max(-360, Math.min(360, Math.round(Number(el.yaw_deg) * 10) / 10));
      }
      const pLbl = cleanCoachDiagramText(el.player_label || el.display_name || extraText || '', 24);
      if (pLbl) tokenItem.player_label = pLbl;
      if (typeof el.actor_id === 'string' && el.actor_id.trim()) {
        tokenItem.actor_id = cleanCoachDiagramText(el.actor_id, 64);
      }
      if (typeof el.display_name === 'string' && el.display_name.trim()) {
        tokenItem.display_name = cleanCoachDiagramText(el.display_name, 32);
      }
      if (typeof el.role_tag === 'string' && el.role_tag.trim()) {
        tokenItem.role_tag = cleanCoachDiagramText(el.role_tag, 32);
      }
      if (typeof el.is_bomb_carrier === 'boolean') tokenItem.is_bomb_carrier = el.is_bomb_carrier;
      items.push(attachV2StepMeta(tokenItem, el));
      if (extraText && !el.player_label && !el.display_name) {
        items.push({
          id: `${safeElId}_${layerTag}_plbl_${i + 1}`,
          kind: 'text',
          text: extraText,
          color: defaultLabelColor,
          x,
          y: keepTextLabelInsideCanvas(y + 30),
          level: elLevel,
        });
      }
    }
  }

  return items;
}

/**
 * Deterministically converts a validated `draw_strat_diagram` tool call payload
 * into a calibrated 1024x1024 strat-board.js document compatible with both
 * renderStratBoardSvgMarkup / mountStratBoard and CS2 Data/strats.json.
 */
export function convertCoachStratDiagramToBoardDoc(args = {}, opts = {}) {
  const src = args && typeof args === 'object' ? args : {};
  const slug = normalizeMapSlug(src.mapSlug || src.slug || src.map || 'mirage', { fallback: 'mirage' });
  const multiLevel = isMultiLevelStratMap(slug);
  const sideRaw = String(src.side || opts.sideFallback || 'T').trim().toUpperCase();
  const side = sideRaw === 'CT' ? 'CT' : 'T';
  const title = cleanCoachDiagramText(src.title || '', 100) || `${formatMapLabel(slug)} ${side} Execute`;
  const notes = cleanCoachDiagramText(src.notes || '', 600);
  const idPrefix = opts.idPrefix || 'ai';

  const beforeRaw = Array.isArray(src.beforeElements)
    ? src.beforeElements
    : Array.isArray(src.actualElements)
      ? src.actualElements
      : [];
  const srcContextLevel = parseExplicitStratLevel(
    src.sourceContext?.level ??
      src.source_context?.level ??
      opts.sourceContext?.level ??
      opts.source_context?.level
  );
  const majorityElLevel = resolveMajorityStratElementLevel([
    ...(Array.isArray(src.elements) ? src.elements : []),
    ...beforeRaw,
  ]);
  const docLevel = multiLevel
    ? (parseExplicitStratLevel(opts.level) ||
      parseExplicitStratLevel(src.level) ||
      srcContextLevel ||
      majorityElLevel ||
      'upper')
    : 'upper';

  const rejected = [];
  const utilityOut = [];
  const sightlinesOut = [];

  const items = convertStratElementsToItems(src.elements, {
    side,
    idPrefix,
    layer: 'after',
    defaultLevel: docLevel,
    multiLevel,
    rejected,
    utilityOut,
    sightlinesOut,
  });
  const beforeItems = beforeRaw.length
    ? convertStratElementsToItems(beforeRaw, {
        side,
        idPrefix,
        layer: 'before',
        defaultLevel: docLevel,
        multiLevel,
        rejected,
        utilityOut,
        sightlinesOut,
      })
    : [];

  const rawUtilityList = Array.isArray(src.utilityItems)
    ? src.utilityItems
    : Array.isArray(src.utility)
      ? src.utility
      : [];
  for (let i = 0; i < rawUtilityList.length && utilityOut.length < STRAT_LIMITS.maxUtilityVectors; i += 1) {
    const u = rawUtilityList[i];
    if (!u || typeof u !== 'object') continue;
    const ox = parseStrictAiRadarCoord(u.origin?.x ?? u.x);
    const oy = parseStrictAiRadarCoord(u.origin?.y ?? u.y);
    const lx = parseStrictAiRadarCoord(u.landing?.x ?? u.x2);
    const ly = parseStrictAiRadarCoord(u.landing?.y ?? u.y2);
    if (ox === null || oy === null || lx === null || ly === null) {
      const cleanLbl = cleanCoachDiagramText(u.label || '', 24);
      rejected.push({
        index: i,
        layer: 'utility',
        type: 'utility_vector',
        errorCode: 'OUT_OF_MAP_BOUNDS',
        reason: 'Utility vector origin and landing must be finite numbers within [0..1024]',
        ...(cleanLbl ? { label: cleanLbl } : {}),
      });
      continue;
    }
    utilityOut.push({
      ...u,
      level: multiLevel ? (parseExplicitStratLevel(u.level) || docLevel) : 'upper',
      origin: { x: ox, y: oy },
      landing: { x: lx, y: ly },
    });
  }

  const rawSightlineList = Array.isArray(src.sightlineItems)
    ? src.sightlineItems
    : Array.isArray(src.sightlines)
      ? src.sightlines
      : [];
  for (let i = 0; i < rawSightlineList.length && sightlinesOut.length < STRAT_LIMITS.maxSightlines; i += 1) {
    const s = rawSightlineList[i];
    if (!s || typeof s !== 'object') continue;
    const sx = parseStrictAiRadarCoord(s.position?.x ?? s.x);
    const sy = parseStrictAiRadarCoord(s.position?.y ?? s.y);
    if (sx === null || sy === null) {
      rejected.push({
        index: i,
        layer: 'sightlines',
        type: 'sightline_cone',
        errorCode: 'OUT_OF_MAP_BOUNDS',
        reason: 'Sightline cone position must be finite numbers within [0..1024]',
      });
      continue;
    }
    sightlinesOut.push({
      ...s,
      level: multiLevel ? (parseExplicitStratLevel(s.level) || docLevel) : 'upper',
      position: { x: sx, y: sy },
    });
  }

  const sourceContext = normalizeStratSourceContext(opts.sourceContext || src.sourceContext);
  const requestedCompareMode = String(opts.compareMode || src.compareMode || '').trim().toLowerCase();
  const compareMode = beforeItems.length
    ? (STRAT_COMPARE_MODES.includes(requestedCompareMode) ? requestedCompareMode : 'overlay')
    : undefined;

  const baseGrounding = sanitizeBoardGroundingReport(src.grounding_report) || {
    rejected_count: 0,
    rejected: [],
    warnings: [],
  };
  const mergedRejected = [...(baseGrounding.rejected || []), ...rejected].slice(0, 60);
  const mergedWarnings = [...(baseGrounding.warnings || [])];
  for (const r of rejected) {
    const code = typeof r?.errorCode === 'string' && r.errorCode.trim() ? r.errorCode.trim() : 'OUT_OF_MAP_BOUNDS';
    if (!mergedWarnings.includes(code)) mergedWarnings.push(code);
  }
  const groundingReport = {
    ...baseGrounding,
    rejected_count: mergedRejected.length,
    rejected: mergedRejected,
    warnings: mergedWarnings.slice(0, 8),
  };

  return normalizeStratDocument({
    id: opts.docId ? String(opts.docId).slice(0, 80) : makeItemId('strat_ai'),
    title,
    slug,
    map: `de_${slug}`,
    level: docLevel,
    side,
    items,
    ...(beforeItems.length ? { beforeItems, compareMode } : {}),
    ...(utilityOut.length ? { utilityItems: utilityOut } : {}),
    ...(sightlinesOut.length ? { sightlineItems: sightlinesOut } : {}),
    ...(sourceContext ? { sourceContext } : {}),
    ...(opts.isCoachDraft || src.isCoachDraft ? { isCoachDraft: true } : {}),
    grounding_report: groundingReport,
    notes,
  });
}

function cloneStratItemsSnapshot(list = []) {
  return (Array.isArray(list) ? list : []).map((it) =>
    it.kind === 'arrow'
      ? { ...it, points: it.points.map((p) => ({ x: p.x, y: p.y })) }
      : { ...it }
  );
}

export function cloneStratDocSnapshot(doc) {
  const norm = normalizeStratDocument(doc);
  return {
    ...norm,
    items: cloneStratItemsSnapshot(norm.items),
    ...(Array.isArray(norm.beforeItems) && norm.beforeItems.length
      ? { beforeItems: cloneStratItemsSnapshot(norm.beforeItems) }
      : {}),
    ...(Array.isArray(norm.utilityItems) && norm.utilityItems.length
      ? { utilityItems: norm.utilityItems.map((u) => ({ ...u, origin: { ...u.origin }, landing: { ...u.landing } })) }
      : {}),
    ...(Array.isArray(norm.sightlineItems) && norm.sightlineItems.length
      ? { sightlineItems: norm.sightlineItems.map((s) => ({ ...s, position: { ...s.position } })) }
      : {}),
    ...(Array.isArray(norm.timingItems) && norm.timingItems.length
      ? { timingItems: norm.timingItems.map((tm) => ({ ...tm, position: { ...tm.position } })) }
      : {}),
    ...(norm.layer_visibility ? { layer_visibility: normalizeLayerVisibility(norm.layer_visibility) } : {}),
    ...(norm.sourceContext ? { sourceContext: { ...norm.sourceContext } } : {}),
    ...(norm.coaching_summary ? { coaching_summary: sanitizeCoachingSummaryV2(norm.coaching_summary) } : {}),
    ...(norm.grounding_report ? { grounding_report: sanitizeBoardGroundingReport(norm.grounding_report) } : {}),
  };
}

export function simplifyStrokePoints(points = [], minStepPx = 10) {
  if (!Array.isArray(points) || points.length <= 2) return points || [];
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = out[out.length - 1];
    const cur = points[i];
    if (Math.hypot(cur.x - prev.x, cur.y - prev.y) >= minStepPx) {
      out.push(cur);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

export function createStratHistoryController(initialDoc = {}) {
  let current = cloneStratDocSnapshot(initialDoc);
  const past = [];
  const future = [];

  const get = () => cloneStratDocSnapshot(current);
  const canUndo = () => past.length > 0;
  const canRedo = () => future.length > 0;

  const commit = (updater) => {
    const nextRaw = typeof updater === 'function' ? updater(cloneStratDocSnapshot(current)) : updater;
    const next = cloneStratDocSnapshot(nextRaw);
    past.push(cloneStratDocSnapshot(current));
    if (past.length > STRAT_MAX_HISTORY) past.shift();
    future.length = 0;
    current = next;
    return get();
  };

  const replaceWithoutHistory = (updater) => {
    const nextRaw = typeof updater === 'function' ? updater(cloneStratDocSnapshot(current)) : updater;
    current = cloneStratDocSnapshot(nextRaw);
    return get();
  };

  const undo = () => {
    if (!past.length) return get();
    future.push(cloneStratDocSnapshot(current));
    current = past.pop();
    return get();
  };

  const redo = () => {
    if (!future.length) return get();
    past.push(cloneStratDocSnapshot(current));
    current = future.pop();
    return get();
  };

  const clear = () =>
    commit({
      ...current,
      items: [],
      beforeItems: [],
      utilityItems: [],
      sightlineItems: [],
      timingItems: [],
      compareMode: undefined,
      sourceContext: undefined,
      isCoachDraft: false,
      notes: '',
    });

  return {
    get,
    commit,
    replaceWithoutHistory,
    undo,
    redo,
    clear,
    canUndo,
    canRedo,
    stats: () => ({ past: past.length, future: future.length }),
  };
}

function pointToSegmentDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 0.0001) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function findStratItemAtPoint(items = [], px, py, levelFilter = 'upper', hitRadius = 26) {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const it = items[i];
    if (!it || (it.level && it.level !== levelFilter)) continue;
    if (it.kind === 'arrow') {
      const pts = it.points || [];
      for (let j = 0; j < pts.length - 1; j += 1) {
        if (pointToSegmentDist(px, py, pts[j].x, pts[j].y, pts[j + 1].x, pts[j + 1].y) <= hitRadius) {
          return it;
        }
      }
    } else if (it.kind === 'text') {
      if (Math.abs(px - it.x) <= Math.max(46, String(it.text || '').length * 5.2) && Math.abs(py - it.y) <= 22) {
        return it;
      }
    } else {
      if (Math.hypot(px - it.x, py - it.y) <= Math.max(hitRadius, 24)) {
        return it;
      }
    }
  }
  return null;
}

export function computeArrowHeadPolygon(pts = [], headLen = 19, headSpreadDeg = 27) {
  if (!Array.isArray(pts) || pts.length < 2) return null;
  const end = pts[pts.length - 1];
  let anchor = pts[pts.length - 2];
  for (let i = pts.length - 2; i >= 0; i -= 1) {
    const candidate = pts[i];
    if (Math.hypot(end.x - candidate.x, end.y - candidate.y) >= 8) {
      anchor = candidate;
      break;
    }
  }
  const angle = Math.atan2(end.y - anchor.y, end.x - anchor.x);
  const spread = (headSpreadDeg * Math.PI) / 180;
  const left = {
    x: end.x - headLen * Math.cos(angle - spread),
    y: end.y - headLen * Math.sin(angle - spread),
  };
  const right = {
    x: end.x - headLen * Math.cos(angle + spread),
    y: end.y - headLen * Math.sin(angle + spread),
  };
  return { tip: end, left, right };
}

export function resolveTokenRoleVisualMeta(it = {}) {
  const rt = typeof it?.role_tag === 'string' ? it.role_tag.trim().toLowerCase() : '';
  if (rt === 'victim') {
    return { roleTag: 'victim', glyph: '✕', isReticle: false, ringAccent: '#f43f5e' };
  }
  if (rt === 'killer') {
    return { roleTag: 'killer', glyph: '⌖', isReticle: true, ringAccent: '#ef4444' };
  }
  if (rt === 'trade_candidate') {
    return { roleTag: 'trade_candidate', glyph: 'TR', isReticle: false, ringAccent: '#22c55e' };
  }
  if (rt === 'focus') {
    return { roleTag: 'focus', glyph: '★', isReticle: false, ringAccent: '#c8f36b' };
  }
  if (rt === 'involved_ally') {
    const slot = String(it?.label || 'AL').trim().slice(0, 3);
    return { roleTag: 'involved_ally', glyph: slot || 'AL', isReticle: false, ringAccent: null };
  }
  if (rt === 'involved_enemy') {
    const slot = String(it?.label || 'EN').trim().slice(0, 3);
    return { roleTag: 'involved_enemy', glyph: slot || 'EN', isReticle: false, ringAccent: null };
  }
  return { roleTag: '', glyph: String(it?.label || '').trim().slice(0, 4), isReticle: false, ringAccent: null };
}

export function resolveTokenDisplayNameText(it = {}, maxLen = 15) {
  const raw = String(it?.display_name || it?.player_label || '').replace(/[<>]/g, '').trim();
  if (!raw || /^(?:CT|T)[1-5]$/i.test(raw)) return '';
  if (raw.length <= maxLen) return raw;
  return `${raw.slice(0, Math.max(4, maxLen - 1)).trim()}…`;
}

export function isStratItemLockedInAfter(it, boardSide = '') {
  if (!it || typeof it !== 'object') return false;
  if (it.locked === true) return true;
  if (it.patch_source === 'frozen_before') {
    const rt = String(it.role_tag || '').toLowerCase();
    if (rt === 'killer' || rt === 'involved_enemy') return true;
    const itemSide = String(it.side || '').toUpperCase();
    if (boardSide && (itemSide === 'CT' || itemSide === 'T') && itemSide !== String(boardSide).toUpperCase()) {
      return true;
    }
    if (['smoke', 'flash', 'molotov', 'he', 'bomb', 'utility_vector'].includes(String(it.kind || ''))) {
      return true;
    }
  }
  return false;
}

export function renderStratBoardSvgMarkup(doc, opts = {}) {
  const norm = normalizeStratDocument(doc);
  const levelFilter = norm.level || 'upper';
  const bgUrl = resolveStratRadarBgUrl(norm.slug, levelFilter);
  const previewUrl = resolveStratRadarPreviewUrl(norm.slug, levelFilter);
  const draftArrow = opts.draftArrow && Array.isArray(opts.draftArrow.points) && opts.draftArrow.points.length >= 2
    ? opts.draftArrow
    : null;
  const selectedItemId = String(opts.selectedItemId || '');
  const hlStepRaw = Number(opts.highlightedStepOrder);
  const hlStepOrder = Number.isInteger(hlStepRaw) && hlStepRaw >= 1 && hlStepRaw <= 10 ? hlStepRaw : null;
  const hlIdSet = new Set(Array.isArray(opts.highlightedItemIds) ? opts.highlightedItemIds.map(String).filter(Boolean) : []);
  const isItemHl = (it) => {
    if (!it || typeof it !== 'object') return false;
    if (hlStepOrder !== null && Number(it.step_order) === hlStepOrder) return true;
    if (it.id && hlIdSet.has(String(it.id))) return true;
    return false;
  };
  const hasBefore = Array.isArray(norm.beforeItems) && norm.beforeItems.length > 0;
  const rawMode = String(opts.compareMode || norm.compareMode || '').trim().toLowerCase();
  const compareMode = hasBefore
    ? (STRAT_COMPARE_MODES.includes(rawMode) ? rawMode : 'overlay')
    : 'after';
  const visibleBefore = hasBefore && compareMode !== 'after'
    ? norm.beforeItems.filter((it) => !it.level || it.level === levelFilter)
    : [];
  const visibleItems = !hasBefore || compareMode !== 'before'
    ? norm.items.filter((it) => !it.level || it.level === levelFilter)
    : [];

  const renderPhaseBadgeSvg = (phase, offsetSec, x, y) => {
    const lbl = formatPhaseOffsetLabel(phase, offsetSec);
    if (!lbl) return '';
    const col = STRAT_PHASE_BADGE_STYLE[phase]?.color || '#c8f36b';
    const w = Math.max(32, lbl.length * 7.8 + 12);
    return `<g class="cs2-sb-phase-badge" data-sb-phase-badge="${esc(phase || 'custom')}" style="pointer-events:none">
      <rect x="${(x - w / 2).toFixed(1)}" y="${(y - 10).toFixed(1)}" width="${w.toFixed(1)}" height="20" rx="6" fill="rgba(9, 13, 17, 0.92)" stroke="${esc(col)}" stroke-width="1.4"></rect>
      <text x="${x.toFixed(1)}" y="${(y + 3.8).toFixed(1)}" text-anchor="middle" direction="ltr" font-size="10.5" font-weight="800" fill="${esc(col)}">${esc(lbl)}</text>
    </g>`;
  };

  const renderLockBadgeSvg = (cx, cy) => {
    const x = Math.max(10, Math.min(1014, Number(cx) || 0));
    const y = Math.max(10, Math.min(1014, Number(cy) || 0));
    return `<g class="cs2-sb-lock-badge" data-sb-locked="1" style="pointer-events:none">
      <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7.4" fill="rgba(9, 13, 17, 0.95)" stroke="#94a3b8" stroke-width="1.3"></circle>
      <path d="M${(x - 2.3).toFixed(1)},${(y - 0.6).toFixed(1)} v-1.8 a2.3,2.3 0 0 1 4.6,0 v1.8" fill="none" stroke="#e2e8f0" stroke-width="1.3" stroke-linecap="round"></path>
      <rect x="${(x - 3.4).toFixed(1)}" y="${(y - 0.5).toFixed(1)}" width="6.8" height="4.8" rx="1.2" fill="#e2e8f0"></rect>
    </g>`;
  };

  const renderScaledLockBadgeSvg = (cx, cy) => {
    const x = Math.max(10, Math.min(1014, Number(cx) || 0));
    const y = Math.max(10, Math.min(1014, Number(cy) || 0));
    return `<g class="cs2-sb-scale-anchor" style="pointer-events:none;transform-origin:${x.toFixed(1)}px ${y.toFixed(1)}px">${renderLockBadgeSvg(x, y)}</g>`;
  };

  const renderTokenFovOnlySvg = (it, { isBefore = false, fill = '#f59e0b' } = {}) => {
    if (it.yaw_deg === undefined || !Number.isFinite(Number(it.yaw_deg))) return '';
    const rad = (Number(it.yaw_deg) * Math.PI) / 180;
    const fovLen = isBefore ? 70 : 60;
    const halfCone = (27 * Math.PI) / 180;
    const fx1 = it.x + Math.cos(rad - halfCone) * fovLen;
    const fy1 = it.y + Math.sin(rad - halfCone) * fovLen;
    const fx2 = it.x + Math.cos(rad + halfCone) * fovLen;
    const fy2 = it.y + Math.sin(rad + halfCone) * fovLen;
    const conePath = `M${it.x.toFixed(1)},${it.y.toFixed(1)} L${fx1.toFixed(1)},${fy1.toFixed(1)} A${fovLen},${fovLen} 0 0 1 ${fx2.toFixed(1)},${fy2.toFixed(1)} Z`;
    return `<path class="cs2-sb-token-fov" d="${conePath}" fill="${esc(fill)}" fill-opacity="${isBefore ? '0.22' : '0.14'}" stroke="${esc(fill)}" stroke-opacity="${isBefore ? '0.58' : '0.38'}" stroke-width="1.2"${isBefore ? ' stroke-dasharray="4 3"' : ''} style="pointer-events:none"></path>`;
  };

  const renderTokenYawAndBombSvg = (it, { isBefore = false, fill = '#f59e0b' } = {}) => {
    let extras = '';
    if (it.yaw_deg !== undefined && Number.isFinite(Number(it.yaw_deg))) {
      const rad = (Number(it.yaw_deg) * Math.PI) / 180;
      const tipDist = isBefore ? 24 : 25;
      const baseDist = isBefore ? 14 : 15;
      const wing = 0.42;
      const tx = it.x + Math.cos(rad) * tipDist;
      const ty = it.y + Math.sin(rad) * tipDist;
      const lx = it.x + Math.cos(rad - wing) * baseDist;
      const ly = it.y + Math.sin(rad - wing) * baseDist;
      const rx = it.x + Math.cos(rad + wing) * baseDist;
      const ry = it.y + Math.sin(rad + wing) * baseDist;
      extras += `<polygon class="cs2-sb-token-yaw" points="${tx.toFixed(1)},${ty.toFixed(1)} ${lx.toFixed(1)},${ly.toFixed(1)} ${rx.toFixed(1)},${ry.toFixed(1)}" fill="${esc(fill)}" stroke="#090d11" stroke-width="1.6" stroke-linejoin="round" style="pointer-events:none"></polygon>`;
    }
    if (it.is_bomb_carrier) {
      extras += `<g class="cs2-sb-token-c4" style="pointer-events:none">
        <rect x="${(it.x + 6).toFixed(1)}" y="${(it.y + 7).toFixed(1)}" width="17" height="12" rx="3.5" fill="#f59e0b" stroke="#090d11" stroke-width="1.5"></rect>
        <text x="${(it.x + 14.5).toFixed(1)}" y="${(it.y + 15.6).toFixed(1)}" text-anchor="middle" direction="ltr" font-size="7.5" font-weight="900" fill="#090d11">C4</text>
      </g>`;
    }
    return extras;
  };

  const renderTokenRoleInnerSvg = (it, roleMeta, { isBefore = false, ink = '#1b1002' } = {}) => {
    const x = it.x;
    const y = it.y;
    const txtColor = isBefore ? (roleMeta.roleTag === 'victim' ? '#ffe4e6' : roleMeta.roleTag === 'trade_candidate' ? '#dcfce7' : ink) : ink;
    if (roleMeta.isReticle) {
      const reticleStroke = isBefore ? '#fecaca' : '#7f1d1d';
      const innerColor = isBefore ? '#fee2e2' : ink;
      return `<g class="cs2-sb-role-glyph is-killer" data-sb-role-glyph="killer" style="pointer-events:none">
        <circle cx="${x}" cy="${y}" r="8.2" fill="none" stroke="${reticleStroke}" stroke-width="1.5"></circle>
        <line x1="${(x - 11).toFixed(1)}" y1="${y}" x2="${(x - 5.2).toFixed(1)}" y2="${y}" stroke="${reticleStroke}" stroke-width="1.5" stroke-linecap="round"></line>
        <line x1="${(x + 5.2).toFixed(1)}" y1="${y}" x2="${(x + 11).toFixed(1)}" y2="${y}" stroke="${reticleStroke}" stroke-width="1.5" stroke-linecap="round"></line>
        <line x1="${x}" y1="${(y - 11).toFixed(1)}" x2="${x}" y2="${(y - 5.2).toFixed(1)}" stroke="${reticleStroke}" stroke-width="1.5" stroke-linecap="round"></line>
        <line x1="${x}" y1="${(y + 5.2).toFixed(1)}" x2="${x}" y2="${(y + 11).toFixed(1)}" stroke="${reticleStroke}" stroke-width="1.5" stroke-linecap="round"></line>
        <text x="${x}" y="${(y + 3.6).toFixed(1)}" text-anchor="middle" direction="ltr" font-size="10.5" font-weight="900" fill="${esc(innerColor)}">${esc(roleMeta.glyph)}</text>
      </g>`;
    }
    const fontSize = roleMeta.roleTag === 'victim'
      ? '13.5'
      : roleMeta.roleTag === 'trade_candidate'
        ? '11.2'
        : (roleMeta.glyph.length > 2 ? '10.2' : '12');
    const glyphAttr = roleMeta.roleTag ? ` data-sb-role-glyph="${esc(roleMeta.roleTag)}"` : '';
    return `<text class="cs2-sb-token-glyph" x="${x}" y="${(y + 4.3).toFixed(1)}" text-anchor="middle" direction="ltr" font-size="${fontSize}" font-weight="900" fill="${esc(txtColor)}"${glyphAttr}>${esc(roleMeta.glyph)}</text>`;
  };

  const renderTokenNamePillSvg = (it, { isBefore = false, fill = '#f59e0b', yOffset = 22 } = {}) => {
    const nameTxt = resolveTokenDisplayNameText(it, 15);
    if (!nameTxt) return '';
    const w = Math.max(40, Math.min(138, nameTxt.length * 6.9 + 14));
    const cx = Math.max(w / 2 + 6, Math.min(1024 - w / 2 - 6, it.x));
    const topY = Math.min(996, it.y + yOffset);
    const pillStroke = isBefore ? 'rgba(251, 113, 133, 0.72)' : fill;
    return `<g class="cs2-sb-token-name" data-sb-display-name="${esc(it.display_name || it.player_label || nameTxt)}" style="pointer-events:none">
      <rect x="${(cx - w / 2).toFixed(1)}" y="${topY.toFixed(1)}" width="${w.toFixed(1)}" height="17" rx="5.5" fill="rgba(7, 11, 16, 0.90)" stroke="${esc(pillStroke)}" stroke-opacity="0.78" stroke-width="1.2"></rect>
      <text class="cs2-sb-token-name-text" x="${cx.toFixed(1)}" y="${(topY + 12.2).toFixed(1)}" text-anchor="middle" direction="ltr" font-size="10.8" font-weight="800" fill="#f8fafc" stroke="#070b10" stroke-width="2.6" paint-order="stroke fill">${esc(nameTxt)}</text>
    </g>`;
  };

  const renderArrowMarkup = (arrow, isSelected = false, isDraft = false, isBefore = false, isHl = false) => {
    const d = arrow.points
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' ');
    const head = computeArrowHeadPolygon(arrow.points);
    const polyPts = head
      ? `${head.tip.x.toFixed(1)},${head.tip.y.toFixed(1)} ${head.left.x.toFixed(1)},${head.left.y.toFixed(1)} ${head.right.x.toFixed(1)},${head.right.y.toFixed(1)}`
      : '';
    const col = isBefore ? '#fb7185' : (arrow.color || '#c8f36b');
    const dashAttr = isBefore ? ' stroke-dasharray="10 6"' : '';
    const startPt = arrow.points[0];
    const hasPhase = !isBefore && (arrow.phase || arrow.offset_sec !== undefined) && Boolean(startPt);
    const phaseSvg = hasPhase
      ? renderPhaseBadgeSvg(arrow.phase, arrow.offset_sec, startPt.x, startPt.y - 18)
      : '';
    return `<g class="cs2-sb-item cs2-sb-arrow${isSelected ? ' is-selected' : ''}${isHl ? ' is-highlighted' : ''}${isDraft ? ' is-draft' : ''}${isBefore ? ' is-before' : ''}" data-sb-item-id="${esc(arrow.id || 'draft')}"${!isBefore && arrow.step_order ? ` data-sb-step-order="${esc(String(arrow.step_order))}"` : ''}>
      <path d="${d}" fill="none" stroke="rgba(7, 12, 17, 0.88)" stroke-width="${isSelected ? 10 : isBefore ? 7.5 : 8.5}" stroke-linecap="round" stroke-linejoin="round"${dashAttr}></path>
      <path d="${d}" fill="none" stroke="${esc(col)}" stroke-width="${isSelected ? 5.5 : isBefore ? 3.8 : 4.2}" stroke-linecap="round" stroke-linejoin="round"${dashAttr}></path>
      ${polyPts ? `<polygon points="${polyPts}" fill="${isBefore ? 'rgba(251, 113, 133, 0.82)' : esc(col)}" stroke="rgba(7, 12, 17, 0.9)" stroke-width="2" stroke-linejoin="round"></polygon>` : ''}
      ${phaseSvg}
    </g>`;
  };

  const renderSingleItemMarkup = (it, { isBefore = false } = {}) => {
    const isSel = !isBefore && selectedItemId && it.id === selectedItemId;
    const isHl = !isBefore && isItemHl(it);
    if (it.kind === 'arrow') return renderArrowMarkup(it, isSel, false, isBefore, isHl);

    if (it.kind === 'smoke' || it.kind === 'flash' || it.kind === 'molotov' || it.kind === 'he') {
      const st = UTILITY_STYLE[it.kind];
      const rad = Number.isFinite(Number(it.radius)) ? Math.max(12, Math.min(60, Number(it.radius))) : st.r;
      if (isBefore) {
        return `<g class="cs2-sb-item cs2-sb-util is-${esc(it.kind)} is-before" data-sb-item-id="${esc(it.id)}">
          <circle cx="${it.x}" cy="${it.y}" r="${rad + 2}" fill="rgba(251, 113, 133, 0.14)" stroke="#fb7185" stroke-width="2.4" stroke-dasharray="5 4"></circle>
          <text x="${it.x}" y="${(it.y + 4.5).toFixed(1)}" text-anchor="middle" direction="ltr" font-size="12" font-weight="900" fill="#fecdd3" stroke="rgba(7,12,17,0.92)" stroke-width="3" paint-order="stroke fill">${st.glyph}</text>
        </g>`;
      }
      const utilLocked = isStratItemLockedInAfter(it, norm.side);
      return `<g class="cs2-sb-item cs2-sb-util is-${esc(it.kind)}${utilLocked ? ' is-locked' : ''}${isSel ? ' is-selected' : ''}${isHl ? ' is-highlighted' : ''}" data-sb-item-id="${esc(it.id)}"${utilLocked ? ' data-sb-locked="1"' : ''}${it.step_order ? ` data-sb-step-order="${esc(String(it.step_order))}"` : ''}>
        ${isSel ? `<circle cx="${it.x}" cy="${it.y}" r="${rad + 7}" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-dasharray="5 3"></circle>` : ''}
        ${utilLocked ? `<circle cx="${it.x}" cy="${it.y}" r="${rad + 3.5}" fill="none" stroke="rgba(148, 163, 184, 0.7)" stroke-width="1.3" stroke-dasharray="3 2"></circle>` : ''}
        <circle cx="${it.x}" cy="${it.y}" r="${rad}" fill="${st.fill}" stroke="${st.stroke}" stroke-width="2.8" ${it.kind === 'smoke' ? 'stroke-dasharray="7 4"' : ''}></circle>
        <text x="${it.x}" y="${(it.y + 4.5).toFixed(1)}" text-anchor="middle" direction="ltr" font-size="13" font-weight="900" fill="#f8fafc" stroke="rgba(7,12,17,0.92)" stroke-width="3.5" paint-order="stroke fill">${st.glyph}</text>
        ${utilLocked ? renderScaledLockBadgeSvg(it.x + rad * 0.72, it.y - rad * 0.72) : ''}
      </g>`;
    }

    if (it.kind === 'token') {
      const isCt = it.side === 'CT';
      const fill = isCt ? '#0ea5e9' : '#f59e0b';
      const roleMeta = resolveTokenRoleVisualMeta(it);
      const roleAttr = roleMeta.roleTag ? ` data-sb-role-tag="${esc(roleMeta.roleTag)}"` : '';
      const hasNamePill = Boolean(resolveTokenDisplayNameText(it, 15));
      const anchorStyle = `transform-origin:${Number(it.x).toFixed(1)}px ${Number(it.y).toFixed(1)}px`;
      if (isBefore) {
        const beforeBodyFill = isCt ? 'rgba(14, 165, 233, 0.34)' : 'rgba(245, 158, 11, 0.34)';
        const beforeInk = isCt ? '#e0f2fe' : '#fef3c7';
        const beforeAccentStroke = roleMeta.ringAccent || '#fda4af';
        return `<g class="cs2-sb-item cs2-sb-token is-${isCt ? 'ct' : 't'} is-before" data-sb-item-id="${esc(it.id)}"${roleAttr}>
          ${renderTokenFovOnlySvg(it, { isBefore: true, fill })}
          <g class="cs2-sb-scale-anchor" style="${anchorStyle}">
            ${renderTokenYawAndBombSvg(it, { isBefore: true, fill })}
            <circle cx="${it.x}" cy="${it.y}" r="19.5" fill="none" stroke="#fb7185" stroke-width="2.1" stroke-dasharray="4 3"></circle>
            <circle cx="${it.x}" cy="${it.y}" r="15" fill="${beforeBodyFill}" stroke="${fill}" stroke-width="2.4"></circle>
            <circle cx="${it.x}" cy="${it.y}" r="15" fill="none" stroke="${esc(beforeAccentStroke)}" stroke-width="1.1" stroke-opacity="0.72"></circle>
            ${renderTokenRoleInnerSvg(it, roleMeta, { isBefore: true, ink: beforeInk })}
            ${renderTokenNamePillSvg(it, { isBefore: true, fill, yOffset: 24 })}
          </g>
        </g>`;
      }
      const ink = isCt ? '#031521' : '#1b1002';
      const lockedAfter = isStratItemLockedInAfter(it, norm.side);
      const roleMetaClub = (opts.clubMode || norm.scope === 'club') && it.role ? STRAT_CLUB_ROLE_META[it.role] : null;
      const roleBadgeY = hasNamePill ? it.y + 42 : it.y + 16;
      const roleBadgeSvg = roleMetaClub
        ? `<g class="cs2-sb-role-badge" data-sb-role-badge="${esc(roleMetaClub.id)}" style="pointer-events:none">
            <rect x="${(it.x - 16).toFixed(1)}" y="${roleBadgeY.toFixed(1)}" width="32" height="14" rx="5" fill="#090d11" stroke="${esc(roleMetaClub.color)}" stroke-width="1.3"></rect>
            <text x="${it.x}" y="${(roleBadgeY + 10.2).toFixed(1)}" text-anchor="middle" direction="ltr" font-size="8.6" font-weight="900" fill="${esc(roleMetaClub.color)}">${esc(roleMetaClub.badge)}</text>
          </g>`
        : '';
      return `<g class="cs2-sb-item cs2-sb-token is-${isCt ? 'ct' : 't'}${lockedAfter ? ' is-locked' : ''}${isSel ? ' is-selected' : ''}${isHl ? ' is-highlighted' : ''}" data-sb-item-id="${esc(it.id)}"${roleAttr}${lockedAfter ? ' data-sb-locked="1"' : ''}${it.step_order ? ` data-sb-step-order="${esc(String(it.step_order))}"` : ''}>
        ${renderTokenFovOnlySvg(it, { isBefore: false, fill })}
        <g class="cs2-sb-scale-anchor" style="${anchorStyle}">
          ${isSel ? `<circle cx="${it.x}" cy="${it.y}" r="22" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-dasharray="5 3"></circle>` : ''}
          ${lockedAfter ? `<circle cx="${it.x}" cy="${it.y}" r="20" fill="none" stroke="rgba(148, 163, 184, 0.72)" stroke-width="1.4" stroke-dasharray="3 2"></circle>` : ''}
          ${renderTokenYawAndBombSvg(it, { isBefore: false, fill })}
          <circle cx="${it.x}" cy="${it.y}" r="16" fill="${fill}" stroke="#090d11" stroke-width="3"></circle>
          ${renderTokenRoleInnerSvg(it, roleMeta, { isBefore: false, ink })}
          ${renderTokenNamePillSvg(it, { isBefore: false, fill, yOffset: 22 })}
          ${roleBadgeSvg}
          ${lockedAfter ? renderLockBadgeSvg(it.x + 13, it.y - 13) : ''}
        </g>
      </g>`;
    }

    if (it.kind === 'text') {
      const estW = Math.max(66, String(it.text).length * 9.6 + 22);
      const stroke = isBefore
        ? 'rgba(251, 113, 133, 0.78)'
        : isSel
          ? '#c8f36b'
          : 'rgba(255,255,255,0.28)';
      return `<g class="cs2-sb-item cs2-sb-text${isSel ? ' is-selected' : ''}${isHl ? ' is-highlighted' : ''}${isBefore ? ' is-before' : ''}" data-sb-item-id="${esc(it.id)}"${!isBefore && it.step_order ? ` data-sb-step-order="${esc(String(it.step_order))}"` : ''}>
        <rect x="${(it.x - estW / 2).toFixed(1)}" y="${(it.y - 15).toFixed(1)}" width="${estW.toFixed(1)}" height="30" rx="8" fill="rgba(9, 13, 17, 0.88)" stroke="${stroke}" stroke-width="${isSel ? 2.4 : 1.5}" ${isBefore ? 'stroke-dasharray="4 3"' : ''}></rect>
        <text x="${it.x}" y="${(it.y + 4.5).toFixed(1)}" text-anchor="middle" font-size="13.5" font-weight="700" fill="${esc(isBefore ? '#fecdd3' : (it.color || '#edf2f5'))}">${esc(it.text)}</text>
      </g>`;
    }
    if (it.kind === 'bomb') {
      const fill = it.state === 'planted' ? '#ef4444' : '#f59e0b';
      const bombLocked = !isBefore && isStratItemLockedInAfter(it, norm.side);
      return `<g class="cs2-sb-item cs2-sb-bomb cs2-sb-scale-anchor${bombLocked ? ' is-locked' : ''}${isHl ? ' is-highlighted' : ''}${isBefore ? ' is-before' : ''}" data-sb-item-id="${esc(it.id)}"${bombLocked ? ' data-sb-locked="1"' : ''}${!isBefore && it.step_order ? ` data-sb-step-order="${esc(String(it.step_order))}"` : ''} style="transform-origin:${Number(it.x).toFixed(1)}px ${Number(it.y).toFixed(1)}px">
        <rect x="${(it.x - 11).toFixed(1)}" y="${(it.y - 11).toFixed(1)}" width="22" height="22" rx="5" fill="${fill}" stroke="#090d11" stroke-width="2.2"></rect>
        <text x="${it.x}" y="${(it.y + 4).toFixed(1)}" text-anchor="middle" direction="ltr" font-size="10.5" font-weight="900" fill="#090d11">C4</text>
        ${bombLocked ? renderLockBadgeSvg(it.x + 11, it.y - 11) : ''}
      </g>`;
    }
    return '';
  };

  const layerVis = normalizeLayerVisibility(opts.layerVisibility);
  const showBefore = layerVis.actual && hasBefore && compareMode !== 'after';
  const showAfter = layerVis.suggested && (!hasBefore || compareMode !== 'before');

  const beforeSvg = showBefore
    ? visibleBefore.map((it) => renderSingleItemMarkup(it, { isBefore: true })).join('')
    : '';
  const itemsSvg = showAfter
    ? visibleItems.map((it) => renderSingleItemMarkup(it, { isBefore: false })).join('')
    : '';

  const selectedUtilityId = String(opts.selectedUtilityId || '');
  const renderUtilityVectorSvg = (u, { isSelected = false, isDraft = false, isBeforeVec = false } = {}) => {
    const st = UTILITY_STYLE[u.grenade] || UTILITY_STYLE.smoke;
    const strokeCol = isSelected ? '#ffffff' : isBeforeVec && compareMode === 'overlay' ? '#fb7185' : st.stroke;
    const vecOpacity = isBeforeVec && compareMode === 'overlay' ? '0.68' : '0.94';
    const phaseSvg = !isBeforeVec && (u.phase || u.offset_sec !== undefined)
      ? renderPhaseBadgeSvg(u.phase, u.offset_sec, u.landing.x, u.landing.y - u.radius - 13)
      : '';
    const isHl = !isDraft && !isBeforeVec && isItemHl(u);
    const vecLocked = !isDraft && !isBeforeVec && isStratItemLockedInAfter({ ...u, kind: 'utility_vector' }, norm.side);
    return `<g class="cs2-sb-item cs2-sb-util-vec${vecLocked ? ' is-locked' : ''}${isSelected ? ' is-selected' : ''}${isHl ? ' is-highlighted' : ''}${isDraft ? ' is-draft' : ''}${isBeforeVec ? ' is-before' : ''}" data-sb-item-id="${esc(u.id || 'draft-uvec')}"${vecLocked ? ' data-sb-locked="1"' : ''}${!isDraft && !isBeforeVec && u.step_order ? ` data-sb-step-order="${esc(String(u.step_order))}"` : ''} opacity="${vecOpacity}">
      <line x1="${u.origin.x}" y1="${u.origin.y}" x2="${u.landing.x}" y2="${u.landing.y}" stroke="${esc(strokeCol)}" stroke-width="${isSelected ? 3.2 : 2.4}" stroke-dasharray="6 5" opacity="0.9"></line>
      <circle cx="${u.origin.x}" cy="${u.origin.y}" r="${isSelected || isDraft ? 7 : 5.5}" fill="#090d11" stroke="${esc(strokeCol)}" stroke-width="2"></circle>
      ${isSelected ? `<circle cx="${u.landing.x}" cy="${u.landing.y}" r="${u.radius + 6}" fill="none" stroke="#ffffff" stroke-width="2" stroke-dasharray="5 3"></circle>` : ''}
      ${vecLocked ? `<circle cx="${u.landing.x}" cy="${u.landing.y}" r="${u.radius + 3.5}" fill="none" stroke="rgba(148, 163, 184, 0.7)" stroke-width="1.3" stroke-dasharray="3 2"></circle>` : ''}
      <circle cx="${u.landing.x}" cy="${u.landing.y}" r="${u.radius}" fill="${st.fill}" stroke="${esc(strokeCol)}" stroke-width="2.4" stroke-dasharray="${u.grenade === 'smoke' ? '7 4' : 'none'}"></circle>
      <text x="${u.landing.x}" y="${(u.landing.y + 4.5).toFixed(1)}" text-anchor="middle" direction="ltr" font-size="12" font-weight="900" fill="#f8fafc" stroke="rgba(7,12,17,0.92)" stroke-width="3" paint-order="stroke fill">${esc(st.glyph)}</text>
      ${phaseSvg}
      ${vecLocked ? renderScaledLockBadgeSvg(u.landing.x + u.radius * 0.72, u.landing.y - u.radius * 0.72) : ''}
    </g>`;
  };

  const utilitySvg = layerVis.utility && Array.isArray(norm.utilityItems)
    ? norm.utilityItems
        .filter((u) => {
          if (u.level && u.level !== levelFilter) return false;
          if (!hasBefore) return !opts.preview || layerVis.utility;
          if (isBeforeUtilityItem(u)) return showBefore;
          if (isSuggestedLayerItem(u)) return showAfter;
          return true;
        })
        .map((u) => renderUtilityVectorSvg(u, {
          isSelected: Boolean(selectedUtilityId && u.id === selectedUtilityId),
          isBeforeVec: hasBefore && isBeforeUtilityItem(u),
        }))
        .join('')
    : '';
  const draftUtilityMarkup = opts.draftUtilityVector ? renderUtilityVectorSvg(opts.draftUtilityVector, { isDraft: true }) : '';

  const selectedSightlineId = String(opts.selectedSightlineId || '');
  const renderSightlineSvg = (s, { isSelected = false, isDraft = false, isBeforeCone = false } = {}) => {
    const g = computeSightlineConeGeometry(s);
    const dimOverlayBefore = isBeforeCone && compareMode === 'overlay';
    const strokeDash = isDraft || dimOverlayBefore ? ' stroke-dasharray="6 4"' : '';
    const strokeWidth = isSelected ? 2.6 : 1.8;
    const strokeCol = isSelected ? '#ffffff' : g.color;
    const fillOpacity = dimOverlayBefore ? Math.max(0.08, Math.round(g.opacity * 62) / 100) : g.opacity;
    const isHl = !isDraft && !isBeforeCone && isItemHl(s);
    return `<g class="cs2-sb-item cs2-sb-cone${isSelected ? ' is-selected' : ''}${isHl ? ' is-highlighted' : ''}${isDraft ? ' is-draft' : ''}${isBeforeCone ? ' is-before' : ''}" data-sb-item-id="${esc(s.id || 'draft-cone')}"${!isDraft && !isBeforeCone && s.step_order ? ` data-sb-step-order="${esc(String(s.step_order))}"` : ''}>
      <path d="${g.d}" fill="${esc(g.color)}" fill-opacity="${fillOpacity}" stroke="${esc(strokeCol)}" stroke-opacity="${isSelected ? '0.95' : dimOverlayBefore ? '0.46' : '0.72'}" stroke-width="${strokeWidth}"${strokeDash}></path>
      ${isSelected || isDraft ? `<line x1="${g.cx.toFixed(1)}" y1="${g.cy.toFixed(1)}" x2="${g.tipX.toFixed(1)}" y2="${g.tipY.toFixed(1)}" stroke="${esc(strokeCol)}" stroke-width="1.6" stroke-dasharray="4 4" opacity="0.9"></line>` : ''}
      ${isSelected || isDraft ? `<circle cx="${g.cx.toFixed(1)}" cy="${g.cy.toFixed(1)}" r="7" fill="#090d11" stroke="${esc(strokeCol)}" stroke-width="2.2"></circle>` : ''}
    </g>`;
  };

  const sightlinesSvg = layerVis.sightlines && Array.isArray(norm.sightlineItems)
    ? norm.sightlineItems
        .filter((s) => {
          if (s.level && s.level !== levelFilter) return false;
          if (!hasBefore) return !opts.preview || layerVis.sightlines;
          if (isBeforeSightlineItem(s)) return showBefore;
          if (isSuggestedLayerItem(s)) return showAfter;
          return true;
        })
        .map((s) => renderSightlineSvg(s, {
          isSelected: Boolean(selectedSightlineId && s.id === selectedSightlineId),
          isBeforeCone: hasBefore && isBeforeSightlineItem(s),
        }))
        .join('')
    : '';
  const draftSightlineMarkup = opts.draftSightline ? renderSightlineSvg(opts.draftSightline, { isDraft: true }) : '';

  const timingSvg = layerVis.timing && (!hasBefore || showAfter) && Array.isArray(norm.timingItems)
    ? norm.timingItems
        .filter((tm) => !tm.level || tm.level === levelFilter)
        .map((tm) => {
          const tagW = Math.max(54, String(tm.label || '').length * 8 + 18);
          return `<g class="cs2-sb-item cs2-sb-timing${isItemHl(tm) ? ' is-highlighted' : ''}" data-sb-item-id="${esc(tm.id)}"${tm.step_order ? ` data-sb-step-order="${esc(String(tm.step_order))}"` : ''}>
            <rect x="${(tm.position.x - tagW / 2).toFixed(1)}" y="${(tm.position.y - 12).toFixed(1)}" width="${tagW.toFixed(1)}" height="24" rx="6" fill="rgba(15, 23, 42, 0.92)" stroke="#c8f36b" stroke-width="1.5"></rect>
            <text x="${tm.position.x}" y="${(tm.position.y + 4).toFixed(1)}" text-anchor="middle" direction="ltr" font-size="11" font-weight="800" fill="#c8f36b">${esc(tm.label)}</text>
          </g>`;
        })
        .join('')
    : '';

  const rawClip = String(opts.clipId || 'cs2SbClip').replace(/[^a-zA-Z0-9_-]/g, '');
  const clipId = rawClip || 'cs2SbClip';
  const draftMarkup =
    (draftArrow ? renderArrowMarkup(draftArrow, false, true, false) : '') +
    draftSightlineMarkup +
    draftUtilityMarkup;
  const rawVbOpt = typeof opts.svgViewBox === 'string' ? opts.svgViewBox.trim() : '';
  const svgViewBox = /^-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?\s+\d+(?:\.\d+)?\s+\d+(?:\.\d+)?$/.test(rawVbOpt)
    ? rawVbOpt
    : '0 0 1024 1024';
  const inlineRadarEntry = bgUrl && /\.svg(?:\?|$)/i.test(bgUrl) ? STRAT_INLINE_RADAR_SVG_CACHE.get(bgUrl) : null;
  const bgMarkup = inlineRadarEntry
    ? `<g clip-path="url(#${esc(clipId)})"><svg class="cs2-sb-radar-inline" x="0" y="0" width="1024" height="1024" viewBox="${esc(inlineRadarEntry.viewBox)}" preserveAspectRatio="none" style="pointer-events:none">${scopeRadarSvgInnerIds(inlineRadarEntry.rawInner, clipId)}</svg></g>`
    : bgUrl
      ? `<g clip-path="url(#${esc(clipId)})">${
          previewUrl && previewUrl !== bgUrl && !/\.svg(?:\?|$)/i.test(bgUrl)
            ? `<image href="${esc(previewUrl)}" x="0" y="0" width="1024" height="1024" preserveAspectRatio="none" style="pointer-events:none"></image>`
            : ''
        }<image href="${esc(bgUrl)}" x="0" y="0" width="1024" height="1024" preserveAspectRatio="none" style="pointer-events:none"></image></g>`
      : '';

  return `<svg class="cs2-sb-svg${opts.preview ? ' is-preview' : ''}" dir="ltr" viewBox="${esc(svgViewBox)}" data-sb-compare="${esc(compareMode)}" role="img" aria-label="${esc(
    `${formatMapLabel(norm.slug)} Strat Board`
  )}">
    <defs>
      <clipPath id="${esc(clipId)}">
        <rect x="0" y="0" width="1024" height="1024" rx="20"></rect>
      </clipPath>
    </defs>
    <rect x="0" y="0" width="1024" height="1024" rx="20" fill="#0a0f15"></rect>
    ${bgMarkup}
    <rect x="4" y="4" width="1016" height="1016" rx="18" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="2" style="pointer-events:none"></rect>
    ${sightlinesSvg ? `<g class="cs2-sb-sightlines-layer" data-sb-layer="sightlines" style="pointer-events:none">${sightlinesSvg}</g>` : ''}
    ${utilitySvg ? `<g class="cs2-sb-utility-layer" data-sb-layer="utility" style="pointer-events:none">${utilitySvg}</g>` : ''}
    ${beforeSvg ? `<g class="cs2-sb-before-layer" data-sb-layer="before" opacity="${compareMode === 'overlay' ? '0.72' : '0.96'}" style="pointer-events:none">${beforeSvg}</g>` : ''}
    ${itemsSvg || (layerVis.suggested && compareMode !== 'before') ? `<g class="cs2-sb-items" data-sb-layer="after">${itemsSvg}</g>` : ''}
    ${timingSvg ? `<g class="cs2-sb-timing-layer" data-sb-layer="timing" style="pointer-events:none">${timingSvg}</g>` : ''}
    ${draftMarkup ? `<g class="cs2-sb-draft" style="pointer-events:none">${draftMarkup}</g>` : ''}
    ${opts.preview && isMultiLevelStratMap(norm.slug)
      ? `<g class="cs2-sb-deck-badge" data-sb-deck-badge="${esc(levelFilter)}" style="pointer-events:none">
          <rect x="20" y="20" width="94" height="30" rx="8" fill="rgba(9, 13, 17, 0.88)" stroke="${levelFilter === 'lower' ? '#38bdf8' : 'rgba(255,255,255,0.28)'}" stroke-width="1.8"></rect>
          <text x="67" y="40" text-anchor="middle" direction="ltr" font-size="14" font-weight="800" fill="${levelFilter === 'lower' ? '#7dd3fc' : '#e2e8f0'}">${esc(levelFilter === 'lower' ? 'Lower' : 'Upper')}</text>
        </g>`
      : ''}
  </svg>`;
}

export function drawStratStateToCanvas2D(ctx, doc, bgImg = null, opts = {}) {
  if (!ctx) return;
  const norm = normalizeStratDocument(doc);
  const size = STRAT_CANVAS_SIZE;
  const footerH = computeStratPngFooterHeight(norm);
  const totalH = size + footerH;

  ctx.clearRect(0, 0, size, totalH);
  ctx.fillStyle = '#090d11';
  ctx.fillRect(0, 0, size, totalH);

  if (bgImg && bgImg.width > 0) {
    ctx.drawImage(bgImg, 0, 0, size, size);
  } else {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    for (let g = 128; g < size; g += 128) {
      ctx.beginPath();
      ctx.moveTo(g, 0);
      ctx.lineTo(g, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, g);
      ctx.lineTo(size, g);
      ctx.stroke();
    }
  }

  const levelFilter = norm.level || 'upper';
  const hasBefore = Array.isArray(norm.beforeItems) && norm.beforeItems.length > 0;
  const rawMode = String(opts.compareMode || norm.compareMode || '').trim().toLowerCase();
  const compareMode = hasBefore
    ? (STRAT_COMPARE_MODES.includes(rawMode) ? rawMode : 'overlay')
    : 'after';
  const visibleBefore = hasBefore && compareMode !== 'after'
    ? norm.beforeItems.filter((it) => !it.level || it.level === levelFilter)
    : [];
  const visibleItems = !hasBefore || compareMode !== 'before'
    ? norm.items.filter((it) => !it.level || it.level === levelFilter)
    : [];

  const drawLockBadge2D = (cx, cy) => {
    const x = Math.max(10, Math.min(size - 10, Number(cx) || 0));
    const y = Math.max(10, Math.min(size - 10, Number(cy) || 0));
    ctx.save();
    ctx.setLineDash?.([]);
    ctx.beginPath();
    ctx.arc(x, y, 7.4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(9, 13, 17, 0.95)';
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y - 0.6, 2.3, Math.PI, 0, false);
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x - 3.4, y - 0.5, 6.8, 4.8, 1.2);
    else ctx.rect(x - 3.4, y - 0.5, 6.8, 4.8);
    ctx.fill();
    ctx.restore();
  };

  const drawItems2D = (list, { isBefore = false } = {}) => {
    for (const it of list) {
      if (it.kind === 'arrow' && it.points.length >= 2) {
        ctx.save();
        if (isBefore) ctx.globalAlpha = compareMode === 'overlay' ? 0.72 : 0.96;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (isBefore) ctx.setLineDash?.([10, 6]);
        ctx.strokeStyle = 'rgba(7, 12, 17, 0.88)';
        ctx.lineWidth = isBefore ? 7.5 : 8.5;
        ctx.beginPath();
        it.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();

        ctx.strokeStyle = isBefore ? '#fb7185' : (it.color || '#c8f36b');
        ctx.lineWidth = isBefore ? 3.8 : 4.2;
        ctx.beginPath();
        it.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();
        ctx.setLineDash?.([]);

        const head = computeArrowHeadPolygon(it.points);
        if (head) {
          ctx.fillStyle = isBefore ? '#fb7185' : (it.color || '#c8f36b');
          ctx.strokeStyle = 'rgba(7, 12, 17, 0.9)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(head.tip.x, head.tip.y);
          ctx.lineTo(head.left.x, head.left.y);
          ctx.lineTo(head.right.x, head.right.y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        if (!isBefore && (it.phase || it.offset_sec !== undefined) && it.points[0]) {
          const pLbl = formatPhaseOffsetLabel(it.phase, it.offset_sec);
          if (pLbl) {
            const pCol = STRAT_PHASE_BADGE_STYLE[it.phase]?.color || '#c8f36b';
            ctx.font = 'bold 11px sans-serif';
            const pw = Math.max(32, ctx.measureText(pLbl).width + 12);
            const bx = it.points[0].x;
            const by = it.points[0].y - 18;
            ctx.fillStyle = 'rgba(9, 13, 17, 0.92)';
            ctx.strokeStyle = pCol;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.roundRect?.(bx - pw / 2, by - 10, pw, 20, 6);
            if (!ctx.roundRect) ctx.rect(bx - pw / 2, by - 10, pw, 20);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = pCol;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(pLbl, bx, by);
          }
        }
        ctx.restore();
      } else if (it.kind === 'smoke' || it.kind === 'flash' || it.kind === 'molotov' || it.kind === 'he') {
        const st = UTILITY_STYLE[it.kind];
        const rad = Number.isFinite(Number(it.radius)) ? Math.max(12, Math.min(60, Number(it.radius))) : st.r;
        const utilLocked = !isBefore && isStratItemLockedInAfter(it, norm.side);
        ctx.save();
        if (isBefore) ctx.globalAlpha = compareMode === 'overlay' ? 0.72 : 0.96;
        if (utilLocked) {
          ctx.beginPath();
          ctx.arc(it.x, it.y, rad + 3.5, 0, Math.PI * 2);
          ctx.setLineDash?.([3, 2]);
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.7)';
          ctx.lineWidth = 1.3;
          ctx.stroke();
          ctx.setLineDash?.([]);
        }
        ctx.beginPath();
        ctx.arc(it.x, it.y, isBefore ? rad + 2 : rad, 0, Math.PI * 2);
        ctx.fillStyle = isBefore ? 'rgba(251, 113, 133, 0.14)' : st.fill;
        ctx.fill();
        if (isBefore || it.kind === 'smoke') ctx.setLineDash?.(isBefore ? [5, 4] : [7, 4]);
        ctx.strokeStyle = isBefore ? '#fb7185' : st.stroke;
        ctx.lineWidth = isBefore ? 2.4 : 2.8;
        ctx.stroke();
        ctx.setLineDash?.([]);
        ctx.font = isBefore ? 'bold 12px sans-serif' : 'bold 13px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = 'rgba(7,12,17,0.92)';
        ctx.lineWidth = 3.5;
        ctx.strokeText(st.glyph, it.x, it.y);
        ctx.fillStyle = isBefore ? '#fecdd3' : '#f8fafc';
        ctx.fillText(st.glyph, it.x, it.y);
        if (utilLocked) drawLockBadge2D(it.x + rad * 0.72, it.y - rad * 0.72);
        ctx.restore();
      } else if (it.kind === 'token') {
        const isCt = it.side === 'CT';
        const tokFill = isCt ? '#0ea5e9' : '#f59e0b';
        const roleMeta = resolveTokenRoleVisualMeta(it);
        const nameTxt = resolveTokenDisplayNameText(it, 15);
        const lockedAfter = !isBefore && isStratItemLockedInAfter(it, norm.side);
        const baseAlpha = isBefore ? (compareMode === 'overlay' ? 0.72 : 0.96) : 1;
        ctx.save();
        ctx.globalAlpha = baseAlpha;
        if (it.yaw_deg !== undefined && Number.isFinite(Number(it.yaw_deg))) {
          const rad = (Number(it.yaw_deg) * Math.PI) / 180;
          const fovLen = isBefore ? 70 : 60;
          const halfCone = (27 * Math.PI) / 180;
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(it.x, it.y);
          ctx.arc(it.x, it.y, fovLen, rad - halfCone, rad + halfCone, false);
          ctx.closePath();
          ctx.globalAlpha = baseAlpha * (isBefore ? 0.22 : 0.14);
          ctx.fillStyle = tokFill;
          ctx.fill();
          ctx.globalAlpha = baseAlpha * (isBefore ? 0.58 : 0.38);
          if (isBefore) ctx.setLineDash?.([4, 3]);
          ctx.strokeStyle = tokFill;
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.setLineDash?.([]);
          ctx.restore();

          const tipDist = isBefore ? 24 : 25;
          const baseDist = isBefore ? 14 : 15;
          const wing = 0.42;
          ctx.beginPath();
          ctx.moveTo(it.x + Math.cos(rad) * tipDist, it.y + Math.sin(rad) * tipDist);
          ctx.lineTo(it.x + Math.cos(rad - wing) * baseDist, it.y + Math.sin(rad - wing) * baseDist);
          ctx.lineTo(it.x + Math.cos(rad + wing) * baseDist, it.y + Math.sin(rad + wing) * baseDist);
          ctx.closePath();
          ctx.fillStyle = tokFill;
          ctx.strokeStyle = '#090d11';
          ctx.lineWidth = 1.6;
          ctx.fill();
          ctx.stroke();
        }
        if (isBefore) {
          ctx.beginPath();
          ctx.arc(it.x, it.y, 19.5, 0, Math.PI * 2);
          ctx.setLineDash?.([4, 3]);
          ctx.strokeStyle = '#fb7185';
          ctx.lineWidth = 2.1;
          ctx.stroke();
          ctx.setLineDash?.([]);

          ctx.beginPath();
          ctx.arc(it.x, it.y, 15, 0, Math.PI * 2);
          ctx.fillStyle = isCt ? 'rgba(14, 165, 233, 0.34)' : 'rgba(245, 158, 11, 0.34)';
          ctx.fill();
          ctx.strokeStyle = tokFill;
          ctx.lineWidth = 2.4;
          ctx.stroke();

          ctx.save();
          ctx.globalAlpha = baseAlpha * 0.72;
          ctx.beginPath();
          ctx.arc(it.x, it.y, 15, 0, Math.PI * 2);
          ctx.strokeStyle = roleMeta.ringAccent || '#fda4af';
          ctx.lineWidth = 1.1;
          ctx.stroke();
          ctx.restore();
        } else {
          if (lockedAfter) {
            ctx.beginPath();
            ctx.arc(it.x, it.y, 20, 0, Math.PI * 2);
            ctx.setLineDash?.([3, 2]);
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.72)';
            ctx.lineWidth = 1.4;
            ctx.stroke();
            ctx.setLineDash?.([]);
          }
          ctx.beginPath();
          ctx.arc(it.x, it.y, 16, 0, Math.PI * 2);
          ctx.fillStyle = tokFill;
          ctx.fill();
          ctx.strokeStyle = '#090d11';
          ctx.lineWidth = 3;
          ctx.stroke();
        }

        const beforeInk = isCt ? '#e0f2fe' : '#fef3c7';
        const baseInk = isBefore ? beforeInk : (isCt ? '#031521' : '#1b1002');
        const txtColor = isBefore
          ? (roleMeta.roleTag === 'victim' ? '#ffe4e6' : roleMeta.roleTag === 'trade_candidate' ? '#dcfce7' : baseInk)
          : baseInk;

        if (roleMeta.isReticle) {
          const reticleStroke = isBefore ? '#fecaca' : '#7f1d1d';
          const innerColor = isBefore ? '#fee2e2' : baseInk;
          ctx.save();
          ctx.strokeStyle = reticleStroke;
          ctx.lineWidth = 1.5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(it.x, it.y, 8.2, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(it.x - 11, it.y);
          ctx.lineTo(it.x - 5.2, it.y);
          ctx.moveTo(it.x + 5.2, it.y);
          ctx.lineTo(it.x + 11, it.y);
          ctx.moveTo(it.x, it.y - 11);
          ctx.lineTo(it.x, it.y - 5.2);
          ctx.moveTo(it.x, it.y + 5.2);
          ctx.lineTo(it.x, it.y + 11);
          ctx.stroke();
          ctx.fillStyle = innerColor;
          ctx.font = 'bold 10.5px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(roleMeta.glyph, it.x, it.y);
          ctx.restore();
        } else {
          const glyphPx = roleMeta.roleTag === 'victim'
            ? 13.5
            : roleMeta.roleTag === 'trade_candidate'
              ? 11.2
              : (roleMeta.glyph.length > 2 ? 10.2 : 12);
          ctx.fillStyle = txtColor;
          ctx.font = `bold ${glyphPx}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(roleMeta.glyph, it.x, it.y);
        }

        if (it.is_bomb_carrier) {
          ctx.fillStyle = '#f59e0b';
          ctx.strokeStyle = '#090d11';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect?.(it.x + 6, it.y + 7, 17, 12, 3.5);
          if (!ctx.roundRect) ctx.rect(it.x + 6, it.y + 7, 17, 12);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#090d11';
          ctx.font = 'bold 7.5px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('C4', it.x + 14.5, it.y + 13.2);
        }

        if (nameTxt) {
          ctx.save();
          ctx.font = 'bold 10.8px sans-serif';
          const measuredW = typeof ctx.measureText === 'function' ? ctx.measureText(nameTxt).width : nameTxt.length * 6.9;
          const pw = Math.max(40, Math.min(138, Math.max(nameTxt.length * 6.9, measuredW) + 14));
          const cx = Math.max(pw / 2 + 6, Math.min(size - pw / 2 - 6, it.x));
          const topY = Math.min(996, it.y + (isBefore ? 24 : 22));
          ctx.fillStyle = 'rgba(7, 11, 16, 0.90)';
          ctx.strokeStyle = isBefore ? 'rgba(251, 113, 133, 0.72)' : tokFill;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          if (typeof ctx.roundRect === 'function') ctx.roundRect(cx - pw / 2, topY, pw, 17, 5.5);
          else ctx.rect(cx - pw / 2, topY, pw, 17);
          ctx.fill();
          ctx.stroke();
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.strokeStyle = '#070b10';
          ctx.lineWidth = 2.6;
          ctx.strokeText(nameTxt, cx, topY + 8.5);
          ctx.fillStyle = '#f8fafc';
          ctx.fillText(nameTxt, cx, topY + 8.5);
          ctx.restore();
        }

        const roleMetaClub = !isBefore && (opts.clubMode || norm.scope === 'club') && it.role ? STRAT_CLUB_ROLE_META[it.role] : null;
        if (roleMetaClub) {
          const roleBadgeY = nameTxt ? it.y + 42 : it.y + 16;
          ctx.fillStyle = '#090d11';
          ctx.strokeStyle = roleMetaClub.color;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          if (typeof ctx.roundRect === 'function') ctx.roundRect(it.x - 16, roleBadgeY, 32, 14, 5);
          else ctx.rect(it.x - 16, roleBadgeY, 32, 14);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = roleMetaClub.color;
          ctx.font = 'bold 8.6px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(roleMetaClub.badge, it.x, roleBadgeY + 7.2);
        }

        if (lockedAfter) drawLockBadge2D(it.x + 13, it.y - 13);
        ctx.restore();
      } else if (it.kind === 'text') {
        ctx.save();
        if (isBefore) ctx.globalAlpha = compareMode === 'overlay' ? 0.74 : 0.96;
        ctx.font = 'bold 13.5px sans-serif';
        const w = Math.max(66, ctx.measureText(it.text).width + 24);
        ctx.fillStyle = 'rgba(9, 13, 17, 0.88)';
        ctx.strokeStyle = isBefore ? 'rgba(251, 113, 133, 0.78)' : 'rgba(255, 255, 255, 0.28)';
        ctx.lineWidth = 1.5;
        if (isBefore) ctx.setLineDash?.([4, 3]);
        ctx.beginPath();
        ctx.roundRect?.(it.x - w / 2, it.y - 15, w, 30, 8);
        if (!ctx.roundRect) ctx.rect(it.x - w / 2, it.y - 15, w, 30);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash?.([]);
        ctx.fillStyle = isBefore ? '#fecdd3' : (it.color || '#edf2f5');
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(it.text, it.x, it.y);
        ctx.restore();
      } else if (it.kind === 'bomb') {
        const bombLocked = !isBefore && isStratItemLockedInAfter(it, norm.side);
        ctx.save();
        if (isBefore) ctx.globalAlpha = compareMode === 'overlay' ? 0.72 : 0.96;
        ctx.fillStyle = it.state === 'planted' ? '#ef4444' : '#f59e0b';
        ctx.strokeStyle = '#090d11';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.roundRect?.(it.x - 11, it.y - 11, 22, 22, 5);
        if (!ctx.roundRect) ctx.rect(it.x - 11, it.y - 11, 22, 22);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#090d11';
        ctx.font = 'bold 10.5px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('C4', it.x, it.y);
        if (bombLocked) drawLockBadge2D(it.x + 11, it.y - 11);
        ctx.restore();
      }
    }
  };

  const layerVis = normalizeLayerVisibility(opts.layerVisibility);
  const showBefore2D = layerVis.actual && hasBefore && compareMode !== 'after';
  const showAfter2D = layerVis.suggested && (!hasBefore || compareMode !== 'before');
  if (layerVis.sightlines && Array.isArray(norm.sightlineItems)) {
    for (const s of norm.sightlineItems) {
      if (s.level && s.level !== levelFilter) continue;
      const isBef = hasBefore && isBeforeSightlineItem(s);
      if (hasBefore) {
        if (isBef && !showBefore2D) continue;
        if (!isBef && isSuggestedLayerItem(s) && !showAfter2D) continue;
      }
      const g = computeSightlineConeGeometry(s);
      const dimOverlay = isBef && compareMode === 'overlay';
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(g.cx, g.cy);
      ctx.arc(g.cx, g.cy, g.lengthPx, g.startRad, g.endRad, false);
      ctx.closePath();
      ctx.globalAlpha = dimOverlay ? Math.max(0.08, g.opacity * 0.62) : g.opacity;
      ctx.fillStyle = g.color;
      ctx.fill();
      ctx.globalAlpha = dimOverlay ? 0.46 : 0.72;
      if (dimOverlay) ctx.setLineDash?.([6, 4]);
      ctx.strokeStyle = g.color;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.setLineDash?.([]);
      ctx.restore();
    }
  }
  if (layerVis.utility && Array.isArray(norm.utilityItems)) {
    for (const u of norm.utilityItems) {
      if (u.level && u.level !== levelFilter) continue;
      const isBef = hasBefore && isBeforeUtilityItem(u);
      if (hasBefore) {
        if (isBef && !showBefore2D) continue;
        if (!isBef && isSuggestedLayerItem(u) && !showAfter2D) continue;
      }
      const st = UTILITY_STYLE[u.grenade] || UTILITY_STYLE.smoke;
      const strokeCol = isBef && compareMode === 'overlay' ? '#fb7185' : st.stroke;
      const vecLocked = !isBef && isStratItemLockedInAfter({ ...u, kind: 'utility_vector' }, norm.side);
      ctx.save();
      if (isBef && compareMode === 'overlay') ctx.globalAlpha = 0.68;
      ctx.setLineDash?.([6, 5]);
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(u.origin.x, u.origin.y);
      ctx.lineTo(u.landing.x, u.landing.y);
      ctx.stroke();
      ctx.setLineDash?.([]);
      ctx.beginPath();
      ctx.arc(u.origin.x, u.origin.y, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = '#090d11';
      ctx.fill();
      ctx.stroke();
      if (vecLocked) {
        ctx.beginPath();
        ctx.arc(u.landing.x, u.landing.y, u.radius + 3.5, 0, Math.PI * 2);
        ctx.setLineDash?.([3, 2]);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.7)';
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.setLineDash?.([]);
      }
      if (u.grenade === 'smoke') ctx.setLineDash?.([7, 4]);
      ctx.beginPath();
      ctx.arc(u.landing.x, u.landing.y, u.radius, 0, Math.PI * 2);
      ctx.fillStyle = st.fill;
      ctx.fill();
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.setLineDash?.([]);
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = 'rgba(7,12,17,0.92)';
      ctx.lineWidth = 3;
      ctx.strokeText(st.glyph, u.landing.x, u.landing.y);
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(st.glyph, u.landing.x, u.landing.y);
      if (vecLocked) drawLockBadge2D(u.landing.x + u.radius * 0.72, u.landing.y - u.radius * 0.72);
      if (!isBef && (u.phase || u.offset_sec !== undefined)) {
        const pLbl = formatPhaseOffsetLabel(u.phase, u.offset_sec);
        if (pLbl) {
          const pCol = STRAT_PHASE_BADGE_STYLE[u.phase]?.color || '#c8f36b';
          const pw = Math.max(32, ctx.measureText(pLbl).width + 12);
          const bx = u.landing.x;
          const by = u.landing.y - u.radius - 13;
          ctx.fillStyle = 'rgba(9, 13, 17, 0.92)';
          ctx.strokeStyle = pCol;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.roundRect?.(bx - pw / 2, by - 10, pw, 20, 6);
          if (!ctx.roundRect) ctx.rect(bx - pw / 2, by - 10, pw, 20);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = pCol;
          ctx.fillText(pLbl, bx, by);
        }
      }
      ctx.restore();
    }
  }
  drawItems2D(showBefore2D ? visibleBefore : [], { isBefore: true });
  drawItems2D(showAfter2D ? visibleItems : [], { isBefore: false });
  if (layerVis.timing && (!hasBefore || showAfter2D) && Array.isArray(norm.timingItems)) {
    for (const tm of norm.timingItems) {
      if (tm.level && tm.level !== levelFilter) continue;
      ctx.save();
      ctx.font = 'bold 11px sans-serif';
      const w = Math.max(54, ctx.measureText(tm.label || '').width + 18);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.strokeStyle = '#c8f36b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect?.(tm.position.x - w / 2, tm.position.y - 12, w, 24, 6);
      if (!ctx.roundRect) ctx.rect(tm.position.x - w / 2, tm.position.y - 12, w, 24);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#c8f36b';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tm.label || '', tm.position.x, tm.position.y);
      ctx.restore();
    }
  }

  // Footer strip (explicit LTR alignment prevents RTL canvas clipping)
  ctx.save();
  ctx.fillStyle = '#111820';
  ctx.fillRect(0, size, size, footerH);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, size + 0.5);
  ctx.lineTo(size, size + 0.5);
  ctx.stroke();

  const headerText = `MatchMind CS2 · ${formatMapLabel(norm.slug)}${isMultiLevelStratMap(norm.slug) ? ` (${norm.level})` : ''} · ${norm.title || norm.side}`;
  ctx.fillStyle = '#c8f36b';
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(headerText.slice(0, 76), 20, size + 12);

  if (hasBefore) {
    ctx.fillStyle = '#fda4af';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(`Before (dashed) vs After (solid) · ${compareMode}`, 20, size + 38);
  } else if (norm.notes) {
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '13px sans-serif';
    ctx.fillText(norm.notes.replace(/\s+/g, ' ').slice(0, 118), 20, size + 38);
  }

  // Row 3: Visual legend strip (Before/After swatches, active timing phases, club roles)
  const measure = (txt) => (typeof ctx.measureText === 'function' ? (ctx.measureText(txt)?.width || txt.length * 6.5) : txt.length * 6.5);
  const legendY = size + 70;
  let lx = 20;

  if (hasBefore) {
    ctx.save();
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = 3;
    ctx.setLineDash?.([6, 4]);
    ctx.beginPath();
    ctx.moveTo(lx, legendY);
    ctx.lineTo(lx + 24, legendY);
    ctx.stroke();
    ctx.setLineDash?.([]);
    ctx.fillStyle = '#fecdd3';
    ctx.font = 'bold 11px sans-serif';
    ctx.textBaseline = 'middle';
    const bTxt = `Before (${visibleBefore.length})`;
    ctx.fillText(bTxt, lx + 30, legendY);
    lx += 30 + measure(bTxt) + 18;

    ctx.strokeStyle = '#c8f36b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(lx, legendY);
    ctx.lineTo(lx + 24, legendY);
    ctx.stroke();
    ctx.fillStyle = '#e2f9a6';
    const aTxt = `After (${visibleItems.length})`;
    ctx.fillText(aTxt, lx + 30, legendY);
    lx += 30 + measure(aTxt) + 20;
    ctx.restore();
  }

  const usedPhases = [];
  const collectPhase = (ph) => {
    if (STRAT_TIMING_PHASES.includes(ph) && !usedPhases.includes(ph)) usedPhases.push(ph);
  };
  for (const it of visibleItems) collectPhase(it?.phase);
  for (const u of (norm.utilityItems || [])) {
    if (!u.level || u.level === levelFilter) collectPhase(u?.phase);
  }
  usedPhases.sort((a, b) => STRAT_TIMING_PHASES.indexOf(a) - STRAT_TIMING_PHASES.indexOf(b));
  if (usedPhases.length) {
    ctx.save();
    ctx.font = 'bold 10.5px sans-serif';
    ctx.textBaseline = 'middle';
    for (const ph of usedPhases) {
      const pLbl = formatPhaseOffsetLabel(ph, STRAT_PHASE_DEFAULT_OFFSETS_SEC[ph]);
      if (!pLbl) continue;
      const pCol = STRAT_PHASE_BADGE_STYLE[ph]?.color || '#c8f36b';
      const cw = Math.max(30, measure(pLbl) + 12);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.strokeStyle = pCol;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.roundRect?.(lx, legendY - 9, cw, 18, 5);
      if (!ctx.roundRect) ctx.rect(lx, legendY - 9, cw, 18);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = pCol;
      ctx.textAlign = 'center';
      ctx.fillText(pLbl, lx + cw / 2, legendY);
      ctx.textAlign = 'left';
      lx += cw + 8;
    }
    ctx.restore();
  }

  if ((opts.clubMode || norm.scope === 'club') && visibleItems.some((it) => it.kind === 'token' && it.role)) {
    const roleLegend = STRAT_CLUB_ROLES.map((rk) => STRAT_CLUB_ROLE_META[rk]?.badge).filter(Boolean).join(' · ');
    const roleText = `Roles: ${roleLegend}`;
    const rw = measure(roleText);
    if (size - 20 - rw > lx + 10) {
      ctx.fillStyle = '#F3CE74';
      ctx.font = 'bold 10.5px sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'right';
      ctx.fillText(roleText, size - 20, legendY);
      ctx.textAlign = 'left';
    }
  }
  if (hasCoachFooterSummary(norm)) {
    const cs = norm.coaching_summary || {};
    const probRaw = String(cs.problem_summary || '').trim();
    const fixRaw = String(cs.correction_summary || '').trim();
    const drawSummaryLine = (prefixFa, prefixEn, rawText, y, color) => {
      if (!rawText) return;
      const isRtl = PNG_RTL_CHAR_RE.test(rawText);
      const label = isRtl ? prefixFa : prefixEn;
      ctx.save();
      ctx.font = '600 12px sans-serif';
      ctx.fillStyle = color;
      ctx.textBaseline = 'middle';
      if ('direction' in ctx) ctx.direction = isRtl ? 'rtl' : 'ltr';
      ctx.textAlign = isRtl ? 'right' : 'left';
      const line = truncateCanvasText(ctx, `${label}: ${rawText}`, size - 40);
      ctx.fillText(line, isRtl ? size - 20 : 20, y);
      ctx.restore();
    };
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(20, size + 89);
    ctx.lineTo(size - 20, size + 89);
    ctx.stroke();
    ctx.restore();
    drawSummaryLine('اشتباه', 'Problem', probRaw, size + 106, '#fda4af');
    drawSummaryLine('اصلاح', 'Fix', fixRaw, size + 126, '#c8f36b');
  }
  ctx.restore();
}

export async function exportStratBoardToPngBlob(doc, opts = {}) {
  if (typeof document === 'undefined') return null;
  const norm = normalizeStratDocument(doc);
  const bgUrl = resolveStratRadarBgUrl(norm.slug, norm.level);

  const bgImg = await new Promise((resolve) => {
    if (!bgUrl || typeof Image === 'undefined') return resolve(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = bgUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.dir = 'ltr';
  canvas.width = STRAT_CANVAS_SIZE;
  canvas.height = STRAT_CANVAS_SIZE + computeStratPngFooterHeight(norm);
  const ctx = canvas.getContext('2d');
  drawStratStateToCanvas2D(ctx, norm, bgImg, {
    compareMode: opts.compareMode || norm.compareMode,
    layerVisibility: opts.layerVisibility,
    clubMode: Boolean(opts.clubMode),
  });

  return new Promise((resolve) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((blob) => resolve(blob || null), 'image/png');
    } else {
      resolve(null);
    }
  });
}

function triggerFileDownload(blob, fileName) {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || !blob) return false;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return true;
}

export function serializeStratJson(doc) {
  return JSON.stringify(normalizeStratDocument(doc), null, 2);
}

export function serializeStratV2Json(doc, opts = {}) {
  const input = opts?.layerVisibility && doc && typeof doc === 'object'
    ? { ...doc, layer_visibility: opts.layerVisibility }
    : doc;
  return JSON.stringify(convertStratV1ToV2(input, opts), null, 2);
}

function formatBoardStepKindLabel(kind, isFa, locale = getLocale()) {
  const k = String(kind || '').toLowerCase();
  const map = {
    arrow: ['stratBoard.stepKindMove', isFa ? 'حرکت' : 'Move'],
    smoke: ['stratBoard.stepKindSmoke', isFa ? 'اسموک' : 'Smoke'],
    flash: ['stratBoard.stepKindFlash', isFa ? 'فلش' : 'Flash'],
    molotov: ['stratBoard.stepKindMolotov', isFa ? 'مولوتف' : 'Molotov'],
    he: ['stratBoard.stepKindHe', 'HE'],
    token: ['stratBoard.stepKindPosition', isFa ? 'جای‌گیری' : 'Position'],
    text: ['stratBoard.stepKindNote', isFa ? 'نکته' : 'Note'],
    bomb: ['stratBoard.stepKindBomb', isFa ? 'پلنت بمب' : 'Bomb Plant'],
    utility_vector: ['stratBoard.stepKindUtility', isFa ? 'بردار یوتیلیتی' : 'Utility Throw'],
    sightline_cone: ['stratBoard.stepKindAngle', isFa ? 'زاویه دید' : 'Hold Angle'],
    timing_marker: ['stratBoard.stepKindTiming', isFa ? 'زمان‌بندی' : 'Timing'],
  };
  const pair = map[k] || ['stratBoard.stepKindOther', isFa ? 'اقدام' : 'Step'];
  return trBoard(locale, pair[0], pair[1]);
}

function cleanStepText(val, maxLen = 64) {
  if (typeof val !== 'string') return '';
  return val.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function normalizeStepSide(val) {
  const s = String(val || '').trim().toUpperCase();
  return s === 'CT' || s === 'T' ? s : '';
}

function isGenericPlayerSlotCode(val) {
  return /^(?:CT|T)[1-5]$/i.test(String(val || '').trim());
}

function formatStepRoleTagLabel(roleTag, isFa, locale = getLocale()) {
  const rt = String(roleTag || '').trim().toLowerCase();
  if (!rt) return null;
  if (rt === 'victim') {
    return { glyph: '✕', text: trBoard(locale, 'stratBoard.roleTagVictim', isFa ? 'قربانی' : 'Victim'), cls: 'is-victim' };
  }
  if (rt === 'killer') {
    return { glyph: '⌖', text: trBoard(locale, 'stratBoard.roleTagKiller', isFa ? 'قاتل' : 'Killer'), cls: 'is-killer' };
  }
  if (rt === 'trade_candidate') {
    return { glyph: 'TR', text: trBoard(locale, 'stratBoard.roleTagTrader', isFa ? 'یار تریدر' : 'Trader'), cls: 'is-trader' };
  }
  if (rt === 'focus') {
    return { glyph: '★', text: trBoard(locale, 'stratBoard.roleTagFocus', isFa ? 'بازیکن هدف' : 'Focus'), cls: 'is-focus' };
  }
  if (rt === 'involved_ally') {
    return { glyph: '', text: trBoard(locale, 'stratBoard.roleTagAlly', isFa ? 'هم‌تیمی' : 'Ally'), cls: 'is-ally' };
  }
  if (rt === 'involved_enemy') {
    return { glyph: '', text: trBoard(locale, 'stratBoard.roleTagEnemy', isFa ? 'حریف' : 'Enemy'), cls: 'is-enemy' };
  }
  return null;
}

function buildSlotDisplayNameMap(doc = {}) {
  const map = new Map();
  const lists = [
    Array.isArray(doc?.beforeItems) ? doc.beforeItems : [],
    Array.isArray(doc?.items) ? doc.items : [],
    Array.isArray(doc?.layers?.actual) ? doc.layers.actual : [],
    Array.isArray(doc?.layers?.suggested) ? doc.layers.suggested : [],
  ];
  for (const list of lists) {
    for (const it of list) {
      if (!it || typeof it !== 'object' || it.kind !== 'token') continue;
      const slot = cleanStepText(it.label || it.actor_label, 16).toUpperCase();
      const name = cleanStepText(it.display_name || it.player_label, 32);
      if (isGenericPlayerSlotCode(slot) && name && !isGenericPlayerSlotCode(name) && !map.has(slot)) {
        map.set(slot, name);
      }
    }
  }
  return map;
}

function replaceStepSlotPlaceholders(text, slotMap) {
  const raw = String(text || '');
  if (!raw || !slotMap || !slotMap.size) return raw;
  return raw.replace(/\b(CT[1-5]|T[1-5])\b/gi, (match) => {
    const key = match.toUpperCase();
    return slotMap.get(key) || match;
  });
}

function renderStepActorBadgeHtml(st, opts = {}) {
  if (!st || typeof st !== 'object') return '';
  const locale = opts.locale || getLocale();
  const isFa = opts.isFa !== undefined ? Boolean(opts.isFa) : locale === 'fa';
  const actorLabel = cleanStepText(st.actorLabel, 24);
  const displayName = cleanStepText(st.displayName, 32);
  const side = normalizeStepSide(st.side);
  const primaryName = displayName && !isGenericPlayerSlotCode(displayName)
    ? displayName
    : actorLabel && !isGenericPlayerSlotCode(actorLabel)
      ? actorLabel
      : actorLabel;
  const roleTagMeta = formatStepRoleTagLabel(st.roleTag, isFa, locale);
  if (!primaryName && !side && !roleTagMeta) return '';
  const sideCls = side === 'CT' ? ' is-ct' : side === 'T' ? ' is-t' : ' is-neutral';
  const sideChip = side
    ? `<span class="sb-step-side-chip ${side === 'CT' ? 'is-ct' : 'is-t'}" dir="ltr">${esc(side)}</span>`
    : '';
  const nameHtml = primaryName
    ? `<span class="sb-step-actor-name" dir="auto">${esc(primaryName)}</span>`
    : '';
  const roleTagChip = roleTagMeta
    ? `<span class="sb-step-actor-role-tag ${roleTagMeta.cls}" data-sb-step-role-tag="${esc(st.roleTag)}" dir="${isFa ? 'rtl' : 'ltr'}">${roleTagMeta.glyph ? `<span aria-hidden="true">${esc(roleTagMeta.glyph)}</span> ` : ''}${esc(roleTagMeta.text)}</span>`
    : '';
  const roleMeta = st.role ? getClubRoleMeta(st.role) : null;
  const roleChip = roleMeta
    ? `<span class="sb-step-actor-role" dir="ltr">${esc(roleMeta.badge)}</span>`
    : '';
  return `<span class="sb-step-actor-badge${sideCls}" dir="${isFa ? 'rtl' : 'ltr'}"${side ? ` data-sb-step-side="${esc(side)}"` : ''}>${sideChip}${nameHtml}${roleTagChip}${roleChip}</span>`;
}

function formatStepTelemetrySuffix(st) {
  const parts = [];
  const pathM = Number(st?.walkablePathM);
  const distM = Number(st?.distanceM);
  if (Number.isFinite(pathM) && pathM > 0) parts.push(`${Math.round(pathM * 10) / 10}m`);
  else if (Number.isFinite(distM) && distM > 0) parts.push(`${Math.round(distM * 10) / 10}m`);
  const sec = Number(st?.travelSec);
  if (Number.isFinite(sec) && sec > 0) parts.push(`${Math.round(sec * 10) / 10}s`);
  return parts;
}

export function extractBoardCoachSteps(doc = {}) {
  if (!doc || typeof doc !== 'object') return [];
  const norm = doc.items ? doc : normalizeStratDocument(doc);
  const itemsArr = Array.isArray(norm.items) ? norm.items : [];
  const utilityArr = Array.isArray(norm.utilityItems) ? norm.utilityItems : [];
  const sightlineArr = Array.isArray(norm.sightlineItems) ? norm.sightlineItems : [];
  const timingArr = Array.isArray(norm.timingItems) ? norm.timingItems : [];
  const pool = [...itemsArr, ...utilityArr, ...sightlineArr, ...timingArr];
  const boardTokens = itemsArr.filter((it) => it && it.kind === 'token');
  const beforeTokens = Array.isArray(norm.beforeItems)
    ? norm.beforeItems.filter((it) => it && it.kind === 'token')
    : [];
  const slotDisplayMap = buildSlotDisplayNameMap(norm);

  const summarySteps = Array.isArray(norm.coaching_summary?.steps) ? norm.coaching_summary.steps : [];
  const summaryStepByOrder = new Map();
  for (const s of summarySteps) {
    if (!s || typeof s !== 'object') continue;
    const ord = Number(s.step_order);
    if (Number.isInteger(ord) && ord >= 1 && ord <= 10 && !summaryStepByOrder.has(ord)) {
      summaryStepByOrder.set(ord, s);
    }
  }

  const findMatchingTokens = ({ actorId = '', actorLabel = '', displayName = '', side = '' } = {}, includeBefore = false) => {
    const wantId = cleanStepText(actorId, 64).toLowerCase();
    const wantLbl = cleanStepText(actorLabel, 24).toLowerCase();
    const wantName = cleanStepText(displayName, 32).toLowerCase();
    const wantSide = normalizeStepSide(side);
    if (!wantId && !wantLbl && !wantName) return [];
    const matched = [];
    const candidates = includeBefore ? [...boardTokens, ...beforeTokens] : boardTokens;
    for (const tok of candidates) {
      const tokSide = normalizeStepSide(tok.side);
      if (wantSide && tokSide && tokSide !== wantSide) continue;
      const tActorId = cleanStepText(tok.actor_id, 64).toLowerCase();
      const tLabel = cleanStepText(tok.label, 24).toLowerCase();
      const tDisplay = cleanStepText(tok.display_name || tok.player_label, 32).toLowerCase();
      const hit =
        (wantId && (tActorId === wantId || tLabel === wantId)) ||
        (wantLbl && (tLabel === wantLbl || tActorId === wantLbl)) ||
        (wantName && (tDisplay === wantName || tLabel === wantName));
      if (hit) matched.push({ tok, isBeforeToken: !boardTokens.includes(tok) });
    }
    return matched;
  };

  const applyActorMeta = (entry, source) => {
    if (!entry || !source || typeof source !== 'object') return;
    if (!entry.actorId) entry.actorId = cleanStepText(source.actor_id, 64);
    if (!entry.actorLabel) {
      const rawLbl = source.actor_label || (source.kind === 'token' ? source.label : '');
      entry.actorLabel = cleanStepText(rawLbl, 24);
    }
    if (!entry.displayName) {
      const candName = cleanStepText(source.display_name || source.player_label, 32);
      if (candName && !isGenericPlayerSlotCode(candName)) {
        entry.displayName = candName;
      } else if (entry.actorLabel && isGenericPlayerSlotCode(entry.actorLabel)) {
        entry.displayName = slotDisplayMap.get(entry.actorLabel.toUpperCase()) || '';
      }
    }
    if (!entry.roleTag && typeof (source.role_tag ?? source.roleTag) === 'string') {
      entry.roleTag = cleanStepText(source.role_tag ?? source.roleTag, 32).toLowerCase();
    }
    if (!entry.side) {
      entry.side = normalizeStepSide(source.side);
      if (!entry.side && entry.actorLabel) {
        if (/^CT(?:[1-5]|\b)/i.test(entry.actorLabel)) entry.side = 'CT';
        else if (/^T(?:[1-5]|\b)/i.test(entry.actorLabel)) entry.side = 'T';
      }
    }
    if (!entry.role && typeof source.role === 'string' && STRAT_CLUB_ROLES.includes(source.role.trim().toLowerCase())) {
      entry.role = source.role.trim().toLowerCase();
    }
  };

  const numbered = new Map();
  const unnumbered = [];
  for (const it of pool) {
    if (!it || typeof it !== 'object') continue;
    const rawStep = Number(it.step_order);
    const hasStep = Number.isInteger(rawStep) && rawStep >= 1 && rawStep <= 10;
    const reason = replaceStepSlotPlaceholders(cleanStepText(it.reason, 180), slotDisplayMap);
    if (!hasStep && !reason) continue;
    const itemId = String(it.id || '').trim();
    const kind = it.kind === 'utility_vector' && it.grenade ? String(it.grenade) : String(it.kind || '');
    const callout = cleanStepText(it.callout_anchor, 60);
    const offsetSec = it.offset_sec !== undefined && Number.isFinite(Number(it.offset_sec))
      ? Math.max(0, Math.min(120, Math.round(Number(it.offset_sec) * 10) / 10))
      : null;
    if (hasStep) {
      if (!numbered.has(rawStep)) {
        const entry = {
          stepOrder: rawStep,
          glyph: formatStratStepBadgeGlyph(rawStep),
          kind,
          reason,
          callout,
          offsetSec,
          actorId: '',
          actorLabel: '',
          displayName: '',
          roleTag: '',
          side: '',
          role: '',
          distanceM: null,
          walkablePathM: null,
          travelSec: null,
          itemIds: itemId ? [itemId] : [],
        };
        applyActorMeta(entry, it);
        const sStep = summaryStepByOrder.get(rawStep);
        if (sStep) {
          applyActorMeta(entry, sStep);
          if (!entry.callout && sStep.callout_anchor) entry.callout = cleanStepText(sStep.callout_anchor, 60);
          if (!entry.reason && sStep.reason) {
            entry.reason = replaceStepSlotPlaceholders(cleanStepText(sStep.reason, 180), slotDisplayMap);
          }
          if (Number.isFinite(Number(sStep.distance_m))) entry.distanceM = Number(sStep.distance_m);
          if (Number.isFinite(Number(sStep.walkable_path_m))) entry.walkablePathM = Number(sStep.walkable_path_m);
          if (Number.isFinite(Number(sStep.travel_sec))) entry.travelSec = Number(sStep.travel_sec);
        }
        numbered.set(rawStep, entry);
      } else {
        const entry = numbered.get(rawStep);
        if (itemId && !entry.itemIds.includes(itemId)) entry.itemIds.push(itemId);
        if (!entry.reason && reason) entry.reason = reason;
        if (!entry.callout && callout) entry.callout = callout;
        if (entry.offsetSec === null && offsetSec !== null) entry.offsetSec = offsetSec;
        applyActorMeta(entry, it);
      }
    } else {
      const entry = {
        stepOrder: null,
        glyph: '•',
        kind,
        reason,
        callout,
        offsetSec,
        actorId: '',
        actorLabel: '',
        displayName: '',
        roleTag: '',
        side: '',
        role: '',
        distanceM: null,
        walkablePathM: null,
        travelSec: null,
        itemIds: itemId ? [itemId] : [],
      };
      applyActorMeta(entry, it);
      unnumbered.push(entry);
    }
  }

  for (const [ord, sStep] of summaryStepByOrder.entries()) {
    if (numbered.has(ord)) continue;
    const entry = {
      stepOrder: ord,
      glyph: formatStratStepBadgeGlyph(ord),
      kind: cleanStepText(sStep.kind, 32),
      reason: replaceStepSlotPlaceholders(cleanStepText(sStep.reason, 180), slotDisplayMap),
      callout: cleanStepText(sStep.callout_anchor, 60),
      offsetSec: null,
      actorId: '',
      actorLabel: '',
      displayName: '',
      roleTag: '',
      side: '',
      role: '',
      distanceM: Number.isFinite(Number(sStep.distance_m)) ? Number(sStep.distance_m) : null,
      walkablePathM: Number.isFinite(Number(sStep.walkable_path_m)) ? Number(sStep.walkable_path_m) : null,
      travelSec: Number.isFinite(Number(sStep.travel_sec)) ? Number(sStep.travel_sec) : null,
      itemIds: [],
    };
    applyActorMeta(entry, sStep);
    numbered.set(ord, entry);
  }

  const ordered = [...numbered.values()].sort((a, b) => a.stepOrder - b.stepOrder);
  const combined = [...ordered, ...unnumbered].slice(0, 12);

  for (const entry of combined) {
    const matches = findMatchingTokens(entry, true);
    if (matches.length) {
      for (const { tok, isBeforeToken } of matches) {
        applyActorMeta(entry, tok);
        if (!isBeforeToken) {
          const tid = String(tok.id || '').trim();
          if (tid && !entry.itemIds.includes(tid)) entry.itemIds.push(tid);
        }
      }
    }
  }
  return combined;
}

function formatGroundingWarningLabel(code, isFa, locale) {
  const c = String(code || '').trim();
  const lc = c.toLowerCase();
  if (lc === 'template_requires_buy') {
    return trBoard(locale, 'stratBoard.groundingWarnBuy', isFa ? 'نیاز به خرید یوتیلیتی' : 'Requires utility buy');
  }
  if (lc === 'unverified') {
    return trBoard(locale, 'stratBoard.groundingWarnUnverified', isFa ? 'موجودی یوتیلیتی نامشخص' : 'Utility inventory unverified');
  }
  if (lc === 'cross_deck_review' || lc === 'cross_deck_utility_review') {
    return trBoard(locale, 'stratBoard.groundingWarnCrossDeck', isFa ? 'بررسی بین دو طبقه' : 'Cross-deck review');
  }
  if (lc === 'long_rotation_duration') {
    return trBoard(locale, 'stratBoard.groundingWarnLongRotation', isFa ? 'زمان چرخش طولانی' : 'Long rotation duration');
  }
  if (lc === 'implausible_throw_distance') {
    return trBoard(locale, 'stratBoard.groundingWarnThrowDist', isFa ? 'فاصله پرتاب غیرعادی' : 'Long throw distance');
  }
  if (lc === 'dead_player_cannot_throw') {
    return trBoard(locale, 'stratBoard.groundingWarnDeadThrow', isFa ? 'پرتاب بازیکن حذف‌شده اصلاح شد' : 'Dead-player throw filtered');
  }
  if (lc === 'demo_verified') {
    return trBoard(locale, 'stratBoard.groundingWarnDemoVerified', isFa ? 'تأییدشده با دمو' : 'Demo-verified');
  }
  return c;
}

function renderGroundingReportBannerHtml(doc, locale) {
  const isFa = locale === 'fa';
  const gr = doc?.grounding_report && typeof doc.grounding_report === 'object' ? doc.grounding_report : null;
  if (!gr) return '';
  const snapped = Number.isInteger(gr.snapped_count) && gr.snapped_count > 0 ? gr.snapped_count : 0;
  const astar = Number.isInteger(gr.astar_routed_count) && gr.astar_routed_count > 0 ? gr.astar_routed_count : 0;
  const rejected = Number.isInteger(gr.rejected_count) && gr.rejected_count > 0 ? gr.rejected_count : 0;
  const warnings = Array.isArray(gr.warnings) ? gr.warnings.map((w) => String(w || '').trim()).filter(Boolean).slice(0, 6) : [];
  if (!snapped && !astar && !rejected && !warnings.length) return '';

  const chips = [];
  if (snapped) {
    chips.push(
      `<span class="sb-grounding-chip is-snap">${esc(
        trBoard(
          locale,
          'stratBoard.groundingSnapped',
          isFa ? `${snapped} نقطه به نزدیک‌ترین مسیر قابل‌حرکت اسنپ شد` : `${snapped} point(s) snapped to walkable path`,
          { count: snapped }
        )
      )}</span>`
    );
  }
  if (astar) {
    chips.push(
      `<span class="sb-grounding-chip is-astar">${esc(
        trBoard(
          locale,
          'stratBoard.groundingAstar',
          isFa ? `${astar} مسیر روی شبکه ناوبری هموار شد` : `${astar} path(s) routed on Nav-Grid`,
          { count: astar }
        )
      )}</span>`
    );
  }
  if (rejected) {
    chips.push(
      `<span class="sb-grounding-chip is-warn">${esc(
        trBoard(
          locale,
          'stratBoard.groundingRejected',
          isFa ? `${rejected} المان نامعتبر حذف شد` : `${rejected} invalid item(s) dropped`,
          { count: rejected }
        )
      )}</span>`
    );
  }
  for (const w of warnings) {
    const label = formatGroundingWarningLabel(w, isFa, locale);
    const lc = w.toLowerCase();
    const tone = lc === 'demo_verified' ? 'is-ok' : 'is-warn';
    chips.push(`<span class="sb-grounding-chip ${tone}">${esc(label)}</span>`);
  }
  return `<div class="sb-grounding-strip" data-sb-grounding-banner role="status" aria-label="${esc(
    trBoard(locale, 'stratBoard.groundingBannerAria', isFa ? 'گزارش کالیبراسیون نقشه' : 'Map grounding report')
  )}">${chips.join('')}</div>`;
}

function renderCoachLocksGuideHtml(locale, isFa) {
  const title = trBoard(locale, 'stratBoard.locksGuideTitle', isFa ? '۴ قفل غیرقابل‌تغییر مربی' : '4 Immutable Scene Locks');
  const locks = [
    {
      id: 'gear',
      title: trBoard(locale, 'stratBoard.lockGearTitle', isFa ? 'موجودی واقعی' : 'Actual Gear'),
      desc: trBoard(locale, 'stratBoard.lockGearDesc', isFa ? 'فقط نارنجک واقعی راند' : 'Owned utility only'),
    },
    {
      id: 'utility',
      title: trBoard(locale, 'stratBoard.lockUtilTitle', isFa ? 'یوتیلیتی فعال' : 'Active Utility'),
      desc: trBoard(locale, 'stratBoard.lockUtilDesc', isFa ? 'اسموک و مولی لحظه قفل' : 'Frozen mid-round util'),
    },
    {
      id: 'opponents',
      title: trBoard(locale, 'stratBoard.lockOpponentTitle', isFa ? 'جای‌گیری حریف' : 'Opponents Locked'),
      desc: trBoard(locale, 'stratBoard.lockOpponentDesc', isFa ? 'حریفان بدون تغییر' : 'Enemies stay frozen'),
    },
    {
      id: 'map',
      title: trBoard(locale, 'stratBoard.lockMapTitle', isFa ? 'موانع و مسیر A*' : 'Nav-Grid & Walls'),
      desc: trBoard(locale, 'stratBoard.lockMapDesc', isFa ? 'بدون عبور از دیوار' : 'No wall-clip paths'),
    },
  ];
  return `<div class="sb-coach-locks-guide" data-sb-locks-guide dir="${isFa ? 'rtl' : 'ltr'}">
    <div class="sb-coach-locks-guide__head">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
      <span>${esc(title)}</span>
    </div>
    <ul class="sb-coach-locks-grid">
      ${locks.map((lk) => `<li class="sb-coach-lock-item" data-sb-lock-rule="${esc(lk.id)}">
        <strong class="sb-coach-lock-item__title">${esc(lk.title)}</strong>
        <span class="sb-coach-lock-item__desc">${esc(lk.desc)}</span>
      </li>`).join('')}
    </ul>
  </div>`;
}

function renderCoachSummarySidebarHtml(doc, locale, { activeStepOrder = null, activeItemIds = [] } = {}) {
  const isFa = locale === 'fa';
  const cs = doc?.coaching_summary && typeof doc.coaching_summary === 'object' ? doc.coaching_summary : null;
  const slotMap = buildSlotDisplayNameMap(doc);
  const prob = replaceStepSlotPlaceholders(cs?.problem_summary ? String(cs.problem_summary).trim() : '', slotMap);
  const fix = replaceStepSlotPlaceholders(cs?.correction_summary ? String(cs.correction_summary).trim() : '', slotMap);
  const out = replaceStepSlotPlaceholders(cs?.expected_outcome ? String(cs.expected_outcome).trim() : '', slotMap);
  const steps = extractBoardCoachSteps(doc);
  const hasBefore = Array.isArray(doc?.beforeItems) && doc.beforeItems.length > 0;
  const isAiUnavailable = String(doc?.ai_patch_status ?? doc?.aiPatchStatus ?? '').trim().toLowerCase() === 'unavailable';
  const showCoachContext = Boolean(doc?.isCoachDraft || doc?.is_coach_draft || hasBefore || isAiUnavailable);
  if (!prob && !fix && !out && !steps.length && !isAiUnavailable && !showCoachContext) return '';

  const badges = [];
  if (isAiUnavailable) {
    badges.push(`<span class="sb-coach-badge is-warn" data-sb-ai-status-badge="unavailable">${esc(trBoard(locale, 'stratBoard.aiUnavailableBadge', isFa ? 'پچ AI ناموجود' : 'AI Patch Unavailable'))}</span>`);
  }
  if (cs?.grounding_mode === 'demo_snapshot') {
    badges.push(`<span class="sb-coach-badge is-demo">${esc(trBoard(locale, 'stratBoard.coachGroundedDemo', isFa ? 'مبتنی بر دمو' : 'Demo-grounded'))}</span>`);
  } else if (cs?.grounding_mode === 'callout_anchored') {
    badges.push(`<span class="sb-coach-badge is-callout">${esc(trBoard(locale, 'stratBoard.coachGroundedCallout', isFa ? 'مبتنی بر کال‌اوت' : 'Callout-anchored'))}</span>`);
  } else if (cs?.grounding_mode === 'schematic') {
    badges.push(`<span class="sb-coach-badge is-schematic">${esc(trBoard(locale, 'stratBoard.coachGroundedSchematic', isFa ? 'طرح شماتیک' : 'Schematic'))}</span>`);
  }
  if (cs?.inventory_check === 'template_requires_buy') {
    badges.push(`<span class="sb-coach-badge is-warn">${esc(trBoard(locale, 'stratBoard.coachInvBuyNeeded', isFa ? 'نیاز به خرید' : 'Buy Required'))}</span>`);
  } else if (cs?.inventory_check === 'unverified') {
    badges.push(`<span class="sb-coach-badge is-muted">${esc(trBoard(locale, 'stratBoard.coachInvUnverified', isFa ? 'موجودی نامشخص' : 'Unverified Gear'))}</span>`);
  }

  const customUnavailableMsg =
    typeof doc?.unavailable_message === 'string' && doc.unavailable_message.trim()
      ? doc.unavailable_message.trim().slice(0, 320)
      : '';
  const unavailableHtml = isAiUnavailable
    ? `<div class="sb-coach-unavailable-banner" data-sb-ai-patch-unavailable role="status" dir="${isFa ? 'rtl' : 'ltr'}">
        <strong class="sb-coach-unavailable-banner__title">${esc(trBoard(locale, 'stratBoard.aiUnavailableTitle', isFa ? 'تحلیل پچ مربی موقتاً در دسترس نیست' : 'AI delta patch is temporarily unavailable'))}</strong>
        <p class="sb-coach-unavailable-banner__body">${esc(customUnavailableMsg || trBoard(locale, 'stratBoard.aiUnavailableBody', isFa ? 'صحنهٔ واقعی فریز‌شده (Before) بدون تغییر و بدون فلش حدسی نمایش داده شده است. پس از آماده بودن کلید یا سهمیهٔ AI دوباره امتحان کنید.' : 'Showing the untouched frozen real Before scene without guess arrows. Retry when your AI key or quota is ready.'))}</p>
      </div>`
    : '';

  const rowsHtml = [
    prob ? `<div class="sb-coach-summary__row is-problem"><span class="sb-coach-summary__lbl">${esc(trBoard(locale, 'stratBoard.coachSummaryProblem', isFa ? 'اشتباه واقعی' : 'Observed Mistake'))}</span><p class="sb-coach-summary__txt" dir="auto">${esc(prob)}</p></div>` : '',
    fix ? `<div class="sb-coach-summary__row is-fix"><span class="sb-coach-summary__lbl">${esc(trBoard(locale, 'stratBoard.coachSummaryCorrection', isFa ? 'پیشنهاد اصلاحی' : 'Suggested Fix'))}</span><p class="sb-coach-summary__txt" dir="auto">${esc(fix)}</p></div>` : '',
    out ? `<div class="sb-coach-summary__row is-outcome"><span class="sb-coach-summary__lbl">${esc(trBoard(locale, 'stratBoard.coachSummaryOutcome', isFa ? 'نتیجهٔ موردانتظار' : 'Expected Outcome'))}</span><p class="sb-coach-summary__txt" dir="auto">${esc(out)}</p></div>` : '',
  ].filter(Boolean).join('');

  const stepsHtml = steps.length
    ? `<div class="sb-coach-steps">
        <span class="sb-coach-steps__heading">${esc(trBoard(locale, 'stratBoard.coachStepsHeading', isFa ? 'گام‌های روی نقشه' : 'Map Steps'))}</span>
        <ol class="sb-coach-steps-list" data-sb-coach-steps>
          ${steps.map((st) => {
            const actorBadgeHtml = renderStepActorBadgeHtml(st, { locale, isFa });
            const metaParts = [formatBoardStepKindLabel(st.kind, isFa, locale)];
            if (st.callout) metaParts.push(st.callout);
            if (st.offsetSec !== null) metaParts.push(`+${st.offsetSec}s`);
            metaParts.push(...formatStepTelemetrySuffix(st));
            const isStepActive =
              (st.stepOrder !== null && activeStepOrder === st.stepOrder) ||
              (st.stepOrder === null && Array.isArray(activeItemIds) && st.itemIds.some((id) => activeItemIds.includes(id)));
            return `<li class="sb-coach-step-item">
              <button
                type="button"
                class="sb-coach-step-btn${isStepActive ? ' is-active' : ''}"
                aria-pressed="${isStepActive ? 'true' : 'false'}"
                data-sb-coach-step="${esc(st.stepOrder !== null ? String(st.stepOrder) : '')}"
                data-sb-coach-step-ids="${esc(st.itemIds.join(','))}"
              >
                <span class="sb-coach-step-glyph" aria-hidden="true">${esc(st.glyph)}</span>
                <span class="sb-coach-step-body">
                  <span class="sb-coach-step-head">${actorBadgeHtml}<span class="sb-coach-step-meta" dir="auto">${esc(metaParts.join(' · '))}</span></span>
                  ${st.reason ? `<span class="sb-coach-step-reason" dir="auto">${esc(st.reason)}</span>` : ''}
                </span>
              </button>
            </li>`;
          }).join('')}
        </ol>
      </div>`
    : '';

  const savedThinking = typeof cs?.thinking_summary === 'string' ? cs.thinking_summary.trim() : '';
  const savedModelUsed = typeof cs?.model_used === 'string' ? cs.model_used.trim() : '';
  const thinkingBoxHtml = savedThinking
    ? `<details class="sb-coach-thinking-box" data-sb-coach-thinking>
        <summary class="sb-coach-thinking-box__summary">
          <span>${esc(trBoard(locale, 'stratBoard.coachThinkingHeading', isFa ? 'فرآیند تفکر مربی هوشمند' : 'AI Coach Reasoning'))}</span>
          ${savedModelUsed ? `<span class="sb-coach-thinking-box__model">${esc(savedModelUsed)}</span>` : ''}
        </summary>
        <p class="sb-coach-thinking-box__body" dir="auto">${esc(savedThinking)}</p>
      </details>`
    : '';

  const locksGuideHtml = showCoachContext ? renderCoachLocksGuideHtml(locale, isFa) : '';
  const titleText = trBoard(locale, 'stratBoard.coachSummaryTitle', isFa ? 'شرح طرح اصلاحی مربی' : 'Coach Tactical Correction');
  return `<section class="sb-coach-summary-card" data-sb-coach-summary-card aria-label="${esc(titleText)}">
    <div class="sb-coach-summary-card__head">
      <h3 class="lineups-spec__label">${esc(titleText)}</h3>
      ${badges.length ? `<div class="sb-coach-badges">${badges.join('')}</div>` : ''}
    </div>
    ${unavailableHtml}
    ${rowsHtml ? `<div class="sb-coach-summary__grid">${rowsHtml}</div>` : ''}
    ${thinkingBoxHtml}
    ${stepsHtml}
    ${locksGuideHtml}
  </section>`;
}

function renderFullscreenSymbolLegendHtml(locale, isFa) {
  const legendAria = trBoard(locale, 'stratBoard.legendAria', isFa ? 'راهنمای نمادهای نقشه' : 'Map symbol legend');
  const items = [
    { cls: 'is-focus', glyph: '★', key: 'stratBoard.legendFocus', fallback: isFa ? 'بازیکن هدف' : 'Focus' },
    { cls: 'is-victim', glyph: '✕', key: 'stratBoard.legendVictim', fallback: isFa ? 'قربانی' : 'Victim' },
    { cls: 'is-killer', glyph: '⌖', key: 'stratBoard.legendKiller', fallback: isFa ? 'قاتل' : 'Killer' },
    { cls: 'is-trader', glyph: 'TR', key: 'stratBoard.legendTrader', fallback: isFa ? 'تریدر' : 'Trader' },
    { cls: 'is-lock', glyph: '🔒', key: 'stratBoard.legendLocked', fallback: isFa ? 'قفل‌شده' : 'Locked' },
    { cls: 'is-ct', glyph: 'CT', key: 'stratBoard.legendCt', fallback: isFa ? 'تیم CT' : 'CT' },
    { cls: 'is-t', glyph: 'T', key: 'stratBoard.legendT', fallback: isFa ? 'تیم T' : 'T' },
    { cls: 'is-fov', glyph: '◔', key: 'stratBoard.legendFov', fallback: isFa ? 'زاویه دید' : 'FOV' },
    { cls: 'is-smoke', glyph: 'S', key: 'stratBoard.legendSmoke', fallback: isFa ? 'اسموک' : 'Smoke' },
    { cls: 'is-flash', glyph: 'F', key: 'stratBoard.legendFlash', fallback: isFa ? 'فلش' : 'Flash' },
    { cls: 'is-molotov', glyph: 'M', key: 'stratBoard.legendMolotov', fallback: isFa ? 'مولوتف' : 'Molotov' },
    { cls: 'is-he', glyph: 'H', key: 'stratBoard.legendHe', fallback: isFa ? 'HE' : 'HE' },
    { cls: 'is-c4', glyph: 'C4', key: 'stratBoard.legendC4', fallback: isFa ? 'بمب' : 'Bomb' },
  ];
  return `<div class="sb-fs-legend" data-sb-fs-legend role="note" aria-label="${esc(legendAria)}" dir="${isFa ? 'rtl' : 'ltr'}">
    ${items.map((it) => `<span class="sb-fs-legend__item"><span class="sb-fs-legend__glyph ${it.cls}" aria-hidden="true">${it.glyph}</span><span>${esc(trBoard(locale, it.key, it.fallback))}</span></span>`).join('')}
    <span class="sb-fs-legend__item"><span class="sb-fs-legend__line is-before" aria-hidden="true"></span><span>${esc(trBoard(locale, 'stratBoard.legendBeforeArrow', isFa ? 'مسیر واقعی' : 'Before'))}</span></span>
    <span class="sb-fs-legend__item"><span class="sb-fs-legend__line is-after" aria-hidden="true"></span><span>${esc(trBoard(locale, 'stratBoard.legendAfterArrow', isFa ? 'پیشنهاد مربی' : 'After'))}</span></span>
  </div>`;
}

function getStratToolIconSvg(toolId, size = 19) {
  const s = Number(size) || 19;
  const wrap = (inner) =>
    `<svg class="sb-tool-svg" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  switch (String(toolId || '')) {
    case 'pan':
      // Open grab hand
      return wrap('<path d="M18 11.2V6.6a1.4 1.4 0 0 0-2.8 0V10"/><path d="M15.2 9.8V4.6a1.4 1.4 0 0 0-2.8 0V10"/><path d="M12.4 9.8V5.6a1.4 1.4 0 0 0-2.8 0V12"/><path d="M9.6 12.2v-1.4a1.4 1.4 0 0 0-2.8 0v4.1a6 6 0 0 0 11.2 2.9c.7-1.1 1-2.4 1-3.7v-2.9a1.4 1.4 0 0 0-2.8 0"/>');
    case 'select':
      // Clean pointer arrow
      return wrap('<path d="M5 3.5 18.8 11l-6.1 1.7-2.2 6.2L5 3.5Z"/>');
    case 'token':
      // Player silhouette inside circular badge
      return wrap('<circle cx="12" cy="12" r="9.4"/><circle cx="12" cy="9.2" r="2.8"/><path d="M6.9 18.1a5.4 5.4 0 0 1 10.2 0"/>');
    case 'arrow':
      // Tactical curved movement arrow with origin node
      return wrap('<circle cx="5" cy="18.5" r="2"/><path d="M6.7 17.1C8.6 12.6 11.7 8.4 18.5 6"/><path d="m13.8 4.8 4.9 1.1-1.2 4.8"/>');
    case 'sightline':
      // Clear FOV cone with crosshair at aim tip
      return wrap('<circle cx="4.5" cy="18.5" r="1.8" fill="currentColor" stroke="none"/><path d="M6 17 15.6 7.4"/><path d="M6.3 18.5 19.6 15.9"/><path d="M13.9 9.1a11 11 0 0 1 2.7 7.3" stroke-dasharray="2.1 2"/><path d="M18.2 3.1v5.6M15.4 5.9h5.6"/>');
    case 'smoke':
      // Smoke canister cylinder with curling smoke plume and ring
      return wrap('<rect x="7.8" y="12.4" width="7.4" height="8.8" rx="1.6"/><path d="M7.8 16h7.4"/><path d="M9.8 12.4v-2h3.4v2"/><path d="M13.2 10.4h2.1v1.7"/><path d="M11.6 8.2c0-1.6 2.8-1.9 2.8-3.5"/><circle cx="17.2" cy="5.1" r="1.7"/>');
    case 'flash':
      // Slim flashbang canister with directional pop sparks
      return wrap('<rect x="8.5" y="10.2" width="7" height="10.8" rx="1.8"/><path d="M8.5 13.7h7M8.5 17.4h7"/><path d="M10.4 10.2V8h3.2v2.2"/><path d="m13.6 8 2 .8"/><path d="M12 2.4v2.3M6.1 4.5l1.6 1.6M17.9 4.5l-1.6 1.6M3.9 10h2.1M18 10h2.1"/>');
    case 'molotov':
      // Fire bottle with liquid level and wick flame
      return wrap('<path d="M10.1 10V6.8h3.8V10c1.9 1.1 3.1 2.9 3.1 5.2v3.3A2.5 2.5 0 0 1 14.5 21h-5A2.5 2.5 0 0 1 7 18.5v-3.3C7 12.9 8.2 11.1 10.1 10Z"/><path d="M7.2 16h9.6"/><path d="M12 6.8c1.4-.9 1.9-2.2 1.2-3.8-.7.9-1.5 1.2-1.9.4-.9 1.1-.9 2.6.7 3.4Z"/>');
    case 'he':
      // Oval frag grenade with grid seams and pull ring
      return wrap('<ellipse cx="12" cy="14.6" rx="5.7" ry="6.6"/><path d="M6.7 12.6h10.6M6.7 16.6h10.6M12 8v13.2"/><path d="M9.8 8V5.4h4.4V8"/><path d="M14.2 5.6h2.1v2.6"/><circle cx="7.9" cy="4.4" r="1.4"/>');
    case 'utility_vector':
      // Parabolic throw arc with arrowhead into landing ring
      return wrap('<circle cx="4.2" cy="18.4" r="1.9" fill="currentColor" stroke="none"/><path d="M5.2 16.3C7.2 5.9 15.6 5.1 18.3 13.4" stroke-dasharray="2.2 2"/><path d="m15.7 11.5 2.7 2.4 1.6-3.2"/><circle cx="18.8" cy="18.2" r="2.6"/>');
    case 'text':
      // Clean map callout pin with note mark
      return wrap('<path d="M12 21s6.5-5.7 6.5-10.4a6.5 6.5 0 1 0-13 0C5.5 15.3 12 21 12 21Z"/><path d="M9.5 9.4h5M12 9.4v4.6"/>');
    case 'eraser':
      // Crisp angled eraser on baseline
      return wrap('<path d="m7.2 20.5-3.7-3.7a1.6 1.6 0 0 1 0-2.3l8.5-8.5a1.6 1.6 0 0 1 2.3 0l4.9 4.9a1.6 1.6 0 0 1 0 2.3L11.8 20.5Z"/><path d="M4 20.5h16.5"/><path d="m9.5 10.6 5.5 5.5"/>');
    default:
      return wrap('<circle cx="12" cy="12" r="4"/>');
  }
}

export function renderStratBoardHtml(uiState, locale = getLocale()) {
  const isFa = locale === 'fa';
  const doc = uiState.doc || normalizeStratDocument();
  const activeTool = uiState.activeTool || 'arrow';
  const activeColor = uiState.activeColor || '#c8f36b';
  const activeToken = uiState.activeToken || 'T1';
  const multiLevel = isMultiLevelStratMap(doc.slug);

  const baseToolDefs = [
    { id: 'arrow', label: trBoard(locale, 'stratBoard.toolArrow', isFa ? 'مسیر / فلش' : 'Path Arrow') },
    { id: 'smoke', label: trBoard(locale, 'stratBoard.toolSmoke', isFa ? 'اسموک' : 'Smoke') },
    { id: 'flash', label: trBoard(locale, 'stratBoard.toolFlash', isFa ? 'فلش' : 'Flash') },
    { id: 'molotov', label: trBoard(locale, 'stratBoard.toolMolotov', isFa ? 'مولوتف' : 'Molotov') },
    { id: 'he', label: trBoard(locale, 'stratBoard.toolHe', isFa ? 'نارنجک HE' : 'HE') },
    { id: 'utility_vector', label: trBoard(locale, 'stratBoard.toolUtilityVector', isFa ? 'بردار پرتاب' : 'Throw Vector') },
    { id: 'token', label: trBoard(locale, 'stratBoard.toolToken', isFa ? 'مهره بازیکن' : 'Player Token') },
    { id: 'sightline', label: trBoard(locale, 'stratBoard.toolSightline', isFa ? 'خط دید (FOV)' : 'Hold Cone (FOV)') },
    { id: 'text', label: trBoard(locale, 'stratBoard.toolText', isFa ? 'یادداشت روی مپ' : 'Map Label') },
    { id: 'select', label: trBoard(locale, 'stratBoard.toolSelect', isFa ? 'جابه‌جایی' : 'Move / Select') },
    { id: 'eraser', label: trBoard(locale, 'stratBoard.toolEraser', isFa ? 'پاک‌کن' : 'Eraser') },
  ];
  const panToolDef = {
    id: 'pan',
    label: trBoard(locale, 'stratBoard.toolPan', isFa ? 'جابه‌جایی نقشه (Pan)' : 'Pan Map'),
  };
  const fsToolDefs = [panToolDef, ...baseToolDefs];

  const isClubMode = Boolean(uiState.clubMode);
  const activeRole = uiState.activeRole ?? 'entry';
  const clubSummary = isClubMode ? buildClubUtilityTimingSummary(doc) : null;
  const layerVis = normalizeLayerVisibility(uiState.layerVisibility);
  const selSuggestedForHl = uiState.selectedItemId
    ? (doc.items || []).find((it) => it.id === uiState.selectedItemId)
    : null;
  const selUtilForHl = uiState.selectedUtilityId
    ? (doc.utilityItems || []).find((u) => u.id === uiState.selectedUtilityId)
    : null;
  const selConeForHl = uiState.selectedSightlineId
    ? (doc.sightlineItems || []).find((s) => s.id === uiState.selectedSightlineId)
    : null;
  const activeSelEntity = selSuggestedForHl || selUtilForHl || selConeForHl || null;
  const stateHlStep = Number(uiState.highlightedStepOrder);
  const activeStepOrder = Number.isInteger(stateHlStep) && stateHlStep >= 1 && stateHlStep <= 10
    ? stateHlStep
    : (Number.isInteger(Number(activeSelEntity?.step_order)) && Number(activeSelEntity.step_order) >= 1 && Number(activeSelEntity.step_order) <= 10
        ? Number(activeSelEntity.step_order)
        : null);
  const activeItemIds = Array.isArray(uiState.highlightedItemIds) && uiState.highlightedItemIds.length
    ? uiState.highlightedItemIds.map(String)
    : (activeSelEntity?.id ? [String(activeSelEntity.id)] : []);
  const svgHtml = renderStratBoardSvgMarkup(doc, {
    draftArrow: uiState.draftArrow,
    draftSightline: uiState.draftSightline,
    draftUtilityVector: uiState.draftUtilityVector,
    selectedItemId: uiState.selectedItemId,
    selectedSightlineId: uiState.selectedSightlineId,
    selectedUtilityId: uiState.selectedUtilityId,
    highlightedStepOrder: activeStepOrder,
    highlightedItemIds: activeItemIds,
    layerVisibility: layerVis,
    clubMode: isClubMode,
    svgViewBox: uiState.isFullscreen ? uiState.fsViewBox : '0 0 1024 1024',
  });

  const textPromptHtml = uiState.textPrompt
    ? `
      <form class="sb-text-popover" data-sb-text-form>
        <label class="text-xs text-secondary" for="sb-map-label-input">${esc(
          trBoard(locale, 'stratBoard.textPromptLabel', isFa ? 'برچسب کوتاه روی نقشه:' : 'Short callout / note label on map:')
        )}</label>
        <div class="sb-text-popover__row">
          <input id="sb-map-label-input" type="text" class="sb-input" maxlength="48" data-sb-text-input value="${esc(
            uiState.textPromptValue || ''
          )}" placeholder="${esc(trBoard(locale, 'stratBoard.textPromptPlaceholder', isFa ? 'مثلاً A Split یا Mid Control' : 'e.g. A Split / Mid Lurker'))}" />
          <button type="submit" class="btn btn--primary btn--sm">${esc(trBoard(locale, 'stratBoard.placeBtn', isFa ? 'افزودن' : 'Place'))}</button>
          <button type="button" class="btn btn--ghost btn--sm" data-sb-action="cancel-text">${esc(trBoard(locale, 'stratBoard.cancelBtn', isFa ? 'لغو' : 'Cancel'))}</button>
        </div>
      </form>`
    : '';

  const hasBefore = Array.isArray(doc.beforeItems) && doc.beforeItems.length > 0;
  const compareMode = hasBefore
    ? (STRAT_COMPARE_MODES.includes(doc.compareMode) ? doc.compareMode : 'overlay')
    : 'after';

  const sourceParts = [];
  if (doc.sourceContext?.roundNumber != null) {
    sourceParts.push(
      isFa ? `راند ${doc.sourceContext.roundNumber}` : `Round ${doc.sourceContext.roundNumber}`
    );
  }
  if (doc.sourceContext?.tick != null) {
    sourceParts.push(
      isFa ? `تیک ${doc.sourceContext.tick}` : `Tick ${doc.sourceContext.tick}`
    );
  } else if (doc.sourceContext?.sec != null) {
    sourceParts.push(
      isFa ? `${Math.round(doc.sourceContext.sec)} ثانیه` : `${Math.round(doc.sourceContext.sec)}s`
    );
  }
  if (doc.sourceContext?.callout) {
    sourceParts.push(doc.sourceContext.callout);
  }
  const sourceMetaLine = sourceParts.join(' · ');
  const replayReturnUrl = buildStratReplayReturnUrl(doc);
  const mistakesReturnUrl = buildStratMistakesReturnUrl(doc);
  const bannerTitle = doc.isCoachDraft
    ? hasBefore
      ? trBoard(
          locale,
          'stratBoard.beforeAfterTitle',
          isFa
            ? 'پیش‌نمایش سناریوی اصلاحی مربی (قبل / بعد)'
            : 'Coach Before / After Correction Preview'
        )
      : trBoard(
          locale,
          'stratBoard.coachDraftTitle',
          isFa ? 'پیش‌نمایش سناریوی پیشنهادی مربی (آمادهٔ ویرایش)' : 'Coach Suggested Strat Draft (Editable)'
        )
    : doc.sourceContext
      ? trBoard(
          locale,
          'stratBoard.replaySceneTitle',
          isFa
            ? 'صحنهٔ بازپخش ۲بعدی (آمادهٔ مقایسه و اصلاح تاکتیک)'
            : '2D Replay Scene (Ready to Compare & Refine)'
        )
      : trBoard(
          locale,
          'stratBoard.beforeAfterTitle',
          isFa
            ? 'پیش‌نمایش سناریوی اصلاحی مربی (قبل / بعد)'
            : 'Coach Before / After Correction Preview'
        );

  const compareSegHtml = hasBefore
    ? `<div class="sb-compare-seg" role="group" aria-keyshortcuts="B" title="${esc(trBoard(locale, 'stratBoard.compareShortcutHint', isFa ? 'کلید میانبر B برای جابه‌جایی سریع بین Overlay / Before / After' : 'Press B to cycle Overlay / Before / After'))}" aria-label="${esc(trBoard(locale, 'stratBoard.compareAria', isFa ? 'حالت نمایش قبل و بعد' : 'Before and After compare view'))}">
        <button type="button" class="sb-compare-btn${compareMode === 'overlay' ? ' is-active' : ''}" data-sb-compare-mode="overlay" aria-pressed="${compareMode === 'overlay' ? 'true' : 'false'}">${esc(trBoard(locale, 'stratBoard.compareOverlay', isFa ? 'مقایسه هم‌زمان' : 'Overlay'))}</button>
        <button type="button" class="sb-compare-btn is-before${compareMode === 'before' ? ' is-active' : ''}" data-sb-compare-mode="before" aria-pressed="${compareMode === 'before' ? 'true' : 'false'}">${esc(trBoard(locale, 'stratBoard.compareBefore', isFa ? 'موقعیت واقعی (Before)' : 'Before (Actual)'))}</button>
        <button type="button" class="sb-compare-btn is-after${compareMode === 'after' ? ' is-active' : ''}" data-sb-compare-mode="after" aria-pressed="${compareMode === 'after' ? 'true' : 'false'}">${esc(trBoard(locale, 'stratBoard.compareAfter', isFa ? 'پیشنهاد مربی (After)' : 'After (Suggested)'))}</button>
      </div>`
    : '';

  const mistakesBackBtnHtml = mistakesReturnUrl
    ? `<a
        href="${esc(mistakesReturnUrl)}"
        class="sb-replay-back-btn sb-mistakes-back-btn"
        data-nav-link
        data-sb-action="back-to-mistakes"
        data-sb-mistakes-url="${esc(mistakesReturnUrl)}"
      >
        <span aria-hidden="true">${isFa ? '↪' : '↩'}</span>
        <span>${esc(trBoard(locale, 'stratBoard.backToMistakes', isFa ? 'بازگشت به تب بررسی راندها' : 'Back to Round Review tab'))}</span>
      </a>`
    : '';

  const replayBackBtnHtml = replayReturnUrl
    ? `<a
        href="${esc(replayReturnUrl)}"
        class="sb-replay-back-btn"
        data-nav-link
        data-sb-action="back-to-replay"
        data-sb-replay-url="${esc(replayReturnUrl)}"
      >
        <span aria-hidden="true">${isFa ? '↪' : '↩'}</span>
        <span>${esc(trBoard(locale, 'stratBoard.backToReplay', isFa ? 'بازگشت به همان لحظه در بازپخش ۲بعدی' : 'Back to exact 2D Replay moment'))}</span>
      </a>`
    : '';

  const isPendingCoachDraft = Boolean(doc.isCoachDraft);
  const canResetCoachDraft =
    isPendingCoachDraft &&
    Array.isArray(uiState.originalCoachDraftItems) &&
    isSuggestedItemsModified(doc.items, uiState.originalCoachDraftItems);

  const hitlBarHtml = isPendingCoachDraft
    ? `
      <div class="sb-hitl-bar" data-sb-hitl-bar role="region" aria-label="${esc(trBoard(locale, 'stratBoard.hitlBadgePending', isFa ? 'در انتظار تأیید' : 'Awaiting Review'))}">
        <p class="sb-hitl-hint">${esc(
          trBoard(
            locale,
            'stratBoard.hitlHint',
            isFa
              ? 'پیش از پذیرش، تفاوت قبل/بعد را بررسی کنید؛ هر المان پیشنهادی را می‌توانید با ابزار جابه‌جایی حرکت دهید یا حذف کنید. بدون تأیید و ذخیرهٔ شما چیزی ثبت نمی‌شود.'
              : 'Review the Before/After diff before accepting. Move or delete any suggested element before saving—nothing is committed without your approval.'
          )
        )}</p>
        <div class="sb-hitl-actions">
          <button type="button" class="btn btn--primary btn--sm" data-sb-action="accept-coach-draft">${esc(trBoard(locale, 'stratBoard.hitlAcceptBtn', isFa ? 'تأیید پیشنهاد مربی' : 'Accept Coach Suggestion'))}</button>
          <button type="button" class="btn btn--ghost btn--sm" data-sb-action="reset-coach-draft" ${canResetCoachDraft ? '' : 'disabled'}>${esc(trBoard(locale, 'stratBoard.hitlResetBtn', isFa ? 'بازنشانی پیشنهاد' : 'Reset Draft'))}</button>
          <button type="button" class="btn btn--ghost btn--sm" data-sb-action="discard-coach-draft">${esc(trBoard(locale, 'stratBoard.hitlDiscardBtn', isFa ? 'رد پیشنهاد' : 'Discard Suggestion'))}</button>
        </div>
      </div>`
    : '';

  const selSuggestedItem = selSuggestedForHl;
  const selAnyItem = activeSelEntity;
  const selDeleteAction = selSuggestedItem ? 'delete-item' : selUtilForHl ? 'delete-uvec' : selConeForHl ? 'delete-cone' : '';
  const selItemSummary = selAnyItem
    ? selAnyItem.kind === 'token'
      ? selAnyItem.label || 'Token'
      : selAnyItem.kind === 'text'
        ? selAnyItem.text || 'Label'
        : selAnyItem.kind === 'utility_vector'
          ? (selAnyItem.grenade || 'utility')
          : selAnyItem.kind
    : '';
  const selStepGlyph = selAnyItem?.step_order ? formatStratStepBadgeGlyph(selAnyItem.step_order) : '';
  const selReasonText = typeof selAnyItem?.reason === 'string' ? selAnyItem.reason.replace(/[<>]/g, '').trim() : '';
  const selectedReasonHtml = selReasonText
    ? `<span class="sb-selected-item-bar__reason" data-sb-selected-reason dir="auto">${selStepGlyph ? `<span class="sb-selected-item-bar__step" aria-hidden="true">${esc(selStepGlyph)}</span> ` : ''}${esc(selReasonText)}</span>`
    : '';
  const selectedTokenRoleHtml = isClubMode && selSuggestedItem?.kind === 'token'
    ? `<div class="sb-selected-item-roles" role="group" aria-label="${esc(trBoard(locale, 'stratBoard.clubTokenRoleLabel', isFa ? 'نقش مهره:' : 'Token role:'))}">
        <span class="text-xs text-muted">${esc(trBoard(locale, 'stratBoard.clubTokenRoleLabel', isFa ? 'نقش مهره:' : 'Token role:'))}</span>
        ${STRAT_CLUB_ROLES.map((rk) => {
          const rm = STRAT_CLUB_ROLE_META[rk];
          const isCur = selSuggestedItem.role === rk;
          return `<button type="button" class="sb-role-chip${isCur ? ' is-active' : ''}" style="--sb-role-color:${esc(rm.color)}" data-sb-assign-role="${esc(rk)}" aria-pressed="${isCur ? 'true' : 'false'}"><span class="sb-role-chip__dot"></span><span>${esc(trBoard(locale, rm.i18nKey, rk))}</span></button>`;
        }).join('')}
        <button type="button" class="sb-role-chip${!selSuggestedItem.role ? ' is-active' : ''}" data-sb-assign-role="" aria-pressed="${!selSuggestedItem.role ? 'true' : 'false'}">${esc(trBoard(locale, 'stratBoard.clubRoleNone', isFa ? 'بدون نقش' : 'No role'))}</button>
      </div>`
    : '';
  const selectedItemBarHtml = selAnyItem
    ? `
      <div class="sb-selected-item-bar" data-sb-selected-item-bar${selAnyItem.step_order ? ` data-sb-selected-step="${esc(String(selAnyItem.step_order))}"` : ''}>
        <span class="sb-selected-item-bar__label">${esc(trBoard(locale, 'stratBoard.selectedItemLabel', isFa ? 'المان انتخاب‌شده:' : 'Selected element:'))} <strong>${esc(selItemSummary)}</strong></span>
        ${selectedReasonHtml}
        ${selectedTokenRoleHtml}
        ${selDeleteAction ? `<button type="button" class="btn btn--ghost btn--sm" data-sb-action="${esc(selDeleteAction)}">${esc(trBoard(locale, 'stratBoard.selectedItemDeleteBtn', isFa ? 'حذف المان' : 'Delete Element'))}</button>` : ''}
      </div>`
    : '';

  const groundingBannerHtml = renderGroundingReportBannerHtml(doc, locale);
  const resolvedBannerTitle = (hasBefore || doc.isCoachDraft || doc.sourceContext)
    ? bannerTitle
    : trBoard(locale, 'stratBoard.groundingStandaloneTitle', isFa ? 'گزارش اعتبارسنجی فضایی نقشه' : 'Spatial Grounding Report');
  const draftBannerOnlyHtml = (hasBefore || doc.isCoachDraft || doc.sourceContext || groundingBannerHtml)
    ? `
      <div class="sb-draft-banner${isPendingCoachDraft ? ' is-hitl-pending' : ''}" data-sb-draft-banner>
        <div class="sb-draft-banner__info">
          <div class="sb-draft-banner__head">
            <strong class="sb-draft-banner__title">${esc(resolvedBannerTitle)}</strong>
            ${
              isPendingCoachDraft
                ? `<span class="sb-hitl-badge" data-sb-hitl-badge>${esc(trBoard(locale, 'stratBoard.hitlBadgePending', isFa ? 'در انتظار تأیید' : 'Awaiting Review'))}</span>`
                : ''
            }
          </div>
          ${
            sourceMetaLine
              ? `<span class="sb-draft-banner__meta num dir-ltr">${esc(sourceMetaLine)}</span>`
              : ''
          }
          ${
            hasBefore
              ? `<span class="sb-compare-legend num">
                  <span class="sb-legend-item is-before"><i aria-hidden="true"></i>${esc(trBoard(locale, 'stratBoard.legendBefore', isFa ? `قبل (${doc.beforeItems.length})` : `Before (${doc.beforeItems.length})`, { count: doc.beforeItems.length }))}</span>
                  <span aria-hidden="true">·</span>
                  <span class="sb-legend-item is-after"><i aria-hidden="true"></i>${esc(trBoard(locale, 'stratBoard.legendAfter', isFa ? `بعد (${doc.items.length})` : `After (${doc.items.length})`, { count: doc.items.length }))}</span>
                </span>`
              : ''
          }
        </div>
        ${
          compareSegHtml || replayBackBtnHtml || mistakesBackBtnHtml
            ? `<div class="sb-draft-banner__actions">${mistakesBackBtnHtml}${replayBackBtnHtml}${compareSegHtml}</div>`
            : ''
        }
        ${groundingBannerHtml}
        ${hitlBarHtml}
      </div>`
    : '';
  const draftCompareBarHtml = `${draftBannerOnlyHtml}${selectedItemBarHtml}`;

  const isFullscreen = Boolean(uiState.isFullscreen);
  const expandLabel = trBoard(locale, 'stratBoard.expandFullscreen', isFa ? 'تمام‌صفحه' : 'Fullscreen');
  const exitLabel = trBoard(locale, 'stratBoard.exitFullscreen', isFa ? 'بستن تمام‌صفحه' : 'Exit Fullscreen');
  const expandAria = trBoard(
    locale,
    'stratBoard.expandFullscreenAria',
    isFa ? 'باز کردن تخته تاکتیک در حالت تمام‌صفحه' : 'Open Strat Board in fullscreen mode'
  );
  const exitAria = trBoard(
    locale,
    'stratBoard.exitFullscreenAria',
    isFa ? 'خروج از حالت تمام‌صفحه تخته تاکتیک' : 'Exit Strat Board fullscreen mode'
  );
  const fullscreenBoardAria = trBoard(
    locale,
    'stratBoard.fullscreenBoardAria',
    isFa ? 'نمای تمام‌صفحه تخته تاکتیک' : 'Fullscreen Strat Board workspace'
  );
  const toolsAriaLabel = trBoard(locale, 'stratBoard.toolsAria', isFa ? 'ابزارهای رسم تاکتیک' : 'Strat board drawing tools');
  const coachSummaryTitle = trBoard(locale, 'stratBoard.coachSummaryTitle', isFa ? 'شرح طرح اصلاحی مربی' : 'Coach Tactical Correction');
  const stageHintText = trBoard(
    locale,
    'stratBoard.stageHint',
    isFa
      ? 'روی دسکتاپ بکشید یا با لمس موبایل بکشید و رها کنید. در ابزار «جابه‌جایی» می‌توانید مهره‌ها، نارنجک‌ها و برچسب‌ها را جابه‌جا کنید.'
      : 'Drag on desktop or swipe on mobile touch screens to draw paths. Switch to "Move / Select" to drag tokens, utility icons, or labels.'
  );
  const expandHintText = trBoard(
    locale,
    'stratBoard.fullscreenExpandHint',
    isFa
      ? 'برای بزرگ‌نمایی تمام‌صفحه روی نقشه یا دکمهٔ تمام‌صفحه کلیک کنید.'
      : 'Click the map or Fullscreen button to expand the tactical board.'
  );

  const metaFieldsHtml = `
    <input
      type="text"
      class="sb-input sb-input--title"
      data-sb-title
      maxlength="100"
      value="${esc(doc.title)}"
      aria-label="${esc(trBoard(locale, 'stratBoard.titleAria', isFa ? 'عنوان استراتژی' : 'Strategy title'))}"
      placeholder="${esc(trBoard(locale, 'stratBoard.titlePlaceholder', isFa ? 'عنوان تاکتیک (مثلاً A Split Default)' : 'Strategy title (e.g. A Split Default)'))}"
    />
    <select class="sb-select" data-sb-map aria-label="${esc(trBoard(locale, 'stratBoard.mapAria', isFa ? 'انتخاب مپ تخته تاکتیک' : 'Select strat board map'))}">
      ${ACTIVE_DUTY_MAPS.map(
        (m) => `<option value="${esc(m.slug)}"${doc.slug === m.slug ? ' selected' : ''}>${esc(m.label)}</option>`
      ).join('')}
    </select>
    <div class="lineups-seg" role="group" aria-label="${esc(trBoard(locale, 'stratBoard.sideAria', isFa ? 'ساید تاکتیک' : 'Strategy side'))}">
      <button type="button" class="lineups-seg__btn is-t${doc.side === 'T' ? ' is-active' : ''}" data-sb-side="T">T</button>
      <button type="button" class="lineups-seg__btn is-ct${doc.side === 'CT' ? ' is-active' : ''}" data-sb-side="CT">CT</button>
    </div>
    ${
      multiLevel
        ? `<div class="lineups-level-seg" role="group" aria-label="${esc(trBoard(locale, 'stratBoard.floorAria', isFa ? 'انتخاب طبقه' : 'Select floor'))}">
            <button type="button" class="lineups-level-btn${doc.level === 'upper' ? ' is-active' : ''}" data-sb-level="upper">${esc(trBoard(locale, 'stratBoard.floorUpper', isFa ? 'بالا' : 'Upper'))}</button>
            <button type="button" class="lineups-level-btn${doc.level === 'lower' ? ' is-active' : ''}" data-sb-level="lower">${esc(trBoard(locale, 'stratBoard.floorLower', isFa ? 'پایین' : 'Lower'))}</button>
          </div>`
        : ''
    }`;

  const historyActionsHtml = `
    <div class="sb-history-actions">
      <button type="button" class="btn btn--ghost btn--sm" data-sb-action="undo" ${uiState.canUndo ? '' : 'disabled'}>${esc(trBoard(locale, 'stratBoard.undo', isFa ? 'برگشت (Undo)' : 'Undo'))}</button>
      <button type="button" class="btn btn--ghost btn--sm" data-sb-action="redo" ${uiState.canRedo ? '' : 'disabled'}>${esc(trBoard(locale, 'stratBoard.redo', isFa ? 'بازگشت مجدد (Redo)' : 'Redo'))}</button>
      <button type="button" class="btn btn--ghost btn--sm" data-sb-action="clear" ${doc.items.length || doc.beforeItems?.length || doc.utilityItems?.length || doc.sightlineItems?.length || doc.timingItems?.length || doc.notes ? '' : 'disabled'}>${esc(trBoard(locale, 'stratBoard.clear', isFa ? 'پاک‌کردن بوم' : 'Clear'))}</button>
    </div>`;

  const toolsButtonsHtml = baseToolDefs
    .map(
      (tl) =>
        `<button type="button" class="sb-tool-btn${activeTool === tl.id ? ' is-active' : ''}" data-sb-tool="${tl.id}" aria-pressed="${activeTool === tl.id ? 'true' : 'false'}" title="${esc(tl.label)}" aria-label="${esc(tl.label)}"><span class="sb-tool-btn__icon" aria-hidden="true">${getStratToolIconSvg(tl.id, 17)}</span><span class="sb-tool-btn__lbl">${esc(tl.label)}</span></button>`
    )
    .join('');

  const fsToolsButtonsHtml = fsToolDefs
    .map(
      (tl) =>
        `<button type="button" class="sb-tool-btn sb-tool-btn--icon${activeTool === tl.id ? ' is-active' : ''}" data-sb-tool="${tl.id}" aria-pressed="${activeTool === tl.id ? 'true' : 'false'}" title="${esc(tl.label)}" aria-label="${esc(tl.label)}">${getStratToolIconSvg(tl.id, 19)}</button>`
    )
    .join('');

  const colorsPickerHtml = `
    <div class="sb-colors" role="group" aria-label="${esc(trBoard(locale, 'stratBoard.colorsAria', isFa ? 'رنگ مسیر و برچسب' : 'Path color'))}">
      ${STRAT_PALETTE.map((c) => {
        const colorLbl = trBoard(locale, c.i18nKey, isFa ? c.labelFa : c.labelEn);
        return `<button type="button" class="sb-color-dot${activeColor === c.hex ? ' is-active' : ''}" data-sb-color="${c.hex}" title="${esc(colorLbl)}" aria-label="${esc(colorLbl)}" aria-pressed="${activeColor === c.hex ? 'true' : 'false'}"><span style="background:${c.hex}"></span></button>`;
      }).join('')}
    </div>`;

  const tokensPickerHtml = `
    <div class="sb-tokens-picker" role="group" aria-label="${esc(trBoard(locale, 'stratBoard.tokensAria', isFa ? 'انتخاب مهره بازیکن' : 'Select player token'))}">
      ${STRAT_TOKEN_ROSTER.map((tk) => {
        const isCt = tk.startsWith('CT');
        const isSel = activeToken === tk && activeTool === 'token';
        return `<button type="button" class="sb-token-chip is-${isCt ? 'ct' : 't'}${isSel ? ' is-active' : ''}" data-sb-token="${tk}" aria-pressed="${isSel ? 'true' : 'false'}">${tk}</button>`;
      }).join('')}
    </div>`;

  const phasesPickerHtml = `
    <div class="sb-phases-picker" role="group" aria-label="${esc(trBoard(locale, 'stratBoard.phaseAria', isFa ? 'فاز زمانی تاکتیک' : 'Tactical timing phase'))}">
      ${[
        { id: '', label: trBoard(locale, 'stratBoard.phaseNone', isFa ? 'بدون فاز' : 'No phase') },
        { id: 'phase_1', label: '0s' },
        { id: 'phase_2', label: '+3s' },
        { id: 'phase_3', label: '+6s' },
      ]
        .map((ph) => {
          const isSel = (uiState.activePhase || '') === ph.id;
          return `<button type="button" class="sb-phase-chip${isSel ? ' is-active' : ''}" data-sb-phase="${ph.id}" aria-pressed="${isSel ? 'true' : 'false'}">${esc(ph.label)}</button>`;
        })
        .join('')}
    </div>`;

  const rolesPickerHtml = isClubMode
    ? `<div class="sb-roles-picker" role="group" aria-label="${esc(trBoard(locale, 'stratBoard.clubRolesAria', isFa ? 'نقش ۵نفرهٔ بازیکنان کلاب' : 'Club 5-player roles'))}">
        ${STRAT_CLUB_ROLES.map((rk) => {
          const rm = STRAT_CLUB_ROLE_META[rk];
          const isSel = activeRole === rk;
          return `<button type="button" class="sb-role-chip${isSel ? ' is-active' : ''}" style="--sb-role-color:${esc(rm.color)}" data-sb-role="${esc(rk)}" aria-pressed="${isSel ? 'true' : 'false'}"><span class="sb-role-chip__dot"></span><span>${esc(trBoard(locale, rm.i18nKey, rk))}</span></button>`;
        }).join('')}
        <button type="button" class="sb-role-chip${!activeRole ? ' is-active' : ''}" data-sb-role="" aria-pressed="${!activeRole ? 'true' : 'false'}">${esc(trBoard(locale, 'stratBoard.clubRoleNone', isFa ? 'بدون نقش' : 'No role'))}</button>
        <button type="button" class="btn btn--ghost btn--sm sb-role-preset-btn" data-sb-action="club-5role-preset" title="${esc(trBoard(locale, 'stratBoard.clubPresetTooltip', isFa ? 'افزودن چیدمان پایهٔ ۵نفره (Entry/Support/AWP/IGL/Lurk) همراه یوتیلیتی همگام' : 'Load a base 5-role formation (Entry/Support/AWP/IGL/Lurk) with phased utility'))}">${esc(trBoard(locale, 'stratBoard.clubPresetBtn', isFa ? 'چیدمان ۵نقش' : '5-Role Preset'))}</button>
      </div>`
    : '';

  const subtoolsInnerHtml = `
    ${colorsPickerHtml}
    ${tokensPickerHtml}
    ${phasesPickerHtml}
    ${rolesPickerHtml}`;

  const fsPopover = isFullscreen ? String(uiState.fsPopover || '') : '';
  const activePhaseChip = uiState.activePhase === 'phase_1' ? '0s' : uiState.activePhase === 'phase_2' ? '+3s' : uiState.activePhase === 'phase_3' ? '+6s' : '⏱';
  const activeRoleMeta = isClubMode && activeRole ? STRAT_CLUB_ROLE_META[activeRole] : null;
  const fsDockHtml = `
    <div class="sb-fs-dock">
      <button type="button" class="sb-tool-btn sb-tool-btn--icon sb-fs-dock-btn${fsPopover === 'colors' ? ' is-active' : ''}" data-sb-fs-popover="colors" aria-expanded="${fsPopover === 'colors' ? 'true' : 'false'}" aria-label="${esc(trBoard(locale, 'stratBoard.colorsAria', isFa ? 'رنگ مسیر و برچسب' : 'Path color'))}" title="${esc(trBoard(locale, 'stratBoard.colorsAria', isFa ? 'رنگ مسیر و برچسب' : 'Path color'))}">
        <span class="sb-fs-dock-swatch" style="background:${esc(activeColor)}"></span>
      </button>
      <button type="button" class="sb-tool-btn sb-tool-btn--icon sb-fs-dock-btn${fsPopover === 'tokens' ? ' is-active' : ''}" data-sb-fs-popover="tokens" aria-expanded="${fsPopover === 'tokens' ? 'true' : 'false'}" aria-label="${esc(trBoard(locale, 'stratBoard.tokensAria', isFa ? 'انتخاب مهره بازیکن' : 'Select player token'))}" title="${esc(trBoard(locale, 'stratBoard.tokensAria', isFa ? 'انتخاب مهره بازیکن' : 'Select player token'))}">
        <span class="sb-fs-dock-pill dir-ltr">${esc(activeToken)}</span>
      </button>
      <button type="button" class="sb-tool-btn sb-tool-btn--icon sb-fs-dock-btn${fsPopover === 'phases' ? ' is-active' : ''}" data-sb-fs-popover="phases" aria-expanded="${fsPopover === 'phases' ? 'true' : 'false'}" aria-label="${esc(trBoard(locale, 'stratBoard.phaseAria', isFa ? 'فاز زمانی تاکتیک' : 'Tactical timing phase'))}" title="${esc(trBoard(locale, 'stratBoard.phaseAria', isFa ? 'فاز زمانی تاکتیک' : 'Tactical timing phase'))}">
        <span class="sb-fs-dock-pill dir-ltr">${esc(activePhaseChip)}</span>
      </button>
      ${
        isClubMode
          ? `<button type="button" class="sb-tool-btn sb-tool-btn--icon sb-fs-dock-btn${fsPopover === 'roles' ? ' is-active' : ''}" data-sb-fs-popover="roles" aria-expanded="${fsPopover === 'roles' ? 'true' : 'false'}" aria-label="${esc(trBoard(locale, 'stratBoard.clubRolesAria', isFa ? 'نقش ۵نفرهٔ بازیکنان کلاب' : 'Club 5-player roles'))}" title="${esc(trBoard(locale, 'stratBoard.clubRolesAria', isFa ? 'نقش ۵نفرهٔ بازیکنان کلاب' : 'Club 5-player roles'))}">
              <span class="sb-fs-dock-pill dir-ltr" style="${activeRoleMeta ? `color:${esc(activeRoleMeta.color)}` : ''}">${esc(activeRoleMeta ? activeRoleMeta.badge : 'RL')}</span>
            </button>`
          : ''
      }
    </div>`;

  const fsPopoverHtml = fsPopover
    ? `<div class="sb-fs-rail-popover" dir="${isFa ? 'rtl' : 'ltr'}" data-sb-fs-popover-panel>
        ${fsPopover === 'colors' ? colorsPickerHtml : fsPopover === 'tokens' ? tokensPickerHtml : fsPopover === 'phases' ? phasesPickerHtml : fsPopover === 'roles' ? rolesPickerHtml : ''}
      </div>`
    : '';

  const compareBadgeHtml = hasBefore
    ? `<div class="sb-stage-compare-badge is-${esc(compareMode)}" aria-hidden="true">
        <span>${esc(
          compareMode === 'before'
            ? trBoard(locale, 'stratBoard.compareBadgeBefore', isFa ? 'Before · واقعی' : 'Before · Actual')
            : compareMode === 'after'
              ? trBoard(locale, 'stratBoard.compareBadgeAfter', isFa ? 'After · پیشنهادی' : 'After · Suggested')
              : trBoard(locale, 'stratBoard.compareBadgeOverlay', isFa ? 'Overlay · مقایسه' : 'Overlay')
        )}</span>
        <kbd class="sb-stage-compare-badge__kbd">B</kbd>
      </div>`
    : '';

  const stageToggleBtnHtml = isFullscreen
    ? ''
    : `
    <button
      type="button"
      class="sb-stage-expand-btn"
      data-sb-action="toggle-fullscreen"
      aria-label="${esc(expandAria)}"
      title="${esc(expandHintText)}"
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/></svg>
      <span>${esc(expandLabel)}</span>
    </button>`;

  const stageWrapHtml = `
    <div class="sb-stage-wrap${isFullscreen ? ' is-fullscreen' : ' is-expandable'}" data-sb-stage-wrap${hasBefore ? ` data-sb-canvas-compare="${esc(compareMode)}"` : ''}>
      ${isFullscreen ? '' : compareBadgeHtml}
      ${stageToggleBtnHtml}
      <div class="sb-stage" data-sb-stage title="${isFullscreen ? '' : esc(expandHintText)}">${svgHtml}</div>
    </div>`;

  const coachSummaryCardHtml = renderCoachSummarySidebarHtml(doc, locale, { activeStepOrder, activeItemIds });

  const notesCardHtml = `
    <div class="sb-notes-card">
      <label class="lineups-spec__label" for="sb-notes-textarea">${esc(trBoard(locale, 'stratBoard.notesLabel', isFa ? 'یادداشت متنی راند / زمان‌بندی' : 'Round Notes & Timing Cues'))}</label>
      <textarea
        id="sb-notes-textarea"
        class="sb-textarea"
        data-sb-notes
        rows="5"
        maxlength="600"
        placeholder="${esc(
          trBoard(
            locale,
            'stratBoard.notesPlaceholder',
            isFa
              ? 'مثلاً: ۱:۲۰ اسموک Window + کانکتور، هم‌زمان دو نفر از پالاس و سه نفر از رمپ وارد می‌شوند...'
              : 'e.g. 1:20 Window & Connector smokes pop, 2 Palace split with 3 A Ramp flash...'
          )
        )}"
      >${esc(doc.notes)}</textarea>
    </div>`;

  const clubSyncCardHtml =
    isClubMode && clubSummary
      ? `<div class="sb-club-sync-card" data-sb-club-sync-card>
          <div class="sb-club-sync-card__head">
            <h3 class="lineups-spec__label">${esc(trBoard(locale, 'stratBoard.clubSyncHeading', isFa ? 'چیدمان ۵نفره و هماهنگی یوتیلیتی' : '5-Role Formation & Utility Sync'))}</h3>
            <span class="lobby-strat-badge is-roles${clubSummary.assignedCount === clubSummary.totalRoles ? ' is-full' : ''}">${esc(trBoard(locale, 'stratBoard.clubRolesFilledBadge', isFa ? `${clubSummary.assignedCount}/${clubSummary.totalRoles} نقش` : `${clubSummary.assignedCount}/${clubSummary.totalRoles} roles`, { count: clubSummary.assignedCount, total: clubSummary.totalRoles }))}</span>
          </div>
          <div class="sb-club-roster-grid" role="group" aria-label="${esc(trBoard(locale, 'stratBoard.clubRoleRosterLabel', isFa ? 'وضعیت ۵ نقش' : '5-Role Coverage'))}">
            ${clubSummary.roles
              .map((r) => `<button type="button" class="sb-club-role-pill${r.assigned ? ' is-assigned' : ''}" style="--sb-role-color:${esc(r.color)}" data-sb-pick-missing-role="${esc(r.role)}">
                <span class="sb-club-role-pill__badge dir-ltr">${esc(r.badge)}</span>
                <span class="sb-club-role-pill__token dir-ltr">${esc(r.assigned ? r.tokenLabel : '+')}</span>
              </button>`)
              .join('')}
          </div>
          <div class="sb-club-timing-block">
            <h4 class="lineups-spec__label">${esc(trBoard(locale, 'stratBoard.clubUtilitySyncLabel', isFa ? 'خط زمان یوتیلیتی همگام' : 'Synchronized Utility Timeline'))}</h4>
            ${
              clubSummary.totalSyncedActions > 0
                ? `<div class="sb-club-timing-list">
                    ${clubSummary.phases
                      .map((ph) => {
                        const phColor = STRAT_PHASE_BADGE_STYLE[ph.phase]?.color || '#F3CE74';
                        const tagsHtml = ph.items.length
                          ? ph.items
                              .map((entry) => {
                                const rBadge = entry.role && STRAT_CLUB_ROLE_META[entry.role] ? STRAT_CLUB_ROLE_META[entry.role].badge : '';
                                return `<span class="sb-club-timing-tag dir-ltr">${rBadge ? `<strong>${esc(rBadge)}</strong> ` : ''}${esc(entry.kind)}</span>`;
                              })
                              .join('')
                          : '<span class="text-xs text-muted">—</span>';
                        return `<div class="sb-club-timing-row" style="--sb-phase-color:${esc(phColor)}">
                          <span class="sb-club-timing-row__offset num dir-ltr">${esc(ph.label)}</span>
                          <div class="sb-club-timing-row__tags">${tagsHtml}</div>
                        </div>`;
                      })
                      .join('')}
                  </div>`
                : `<p class="text-xs text-muted" style="margin:0;">${esc(trBoard(locale, 'stratBoard.clubNoSyncedUtil', isFa ? 'هنوز یوتیلیتی با فاز زمانی (0s / +3s / +6s) ثبت نشده است.' : 'No phased utility (0s / +3s / +6s) placed yet.'))}</p>`
            }
          </div>
        </div>`
      : '';

  const layersCardHtml = `
    <div class="sb-layers-card" role="group" aria-label="${esc(trBoard(locale, 'stratBoard.layersAria', isFa ? 'کنترل نمایش لایه‌های تخته تاکتیک' : 'Strat board layer visibility controls'))}">
      <h3 class="lineups-spec__label">${esc(trBoard(locale, 'stratBoard.layersHeading', isFa ? 'لایه‌های نقشه' : 'Map Layers'))}</h3>
      <div class="sb-layers-list">
        ${[
          { key: 'actual', label: trBoard(locale, 'stratBoard.layerActual', isFa ? 'واقعی (Before)' : 'Actual (Before)'), count: (doc.beforeItems || []).length },
          { key: 'suggested', label: trBoard(locale, 'stratBoard.layerSuggested', isFa ? 'پیشنهادی (After)' : 'Suggested (After)'), count: (doc.items || []).length },
          { key: 'utility', label: trBoard(locale, 'stratBoard.layerUtility', isFa ? 'بردار یوتیلیتی' : 'Utility Vectors'), count: (doc.utilityItems || []).length },
          { key: 'sightlines', label: trBoard(locale, 'stratBoard.layerSightlines', isFa ? 'خط دید (FOV)' : 'Sightlines (FOV)'), count: (doc.sightlineItems || []).length },
          { key: 'timing', label: trBoard(locale, 'stratBoard.layerTiming', isFa ? 'زمان‌بندی' : 'Timing Markers'), count: (doc.timingItems || []).length },
        ]
          .map((ly) => {
            const active = layerVis[ly.key] !== false;
            return `<button type="button" class="sb-layer-toggle${active ? ' is-active' : ''}" data-sb-toggle-layer="${ly.key}" aria-pressed="${active ? 'true' : 'false'}">
              <span class="sb-layer-toggle__name">${esc(ly.label)}</span>
              <span class="sb-layer-toggle__count num">${ly.count}</span>
            </button>`;
          })
          .join('')}
      </div>
    </div>`;

  const coneInspectorHtml = (() => {
    const selCone = uiState.selectedSightlineId
      ? (doc.sightlineItems || []).find((s) => s.id === uiState.selectedSightlineId)
      : null;
    if (activeTool !== 'sightline' && !selCone) return '';
    const cfg = selCone || uiState.sightlineDraft || { angle_deg: -90, fov_deg: 38, length_px: 170, opacity: 0.28 };
    const angleVal = Math.round(Number(cfg.angle_deg ?? -90));
    const fovVal = Math.round(Number(cfg.fov_deg ?? 38));
    const lenVal = Math.round(Number(cfg.length_px ?? 170));
    const opVal = Number(cfg.opacity ?? 0.28).toFixed(2);
    return `<div class="sb-cone-card" data-sb-cone-inspector role="group" aria-label="${esc(trBoard(locale, 'stratBoard.coneInspectorTitle', isFa ? 'تنظیمات مخروط خط دید' : 'Sightline Cone Controls'))}">
      <h3 class="lineups-spec__label">${esc(trBoard(locale, 'stratBoard.coneInspectorTitle', isFa ? 'تنظیمات مخروط خط دید' : 'Sightline Cone Controls'))}</h3>
      <label class="sb-cone-field">
        <span class="sb-cone-field__head"><span>${esc(trBoard(locale, 'stratBoard.coneAngleLabel', isFa ? 'زاویه' : 'Angle'))}</span><strong class="num dir-ltr" data-sb-cone-val="angle_deg">${angleVal}°</strong></span>
        <input type="range" class="sb-cone-range" data-sb-cone-param="angle_deg" min="-180" max="180" step="1" value="${angleVal}" />
      </label>
      <label class="sb-cone-field">
        <span class="sb-cone-field__head"><span>${esc(trBoard(locale, 'stratBoard.coneFovLabel', isFa ? 'گستردگی FOV' : 'FOV Spread'))}</span><strong class="num dir-ltr" data-sb-cone-val="fov_deg">${fovVal}°</strong></span>
        <input type="range" class="sb-cone-range" data-sb-cone-param="fov_deg" min="5" max="140" step="1" value="${fovVal}" />
      </label>
      <label class="sb-cone-field">
        <span class="sb-cone-field__head"><span>${esc(trBoard(locale, 'stratBoard.coneLengthLabel', isFa ? 'طول' : 'Length'))}</span><strong class="num dir-ltr" data-sb-cone-val="length_px">${lenVal}px</strong></span>
        <input type="range" class="sb-cone-range" data-sb-cone-param="length_px" min="20" max="420" step="5" value="${lenVal}" />
      </label>
      <label class="sb-cone-field">
        <span class="sb-cone-field__head"><span>${esc(trBoard(locale, 'stratBoard.coneOpacityLabel', isFa ? 'شفافیت' : 'Opacity'))}</span><strong class="num dir-ltr" data-sb-cone-val="opacity">${opVal}</strong></span>
        <input type="range" class="sb-cone-range" data-sb-cone-param="opacity" min="0.05" max="0.90" step="0.05" value="${opVal}" />
      </label>
      ${selCone ? `<button type="button" class="btn btn--ghost btn--sm" data-sb-action="delete-cone">${esc(trBoard(locale, 'stratBoard.coneDeleteBtn', isFa ? 'حذف مخروط' : 'Delete Cone'))}</button>` : ''}
      <p class="sb-cone-hint">${esc(trBoard(locale, 'stratBoard.coneHint', isFa ? 'برای رسم مخروط زاویهٔ هولد، روی نقطهٔ ایستادن بازیکن کلیک کنید و به سمت خط دید بکشید.' : 'Click where the player holds and drag toward the aim line to place a FOV cone.'))}</p>
    </div>`;
  })();

  const uvecInspectorHtml = (() => {
    const selVec = uiState.selectedUtilityId
      ? (doc.utilityItems || []).find((u) => u.id === uiState.selectedUtilityId)
      : null;
    if (activeTool !== 'utility_vector' && !selVec) return '';
    const cfg = selVec || uiState.uvecDraft || { grenade: 'smoke', radius: 36, throw_style: 'stand' };
    const radVal = Math.round(Number(cfg.radius ?? 36));
    return `<div class="sb-cone-card sb-uvec-card" data-sb-uvec-inspector role="group" aria-label="${esc(trBoard(locale, 'stratBoard.uvecInspectorTitle', isFa ? 'تنظیمات بردار پرتاب یوتیلیتی' : 'Utility Throw Vector Controls'))}">
      <h3 class="lineups-spec__label">${esc(trBoard(locale, 'stratBoard.uvecInspectorTitle', isFa ? 'تنظیمات بردار پرتاب یوتیلیتی' : 'Utility Throw Vector Controls'))}</h3>
      <div class="sb-cone-field">
        <span class="sb-cone-field__head"><span>${esc(trBoard(locale, 'stratBoard.uvecGrenadeLabel', isFa ? 'نوع نارنجک' : 'Grenade Type'))}</span></span>
        <div class="sb-uvec-grenades">
          ${['smoke', 'flash', 'molotov', 'he'].map((gr) => `<button type="button" class="sb-tool-btn${cfg.grenade === gr ? ' is-active' : ''}" data-sb-uvec-grenade="${gr}" aria-pressed="${cfg.grenade === gr ? 'true' : 'false'}">${esc(trBoard(locale, `stratBoard.tool${gr.charAt(0).toUpperCase()}${gr.slice(1)}`, gr))}</button>`).join('')}
        </div>
      </div>
      <label class="sb-cone-field">
        <span class="sb-cone-field__head"><span>${esc(trBoard(locale, 'stratBoard.uvecRadiusLabel', isFa ? 'شعاع اثر' : 'Effect Radius'))}</span><strong class="num dir-ltr" data-sb-uvec-val="radius">${radVal}px</strong></span>
        <input type="range" class="sb-cone-range" data-sb-uvec-param="radius" min="6" max="120" step="2" value="${radVal}" />
      </label>
      <label class="sb-cone-field">
        <span class="sb-cone-field__head"><span>${esc(trBoard(locale, 'stratBoard.uvecThrowStyleLabel', isFa ? 'روش پرتاب' : 'Throw Style'))}</span></span>
        <select class="sb-select" data-sb-uvec-param="throw_style">
          ${['stand', 'jumpthrow', 'runthrow', 'crouch', 'popflash'].map((ts) => `<option value="${ts}"${cfg.throw_style === ts ? ' selected' : ''}>${ts}</option>`).join('')}
        </select>
      </label>
      ${selVec ? `<button type="button" class="btn btn--ghost btn--sm" data-sb-action="delete-uvec">${esc(trBoard(locale, 'stratBoard.uvecDeleteBtn', isFa ? 'حذف بردار' : 'Delete Vector'))}</button>` : ''}
      <p class="sb-cone-hint">${esc(trBoard(locale, 'stratBoard.uvecHint', isFa ? 'از نقطهٔ پرتاب بکشید تا محل فرود و شعاع اثر مشخص شود.' : 'Click at throw origin and drag to the landing spot to set blast radius.'))}</p>
    </div>`;
  })();

  const exportCardHtml = `
    <div class="sb-export-card">
      <h3 class="lineups-spec__label">${esc(trBoard(locale, 'stratBoard.exportHeading', isFa ? 'خروجی و فایل تاکتیک' : 'Export & Strat Files'))}</h3>
      <div class="sb-export-btns">
        <button type="button" class="btn btn--primary btn--sm" data-sb-action="export-png">${esc(trBoard(locale, 'stratBoard.exportPng', isFa ? 'ذخیره تصویر PNG' : 'Export PNG'))}</button>
        <button type="button" class="btn btn--accent-outline btn--sm" data-sb-action="export-json">${esc(trBoard(locale, 'stratBoard.exportJson', isFa ? 'دانلود JSON' : 'Export JSON'))}</button>
        <label class="btn btn--ghost btn--sm sb-import-lbl">
          <span>${esc(trBoard(locale, 'stratBoard.importJson', isFa ? 'بارگذاری JSON' : 'Import JSON'))}</span>
          <input type="file" accept=".json,application/json" data-sb-import-json class="sr-only" />
        </label>
      </div>
      <p class="text-xs text-muted">${esc(
        trBoard(
          locale,
          'stratBoard.elementsCountNote',
          isFa
            ? `${doc.items.length} المان روی نقشه رسم شده است. خروجی PNG شامل نقشه، مسیرها و یادداشت است.`
            : `${doc.items.length} element${doc.items.length === 1 ? '' : 's'} placed on board. PNG export includes map, layers, and notes.`,
          { count: doc.items.length }
        )
      )}</p>
    </div>`;

  if (isFullscreen) {
    const zoomPct = Math.round(Number(uiState.fsZoomPct) || 100);
    const hasCoachNotice = Boolean(coachSummaryCardHtml || isPendingCoachDraft || hasBefore);
    const fsSidebarOpen = Boolean(uiState.fsSidebarOpen);
    const fsStepsOpen = Boolean(uiState.fsStepsOpen);
    const coachSteps = extractBoardCoachSteps(doc);
    const panZoomHintText = trBoard(
      locale,
      'stratBoard.panZoomHint',
      isFa
        ? 'چپ/راست و بالا/پایین: ابزار دست یا ۲ انگشت · زوم: اسکرول یا پینچ · رسم با لمس یا موس'
        : 'Pan: Hand tool or 2-finger drag · Zoom: Wheel or pinch · Draw with touch or mouse'
    );
    const toggleCoachLabel = trBoard(locale, 'stratBoard.toggleCoachPanel', isFa ? 'توضیحات مربی' : 'Coach Panel');
    const closeCoachLabel = trBoard(locale, 'stratBoard.closeCoachPanel', isFa ? 'بستن پنل توضیحات' : 'Close Panel');
    const toggleStepsLabel = trBoard(locale, 'stratBoard.toggleStepsPanel', isFa ? 'مراحل اجرا' : 'Coach Steps');
    const closeStepsLabel = trBoard(locale, 'stratBoard.closeStepsPanel', isFa ? 'بستن فهرست مراحل' : 'Close Steps');
    const stepsPanelTitle = trBoard(locale, 'stratBoard.stepsPanelTitle', isFa ? 'ترتیب مراحل اجرا' : 'Ordered Execution Steps');
    const stepsEmptyLabel = trBoard(
      locale,
      'stratBoard.stepsEmpty',
      isFa ? 'هنوز مرحلهٔ رتبه‌بندی‌شده‌ای برای این نقشه ثبت نشده است.' : 'No ordered coaching steps available for this board yet.'
    );

    const fsStepsPanelHtml = fsStepsOpen
      ? `<div class="sb-fs-steps-panel" data-sb-fs-steps-panel dir="${isFa ? 'rtl' : 'ltr'}" role="region" aria-label="${esc(stepsPanelTitle)}">
          <div class="sb-fs-steps-panel__head">
            <strong>${esc(stepsPanelTitle)}</strong>
            <button type="button" class="btn btn--ghost btn--sm sb-fs-steps-panel__close" data-sb-action="close-fs-steps" aria-label="${esc(closeStepsLabel)}">✕</button>
          </div>
          ${
            coachSteps.length
              ? `<ol class="sb-fs-steps-list" data-sb-coach-steps>
                  ${coachSteps.map((st, idx) => {
                    const stepNum = st.stepOrder !== null ? st.stepOrder : idx + 1;
                    const actorBadgeHtml = renderStepActorBadgeHtml(st, { locale, isFa });
                    const metaParts = [formatBoardStepKindLabel(st.kind, isFa, locale)];
                    if (st.callout) metaParts.push(st.callout);
                    if (st.offsetSec !== null) metaParts.push(`+${st.offsetSec}s`);
                    metaParts.push(...formatStepTelemetrySuffix(st));
                    const isStepActive =
                      (st.stepOrder !== null && activeStepOrder === st.stepOrder) ||
                      (st.stepOrder === null && Array.isArray(activeItemIds) && st.itemIds.some((id) => activeItemIds.includes(id)));
                    return `<li class="sb-coach-step-item">
                      <button
                        type="button"
                        class="sb-coach-step-btn${isStepActive ? ' is-active' : ''}"
                        aria-pressed="${isStepActive ? 'true' : 'false'}"
                        data-sb-coach-step="${esc(st.stepOrder !== null ? String(st.stepOrder) : '')}"
                        data-sb-coach-step-ids="${esc(st.itemIds.join(','))}"
                      >
                        <span class="sb-fs-step-num num" aria-hidden="true">${esc(String(stepNum))}</span>
                        <span class="sb-coach-step-body">
                          <span class="sb-coach-step-head">${actorBadgeHtml}<span class="sb-coach-step-meta" dir="auto">${esc(metaParts.join(' · '))}</span></span>
                          ${st.reason ? `<span class="sb-coach-step-reason" dir="auto">${esc(st.reason)}</span>` : ''}
                        </span>
                      </button>
                    </li>`;
                  }).join('')}
                </ol>`
              : `<p class="sb-fs-steps-empty">${esc(stepsEmptyLabel)}</p>`
          }
        </div>`
      : '';

    const fsLeftControlsHtml = `
      <div class="sb-fs-left-controls" data-sb-fs-left-controls dir="${isFa ? 'rtl' : 'ltr'}">
        <button
          type="button"
          class="btn btn--ghost btn--sm sb-fs-left-btn sb-fs-coach-toggle${fsSidebarOpen ? ' is-active' : ''}${hasCoachNotice ? ' has-coach' : ''}"
          data-sb-action="toggle-fs-sidebar"
          aria-expanded="${fsSidebarOpen ? 'true' : 'false'}"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M15 3v18"/><path d="M8 9h3"/><path d="M8 13h3"/></svg>
          <span>${esc(toggleCoachLabel)}</span>
        </button>
        <button
          type="button"
          class="btn btn--ghost btn--sm sb-fs-left-btn sb-fs-steps-toggle${fsStepsOpen ? ' is-active' : ''}${coachSteps.length ? ' has-steps' : ''}"
          data-sb-action="toggle-fs-steps"
          aria-expanded="${fsStepsOpen ? 'true' : 'false'}"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>
          <span>${esc(toggleStepsLabel)}</span>
          ${coachSteps.length ? `<span class="sb-fs-steps-count num">${coachSteps.length}</span>` : ''}
        </button>
      </div>`;

    return `
      <div class="sb-root is-fullscreen" data-sb-fullscreen-root role="dialog" aria-modal="true" aria-label="${esc(fullscreenBoardAria)}">
        <div class="sb-fs-topbar">
          <div class="sb-meta-fields">${metaFieldsHtml}</div>
          ${compareSegHtml}
          <div class="sb-fs-topbar__end">
            <div class="sb-fs-zoom" role="group" aria-label="${esc(trBoard(locale, 'stratBoard.zoomResetAria', isFa ? 'کنترل زوم و موقعیت نقشه' : 'Map zoom and pan controls'))}">
              <button type="button" class="sb-fs-zoom__btn" data-sb-action="zoom-out" aria-label="${esc(trBoard(locale, 'stratBoard.zoomOut', isFa ? 'کوچک‌نمایی' : 'Zoom out'))}">−</button>
              <span class="sb-fs-zoom__pct tnum" data-sb-zoom-pct>${zoomPct}%</span>
              <button type="button" class="sb-fs-zoom__btn" data-sb-action="zoom-in" aria-label="${esc(trBoard(locale, 'stratBoard.zoomIn', isFa ? 'بزرگ‌نمایی' : 'Zoom in'))}">+</button>
              <button type="button" class="sb-fs-zoom__reset" data-sb-action="zoom-reset" aria-label="${esc(trBoard(locale, 'stratBoard.zoomResetAria', isFa ? 'بازنشانی زوم و موقعیت نقشه' : 'Reset map zoom and pan'))}">${esc(trBoard(locale, 'stratBoard.zoomReset', isFa ? '۱۰۰٪' : 'Reset'))}</button>
            </div>
            ${historyActionsHtml}
            <button type="button" class="btn btn--ghost btn--sm sb-fs-close-btn" data-sb-action="toggle-fullscreen" aria-label="${esc(exitAria)}">
              <span aria-hidden="true">✕</span>
              <span>${esc(exitLabel)}</span>
              <kbd class="sb-fs-kbd">Esc</kbd>
            </button>
          </div>
        </div>

        <div class="sb-fs-body${fsSidebarOpen ? ' is-fs-sidebar-open' : ''}" dir="ltr">
          <aside class="sb-fs-tools" dir="${isFa ? 'rtl' : 'ltr'}" aria-label="${esc(toolsAriaLabel)}">
            <div class="sb-fs-tools__scroll">
              <div class="sb-tools-list sb-tools-list--vertical sb-tools-list--icons" role="group" aria-label="${esc(toolsAriaLabel)}">
                ${fsToolsButtonsHtml}
              </div>
              <div class="sb-subtools sb-subtools--vertical sb-subtools--icons">
                ${fsDockHtml}
              </div>
            </div>
            ${fsPopoverHtml}
          </aside>

          <div class="sb-fs-stage" dir="${isFa ? 'rtl' : 'ltr'}">
            ${textPromptHtml}
            ${selectedItemBarHtml}
            <div class="sb-fs-stage-hud" data-sb-fs-stage-hud dir="${isFa ? 'rtl' : 'ltr'}">
              ${fsLeftControlsHtml}
              ${compareBadgeHtml}
              ${fsStepsPanelHtml}
            </div>
            <div class="sb-fs-panzoom-stage${activeTool === 'pan' ? ' is-pan-tool' : ''}" data-sb-fs-stage>
              <div class="sb-fs-viewport" data-sb-fs-viewport>
                ${stageWrapHtml}
              </div>
            </div>
            ${renderFullscreenSymbolLegendHtml(locale, isFa)}
            <p class="sb-hint sb-hint--fs">${esc(panZoomHintText)}</p>
          </div>

          ${fsSidebarOpen ? '<div class="sb-fs-sidebar-scrim" data-sb-action="close-fs-sidebar" aria-hidden="true"></div>' : ''}

          <aside class="sb-fs-sidebar" dir="${isFa ? 'rtl' : 'ltr'}" aria-label="${esc(coachSummaryTitle)}">
            <div class="sb-fs-sidebar__mobile-head">
              <strong>${esc(coachSummaryTitle)}</strong>
              <button type="button" class="btn btn--ghost btn--sm" data-sb-action="close-fs-sidebar" aria-label="${esc(closeCoachLabel)}">✕</button>
            </div>
            ${coachSummaryCardHtml}
            ${draftBannerOnlyHtml}
            ${notesCardHtml}
            ${clubSyncCardHtml}
            ${layersCardHtml}
            ${coneInspectorHtml}
            ${uvecInspectorHtml}
            ${exportCardHtml}
          </aside>
        </div>
      </div>`;
  }

  return `
    <div class="sb-root">
      <div class="sb-header-bar">
        <div class="sb-meta-fields">${metaFieldsHtml}</div>
        ${historyActionsHtml}
      </div>

      <div class="sb-toolbar">
        <div class="sb-tools-list" role="group" aria-label="${esc(toolsAriaLabel)}">
          ${toolsButtonsHtml}
        </div>
        <div class="sb-subtools">
          ${subtoolsInnerHtml}
        </div>
      </div>

      ${textPromptHtml}

      <div class="sb-workspace">
        <div class="sb-canvas-col">
          ${draftCompareBarHtml}
          ${stageWrapHtml}
          <p class="sb-hint">${esc(stageHintText)}</p>
        </div>

        <aside class="sb-side-col">
          ${coachSummaryCardHtml}
          ${notesCardHtml}
          ${clubSyncCardHtml}
          ${layersCardHtml}
          ${coneInspectorHtml}
          ${uvecInspectorHtml}
          ${exportCardHtml}
        </aside>
      </div>
    </div>`;
}

export function mountStratBoard(hostEl, opts = {}) {
  if (!hostEl) return { unmount: () => {}, getDocument: () => normalizeStratDocument() };

  let disposed = false;
  const history = createStratHistoryController(
    normalizeStratDocument({
      slug: opts.mapSlug || 'mirage',
      side: opts.side || 'T',
      ...(opts.initialDoc || {}),
    })
  );

  const initialDocSnap = history.get();
  const initialHasBefore = Array.isArray(initialDocSnap.beforeItems) && initialDocSnap.beforeItems.length > 0;
  const initialIsCoachDraft = Boolean(initialDocSnap.isCoachDraft);
  const initialLayerVis = normalizeLayerVisibility(opts.initialDoc?.layer_visibility || opts.initialDoc?.layerVisibility);
  const uiState = {
    doc: initialDocSnap,
    activeTool: initialIsCoachDraft ? 'select' : 'arrow',
    activeColor: '#c8f36b',
    activeToken: 'T1',
    activePhase: '',
    clubMode: Boolean(opts.clubMode),
    activeRole: 'entry',
    selectedItemId: '',
    selectedSightlineId: '',
    selectedUtilityId: '',
    highlightedStepOrder: null,
    highlightedItemIds: [],
    draftArrow: null,
    draftSightline: null,
    draftUtilityVector: null,
    sightlineDraft: { angle_deg: -90, fov_deg: 38, length_px: 170, opacity: 0.28 },
    uvecDraft: { grenade: 'smoke', radius: 36, throw_style: 'stand' },
    textPrompt: null,
    textPromptValue: '',
    isFullscreen: false,
    fsPopover: '',
    fsSidebarOpen: false,
    fsStepsOpen: false,
    fsZoomPct: 100,
    originalCoachDraftItems: initialIsCoachDraft ? cloneStratItemsSnapshot(initialDocSnap.items) : null,
    coachDraftStatus: initialIsCoachDraft ? 'pending' : '',
    layerVisibility: initialHasBefore && initialDocSnap.compareMode
      ? applyCompareModeToVisibility(initialDocSnap.compareMode, initialLayerVis)
      : initialLayerVis,
    canUndo: false,
    canRedo: false,
  };

  let activePointerId = null;
  let draggingItemId = '';
  let draggingSightlineId = '';
  let draggingUtilityId = '';
  let dragStartPt = null;
  let dragOrigPos = null;
  let dragOrigVec = null;
  let didDragMove = false;
  let arrowPoints = [];
  let sightlineOrigin = null;
  let uvecOrigin = null;
  let sliderUndoBaseDoc = null;
  let pendingStageTap = null;

  let fsScale = 1;
  let fsTx = 0;
  let fsTy = 0;
  const fsActivePointers = new Map();
  let fsPanState = null;
  let fsPinchState = null;
  let fsIgnoreUntilClear = false;
  let fsSpaceHeld = false;

  const clampFsScale = (s) => Math.max(0.75, Math.min(14, Number(s) || 1));
  const computeTokenScaleForZoom = (scale) => {
    const s = Number(scale) || 1;
    if (s <= 1.35) return 1;
    return Math.round(Math.max(0.24, Math.min(1, 1 / Math.pow(s / 1.25, 0.72))) * 1000) / 1000;
  };

  let preloadedRadarUrlKey = '';
  const ensureCurrentRadarPreloaded = () => {
    const slug = uiState.doc?.slug || 'mirage';
    const lvl = uiState.doc?.level || 'upper';
    const url = resolveStratRadarBgUrl(slug, lvl);
    if (!url || url === preloadedRadarUrlKey) return;
    preloadedRadarUrlKey = url;
    void preloadStratRadarAsset(slug, lvl, () => {
      if (!disposed) updateStageFast();
    });
  };

  const computeCurrentFsViewBox = () => {
    if (!uiState.isFullscreen) return '0 0 1024 1024';
    const pz = hostEl.querySelector?.('[data-sb-fs-stage]');
    const pzRect = pz && typeof pz.getBoundingClientRect === 'function' ? pz.getBoundingClientRect() : null;
    const pzW = Number(pz?.clientWidth) > 60 ? pz.clientWidth : (Number(pzRect?.width) > 60 ? pzRect.width : 0);
    const pzH = Number(pz?.clientHeight) > 60 ? pz.clientHeight : (Number(pzRect?.height) > 60 ? pzRect.height : 0);
    if (pzW <= 60 || pzH <= 60) return '0 0 1024 1024';
    const basePx = Math.max(220, Math.floor(Math.min(pzW - 16, pzH - 16)));
    const scalePx = Math.max(60, basePx * fsScale);
    const vw = (STRAT_CANVAS_SIZE * pzW) / scalePx;
    const vh = (STRAT_CANVAS_SIZE * pzH) / scalePx;
    const cx = 512 - (fsTx * STRAT_CANVAS_SIZE) / scalePx;
    const cy = 512 - (fsTy * STRAT_CANVAS_SIZE) / scalePx;
    const vx = cx - vw / 2;
    const vy = cy - vh / 2;
    return `${vx.toFixed(2)} ${vy.toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}`;
  };

  const applyFsTransform = () => {
    if (!uiState.isFullscreen) return;
    const pct = Math.round(fsScale * 100);
    const tokScale = computeTokenScaleForZoom(fsScale);
    uiState.fsZoomPct = pct;
    const nextViewBox = computeCurrentFsViewBox();
    uiState.fsViewBox = nextViewBox;

    const vp = hostEl.querySelector?.('[data-sb-fs-viewport]');
    if (vp && vp.style) {
      vp.style.width = '100%';
      vp.style.height = '100%';
      vp.style.transform = '';
      if (typeof vp.style.setProperty === 'function') {
        vp.style.setProperty('--sb-tok-scale', String(tokScale));
      }
    }
    const stageEl = hostEl.querySelector?.('[data-sb-stage]');
    const svgEl = stageEl?.querySelector?.('.cs2-sb-svg');
    if (svgEl && typeof svgEl.setAttribute === 'function') {
      svgEl.setAttribute('viewBox', nextViewBox);
    }
    const pctEl = hostEl.querySelector?.('[data-sb-zoom-pct]');
    if (pctEl) pctEl.textContent = `${pct}%`;
  };

  const resetFsTransform = () => {
    fsScale = 1;
    fsTx = 0;
    fsTy = 0;
    uiState.fsZoomPct = 100;
    uiState.fsViewBox = '0 0 1024 1024';
    applyFsTransform();
  };

  const zoomFsAt = (factor, clientX, clientY) => {
    const nextScale = clampFsScale(fsScale * factor);
    if (nextScale === fsScale) return;
    const pz = hostEl.querySelector?.('[data-sb-fs-stage]');
    if (pz && Number.isFinite(clientX) && Number.isFinite(clientY) && typeof pz.getBoundingClientRect === 'function') {
      const rect = pz.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const cx = clientX - (rect.left + rect.width / 2);
        const cy = clientY - (rect.top + rect.height / 2);
        const ratio = nextScale / fsScale;
        fsTx = cx - (cx - fsTx) * ratio;
        fsTy = cy - (cy - fsTy) * ratio;
      }
    }
    fsScale = nextScale;
    applyFsTransform();
  };

  const exitFullscreenCleanup = () => {
    uiState.fsPopover = '';
    uiState.fsSidebarOpen = false;
    uiState.fsStepsOpen = false;
    if (uiState.activeTool === 'pan') uiState.activeTool = 'arrow';
    fsScale = 1;
    fsTx = 0;
    fsTy = 0;
    uiState.fsZoomPct = 100;
    uiState.fsViewBox = '0 0 1024 1024';
    fsActivePointers.clear();
    fsPanState = null;
    fsPinchState = null;
    fsIgnoreUntilClear = false;
    fsSpaceHeld = false;
  };

  const cancelActiveDrawWithoutCommit = () => {
    let needsRefresh = Boolean(uiState.draftArrow || uiState.draftSightline || uiState.draftUtilityVector);
    if (draggingItemId && dragOrigPos) {
      uiState.doc = {
        ...uiState.doc,
        items: uiState.doc.items.map((it) =>
          it.id === draggingItemId ? { ...it, x: dragOrigPos.x, y: dragOrigPos.y } : it
        ),
      };
      needsRefresh = true;
    }
    if (draggingUtilityId && dragOrigVec) {
      uiState.doc = {
        ...uiState.doc,
        utilityItems: (uiState.doc.utilityItems || []).map((u) =>
          u.id === draggingUtilityId
            ? { ...u, origin: { ...dragOrigVec.origin }, landing: { ...dragOrigVec.landing } }
            : u
        ),
      };
      needsRefresh = true;
    }
    if (draggingSightlineId && dragOrigPos) {
      uiState.doc = {
        ...uiState.doc,
        sightlineItems: (uiState.doc.sightlineItems || []).map((s) =>
          s.id === draggingSightlineId ? { ...s, position: { ...dragOrigPos } } : s
        ),
      };
      needsRefresh = true;
    }
    activePointerId = null;
    draggingItemId = '';
    draggingSightlineId = '';
    draggingUtilityId = '';
    dragStartPt = null;
    dragOrigPos = null;
    dragOrigVec = null;
    didDragMove = false;
    arrowPoints = [];
    sightlineOrigin = null;
    uvecOrigin = null;
    uiState.draftArrow = null;
    uiState.draftSightline = null;
    uiState.draftUtilityVector = null;
    if (needsRefresh) updateStageFast();
  };

  const syncBodyFullscreenClass = (open) => {
    if (typeof document === 'undefined' || !document.body?.classList?.toggle) return;
    document.body.classList.toggle('is-sb-fullscreen-open', Boolean(open));
  };

  const getLocaleVal = () => (typeof opts.getLocale === 'function' ? opts.getLocale() : getLocale());

  const syncFromHistory = () => {
    uiState.doc = history.get();
    uiState.canUndo = history.canUndo();
    uiState.canRedo = history.canRedo();
    if (typeof opts.onChange === 'function') opts.onChange(uiState.doc);
  };

  const getStageCoords = (ev) => {
    const stage = hostEl.querySelector('[data-sb-stage]');
    const svg = stage?.querySelector('.cs2-sb-svg');
    if (!svg || typeof svg.getBoundingClientRect !== 'function') return null;
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    let vx = 0;
    let vy = 0;
    let vw = STRAT_CANVAS_SIZE;
    let vh = STRAT_CANVAS_SIZE;
    const rawVb = typeof svg.getAttribute === 'function' ? svg.getAttribute('viewBox') : '';
    const vbParts = rawVb ? String(rawVb).trim().split(/\s+/).map(Number) : null;
    if (vbParts && vbParts.length === 4 && vbParts.every(Number.isFinite) && vbParts[2] > 0 && vbParts[3] > 0) {
      [vx, vy, vw, vh] = vbParts;
    } else if (uiState.isFullscreen) {
      const fsParts = computeCurrentFsViewBox().split(/\s+/).map(Number);
      if (fsParts.length === 4 && fsParts.every(Number.isFinite) && fsParts[2] > 0 && fsParts[3] > 0) {
        [vx, vy, vw, vh] = fsParts;
      }
    }
    const x = clampCoord(vx + ((ev.clientX - rect.left) / rect.width) * vw);
    const y = clampCoord(vy + ((ev.clientY - rect.top) / rect.height) * vh);
    return { x, y };
  };

  const updateStageFast = () => {
    const stage = hostEl.querySelector('[data-sb-stage]');
    if (!stage) return;
    const vb = uiState.isFullscreen ? computeCurrentFsViewBox() : '0 0 1024 1024';
    uiState.fsViewBox = vb;
    stage.innerHTML = renderStratBoardSvgMarkup(uiState.doc, {
      draftArrow: uiState.draftArrow,
      draftSightline: uiState.draftSightline,
      draftUtilityVector: uiState.draftUtilityVector,
      selectedItemId: uiState.selectedItemId,
      selectedSightlineId: uiState.selectedSightlineId,
      selectedUtilityId: uiState.selectedUtilityId,
      highlightedStepOrder: uiState.highlightedStepOrder,
      highlightedItemIds: uiState.highlightedItemIds,
      layerVisibility: uiState.layerVisibility,
      clubMode: Boolean(uiState.clubMode),
      svgViewBox: vb,
    });
    if (uiState.isFullscreen) applyFsTransform();
  };

  const render = () => {
    if (disposed) return;
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    const keepFocusSel = activeEl?.matches?.('[data-sb-title], [data-sb-notes], [data-sb-text-input]')
      ? activeEl.getAttributeNames().includes('data-sb-title')
        ? '[data-sb-title]'
        : activeEl.hasAttribute('data-sb-notes')
          ? '[data-sb-notes]'
          : '[data-sb-text-input]'
      : '';
    const selStart = keepFocusSel ? activeEl.selectionStart : null;
    const selEnd = keepFocusSel ? activeEl.selectionEnd : null;

    syncFromHistory();
    ensureCurrentRadarPreloaded();
    syncBodyFullscreenClass(Boolean(uiState.isFullscreen));
    if (uiState.isFullscreen) {
      uiState.fsViewBox = computeCurrentFsViewBox();
    }
    hostEl.innerHTML = renderStratBoardHtml(uiState, getLocaleVal());
    applyFsTransform();

    if (keepFocusSel) {
      const next = hostEl.querySelector(keepFocusSel);
      if (next && typeof next.focus === 'function') {
        next.focus();
        if (selStart !== null && typeof next.setSelectionRange === 'function') {
          try {
            next.setSelectionRange(selStart, selEnd);
          } catch {}
        }
      }
    }
  };

  const advanceNextToken = (usedLabel) => {
    const list = usedLabel.startsWith('CT')
      ? ['CT1', 'CT2', 'CT3', 'CT4', 'CT5']
      : ['T1', 'T2', 'T3', 'T4', 'T5'];
    const idx = list.indexOf(usedLabel);
    if (idx >= 0 && idx < list.length - 1) uiState.activeToken = list[idx + 1];
  };

  const onPointerDown = (ev) => {
    if (uiState.isFullscreen) {
      if (ev.target?.closest?.('[data-sb-fs-left-controls], [data-sb-fs-steps-panel]')) {
        pendingStageTap = null;
        return;
      }
      const pzStage = ev.target?.closest?.('[data-sb-fs-stage]');
      const isControl = Boolean(ev.target?.closest?.('button, a, input, select, textarea, label'));
      if (pzStage && !isControl) {
        if (uiState.fsPopover) {
          uiState.fsPopover = '';
          render();
          return;
        }
        const ptrKey = ev.pointerId ?? 'mouse';
        fsActivePointers.set(ptrKey, {
          x: Number(ev.clientX ?? 0),
          y: Number(ev.clientY ?? 0),
          pointerType: ev.pointerType || 'mouse',
        });
        if (fsActivePointers.size === 2) {
          cancelActiveDrawWithoutCommit();
          fsPanState = null;
          fsIgnoreUntilClear = true;
          const pts = Array.from(fsActivePointers.values());
          fsPinchState = {
            startDist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
            startScale: fsScale,
            lastCenterX: (pts[0].x + pts[1].x) / 2,
            lastCenterY: (pts[0].y + pts[1].y) / 2,
          };
          ev.preventDefault?.();
          return;
        }
        if (fsIgnoreUntilClear) return;
        const stageHit = ev.target?.closest?.('[data-sb-stage]');
        const shouldPan = uiState.activeTool === 'pan' || ev.button === 1 || fsSpaceHeld || !stageHit;
        if (shouldPan) {
          fsPanState = {
            pointerId: ptrKey,
            startX: Number(ev.clientX ?? 0),
            startY: Number(ev.clientY ?? 0),
            startTx: fsTx,
            startTy: fsTy,
          };
          pzStage.classList?.add?.('is-panning');
          if (typeof pzStage.setPointerCapture === 'function' && ev.pointerId != null) {
            try {
              pzStage.setPointerCapture(ev.pointerId);
            } catch {}
          }
          ev.preventDefault?.();
          return;
        }
      }
    }

    const stage = ev.target?.closest?.('[data-sb-stage]');
    if (!stage) {
      pendingStageTap = null;
      return;
    }
    if (ev.button !== undefined && ev.button !== 0 && ev.pointerType === 'mouse') return;

    const pt = getStageCoords(ev);
    if (!pt) return;
    ev.preventDefault?.();
    pendingStageTap = !uiState.isFullscreen
      ? { ts: Date.now(), startX: Number(ev.clientX ?? 0), startY: Number(ev.clientY ?? 0), mutated: false }
      : null;

    activePointerId = ev.pointerId ?? 'mouse';
    const svgEl = stage.querySelector('.cs2-sb-svg');
    if (svgEl && typeof svgEl.setPointerCapture === 'function' && ev.pointerId != null) {
      try {
        svgEl.setPointerCapture(ev.pointerId);
      } catch {}
    }

    const level = uiState.doc.level || 'upper';
    const hasBeforeNow = Array.isArray(uiState.doc.beforeItems) && uiState.doc.beforeItems.length > 0;
    const isEditingSuggested = ['arrow', 'token', 'text', 'smoke', 'flash', 'molotov', 'he'].includes(uiState.activeTool);
    if (isEditingSuggested && hasBeforeNow && (uiState.doc.compareMode === 'before' || uiState.layerVisibility.suggested === false)) {
      history.replaceWithoutHistory((d) => ({ ...d, compareMode: 'overlay' }));
      uiState.layerVisibility = applyCompareModeToVisibility('overlay', uiState.layerVisibility);
      const locNow = getLocaleVal();
      toast(
        trBoard(
          locNow,
          'stratBoard.compareAutoOverlayToast',
          locNow === 'fa'
            ? 'برای نمایش تغییرات جدید روی بوم، نما به حالت Overlay تغییر کرد.'
            : 'Switched to Overlay view so your new edit is visible.'
        ),
        'info'
      );
      if (uiState.activeTool !== 'arrow') {
        syncFromHistory();
      }
    }

    if (uiState.activeTool === 'arrow') {
      arrowPoints = [pt];
      uiState.draftArrow = {
        kind: 'arrow',
        points: [pt, pt],
        color: uiState.activeColor,
        ...(uiState.activePhase
          ? { phase: uiState.activePhase, offset_sec: STRAT_PHASE_DEFAULT_OFFSETS_SEC[uiState.activePhase] }
          : {}),
      };
      return;
    }

    if (uiState.activeTool === 'utility_vector') {
      if ((uiState.doc.utilityItems || []).length >= STRAT_LIMITS.maxUtilityVectors) {
        const locNow = getLocaleVal();
        toast(trBoard(locNow, 'stratBoard.uvecLimitToast', locNow === 'fa' ? 'سقف مجاز تعداد بردار یوتیلیتی (۶۴) پر شده است.' : 'Maximum utility vector limit (64) reached.'), 'warn');
        activePointerId = null;
        return;
      }
      if (!uiState.layerVisibility.utility) {
        uiState.layerVisibility = { ...uiState.layerVisibility, utility: true };
      }
      uvecOrigin = pt;
      const gType = uiState.uvecDraft.grenade || 'smoke';
      uiState.draftUtilityVector = {
        id: 'draft-uvec',
        kind: 'utility_vector',
        grenade: gType,
        origin: { x: pt.x, y: pt.y },
        landing: { x: pt.x, y: pt.y },
        radius: uiState.uvecDraft.radius || STRAT_UTILITY_DEFAULT_RADII[gType] || 32,
        throw_style: uiState.uvecDraft.throw_style || 'stand',
        side: uiState.doc.side || 'T',
        level,
        ...(uiState.activePhase
          ? { phase: uiState.activePhase, offset_sec: STRAT_PHASE_DEFAULT_OFFSETS_SEC[uiState.activePhase] }
          : {}),
      };
      updateStageFast();
      return;
    }

    if (uiState.activeTool === 'sightline') {
      if ((uiState.doc.sightlineItems || []).length >= STRAT_LIMITS.maxSightlines) {
        const locNow = getLocaleVal();
        toast(trBoard(locNow, 'stratBoard.coneLimitToast', locNow === 'fa' ? 'سقف مجاز تعداد مخروط خط دید (۴۸) پر شده است.' : 'Maximum sightline cone limit (48) reached.'), 'warn');
        activePointerId = null;
        return;
      }
      if (!uiState.layerVisibility.sightlines) {
        uiState.layerVisibility = { ...uiState.layerVisibility, sightlines: true };
      }
      sightlineOrigin = pt;
      uiState.draftSightline = {
        id: 'draft-cone',
        kind: 'sightline_cone',
        position: pt,
        angle_deg: uiState.sightlineDraft.angle_deg,
        fov_deg: uiState.sightlineDraft.fov_deg,
        length_px: uiState.sightlineDraft.length_px,
        opacity: uiState.sightlineDraft.opacity,
        side: uiState.doc.side || 'T',
        color: uiState.activeColor,
        level,
      };
      updateStageFast();
      return;
    }

    const hitRadius = ev.pointerType === 'touch' ? 38 : 26;
    const vecHitRadius = ev.pointerType === 'touch' ? 34 : 22;

    if (uiState.activeTool === 'select') {
      const hit = findStratItemAtPoint(uiState.doc.items, pt.x, pt.y, level, hitRadius);
      if (hit) {
        uiState.selectedItemId = hit.id;
        uiState.selectedSightlineId = '';
        uiState.selectedUtilityId = '';
        draggingSightlineId = '';
        draggingUtilityId = '';
        uiState.highlightedStepOrder = Number.isInteger(Number(hit.step_order)) ? Number(hit.step_order) : null;
        uiState.highlightedItemIds = [hit.id];
        if (hit.kind !== 'arrow') {
          draggingItemId = hit.id;
          dragStartPt = pt;
          dragOrigPos = { x: hit.x, y: hit.y };
          didDragMove = false;
        } else {
          draggingItemId = '';
          dragStartPt = null;
          dragOrigPos = null;
          render();
        }
        return;
      }
      const uvecHit = uiState.layerVisibility.utility
        ? findUtilityVectorAtPoint(uiState.doc.utilityItems || [], pt.x, pt.y, level, vecHitRadius)
        : null;
      if (uvecHit) {
        uiState.selectedItemId = '';
        uiState.selectedSightlineId = '';
        uiState.selectedUtilityId = uvecHit.id;
        uiState.highlightedStepOrder = Number.isInteger(Number(uvecHit.step_order)) ? Number(uvecHit.step_order) : null;
        uiState.highlightedItemIds = [uvecHit.id];
        draggingItemId = '';
        draggingSightlineId = '';
        draggingUtilityId = uvecHit.id;
        dragStartPt = pt;
        dragOrigVec = { origin: { ...uvecHit.origin }, landing: { ...uvecHit.landing } };
        didDragMove = false;
        return;
      }
      const coneHit = uiState.layerVisibility.sightlines
        ? findSightlineAtPoint(uiState.doc.sightlineItems || [], pt.x, pt.y, level, vecHitRadius)
        : null;
      uiState.selectedItemId = '';
      uiState.selectedUtilityId = '';
      draggingItemId = '';
      draggingUtilityId = '';
      if (coneHit) {
        uiState.selectedSightlineId = coneHit.id;
        uiState.highlightedStepOrder = Number.isInteger(Number(coneHit.step_order)) ? Number(coneHit.step_order) : null;
        uiState.highlightedItemIds = [coneHit.id];
        draggingSightlineId = coneHit.id;
        dragStartPt = pt;
        dragOrigPos = { x: coneHit.position.x, y: coneHit.position.y };
        didDragMove = false;
      } else {
        uiState.selectedSightlineId = '';
        uiState.highlightedStepOrder = null;
        uiState.highlightedItemIds = [];
        draggingSightlineId = '';
        dragStartPt = null;
        dragOrigPos = null;
        render();
      }
      return;
    }

    if (uiState.activeTool === 'eraser') {
      const hit = findStratItemAtPoint(uiState.doc.items, pt.x, pt.y, level, hitRadius);
      if (hit) {
        if (pendingStageTap) pendingStageTap.mutated = true;
        history.commit((d) => ({ ...d, items: d.items.filter((it) => it.id !== hit.id) }));
        if (uiState.selectedItemId === hit.id) uiState.selectedItemId = '';
        render();
        activePointerId = null;
        return;
      }
      const uvecHit = uiState.layerVisibility.utility
        ? findUtilityVectorAtPoint(uiState.doc.utilityItems || [], pt.x, pt.y, level, vecHitRadius)
        : null;
      if (uvecHit) {
        if (pendingStageTap) pendingStageTap.mutated = true;
        history.commit((d) => {
          const nextVecs = (d.utilityItems || []).filter((u) => u.id !== uvecHit.id);
          const { utilityItems: _old, ...rest } = d;
          return nextVecs.length ? { ...rest, utilityItems: nextVecs } : rest;
        });
        if (uiState.selectedUtilityId === uvecHit.id) uiState.selectedUtilityId = '';
        render();
        activePointerId = null;
        return;
      }
      const coneHit = uiState.layerVisibility.sightlines
        ? findSightlineAtPoint(uiState.doc.sightlineItems || [], pt.x, pt.y, level, vecHitRadius)
        : null;
      if (coneHit) {
        if (pendingStageTap) pendingStageTap.mutated = true;
        history.commit((d) => {
          const nextCones = (d.sightlineItems || []).filter((s) => s.id !== coneHit.id);
          const { sightlineItems: _old, ...rest } = d;
          return nextCones.length ? { ...rest, sightlineItems: nextCones } : rest;
        });
        if (uiState.selectedSightlineId === coneHit.id) uiState.selectedSightlineId = '';
        render();
      }
      activePointerId = null;
      return;
    }

    if (uiState.activeTool === 'text') {
      if (pendingStageTap) pendingStageTap.mutated = true;
      uiState.textPrompt = { x: pt.x, y: pt.y, level };
      uiState.textPromptValue = '';
      activePointerId = null;
      render();
      const inp = hostEl.querySelector('[data-sb-text-input]');
      if (inp && typeof inp.focus === 'function') inp.focus();
      return;
    }

    if (uiState.activeTool === 'token') {
      if (pendingStageTap) pendingStageTap.mutated = true;
      const tkLabel = uiState.activeToken || 'T1';
      history.commit((d) => {
        const nextItems = d.items.filter(
          (it) => !(it.kind === 'token' && it.label === tkLabel && it.level === level)
        );
        nextItems.push({
          id: makeItemId('tk'),
          kind: 'token',
          label: tkLabel,
          side: tkLabel.startsWith('CT') ? 'CT' : 'T',
          ...(uiState.clubMode && uiState.activeRole ? { role: uiState.activeRole } : {}),
          x: pt.x,
          y: pt.y,
          level,
        });
        return { ...d, items: nextItems };
      });
      advanceNextToken(tkLabel);
      if (uiState.clubMode) uiState.activeRole = getDefaultRoleForToken(uiState.activeToken);
      activePointerId = null;
      render();
      return;
    }

    if (['smoke', 'flash', 'molotov', 'he'].includes(uiState.activeTool)) {
      if (pendingStageTap) pendingStageTap.mutated = true;
      const utilKind = uiState.activeTool;
      history.commit((d) => ({
        ...d,
        items: [
          ...d.items,
          { id: makeItemId(utilKind), kind: utilKind, x: pt.x, y: pt.y, level },
        ],
      }));
      activePointerId = null;
      render();
    }
  };

  const onPointerMove = (ev) => {
    if (uiState.isFullscreen) {
      const ptrKey = ev.pointerId ?? 'mouse';
      if (fsActivePointers.has(ptrKey)) {
        const rec = fsActivePointers.get(ptrKey);
        rec.x = Number(ev.clientX ?? rec.x);
        rec.y = Number(ev.clientY ?? rec.y);
      }
      if (fsPinchState && fsActivePointers.size >= 2) {
        const pts = Array.from(fsActivePointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        fsTx += midX - fsPinchState.lastCenterX;
        fsTy += midY - fsPinchState.lastCenterY;
        fsPinchState.lastCenterX = midX;
        fsPinchState.lastCenterY = midY;
        if (fsPinchState.startDist > 10 && dist > 6) {
          const nextScale = clampFsScale(fsPinchState.startScale * (dist / fsPinchState.startDist));
          zoomFsAt(nextScale / fsScale, midX, midY);
        } else {
          applyFsTransform();
        }
        return;
      }
      if (fsPanState && ptrKey === fsPanState.pointerId) {
        fsTx = fsPanState.startTx + (Number(ev.clientX ?? fsPanState.startX) - fsPanState.startX);
        fsTy = fsPanState.startTy + (Number(ev.clientY ?? fsPanState.startY) - fsPanState.startY);
        applyFsTransform();
        return;
      }
      if (fsIgnoreUntilClear) return;
    }

    if (activePointerId === null) return;
    if (ev.pointerId != null && ev.pointerId !== activePointerId) return;
    if (pendingStageTap && !pendingStageTap.mutated) {
      const tapThreshold = ev.pointerType === 'touch' ? 12 : 8;
      const movedPx = Math.hypot(
        Number(ev.clientX ?? pendingStageTap.startX) - pendingStageTap.startX,
        Number(ev.clientY ?? pendingStageTap.startY) - pendingStageTap.startY
      );
      if (movedPx > tapThreshold) pendingStageTap.mutated = true;
    }
    const pt = getStageCoords(ev);
    if (!pt) return;

    if (uiState.activeTool === 'arrow') {
      const last = arrowPoints[arrowPoints.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 6) {
        arrowPoints.push(pt);
        uiState.draftArrow = {
          kind: 'arrow',
          points: arrowPoints,
          color: uiState.activeColor,
          ...(uiState.activePhase
            ? { phase: uiState.activePhase, offset_sec: STRAT_PHASE_DEFAULT_OFFSETS_SEC[uiState.activePhase] }
            : {}),
        };
        updateStageFast();
      }
      return;
    }

    if (uiState.activeTool === 'sightline' && sightlineOrigin && uiState.draftSightline) {
      const { angle_deg, length_px } = computeConeAngleAndLength(sightlineOrigin, pt, uiState.sightlineDraft.length_px);
      uiState.draftSightline = {
        ...uiState.draftSightline,
        angle_deg,
        length_px,
      };
      updateStageFast();
      return;
    }

    if (uiState.activeTool === 'select' && draggingItemId && dragStartPt && dragOrigPos) {
      const dx = pt.x - dragStartPt.x;
      const dy = pt.y - dragStartPt.y;
      if (Math.hypot(dx, dy) >= 2) didDragMove = true;
      const nextX = clampCoord(dragOrigPos.x + dx);
      const nextY = clampCoord(dragOrigPos.y + dy);
      uiState.doc = {
        ...uiState.doc,
        items: uiState.doc.items.map((it) =>
          it.id === draggingItemId ? { ...it, x: nextX, y: nextY } : it
        ),
      };
      updateStageFast();
      return;
    }

    if (uiState.activeTool === 'utility_vector' && uvecOrigin && uiState.draftUtilityVector) {
      uiState.draftUtilityVector = {
        ...uiState.draftUtilityVector,
        landing: { x: pt.x, y: pt.y },
      };
      updateStageFast();
      return;
    }

    if (uiState.activeTool === 'select' && draggingUtilityId && dragStartPt && dragOrigVec) {
      const dx = pt.x - dragStartPt.x;
      const dy = pt.y - dragStartPt.y;
      if (Math.hypot(dx, dy) >= 2) didDragMove = true;
      const nextOrigin = { x: clampCoord(dragOrigVec.origin.x + dx), y: clampCoord(dragOrigVec.origin.y + dy) };
      const nextLanding = { x: clampCoord(dragOrigVec.landing.x + dx), y: clampCoord(dragOrigVec.landing.y + dy) };
      uiState.doc = {
        ...uiState.doc,
        utilityItems: (uiState.doc.utilityItems || []).map((u) =>
          u.id === draggingUtilityId ? { ...u, origin: nextOrigin, landing: nextLanding } : u
        ),
      };
      updateStageFast();
      return;
    }

    if (uiState.activeTool === 'select' && draggingSightlineId && dragStartPt && dragOrigPos) {
      const dx = pt.x - dragStartPt.x;
      const dy = pt.y - dragStartPt.y;
      if (Math.hypot(dx, dy) >= 2) didDragMove = true;
      const nextX = clampCoord(dragOrigPos.x + dx);
      const nextY = clampCoord(dragOrigPos.y + dy);
      uiState.doc = {
        ...uiState.doc,
        sightlineItems: (uiState.doc.sightlineItems || []).map((s) =>
          s.id === draggingSightlineId ? { ...s, position: { x: nextX, y: nextY } } : s
        ),
      };
      updateStageFast();
    }
  };

  const finishPointer = (ev) => {
    if (uiState.isFullscreen && ev) {
      const ptrKey = ev.pointerId ?? 'mouse';
      fsActivePointers.delete(ptrKey);
      if (fsActivePointers.size < 2) fsPinchState = null;
      if (fsActivePointers.size === 0) fsIgnoreUntilClear = false;
      if (fsPanState && ptrKey === fsPanState.pointerId) {
        const pzStage = hostEl.querySelector?.('[data-sb-fs-stage]');
        pzStage?.classList?.remove?.('is-panning');
        if (pzStage && typeof pzStage.releasePointerCapture === 'function' && ev.pointerId != null) {
          try {
            pzStage.releasePointerCapture(ev.pointerId);
          } catch {}
        }
        fsPanState = null;
        return;
      }
    }

    if (activePointerId === null) return;
    activePointerId = null;
    if (pendingStageTap && ev && !pendingStageTap.mutated) {
      const tapThreshold = ev.pointerType === 'touch' ? 12 : 8;
      const upDist = Math.hypot(
        Number(ev.clientX ?? pendingStageTap.startX) - pendingStageTap.startX,
        Number(ev.clientY ?? pendingStageTap.startY) - pendingStageTap.startY
      );
      if (upDist > tapThreshold) pendingStageTap.mutated = true;
    }

    const expandIfCollapsedTap = () => {
      if (!uiState.isFullscreen && pendingStageTap && !pendingStageTap.mutated) {
        pendingStageTap = null;
        uiState.isFullscreen = true;
        uiState.fsPopover = '';
        render();
        return true;
      }
      return false;
    };

    if (uiState.activeTool === 'arrow') {
      const raw = simplifyStrokePoints(arrowPoints, 10);
      arrowPoints = [];
      uiState.draftArrow = null;
      if (raw.length >= 2) {
        const first = raw[0];
        const last = raw[raw.length - 1];
        if (Math.hypot(last.x - first.x, last.y - first.y) >= 12) {
          if (pendingStageTap) pendingStageTap.mutated = true;
          history.commit((d) => ({
            ...d,
            items: [
              ...d.items,
              {
                id: makeItemId('arr'),
                kind: 'arrow',
                points: raw,
                color: uiState.activeColor,
                level: d.level || 'upper',
                ...(uiState.activePhase
                  ? { phase: uiState.activePhase, offset_sec: STRAT_PHASE_DEFAULT_OFFSETS_SEC[uiState.activePhase] }
                  : {}),
              },
            ],
          }));
        }
      }
      if (expandIfCollapsedTap()) return;
      render();
      return;
    }

    if (uiState.activeTool === 'utility_vector' && uvecOrigin && uiState.draftUtilityVector) {
      const dragSpan = Math.hypot(
        (uiState.draftUtilityVector.landing?.x ?? uvecOrigin.x) - uvecOrigin.x,
        (uiState.draftUtilityVector.landing?.y ?? uvecOrigin.y) - uvecOrigin.y
      );
      if (dragSpan >= 6 && pendingStageTap) pendingStageTap.mutated = true;
      const vec = sanitizeUtilityVectorItem(
        {
          ...uiState.draftUtilityVector,
          id: makeItemId('uvec'),
        },
        { multiLevel: isMultiLevelStratMap(uiState.doc.slug) }
      );
      uvecOrigin = null;
      uiState.draftUtilityVector = null;
      if (vec && (uiState.isFullscreen || dragSpan >= 6)) {
        history.commit((d) => ({
          ...d,
          utilityItems: [...(d.utilityItems || []), vec].slice(0, STRAT_LIMITS.maxUtilityVectors),
        }));
        uiState.selectedUtilityId = vec.id;
        uiState.selectedSightlineId = '';
        uiState.selectedItemId = '';
      }
      if (expandIfCollapsedTap()) return;
      render();
      return;
    }

    if (uiState.activeTool === 'sightline' && sightlineOrigin && uiState.draftSightline) {
      const cone = sanitizeSightlineConeItem(
        {
          ...uiState.draftSightline,
          id: makeItemId('fov'),
        },
        { multiLevel: isMultiLevelStratMap(uiState.doc.slug) }
      );
      sightlineOrigin = null;
      uiState.draftSightline = null;
      if (cone && (uiState.isFullscreen || pendingStageTap?.mutated)) {
        uiState.sightlineDraft = {
          angle_deg: cone.angle_deg,
          fov_deg: cone.fov_deg,
          length_px: cone.length_px,
          opacity: cone.opacity,
        };
        history.commit((d) => ({
          ...d,
          sightlineItems: [...(d.sightlineItems || []), cone].slice(0, STRAT_LIMITS.maxSightlines),
        }));
        uiState.selectedSightlineId = cone.id;
        uiState.selectedUtilityId = '';
        uiState.selectedItemId = '';
      }
      if (expandIfCollapsedTap()) return;
      render();
      return;
    }

    if (uiState.activeTool === 'select' && draggingItemId) {
      const draggedId = draggingItemId;
      const movedItem = uiState.doc.items.find((it) => it.id === draggedId);
      draggingItemId = '';
      dragStartPt = null;
      dragOrigPos = null;
      if (didDragMove && movedItem) {
        if (pendingStageTap) pendingStageTap.mutated = true;
        history.commit((d) => ({
          ...d,
          items: d.items.map((it) => (it.id === draggedId ? movedItem : it)),
        }));
      }
      didDragMove = false;
      if (expandIfCollapsedTap()) return;
      render();
      return;
    }

    if (uiState.activeTool === 'select' && draggingUtilityId) {
      const draggedId = draggingUtilityId;
      const movedVec = (uiState.doc.utilityItems || []).find((u) => u.id === draggedId);
      draggingUtilityId = '';
      dragStartPt = null;
      dragOrigVec = null;
      if (didDragMove && movedVec) {
        if (pendingStageTap) pendingStageTap.mutated = true;
        history.commit((d) => ({
          ...d,
          utilityItems: (d.utilityItems || []).map((u) => (u.id === draggedId ? movedVec : u)),
        }));
      }
      didDragMove = false;
      if (expandIfCollapsedTap()) return;
      render();
      return;
    }

    if (uiState.activeTool === 'select' && draggingSightlineId) {
      const draggedId = draggingSightlineId;
      const movedCone = (uiState.doc.sightlineItems || []).find((s) => s.id === draggedId);
      draggingSightlineId = '';
      dragStartPt = null;
      dragOrigPos = null;
      if (didDragMove && movedCone) {
        if (pendingStageTap) pendingStageTap.mutated = true;
        history.commit((d) => ({
          ...d,
          sightlineItems: (d.sightlineItems || []).map((s) => (s.id === draggedId ? movedCone : s)),
        }));
      }
      didDragMove = false;
      if (expandIfCollapsedTap()) return;
      render();
      return;
    }

    expandIfCollapsedTap();
  };

  const applyDomStepHighlight = (stepOrder, itemIds = []) => {
    const wantStep = Number.isInteger(stepOrder) && stepOrder >= 1 && stepOrder <= 10 ? String(stepOrder) : '';
    const idSet = new Set((Array.isArray(itemIds) ? itemIds : []).map(String).filter(Boolean));
    const svgItems = hostEl.querySelectorAll?.('.cs2-sb-item') || [];
    for (const el of svgItems) {
      if (el.classList?.contains('is-before')) {
        el.classList.remove('is-highlighted');
        continue;
      }
      const elStep = el.getAttribute?.('data-sb-step-order') || '';
      const elId = el.getAttribute?.('data-sb-item-id') || '';
      const match = (wantStep && elStep === wantStep) || (elId && idSet.has(elId));
      el.classList?.toggle?.('is-highlighted', Boolean(match));
    }
    const stepBtns = hostEl.querySelectorAll?.('[data-sb-coach-step]') || [];
    for (const btn of stepBtns) {
      const bStep = btn.getAttribute?.('data-sb-coach-step') || '';
      const bIds = String(btn.getAttribute?.('data-sb-coach-step-ids') || '').split(',').filter(Boolean);
      const match = (wantStep && bStep === wantStep) || (!wantStep && idSet.size > 0 && bIds.some((id) => idSet.has(id)));
      btn.classList?.toggle?.('is-active', Boolean(match));
    }
  };

  const resolvePinnedHighlight = () => {
    const s = Number(uiState.highlightedStepOrder);
    if (Number.isInteger(s) && s >= 1 && s <= 10) return { stepOrder: s, itemIds: uiState.highlightedItemIds || [] };
    if (Array.isArray(uiState.highlightedItemIds) && uiState.highlightedItemIds.length) {
      return { stepOrder: null, itemIds: uiState.highlightedItemIds };
    }
    const sel =
      (uiState.selectedItemId && (uiState.doc.items || []).find((i) => i.id === uiState.selectedItemId)) ||
      (uiState.selectedUtilityId && (uiState.doc.utilityItems || []).find((i) => i.id === uiState.selectedUtilityId)) ||
      (uiState.selectedSightlineId && (uiState.doc.sightlineItems || []).find((i) => i.id === uiState.selectedSightlineId)) ||
      null;
    if (sel) {
      const ss = Number(sel.step_order);
      return { stepOrder: Number.isInteger(ss) && ss >= 1 && ss <= 10 ? ss : null, itemIds: [sel.id] };
    }
    return { stepOrder: null, itemIds: [] };
  };

  const onStepPreviewEnter = (ev) => {
    const btn = ev.target?.closest?.('[data-sb-coach-step]');
    if (!btn) return;
    const rawStep = Number(btn.getAttribute('data-sb-coach-step'));
    const stepOrder = Number.isInteger(rawStep) && rawStep >= 1 && rawStep <= 10 ? rawStep : null;
    const ids = String(btn.getAttribute('data-sb-coach-step-ids') || '').split(',').filter(Boolean);
    applyDomStepHighlight(stepOrder, ids);
  };

  const onStepPreviewLeave = (ev) => {
    const btn = ev.target?.closest?.('[data-sb-coach-step]');
    if (!btn) return;
    const rel = ev.relatedTarget;
    if (rel && btn.contains?.(rel)) return;
    const pinned = resolvePinnedHighlight();
    applyDomStepHighlight(pinned.stepOrder, pinned.itemIds);
  };

  const onClick = async (ev) => {
    const target = ev.target;
    if (!target || !target.closest) return;

    const tap = pendingStageTap;
    pendingStageTap = null;

    const stepBtn = target.closest('[data-sb-coach-step]');
    if (stepBtn) {
      const rawStep = Number(stepBtn.getAttribute('data-sb-coach-step'));
      const stepOrder = Number.isInteger(rawStep) && rawStep >= 1 && rawStep <= 10 ? rawStep : null;
      const ids = String(stepBtn.getAttribute('data-sb-coach-step-ids') || '').split(',').filter(Boolean);
      const isSameStep = stepOrder !== null && uiState.highlightedStepOrder === stepOrder;
      const isSameIds = stepOrder === null && ids.length > 0 && Array.isArray(uiState.highlightedItemIds) && uiState.highlightedItemIds.length === ids.length && ids.every((id) => uiState.highlightedItemIds.includes(id));
      if (isSameStep || isSameIds) {
        uiState.highlightedStepOrder = null;
        uiState.highlightedItemIds = [];
        uiState.selectedItemId = '';
        uiState.selectedUtilityId = '';
        uiState.selectedSightlineId = '';
      } else {
        uiState.highlightedStepOrder = stepOrder;
        uiState.highlightedItemIds = ids;
        const matchItem = (uiState.doc.items || []).find((it) => ids.includes(it.id));
        const matchUtil = !matchItem ? (uiState.doc.utilityItems || []).find((u) => ids.includes(u.id)) : null;
        const matchCone = !matchItem && !matchUtil ? (uiState.doc.sightlineItems || []).find((c) => ids.includes(c.id)) : null;
        uiState.selectedItemId = matchItem ? matchItem.id : '';
        uiState.selectedUtilityId = matchUtil ? matchUtil.id : '';
        uiState.selectedSightlineId = matchCone ? matchCone.id : '';
      }
      render();
      return;
    }

    const fsPopBtn = target.closest('[data-sb-fs-popover]');
    if (fsPopBtn && uiState.isFullscreen) {
      const popKey = String(fsPopBtn.getAttribute('data-sb-fs-popover') || '');
      uiState.fsPopover = uiState.fsPopover === popKey ? '' : popKey;
      render();
      return;
    }

    const toolBtn = target.closest('[data-sb-tool]');
    if (toolBtn) {
      uiState.activeTool = toolBtn.getAttribute('data-sb-tool') || 'arrow';
      uiState.fsPopover = '';
      if (uiState.activeTool !== 'select') uiState.selectedItemId = '';
      render();
      return;
    }

    const colBtn = target.closest('[data-sb-color]');
    if (colBtn) {
      uiState.activeColor = colBtn.getAttribute('data-sb-color') || '#c8f36b';
      uiState.fsPopover = '';
      render();
      return;
    }

    const tokBtn = target.closest('[data-sb-token]');
    if (tokBtn) {
      uiState.activeToken = tokBtn.getAttribute('data-sb-token') || 'T1';
      if (uiState.clubMode) uiState.activeRole = getDefaultRoleForToken(uiState.activeToken);
      uiState.activeTool = 'token';
      uiState.fsPopover = '';
      render();
      return;
    }

    const roleBtn = target.closest('[data-sb-role]');
    if (roleBtn && uiState.clubMode) {
      const nextRole = String(roleBtn.getAttribute('data-sb-role') || '').trim().toLowerCase();
      uiState.activeRole = STRAT_CLUB_ROLES.includes(nextRole) ? nextRole : '';
      uiState.fsPopover = '';
      render();
      return;
    }

    const pickMissingRoleBtn = target.closest('[data-sb-pick-missing-role]');
    if (pickMissingRoleBtn && uiState.clubMode) {
      const nextRole = String(pickMissingRoleBtn.getAttribute('data-sb-pick-missing-role') || '').trim().toLowerCase();
      if (STRAT_CLUB_ROLES.includes(nextRole)) {
        uiState.activeRole = nextRole;
        const sidePrefix = uiState.doc?.side === 'CT' ? 'CT' : 'T';
        const roleIdx = STRAT_CLUB_ROLE_META[nextRole]?.defaultIndex ?? 0;
        uiState.activeToken = `${sidePrefix}${roleIdx + 1}`;
        uiState.activeTool = 'token';
        uiState.fsPopover = '';
        render();
      }
      return;
    }

    const assignRoleBtn = target.closest('[data-sb-assign-role]');
    if (assignRoleBtn && uiState.clubMode && uiState.selectedItemId) {
      const nextRole = String(assignRoleBtn.getAttribute('data-sb-assign-role') || '').trim().toLowerCase();
      const validRole = STRAT_CLUB_ROLES.includes(nextRole) ? nextRole : '';
      history.commit((d) => ({
        ...d,
        items: (d.items || []).map((it) => {
          if (it.id !== uiState.selectedItemId || it.kind !== 'token') return it;
          const { role: _prev, ...rest } = it;
          return validRole ? { ...rest, role: validRole } : rest;
        }),
      }));
      render();
      return;
    }

    const phaseBtn = target.closest('[data-sb-phase]');
    if (phaseBtn) {
      const ph = String(phaseBtn.getAttribute('data-sb-phase') || '').trim();
      uiState.activePhase = STRAT_TIMING_PHASES.includes(ph) ? ph : '';
      uiState.fsPopover = '';
      if (uiState.selectedUtilityId) {
        history.commit((d) => ({
          ...d,
          utilityItems: (d.utilityItems || []).map((u) => {
            if (u.id !== uiState.selectedUtilityId) return u;
            const { phase: _p, offset_sec: _o, ...rest } = u;
            return uiState.activePhase
              ? { ...rest, phase: uiState.activePhase, offset_sec: STRAT_PHASE_DEFAULT_OFFSETS_SEC[uiState.activePhase] }
              : rest;
          }),
        }));
      }
      render();
      return;
    }

    const uvecGrBtn = target.closest('[data-sb-uvec-grenade]');
    if (uvecGrBtn) {
      const gr = String(uvecGrBtn.getAttribute('data-sb-uvec-grenade') || 'smoke').trim();
      if (['smoke', 'flash', 'molotov', 'he'].includes(gr)) {
        const nextRadius = STRAT_UTILITY_DEFAULT_RADII[gr] || 32;
        uiState.uvecDraft = { ...uiState.uvecDraft, grenade: gr, radius: nextRadius };
        if (uiState.selectedUtilityId) {
          history.commit((d) => ({
            ...d,
            utilityItems: (d.utilityItems || []).map((u) =>
              u.id === uiState.selectedUtilityId ? { ...u, grenade: gr, radius: nextRadius } : u
            ),
          }));
        }
        render();
      }
      return;
    }

    const sideBtn = target.closest('[data-sb-side]');
    if (sideBtn) {
      const nextSide = sideBtn.getAttribute('data-sb-side') === 'CT' ? 'CT' : 'T';
      history.commit((d) => ({ ...d, side: nextSide }));
      uiState.activeToken = nextSide === 'CT' ? 'CT1' : 'T1';
      render();
      return;
    }

    const lvlBtn = target.closest('[data-sb-level]');
    if (lvlBtn) {
      const nextLvl = lvlBtn.getAttribute('data-sb-level') === 'lower' ? 'lower' : 'upper';
      history.replaceWithoutHistory((d) => ({ ...d, level: nextLvl }));
      render();
      return;
    }

    const cmpBtn = target.closest('[data-sb-compare-mode]');
    if (cmpBtn) {
      const reqMode = String(cmpBtn.getAttribute('data-sb-compare-mode') || '').trim().toLowerCase();
      if (STRAT_COMPARE_MODES.includes(reqMode)) {
        history.replaceWithoutHistory((d) => ({ ...d, compareMode: reqMode }));
        uiState.layerVisibility = applyCompareModeToVisibility(reqMode, uiState.layerVisibility);
        render();
      }
      return;
    }

    const layerBtn = target.closest('[data-sb-toggle-layer]');
    if (layerBtn) {
      const layerKey = String(layerBtn.getAttribute('data-sb-toggle-layer') || '').trim();
      if (STRAT_LAYER_KEYS.includes(layerKey)) {
        const nextVis = {
          ...uiState.layerVisibility,
          [layerKey]: uiState.layerVisibility[layerKey] === false,
        };
        uiState.layerVisibility = nextVis;
        const hasBeforeNow = Array.isArray(uiState.doc.beforeItems) && uiState.doc.beforeItems.length > 0;
        if (hasBeforeNow && (layerKey === 'actual' || layerKey === 'suggested')) {
          const derivedMode = deriveCompareModeFromVisibility(nextVis, true);
          history.replaceWithoutHistory((d) => ({ ...d, compareMode: derivedMode }));
        }
        render();
      }
      return;
    }

    const actBtn = target.closest('[data-sb-action]');
    if (!actBtn) {
      if (uiState.isFullscreen && uiState.fsPopover && !target.closest('[data-sb-fs-popover-panel], [data-sb-fs-popover]')) {
        uiState.fsPopover = '';
        render();
        return;
      }
      if (!uiState.isFullscreen) {
        const clickedOnStageWrap = Boolean(target.closest('[data-sb-stage-wrap], [data-sb-stage]'));
        const detachedHostClick = ev.target === hostEl && tap && (Date.now() - tap.ts) < 1200;
        const isInteractiveChild = Boolean(target.closest('button, a, input, select, textarea, label'));
        if (!isInteractiveChild && (!tap || !tap.mutated) && (clickedOnStageWrap || detachedHostClick)) {
          uiState.isFullscreen = true;
          uiState.fsPopover = '';
          render();
        }
      }
      return;
    }
    const act = actBtn.getAttribute('data-sb-action');
    const loc = getLocaleVal();
    const isFa = loc === 'fa';

    if (act === 'toggle-fullscreen') {
      uiState.isFullscreen = !uiState.isFullscreen;
      if (!uiState.isFullscreen) exitFullscreenCleanup();
      render();
      return;
    }
    if (act === 'zoom-in') {
      zoomFsAt(1.3);
      return;
    }
    if (act === 'zoom-out') {
      zoomFsAt(1 / 1.3);
      return;
    }
    if (act === 'zoom-reset') {
      resetFsTransform();
      return;
    }
    if (act === 'toggle-fs-sidebar') {
      uiState.fsSidebarOpen = !uiState.fsSidebarOpen;
      uiState.fsPopover = '';
      render();
      return;
    }
    if (act === 'close-fs-sidebar') {
      uiState.fsSidebarOpen = false;
      render();
      return;
    }
    if (act === 'toggle-fs-steps') {
      uiState.fsStepsOpen = !uiState.fsStepsOpen;
      uiState.fsPopover = '';
      render();
      return;
    }
    if (act === 'close-fs-steps') {
      uiState.fsStepsOpen = false;
      render();
      return;
    }

    if (act === 'undo') {
      const restored = history.undo();
      if (restored.isCoachDraft) {
        uiState.coachDraftStatus = 'pending';
        if (Array.isArray(restored.beforeItems) && restored.beforeItems.length) {
          uiState.layerVisibility = applyCompareModeToVisibility(restored.compareMode || 'overlay', uiState.layerVisibility);
        }
      }
      uiState.selectedItemId = '';
      if (uiState.selectedSightlineId && !(restored.sightlineItems || []).some((s) => s.id === uiState.selectedSightlineId)) {
        uiState.selectedSightlineId = '';
      }
      if (uiState.selectedUtilityId && !(restored.utilityItems || []).some((u) => u.id === uiState.selectedUtilityId)) {
        uiState.selectedUtilityId = '';
      }
      render();
    } else if (act === 'redo') {
      const restored = history.redo();
      if (restored.isCoachDraft) {
        uiState.coachDraftStatus = 'pending';
      }
      uiState.selectedItemId = '';
      if (uiState.selectedSightlineId && !(restored.sightlineItems || []).some((s) => s.id === uiState.selectedSightlineId)) {
        uiState.selectedSightlineId = '';
      }
      if (uiState.selectedUtilityId && !(restored.utilityItems || []).some((u) => u.id === uiState.selectedUtilityId)) {
        uiState.selectedUtilityId = '';
      }
      render();
    } else if (act === 'clear') {
      history.clear();
      uiState.originalCoachDraftItems = null;
      uiState.coachDraftStatus = '';
      uiState.selectedItemId = '';
      uiState.selectedSightlineId = '';
      uiState.selectedUtilityId = '';
      render();
    } else if (act === 'delete-item' && uiState.selectedItemId) {
      const delId = uiState.selectedItemId;
      uiState.selectedItemId = '';
      history.commit((d) => ({ ...d, items: d.items.filter((it) => it.id !== delId) }));
      render();
    } else if (act === 'accept-coach-draft') {
      const nextDoc = history.commit((d) => ({ ...d, isCoachDraft: false }));
      uiState.coachDraftStatus = 'accepted';
      if (typeof opts.onAcceptCoachDraft === 'function') opts.onAcceptCoachDraft(nextDoc);
      toast(
        trBoard(
          loc,
          'stratBoard.hitlAcceptedToast',
          isFa
            ? 'پیشنهاد مربی پذیرفته شد. اکنون می‌توانید آن را ویرایش یا ذخیره کنید.'
            : 'Coach suggestion accepted. You can continue editing or save when ready.'
        ),
        'ok'
      );
      render();
    } else if (act === 'reset-coach-draft') {
      if (Array.isArray(uiState.originalCoachDraftItems)) {
        const restoredItems = cloneStratItemsSnapshot(uiState.originalCoachDraftItems);
        history.commit((d) => ({
          ...d,
          items: restoredItems,
          isCoachDraft: true,
          ...(Array.isArray(d.beforeItems) && d.beforeItems.length ? { compareMode: 'overlay' } : {}),
        }));
        uiState.coachDraftStatus = 'pending';
        uiState.selectedItemId = '';
        if (Array.isArray(uiState.doc.beforeItems) && uiState.doc.beforeItems.length) {
          uiState.layerVisibility = applyCompareModeToVisibility('overlay', uiState.layerVisibility);
        }
        toast(
          trBoard(
            loc,
            'stratBoard.hitlResetToast',
            isFa
              ? 'لایهٔ پیشنهادی مربی به حالت اولیه بازگردانده شد.'
              : 'Suggested layer restored to the original coach proposal.'
          ),
          'ok'
        );
        render();
      }
    } else if (act === 'discard-coach-draft') {
      const hasBefNow = Array.isArray(uiState.doc.beforeItems) && uiState.doc.beforeItems.length > 0;
      const nextDoc = history.commit((d) => ({
        ...d,
        items: [],
        isCoachDraft: false,
        ...(Array.isArray(d.beforeItems) && d.beforeItems.length ? { compareMode: 'before' } : {}),
      }));
      uiState.coachDraftStatus = 'discarded';
      uiState.selectedItemId = '';
      if (hasBefNow) {
        uiState.layerVisibility = applyCompareModeToVisibility('before', uiState.layerVisibility);
      }
      if (typeof opts.onDiscardCoachDraft === 'function') opts.onDiscardCoachDraft(nextDoc);
      toast(
        trBoard(
          loc,
          'stratBoard.hitlDiscardedToast',
          isFa
            ? 'پیشنهاد مربی رد و از لایهٔ پیشنهادی پاک شد.'
            : 'Coach suggestion discarded from the suggested layer.'
        ),
        'warn'
      );
      render();
    } else if (act === 'delete-uvec' && uiState.selectedUtilityId) {
      const delVecId = uiState.selectedUtilityId;
      uiState.selectedUtilityId = '';
      history.commit((d) => {
        const nextVecs = (d.utilityItems || []).filter((u) => u.id !== delVecId);
        const { utilityItems: _old, ...rest } = d;
        return nextVecs.length ? { ...rest, utilityItems: nextVecs } : rest;
      });
      render();
    } else if (act === 'delete-cone' && uiState.selectedSightlineId) {
      const delConeId = uiState.selectedSightlineId;
      uiState.selectedSightlineId = '';
      history.commit((d) => {
        const nextCones = (d.sightlineItems || []).filter((s) => s.id !== delConeId);
        const { sightlineItems: _old, ...rest } = d;
        return nextCones.length ? { ...rest, sightlineItems: nextCones } : rest;
      });
      render();
    } else if (act === 'cancel-text') {
      uiState.textPrompt = null;
      uiState.textPromptValue = '';
      render();
    } else if (act === 'back-to-mistakes') {
      const backUrl = buildStratMistakesReturnUrl(history.get());
      if (!backUrl) {
        ev.preventDefault();
        return;
      }
      if (typeof opts.onBackToMistakes === 'function') {
        const handled = opts.onBackToMistakes(backUrl, history.get(), ev);
        if (handled === true) ev.preventDefault();
      }
    } else if (act === 'back-to-replay') {
      const backUrl = buildStratReplayReturnUrl(history.get());
      if (!backUrl) {
        ev.preventDefault();
        return;
      }
      if (typeof opts.onBackToReplay === 'function') {
        const handled = opts.onBackToReplay(backUrl, history.get(), ev);
        if (handled === true) ev.preventDefault();
      }
    } else if (act === 'export-json') {
      const snap = history.get();
      const json = serializeStratV2Json(snap, { layerVisibility: uiState.layerVisibility });
      const blob = new Blob([json], { type: 'application/json' });
      const fname = `matchmind-strat-${snap.slug}-${snap.side.toLowerCase()}.json`;
      triggerFileDownload(blob, fname);
      toast(trBoard(loc, 'stratBoard.toastJsonExported', isFa ? 'فایل JSON استراتژی ذخیره شد.' : 'Strategy JSON downloaded.'), 'ok');
    } else if (act === 'club-5role-preset' && uiState.clubMode) {
      const curDoc = history.get();
      const preset = buildClubFiveRolePresetDoc(curDoc.slug, curDoc.side, {
        level: curDoc.level,
        title: curDoc.title || '',
      });
      history.commit((d) => ({
        ...d,
        scope: 'club',
        source: 'club',
        title: d.title || preset.title,
        items: preset.items,
        utilityItems: preset.utilityItems,
      }));
      uiState.selectedItemId = '';
      uiState.selectedUtilityId = '';
      toast(
        trBoard(
          loc,
          'stratBoard.clubPresetToast',
          isFa
            ? `چیدمان پایهٔ ۵نفره و یوتیلیتی همگام برای ${curDoc.side} بارگذاری شد.`
            : `Base 5-role formation and synced utility loaded for ${curDoc.side}.`,
          { side: curDoc.side }
        ),
        'ok'
      );
      render();
    } else if (act === 'export-png') {
      actBtn.disabled = true;
      try {
        const snap = history.get();
        const pngBlob = await exportStratBoardToPngBlob(snap, {
          compareMode: snap.compareMode,
          layerVisibility: uiState.layerVisibility,
          clubMode: Boolean(uiState.clubMode),
        });
        if (pngBlob) {
          const fname = `matchmind-strat-${snap.slug}-${snap.side.toLowerCase()}.png`;
          triggerFileDownload(pngBlob, fname);
          toast(trBoard(loc, 'stratBoard.toastPngExported', isFa ? 'تصویر PNG تختهٔ تاکتیک ذخیره شد.' : 'Strat Board PNG downloaded.'), 'ok');
        } else {
          toast(trBoard(loc, 'stratBoard.toastPngUnsupported', isFa ? 'تولید تصویر PNG در این مرورگر پشتیبانی نشد.' : 'PNG export unavailable in this browser.'), 'warn');
        }
      } finally {
        actBtn.disabled = false;
      }
    }
  };

  const onChange = async (ev) => {
    const target = ev.target;
    if (!target) return;

    if (target.matches?.('[data-sb-map]')) {
      const nextSlug = normalizeMapSlug(target.value || 'mirage');
      history.commit((d) => ({
        ...d,
        slug: nextSlug,
        map: `de_${nextSlug}`,
        level: 'upper',
      }));
      if (typeof opts.onMapChange === 'function') opts.onMapChange(nextSlug);
      render();
      return;
    }

    if (target.matches?.('[data-sb-uvec-param]')) {
      const param = String(target.getAttribute('data-sb-uvec-param') || '');
      if (param === 'radius') {
        const val = Math.max(6, Math.min(120, Math.round(Number(target.value) || 36)));
        if (uiState.selectedUtilityId) {
          const baseSnapshot = sliderUndoBaseDoc;
          sliderUndoBaseDoc = null;
          if (baseSnapshot) history.replaceWithoutHistory(() => baseSnapshot);
          history.commit((d) => ({
            ...d,
            utilityItems: (d.utilityItems || []).map((u) =>
              u.id === uiState.selectedUtilityId ? { ...u, radius: val } : u
            ),
          }));
        } else {
          uiState.uvecDraft = { ...uiState.uvecDraft, radius: val };
        }
        render();
      } else if (param === 'throw_style') {
        const ts = String(target.value || 'stand');
        if (['stand', 'jumpthrow', 'runthrow', 'crouch', 'popflash'].includes(ts)) {
          if (uiState.selectedUtilityId) {
            history.commit((d) => ({
              ...d,
              utilityItems: (d.utilityItems || []).map((u) =>
                u.id === uiState.selectedUtilityId ? { ...u, throw_style: ts } : u
              ),
            }));
          } else {
            uiState.uvecDraft = { ...uiState.uvecDraft, throw_style: ts };
          }
          render();
        }
      }
      return;
    }

    if (target.matches?.('[data-sb-cone-param]')) {
      const param = String(target.getAttribute('data-sb-cone-param') || '');
      const val = Number(target.value);
      if (['angle_deg', 'fov_deg', 'length_px', 'opacity'].includes(param) && Number.isFinite(val)) {
        const clamped = param === 'angle_deg'
          ? Math.max(-180, Math.min(180, Math.round(val)))
          : param === 'fov_deg'
            ? Math.max(5, Math.min(140, Math.round(val)))
            : param === 'length_px'
              ? Math.max(20, Math.min(420, Math.round(val)))
              : Math.max(0.05, Math.min(0.9, Math.round(val * 100) / 100));
        if (uiState.selectedSightlineId) {
          const baseSnapshot = sliderUndoBaseDoc;
          sliderUndoBaseDoc = null;
          if (baseSnapshot) history.replaceWithoutHistory(() => baseSnapshot);
          history.commit((d) => ({
            ...d,
            sightlineItems: (d.sightlineItems || []).map((s) =>
              s.id === uiState.selectedSightlineId ? { ...s, [param]: clamped } : s
            ),
          }));
        } else {
          uiState.sightlineDraft = { ...uiState.sightlineDraft, [param]: clamped };
        }
        render();
      }
      return;
    }

    if (target.matches?.('[data-sb-import-json]')) {
      const file = target.files?.[0];
      if (!file) return;
      const loc = getLocaleVal();
      const isFa = loc === 'fa';
      try {
        if (typeof file.size === 'number' && file.size > STRAT_LIMITS.maxBytes) {
          toast(trBoard(loc, 'stratBoard.toastJsonTooLarge', isFa ? 'حجم فایل استراتژی از سقف مجاز (۱۵۰ کیلوبایت) بیشتر است.' : 'Strategy JSON exceeds the 150 KB limit.'), 'danger');
          return;
        }
        const text = await file.text();
        const byteLen = typeof TextEncoder === 'function' ? new TextEncoder().encode(text).length : text.length;
        const parsed = JSON.parse(text);
        const check = validateStratImportPayload(parsed, byteLen);
        if (!check.ok) {
          if (check.errorCode === 'PAYLOAD_TOO_LARGE') {
            toast(trBoard(loc, 'stratBoard.toastJsonTooLarge', isFa ? 'حجم فایل استراتژی از سقف مجاز (۱۵۰ کیلوبایت) بیشتر است.' : 'Strategy JSON exceeds the 150 KB limit.'), 'danger');
          } else if (check.errorCode === 'INVALID_COORDINATE') {
            toast(trBoard(loc, 'stratBoard.toastJsonOutOfBounds', isFa ? 'مختصات فایل استراتژی خارج از بازهٔ مجاز [0..1024] است.' : 'Strategy JSON coordinates must be within [0..1024].'), 'danger');
          } else if (check.errorCode === 'TOO_MANY_ITEMS' || check.errorCode === 'INVALID_ARROW_POINTS') {
            toast(trBoard(loc, 'stratBoard.toastJsonTooManyItems', isFa ? 'تعداد عناصر یا نقاط مسیر فایل استراتژی از سقف مجاز بیشتر است.' : 'Strategy JSON exceeds maximum element or path point limits.'), 'danger');
          } else {
            toast(trBoard(loc, 'stratBoard.toastJsonInvalid', isFa ? 'فرمت فایل JSON معتبر نیست.' : 'Invalid strategy JSON file.'), 'danger');
          }
          return;
        }
        const imported = normalizeStratDocument(parsed);
        history.commit(imported);
        toast(trBoard(loc, 'stratBoard.toastJsonImported', isFa ? 'استراتژی از فایل JSON بارگذاری شد.' : 'Strategy imported from JSON.'), 'ok');
        render();
      } catch {
        toast(trBoard(loc, 'stratBoard.toastJsonInvalid', isFa ? 'فرمت فایل JSON معتبر نیست.' : 'Invalid strategy JSON file.'), 'danger');
      } finally {
        target.value = '';
      }
    }
  };

  const onInput = (ev) => {
    const target = ev.target;
    if (!target) return;
    if (target.matches?.('[data-sb-uvec-param="radius"]')) {
      const val = Math.max(6, Math.min(120, Math.round(Number(target.value) || 36)));
      const valEl = hostEl.querySelector('[data-sb-uvec-val="radius"]');
      if (valEl) valEl.textContent = `${val}px`;
      if (uiState.selectedUtilityId) {
        if (!sliderUndoBaseDoc) sliderUndoBaseDoc = history.get();
        uiState.doc = {
          ...uiState.doc,
          utilityItems: (uiState.doc.utilityItems || []).map((u) =>
            u.id === uiState.selectedUtilityId ? { ...u, radius: val } : u
          ),
        };
        history.replaceWithoutHistory((d) => ({ ...d, utilityItems: uiState.doc.utilityItems }));
        updateStageFast();
      } else {
        uiState.uvecDraft = { ...uiState.uvecDraft, radius: val };
      }
      return;
    }
    if (target.matches?.('[data-sb-cone-param]')) {
      const param = String(target.getAttribute('data-sb-cone-param') || '');
      const val = Number(target.value);
      if (['angle_deg', 'fov_deg', 'length_px', 'opacity'].includes(param) && Number.isFinite(val)) {
        const clamped = param === 'angle_deg'
          ? Math.max(-180, Math.min(180, Math.round(val)))
          : param === 'fov_deg'
            ? Math.max(5, Math.min(140, Math.round(val)))
            : param === 'length_px'
              ? Math.max(20, Math.min(420, Math.round(val)))
              : Math.max(0.05, Math.min(0.9, Math.round(val * 100) / 100));
        const valEl = hostEl.querySelector(`[data-sb-cone-val="${param}"]`);
        if (valEl) {
          valEl.textContent = param === 'length_px' ? `${clamped}px` : param === 'opacity' ? clamped.toFixed(2) : `${clamped}°`;
        }
        if (uiState.selectedSightlineId) {
          if (!sliderUndoBaseDoc) sliderUndoBaseDoc = history.get();
          uiState.doc = {
            ...uiState.doc,
            sightlineItems: (uiState.doc.sightlineItems || []).map((s) =>
              s.id === uiState.selectedSightlineId ? { ...s, [param]: clamped } : s
            ),
          };
          history.replaceWithoutHistory((d) => ({ ...d, sightlineItems: uiState.doc.sightlineItems }));
          updateStageFast();
        } else {
          uiState.sightlineDraft = { ...uiState.sightlineDraft, [param]: clamped };
        }
      }
      return;
    }

    if (target.matches?.('[data-sb-title]')) {
      history.replaceWithoutHistory((d) => ({ ...d, title: target.value }));
      syncFromHistory();
    } else if (target.matches?.('[data-sb-notes]')) {
      history.replaceWithoutHistory((d) => ({ ...d, notes: target.value }));
      syncFromHistory();
    } else if (target.matches?.('[data-sb-text-input]')) {
      uiState.textPromptValue = target.value;
    }
  };

  const onSubmit = (ev) => {
    if (!ev.target?.matches?.('[data-sb-text-form]')) return;
    ev.preventDefault();
    const label = String(uiState.textPromptValue || '').trim().slice(0, 48);
    const pos = uiState.textPrompt;
    uiState.textPrompt = null;
    uiState.textPromptValue = '';
    if (label && pos) {
      history.commit((d) => ({
        ...d,
        items: [
          ...d.items,
          {
            id: makeItemId('txt'),
            kind: 'text',
            text: label,
            color: uiState.activeColor || '#edf2f5',
            x: pos.x,
            y: pos.y,
            level: pos.level || 'upper',
          },
        ],
      }));
    }
    render();
  };

  const onKeyDown = (ev) => {
    const mod = ev.metaKey || ev.ctrlKey;
    const pruneSelectionAfterHistory = (restored) => {
      if (uiState.selectedItemId && !(restored.items || []).some((it) => it.id === uiState.selectedItemId)) {
        uiState.selectedItemId = '';
      }
      if (uiState.selectedSightlineId && !(restored.sightlineItems || []).some((s) => s.id === uiState.selectedSightlineId)) {
        uiState.selectedSightlineId = '';
      }
      if (uiState.selectedUtilityId && !(restored.utilityItems || []).some((u) => u.id === uiState.selectedUtilityId)) {
        uiState.selectedUtilityId = '';
      }
    };

    if (mod && String(ev.key || '').toLowerCase() === 'z') {
      const inInput = ev.target?.matches?.('input, textarea, select');
      if (inInput) return;
      ev.preventDefault();
      sliderUndoBaseDoc = null;
      const restored = ev.shiftKey ? history.redo() : history.undo();
      if (restored.isCoachDraft) {
        uiState.coachDraftStatus = 'pending';
        if (Array.isArray(restored.beforeItems) && restored.beforeItems.length) {
          uiState.layerVisibility = applyCompareModeToVisibility(restored.compareMode || 'overlay', uiState.layerVisibility);
        }
      }
      pruneSelectionAfterHistory(restored);
      render();
    } else if (mod && String(ev.key || '').toLowerCase() === 'y') {
      const inInput = ev.target?.matches?.('input, textarea, select');
      if (inInput) return;
      ev.preventDefault();
      sliderUndoBaseDoc = null;
      const restored = history.redo();
      if (restored.isCoachDraft) {
        uiState.coachDraftStatus = 'pending';
      }
      pruneSelectionAfterHistory(restored);
      render();
    } else if ((ev.key === 'Delete' || ev.key === 'Backspace') && (uiState.selectedItemId || uiState.selectedSightlineId || uiState.selectedUtilityId)) {
      const inInput = ev.target?.matches?.('input, textarea, select');
      if (inInput) return;
      ev.preventDefault();
      if (uiState.selectedItemId) {
        const delId = uiState.selectedItemId;
        uiState.selectedItemId = '';
        history.commit((d) => ({ ...d, items: d.items.filter((it) => it.id !== delId) }));
      } else if (uiState.selectedUtilityId) {
        const delVecId = uiState.selectedUtilityId;
        uiState.selectedUtilityId = '';
        history.commit((d) => {
          const nextVecs = (d.utilityItems || []).filter((u) => u.id !== delVecId);
          const { utilityItems: _old, ...rest } = d;
          return nextVecs.length ? { ...rest, utilityItems: nextVecs } : rest;
        });
      } else if (uiState.selectedSightlineId) {
        const delConeId = uiState.selectedSightlineId;
        uiState.selectedSightlineId = '';
        history.commit((d) => {
          const nextCones = (d.sightlineItems || []).filter((s) => s.id !== delConeId);
          const { sightlineItems: _old, ...rest } = d;
          return nextCones.length ? { ...rest, sightlineItems: nextCones } : rest;
        });
      }
      render();
    } else if (!mod && !ev.altKey && String(ev.key || '').toLowerCase() === 'b') {
      const inInput = ev.target?.matches?.('input, textarea, select');
      if (inInput) return;
      const hasBeforeNow = Array.isArray(uiState.doc.beforeItems) && uiState.doc.beforeItems.length > 0;
      if (!hasBeforeNow) return;
      ev.preventDefault();
      const nextMode = cycleCompareMode(uiState.doc.compareMode || 'overlay');
      history.replaceWithoutHistory((d) => ({ ...d, compareMode: nextMode }));
      uiState.layerVisibility = applyCompareModeToVisibility(nextMode, uiState.layerVisibility);
      render();
    } else if (ev.key === 'Escape' && uiState.textPrompt) {
      uiState.textPrompt = null;
      uiState.textPromptValue = '';
      render();
    } else if (ev.key === 'Escape' && uiState.fsPopover) {
      ev.preventDefault?.();
      uiState.fsPopover = '';
      render();
    } else if (ev.key === 'Escape' && uiState.fsStepsOpen) {
      ev.preventDefault?.();
      uiState.fsStepsOpen = false;
      render();
    } else if (ev.key === 'Escape' && uiState.fsSidebarOpen) {
      ev.preventDefault?.();
      uiState.fsSidebarOpen = false;
      render();
    } else if (ev.key === 'Escape' && uiState.isFullscreen) {
      ev.preventDefault?.();
      uiState.isFullscreen = false;
      exitFullscreenCleanup();
      render();
    } else if (uiState.isFullscreen) {
      const inInput = ev.target?.matches?.('input, textarea, select');
      if (inInput) return;
      if (ev.code === 'Space' || ev.key === ' ') {
        fsSpaceHeld = true;
      } else if (ev.key === '+' || ev.key === '=') {
        ev.preventDefault?.();
        zoomFsAt(1.25);
      } else if (ev.key === '-') {
        ev.preventDefault?.();
        zoomFsAt(0.8);
      } else if (ev.key === '0') {
        ev.preventDefault?.();
        resetFsTransform();
      }
    }
  };

  const onKeyUp = (ev) => {
    if (ev.code === 'Space' || ev.key === ' ') {
      fsSpaceHeld = false;
    }
  };

  const onWheel = (ev) => {
    if (!uiState.isFullscreen) return;
    if (ev.target?.closest?.('[data-sb-fs-steps-panel]')) return;
    const pz = ev.target?.closest?.('[data-sb-fs-stage]');
    if (!pz) return;
    ev.preventDefault?.();
    const factor = Number(ev.deltaY) < 0 ? 1.22 : 1 / 1.22;
    zoomFsAt(factor, ev.clientX, ev.clientY);
  };

  const onDblClick = (ev) => {
    if (!uiState.isFullscreen || uiState.activeTool !== 'pan') return;
    if (!ev.target?.closest?.('[data-sb-fs-stage]')) return;
    if (ev.target?.closest?.('button, a, input, select, textarea, label')) return;
    if (fsScale > 1.2) resetFsTransform();
    else zoomFsAt(2, ev.clientX, ev.clientY);
  };

  const onFsResize = () => {
    if (uiState.isFullscreen) applyFsTransform();
  };

  hostEl.addEventListener('pointerdown', onPointerDown);
  hostEl.addEventListener('pointermove', onPointerMove);
  hostEl.addEventListener('pointerup', finishPointer);
  hostEl.addEventListener('pointercancel', finishPointer);
  hostEl.addEventListener('click', onClick);
  hostEl.addEventListener('dblclick', onDblClick);
  hostEl.addEventListener('wheel', onWheel, { passive: false });
  hostEl.addEventListener('pointerover', onStepPreviewEnter);
  hostEl.addEventListener('pointerout', onStepPreviewLeave);
  hostEl.addEventListener('focusin', onStepPreviewEnter);
  hostEl.addEventListener('focusout', onStepPreviewLeave);
  hostEl.addEventListener('change', onChange);
  hostEl.addEventListener('input', onInput);
  hostEl.addEventListener('submit', onSubmit);
  if (typeof document !== 'undefined') {
    document.addEventListener?.('keydown', onKeyDown);
    document.addEventListener?.('keyup', onKeyUp);
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('resize', onFsResize);
  }

  render();

  return {
    getDocument: () => history.get(),
    toV2Document: (convOpts = {}) => ({
      ...convertStratV1ToV2(history.get(), convOpts),
      layer_visibility: { ...uiState.layerVisibility },
    }),
    getCompareMode: () => {
      const cur = history.get();
      const hasBeforeNow = Array.isArray(cur.beforeItems) && cur.beforeItems.length > 0;
      if (!hasBeforeNow) return 'after';
      return STRAT_COMPARE_MODES.includes(cur.compareMode) ? cur.compareMode : 'overlay';
    },
    setCompareMode: (mode) => {
      const reqMode = String(mode || '').trim().toLowerCase();
      const cur = history.get();
      const hasBeforeNow = Array.isArray(cur.beforeItems) && cur.beforeItems.length > 0;
      if (!hasBeforeNow || !STRAT_COMPARE_MODES.includes(reqMode)) {
        return hasBeforeNow ? (cur.compareMode || 'overlay') : 'after';
      }
      history.replaceWithoutHistory((d) => ({ ...d, compareMode: reqMode }));
      uiState.layerVisibility = applyCompareModeToVisibility(reqMode, uiState.layerVisibility);
      render();
      return reqMode;
    },
    cycleCompareMode: () => {
      const cur = history.get();
      const hasBeforeNow = Array.isArray(cur.beforeItems) && cur.beforeItems.length > 0;
      if (!hasBeforeNow) return 'after';
      const nextMode = cycleCompareMode(cur.compareMode || 'overlay');
      history.replaceWithoutHistory((d) => ({ ...d, compareMode: nextMode }));
      uiState.layerVisibility = applyCompareModeToVisibility(nextMode, uiState.layerVisibility);
      render();
      return nextMode;
    },
    getLayerVisibility: () => ({ ...uiState.layerVisibility }),
    toggleLayer: (layerKey, force) => {
      if (!STRAT_LAYER_KEYS.includes(layerKey)) return { ...uiState.layerVisibility };
      const nextVis = {
        ...uiState.layerVisibility,
        [layerKey]: typeof force === 'boolean' ? force : uiState.layerVisibility[layerKey] === false,
      };
      uiState.layerVisibility = nextVis;
      const hasBeforeNow = Array.isArray(uiState.doc.beforeItems) && uiState.doc.beforeItems.length > 0;
      if (hasBeforeNow && (layerKey === 'actual' || layerKey === 'suggested')) {
        history.replaceWithoutHistory((d) => ({
          ...d,
          compareMode: deriveCompareModeFromVisibility(nextVis, true),
        }));
      }
      render();
      return { ...uiState.layerVisibility };
    },
    setLayerVisibility: (partial = {}) => {
      const next = { ...uiState.layerVisibility };
      for (const k of STRAT_LAYER_KEYS) {
        if (typeof partial[k] === 'boolean') next[k] = partial[k];
      }
      uiState.layerVisibility = next;
      const hasBeforeNow = Array.isArray(uiState.doc.beforeItems) && uiState.doc.beforeItems.length > 0;
      if (hasBeforeNow && (typeof partial.actual === 'boolean' || typeof partial.suggested === 'boolean')) {
        history.replaceWithoutHistory((d) => ({
          ...d,
          compareMode: deriveCompareModeFromVisibility(next, true),
        }));
      }
      render();
      return { ...uiState.layerVisibility };
    },
    applyCoachDraft: (coachDraftDoc, mergeOpts = {}) => {
      const mergedV2 = applyCoachDraftToSuggestedLayer(history.get(), coachDraftDoc, mergeOpts);
      const nextNorm = normalizeStratDocument(mergedV2);
      history.commit(nextNorm);
      uiState.originalCoachDraftItems = cloneStratItemsSnapshot(nextNorm.items);
      uiState.coachDraftStatus = 'pending';
      uiState.activeTool = 'select';
      uiState.selectedItemId = '';
      uiState.selectedSightlineId = '';
      uiState.selectedUtilityId = '';
      uiState.layerVisibility = nextNorm.beforeItems?.length
        ? applyCompareModeToVisibility('overlay', mergedV2.layer_visibility || uiState.layerVisibility)
        : normalizeLayerVisibility(mergedV2.layer_visibility || uiState.layerVisibility);
      render();
      return history.get();
    },
    acceptCoachDraft: () => {
      const nextDoc = history.commit((d) => ({ ...d, isCoachDraft: false }));
      uiState.coachDraftStatus = 'accepted';
      if (typeof opts.onAcceptCoachDraft === 'function') opts.onAcceptCoachDraft(nextDoc);
      render();
      return nextDoc;
    },
    discardCoachDraft: () => {
      const hasBefNow = Array.isArray(uiState.doc.beforeItems) && uiState.doc.beforeItems.length > 0;
      const nextDoc = history.commit((d) => ({
        ...d,
        items: [],
        isCoachDraft: false,
        ...(Array.isArray(d.beforeItems) && d.beforeItems.length ? { compareMode: 'before' } : {}),
      }));
      uiState.coachDraftStatus = 'discarded';
      uiState.selectedItemId = '';
      if (hasBefNow) {
        uiState.layerVisibility = applyCompareModeToVisibility('before', uiState.layerVisibility);
      }
      if (typeof opts.onDiscardCoachDraft === 'function') opts.onDiscardCoachDraft(nextDoc);
      render();
      return nextDoc;
    },
    getCoachDraftStatus: () => (uiState.doc.isCoachDraft ? 'pending' : (uiState.coachDraftStatus || '')),
    setDocument: (nextDoc) => {
      const nextNorm = history.commit(nextDoc);
      if (nextNorm.isCoachDraft) {
        uiState.originalCoachDraftItems = cloneStratItemsSnapshot(nextNorm.items);
        uiState.coachDraftStatus = 'pending';
      } else {
        uiState.originalCoachDraftItems = null;
        uiState.coachDraftStatus = '';
      }
      render();
    },
    isFullscreen: () => Boolean(uiState.isFullscreen),
    setFullscreen: (nextOpen) => {
      const targetOpen = Boolean(nextOpen);
      if (Boolean(uiState.isFullscreen) !== targetOpen) {
        uiState.isFullscreen = targetOpen;
        if (!targetOpen) exitFullscreenCleanup();
        render();
      }
      return Boolean(uiState.isFullscreen);
    },
    getViewState: () => ({ scale: fsScale, tokenScale: computeTokenScaleForZoom(fsScale), tx: fsTx, ty: fsTy, zoomPct: uiState.fsZoomPct }),
    refreshLocale: () => render(),
    unmount: () => {
      disposed = true;
      syncBodyFullscreenClass(false);
      hostEl.removeEventListener('pointerdown', onPointerDown);
      hostEl.removeEventListener('pointermove', onPointerMove);
      hostEl.removeEventListener('pointerup', finishPointer);
      hostEl.removeEventListener('pointercancel', finishPointer);
      hostEl.removeEventListener('click', onClick);
      hostEl.removeEventListener('dblclick', onDblClick);
      hostEl.removeEventListener('wheel', onWheel);
      hostEl.removeEventListener('pointerover', onStepPreviewEnter);
      hostEl.removeEventListener('pointerout', onStepPreviewLeave);
      hostEl.removeEventListener('focusin', onStepPreviewEnter);
      hostEl.removeEventListener('focusout', onStepPreviewLeave);
      hostEl.removeEventListener('change', onChange);
      hostEl.removeEventListener('input', onInput);
      hostEl.removeEventListener('submit', onSubmit);
      if (typeof document !== 'undefined') {
        document.removeEventListener?.('keydown', onKeyDown);
        document.removeEventListener?.('keyup', onKeyUp);
      }
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('resize', onFsResize);
      }
    },
  };
}
