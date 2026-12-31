/* MatchMind CS2 — Precomputed Map Callout Anchor Catalog (v8.0 Phase 1 · Action 1.2.2)
 * (/server/services/ai-tools/callout-catalog.js)
 *
 * Precomputes radar [0..1024] centers and deck levels for all 171 callout zones across
 * the 9 Active Duty CS2 maps from demo-extractor/map_callouts.mjs.
 *
 * Zero external side effects, zero import cycles, compact prompt formatting (<= 450 chars).
 */

import {
  MAP_CALLOUT_ZONES,
  MAP_RADAR_META,
  RADAR_CANVAS_SIZE,
  SUPPORTED_CALLOUT_MAPS,
  normalizeMapName,
  worldToRadarPixel,
} from '../../../demo-extractor/map_callouts.mjs';
import { resolveDeckLevel } from '../../../demo-extractor/tactical_geometry.mjs';

export const CALLOUT_CATALOG_VERSION = '1.0.0';
export const CALLOUT_PROMPT_MAX_CHARS = 450;

const COMMON_MAP_ALIASES = Object.freeze({
  a: 'A Site',
  'a bombsite': 'A Site',
  'bombsite a': 'A Site',
  'site a': 'A Site',
  b: 'B Site',
  'b bombsite': 'B Site',
  'bombsite b': 'B Site',
  'site b': 'B Site',
  ct: 'CT Spawn',
  'ct base': 'CT Spawn',
  t: 'T Spawn',
  't base': 'T Spawn',
});

const MAP_SPECIFIC_ALIASES = Object.freeze({
  de_mirage: Object.freeze({
    ramp: 'A Ramp',
    'mirage ramp': 'A Ramp',
    'a main': 'A Ramp',
    apps: 'B Apartments',
    apartments: 'B Apartments',
    'b apps': 'B Apartments',
    'b apartments': 'B Apartments',
    'mid window': 'Window',
    window: 'Window',
    sniper: 'Window',
    'snipers nest': 'Window',
    nest: 'Window',
    con: 'Connector',
    cat: 'Catwalk',
    short: 'B Short',
    kitchen: 'Market',
    shop: 'Market',
    ladder: 'Ladder Room',
    under: 'Underpass',
    tv: 'TV Room',
    ticket: 'Ticket Booth',
    triple: 'A Site',
    tetris: 'A Ramp',
    sandwich: 'A Site',
    firebox: 'A Site',
    van: 'B Site',
    bench: 'B Site',
    topmid: 'Top Mid',
    'top middle': 'Top Mid',
  }),
  de_inferno: Object.freeze({
    apps: 'Apartments',
    'a apps': 'Apartments',
    halls: 'Apartments',
    short: 'Short A',
    long: 'Arch',
    'a long': 'Arch',
    lib: 'Library',
    grave: 'Graveyard',
    pit: 'Pit',
    botbanana: 'Bottom Banana',
    'bot banana': 'Bottom Banana',
    ramp: 'T Ramp',
    '2nd mid': 'Second Mid',
    altmid: 'Alt Mid',
    topmid: 'Mid',
    ruins: 'Church',
    construction: 'Church',
    moto: 'Library',
    ct: 'CT Spawn',
  }),
  de_dust2: Object.freeze({
    long: 'Long A',
    short: 'Short A',
    cat: 'Catwalk',
    tuns: 'Upper Tunnels',
    tunnels: 'Upper Tunnels',
    'b tunnels': 'Upper Tunnels',
    'upper tuns': 'Upper Tunnels',
    'lower tuns': 'Lower Tunnels',
    'outside tuns': 'Outside Tunnels',
    doors: 'Long Doors',
    'long doors': 'Long Doors',
    'mid door': 'Mid Doors',
    suicide: 'Mid Doors',
    xbox: 'Mid',
    palm: 'Mid',
    topmid: 'Top Mid',
    goose: 'A Site',
    ramp: 'A Site',
  }),
  de_nuke: Object.freeze({
    'a main': 'Mini',
    main: 'Mini',
    heaven: 'Heaven',
    hell: 'Hell',
    marshmallow: 'Silo',
    twinkie: 'Silo',
    roof: 'T Roof',
    red: 'Outside',
    control: 'Control Room',
    'lower ramp': 'Ramp Lower',
    'ramp lower': 'Ramp Lower',
    'b ramp': 'Ramp Lower',
    vent: 'Decon',
    vents: 'Decon',
    aqua: 'Decon',
    garage: 'Garage',
    outside: 'Outside',
    secret: 'Secret',
    squeaky: 'Squeaky',
    hut: 'Hut',
    'big box': 'Ramp',
    turnpike: 'Ramp',
  }),
  de_ancient: Object.freeze({
    redroom: 'House',
    'red room': 'House',
    jaguar: 'Cave',
    cheetah: 'Lane',
    catwalk: 'Lane',
    short: 'Lane',
    long: 'A Long',
    ramp: 'B Ramp',
    alley: 'B Alley',
    mid: 'Mid',
  }),
  de_anubis: Object.freeze({
    canals: 'Canal',
    water: 'Canal',
    ebox: 'Connector',
    rug: 'Temple',
    cam: 'Dark',
    camera: 'Walkway',
    catwalk: 'Walkway',
    'main a': 'A Main',
    'main b': 'B Main',
    plateau: 'Heaven',
    pillar: 'A Site',
    streets: 'Alley',
  }),
  de_overpass: Object.freeze({
    toilets: 'Bathrooms',
    restrooms: 'Bathrooms',
    short: 'Short',
    'b short': 'Short',
    long: 'Long A',
    con: 'Connector',
    barrels: 'B Site',
    toxic: 'B Site',
    heaven: 'Heaven',
    truck: 'A Site',
    dice: 'A Site',
    pipe: 'Monster',
    pillar: 'Water',
  }),
  de_train: Object.freeze({
    'brown halls': 'Brown Halls Upper',
    halls: 'Brown Halls Upper',
    upper: 'B Upper',
    lower: 'B Lower',
    'b halls': 'B Upper',
    ivy: 'Ivy',
    pop: 'Popdog',
    ladder: 'Popdog',
    olof: 'Electric',
    elec: 'Electric',
    con: 'Connector',
    ramp: 'B Ramp',
    main: 'A Main',
    tmain: 'T Main',
  }),
  de_vertigo: Object.freeze({
    ramp: 'A Ramp',
    stairs: 'B Stairs',
    sandbags: 'Mid',
    sidewalk: 'A Site',
    scaffolding: 'A Site',
    gen: 'Elevator',
    generator: 'Elevator',
    yellow: 'Crane',
  }),
});

// Multi-level deck equivalents when preferredLevel is explicitly specified
const DECK_PAIR_OVERRIDES = Object.freeze({
  de_nuke: Object.freeze({
    upper: Object.freeze({ 'ramp lower': 'Ramp', 'lower ramp': 'Ramp' }),
    lower: Object.freeze({ ramp: 'Ramp Lower' }),
  }),
  de_train: Object.freeze({
    upper: Object.freeze({
      'b lower': 'B Upper',
      'b halls': 'B Upper',
      'brown halls': 'Brown Halls Upper',
      'brown halls lower': 'Brown Halls Upper',
    }),
    lower: Object.freeze({
      'b upper': 'B Lower',
      'b halls': 'B Lower',
      'brown halls': 'Brown Halls Lower',
      'brown halls upper': 'Brown Halls Lower',
    }),
  }),
  de_vertigo: Object.freeze({
    upper: Object.freeze({
      'lower mid': 'Mid',
      'lower b stairs': 'B Stairs',
      'lower a ramp': 'A Ramp',
    }),
    lower: Object.freeze({
      mid: 'Lower Mid',
      'b stairs': 'Lower B Stairs',
      stairs: 'Lower B Stairs',
      'a ramp': 'Lower A Ramp',
      ramp: 'Lower A Ramp',
    }),
  }),
});

function round1(n) {
  return Math.round(n * 10) / 10;
}

function normalizeQueryText(q) {
  if (typeof q !== 'string') return '';
  return q
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeLevel(lvl) {
  if (typeof lvl !== 'string') return null;
  const s = lvl.trim().toLowerCase();
  if (s === 'upper' || s === 'lower') return s;
  return null;
}

function tokenize(normText) {
  return normText ? normText.split(' ').filter(Boolean) : [];
}

function damerauLevenshteinDistance(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

function buildPrecomputedCatalog() {
  const byMap = {};
  for (const mapName of SUPPORTED_CALLOUT_MAPS) {
    const zones = MAP_CALLOUT_ZONES[mapName] || [];
    const meta = MAP_RADAR_META[mapName];
    const isMulti = Boolean(meta && meta.z_threshold !== null);
    const entries = [];

    for (const zone of zones) {
      const wx = (zone.x[0] + zone.x[1]) / 2;
      const wy = (zone.y[0] + zone.y[1]) / 2;
      const wz = Array.isArray(zone.z) ? (zone.z[0] + zone.z[1]) / 2 : null;
      const px = worldToRadarPixel(mapName, wx, wy);
      if (!px) continue;
      if (px.px < 0 || px.px > RADAR_CANVAS_SIZE || px.py < 0 || px.py > RADAR_CANVAS_SIZE) continue;

      let level = 'upper';
      if (isMulti && wz !== null) {
        const resolved = resolveDeckLevel(mapName, wz);
        if (resolved === 'upper' || resolved === 'lower') {
          level = resolved;
        }
      }

      const normName = normalizeQueryText(zone.name);
      entries.push(
        Object.freeze({
          name: zone.name,
          normName,
          tokens: Object.freeze(tokenize(normName)),
          radarX: round1(px.px),
          radarY: round1(px.py),
          level,
        })
      );
    }

    byMap[mapName] = Object.freeze(entries);
  }
  return Object.freeze(byMap);
}

export const CALLOUT_CATALOG = buildPrecomputedCatalog();

function toAnchorOutput(entry, matchType) {
  return {
    name: entry.name,
    radarX: entry.radarX,
    radarY: entry.radarY,
    level: entry.level,
    matchType,
  };
}

export function getMapCalloutEntries(mapSlug, level = null) {
  const normMap = normalizeMapName(mapSlug);
  if (!normMap || !Object.prototype.hasOwnProperty.call(CALLOUT_CATALOG, normMap)) {
    return [];
  }
  const all = CALLOUT_CATALOG[normMap];
  const lvl = normalizeLevel(level);
  const isMulti = MAP_RADAR_META[normMap]?.z_threshold !== null;
  if (!isMulti || !lvl) return all;
  return all.filter((e) => e.level === lvl);
}

/**
 * Resolves a map callout name / alias / fuzzy query into its precomputed
 * radar [0..1024] center and deck level.
 *
 * Returns { name, radarX, radarY, level, matchType: 'exact' | 'alias' | 'fuzzy' } | null
 */
export function resolveCalloutAnchor(mapSlug, calloutQuery, preferredLevel = null) {
  const normMap = normalizeMapName(mapSlug);
  if (!normMap || !Object.prototype.hasOwnProperty.call(CALLOUT_CATALOG, normMap)) {
    return null;
  }
  const normQuery = normalizeQueryText(calloutQuery);
  if (!normQuery) return null;

  const entries = CALLOUT_CATALOG[normMap];
  const isMulti = MAP_RADAR_META[normMap]?.z_threshold !== null;
  const prefLvl = isMulti ? normalizeLevel(preferredLevel) : null;

  const findExactByName = (targetNorm, reqLevel = null) => {
    const matches = entries.filter((e) => e.normName === targetNorm);
    if (!matches.length) return null;
    if (reqLevel) {
      const sameLvl = matches.find((e) => e.level === reqLevel);
      if (sameLvl) return sameLvl;
    }
    return matches[0];
  };

  // 1. Check multi-level deck-equivalent overrides first when preferredLevel is given
  // (e.g. Vertigo "Mid" with preferredLevel="lower" -> "Lower Mid"; Nuke "Ramp" + "lower" -> "Ramp Lower")
  if (isMulti && prefLvl) {
    const deckOverride = DECK_PAIR_OVERRIDES[normMap]?.[prefLvl]?.[normQuery];
    if (deckOverride) {
      const targetEntry = findExactByName(normalizeQueryText(deckOverride), prefLvl);
      if (targetEntry) {
        return toAnchorOutput(targetEntry, 'alias');
      }
    }
  }

  // 2. Exact match
  const exactSameLvl = findExactByName(normQuery, prefLvl);
  if (exactSameLvl) {
    if (!prefLvl || exactSameLvl.level === prefLvl) {
      return toAnchorOutput(exactSameLvl, 'exact');
    }
    // Check if there is a same-stem stacked alternative on preferredLevel before returning exact other-deck zone
    const stackedAlt = entries.find(
      (e) =>
        e.level === prefLvl &&
        (e.normName === `lower ${normQuery}` ||
          e.normName === `upper ${normQuery}` ||
          e.normName === `${normQuery} lower` ||
          e.normName === `${normQuery} upper`)
    );
    if (stackedAlt) {
      return toAnchorOutput(stackedAlt, 'alias');
    }
    return toAnchorOutput(exactSameLvl, 'exact');
  }

  // 3. Alias lookup (map-specific aliases take priority over generic aliases)
  const mapAliasTarget = MAP_SPECIFIC_ALIASES[normMap]?.[normQuery] || null;
  const commonAliasTarget = COMMON_MAP_ALIASES[normQuery] || null;
  const aliasName = mapAliasTarget || commonAliasTarget;
  if (aliasName) {
    const aliasNorm = normalizeQueryText(aliasName);
    if (isMulti && prefLvl) {
      const deckOverride = DECK_PAIR_OVERRIDES[normMap]?.[prefLvl]?.[aliasNorm];
      if (deckOverride) {
        const overridden = findExactByName(normalizeQueryText(deckOverride), prefLvl);
        if (overridden) return toAnchorOutput(overridden, 'alias');
      }
    }
    const aliasEntry = findExactByName(aliasNorm, prefLvl);
    if (aliasEntry) {
      return toAnchorOutput(aliasEntry, 'alias');
    }
  }

  // 4. Fuzzy match (token / substring / edit-distance), prioritizing preferredLevel on multi-level maps
  const qTokens = tokenize(normQuery);
  const candidatePool = prefLvl
    ? entries.filter((e) => e.level === prefLvl)
    : entries;
  const poolsToCheck = prefLvl && candidatePool.length > 0 ? [candidatePool, entries] : [entries];

  for (const pool of poolsToCheck) {
    let bestEntry = null;
    let bestScore = -1;

    for (const entry of pool) {
      let score = 0;
      const eNorm = entry.normName;

      // Strong substring containment
      if (eNorm.includes(normQuery) && normQuery.length >= 3) {
        score = Math.max(score, 0.72 + (normQuery.length / Math.max(eNorm.length, 1)) * 0.18);
      } else if (normQuery.includes(eNorm) && eNorm.length >= 3) {
        score = Math.max(score, 0.68 + (eNorm.length / Math.max(normQuery.length, 1)) * 0.18);
      }

      // Token overlap (Jaccard-weighted toward canonical name)
      if (qTokens.length > 0 && entry.tokens.length > 0) {
        let matched = 0;
        for (const qt of qTokens) {
          if (entry.tokens.some((et) => et === qt || (qt.length >= 3 && et.startsWith(qt)))) {
            matched += 1;
          }
        }
        if (matched > 0) {
          const unionCount = new Set([...qTokens, ...entry.tokens]).size;
          const overlapScore = matched / unionCount;
          score = Math.max(score, 0.5 + overlapScore * 0.4);
        }
      }

      // Typo-tolerant edit distance for close single-word/phrase queries
      if (normQuery.length >= 4) {
        const dist = damerauLevenshteinDistance(normQuery, eNorm);
        const maxLen = Math.max(normQuery.length, eNorm.length);
        const sim = 1 - dist / maxLen;
        if (sim >= 0.68) {
          score = Math.max(score, sim * 0.9);
        }
      }

      if (score > bestScore) {
        bestScore = score;
        bestEntry = entry;
      }
    }

    if (bestEntry && bestScore >= 0.58) {
      return toAnchorOutput(bestEntry, 'fuzzy');
    }
  }

  return null;
}

/**
 * Generates an ultra-compact textual list of valid callout names (and deck level
 * for multi-level maps) for prompt injection, strictly bounded within ~450 chars
 * and NEVER embedding coordinate tables.
 */
export function listMapCalloutsForPrompt(mapSlug, level = null) {
  const normMap = normalizeMapName(mapSlug);
  if (!normMap || !Object.prototype.hasOwnProperty.call(CALLOUT_CATALOG, normMap)) {
    return '';
  }

  const all = CALLOUT_CATALOG[normMap];
  const isMulti = MAP_RADAR_META[normMap]?.z_threshold !== null;
  const reqLevel = isMulti ? normalizeLevel(level) : null;

  let text = '';
  if (!isMulti) {
    text = `Callouts (${normMap}): ${all.map((e) => e.name).join(', ')}`;
  } else if (reqLevel) {
    const filtered = all.filter((e) => e.level === reqLevel);
    text = `Callouts (${normMap}, ${reqLevel}): ${filtered.map((e) => e.name).join(', ')}`;
  } else {
    const upperNames = all.filter((e) => e.level === 'upper').map((e) => e.name).join(', ');
    const lowerNames = all.filter((e) => e.level === 'lower').map((e) => e.name).join(', ');
    text = `Callouts (${normMap}): [upper] ${upperNames} | [lower] ${lowerNames}`;
  }

  if (text.length <= CALLOUT_PROMPT_MAX_CHARS) return text;
  const sliced = text.slice(0, CALLOUT_PROMPT_MAX_CHARS - 3);
  const lastComma = sliced.lastIndexOf(',');
  return `${(lastComma > 60 ? sliced.slice(0, lastComma) : sliced).trim()}...`;
}

/**
 * Computes exact radar sightline angle_deg in [-180..180] from `fromPt` to `toPt`.
 * Matches Strat Board SVG/Canvas radar orientation: +X = 0, +Y (down) = +90, -Y (up) = -90.
 */
export function resolveAngleDegBetweenPoints(fromPt, toPt) {
  if (!fromPt || typeof fromPt !== 'object' || !toPt || typeof toPt !== 'object') {
    return null;
  }
  const fx = Number(fromPt.radarX ?? fromPt.radar_x ?? fromPt.x);
  const fy = Number(fromPt.radarY ?? fromPt.radar_y ?? fromPt.y);
  const tx = Number(toPt.radarX ?? toPt.radar_x ?? toPt.x);
  const ty = Number(toPt.radarY ?? toPt.radar_y ?? toPt.y);

  if (!Number.isFinite(fx) || !Number.isFinite(fy) || !Number.isFinite(tx) || !Number.isFinite(ty)) {
    return null;
  }
  const dx = tx - fx;
  const dy = ty - fy;
  if (Math.hypot(dx, dy) < 1e-6) {
    return null;
  }

  let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (deg > 180) deg -= 360;
  if (deg < -180) deg += 360;
  const rounded = Math.round(deg * 10) / 10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Returns up to `limit` valid callout names on `mapSlug` near a radar point or query string,
 * used by the Phase 4 self-correction loop when rejecting invalid callouts or coordinates.
 */
export function suggestNearestCallouts(mapSlug, queryOrPoint = null, { level = null, limit = 5 } = {}) {
  const normMap = normalizeMapName(mapSlug);
  if (!normMap || !Object.prototype.hasOwnProperty.call(CALLOUT_CATALOG, normMap)) {
    return [];
  }
  const maxItems = Math.max(1, Math.min(12, Math.floor(Number(limit) || 5)));
  const pool = getMapCalloutEntries(normMap, level);
  const candidates = pool.length ? pool : CALLOUT_CATALOG[normMap];
  if (!candidates.length) return [];

  if (queryOrPoint && typeof queryOrPoint === 'object') {
    const px = Number(queryOrPoint.radarX ?? queryOrPoint.radar_x ?? queryOrPoint.x);
    const py = Number(queryOrPoint.radarY ?? queryOrPoint.radar_y ?? queryOrPoint.y);
    if (Number.isFinite(px) && Number.isFinite(py)) {
      return [...candidates]
        .sort((a, b) => Math.hypot(a.radarX - px, a.radarY - py) - Math.hypot(b.radarX - px, b.radarY - py))
        .slice(0, maxItems)
        .map((e) => e.name);
    }
  }

  if (typeof queryOrPoint === 'string' && queryOrPoint.trim()) {
    const normQuery = normalizeQueryText(queryOrPoint);
    const qTokens = tokenize(normQuery);
    const ranked = [...candidates].map((entry) => {
      let score = 0;
      if (normQuery && (entry.normName.includes(normQuery) || normQuery.includes(entry.normName))) {
        score += 3;
      }
      if (qTokens.length > 0 && entry.tokens.length > 0) {
        for (const qt of qTokens) {
          if (entry.tokens.some((et) => et === qt || (qt.length >= 2 && et.startsWith(qt)))) {
            score += 2;
          }
        }
      }
      if (normQuery) {
        const dist = damerauLevenshteinDistance(normQuery, entry.normName);
        score += Math.max(0, 1 - dist / Math.max(normQuery.length, entry.normName.length, 1));
      }
      return { name: entry.name, score };
    });
    ranked.sort((a, b) => b.score - a.score);
    return ranked.slice(0, maxItems).map((r) => r.name);
  }

  return candidates.slice(0, maxItems).map((e) => e.name);
}
