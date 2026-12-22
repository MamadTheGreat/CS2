/**
 * CS2 Map Callout Resolver (Action 1.4.2)
 * Maps Source 2 world coordinates (x, y, z) to standard CS2 competitive callout names.
 * Supports: de_mirage, de_inferno, de_dust2, de_nuke, de_ancient, de_anubis, de_overpass, de_train, de_vertigo.
 * Returns null whenever coordinates are missing/invalid, the map is unsupported,
 * a stacked multi-level zone lacks a valid z coordinate, or the point lies outside all zones.
 */

export const CALLOUT_MAPPING_VERSION = '1.0.0';

/** Official CS2 radar overview metadata (1024x1024 reference canvas). */
export const MAP_RADAR_META = Object.freeze({
  de_mirage: Object.freeze({ pos_x: -3230, pos_y: 1713, scale: 5.0, z_threshold: null }),
  de_inferno: Object.freeze({ pos_x: -2087, pos_y: 3870, scale: 4.9, z_threshold: null }),
  de_dust2: Object.freeze({ pos_x: -2476, pos_y: 3239, scale: 4.4, z_threshold: null }),
  de_nuke: Object.freeze({ pos_x: -3453, pos_y: 2887, scale: 7.0, z_threshold: -495 }),
  de_ancient: Object.freeze({ pos_x: -2953, pos_y: 2164, scale: 5.0, z_threshold: null }),
  de_anubis: Object.freeze({ pos_x: -2796, pos_y: 3328, scale: 5.22, z_threshold: null }),
  de_overpass: Object.freeze({ pos_x: -4831, pos_y: 1781, scale: 5.2, z_threshold: null }),
  de_train: Object.freeze({ pos_x: -2308, pos_y: 2078, scale: 4.082, z_threshold: -50 }),
  de_vertigo: Object.freeze({ pos_x: -3168, pos_y: 1762, scale: 4.0, z_threshold: 11700 }),
});

/**
 * Zone definitions ordered from most specific (sites, landmarks, vertical decks)
 * to broader corridors (mid, outside, spawns).
 * Bounds are in Source 2 world units: { x: [min, max], y: [min, max], z?: [min, max], z_required?: boolean }.
 */
export const MAP_CALLOUT_ZONES = Object.freeze({
  de_mirage: Object.freeze([
    { name: 'A Site', x: [-860, -120], y: [-2360, -1550] },
    { name: 'Palace', x: [-250, 350], y: [-2480, -1950] },
    { name: 'A Ramp', x: [-120, 620], y: [-1900, -1200] },
    { name: 'Jungle', x: [-1220, -800], y: [-1700, -1180] },
    { name: 'Ticket Booth', x: [-1550, -1080], y: [-2450, -1880] },
    { name: 'CT Spawn', x: [-2050, -1420], y: [-2350, -1550] },
    { name: 'Connector', x: [-920, -480], y: [-1280, -760] },
    { name: 'Window', x: [-1250, -860], y: [-840, -420] },
    { name: 'Underpass', x: [-880, -420], y: [-360, 180] },
    { name: 'Catwalk', x: [-1300, -780], y: [-420, 260] },
    { name: 'Market', x: [-2120, -1480], y: [-1020, -260] },
    { name: 'B Site', x: [-2320, -1620], y: [-100, 680] },
    { name: 'B Apartments', x: [-1360, -100], y: [260, 960] },
    { name: 'B Short', x: [-1680, -1180], y: [-120, 340] },
    { name: 'T Spawn', x: [820, 1580], y: [-620, 260] },
    { name: 'Top Mid', x: [120, 820], y: [-920, -120] },
    { name: 'Mid', x: [-560, 180], y: [-920, -180] },
  ]),

  de_inferno: Object.freeze([
    { name: 'A Site', x: [1720, 2460], y: [140, 920] },
    { name: 'Pit', x: [2220, 2720], y: [-120, 480] },
    { name: 'Apartments', x: [1300, 2320], y: [-520, 140] },
    { name: 'Library', x: [1650, 2240], y: [920, 1480] },
    { name: 'Arch', x: [1080, 1650], y: [1020, 1680] },
    { name: 'CT Spawn', x: [1480, 2480], y: [1480, 2480] },
    { name: 'Coffins', x: [420, 920], y: [2920, 3380] },
    { name: 'B Site', x: [100, 980], y: [2220, 3160] },
    { name: 'Banana', x: [260, 1080], y: [980, 2220] },
    { name: 'Alt Mid', x: [-400, 820], y: [-620, 220] },
    { name: 'Mid', x: [220, 1180], y: [180, 1020] },
    { name: 'Second Mid', x: [820, 1520], y: [-180, 520] },
    { name: 'T Ramp', x: [-680, 220], y: [220, 1040] },
    { name: 'T Spawn', x: [-1760, -680], y: [-120, 940] },
  ]),

  de_dust2: Object.freeze([
    { name: 'A Site', x: [780, 1460], y: [2260, 2860] },
    { name: 'Long A', x: [960, 1820], y: [620, 2260] },
    { name: 'CT Spawn', x: [-120, 780], y: [2040, 2720] },
    { name: 'Short A', x: [80, 780], y: [1680, 2040] },
    { name: 'Catwalk', x: [-160, 540], y: [960, 1740] },
    { name: 'B Site', x: [-2020, -1180], y: [2160, 3060] },
    { name: 'B Doors', x: [-1260, -760], y: [1880, 2580] },
    { name: 'Upper Tunnels', x: [-2060, -1240], y: [1180, 2160] },
    { name: 'Lower Tunnels', x: [-1240, -640], y: [820, 1620] },
    { name: 'Mid Doors', x: [-760, -160], y: [1440, 2160] },
    { name: 'Mid', x: [-760, 60], y: [160, 1440] },
    { name: 'Outside Long', x: [220, 1060], y: [-160, 620] },
    { name: 'T Spawn', x: [-1280, 60], y: [-1120, -260] },
  ]),

  de_nuke: Object.freeze([
    // Bomb sites placed ahead of adjacent rooms (Ramp/Hut/Heaven) to match real red outline boxes
    { name: 'A Site', x: [420, 940], y: [-1060, -450], z: [-495, 160], z_required: true },
    { name: 'B Site', x: [340, 920], y: [-1300, -450], z: [-920, -496], z_required: true },
    // Upper deck (z >= -495)
    { name: 'Heaven', x: [840, 1260], y: [-1120, -620], z: [-320, 240], z_required: true },
    { name: 'Hut', x: [120, 520], y: [-1020, -620], z: [-495, 60], z_required: true },
    { name: 'Squeaky', x: [100, 520], y: [-1440, -1020], z: [-495, 60], z_required: true },
    { name: 'Lobby', x: [-440, 180], y: [-1480, -740], z: [-495, 120], z_required: true },
    { name: 'Ramp', x: [420, 1180], y: [-449, 180], z: [-640, 160] },
    // Lower deck (z < -495)
    { name: 'Control Room', x: [-220, 220], y: [-1180, -740], z: [-920, -496], z_required: true },
    { name: 'Secret', x: [980, 1660], y: [-1760, -1060], z: [-920, -420], z_required: true },
    // Shared/ground-level outdoor zones
    { name: 'Yard', x: [360, 1380], y: [-2380, -1380], z: [-495, 120] },
    { name: 'Outside', x: [-420, 1480], y: [-2460, -1480], z: [-495, 220] },
    { name: 'CT Spawn', x: [1880, 2860], y: [-880, 180] },
    { name: 'T Spawn', x: [-2260, -1240], y: [-1520, -480] },
  ]),

  de_ancient: Object.freeze([
    { name: 'A Site', x: [-1680, -1120], y: [640, 1020] },
    { name: 'A Main', x: [-1360, -520], y: [-40, 640] },
    { name: 'Donut', x: [-180, 380], y: [460, 1180] },
    { name: 'Temple', x: [-560, 260], y: [1580, 2060] },
    { name: 'CT Spawn', x: [-560, 480], y: [1480, 2120] },
    { name: 'B Site', x: [580, 1160], y: [-140, 280] },
    { name: 'Cave', x: [460, 940], y: [-480, -140] },
    { name: 'B Ramp', x: [680, 1460], y: [-720, -140] },
    { name: 'House', x: [120, 740], y: [740, 1380] },
    { name: 'Elbow', x: [-620, 140], y: [-460, 220] },
    { name: 'Mid', x: [-140, 560], y: [-380, 560] },
    { name: 'T Spawn', x: [-780, 420], y: [-2280, -1280] },
  ]),

  de_anubis: Object.freeze([
    { name: 'A Site', x: [880, 1580], y: [1660, 2340] },
    { name: 'A Main', x: [620, 1380], y: [-760, 180] },
    { name: 'Connector', x: [120, 720], y: [-220, 460] },
    { name: 'Palace', x: [-240, 320], y: [1120, 1820] },
    { name: 'CT Spawn', x: [-760, 360], y: [1480, 2340] },
    { name: 'B Site', x: [-1300, -780], y: [460, 940] },
    { name: 'B Main', x: [-1560, -840], y: [-680, 360] },
    { name: 'Canal', x: [-760, 140], y: [-260, 480] },
    { name: 'Bridge', x: [-340, 260], y: [-760, -180] },
    { name: 'Mid', x: [-480, 340], y: [-220, 980] },
    { name: 'Ruins', x: [-1120, -480], y: [-1280, -560] },
    { name: 'T Spawn', x: [-680, 560], y: [-2380, -1380] },
  ]),

  de_overpass: Object.freeze([
    { name: 'A Site', x: [-2680, -1720], y: [340, 1080], z: [140, 620] },
    { name: 'Bathrooms', x: [-3120, -2380], y: [-480, 340], z: [140, 620] },
    { name: 'Long A', x: [-4240, -3120], y: [-420, 680], z: [120, 620] },
    { name: 'Bank', x: [-2840, -2060], y: [1080, 1620], z: [140, 620] },
    { name: 'CT Spawn', x: [-2320, -1580], y: [880, 1520], z: [120, 620] },
    { name: 'B Site', x: [-1340, -860], y: [-200, 300], z: [-180, 260] },
    { name: 'Monster', x: [-980, -320], y: [-1560, -680], z: [-180, 220] },
    { name: 'Water', x: [-1760, -980], y: [-1240, -480], z: [-180, 160] },
    { name: 'Connector', x: [-2520, -1840], y: [-980, -260], z: [-120, 320] },
    { name: 'Fountain', x: [-2720, -1880], y: [-1560, -980], z: [40, 480] },
    { name: 'Playground', x: [-3380, -2560], y: [-1780, -980], z: [60, 480] },
    { name: 'T Spawn', x: [-2020, -1080], y: [-2780, -1880] },
  ]),

  de_train: Object.freeze([
    { name: 'A Site', x: [-389, 631], y: [-208, 527], z: [-260, 180] },
    { name: 'Ivy', x: [680, 1480], y: [220, 1080], z: [-240, 180] },
    { name: 'A Main', x: [-860, -390], y: [-240, 360], z: [-260, 180] },
    { name: 'Popdog', x: [-680, -180], y: [-1280, -560], z: [-280, 180] },
    { name: 'Connector', x: [-180, 540], y: [-890, -400], z: [-260, 180] },
    { name: 'B Site', x: [-389, 754], y: [-1596, -902], z: [-280, 180] },
    { name: 'B Upper', x: [-920, -390], y: [-1680, -1120], z: [-50, 260], z_required: true },
    { name: 'B Lower', x: [-920, -390], y: [-1680, -1120], z: [-320, -51], z_required: true },
    { name: 'CT Spawn', x: [1060, 1820], y: [-1240, -360] },
    { name: 'T Spawn', x: [-1980, -1140], y: [460, 1480] },
  ]),

  de_vertigo: Object.freeze([
    // Upper level (z >= 11700)
    { name: 'A Site', x: [-560, -20], y: [-780, -480], z: [11700, 12100], z_required: true },
    { name: 'A Ramp', x: [-1480, -680], y: [-1280, -680], z: [11520, 12020], z_required: true },
    { name: 'B Site', x: [-2460, -2060], y: [580, 1000], z: [11700, 12100], z_required: true },
    { name: 'Mid', x: [-1640, -960], y: [-420, 380], z: [11700, 12100], z_required: true },
    { name: 'CT Spawn', x: [-1820, -980], y: [420, 1080], z: [11700, 12100], z_required: true },
    // Lower level (z < 11700)
    { name: 'Lower Mid', x: [-1680, -820], y: [-780, 240], z: [11280, 11699], z_required: true },
    { name: 'Lower B Stairs', x: [-2420, -1580], y: [-640, 180], z: [11280, 11699], z_required: true },
    { name: 'T Spawn', x: [-1880, -960], y: [-1640, -820], z: [11280, 11699], z_required: true },
  ]),
});

export const SUPPORTED_CALLOUT_MAPS = Object.freeze(Object.keys(MAP_CALLOUT_ZONES));

const MAP_ALIASES = Object.freeze({
  mirage: 'de_mirage',
  inferno: 'de_inferno',
  dust2: 'de_dust2',
  dust_2: 'de_dust2',
  nuke: 'de_nuke',
  ancient: 'de_ancient',
  anubis: 'de_anubis',
  overpass: 'de_overpass',
  train: 'de_train',
  vertigo: 'de_vertigo',
});

function toFiniteCoord(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function normalizeMapName(mapName) {
  if (typeof mapName !== 'string') return null;
  const raw = mapName.trim().toLowerCase().replace(/\\/g, '/');
  if (!raw) return null;
  const base = raw.split('/').pop().replace(/\.bsp$/i, '');
  if (!base) return null;
  return MAP_ALIASES[base] || base;
}

export function isMapSupportedForCallouts(mapName) {
  const norm = normalizeMapName(mapName);
  return Boolean(norm && Object.prototype.hasOwnProperty.call(MAP_CALLOUT_ZONES, norm));
}

export const RADAR_CANVAS_SIZE = 1024;
export const RADAR_EDGE_MARGIN = 128;

export function getMapRadarMeta(mapName) {
  const norm = normalizeMapName(mapName);
  if (!norm || !Object.prototype.hasOwnProperty.call(MAP_RADAR_META, norm)) return null;
  const meta = MAP_RADAR_META[norm];
  return {
    map_name: norm,
    canvas_size: RADAR_CANVAS_SIZE,
    pos_x: meta.pos_x,
    pos_y: meta.pos_y,
    scale: meta.scale,
    z_threshold: meta.z_threshold,
  };
}

export function worldToRadarPixel(mapName, x, y) {
  const norm = normalizeMapName(mapName);
  if (!norm || !Object.prototype.hasOwnProperty.call(MAP_RADAR_META, norm)) return null;
  const nx = toFiniteCoord(x);
  const ny = toFiniteCoord(y);
  if (nx === null || ny === null) return null;
  const meta = MAP_RADAR_META[norm];
  const rawPx = (nx - meta.pos_x) / meta.scale;
  const rawPy = (meta.pos_y - ny) / meta.scale;
  if (
    rawPx < -RADAR_EDGE_MARGIN ||
    rawPx > RADAR_CANVAS_SIZE + RADAR_EDGE_MARGIN ||
    rawPy < -RADAR_EDGE_MARGIN ||
    rawPy > RADAR_CANVAS_SIZE + RADAR_EDGE_MARGIN
  ) {
    return null;
  }
  const px = Math.max(0, Math.min(RADAR_CANVAS_SIZE, rawPx));
  const py = Math.max(0, Math.min(RADAR_CANVAS_SIZE, rawPy));
  return { px: Math.round(px * 10) / 10, py: Math.round(py * 10) / 10 };
}

/**
 * Resolves a world coordinate to normalized radar pixel coordinates ({ radar_x, radar_y })
 * on the 1024x1024 canvas using worldToRadarPixel(), optionally tagging upper/lower deck
 * on multi-level maps (de_nuke, de_train, de_vertigo).
 */
export function worldToRadarPoint(mapName, x, y, z = null) {
  const pixel = worldToRadarPixel(mapName, x, y);
  if (!pixel) return null;
  const meta = getMapRadarMeta(mapName);
  const nz = toFiniteCoord(z);
  const level = (meta && meta.z_threshold !== null && nz !== null)
    ? (nz >= meta.z_threshold ? 'upper' : 'lower')
    : null;
  return level
    ? { radar_x: pixel.px, radar_y: pixel.py, level }
    : { radar_x: pixel.px, radar_y: pixel.py };
}

/**
 * Resolves a CS2 world coordinate (x, y, z) to a standard callout string.
 * Returns null if the map is unsupported, coords are invalid, a required z level is missing,
 * or the point falls outside all known zones.
 */
export function resolveAreaCallout(mapName, x, y, z = null) {
  const norm = normalizeMapName(mapName);
  if (!norm || !Object.prototype.hasOwnProperty.call(MAP_CALLOUT_ZONES, norm)) return null;
  const nx = toFiniteCoord(x);
  const ny = toFiniteCoord(y);
  if (nx === null || ny === null) return null;
  const nz = toFiniteCoord(z);

  const zones = MAP_CALLOUT_ZONES[norm];
  for (const zone of zones) {
    if (nx < zone.x[0] || nx > zone.x[1]) continue;
    if (ny < zone.y[0] || ny > zone.y[1]) continue;
    if (zone.z) {
      if (nz === null) {
        if (zone.z_required) continue;
      } else if (nz < zone.z[0] || nz > zone.z[1]) {
        continue;
      }
    }
    return zone.name;
  }
  return null;
}

/**
 * Convenience helper accepting an event/position object ({ x, y, z }, { pos_x, pos_y, pos_z }, or { x_q, y_q, z_q }).
 */
export function resolveCalloutFromEvent(mapName, pos, quantizationUnits = 1) {
  if (!pos || typeof pos !== 'object') return null;
  if (pos.x !== undefined || pos.y !== undefined) {
    return resolveAreaCallout(mapName, pos.x, pos.y, pos.z ?? null);
  }
  if (pos.pos_x !== undefined || pos.pos_y !== undefined) {
    return resolveAreaCallout(mapName, pos.pos_x, pos.pos_y, pos.pos_z ?? null);
  }
  if (pos.x_q !== undefined || pos.y_q !== undefined) {
    const q = toFiniteCoord(quantizationUnits) ?? 1;
    const x = toFiniteCoord(pos.x_q);
    const y = toFiniteCoord(pos.y_q);
    const z = toFiniteCoord(pos.z_q);
    return resolveAreaCallout(
      mapName,
      x !== null ? x * q : null,
      y !== null ? y * q : null,
      z !== null ? z * q : null
    );
  }
  return null;
}

function normalizeBombSiteHint(hint) {
  if (hint === null || hint === undefined) return null;
  const s = String(hint).trim().toLowerCase();
  if (!s) return null;
  if (s === 'a' || s === 'a site' || s === 'site a' || s === 'bombsite_a' || s === 'bombsitea') return 'A Site';
  if (s === 'b' || s === 'b site' || s === 'site b' || s === 'bombsite_b' || s === 'bombsiteb') return 'B Site';
  return null;
}

/**
 * Resolves a bomb plant location strictly to 'A Site' or 'B Site' on supported maps.
 * Prevents adjacent callouts (e.g., Ramp on de_nuke) from ever being assigned to a bomb plant.
 */
export function resolveBombPlantCallout(mapName, pos, bombsiteHint = null, quantizationUnits = 1) {
  const norm = normalizeMapName(mapName);
  if (!norm || !Object.prototype.hasOwnProperty.call(MAP_CALLOUT_ZONES, norm)) return null;
  const siteZones = MAP_CALLOUT_ZONES[norm].filter((zone) => zone.name === 'A Site' || zone.name === 'B Site');
  if (!siteZones.length) return null;

  let nx = null;
  let ny = null;
  let nz = null;
  if (pos && typeof pos === 'object') {
    if (pos.x !== undefined || pos.y !== undefined) {
      nx = toFiniteCoord(pos.x);
      ny = toFiniteCoord(pos.y);
      nz = toFiniteCoord(pos.z);
    } else if (pos.pos_x !== undefined || pos.pos_y !== undefined) {
      nx = toFiniteCoord(pos.pos_x);
      ny = toFiniteCoord(pos.pos_y);
      nz = toFiniteCoord(pos.pos_z);
    } else if (pos.x_q !== undefined || pos.y_q !== undefined) {
      const q = toFiniteCoord(quantizationUnits) ?? 1;
      const xq = toFiniteCoord(pos.x_q);
      const yq = toFiniteCoord(pos.y_q);
      const zq = toFiniteCoord(pos.z_q);
      nx = xq !== null ? xq * q : null;
      ny = yq !== null ? yq * q : null;
      nz = zq !== null ? zq * q : null;
    }
  }

  const hintSite = normalizeBombSiteHint(bombsiteHint);

  if (nx !== null && ny !== null) {
    for (const sz of siteZones) {
      if (nx < sz.x[0] || nx > sz.x[1]) continue;
      if (ny < sz.y[0] || ny > sz.y[1]) continue;
      if (sz.z) {
        if (nz === null) {
          if (sz.z_required) continue;
        } else if (nz < sz.z[0] || nz > sz.z[1]) {
          continue;
        }
      }
      return sz.name;
    }

    const meta = MAP_RADAR_META[norm];
    if (meta && meta.z_threshold !== null && nz !== null) {
      const upperSites = siteZones.filter((sz) => sz.z && sz.z[0] >= meta.z_threshold);
      const lowerSites = siteZones.filter((sz) => sz.z && sz.z[1] < meta.z_threshold);
      if (upperSites.length && lowerSites.length) {
        const deckSites = nz >= meta.z_threshold ? upperSites : lowerSites;
        if (deckSites.length === 1) return deckSites[0].name;
      }
    }

    if (hintSite) return hintSite;

    let best = null;
    let bestDist = Infinity;
    for (const sz of siteZones) {
      const cx = (sz.x[0] + sz.x[1]) / 2;
      const cy = (sz.y[0] + sz.y[1]) / 2;
      let d2 = (nx - cx) ** 2 + (ny - cy) ** 2;
      if (sz.z && nz !== null) {
        if (nz < sz.z[0]) d2 += ((sz.z[0] - nz) * 4) ** 2;
        else if (nz > sz.z[1]) d2 += ((nz - sz.z[1]) * 4) ** 2;
      }
      if (d2 < bestDist) {
        bestDist = d2;
        best = sz.name;
      }
    }
    return best;
  }

  return hintSite || null;
}
