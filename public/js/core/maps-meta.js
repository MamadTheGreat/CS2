/* MatchMind CS2 Shared Map Metadata & Slug Helpers
 * Single source of truth for map slug normalization, display labels,
 * thumbnail paths (preserving `cache.webp`), and the 9-map Active Duty pool.
 */

export const ACTIVE_DUTY_MAPS = Object.freeze([
  Object.freeze({ key: 'de_mirage', slug: 'mirage', label: 'Mirage' }),
  Object.freeze({ key: 'de_inferno', slug: 'inferno', label: 'Inferno' }),
  Object.freeze({ key: 'de_dust2', slug: 'dust2', label: 'Dust II' }),
  Object.freeze({ key: 'de_nuke', slug: 'nuke', label: 'Nuke' }),
  Object.freeze({ key: 'de_ancient', slug: 'ancient', label: 'Ancient' }),
  Object.freeze({ key: 'de_anubis', slug: 'anubis', label: 'Anubis' }),
  Object.freeze({ key: 'de_overpass', slug: 'overpass', label: 'Overpass' }),
  Object.freeze({ key: 'de_train', slug: 'train', label: 'Train' }),
  Object.freeze({ key: 'de_vertigo', slug: 'vertigo', label: 'Vertigo' }),
]);

export const MAP_LABELS = Object.freeze({
  mirage: 'Mirage',
  inferno: 'Inferno',
  dust2: 'Dust II',
  nuke: 'Nuke',
  ancient: 'Ancient',
  anubis: 'Anubis',
  overpass: 'Overpass',
  train: 'Train',
  vertigo: 'Vertigo',
  cache: 'Cache',
});

export const MAP_SLUG_ALIASES = Object.freeze({
  mirage: 'mirage',
  de_mirage: 'mirage',
  inferno: 'inferno',
  de_inferno: 'inferno',
  dust2: 'dust2',
  'dust ii': 'dust2',
  'dust 2': 'dust2',
  dustii: 'dust2',
  de_dust2: 'dust2',
  nuke: 'nuke',
  de_nuke: 'nuke',
  ancient: 'ancient',
  de_ancient: 'ancient',
  anubis: 'anubis',
  de_anubis: 'anubis',
  overpass: 'overpass',
  de_overpass: 'overpass',
  train: 'train',
  de_train: 'train',
  vertigo: 'vertigo',
  de_vertigo: 'vertigo',
  cache: 'cache',
  de_cache: 'cache',
});

export const ACTIVE_DUTY_MAP_SLUGS = new Set(ACTIVE_DUTY_MAPS.map((m) => m.slug));
export const VALID_MAP_FILES = new Set(Object.keys(MAP_LABELS));

export function normalizeMapSlug(rawName, { fallback = 'mirage' } = {}) {
  const cleaned = String(rawName || '')
    .trim()
    .toLowerCase()
    .replace(/^map-/, '');
  if (!cleaned) return fallback;
  const spaced = cleaned.replace(/-/g, ' ').trim();
  if (MAP_SLUG_ALIASES[cleaned]) return MAP_SLUG_ALIASES[cleaned];
  if (MAP_SLUG_ALIASES[spaced]) return MAP_SLUG_ALIASES[spaced];
  const bare = cleaned.split('/').pop().replace(/^de_/, '').replace(/[^a-z0-9]/g, '');
  if (bare === 'dustii' || bare === 'dust2') return 'dust2';
  return MAP_SLUG_ALIASES[bare] || bare || fallback;
}

export function getMapThumbnailUrl(rawName, { activeDutyOnly = false } = {}) {
  const slug = normalizeMapSlug(rawName);
  const allowed = activeDutyOnly ? ACTIVE_DUTY_MAP_SLUGS : VALID_MAP_FILES;
  return allowed.has(slug) ? `/assets/maps/${slug}.webp` : '/assets/maps/mirage.webp';
}

export function formatMapLabel(rawName, { fallback = 'Unknown' } = {}) {
  const slug = normalizeMapSlug(rawName, { fallback: '' });
  if (slug && MAP_LABELS[slug]) return MAP_LABELS[slug];
  const s = String(rawName || '')
    .replace(/^de_/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : fallback;
}
