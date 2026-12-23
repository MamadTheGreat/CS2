/*!
 * CS2 Coach — Lightweight Interactive 2D Tactical Map Radar Component (Action 3.1.2)
 * SVG-based, responsive, RTL/LTR-compatible, supports all 9 CS2 competitive maps
 * with multi-level deck filtering, toggleable Kill/Death/Bomb Plant/Utility layers,
 * and interactive area_callout hover/click inspection.
 */
(function initCS2RadarMap(rootFactory) {
  const api = rootFactory(typeof window !== 'undefined' ? window : globalThis);
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (typeof window !== 'undefined') {
    window.CS2RadarMap = api;
  }
})(function createCS2RadarMap(globalRef) {
  const RADAR_CANVAS_SIZE = 1024;
  const RADAR_GRID_SIZE = 32;

  const MAP_RADAR_META = Object.freeze({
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

  const MAP_RADAR_IMAGES = Object.freeze({
    de_mirage: Object.freeze({
      upper: '/assets/radars/preview/de_mirage.png',
      upperHd: '/assets/radars/svg/de_mirage.svg',
      lower: null,
      lowerHd: null,
    }),
    de_inferno: Object.freeze({
      upper: '/assets/radars/preview/de_inferno.png',
      upperHd: '/assets/radars/svg/de_inferno.svg',
      lower: null,
      lowerHd: null,
    }),
    de_dust2: Object.freeze({
      upper: '/assets/radars/preview/de_dust2.png',
      upperHd: '/assets/radars/svg/de_dust2.svg',
      lower: null,
      lowerHd: null,
    }),
    de_nuke: Object.freeze({
      upper: '/assets/radars/preview/de_nuke.png',
      upperHd: '/assets/radars/svg/de_nuke.svg',
      lower: '/assets/radars/preview/de_nuke_lower.png',
      lowerHd: '/assets/radars/hd/de_nuke_lower.png',
    }),
    de_ancient: Object.freeze({
      upper: '/assets/radars/preview/de_ancient.png',
      upperHd: '/assets/radars/svg/de_ancient.svg',
      lower: null,
      lowerHd: null,
    }),
    de_anubis: Object.freeze({
      upper: '/assets/radars/preview/de_anubis.png',
      upperHd: '/assets/radars/svg/de_anubis.svg',
      lower: null,
      lowerHd: null,
    }),
    de_overpass: Object.freeze({
      upper: '/assets/radars/preview/de_overpass.png',
      upperHd: '/assets/radars/hd/de_overpass.png',
      lower: null,
      lowerHd: null,
    }),
    de_train: Object.freeze({
      upper: '/assets/radars/preview/de_train.png',
      upperHd: '/assets/radars/hd/de_train.png',
      lower: '/assets/radars/preview/de_train_lower.png',
      lowerHd: '/assets/radars/hd/de_train_lower.png',
    }),
    de_vertigo: Object.freeze({
      upper: '/assets/radars/preview/de_vertigo.png',
      upperHd: '/assets/radars/hd/de_vertigo.png',
      lower: '/assets/radars/preview/de_vertigo_lower.png',
      lowerHd: '/assets/radars/hd/de_vertigo_lower.png',
    }),
  });

  function getRadarImageUrl(mapKey, levelFilter = 'all', quality = 'preview') {
    const entry = MAP_RADAR_IMAGES[mapKey];
    if (!entry) return '';
    const useHd = quality === 'hd' || quality === 'fullscreen';
    if (levelFilter === 'lower' && entry.lower) {
      return (useHd && entry.lowerHd) || entry.lower;
    }
    return (useHd && entry.upperHd) || entry.upper || '';
  }

  const MAP_CALLOUT_ZONES = Object.freeze({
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
      { name: 'A Site', x: [420, 940], y: [-1060, -450], z: [-495, 160], z_required: true },
      { name: 'B Site', x: [340, 920], y: [-1300, -450], z: [-920, -496], z_required: true },
      { name: 'Heaven', x: [840, 1260], y: [-1120, -620], z: [-320, 240], z_required: true },
      { name: 'Hut', x: [120, 520], y: [-1020, -620], z: [-495, 60], z_required: true },
      { name: 'Squeaky', x: [100, 520], y: [-1440, -1020], z: [-495, 60], z_required: true },
      { name: 'Lobby', x: [-440, 180], y: [-1480, -740], z: [-495, 120], z_required: true },
      { name: 'Ramp', x: [420, 1180], y: [-449, 180], z: [-640, 160] },
      { name: 'Control Room', x: [-220, 220], y: [-1180, -740], z: [-920, -496], z_required: true },
      { name: 'Secret', x: [980, 1660], y: [-1760, -1060], z: [-920, -420], z_required: true },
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
      { name: 'A Site', x: [-560, -20], y: [-780, -480], z: [11700, 12100], z_required: true },
      { name: 'A Ramp', x: [-1480, -680], y: [-1280, -680], z: [11520, 12020], z_required: true },
      { name: 'B Site', x: [-2460, -2060], y: [580, 1000], z: [11700, 12100], z_required: true },
      { name: 'Mid', x: [-1640, -960], y: [-420, 380], z: [11700, 12100], z_required: true },
      { name: 'CT Spawn', x: [-1820, -980], y: [420, 1080], z: [11700, 12100], z_required: true },
      { name: 'Lower Mid', x: [-1680, -820], y: [-780, 240], z: [11280, 11699], z_required: true },
      { name: 'Lower B Stairs', x: [-2420, -1580], y: [-640, 180], z: [11280, 11699], z_required: true },
      { name: 'T Spawn', x: [-1880, -960], y: [-1640, -820], z: [11280, 11699], z_required: true },
    ]),
  });

  // Exact center pixels of the real red/orange bomb-site outline boxes inside each 1024x1024 radar PNG.
  const MAP_BOMB_SITE_LABELS = Object.freeze({
    de_mirage: Object.freeze([
      Object.freeze({ label: 'A', zone: 'A Site', cx: 556, cy: 782, deck: 'shared' }),
      Object.freeze({ label: 'B', zone: 'B Site', cx: 235, cy: 289, deck: 'shared' }),
    ]),
    de_inferno: Object.freeze([
      Object.freeze({ label: 'A', zone: 'A Site', cx: 830, cy: 695, deck: 'shared' }),
      Object.freeze({ label: 'B', zone: 'B Site', cx: 497, cy: 223, deck: 'shared' }),
    ]),
    de_dust2: Object.freeze([
      Object.freeze({ label: 'A', zone: 'A Site', cx: 814, cy: 172, deck: 'shared' }),
      Object.freeze({ label: 'B', zone: 'B Site', cx: 212, cy: 128, deck: 'shared' }),
    ]),
    de_nuke: Object.freeze([
      Object.freeze({ label: 'A', zone: 'A Site', cx: 590, cy: 515, deck: 'upper' }),
      Object.freeze({ label: 'B', zone: 'B Site', cx: 583, cy: 536, deck: 'lower' }),
    ]),
    de_ancient: Object.freeze([
      Object.freeze({ label: 'A', zone: 'A Site', cx: 309, cy: 267, deck: 'shared' }),
      Object.freeze({ label: 'B', zone: 'B Site', cx: 765, cy: 419, deck: 'shared' }),
    ]),
    de_anubis: Object.freeze([
      Object.freeze({ label: 'A', zone: 'A Site', cx: 772, cy: 255, deck: 'shared' }),
      Object.freeze({ label: 'B', zone: 'B Site', cx: 336, cy: 504, deck: 'shared' }),
    ]),
    de_overpass: Object.freeze([
      Object.freeze({ label: 'A', zone: 'A Site', cx: 505, cy: 210, deck: 'shared' }),
      Object.freeze({ label: 'B', zone: 'B Site', cx: 714, cy: 329, deck: 'shared' }),
    ]),
    de_train: Object.freeze([
      Object.freeze({ label: 'A', zone: 'A Site', cx: 595, cy: 470, deck: 'shared' }),
      Object.freeze({ label: 'B', zone: 'B Site', cx: 610, cy: 815, deck: 'shared' }),
    ]),
    de_vertigo: Object.freeze([
      Object.freeze({ label: 'A', zone: 'A Site', cx: 721, cy: 598, deck: 'upper' }),
      Object.freeze({ label: 'B', zone: 'B Site', cx: 227, cy: 241, deck: 'upper' }),
    ]),
  });

  const MAP_DISPLAY_INFO = Object.freeze({
    de_mirage: Object.freeze({ key: 'de_mirage', label: 'Mirage', code: 'MRG', multiLevel: false }),
    de_inferno: Object.freeze({ key: 'de_inferno', label: 'Inferno', code: 'INF', multiLevel: false }),
    de_dust2: Object.freeze({ key: 'de_dust2', label: 'Dust II', code: 'D2', multiLevel: false }),
    de_nuke: Object.freeze({ key: 'de_nuke', label: 'Nuke', code: 'NUK', multiLevel: true }),
    de_ancient: Object.freeze({ key: 'de_ancient', label: 'Ancient', code: 'ANC', multiLevel: false }),
    de_anubis: Object.freeze({ key: 'de_anubis', label: 'Anubis', code: 'ANB', multiLevel: false }),
    de_overpass: Object.freeze({ key: 'de_overpass', label: 'Overpass', code: 'OVP', multiLevel: false }),
    de_train: Object.freeze({ key: 'de_train', label: 'Train', code: 'TRN', multiLevel: true }),
    de_vertigo: Object.freeze({ key: 'de_vertigo', label: 'Vertigo', code: 'VRT', multiLevel: true }),
  });

  const SUPPORTED_RADAR_MAPS = Object.freeze(Object.keys(MAP_RADAR_META));

  const MAP_NAME_ALIASES = Object.freeze({
    mirage: 'de_mirage',
    'de_mirage': 'de_mirage',
    inferno: 'de_inferno',
    'de_inferno': 'de_inferno',
    dust2: 'de_dust2',
    dust_2: 'de_dust2',
    'dust ii': 'de_dust2',
    'dust 2': 'de_dust2',
    dustii: 'de_dust2',
    'de_dust2': 'de_dust2',
    nuke: 'de_nuke',
    'de_nuke': 'de_nuke',
    ancient: 'de_ancient',
    'de_ancient': 'de_ancient',
    anubis: 'de_anubis',
    'de_anubis': 'de_anubis',
    overpass: 'de_overpass',
    'de_overpass': 'de_overpass',
    train: 'de_train',
    'de_train': 'de_train',
    vertigo: 'de_vertigo',
    'de_vertigo': 'de_vertigo',
  });

  function escHtml(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toFinite(val) {
    if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }

  function clampCoord(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return null;
    return Math.max(0, Math.min(RADAR_CANVAS_SIZE, Math.round(n * 10) / 10));
  }

  function normalizeMapKey(rawMap) {
    if (typeof rawMap !== 'string') return null;
    const raw = rawMap.trim().toLowerCase().replace(/\\/g, '/');
    if (!raw) return null;
    const base = raw.split('/').pop().replace(/\.bsp$/i, '').trim();
    if (!base) return null;
    const compacted = base.replace(/\s+/g, ' ');
    const mapped = MAP_NAME_ALIASES[compacted] || MAP_NAME_ALIASES[compacted.replace(/[-\s]+/g, '')] || compacted;
    return Object.prototype.hasOwnProperty.call(MAP_RADAR_META, mapped) ? mapped : null;
  }

  function getSupportedRadarMaps() {
    return SUPPORTED_RADAR_MAPS.map((key) => ({
      ...MAP_DISPLAY_INFO[key],
      meta: MAP_RADAR_META[key],
      zoneCount: (MAP_CALLOUT_ZONES[key] || []).length,
    }));
  }

  const RADAR_EDGE_MARGIN = 128;

  function worldToRadarPixel(mapName, x, y) {
    const norm = normalizeMapKey(mapName);
    if (!norm) return null;
    const nx = toFinite(x);
    const ny = toFinite(y);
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

  function worldToRadarPoint(mapName, x, y, z = null) {
    const pixel = worldToRadarPixel(mapName, x, y);
    if (!pixel) return null;
    const norm = normalizeMapKey(mapName);
    const meta = norm ? MAP_RADAR_META[norm] : null;
    const nz = toFinite(z);
    const level = (meta && meta.z_threshold !== null && nz !== null)
      ? (nz >= meta.z_threshold ? 'upper' : 'lower')
      : null;
    return level
      ? { radar_x: pixel.px, radar_y: pixel.py, level }
      : { radar_x: pixel.px, radar_y: pixel.py };
  }

  function resolveAreaCallout(mapName, x, y, z = null) {
    const norm = normalizeMapKey(mapName);
    if (!norm) return null;
    const nx = toFinite(x);
    const ny = toFinite(y);
    if (nx === null || ny === null) return null;
    const nz = toFinite(z);
    const zones = MAP_CALLOUT_ZONES[norm] || [];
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

  function normalizeBombSiteLabel(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (!s) return null;
    if (s === 'a' || s === 'a site' || s === 'site a' || s === 'bombsite_a' || s === 'bombsitea') return 'A Site';
    if (s === 'b' || s === 'b site' || s === 'site b' || s === 'bombsite_b' || s === 'bombsiteb') return 'B Site';
    return null;
  }

  function resolveBombPlantCallout(mapName, pt) {
    const norm = normalizeMapKey(mapName);
    if (!pt || typeof pt !== 'object') return null;
    // Direct explicit site name wins
    const direct = normalizeBombSiteLabel(pt.bombsite || pt.area_callout);
    if (direct) return direct;
    if (!norm) return null;

    const siteZones = (MAP_CALLOUT_ZONES[norm] || []).filter((z) => z.name === 'A Site' || z.name === 'B Site');
    if (!siteZones.length) return null;

    const meta = MAP_RADAR_META[norm];
    const rx = toFinite(pt.radar_x);
    const ry = toFinite(pt.radar_y);
    if (rx !== null && ry !== null) {
      const worldX = meta.pos_x + rx * meta.scale;
      const worldY = meta.pos_y - ry * meta.scale;
      const worldZ = (meta.z_threshold !== null && (pt.level === 'upper' || pt.level === 'lower'))
        ? (pt.level === 'upper' ? meta.z_threshold + 60 : meta.z_threshold - 80)
        : null;

      for (const sz of siteZones) {
        if (worldX < sz.x[0] || worldX > sz.x[1]) continue;
        if (worldY < sz.y[0] || worldY > sz.y[1]) continue;
        if (sz.z && worldZ !== null && (worldZ < sz.z[0] || worldZ > sz.z[1])) continue;
        return sz.name;
      }

      if (meta.z_threshold !== null && worldZ !== null) {
        const upperSites = siteZones.filter((sz) => sz.z && sz.z[0] >= meta.z_threshold);
        const lowerSites = siteZones.filter((sz) => sz.z && sz.z[1] < meta.z_threshold);
        if (upperSites.length && lowerSites.length) {
          const deckSites = worldZ >= meta.z_threshold ? upperSites : lowerSites;
          if (deckSites.length === 1) return deckSites[0].name;
        }
      }

      const siteLabels = MAP_BOMB_SITE_LABELS[norm] || [];
      let best = null;
      let bestDist = Infinity;
      for (const sl of siteLabels) {
        if (pt.level === 'upper' && sl.deck === 'lower') continue;
        if (pt.level === 'lower' && sl.deck === 'upper') continue;
        const d2 = (rx - sl.cx) ** 2 + (ry - sl.cy) ** 2;
        if (d2 < bestDist) {
          bestDist = d2;
          best = sl.zone;
        }
      }
      if (best) return best;
    }

    // Last resort for multi-level maps when only level is known
    if (norm === 'de_nuke' && pt.level) {
      return pt.level === 'lower' ? 'B Site' : 'A Site';
    }
    return null;
  }

  function resolvePointCalloutName(mapName, pt) {
    if (!pt || typeof pt !== 'object') return null;
    if (typeof pt.area_callout === 'string' && pt.area_callout.trim()) {
      return pt.area_callout.trim();
    }
    const rx = toFinite(pt.radar_x);
    const ry = toFinite(pt.radar_y);
    const norm = normalizeMapKey(mapName);
    if (rx === null || ry === null || !norm) return null;
    const meta = MAP_RADAR_META[norm];
    const worldX = meta.pos_x + rx * meta.scale;
    const worldY = meta.pos_y - ry * meta.scale;
    let worldZ = null;
    if (meta.z_threshold !== null && pt.level) {
      worldZ = pt.level === 'upper' ? meta.z_threshold + 60 : meta.z_threshold - 80;
    }
    return resolveAreaCallout(norm, worldX, worldY, worldZ);
  }

  function classifyZoneDeck(meta, zone) {
    if (!meta || meta.z_threshold === null || !zone.z) return 'shared';
    const th = meta.z_threshold;
    if (zone.z[0] >= th) return 'upper';
    if (zone.z[1] < th) return 'lower';
    if (zone.z[1] > th && zone.z[0] < th) {
      // Slightly spans threshold (e.g. Ramp on Nuke): classify by majority or shared
      const upperSpan = zone.z[1] - th;
      const lowerSpan = th - zone.z[0];
      if (upperSpan > 120 && lowerSpan > 120) return 'shared';
      return upperSpan >= lowerSpan ? 'upper' : 'lower';
    }
    return 'shared';
  }

  function resolveZoneRectsForMap(mapName, levelFilter = 'all') {
    const norm = normalizeMapKey(mapName);
    if (!norm) return [];
    const meta = MAP_RADAR_META[norm];
    const zones = MAP_CALLOUT_ZONES[norm] || [];
    const out = [];
    for (const z of zones) {
      const deck = classifyZoneDeck(meta, z);
      if (levelFilter === 'upper' && deck === 'lower') continue;
      if (levelFilter === 'lower' && deck === 'upper') continue;
      const x1 = clampCoord((z.x[0] - meta.pos_x) / meta.scale);
      const x2 = clampCoord((z.x[1] - meta.pos_x) / meta.scale);
      const y1 = clampCoord((meta.pos_y - z.y[1]) / meta.scale);
      const y2 = clampCoord((meta.pos_y - z.y[0]) / meta.scale);
      if (x1 === null || x2 === null || y1 === null || y2 === null) continue;
      const rx = Math.round(Math.min(x1, x2) * 10) / 10;
      const ry = Math.round(Math.min(y1, y2) * 10) / 10;
      const rw = Math.max(8, Math.round(Math.abs(x2 - x1) * 10) / 10);
      const rh = Math.max(8, Math.round(Math.abs(y2 - y1) * 10) / 10);
      const cx = Math.round((rx + rw / 2) * 10) / 10;
      const cy = Math.round((ry + rh / 2) * 10) / 10;
      out.push({
        name: z.name,
        deck,
        rx,
        ry,
        rw,
        rh,
        cx,
        cy,
        isSite: z.name === 'A Site' || z.name === 'B Site',
        isSpawn: z.name === 'CT Spawn' || z.name === 'T Spawn',
      });
    }
    return out;
  }

  function resolveCalloutCenterPixel(mapName, areaCallout) {
    const norm = normalizeMapKey(mapName);
    const target = String(areaCallout || '').trim().toLowerCase();
    if (!target) return null;
    const siteLabels = (norm && MAP_BOMB_SITE_LABELS[norm]) || [];
    const matchedSite = siteLabels.find((sl) => sl.zone.toLowerCase() === target);
    if (matchedSite) {
      return {
        radar_x: matchedSite.cx,
        radar_y: matchedSite.cy,
        level: matchedSite.deck === 'upper' || matchedSite.deck === 'lower' ? matchedSite.deck : null,
      };
    }
    const rects = resolveZoneRectsForMap(mapName, 'all');
    const found = rects.find((r) => r.name.toLowerCase() === target);
    if (!found) return null;
    return {
      radar_x: found.cx,
      radar_y: found.cy,
      level: found.deck === 'upper' || found.deck === 'lower' ? found.deck : null,
    };
  }

  function readEventRadarPos(mapKey, evRadar, evWorld, quantizationUnits = 1) {
    if (evRadar && typeof evRadar === 'object') {
      const rx = clampCoord(evRadar.radar_x);
      const ry = clampCoord(evRadar.radar_y);
      if (rx !== null && ry !== null) {
        return {
          radar_x: rx,
          radar_y: ry,
          level: evRadar.level === 'upper' || evRadar.level === 'lower' ? evRadar.level : null,
        };
      }
    }
    if (evWorld && typeof evWorld === 'object' && mapKey) {
      if (evWorld.x !== undefined || evWorld.y !== undefined) {
        return worldToRadarPoint(mapKey, evWorld.x, evWorld.y, evWorld.z ?? null);
      }
      if (evWorld.pos_x !== undefined || evWorld.pos_y !== undefined) {
        return worldToRadarPoint(mapKey, evWorld.pos_x, evWorld.pos_y, evWorld.pos_z ?? null);
      }
      if (evWorld.x_q !== undefined || evWorld.y_q !== undefined) {
        const q = toFinite(quantizationUnits) ?? 1;
        const x = toFinite(evWorld.x_q);
        const y = toFinite(evWorld.y_q);
        const z = toFinite(evWorld.z_q);
        return worldToRadarPoint(
          mapKey,
          x !== null ? x * q : null,
          y !== null ? y * q : null,
          z !== null ? z * q : null
        );
      }
    }
    return null;
  }

  function matchFocusPlayer(players, opts = {}) {
    const list = Array.isArray(players) ? players : [];
    if (!list.length) return null;
    const steamId = String(opts.focusSteamId || '').replace(/^steam:/i, '').trim();
    if (steamId) {
      const bySteam = list.find((p) => {
        const pid = String(p?.player_id || '').replace(/^steam:/i, '').trim();
        const sid = String(p?.steam_id || p?.steamid || '').replace(/^steam:/i, '').trim();
        return pid === steamId || sid === steamId;
      });
      if (bySteam) return bySteam;
    }
    const nameTarget = String(opts.focusPlayerName || '').trim().toLowerCase();
    if (nameTarget) {
      const exactName = list.find((p) => String(p?.display_name || p?.name || '').trim().toLowerCase() === nameTarget);
      if (exactName) return exactName;
    }
    const st = opts.focusStats;
    if (st && typeof st === 'object') {
      const k = toFinite(st.kills);
      const d = toFinite(st.deaths);
      const a = toFinite(st.assists);
      if (k !== null && d !== null) {
        const scored = list
          .map((p) => {
            const ps = p?.stats || {};
            const pk = toFinite(ps.kills);
            const pd = toFinite(ps.deaths);
            const pa = toFinite(ps.assists);
            if (pk === null || pd === null) return null;
            const diff = Math.abs(pk - k) + Math.abs(pd - d) + (a !== null && pa !== null ? Math.abs(pa - a) * 0.5 : 0);
            return { p, diff };
          })
          .filter(Boolean)
          .sort((x, y) => x.diff - y.diff);
        if (scored.length && scored[0].diff <= 1) return scored[0].p;
      }
    }
    return null;
  }

  const UTILITY_SUBTYPE_ORDER = ['smokegrenade', 'flashbang', 'molotov_inc', 'hegrenade', 'decoy'];
  const UTILITY_SUBTYPE_STYLE = {
    smokegrenade: { stroke: '#38bdf8', fill: 'rgba(56,189,248,0.22)', text: '#bae6fd', short: 'S', en: 'Smoke', fa: 'اسموک' },
    flashbang: { stroke: '#fde047', fill: 'rgba(253,224,71,0.22)', text: '#fef9c3', short: 'F', en: 'Flash', fa: 'فلش' },
    molotov_inc: { stroke: '#f97316', fill: 'rgba(249,115,22,0.24)', text: '#ffedd5', short: 'M', en: 'Molotov / Inc', fa: 'مولوتف / آتش' },
    hegrenade: { stroke: '#c084fc', fill: 'rgba(192,132,252,0.24)', text: '#f3e8ff', short: 'HE', en: 'HE Grenade', fa: 'نارنجک HE' },
    decoy: { stroke: '#94a3b8', fill: 'rgba(148,163,184,0.20)', text: '#e2e8f0', short: 'D', en: 'Decoy', fa: 'دکوی' },
    other: { stroke: '#38bdf8', fill: 'rgba(56,189,248,0.20)', text: '#bae6fd', short: 'U', en: 'Utility', fa: 'یوتیلیتی' },
  };

  function normalizeUtilitySubtype(raw) {
    const s = String(raw || '').toLowerCase().trim();
    if (!s || s === 'utility' || s === 'other') return 'other';
    if (s.includes('smoke')) return 'smokegrenade';
    if (s.includes('flash')) return 'flashbang';
    if (s.includes('molotov') || s.includes('inc') || s === 'fire' || s === 'inferno') return 'molotov_inc';
    if (s === 'he' || s.includes('hegrenade') || s.includes('frag')) return 'hegrenade';
    if (s.includes('decoy')) return 'decoy';
    return 'other';
  }

  function inferUtilityFailed(sub, pt, dmgVal, enemiesBlinded) {
    if (pt?.failed !== undefined && pt?.failed !== null) return Boolean(pt.failed);
    if (pt?.effective !== undefined && pt?.effective !== null && (sub === 'flashbang' || sub === 'hegrenade' || sub === 'molotov_inc')) {
      return !pt.effective;
    }
    if (sub === 'molotov_inc') {
      if (pt?.popped_midair) return true;
      if (dmgVal !== null && dmgVal === 0) return true;
    } else if (sub === 'flashbang') {
      if (enemiesBlinded !== null && enemiesBlinded === 0) return true;
    } else if (sub === 'hegrenade') {
      if (dmgVal !== null && dmgVal === 0) return true;
    }
    return false;
  }

  function pushPoint(bucket, mapKey, pt, opts = {}) {
    if (!pt) return;
    const rx = clampCoord(pt.radar_x);
    const ry = clampCoord(pt.radar_y);
    if (rx === null || ry === null) return;
    const callout = opts.isBombPlant
      ? resolveBombPlantCallout(mapKey, { radar_x: rx, radar_y: ry, level: pt.level, area_callout: pt.area_callout, bombsite: pt.bombsite })
      : resolvePointCalloutName(mapKey, { radar_x: rx, radar_y: ry, level: pt.level, area_callout: pt.area_callout });
    const count = Math.max(1, Math.round(Number(pt.count) || 1));
    const dmgVal = toFinite(pt.damage_dealt ?? pt.damage);
    const enemiesBlinded = toFinite(pt.enemies_blinded);
    const teammatesBlinded = toFinite(pt.teammates_blinded);
    const poppedMidair = Boolean(pt.popped_midair);
    const rawUtilType = pt.utility_type || pt.grenade_type || pt.type || null;
    const utilSubtype = opts.isUtility || rawUtilType ? normalizeUtilitySubtype(rawUtilType || 'utility') : null;
    const fcRaw = toFinite(pt.failed_count);
    const computePairDistM = (p1x, p1y, w1, p2x, p2y, w2) => {
      if (w1 && w2 && Number.isFinite(w1.x) && Number.isFinite(w1.y) && Number.isFinite(w2.x) && Number.isFinite(w2.y)) {
        const dz = Number.isFinite(w1.z) && Number.isFinite(w2.z) ? (w2.z - w1.z) : 0;
        return Math.round(Math.hypot(w2.x - w1.x, w2.y - w1.y, dz) * 0.0254 * 10) / 10;
      }
      const meta = MAP_RADAR_META[mapKey];
      if (meta && Number.isFinite(meta.scale) && Number.isFinite(p1x) && Number.isFinite(p1y) && Number.isFinite(p2x) && Number.isFinite(p2y)) {
        return Math.round(Math.hypot(p2x - p1x, p2y - p1y) * meta.scale * 0.0254 * 10) / 10;
      }
      return null;
    };
    const cpX = clampCoord(pt.counterpart_x);
    const cpY = clampCoord(pt.counterpart_y);
    const orX = clampCoord(pt.origin_x);
    const orY = clampCoord(pt.origin_y);
    const worldPos = pt.world_pos && Number.isFinite(toFinite(pt.world_pos.x)) && Number.isFinite(toFinite(pt.world_pos.y))
      ? { x: toFinite(pt.world_pos.x), y: toFinite(pt.world_pos.y), z: toFinite(pt.world_pos.z) ?? 0 }
      : null;
    const cpWorld = pt.counterpart_world_pos && Number.isFinite(toFinite(pt.counterpart_world_pos.x)) && Number.isFinite(toFinite(pt.counterpart_world_pos.y))
      ? { x: toFinite(pt.counterpart_world_pos.x), y: toFinite(pt.counterpart_world_pos.y), z: toFinite(pt.counterpart_world_pos.z) ?? 0 }
      : null;
    const orWorld = pt.origin_world_pos && Number.isFinite(toFinite(pt.origin_world_pos.x)) && Number.isFinite(toFinite(pt.origin_world_pos.y))
      ? { x: toFinite(pt.origin_world_pos.x), y: toFinite(pt.origin_world_pos.y), z: toFinite(pt.origin_world_pos.z) ?? 0 }
      : null;
    let distM = toFinite(pt.distance_m);
    if (distM === null && cpX !== null && cpY !== null) {
      distM = computePairDistM(rx, ry, worldPos, cpX, cpY, cpWorld);
    } else if (distM === null && orX !== null && orY !== null) {
      distM = computePairDistM(orX, orY, orWorld, rx, ry, worldPos);
    }
    const baseEntry = {
      radar_x: rx,
      radar_y: ry,
      count,
      level: pt.level === 'upper' || pt.level === 'lower' ? pt.level : null,
      area_callout: callout || null,
      round_number: toFinite(pt.round_number),
      weapon: pt.weapon ? String(pt.weapon) : null,
      side: pt.side ? String(pt.side) : null,
      actor_name: pt.actor_name ? String(pt.actor_name).slice(0, 64) : null,
      victim_name: pt.victim_name ? String(pt.victim_name).slice(0, 64) : null,
      headshot: Boolean(pt.headshot),
      utility_type: rawUtilType ? String(rawUtilType).slice(0, 32) : null,
      utility_subtype: utilSubtype,
      damage: dmgVal,
      enemies_blinded: enemiesBlinded,
      teammates_blinded: teammatesBlinded,
      popped_midair: poppedMidair,
      is_trade: Boolean(pt.is_trade),
      ...(cpX !== null && cpY !== null ? {
        counterpart_x: cpX,
        counterpart_y: cpY,
        counterpart_level: pt.counterpart_level === 'upper' || pt.counterpart_level === 'lower' ? pt.counterpart_level : null,
        counterpart_callout: pt.counterpart_callout
          ? resolvePointCalloutName(mapKey, { radar_x: cpX, radar_y: cpY, level: pt.counterpart_level, area_callout: pt.counterpart_callout })
          : resolvePointCalloutName(mapKey, { radar_x: cpX, radar_y: cpY, level: pt.counterpart_level }),
        counterpart_role: pt.counterpart_role === 'attacker' || pt.counterpart_role === 'victim' ? pt.counterpart_role : null,
      } : {}),
      ...(orX !== null && orY !== null ? {
        origin_x: orX,
        origin_y: orY,
        origin_level: pt.origin_level === 'upper' || pt.origin_level === 'lower' ? pt.origin_level : null,
        origin_callout: pt.origin_callout
          ? resolvePointCalloutName(mapKey, { radar_x: orX, radar_y: orY, level: pt.origin_level, area_callout: pt.origin_callout })
          : resolvePointCalloutName(mapKey, { radar_x: orX, radar_y: orY, level: pt.origin_level }),
      } : {}),
      ...(distM !== null && distM >= 0 ? { distance_m: distM } : {}),
    };

    if (fcRaw !== null && fcRaw > 0 && fcRaw < count) {
      const failCount = Math.min(count, Math.max(1, Math.round(fcRaw)));
      const okCount = count - failCount;
      if (okCount > 0) {
        bucket.push({ ...baseEntry, count: okCount, failed: false, failed_count: 0 });
      }
      bucket.push({ ...baseEntry, count: failCount, failed: true, failed_count: failCount });
      return;
    }

    const isFailed = fcRaw !== null
      ? fcRaw > 0
      : utilSubtype
        ? inferUtilityFailed(utilSubtype, pt, dmgVal, enemiesBlinded)
        : Boolean(pt.failed);

    bucket.push({
      ...baseEntry,
      failed: isFailed,
      failed_count: fcRaw !== null ? Math.min(count, Math.max(0, Math.round(fcRaw))) : (isFailed ? count : 0),
    });
  }

  function extractMatchRadarPoints(opts = {}) {
    const overview = opts.overview && typeof opts.overview === 'object' ? opts.overview : null;
    const deep = opts.deep && typeof opts.deep === 'object' ? opts.deep : null;
    const rawMapName = opts.mapName || overview?.match?.map_name || deep?.coordinate_system?.map_name || '';
    const mapKey = normalizeMapKey(rawMapName);
    const focusScope = opts.focusScope === 'match' ? 'match' : 'player';

    const points = { kills: [], deaths: [], bomb_plants: [], utility: [] };
    const ovPlayers = Array.isArray(overview?.players) ? overview.players : [];
    const playerNameById = new Map();
    for (const pl of ovPlayers) {
      if (!pl) continue;
      const pid = pl.player_id != null ? String(pl.player_id) : '';
      const nm = String(pl.display_name || pl.name || '').trim();
      if (pid && nm) playerNameById.set(pid, nm);
    }
    const resolveName = (id, fallbackName) => {
      if (fallbackName && String(fallbackName).trim()) return String(fallbackName).trim();
      if (id != null && playerNameById.has(String(id))) return playerNameById.get(String(id));
      return null;
    };

    const focusPlayer = matchFocusPlayer(ovPlayers, opts);
    const focusPid = focusPlayer?.player_id ? String(focusPlayer.player_id) : null;
    const hasPlayerFilter = focusScope === 'player' && Boolean(focusPid);

    let dataSource = 'none';

    if (deep && Array.isArray(deep.rounds)) {
      const qUnits = toFinite(deep.coordinate_system?.quantization_game_units) ?? 1;
      for (const r of deep.rounds) {
        if (!r || r.is_knife_round) continue;
        const rNum = toFinite(r.round_number);
        const events = Array.isArray(r.events) ? r.events : [];
        const throws = Array.isArray(r.utility_throws) ? r.utility_throws : [];
        for (const ev of events) {
          if (!ev || typeof ev !== 'object') continue;
          const evType = String(ev.type || ev.event_type || '').toLowerCase();
          if (evType === 'kill') {
            const killerPid = ev.actor_id || ev.killer_id || ev.actor_player_id || null;
            const victimPid = (Array.isArray(ev.target_ids) && ev.target_ids[0]) || ev.victim_id || ev.target_player_id || null;
            const killerName = resolveName(killerPid, ev.actor_name || ev.killer_name);
            const victimName = resolveName(victimPid, ev.victim_name || ev.target_name);
            const killPos =
              readEventRadarPos(mapKey, ev.radar_position, ev.position, qUnits) ||
              (!ev.radar_position && !ev.position
                ? readEventRadarPos(mapKey, ev.target_radar_position, ev.target_position, qUnits)
                : null);
            const deathPos =
              readEventRadarPos(mapKey, ev.target_radar_position, ev.target_position, qUnits) ||
              (!ev.target_radar_position && !ev.target_position ? killPos : null);
            const wpName = ev.weapon_id || ev.weapon || ev.data?.weapon || null;
            const isHs = Boolean(ev.headshot || ev.is_headshot || ev.data?.headshot);
            const isTrade = Boolean(ev.is_trade || ev.trade || ev.data?.is_trade);
            const dmgVal = toFinite(ev.damage ?? ev.data?.damage);
            const attWorldPos = ev.position && typeof ev.position === 'object' ? ev.position : null;
            const vicWorldPos = ev.target_position && typeof ev.target_position === 'object' ? ev.target_position : null;
            if (!hasPlayerFilter || (killerPid && String(killerPid) === focusPid)) {
              if (killPos) {
                const hasDistinctVictim = deathPos && (
                  Math.hypot(deathPos.radar_x - killPos.radar_x, deathPos.radar_y - killPos.radar_y) >= 1.5
                );
                pushPoint(points.kills, mapKey, {
                  ...killPos,
                  count: 1,
                  area_callout: ev.area_callout || null,
                  round_number: rNum,
                  weapon: wpName,
                  side: ev.actor_side || ev.side || null,
                  actor_name: killerName,
                  victim_name: victimName,
                  headshot: isHs,
                  is_trade: isTrade,
                  damage: dmgVal,
                  world_pos: attWorldPos,
                  ...(hasDistinctVictim ? {
                    counterpart_x: deathPos.radar_x,
                    counterpart_y: deathPos.radar_y,
                    counterpart_level: deathPos.level || null,
                    counterpart_callout: ev.target_area_callout || null,
                    counterpart_role: 'victim',
                    counterpart_world_pos: vicWorldPos,
                  } : {}),
                });
              }
            }
            if (!hasPlayerFilter || (victimPid && String(victimPid) === focusPid)) {
              if (deathPos) {
                const hasDistinctAttacker = killPos && (
                  Math.hypot(killPos.radar_x - deathPos.radar_x, killPos.radar_y - deathPos.radar_y) >= 1.5
                );
                pushPoint(points.deaths, mapKey, {
                  ...deathPos,
                  count: 1,
                  area_callout: ev.target_area_callout || ev.area_callout || null,
                  round_number: rNum,
                  weapon: wpName,
                  side: ev.target_side || ev.victim_side || null,
                  actor_name: killerName,
                  victim_name: victimName,
                  headshot: isHs,
                  is_trade: isTrade,
                  damage: dmgVal,
                  world_pos: vicWorldPos,
                  ...(hasDistinctAttacker ? {
                    counterpart_x: killPos.radar_x,
                    counterpart_y: killPos.radar_y,
                    counterpart_level: killPos.level || null,
                    counterpart_callout: ev.area_callout || null,
                    counterpart_role: 'attacker',
                    counterpart_world_pos: attWorldPos,
                  } : {}),
                });
              }
            }
          } else if (evType === 'bomb') {
            const act = String(ev.data?.event || ev.bomb_action || ev.action || '').toLowerCase();
            if (act === 'planted' || act === 'plant' || act === 'bomb_planted') {
              const bPid = ev.actor_id || ev.player_id || ev.actor_player_id || null;
              if (!hasPlayerFilter || !bPid || String(bPid) === focusPid) {
                const pos = readEventRadarPos(mapKey, ev.radar_position, ev.position, qUnits);
                if (pos) {
                  pushPoint(points.bomb_plants, mapKey, {
                    ...pos,
                    count: 1,
                    area_callout: ev.area_callout || null,
                    bombsite: ev.data?.bombsite || null,
                    round_number: rNum,
                    actor_name: resolveName(bPid, ev.actor_name || ev.player_name),
                    side: 'T',
                  }, { isBombPlant: true });
                }
              }
            }
          } else if (evType === 'smoke' || evType === 'fire' || evType === 'utility' || evType === 'flash' || evType === 'he') {
            if (throws.length > 0 && (evType === 'smoke' || evType === 'fire')) continue;
            const uPid = ev.actor_id || ev.player_id || ev.actor_player_id || null;
            if (!hasPlayerFilter || !uPid || String(uPid) === focusPid) {
              const pos = readEventRadarPos(mapKey, ev.radar_position, ev.position, qUnits);
              const originPos = readEventRadarPos(mapKey, ev.start_radar_position, ev.start_position, qUnits);
              const hasOrigin = pos && originPos && Math.hypot(pos.radar_x - originPos.radar_x, pos.radar_y - originPos.radar_y) >= 2;
              if (pos) {
                pushPoint(points.utility, mapKey, {
                  ...pos,
                  count: 1,
                  area_callout: ev.area_callout || null,
                  round_number: rNum,
                  actor_name: resolveName(uPid, ev.actor_name || ev.player_name),
                  utility_type: ev.utility_type || ev.grenade_type || ev.data?.utility_type || evType,
                  weapon: ev.weapon_id || ev.weapon || null,
                  damage_dealt: toFinite(ev.damage_dealt ?? ev.damage ?? ev.data?.damage_dealt ?? ev.data?.damage),
                  failed: ev.failed ?? ev.data?.failed,
                  side: ev.actor_side || ev.side || null,
                  world_pos: ev.position && typeof ev.position === 'object' ? ev.position : null,
                  ...(hasOrigin ? {
                    origin_x: originPos.radar_x,
                    origin_y: originPos.radar_y,
                    origin_level: originPos.level || null,
                    origin_callout: ev.start_area_callout || null,
                    origin_world_pos: ev.start_position && typeof ev.start_position === 'object' ? ev.start_position : null,
                  } : {}),
                }, { isUtility: true });
              }
            }
          }
        }
        for (const th of throws) {
          if (!th || typeof th !== 'object') continue;
          const thPid = th.player_id || null;
          if (hasPlayerFilter && (!thPid || String(thPid) !== focusPid)) continue;
          const endPos = readEventRadarPos(mapKey, th.end_radar_position, th.end_position, qUnits);
          const startPos = readEventRadarPos(mapKey, th.start_radar_position, th.start_position, qUnits);
          const pos = endPos || startPos;
          const hasOrigin = Boolean(
            endPos && startPos && Math.hypot(endPos.radar_x - startPos.radar_x, endPos.radar_y - startPos.radar_y) >= 2
          );
          if (pos) {
            pushPoint(points.utility, mapKey, {
              ...pos,
              count: 1,
              area_callout: th.end_area_callout || th.start_area_callout || null,
              round_number: rNum,
              actor_name: resolveName(thPid, th.player_name),
              utility_type: th.utility_type || th.grenade_type || th.type || 'utility',
              weapon: th.weapon || null,
              damage_dealt: toFinite(th.damage_dealt ?? th.damage),
              enemies_blinded: toFinite(th.enemies_blinded),
              teammates_blinded: toFinite(th.teammates_blinded),
              popped_midair: Boolean(th.popped_midair),
              failed: th.failed,
              effective: th.effective,
              side: th.side || null,
              world_pos: th.end_position && typeof th.end_position === 'object' ? th.end_position : null,
              ...(hasOrigin ? {
                origin_x: startPos.radar_x,
                origin_y: startPos.radar_y,
                origin_level: startPos.level || null,
                origin_callout: th.start_area_callout || null,
                origin_world_pos: th.start_position && typeof th.start_position === 'object' ? th.start_position : null,
              } : {}),
            }, { isUtility: true });
          }
        }
        const pPos = readEventRadarPos(mapKey, r.tactical_summary?.bomb_plant_radar_position, null, qUnits);
        if (pPos && !points.bomb_plants.some((bp) => bp.round_number === rNum)) {
          if (!hasPlayerFilter) {
            pushPoint(points.bomb_plants, mapKey, {
              ...pPos,
              count: 1,
              area_callout: r.tactical_summary?.bomb_plant_callout || null,
              round_number: rNum,
              side: 'T',
            }, { isBombPlant: true });
          }
        }
      }
      if (points.kills.length || points.deaths.length || points.bomb_plants.length || points.utility.length) {
        dataSource = 'deep';
      }
    }

    // Fallback or supplement from overview.json quantized hotspots (Action 3.1.1)
    if (overview && dataSource === 'none') {
      const pRadar = focusScope === 'player' && focusPlayer?.tactical_metrics?.radar_hotspots
        ? focusPlayer.tactical_metrics.radar_hotspots
        : null;
      const mRadar = overview.radar_summary && typeof overview.radar_summary === 'object' ? overview.radar_summary : null;

      if (pRadar) {
        (pRadar.kills || []).forEach((pt) => pushPoint(points.kills, mapKey, pt));
        (pRadar.deaths || []).forEach((pt) => pushPoint(points.deaths, mapKey, pt));
        (pRadar.bomb_plants || []).forEach((pt) => pushPoint(points.bomb_plants, mapKey, pt, { isBombPlant: true }));
        (pRadar.utility || []).forEach((pt) => pushPoint(points.utility, mapKey, pt, { isUtility: true }));
        dataSource = 'overview_player';
      } else if (mRadar && (focusScope === 'match' || !focusPlayer)) {
        (mRadar.kills || []).forEach((pt) => pushPoint(points.kills, mapKey, pt));
        (mRadar.deaths || []).forEach((pt) => pushPoint(points.deaths, mapKey, pt));
        (mRadar.bomb_plants || []).forEach((pt) => pushPoint(points.bomb_plants, mapKey, pt, { isBombPlant: true }));
        (mRadar.utility || []).forEach((pt) => pushPoint(points.utility, mapKey, pt, { isUtility: true }));
        if (points.kills.length || points.deaths.length || points.bomb_plants.length || points.utility.length) {
          dataSource = 'overview_match';
        }
      }

      // Legacy fallback: overview.rounds bomb_plant_radar_position + callout hotspots
      if (!points.bomb_plants.length && Array.isArray(overview.rounds)) {
        for (const r of overview.rounds) {
          if (!r || r.is_knife_round) continue;
          if (r.bomb_plant_radar_position) {
            pushPoint(points.bomb_plants, mapKey, {
              ...r.bomb_plant_radar_position,
              count: 1,
              area_callout: r.bomb_plant_callout || null,
              round_number: r.round_number,
            }, { isBombPlant: true });
          } else if (r.bomb_plant_callout && mapKey) {
            const safeSiteCallout = resolveBombPlantCallout(mapKey, { area_callout: r.bomb_plant_callout });
            const center = safeSiteCallout ? resolveCalloutCenterPixel(mapKey, safeSiteCallout) : null;
            if (center) {
              pushPoint(points.bomb_plants, mapKey, {
                ...center,
                count: 1,
                area_callout: safeSiteCallout,
                round_number: r.round_number,
              }, { isBombPlant: true });
            }
          }
        }
      }

      if (!points.kills.length && !points.deaths.length && focusPlayer?.tactical_metrics) {
        const tm = focusPlayer.tactical_metrics;
        (tm.hotspot_kill_callouts || []).forEach((h) => {
          const rx = toFinite(h.radar_x);
          const ry = toFinite(h.radar_y);
          if (rx !== null && ry !== null) {
            pushPoint(points.kills, mapKey, { radar_x: rx, radar_y: ry, count: h.count || 1, area_callout: h.area_callout });
          } else if (mapKey) {
            const c = resolveCalloutCenterPixel(mapKey, h.area_callout);
            if (c) pushPoint(points.kills, mapKey, { ...c, count: h.count || 1, area_callout: h.area_callout });
          }
        });
        (tm.hotspot_death_callouts || []).forEach((h) => {
          const rx = toFinite(h.radar_x);
          const ry = toFinite(h.radar_y);
          if (rx !== null && ry !== null) {
            pushPoint(points.deaths, mapKey, { radar_x: rx, radar_y: ry, count: h.count || 1, area_callout: h.area_callout });
          } else if (mapKey) {
            const c = resolveCalloutCenterPixel(mapKey, h.area_callout);
            if (c) pushPoint(points.deaths, mapKey, { ...c, count: h.count || 1, area_callout: h.area_callout });
          }
        });
        if (points.kills.length || points.deaths.length || points.bomb_plants.length) {
          dataSource = 'overview_callouts';
        }
      }
    }

    return buildRadarDataset({
      mapKey,
      rawMapName,
      points,
      dataSource,
      focusScope,
      focusPlayerName: focusPlayer?.display_name || opts.focusPlayerName || null,
      canSwitchScope: Boolean(focusPlayer && (deep || overview?.radar_summary)),
      matchCount: 1,
    });
  }

  const RADAR_MAX_CLUSTER_MEMBERS = 20;

  function slimRadarMember(pt, rx, ry, lvl, callout, isUtility, utilSub, isFail) {
    const m = {
      radar_x: rx,
      radar_y: ry,
      level: lvl || null,
      area_callout: callout || pt?.area_callout || null,
    };
    if (pt?.round_number != null) m.round_number = pt.round_number;
    if (pt?.side) m.side = pt.side;
    if (pt?.actor_name) m.actor_name = pt.actor_name;
    if (pt?.victim_name) m.victim_name = pt.victim_name;
    if (pt?.weapon) m.weapon = pt.weapon;
    if (pt?.headshot) m.headshot = true;
    if (pt?.is_trade) m.is_trade = true;
    if (pt?.damage != null) m.damage = pt.damage;
    if (pt?.enemies_blinded != null) m.enemies_blinded = pt.enemies_blinded;
    if (pt?.teammates_blinded != null) m.teammates_blinded = pt.teammates_blinded;
    if (pt?.distance_m != null && Number.isFinite(Number(pt.distance_m))) m.distance_m = Number(pt.distance_m);
    if (pt?.bombsite) m.bombsite = pt.bombsite;
    if (toFinite(pt?.counterpart_x) !== null && toFinite(pt?.counterpart_y) !== null) {
      m.counterpart_x = clampCoord(pt.counterpart_x);
      m.counterpart_y = clampCoord(pt.counterpart_y);
      if (pt.counterpart_level) m.counterpart_level = pt.counterpart_level;
      if (pt.counterpart_callout) m.counterpart_callout = pt.counterpart_callout;
      if (pt.counterpart_role) m.counterpart_role = pt.counterpart_role;
    }
    if (toFinite(pt?.origin_x) !== null && toFinite(pt?.origin_y) !== null) {
      m.origin_x = clampCoord(pt.origin_x);
      m.origin_y = clampCoord(pt.origin_y);
      if (pt.origin_level) m.origin_level = pt.origin_level;
      if (pt.origin_callout) m.origin_callout = pt.origin_callout;
    }
    if (isUtility) {
      m.utility_type = pt?.utility_type || utilSub;
      m.utility_subtype = utilSub;
      m.failed = isFail;
      if (pt?.failure_reason) m.failure_reason = pt.failure_reason;
    }
    return m;
  }

  function quantizePointList(mapKey, list, maxCap = 64, opts = {}) {
    const bins = new Map();
    for (const pt of list || []) {
      const rx = clampCoord(pt?.radar_x);
      const ry = clampCoord(pt?.radar_y);
      if (rx === null || ry === null) continue;
      const w = Math.max(1, Math.round(Number(pt?.count) || 1));
      const gx = Math.min(Math.floor(RADAR_CANVAS_SIZE / RADAR_GRID_SIZE) - 1, Math.max(0, Math.floor(rx / RADAR_GRID_SIZE)));
      const gy = Math.min(Math.floor(RADAR_CANVAS_SIZE / RADAR_GRID_SIZE) - 1, Math.max(0, Math.floor(ry / RADAR_GRID_SIZE)));
      const lvl = pt.level === 'upper' || pt.level === 'lower' ? pt.level : '';
      const utilSub = opts.isUtility ? normalizeUtilitySubtype(pt.utility_subtype || pt.utility_type) : '';
      const isFail = opts.isUtility
        ? Boolean(pt.failed || (Number(pt.failed_count) > 0 && Number(pt.failed_count) >= w))
        : false;
      const key = opts.isUtility
        ? `${gx}:${gy}:${lvl}:${utilSub}:${isFail ? 'fail' : 'ok'}`
        : `${gx}:${gy}:${lvl}`;
      let cell = bins.get(key);
      if (!cell) {
        cell = {
          xSum: 0,
          ySum: 0,
          count: 0,
          level: lvl || null,
          callouts: new Map(),
          utility_type: opts.isUtility ? (pt.utility_type || utilSub) : null,
          utility_subtype: opts.isUtility ? utilSub : null,
          failed: isFail,
          failed_count: 0,
          singleSample: w === 1 ? pt : null,
          members: [],
          membersTotal: 0,
        };
        bins.set(key, cell);
      } else {
        cell.singleSample = null;
      }
      cell.xSum += rx * w;
      cell.ySum += ry * w;
      cell.count += w;
      if (isFail) cell.failed_count += w;
      const cName = opts.isBombPlant
        ? resolveBombPlantCallout(mapKey, { radar_x: rx, radar_y: ry, level: lvl || null, area_callout: pt.area_callout, bombsite: pt.bombsite })
        : (pt.area_callout || resolvePointCalloutName(mapKey, { radar_x: rx, radar_y: ry, level: lvl || null }));
      if (cName) cell.callouts.set(cName, (cell.callouts.get(cName) || 0) + w);

      const incomingMembers = Array.isArray(pt?.members) && pt.members.length > 0
        ? pt.members
        : [pt];
      cell.membersTotal += Math.max(incomingMembers.length, Number(pt?.members_total) || 0);
      for (const mRaw of incomingMembers) {
        if (cell.members.length >= RADAR_MAX_CLUSTER_MEMBERS) break;
        const mrx = clampCoord(mRaw?.radar_x) ?? rx;
        const mry = clampCoord(mRaw?.radar_y) ?? ry;
        const mLvl = mRaw?.level === 'upper' || mRaw?.level === 'lower' ? mRaw.level : (lvl || '');
        const mSub = opts.isUtility ? normalizeUtilitySubtype(mRaw?.utility_subtype || mRaw?.utility_type || utilSub) : '';
        const mFail = opts.isUtility ? Boolean(mRaw?.failed ?? isFail) : false;
        const mCallout = opts.isBombPlant
          ? resolveBombPlantCallout(mapKey, { radar_x: mrx, radar_y: mry, level: mLvl || null, area_callout: mRaw?.area_callout || cName, bombsite: mRaw?.bombsite || pt.bombsite })
          : (mRaw?.area_callout || cName || resolvePointCalloutName(mapKey, { radar_x: mrx, radar_y: mry, level: mLvl || null }));
        cell.members.push(slimRadarMember(mRaw, mrx, mry, mLvl, mCallout, Boolean(opts.isUtility), mSub, mFail));
      }
    }
    return [...bins.values()]
      .map((cell) => {
        const topCallout = [...cell.callouts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
        if (cell.count === 1 && cell.singleSample) {
          const s = cell.singleSample;
          const singleOut = {
            ...s,
            radar_x: clampCoord(cell.xSum),
            radar_y: clampCoord(cell.ySum),
            count: 1,
            level: cell.level,
            area_callout: topCallout || s.area_callout || null,
          };
          if (opts.isUtility) {
            singleOut.utility_type = cell.utility_type || cell.utility_subtype;
            singleOut.utility_subtype = cell.utility_subtype;
            singleOut.failed = cell.failed;
            singleOut.failed_count = cell.failed ? 1 : 0;
          }
          return singleOut;
        }
        const out = {
          radar_x: clampCoord(cell.xSum / cell.count),
          radar_y: clampCoord(cell.ySum / cell.count),
          count: cell.count,
          level: cell.level,
          area_callout: topCallout,
        };
        if (cell.members.length > 0) {
          out.members = cell.members;
          out.members_total = Math.max(cell.membersTotal, cell.members.length, cell.count);
        }
        if (opts.isUtility) {
          out.utility_type = cell.utility_type || cell.utility_subtype;
          out.utility_subtype = cell.utility_subtype;
          out.failed = cell.failed;
          out.failed_count = cell.failed ? cell.count : 0;
        }
        return out;
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, maxCap);
  }

  function createEmptyUtilityTypeMap() {
    return { smokegrenade: 0, flashbang: 0, molotov_inc: 0, hegrenade: 0, decoy: 0, other: 0 };
  }

  function buildRadarDataset({
    mapKey,
    rawMapName = '',
    points = { kills: [], deaths: [], bomb_plants: [], utility: [] },
    dataSource = 'none',
    focusScope = 'player',
    focusPlayerName = null,
    canSwitchScope = false,
    matchCount = 1,
  }) {
    const info = mapKey ? MAP_DISPLAY_INFO[mapKey] : null;
    const zonesSummary = {};
    const ensureZone = (name) => {
      if (!zonesSummary[name]) {
        zonesSummary[name] = {
          name,
          kills: 0,
          deaths: 0,
          bomb_plants: 0,
          utility: 0,
          utility_failed: 0,
          utilityByType: createEmptyUtilityTypeMap(),
          total: 0,
        };
      }
      return zonesSummary[name];
    };
    if (mapKey) {
      (MAP_CALLOUT_ZONES[mapKey] || []).forEach((z) => ensureZone(z.name));
    }

    const utilityByType = createEmptyUtilityTypeMap();
    const utilityFailedByType = createEmptyUtilityTypeMap();
    let utilityFailed = 0;

    const tally = (arr, field, isBombPlant = false, isUtility = false) => {
      let sum = 0;
      for (const pt of arr || []) {
        const c = Math.max(1, Math.round(Number(pt.count) || 1));
        sum += c;
        const cname = isBombPlant
          ? resolveBombPlantCallout(mapKey, pt)
          : (pt.area_callout || resolvePointCalloutName(mapKey, pt));
        const zoneName = cname || 'Other Areas';
        const z = ensureZone(zoneName);
        z[field] += c;
        z.total += c;
        if (isUtility) {
          const sub = normalizeUtilitySubtype(pt.utility_subtype || pt.utility_type);
          const fc = pt.failed ? c : Math.min(c, Math.max(0, Math.round(Number(pt.failed_count) || 0)));
          utilityByType[sub] = (utilityByType[sub] || 0) + c;
          z.utilityByType[sub] = (z.utilityByType[sub] || 0) + c;
          if (fc > 0) {
            utilityFailed += fc;
            utilityFailedByType[sub] = (utilityFailedByType[sub] || 0) + fc;
            z.utility_failed += fc;
          }
        }
      }
      return sum;
    };

    const counts = {
      kills: tally(points.kills, 'kills'),
      deaths: tally(points.deaths, 'deaths'),
      bomb_plants: tally(points.bomb_plants, 'bomb_plants', true),
      utility: tally(points.utility, 'utility', false, true),
      utilityByType,
      utilityFailedByType,
      utilityFailed,
    };
    counts.total = counts.kills + counts.deaths + counts.bomb_plants + counts.utility;

    return {
      mapKey,
      mapLabel: info?.label || String(rawMapName || mapKey || 'Unknown'),
      mapCode: info?.code || 'MAP',
      supported: Boolean(mapKey),
      isMultiLevel: Boolean(info?.multiLevel),
      matchCount: Math.max(0, Math.round(Number(matchCount) || 0)),
      dataSource,
      focusScope,
      focusPlayerName,
      canSwitchScope,
      points: {
        kills: points.kills || [],
        deaths: points.deaths || [],
        bomb_plants: points.bomb_plants || [],
        utility: points.utility || [],
      },
      zonesSummary,
      counts,
    };
  }

  function aggregateMultiMatchRadarData(entries, mapName) {
    const mapKey = normalizeMapKey(mapName);
    const list = Array.isArray(entries) ? entries : [];
    const mergedKills = [];
    const mergedDeaths = [];
    const mergedPlants = [];
    const mergedUtility = [];
    let loadedMatches = 0;

    for (const entry of list) {
      if (!entry) continue;
      const ds = (entry.points && entry.counts)
        ? entry
        : extractMatchRadarPoints({
            overview: entry.overview || null,
            deep: entry.deep || null,
            mapName: mapKey || entry.mapName,
            focusSteamId: entry.focusSteamId,
            focusPlayerName: entry.focusPlayerName,
            focusStats: entry.focusStats,
            focusScope: entry.focusScope || 'player',
          });
      if (!ds) continue;
      if (ds.counts.total > 0 || ds.dataSource !== 'none') loadedMatches += 1;
      mergedKills.push(...(ds.points.kills || []));
      mergedDeaths.push(...(ds.points.deaths || []));
      mergedPlants.push(...(ds.points.bomb_plants || []));
      mergedUtility.push(...(ds.points.utility || []));
    }

    return buildRadarDataset({
      mapKey,
      rawMapName: mapName,
      points: {
        kills: quantizePointList(mapKey, mergedKills, Infinity),
        deaths: quantizePointList(mapKey, mergedDeaths, Infinity),
        bomb_plants: quantizePointList(mapKey, mergedPlants, Infinity, { isBombPlant: true }),
        utility: quantizePointList(mapKey, mergedUtility, Infinity, { isUtility: true }),
      },
      dataSource: loadedMatches > 0 ? 'multi_match' : 'none',
      focusScope: 'player',
      canSwitchScope: false,
      matchCount: loadedMatches || list.length,
    });
  }

  function getLocale() {
    if (globalRef?.CS2I18n && typeof globalRef.CS2I18n.getLocale === 'function') {
      return globalRef.CS2I18n.getLocale() === 'en' ? 'en' : 'fa';
    }
    return 'fa';
  }

  function defaultLabels() {
    const tFn = globalRef?.CS2I18n && typeof globalRef.CS2I18n.t === 'function'
      ? (k, vars, fb) => globalRef.CS2I18n.t(k, vars, fb)
      : (_k, _v, fb) => fb;
    return {
      title: tFn('radar.title', null, '2D Tactical Radar'),
      subtitleSingle: tFn('radar.subtitleSingle', null, 'Kills, deaths, bomb plants & callout zones'),
      subtitleMulti: tFn('radar.subtitleMulti', null, 'Multi-match heatmap across personal demos'),
      layerKills: tFn('radar.layerKills', null, 'Kills'),
      layerDeaths: tFn('radar.layerDeaths', null, 'Deaths'),
      layerPlants: tFn('radar.layerPlants', null, 'Bomb Plant'),
      layerUtility: tFn('radar.layerUtility', null, 'Utility'),
      utilSmoke: tFn('radar.utilSmoke', null, 'Smoke'),
      utilFlash: tFn('radar.utilFlash', null, 'Flash'),
      utilMolotov: tFn('radar.utilMolotov', null, 'Molotov / Inc'),
      utilHe: tFn('radar.utilHe', null, 'HE'),
      utilDecoy: tFn('radar.utilDecoy', null, 'Decoy'),
      utilFailed: tFn('radar.utilFailed', null, 'Failed (×)'),
      utilEffective: tFn('radar.utilEffective', null, 'Effective'),
      utilReasonMidair: tFn('radar.utilReasonMidair', null, 'Popped in mid-air (no fire)'),
      utilReasonZeroDmg: tFn('radar.utilReasonZeroDmg', null, '0 enemy damage'),
      utilReasonZeroBlind: tFn('radar.utilReasonZeroBlind', null, '0 enemies blinded'),
      deckAll: tFn('radar.deckAll', null, 'All Levels'),
      deckUpper: tFn('radar.deckUpper', null, 'Upper Deck'),
      deckLower: tFn('radar.deckLower', null, 'Lower Deck'),
      scopePlayer: tFn('radar.scopePlayer', null, 'Focused Player'),
      scopeMatch: tFn('radar.scopeMatch', null, 'All Players'),
      calloutTitle: tFn('radar.calloutTitle', null, 'Callout Inspector'),
      calloutEmptyHint: tFn('radar.calloutEmptyHint', null, 'Hover or tap any map callout zone to inspect kills, deaths, and plants there.'),
      topZonesTitle: tFn('radar.topZonesTitle', null, 'Active Callouts'),
      clearZoneBtn: tFn('radar.clearZoneBtn', null, 'Show all zones'),
      legendTitle: tFn('radar.legendTitle', null, 'Layer Key'),
      kdLabel: tFn('radar.kdLabel', null, 'Zone K/D'),
      eventsCount: tFn('radar.eventsCount', null, 'Events'),
      noEvents: tFn('radar.noEvents', null, 'No mapped radar events in active layers.'),
      unsupportedMap: tFn('radar.unsupportedMap', null, 'Radar blueprint is currently available for the 9 main competitive CS2 maps.'),
      svgAria: tFn('radar.svgAria', null, 'Interactive 2D CS2 tactical radar map'),
      deckAria: tFn('radar.deckAria', null, 'Map deck level'),
      layersAria: tFn('radar.layersAria', null, 'Radar tactical layers'),
      askZoneBtn: tFn('radar.askZoneBtn', null, 'Ask Coach about {zone}'),
      askZoneDeathsBtn: tFn('radar.askZoneDeathsBtn', null, 'Why am I dying in {zone}? ({n})'),
      askZoneRowBtn: tFn('radar.askZoneRowBtn', null, 'Coach'),
      askZoneRowAria: tFn('radar.askZoneRowAria', null, 'Ask AI Coach about {zone}'),
    };
  }

  function formatLabelTpl(tpl, vars = {}) {
    let out = String(tpl || '');
    for (const [k, v] of Object.entries(vars || {})) {
      out = out.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v ?? ''));
    }
    return out;
  }

  function buildRadarCoachQuery(dataset, viewState = {}, opts = {}) {
    const zoneName = String(opts.zoneName || viewState?.selectedZone || viewState?.hoveredZone || '').trim();
    if (!zoneName) return null;

    const locale = opts.locale === 'en'
      ? 'en'
      : opts.locale === 'fa'
        ? 'fa'
        : (globalRef?.CS2I18n && typeof globalRef.CS2I18n.getLocale === 'function' && globalRef.CS2I18n.getLocale() === 'en' ? 'en' : 'fa');

    const layers = {
      kills: viewState?.layers?.kills !== false,
      deaths: viewState?.layers?.deaths !== false,
      bomb_plants: viewState?.layers?.bomb_plants !== false,
      utility: Boolean(viewState?.layers?.utility),
    };
    const activeLayers = Object.entries(layers)
      .filter(([, on]) => on)
      .map(([k]) => k);

    const deckLevel = dataset?.isMultiLevel && ['upper', 'lower'].includes(viewState?.levelFilter)
      ? viewState.levelFilter
      : 'all';
    const focusScope = dataset?.focusScope === 'match' ? 'match' : 'player';
    const rawFocus = String(opts.eventFocus || viewState?.selectedEventType || 'all').trim();
    const eventFocus = ['deaths', 'kills', 'bomb_plants', 'utility'].includes(rawFocus) ? rawFocus : 'all';

    const zsRaw = dataset?.zonesSummary?.[zoneName] || {};
    const zoneStats = {
      kills: Math.max(0, Math.round(Number(zsRaw.kills) || 0)),
      deaths: Math.max(0, Math.round(Number(zsRaw.deaths) || 0)),
      bomb_plants: Math.max(0, Math.round(Number(zsRaw.bomb_plants) || 0)),
      utility: Math.max(0, Math.round(Number(zsRaw.utility) || 0)),
      total: Math.max(0, Math.round(Number(zsRaw.total) || 0)),
      kd: null,
    };
    if (zoneStats.deaths > 0) {
      zoneStats.kd = Number((zoneStats.kills / zoneStats.deaths).toFixed(2));
    } else if (zoneStats.kills > 0) {
      zoneStats.kd = Number(zoneStats.kills.toFixed(2));
    }

    const mode = opts.mode === 'multi' ? 'multi' : 'single';
    const matchCount = Math.max(0, Math.round(Number(dataset?.matchCount) || 0));
    const mapLabel = String(dataset?.mapLabel || dataset?.mapKey || 'Map').trim();

    const radarFocus = {
      mode,
      mapKey: String(dataset?.mapKey || ''),
      mapName: mapLabel,
      areaCallout: zoneName,
      deckLevel,
      focusScope,
      activeLayers,
      eventFocus,
      matchCount,
      zoneStats,
    };

    if (locale === 'en') {
      const layerNames = { kills: 'Kills', deaths: 'Deaths', bomb_plants: 'Bomb Plants', utility: 'Utility' };
      const layersDesc = activeLayers.length ? activeLayers.map((k) => layerNames[k] || k).join(', ') : 'none';
      const deckSuffix = deckLevel !== 'all' ? ` · deck=${deckLevel}` : '';
      const modeDesc = mode === 'multi' ? `multi-match radar (${matchCount} matches)` : 'match radar';
      const scopeLabel = focusScope === 'match' ? 'All Players' : 'Focused Player';
      const statsDesc = `K=${zoneStats.kills}, D=${zoneStats.deaths}, Plants=${zoneStats.bomb_plants}, Util=${zoneStats.utility}`;

      let displayText = `Analyze ${zoneName} on ${mapLabel}`;
      let prompt = '';
      if (eventFocus === 'deaths') {
        displayText = zoneStats.deaths > 0
          ? `Why am I dying in ${zoneName} on ${mapLabel}? (${zoneStats.deaths} deaths · ${zoneStats.kills} kills)`
          : `Analyze death risk & positioning in ${zoneName} on ${mapLabel}`;
        prompt = `Analyze my death hotspots in "${zoneName}" on ${mapLabel} (${modeDesc}${deckSuffix} | scope=${scopeLabel} | layers: ${layersDesc} | zone stats: ${statsDesc}). Why am I dying here and what positioning, peeks, or utility changes should I apply in ${zoneName}?`;
      } else if (eventFocus === 'kills') {
        displayText = `Analyze kills & duels in ${zoneName} on ${mapLabel}`;
        prompt = `Analyze my engagements and kills in "${zoneName}" on ${mapLabel} (${modeDesc}${deckSuffix} | scope=${scopeLabel} | layers: ${layersDesc} | zone stats: ${statsDesc}). What angles and timings work best here and how can I convert more advantages?`;
      } else if (eventFocus === 'bomb_plants') {
        displayText = `Analyze bomb plants & post-plant in ${zoneName} on ${mapLabel}`;
        prompt = `Analyze bomb plants and post-plant setups in "${zoneName}" on ${mapLabel} (${modeDesc}${deckSuffix} | scope=${scopeLabel} | layers: ${layersDesc} | zone stats: ${statsDesc}). Are my plant spots and after-plant positions optimal?`;
      } else if (eventFocus === 'utility') {
        displayText = `Analyze utility usage in ${zoneName} on ${mapLabel}`;
        prompt = `Analyze utility usage around "${zoneName}" on ${mapLabel} (${modeDesc}${deckSuffix} | scope=${scopeLabel} | layers: ${layersDesc} | zone stats: ${statsDesc}). Which smokes, flashes, or molotovs should I adjust here?`;
      } else {
        prompt = `Analyze my tactical impact in "${zoneName}" on ${mapLabel} (${modeDesc}${deckSuffix} | scope=${scopeLabel} | layers: ${layersDesc} | zone stats: ${statsDesc}). What stands out in this callout and what specific adjustment should I make?`;
      }
      return { prompt: prompt.slice(0, 880), displayText, radarFocus };
    }

    const layerNamesFa = { kills: 'کیل', deaths: 'مرگ', bomb_plants: 'پلنت بمب', utility: 'یوتیلیتی' };
    const layersDescFa = activeLayers.length ? activeLayers.map((k) => layerNamesFa[k] || k).join('، ') : 'هیچ‌کدام';
    const deckSuffixFa = deckLevel === 'upper' ? ' · طبقهٔ بالا' : deckLevel === 'lower' ? ' · طبقهٔ پایین' : '';
    const modeDescFa = mode === 'multi' ? `رادار چندمسابقه‌ای (${matchCount} بازی)` : 'رادار مچ';
    const scopeLabelFa = focusScope === 'match' ? 'کل مسابقه' : 'بازیکن منتخب';
    const statsDescFa = `کیل=${zoneStats.kills}، مرگ=${zoneStats.deaths}، پلنت=${zoneStats.bomb_plants}، یوتیلیتی=${zoneStats.utility}`;

    let displayText = `تحلیل زون ${zoneName} روی مپ ${mapLabel}`;
    let prompt = '';
    if (eventFocus === 'deaths') {
      displayText = zoneStats.deaths > 0
        ? `چرا در ${zoneName} روی مپ ${mapLabel} می‌میرم؟ (${zoneStats.deaths} مرگ · ${zoneStats.kills} کیل)`
        : `بررسی نقاط مرگ و جای‌گیری در ${zoneName} روی مپ ${mapLabel}`;
      prompt = `نقاط داغ مرگ من را در زون «${zoneName}» روی مپ ${mapLabel} تحلیل کن (${modeDescFa}${deckSuffixFa} | دامنه: ${scopeLabelFa} | لایه‌ها: ${layersDescFa} | آمار زون: ${statsDescFa}). چرا در این موقعیت آسیب می‌بینم و برای بهبود جای‌گیری، دوئل یا یوتیلیتی در ${zoneName} چه تغییری بدهم؟`;
    } else if (eventFocus === 'kills') {
      displayText = `تحلیل کیل‌ها و دوئل‌های ${zoneName} روی مپ ${mapLabel}`;
      prompt = `کیل‌ها و درگیری‌های من را در زون «${zoneName}» روی مپ ${mapLabel} تحلیل کن (${modeDescFa}${deckSuffixFa} | دامنه: ${scopeLabelFa} | لایه‌ها: ${layersDescFa} | آمار زون: ${statsDescFa}). چه انجل‌ها و تایمینگ‌هایی اینجا بهتر جواب می‌دهند؟`;
    } else if (eventFocus === 'bomb_plants') {
      displayText = `تحلیل پلنت بمب و پست‌پلنت در ${zoneName} (${mapLabel})`;
      prompt = `وضعیت پلنت بمب و پست‌پلنت را در زون «${zoneName}» روی مپ ${mapLabel} تحلیل کن (${modeDescFa}${deckSuffixFa} | دامنه: ${scopeLabelFa} | لایه‌ها: ${layersDescFa} | آمار زون: ${statsDescFa}). جای پلنت و پوزیشن پس از پلنت چطور قابل بهبود است؟`;
    } else if (eventFocus === 'utility') {
      displayText = `تحلیل یوتیلیتی در ${zoneName} روی مپ ${mapLabel}`;
      prompt = `استفاده از یوتیلیتی را در زون «${zoneName}» روی مپ ${mapLabel} تحلیل کن (${modeDescFa}${deckSuffixFa} | دامنه: ${scopeLabelFa} | لایه‌ها: ${layersDescFa} | آمار زون: ${statsDescFa}). چه اسموک، فلش یا مولوتفی را باید اینجا اصلاح کنم؟`;
    } else {
      prompt = `عملکرد و تاکتیک من را در زون «${zoneName}» روی مپ ${mapLabel} تحلیل کن (${modeDescFa}${deckSuffixFa} | دامنه: ${scopeLabelFa} | لایه‌ها: ${layersDescFa} | آمار زون: ${statsDescFa}). مهم‌ترین نکته مثبت یا ضعف در همین زون چیست و چه تغییری بدهم؟`;
    }
    return { prompt: prompt.slice(0, 880), displayText, radarFocus };
  }

  function formatRadarLabelShort(name) {
    const s = String(name || '');
    if (s === 'Upper Tunnels') return 'U. Tunnels';
    if (s === 'Lower Tunnels') return 'L. Tunnels';
    if (s === 'Lower B Stairs') return 'L. B Stairs';
    if (s === 'B Apartments') return 'B Apts';
    if (s === 'Control Room') return 'Control';
    if (s === 'Ticket Booth') return 'Ticket';
    if (s === 'Outside Long') return 'Out. Long';
    return s;
  }

  function resolveUtilityViewFilter(viewState) {
    const raw = viewState?.utilitySubtypes && typeof viewState.utilitySubtypes === 'object'
      ? viewState.utilitySubtypes
      : {};
    return {
      subtypes: {
        smokegrenade: raw.smokegrenade !== false,
        flashbang: raw.flashbang !== false,
        molotov_inc: raw.molotov_inc !== false,
        hegrenade: raw.hegrenade !== false,
        decoy: raw.decoy !== false,
        other: raw.other !== false,
      },
      failedOnly: Boolean(viewState?.utilityFailedOnly),
    };
  }

  function formatUtilitySubtypeLabel(sub, isFa = getLocale() === 'fa') {
    const L = defaultLabels();
    if (sub === 'smokegrenade') return isFa ? L.utilSmoke : 'Smoke';
    if (sub === 'flashbang') return isFa ? L.utilFlash : 'Flash';
    if (sub === 'molotov_inc') return isFa ? L.utilMolotov : 'Molotov / Inc';
    if (sub === 'hegrenade') return isFa ? L.utilHe : 'HE Grenade';
    if (sub === 'decoy') return isFa ? L.utilDecoy : 'Decoy';
    return L.layerUtility;
  }

  function describeUtilityFailureReason(pt, L) {
    const sub = normalizeUtilitySubtype(pt?.utility_subtype || pt?.utility_type);
    if (sub === 'molotov_inc') {
      if (pt?.popped_midair) return L.utilReasonMidair;
      return L.utilReasonZeroDmg;
    }
    if (sub === 'flashbang') return L.utilReasonZeroBlind;
    if (sub === 'hegrenade') return L.utilReasonZeroDmg;
    return L.utilFailed;
  }

  function renderRadarMarkersSvg(points, type, levelFilter, activeZone, selectedEvent = null, viewState = null) {
    const utilFilter = type === 'utility' ? resolveUtilityViewFilter(viewState) : null;
    const L = defaultLabels();
    const isFa = getLocale() === 'fa';
    const indexed = (points || [])
      .map((pt, rawIdx) => ({ pt, rawIdx }))
      .filter(({ pt }) => {
        if (levelFilter === 'upper' && pt.level === 'lower') return false;
        if (levelFilter === 'lower' && pt.level === 'upper') return false;
        if (type === 'utility' && utilFilter) {
          const sub = normalizeUtilitySubtype(pt.utility_subtype || pt.utility_type);
          if (utilFilter.subtypes[sub] === false) return false;
          const isFailed = Boolean(pt.failed || (Number(pt.failed_count) > 0 && Number(pt.failed_count) >= Math.max(1, Number(pt.count) || 1)));
          if (utilFilter.failedOnly && !isFailed) return false;
        }
        return true;
      });

    return indexed.map(({ pt, rawIdx }) => {
      const x = Number(pt.radar_x);
      const y = Number(pt.radar_y);
      const w = Math.max(1, Number(pt.count) || 1);
      const rBase = type === 'bomb_plants' ? 14 : type === 'utility' ? 11.5 : 12;
      const radius = Math.min(28, rBase + Math.sqrt(w - 1) * 4.5);
      const callout = pt.area_callout || '';
      const isSelected = Boolean(selectedEvent && selectedEvent.type === type && selectedEvent.idx === rawIdx);
      const dimmed = !isSelected && ((selectedEvent && selectedEvent.type) || (activeZone && callout && activeZone !== callout));
      const opacity = isSelected ? '1' : dimmed ? '0.32' : '0.94';
      const selRing = isSelected
        ? `<circle class="cs2-rm-pt-ring" cx="${x}" cy="${y}" r="${(radius + 11).toFixed(1)}" fill="none" stroke="#ffffff" stroke-width="3" stroke-dasharray="5 3"></circle>`
        : '';

      const utilSub = type === 'utility' ? normalizeUtilitySubtype(pt.utility_subtype || pt.utility_type) : null;
      const utilStyle = utilSub ? (UTILITY_SUBTYPE_STYLE[utilSub] || UTILITY_SUBTYPE_STYLE.other) : null;
      const isUtilFailed = type === 'utility'
        ? Boolean(pt.failed || (Number(pt.failed_count) > 0 && Number(pt.failed_count) >= w))
        : false;

      const titleParts = [
        type === 'kills'
          ? 'Kill'
          : type === 'deaths'
            ? 'Death'
            : type === 'bomb_plants'
              ? 'Bomb Plant'
              : `${formatUtilitySubtypeLabel(utilSub, isFa)}${isUtilFailed ? ` (${L.utilFailed} — ${describeUtilityFailureReason(pt, L)})` : ''}`,
        callout ? `@ ${callout}` : '',
        pt.level ? `(${pt.level})` : '',
        w > 1 ? `×${w}` : '',
        pt.round_number ? `R${pt.round_number}` : '',
      ].filter(Boolean).join(' ');

      const hitR = Math.max(16, radius + 9).toFixed(1);
      if (type === 'kills') {
        return `<g class="cs2-rm-pt is-kill${isSelected ? ' is-selected' : ''}" data-callout="${escHtml(callout)}" data-pt-type="kills" data-pt-idx="${rawIdx}" opacity="${opacity}">
          <title>${escHtml(titleParts)}</title>
          <circle cx="${x}" cy="${y}" r="${hitR}" fill="rgba(0,0,0,0.001)" class="cs2-rm-hit"></circle>
          ${selRing}
          <circle cx="${x}" cy="${y}" r="${(radius + 6).toFixed(1)}" fill="rgba(200,243,107,0.16)"></circle>
          <circle cx="${x}" cy="${y}" r="${radius.toFixed(1)}" fill="rgba(200,243,107,0.88)" stroke="#091007" stroke-width="2.5"></circle>
          ${w > 1 ? `<text x="${x}" y="${y + 4}" text-anchor="middle" font-size="11" font-weight="900" fill="#091007">${w}</text>` : ''}
        </g>`;
      }
      if (type === 'deaths') {
        const arm = Math.max(6, radius * 0.62);
        return `<g class="cs2-rm-pt is-death${isSelected ? ' is-selected' : ''}" data-callout="${escHtml(callout)}" data-pt-type="deaths" data-pt-idx="${rawIdx}" opacity="${opacity}">
          <title>${escHtml(titleParts)}</title>
          <circle cx="${x}" cy="${y}" r="${hitR}" fill="rgba(0,0,0,0.001)" class="cs2-rm-hit"></circle>
          ${selRing}
          <circle cx="${x}" cy="${y}" r="${(radius + 5).toFixed(1)}" fill="rgba(255,98,105,0.16)"></circle>
          <circle cx="${x}" cy="${y}" r="${radius.toFixed(1)}" fill="rgba(220,38,38,0.84)" stroke="#160708" stroke-width="2.4"></circle>
          <line x1="${(x - arm).toFixed(1)}" y1="${(y - arm).toFixed(1)}" x2="${(x + arm).toFixed(1)}" y2="${(y + arm).toFixed(1)}" stroke="#fff5f5" stroke-width="2.6" stroke-linecap="round"></line>
          <line x1="${(x + arm).toFixed(1)}" y1="${(y - arm).toFixed(1)}" x2="${(x - arm).toFixed(1)}" y2="${(y + arm).toFixed(1)}" stroke="#fff5f5" stroke-width="2.6" stroke-linecap="round"></line>
          ${w > 1 ? `<text x="${(x + radius + 3).toFixed(1)}" y="${(y - radius + 4).toFixed(1)}" font-size="11" font-weight="900" fill="#ffb4b8" stroke="#090d11" stroke-width="3" paint-order="stroke">${w}</text>` : ''}
        </g>`;
      }
      if (type === 'bomb_plants') {
        const d = Math.max(10, radius * 0.95);
        const pts = `${x},${(y - d).toFixed(1)} ${(x + d).toFixed(1)},${y} ${x},${(y + d).toFixed(1)} ${(x - d).toFixed(1)},${y}`;
        return `<g class="cs2-rm-pt is-plant${isSelected ? ' is-selected' : ''}" data-callout="${escHtml(callout)}" data-pt-type="bomb_plants" data-pt-idx="${rawIdx}" opacity="${opacity}">
          <title>${escHtml(titleParts)}</title>
          <circle cx="${x}" cy="${y}" r="${hitR}" fill="rgba(0,0,0,0.001)" class="cs2-rm-hit"></circle>
          ${selRing}
          <polygon points="${pts}" fill="rgba(251,191,36,0.92)" stroke="#1b1203" stroke-width="2.6"></polygon>
          ${w > 1 ? `<text x="${x}" y="${y + 4}" text-anchor="middle" font-size="10.5" font-weight="900" fill="#1b1203">${w}</text>` : ''}
        </g>`;
      }
      // utility (typed + optional failed × marker)
      const strokeCol = utilStyle?.stroke || '#38bdf8';
      const fillCol = isUtilFailed ? 'rgba(239, 68, 68, 0.22)' : (utilStyle?.fill || 'rgba(56,189,248,0.22)');
      const textCol = utilStyle?.text || '#bae6fd';
      const arm = Math.max(5.2, radius * 0.52);
      const centerMark = isUtilFailed
        ? `<line x1="${(x - arm).toFixed(1)}" y1="${(y - arm).toFixed(1)}" x2="${(x + arm).toFixed(1)}" y2="${(y + arm).toFixed(1)}" stroke="#ff6b72" stroke-width="2.5" stroke-linecap="round"></line>
           <line x1="${(x + arm).toFixed(1)}" y1="${(y - arm).toFixed(1)}" x2="${(x - arm).toFixed(1)}" y2="${(y + arm).toFixed(1)}" stroke="#ff6b72" stroke-width="2.5" stroke-linecap="round"></line>
           ${w > 1 ? `<text x="${(x + radius + 3).toFixed(1)}" y="${(y - radius + 4).toFixed(1)}" font-size="10.5" font-weight="900" fill="${textCol}" stroke="#090d11" stroke-width="3" paint-order="stroke">${w}</text>` : ''}`
        : `<text x="${x}" y="${y + 3.5}" text-anchor="middle" font-size="${w > 1 ? '10' : '8.5'}" font-weight="900" fill="${textCol}">${w > 1 ? w : (utilStyle?.short || 'U')}</text>`;
      return `<g class="cs2-rm-pt is-utility is-util-${escHtml(utilSub)}${isUtilFailed ? ' is-util-failed' : ''}${isSelected ? ' is-selected' : ''}" data-callout="${escHtml(callout)}" data-pt-type="utility" data-pt-idx="${rawIdx}" data-util-subtype="${escHtml(utilSub)}" data-util-failed="${isUtilFailed ? '1' : '0'}" opacity="${opacity}">
        <title>${escHtml(titleParts)}</title>
        <circle cx="${x}" cy="${y}" r="${hitR}" fill="rgba(0,0,0,0.001)" class="cs2-rm-hit"></circle>
        ${selRing}
        <circle cx="${x}" cy="${y}" r="${radius.toFixed(1)}" fill="${fillCol}" stroke="${strokeCol}" stroke-width="2.6" stroke-dasharray="4 2"></circle>
        ${centerMark}
      </g>`;
    }).join('');
  }

  function renderRadarSvgMarkup(dataset, viewState = {}, renderOpts = {}) {
    const L = defaultLabels();
    if (!dataset || !dataset.supported || !dataset.mapKey) {
      return `<div class="cs2-radar-unsupported">${escHtml(L.unsupportedMap)}</div>`;
    }
    const levelFilter = dataset.isMultiLevel && ['upper', 'lower', 'all'].includes(viewState.levelFilter)
      ? viewState.levelFilter
      : 'all';
    const layers = {
      kills: viewState.layers?.kills !== false,
      deaths: viewState.layers?.deaths !== false,
      bomb_plants: viewState.layers?.bomb_plants !== false,
      utility: Boolean(viewState.layers?.utility),
    };
    const quality = renderOpts.quality === 'hd' ? 'hd' : 'preview';
    const selectedEvent = renderOpts.selectedEvent || null;
    const activeZone = String(viewState.selectedZone || viewState.hoveredZone || '').trim();
    const zones = resolveZoneRectsForMap(dataset.mapKey, levelFilter);
    const zSummary = dataset.zonesSummary || {};
    const radarImgUrl = getRadarImageUrl(dataset.mapKey, levelFilter, quality);
    const hasRadarImg = Boolean(radarImgUrl);

    const gridLines = [];
    if (!hasRadarImg) {
      for (let g = 128; g < RADAR_CANVAS_SIZE; g += 128) {
        gridLines.push(`<line x1="${g}" y1="0" x2="${g}" y2="1024" stroke="rgba(148,163,184,0.08)" stroke-width="1"></line>`);
        gridLines.push(`<line x1="0" y1="${g}" x2="1024" y2="${g}" stroke="rgba(148,163,184,0.08)" stroke-width="1"></line>`);
      }
    }

    const zoneNodes = zones.map((z) => {
      const zs = zSummary[z.name] || { kills: 0, deaths: 0, bomb_plants: 0, utility: 0, total: 0 };
      const isSelected = activeZone && activeZone === z.name;
      const heatAlpha = zs.total > 0 ? Math.min(hasRadarImg ? 0.24 : 0.32, 0.05 + zs.total * 0.025) : 0;
      const baseFill = isSelected
        ? 'rgba(200, 243, 107, 0.24)'
        : hasRadarImg
          ? z.isSite
            ? 'rgba(148, 163, 184, 0.001)'
            : heatAlpha > 0
              ? `rgba(200, 243, 107, ${heatAlpha.toFixed(2)})`
              : 'rgba(148, 163, 184, 0.001)'
          : z.isSite
            ? 'rgba(251, 191, 36, 0.09)'
            : z.isSpawn
              ? 'rgba(56, 189, 248, 0.07)'
              : heatAlpha > 0
                ? `rgba(200, 243, 107, ${heatAlpha.toFixed(2)})`
                : 'rgba(148, 163, 184, 0.045)';
      const strokeCol = isSelected
        ? '#c8f36b'
        : hasRadarImg
          ? 'rgba(255, 255, 255, 0)'
          : z.isSite
            ? 'rgba(251, 191, 36, 0.58)'
            : zs.total > 0
              ? 'rgba(148, 193, 122, 0.44)'
              : 'rgba(148, 163, 184, 0.25)';
      const strokeWidth = isSelected ? 3.4 : z.isSite ? 1.8 : 1.2;
      const fontSize = z.rw < 95 ? 12 : z.rw < 135 ? 14 : 15;
      const labelY = Math.min(1002, Math.max(22, z.cy + 5));
      const textFill = isSelected
        ? '#ecfccb'
        : hasRadarImg
          ? 'rgba(241, 245, 249, 0.88)'
          : '#b6c5d3';
      const labelStroke = hasRadarImg
        ? 'stroke="rgba(7, 12, 17, 0.9)" stroke-width="4" stroke-linejoin="round" paint-order="stroke fill"'
        : '';
      // On real radar PNGs, bomb sites show ONLY a single 'A' or 'B' centered inside the map's red outline box (rendered below).
      const zoneLabelMarkup = (hasRadarImg && z.isSite)
        ? ''
        : `<text x="${z.cx}" y="${labelY}" text-anchor="middle" direction="ltr" unicode-bidi="isolate" font-size="${fontSize}" font-weight="${isSelected || z.isSite ? '800' : '700'}" fill="${textFill}" ${labelStroke} style="pointer-events:none;user-select:none">${escHtml(z.isSite ? (z.name === 'A Site' ? 'A' : 'B') : formatRadarLabelShort(z.name))}</text>`;
      return `<g class="cs2-radar-zone ${isSelected ? 'is-selected' : ''}" data-zone-name="${escHtml(z.name)}" tabindex="0" role="button" aria-label="${escHtml(z.name)}">
        <title>${escHtml(`${z.name} — K:${zs.kills} D:${zs.deaths} P:${zs.bomb_plants}`)}</title>
        <rect x="${z.rx}" y="${z.ry}" width="${z.rw}" height="${z.rh}" rx="12" fill="${baseFill}" stroke="${strokeCol}" stroke-width="${strokeWidth}" ${z.deck === 'lower' && !hasRadarImg ? 'stroke-dasharray="8 4"' : ''}></rect>
        ${zoneLabelMarkup}
      </g>`;
    }).join('');

    // Match the displayed radar PNG deck (levelFilter 'all' shows upper deck PNG on multi-level maps).
    const displayedDeck = levelFilter === 'lower' ? 'lower' : 'upper';
    const siteLabelsSvg = hasRadarImg
      ? (MAP_BOMB_SITE_LABELS[dataset.mapKey] || [])
        .filter((sl) => sl.deck === 'shared' || sl.deck === displayedDeck)
        .map((sl) => {
          const isSelected = activeZone && activeZone === sl.zone;
          return `<text class="cs2-radar-site-letter${isSelected ? ' is-selected' : ''}" x="${sl.cx}" y="${sl.cy + 10}" text-anchor="middle" direction="ltr" unicode-bidi="isolate" font-size="30" font-weight="900" fill="${isSelected ? '#ecfccb' : '#ffffff'}" stroke="rgba(7, 12, 17, 0.92)" stroke-width="5.5" stroke-linejoin="round" paint-order="stroke fill" style="pointer-events:none;user-select:none;direction:ltr">${escHtml(sl.label)}</text>`;
        })
        .join('')
      : '';

    const utilitySvg = layers.utility ? renderRadarMarkersSvg(dataset.points.utility, 'utility', levelFilter, activeZone, selectedEvent, viewState) : '';
    const plantsSvg = layers.bomb_plants ? renderRadarMarkersSvg(dataset.points.bomb_plants, 'bomb_plants', levelFilter, activeZone, selectedEvent, viewState) : '';
    const deathsSvg = layers.deaths ? renderRadarMarkersSvg(dataset.points.deaths, 'deaths', levelFilter, activeZone, selectedEvent, viewState) : '';
    const killsSvg = layers.kills ? renderRadarMarkersSvg(dataset.points.kills, 'kills', levelFilter, activeZone, selectedEvent, viewState) : '';
    const vectorSvg = renderRadarVectorOverlaySvg(selectedEvent, getLocale() === 'fa');

    return `<svg class="cs2-radar-svg" dir="ltr" viewBox="0 0 1024 1024" role="img" aria-label="${escHtml(`${L.svgAria}: ${dataset.mapLabel}`)}">
      <defs>
        <radialGradient id="cs2RadarBgGrad" cx="50%" cy="50%" r="72%">
          <stop offset="0%" stop-color="#141e27"></stop>
          <stop offset="100%" stop-color="#0a0f15"></stop>
        </radialGradient>
        <clipPath id="cs2RadarClip">
          <rect x="0" y="0" width="1024" height="1024" rx="24"></rect>
        </clipPath>
      </defs>
      <rect x="0" y="0" width="1024" height="1024" rx="24" fill="url(#cs2RadarBgGrad)"></rect>
      ${hasRadarImg ? `<g clip-path="url(#cs2RadarClip)"><image href="${escHtml(radarImgUrl)}" x="0" y="0" width="1024" height="1024" preserveAspectRatio="none" class="cs2-radar-map-img"></image></g>` : `<g class="cs2-radar-grid" aria-hidden="true">${gridLines.join('')}</g>`}
      <rect x="6" y="6" width="1012" height="1012" rx="20" fill="none" stroke="rgba(148,163,184,0.22)" stroke-width="2"></rect>
      <text x="28" y="48" text-anchor="start" direction="ltr" unicode-bidi="isolate" font-size="22" font-weight="900" fill="rgba(200,243,107,0.88)" stroke="rgba(7,12,17,0.9)" stroke-width="4" paint-order="stroke fill" style="letter-spacing:2px;pointer-events:none;direction:ltr;unicode-bidi:isolate">${escHtml(dataset.mapCode)}</text>
      ${dataset.isMultiLevel ? `<text x="996" y="48" text-anchor="end" direction="ltr" unicode-bidi="isolate" font-size="16" font-weight="800" fill="rgba(226,232,240,0.88)" stroke="rgba(7,12,17,0.9)" stroke-width="4" paint-order="stroke fill" style="pointer-events:none;direction:ltr;unicode-bidi:isolate">${escHtml(levelFilter.toUpperCase())}</text>` : ''}
      <g class="cs2-radar-zones">${zoneNodes}</g>
      <g class="cs2-radar-site-labels" aria-hidden="true">${siteLabelsSvg}</g>
      <g class="cs2-radar-layer-utility">${utilitySvg}</g>
      <g class="cs2-radar-layer-bomb">${plantsSvg}</g>
      <g class="cs2-radar-layer-deaths">${deathsSvg}</g>
      <g class="cs2-radar-layer-kills">${killsSvg}</g>
      <g class="cs2-radar-layer-vector" aria-hidden="true" style="pointer-events:none">${vectorSvg}</g>
    </svg>`;
  }

  const CLUSTER_VECTOR_PALETTE = Object.freeze({
    kills: ['#c8f36b', '#4ade80', '#38bdf8', '#facc15', '#a78bfa', '#2dd4bf'],
    deaths: ['#ff6b72', '#fb923c', '#f472b6', '#fbbf24', '#e879f9', '#f87171'],
    utility: ['#38bdf8', '#facc15', '#fb923c', '#a78bfa', '#4ade80', '#f472b6'],
  });

  function renderRadarVectorOverlaySvg(selectedEvent, isFa = false) {
    if (!selectedEvent || !selectedEvent.point) return '';
    const pt = selectedEvent.point;
    const type = selectedEvent.type;
    const baseX = toFinite(pt.radar_x);
    const baseY = toFinite(pt.radar_y);
    if (baseX === null || baseY === null) return '';

    const sourceItems = Array.isArray(pt.members) && pt.members.length > 0 ? pt.members : [pt];
    const isCluster = sourceItems.length > 1;
    const palette = CLUSTER_VECTOR_PALETTE[type] || CLUSTER_VECTOR_PALETTE.kills;

    const vectors = [];
    for (let i = 0; i < sourceItems.length; i += 1) {
      const m = sourceItems[i];
      if (!m) continue;
      const x1 = toFinite(m.radar_x) ?? baseX;
      const y1 = toFinite(m.radar_y) ?? baseY;
      let x2 = null;
      let y2 = null;
      let lineColor = palette[i % palette.length];
      let markerStroke = '#ff6b72';
      let markerFill = 'rgba(255, 107, 114, 0.25)';
      let roleLabel = '';
      let isOrigin = false;

      if ((type === 'kills' || type === 'deaths') && toFinite(m.counterpart_x) !== null && toFinite(m.counterpart_y) !== null) {
        x2 = toFinite(m.counterpart_x);
        y2 = toFinite(m.counterpart_y);
        if (type === 'kills') {
          if (!isCluster) lineColor = '#c8f36b';
          markerStroke = isCluster ? lineColor : '#ff6b72';
          markerFill = 'rgba(220, 38, 38, 0.28)';
          roleLabel = isFa ? 'مضروب' : 'Victim';
        } else {
          if (!isCluster) lineColor = '#ff6b72';
          markerStroke = isCluster ? lineColor : '#fb923c';
          markerFill = 'rgba(251, 146, 60, 0.28)';
          roleLabel = isFa ? 'ضارب' : 'Shooter';
        }
      } else if (type === 'utility' && toFinite(m.origin_x) !== null && toFinite(m.origin_y) !== null) {
        x2 = toFinite(m.origin_x);
        y2 = toFinite(m.origin_y);
        const utilSub = normalizeUtilitySubtype(m.utility_subtype || m.utility_type || pt.utility_subtype || pt.utility_type);
        const st = UTILITY_SUBTYPE_STYLE[utilSub] || UTILITY_SUBTYPE_STYLE.other;
        lineColor = isCluster ? palette[i % palette.length] : (st.stroke || '#38bdf8');
        markerStroke = lineColor;
        markerFill = 'rgba(15, 23, 42, 0.82)';
        roleLabel = isFa ? 'پرتاب' : 'Throw';
        isOrigin = true;
      } else {
        continue;
      }

      const pxDist = Math.hypot(x2 - x1, y2 - y1);
      if (pxDist < 2) continue;
      vectors.push({
        idx: i + 1,
        round: m.round_number,
        x1,
        y1,
        x2,
        y2,
        lineColor,
        markerStroke,
        markerFill,
        roleLabel,
        isOrigin,
        distanceM: m.distance_m != null && Number.isFinite(Number(m.distance_m)) ? Number(m.distance_m) : null,
      });
    }

    if (!vectors.length) return '';

    const multi = vectors.length > 1 || isCluster;
    const linesSvg = vectors.map((v) => `
      <line class="cs2-rm-vector-halo" x1="${v.x1}" y1="${v.y1}" x2="${v.x2}" y2="${v.y2}" stroke="rgba(7, 12, 17, 0.84)" stroke-width="${multi ? '5.2' : '6.5'}" stroke-dasharray="10 7" stroke-linecap="round"></line>
      <line class="cs2-rm-vector-line" x1="${v.x1}" y1="${v.y1}" x2="${v.x2}" y2="${v.y2}" stroke="${v.lineColor}" stroke-width="${multi ? '2.5' : '3'}" stroke-dasharray="10 7" stroke-linecap="round"></line>
    `).join('');

    const markersSvg = vectors.map((v) => {
      if (v.isOrigin) {
        return `<circle cx="${v.x2}" cy="${v.y2}" r="${multi ? '9.5' : '11'}" fill="${v.markerFill}" stroke="${v.markerStroke}" stroke-width="2.8"></circle>
          <circle cx="${v.x2}" cy="${v.y2}" r="3.2" fill="${v.markerStroke}"></circle>`;
      }
      if (type === 'kills') {
        return `<circle cx="${v.x2}" cy="${v.y2}" r="${multi ? '11' : '13'}" fill="${v.markerFill}" stroke="${v.markerStroke}" stroke-width="2.8"></circle>
          <line x1="${(v.x2 - 5).toFixed(1)}" y1="${(v.y2 - 5).toFixed(1)}" x2="${(v.x2 + 5).toFixed(1)}" y2="${(v.y2 + 5).toFixed(1)}" stroke="#fff5f5" stroke-width="2.2" stroke-linecap="round"></line>
          <line x1="${(v.x2 + 5).toFixed(1)}" y1="${(v.y2 - 5).toFixed(1)}" x2="${(v.x2 - 5).toFixed(1)}" y2="${(v.y2 + 5).toFixed(1)}" stroke="#fff5f5" stroke-width="2.2" stroke-linecap="round"></line>`;
      }
      return `<circle cx="${v.x2}" cy="${v.y2}" r="${multi ? '11' : '13'}" fill="${v.markerFill}" stroke="${v.markerStroke}" stroke-width="2.8"></circle>
        <circle cx="${v.x2}" cy="${v.y2}" r="4" fill="#fff7ed" stroke="${v.markerStroke}" stroke-width="1.5"></circle>`;
    }).join('');

    const labelsSvg = vectors.map((v) => {
      const labelY = v.y2 > 60 ? v.y2 - 16 : v.y2 + 26;
      const endpointText = multi
        ? `#${v.idx}${v.round ? ` · R${v.round}` : ''}`
        : v.roleLabel;
      const mx = (v.x1 + v.x2) / 2;
      const my = (v.y1 + v.y2) / 2;
      const distLabel = v.distanceM !== null ? `${v.distanceM.toFixed(1)}m` : '';
      const distW = multi ? 48 : 56;
      const distH = multi ? 19 : 22;
      const distBadge = distLabel
        ? `<g class="cs2-rm-vector-dist">
             <rect x="${(mx - distW / 2).toFixed(1)}" y="${(my - distH / 2).toFixed(1)}" width="${distW}" height="${distH}" rx="${Math.round(distH / 2)}" fill="rgba(7, 12, 17, 0.9)" stroke="${v.lineColor}" stroke-width="1.4"></rect>
             <text x="${mx.toFixed(1)}" y="${(my + 3.5).toFixed(1)}" text-anchor="middle" direction="ltr" font-size="${multi ? '10.2' : '11.5'}" font-weight="800" fill="#f8fafc">${escHtml(distLabel)}</text>
           </g>`
        : '';
      return `
        <text class="cs2-rm-vector-label" x="${v.x2}" y="${labelY.toFixed(1)}" text-anchor="middle" direction="${multi ? 'ltr' : (isFa ? 'rtl' : 'ltr')}" font-size="${multi ? '11.5' : '12.5'}" font-weight="800" fill="${multi ? v.lineColor : '#f8fafc'}" stroke="rgba(7, 12, 17, 0.95)" stroke-width="3.8" stroke-linejoin="round" paint-order="stroke fill">${escHtml(endpointText)}</text>
        ${distBadge}`;
    }).join('');

    return `${linesSvg}${markersSvg}${labelsSvg}`;
  }

  function renderZoneInspectorHtml(dataset, viewState = {}, radarId = '') {
    const L = defaultLabels();
    const isFa = getLocale() === 'fa';
    const levelFilter = dataset?.isMultiLevel && ['all', 'upper', 'lower'].includes(viewState.levelFilter)
      ? viewState.levelFilter
      : 'all';
    const activeZone = String(viewState.selectedZone || viewState.hoveredZone || '').trim();
    const zSummary = dataset?.zonesSummary || {};
    const meta = dataset?.mapKey ? MAP_RADAR_META[dataset.mapKey] : null;
    const defZones = dataset?.mapKey ? (MAP_CALLOUT_ZONES[dataset.mapKey] || []) : [];
    const zoneOrder = new Map();
    const zoneDeckMap = new Map();
    defZones.forEach((dz, idx) => {
      zoneOrder.set(dz.name, idx);
      zoneDeckMap.set(dz.name, classifyZoneDeck(meta, dz));
    });

    const isSiteName = (name) => name === 'A Site' || name === 'B Site';
    const shownZones = Object.values(zSummary)
      .filter((z) => {
        if (!dataset?.isMultiLevel || levelFilter === 'all') return true;
        const deck = zoneDeckMap.get(z.name) || 'shared';
        if (levelFilter === 'upper' && deck === 'lower') return false;
        if (levelFilter === 'lower' && deck === 'upper') return false;
        return true;
      })
      .sort((a, b) => {
        const aHas = a.total > 0 ? 1 : 0;
        const bHas = b.total > 0 ? 1 : 0;
        if (aHas !== bHas) return bHas - aHas;
        if (aHas && bHas) {
          if (b.total !== a.total) return b.total - a.total;
          const bKdSum = b.kills + b.deaths;
          const aKdSum = a.kills + a.deaths;
          if (bKdSum !== aKdSum) return bKdSum - aKdSum;
        }
        const aSite = isSiteName(a.name) ? 1 : 0;
        const bSite = isSiteName(b.name) ? 1 : 0;
        if (aSite !== bSite) return bSite - aSite;
        const aIdx = zoneOrder.has(a.name) ? zoneOrder.get(a.name) : 999;
        const bIdx = zoneOrder.has(b.name) ? zoneOrder.get(b.name) : 999;
        if (aIdx !== bIdx) return aIdx - bIdx;
        return String(a.name).localeCompare(String(b.name));
      });

    const displayZoneName = (name) => (name === 'Other Areas' && isFa ? 'سایر نقاط نقشه' : name);
    const activeStats = activeZone && zSummary[activeZone] ? zSummary[activeZone] : null;
    const kdInZone = activeStats
      ? (activeStats.deaths > 0 ? (activeStats.kills / activeStats.deaths).toFixed(2) : (activeStats.kills > 0 ? `${activeStats.kills}.00` : '—'))
      : '—';

    const renderZoneUtilBreakdownHtml = (zs) => {
      if (!zs || !zs.utility) return '';
      const ubt = zs.utilityByType || {};
      const chips = [
        ['smokegrenade', L.utilSmoke, 'is-smoke'],
        ['flashbang', L.utilFlash, 'is-flash'],
        ['molotov_inc', L.utilMolotov, 'is-molly'],
        ['hegrenade', L.utilHe, 'is-he'],
        ['decoy', L.utilDecoy, 'is-decoy'],
      ]
        .filter(([k]) => (ubt[k] || 0) > 0)
        .map(([k, lbl, cls]) => `<span class="cs2-radar-util-mini ${cls}"><i class="cs2-glyph ${cls}" aria-hidden="true"></i>${escHtml(lbl)} <b class="tnum">${ubt[k]}</b></span>`);
      if (zs.utility_failed > 0) {
        chips.push(`<span class="cs2-radar-util-mini is-util-failed"><i class="cs2-glyph is-util-failed" aria-hidden="true">×</i>${escHtml(L.utilFailed)} <b class="tnum">${zs.utility_failed}</b></span>`);
      }
      return chips.length ? `<div class="cs2-radar-zone-util-row">${chips.join('')}</div>` : '';
    };

    return `<aside class="cs2-radar-inspector" aria-label="${escHtml(L.calloutTitle)}">
      <div class="cs2-radar-inspector-head">
        <b>${escHtml(L.calloutTitle)}</b>
        ${viewState.selectedZone ? `<button type="button" class="cs2-radar-clear-btn" data-radar-action="clear-zone" data-radar-id="${escHtml(radarId)}">${escHtml(L.clearZoneBtn)}</button>` : ''}
      </div>
      ${activeStats ? `<div class="cs2-radar-zone-detail">
        <div class="cs2-radar-zone-name-row">
          <strong class="${activeStats.name === 'Other Areas' && isFa ? '' : 'entity-name-ltr'}">${escHtml(displayZoneName(activeStats.name))}</strong>
          <span class="tnum">${escHtml(L.kdLabel)}: <b>${escHtml(kdInZone)}</b></span>
        </div>
        <div class="cs2-radar-zone-metrics tnum">
          <div class="cs2-radar-metric is-kill"><span>${escHtml(L.layerKills)}</span><b>${activeStats.kills}</b></div>
          <div class="cs2-radar-metric is-death"><span>${escHtml(L.layerDeaths)}</span><b>${activeStats.deaths}</b></div>
          <div class="cs2-radar-metric is-plant"><span>${escHtml(L.layerPlants)}</span><b>${activeStats.bomb_plants}</b></div>
          <div class="cs2-radar-metric is-util"><span>${escHtml(L.layerUtility)}</span><b>${activeStats.utility}</b></div>
        </div>
        ${renderZoneUtilBreakdownHtml(activeStats)}
        <div class="cs2-radar-coach-actions">
          <button type="button" class="cs2-radar-coach-btn" data-radar-action="ask-zone" data-zone-name="${escHtml(activeStats.name)}" data-event-focus="${escHtml(viewState.selectedEventType || 'all')}" data-radar-id="${escHtml(radarId)}">${escHtml(formatLabelTpl(L.askZoneBtn, { zone: displayZoneName(activeStats.name) }))}</button>
          ${activeStats.deaths > 0 && viewState.layers?.deaths !== false ? `<button type="button" class="cs2-radar-coach-btn is-death-focus" data-radar-action="ask-zone" data-zone-name="${escHtml(activeStats.name)}" data-event-focus="deaths" data-radar-id="${escHtml(radarId)}">${escHtml(formatLabelTpl(L.askZoneDeathsBtn, { zone: displayZoneName(activeStats.name), n: activeStats.deaths }))}</button>` : ''}
        </div>
      </div>` : `<p class="cs2-radar-hint">${escHtml(L.calloutEmptyHint)}</p>`}
      <div class="cs2-radar-zones-block">
        <div class="cs2-radar-subhead">${escHtml(L.topZonesTitle)} <span class="tnum">(${shownZones.length})</span></div>
        <div class="cs2-radar-zone-list">
          ${shownZones.map((z) => {
            const deck = zoneDeckMap.get(z.name) || 'shared';
            const showDeckTag = dataset?.isMultiLevel && levelFilter === 'all' && (deck === 'upper' || deck === 'lower');
            const deckLabel = deck === 'upper' ? (isFa ? 'بالا' : 'U') : (isFa ? 'پایین' : 'L');
            const deckTitle = deck === 'upper' ? L.deckUpper : L.deckLower;
            const labelText = displayZoneName(z.name);
            const nameCls = z.name === 'Other Areas' && isFa ? 'cs2-rz-name' : 'entity-name-ltr cs2-rz-name';
            return `<div class="cs2-radar-zone-item">
            <button type="button" class="cs2-radar-zone-row ${activeZone === z.name ? 'active' : ''} ${z.total === 0 ? 'is-empty' : ''}" data-radar-action="pick-zone" data-zone-name="${escHtml(z.name)}" data-radar-id="${escHtml(radarId)}">
              <span class="cs2-rz-name-wrap">
                <span class="${nameCls}">${escHtml(labelText)}</span>
                ${showDeckTag ? `<span class="cs2-rz-deck is-${deck}" title="${escHtml(deckTitle)}">${escHtml(deckLabel)}</span>` : ''}
              </span>
              <span class="cs2-rz-counts tnum">K ${z.kills} · D ${z.deaths}${z.bomb_plants ? ` · P ${z.bomb_plants}` : ''}${z.utility ? ` · U ${z.utility}${z.utility_failed ? ` (×${z.utility_failed})` : ''}` : ''}</span>
            </button>
            <button type="button" class="cs2-radar-zone-ask" data-radar-action="ask-zone" data-zone-name="${escHtml(z.name)}" data-event-focus="${z.deaths > z.kills && z.deaths > 0 ? 'deaths' : 'all'}" data-radar-id="${escHtml(radarId)}" aria-label="${escHtml(formatLabelTpl(L.askZoneRowAria, { zone: labelText }))}">${escHtml(L.askZoneRowBtn)}</button>
          </div>`;
          }).join('')}
        </div>
      </div>
      <div class="cs2-radar-legend" aria-label="${escHtml(L.legendTitle)}">
        <span class="cs2-leg-item"><i class="cs2-glyph is-kill" aria-hidden="true"></i>${escHtml(L.layerKills)}</span>
        <span class="cs2-leg-item"><i class="cs2-glyph is-death" aria-hidden="true">×</i>${escHtml(L.layerDeaths)}</span>
        <span class="cs2-leg-item"><i class="cs2-glyph is-plant" aria-hidden="true"></i>${escHtml(L.layerPlants)}</span>
        <span class="cs2-leg-item"><i class="cs2-glyph is-smoke" aria-hidden="true"></i>${escHtml(L.utilSmoke)}</span>
        <span class="cs2-leg-item"><i class="cs2-glyph is-flash" aria-hidden="true"></i>${escHtml(L.utilFlash)}</span>
        <span class="cs2-leg-item"><i class="cs2-glyph is-molly" aria-hidden="true"></i>${escHtml(L.utilMolotov)}</span>
        <span class="cs2-leg-item"><i class="cs2-glyph is-he" aria-hidden="true"></i>${escHtml(L.utilHe)}</span>
        <span class="cs2-leg-item"><i class="cs2-glyph is-util-failed" aria-hidden="true">×</i>${escHtml(L.utilFailed)}</span>
      </div>
    </aside>`;
  }

  function renderUtilitySubbarHtml(dataset, viewState = {}, radarId = '', isFs = false) {
    const L = defaultLabels();
    const counts = dataset?.counts || {};
    const ubt = counts.utilityByType || createEmptyUtilityTypeMap();
    const uFailed = Math.max(0, Number(counts.utilityFailed) || 0);
    const filter = resolveUtilityViewFilter(viewState);
    const items = [
      ['smokegrenade', L.utilSmoke, 'is-smoke', ubt.smokegrenade || 0],
      ['flashbang', L.utilFlash, 'is-flash', ubt.flashbang || 0],
      ['molotov_inc', L.utilMolotov, 'is-molly', ubt.molotov_inc || 0],
      ['hegrenade', L.utilHe, 'is-he', ubt.hegrenade || 0],
    ];
    if ((ubt.decoy || 0) > 0) {
      items.push(['decoy', L.utilDecoy, 'is-decoy', ubt.decoy || 0]);
    }
    const chipAttr = (sub) => isFs
      ? `data-fs-util-subtype="${sub}"`
      : `data-radar-action="toggle-util-subtype" data-util-subtype="${sub}" data-radar-id="${escHtml(radarId)}"`;
    const failAttr = isFs
      ? `data-fs-util-failed="1"`
      : `data-radar-action="toggle-util-failed" data-radar-id="${escHtml(radarId)}"`;

    return `<div class="cs2-radar-util-subbar" role="group" aria-label="${escHtml(L.layerUtility)}">
      ${items.map(([sub, lbl, cls, cnt]) => {
        const active = filter.subtypes[sub] !== false;
        return `<button type="button" class="cs2-radar-util-chip ${cls}${active ? ' active' : ''}" aria-pressed="${active}" ${chipAttr(sub)}>
          <i class="cs2-glyph ${cls}" aria-hidden="true"></i>
          <span>${escHtml(lbl)}</span>
          <b class="tnum">${cnt}</b>
        </button>`;
      }).join('')}
      <button type="button" class="cs2-radar-util-chip is-util-failed${filter.failedOnly ? ' active' : ''}" aria-pressed="${filter.failedOnly}" ${failAttr}>
        <i class="cs2-glyph is-util-failed" aria-hidden="true">×</i>
        <span>${escHtml(L.utilFailed)}</span>
        <b class="tnum">${uFailed}</b>
      </button>
    </div>`;
  }

  function renderRadarComponentHtml(dataset, viewState = {}, opts = {}) {
    const L = defaultLabels();
    const radarId = String(opts.radarId || 'cs2Radar');
    const mode = opts.mode === 'multi' ? 'multi' : 'single';
    const layers = {
      kills: viewState.layers?.kills !== false,
      deaths: viewState.layers?.deaths !== false,
      bomb_plants: viewState.layers?.bomb_plants !== false,
      utility: Boolean(viewState.layers?.utility),
    };
    const levelFilter = dataset?.isMultiLevel && ['all', 'upper', 'lower'].includes(viewState.levelFilter)
      ? viewState.levelFilter
      : 'all';
    const counts = dataset?.counts || { kills: 0, deaths: 0, bomb_plants: 0, utility: 0, utilityFailed: 0, total: 0 };
    const subtitle = opts.subtitle || (mode === 'multi' ? L.subtitleMulti : L.subtitleSingle);

    const deckControlsHtml = dataset?.isMultiLevel
      ? `<div class="cs2-radar-seg" role="group" aria-label="${escHtml(L.deckAria)}">
          ${[
            ['all', L.deckAll],
            ['upper', L.deckUpper],
            ['lower', L.deckLower],
          ].map(([k, lbl]) => `<button type="button" class="cs2-radar-seg-btn ${levelFilter === k ? 'active' : ''}" data-radar-action="set-level" data-level="${k}" data-radar-id="${escHtml(radarId)}">${escHtml(lbl)}</button>`).join('')}
        </div>`
      : '';

    const scopeControlsHtml = dataset?.canSwitchScope
      ? `<div class="cs2-radar-seg">
          <button type="button" class="cs2-radar-seg-btn ${dataset.focusScope === 'player' ? 'active' : ''}" data-radar-action="set-scope" data-scope="player" data-radar-id="${escHtml(radarId)}">${escHtml(L.scopePlayer)}</button>
          <button type="button" class="cs2-radar-seg-btn ${dataset.focusScope === 'match' ? 'active' : ''}" data-radar-action="set-scope" data-scope="match" data-radar-id="${escHtml(radarId)}">${escHtml(L.scopeMatch)}</button>
        </div>`
      : '';

    const activeLayersCount =
      (layers.kills ? counts.kills : 0) +
      (layers.deaths ? counts.deaths : 0) +
      (layers.bomb_plants ? counts.bomb_plants : 0) +
      (layers.utility ? counts.utility : 0);

    return `<div class="cs2-radar-shell" data-cs2-radar-id="${escHtml(radarId)}">
      <div class="cs2-radar-head">
        <div class="cs2-radar-title-wrap">
          <div class="cs2-radar-kicker-row">
            <strong class="entity-name-ltr">${escHtml(dataset?.mapLabel || 'Map')}</strong>
            <span aria-hidden="true">·</span>
            <span>${escHtml(L.title)}</span>
            ${dataset?.focusPlayerName && dataset?.focusScope === 'player' ? `<span aria-hidden="true">·</span><span class="entity-name-ltr" style="color:var(--acid)">${escHtml(dataset.focusPlayerName)}</span>` : ''}
          </div>
          <div class="cs2-radar-sub">${escHtml(subtitle)}</div>
        </div>
        <div class="cs2-radar-head-controls">
          ${scopeControlsHtml}
          ${deckControlsHtml}
        </div>
      </div>

      <div class="cs2-radar-toolbar" role="group" aria-label="${escHtml(L.layersAria)}">
        <button type="button" class="cs2-radar-layer-btn ${layers.kills ? 'active is-kill' : ''}" aria-pressed="${layers.kills}" data-radar-action="toggle-layer" data-layer="kills" data-radar-id="${escHtml(radarId)}">
          <i class="cs2-glyph is-kill" aria-hidden="true"></i>
          <span>${escHtml(L.layerKills)}</span>
          <b class="tnum">${counts.kills}</b>
        </button>
        <button type="button" class="cs2-radar-layer-btn ${layers.deaths ? 'active is-death' : ''}" aria-pressed="${layers.deaths}" data-radar-action="toggle-layer" data-layer="deaths" data-radar-id="${escHtml(radarId)}">
          <i class="cs2-glyph is-death" aria-hidden="true">×</i>
          <span>${escHtml(L.layerDeaths)}</span>
          <b class="tnum">${counts.deaths}</b>
        </button>
        <button type="button" class="cs2-radar-layer-btn ${layers.bomb_plants ? 'active is-plant' : ''}" aria-pressed="${layers.bomb_plants}" data-radar-action="toggle-layer" data-layer="bomb_plants" data-radar-id="${escHtml(radarId)}">
          <i class="cs2-glyph is-plant" aria-hidden="true"></i>
          <span>${escHtml(L.layerPlants)}</span>
          <b class="tnum">${counts.bomb_plants}</b>
        </button>
        <button type="button" class="cs2-radar-layer-btn ${layers.utility ? 'active is-util' : ''}" aria-pressed="${layers.utility}" data-radar-action="toggle-layer" data-layer="utility" data-radar-id="${escHtml(radarId)}">
          <i class="cs2-glyph is-util" aria-hidden="true"></i>
          <span>${escHtml(L.layerUtility)}</span>
          <b class="tnum">${counts.utility}</b>
        </button>
      </div>
      ${layers.utility ? renderUtilitySubbarHtml(dataset, viewState, radarId, false) : ''}

      <div class="cs2-radar-grid-layout">
        <div class="cs2-radar-canvas-box is-expandable" data-radar-action="open-fullscreen" data-radar-id="${escHtml(radarId)}" title="${escHtml(getLocale() === 'fa' ? 'برای نمایش تمام‌صفحه، بزرگ‌نمایی و جابه‌جایی کلیک کنید' : 'Click to open fullscreen pan & zoom map')}">
          ${renderRadarSvgMarkup(dataset, viewState)}
          <button type="button" class="cs2-radar-expand-btn" data-radar-action="open-fullscreen" data-radar-id="${escHtml(radarId)}" aria-label="${escHtml(getLocale() === 'fa' ? 'نمایش تمام‌صفحه' : 'Open fullscreen map')}">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
              <polyline points="15 3 21 3 21 9"></polyline>
              <polyline points="9 21 3 21 3 15"></polyline>
              <line x1="21" y1="3" x2="14" y2="10"></line>
              <line x1="3" y1="21" x2="10" y2="14"></line>
            </svg>
            <span>${escHtml(getLocale() === 'fa' ? 'تمام‌صفحه' : 'Fullscreen')}</span>
          </button>
          ${activeLayersCount === 0 && dataset?.supported ? `<div class="cs2-radar-zero-note">${escHtml(L.noEvents)}</div>` : ''}
        </div>
        ${renderZoneInspectorHtml(dataset, viewState, radarId)}
      </div>
    </div>`;
  }

  function buildEventCoachQuery(dataset, viewState, evInfo, opts = {}) {
    const isFa = (opts.locale || getLocale()) === 'fa';
    const pt = evInfo?.point;
    const type = evInfo?.type || 'kills';
    if (!pt) return null;
    const mapLabel = dataset?.mapLabel || dataset?.mapKey || 'Map';
    const zone = pt.area_callout || (isFa ? 'ناحیه نامشخص' : 'Unknown zone');
    const typeEn = type === 'kills' ? 'Kill' : type === 'deaths' ? 'Death' : type === 'bomb_plants' ? 'Bomb Plant' : 'Utility';
    const typeFa = type === 'kills' ? 'کیل' : type === 'deaths' ? 'مرگ' : type === 'bomb_plants' ? 'کاشت بمب' : 'یوتیلیتی';
    const parts = [];
    if (pt.round_number) parts.push(isFa ? `راند ${pt.round_number}` : `Round ${pt.round_number}`);
    if (pt.level) parts.push(pt.level);
    if (pt.weapon) parts.push(pt.weapon);
    if (pt.utility_type) parts.push(pt.utility_type);
    if (pt.actor_name && pt.victim_name) parts.push(`${pt.actor_name} → ${pt.victim_name}`);
    else if (pt.actor_name) parts.push(pt.actor_name);
    else if (pt.victim_name) parts.push(pt.victim_name);
    if (pt.headshot) parts.push(isFa ? 'هدشات' : 'Headshot');
    if (pt.is_trade) parts.push(isFa ? 'ترید' : 'Trade');
    if (pt.damage) parts.push(`${pt.damage} DMG`);
    if (pt.count > 1) parts.push(`×${pt.count}`);
    const metaStr = parts.join(' | ');
    const prompt = isFa
      ? `این رویداد روی رادار مپ ${mapLabel} را تحلیل کن: نوع رویداد «${typeFa}» در زون «${zone}»${metaStr ? ` (${metaStr})` : ''}. از نظر پوزیشنینگ، تصمیم‌گیری و تایمینگ چه نکته‌ای داشت و دفعه بعد چطور بهتر بازی کنم؟`
      : `Analyze this 2D radar event on ${mapLabel}: ${typeEn} at "${zone}"${metaStr ? ` (${metaStr})` : ''}. What went right or wrong in positioning, timing, or utility, and how should I adjust next time?`;
    const radarFocus = {
      mapKey: dataset?.mapKey || '',
      mapLabel,
      zoneName: pt.area_callout || '',
      eventType: type,
      levelFilter: viewState?.levelFilter || 'all',
      roundNumber: pt.round_number || null,
      weapon: pt.weapon || null,
    };
    return { prompt: prompt.slice(0, 880), displayText: `${typeEn} @ ${zone}`, radarFocus };
  }

  function buildPositioningCoachQuery(dataset, viewState, evInfo, opts = {}) {
    const isFa = (opts.locale || getLocale()) === 'fa';
    const pt = evInfo?.point;
    const type = evInfo?.type || 'kills';
    if (!pt) return null;
    const mapLabel = dataset?.mapLabel || dataset?.mapKey || 'Map';
    const zone = pt.area_callout || (isFa ? 'ناحیه نامشخص' : 'Unknown zone');
    const typeEn = type === 'kills' ? 'Kill' : type === 'deaths' ? 'Death' : type === 'bomb_plants' ? 'Bomb Plant' : 'Utility';
    const typeFa = type === 'kills' ? 'کیل' : type === 'deaths' ? 'مرگ' : type === 'bomb_plants' ? 'کاشت بمب' : 'یوتیلیتی';
    const parts = [];
    if (pt.round_number) parts.push(isFa ? `راند ${pt.round_number}` : `Round ${pt.round_number}`);
    if (pt.side) parts.push(String(pt.side).toUpperCase());
    if (pt.weapon) parts.push(pt.weapon);
    if (pt.utility_type) parts.push(pt.utility_type);
    if (pt.failed) parts.push(isFa ? 'ناموفق' : 'Failed');
    if (pt.headshot) parts.push(isFa ? 'هدشات' : 'Headshot');
    if (pt.is_trade) parts.push(isFa ? 'ترید' : 'Trade');
    if (type === 'kills' && pt.counterpart_callout) {
      parts.push(isFa ? `موقعیت مضروب: ${pt.counterpart_callout}` : `Victim at: ${pt.counterpart_callout}`);
    } else if (type === 'deaths' && pt.counterpart_callout) {
      parts.push(isFa ? `موقعیت ضارب: ${pt.counterpart_callout}` : `Shooter at: ${pt.counterpart_callout}`);
    } else if (type === 'utility' && pt.origin_callout) {
      parts.push(isFa ? `محل پرتاب: ${pt.origin_callout}` : `Thrown from: ${pt.origin_callout}`);
    }
    if (pt.distance_m != null && Number.isFinite(Number(pt.distance_m))) {
      parts.push(isFa ? `فاصله: ${Number(pt.distance_m).toFixed(1)} متر` : `Distance: ${Number(pt.distance_m).toFixed(1)}m`);
    }
    const metaStr = parts.join(' | ');
    const prompt = isFa
      ? `جای‌گیری (پوزیشنینگ) من در این رویداد روی مپ ${mapLabel} را بررسی کن: «${typeFa}» در زون «${zone}»${metaStr ? ` (${metaStr})` : ''}. آیا جای‌گیری من درست بود یا اشتباه؟ دقیق توضیح بده چطور این جای‌گیری باعث این نتیجه شد و در موقعیت مشابه چه زاویه یا جای‌گیری بهتری بگیرم؟`
      : `Analyze my positioning in this event on ${mapLabel}: ${typeEn} at "${zone}"${metaStr ? ` (${metaStr})` : ''}. Was my positioning right or wrong? Explain how it led to this outcome and what better angle or position I should take next time.`;
    const radarFocus = {
      mapKey: dataset?.mapKey || '',
      mapLabel,
      zoneName: pt.area_callout || '',
      eventType: type,
      levelFilter: viewState?.levelFilter || 'all',
      roundNumber: pt.round_number || null,
      weapon: pt.weapon || null,
      focus: 'positioning',
    };
    return { prompt: prompt.slice(0, 920), displayText: `${isFa ? 'جای‌گیری' : 'Positioning'}: ${typeEn} @ ${zone}`, radarFocus };
  }

  function renderFsEventSidePanel(dataset, selectedEvent, viewState, { isFa, L, hasCoach }) {
    const typeMeta = {
      kills: { en: 'Kill Event', fa: 'رویداد کیل', cls: 'is-kill' },
      deaths: { en: 'Death Event', fa: 'رویداد مرگ', cls: 'is-death' },
      bomb_plants: { en: 'Bomb Plant', fa: 'کاشت بمب', cls: 'is-plant' },
      utility: { en: 'Utility Event', fa: 'رویداد یوتیلیتی', cls: 'is-util' },
    };

    if (selectedEvent && selectedEvent.point) {
      const pt = selectedEvent.point;
      const meta = typeMeta[selectedEvent.type] || typeMeta.kills;
      const utilSub = selectedEvent.type === 'utility' ? normalizeUtilitySubtype(pt.utility_subtype || pt.utility_type) : null;
      const isUtilFailed = selectedEvent.type === 'utility' && Boolean(pt.failed || (Number(pt.failed_count) > 0 && Number(pt.failed_count) >= Math.max(1, Number(pt.count) || 1)));
      const rows = [];
      if (pt.area_callout) rows.push([isFa ? 'زون' : 'Callout Zone', pt.area_callout, true]);
      if (pt.round_number) rows.push([isFa ? 'راند' : 'Round', `R${pt.round_number}`, true]);
      if (pt.side) rows.push([isFa ? 'ساید' : 'Side', String(pt.side).toUpperCase(), true]);
      if (pt.level) rows.push([isFa ? 'طبقه' : 'Deck', pt.level === 'lower' ? L.deckLower : L.deckUpper, false]);
      if (pt.actor_name && selectedEvent.type !== 'deaths') rows.push([isFa ? 'بازیکن' : 'Player', pt.actor_name, true]);
      if (pt.actor_name && selectedEvent.type === 'deaths') rows.push([isFa ? 'قاتل' : 'Killer', pt.actor_name, true]);
      if (pt.victim_name) rows.push([isFa ? 'قربانی' : 'Victim', pt.victim_name, true]);
      if (selectedEvent.type === 'kills' && toFinite(pt.counterpart_x) !== null) {
        rows.push([isFa ? 'محل مضروب' : 'Victim Position', pt.counterpart_callout || `${Math.round(pt.counterpart_x)}, ${Math.round(pt.counterpart_y)}`, true]);
      } else if (selectedEvent.type === 'deaths' && toFinite(pt.counterpart_x) !== null) {
        rows.push([isFa ? 'محل ضارب' : 'Shooter Position', pt.counterpart_callout || `${Math.round(pt.counterpart_x)}, ${Math.round(pt.counterpart_y)}`, true]);
      } else if (selectedEvent.type === 'utility' && toFinite(pt.origin_x) !== null) {
        rows.push([isFa ? 'محل پرتاب' : 'Throw Origin', pt.origin_callout || `${Math.round(pt.origin_x)}, ${Math.round(pt.origin_y)}`, true]);
      }
      if (pt.distance_m != null && Number.isFinite(Number(pt.distance_m))) {
        rows.push([
          selectedEvent.type === 'utility'
            ? (isFa ? 'مسافت پرتاب' : 'Throw Distance')
            : (isFa ? 'فاصله درگیری' : 'Engagement Distance'),
          `${Number(pt.distance_m).toFixed(1)} m`,
          true,
        ]);
      }
      if (pt.weapon) rows.push([isFa ? 'سلاح' : 'Weapon', pt.weapon, true]);
      if (utilSub) rows.push([isFa ? 'نوع یوتیلیتی' : 'Utility Type', formatUtilitySubtypeLabel(utilSub, isFa), !isFa]);
      if (isUtilFailed) rows.push([isFa ? 'نتیجه یوتیلیتی' : 'Utility Outcome', `${L.utilFailed} — ${describeUtilityFailureReason(pt, L)}`, false]);
      if (pt.enemies_blinded != null) rows.push([isFa ? 'دشمن فلش‌شده' : 'Enemies Blinded', `${pt.enemies_blinded}`, true]);
      if (pt.teammates_blinded != null && pt.teammates_blinded > 0) rows.push([isFa ? 'هم‌تیمی فلش‌شده' : 'Teammates Blinded', `${pt.teammates_blinded}`, true]);
      if (pt.damage != null && (pt.damage > 0 || selectedEvent.type === 'utility')) rows.push([isFa ? 'دمیج' : 'Damage', `${pt.damage}`, true]);
      if (pt.count > 1) rows.push([isFa ? 'تعداد در این نقطه' : 'Stacked Events', `×${pt.count}`, true]);
      rows.push([isFa ? 'مختصات رادار' : 'Coordinates', `${Math.round(pt.radar_x)}, ${Math.round(pt.radar_y)}`, true]);

      const clusterMembers = Array.isArray(pt.members) && pt.members.length > 1 ? pt.members : null;
      const palette = CLUSTER_VECTOR_PALETTE[selectedEvent.type] || CLUSTER_VECTOR_PALETTE.kills;
      const stackHtml = clusterMembers
        ? (() => {
            const extraCount = Math.max(0, (Number(pt.members_total) || Number(pt.count) || clusterMembers.length) - clusterMembers.length);
            const itemsHtml = clusterMembers.map((m, idx) => {
              const color = palette[idx % palette.length];
              const targetLabel = selectedEvent.type === 'kills'
                ? (isFa ? 'مضروب' : 'Victim')
                : selectedEvent.type === 'deaths'
                  ? (isFa ? 'ضارب' : 'Shooter')
                  : (isFa ? 'پرتاب از' : 'From');
              const originText = (selectedEvent.type === 'kills' || selectedEvent.type === 'deaths')
                ? (toFinite(m.counterpart_x) !== null
                    ? (m.counterpart_callout || `${Math.round(m.counterpart_x)}, ${Math.round(m.counterpart_y)}`)
                    : '—')
                : (toFinite(m.origin_x) !== null
                    ? (m.origin_callout || `${Math.round(m.origin_x)}, ${Math.round(m.origin_y)}`)
                    : '—');
              const distText = m.distance_m != null && Number.isFinite(Number(m.distance_m))
                ? `${Number(m.distance_m).toFixed(1)}m`
                : '';
              const whoText = selectedEvent.type === 'kills'
                ? (m.victim_name || m.actor_name || '')
                : selectedEvent.type === 'deaths'
                  ? (m.actor_name || m.victim_name || '')
                  : formatUtilitySubtypeLabel(normalizeUtilitySubtype(m.utility_subtype || m.utility_type || utilSub), isFa);
              return `<div class="cs2-radar-fs__stack-item" style="border-inline-start-color:${color}">
                <div class="cs2-radar-fs__stack-top">
                  <span class="cs2-radar-fs__stack-idx" style="color:${color}">#${idx + 1}</span>
                  ${m.round_number ? `<span class="cs2-radar-fs__tag dir-ltr">R${m.round_number}</span>` : ''}
                  ${m.side ? `<span class="cs2-radar-fs__tag dir-ltr">${escHtml(String(m.side).toUpperCase())}</span>` : ''}
                  ${m.headshot ? `<span class="cs2-radar-fs__tag is-hs">${escHtml(isFa ? 'HS' : 'HS')}</span>` : ''}
                  ${m.is_trade ? `<span class="cs2-radar-fs__tag is-trade">${escHtml(isFa ? 'Trade' : 'Trade')}</span>` : ''}
                  ${m.weapon ? `<span class="text-muted dir-ltr">${escHtml(m.weapon)}</span>` : ''}
                </div>
                <div class="cs2-radar-fs__stack-meta">
                  <span class="entity-name-ltr">${escHtml(whoText || '—')}</span>
                  ${distText ? `<strong class="dir-ltr">${escHtml(distText)}</strong>` : ''}
                </div>
                <div class="cs2-radar-fs__stack-meta">
                  <span>${escHtml(targetLabel)}:</span>
                  <span class="entity-name-ltr">${escHtml(originText)}</span>
                </div>
              </div>`;
            }).join('');
            return `<section class="cs2-radar-fs__stack">
              <div class="cs2-radar-fs__stack-head">
                <span>${escHtml(isFa ? 'جزئیات تک‌تک رویدادهای این نقطه' : 'Events stacked at this point')}</span>
                <span class="dir-ltr">×${pt.count}</span>
              </div>
              <div class="cs2-radar-fs__stack-list">${itemsHtml}</div>
              ${extraCount > 0 ? `<p class="cs2-radar-fs__stack-more">${escHtml(isFa ? `+${extraCount} رویداد دیگر` : `+${extraCount} more events`)}</p>` : ''}
            </section>`;
          })()
        : '';

      return `<aside class="cs2-radar-fs__side" aria-label="${escHtml(isFa ? 'جزئیات رویداد' : 'Event details')}">
        <div class="cs2-radar-fs__side-head">
          <span class="cs2-radar-fs__badge ${isUtilFailed ? 'is-util-failed' : meta.cls}">${escHtml(isUtilFailed ? `${formatUtilitySubtypeLabel(utilSub, isFa)} · ${L.utilFailed}` : (isFa ? meta.fa : meta.en))}</span>
          <button type="button" class="cs2-radar-clear-btn" data-fs-action="clear-event">${escHtml(isFa ? 'بستن' : 'Close')}</button>
        </div>
        <div class="cs2-radar-fs__side-title">
          <strong class="entity-name-ltr">${escHtml(pt.area_callout || (dataset.mapLabel || 'Map'))}</strong>
          ${pt.headshot ? `<span class="cs2-radar-fs__tag is-hs">${escHtml(isFa ? 'هدشات' : 'HS')}</span>` : ''}
          ${pt.is_trade ? `<span class="cs2-radar-fs__tag is-trade">${escHtml(isFa ? 'ترید' : 'Trade')}</span>` : ''}
        </div>
        <dl class="cs2-radar-fs__dl">
          ${rows.map(([k, v, ltr]) => `<div><dt>${escHtml(k)}</dt><dd class="${ltr ? 'dir-ltr' : ''}">${escHtml(v)}</dd></div>`).join('')}
        </dl>
        ${stackHtml}
        ${hasCoach ? `
          <div class="cs2-radar-fs__actions">
            <button type="button" class="cs2-radar-coach-btn cs2-radar-fs__pos-btn" data-fs-action="ask-positioning">
              ${escHtml(isFa ? 'جای‌گیری در این رویداد' : 'Positioning in this event')}
            </button>
            <button type="button" class="cs2-radar-coach-btn cs2-radar-fs__coach-btn" data-fs-action="ask-event">
              ${escHtml(isFa ? 'پرسش از مربی درباره این رویداد' : 'Ask AI Coach about this event')}
            </button>
          </div>` : ''}
      </aside>`;
    }

    const activeZone = String(viewState.selectedZone || '').trim();
    const zStats = activeZone && dataset.zonesSummary?.[activeZone] ? dataset.zonesSummary[activeZone] : null;
    if (zStats) {
      const kdVal = zStats.deaths > 0 ? (zStats.kills / zStats.deaths).toFixed(2) : (zStats.kills > 0 ? `${zStats.kills}.00` : '—');
      return `<aside class="cs2-radar-fs__side" aria-label="${escHtml(L.calloutTitle)}">
        <div class="cs2-radar-fs__side-head">
          <strong class="entity-name-ltr">${escHtml(zStats.name)}</strong>
          <button type="button" class="cs2-radar-clear-btn" data-fs-action="clear-zone">${escHtml(L.clearZoneBtn)}</button>
        </div>
        <div class="cs2-radar-zone-metrics tnum">
          <div class="cs2-radar-metric is-kill"><span>${escHtml(L.layerKills)}</span><b>${zStats.kills}</b></div>
          <div class="cs2-radar-metric is-death"><span>${escHtml(L.layerDeaths)}</span><b>${zStats.deaths}</b></div>
          <div class="cs2-radar-metric is-plant"><span>${escHtml(L.layerPlants)}</span><b>${zStats.bomb_plants}</b></div>
          <div class="cs2-radar-metric is-util"><span>${escHtml(L.layerUtility)}</span><b>${zStats.utility}</b></div>
        </div>
        <p class="cs2-radar-fs__side-sub tnum">${escHtml(L.kdLabel)}: <b>${escHtml(kdVal)}</b></p>
        ${hasCoach ? `
          <button type="button" class="cs2-radar-coach-btn cs2-radar-fs__coach-btn" data-fs-action="ask-zone">
            ${escHtml(formatLabelTpl(L.askZoneBtn, { zone: zStats.name }))}
          </button>` : ''}
      </aside>`;
    }

    return '';
  }

  function openRadarFullscreen(dataset, viewState, callbacks = {}) {
    if (typeof document === 'undefined' || !dataset || !dataset.supported) return;
    const existing = document.getElementById('cs2-radar-fs-modal');
    if (existing) existing.remove();

    const isFa = (callbacks.locale || getLocale()) === 'fa';
    const L = defaultLabels();
    const counts = dataset.counts || { kills: 0, deaths: 0, bomb_plants: 0, utility: 0, total: 0 };
    const hasCoach = typeof callbacks.onAskCoach === 'function';

    let scale = 1;
    let tx = 0;
    let ty = 0;
    let baseSize = 720;
    let selectedEvent = null;
    const activePointers = new Map();
    let dragStart = null;
    let didDrag = false;
    let pinchStartDist = 0;
    let pinchStartScale = 1;
    const prevBodyOverflow = document.body.style.overflow;

    const modal = document.createElement('div');
    modal.id = 'cs2-radar-fs-modal';
    modal.className = 'cs2-radar-fs';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', `${dataset.mapLabel || 'Map'} — ${L.title}`);
    modal.setAttribute('dir', isFa ? 'rtl' : 'ltr');

    const computeBaseSize = () => {
      const stage = modal.querySelector('#cs2-fs-stage');
      if (stage) {
        const rect = stage.getBoundingClientRect();
        if (rect.width > 120 && rect.height > 120) {
          return Math.max(280, Math.min(1024, Math.floor(Math.min(rect.width, rect.height) * 0.94)));
        }
      }
      return Math.max(280, Math.min(960, Math.floor(Math.min(window.innerWidth, window.innerHeight) * 0.84)));
    };

    const applyTransform = () => {
      const vp = modal.querySelector('#cs2-fs-viewport');
      const pct = modal.querySelector('#cs2-fs-pct');
      if (vp) {
        const px = Math.round(baseSize * scale);
        vp.style.width = `${px}px`;
        vp.style.height = `${px}px`;
        vp.style.transform = `translate3d(${Math.round(tx)}px, ${Math.round(ty)}px, 0)`;
      }
      if (pct) pct.textContent = `${Math.round(scale * 100)}%`;
    };

    const clampScale = (s) => Math.max(0.75, Math.min(5, s));

    const zoomAt = (factor, clientX, clientY) => {
      const stage = modal.querySelector('#cs2-fs-stage');
      const nextScale = clampScale(scale * factor);
      if (nextScale === scale) return;
      if (stage && Number.isFinite(clientX) && Number.isFinite(clientY)) {
        const rect = stage.getBoundingClientRect();
        const cx = clientX - (rect.left + rect.width / 2);
        const cy = clientY - (rect.top + rect.height / 2);
        const ratio = nextScale / scale;
        tx = cx - (cx - tx) * ratio;
        ty = cy - (cy - ty) * ratio;
      }
      scale = nextScale;
      applyTransform();
    };

    const renderFsChrome = () => {
      const layers = {
        kills: viewState.layers?.kills !== false,
        deaths: viewState.layers?.deaths !== false,
        bomb_plants: viewState.layers?.bomb_plants !== false,
        utility: Boolean(viewState.layers?.utility),
      };
      const levelFilter = dataset.isMultiLevel && ['all', 'upper', 'lower'].includes(viewState.levelFilter)
        ? viewState.levelFilter
        : 'all';
      const sideHtml = renderFsEventSidePanel(dataset, selectedEvent, viewState, { isFa, L, hasCoach });

      modal.innerHTML = `
        <div class="cs2-radar-fs__bar">
          <div class="cs2-radar-fs__title">
            <strong class="entity-name-ltr">${escHtml(dataset.mapLabel || 'Map')}</strong>
            <span class="cs2-radar-fs__hint">${escHtml(isFa ? 'بکشید · اسکرول برای زوم · کلیک روی دایره برای جزئیات' : 'Drag to pan · Scroll to zoom · Click a dot for details')}</span>
          </div>
          <div class="cs2-radar-fs__controls">
            ${dataset.isMultiLevel ? `
              <div class="cs2-radar-seg" role="group">
                ${[['all', L.deckAll], ['upper', L.deckUpper], ['lower', L.deckLower]]
                  .map(([k, lbl]) => `<button type="button" class="cs2-radar-seg-btn ${levelFilter === k ? 'active' : ''}" data-fs-level="${k}">${escHtml(lbl)}</button>`)
                  .join('')}
              </div>` : ''}
            <button type="button" class="cs2-radar-layer-btn ${layers.kills ? 'active is-kill' : ''}" data-fs-layer="kills">
              <i class="cs2-glyph is-kill" aria-hidden="true"></i><span>${escHtml(L.layerKills)}</span><b class="tnum">${counts.kills}</b>
            </button>
            <button type="button" class="cs2-radar-layer-btn ${layers.deaths ? 'active is-death' : ''}" data-fs-layer="deaths">
              <i class="cs2-glyph is-death" aria-hidden="true">×</i><span>${escHtml(L.layerDeaths)}</span><b class="tnum">${counts.deaths}</b>
            </button>
            <button type="button" class="cs2-radar-layer-btn ${layers.bomb_plants ? 'active is-plant' : ''}" data-fs-layer="bomb_plants">
              <i class="cs2-glyph is-plant" aria-hidden="true"></i><span>${escHtml(L.layerPlants)}</span><b class="tnum">${counts.bomb_plants}</b>
            </button>
            <button type="button" class="cs2-radar-layer-btn ${layers.utility ? 'active is-util' : ''}" data-fs-layer="utility">
              <i class="cs2-glyph is-util" aria-hidden="true"></i><span>${escHtml(L.layerUtility)}</span><b class="tnum">${counts.utility}</b>
            </button>
          </div>
          <div class="cs2-radar-fs__zoom">
            <button type="button" class="cs2-radar-fs__icon-btn" data-fs-action="zoom-out" aria-label="${escHtml(isFa ? 'کوچک‌نمایی' : 'Zoom out')}">−</button>
            <span class="cs2-radar-fs__pct tnum" id="cs2-fs-pct">${Math.round(scale * 100)}%</span>
            <button type="button" class="cs2-radar-fs__icon-btn" data-fs-action="zoom-in" aria-label="${escHtml(isFa ? 'بزرگ‌نمایی' : 'Zoom in')}">+</button>
            <button type="button" class="cs2-radar-fs__text-btn" data-fs-action="reset">${escHtml(isFa ? 'بازنشانی' : 'Reset')}</button>
            <button type="button" class="cs2-radar-fs__close-btn" data-fs-action="close" aria-label="${escHtml(isFa ? 'بستن' : 'Close')}">✕</button>
          </div>
          ${layers.utility ? `<div class="cs2-radar-fs__subbar">${renderUtilitySubbarHtml(dataset, viewState, 'fsRadar', true)}</div>` : ''}
        </div>
        <div class="cs2-radar-fs__body${sideHtml ? ' has-side' : ''}">
          <div class="cs2-radar-fs__stage" id="cs2-fs-stage">
            <div class="cs2-radar-fs__viewport" id="cs2-fs-viewport">
              ${renderRadarSvgMarkup(dataset, viewState, { quality: 'hd', selectedEvent })}
            </div>
          </div>
          ${sideHtml}
        </div>`;
      baseSize = computeBaseSize();
      applyTransform();
      wireStage();
    };

    const onResize = () => {
      baseSize = computeBaseSize();
      applyTransform();
    };

    const hadModalOpen = document.documentElement?.classList?.contains('is-modal-open');
    const closeFs = () => {
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
      document.body.style.overflow = prevBodyOverflow;
      if (!hadModalOpen) {
        document.documentElement?.classList?.remove('is-modal-open');
        document.body?.classList?.remove('is-modal-open');
      }
      modal.remove();
      if (typeof callbacks.onChange === 'function') {
        callbacks.onChange({ ...viewState, layers: { ...viewState.layers } });
      }
    };

    const onKeyDown = (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        if (selectedEvent) {
          selectedEvent = null;
          renderFsChrome();
        } else {
          closeFs();
        }
      } else if (ev.key === '+' || ev.key === '=') {
        zoomAt(1.25);
      } else if (ev.key === '-') {
        zoomAt(0.8);
      } else if (ev.key === '0') {
        scale = 1;
        tx = 0;
        ty = 0;
        applyTransform();
      }
    };

    const wireStage = () => {
      const stage = modal.querySelector('#cs2-fs-stage');
      if (!stage) return;

      stage.onwheel = (ev) => {
        ev.preventDefault();
        const factor = ev.deltaY < 0 ? 1.18 : 1 / 1.18;
        zoomAt(factor, ev.clientX, ev.clientY);
      };

      stage.onpointerdown = (ev) => {
        if (ev.button !== 0 && ev.pointerType === 'mouse') return;
        activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY, captured: false });
        if (activePointers.size === 1) {
          dragStart = { x: ev.clientX, y: ev.clientY, tx, ty };
          didDrag = false;
        } else if (activePointers.size === 2) {
          const pts = Array.from(activePointers.values());
          pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          pinchStartScale = scale;
        }
      };

      stage.onpointermove = (ev) => {
        if (!activePointers.has(ev.pointerId)) return;
        const ptr = activePointers.get(ev.pointerId);
        ptr.x = ev.clientX;
        ptr.y = ev.clientY;
        if (activePointers.size === 2 && pinchStartDist > 10) {
          const pts = Array.from(activePointers.values());
          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          scale = clampScale(pinchStartScale * (dist / pinchStartDist));
          didDrag = true;
          applyTransform();
        } else if (activePointers.size === 1 && dragStart) {
          const dx = ev.clientX - dragStart.x;
          const dy = ev.clientY - dragStart.y;
          if (!didDrag && Math.hypot(dx, dy) > 4) {
            didDrag = true;
            stage.classList.add('is-dragging');
            if (!ptr.captured) {
              ptr.captured = true;
              try { stage.setPointerCapture(ev.pointerId); } catch {}
            }
          }
          if (didDrag) {
            tx = dragStart.tx + dx;
            ty = dragStart.ty + dy;
            applyTransform();
          }
        }
      };

      const endPointer = (ev) => {
        const ptr = activePointers.get(ev.pointerId);
        if (ptr?.captured) {
          try { stage.releasePointerCapture(ev.pointerId); } catch {}
        }
        activePointers.delete(ev.pointerId);
        if (activePointers.size < 2) pinchStartDist = 0;
        if (activePointers.size === 0) {
          dragStart = null;
          stage.classList.remove('is-dragging');
        }
      };

      stage.onpointerup = endPointer;
      stage.onpointercancel = endPointer;

      stage.ondblclick = (ev) => {
        if (ev.target?.closest?.('.cs2-rm-pt')) return;
        if (scale > 1.2) {
          scale = 1;
          tx = 0;
          ty = 0;
          applyTransform();
        } else {
          zoomAt(2.1, ev.clientX, ev.clientY);
        }
      };

      stage.onclick = (ev) => {
        if (didDrag) {
          didDrag = false;
          return;
        }
        const hitAtPoint =
          Number.isFinite(ev.clientX) && Number.isFinite(ev.clientY)
            ? document.elementFromPoint(ev.clientX, ev.clientY)
            : null;
        const ptEl =
          ev.target?.closest?.('.cs2-rm-pt') ||
          hitAtPoint?.closest?.('.cs2-rm-pt') ||
          null;
        if (ptEl) {
          const pType = ptEl.dataset.ptType || '';
          const pIdx = Number(ptEl.dataset.ptIdx);
          const list = dataset.points?.[pType];
          if (Array.isArray(list) && Number.isInteger(pIdx) && list[pIdx]) {
            if (selectedEvent && selectedEvent.type === pType && selectedEvent.idx === pIdx) {
              selectedEvent = null;
            } else {
              selectedEvent = { type: pType, idx: pIdx, point: list[pIdx] };
              if (list[pIdx].area_callout) {
                viewState.selectedZone = list[pIdx].area_callout;
              }
              viewState.selectedEventType = pType;
            }
            renderFsChrome();
            return;
          }
        }
        const zoneEl =
          ev.target?.closest?.('.cs2-radar-zone') ||
          hitAtPoint?.closest?.('.cs2-radar-zone') ||
          null;
        if (zoneEl && zoneEl.dataset.zoneName) {
          const zName = zoneEl.dataset.zoneName;
          selectedEvent = null;
          viewState.selectedZone = viewState.selectedZone === zName ? '' : zName;
          viewState.selectedEventType = 'all';
          renderFsChrome();
        }
      };
    };

    modal.onclick = (ev) => {
      const target = ev.target;
      if (!target || !target.closest) return;

      const fsLayer = target.closest('[data-fs-layer]');
      if (fsLayer) {
        const lKey = fsLayer.getAttribute('data-fs-layer');
        if (lKey && Object.prototype.hasOwnProperty.call(viewState.layers, lKey)) {
          viewState.layers[lKey] = !viewState.layers[lKey];
          if (selectedEvent && selectedEvent.type === lKey && !viewState.layers[lKey]) {
            selectedEvent = null;
          }
          renderFsChrome();
        }
        return;
      }
      const fsUtilSub = target.closest('[data-fs-util-subtype]');
      if (fsUtilSub) {
        const sub = fsUtilSub.getAttribute('data-fs-util-subtype');
        if (sub) {
          if (!viewState.utilitySubtypes || typeof viewState.utilitySubtypes !== 'object') {
            viewState.utilitySubtypes = { smokegrenade: true, flashbang: true, molotov_inc: true, hegrenade: true, decoy: true, other: true };
          }
          viewState.utilitySubtypes[sub] = viewState.utilitySubtypes[sub] === false;
          if (selectedEvent && selectedEvent.type === 'utility') selectedEvent = null;
          renderFsChrome();
        }
        return;
      }
      const fsUtilFail = target.closest('[data-fs-util-failed]');
      if (fsUtilFail) {
        viewState.utilityFailedOnly = !viewState.utilityFailedOnly;
        if (selectedEvent && selectedEvent.type === 'utility') selectedEvent = null;
        renderFsChrome();
        return;
      }
      const fsLevel = target.closest('[data-fs-level]');
      if (fsLevel) {
        const lvl = fsLevel.getAttribute('data-fs-level');
        if (['all', 'upper', 'lower'].includes(lvl)) {
          viewState.levelFilter = lvl;
          selectedEvent = null;
          renderFsChrome();
        }
        return;
      }
      const fsAction = target.closest('[data-fs-action]');
      if (fsAction) {
        const act = fsAction.getAttribute('data-fs-action');
        if (act === 'close') closeFs();
        else if (act === 'zoom-in') zoomAt(1.3);
        else if (act === 'zoom-out') zoomAt(1 / 1.3);
        else if (act === 'reset') {
          scale = 1;
          tx = 0;
          ty = 0;
          applyTransform();
        } else if (act === 'clear-event') {
          selectedEvent = null;
          renderFsChrome();
        } else if (act === 'clear-zone') {
          selectedEvent = null;
          viewState.selectedZone = '';
          viewState.selectedEventType = 'all';
          renderFsChrome();
        } else if (act === 'ask-positioning' && selectedEvent && hasCoach) {
          const query = buildPositioningCoachQuery(dataset, viewState, selectedEvent, { locale: callbacks.locale });
          closeFs();
          if (query) callbacks.onAskCoach(query);
        } else if (act === 'ask-event' && selectedEvent && hasCoach) {
          const query = buildEventCoachQuery(dataset, viewState, selectedEvent, { locale: callbacks.locale });
          closeFs();
          if (query) callbacks.onAskCoach(query);
        } else if (act === 'ask-zone' && viewState.selectedZone && hasCoach) {
          const query = buildRadarCoachQuery(dataset, viewState, {
            zoneName: viewState.selectedZone,
            eventFocus: viewState.selectedEventType || 'all',
            mode: callbacks.mode,
            locale: callbacks.locale,
          });
          closeFs();
          if (query) callbacks.onAskCoach(query);
        }
      }
    };

    document.body.style.overflow = 'hidden';
    document.documentElement?.classList?.add('is-modal-open');
    document.body?.classList?.add('is-modal-open');
    document.body.appendChild(modal);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    renderFsChrome();
  }

  function bindRadarInteractions(hostEl, dataset, viewState, callbacks = {}) {
    if (!hostEl) return;
    const notify = () => {
      if (typeof callbacks.onChange === 'function') {
        callbacks.onChange({ ...viewState, layers: { ...viewState.layers } });
      }
    };

    hostEl.onclick = (e) => {
      const actionEl = e.target.closest('[data-radar-action]');
      if (actionEl) {
        const act = actionEl.dataset.radarAction;
        if (act === 'open-fullscreen') {
          openRadarFullscreen(dataset, viewState, callbacks);
          return;
        }
        if (act === 'toggle-layer') {
          const lKey = actionEl.dataset.layer;
          if (lKey && Object.prototype.hasOwnProperty.call(viewState.layers, lKey)) {
            viewState.layers[lKey] = !viewState.layers[lKey];
            notify();
          }
          return;
        }
        if (act === 'toggle-util-subtype') {
          const sub = actionEl.dataset.utilSubtype;
          if (sub) {
            if (!viewState.utilitySubtypes || typeof viewState.utilitySubtypes !== 'object') {
              viewState.utilitySubtypes = { smokegrenade: true, flashbang: true, molotov_inc: true, hegrenade: true, decoy: true, other: true };
            }
            viewState.utilitySubtypes[sub] = viewState.utilitySubtypes[sub] === false;
            notify();
          }
          return;
        }
        if (act === 'toggle-util-failed') {
          viewState.utilityFailedOnly = !viewState.utilityFailedOnly;
          notify();
          return;
        }
        if (act === 'set-level') {
          const lvl = actionEl.dataset.level;
          if (['all', 'upper', 'lower'].includes(lvl)) {
            viewState.levelFilter = lvl;
            notify();
          }
          return;
        }
        if (act === 'set-scope') {
          const sc = actionEl.dataset.scope;
          if ((sc === 'player' || sc === 'match') && typeof callbacks.onScopeChange === 'function') {
            callbacks.onScopeChange(sc);
          }
          return;
        }
        if (act === 'pick-zone') {
          const zName = actionEl.dataset.zoneName || '';
          viewState.selectedZone = viewState.selectedZone === zName ? '' : zName;
          viewState.selectedEventType = 'all';
          viewState.hoveredZone = '';
          notify();
          return;
        }
        if (act === 'ask-zone') {
          const zName = actionEl.dataset.zoneName || viewState.selectedZone || viewState.hoveredZone || '';
          const evFocus = actionEl.dataset.eventFocus || viewState.selectedEventType || 'all';
          if (zName) {
            viewState.selectedZone = zName;
            viewState.selectedEventType = evFocus;
            viewState.hoveredZone = '';
            notify();
            if (typeof callbacks.onAskCoach === 'function') {
              const query = buildRadarCoachQuery(dataset, viewState, {
                zoneName: zName,
                eventFocus: evFocus,
                mode: callbacks.mode,
                locale: callbacks.locale,
              });
              if (query) callbacks.onAskCoach(query);
            }
          }
          return;
        }
        if (act === 'clear-zone') {
          viewState.selectedZone = '';
          viewState.selectedEventType = 'all';
          viewState.hoveredZone = '';
          notify();
          return;
        }
      }

      if (e.target.closest('.cs2-radar-canvas-box')) {
        openRadarFullscreen(dataset, viewState, callbacks);
      }
    };

    hostEl.onkeydown = (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const zoneEl = e.target.closest('.cs2-radar-zone');
      if (zoneEl && zoneEl.dataset.zoneName) {
        e.preventDefault();
        openRadarFullscreen(dataset, viewState, callbacks);
      }
    };

    hostEl.ondblclick = null;
    hostEl.onmouseover = null;
    hostEl.onmouseleave = null;
  }

  return {
    RADAR_CANVAS_SIZE,
    RADAR_GRID_SIZE,
    MAP_RADAR_META,
    MAP_RADAR_IMAGES,
    MAP_CALLOUT_ZONES,
    MAP_BOMB_SITE_LABELS,
    MAP_DISPLAY_INFO,
    SUPPORTED_RADAR_MAPS,
    normalizeMapKey,
    normalizeUtilitySubtype,
    getSupportedRadarMaps,
    getRadarImageUrl,
    worldToRadarPixel,
    worldToRadarPoint,
    resolveAreaCallout,
    resolveBombPlantCallout,
    resolveZoneRectsForMap,
    resolveCalloutCenterPixel,
    extractMatchRadarPoints,
    aggregateMultiMatchRadarData,
    buildRadarCoachQuery,
    renderRadarSvgMarkup,
    renderRadarComponentHtml,
    openRadarFullscreen,
    bindRadarInteractions,
  };
});
