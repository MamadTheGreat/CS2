/* Sheets Store — 5v5 Club Tactical Strategies Validation & Row Serialization (/server/services/sheets-store/strats.js)
 * Strictly handles shared 5v5 Club strategies (never leaked into GET /api/data).
 */
import { createError } from '../../middleware/security-headers.js';
import { tServer } from '../../locales/registry.js';
import { clean, safeJson, uid } from './constants.js';

export const CLUB_STRAT_MAX_BYTES = 150 * 1024;
export const CLUB_STRAT_MAX_ITEMS = 200;
export const CLUB_STRAT_MAX_RECORDS = 200;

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

export function sanitizeClubStratItems(rawItems) {
  const list = Array.isArray(rawItems) ? rawItems : [];
  const out = [];
  for (let idx = 0; idx < list.length && out.length < CLUB_STRAT_MAX_ITEMS; idx += 1) {
    const raw = list[idx];
    if (!raw || typeof raw !== 'object') continue;
    const kind = String(raw.kind || raw.type || '').trim().toLowerCase();
    const level = raw.level === 'lower' ? 'lower' : 'upper';
    const id = clean(raw.id || `it_${Date.now().toString(36)}_${idx}`, 64) || `it_${idx}`;

    if (kind === 'arrow') {
      const pts = (Array.isArray(raw.points) ? raw.points : [])
        .filter((pt) => pt && (Array.isArray(pt) || typeof pt === 'object'))
        .map((pt) => ({
          x: clampCoord(Array.isArray(pt) ? pt[0] : pt.x),
          y: clampCoord(Array.isArray(pt) ? pt[1] : pt.y),
        }))
        .slice(0, 180);
      if (pts.length < 2) continue;
      const color = /^#[0-9a-fA-F]{6}$/.test(String(raw.color || '')) ? String(raw.color) : '#c8f36b';
      out.push({ id, kind: 'arrow', points: pts, color, level });
    } else if (kind === 'smoke' || kind === 'flash' || kind === 'molotov' || kind === 'he') {
      out.push({ id, kind, x: clampCoord(raw.x), y: clampCoord(raw.y), level });
    } else if (kind === 'token') {
      const rawLbl = String(raw.label || 'T1').trim().toUpperCase();
      const label = CLUB_STRAT_VALID_TOKENS.has(rawLbl) ? rawLbl : 'T1';
      out.push({
        id,
        kind: 'token',
        label,
        side: label.startsWith('CT') ? 'CT' : 'T',
        x: clampCoord(raw.x),
        y: clampCoord(raw.y),
        level,
      });
    } else if (kind === 'text') {
      const text = clean(raw.text, 48);
      if (!text) continue;
      const color = /^#[0-9a-fA-F]{6}$/.test(String(raw.color || '')) ? String(raw.color) : '#edf2f5';
      out.push({ id, kind: 'text', text, color, x: clampCoord(raw.x), y: clampCoord(raw.y), level });
    }
  }
  return out;
}

export function normalizeClubStratPayload(input, authorMeta = {}, { existingRecord = null, locale = 'fa' } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw createError(tServer(locale, 'invalidRequest'), 400);
  }
  const rawBytes = Buffer.byteLength(JSON.stringify(input), 'utf8');
  if (rawBytes > CLUB_STRAT_MAX_BYTES) {
    throw createError(tServer(locale, 'stratPayloadTooLarge'), 400);
  }

  const now = new Date().toISOString();
  const rawId = clean(input.id, 80).replace(/[^a-zA-Z0-9_-]/g, '');
  const id = rawId || existingRecord?.id || `clubstrat_${uid()}`;
  const slug = normalizeClubStratSlug(input.slug || input.map || input.mapSlug || 'mirage');
  const side = String(input.side || '').trim().toUpperCase() === 'CT' ? 'CT' : 'T';
  const level = input.level === 'lower' ? 'lower' : 'upper';
  const rawTitle = clean(input.title, 100);
  const title = rawTitle || `${slug.toUpperCase()} ${side}`;
  const notes = clean(input.notes, 600);
  const items = sanitizeClubStratItems(input.items);

  const authorPlayerId = clean(
    authorMeta.authorPlayerId ?? existingRecord?.authorPlayerId ?? '',
    80
  );
  const authorName = clean(
    authorMeta.authorName ?? existingRecord?.authorName ?? '',
    60
  );
  const createdAt = clean(existingRecord?.createdAt || input.createdAt, 40) || now;

  const packedJson = JSON.stringify({
    version: 1,
    slug,
    map: `de_${slug}`,
    side,
    level,
    title,
    items,
    notes,
  });
  if (Buffer.byteLength(packedJson, 'utf8') > CLUB_STRAT_MAX_BYTES) {
    throw createError(tServer(locale, 'stratPayloadTooLarge'), 400);
  }

  return {
    id,
    version: 1,
    source: 'club',
    slug,
    map: `de_${slug}`,
    side,
    level,
    title,
    items,
    notes,
    authorPlayerId,
    authorName,
    createdAt,
    updatedAt: now,
  };
}

export function serializeClubStratRow(strat) {
  const s = strat && typeof strat === 'object' ? strat : {};
  const packedJson = JSON.stringify({
    version: 1,
    slug: normalizeClubStratSlug(s.slug || s.map || 'mirage'),
    map: `de_${normalizeClubStratSlug(s.slug || s.map || 'mirage')}`,
    side: s.side === 'CT' ? 'CT' : 'T',
    level: s.level === 'lower' ? 'lower' : 'upper',
    title: clean(s.title, 100),
    items: sanitizeClubStratItems(s.items),
    notes: clean(s.notes, 600),
  });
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

    list.push({
      id,
      version: 1,
      source: 'club',
      slug,
      map: `de_${slug}`,
      side,
      level,
      title,
      items: sanitizeClubStratItems(parsedDoc?.items),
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
