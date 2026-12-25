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

function trBoard(locale, key, fallback, vars = null) {
  try {
    if (typeof t === 'function' && typeof getLocale === 'function' && getLocale() === locale) {
      const out = t(key, vars || {}, fallback);
      if (out && out !== key) return out;
    }
  } catch {}
  return fallback;
}

export const STRAT_CANVAS_SIZE = 1024;
export const STRAT_PNG_FOOTER_H = 72;
export const STRAT_MAX_HISTORY = 50;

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
  de_mirage: { upper: '/assets/radars/hd/de_mirage.png', preview: '/assets/radars/preview/de_mirage.png' },
  de_inferno: { upper: '/assets/radars/hd/de_inferno.png', preview: '/assets/radars/preview/de_inferno.png' },
  de_dust2: { upper: '/assets/radars/hd/de_dust2.png', preview: '/assets/radars/preview/de_dust2.png' },
  de_ancient: { upper: '/assets/radars/hd/de_ancient.png', preview: '/assets/radars/preview/de_ancient.png' },
  de_anubis: { upper: '/assets/radars/hd/de_anubis.png', preview: '/assets/radars/preview/de_anubis.png' },
  de_overpass: { upper: '/assets/radars/hd/de_overpass.png', preview: '/assets/radars/preview/de_overpass.png' },
  de_nuke: {
    upper: '/assets/radars/hd/de_nuke.png',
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
  if (!entry) return '/assets/radars/hd/de_mirage.png';
  if (levelFilter === 'lower' && entry.lower) return entry.lower;
  return entry.upper || entry.preview || '';
}

export function isMultiLevelStratMap(mapSlug) {
  const slug = normalizeMapSlug(mapSlug || 'mirage');
  return slug === 'nuke' || slug === 'vertigo' || slug === 'train';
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
    return { id, kind: 'arrow', points, color, level };
  }

  if (kind === 'smoke' || kind === 'flash' || kind === 'molotov' || kind === 'he') {
    return {
      id,
      kind,
      x: clampCoord(raw.x),
      y: clampCoord(raw.y),
      level,
    };
  }

  if (kind === 'token') {
    const rawLabel = String(raw.label || 'T1').trim().toUpperCase();
    const label = STRAT_TOKEN_ROSTER.includes(rawLabel) ? rawLabel : 'T1';
    const side = label.startsWith('CT') ? 'CT' : 'T';
    return {
      id,
      kind: 'token',
      label,
      side,
      x: clampCoord(raw.x),
      y: clampCoord(raw.y),
      level,
    };
  }

  if (kind === 'text') {
    const text = String(raw.text || '').trim().slice(0, 48);
    if (!text) return null;
    const color = /^#[0-9a-fA-F]{6}$/.test(String(raw.color || '')) ? String(raw.color) : '#edf2f5';
    return {
      id,
      kind: 'text',
      text,
      color,
      x: clampCoord(raw.x),
      y: clampCoord(raw.y),
      level,
    };
  }

  return null;
}

export function normalizeStratDocument(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const slug = normalizeMapSlug(src.slug || src.map || 'mirage', { fallback: 'mirage' });
  const level = isMultiLevelStratMap(slug) && src.level === 'lower' ? 'lower' : 'upper';
  const sideRaw = String(src.side || 'T').trim().toUpperCase();
  const side = sideRaw === 'CT' ? 'CT' : 'T';
  const items = (Array.isArray(src.items) ? src.items : [])
    .map(sanitizeStratItem)
    .filter(Boolean)
    .slice(0, 200);

  return {
    schemaVersion: 1,
    id: String(src.id || makeItemId('strat')).slice(0, 80),
    title: String(src.title || '').trim().slice(0, 100),
    slug,
    map: `de_${slug}`,
    level,
    side,
    items,
    notes: String(src.notes || '').trim().slice(0, 600),
    updatedAt: String(src.updatedAt || new Date().toISOString()),
  };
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
  if (!rawDoc || typeof rawDoc !== 'object') {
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

/**
 * Deterministically converts a validated `draw_strat_diagram` tool call payload
 * into a calibrated 1024x1024 strat-board.js document compatible with both
 * renderStratBoardSvgMarkup / mountStratBoard and CS2 Data/strats.json.
 */
export function convertCoachStratDiagramToBoardDoc(args = {}, opts = {}) {
  const src = args && typeof args === 'object' ? args : {};
  const slug = normalizeMapSlug(src.mapSlug || src.slug || src.map || 'mirage', { fallback: 'mirage' });
  const sideRaw = String(src.side || opts.sideFallback || 'T').trim().toUpperCase();
  const side = sideRaw === 'CT' ? 'CT' : 'T';
  const title = cleanCoachDiagramText(src.title || '', 100) || `${formatMapLabel(slug)} ${side} Execute`;
  const notes = cleanCoachDiagramText(src.notes || '', 600);
  const rawElements = Array.isArray(src.elements) ? src.elements : [];
  const items = [];
  const usedSideSlots = new Set();
  const defaultArrowColor = side === 'CT' ? '#38bdf8' : '#c8f36b';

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

  for (let i = 0; i < rawElements.length && items.length < 60; i += 1) {
    const el = rawElements[i];
    if (!el || typeof el !== 'object') continue;
    const type = String(el.type || el.kind || '').trim().toLowerCase();
    const xRaw = Number(el.x);
    const yRaw = Number(el.y);
    if (!Number.isFinite(xRaw) || !Number.isFinite(yRaw)) continue;
    const x = clampCoord(xRaw);
    const y = clampCoord(yRaw);
    const safeElId = cleanCoachDiagramText(opts.idPrefix || 'ai', 20).replace(/[^a-zA-Z0-9_-]/g, '') || 'ai';

    if (type === 'arrow') {
      const x2Raw = Number(el.x2);
      const y2Raw = Number(el.y2);
      if (!Number.isFinite(x2Raw) || !Number.isFinite(y2Raw)) continue;
      const x2 = clampCoord(x2Raw);
      const y2 = clampCoord(y2Raw);
      if (Math.hypot(x2 - x, y2 - y) < 6) continue;
      items.push({
        id: `${safeElId}_arr_${i + 1}`,
        kind: 'arrow',
        points: [
          { x, y },
          { x: x2, y: y2 },
        ],
        color: defaultArrowColor,
        level: 'upper',
      });
      const lbl = cleanCoachDiagramText(el.label || '', 24);
      if (lbl) {
        items.push({
          id: `${safeElId}_lbl_${i + 1}`,
          kind: 'text',
          text: lbl,
          color: '#edf2f5',
          x: clampCoord((x + x2) / 2),
          y: clampCoord((y + y2) / 2 - 20),
          level: 'upper',
        });
      }
      continue;
    }

    if (type === 'smoke' || type === 'flash' || type === 'molotov' || type === 'he') {
      items.push({
        id: `${safeElId}_${type}_${i + 1}`,
        kind: type,
        x,
        y,
        level: 'upper',
      });
      const lbl = cleanCoachDiagramText(el.label || '', 24);
      if (lbl) {
        items.push({
          id: `${safeElId}_ulbl_${i + 1}`,
          kind: 'text',
          text: lbl,
          color: '#f1f5f9',
          x,
          y: clampCoord(y + 38),
          level: 'upper',
        });
      }
      continue;
    }

    if (type === 'player' || type === 'token') {
      const rawLbl = cleanCoachDiagramText(el.label || '', 28);
      const upperLbl = rawLbl.toUpperCase();
      let tokenLabel = '';
      let extraText = '';
      if (STRAT_TOKEN_ROSTER.includes(upperLbl)) {
        tokenLabel = upperLbl;
        usedSideSlots.add(tokenLabel);
      } else {
        const inferredSide = /^CT\b/i.test(rawLbl) ? 'CT' : /^T\b/i.test(rawLbl) ? 'T' : side;
        tokenLabel = pickNextToken(inferredSide);
        if (rawLbl) extraText = rawLbl.slice(0, 24);
      }
      items.push({
        id: `${safeElId}_tok_${i + 1}`,
        kind: 'token',
        label: tokenLabel,
        side: tokenLabel.startsWith('CT') ? 'CT' : 'T',
        x,
        y,
        level: 'upper',
      });
      if (extraText) {
        items.push({
          id: `${safeElId}_plbl_${i + 1}`,
          kind: 'text',
          text: extraText,
          color: '#edf2f5',
          x,
          y: clampCoord(y + 30),
          level: 'upper',
        });
      }
    }
  }

  return normalizeStratDocument({
    id: opts.docId ? String(opts.docId).slice(0, 80) : makeItemId('strat_ai'),
    title,
    slug,
    map: `de_${slug}`,
    level: 'upper',
    side,
    items,
    notes,
  });
}

export function cloneStratDocSnapshot(doc) {
  const norm = normalizeStratDocument(doc);
  return {
    ...norm,
    items: norm.items.map((it) =>
      it.kind === 'arrow'
        ? { ...it, points: it.points.map((p) => ({ x: p.x, y: p.y })) }
        : { ...it }
    ),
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

  const clear = () => commit({ ...current, items: [], notes: '' });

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

export function renderStratBoardSvgMarkup(doc, opts = {}) {
  const norm = normalizeStratDocument(doc);
  const levelFilter = norm.level || 'upper';
  const bgUrl = resolveStratRadarBgUrl(norm.slug, levelFilter);
  const draftArrow = opts.draftArrow && Array.isArray(opts.draftArrow.points) && opts.draftArrow.points.length >= 2
    ? opts.draftArrow
    : null;
  const selectedItemId = String(opts.selectedItemId || '');
  const visibleItems = norm.items.filter((it) => !it.level || it.level === levelFilter);

  const renderArrowMarkup = (arrow, isSelected = false, isDraft = false) => {
    const d = arrow.points
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' ');
    const head = computeArrowHeadPolygon(arrow.points);
    const polyPts = head
      ? `${head.tip.x.toFixed(1)},${head.tip.y.toFixed(1)} ${head.left.x.toFixed(1)},${head.left.y.toFixed(1)} ${head.right.x.toFixed(1)},${head.right.y.toFixed(1)}`
      : '';
    const col = arrow.color || '#c8f36b';
    return `<g class="cs2-sb-item cs2-sb-arrow${isSelected ? ' is-selected' : ''}${isDraft ? ' is-draft' : ''}" data-sb-item-id="${esc(arrow.id || 'draft')}">
      <path d="${d}" fill="none" stroke="rgba(7, 12, 17, 0.88)" stroke-width="${isSelected ? 10 : 8.5}" stroke-linecap="round" stroke-linejoin="round"></path>
      <path d="${d}" fill="none" stroke="${esc(col)}" stroke-width="${isSelected ? 5.5 : 4.2}" stroke-linecap="round" stroke-linejoin="round"></path>
      ${polyPts ? `<polygon points="${polyPts}" fill="${esc(col)}" stroke="rgba(7, 12, 17, 0.9)" stroke-width="2" stroke-linejoin="round"></polygon>` : ''}
    </g>`;
  };

  const itemsSvg = visibleItems
    .map((it) => {
      const isSel = selectedItemId && it.id === selectedItemId;
      if (it.kind === 'arrow') return renderArrowMarkup(it, isSel, false);

      if (it.kind === 'smoke' || it.kind === 'flash' || it.kind === 'molotov' || it.kind === 'he') {
        const st = UTILITY_STYLE[it.kind];
        return `<g class="cs2-sb-item cs2-sb-util is-${esc(it.kind)}${isSel ? ' is-selected' : ''}" data-sb-item-id="${esc(it.id)}">
          ${isSel ? `<circle cx="${it.x}" cy="${it.y}" r="${st.r + 7}" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-dasharray="5 3"></circle>` : ''}
          <circle cx="${it.x}" cy="${it.y}" r="${st.r}" fill="${st.fill}" stroke="${st.stroke}" stroke-width="2.8" ${it.kind === 'smoke' ? 'stroke-dasharray="7 4"' : ''}></circle>
          <text x="${it.x}" y="${(it.y + 4.5).toFixed(1)}" text-anchor="middle" direction="ltr" font-size="13" font-weight="900" fill="#f8fafc" stroke="rgba(7,12,17,0.92)" stroke-width="3.5" paint-order="stroke fill">${st.glyph}</text>
        </g>`;
      }

      if (it.kind === 'token') {
        const isCt = it.side === 'CT';
        const fill = isCt ? '#0ea5e9' : '#f59e0b';
        const ink = isCt ? '#031521' : '#1b1002';
        return `<g class="cs2-sb-item cs2-sb-token is-${isCt ? 'ct' : 't'}${isSel ? ' is-selected' : ''}" data-sb-item-id="${esc(it.id)}">
          ${isSel ? `<circle cx="${it.x}" cy="${it.y}" r="22" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-dasharray="5 3"></circle>` : ''}
          <circle cx="${it.x}" cy="${it.y}" r="16" fill="${fill}" stroke="#090d11" stroke-width="3"></circle>
          <text x="${it.x}" y="${(it.y + 4.5).toFixed(1)}" text-anchor="middle" direction="ltr" font-size="12" font-weight="900" fill="${ink}">${esc(it.label)}</text>
        </g>`;
      }

      if (it.kind === 'text') {
        const estW = Math.max(66, String(it.text).length * 9.6 + 22);
        return `<g class="cs2-sb-item cs2-sb-text${isSel ? ' is-selected' : ''}" data-sb-item-id="${esc(it.id)}">
          <rect x="${(it.x - estW / 2).toFixed(1)}" y="${(it.y - 15).toFixed(1)}" width="${estW.toFixed(1)}" height="30" rx="8" fill="rgba(9, 13, 17, 0.88)" stroke="${isSel ? '#c8f36b' : 'rgba(255,255,255,0.28)'}" stroke-width="${isSel ? 2.4 : 1.5}"></rect>
          <text x="${it.x}" y="${(it.y + 4.5).toFixed(1)}" text-anchor="middle" font-size="13.5" font-weight="700" fill="${esc(it.color || '#edf2f5')}">${esc(it.text)}</text>
        </g>`;
      }
      return '';
    })
    .join('');

  const rawClip = String(opts.clipId || 'cs2SbClip').replace(/[^a-zA-Z0-9_-]/g, '');
  const clipId = rawClip || 'cs2SbClip';
  const draftMarkup = draftArrow ? renderArrowMarkup(draftArrow, false, true) : '';

  return `<svg class="cs2-sb-svg${opts.preview ? ' is-preview' : ''}" dir="ltr" viewBox="0 0 1024 1024" role="img" aria-label="${esc(
    `${formatMapLabel(norm.slug)} Strat Board`
  )}">
    <defs>
      <clipPath id="${esc(clipId)}">
        <rect x="0" y="0" width="1024" height="1024" rx="20"></rect>
      </clipPath>
    </defs>
    <rect x="0" y="0" width="1024" height="1024" rx="20" fill="#0a0f15"></rect>
    ${bgUrl ? `<g clip-path="url(#${esc(clipId)})"><image href="${esc(bgUrl)}" x="0" y="0" width="1024" height="1024" preserveAspectRatio="none" style="pointer-events:none"></image></g>` : ''}
    <rect x="4" y="4" width="1016" height="1016" rx="18" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="2" style="pointer-events:none"></rect>
    <g class="cs2-sb-items">${itemsSvg}</g>
    ${draftMarkup ? `<g class="cs2-sb-draft" style="pointer-events:none">${draftMarkup}</g>` : ''}
  </svg>`;
}

export function drawStratStateToCanvas2D(ctx, doc, bgImg = null) {
  if (!ctx) return;
  const norm = normalizeStratDocument(doc);
  const size = STRAT_CANVAS_SIZE;
  const totalH = size + STRAT_PNG_FOOTER_H;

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
  const visibleItems = norm.items.filter((it) => !it.level || it.level === levelFilter);

  for (const it of visibleItems) {
    if (it.kind === 'arrow' && it.points.length >= 2) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(7, 12, 17, 0.88)';
      ctx.lineWidth = 8.5;
      ctx.beginPath();
      it.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();

      ctx.strokeStyle = it.color || '#c8f36b';
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      it.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();

      const head = computeArrowHeadPolygon(it.points);
      if (head) {
        ctx.fillStyle = it.color || '#c8f36b';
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
      ctx.restore();
    } else if (it.kind === 'smoke' || it.kind === 'flash' || it.kind === 'molotov' || it.kind === 'he') {
      const st = UTILITY_STYLE[it.kind];
      ctx.save();
      ctx.beginPath();
      ctx.arc(it.x, it.y, st.r, 0, Math.PI * 2);
      ctx.fillStyle = st.fill;
      ctx.fill();
      if (it.kind === 'smoke') ctx.setLineDash([7, 4]);
      ctx.strokeStyle = st.stroke;
      ctx.lineWidth = 2.8;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = 'rgba(7,12,17,0.92)';
      ctx.lineWidth = 3.5;
      ctx.strokeText(st.glyph, it.x, it.y);
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(st.glyph, it.x, it.y);
      ctx.restore();
    } else if (it.kind === 'token') {
      const isCt = it.side === 'CT';
      ctx.save();
      ctx.beginPath();
      ctx.arc(it.x, it.y, 16, 0, Math.PI * 2);
      ctx.fillStyle = isCt ? '#0ea5e9' : '#f59e0b';
      ctx.fill();
      ctx.strokeStyle = '#090d11';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = isCt ? '#031521' : '#1b1002';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(it.label, it.x, it.y);
      ctx.restore();
    } else if (it.kind === 'text') {
      ctx.save();
      ctx.font = 'bold 13.5px sans-serif';
      const w = Math.max(66, ctx.measureText(it.text).width + 24);
      ctx.fillStyle = 'rgba(9, 13, 17, 0.88)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect?.(it.x - w / 2, it.y - 15, w, 30, 8);
      if (!ctx.roundRect) ctx.rect(it.x - w / 2, it.y - 15, w, 30);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = it.color || '#edf2f5';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(it.text, it.x, it.y);
      ctx.restore();
    }
  }

  // Footer strip
  ctx.fillStyle = '#111820';
  ctx.fillRect(0, size, size, STRAT_PNG_FOOTER_H);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, size + 0.5);
  ctx.lineTo(size, size + 0.5);
  ctx.stroke();

  const headerText = `MatchMind CS2 · ${formatMapLabel(norm.slug)}${isMultiLevelStratMap(norm.slug) ? ` (${norm.level})` : ''} · ${norm.title || norm.side}`;
  ctx.fillStyle = '#c8f36b';
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'start';
  ctx.textBaseline = 'top';
  ctx.fillText(headerText.slice(0, 84), 20, size + 12);

  if (norm.notes) {
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '13px sans-serif';
    ctx.fillText(norm.notes.replace(/\s+/g, ' ').slice(0, 118), 20, size + 40);
  }
}

export async function exportStratBoardToPngBlob(doc) {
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
  canvas.width = STRAT_CANVAS_SIZE;
  canvas.height = STRAT_CANVAS_SIZE + STRAT_PNG_FOOTER_H;
  const ctx = canvas.getContext('2d');
  drawStratStateToCanvas2D(ctx, norm, bgImg);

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

export function renderStratBoardHtml(uiState, locale = getLocale()) {
  const isFa = locale === 'fa';
  const doc = uiState.doc || normalizeStratDocument();
  const activeTool = uiState.activeTool || 'arrow';
  const activeColor = uiState.activeColor || '#c8f36b';
  const activeToken = uiState.activeToken || 'T1';
  const multiLevel = isMultiLevelStratMap(doc.slug);

  const toolDefs = [
    { id: 'arrow', label: trBoard(locale, 'stratBoard.toolArrow', isFa ? 'مسیر / فلش' : 'Path Arrow') },
    { id: 'smoke', label: trBoard(locale, 'stratBoard.toolSmoke', isFa ? 'اسموک' : 'Smoke') },
    { id: 'flash', label: trBoard(locale, 'stratBoard.toolFlash', isFa ? 'فلش' : 'Flash') },
    { id: 'molotov', label: trBoard(locale, 'stratBoard.toolMolotov', isFa ? 'مولوتف' : 'Molotov') },
    { id: 'he', label: trBoard(locale, 'stratBoard.toolHe', isFa ? 'نارنجک HE' : 'HE') },
    { id: 'token', label: trBoard(locale, 'stratBoard.toolToken', isFa ? 'مهره بازیکن' : 'Player Token') },
    { id: 'text', label: trBoard(locale, 'stratBoard.toolText', isFa ? 'یادداشت روی مپ' : 'Map Label') },
    { id: 'select', label: trBoard(locale, 'stratBoard.toolSelect', isFa ? 'جابه‌جایی' : 'Move / Select') },
    { id: 'eraser', label: trBoard(locale, 'stratBoard.toolEraser', isFa ? 'پاک‌کن' : 'Eraser') },
  ];

  const svgHtml = renderStratBoardSvgMarkup(doc, {
    draftArrow: uiState.draftArrow,
    selectedItemId: uiState.selectedItemId,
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

  return `
    <div class="sb-root">
      <div class="sb-header-bar">
        <div class="sb-meta-fields">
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
          }
        </div>

        <div class="sb-history-actions">
          <button type="button" class="btn btn--ghost btn--sm" data-sb-action="undo" ${uiState.canUndo ? '' : 'disabled'}>${esc(trBoard(locale, 'stratBoard.undo', isFa ? 'برگشت (Undo)' : 'Undo'))}</button>
          <button type="button" class="btn btn--ghost btn--sm" data-sb-action="redo" ${uiState.canRedo ? '' : 'disabled'}>${esc(trBoard(locale, 'stratBoard.redo', isFa ? 'بازگشت مجدد (Redo)' : 'Redo'))}</button>
          <button type="button" class="btn btn--ghost btn--sm" data-sb-action="clear" ${doc.items.length || doc.notes ? '' : 'disabled'}>${esc(trBoard(locale, 'stratBoard.clear', isFa ? 'پاک‌کردن بوم' : 'Clear'))}</button>
        </div>
      </div>

      <div class="sb-toolbar">
        <div class="sb-tools-list" role="group" aria-label="${esc(trBoard(locale, 'stratBoard.toolsAria', isFa ? 'ابزارهای رسم تاکتیک' : 'Strat board drawing tools'))}">
          ${toolDefs
            .map(
              (tl) =>
                `<button type="button" class="sb-tool-btn${activeTool === tl.id ? ' is-active' : ''}" data-sb-tool="${tl.id}" aria-pressed="${activeTool === tl.id ? 'true' : 'false'}">${esc(tl.label)}</button>`
            )
            .join('')}
        </div>

        <div class="sb-subtools">
          <div class="sb-colors" role="group" aria-label="${esc(trBoard(locale, 'stratBoard.colorsAria', isFa ? 'رنگ مسیر و برچسب' : 'Path color'))}">
            ${STRAT_PALETTE.map((c) => {
              const colorLbl = trBoard(locale, c.i18nKey, isFa ? c.labelFa : c.labelEn);
              return `<button type="button" class="sb-color-dot${activeColor === c.hex ? ' is-active' : ''}" data-sb-color="${c.hex}" title="${esc(colorLbl)}" aria-label="${esc(colorLbl)}" aria-pressed="${activeColor === c.hex ? 'true' : 'false'}"><span style="background:${c.hex}"></span></button>`;
            }).join('')}
          </div>

          <div class="sb-tokens-picker" role="group" aria-label="${esc(trBoard(locale, 'stratBoard.tokensAria', isFa ? 'انتخاب مهره بازیکن' : 'Select player token'))}">
            ${STRAT_TOKEN_ROSTER.map((tk) => {
              const isCt = tk.startsWith('CT');
              const isSel = activeToken === tk && activeTool === 'token';
              return `<button type="button" class="sb-token-chip is-${isCt ? 'ct' : 't'}${isSel ? ' is-active' : ''}" data-sb-token="${tk}" aria-pressed="${isSel ? 'true' : 'false'}">${tk}</button>`;
            }).join('')}
          </div>
        </div>
      </div>

      ${textPromptHtml}

      <div class="sb-workspace">
        <div class="sb-canvas-col">
          <div class="sb-stage" data-sb-stage>${svgHtml}</div>
          <p class="sb-hint">${esc(
            trBoard(
              locale,
              'stratBoard.stageHint',
              isFa
                ? 'روی دسکتاپ بکشید یا با لمس موبایل بکشید و رها کنید. در ابزار «جابه‌جایی» می‌توانید مهره‌ها، نارنجک‌ها و برچسب‌ها را جابه‌جا کنید.'
                : 'Drag on desktop or swipe on mobile touch screens to draw paths. Switch to "Move / Select" to drag tokens, utility icons, or labels.'
            )
          )}</p>
        </div>

        <aside class="sb-side-col">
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
          </div>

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
          </div>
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

  const uiState = {
    doc: history.get(),
    activeTool: 'arrow',
    activeColor: '#c8f36b',
    activeToken: 'T1',
    selectedItemId: '',
    draftArrow: null,
    textPrompt: null,
    textPromptValue: '',
    canUndo: false,
    canRedo: false,
  };

  let activePointerId = null;
  let draggingItemId = '';
  let dragStartPt = null;
  let dragOrigPos = null;
  let didDragMove = false;
  let arrowPoints = [];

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
    const x = clampCoord(((ev.clientX - rect.left) / rect.width) * STRAT_CANVAS_SIZE);
    const y = clampCoord(((ev.clientY - rect.top) / rect.height) * STRAT_CANVAS_SIZE);
    return { x, y };
  };

  const updateStageFast = () => {
    const stage = hostEl.querySelector('[data-sb-stage]');
    if (!stage) return;
    stage.innerHTML = renderStratBoardSvgMarkup(uiState.doc, {
      draftArrow: uiState.draftArrow,
      selectedItemId: uiState.selectedItemId,
    });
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
    hostEl.innerHTML = renderStratBoardHtml(uiState, getLocaleVal());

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
    const stage = ev.target?.closest?.('[data-sb-stage]');
    if (!stage) return;
    if (ev.button !== undefined && ev.button !== 0 && ev.pointerType === 'mouse') return;

    const pt = getStageCoords(ev);
    if (!pt) return;
    ev.preventDefault();

    activePointerId = ev.pointerId ?? 'mouse';
    const svgEl = stage.querySelector('.cs2-sb-svg');
    if (svgEl && typeof svgEl.setPointerCapture === 'function' && ev.pointerId != null) {
      try {
        svgEl.setPointerCapture(ev.pointerId);
      } catch {}
    }

    const level = uiState.doc.level || 'upper';

    if (uiState.activeTool === 'arrow') {
      arrowPoints = [pt];
      uiState.draftArrow = { kind: 'arrow', points: [pt, pt], color: uiState.activeColor };
      return;
    }

    if (uiState.activeTool === 'select') {
      const hit = findStratItemAtPoint(uiState.doc.items, pt.x, pt.y, level);
      uiState.selectedItemId = hit ? hit.id : '';
      if (hit && hit.kind !== 'arrow') {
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

    if (uiState.activeTool === 'eraser') {
      const hit = findStratItemAtPoint(uiState.doc.items, pt.x, pt.y, level);
      if (hit) {
        history.commit((d) => ({ ...d, items: d.items.filter((it) => it.id !== hit.id) }));
        if (uiState.selectedItemId === hit.id) uiState.selectedItemId = '';
        render();
      }
      activePointerId = null;
      return;
    }

    if (uiState.activeTool === 'text') {
      uiState.textPrompt = { x: pt.x, y: pt.y, level };
      uiState.textPromptValue = '';
      activePointerId = null;
      render();
      const inp = hostEl.querySelector('[data-sb-text-input]');
      if (inp && typeof inp.focus === 'function') inp.focus();
      return;
    }

    if (uiState.activeTool === 'token') {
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
          x: pt.x,
          y: pt.y,
          level,
        });
        return { ...d, items: nextItems };
      });
      advanceNextToken(tkLabel);
      activePointerId = null;
      render();
      return;
    }

    if (['smoke', 'flash', 'molotov', 'he'].includes(uiState.activeTool)) {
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
    if (activePointerId === null) return;
    if (ev.pointerId != null && ev.pointerId !== activePointerId) return;
    const pt = getStageCoords(ev);
    if (!pt) return;

    if (uiState.activeTool === 'arrow') {
      const last = arrowPoints[arrowPoints.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 6) {
        arrowPoints.push(pt);
        uiState.draftArrow = { kind: 'arrow', points: arrowPoints, color: uiState.activeColor };
        updateStageFast();
      }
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
    }
  };

  const finishPointer = () => {
    if (activePointerId === null) return;
    activePointerId = null;

    if (uiState.activeTool === 'arrow') {
      const raw = simplifyStrokePoints(arrowPoints, 10);
      arrowPoints = [];
      uiState.draftArrow = null;
      if (raw.length >= 2) {
        const first = raw[0];
        const last = raw[raw.length - 1];
        if (Math.hypot(last.x - first.x, last.y - first.y) >= 12) {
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
              },
            ],
          }));
        }
      }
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
        history.commit((d) => ({
          ...d,
          items: d.items.map((it) => (it.id === draggedId ? movedItem : it)),
        }));
      }
      didDragMove = false;
      render();
    }
  };

  const onClick = async (ev) => {
    const target = ev.target;
    if (!target || !target.closest) return;

    const toolBtn = target.closest('[data-sb-tool]');
    if (toolBtn) {
      uiState.activeTool = toolBtn.getAttribute('data-sb-tool') || 'arrow';
      if (uiState.activeTool !== 'select') uiState.selectedItemId = '';
      render();
      return;
    }

    const colBtn = target.closest('[data-sb-color]');
    if (colBtn) {
      uiState.activeColor = colBtn.getAttribute('data-sb-color') || '#c8f36b';
      render();
      return;
    }

    const tokBtn = target.closest('[data-sb-token]');
    if (tokBtn) {
      uiState.activeToken = tokBtn.getAttribute('data-sb-token') || 'T1';
      uiState.activeTool = 'token';
      render();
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

    const actBtn = target.closest('[data-sb-action]');
    if (!actBtn) return;
    const act = actBtn.getAttribute('data-sb-action');
    const loc = getLocaleVal();
    const isFa = loc === 'fa';

    if (act === 'undo') {
      history.undo();
      uiState.selectedItemId = '';
      render();
    } else if (act === 'redo') {
      history.redo();
      uiState.selectedItemId = '';
      render();
    } else if (act === 'clear') {
      history.clear();
      uiState.selectedItemId = '';
      render();
    } else if (act === 'cancel-text') {
      uiState.textPrompt = null;
      uiState.textPromptValue = '';
      render();
    } else if (act === 'export-json') {
      const snap = history.get();
      const json = serializeStratJson(snap);
      const blob = new Blob([json], { type: 'application/json' });
      const fname = `matchmind-strat-${snap.slug}-${snap.side.toLowerCase()}.json`;
      triggerFileDownload(blob, fname);
      toast(trBoard(loc, 'stratBoard.toastJsonExported', isFa ? 'فایل JSON استراتژی ذخیره شد.' : 'Strategy JSON downloaded.'), 'ok');
    } else if (act === 'export-png') {
      actBtn.disabled = true;
      try {
        const snap = history.get();
        const pngBlob = await exportStratBoardToPngBlob(snap);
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

    if (target.matches?.('[data-sb-import-json]')) {
      const file = target.files?.[0];
      if (!file) return;
      const loc = getLocaleVal();
      const isFa = loc === 'fa';
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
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
    if (mod && String(ev.key || '').toLowerCase() === 'z') {
      const inInput = ev.target?.matches?.('input, textarea, select');
      if (inInput) return;
      ev.preventDefault();
      if (ev.shiftKey) history.redo();
      else history.undo();
      render();
    } else if (mod && String(ev.key || '').toLowerCase() === 'y') {
      const inInput = ev.target?.matches?.('input, textarea, select');
      if (inInput) return;
      ev.preventDefault();
      history.redo();
      render();
    } else if ((ev.key === 'Delete' || ev.key === 'Backspace') && uiState.selectedItemId) {
      const inInput = ev.target?.matches?.('input, textarea, select');
      if (inInput) return;
      ev.preventDefault();
      const delId = uiState.selectedItemId;
      uiState.selectedItemId = '';
      history.commit((d) => ({ ...d, items: d.items.filter((it) => it.id !== delId) }));
      render();
    } else if (ev.key === 'Escape' && uiState.textPrompt) {
      uiState.textPrompt = null;
      uiState.textPromptValue = '';
      render();
    }
  };

  hostEl.addEventListener('pointerdown', onPointerDown);
  hostEl.addEventListener('pointermove', onPointerMove);
  hostEl.addEventListener('pointerup', finishPointer);
  hostEl.addEventListener('pointercancel', finishPointer);
  hostEl.addEventListener('click', onClick);
  hostEl.addEventListener('change', onChange);
  hostEl.addEventListener('input', onInput);
  hostEl.addEventListener('submit', onSubmit);
  if (typeof document !== 'undefined') document.addEventListener('keydown', onKeyDown);

  render();

  return {
    getDocument: () => history.get(),
    setDocument: (nextDoc) => {
      history.commit(nextDoc);
      render();
    },
    refreshLocale: () => render(),
    unmount: () => {
      disposed = true;
      hostEl.removeEventListener('pointerdown', onPointerDown);
      hostEl.removeEventListener('pointermove', onPointerMove);
      hostEl.removeEventListener('pointerup', finishPointer);
      hostEl.removeEventListener('pointercancel', finishPointer);
      hostEl.removeEventListener('click', onClick);
      hostEl.removeEventListener('change', onChange);
      hostEl.removeEventListener('input', onInput);
      hostEl.removeEventListener('submit', onSubmit);
      if (typeof document !== 'undefined') document.removeEventListener('keydown', onKeyDown);
    },
  };
}
