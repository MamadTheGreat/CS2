/**
 * CS2 Map Callout Resolver (Action 1.4.2)
 * Maps Source 2 world coordinates (x, y, z) to standard CS2 competitive callout names.
 * Supports: de_mirage, de_inferno, de_dust2, de_nuke, de_ancient, de_anubis, de_overpass, de_train, de_vertigo.
 * Returns null whenever coordinates are missing/invalid, the map is unsupported,
 * a stacked multi-level zone lacks a valid z coordinate, or the point lies outside all zones.
 */

export const CALLOUT_MAPPING_VERSION = '1.0.0';
export const NEAREST_CALLOUT_MAX_DIST_U = 180;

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
    { name: 'Palace', x: [-200, 660], y: [-2520, -1950] },
    { name: 'A Site', x: [-1080, -120], y: [-2580, -1550] },
    { name: 'Ticket Booth', x: [-1550, -1080], y: [-2520, -1820] },
    { name: 'Jungle', x: [-1220, -800], y: [-1819, -1180] },
    { name: 'Stairs', x: [-860, -440], y: [-1549, -1281] },
    { name: 'A Ramp', x: [-120, 640], y: [-1949, -1180] },
    { name: 'Back Alley', x: [641, 1460], y: [-2520, -621] },
    { name: 'CT Spawn', x: [-2160, -1221], y: [-2420, -1021] },
    { name: 'Connector', x: [-920, -460], y: [-1280, -760] },
    { name: 'Window', x: [-1250, -860], y: [-840, -420] },
    { name: 'Underpass', x: [-880, -420], y: [-360, 180] },
    { name: 'B Short', x: [-1680, -1180], y: [-120, 340] },
    { name: 'Catwalk', x: [-1300, -780], y: [-420, 260] },
    { name: 'Ladder Room', x: [-1479, -1180], y: [-840, -260] },
    { name: 'Market', x: [-2260, -1480], y: [-1020, -160] },
    { name: 'B Site', x: [-2620, -1620], y: [-160, 760] },
    { name: 'B Apartments', x: [-1619, -100], y: [260, 1020] },
    { name: 'TV Room', x: [-99, 1260], y: [260, 1020] },
    { name: 'T Spawn', x: [820, 1620], y: [-620, 560] },
    { name: 'Top Mid', x: [120, 820], y: [-1179, -120] },
    { name: 'Mid', x: [-920, 180], y: [-920, -180] },
  ]),

  de_inferno: Object.freeze([
    { name: 'A Site', x: [1720, 2460], y: [140, 920] },
    { name: 'Pit', x: [2220, 2800], y: [-380, 919] },
    { name: 'Graveyard', x: [2320, 2780], y: [920, 1480] },
    { name: 'Apartments', x: [1300, 2480], y: [-680, 139] },
    { name: 'Boiler', x: [1181, 1719], y: [141, 519] },
    { name: 'Short A', x: [1181, 1719], y: [520, 1019] },
    { name: 'Library', x: [1650, 2319], y: [920, 1480] },
    { name: 'Arch', x: [1080, 1650], y: [1020, 1680] },
    { name: 'CT Spawn', x: [1480, 2480], y: [1480, 2480] },
    { name: 'Church', x: [960, 2280], y: [2481, 3140] },
    { name: 'Coffins', x: [340, 959], y: [2920, 3560] },
    { name: 'B Site', x: [0, 959], y: [2220, 3260] },
    { name: 'Banana', x: [260, 1080], y: [980, 2220] },
    { name: 'Bottom Banana', x: [-180, 259], y: [1041, 1860] },
    { name: 'Alt Mid', x: [-480, 819], y: [-760, 220] },
    { name: 'Mid', x: [220, 1180], y: [180, 1020] },
    { name: 'Second Mid', x: [820, 1520], y: [-780, 519] },
    { name: 'T Ramp', x: [-680, 259], y: [220, 1040] },
    { name: 'T Spawn', x: [-1760, -680], y: [-120, 940] },
  ]),

  de_dust2: Object.freeze([
    { name: 'A Site', x: [780, 1660], y: [2220, 3000] },
    { name: 'Long A', x: [880, 1840], y: [620, 2260] },
    { name: 'Pit', x: [1200, 1860], y: [180, 619] },
    { name: 'Long Doors', x: [620, 1220], y: [620, 1020] },
    { name: 'CT Spawn', x: [-180, 780], y: [2040, 2780] },
    { name: 'CT Mid', x: [-759, -121], y: [2161, 2680] },
    { name: 'Short A', x: [80, 780], y: [1680, 2040] },
    { name: 'Catwalk', x: [-160, 720], y: [820, 1740] },
    { name: 'B Site', x: [-2080, -1120], y: [2160, 3060] },
    { name: 'B Doors', x: [-1260, -600], y: [1880, 2660] },
    { name: 'Upper Tunnels', x: [-2180, -1240], y: [960, 2160] },
    { name: 'Lower Tunnels', x: [-1320, -640], y: [820, 1620] },
    { name: 'Outside Tunnels', x: [-2040, -1240], y: [-780, 959] },
    { name: 'Mid Doors', x: [-760, -160], y: [1440, 2160] },
    { name: 'Mid', x: [-760, 160], y: [160, 1440] },
    { name: 'Outside Long', x: [120, 1199], y: [-380, 619] },
    { name: 'T Spawn', x: [-1320, 180], y: [-1180, -260] },
    { name: 'Top Mid', x: [-480, 420], y: [-620, 159] },
  ]),

  de_nuke: Object.freeze([
    // Stacked vertical sites (z_threshold = -495) placed first to isolate A (upper) vs B (lower)
    { name: 'A Site', x: [420, 940], y: [-1100, -450], z: [-495, 160], z_required: true },
    { name: 'B Site', x: [340, 920], y: [-1260, -450], z: [-920, -496], z_required: true },
    // Upper indoor & catwalk zones (z >= -495)
    { name: 'Heaven', x: [840, 1480], y: [-1140, -360], z: [-320, 240], z_required: true },
    { name: 'Hell', x: [940, 1520], y: [-1140, -360], z: [-495, -321], z_required: true },
    { name: 'Hut', x: [120, 520], y: [-1020, -620], z: [-495, 80], z_required: true },
    { name: 'Squeaky', x: [100, 520], y: [-1440, -1020], z: [-495, 80], z_required: true },
    { name: 'Mini', x: [521, 980], y: [-1480, -1060], z: [-495, 120], z_required: true },
    { name: 'Trophy', x: [-440, 220], y: [-739, -350], z: [-495, 120], z_required: true },
    { name: 'Radio', x: [-120, 419], y: [-620, 180], z: [-495, 120], z_required: true },
    { name: 'Lobby', x: [-560, 180], y: [-1480, -740], z: [-495, 120], z_required: true },
    // Ramp spans upper turn/big-box down to lower slope
    { name: 'Ramp', x: [340, 1180], y: [-449, 880], z: [-660, 160], z_required: true },
    // Lower deck (z < -495)
    { name: 'Control Room', x: [-220, 339], y: [-1180, -740], z: [-920, -496], z_required: true },
    { name: 'Decon', x: [180, 620], y: [-1480, -1261], z: [-920, -496], z_required: true },
    { name: 'Dark', x: [921, 1220], y: [-1060, -560], z: [-920, -496], z_required: true },
    { name: 'Ramp Lower', x: [760, 1120], y: [-559, -320], z: [-920, -496], z_required: true },
    { name: 'Secret', x: [960, 1680], y: [-1860, -1061], z: [-920, -496], z_required: true },
    // Outdoor & spawn zones
    { name: 'T Roof', x: [-1120, -240], y: [-1520, -640], z: [-325, 220], z_required: true },
    { name: 'Silo', x: [-1240, -480], y: [-1520, -640], z: [-495, -326], z_required: true },
    { name: 'Yard', x: [360, 1380], y: [-2380, -1380], z: [-495, 180] },
    { name: 'Garage', x: [1381, 2040], y: [-2160, -1060], z: [-495, 180] },
    { name: 'Outside', x: [-640, 1480], y: [-2520, -1480], z: [-495, 220] },
    { name: 'CT Spawn', x: [1481, 2860], y: [-1059, 180], z: [-495, 200] },
    { name: 'T Spawn', x: [-2360, -1160], y: [-1560, -480] },
  ]),

  de_ancient: Object.freeze([
    { name: 'Temple', x: [-1580, -100], y: [1040, 2060] },
    { name: 'CT Spawn', x: [-560, 560], y: [1480, 2140] },
    { name: 'A Site', x: [-2220, -1080], y: [460, 1320] },
    { name: 'Donut', x: [-1079, 380], y: [460, 1180] },
    { name: 'House', x: [120, 740], y: [480, 1380] },
    { name: 'Lane', x: [741, 1420], y: [281, 1120] },
    { name: 'B Site', x: [560, 1360], y: [-140, 320] },
    { name: 'Cave', x: [320, 940], y: [-620, -140] },
    { name: 'B Ramp', x: [680, 1460], y: [-760, -140] },
    { name: 'B Alley', x: [340, 1340], y: [-1880, -761] },
    { name: 'A Long', x: [-2340, -1620], y: [-640, 459] },
    { name: 'A Main', x: [-1619, -520], y: [-520, 640] },
    { name: 'Ruins', x: [-2220, -1380], y: [-1360, -481] },
    { name: 'Water', x: [-1940, -680], y: [-2020, -1040] },
    { name: 'Mid', x: [-260, 560], y: [-560, 560] },
    { name: 'Elbow', x: [-940, -250], y: [-880, 220] },
    { name: 'T Spawn', x: [-860, 560], y: [-2320, -1200] },
  ]),

  de_anubis: Object.freeze([
    { name: 'A Site', x: [760, 1820], y: [1580, 2360] },
    { name: 'Heaven', x: [340, 1280], y: [1160, 1680] },
    { name: 'Walkway', x: [1260, 1860], y: [780, 1660] },
    { name: 'Boat', x: [721, 1480], y: [181, 860] },
    { name: 'A Main', x: [620, 1380], y: [-780, 180] },
    { name: 'Alley', x: [320, 1280], y: [-1380, -761] },
    { name: 'Palace', x: [-340, 340], y: [980, 1820] },
    { name: 'Dark', x: [-860, -341], y: [940, 1520] },
    { name: 'Temple', x: [-1340, -861], y: [941, 1560] },
    { name: 'CT Spawn', x: [-860, 760], y: [1480, 2660] },
    { name: 'B Site', x: [-1560, -760], y: [361, 940] },
    { name: 'Back B', x: [-1900, -1561], y: [200, 940] },
    { name: 'B Main', x: [-1680, -840], y: [-680, 360] },
    { name: 'B Long', x: [-1960, -1681], y: [-380, 360] },
    { name: 'Connector', x: [140, 720], y: [-220, 480] },
    { name: 'Canal', x: [-940, 140], y: [-280, 480] },
    { name: 'Bridge', x: [-560, 320], y: [-760, -180] },
    { name: 'Mid', x: [-520, 460], y: [-220, 980] },
    { name: 'Ruins', x: [-1380, -520], y: [-1380, -500] },
    { name: 'T Spawn', x: [-760, 560], y: [-2380, -1380] },
  ]),

  de_overpass: Object.freeze([
    { name: 'A Site', x: [-2840, -1720], y: [340, 1080], z: [140, 620] },
    { name: 'B Site', x: [-1420, -740], y: [-380, 310], z: [-180, 260] },
    { name: 'Heaven', x: [-1860, -1360], y: [240, 880], z: [80, 520] },
    { name: 'ABC', x: [-1560, -740], y: [311, 820], z: [-120, 420] },
    { name: 'Graffiti', x: [-1860, -1421], y: [-460, 239], z: [-160, 360] },
    { name: 'Bathrooms', x: [-3360, -1861], y: [-620, 339], z: [140, 620] },
    { name: 'Bank', x: [-2960, -2140], y: [1081, 1720], z: [140, 620] },
    { name: 'CT Spawn', x: [-2139, -1520], y: [880, 1720], z: [120, 620] },
    { name: 'Connector', x: [-2520, -1820], y: [-980, -160], z: [-160, 420] },
    { name: 'Short', x: [-1860, -980], y: [-580, -381], z: [-180, 220] },
    { name: 'Construction', x: [-739, -160], y: [-380, 620], z: [-180, 240] },
    { name: 'Monster', x: [-979, 40], y: [-1620, -381], z: [-180, 220] },
    { name: 'Water', x: [-1960, -980], y: [-1360, -581], z: [-180, 180] },
    { name: 'Fountain', x: [-2700, -1880], y: [-2360, -981], z: [40, 480] },
    { name: 'Party', x: [-3540, -2521], y: [-1180, -621], z: [80, 520] },
    { name: 'Playground', x: [-3660, -2521], y: [-3020, -1181], z: [60, 480] },
    { name: 'Long A', x: [-4280, -2841], y: [-1060, 1080], z: [100, 620] },
    { name: 'Park', x: [-4280, -3520], y: [-2640, -1061], z: [80, 540] },
    { name: 'T Tunnels', x: [-2100, 40], y: [-2780, -1361], z: [-180, 380] },
    { name: 'T Spawn', x: [-2020, -820], y: [-3580, -2781] },
  ]),

  de_train: Object.freeze([
    // Strictly stacked multi-level zones (z_threshold = -50, z_required = true)
    { name: 'B Upper', x: [-1380, -401], y: [-1740, -1080], z: [-50, 260], z_required: true },
    { name: 'B Lower', x: [-1380, -401], y: [-1740, -1080], z: [-320, -51], z_required: true },
    { name: 'Brown Halls Upper', x: [-1380, -820], y: [-1079, 1080], z: [-50, 260], z_required: true },
    { name: 'Brown Halls Lower', x: [-1380, -820], y: [-1079, 1080], z: [-320, -51], z_required: true },
    // Sites & core landmarks
    { name: 'A Site', x: [-400, 675], y: [-379, 780], z: [-260, 180] },
    { name: 'B Site', x: [-400, 754], y: [-1596, -902], z: [-280, 180] },
    { name: 'Ivy', x: [680, 1780], y: [220, 1080], z: [-240, 180] },
    { name: 'A Main', x: [-860, -401], y: [-559, 459], z: [-260, 180] },
    { name: 'Popdog', x: [-819, -180], y: [-1280, -560], z: [-280, 180] },
    { name: 'Connector', x: [-180, 640], y: [-901, -380], z: [-260, 180] },
    // Outer corridors, CT/B connectors & spawns
    { name: 'T Alley', x: [-1139, 1340], y: [1081, 1820], z: [-280, 180] },
    { name: 'T Main', x: [-1139, -401], y: [460, 1080], z: [-280, 180] },
    { name: 'Electric', x: [641, 1860], y: [-360, 219], z: [-260, 180] },
    { name: 'CT Connector', x: [641, 1059], y: [-1240, -361], z: [-280, 180] },
    { name: 'Back B', x: [755, 1860], y: [-1840, -1241], z: [-280, 180] },
    { name: 'B Ramp', x: [-1380, 754], y: [-1840, -1597], z: [-320, 180] },
    { name: 'CT Spawn', x: [1060, 1860], y: [-1240, -360] },
    { name: 'T Spawn', x: [-2260, -1140], y: [460, 1620] },
  ]),

  de_vertigo: Object.freeze([
    // Upper level (z >= 11700, z_required: true)
    { name: 'A Site', x: [-760, 120], y: [-880, -400], z: [11700, 12100], z_required: true },
    { name: 'B Site', x: [-2720, -1780], y: [360, 1122], z: [11700, 12100], z_required: true },
    { name: 'CT Spawn', x: [-1779, -1140], y: [262, 1122], z: [11700, 12100], z_required: true },
    { name: 'Mid', x: [-1940, -1020], y: [-660, 261], z: [11700, 12100], z_required: true },
    { name: 'Elevator', x: [-1139, -680], y: [82, 1122], z: [11700, 12100], z_required: true },
    { name: 'Headshot', x: [-1019, 120], y: [-399, 280], z: [11700, 12100], z_required: true },
    { name: 'Crane', x: [-760, 120], y: [-1560, -881], z: [11700, 12100], z_required: true },
    { name: 'B Stairs', x: [-2720, -1941], y: [-360, 359], z: [11700, 12100], z_required: true },
    { name: 'B Lobby', x: [-2720, -1521], y: [-1560, -361], z: [11700, 12100], z_required: true },
    // Lower level (z < 11700, z_required: true)
    { name: 'Lower Mid', x: [-1920, -760], y: [-820, 260], z: [11280, 11699], z_required: true },
    { name: 'Lower B Stairs', x: [-2720, -1921], y: [-820, 560], z: [11280, 11699], z_required: true },
    { name: 'B Main', x: [-2720, -1880], y: [-1560, -821], z: [11280, 11699], z_required: true },
    { name: 'Lower A Ramp', x: [-759, 120], y: [-1560, -400], z: [11280, 11699], z_required: true },
    { name: 'T Spawn', x: [-1879, -920], y: [-1740, -821], z: [11280, 11699], z_required: true },
    // Ramp bridging upper A & lower mid
    { name: 'A Ramp', x: [-1520, -761], y: [-1560, -400], z: [11520, 12020], z_required: true },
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

function isZoneDeckCompatible(meta, zone, nz) {
  const isMultiLevel = Boolean(meta && meta.z_threshold !== null);
  if (nz === null) {
    // Without z coordinate, never snap onto stacked vertical/z-bounded zones
    if (zone.z_required || zone.z) return false;
    return true;
  }
  if (zone.z) {
    if (nz < zone.z[0] - 80 || nz > zone.z[1] + 80) return false;
    if (isMultiLevel) {
      const pointDeck = nz >= meta.z_threshold ? 'upper' : 'lower';
      if (pointDeck === 'upper' && zone.z[1] < meta.z_threshold) return false;
      if (pointDeck === 'lower' && zone.z[0] >= meta.z_threshold) return false;
    }
    return true;
  }
  if (isMultiLevel) {
    // Zones without explicit z on multi-level maps represent outdoor/upper ground (never lower decks)
    return nz >= meta.z_threshold;
  }
  return true;
}

/**
 * Resolves a CS2 world coordinate (x, y, z) to detailed callout info:
 * { area_callout, callout_precision: 'exact' | 'nearest' | null, distance_u }.
 * Falls back to the nearest same-deck zone within 180 game units if outside exact AABB bounds.
 */
export function resolveAreaCalloutDetailed(mapName, x, y, z = null, maxNearestDistU = NEAREST_CALLOUT_MAX_DIST_U) {
  const norm = normalizeMapName(mapName);
  if (!norm || !Object.prototype.hasOwnProperty.call(MAP_CALLOUT_ZONES, norm)) {
    return { area_callout: null, callout_precision: null, distance_u: null };
  }
  const nx = toFiniteCoord(x);
  const ny = toFiniteCoord(y);
  if (nx === null || ny === null) {
    return { area_callout: null, callout_precision: null, distance_u: null };
  }
  const nz = toFiniteCoord(z);
  const zones = MAP_CALLOUT_ZONES[norm];
  const meta = MAP_RADAR_META[norm] || null;
  let stackedMissingZ = false;

  for (const zone of zones) {
    if (nx < zone.x[0] || nx > zone.x[1]) continue;
    if (ny < zone.y[0] || ny > zone.y[1]) continue;
    if (zone.z) {
      if (nz === null) {
        if (zone.z_required) {
          stackedMissingZ = true;
          continue;
        }
      } else if (nz < zone.z[0] || nz > zone.z[1]) {
        continue;
      }
    }
    return { area_callout: zone.name, callout_precision: 'exact', distance_u: 0 };
  }

  if (stackedMissingZ) {
    return { area_callout: null, callout_precision: null, distance_u: null };
  }

  const maxDist = Number.isFinite(Number(maxNearestDistU)) ? Math.max(0, Number(maxNearestDistU)) : NEAREST_CALLOUT_MAX_DIST_U;
  if (maxDist <= 0) {
    return { area_callout: null, callout_precision: null, distance_u: null };
  }

  let bestZone = null;
  let bestDist = Infinity;
  for (const zone of zones) {
    if (!isZoneDeckCompatible(meta, zone, nz)) continue;
    const dx = nx < zone.x[0] ? zone.x[0] - nx : (nx > zone.x[1] ? nx - zone.x[1] : 0);
    const dy = ny < zone.y[0] ? zone.y[0] - ny : (ny > zone.y[1] ? ny - zone.y[1] : 0);
    const dist = Math.hypot(dx, dy);
    if (dist <= maxDist && dist < bestDist) {
      bestDist = dist;
      bestZone = zone;
    }
  }

  if (bestZone) {
    return {
      area_callout: bestZone.name,
      callout_precision: 'nearest',
      distance_u: Math.round(bestDist * 10) / 10,
    };
  }
  return { area_callout: null, callout_precision: null, distance_u: null };
}

/**
 * Resolves a CS2 world coordinate (x, y, z) to a standard callout string.
 * Returns null if the map is unsupported, coords are invalid, a required z level is missing,
 * or the point lies more than NEAREST_CALLOUT_MAX_DIST_U (180u) outside all same-deck zones.
 */
export function resolveAreaCallout(mapName, x, y, z = null) {
  return resolveAreaCalloutDetailed(mapName, x, y, z).area_callout;
}

/**
 * Detailed event position callout helper ({ area_callout, callout_precision, distance_u }).
 */
export function resolveCalloutFromEventDetailed(mapName, pos, quantizationUnits = 1) {
  if (!pos || typeof pos !== 'object') {
    return { area_callout: null, callout_precision: null, distance_u: null };
  }
  if (pos.x !== undefined || pos.y !== undefined) {
    return resolveAreaCalloutDetailed(mapName, pos.x, pos.y, pos.z ?? null);
  }
  if (pos.pos_x !== undefined || pos.pos_y !== undefined) {
    return resolveAreaCalloutDetailed(mapName, pos.pos_x, pos.pos_y, pos.pos_z ?? null);
  }
  if (pos.x_q !== undefined || pos.y_q !== undefined) {
    const q = toFiniteCoord(quantizationUnits) ?? 1;
    const x = toFiniteCoord(pos.x_q);
    const y = toFiniteCoord(pos.y_q);
    const z = toFiniteCoord(pos.z_q);
    return resolveAreaCalloutDetailed(
      mapName,
      x !== null ? x * q : null,
      y !== null ? y * q : null,
      z !== null ? z * q : null
    );
  }
  return { area_callout: null, callout_precision: null, distance_u: null };
}

/**
 * Convenience helper accepting an event/position object ({ x, y, z }, { pos_x, pos_y, pos_z }, or { x_q, y_q, z_q }).
 */
export function resolveCalloutFromEvent(mapName, pos, quantizationUnits = 1) {
  return resolveCalloutFromEventDetailed(mapName, pos, quantizationUnits).area_callout;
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
