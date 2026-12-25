/**
 * Centralized server-side CS2 map name & alias normalization.
 * Used by demo pipeline, demo routes, and OCR scoreboard parsing.
 */
export const SERVER_MAP_ALIASES = Object.freeze({
  dust2: 'Dust II',
  'dust 2': 'Dust II',
  'dust ii': 'Dust II',
  dustii: 'Dust II',
  mirage: 'Mirage',
  train: 'Train',
  nuke: 'Nuke',
  overpass: 'Overpass',
  inferno: 'Inferno',
  ancient: 'Ancient',
  vertigo: 'Vertigo',
  cache: 'Cache',
  anubis: 'Anubis',
});

export function normalizeServerMapName(rawMap, defaultMaps = [], maxLen = 60) {
  const cleaned = String(rawMap ?? '')
    .trim()
    .slice(0, maxLen);
  const baseSegment = cleaned.replace(/^.*[/\\]/, '').replace(/\.bsp$/i, '').trim();
  const key = baseSegment
    .toLowerCase()
    .replace(/^(?:de_|cs_|ar_|map-)/, '')
    .trim();
  if (SERVER_MAP_ALIASES[key]) return SERVER_MAP_ALIASES[key];
  const compact = key.replace(/[\s_-]+/g, '');
  if (SERVER_MAP_ALIASES[compact]) return SERVER_MAP_ALIASES[compact];
  const fromDefaults = Array.isArray(defaultMaps)
    ? defaultMaps.find((m) => String(m?.name || '').toLowerCase() === key)?.name
    : '';
  return fromDefaults || cleaned;
}

export function normalizeServerMapSlug(rawMap) {
  const label = normalizeServerMapName(rawMap);
  return String(label || '')
    .toLowerCase()
    .replace(/^de_/, '')
    .replace(/[^a-z0-9]/g, '')
    .replace(/^dustii$/, 'dust2');
}
