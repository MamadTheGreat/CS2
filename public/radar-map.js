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
      { name: 'A Site', x: [420, 940], y: [-1100, -450], z: [-495, 160], z_required: true },
      { name: 'B Site', x: [340, 920], y: [-1260, -450], z: [-920, -496], z_required: true },
      { name: 'Heaven', x: [840, 1480], y: [-1140, -360], z: [-320, 240], z_required: true },
      { name: 'Hell', x: [940, 1520], y: [-1140, -360], z: [-495, -321], z_required: true },
      { name: 'Hut', x: [120, 520], y: [-1020, -620], z: [-495, 80], z_required: true },
      { name: 'Squeaky', x: [100, 520], y: [-1440, -1020], z: [-495, 80], z_required: true },
      { name: 'Mini', x: [521, 980], y: [-1480, -1060], z: [-495, 120], z_required: true },
      { name: 'Trophy', x: [-440, 220], y: [-739, -350], z: [-495, 120], z_required: true },
      { name: 'Radio', x: [-120, 419], y: [-620, 180], z: [-495, 120], z_required: true },
      { name: 'Lobby', x: [-560, 180], y: [-1480, -740], z: [-495, 120], z_required: true },
      { name: 'Ramp', x: [340, 1180], y: [-449, 880], z: [-660, 160], z_required: true },
      { name: 'Control Room', x: [-220, 339], y: [-1180, -740], z: [-920, -496], z_required: true },
      { name: 'Decon', x: [180, 620], y: [-1480, -1261], z: [-920, -496], z_required: true },
      { name: 'Dark', x: [921, 1220], y: [-1060, -560], z: [-920, -496], z_required: true },
      { name: 'Ramp Lower', x: [760, 1120], y: [-559, -320], z: [-920, -496], z_required: true },
      { name: 'Secret', x: [960, 1680], y: [-1860, -1061], z: [-920, -496], z_required: true },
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
      { name: 'B Upper', x: [-1380, -401], y: [-1740, -1080], z: [-50, 260], z_required: true },
      { name: 'B Lower', x: [-1380, -401], y: [-1740, -1080], z: [-320, -51], z_required: true },
      { name: 'Brown Halls Upper', x: [-1380, -820], y: [-1079, 1080], z: [-50, 260], z_required: true },
      { name: 'Brown Halls Lower', x: [-1380, -820], y: [-1079, 1080], z: [-320, -51], z_required: true },
      { name: 'A Site', x: [-400, 675], y: [-379, 780], z: [-260, 180] },
      { name: 'B Site', x: [-400, 754], y: [-1596, -902], z: [-280, 180] },
      { name: 'Ivy', x: [680, 1780], y: [220, 1080], z: [-240, 180] },
      { name: 'A Main', x: [-860, -401], y: [-559, 459], z: [-260, 180] },
      { name: 'Popdog', x: [-819, -180], y: [-1280, -560], z: [-280, 180] },
      { name: 'Connector', x: [-180, 640], y: [-901, -380], z: [-260, 180] },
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
      { name: 'A Site', x: [-760, 120], y: [-880, -400], z: [11700, 12100], z_required: true },
      { name: 'B Site', x: [-2720, -1780], y: [360, 1122], z: [11700, 12100], z_required: true },
      { name: 'CT Spawn', x: [-1779, -1140], y: [262, 1122], z: [11700, 12100], z_required: true },
      { name: 'Mid', x: [-1940, -1020], y: [-660, 261], z: [11700, 12100], z_required: true },
      { name: 'Elevator', x: [-1139, -680], y: [82, 1122], z: [11700, 12100], z_required: true },
      { name: 'Headshot', x: [-1019, 120], y: [-399, 280], z: [11700, 12100], z_required: true },
      { name: 'Crane', x: [-760, 120], y: [-1560, -881], z: [11700, 12100], z_required: true },
      { name: 'B Stairs', x: [-2720, -1941], y: [-360, 359], z: [11700, 12100], z_required: true },
      { name: 'B Lobby', x: [-2720, -1521], y: [-1560, -361], z: [11700, 12100], z_required: true },
      { name: 'Lower Mid', x: [-1920, -760], y: [-820, 260], z: [11280, 11699], z_required: true },
      { name: 'Lower B Stairs', x: [-2720, -1921], y: [-820, 560], z: [11280, 11699], z_required: true },
      { name: 'B Main', x: [-2720, -1880], y: [-1560, -821], z: [11280, 11699], z_required: true },
      { name: 'Lower A Ramp', x: [-759, 120], y: [-1560, -400], z: [11280, 11699], z_required: true },
      { name: 'T Spawn', x: [-1879, -920], y: [-1740, -821], z: [11280, 11699], z_required: true },
      { name: 'A Ramp', x: [-1520, -761], y: [-1560, -400], z: [11520, 12020], z_required: true },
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

  const UTILITY_TIER_ORDER = ['direct_impact', 'tactical_denial', 'neutral_insufficient', 'wasted_failed'];
  const UTILITY_TIER_STYLE = {
    direct_impact: { stroke: '#34d399', fill: 'rgba(52,211,153,0.20)', text: '#a7f3d0', en: 'Direct Impact', fa: 'اثر مستقیم' },
    tactical_denial: { stroke: '#60a5fa', fill: 'rgba(96,165,250,0.20)', text: '#bfdbfe', en: 'Tactical Denial', fa: 'مهار تاکتیکی' },
    neutral_insufficient: { stroke: '#94a3b8', fill: 'rgba(148,163,184,0.18)', text: '#cbd5e1', en: 'Neutral / Insufficient', fa: 'خنثی / داده ناکافی' },
    wasted_failed: { stroke: '#f87171', fill: 'rgba(239,68,68,0.22)', text: '#fecaca', en: 'Wasted / Failed', fa: 'هدررفته / ناموفق' },
  };

  function normalizeUtilityImpactTier(raw) {
    const s = String(raw || '').trim().toLowerCase();
    return UTILITY_TIER_ORDER.includes(s) ? s : null;
  }

  function createEmptyUtilityTierMap() {
    return { direct_impact: 0, tactical_denial: 0, neutral_insufficient: 0, wasted_failed: 0 };
  }

  function sanitizeReasonTags(raw) {
    if (!Array.isArray(raw)) return [];
    return raw
      .map((t) => String(t || '').trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 8);
  }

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
    if (pt?.utility_impact_tier === 'wasted_failed') return true;
    if (pt?.utility_impact_tier === 'direct_impact' || pt?.utility_impact_tier === 'tactical_denial' || pt?.utility_impact_tier === 'neutral_insufficient') {
      return false;
    }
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
      tick: toFinite(pt.tick ?? pt.start_tick),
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
      ...(worldPos ? { world_pos: worldPos } : {}),
      ...(orWorld ? { origin_world_pos: orWorld } : {}),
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

    const modelCTier = utilSubtype ? normalizeUtilityImpactTier(pt.utility_impact_tier) : null;
    const modelCScoreRaw = modelCTier && modelCTier !== 'neutral_insufficient' ? toFinite(pt.utility_score) : null;
    const modelCScore = modelCScoreRaw !== null ? Math.max(0, Math.min(100, Math.round(modelCScoreRaw))) : null;
    const modelCConf = modelCTier && ['high', 'medium', 'low', 'none'].includes(String(pt.utility_confidence || '').toLowerCase())
      ? String(pt.utility_confidence).toLowerCase()
      : null;
    const modelCTags = modelCTier ? sanitizeReasonTags(pt.reason_tags) : [];
    const modelCEvidence = modelCTier && pt.evidence && typeof pt.evidence === 'object' ? pt.evidence : null;
    const modelCFields = modelCTier
      ? {
          utility_impact_tier: modelCTier,
          utility_score: modelCScore,
          ...(modelCConf ? { utility_confidence: modelCConf } : {}),
          ...(modelCTags.length ? { reason_tags: modelCTags } : {}),
          ...(modelCEvidence ? { evidence: modelCEvidence } : {}),
        }
      : {};

    bucket.push({
      ...baseEntry,
      ...modelCFields,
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
        if (!r || r.is_knife_round || r.phase === 'knife') continue;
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
            if (throws.length > 0 && (evType === 'smoke' || evType === 'fire' || evType === 'utility' || evType === 'flash' || evType === 'he')) continue;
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
                  tick: toFinite(ev.tick ?? ev.start_tick),
                  actor_name: resolveName(uPid, ev.actor_name || ev.player_name),
                  utility_type: ev.utility_type || ev.grenade_type || ev.data?.utility_type || evType,
                  weapon: ev.weapon_id || ev.weapon || null,
                  damage_dealt: toFinite(ev.damage_dealt ?? ev.damage ?? ev.data?.damage_dealt ?? ev.data?.damage),
                  enemies_blinded: toFinite(ev.enemies_blinded ?? ev.data?.enemies_blinded),
                  teammates_blinded: toFinite(ev.teammates_blinded ?? ev.data?.teammates_blinded),
                  failed: ev.failed ?? ev.data?.failed,
                  ...(ev.utility_impact_tier || ev.data?.utility_impact_tier ? {
                    utility_impact_tier: ev.utility_impact_tier ?? ev.data?.utility_impact_tier,
                    utility_score: ev.utility_score ?? ev.data?.utility_score ?? null,
                    utility_confidence: ev.utility_confidence ?? ev.data?.utility_confidence ?? null,
                    reason_tags: ev.reason_tags ?? ev.data?.reason_tags ?? [],
                    evidence: ev.evidence ?? ev.data?.evidence ?? null,
                  } : {}),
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
              tick: toFinite(th.start_tick ?? th.tick),
              actor_name: resolveName(thPid, th.player_name),
              utility_type: th.utility_type || th.grenade_type || th.type || 'utility',
              weapon: th.weapon || null,
              damage_dealt: toFinite(th.damage_dealt ?? th.damage),
              enemies_blinded: toFinite(th.enemies_blinded),
              teammates_blinded: toFinite(th.teammates_blinded),
              popped_midair: Boolean(th.popped_midair),
              failed: th.failed,
              effective: th.effective,
              ...(th.utility_impact_tier ? {
                utility_impact_tier: th.utility_impact_tier,
                utility_score: th.utility_score ?? null,
                utility_confidence: th.utility_confidence ?? null,
                reason_tags: th.reason_tags ?? [],
                evidence: th.evidence ?? null,
              } : {}),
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
          if (!r || r.is_knife_round || r.phase === 'knife' || (r.half === null && /^phase:\s*knife\b/i.test(String(r.round_summary || '')))) continue;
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
    if (pt?.tick != null && Number.isFinite(Number(pt.tick))) m.tick = Number(pt.tick);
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
    if (pt?.world_pos && toFinite(pt.world_pos.x) !== null && toFinite(pt.world_pos.y) !== null) {
      m.world_pos = {
        x: Math.round(toFinite(pt.world_pos.x) * 10) / 10,
        y: Math.round(toFinite(pt.world_pos.y) * 10) / 10,
        z: Math.round((toFinite(pt.world_pos.z) ?? 0) * 10) / 10,
      };
    }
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
      if (pt?.origin_world_pos && toFinite(pt.origin_world_pos.x) !== null && toFinite(pt.origin_world_pos.y) !== null) {
        m.origin_world_pos = {
          x: Math.round(toFinite(pt.origin_world_pos.x) * 10) / 10,
          y: Math.round(toFinite(pt.origin_world_pos.y) * 10) / 10,
          z: Math.round((toFinite(pt.origin_world_pos.z) ?? 0) * 10) / 10,
        };
      }
    }
    if (isUtility) {
      m.utility_type = pt?.utility_type || utilSub;
      m.utility_subtype = utilSub;
      m.failed = isFail;
      if (pt?.failure_reason) m.failure_reason = pt.failure_reason;
      const mTier = normalizeUtilityImpactTier(pt?.utility_impact_tier);
      if (mTier) {
        m.utility_impact_tier = mTier;
        m.utility_score = mTier !== 'neutral_insufficient' && toFinite(pt?.utility_score) !== null
          ? Math.max(0, Math.min(100, Math.round(toFinite(pt.utility_score))))
          : null;
        if (pt?.utility_confidence) m.utility_confidence = String(pt.utility_confidence).toLowerCase();
        const mTags = sanitizeReasonTags(pt?.reason_tags);
        if (mTags.length) m.reason_tags = mTags;
        if (pt?.evidence && typeof pt.evidence === 'object') m.evidence = pt.evidence;
      }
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
      const utilTier = opts.isUtility ? normalizeUtilityImpactTier(pt.utility_impact_tier) : null;
      const isFail = opts.isUtility
        ? Boolean(pt.failed || (Number(pt.failed_count) > 0 && Number(pt.failed_count) >= w))
        : false;
      const key = opts.isUtility
        ? `${gx}:${gy}:${lvl}:${utilSub}:${utilTier || (isFail ? 'fail' : 'ok')}`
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
          utility_impact_tier: opts.isUtility ? utilTier : null,
          utility_score_sum: 0,
          utility_scored_count: 0,
          utility_tier_counts: opts.isUtility ? createEmptyUtilityTierMap() : null,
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
      if (opts.isUtility && utilTier) {
        cell.utility_tier_counts[utilTier] = (cell.utility_tier_counts[utilTier] || 0) + w;
        const sc = utilTier !== 'neutral_insufficient' ? toFinite(pt.utility_score) : null;
        if (sc !== null) {
          cell.utility_score_sum += sc * w;
          cell.utility_scored_count += w;
        }
      }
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
            if (cell.utility_impact_tier) {
              singleOut.utility_impact_tier = cell.utility_impact_tier;
            }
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
          if (cell.utility_impact_tier) {
            out.utility_impact_tier = cell.utility_impact_tier;
            out.utility_score = cell.utility_impact_tier !== 'neutral_insufficient' && cell.utility_scored_count > 0
              ? Math.round(cell.utility_score_sum / cell.utility_scored_count)
              : null;
            out.tier_counts = cell.utility_tier_counts;
          }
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
    const utilityByTier = createEmptyUtilityTierMap();
    let hasModelC = false;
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
          const tier = normalizeUtilityImpactTier(pt.utility_impact_tier);
          if (tier) {
            hasModelC = true;
            utilityByTier[tier] = (utilityByTier[tier] || 0) + c;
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
      utilityByTier,
      hasModelC,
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
      utilOther: tFn('radar.utilOther', null, 'Other'),
      stackTitle: tFn('radar.stackTitle', null, '{n} events at this spot'),
      stackClose: tFn('radar.stackClose', null, 'Close list'),
      stackHint: tFn('radar.stackHint', null, 'Scroll to pick an event'),
      utilFailed: tFn('radar.utilFailed', null, 'Failed (×)'),
      utilEffective: tFn('radar.utilEffective', null, 'Effective'),
      utilReasonMidair: tFn('radar.utilReasonMidair', null, 'Popped in mid-air (no fire)'),
      utilReasonZeroDmg: tFn('radar.utilReasonZeroDmg', null, '0 enemy damage'),
      utilReasonZeroBlind: tFn('radar.utilReasonZeroBlind', null, '0 enemies blinded'),
      utilTierFilterAria: tFn('utilityModelC.tierFilterAria', null, 'Filter utility effectiveness tier'),
      utilAllTiers: tFn('utilityModelC.allTiers', null, 'All Tiers'),
      utilScoreLabel: tFn('utilityModelC.scoreLabel', null, 'Model C Score'),
      utilConfidenceLabel: tFn('utilityModelC.confidenceLabel', null, 'Confidence'),
      utilReasonsLabel: tFn('utilityModelC.reasonsLabel', null, 'Reason Tags'),
      utilNoScoreNote: tFn('utilityModelC.noScoreNote', null, 'No numeric score (insufficient evidence)'),
      utilTierDirect: tFn('utilityModelC.direct_impact', null, 'Direct Impact'),
      utilTierDenial: tFn('utilityModelC.tactical_denial', null, 'Tactical Denial'),
      utilTierNeutral: tFn('utilityModelC.neutral_insufficient', null, 'Neutral / Insufficient'),
      utilTierWasted: tFn('utilityModelC.wasted_failed', null, 'Wasted / Failed'),
      utilConfHigh: tFn('utilityModelC.confidence_high', null, 'High'),
      utilConfMedium: tFn('utilityModelC.confidence_medium', null, 'Medium'),
      utilConfLow: tFn('utilityModelC.confidence_low', null, 'Low'),
      utilConfNone: tFn('utilityModelC.confidence_none', null, 'Unknown'),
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
    const coachSceneContext = {
      schema_version: '6.0.0',
      source_page: opts.sourcePage || 'radar_overview',
      matchId: dataset?.matchId || opts.matchId || null,
      roundNumber: Number.isInteger(Number(viewState?.roundFilter)) && Number(viewState?.roundFilter) > 0
        ? Math.round(Number(viewState.roundFilter))
        : null,
      tick: null,
      sec: null,
      eventId: null,
      mistakeCode: null,
      focusPlayerId: focusScope === 'player' ? (dataset?.focusPlayerId || opts.focusPlayerId || null) : null,
      mapName: String(dataset?.mapKey || mapLabel || '') || null,
      callout: zoneName || null,
      utilityImpactTier: null,
      roundOutcomeReason: null,
      criticalMomentId: null,
      nearbyEvents: [],
      locale: locale === 'en' ? 'en' : 'fa',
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
      return { prompt: prompt.slice(0, 880), displayText, radarFocus, coachSceneContext };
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
    return { prompt: prompt.slice(0, 880), displayText, radarFocus, coachSceneContext };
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
      tierFilter: normalizeUtilityImpactTier(viewState?.utilityTierFilter) || 'all',
    };
  }

  function formatUtilityTierLabel(tier, isFa = getLocale() === 'fa') {
    const tKey = normalizeUtilityImpactTier(tier);
    if (!tKey) return '';
    const L = defaultLabels();
    if (tKey === 'direct_impact') return L.utilTierDirect || (isFa ? UTILITY_TIER_STYLE.direct_impact.fa : UTILITY_TIER_STYLE.direct_impact.en);
    if (tKey === 'tactical_denial') return L.utilTierDenial || (isFa ? UTILITY_TIER_STYLE.tactical_denial.fa : UTILITY_TIER_STYLE.tactical_denial.en);
    if (tKey === 'neutral_insufficient') return L.utilTierNeutral || (isFa ? UTILITY_TIER_STYLE.neutral_insufficient.fa : UTILITY_TIER_STYLE.neutral_insufficient.en);
    return L.utilTierWasted || (isFa ? UTILITY_TIER_STYLE.wasted_failed.fa : UTILITY_TIER_STYLE.wasted_failed.en);
  }

  function formatUtilityConfidenceLabel(conf, isFa = getLocale() === 'fa') {
    const c = String(conf || '').trim().toLowerCase();
    const L = defaultLabels();
    if (c === 'high') return L.utilConfHigh || (isFa ? 'بالا' : 'High');
    if (c === 'medium') return L.utilConfMedium || (isFa ? 'متوسط' : 'Medium');
    if (c === 'low') return L.utilConfLow || (isFa ? 'کم' : 'Low');
    return L.utilConfNone || (isFa ? 'نامشخص' : 'Unknown');
  }

  const MODEL_C_REASON_FALLBACK = {
    en: {
      midair_pop: 'Popped mid-air',
      burn_kill: 'Burn kill',
      direct_burn_dmg: 'Direct burn damage',
      burn_chip_dmg: 'Burn chip damage',
      choke_denied: 'Choke denied',
      choke_pressure: 'Choke pressure',
      choke_preventive: 'Preventive choke cover',
      choke_smoke: 'Choke smoke',
      choke_smoke_unverified: 'Unverified choke smoke',
      sightline_blocked: 'Sightline blocked',
      preventive_cover: 'Preventive cover',
      no_sightline_blocked: 'No sightline blocked',
      enemy_halted: 'Enemy halted',
      enemy_retreated: 'Enemy retreated',
      enemy_rerouted: 'Enemy rerouted',
      pushed_through_smoke: 'Pushed through smoke',
      enemy_pushed_fire: 'Entered fire',
      area_contested: 'Area contested',
      area_pressure: 'Area pressure',
      empty_zone: 'Empty zone',
      enemy_unaffected: 'Enemy unaffected',
      no_enemy_pressure: 'No enemy pressure',
      zero_direct_dmg: '0 direct damage',
      low_direct_dmg: 'Low direct damage',
      missed_target: 'Missed target',
      insufficient_evidence: 'Insufficient evidence',
      flash_assist: 'Flash assist',
      flash_kill_followup: 'Flash kill follow-up',
      enemy_blinded_full: 'Full enemy blind',
      enemy_blinded_brief: 'Brief enemy blind',
      multi_enemy_flash: 'Multi-enemy flash',
      team_flash_penalty: 'Team flash penalty',
      team_flash: 'Team flash',
      self_flash: 'Self flash',
      minimal_enemy_blind: 'Minimal enemy blind',
      zero_enemy_blind: '0 enemies blinded',
      he_smoke_break: 'HE smoke break',
      he_high_dmg: 'High HE damage',
      he_kill: 'HE kill',
      he_chip_dmg: 'HE chip damage',
      nuke_door_break: 'Door break HE',
      coordinated_he_exec: 'Coordinated HE exec',
      post_plant_cover: 'Post-plant cover smoke',
      redundant_smoke: 'Redundant smoke',
      no_followup_dmg: 'No follow-up damage',
      insufficient_flash_blind: 'Too brief to flash',
      decoy_dmg: 'Decoy damage',
      decoy_bait: 'Decoy bait',
      decoy_unverifiable: 'Decoy (distraction / neutral)',
      unsupported_utility_type: 'Unsupported grenade type',
    },
    fa: {
      midair_pop: 'انفجار در هوا',
      burn_kill: 'کیل با آتش',
      direct_burn_dmg: 'دمیج مستقیم آتش',
      burn_chip_dmg: 'دمیج جزئی آتش',
      choke_denied: 'مسدودسازی گلوگاه',
      choke_pressure: 'فشار روی گلوگاه',
      choke_preventive: 'پوشش پیشگیرانه گلوگاه',
      choke_smoke: 'اسموک روی گلوگاه',
      choke_smoke_unverified: 'اسموک گلوگاه (تأییدنشده)',
      sightline_blocked: 'مسدودسازی خط دید',
      preventive_cover: 'کاور پیشگیرانه',
      no_sightline_blocked: 'بدون بستن خط دید',
      enemy_halted: 'توقف حریف',
      enemy_retreated: 'عقب‌نشینی حریف',
      enemy_rerouted: 'تغییر مسیر حریف',
      pushed_through_smoke: 'عبور حریف از اسموک',
      enemy_pushed_fire: 'ورود حریف به آتش',
      area_contested: 'ناحیه درگیر',
      area_pressure: 'فشار ناحیه‌ای',
      empty_zone: 'ناحیهٔ خالی',
      enemy_unaffected: 'حریف بدون اثر',
      no_enemy_pressure: 'بدون فشار حریف',
      zero_direct_dmg: '۰ دمیج مستقیم',
      low_direct_dmg: 'دمیج مستقیم کم',
      missed_target: 'خارج از هدف',
      insufficient_evidence: 'شواهد ناکافی',
      flash_assist: 'اسیست فلش',
      flash_kill_followup: 'کیل پس از فلش',
      enemy_blinded_full: 'کورشدن کامل دشمن',
      enemy_blinded_brief: 'کورشدن کوتاه دشمن',
      multi_enemy_flash: 'فلش چنددشمنی',
      team_flash_penalty: 'جریمهٔ فلش هم‌تیمی',
      team_flash: 'فلش هم‌تیمی',
      self_flash: 'فلش خودی',
      minimal_enemy_blind: 'اثر فلش حداقلی',
      zero_enemy_blind: '۰ دشمن فلش‌شده',
      he_smoke_break: 'شکستن اسموک با HE',
      he_high_dmg: 'دمیج بالای HE',
      he_kill: 'کیل با HE',
      he_chip_dmg: 'دمیج جزئی HE',
      nuke_door_break: 'باز کردن در (Squeaky)',
      coordinated_he_exec: 'اجرای هماهنگ HE',
      post_plant_cover: 'اسموک کاور پس از پلنت',
      redundant_smoke: 'اسموک تکراری',
      no_followup_dmg: 'بدون دمیج پیرو',
      insufficient_flash_blind: 'فلش خیلی کوتاه',
      decoy_dmg: 'دمیج دکوی',
      decoy_bait: 'فریب با دکوی',
      decoy_unverifiable: 'دیکوی (حواس‌پرتی / خنثی)',
      unsupported_utility_type: 'نوع نارنجک پشتیبانی‌نشده',
    },
  };

  function formatUtilityReasonTag(tag, isFa = getLocale() === 'fa') {
    const key = String(tag || '').trim().toLowerCase();
    if (!key) return '';
    const tFn = (k, params, fb) => {
      if (globalRef?.CS2I18n && typeof globalRef.CS2I18n.t === 'function') {
        const res = globalRef.CS2I18n.t(k, params);
        if (res && res !== k) return res;
      }
      return fb;
    };
    const delayMatch = /^rush_delayed_(\d+)s$/.exec(key);
    if (delayMatch) {
      const sec = delayMatch[1];
      return tFn('utilityModelC.rushDelayedTpl', { sec }, isFa ? `تأخیر راش (${sec} ثانیه)` : `Rush delayed (${sec}s)`);
    }
    const i18nKey = `utilityModelC.reason_${key}`;
    const fb = (isFa ? MODEL_C_REASON_FALLBACK.fa[key] : MODEL_C_REASON_FALLBACK.en[key]) || key.replace(/_/g, ' ');
    return tFn(i18nKey, null, fb);
  }

  function formatUtilityModelCTooltipText(pt, isFa, L) {
    const tier = normalizeUtilityImpactTier(pt?.utility_impact_tier);
    if (!tier) return '';
    const tierLabel = formatUtilityTierLabel(tier, isFa);
    const scoreText = tier !== 'neutral_insufficient' && toFinite(pt?.utility_score) !== null
      ? `${Math.round(toFinite(pt.utility_score))}/100`
      : '—';
    const tags = sanitizeReasonTags(pt?.reason_tags)
      .slice(0, 3)
      .map((tag) => formatUtilityReasonTag(tag, isFa))
      .filter(Boolean);
    return `${tierLabel} (${scoreText})${tags.length ? ` — ${tags.join('، ')}` : ''}`;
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
          const tier = normalizeUtilityImpactTier(pt.utility_impact_tier);
          if (utilFilter.tierFilter !== 'all' && tier !== utilFilter.tierFilter) return false;
          if (utilFilter.failedOnly && !(isFailed || tier === 'wasted_failed')) return false;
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
      const utilTier = type === 'utility' ? normalizeUtilityImpactTier(pt.utility_impact_tier) : null;
      const utilTierStyle = utilTier ? UTILITY_TIER_STYLE[utilTier] : null;
      const isUtilFailed = type === 'utility'
        ? Boolean(pt.failed || utilTier === 'wasted_failed' || (Number(pt.failed_count) > 0 && Number(pt.failed_count) >= w))
        : false;
      const modelCTooltip = utilTier ? formatUtilityModelCTooltipText(pt, isFa, L) : '';

      const titleParts = [
        type === 'kills'
          ? 'Kill'
          : type === 'deaths'
            ? 'Death'
            : type === 'bomb_plants'
              ? 'Bomb Plant'
              : modelCTooltip
                ? `${formatUtilitySubtypeLabel(utilSub, isFa)} · ${modelCTooltip}`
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
      // utility (typed + Model C outcome halo + optional failed × marker)
      const strokeCol = utilStyle?.stroke || '#38bdf8';
      const fillCol = isUtilFailed
        ? 'rgba(239, 68, 68, 0.22)'
        : (utilTierStyle?.fill || utilStyle?.fill || 'rgba(56,189,248,0.22)');
      const textCol = utilStyle?.text || '#bae6fd';
      const tierHalo = utilTierStyle
        ? `<circle cx="${x}" cy="${y}" r="${(radius + 4.2).toFixed(1)}" fill="none" stroke="${utilTierStyle.stroke}" stroke-width="2.2"${utilTier === 'neutral_insufficient' ? ' stroke-dasharray="3 2.5"' : ''} opacity="0.92"></circle>`
        : '';
      const arm = Math.max(5.2, radius * 0.52);
      const centerMark = isUtilFailed
        ? `<line x1="${(x - arm).toFixed(1)}" y1="${(y - arm).toFixed(1)}" x2="${(x + arm).toFixed(1)}" y2="${(y + arm).toFixed(1)}" stroke="#ff6b72" stroke-width="2.5" stroke-linecap="round"></line>
           <line x1="${(x + arm).toFixed(1)}" y1="${(y - arm).toFixed(1)}" x2="${(x - arm).toFixed(1)}" y2="${(y + arm).toFixed(1)}" stroke="#ff6b72" stroke-width="2.5" stroke-linecap="round"></line>
           ${w > 1 ? `<text x="${(x + radius + 3).toFixed(1)}" y="${(y - radius + 4).toFixed(1)}" font-size="10.5" font-weight="900" fill="${textCol}" stroke="#090d11" stroke-width="3" paint-order="stroke">${w}</text>` : ''}`
        : `<text x="${x}" y="${y + 3.5}" text-anchor="middle" font-size="${w > 1 ? '10' : '8.5'}" font-weight="900" fill="${textCol}">${w > 1 ? w : (utilStyle?.short || 'U')}</text>`;
      return `<g class="cs2-rm-pt is-utility is-util-${escHtml(utilSub)}${utilTier ? ` is-tier-${escHtml(utilTier)}` : ''}${isUtilFailed ? ' is-util-failed' : ''}${isSelected ? ' is-selected' : ''}" data-callout="${escHtml(callout)}" data-pt-type="utility" data-pt-idx="${rawIdx}" data-util-subtype="${escHtml(utilSub)}"${utilTier ? ` data-util-tier="${escHtml(utilTier)}"` : ''} data-util-failed="${isUtilFailed ? '1' : '0'}" opacity="${opacity}">
        <title>${escHtml(titleParts)}</title>
        <circle cx="${x}" cy="${y}" r="${hitR}" fill="rgba(0,0,0,0.001)" class="cs2-rm-hit"></circle>
        ${selRing}
        ${tierHalo}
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

    const replayMode = Boolean(renderOpts.replayMode || viewState.replayMode);
    const replayFrame = renderOpts.replayFrame || viewState.replayFrame || null;
    const replayPlayersInput = Array.isArray(renderOpts.replayPlayers)
      ? renderOpts.replayPlayers
      : (Array.isArray(replayFrame?.players) ? replayFrame.players : null);
    const utilitySvg = !replayMode && layers.utility ? renderRadarMarkersSvg(dataset.points.utility, 'utility', levelFilter, activeZone, selectedEvent, viewState) : '';
    const plantsSvg = !replayMode && layers.bomb_plants ? renderRadarMarkersSvg(dataset.points.bomb_plants, 'bomb_plants', levelFilter, activeZone, selectedEvent, viewState) : '';
    const deathsSvg = !replayMode && layers.deaths ? renderRadarMarkersSvg(dataset.points.deaths, 'deaths', levelFilter, activeZone, selectedEvent, viewState) : '';
    const killsSvg = !replayMode && layers.kills ? renderRadarMarkersSvg(dataset.points.kills, 'kills', levelFilter, activeZone, selectedEvent, viewState) : '';
    const vectorSvg = !replayMode ? renderRadarVectorOverlaySvg(selectedEvent, getLocale() === 'fa') : '';
    const ghostPathSvg = replayMode && renderOpts.showGhostPath && renderOpts.ghostPathData && renderOpts.ghostPathData.available
      ? renderGhostPathOverlaySvg(renderOpts.ghostPathData, { isFa: getLocale() === 'fa' })
      : '';
    const replayEffectsSvg = replayMode && replayFrame
      ? renderReplayEffectsSvg(replayFrame, {
          mapKey: dataset.mapKey,
          levelFilter,
          isMultiLevel: Boolean(dataset.isMultiLevel),
          isFa: getLocale() === 'fa',
        })
      : '';
    const replayPlayersSvg = (replayMode || replayPlayersInput)
      ? renderReplayPlayersSvg(replayPlayersInput || [], {
          mapKey: dataset.mapKey,
          levelFilter,
          isMultiLevel: Boolean(dataset.isMultiLevel),
          bombCarrierId: renderOpts.bombCarrierId || replayFrame?.bombCarrierId || null,
          focusPlayerId: renderOpts.focusPlayerId || viewState.focusPlayerId || null,
          showNames: renderOpts.showReplayNames !== false,
          showWeapons: renderOpts.showReplayWeapons !== false,
          showFov: renderOpts.showReplayFov !== false,
          showHp: renderOpts.showReplayHp !== false,
          isFa: getLocale() === 'fa',
        })
      : '';
    const replayHudSvg = replayMode && replayFrame && renderOpts.showReplayHud !== false
      ? renderReplayHudOverlaySvg(replayFrame, { isFa: getLocale() === 'fa' })
      : '';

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
      ${ghostPathSvg ? `${ghostPathSvg}` : ''}
      ${replayEffectsSvg ? `<g class="cs2-radar-layer-replay-effects" style="pointer-events:none">${replayEffectsSvg}</g>` : ''}
      ${replayPlayersSvg ? `<g class="cs2-radar-layer-replay-players">${replayPlayersSvg}</g>` : ''}
      ${replayHudSvg ? `<g class="cs2-radar-layer-replay-hud" style="pointer-events:none">${replayHudSvg}</g>` : ''}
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
        ${dataset?.counts?.hasModelC ? UTILITY_TIER_ORDER.map((tier) => `<span class="cs2-leg-item"><i class="cs2-glyph is-tier-${tier}" aria-hidden="true"></i>${escHtml(formatUtilityTierLabel(tier, isFa))}</span>`).join('') : ''}
      </div>
    </aside>`;
  }

  function computeVisibleUtilitySummary(dataset, levelFilter = 'all', viewState = {}) {
    const uList = Array.isArray(dataset?.points?.utility) ? dataset.points.utility : [];
    const byType = createEmptyUtilityTypeMap();
    const byTier = createEmptyUtilityTierMap();
    const filter = resolveUtilityViewFilter(viewState);
    let hasModelC = false;
    let total = 0;
    let visible = 0;
    let failed = 0;
    for (let i = 0; i < uList.length; i += 1) {
      const pt = uList[i];
      if (!pt) continue;
      if (levelFilter === 'upper' && pt.level === 'lower') continue;
      if (levelFilter === 'lower' && pt.level === 'upper') continue;
      const w = Math.max(1, Math.round(Number(pt.count) || 1));
      const sub = normalizeUtilitySubtype(pt.utility_subtype || pt.utility_type);
      const tier = normalizeUtilityImpactTier(pt.utility_impact_tier);
      const fc = pt.failed ? w : Math.min(w, Math.max(0, Math.round(Number(pt.failed_count) || 0)));
      const isFailed = Boolean(pt.failed || tier === 'wasted_failed' || (fc > 0 && fc >= w));
      total += w;
      byType[sub] = (byType[sub] || 0) + w;
      if (tier) {
        hasModelC = true;
        byTier[tier] = (byTier[tier] || 0) + w;
      }
      if (fc > 0) failed += fc;
      if (filter.subtypes[sub] === false) continue;
      if (filter.tierFilter !== 'all' && tier !== filter.tierFilter) continue;
      if (filter.failedOnly && !isFailed) continue;
      visible += w;
    }
    const isFiltered =
      Object.values(filter.subtypes).some((v) => v === false) ||
      filter.failedOnly ||
      filter.tierFilter !== 'all';
    return { total, visible, failed, byType, byTier, hasModelC, isFiltered };
  }

  function renderUtilitySubbarHtml(dataset, viewState = {}, radarId = '', isFs = false) {
    const L = defaultLabels();
    const isFa = getLocale() === 'fa';
    const levelFilter = dataset?.isMultiLevel && ['all', 'upper', 'lower'].includes(viewState.levelFilter)
      ? viewState.levelFilter
      : 'all';
    const utilSum = computeVisibleUtilitySummary(dataset, levelFilter, viewState);
    const ubt = utilSum.byType;
    const uFailed = utilSum.failed;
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
    if ((ubt.other || 0) > 0) {
      items.push(['other', L.utilOther || L.layerUtility, 'is-util', ubt.other || 0]);
    }
    const chipAttr = (sub) => isFs
      ? `data-fs-util-subtype="${sub}"`
      : `data-radar-action="toggle-util-subtype" data-util-subtype="${sub}" data-radar-id="${escHtml(radarId)}"`;
    const failAttr = isFs
      ? `data-fs-util-failed="1"`
      : `data-radar-action="toggle-util-failed" data-radar-id="${escHtml(radarId)}"`;
    const tierAttr = (tier) => isFs
      ? `data-fs-util-tier="${tier}"`
      : `data-radar-action="set-util-tier" data-util-tier="${tier}" data-radar-id="${escHtml(radarId)}"`;

    const tierBarHtml = utilSum.hasModelC
      ? `<div class="cs2-radar-util-tierbar" role="group" aria-label="${escHtml(L.utilTierFilterAria)}">
          <button type="button" class="cs2-radar-util-tier-chip is-tier-all${filter.tierFilter === 'all' ? ' active' : ''}" aria-pressed="${filter.tierFilter === 'all'}" ${tierAttr('all')}>
            <span>${escHtml(L.utilAllTiers)}</span>
            <b class="tnum">${utilSum.total}</b>
          </button>
          ${UTILITY_TIER_ORDER.map((tier) => {
            const cnt = utilSum.byTier[tier] || 0;
            const active = filter.tierFilter === tier;
            return `<button type="button" class="cs2-radar-util-tier-chip is-tier-${tier}${active ? ' active' : ''}" aria-pressed="${active}" ${tierAttr(tier)}>
              <i class="cs2-glyph is-tier-${tier}" aria-hidden="true"></i>
              <span>${escHtml(formatUtilityTierLabel(tier, isFa))}</span>
              <b class="tnum">${cnt}</b>
            </button>`;
          }).join('')}
        </div>`
      : '';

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
      ${tierBarHtml}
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

    const utilSummary = computeVisibleUtilitySummary(dataset, levelFilter, viewState);
    const utilBadgeText = utilSummary.isFiltered
      ? `${utilSummary.visible}/${utilSummary.total}`
      : String(utilSummary.total);

    const activeLayersCount =
      (layers.kills ? counts.kills : 0) +
      (layers.deaths ? counts.deaths : 0) +
      (layers.bomb_plants ? counts.bomb_plants : 0) +
      (layers.utility ? utilSummary.visible : 0);

    const showReplayBtn = Boolean(opts.hasReplay);
    const replayLabel = getLocale() === 'fa' ? 'پخش راند' : 'Round Replay';
    const replayBtnHtml = showReplayBtn
      ? `<button type="button" class="cs2-radar-layer-btn is-replay" data-radar-action="open-replay" data-radar-id="${escHtml(radarId)}" aria-label="${escHtml(replayLabel)}">
          <i class="cs2-glyph is-replay" aria-hidden="true">▶</i>
          <span>${escHtml(replayLabel)}</span>
        </button>`
      : '';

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
        ${replayBtnHtml}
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
          <b class="tnum">${escHtml(utilBadgeText)}</b>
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
      ? `این رویداد روی رادار مپ ${mapLabel} را تحلیل کن: نوع رویداد «${typeFa}» در زون «${zone}»${metaStr ? ` (${metaStr})` : ''}. از نظر پوزیشنینگ، تصمیم‌گیری و تایمینگ چه نکته‌ای داشت، دفعه بعد چطور بهتر بازی کنم و نقشهٔ اصلاحی آن را روی تخته تاکتیک رسم کن.`
      : `Analyze this 2D radar event on ${mapLabel}: ${typeEn} at "${zone}"${metaStr ? ` (${metaStr})` : ''}. What went right or wrong in positioning, timing, or utility, how should I adjust next time, and draw a corrective diagram on the Strat Board.`;
    const radarFocus = {
      mapKey: dataset?.mapKey || '',
      mapLabel,
      zoneName: pt.area_callout || '',
      eventType: type,
      levelFilter: viewState?.levelFilter || 'all',
      roundNumber: pt.round_number || null,
      weapon: pt.weapon || null,
    };
    const evSnap = buildCompactLiveSceneSnapshot({
      mapKey: dataset?.mapKey || mapLabel,
      level: pt.level || (viewState?.levelFilter === 'upper' || viewState?.levelFilter === 'lower' ? viewState.levelFilter : null),
      roundNumber: pt.round_number,
      tick: pt.tick,
      sec: pt.sec,
      focusPlayerId: viewState?.focusScope === 'player' ? (dataset?.focusPlayerId || opts.focusPlayerId || null) : null,
      selectedEvent: evInfo,
      rawRound: opts.rawRound || null,
      quantization: opts.quantization,
    });
    const coachSceneContext = {
      schema_version: '6.0.0',
      source_page: opts.sourcePage || 'radar_overview',
      matchId: dataset?.matchId || opts.matchId || null,
      roundNumber: pt.round_number != null && Number.isFinite(Number(pt.round_number)) && Number(pt.round_number) > 0
        ? Math.round(Number(pt.round_number))
        : null,
      tick: pt.tick != null && Number.isFinite(Number(pt.tick)) ? Math.round(Number(pt.tick)) : null,
      sec: pt.sec != null && Number.isFinite(Number(pt.sec)) ? Math.round(Number(pt.sec) * 10) / 10 : null,
      eventId: pt.event_id || pt.throw_id || pt.id || null,
      mistakeCode: pt.mistake_code || null,
      focusPlayerId: viewState?.focusScope === 'player' ? (dataset?.focusPlayerId || opts.focusPlayerId || null) : null,
      mapName: String(dataset?.mapKey || mapLabel || '') || null,
      callout: pt.area_callout || null,
      utilityImpactTier: pt.utility_impact_tier || pt.impact_tier || null,
      roundOutcomeReason: pt.round_outcome_reason || null,
      criticalMomentId: pt.critical_moment_id || null,
      nearbyEvents: [],
      ...(evSnap ? { sceneSnapshot: evSnap } : {}),
      locale: isFa ? 'fa' : 'en',
    };
    return { prompt: prompt.slice(0, 880), displayText: `${typeEn} @ ${zone}`, radarFocus, coachSceneContext };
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
      ? `جای‌گیری (پوزیشنینگ) من در این رویداد روی مپ ${mapLabel} را بررسی کن: «${typeFa}» در زون «${zone}»${metaStr ? ` (${metaStr})` : ''}. آیا جای‌گیری درست بود؟ بگو چطور باعث این نتیجه شد و زاویه و مسیر اصلاحی آن را روی تخته تاکتیک رسم کن.`
      : `Analyze my positioning in this event on ${mapLabel}: ${typeEn} at "${zone}"${metaStr ? ` (${metaStr})` : ''}. Was my positioning right? Explain how it led to this outcome and draw the corrective angle/path on the Strat Board.`;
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
    const posSnap = buildCompactLiveSceneSnapshot({
      mapKey: dataset?.mapKey || mapLabel,
      level: pt.level || (viewState?.levelFilter === 'upper' || viewState?.levelFilter === 'lower' ? viewState.levelFilter : null),
      roundNumber: pt.round_number,
      tick: pt.tick,
      sec: pt.sec,
      focusPlayerId: viewState?.focusScope === 'player' ? (dataset?.focusPlayerId || opts.focusPlayerId || null) : null,
      selectedEvent: evInfo,
      rawRound: opts.rawRound || null,
      quantization: opts.quantization,
    });
    const coachSceneContext = {
      schema_version: '6.0.0',
      source_page: opts.sourcePage || 'radar_overview',
      matchId: dataset?.matchId || opts.matchId || null,
      roundNumber: pt.round_number != null && Number.isFinite(Number(pt.round_number)) && Number(pt.round_number) > 0
        ? Math.round(Number(pt.round_number))
        : null,
      tick: pt.tick != null && Number.isFinite(Number(pt.tick)) ? Math.round(Number(pt.tick)) : null,
      sec: pt.sec != null && Number.isFinite(Number(pt.sec)) ? Math.round(Number(pt.sec) * 10) / 10 : null,
      eventId: pt.event_id || pt.throw_id || pt.id || null,
      mistakeCode: pt.mistake_code || null,
      focusPlayerId: viewState?.focusScope === 'player' ? (dataset?.focusPlayerId || opts.focusPlayerId || null) : null,
      mapName: String(dataset?.mapKey || mapLabel || '') || null,
      callout: pt.area_callout || null,
      utilityImpactTier: pt.utility_impact_tier || pt.impact_tier || null,
      roundOutcomeReason: pt.round_outcome_reason || null,
      criticalMomentId: pt.critical_moment_id || null,
      nearbyEvents: [],
      ...(posSnap ? { sceneSnapshot: posSnap } : {}),
      locale: isFa ? 'fa' : 'en',
    };
    return { prompt: prompt.slice(0, 920), displayText: `${isFa ? 'جای‌گیری' : 'Positioning'}: ${typeEn} @ ${zone}`, radarFocus, coachSceneContext };
  }

  const LINEUP_THROW_TYPES = ['standing', 'jumpthrow', 'w_jumpthrow', 'running', 'crouch'];

  function mapSubtypeToLineupUtilityType(rawSub) {
    const sub = normalizeUtilitySubtype(rawSub);
    if (sub === 'smokegrenade') return 'smoke';
    if (sub === 'flashbang') return 'flash';
    if (sub === 'molotov_inc') return 'molotov';
    if (sub === 'hegrenade') return 'he';
    return null;
  }

  function isSuccessfulUtilityThrowForLineup(pt) {
    if (!pt || typeof pt !== 'object') return false;
    const orX = clampCoord(pt.origin_x);
    const orY = clampCoord(pt.origin_y);
    const rx = clampCoord(pt.radar_x);
    const ry = clampCoord(pt.radar_y);
    if (orX === null || orY === null || rx === null || ry === null) return false;
    const sub = normalizeUtilitySubtype(pt.utility_subtype || pt.utility_type);
    const uType = mapSubtypeToLineupUtilityType(sub);
    if (!uType) return false;
    if (pt.failed === true) return false;
    if (Number(pt.failed_count) > 0 && Number(pt.failed_count) >= Math.max(1, Number(pt.count) || 1) && !Array.isArray(pt.members)) {
      return false;
    }
    if (sub === 'flashbang') {
      const eb = toFinite(pt.enemies_blinded);
      if (eb !== null && eb <= 0) return false;
    } else if (sub === 'molotov_inc' || sub === 'hegrenade') {
      const dmg = toFinite(pt.damage ?? pt.damage_dealt);
      if (dmg !== null && dmg <= 0) return false;
      if (pt.popped_midair || pt.effective === false) return false;
    }
    return true;
  }

  function collectSaveableUtilityThrows(point) {
    if (!point || typeof point !== 'object') return [];
    const rawList = Array.isArray(point.members) && point.members.length > 0 ? point.members : [point];
    const seen = new Set();
    const valid = [];
    for (const item of rawList) {
      if (!isSuccessfulUtilityThrowForLineup(item)) continue;
      const sub = normalizeUtilitySubtype(item.utility_subtype || item.utility_type || point.utility_subtype || point.utility_type);
      const uType = mapSubtypeToLineupUtilityType(sub);
      const key = `${item.round_number ?? 0}:${uType}:${Math.round(item.origin_x)}_${Math.round(item.origin_y)}:${Math.round(item.radar_x)}_${Math.round(item.radar_y)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      valid.push(item);
    }
    valid.sort((a, b) => {
      const aImpact = (Number(a.enemies_blinded) > 0 ? 100 + Number(a.enemies_blinded) * 10 : 0) + (Number(a.damage ?? a.damage_dealt) || 0);
      const bImpact = (Number(b.enemies_blinded) > 0 ? 100 + Number(b.enemies_blinded) * 10 : 0) + (Number(b.damage ?? b.damage_dealt) || 0);
      if (bImpact !== aImpact) return bImpact - aImpact;
      return (Number(a.round_number) || 0) - (Number(b.round_number) || 0);
    });
    return valid;
  }

  function buildPersonalLineupDraftFromUtilityEvent(pointOrMember, dataset, opts = {}) {
    if (!isSuccessfulUtilityThrowForLineup(pointOrMember)) return null;
    const pt = pointOrMember;
    const rawMap = dataset?.mapKey || dataset?.rawMapName || opts.map || opts.mapName || '';
    const mapKey = normalizeMapKey(rawMap) || (String(rawMap).toLowerCase().startsWith('de_') ? String(rawMap).toLowerCase() : `de_${String(rawMap || 'mirage').toLowerCase().replace(/^de_/, '')}`);
    const slug = mapKey.replace(/^de_/, '') || 'mirage';
    const sub = normalizeUtilitySubtype(pt.utility_subtype || pt.utility_type);
    const utilityType = mapSubtypeToLineupUtilityType(sub);
    if (!utilityType) return null;

    const orX = clampCoord(pt.origin_x);
    const orY = clampCoord(pt.origin_y);
    const rx = clampCoord(pt.radar_x);
    const ry = clampCoord(pt.radar_y);
    if (orX === null || orY === null || rx === null || ry === null) return null;

    const originLevel = pt.origin_level === 'upper' || pt.origin_level === 'lower' ? pt.origin_level : null;
    const landLevel = pt.level === 'upper' || pt.level === 'lower' ? pt.level : null;
    const fromCallout = String(
      pt.origin_callout || resolvePointCalloutName(mapKey, { radar_x: orX, radar_y: orY, level: originLevel }) || ''
    ).trim();
    const toCallout = String(
      pt.area_callout || resolvePointCalloutName(mapKey, { radar_x: rx, radar_y: ry, level: landLevel }) || ''
    ).trim();
    const side = String(pt.side || '').trim().toUpperCase() === 'CT' ? 'CT' : 'T';
    const throwTypeRaw = String(opts.throwType || opts.throw_type || 'standing').trim().toLowerCase();
    const throwType = LINEUP_THROW_TYPES.includes(throwTypeRaw) ? throwTypeRaw : 'standing';

    const standWorld = pt.origin_world_pos && toFinite(pt.origin_world_pos.x) !== null && toFinite(pt.origin_world_pos.y) !== null
      ? {
          x: Math.round(toFinite(pt.origin_world_pos.x) * 10) / 10,
          y: Math.round(toFinite(pt.origin_world_pos.y) * 10) / 10,
          z: Math.round((toFinite(pt.origin_world_pos.z) ?? 0) * 10) / 10,
        }
      : null;
    const landWorld = pt.world_pos && toFinite(pt.world_pos.x) !== null && toFinite(pt.world_pos.y) !== null
      ? {
          x: Math.round(toFinite(pt.world_pos.x) * 10) / 10,
          y: Math.round(toFinite(pt.world_pos.y) * 10) / 10,
          z: Math.round((toFinite(pt.world_pos.z) ?? 0) * 10) / 10,
        }
      : null;

    let practiceCmd = '';
    if (standWorld) {
      let yawDeg = 0;
      if (landWorld && (landWorld.x !== standWorld.x || landWorld.y !== standWorld.y)) {
        yawDeg = Math.round((Math.atan2(landWorld.y - standWorld.y, landWorld.x - standWorld.x) * 180) / Math.PI * 100) / 100;
      } else if (rx !== orX || ry !== orY) {
        yawDeg = Math.round((Math.atan2(-(ry - orY), rx - orX) * 180) / Math.PI * 100) / 100;
      }
      practiceCmd = `setpos ${standWorld.x} ${standWorld.y} ${standWorld.z}; setang -20.00 ${yawDeg.toFixed(2)} 0;`;
    }

    const utilNames = {
      smoke: { en: 'Smoke', fa: 'اسموک' },
      flash: { en: 'Flash', fa: 'فلش' },
      molotov: { en: 'Molotov', fa: 'مولوتف' },
      he: { en: 'HE Grenade', fa: 'نارنجک HE' },
    }[utilityType];
    const customTitle = String(opts.customTitle || opts.title || '').trim().slice(0, 120);
    const defaultEn = `${utilNames.en}: ${fromCallout || 'Origin'} → ${toCallout || 'Target'}`;
    const defaultFa = `${utilNames.fa} ${fromCallout || 'مبدأ'} به ${toCallout || 'هدف'}`;
    const titleEn = customTitle || defaultEn;
    const titleFa = customTitle || defaultFa;

    const roundNum = toFinite(pt.round_number);
    const eb = toFinite(pt.enemies_blinded);
    const dmg = toFinite(pt.damage ?? pt.damage_dealt);
    const cuePartsEn = [];
    const cuePartsFa = [];
    if (roundNum != null) {
      cuePartsEn.push(`R${roundNum}`);
      cuePartsFa.push(`راند ${roundNum}`);
    }
    if (eb != null && eb > 0) {
      cuePartsEn.push(`${eb} enemies blinded`);
      cuePartsFa.push(`${eb} دشمن فلش‌شده`);
    }
    if (dmg != null && dmg > 0) {
      cuePartsEn.push(`${dmg} DMG`);
      cuePartsFa.push(`${dmg} دمیج`);
    }
    const extraEn = cuePartsEn.length ? ` (${cuePartsEn.join(', ')})` : '';
    const extraFa = cuePartsFa.length ? ` (${cuePartsFa.join('، ')})` : '';
    const aimCueEn = `Saved from match demo (${fromCallout || `${Math.round(orX)},${Math.round(orY)}`} → ${toCallout || `${Math.round(rx)},${Math.round(ry)}`})${extraEn}.`;
    const aimCueFa = `ذخیره‌شده از دمو (${fromCallout || `${Math.round(orX)},${Math.round(orY)}`} به ${toCallout || `${Math.round(rx)},${Math.round(ry)}`})${extraFa}.`;

    const matchRef = String(opts.matchId || '').trim().slice(0, 80);
    const eventKey = `${matchRef || mapKey}:r${roundNum ?? 0}:${utilityType}:${Math.round(orX)}_${Math.round(orY)}->${Math.round(rx)}_${Math.round(ry)}`;

    return {
      source: 'personal',
      map: mapKey,
      slug,
      side,
      utility_type: utilityType,
      title: customTitle || defaultEn,
      title_fa: titleFa,
      title_en: titleEn,
      from_callout: fromCallout,
      to_callout: toCallout,
      stand_radar_pos: { radar_x: orX, radar_y: orY, level: originLevel },
      land_radar_pos: { radar_x: rx, radar_y: ry, level: landLevel },
      ...(standWorld ? { stand_world_pos: standWorld } : {}),
      ...(landWorld ? { land_world_pos: landWorld } : {}),
      throw_type: throwType,
      tickrate_note: 'CS2 Subtick',
      practice_cmd: practiceCmd,
      aim_cue_fa: aimCueFa,
      aim_cue_en: aimCueEn,
      demoRef: {
        matchId: matchRef,
        roundNumber: roundNum,
        tick: toFinite(pt.tick),
        enemiesBlinded: eb,
        damage: dmg,
        eventKey,
      },
    };
  }

  function formatThrowTypeLabel(tt, isFa = false) {
    const map = {
      standing: isFa ? 'ایستاده (Standing)' : 'Standing',
      jumpthrow: isFa ? 'جامپ‌ترو (Jumpthrow)' : 'Jumpthrow',
      w_jumpthrow: isFa ? 'حرکت جلو + جامپ (W-Jumpthrow)' : 'W-Jumpthrow',
      running: isFa ? 'در حال دویدن (Running)' : 'Running',
      crouch: isFa ? 'نشسته (Crouch)' : 'Crouch',
    };
    return map[tt] || map.standing;
  }

  const STACK_TYPE_ORDER = Object.freeze({ deaths: 0, kills: 1, bomb_plants: 2, utility: 3 });

  function collectOverlappingRadarEvents(stageEl, clientX, clientY, clickedPtEl, dataset) {
    if (!stageEl || typeof stageEl.querySelectorAll !== 'function' || !dataset || !dataset.points) return [];
    const ptNodes = stageEl.querySelectorAll('.cs2-rm-pt');
    if (!ptNodes || ptNodes.length < 2) return [];
    const getCenter = (el) => {
      if (!el) return null;
      const hit = typeof el.querySelector === 'function' ? (el.querySelector('.cs2-rm-hit') || el) : el;
      if (typeof hit.getBoundingClientRect !== 'function') return null;
      const r = hit.getBoundingClientRect();
      return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
    };
    const clickHasCoords = Number.isFinite(clientX) && Number.isFinite(clientY);
    const anchor = clickedPtEl ? getCenter(clickedPtEl) : null;
    if (!anchor && !clickHasCoords) return [];
    const hitRadius = 22;
    const seen = new Set();
    const hits = [];
    ptNodes.forEach((el) => {
      const pType = el.dataset?.ptType || '';
      const pIdx = Number(el.dataset?.ptIdx);
      if (!pType || !Number.isInteger(pIdx)) return;
      const key = `${pType}:${pIdx}`;
      if (seen.has(key)) return;
      const list = dataset.points?.[pType];
      const pt = Array.isArray(list) ? list[pIdx] : null;
      if (!pt) return;
      const center = getCenter(el);
      if (!center) return;
      const dClick = clickHasCoords ? Math.hypot(center.cx - clientX, center.cy - clientY) : Infinity;
      const dAnchor = anchor ? Math.hypot(center.cx - anchor.cx, center.cy - anchor.cy) : Infinity;
      if (el === clickedPtEl || dClick <= hitRadius || dAnchor <= hitRadius) {
        seen.add(key);
        hits.push({ type: pType, idx: pIdx, point: pt, dist: Math.min(dClick, dAnchor) });
      }
    });
    hits.sort((a, b) => {
      const ra = Number.isFinite(Number(a.point.round_number)) && Number(a.point.round_number) > 0 ? Number(a.point.round_number) : 9999;
      const rb = Number.isFinite(Number(b.point.round_number)) && Number(b.point.round_number) > 0 ? Number(b.point.round_number) : 9999;
      if (ra !== rb) return ra - rb;
      const ta = Number.isFinite(Number(a.point.tick)) ? Number(a.point.tick) : 999999999;
      const tb = Number.isFinite(Number(b.point.tick)) ? Number(b.point.tick) : 999999999;
      if (ta !== tb) return ta - tb;
      const oa = STACK_TYPE_ORDER[a.type] ?? 9;
      const ob = STACK_TYPE_ORDER[b.type] ?? 9;
      if (oa !== ob) return oa - ob;
      return a.idx - b.idx;
    });
    return hits;
  }

  function renderEventStackPopoverHtml(stackState, { isFa, L, selectedEvent, isMultiLevel }) {
    if (!stackState || !Array.isArray(stackState.items) || stackState.items.length < 2) return '';
    const typeLabels = {
      kills: isFa ? 'کیل' : 'Kill',
      deaths: isFa ? 'مرگ' : 'Death',
      bomb_plants: isFa ? 'کاشت بمب' : 'Bomb Plant',
      utility: isFa ? 'یوتیلیتی' : 'Utility',
    };
    const itemsHtml = stackState.items.map((item, listIdx) => {
      const pt = item.point || {};
      const isActive = Boolean(selectedEvent && selectedEvent.type === item.type && selectedEvent.idx === item.idx);
      const w = Math.max(1, Number(pt.count) || 1);
      const utilSub = item.type === 'utility' ? normalizeUtilitySubtype(pt.utility_subtype || pt.utility_type) : null;
      const utilTier = item.type === 'utility' ? normalizeUtilityImpactTier(pt.utility_impact_tier) : null;
      const isUtilFailed = item.type === 'utility' && Boolean(pt.failed || utilTier === 'wasted_failed' || (Number(pt.failed_count) > 0 && Number(pt.failed_count) >= w));
      const dotCls = item.type === 'kills'
        ? 'is-kill'
        : item.type === 'deaths'
          ? 'is-death'
          : item.type === 'bomb_plants'
            ? 'is-plant'
            : utilTier
              ? `is-tier-${utilTier}`
              : isUtilFailed
                ? 'is-util-failed'
                : 'is-util';
      const baseLabel = item.type === 'utility'
        ? utilTier
          ? `${formatUtilitySubtypeLabel(utilSub, isFa)} · ${formatUtilityTierLabel(utilTier, isFa)}`
          : `${formatUtilitySubtypeLabel(utilSub, isFa)}${isUtilFailed ? ' (×)' : ''}`
        : (typeLabels[item.type] || item.type);
      const titleText = w > 1 ? `${baseLabel} ×${w}` : baseLabel;
      const metaParts = [];
      if (pt.area_callout) metaParts.push(pt.area_callout);
      if (isMultiLevel && pt.level) metaParts.push(pt.level === 'lower' ? L.deckLower : L.deckUpper);
      const who = item.type === 'kills'
        ? (pt.victim_name || pt.actor_name || '')
        : (pt.actor_name || pt.victim_name || '');
      if (who) metaParts.push(who);
      else if (pt.weapon) metaParts.push(pt.weapon);
      const roundBadge = pt.round_number ? `<span class="cs2-radar-stack-popover__round tnum">R${escHtml(String(pt.round_number))}</span>` : '';
      const dotColorStyle = utilSub && !utilTier && !isUtilFailed && UTILITY_SUBTYPE_STYLE[utilSub]?.stroke
        ? ` style="background:${escHtml(UTILITY_SUBTYPE_STYLE[utilSub].stroke)}"`
        : '';
      return `<button type="button" class="cs2-radar-stack-popover__item${isActive ? ' is-active' : ''}" data-fs-stack-idx="${listIdx}">
        <span class="cs2-radar-stack-popover__dot ${dotCls}"${dotColorStyle} aria-hidden="true"></span>
        <span class="cs2-radar-stack-popover__info">
          <span class="cs2-radar-stack-popover__row">
            <span class="cs2-radar-stack-popover__label">${escHtml(titleText)}</span>
            ${roundBadge}
          </span>
          ${metaParts.length ? `<span class="cs2-radar-stack-popover__meta">${escHtml(metaParts.join(' · '))}</span>` : ''}
        </span>
      </button>`;
    }).join('');
    const titleTpl = formatLabelTpl(L.stackTitle || (isFa ? '{n} رویداد در این نقطه' : '{n} events at this spot'), { n: stackState.items.length });
    return `<div class="cs2-radar-stack-popover" role="listbox" aria-label="${escHtml(titleTpl)}" style="left:${Math.round(stackState.left)}px;top:${Math.round(stackState.top)}px">
      <div class="cs2-radar-stack-popover__head">
        <span class="cs2-radar-stack-popover__title tnum">${escHtml(titleTpl)}</span>
        <button type="button" class="cs2-radar-stack-popover__close" data-fs-stack-close="1" aria-label="${escHtml(L.stackClose || (isFa ? 'بستن فهرست' : 'Close list'))}">✕</button>
      </div>
      <div class="cs2-radar-stack-popover__list">${itemsHtml}</div>
      ${stackState.items.length > 4 ? `<div class="cs2-radar-stack-popover__foot">${escHtml(L.stackHint || (isFa ? 'برای انتخاب رویداد اسکرول کنید' : 'Scroll to pick an event'))}</div>` : ''}
    </div>`;
  }

  function renderFsEventSidePanel(dataset, selectedEvent, viewState, { isFa, L, hasCoach, hasStratBoard = false, lineupCtx = null }) {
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
      const utilTier = selectedEvent.type === 'utility' ? normalizeUtilityImpactTier(pt.utility_impact_tier) : null;
      const isUtilFailed = selectedEvent.type === 'utility' && Boolean(pt.failed || utilTier === 'wasted_failed' || (Number(pt.failed_count) > 0 && Number(pt.failed_count) >= Math.max(1, Number(pt.count) || 1)));
      const modelCReasons = utilTier ? sanitizeReasonTags(pt.reason_tags) : [];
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
      if (utilTier) {
        const scVal = utilTier !== 'neutral_insufficient' && toFinite(pt.utility_score) !== null
          ? `${Math.round(toFinite(pt.utility_score))} / 100`
          : '—';
        rows.push([L.utilScoreLabel, scVal, true]);
        if (pt.utility_confidence) rows.push([L.utilConfidenceLabel, formatUtilityConfidenceLabel(pt.utility_confidence, isFa), false]);
        if (pt.evidence?.delay_sec != null && Number(pt.evidence.delay_sec) > 0) {
          rows.push([isFa ? 'تأخیر ایجادشده' : 'Delay Caused', `${Number(pt.evidence.delay_sec).toFixed(1)} s`, true]);
        }
        if (pt.evidence?.enemy_nearby_count != null && Number(pt.evidence.enemy_nearby_count) > 0) {
          rows.push([isFa ? 'حریفان نزدیک' : 'Nearby Enemies', `${Math.round(Number(pt.evidence.enemy_nearby_count))}`, true]);
        }
      } else if (isUtilFailed) {
        rows.push([isFa ? 'نتیجه یوتیلیتی' : 'Utility Outcome', `${L.utilFailed} — ${describeUtilityFailureReason(pt, L)}`, false]);
      }
      if (pt.enemies_blinded != null) rows.push([isFa ? 'دشمن فلش‌شده' : 'Enemies Blinded', `${pt.enemies_blinded}`, true]);
      if (pt.teammates_blinded != null && pt.teammates_blinded > 0) rows.push([isFa ? 'هم‌تیمی فلش‌شده' : 'Teammates Blinded', `${pt.teammates_blinded}`, true]);
      if (pt.damage != null && (pt.damage > 0 || selectedEvent.type === 'utility')) rows.push([isFa ? 'دمیج' : 'Damage', `${pt.damage}`, true]);
      if (pt.count > 1) rows.push([isFa ? 'تعداد در این نقطه' : 'Stacked Events', `×${pt.count}`, true]);
      rows.push([isFa ? 'مختصات رادار' : 'Coordinates', `${Math.round(pt.radar_x)}, ${Math.round(pt.radar_y)}`, true]);

      const modelCReasonsHtml = modelCReasons.length
        ? `<div class="cs2-radar-fs__reasons" aria-label="${escHtml(L.utilReasonsLabel)}">
            ${modelCReasons.map((tag) => `<span class="cs2-radar-fs__reason-chip">${escHtml(formatUtilityReasonTag(tag, isFa))}</span>`).join('')}
          </div>`
        : (utilTier === 'neutral_insufficient'
            ? `<p class="cs2-radar-fs__reasons-note">${escHtml(L.utilNoScoreNote)}</p>`
            : '');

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

      const saveCandidates = selectedEvent.type === 'utility' && lineupCtx?.enabled && Array.isArray(lineupCtx.candidates)
        ? lineupCtx.candidates
        : [];
      const lineupSaveHtml = saveCandidates.length > 0
        ? (() => {
            const cIdx = Math.max(0, Math.min(saveCandidates.length - 1, Number(lineupCtx.candidateIdx) || 0));
            const activeCand = saveCandidates[cIdx];
            const previewDraft = buildPersonalLineupDraftFromUtilityEvent(activeCand, dataset, {
              matchId: lineupCtx.matchId || '',
              throwType: lineupCtx.throwType || 'standing',
              customTitle: lineupCtx.title || '',
            });
            const evKey = previewDraft?.demoRef?.eventKey || '';
            const isSaved = Boolean(evKey && lineupCtx.savedKeys?.has?.(evKey));
            const formOpen = Boolean(lineupCtx.formOpen);
            const titleValue = lineupCtx.title != null && String(lineupCtx.title).trim() !== ''
              ? String(lineupCtx.title)
              : (isFa ? previewDraft?.title_fa : previewDraft?.title_en) || '';
            const routeText = `${previewDraft?.from_callout || `${Math.round(activeCand.origin_x)},${Math.round(activeCand.origin_y)}`} → ${previewDraft?.to_callout || `${Math.round(activeCand.radar_x)},${Math.round(activeCand.radar_y)}`}`;
            const coordPairText = `(${Math.round(activeCand.origin_x)}, ${Math.round(activeCand.origin_y)}) → (${Math.round(activeCand.radar_x)}, ${Math.round(activeCand.radar_y)})`;

            const candOptionsHtml = saveCandidates.length > 1
              ? saveCandidates.map((cand, idx) => {
                  const subLabel = formatUtilitySubtypeLabel(normalizeUtilitySubtype(cand.utility_subtype || cand.utility_type), isFa);
                  const rPart = cand.round_number ? `R${cand.round_number} · ` : '';
                  const impact = cand.enemies_blinded > 0
                    ? `${cand.enemies_blinded} ${isFa ? 'فلش' : 'blind'}`
                    : (cand.damage > 0 ? `${cand.damage} DMG` : (cand.origin_callout || '—'));
                  return `<option value="${idx}"${idx === cIdx ? ' selected' : ''}>${escHtml(`#${idx + 1} · ${rPart}${subLabel} · ${impact}`)}</option>`;
                }).join('')
              : '';

            const throwOptionsHtml = LINEUP_THROW_TYPES.map((tt) => (
              `<option value="${tt}"${(lineupCtx.throwType || 'standing') === tt ? ' selected' : ''}>${escHtml(formatThrowTypeLabel(tt, isFa))}</option>`
            )).join('');

            const trLineup = (key, fb) => {
              try {
                if (typeof window !== 'undefined' && window.CS2I18n && typeof window.CS2I18n.t === 'function') {
                  const curLoc = typeof window.CS2I18n.getLocale === 'function' ? window.CS2I18n.getLocale() : '';
                  if (!curLoc || curLoc === (isFa ? 'fa' : 'en')) {
                    const out = window.CS2I18n.t(key, {}, fb);
                    if (out && out !== key) return out;
                  }
                }
              } catch (_) {}
              return fb;
            };

            return `
              <div class="cs2-radar-fs__lineup-box" data-fs-lineup-box="1">
                <button type="button" class="cs2-radar-coach-btn cs2-radar-fs__save-lineup-btn${isSaved ? ' is-saved' : ''}" data-fs-action="toggle-save-lineup" aria-expanded="${formOpen ? 'true' : 'false'}">
                  <span>${escHtml(isSaved
                    ? trLineup('lineups.radarSavedBtn', isFa ? '✓ ذخیره به‌عنوان لاین‌آپ شخصی (ذخیره‌شده)' : '✓ Save as personal lineup (Saved)')
                    : trLineup('lineups.radarSaveBtn', isFa ? '★ ذخیره به‌عنوان لاین‌آپ شخصی' : '★ Save as personal lineup'))}</span>
                </button>
                ${formOpen ? `
                  <div class="cs2-radar-fs__lineup-form" data-fs-lineup-form="1">
                    ${saveCandidates.length > 1 ? `
                      <label class="cs2-radar-fs__field">
                        <span>${escHtml(trLineup('lineups.radarSelectThrow', isFa ? 'انتخاب پرتاب' : 'Select throw'))}</span>
                        <select class="input input--sm" data-fs-lineup-throw-select>${candOptionsHtml}</select>
                      </label>` : ''}
                    <label class="cs2-radar-fs__field">
                      <span>${escHtml(trLineup('lineups.radarLineupName', isFa ? 'نام لاین‌آپ' : 'Lineup name'))}</span>
                      <input type="text" class="input input--sm" maxlength="120" data-fs-lineup-title value="${escHtml(titleValue)}" placeholder="${escHtml(trLineup('lineups.radarLineupPlaceholder', isFa ? 'مثلاً: اسموک CT از T Ramp' : 'e.g. CT Smoke from T Ramp'))}" />
                    </label>
                    <label class="cs2-radar-fs__field">
                      <span>${escHtml(trLineup('lineups.radarThrowType', isFa ? 'نوع پرتاب' : 'Throw type'))}</span>
                      <select class="input input--sm" data-fs-lineup-throw-type>${throwOptionsHtml}</select>
                    </label>
                    <div class="cs2-radar-fs__lineup-coords dir-ltr">
                      <span>${escHtml(routeText)}</span>
                      <small>${escHtml(coordPairText)}</small>
                    </div>
                    ${lineupCtx.error ? `<p class="cs2-radar-fs__lineup-err">${escHtml(lineupCtx.error)}</p>` : ''}
                    <div class="cs2-radar-fs__lineup-btns">
                      <button type="button" class="cs2-radar-clear-btn" data-fs-action="cancel-save-lineup"${lineupCtx.saving ? ' disabled' : ''}>${escHtml(trLineup('lineups.cancelBtn', isFa ? 'انصراف' : 'Cancel'))}</button>
                      <button type="button" class="cs2-radar-coach-btn cs2-radar-fs__lineup-submit" data-fs-action="confirm-save-lineup"${lineupCtx.saving ? ' disabled' : ''}>${escHtml(lineupCtx.saving ? trLineup('lineups.saving', isFa ? 'در حال ذخیره...' : 'Saving...') : trLineup('lineups.radarSaveToDrive', isFa ? 'ذخیره در درایو' : 'Save to Drive'))}</button>
                    </div>
                  </div>` : ''}
              </div>`;
          })()
        : '';

      return `<aside class="cs2-radar-fs__side" aria-label="${escHtml(isFa ? 'جزئیات رویداد' : 'Event details')}">
        <div class="cs2-radar-fs__side-head">
          <span class="cs2-radar-fs__badge ${utilTier ? `is-tier-${escHtml(utilTier)}` : (isUtilFailed ? 'is-util-failed' : meta.cls)}">${escHtml(utilTier ? `${formatUtilitySubtypeLabel(utilSub, isFa)} · ${formatUtilityTierLabel(utilTier, isFa)}` : (isUtilFailed ? `${formatUtilitySubtypeLabel(utilSub, isFa)} · ${L.utilFailed}` : (isFa ? meta.fa : meta.en)))}</span>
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
        ${modelCReasonsHtml}
        ${stackHtml}
        ${(lineupSaveHtml || hasCoach || hasStratBoard) ? `
          <div class="cs2-radar-fs__actions">
            ${lineupSaveHtml}
            ${hasStratBoard ? `
              <button type="button" class="cs2-radar-coach-btn cs2-radar-fs__strat-btn" data-fs-action="open-event-strat">
                ${escHtml((typeof globalRef?.CS2I18n?.t === 'function' ? globalRef.CS2I18n.t('radarReplay.openEventStratBoard', undefined, isFa ? 'باز کردن این صحنه روی تخته تاکتیک' : 'Open this scene on Strat Board') : (isFa ? 'باز کردن این صحنه روی تخته تاکتیک' : 'Open this scene on Strat Board')))}
              </button>` : ''}
            ${hasCoach ? `
              <button type="button" class="cs2-radar-coach-btn cs2-radar-fs__pos-btn" data-fs-action="ask-positioning">
                ${escHtml(isFa ? 'جای‌گیری در این رویداد' : 'Positioning in this event')}
              </button>
              <button type="button" class="cs2-radar-coach-btn cs2-radar-fs__coach-btn" data-fs-action="ask-event">
                ${escHtml(isFa ? 'پرسش از مربی درباره این رویداد' : 'Ask AI Coach about this event')}
              </button>` : ''}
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

  function formatReplayClock(seconds) {
    const n = Number(seconds);
    if (!Number.isFinite(n) || n <= 0) return '0:00';
    const total = Math.floor(n);
    const mins = Math.floor(total / 60);
    const secs = total % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  }

  function formatReplayRoundLabel(round, isFa = false) {
    if (!round || typeof round !== 'object') return isFa ? 'راند' : 'R?';
    const rn = Number(round.roundNumber ?? round.round_number ?? 1);
    const phase = String(round.phase || '').toLowerCase();
    if (phase === 'knife') return isFa ? 'کارد' : 'KNIFE';
    if (phase === 'overtime' || rn > 24) {
      const otNum = Math.max(1, rn - 24);
      return `R${rn} · OT${otNum}`;
    }
    return `R${rn}`;
  }

  function extractReplayTimelineMarkers(round, startTick, endTick) {
    const events = Array.isArray(round?.events) ? round.events : [];
    const sTick = Number.isFinite(Number(startTick)) ? Number(startTick) : 0;
    const eTick = Number.isFinite(Number(endTick)) ? Number(endTick) : sTick;
    const span = Math.max(0, eTick - sTick);
    if (!events.length || span <= 0) return [];

    const out = [];
    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      if (!ev || ev.tick == null) continue;
      const tk = Number(ev.tick);
      if (!Number.isFinite(tk)) continue;
      const t = String(ev.type || '').toLowerCase();
      let kind = '';
      let side = '';
      let label = '';
      if (t === 'kill') {
        kind = 'kill';
        side = normalizeReplaySideKey(ev.actor_side || ev.attacker_side);
        label = String(ev.actor_name || ev.attacker_name || 'Kill').slice(0, 16);
      } else if (t === 'bomb') {
        const act = String(ev.action || ev.event || '').toLowerCase();
        if (act === 'planted' || act === 'bomb_planted') {
          kind = 'plant';
          side = 'T';
          label = `C4${ev.bombsite ? ` ${ev.bombsite}` : ''}`;
        } else if (act === 'defused' || act === 'bomb_defused') {
          kind = 'defuse';
          side = 'CT';
          label = 'DEF';
        } else if (act === 'exploded' || act === 'bomb_exploded') {
          kind = 'explode';
          side = 'T';
          label = 'BOOM';
        }
      }
      if (!kind) continue;
      const ratio = Math.max(0, Math.min(1, (tk - sTick) / span));
      out.push({ tick: tk, ratio, kind, side, label });
    }
    const order = { plant: 0, defuse: 1, explode: 2, kill: 3 };
    out.sort((a, b) => a.tick - b.tick || (order[a.kind] ?? 9) - (order[b.kind] ?? 9));
    return out;
  }

  const REPLAY_CRITICAL_MOMENT_KINDS = Object.freeze([
    'mistake',
    'utility_fail',
    'swing',
    'clutch',
    'tactical_denial',
    'untraded_death',
    'good_play',
  ]);

  const REPLAY_CRITICAL_KIND_META = Object.freeze({
    mistake: Object.freeze({
      kind: 'mistake',
      bucket: 'mistake',
      cssClass: 'is-cm-mistake',
      color: '#fb7185',
      fa: 'خطا',
      en: 'Mistake',
      i18nKey: 'criticalMoments.kindMistake',
    }),
    utility_fail: Object.freeze({
      kind: 'utility_fail',
      bucket: 'mistake',
      cssClass: 'is-cm-utility-fail',
      color: '#f43f5e',
      fa: 'یوتیلیتی ناموفق',
      en: 'Failed Utility',
      i18nKey: 'criticalMoments.kindUtilityFail',
    }),
    swing: Object.freeze({
      kind: 'swing',
      bucket: 'swing',
      cssClass: 'is-cm-swing',
      color: '#facc15',
      fa: 'نوسان کلیدی',
      en: 'Key Swing',
      i18nKey: 'criticalMoments.kindSwing',
    }),
    clutch: Object.freeze({
      kind: 'clutch',
      bucket: 'swing',
      cssClass: 'is-cm-clutch',
      color: '#c084fc',
      fa: 'کلاچ',
      en: 'Clutch',
      i18nKey: 'criticalMoments.kindClutch',
    }),
    tactical_denial: Object.freeze({
      kind: 'tactical_denial',
      bucket: 'tactical_denial',
      cssClass: 'is-cm-tactical-denial',
      color: '#2dd4bf',
      fa: 'مهار تاکتیکی',
      en: 'Tactical Denial',
      i18nKey: 'criticalMoments.kindTacticalDenial',
    }),
    untraded_death: Object.freeze({
      kind: 'untraded_death',
      bucket: 'untraded_death',
      cssClass: 'is-cm-untraded-death',
      color: '#fb923c',
      fa: 'مرگ بدون ترید',
      en: 'Untraded Death',
      i18nKey: 'criticalMoments.kindUntradedDeath',
    }),
    good_play: Object.freeze({
      kind: 'good_play',
      bucket: 'good_play',
      cssClass: 'is-cm-good-play',
      color: '#10b981',
      fa: 'پلی تأثیرگذار',
      en: 'Impact Play',
      i18nKey: 'criticalMoments.kindGoodPlay',
    }),
  });

  function resolveCriticalMomentsList(deepDocOrList, overviewDoc = null) {
    if (Array.isArray(deepDocOrList)) {
      return { hasCriticalMomentsData: true, isLegacyFallback: false, items: deepDocOrList };
    }
    const deepArr = deepDocOrList && typeof deepDocOrList === 'object' && Array.isArray(deepDocOrList.critical_moments)
      ? deepDocOrList.critical_moments
      : null;
    if (deepArr) {
      return { hasCriticalMomentsData: true, isLegacyFallback: false, items: deepArr };
    }
    const ovArr = overviewDoc && typeof overviewDoc === 'object' && Array.isArray(overviewDoc.critical_moments)
      ? overviewDoc.critical_moments
      : null;
    if (ovArr) {
      return { hasCriticalMomentsData: true, isLegacyFallback: false, items: ovArr };
    }
    return { hasCriticalMomentsData: false, isLegacyFallback: true, items: [] };
  }

  function formatCriticalMomentSummary(moment, isFa = false) {
    if (!moment || typeof moment !== 'object') return '';
    const key = String(moment.summary_key || moment.summaryKey || '').trim();
    const params = (moment.summary_params && typeof moment.summary_params === 'object' && !Array.isArray(moment.summary_params))
      ? moment.summary_params
      : (moment.summaryParams && typeof moment.summaryParams === 'object' ? moment.summaryParams : {});
    const i18nRef = globalRef?.CS2I18n;
    if (key && i18nRef && typeof i18nRef.t === 'function') {
      const translated = i18nRef.t(key, params, '__MISSING__');
      if (translated && translated !== '__MISSING__' && translated !== key) {
        return String(translated);
      }
      if (key.startsWith('criticalMoments.mistake_')) {
        const rawCode = String(params.code || key.slice('criticalMoments.mistake_'.length) || '').replace(/_/g, ' ').trim();
        const generic = i18nRef.t('criticalMoments.mistakeGeneric', { code: rawCode || 'Tactical' }, '');
        if (generic && generic !== 'criticalMoments.mistakeGeneric') return String(generic);
      }
      if (key.startsWith('criticalMoments.good_play_')) {
        const rawCode = String(params.code || moment.evidence_refs?.good_play_code || key.slice('criticalMoments.good_play_'.length) || '').replace(/_/g, ' ').trim();
        const generic = i18nRef.t('criticalMoments.goodPlayGeneric', { code: rawCode || 'Key' }, '');
        if (generic && generic !== 'criticalMoments.goodPlayGeneric') return String(generic);
      }
    }
    const kind = REPLAY_CRITICAL_KIND_META[moment.kind] ? moment.kind : 'mistake';
    const meta = REPLAY_CRITICAL_KIND_META[kind];
    if (kind === 'swing') {
      const delta = params.delta_pct != null ? Number(params.delta_pct) : moment.evidence_refs?.win_prob_delta_pct;
      if (Number.isFinite(Number(delta))) {
        const dStr = `${Number(delta) > 0 ? '+' : ''}${Number(delta)}%`;
        return isFa ? `نوسان کلیدی احتمال برد (${dStr})` : `Key win-prob swing (${dStr})`;
      }
    }
    if (kind === 'clutch' && params.situation) {
      return isFa ? `کلاچ ${params.situation}` : `Clutch ${params.situation}`;
    }
    if (kind === 'tactical_denial') {
      const delay = params.delay_sec != null ? Number(params.delay_sec) : null;
      return delay != null && Number.isFinite(delay)
        ? (isFa ? `مهار تاکتیکی · تأخیر ${delay}ثانیه` : `Tactical denial · ${delay}s delay`)
        : (isFa ? meta.fa : meta.en);
    }
    if (kind === 'untraded_death') {
      const el = params.elapsed_sec != null ? Number(params.elapsed_sec) : toFinite(moment.sec);
      return el != null && Number.isFinite(el)
        ? (isFa ? `مرگ بدون ترید (${el}ثانیه)` : `Untraded death (${el}s)`)
        : (isFa ? meta.fa : meta.en);
    }
    if (kind === 'good_play') {
      const utilType = params.utility_type || moment.evidence_refs?.utility_type;
      const gpCode = String(params.code || moment.evidence_refs?.good_play_code || '').replace(/_/g, ' ').trim();
      if (utilType) {
        const uWord = formatUtilitySubtypeLabel(normalizeUtilitySubtype(utilType), isFa);
        return isFa ? `پرتاب مؤثر ${uWord}` : `High-impact ${uWord} play`;
      }
      if (gpCode) return isFa ? `حرکت درست: ${gpCode}` : `Good play: ${gpCode}`;
    }
    if (kind === 'mistake') {
      const code = String(params.code || moment.evidence_refs?.mistake_code || '').replace(/_/g, ' ').trim();
      if (code) return isFa ? `خطا: ${code}` : `Mistake: ${code}`;
    }
    return isFa ? meta.fa : meta.en;
  }

  function resolveFocusIdentityForCriticalMoment(deepDocOrList, overviewDoc, roundNumber, explicitFocusId = null) {
    const deep = deepDocOrList && typeof deepDocOrList === 'object' && !Array.isArray(deepDocOrList) ? deepDocOrList : null;
    const ov = overviewDoc && typeof overviewDoc === 'object' && !Array.isArray(overviewDoc) ? overviewDoc : null;
    const rawFocus = String(explicitFocusId || ov?.focus_player_id || deep?.focus_player_id || '').trim();
    if (!rawFocus) {
      return { hasFocus: false, focusPlayerId: '', focusTeamId: '', focusSide: null };
    }
    const pIndex = Array.isArray(deep?.player_index) ? deep.player_index : [];
    const ovPlayers = Array.isArray(ov?.players) ? ov.players : [];
    const canonical = resolveCanonicalReplayFocusPlayer(rawFocus, {
      playerIndex: pIndex,
      players: ovPlayers,
      overviewDoc: ov,
    });
    const resolvedId = String(canonical?.resolvedPlayerId || rawFocus).trim();
    const pMeta =
      pIndex.find((p) => p && (isReplayPlayerMatch(p, resolvedId, p.player_id) || isReplayPlayerMatch(p, rawFocus, p.player_id))) ||
      ovPlayers.find((p) => p && (isReplayPlayerMatch(p, resolvedId, p.player_id) || isReplayPlayerMatch(p, rawFocus, p.player_id))) ||
      null;
    const focusTeamId = String(pMeta?.team_id || canonical?.teamId || '').trim();
    const rounds = Array.isArray(deep?.rounds) ? deep.rounds : [];
    const rawRound = roundNumber != null ? rounds.find((r) => Number(r?.round_number) === Number(roundNumber)) || null : null;
    const ovRounds = Array.isArray(ov?.rounds) ? ov.rounds : [];
    const ovRound = roundNumber != null ? ovRounds.find((r) => Number(r?.round_number) === Number(roundNumber)) || null : null;
    let focusSide = null;
    if (rawRound || ovRound) {
      const sideInfo = resolveRoundWinnerAndPlayerSide(rawRound || {}, ovRound, resolvedId, focusTeamId);
      if (sideInfo?.playerSide === 'CT' || sideInfo?.playerSide === 'T') {
        focusSide = sideInfo.playerSide;
      }
    }
    if (!focusSide && rawRound && Array.isArray(rawRound.snapshots_by_player)) {
      const snap = rawRound.snapshots_by_player.find((ps) => ps && (isReplayPlayerMatch(ps, resolvedId, ps.player_id) || isReplayPlayerMatch(ps, rawFocus, ps.player_id)));
      if (snap?.side === 'CT' || snap?.side === 'T') focusSide = snap.side;
    }
    return {
      hasFocus: true,
      focusPlayerId: resolvedId,
      rawFocusPlayerId: rawFocus,
      focusTeamId,
      focusSide,
      pIndex,
      rawRound,
    };
  }

  function playerIdMatchesFocus(candidateId, focusInfo) {
    const cid = String(candidateId || '').trim();
    if (!cid || !focusInfo?.hasFocus) return false;
    return isReplayPlayerMatch({ player_id: cid }, focusInfo.focusPlayerId, cid)
      || (focusInfo.rawFocusPlayerId && isReplayPlayerMatch({ player_id: cid }, focusInfo.rawFocusPlayerId, cid));
  }

  function teamOrSideMatchesFocus(candidateTeamId, candidateSide, focusInfo) {
    if (!focusInfo?.hasFocus) return false;
    const tid = String(candidateTeamId || '').trim();
    if (tid && focusInfo.focusTeamId && tid === focusInfo.focusTeamId) return true;
    const s = String(candidateSide || '').trim().toUpperCase();
    if ((s === 'CT' || s === 'T') && focusInfo.focusSide && s === focusInfo.focusSide) return true;
    return false;
  }

  function inferUtilityImpactOnFocus(cm, focusInfo) {
    const rawRound = focusInfo?.rawRound || null;
    if (!rawRound || !focusInfo?.hasFocus) return { hitSelf: false, hitTeam: false, known: false };
    const ev = (cm?.evidence_refs && typeof cm.evidence_refs === 'object')
      ? cm.evidence_refs
      : (cm?.evidenceRefs && typeof cm.evidenceRefs === 'object' ? cm.evidenceRefs : {});
    const throwId = String(ev.throw_id || '').trim();
    const throws = Array.isArray(rawRound.utility_throws) ? rawRound.utility_throws : [];
    const matchedThrow = throwId
      ? throws.find((ut) => ut && String(ut.throw_id || '') === throwId) || null
      : null;

    if (matchedThrow) {
      const affectedIds = [
        ...(Array.isArray(matchedThrow.affected_player_ids) ? matchedThrow.affected_player_ids : []),
        ...(Array.isArray(matchedThrow.blinded_player_ids) ? matchedThrow.blinded_player_ids : []),
        ...(Array.isArray(matchedThrow.damaged_player_ids) ? matchedThrow.damaged_player_ids : []),
        ...(Array.isArray(matchedThrow.evidence?.affected_player_ids) ? matchedThrow.evidence.affected_player_ids : []),
      ].filter(Boolean);
      if (affectedIds.length > 0) {
        const hitSelf = affectedIds.some((id) => playerIdMatchesFocus(id, focusInfo));
        return { hitSelf, hitTeam: true, known: true };
      }

      const endPos = matchedThrow.end_radar_position || matchedThrow.detonate_radar_position || null;
      const ex = Number(endPos?.radar_x ?? endPos?.x);
      const ey = Number(endPos?.radar_y ?? endPos?.y);
      const detTick = toFinite(matchedThrow.detonate_tick ?? cm.tick);
      const snaps = Array.isArray(rawRound.snapshots_by_player) ? rawRound.snapshots_by_player : [];
      if (Number.isFinite(ex) && Number.isFinite(ey) && detTick != null && snaps.length > 0) {
        const radiusPx = 105;
        let hitSelf = false;
        let hitTeam = false;
        for (const ps of snaps) {
          if (!ps || !Array.isArray(ps.rows) || !ps.rows.length) continue;
          const isFocusP = playerIdMatchesFocus(ps.player_id, focusInfo);
          const isSameTeam = isFocusP || teamOrSideMatchesFocus(ps.team_id, ps.side, focusInfo);
          if (!isSameTeam) continue;
          // Sample nearest snapshot within +-256 ticks (~4s at 64Hz)
          let bestRow = null;
          let bestDist = Infinity;
          for (const row of ps.rows) {
            const rt = Number(row?.[0]);
            if (!Number.isFinite(rt)) continue;
            const dTick = Math.abs(rt - detTick);
            if (dTick <= 256 && dTick < bestDist) {
              bestDist = dTick;
              bestRow = row;
            }
          }
          if (!bestRow) continue;
          const px = Number(bestRow[1]);
          const py = Number(bestRow[2]);
          const hp = bestRow[4] !== undefined ? Number(bestRow[4]) : 100;
          if (!Number.isFinite(px) || !Number.isFinite(py) || hp <= 0) continue;
          if (Math.hypot(px - ex, py - ey) <= radiusPx) {
            if (isFocusP) hitSelf = true;
            else hitTeam = true;
          }
        }
        if (hitSelf || hitTeam) {
          return { hitSelf, hitTeam: true, known: true };
        }
        const evObj = matchedThrow.evidence || {};
        const hadTeamImpactEvidence =
          Number(evObj.damage_dealt || 0) > 0 ||
          Number(evObj.enemy_blind_duration_sec || 0) > 0 ||
          Boolean(evObj.enemy_halted || evObj.enemy_retreated || evObj.enemy_rerouted) ||
          Number(evObj.delay_sec || 0) >= 3;
        return { hitSelf: false, hitTeam: false, known: true, hadUnmappedImpact: hadTeamImpactEvidence };
      }
    }

    const evAffected = Array.isArray(ev.affected_player_ids) ? ev.affected_player_ids : [];
    if (evAffected.length > 0) {
      return {
        hitSelf: evAffected.some((id) => playerIdMatchesFocus(id, focusInfo)),
        hitTeam: true,
        known: true,
      };
    }

    return { hitSelf: false, hitTeam: false, known: false };
  }

  function classifyCriticalMomentAudienceAndPolarity(cm, focusInfo) {
    const kind = String(cm?.kind || 'mistake').trim().toLowerCase();
    const ev = (cm?.evidence_refs && typeof cm.evidence_refs === 'object')
      ? cm.evidence_refs
      : (cm?.evidenceRefs && typeof cm.evidenceRefs === 'object' ? cm.evidenceRefs : {});
    const sp = (cm?.summary_params && typeof cm.summary_params === 'object')
      ? cm.summary_params
      : (cm?.summaryParams && typeof cm.summaryParams === 'object' ? cm.summaryParams : {});
    const actorId = cm?.player_id || cm?.playerId || ev.actor_id || '';
    const victimId = ev.victim_id || '';
    const teamId = cm?.team_id || cm?.teamId || '';
    const side = cm?.side === 'CT' || cm?.side === 'T' ? cm.side : null;

    if (!focusInfo?.hasFocus) {
      // No focus player specified (e.g., club overview or legacy test): keep moment visible with honest polarity.
      let polarity = 'negative';
      if (kind === 'tactical_denial' || kind === 'good_play') polarity = 'positive';
      else if (kind === 'clutch') polarity = (sp.outcome || ev.outcome) === 'lost' ? 'negative' : 'positive';
      else if (kind === 'swing') polarity = Number(sp.delta_pct ?? ev.win_prob_delta_pct ?? 0) >= 0 ? 'positive' : 'negative';
      return { audience: 'team', polarity, actorRole: 'unknown', keepForPersonal: true };
    }

    const actorIsSelf = playerIdMatchesFocus(actorId, focusInfo);
    const victimIsSelf = playerIdMatchesFocus(victimId, focusInfo);
    const actorIsTeam = actorIsSelf || teamOrSideMatchesFocus(teamId, side, focusInfo);
    const actorRole = actorIsSelf ? 'self' : (actorIsTeam ? 'teammate' : 'enemy');

    let audience = 'enemy';
    let keepForPersonal = false;
    let polarity = 'negative';

    if (kind === 'tactical_denial') {
      if (actorIsSelf) {
        audience = 'personal';
        polarity = 'positive';
        keepForPersonal = true;
      } else if (actorIsTeam) {
        audience = 'team';
        polarity = 'positive';
        keepForPersonal = true;
      } else {
        // Enemy tactical denial: ONLY keep if it actually impacted focus player or focus team.
        const impact = inferUtilityImpactOnFocus(cm, focusInfo);
        if (impact.hitSelf) {
          audience = 'personal';
          polarity = 'negative';
          keepForPersonal = true;
        } else if (impact.hitTeam) {
          audience = 'team';
          polarity = 'negative';
          keepForPersonal = true;
        } else {
          // Neither impacted me nor my team -> hide in personal workspace
          audience = 'enemy';
          polarity = 'negative';
          keepForPersonal = false;
        }
      }
    } else if (kind === 'good_play') {
      if (actorIsSelf) {
        audience = 'personal';
        polarity = 'positive';
        keepForPersonal = true;
      } else if (actorIsTeam) {
        audience = 'team';
        polarity = 'positive';
        keepForPersonal = true;
      } else {
        audience = 'enemy';
        polarity = 'negative';
        keepForPersonal = false;
      }
    } else if (kind === 'utility_fail') {
      const impact = inferUtilityImpactOnFocus(cm, focusInfo);
      if (actorIsSelf || impact.hitSelf) {
        audience = 'personal';
        polarity = actorIsTeam ? 'negative' : 'positive';
        keepForPersonal = true;
      } else if (actorIsTeam) {
        audience = 'team';
        polarity = 'negative';
        keepForPersonal = true;
      } else {
        audience = 'enemy';
        polarity = 'positive';
        keepForPersonal = false;
      }
    } else if (kind === 'untraded_death' || kind === 'mistake') {
      if (actorIsSelf || victimIsSelf) {
        audience = 'personal';
        polarity = kind === 'mistake' ? 'negative' : (victimIsSelf || actorIsSelf ? 'negative' : 'positive');
        keepForPersonal = true;
      } else if (actorIsTeam) {
        audience = 'team';
        polarity = 'negative';
        keepForPersonal = true;
      } else {
        // Enemy mistake/untraded death is generally not personal coaching priority
        audience = 'enemy';
        polarity = 'positive';
        keepForPersonal = false;
      }
    } else if (kind === 'clutch') {
      const won = (sp.outcome || ev.outcome) === 'won';
      if (actorIsSelf) {
        audience = 'personal';
        polarity = won ? 'positive' : 'negative';
        keepForPersonal = true;
      } else if (actorIsTeam) {
        audience = 'team';
        polarity = won ? 'positive' : 'negative';
        keepForPersonal = true;
      } else {
        audience = 'team';
        polarity = won ? 'negative' : 'positive';
        keepForPersonal = true;
      }
    } else if (kind === 'swing') {
      const delta = Number(sp.delta_pct ?? ev.win_prob_delta_pct ?? 0);
      const actorFavor = delta >= 0;
      const myTeamFavor = actorIsTeam ? actorFavor : !actorFavor;
      if (actorIsSelf || victimIsSelf) {
        audience = 'personal';
        polarity = myTeamFavor ? 'positive' : 'negative';
        keepForPersonal = true;
      } else {
        audience = 'team';
        polarity = myTeamFavor ? 'positive' : 'negative';
        keepForPersonal = true;
      }
    }

    return { audience, polarity, actorRole, keepForPersonal };
  }

  function normalizeDeckLevelValue(rawLevel) {
    const s = String(rawLevel || '').trim().toLowerCase();
    return s === 'upper' || s === 'lower' ? s : null;
  }

  function resolveReplayDeckForMoment(moment, frameOrCtx = null, dataset = null) {
    if (!moment || typeof moment !== 'object') return null;
    if (dataset && dataset.isMultiLevel === false) return null;
    const rawMap =
      frameOrCtx?.mapName ||
      frameOrCtx?.mapKey ||
      dataset?.mapKey ||
      dataset?.mapLabel ||
      moment.mapName ||
      moment.map_name ||
      '';
    const mapKey = rawMap ? normalizeMapKey(rawMap) : null;
    const mapMeta = mapKey ? MAP_RADAR_META[mapKey] : null;
    if (mapMeta && mapMeta.z_threshold === null) return null;

    const ev = (moment.evidenceRefs && typeof moment.evidenceRefs === 'object')
      ? moment.evidenceRefs
      : (moment.evidence_refs && typeof moment.evidence_refs === 'object' ? moment.evidence_refs : {});
    const sp = (moment.summaryParams && typeof moment.summaryParams === 'object')
      ? moment.summaryParams
      : (moment.summary_params && typeof moment.summary_params === 'object' ? moment.summary_params : {});

    const directLevel =
      normalizeDeckLevelValue(moment.level) ||
      normalizeDeckLevelValue(moment.deckLevel) ||
      normalizeDeckLevelValue(moment.deck_level) ||
      normalizeDeckLevelValue(ev.level) ||
      normalizeDeckLevelValue(sp.level) ||
      normalizeDeckLevelValue(moment.radarPos?.level) ||
      normalizeDeckLevelValue(moment.radar_position?.level);
    if (directLevel) return directLevel;

    const explicitZ = toFinite(moment.z ?? ev.z ?? moment.radar_position?.z);
    if (explicitZ !== null && mapMeta && Number.isFinite(Number(mapMeta.z_threshold))) {
      return explicitZ < Number(mapMeta.z_threshold) ? 'lower' : 'upper';
    }

    const framePlayers = Array.isArray(frameOrCtx)
      ? frameOrCtx
      : (Array.isArray(frameOrCtx?.players) ? frameOrCtx.players : []);
    if (framePlayers.length > 0) {
      const targetActor =
        moment.playerId ||
        moment.player_id ||
        ev.actor_id ||
        ev.victim_id ||
        frameOrCtx?.focusPlayerId ||
        dataset?.focusPlayerId ||
        '';
      if (targetActor) {
        const matched = framePlayers.find((p) => p && isReplayPlayerMatch(p, targetActor, p.playerId || p.player_id));
        const playerLevel = normalizeDeckLevelValue(matched?.radarPos?.level ?? matched?.level);
        if (playerLevel) return playerLevel;
      }
    }

    const calloutRaw = String(moment.callout || ev.callout || '').trim().toLowerCase();
    if (calloutRaw && mapKey && mapMeta && Number.isFinite(Number(mapMeta.z_threshold))) {
      const zones = MAP_CALLOUT_ZONES[mapKey] || [];
      const zMatch = zones.find((z) => z && String(z.name || '').trim().toLowerCase() === calloutRaw);
      if (zMatch && zMatch.z_required && Array.isArray(zMatch.z) && zMatch.z.length >= 2) {
        const zMin = Number(zMatch.z[0]);
        const zMax = Number(zMatch.z[1]);
        const thresh = Number(mapMeta.z_threshold);
        if (Number.isFinite(zMin) && Number.isFinite(zMax)) {
          if (zMax < thresh) return 'lower';
          if (zMin >= thresh) return 'upper';
        }
      }
    }
    return null;
  }

  function extractReplayCriticalMomentsForRound(deepDocOrList, roundNumber, startTick, endTick, options = {}) {
    const opts = options && typeof options === 'object' ? options : {};
    const overviewDoc = opts.overviewDoc || null;
    const isFa = Boolean(opts.isFa);
    const tickRate = Number.isFinite(Number(opts.tickRate)) && Number(opts.tickRate) > 0
      ? Number(opts.tickRate)
      : DEFAULT_REPLAY_TICK_RATE;
    const resolved = resolveCriticalMomentsList(deepDocOrList, overviewDoc);
    if (!resolved.hasCriticalMomentsData) {
      return {
        hasCriticalMomentsData: false,
        isLegacyFallback: true,
        totalMatchMoments: 0,
        moments: [],
      };
    }
    const targetRn = toFinite(roundNumber);
    const sTick = Number.isFinite(Number(startTick)) ? Number(startTick) : 0;
    const eTick = Number.isFinite(Number(endTick)) ? Number(endTick) : sTick;
    const span = Math.max(0, eTick - sTick);
    const durationSec = Number.isFinite(Number(opts.durationSec)) && Number(opts.durationSec) > 0
      ? Number(opts.durationSec)
      : (span > 0 && tickRate > 0 ? span / tickRate : 0);
    const i18nRef = globalRef?.CS2I18n;
    const deepObj = deepDocOrList && typeof deepDocOrList === 'object' && !Array.isArray(deepDocOrList) ? deepDocOrList : null;
    const mapNameHint = String(
      opts.mapName ||
      deepObj?.coordinate_system?.map_name ||
      overviewDoc?.match?.map_name ||
      ''
    ).trim();
    const focusInfo = resolveFocusIdentityForCriticalMoment(
      deepDocOrList,
      overviewDoc,
      targetRn,
      opts.focusPlayerId || null
    );
    const filterPersonal = opts.filterByFocus !== false && focusInfo.hasFocus;

    const moments = [];
    for (let i = 0; i < resolved.items.length; i += 1) {
      const cm = resolved.items[i];
      if (!cm || typeof cm !== 'object') continue;
      const rn = toFinite(cm.round_number ?? cm.roundNumber);
      if (targetRn !== null && rn !== targetRn) continue;

      const rawTick = toFinite(cm.tick);
      const rawSec = toFinite(cm.sec);
      let resolvedTick = rawTick !== null && rawTick >= 0 ? Math.round(rawTick) : null;
      if (resolvedTick === null && rawSec !== null && rawSec >= 0 && tickRate > 0 && Number.isFinite(sTick)) {
        resolvedTick = Math.round(sTick + rawSec * tickRate);
      }

      let ratio = null;
      if (resolvedTick !== null && span > 0) {
        ratio = Math.max(0, Math.min(1, (resolvedTick - sTick) / span));
      } else if (rawSec !== null && rawSec >= 0 && durationSec > 0) {
        ratio = Math.max(0, Math.min(1, rawSec / durationSec));
      }
      if (ratio === null || !Number.isFinite(ratio)) continue;

      const rel = classifyCriticalMomentAudienceAndPolarity(cm, focusInfo);
      if (filterPersonal && !rel.keepForPersonal) continue;

      const rawKind = String(cm.kind || 'mistake').trim().toLowerCase();
      const meta = REPLAY_CRITICAL_KIND_META[rawKind] || REPLAY_CRITICAL_KIND_META.mistake;
      const sevRaw = String(cm.severity || 'medium').trim().toLowerCase();
      const severity = sevRaw === 'high' || sevRaw === 'low' ? sevRaw : 'medium';
      const kindLabel = i18nRef && typeof i18nRef.t === 'function'
        ? i18nRef.t(meta.i18nKey, undefined, isFa ? meta.fa : meta.en)
        : (isFa ? meta.fa : meta.en);
      const summaryText = formatCriticalMomentSummary(cm, isFa);
      const callout = cm.callout ? String(cm.callout).trim().slice(0, 64) : '';
      const evRefs = cm.evidence_refs && typeof cm.evidence_refs === 'object' ? cm.evidence_refs : {};
      const resolvedLevel = resolveReplayDeckForMoment(
        cm,
        mapNameHint ? { mapName: mapNameHint } : null,
        mapNameHint ? { mapKey: normalizeMapKey(mapNameHint) } : null
      );
      const id = String(cm.id || `cm_r${rn ?? 0}_${meta.kind}_${resolvedTick ?? Math.round(ratio * 1000)}_${i}`).slice(0, 96);

      moments.push({
        id,
        roundNumber: rn,
        tick: resolvedTick,
        sec: rawSec !== null && rawSec >= 0 ? Math.round(rawSec * 10) / 10 : (resolvedTick !== null && tickRate > 0 ? Math.round(((resolvedTick - sTick) / tickRate) * 10) / 10 : null),
        ratio: Math.round(ratio * 10000) / 10000,
        kind: meta.kind,
        bucket: meta.bucket,
        cssClass: meta.cssClass,
        color: meta.kind === 'tactical_denial'
          ? (rel.polarity === 'positive' ? '#22c55e' : '#ef4444')
          : meta.color,
        severity,
        callout,
        level: resolvedLevel,
        playerId: cm.player_id ? String(cm.player_id) : null,
        teamId: cm.team_id ? String(cm.team_id) : null,
        side: cm.side === 'CT' || cm.side === 'T' ? cm.side : null,
        audience: rel.audience,
        polarity: rel.polarity,
        actorRole: rel.actorRole,
        summaryKey: cm.summary_key ? String(cm.summary_key) : null,
        summaryParams: cm.summary_params && typeof cm.summary_params === 'object' ? cm.summary_params : {},
        confidence: cm.confidence === 'high' || cm.confidence === 'low' ? cm.confidence : 'medium',
        score: toFinite(cm.score),
        evidenceRefs: evRefs,
        kindLabel,
        label: summaryText || kindLabel,
      });
    }

    moments.sort((a, b) => {
      const ta = a.tick != null ? a.tick : Number.MAX_SAFE_INTEGER;
      const tb = b.tick != null ? b.tick : Number.MAX_SAFE_INTEGER;
      if (ta !== tb) return ta - tb;
      if (a.ratio !== b.ratio) return a.ratio - b.ratio;
      return a.id.localeCompare(b.id);
    });

    return {
      hasCriticalMomentsData: true,
      isLegacyFallback: false,
      totalMatchMoments: resolved.items.length,
      moments,
    };
  }

  const REPLAY_AUTO_PAUSE_STORAGE_KEY = 'cs2_replay_auto_pause_critical';

  function loadReplayAutoPausePreference(defaultVal = true, storageObj = null) {
    try {
      const st = storageObj || (typeof localStorage !== 'undefined' ? localStorage : null);
      if (!st || typeof st.getItem !== 'function') return Boolean(defaultVal);
      const raw = st.getItem(REPLAY_AUTO_PAUSE_STORAGE_KEY);
      if (raw === null || raw === undefined || raw === '') return Boolean(defaultVal);
      const norm = String(raw).trim().toLowerCase();
      if (norm === '0' || norm === 'false' || norm === 'off') return false;
      if (norm === '1' || norm === 'true' || norm === 'on') return true;
      return Boolean(defaultVal);
    } catch {
      return Boolean(defaultVal);
    }
  }

  function saveReplayAutoPausePreference(enabled, storageObj = null) {
    const cleanBool = Boolean(enabled);
    try {
      const st = storageObj || (typeof localStorage !== 'undefined' ? localStorage : null);
      if (st && typeof st.setItem === 'function') {
        st.setItem(REPLAY_AUTO_PAUSE_STORAGE_KEY, cleanBool ? '1' : '0');
      }
    } catch {
      // Ignore storage quota/private mode errors safely
    }
    return cleanBool;
  }

  function findAdjacentCriticalMoment(moments, currentTick, direction = 'next', toleranceTicks = 8) {
    const list = Array.isArray(moments) ? moments : [];
    if (!list.length) return null;
    const cur = Number.isFinite(Number(currentTick)) ? Number(currentTick) : 0;
    const tol = Math.max(0, Number(toleranceTicks) || 0);
    if (direction === 'prev') {
      for (let i = list.length - 1; i >= 0; i -= 1) {
        const m = list[i];
        if (m && m.tick != null && Number.isFinite(Number(m.tick)) && Number(m.tick) < cur - tol) {
          return m;
        }
      }
      return null;
    }
    for (let i = 0; i < list.length; i += 1) {
      const m = list[i];
      if (m && m.tick != null && Number.isFinite(Number(m.tick)) && Number(m.tick) > cur + tol) {
        return m;
      }
    }
    return null;
  }

  function formatPauseCardNumber(val, isFa) {
    if (val === null || val === undefined || val === '') return '';
    const s = String(val);
    return isFa ? s.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]) : s;
  }

  function buildCriticalMomentPauseCardModel(moment, opts = {}) {
    if (!moment || typeof moment !== 'object') return null;
    const isFa = opts.isFa !== undefined ? Boolean(opts.isFa) : getLocale() === 'fa';
    const rawKind = String(moment.kind || 'mistake').trim().toLowerCase();
    const meta = REPLAY_CRITICAL_KIND_META[rawKind] || REPLAY_CRITICAL_KIND_META.mistake;
    const i18nRef = globalRef?.CS2I18n;
    const tr = (key, params, fallback) => {
      if (i18nRef && typeof i18nRef.t === 'function') {
        const out = i18nRef.t(key, params || {}, '__MISSING__');
        if (out && out !== '__MISSING__' && out !== key) return String(out);
      }
      return formatLabelTpl(fallback, params || {});
    };

    const roundNumber = toFinite(moment.roundNumber ?? moment.round_number ?? opts.roundNumber);
    const tick = toFinite(moment.tick);
    const sec = toFinite(moment.sec ?? opts.elapsedSec);
    const clockStr = sec != null && sec >= 0 ? formatReplayClock(sec) : '0:00';
    const callout = String(moment.callout || '').trim().slice(0, 64);
    const ev = (moment.evidenceRefs && typeof moment.evidenceRefs === 'object' && !Array.isArray(moment.evidenceRefs))
      ? moment.evidenceRefs
      : (moment.evidence_refs && typeof moment.evidence_refs === 'object' && !Array.isArray(moment.evidence_refs) ? moment.evidence_refs : {});
    const sp = (moment.summaryParams && typeof moment.summaryParams === 'object' && !Array.isArray(moment.summaryParams))
      ? moment.summaryParams
      : (moment.summary_params && typeof moment.summary_params === 'object' && !Array.isArray(moment.summary_params) ? moment.summary_params : {});

    const kindLabel = moment.kindLabel || tr(meta.i18nKey, null, isFa ? meta.fa : meta.en);
    const audience = moment.audience === 'personal' || moment.audience === 'team' ? moment.audience : null;
    const actorRole = moment.actorRole || null;
    const polarity = moment.polarity === 'positive' || moment.polarity === 'negative'
      ? moment.polarity
      : ((meta.kind === 'tactical_denial' || meta.kind === 'good_play')
          ? 'positive'
          : (meta.kind === 'clutch' ? ((sp.outcome || ev.outcome) === 'lost' ? 'negative' : 'positive') : (meta.kind === 'swing' ? (Number(sp.delta_pct ?? ev.win_prob_delta_pct ?? 0) >= 0 ? 'positive' : 'negative') : 'negative')));
    const audienceLabel = audience === 'personal'
      ? tr('radarReplay.pauseCardAudiencePersonal', null, isFa ? 'شخصی' : 'Personal')
      : audience === 'team'
        ? tr('radarReplay.pauseCardAudienceTeam', null, isFa ? 'تیمی' : 'Team')
        : '';
    const outcomeLabel = polarity === 'positive'
      ? (audience === 'personal'
          ? tr('radarReplay.pauseCardOutcomeGoodSelf', null, isFa ? 'به نفع شما' : 'Good for you')
          : tr('radarReplay.pauseCardOutcomeGoodTeam', null, isFa ? 'به نفع تیم' : 'Good for team'))
      : (audience === 'personal'
          ? tr('radarReplay.pauseCardOutcomeBadSelf', null, isFa ? 'به ضرر شما' : 'Against you')
          : tr('radarReplay.pauseCardOutcomeBadTeam', null, isFa ? 'به ضرر تیم' : 'Against team'));

    let summary = String(moment.label || formatCriticalMomentSummary(moment, isFa) || kindLabel).trim();
    const rawReasonSet = new Set(sanitizeReasonTags(ev.reason_tags));
    const momentSide = String(moment.side || sp.side || ev.side || '').trim().toUpperCase();
    if (meta.kind === 'tactical_denial') {
      const utilWord = formatUtilitySubtypeLabel(normalizeUtilitySubtype(sp.utility_type || ev.utility_type), isFa);
      const delayNum = toFinite(sp.delay_sec ?? ev.delay_sec);
      const delayText = delayNum != null && delayNum > 0
        ? (isFa ? ` (${formatPauseCardNumber(Math.round(delayNum * 10) / 10, true)} ثانیه تأخیر)` : ` (${Math.round(delayNum * 10) / 10}s delay)`)
        : '';
      const isPreventive = rawReasonSet.has('preventive_cover') || rawReasonSet.has('choke_preventive');
      const isPostPlantCover = rawReasonSet.has('post_plant_cover');
      const isPushedThrough = rawReasonSet.has('pushed_through_smoke');
      const isRetreat = rawReasonSet.has('enemy_retreated');
      const isReroute = rawReasonSet.has('enemy_rerouted');
      const isHalt = rawReasonSet.has('enemy_halted');
      const isSmoke = normalizeUtilitySubtype(sp.utility_type || ev.utility_type) === 'smoke';
      const isTAttack = momentSide === 'T';

      if (isPostPlantCover) {
        summary = isFa
          ? (actorRole === 'self'
              ? `اسموک کاور پس از پلنت شما مسیر ریتیک حریف را پوشاند`
              : `اسموک کاور پس از پلنت هم‌تیمی مسیر ریتیک حریف را پوشاند`)
          : (actorRole === 'self'
              ? `Your post-plant smoke covered a retake lane`
              : `Teammate post-plant smoke covered a retake lane`);
      } else if (isPushedThrough && isSmoke && actorRole !== 'enemy') {
        summary = isFa
          ? (actorRole === 'self'
              ? `تیم حریف از اسموک عبور کرد؛ اسموک درست بود اما مسیر را نبست`
              : `تیم حریف از اسموک هم‌تیمی عبور کرد؛ اسموک درست بود اما مسیر را نبست`)
          : (actorRole === 'self'
              ? `Enemies pushed through your choke smoke`
              : `Enemies pushed through your teammate's choke smoke`);
      } else if (isPreventive) {
        summary = isFa
          ? (actorRole === 'self'
              ? `اسموک کنترلی شما یک خط دید کلیدی را پوشش داد`
              : `اسموک کنترلی هم‌تیمی یک خط دید کلیدی را پوشش داد`)
          : (actorRole === 'self'
              ? `Your control smoke covered a key sightline`
              : `Teammate control smoke covered a key sightline`);
      } else if (actorRole === 'enemy') {
        if (isTAttack) {
          summary = audience === 'personal'
            ? (isFa
                ? `پرتاب ${utilWord} حریف خط دید یا موقعیت شما را محدود کرد${delayText}`
                : `Enemy ${utilWord} cut off your sightline or angle${delayText}`)
            : (isFa
                ? `پرتاب ${utilWord} حریف دید و کنترل تیم شما را محدود کرد${delayText}`
                : `Enemy ${utilWord} limited your team's sightlines${delayText}`);
        } else {
          summary = audience === 'personal'
            ? (isFa
                ? `پرتاب ${utilWord} حریف مسیر حرکت شما را متوقف کرد${delayText}`
                : `Enemy ${utilWord} blocked or delayed your movement${delayText}`)
            : (isFa
                ? `پرتاب ${utilWord} حریف پیشروی تیم شما را متوقف کرد${delayText}`
                : `Enemy ${utilWord} stalled your team's push${delayText}`);
        }
      } else if (isTAttack && isSmoke && !isRetreat && !isReroute) {
        summary = isFa
          ? (actorRole === 'self'
              ? `اسموک شما دید مدافعان حریف را محدود کرد و فضا داد${delayText}`
              : `اسموک هم‌تیمی دید مدافعان حریف را محدود کرد${delayText}`)
          : (actorRole === 'self'
              ? `Your smoke cut off defender sightlines${delayText}`
              : `Teammate smoke cut off defender sightlines${delayText}`);
      } else if (isRetreat) {
        summary = isFa
          ? (actorRole === 'self'
              ? `پرتاب ${utilWord} شما حریف را مجبور به عقب‌نشینی کرد${delayText}`
              : `پرتاب ${utilWord} هم‌تیمی حریف را عقب راند${delayText}`)
          : (actorRole === 'self'
              ? `Your ${utilWord} forced the enemy to retreat${delayText}`
              : `Teammate ${utilWord} forced an enemy retreat${delayText}`);
      } else if (isReroute) {
        summary = isFa
          ? (actorRole === 'self'
              ? `پرتاب ${utilWord} شما مسیر حرکت حریف را تغییر داد${delayText}`
              : `پرتاب ${utilWord} هم‌تیمی مسیر حریف را منحرف کرد${delayText}`)
          : (actorRole === 'self'
              ? `Your ${utilWord} forced the enemy to reroute${delayText}`
              : `Teammate ${utilWord} forced an enemy reroute${delayText}`);
      } else if (isHalt) {
        summary = isFa
          ? (actorRole === 'self'
              ? `پرتاب ${utilWord} شما حرکت حریف را موقتاً متوقف کرد${delayText}`
              : `پرتاب ${utilWord} هم‌تیمی حرکت حریف را متوقف کرد${delayText}`)
          : (actorRole === 'self'
              ? `Your ${utilWord} halted enemy movement${delayText}`
              : `Teammate ${utilWord} halted enemy movement${delayText}`);
      } else {
        summary = isFa
          ? (actorRole === 'self'
              ? `پرتاب ${utilWord} شما فشار تاکتیکی ایجاد کرد و فضا گرفت${delayText}`
              : `پرتاب ${utilWord} هم‌تیمی فشار تاکتیکی ایجاد کرد${delayText}`)
          : (actorRole === 'self'
              ? `Your ${utilWord} created tactical space${delayText}`
              : `Teammate ${utilWord} created tactical space${delayText}`);
      }
    } else if (meta.kind === 'clutch') {
      const situationTxt = String(sp.situation || ev.situation || '').trim();
      summary = situationTxt
        ? (isFa ? `شروع موقعیت کلاچ ${situationTxt}` : `Start of ${situationTxt} clutch`)
        : (isFa ? `شروع موقعیت کلاچ` : `Start of clutch situation`);
    }

    const confRaw = String(moment.confidence || ev.confidence || 'medium').trim().toLowerCase();
    const conf = confRaw === 'high' || confRaw === 'low' ? confRaw : 'medium';
    const confLabel = formatUtilityConfidenceLabel(conf, isFa);

    const utilityScore = toFinite(moment.score ?? ev.utility_score);
    const utilityTier = normalizeUtilityImpactTier(ev.utility_impact_tier);
    const rawTags = sanitizeReasonTags(ev.reason_tags).map((tag) => formatUtilityReasonTag(tag, isFa)).filter(Boolean);

    const ovRound = opts.overviewRound && typeof opts.overviewRound === 'object' ? opts.overviewRound : null;
    const outcomeReason = String(ev.round_outcome_reason || ovRound?.round_outcome_reason || '').trim().toLowerCase();

    const detailParts = [];
    const mistakeCode = String(ev.mistake_code || ev.good_play_code || sp.code || '').trim();
    if (mistakeCode) detailParts.push(mistakeCode.replace(/_/g, ' '));
    const goodPlayReason = String(ev.good_play_reason || sp.good_play_reason || '').trim();
    if (goodPlayReason) detailParts.push(goodPlayReason.replace(/_/g, ' '));
    if (sp.utility_type || ev.utility_type) {
      detailParts.push(formatUtilitySubtypeLabel(normalizeUtilitySubtype(sp.utility_type || ev.utility_type), isFa));
    }
    if (rawTags.length) detailParts.push(rawTags.slice(0, 2).join(isFa ? '، ' : ', '));
    if (ev.buy_tier) detailParts.push(String(ev.buy_tier).replace(/_/g, ' '));
    if (toFinite(ev.time_left_sec) != null) {
      detailParts.push(isFa ? `${formatPauseCardNumber(Math.round(Number(ev.time_left_sec)), true)} ثانیه مانده` : `${Math.round(Number(ev.time_left_sec))}s left`);
    }
    if (ev.man_diff != null && Number.isFinite(Number(ev.man_diff))) {
      const md = Number(ev.man_diff);
      detailParts.push(md === 0 ? (isFa ? 'نفرات برابر' : 'Even players') : `${md > 0 ? '+' : ''}${md}`);
    }
    if (toFinite(sp.delay_sec ?? ev.delay_sec) != null) {
      const dSec = Math.round(Number(sp.delay_sec ?? ev.delay_sec) * 10) / 10;
      detailParts.push(isFa ? `${formatPauseCardNumber(dSec, true)} ثانیه تأخیر` : `${dSec}s delay`);
    }
    if (toFinite(ev.teammate_nearest_m) != null) {
      const distM = Math.round(Number(ev.teammate_nearest_m));
      detailParts.push(isFa ? `نزدیک‌ترین هم‌تیمی ${formatPauseCardNumber(distM, true)}متر` : `nearest teammate ${distM}m`);
    }
    if (sp.situation) detailParts.push(String(sp.situation));
    if (toFinite(sp.delta_pct ?? ev.win_prob_delta_pct) != null) {
      const dp = Math.round(Number(sp.delta_pct ?? ev.win_prob_delta_pct) * 10) / 10;
      detailParts.push(`${dp > 0 ? '+' : ''}${dp}%`);
    }
    if (outcomeReason) detailParts.push(outcomeReason.replace(/_/g, ' '));
    const detailStr = Array.from(new Set(detailParts.filter(Boolean))).slice(0, 3).join(' · ') || (callout || kindLabel);

    let cause = '';
    if (meta.kind === 'mistake') {
      cause = tr('radarReplay.pauseCardCauseMistake', { detail: detailStr }, isFa ? 'خطای تاکتیکی ثبت‌شده در زمینهٔ راند ({detail}).' : 'Tactical mistake flagged in round context ({detail}).');
    } else if (meta.kind === 'good_play') {
      cause = tr('radarReplay.pauseCardCauseGoodPlay', { detail: detailStr }, isFa ? 'پلی تأثیرگذار ثبت‌شده در زمینهٔ راند ({detail}).' : 'Verified impact play in round context ({detail}).');
    } else if (meta.kind === 'utility_fail') {
      cause = tr('radarReplay.pauseCardCauseUtilityFail', { detail: detailStr }, isFa ? 'یوتیلیتی بدون اثر مطلوب طبق Model C ({detail}).' : 'Low-impact utility classified by Model C ({detail}).');
    } else if (meta.kind === 'tactical_denial') {
      const isPreventive = rawReasonSet.has('preventive_cover') || rawReasonSet.has('choke_preventive');
      const isPostPlantCover = rawReasonSet.has('post_plant_cover');
      const isPushedThrough = rawReasonSet.has('pushed_through_smoke');
      const isTAttack = momentSide === 'T';
      if (isPostPlantCover) {
        cause = isFa
          ? `پوشش پس از پلنت: این اسموک برای بستن خط دید ریتیک تیم مقابل پس از کاشت بمب استفاده شد (${detailStr}).`
          : `Post-plant cover: this smoke blocked a retake lane after the bomb plant (${detailStr}).`;
      } else if (isPushedThrough && normalizeUtilitySubtype(sp.utility_type || ev.utility_type) === 'smoke' && actorRole !== 'enemy') {
        cause = isFa
          ? `اسموک روی گلوگاه یا خط دید فرود آمد، اما تیم حریف از آن عبور کرد (${detailStr}).`
          : `The smoke landed on a valid lane or sightline, but enemies pushed through it (${detailStr}).`;
      } else if (isPreventive) {
        cause = isFa
          ? `پوشش پیشگیرانه: این اسموک برای محدودکردن خط دید استفاده شد و تماس مستقیم با حریف ثبت نشد (${detailStr}).`
          : `Preventive cover: this smoke blocked a sightline without verified direct enemy contact (${detailStr}).`;
      } else if (actorRole === 'enemy') {
        cause = audience === 'personal'
          ? (isFa
              ? `حریف با این پرتاب، موقعیت یا زمان‌بندی شما را محدود کرد (${detailStr}). می‌توانید مسیر جایگزین را روی تخته تاکتیک بررسی کنید.`
              : `Enemy utility limited your route or timing (${detailStr}). Check an alternative route on the Strat Board.`)
          : (isFa
              ? `حریف با این پرتاب، زمان‌بندی یا دید تیم شما را محدود کرد (${detailStr}).`
              : `Enemy utility limited your team's timing or sightlines (${detailStr}).`);
      } else if (isTAttack && normalizeUtilitySubtype(sp.utility_type || ev.utility_type) === 'smoke') {
        cause = isFa
          ? `پوشش تهاجمی: این اسموک دید مدافعان حریف را محدود کرد و اجازهٔ کنترل فضا داد (${detailStr}).`
          : `Attacking cover: this smoke cut off defender sightlines and enabled map control (${detailStr}).`;
      } else {
        cause = isFa
          ? `حرکت مثبت: این پرتاب روی زمان‌بندی یا موقعیت حریف اثر گذاشت (${detailStr}).`
          : `Positive play: this utility impacted enemy timing or positioning (${detailStr}).`;
      }
    } else if (meta.kind === 'untraded_death') {
      cause = tr('radarReplay.pauseCardCauseUntraded', { detail: detailStr }, isFa ? 'مرگ بدون امکان ترید هم‌تیمی در پنجرهٔ راند ({detail}).' : 'Untraded death outside teammate support window ({detail}).');
    } else if (meta.kind === 'clutch') {
      const clutchOut = String(sp.outcome || ev.outcome || '').trim().toLowerCase();
      const outTxt = clutchOut === 'won'
        ? (isFa ? 'برد' : 'Won')
        : (clutchOut === 'lost' ? (isFa ? 'باخت' : 'Lost') : '');
      cause = outTxt
        ? (isFa
            ? `لحظهٔ آغاز موقعیت کلاچ؛ نتیجهٔ نهایی: ${outTxt} (${detailStr}).`
            : `Start of the clutch situation; final outcome: ${outTxt} (${detailStr}).`)
        : tr('radarReplay.pauseCardCauseClutch', { detail: detailStr }, isFa ? 'لحظهٔ آغاز موقعیت کلاچ تعیین‌کننده در نتیجهٔ راند ({detail}).' : 'Start of a decisive clutch situation affecting round outcome ({detail}).');
    } else if (meta.kind === 'swing') {
      cause = tr('radarReplay.pauseCardCauseSwing', { detail: detailStr }, isFa ? 'چرخش محسوس احتمال برد راند ({detail}).' : 'Significant round win-probability swing ({detail}).');
    } else {
      cause = tr('radarReplay.pauseCardCauseFallback', { detail: detailStr }, isFa ? 'لحظهٔ حساس ثبت‌شده روی نقشهٔ راند.' : 'Critical tactical moment captured on this round.');
    }

    const level =
      normalizeDeckLevelValue(moment.level) ||
      normalizeDeckLevelValue(moment.deckLevel) ||
      normalizeDeckLevelValue(ev.level) ||
      normalizeDeckLevelValue(sp.level) ||
      null;

    const metaItems = [];
    const clockLocalized = formatPauseCardNumber(clockStr, isFa);
    if (roundNumber != null) {
      metaItems.push(
        tr(
          'radarReplay.pauseCardRoundMeta',
          { round: formatPauseCardNumber(roundNumber, isFa), time: clockLocalized },
          isFa ? `راند ${formatPauseCardNumber(roundNumber, true)} · ${clockLocalized}` : `Round ${roundNumber} · ${clockStr}`
        )
      );
    } else {
      metaItems.push(clockLocalized);
    }
    if (callout) metaItems.push(callout);
    if (level === 'upper' || level === 'lower') {
      metaItems.push(
        tr(
          level === 'upper' ? 'radarReplay.pauseCardDeckUpper' : 'radarReplay.pauseCardDeckLower',
          null,
          level === 'upper' ? (isFa ? 'طبقهٔ بالا (Upper)' : 'Upper deck') : (isFa ? 'طبقهٔ پایین (Lower)' : 'Lower deck')
        )
      );
    }
    metaItems.push(tr('radarReplay.pauseCardConfidence', { conf: confLabel }, isFa ? `اطمینان: ${confLabel}` : `Confidence: ${confLabel}`));
    if (meta.kind === 'utility_fail' || meta.kind === 'tactical_denial' || utilityTier || utilityScore != null) {
      if (utilityTier === 'neutral_insufficient' || utilityScore == null) {
        metaItems.push(tr('radarReplay.pauseCardModelCInsufficient', null, isFa ? 'Model C: شواهد مکانی ناکافی (null)' : 'Model C: Insufficient spatial evidence (null)'));
      } else {
        const sTxt = formatPauseCardNumber(Math.round(utilityScore), isFa);
        metaItems.push(tr('radarReplay.pauseCardModelC', { score: sTxt }, isFa ? `Model C: ${sTxt}/100` : `Model C: ${sTxt}/100`));
      }
    }

    const title = callout ? `${kindLabel} · ${callout}` : kindLabel;

    return {
      id: String(moment.id || `cm_r${roundNumber ?? 0}_${tick ?? 0}`),
      kind: meta.kind,
      kindLabel,
      audience,
      audienceLabel,
      polarity,
      outcomeLabel,
      actorRole,
      cssClass: moment.cssClass || meta.cssClass,
      color: moment.color || meta.color,
      severity: moment.severity === 'high' || moment.severity === 'low' ? moment.severity : 'medium',
      confidence: conf,
      confidenceLabel: confLabel,
      utilityScore: utilityTier === 'neutral_insufficient' ? null : utilityScore,
      utilityTier,
      roundNumber,
      tick,
      sec,
      clockStr,
      callout,
      level,
      title,
      summary,
      cause,
      causeLabel: polarity === 'positive'
        ? tr('radarReplay.pauseCardPositiveLabel', null, isFa ? 'چرا به نفع بود؟' : 'Why this helped:')
        : tr('radarReplay.pauseCardCauseLabel', null, isFa ? 'علت تاکتیکی:' : 'Tactical cause:'),
      metaItems,
    };
  }

  function buildCompactLiveSceneSnapshot(opts = {}) {
    const mapKey = normalizeMapKey(opts.mapKey || opts.mapSlug || opts.mapName || '') || null;
    const mapSlug = mapKey ? mapKey.replace(/^de_/, '') : null;
    const isMultiLevel = Boolean(mapKey && MAP_RADAR_META[mapKey] && MAP_RADAR_META[mapKey].z_threshold !== null);
    const normLvl = (v) => (isMultiLevel && String(v || '').toLowerCase() === 'lower' ? 'lower' : 'upper');
    const roundNumber = opts.roundNumber != null && Number.isFinite(Number(opts.roundNumber)) && Number(opts.roundNumber) >= 1
      ? Math.min(200, Math.round(Number(opts.roundNumber)))
      : null;
    const tick = opts.tick != null && Number.isFinite(Number(opts.tick)) && Number(opts.tick) >= 0
      ? Math.round(Number(opts.tick))
      : null;
    const sec = opts.sec != null && Number.isFinite(Number(opts.sec)) && Number(opts.sec) >= 0
      ? Math.round(Number(opts.sec) * 10) / 10
      : null;
    const focusPidRaw = opts.focusPlayerId ? String(opts.focusPlayerId).trim() : null;
    const focusKey = focusPidRaw ? stripSteamIdPrefix(focusPidRaw).toLowerCase() : '';
    const defaultLevel = normLvl(opts.level);

    const frame = opts.frameOrMoment && typeof opts.frameOrMoment === 'object' ? opts.frameOrMoment : null;
    const rawRound = opts.rawRound && typeof opts.rawRound === 'object' ? opts.rawRound : null;
    const selEv = opts.selectedEvent && typeof opts.selectedEvent === 'object' ? opts.selectedEvent : null;

    const players = [];
    const seenPid = new Set();
    let focusPlayer = null;
    let bomb = null;
    const activeUtility = [];

    const pushPlayer = (raw, explicitFocus = false) => {
      if (!raw || players.length >= 10) return;
      const side = String(raw.side || '').trim().toUpperCase();
      if (side !== 'CT' && side !== 'T') return;
      const hpVal = raw.hp != null && Number.isFinite(Number(raw.hp)) ? Math.round(Number(raw.hp)) : null;
      if (raw.alive === false || (hpVal !== null && hpVal <= 0)) return;
      const rx = clampCoord(raw.radarX ?? raw.radar_x ?? raw.radarPos?.radar_x ?? raw.x);
      const ry = clampCoord(raw.radarY ?? raw.radar_y ?? raw.radarPos?.radar_y ?? raw.y);
      if (rx === null || ry === null) return;
      const pid = raw.playerId || raw.player_id ? String(raw.playerId || raw.player_id).trim().slice(0, 80) : null;
      const pKey = pid ? stripSteamIdPrefix(pid).toLowerCase() : '';
      if (pKey && seenPid.has(pKey)) return;
      if (pKey) seenPid.add(pKey);
      const isFocus = Boolean(explicitFocus || (focusKey && pKey && pKey === focusKey));
      const lvl = normLvl(raw.level ?? raw.radarPos?.level ?? defaultLevel);
      const entry = {
        slotLabel: String(raw.slotLabel || '').slice(0, 16) || undefined,
        ...(pid ? { playerId: pid } : {}),
        side,
        radarX: rx,
        radarY: ry,
        level: lvl,
        ...(raw.yaw != null && Number.isFinite(Number(raw.yaw)) ? { yawDeg: Math.round(Number(raw.yaw) * 10) / 10 } : {}),
        ...(hpVal !== null ? { hp: hpVal } : {}),
        isBombCarrier: Boolean(raw.isBombCarrier || raw.hasBomb),
        ...(raw.activeWeapon ? { activeWeapon: String(raw.activeWeapon).slice(0, 32) } : {}),
        ...(raw.callout ? { callout: String(raw.callout).slice(0, 48) } : {}),
      };
      players.push(entry);
      if (isFocus && !focusPlayer) {
        focusPlayer = {
          playerId: pid || focusPidRaw || 'focus',
          side,
          radarX: rx,
          radarY: ry,
          ...(entry.yawDeg !== undefined ? { yawDeg: entry.yawDeg } : {}),
          ...(hpVal !== null ? { hp: hpVal } : {}),
          ...(entry.activeWeapon ? { activeWeapon: entry.activeWeapon } : {}),
          ...(opts.callout || entry.callout ? { callout: String(opts.callout || entry.callout).slice(0, 48) } : {}),
          ...(raw.inventory && typeof raw.inventory === 'object' ? { inventory: raw.inventory } : {}),
        };
      }
    };

    if (Array.isArray(frame?.players) && frame.players.length > 0) {
      for (const fp of frame.players) pushPlayer(fp, false);
    } else if (Array.isArray(rawRound?.snapshots_by_player) && rawRound.snapshots_by_player.length > 0 && tick !== null && mapKey) {
      const sampleTick = Math.max(0, tick - 8);
      const qUnits = Number.isFinite(Number(opts.quantization)) && Number(opts.quantization) > 0
        ? Number(opts.quantization)
        : DEFAULT_REPLAY_QUANTIZATION;
      for (const ps of rawRound.snapshots_by_player) {
        if (!ps || !Array.isArray(ps.rows) || !ps.rows.length) continue;
        let bestRow = null;
        let bestDiff = Infinity;
        for (const r of ps.rows) {
          const rTick = toFinite(r?.[0]);
          if (rTick === null) continue;
          const d = Math.abs(rTick - sampleTick);
          if (d < bestDiff) {
            bestDiff = d;
            bestRow = r;
          }
        }
        if (!bestRow || bestDiff > 320) continue;
        const rawX = toFinite(bestRow[1]);
        const rawY = toFinite(bestRow[2]);
        const rawZ = toFinite(bestRow[3]);
        const pt = rawX !== null && rawY !== null
          ? worldToRadarPoint(mapKey, rawX * qUnits, rawY * qUnits, rawZ !== null ? rawZ * qUnits : null)
          : null;
        if (!pt) continue;
        const hp = bestRow.length > 6 ? toFinite(bestRow[6]) : null;
        if (bestRow[8] === false || bestRow[8] === 0 || (hp !== null && hp <= 0)) continue;
        pushPlayer(
          {
            playerId: ps.player_id,
            side: ps.side,
            radarX: pt.radar_x,
            radarY: pt.radar_y,
            level: pt.level || defaultLevel,
            yaw: toFinite(bestRow[4]) !== null ? Number(bestRow[4]) / 10 : null,
            hp: hp !== null ? Math.round(hp) : null,
            activeWeapon: bestRow[9] ? String(bestRow[9]) : null,
            isBombCarrier: Boolean(bestRow[14]),
            inventory: bestRow[12] || null,
          },
          false
        );
      }
    }

    if (selEv && selEv.point && typeof selEv.point === 'object') {
      const pt = selEv.point;
      const evType = String(selEv.type || '').toLowerCase();
      const rx = clampCoord(pt.radar_x ?? pt.x);
      const ry = clampCoord(pt.radar_y ?? pt.y);
      const evLvl = normLvl(pt.level || defaultLevel);
      if (rx !== null && ry !== null) {
        if (evType === 'bomb_plants') {
          bomb = { state: 'planted', radarX: rx, radarY: ry, level: evLvl, ...(pt.area_callout ? { callout: String(pt.area_callout).slice(0, 48) } : {}) };
          if (!players.length) {
            pushPlayer({ playerId: pt.actor_id || 'planter', side: 'T', radarX: rx, radarY: ry, level: evLvl, isBombCarrier: true, callout: pt.area_callout }, true);
          }
        } else if (evType === 'utility') {
          const sub = normalizeUtilitySubtype(pt.utility_subtype || pt.utility_type);
          const uKind = sub === 'smokegrenade' ? 'smoke' : sub === 'molotov_inc' ? 'molotov' : sub === 'flashbang' ? 'flash' : 'he';
          activeUtility.push({ kind: uKind, radarX: rx, radarY: ry, level: evLvl, radiusPx: uKind === 'smoke' ? 28 : 22 });
          const ox = clampCoord(pt.origin_x);
          const oy = clampCoord(pt.origin_y);
          if (!players.length && ox !== null && oy !== null) {
            pushPlayer({ playerId: pt.actor_id || 'thrower', side: String(pt.side || 'T').toUpperCase(), radarX: ox, radarY: oy, level: evLvl, callout: pt.origin_callout || pt.area_callout }, true);
          }
        } else if (!players.length) {
          const actSide = String(pt.side || (evType === 'deaths' ? 'CT' : 'T')).toUpperCase();
          pushPlayer({ playerId: pt.actor_id || focusPidRaw || 'focus', side: actSide, radarX: rx, radarY: ry, level: evLvl, callout: pt.area_callout }, true);
          const cx = clampCoord(pt.counterpart_x);
          const cy = clampCoord(pt.counterpart_y);
          if (cx !== null && cy !== null) {
            pushPlayer({ playerId: pt.victim_id || pt.counterpart_id || 'counterpart', side: actSide === 'CT' ? 'T' : 'CT', radarX: cx, radarY: cy, level: evLvl, callout: pt.counterpart_callout }, false);
          }
        }
      }
    }

    if (!players.length && opts.moment?.radar_position) {
      const mpt = opts.moment.radar_position;
      const rx = clampCoord(mpt.radar_x ?? mpt.x);
      const ry = clampCoord(mpt.radar_y ?? mpt.y);
      if (rx !== null && ry !== null) {
        const mSide = String(opts.moment.side || opts.moment.actor_side || 'T').toUpperCase();
        pushPlayer({ playerId: focusPidRaw || opts.moment.playerId || 'focus', side: mSide === 'CT' ? 'CT' : 'T', radarX: rx, radarY: ry, level: mpt.level || defaultLevel, callout: opts.callout }, true);
      }
    }

    if (!focusPlayer && players.length > 0) {
      const fp = players[0];
      focusPlayer = {
        playerId: fp.playerId || focusPidRaw || 'focus',
        side: fp.side,
        radarX: fp.radarX,
        radarY: fp.radarY,
        ...(fp.yawDeg !== undefined ? { yawDeg: fp.yawDeg } : {}),
        ...(fp.hp !== undefined ? { hp: fp.hp } : {}),
        ...(fp.activeWeapon ? { activeWeapon: fp.activeWeapon } : {}),
        ...(fp.callout ? { callout: fp.callout } : {}),
      };
    }

    if (!bomb && frame?.bombState && typeof frame.bombState === 'object') {
      const bx = clampCoord(frame.bombState.radarPos?.radar_x ?? frame.bombState.x);
      const by = clampCoord(frame.bombState.radarPos?.radar_y ?? frame.bombState.y);
      const st = String(frame.bombState.status || frame.bombState.state || '').trim().toLowerCase();
      if (bx !== null && by !== null && (st === 'planted' || st === 'dropped' || st === 'carried')) {
        bomb = { state: st, radarX: bx, radarY: by, level: normLvl(frame.bombState.level || defaultLevel) };
      }
    }
    if (!bomb && rawRound && Array.isArray(rawRound.events)) {
      const bombEvents = rawRound.events
        .filter((ev) => ev && ev.type === 'bomb')
        .sort((a, b) => (toFinite(a.tick) ?? 0) - (toFinite(b.tick) ?? 0));
      let latestBomb = null;
      for (const ev of bombEvents) {
        const evTick = toFinite(ev.tick);
        if (tick !== null && evTick !== null && evTick > tick) continue;
        latestBomb = ev;
      }
      if (!latestBomb && tick === null && bombEvents.length > 0) {
        latestBomb = bombEvents[bombEvents.length - 1];
      }
      if (latestBomb) {
        const bEvName = String(latestBomb.data?.event || latestBomb.bomb_action || latestBomb.action || '').toLowerCase();
        const bState = (bEvName.includes('plant') || bEvName === 'defused' || bEvName === 'exploded')
          ? 'planted'
          : (bEvName.includes('drop') ? 'dropped' : 'carried');
        const bCarrier = players.find((p) => p.isBombCarrier === true);
        if (bState === 'carried' && bCarrier) {
          bomb = { state: 'carried', radarX: bCarrier.radarX, radarY: bCarrier.radarY, level: bCarrier.level };
        } else {
          let bx = clampCoord(latestBomb.radar_position?.radar_x ?? latestBomb.radar_position?.x);
          let by = clampCoord(latestBomb.radar_position?.radar_y ?? latestBomb.radar_position?.y);
          let bl = normLvl(latestBomb.radar_position?.level || latestBomb.level || defaultLevel);
          if ((bx === null || by === null) && latestBomb.position && mapKey) {
            const wpt = worldToRadarPoint(mapKey, latestBomb.position.x, latestBomb.position.y, latestBomb.position.z);
            if (wpt) {
              bx = clampCoord(wpt.radar_x);
              by = clampCoord(wpt.radar_y);
              bl = normLvl(wpt.level || bl);
            }
          }
          if (bx !== null && by !== null) {
            bomb = { state: bState, radarX: bx, radarY: by, level: bl };
          }
        }
      }
    }
    if (!bomb) {
      const bCarrier = players.find((p) => p.isBombCarrier === true);
      if (bCarrier) {
        bomb = { state: 'carried', radarX: bCarrier.radarX, radarY: bCarrier.radarY, level: bCarrier.level };
      }
    }

    const utilUnitsPerMeter = 39.3701;
    const utilSpatialRadiusM = 28;
    const utilMapScale = (mapKey && MAP_RADAR_META[mapKey] && MAP_RADAR_META[mapKey].scale) || 5.0;
    const utilAllowedLevels = new Set();
    if (isMultiLevel) {
      for (const p of players) utilAllowedLevels.add(normLvl(p.level));
      if (!utilAllowedLevels.size) utilAllowedLevels.add(defaultLevel);
    }
    const isUtilPointNearScene = (ux, uy, ulvl) => {
      if (ux === null || uy === null) return false;
      if (isMultiLevel && utilAllowedLevels.size > 0 && !utilAllowedLevels.has(ulvl)) return false;
      if (!players.length) return true;
      for (const p of players) {
        if (isMultiLevel && normLvl(p.level) !== ulvl) continue;
        const distM = (Math.hypot(ux - p.radarX, uy - p.radarY) * utilMapScale) / utilUnitsPerMeter;
        if (distM <= utilSpatialRadiusM) return true;
      }
      return false;
    };

    if (!activeUtility.length && Array.isArray(frame?.activeUtility)) {
      for (const au of frame.activeUtility.slice(0, 8)) {
        const ux = clampCoord(au?.radarPos?.radar_x ?? au?.x);
        const uy = clampCoord(au?.radarPos?.radar_y ?? au?.y);
        if (ux === null || uy === null) continue;
        const ulvl = normLvl(au?.level || defaultLevel);
        if (!isUtilPointNearScene(ux, uy, ulvl)) continue;
        const sub = normalizeUtilitySubtype(au?.subtype || au?.utility_subtype || au?.state || '');
        const kind = sub === 'smokegrenade' || au?.state === 'active_smoke'
          ? 'smoke'
          : sub === 'molotov_inc' || au?.state === 'active_fire'
            ? 'molotov'
            : sub === 'flashbang' || au?.state === 'flash_wave'
              ? 'flash'
              : 'he';
        activeUtility.push({ kind, radarX: ux, radarY: uy, level: ulvl, radiusPx: kind === 'smoke' ? 28 : 22 });
      }
    }
    if (rawRound && tick !== null && activeUtility.length < 8) {
      const rate = toFinite(opts.tickrate ?? rawRound.tickrate) || 64;
      const smokeDefaultTicks = Math.round(rate * 18);
      const molotovDefaultTicks = Math.round(rate * 7);
      const matchTolTicks = Math.round(rate * 1.5);
      const transientBeforeTicks = Math.round(rate * 3.0);
      const transientAfterTicks = Math.round(rate * 0.5);
      const roundEvents = Array.isArray(rawRound.events) ? rawRound.events : [];
      const smokeFireEndIndex = [];
      for (const ev of roundEvents) {
        if (!ev || (ev.type !== 'smoke' && ev.type !== 'fire')) continue;
        const evStart = toFinite(ev.tick);
        const evEnd = toFinite(ev.end_tick ?? ev.expire_tick ?? ev.data?.end_tick ?? ev.data?.expire_tick);
        if (evStart === null || evEnd === null) continue;
        let ex = clampCoord(ev.radar_position?.radar_x ?? ev.radar_position?.x);
        let ey = clampCoord(ev.radar_position?.radar_y ?? ev.radar_position?.y);
        let elvl = normLvl(ev.radar_position?.level || ev.level || defaultLevel);
        if ((ex === null || ey === null) && ev.position && mapKey) {
          const wpt = worldToRadarPoint(mapKey, ev.position.x, ev.position.y, ev.position.z);
          if (wpt) {
            ex = clampCoord(wpt.radar_x);
            ey = clampCoord(wpt.radar_y);
            elvl = normLvl(wpt.level || elvl);
          }
        }
        smokeFireEndIndex.push({
          kind: ev.type === 'smoke' ? 'smoke' : 'molotov',
          startTick: evStart,
          endTick: evEnd,
          x: ex,
          y: ey,
          level: elvl,
        });
      }
      const findMatchedExpireTick = (kind, detTick, ux, uy, ulvl) => {
        if (detTick === null) return null;
        for (const rec of smokeFireEndIndex) {
          if (rec.kind !== kind) continue;
          if (Math.abs(rec.startTick - detTick) > matchTolTicks) continue;
          if (ux !== null && uy !== null && rec.x !== null && rec.y !== null) {
            if (isMultiLevel && rec.level !== ulvl) continue;
            if (Math.hypot(rec.x - ux, rec.y - uy) > 36) continue;
          }
          return rec.endTick;
        }
        return null;
      };
      const pushRawUtil = (kind, ux, uy, ulvl) => {
        if (activeUtility.length >= 8 || !isUtilPointNearScene(ux, uy, ulvl)) return;
        const dup = activeUtility.some((a) => a.kind === kind && (!isMultiLevel || a.level === ulvl) && Math.hypot(a.radarX - ux, a.radarY - uy) <= 18);
        if (!dup) activeUtility.push({ kind, radarX: ux, radarY: uy, level: ulvl, radiusPx: kind === 'smoke' ? 28 : 22 });
      };
      for (const ut of Array.isArray(rawRound.utility_throws) ? rawRound.utility_throws : []) {
        if (!ut || typeof ut !== 'object') continue;
        const sub = normalizeUtilitySubtype(ut.utility_type || ut.subtype);
        const kind = sub === 'smokegrenade' ? 'smoke' : sub === 'molotov_inc' ? 'molotov' : null;
        const tTick = toFinite(ut.throw_tick ?? ut.tick);
        const dTick = toFinite(ut.detonate_tick);
        if (tTick === null && dTick === null) continue;
        if (!kind) {
          // Transient utility (flash / he / decoy) never stamped as active lingering cloud
          const minT = tick - transientBeforeTicks;
          const maxT = tick + transientAfterTicks;
          const inWin = (tTick !== null && tTick >= minT && tTick <= maxT) || (dTick !== null && dTick >= minT && dTick <= maxT);
          if (!inWin) continue;
          continue;
        }
        let ux = clampCoord(ut.end_radar_position?.radar_x ?? ut.end_radar_position?.x);
        let uy = clampCoord(ut.end_radar_position?.radar_y ?? ut.end_radar_position?.y);
        let ulvl = normLvl(ut.end_radar_position?.level || ut.level || defaultLevel);
        if ((ux === null || uy === null) && ut.end_position && mapKey) {
          const wpt = worldToRadarPoint(mapKey, ut.end_position.x, ut.end_position.y, ut.end_position.z);
          if (wpt) {
            ux = clampCoord(wpt.radar_x);
            uy = clampCoord(wpt.radar_y);
            ulvl = normLvl(wpt.level || ulvl);
          }
        }
        if (!isUtilPointNearScene(ux, uy, ulvl)) continue;
        const startT = tTick ?? dTick;
        const baseDet = dTick ?? tTick;
        const explicitExpire = toFinite(ut.expire_tick ?? ut.end_tick ?? ut.data?.end_tick ?? ut.data?.expire_tick)
          ?? findMatchedExpireTick(kind, dTick, ux, uy, ulvl);
        const expireT = explicitExpire ?? (baseDet + (kind === 'smoke' ? smokeDefaultTicks : molotovDefaultTicks));
        if (tick < startT || tick > expireT) continue;
        if (dTick !== null && tick < dTick) continue;
        pushRawUtil(kind, ux, uy, ulvl);
      }
      for (const ev of roundEvents) {
        if (!ev || (ev.type !== 'smoke' && ev.type !== 'fire')) continue;
        const sTick = toFinite(ev.tick);
        if (sTick === null) continue;
        const kind = ev.type === 'smoke' ? 'smoke' : 'molotov';
        const defaultTicks = kind === 'smoke' ? smokeDefaultTicks : molotovDefaultTicks;
        const eTick = toFinite(ev.end_tick ?? ev.expire_tick ?? ev.data?.end_tick ?? ev.data?.expire_tick)
          ?? (sTick + defaultTicks);
        if (tick < sTick || tick > eTick) continue;
        let ux = clampCoord(ev.radar_position?.radar_x ?? ev.radar_position?.x);
        let uy = clampCoord(ev.radar_position?.radar_y ?? ev.radar_position?.y);
        let ulvl = normLvl(ev.radar_position?.level || ev.level || defaultLevel);
        if ((ux === null || uy === null) && ev.position && mapKey) {
          const wpt = worldToRadarPoint(mapKey, ev.position.x, ev.position.y, ev.position.z);
          if (wpt) {
            ux = clampCoord(wpt.radar_x);
            uy = clampCoord(wpt.radar_y);
            ulvl = normLvl(wpt.level || ulvl);
          }
        }
        pushRawUtil(kind, ux, uy, ulvl);
      }
    }

    if (!focusPlayer && !players.length && !bomb && !activeUtility.length) return null;

    // Assign canonical per-side slot labels (CT1..CT5 / T1..T5) matching scene-grounding
    const slotCounts = { CT: 0, T: 0 };
    for (const p of players) {
      slotCounts[p.side] = Math.min(5, slotCounts[p.side] + 1);
      if (!p.slotLabel) p.slotLabel = `${p.side}${slotCounts[p.side]}`;
    }

    const focusSnapLevel = (focusKey
      ? players.find((p) => p.playerId && stripSteamIdPrefix(p.playerId).toLowerCase() === focusKey)?.level
      : null) || players[0]?.level || null;
    const resolvedSceneLevel = isMultiLevel
      ? normLvl(opts.level || focusSnapLevel || defaultLevel)
      : 'upper';

    return {
      hasRealSnapshot: true,
      mapSlug,
      level: resolvedSceneLevel,
      roundNumber,
      tick,
      sec,
      focusPlayer,
      players,
      bomb,
      activeUtility,
    };
  }

  function buildCriticalMomentCoachQuery(moment, dataset, frameOrCtx = {}, opts = {}) {
    if (!moment || typeof moment !== 'object') return null;
    const isFa = opts.isFa !== undefined
      ? Boolean(opts.isFa)
      : (opts.locale === 'en' ? false : (opts.locale === 'fa' ? true : getLocale() === 'fa'));
    const locale = isFa ? 'fa' : 'en';
    const model = buildCriticalMomentPauseCardModel(moment, {
      isFa,
      roundNumber: frameOrCtx?.roundNumber ?? opts.roundNumber,
      elapsedSec: frameOrCtx?.elapsedSec ?? opts.elapsedSec,
      overviewRound: opts.overviewRound || null,
    });
    if (!model) return null;

    const mapKey = normalizeMapKey(opts.mapName || dataset?.mapKey || dataset?.mapLabel || '') || '';
    const mapLabel = String(dataset?.mapLabel || mapKey || 'Map').trim();
    const ev = (moment.evidenceRefs && typeof moment.evidenceRefs === 'object') ? moment.evidenceRefs : (moment.evidence_refs || {});
    const sp = (moment.summaryParams && typeof moment.summaryParams === 'object') ? moment.summaryParams : (moment.summary_params || {});
    const rawEvents = Array.isArray(opts.rawRound?.events) ? opts.rawRound.events : [];
    const targetTick = model.tick != null ? model.tick : toFinite(frameOrCtx?.tick);
    const nearbyEvents = [];
    for (let i = 0; i < rawEvents.length && nearbyEvents.length < 4; i += 1) {
      const rev = rawEvents[i];
      if (!rev || typeof rev !== 'object') continue;
      const evTick = toFinite(rev.tick);
      if (targetTick != null && evTick != null && Math.abs(evTick - targetTick) > 256) continue;
      const kindStr = String(rev.type || rev.event || '').trim().toLowerCase();
      if (!kindStr) continue;
      nearbyEvents.push({
        event_id: rev.event_id ? String(rev.event_id) : null,
        type: kindStr,
        tick: evTick,
        sec: toFinite(rev.sec ?? rev.elapsed_seconds),
        callout: rev.callout || rev.area_callout || model.callout || null,
        player_id: rev.player_id || rev.attacker_id || rev.victim_id || null,
        side: rev.side === 'CT' || rev.side === 'T' ? rev.side : null,
      });
    }

    const focusPlayerId = moment.playerId || moment.player_id || opts.focusPlayerId || dataset?.focusPlayerId || null;
    const mistakeCodeRaw = ev.mistake_code || (model.kind !== 'good_play' ? sp.code : null) || null;
    const verdictCodeRaw = ev.mistake_code || ev.good_play_code || sp.code || null;
    const resolvedLevel = resolveReplayDeckForMoment(moment, frameOrCtx, dataset) || model.level || null;
    const cmSnap = buildCompactLiveSceneSnapshot({
      mapKey: mapKey || dataset?.mapLabel,
      level: resolvedLevel,
      roundNumber: model.roundNumber,
      tick: model.tick,
      sec: model.sec,
      callout: model.callout,
      focusPlayerId: focusPlayerId ? String(focusPlayerId) : null,
      frameOrMoment: frameOrCtx,
      moment,
      rawRound: opts.rawRound || null,
      quantization: opts.quantization,
    });
    const coachSceneContext = {
      schema_version: '6.0.0',
      source_page: 'replay_2d',
      matchId: dataset?.matchId || opts.matchId || null,
      roundNumber: model.roundNumber,
      tick: model.tick,
      sec: model.sec,
      eventId: ev.event_id ? String(ev.event_id) : model.id,
      mistakeCode: mistakeCodeRaw ? String(mistakeCodeRaw).toUpperCase() : null,
      verdictCode: verdictCodeRaw ? String(verdictCodeRaw).toUpperCase() : null,
      verdictPolarity: model.polarity,
      level: resolvedLevel,
      focusPlayerId: focusPlayerId ? String(focusPlayerId) : null,
      mapName: mapKey || String(dataset?.mapLabel || '') || null,
      callout: model.callout || null,
      utilityImpactTier: model.utilityTier || null,
      roundOutcomeReason: ev.round_outcome_reason || opts.overviewRound?.round_outcome_reason || null,
      criticalMomentId: model.id,
      nearbyEvents,
      ...(cmSnap ? { sceneSnapshot: cmSnap } : {}),
      locale,
    };

    const radarFocus = {
      mode: 'single',
      mapKey,
      mapName: mapLabel,
      areaCallout: model.callout || mapLabel,
      deckLevel: resolvedLevel || 'all',
      focusScope: 'player',
      activeLayers: ['kills', 'deaths', 'bomb_plants', 'utility'],
      eventFocus: model.kind,
      roundNumber: model.roundNumber,
      tick: model.tick,
      criticalMomentId: model.id,
    };

    const rTxt = model.roundNumber != null ? `R${model.roundNumber}` : 'Round';
    const calloutPart = model.callout ? ` @ ${model.callout}` : '';
    const prompt = model.kind === 'good_play'
      ? (isFa
          ? `حرکت درستِ ${rTxt} (${model.clockStr}${calloutPart}) در نقشهٔ ${mapLabel} را تحلیل کن: «${model.summary}» | چرا مؤثر بود: «${model.cause}». بر اساس داده‌های واقعی همین راند (اقتصاد، زمان، فاصلهٔ هم‌تیمی و Model C)، عامل برتری و الگوی تکرار آن را روی تخته تاکتیک رسم کن.`
          : `Analyze positive critical play ${rTxt} (${model.clockStr}${calloutPart}) on ${mapLabel}: "${model.summary}" | Why it worked: "${model.cause}". Using verified match telemetry, explain why it worked and draw the repeatable setup on the Strat Board.`)
      : (isFa
          ? `لحظهٔ حساس ${rTxt} (${model.clockStr}${calloutPart}) در نقشهٔ ${mapLabel} را عمیق تحلیل کن: «${model.summary}» | علت: «${model.cause}». بر اساس داده‌های واقعی همین راند، خطای اصلی و جای‌گیری یا یوتیلیتی اصلاحی را روی تخته تاکتیک رسم کن.`
          : `Analyze critical moment ${rTxt} (${model.clockStr}${calloutPart}) on ${mapLabel}: "${model.summary}" | Cause: "${model.cause}". Using verified match telemetry, identify the key error and draw the corrective positioning or utility on the Strat Board.`);
    const displayText = isFa
      ? `تحلیل عمیق ${rTxt} (${model.clockStr}${calloutPart}): ${model.kindLabel}`
      : `Deep Analysis ${rTxt} (${model.clockStr}${calloutPart}): ${model.kindLabel}`;

    return {
      prompt: prompt.slice(0, 880),
      displayText,
      radarFocus,
      coachSceneContext,
    };
  }

  function buildRadarEventStratDraft(selectedEvent, dataset, opts = {}) {
    if (!selectedEvent || !selectedEvent.point || typeof selectedEvent.point !== 'object') return null;
    const pt = selectedEvent.point;
    const type = String(selectedEvent.type || 'kills').trim().toLowerCase();
    const isFa = opts.isFa !== undefined ? Boolean(opts.isFa) : getLocale() === 'fa';
    const mapKey = normalizeMapKey(opts.mapName || dataset?.mapKey || dataset?.mapLabel || 'mirage') || 'de_mirage';
    const mapSlug = mapKey.replace(/^de_/, '') || 'mirage';
    const rx = clampCoord(pt.radar_x ?? pt.x);
    const ry = clampCoord(pt.radar_y ?? pt.y);
    if (rx === null || ry === null) return null;
    const isMultiLevel = Boolean(MAP_RADAR_META[mapKey] && MAP_RADAR_META[mapKey].z_threshold !== null);
    const level = isMultiLevel && String(pt.level || '').toLowerCase() === 'lower' ? 'lower' : 'upper';
    const rawSide = String(pt.side || pt.actor_side || '').trim().toUpperCase();
    const side = rawSide === 'CT' || rawSide === 'T' ? rawSide : (type === 'deaths' ? 'CT' : 'T');
    const roundNumber = Number.isFinite(Number(pt.round_number)) ? Math.max(1, Math.min(60, Math.round(Number(pt.round_number)))) : undefined;
    const tick = Number.isFinite(Number(pt.tick)) ? Math.max(0, Math.min(2000000, Math.round(Number(pt.tick)))) : undefined;
    const callout = String(pt.area_callout || '').trim().slice(0, 60);
    const utilSub = type === 'utility' ? normalizeUtilitySubtype(pt.utility_subtype || pt.utility_type) : null;
    const stampKind = utilSub === 'smokegrenade'
      ? 'smoke'
      : utilSub === 'molotov_inc'
        ? 'molotov'
        : utilSub === 'flashbang'
          ? 'flash'
          : utilSub === 'hegrenade'
            ? 'he'
            : null;
    const oppSide = side === 'CT' ? 'T' : 'CT';

    const players = [];
    const activeUtility = [];
    const utilityThrows = [];
    let bombState = null;

    if (type === 'utility' && stampKind) {
      const throwId = `ev_u_${roundNumber || 0}_${tick || 0}`;
      const ox = clampCoord(pt.origin_x);
      const oy = clampCoord(pt.origin_y);
      activeUtility.push({
        throwId,
        subtype: utilSub,
        state: ox !== null && oy !== null ? 'in_flight' : (stampKind === 'smoke' ? 'active_smoke' : stampKind === 'molotov' ? 'active_fire' : 'flash_wave'),
        radarPos: { radar_x: rx, radar_y: ry, level },
        level,
        side,
        ...(ox !== null && oy !== null ? { trail: [{ radar_x: ox, radar_y: oy, level }] } : {}),
      });
      if (ox !== null && oy !== null) {
        utilityThrows.push({
          throw_id: throwId,
          thrower_side: side,
          start_radar_position: { radar_x: ox, radar_y: oy, level },
          end_radar_position: { radar_x: rx, radar_y: ry, level },
        });
        players.push({
          playerId: String(pt.actor_id || 'thrower'),
          displayName: String(pt.actor_name || '').slice(0, 24),
          side,
          alive: true,
          radarPos: { radar_x: ox, radar_y: oy, level },
          yaw: (Math.round((Math.atan2(-(ry - oy), rx - ox) * 180) / Math.PI * 10) / 10) || 0,
        });
      }
      if (stampKind === 'smoke' || stampKind === 'molotov' || stampKind === 'flash' || stampKind === 'he') {
        activeUtility.push({
          throwId: `${throwId}_land`,
          subtype: utilSub,
          state: stampKind === 'smoke' ? 'active_smoke' : stampKind === 'molotov' ? 'active_fire' : 'flash_wave',
          radarPos: { radar_x: rx, radar_y: ry, level },
          level,
        });
      }
    } else if (type === 'bomb_plants') {
      bombState = {
        status: 'planted',
        radarPos: { radar_x: rx, radar_y: ry, level },
        level,
      };
      if (pt.actor_id || pt.actor_name) {
        players.push({
          playerId: String(pt.actor_id || 'planter'),
          displayName: String(pt.actor_name || '').slice(0, 24),
          side: 'T',
          alive: true,
          hasBomb: true,
          radarPos: { radar_x: rx, radar_y: ry, level },
        });
      }
    } else {
      const cx = clampCoord(pt.counterpart_x);
      const cy = clampCoord(pt.counterpart_y);
      players.push({
        playerId: String(pt.actor_id || 'actor'),
        displayName: String(pt.actor_name || '').slice(0, 24),
        side,
        alive: true,
        radarPos: { radar_x: rx, radar_y: ry, level },
        ...(cx !== null && cy !== null
          ? { yaw: (Math.round((Math.atan2(-(cy - ry), cx - rx) * 180) / Math.PI * 10) / 10) || 0 }
          : {}),
      });
      if (cx !== null && cy !== null) {
        players.push({
          playerId: String(pt.victim_id || pt.counterpart_id || 'counterpart'),
          displayName: String(pt.victim_name || pt.counterpart_name || '').slice(0, 24),
          side: oppSide,
          alive: true,
          radarPos: { radar_x: cx, radar_y: cy, level },
        });
      }
    }

    const evSnap = buildCompactLiveSceneSnapshot({
      mapKey,
      level: pt.level || level,
      roundNumber,
      tick,
      sec: pt.sec,
      callout: callout || null,
      focusPlayerId: pt.actor_id || opts.focusPlayerId || null,
      selectedEvent,
      rawRound: opts.rawRound || null,
      quantization: opts.quantization,
    });
    if (evSnap) {
      if (Array.isArray(evSnap.players) && evSnap.players.length > players.length) {
        players.length = 0;
        for (const sp of evSnap.players) {
          players.push({
            playerId: sp.playerId || sp.slotLabel || 'player',
            displayName: sp.displayName || '',
            side: sp.side,
            alive: true,
            radarPos: { radar_x: sp.radarX, radar_y: sp.radarY, level: sp.level || level },
            ...(sp.yawDeg !== undefined ? { yaw: sp.yawDeg } : {}),
            ...(sp.isBombCarrier ? { hasBomb: true } : {}),
          });
        }
      }
      if (!bombState && evSnap.bomb) {
        bombState = {
          status: evSnap.bomb.state || 'carried',
          radarPos: { radar_x: evSnap.bomb.radarX, radar_y: evSnap.bomb.radarY, level: evSnap.bomb.level || level },
          level: evSnap.bomb.level || level,
        };
      }
      if (Array.isArray(evSnap.activeUtility)) {
        for (const au of evSnap.activeUtility) {
          const dup = activeUtility.some((x) => {
            const xSub = normalizeUtilitySubtype(x.subtype || '');
            const aSub = au.kind === 'smoke' ? 'smokegrenade' : au.kind === 'molotov' ? 'molotov_inc' : au.kind === 'flash' ? 'flashbang' : 'hegrenade';
            const xr = x.radarPos?.radar_x;
            const yr = x.radarPos?.radar_y;
            return xSub === aSub && xr != null && yr != null && Math.hypot(xr - au.radarX, yr - au.radarY) <= 18;
          });
          if (!dup) {
            activeUtility.push({
              subtype: au.kind === 'smoke' ? 'smokegrenade' : au.kind === 'molotov' ? 'molotov_inc' : au.kind === 'flash' ? 'flashbang' : 'hegrenade',
              state: au.kind === 'smoke' ? 'active_smoke' : au.kind === 'molotov' ? 'active_fire' : 'flash_wave',
              radarPos: { radar_x: au.radarX, radar_y: au.radarY, level: au.level || level },
              level: au.level || level,
            });
          }
        }
      }
    }

    const title = [
      dataset?.mapLabel || mapSlug.charAt(0).toUpperCase() + mapSlug.slice(1),
      roundNumber ? `R${roundNumber}` : '',
      callout || (isFa ? 'رویداد رادار' : 'Radar Event'),
    ].filter(Boolean).join(' · ');

    const eventMoment = {
      id: `radar_${type}_${roundNumber || 0}_${tick || 0}`,
      roundNumber,
      tick,
      level,
      callout,
      teamSide: side,
      focusPlayerId: pt.actor_id || opts.focusPlayerId || null,
      players,
      activeUtility,
      utilityThrows,
      ...(bombState ? { bombState } : {}),
    };

    const stratDraft = {
      map: mapKey,
      slug: mapSlug,
      side,
      title: title.slice(0, 100),
      summary: String(pt.area_callout || '').slice(0, 200),
      ...(evSnap ? { sceneSnapshot: evSnap } : {}),
      sourceContext: {
        source_page: 'radar_overview',
        matchId: opts.matchId || dataset?.matchId || undefined,
        roundNumber,
        tick,
        callout: callout || undefined,
        focusPlayerId: pt.actor_id ? String(pt.actor_id) : undefined,
        teamSide: side,
      },
      elements: [],
      beforeElements: [],
      afterElements: [],
    };
    return { stratDraft, eventMoment };
  }

  function buildCriticalMomentStratDraft(moment, dataset, frame = null, opts = {}) {
    if (!moment || typeof moment !== 'object') return null;
    const isFa = opts.isFa !== undefined ? Boolean(opts.isFa) : getLocale() === 'fa';
    const mapKey = normalizeMapKey(opts.mapName || dataset?.mapKey || dataset?.mapLabel || 'mirage') || 'de_mirage';
    const mapSlug = mapKey.replace(/^de_/, '') || 'mirage';
    const model = buildCriticalMomentPauseCardModel(moment, {
      isFa,
      roundNumber: frame?.roundNumber ?? opts.roundNumber,
      elapsedSec: frame?.elapsedSec ?? opts.elapsedSec,
      overviewRound: opts.overviewRound || null,
    });
    if (!model) return null;

    const focusPlayerId = String(moment.playerId || moment.player_id || opts.focusPlayerId || dataset?.focusPlayerId || '').trim();
    const cmLiveSnap = buildCompactLiveSceneSnapshot({
      mapKey,
      level: model.level || frame?.level || null,
      roundNumber: model.roundNumber,
      tick: model.tick,
      sec: model.sec,
      callout: model.callout,
      focusPlayerId: focusPlayerId || null,
      frameOrMoment: frame,
      moment,
      rawRound: opts.rawRound || null,
      quantization: opts.quantization,
    });

    const framePlayers = Array.isArray(frame?.players) && frame.players.length > 0
      ? frame.players
      : (Array.isArray(cmLiveSnap?.players)
          ? cmLiveSnap.players.map((sp) => ({
              playerId: sp.playerId || sp.slotLabel,
              side: sp.side,
              alive: true,
              radarPos: { radar_x: sp.radarX, radar_y: sp.radarY, level: sp.level },
              yaw: sp.yawDeg,
              isBombCarrier: sp.isBombCarrier,
            }))
          : []);
    const alivePlayers = framePlayers.filter((p) => p && p.alive !== false && p.radarPos && Number.isFinite(Number(p.radarPos.radar_x)) && Number.isFinite(Number(p.radarPos.radar_y)));
    const focalPlayer =
      alivePlayers.find((p) => focusPlayerId && String(p.playerId) === focusPlayerId) ||
      framePlayers.find((p) => focusPlayerId && String(p.playerId) === focusPlayerId && p.radarPos) ||
      alivePlayers[0] ||
      null;

    const rawSide = String(moment.side || focalPlayer?.side || 'T').trim().toUpperCase();
    const side = rawSide === 'CT' ? 'CT' : 'T';

    const clampBoardPt = (v, fb = 512) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return fb;
      return Math.max(24, Math.min(1000, Math.round(n * 10) / 10));
    };
    const toBoardYaw = (rawYaw) => {
      const n = Number(rawYaw);
      if (!Number.isFinite(n)) return undefined;
      let a = ((-n % 360) + 360) % 360;
      if (a > 180) a -= 360;
      return Math.round(a * 10) / 10;
    };

    const calloutCenter = model.callout ? resolveCalloutCenterPixel(mapKey, model.callout) : null;
    const anchorX = clampBoardPt(focalPlayer?.radarPos?.radar_x ?? calloutCenter?.radar_x, 512);
    const anchorY = clampBoardPt(focalPlayer?.radarPos?.radar_y ?? calloutCenter?.radar_y, 512);
    const elements = [];
    const beforeElements = [];

    const orderedPlayers = [];
    if (focalPlayer && focalPlayer.radarPos) orderedPlayers.push(focalPlayer);
    for (const p of alivePlayers) {
      if (orderedPlayers.length >= 10) break;
      if (p !== focalPlayer) orderedPlayers.push(p);
    }

    const utilTargetX = clampBoardPt(calloutCenter?.radar_x ?? (anchorX > 512 ? anchorX - 68 : anchorX + 68), 512);
    const utilTargetY = clampBoardPt(calloutCenter?.radar_y ?? (anchorY > 512 ? anchorY - 52 : anchorY + 52), 512);
    const shiftX = anchorX > 512 ? -86 : 86;
    const shiftY = anchorY > 512 ? -64 : 64;
    const fixX2 = clampBoardPt(anchorX + shiftX);
    const fixY2 = clampBoardPt(anchorY + shiftY);
    const isUtilFix = model.kind === 'utility_fail' || model.kind === 'tactical_denial';
    const focusAfterX = isUtilFix ? anchorX : fixX2;
    const focusAfterY = isUtilFix ? anchorY : fixY2;

    const sideCounts = { CT: 0, T: 0 };
    for (const p of orderedPlayers) {
      const px = clampBoardPt(p.radarPos?.radar_x, anchorX);
      const py = clampBoardPt(p.radarPos?.radar_y, anchorY);
      const pSide = p.side === 'CT' ? 'CT' : 'T';
      sideCounts[pSide] = Math.min(5, sideCounts[pSide] + 1);
      const pYaw = toBoardYaw(p.yaw ?? p.yawDeg);
      const pLvl = p.radarPos?.level || undefined;
      const isFocusTok = p === focalPlayer;
      const tokenBefore = {
        type: 'player',
        side: pSide,
        x: px,
        y: py,
        label: `${pSide}${sideCounts[pSide]}`,
        ...(pLvl ? { level: pLvl } : {}),
        ...(pYaw !== undefined ? { yaw_deg: pYaw } : {}),
        ...(p.isBombCarrier || p.hasBomb ? { is_bomb_carrier: true } : {}),
      };
      beforeElements.push(tokenBefore);

      const moveAngleDeg = (!isUtilFix && isFocusTok && Math.hypot(focusAfterX - anchorX, focusAfterY - anchorY) >= 8)
        ? Math.round((Math.atan2(focusAfterY - anchorY, focusAfterX - anchorX) * 180 / Math.PI) * 10) / 10
        : pYaw;
      elements.push({
        ...tokenBefore,
        x: isFocusTok ? focusAfterX : px,
        y: isFocusTok ? focusAfterY : py,
        ...(moveAngleDeg !== undefined ? { yaw_deg: moveAngleDeg } : {}),
      });
    }
    if (!elements.length) {
      const fallbackToken = {
        type: 'player',
        side,
        x: anchorX,
        y: anchorY,
        label: `${side}1`,
      };
      elements.push({ ...fallbackToken, x: focusAfterX, y: focusAfterY });
      beforeElements.push({ ...fallbackToken });
    }

    if (cmLiveSnap?.bomb) {
      const bEl = {
        type: 'bomb',
        state: cmLiveSnap.bomb.state || 'carried',
        x: clampBoardPt(cmLiveSnap.bomb.radarX, anchorX),
        y: clampBoardPt(cmLiveSnap.bomb.radarY, anchorY),
        ...(cmLiveSnap.bomb.level ? { level: cmLiveSnap.bomb.level } : {}),
      };
      beforeElements.push({ ...bEl });
      const carriedByFocus = bEl.state === 'carried' && Boolean(focalPlayer?.isBombCarrier || focalPlayer?.hasBomb);
      elements.push({
        ...bEl,
        ...(carriedByFocus ? { x: focusAfterX, y: focusAfterY } : {}),
      });
    }
    if (Array.isArray(cmLiveSnap?.activeUtility)) {
      for (const au of cmLiveSnap.activeUtility.slice(0, 6)) {
        if (!au || (au.kind !== 'smoke' && au.kind !== 'molotov' && au.kind !== 'flash' && au.kind !== 'he')) continue;
        const uEl = {
          type: au.kind,
          x: clampBoardPt(au.radarX, utilTargetX),
          y: clampBoardPt(au.radarY, utilTargetY),
          ...(au.level ? { level: au.level } : {}),
        };
        beforeElements.push({ ...uEl });
        if (model.kind !== 'utility_fail') {
          elements.push({ ...uEl });
        }
      }
    }

    if (isUtilFix) {
      const evSub = normalizeUtilitySubtype(moment.summaryParams?.utility_type || moment.evidenceRefs?.utility_type);
      const stratUtil = evSub === 'flashbang' ? 'flash' : evSub === 'molotov_inc' ? 'molotov' : evSub === 'hegrenade' ? 'he' : 'smoke';
      const origUtilX = clampBoardPt((anchorX + utilTargetX) / 2, utilTargetX);
      const origUtilY = clampBoardPt((anchorY + utilTargetY) / 2, utilTargetY);
      beforeElements.push({
        type: stratUtil,
        x: origUtilX,
        y: origUtilY,
        label: isFa ? 'پرتاب قبلی' : 'Actual Throw',
      });
      if (Math.hypot(origUtilX - anchorX, origUtilY - anchorY) >= 20) {
        beforeElements.push({
          type: 'arrow',
          x: anchorX,
          y: anchorY,
          x2: origUtilX,
          y2: origUtilY,
          color: '#fb7185',
        });
      }
      elements.push({
        type: stratUtil,
        x: utilTargetX,
        y: utilTargetY,
        label: model.callout ? model.callout.slice(0, 20) : (isFa ? 'هدف اصلاح' : 'Fix Spot'),
      });
      elements.push({
        type: 'arrow',
        x: anchorX,
        y: anchorY,
        x2: Math.hypot(utilTargetX - anchorX, utilTargetY - anchorY) >= 24 ? utilTargetX : fixX2,
        y2: Math.hypot(utilTargetX - anchorX, utilTargetY - anchorY) >= 24 ? utilTargetY : fixY2,
        color: '#22d3ee',
      });
    } else {
      const exposedEndX = clampBoardPt(anchorX - Math.round(shiftX * 0.55));
      const exposedEndY = clampBoardPt(anchorY - Math.round(shiftY * 0.55));
      if (Math.hypot(exposedEndX - anchorX, exposedEndY - anchorY) >= 18) {
        beforeElements.push({
          type: 'arrow',
          x: anchorX,
          y: anchorY,
          x2: exposedEndX,
          y2: exposedEndY,
          color: '#fb7185',
        });
      }
      elements.push({
        type: 'arrow',
        x: anchorX,
        y: anchorY,
        x2: fixX2,
        y2: fixY2,
        color: '#22d3ee',
      });
      if (model.callout) {
        elements.push({
          type: 'smoke',
          x: clampBoardPt((utilTargetX + fixX2) / 2),
          y: clampBoardPt((utilTargetY + fixY2) / 2),
          label: isFa ? 'کاور' : 'Cover',
        });
      }
    }

    const rTag = model.roundNumber != null ? `R${model.roundNumber}` : 'Replay';
    const titleBase = model.callout ? `${rTag} · ${model.callout}` : `${rTag} · ${model.kindLabel}`;
    const title = (isFa ? `اصلاح تاکتیکی ${titleBase}` : `Tactical Fix ${titleBase}`).slice(0, 96);
    const notes = `${model.summary}\n${model.causeLabel} ${model.cause}`.slice(0, 580);

    return {
      mapSlug,
      side,
      title,
      notes,
      elements,
      beforeElements,
      isCoachDraft: true,
      criticalMomentKind: model.kind,
      verdictPolarity: model.polarity,
      ...(cmLiveSnap ? { sceneSnapshot: cmLiveSnap } : {}),
      sourceContext: {
        source_page: 'replay_2d',
        matchId: dataset?.matchId || opts.matchId || null,
        roundNumber: model.roundNumber,
        tick: model.tick,
        sec: model.sec,
        criticalMomentId: model.id,
        callout: model.callout || null,
      },
    };
  }

  function renderReplayCriticalPauseCardHtml(moment, opts = {}) {
    if (!moment || typeof moment !== 'object' || opts.dismissed) return '';
    const isFa = opts.isFa !== undefined ? Boolean(opts.isFa) : getLocale() === 'fa';
    const model = buildCriticalMomentPauseCardModel(moment, { ...opts, isFa });
    if (!model) return '';

    const i18nRef = globalRef?.CS2I18n;
    const tr = (key, fallback) => {
      if (i18nRef && typeof i18nRef.t === 'function') {
        const out = i18nRef.t(key, undefined, '__MISSING__');
        if (out && out !== '__MISSING__' && out !== key) return String(out);
      }
      return fallback;
    };

    const cardAria = tr('radarReplay.pauseCardAria', isFa ? 'کارت توضیح لحظهٔ حساس بازپخش' : 'Replay critical moment summary card');
    const closeLbl = tr('radarReplay.pauseCardClose', isFa ? 'بستن کارت لحظه' : 'Dismiss moment card');
    const resumeLbl = tr('radarReplay.pauseCardResume', isFa ? 'ادامه پخش' : 'Resume Playback');
    const coachLbl = tr('radarReplay.pauseCardCoach', isFa ? 'تحلیل عمیق مربی' : 'Deep Coach Analysis');
    const isPositive = model.polarity === 'positive';
    const stratLbl = isPositive
      ? tr('radarReplay.pauseCardStratBoardReview', isFa ? 'بررسی روی تخته تاکتیک' : 'Review on Strat Board')
      : tr('radarReplay.pauseCardStratBoard', isFa ? 'نمایش اصلاح روی تخته تاکتیک' : 'Show Fix on Strat Board');

    const hasCoach = opts.hasCoach !== false;
    const hasStratBoard = opts.hasStratBoard !== false;
    const metaHtml = model.metaItems
      .map((item) => `<span>${escHtml(item)}</span>`)
      .join('<span class="cs2-radar-cm-card__sep" aria-hidden="true">·</span>');
    const tagsHtml = [
      model.audienceLabel
        ? `<span class="cs2-radar-cm-card__tag is-audience-${escHtml(model.audience || 'team')}">${escHtml(model.audienceLabel)}</span>`
        : '',
      model.outcomeLabel
        ? `<span class="cs2-radar-cm-card__tag is-polarity-${escHtml(model.polarity || 'negative')}">${escHtml(model.outcomeLabel)}</span>`
        : '',
    ].filter(Boolean).join('');

    return `<aside class="cs2-radar-cm-card ${escHtml(model.cssClass)} is-polarity-${escHtml(model.polarity || 'negative')}" data-fs-cm-card="${escHtml(model.id)}" data-cm-kind="${escHtml(model.kind)}" data-cm-audience="${escHtml(model.audience || 'team')}" data-cm-polarity="${escHtml(model.polarity || 'negative')}" role="region" aria-label="${escHtml(cardAria)}" dir="${isFa ? 'rtl' : 'ltr'}">
      <div class="cs2-radar-cm-card__head">
        <div class="cs2-radar-cm-card__kind">
          <i class="cs2-radar-replay-cm-swatch ${escHtml(model.cssClass)}" aria-hidden="true"></i>
          <strong>${escHtml(model.kindLabel)}</strong>
          ${tagsHtml ? `<span class="cs2-radar-cm-card__tags">${tagsHtml}</span>` : ''}
        </div>
        <button type="button" class="cs2-radar-cm-card__close" data-fs-replay-action="dismiss-pause-card" title="${escHtml(closeLbl)}" aria-label="${escHtml(closeLbl)}">✕</button>
      </div>
      <div class="cs2-radar-cm-card__meta tnum">${metaHtml}</div>
      <h4 class="cs2-radar-cm-card__title">${escHtml(model.summary)}</h4>
      <p class="cs2-radar-cm-card__cause"><strong>${escHtml(model.causeLabel)}</strong> <span>${escHtml(model.cause)}</span></p>
      <div class="cs2-radar-cm-card__actions">
        <button type="button" class="cs2-radar-cm-card__btn is-primary" data-fs-replay-action="resume-from-card">${escHtml(resumeLbl)}</button>
        <button type="button" class="cs2-radar-cm-card__btn is-secondary" data-fs-replay-action="ask-critical-moment"${hasCoach ? '' : ' disabled'}>${escHtml(coachLbl)}</button>
        <button type="button" class="cs2-radar-cm-card__btn is-secondary" data-fs-replay-action="open-critical-strat"${hasStratBoard ? '' : ' disabled'}>${escHtml(stratLbl)}</button>
      </div>
    </aside>`;
  }

  function extractReplayCombatBurstRanges(round, startTick, endTick, options = {}) {
    const sTick = Number.isFinite(Number(startTick)) ? Number(startTick) : 0;
    const eTick = Number.isFinite(Number(endTick)) ? Number(endTick) : sTick;
    const span = Math.max(0, eTick - sTick);
    const snaps = Array.isArray(round?.snapshots_by_player) ? round.snapshots_by_player : [];
    const optAdaptive = Boolean(options?.adaptiveHz);
    const hasAdaptiveMeta = Boolean(
      optAdaptive ||
      (Number(round?.combat_frames) > 0) ||
      snaps.some((ps) => ps?.sampling?.adaptive_hz === true || Number(ps?.sampling?.combat_interval_ticks) === 1)
    );
    if (!snaps.length || span <= 0) {
      return { isAdaptive64Hz: hasAdaptiveMeta, ranges: [] };
    }

    const tickSet = new Set();
    for (let i = 0; i < snaps.length; i += 1) {
      const rows = Array.isArray(snaps[i]?.rows) ? snaps[i].rows : [];
      for (let j = 0; j < rows.length; j += 1) {
        const tk = Number(rows[j]?.[0]);
        if (Number.isFinite(tk)) tickSet.add(Math.round(tk));
      }
    }
    const ticks = Array.from(tickSet).sort((a, b) => a - b);
    if (ticks.length < 2) {
      return { isAdaptive64Hz: hasAdaptiveMeta, ranges: [] };
    }

    const ranges = [];
    let bStart = null;
    let bEnd = null;
    for (let i = 1; i < ticks.length; i += 1) {
      const prev = ticks[i - 1];
      const cur = ticks[i];
      const gap = cur - prev;
      if (gap === 1) {
        if (bStart === null) {
          bStart = prev;
          bEnd = cur;
        } else {
          bEnd = cur;
        }
      } else if (bStart !== null && gap <= 2) {
        bEnd = cur;
      } else if (bStart !== null) {
        ranges.push({
          startTick: bStart,
          endTick: bEnd,
          startRatio: Math.max(0, Math.min(1, (bStart - sTick) / span)),
          endRatio: Math.max(0, Math.min(1, (bEnd - sTick) / span)),
        });
        bStart = null;
        bEnd = null;
      }
    }
    if (bStart !== null) {
      ranges.push({
        startTick: bStart,
        endTick: bEnd,
        startRatio: Math.max(0, Math.min(1, (bStart - sTick) / span)),
        endRatio: Math.max(0, Math.min(1, (bEnd - sTick) / span)),
      });
    }

    return {
      isAdaptive64Hz: hasAdaptiveMeta || ranges.length > 0,
      ranges,
    };
  }

  function isTickInCombatBurst(ranges, tick) {
    if (!Array.isArray(ranges) || !ranges.length) return false;
    const tk = Number(tick);
    if (!Number.isFinite(tk)) return false;
    let lo = 0;
    let hi = ranges.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const r = ranges[mid];
      if (tk < r.startTick) hi = mid - 1;
      else if (tk > r.endTick) lo = mid + 1;
      else return true;
    }
    return false;
  }

  function extractReplayWinProbSparkline(round, startTick, endTick, overviewRound = null) {
    const sTick = Number.isFinite(Number(startTick)) ? Number(startTick) : 0;
    const eTick = Number.isFinite(Number(endTick)) ? Number(endTick) : sTick;
    const span = Math.max(0, eTick - sTick);
    const rawTimeline = Array.isArray(round?.win_prob_timeline) && round.win_prob_timeline.length > 0
      ? round.win_prob_timeline
      : (Array.isArray(overviewRound?.win_prob_timeline) && overviewRound.win_prob_timeline.length > 0
          ? overviewRound.win_prob_timeline
          : null);
    const roundSwing = (round?.round_swing && typeof round.round_swing === 'object')
      ? round.round_swing
      : ((overviewRound?.round_swing && typeof overviewRound.round_swing === 'object') ? overviewRound.round_swing : null);

    const clampPct = (v) => Math.max(0, Math.min(100, Math.round(v * 10) / 10));
    const toNum = (v) => {
      if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };

    const points = [];
    let isSummaryFallback = false;

    if (rawTimeline) {
      for (let i = 0; i < rawTimeline.length; i += 1) {
        const pt = rawTimeline[i];
        if (!pt || typeof pt !== 'object') continue;
        const ctRaw = toNum(pt.ct_win_prob_pct ?? pt.ctProbPct);
        const tRaw = toNum(pt.t_win_prob_pct ?? pt.tProbPct);
        const ctPct = ctRaw !== null ? clampPct(ctRaw) : (tRaw !== null ? clampPct(100 - tRaw) : null);
        if (ctPct === null) continue;
        const tPct = tRaw !== null ? clampPct(tRaw) : clampPct(100 - ctPct);
        const tk = toNum(pt.tick);
        let ratio = 0;
        if (tk !== null && span > 0) {
          ratio = Math.max(0, Math.min(1, (tk - sTick) / span));
        } else if (rawTimeline.length > 1) {
          ratio = i / (rawTimeline.length - 1);
        }
        points.push({
          tick: tk !== null ? Math.round(tk) : null,
          ratio: Math.round(ratio * 10000) / 10000,
          ctProbPct: ctPct,
          tProbPct: tPct,
          bombPlanted: Boolean(pt.bomb_planted),
        });
      }
      points.sort((a, b) => a.ratio - b.ratio || ((a.tick ?? 0) - (b.tick ?? 0)));
    } else if (roundSwing) {
      const startCt = toNum(roundSwing.start_ct_prob_pct);
      const endCt = toNum(roundSwing.end_ct_prob_pct);
      if (startCt !== null && endCt !== null) {
        isSummaryFallback = true;
        const sc = clampPct(startCt);
        const ec = clampPct(endCt);
        points.push({ tick: sTick, ratio: 0, ctProbPct: sc, tProbPct: clampPct(100 - sc), bombPlanted: false });
        points.push({ tick: eTick, ratio: 1, ctProbPct: ec, tProbPct: clampPct(100 - ec), bombPlanted: false });
      }
    }

    if (!points.length) {
      return {
        available: false,
        isSummaryFallback: false,
        points: [],
        startCtPct: null,
        endCtPct: null,
        winnerSide: round?.outcome?.winner_side || overviewRound?.outcome?.winner_side || null,
      };
    }

    return {
      available: true,
      isSummaryFallback,
      points,
      startCtPct: points[0].ctProbPct,
      endCtPct: points[points.length - 1].ctProbPct,
      winnerSide: round?.outcome?.winner_side || overviewRound?.outcome?.winner_side || null,
    };
  }

  function interpolateReplayWinProbAtRatio(winProbData, ratio) {
    if (!winProbData || !winProbData.available || !Array.isArray(winProbData.points) || !winProbData.points.length) {
      return null;
    }
    const r = Math.max(0, Math.min(1, Number(ratio) || 0));
    const pts = winProbData.points;
    let cur = pts[0];
    for (let i = 1; i < pts.length; i += 1) {
      if (pts[i].ratio <= r + 1e-6) cur = pts[i];
      else break;
    }
    return {
      ctProbPct: cur.ctProbPct,
      tProbPct: cur.tProbPct,
      bombPlanted: Boolean(cur.bombPlanted),
      ratio: cur.ratio,
    };
  }

  function buildWinProbSparklineSvgMarkup(winProbData, progress = 0) {
    if (!winProbData || !winProbData.available || !Array.isArray(winProbData.points) || winProbData.points.length < 2) {
      return '';
    }
    const pts = winProbData.points;
    const coords = [];
    // Step-hold line matching discrete CS2 win-probability events
    for (let i = 0; i < pts.length; i += 1) {
      const x = Math.round(pts[i].ratio * 1000) / 10;
      const y = Math.round((100 - pts[i].ctProbPct) * 10) / 10;
      if (i > 0 && !winProbData.isSummaryFallback) {
        const prevY = Math.round((100 - pts[i - 1].ctProbPct) * 10) / 10;
        coords.push(`${x},${prevY}`);
      }
      coords.push(`${x},${y}`);
    }
    if (pts[pts.length - 1].ratio < 1) {
      const lastY = Math.round((100 - pts[pts.length - 1].ctProbPct) * 10) / 10;
      coords.push(`100,${lastY}`);
    }
    const linePts = coords.join(' ');
    const areaPts = `0,100 ${linePts} 100,100`;
    const headX = Math.max(0, Math.min(100, Math.round((Number(progress) || 0) * 1000) / 10));
    const cur = interpolateReplayWinProbAtRatio(winProbData, progress);
    const headY = cur ? Math.round((100 - cur.ctProbPct) * 10) / 10 : 50;
    return `<svg class="cs2-radar-replay-winprob-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <line x1="0" y1="50" x2="100" y2="50" class="cs2-radar-replay-wp-mid"></line>
      <polygon points="${areaPts}" class="cs2-radar-replay-wp-area"></polygon>
      <polyline points="${linePts}" class="cs2-radar-replay-wp-line"></polyline>
      <line x1="${headX}" y1="0" x2="${headX}" y2="100" class="cs2-radar-replay-wp-head" data-fs-replay-wp-head></line>
      <circle cx="${headX}" cy="${headY}" r="3.2" class="cs2-radar-replay-wp-dot" data-fs-replay-wp-dot></circle>
    </svg>`;
  }

  function formatReplayWinProbBadgeText(wp) {
    if (!wp || wp.ctProbPct == null) return '';
    const ct = Math.round(Number(wp.ctProbPct));
    const t = Math.round(Number(wp.tProbPct != null ? wp.tProbPct : (100 - ct)));
    return ct >= t ? `CT ${ct}%` : `T ${t}%`;
  }

  function resolveRoundWinnerAndPlayerSide(roundObj, overviewRound, playerId, teamId) {
    const rawSide =
      (teamId && roundObj?.side_by_team?.[teamId]) ||
      (teamId && overviewRound?.side_by_team?.[teamId]) ||
      null;
    const normSide = rawSide ? String(rawSide).trim().toUpperCase() : null;
    const side = normSide === 'CT' || normSide === 'T' ? normSide : null;
    const rawWinner =
      roundObj?.outcome?.winner_side ||
      overviewRound?.outcome?.winner_side ||
      null;
    const normWinner = rawWinner ? String(rawWinner).trim().toUpperCase() : null;
    const winnerSide = normWinner === 'CT' || normWinner === 'T' ? normWinner : null;
    return { side, winnerSide };
  }

  /**
   * Computes a lightweight, pre-projected Ghost Path SVG polyline comparing the focus player's
   * route against another round on the same map (preferring a WON round on the same side,
   * then falling back to any other round on the same side, then any other round with frames
   * so every round can display a Ghost path when replay data exists).
   * Downsampled to <= maxPoints so 60fps replay ticks incur zero per-frame projection overhead.
   */
  function stripSteamIdPrefix(rawId) {
    const s = String(rawId || '').trim();
    if (!s) return '';
    return s.replace(/^steam:/i, '').trim();
  }

  function isReplayPlayerMatch(playerObj, focusId, pidFallback = '') {
    const targetRaw = String(focusId || '').trim();
    if (!targetRaw) return false;
    const targetLower = targetRaw.toLowerCase();
    const targetStripped = stripSteamIdPrefix(targetRaw).toLowerCase();

    const candidates = [
      pidFallback,
      playerObj?.playerId,
      playerObj?.player_id,
      playerObj?.steamId,
      playerObj?.steam_id,
    ]
      .map((v) => String(v || '').trim())
      .filter(Boolean);

    for (let i = 0; i < candidates.length; i += 1) {
      const candRaw = candidates[i];
      const candLower = candRaw.toLowerCase();
      const candStripped = stripSteamIdPrefix(candRaw).toLowerCase();
      if (candLower === targetLower || (targetStripped && candStripped === targetStripped)) {
        return true;
      }
    }

    const nameRaw = String(playerObj?.displayName || playerObj?.name || '').trim();
    if (nameRaw && nameRaw.toLowerCase() === targetLower) {
      return true;
    }
    return false;
  }

  function resolveCanonicalReplayFocusPlayer(focusId, { players = [], playerIndex = [], overviewDoc = null } = {}) {
    const rawId = String(focusId || '').trim();
    if (!rawId) return null;
    const ovPlayers = Array.isArray(overviewDoc?.players) ? overviewDoc.players : [];
    const framePlayers = Array.isArray(players) ? players : [];
    const idxPlayers = Array.isArray(playerIndex) ? playerIndex : [];

    const hitFrame = framePlayers.find((p) => p && isReplayPlayerMatch(p, rawId)) || null;
    const hitIdx = idxPlayers.find((p) => p && isReplayPlayerMatch(p, rawId)) || null;
    const hitOv = ovPlayers.find((p) => p && isReplayPlayerMatch(p, rawId)) || null;

    const resolvedPlayerId = String(
      hitFrame?.playerId ||
      hitFrame?.player_id ||
      hitIdx?.player_id ||
      hitOv?.player_id ||
      rawId
    ).trim();
    const rawName = String(
      hitFrame?.displayName ||
      hitFrame?.name ||
      hitIdx?.display_name ||
      hitIdx?.name ||
      hitOv?.name ||
      hitOv?.display_name ||
      ''
    ).trim();
    const cleanDisplay = rawName || stripSteamIdPrefix(resolvedPlayerId) || resolvedPlayerId;
    return {
      rawId,
      resolvedPlayerId,
      displayName: cleanDisplay,
      side: hitFrame?.side || null,
      alive: hitFrame ? hitFrame.alive !== false : null,
      matched: Boolean(hitFrame || hitIdx || hitOv),
    };
  }

  function extractGhostPathData(deepDoc, activeRound, options = {}) {
    const empty = (reason, extra = {}) => ({
      available: false,
      reason,
      pathD: '',
      points: [],
      sourceRoundNumber: null,
      sourceOutcome: '',
      comparisonKind: '',
      targetRoundNumber: activeRound ? Number(activeRound.round_number || 0) || null : null,
      playerId: null,
      side: extra.side || null,
      mapKey: extra.mapKey || '',
    });

    const opts = options && typeof options === 'object' ? options : {};
    const rounds = Array.isArray(deepDoc?.rounds) ? deepDoc.rounds : [];
    if (!activeRound || !rounds.length) return empty('no_rounds');

    const mapName = String(opts.mapName || deepDoc?.coordinate_system?.map_name || '').trim();
    const mapKey = normalizeMapKey(mapName);
    if (!mapKey) return empty('unsupported_map');

    const q = Number.isFinite(Number(opts.quantization)) && Number(opts.quantization) > 0
      ? Number(opts.quantization)
      : (Number.isFinite(Number(deepDoc?.coordinate_system?.quantization_game_units)) &&
          Number(deepDoc.coordinate_system.quantization_game_units) > 0
        ? Number(deepDoc.coordinate_system.quantization_game_units)
        : DEFAULT_REPLAY_QUANTIZATION);
    const maxPoints = Math.max(8, Math.min(240, Math.round(Number(opts.maxPoints) || 96)));
    const ovRounds = Array.isArray(opts.overviewDoc?.rounds) ? opts.overviewDoc.rounds : [];
    const findOvRound = (rn) => ovRounds.find((r) => Number(r?.round_number) === Number(rn)) || null;

    const pIndex = Array.isArray(deepDoc?.player_index) ? deepDoc.player_index : [];
    const activeSnaps = Array.isArray(activeRound.snapshots_by_player) ? activeRound.snapshots_by_player : [];
    let focusPid = opts.focusPlayerId ? String(opts.focusPlayerId).trim() : '';
    if (focusPid) {
      const canonical = resolveCanonicalReplayFocusPlayer(focusPid, {
        playerIndex: pIndex,
        overviewDoc: opts.overviewDoc,
      });
      const snapMatch = activeSnaps.find((ps) => ps && isReplayPlayerMatch(ps, focusPid, ps.player_id));
      if (snapMatch?.player_id) {
        focusPid = String(snapMatch.player_id).trim();
      } else if (canonical?.resolvedPlayerId) {
        focusPid = canonical.resolvedPlayerId;
      }
    }
    if (!focusPid && activeSnaps.length) {
      focusPid = String(activeSnaps[0]?.player_id || '').trim();
    }
    if (!focusPid) return empty('no_focus_player', { mapKey });

    const pMeta = pIndex.find((p) => p && isReplayPlayerMatch(p, focusPid, p.player_id)) || null;
    const teamId = pMeta?.team_id ? String(pMeta.team_id) : null;
    const activeRn = Number(activeRound.round_number || 0) || null;
    const activeInfo = resolveRoundWinnerAndPlayerSide(activeRound, findOvRound(activeRn), focusPid, teamId);

    const explicitRn = opts.ghostRoundNumber != null ? Number(opts.ghostRoundNumber) : null;
    let bestWonSameSide = null;
    let bestWonSameSideDist = Infinity;
    let bestSameSide = null;
    let bestSameSideDist = Infinity;
    let bestOtherRound = null;
    let bestOtherRoundDist = Infinity;

    for (let i = 0; i < rounds.length; i++) {
      const cand = rounds[i];
      if (!cand || typeof cand !== 'object' || cand.is_knife_round) continue;
      const candRn = Number(cand.round_number || i + 1);
      if (activeRn != null && candRn === activeRn) continue;
      if (explicitRn != null && candRn !== explicitRn) continue;
      const snaps = Array.isArray(cand.snapshots_by_player) ? cand.snapshots_by_player : [];
      const pSnap = snaps.find(
        (ps) => ps && isReplayPlayerMatch(ps, focusPid, ps.player_id) && Array.isArray(ps.rows) && ps.rows.length >= 2
      );
      if (!pSnap) continue;
      const candAliveCount = pSnap.rows.filter((row) => Array.isArray(row) && row.length >= 9 && Number.isFinite(Number(row[0])) && row[8] !== false).length;
      if (candAliveCount < 2) continue;

      const candInfo = resolveRoundWinnerAndPlayerSide(cand, findOvRound(candRn), focusPid, teamId);
      const outcome = candInfo.side && candInfo.winnerSide
        ? (candInfo.winnerSide === candInfo.side ? 'WIN' : 'LOSS')
        : '';
      const dist = activeRn != null ? Math.abs(candRn - activeRn) : i;
      const entry = {
        roundNumber: candRn,
        side: candInfo.side || activeInfo.side || null,
        sourceOutcome: outcome,
        rows: pSnap.rows,
      };

      if (activeInfo.side && candInfo.side === activeInfo.side) {
        if (outcome === 'WIN' && dist < bestWonSameSideDist) {
          bestWonSameSideDist = dist;
          bestWonSameSide = { ...entry, comparisonKind: 'won_same_side' };
        }
        if (dist < bestSameSideDist) {
          bestSameSideDist = dist;
          bestSameSide = { ...entry, comparisonKind: 'same_side' };
        }
      }
      if (dist < bestOtherRoundDist) {
        bestOtherRoundDist = dist;
        bestOtherRound = { ...entry, comparisonKind: 'other_round' };
      }
    }

    const bestCand = bestWonSameSide || bestSameSide || bestOtherRound;
    if (!bestCand) {
      return empty('no_other_round', { side: activeInfo.side, mapKey });
    }

    const aliveRows = bestCand.rows
      .filter((row) => Array.isArray(row) && row.length >= 9 && Number.isFinite(Number(row[0])) && row[8] !== false)
      .slice()
      .sort((a, b) => Number(a[0]) - Number(b[0]));

    if (aliveRows.length < 2) {
      return empty('no_frames', { side: activeInfo.side, mapKey });
    }

    const step = aliveRows.length > maxPoints ? (aliveRows.length - 1) / (maxPoints - 1) : 1;
    const pts = [];
    let lastIdx = -1;
    for (let k = 0; k < maxPoints; k++) {
      const idx = aliveRows.length > maxPoints ? Math.round(k * step) : k;
      if (idx >= aliveRows.length) break;
      if (idx === lastIdx) continue;
      lastIdx = idx;
      const row = aliveRows[idx];
      const wx = Number(row[1]) * q;
      const wy = Number(row[2]) * q;
      const wz = row[3] != null && Number.isFinite(Number(row[3])) ? Number(row[3]) * q : 0;
      const rp = worldToRadarPoint(mapName, wx, wy, wz);
      if (!rp || !Number.isFinite(Number(rp.radar_x)) || !Number.isFinite(Number(rp.radar_y))) continue;
      const rx = Math.round(Number(rp.radar_x) * 10) / 10;
      const ry = Math.round(Number(rp.radar_y) * 10) / 10;
      if (pts.length) {
        const prev = pts[pts.length - 1];
        if (Math.hypot(rx - prev.x, ry - prev.y) < 3 && idx < aliveRows.length - 1) continue;
      }
      pts.push({ tick: Number(row[0]), x: rx, y: ry });
    }

    if (pts.length < 2) {
      return empty('no_frames', { side: activeInfo.side, mapKey });
    }

    const pathD = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`)
      .join(' ');

    return {
      available: true,
      reason: 'ok',
      pathD,
      points: pts,
      sourceRoundNumber: bestCand.roundNumber,
      sourceOutcome: bestCand.sourceOutcome || '',
      comparisonKind: bestCand.comparisonKind || 'same_side',
      targetRoundNumber: activeRn,
      playerId: focusPid,
      side: bestCand.side,
      mapKey,
      pointCount: pts.length,
    };
  }

  function renderGhostPathOverlaySvg(ghostData, opts = {}) {
    if (!ghostData || !ghostData.available || !ghostData.pathD || !Array.isArray(ghostData.points) || ghostData.points.length < 2) {
      return '';
    }
    const isFa = Boolean(opts.isFa);
    const side = ghostData.side === 'CT' ? 'CT' : 'T';
    const strokeColor = side === 'CT' ? '#38bdf8' : '#f59e0b';
    const startPt = ghostData.points[0];
    const endPt = ghostData.points[ghostData.points.length - 1];
    const i18nRef = globalRef?.CS2I18n;
    const outcome = ghostData.sourceOutcome || 'WIN';
    let badgeText = '';
    if (outcome === 'WIN') {
      const badgeTpl = i18nRef && typeof i18nRef.t === 'function'
        ? i18nRef.t('radarReplay.ghostBadge', undefined, isFa ? 'مسیر شبح R{round} ({side} برد)' : 'Ghost R{round} ({side} WIN)')
        : (isFa ? 'مسیر شبح R{round} ({side} برد)' : 'Ghost R{round} ({side} WIN)');
      badgeText = formatLabelTpl(badgeTpl, { round: ghostData.sourceRoundNumber, side });
    } else if (outcome === 'LOSS') {
      badgeText = isFa
        ? `مسیر شبح R${ghostData.sourceRoundNumber} (${side} باخت)`
        : `Ghost R${ghostData.sourceRoundNumber} (${side} LOSS)`;
    } else {
      badgeText = isFa
        ? `مسیر شبح R${ghostData.sourceRoundNumber}`
        : `Ghost R${ghostData.sourceRoundNumber}`;
    }

    return `<g class="cs2-radar-layer-ghost-path" data-ghost-round="${escHtml(ghostData.sourceRoundNumber)}" data-ghost-side="${escHtml(side)}" style="pointer-events:none" aria-hidden="true">
      <path class="cs2-radar-ghost-path" d="${escHtml(ghostData.pathD)}" fill="none" stroke="${strokeColor}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="8 6" stroke-opacity="0.48" />
      <circle cx="${startPt.x}" cy="${startPt.y}" r="5.5" fill="none" stroke="${strokeColor}" stroke-width="2" stroke-opacity="0.6" />
      <circle cx="${endPt.x}" cy="${endPt.y}" r="7" fill="none" stroke="${strokeColor}" stroke-width="2.2" stroke-opacity="0.72" />
      <circle cx="${endPt.x}" cy="${endPt.y}" r="2.6" fill="${strokeColor}" fill-opacity="0.75" />
      ${opts.showLabel === false ? '' : `<g transform="translate(28 74)">
        <rect x="0" y="0" width="186" height="24" rx="4" fill="rgba(10,15,21,0.78)" stroke="${strokeColor}" stroke-opacity="0.55" stroke-width="1" />
        <line x1="8" y1="12" x2="26" y2="12" stroke="${strokeColor}" stroke-width="2.4" stroke-dasharray="4 3" stroke-opacity="0.85" />
        <text x="34" y="16" font-size="11.5" font-weight="700" fill="${strokeColor}" direction="ltr" unicode-bidi="isolate">${escHtml(badgeText)}</text>
      </g>`}
    </g>`;
  }

  function renderReplayControllerBarHtml(opts = {}) {
    const isFa = Boolean(opts.isFa);
    const rounds = Array.isArray(opts.rounds) ? opts.rounds : [];
    const activeRoundNumber = opts.activeRoundNumber != null ? Number(opts.activeRoundNumber) : null;
    const playing = Boolean(opts.playing);
    const hasReplayFrames = Boolean(opts.hasReplayFrames);
    const speed = Number.isFinite(Number(opts.speed)) && Number(opts.speed) > 0 ? Number(opts.speed) : 1;
    const elapsedSec = Number(opts.elapsedSec) || 0;
    const durationSec = Number(opts.durationSec) || 0;
    const progress = Math.max(0, Math.min(1, Number(opts.progress) || 0));
    const sliderVal = Math.round(progress * 1000);
    const markers = Array.isArray(opts.markers) ? opts.markers : [];
    const adaptiveHz = Boolean(opts.adaptiveHz);
    const isCombatBurst = Boolean(opts.isCombatBurst);
    const burstRanges = Array.isArray(opts.burstRanges) ? opts.burstRanges : [];
    const criticalMoments = Array.isArray(opts.criticalMoments) ? opts.criticalMoments : [];
    const criticalMeta = opts.criticalMomentsMeta && typeof opts.criticalMomentsMeta === 'object'
      ? opts.criticalMomentsMeta
      : { hasCriticalMomentsData: criticalMoments.length > 0, isLegacyFallback: criticalMoments.length === 0 };
    const winProbData = opts.winProbData && opts.winProbData.available ? opts.winProbData : null;
    const curWinProb = winProbData ? interpolateReplayWinProbAtRatio(winProbData, progress) : null;
    const noFramesLabel = isFa ? 'بدون فریم' : 'no frames';
    const roundAria = isFa ? 'انتخاب راند برای پخش' : 'Select round for replay';
    const playLabel = playing ? (isFa ? 'توقف' : 'Pause') : (isFa ? 'پخش' : 'Play');
    const backAria = isFa ? '۵ ثانیه عقب' : 'Back 5 seconds';
    const fwdAria = isFa ? '۵ ثانیه جلو' : 'Forward 5 seconds';
    const scrubAria = isFa ? 'خط زمان راند' : 'Round timeline scrubber';
    const i18nRef = globalRef?.CS2I18n;
    const tReplay = (key, fallback, params) => (i18nRef && typeof i18nRef.t === 'function' ? i18nRef.t(key, params, fallback) : formatLabelTpl(fallback, params || {}));
    const hzTitle = tReplay('radarReplay.adaptiveHzTitle', isFa ? 'نمونه‌برداری تطبیقی ۶۴ تیک در لحظهٔ درگیری داغ' : 'Adaptive 64Hz sampling during hot combat');
    const wpAria = tReplay('radarReplay.winProbLiveAria', isFa ? 'احتمال برد زندهٔ راند' : 'Live round win probability');

    const roundOptionsHtml = rounds.map((r) => {
      const rn = Number(r.roundNumber);
      const selected = activeRoundNumber === rn ? ' selected' : '';
      const baseLbl = formatReplayRoundLabel(r, isFa);
      const suffix = r.hasReplayFrames === false ? ` (${noFramesLabel})` : '';
      return `<option value="${rn}" data-has-frames="${r.hasReplayFrames === false ? '0' : '1'}"${selected}>${escHtml(`${baseLbl}${suffix}`)}</option>`;
    }).join('');

    const burstBandsHtml = burstRanges.map((b) => {
      const leftPct = Math.max(0, Math.min(100, (Number(b.startRatio) || 0) * 100));
      const rightPct = Math.max(leftPct, Math.min(100, (Number(b.endRatio) || 0) * 100));
      const widthPct = Math.max(0.5, rightPct - leftPct);
      return `<i class="cs2-radar-replay-burst-band" style="inset-inline-start:${leftPct.toFixed(2)}%;width:${widthPct.toFixed(2)}%"></i>`;
    }).join('');

    const markersHtml = markers.map((m) => {
      const pct = Math.max(0, Math.min(100, (Number(m.ratio) || 0) * 100)).toFixed(2);
      const kindCls = m.kind === 'plant' || m.kind === 'defuse' || m.kind === 'explode' ? `is-${m.kind}` : 'is-kill';
      const sideCls = m.side === 'CT' ? ' is-ct' : (m.side === 'T' ? ' is-t' : '');
      const titleText = `${formatReplayClock(durationSec * (Number(m.ratio) || 0))} · ${m.label || m.kind}`;
      return `<i class="cs2-radar-replay-marker ${kindCls}${sideCls}" style="inset-inline-start:${pct}%" title="${escHtml(titleText)}"></i>`;
    }).join('');

    const activeCriticalMomentId = opts.activeCriticalMoment?.id || opts.activeCriticalMomentId || null;
    const cmMarkersHtml = criticalMoments.map((cm) => {
      const pct = Math.max(0, Math.min(100, (Number(cm.ratio) || 0) * 100)).toFixed(2);
      const meta = REPLAY_CRITICAL_KIND_META[cm.kind] || REPLAY_CRITICAL_KIND_META.mistake;
      const cssCls = cm.cssClass || meta.cssClass;
      const sevCls = cm.severity ? ` is-sev-${cm.severity}` : ' is-sev-medium';
      const activeCls = activeCriticalMomentId && cm.id === activeCriticalMomentId ? ' is-active' : '';
      const clockStr = formatReplayClock(cm.sec != null ? cm.sec : durationSec * (Number(cm.ratio) || 0));
      const kindText = cm.kindLabel || (isFa ? meta.fa : meta.en);
      const calloutPart = cm.callout ? ` @ ${cm.callout}` : '';
      const summaryPart = cm.label && cm.label !== kindText ? ` — ${cm.label}` : '';
      const jumpHint = hasReplayFrames
        ? ` (${tReplay('radarReplay.criticalJumpHint', isFa ? 'برای پرش به {time} کلیک کنید' : 'Click to jump to {time}', { time: clockStr })})`
        : '';
      const titleText = `${clockStr} · ${kindText}${calloutPart}${summaryPart}${jumpHint}`;
      return `<button type="button" class="cs2-radar-replay-cm-pin ${cssCls}${sevCls}${activeCls}" style="inset-inline-start:${pct}%" data-fs-cm-id="${escHtml(cm.id)}" data-fs-cm-kind="${escHtml(cm.kind)}" data-fs-cm-level="${cm.level ? escHtml(cm.level) : ''}" data-fs-cm-tick="${cm.tick != null ? escHtml(String(cm.tick)) : ''}" data-fs-cm-ratio="${Number(cm.ratio || 0).toFixed(4)}" title="${escHtml(titleText)}" aria-label="${escHtml(titleText)}"${hasReplayFrames ? '' : ' disabled'}></button>`;
    }).join('');

    const cmLegendStripHtml = (() => {
      if (criticalMoments.length > 0) {
        const legendBuckets = [
          {
            active: criticalMoments.some((m) => m.kind === 'mistake' || m.kind === 'utility_fail'),
            cls: 'is-cm-mistake',
            label: isFa ? 'خطا / یوتیلیتی ناموفق' : 'Mistake / Utility Fail',
          },
          {
            active: criticalMoments.some((m) => m.kind === 'untraded_death'),
            cls: 'is-cm-untraded-death',
            label: isFa ? 'مرگ بدون ترید' : 'Untraded Death',
          },
          {
            active: criticalMoments.some((m) => m.kind === 'swing' || m.kind === 'clutch'),
            cls: 'is-cm-swing',
            label: isFa ? 'نوسان کلیدی / کلاچ' : 'Key Swing / Clutch',
          },
          {
            active: criticalMoments.some((m) => m.kind === 'tactical_denial'),
            cls: 'is-cm-tactical-denial',
            label: isFa ? 'مهار تاکتیکی' : 'Tactical Denial',
          },
          {
            active: criticalMoments.some((m) => m.kind === 'good_play'),
            cls: 'is-cm-good-play',
            label: isFa ? 'پلی تأثیرگذار' : 'Impact Play',
          },
        ].filter((b) => b.active);
        const legendTitle = tReplay('radarReplay.criticalLegendLabel', isFa ? 'لحظات حساس' : 'Critical moments');
        return `<div class="cs2-radar-replay-cm-strip" data-fs-cm-strip="1" data-fs-cm-count="${criticalMoments.length}" dir="${isFa ? 'rtl' : 'ltr'}">
          <span class="cs2-radar-replay-cm-heading tnum">${escHtml(legendTitle)}: ${criticalMoments.length}</span>
          ${legendBuckets.map((b) => `<span class="cs2-radar-replay-cm-legend-item"><i class="cs2-radar-replay-cm-swatch ${b.cls}" aria-hidden="true"></i><span>${escHtml(b.label)}</span></span>`).join('<span class="cs2-radar-replay-cm-sep" aria-hidden="true">·</span>')}
        </div>`;
      }
      if (criticalMeta.isLegacyFallback) {
        const legacyText = tReplay('radarReplay.criticalLegacyNotice', isFa ? 'دموی قدیمی: لحظات حساس ثبت نشده است' : 'Legacy demo: no critical moments recorded');
        return `<div class="cs2-radar-replay-cm-strip is-legacy" data-fs-cm-strip="1" data-fs-cm-legacy="1" dir="${isFa ? 'rtl' : 'ltr'}">
          <span class="cs2-radar-replay-cm-muted">${escHtml(legacyText)}</span>
        </div>`;
      }
      const noneRoundText = tReplay('radarReplay.criticalNoneRound', isFa ? 'در این راند لحظهٔ حساسی ثبت نشده است' : 'No critical moments in this round');
      return `<div class="cs2-radar-replay-cm-strip is-empty-round" data-fs-cm-strip="1" data-fs-cm-count="0" dir="${isFa ? 'rtl' : 'ltr'}">
        <span class="cs2-radar-replay-cm-muted">${escHtml(noneRoundText)}</span>
      </div>`;
    })();

    const hzBadgeHtml = adaptiveHz
      ? `<span class="cs2-radar-replay-hz dir-ltr tnum${isCombatBurst ? ' is-active' : ''}" data-fs-replay-hz data-active="${isCombatBurst ? '1' : '0'}" title="${escHtml(hzTitle)}" aria-live="off">64Hz</span>`
      : '';

    const ghostData = opts.ghostPathData && typeof opts.ghostPathData === 'object' ? opts.ghostPathData : null;
    const ghostAvailable = Boolean(ghostData && ghostData.available);
    const ghostEnabled = Boolean(opts.ghostEnabled && ghostAvailable);
    const ghostBtnText = ghostAvailable && ghostData.sourceRoundNumber != null
      ? formatLabelTpl(
          tReplay('radarReplay.ghostToggle', isFa ? 'شبح R{round}' : 'Ghost R{round}'),
          { round: ghostData.sourceRoundNumber }
        )
      : tReplay('radarReplay.ghostLabel', isFa ? 'شبح' : 'Ghost');
    const ghostBtnTitle = ghostAvailable
      ? (ghostData.sourceOutcome === 'LOSS'
        ? (isFa
          ? `نمایش/مخفی کردن مسیر راند ${ghostData.sourceRoundNumber} (${ghostData.side || ''} باخت)`
          : `Toggle Round ${ghostData.sourceRoundNumber} ghost path (${ghostData.side || ''} LOSS)`)
        : formatLabelTpl(
            tReplay(
              'radarReplay.ghostToggleTitle',
              isFa
                ? 'نمایش/مخفی کردن مسیر راند بردهٔ {round} در همان مپ و ساید ({side})'
                : 'Toggle winning Round {round} ghost path on the same map & side ({side})'
            ),
            { round: ghostData.sourceRoundNumber, side: ghostData.side || '' }
          ))
      : tReplay(
          'radarReplay.ghostUnavailableTitle',
          isFa
            ? 'برای نمایش مسیر شبح، حداقل دو راند دارای فریم پخش لازم است.'
            : 'At least two rounds with replay frames are required to show a ghost path.'
        );
    const ghostBtnHtml = `<button type="button" class="cs2-radar-replay-ghost-btn dir-ltr${ghostEnabled ? ' is-active' : ''}" data-fs-replay-action="toggle-ghost" aria-pressed="${ghostEnabled ? 'true' : 'false'}" title="${escHtml(ghostBtnTitle)}"${ghostAvailable ? '' : ' disabled'}>${escHtml(ghostBtnText)}</button>`;

    const autoPauseCritical = opts.autoPauseCritical !== false;
    const hasRoundMoments = criticalMoments.length > 0;
    const autoPauseLabel = autoPauseCritical
      ? tReplay('radarReplay.autoPauseOn', isFa ? 'مکث خودکار: روشن' : 'Auto-pause: ON')
      : tReplay('radarReplay.autoPauseOff', isFa ? 'مکث خودکار: خاموش' : 'Auto-pause: OFF');
    const autoPauseTitle = tReplay(
      'radarReplay.autoPauseTitle',
      isFa ? 'مکث خودکار روی لحظات حساس هنگام پخش (صفر توکن هوش مصنوعی)' : 'Auto-pause on critical moments during playback (0 AI tokens)'
    );
    const prevMomentLabel = tReplay('radarReplay.prevCritical', isFa ? '‹ لحظهٔ قبل' : '‹ Prev Moment');
    const nextMomentLabel = tReplay('radarReplay.nextCritical', isFa ? 'لحظهٔ بعد ›' : 'Next Moment ›');
    const prevMomentTitle = tReplay('radarReplay.prevCriticalTitle', isFa ? 'پرش به لحظهٔ حساس قبلی در همین راند' : 'Jump to previous critical moment in this round');
    const nextMomentTitle = tReplay('radarReplay.nextCriticalTitle', isFa ? 'پرش به لحظهٔ حساس بعدی در همین راند' : 'Jump to next critical moment in this round');
    const canJumpPrev = hasReplayFrames && hasRoundMoments && Boolean(opts.canPrevCritical ?? true);
    const canJumpNext = hasReplayFrames && hasRoundMoments && Boolean(opts.canNextCritical ?? true);
    const criticalControlsHtml = `<div class="cs2-radar-replay-cm-controls" role="group" aria-label="${escHtml(tReplay('radarReplay.criticalLegendLabel', isFa ? 'لحظات حساس' : 'Critical moments'))}">
      <button type="button" class="cs2-radar-replay-cm-auto-btn${autoPauseCritical ? ' is-active' : ''}" data-fs-replay-action="toggle-auto-pause" aria-pressed="${autoPauseCritical ? 'true' : 'false'}" title="${escHtml(autoPauseTitle)}">${escHtml(autoPauseLabel)}</button>
      <button type="button" class="cs2-radar-replay-btn cs2-radar-replay-cm-nav-btn" data-fs-replay-action="prev-critical" title="${escHtml(prevMomentTitle)}" aria-label="${escHtml(prevMomentTitle)}"${canJumpPrev ? '' : ' disabled'}>${escHtml(prevMomentLabel)}</button>
      <button type="button" class="cs2-radar-replay-btn cs2-radar-replay-cm-nav-btn" data-fs-replay-action="next-critical" title="${escHtml(nextMomentTitle)}" aria-label="${escHtml(nextMomentTitle)}"${canJumpNext ? '' : ' disabled'}>${escHtml(nextMomentLabel)}</button>
    </div>`;

    const wpText = curWinProb ? formatReplayWinProbBadgeText(curWinProb) : '';
    const wpSideCls = curWinProb ? (curWinProb.ctProbPct >= curWinProb.tProbPct ? 'is-ct' : 'is-t') : '';
    const winProbWrapHtml = winProbData
      ? `<div class="cs2-radar-replay-winprob-wrap" dir="ltr" title="${escHtml(wpAria)}">
          ${buildWinProbSparklineSvgMarkup(winProbData, progress)}
          <span class="cs2-radar-replay-winprob-val tnum ${wpSideCls}" data-fs-replay-winprob aria-label="${escHtml(wpAria)}">${escHtml(wpText)}</span>
        </div>`
      : '';

    const speedButtonsHtml = REPLAY_SPEED_PRESETS.map((sp) => {
      const isAct = Math.abs(speed - sp) < 0.01;
      return `<button type="button" class="cs2-radar-replay-speed-btn${isAct ? ' active' : ''}" data-fs-replay-speed="${sp}" aria-pressed="${isAct ? 'true' : 'false'}">${sp}x</button>`;
    }).join('');

    const emptyNoticeHtml = !hasReplayFrames
      ? `<div class="cs2-radar-replay-empty">${escHtml(isFa
          ? 'فریم‌های پخش زندهٔ بازیکنان برای این مسابقه/راند ثبت نشده است. برای مشاهدهٔ پخش متحرک، دمو را با استخراجگر جدید بارگذاری و ثبت نهایی کنید.'
          : 'Live player replay frames are not available for this match/round. Re-upload and finalize this demo with the latest extractor to enable animated replay.')}</div>`
      : '';

    return `<div class="cs2-radar-fs__replay-bar" data-fs-replay-bar="1">
      <div class="cs2-radar-replay-row">
        <div class="cs2-radar-replay-group">
          ${rounds.length > 0
            ? `<select class="cs2-radar-replay-select dir-ltr" data-fs-replay-round aria-label="${escHtml(roundAria)}">${roundOptionsHtml}</select>`
            : `<span class="cs2-radar-replay-badge-empty">${escHtml(isFa ? 'بدون راند' : 'No rounds')}</span>`}
          <div class="cs2-radar-replay-transport">
            <button type="button" class="cs2-radar-replay-btn" data-fs-replay-action="step-back" aria-label="${escHtml(backAria)}" title="${escHtml(backAria)}"${hasReplayFrames ? '' : ' disabled'}>«5s</button>
            <button type="button" class="cs2-radar-replay-btn is-play${playing ? ' is-playing' : ''}" data-fs-replay-action="toggle-play" aria-label="${escHtml(playLabel)}" aria-pressed="${playing ? 'true' : 'false'}"${hasReplayFrames ? '' : ' disabled'}>${playing ? '❚❚' : '▶'}</button>
            <button type="button" class="cs2-radar-replay-btn" data-fs-replay-action="step-forward" aria-label="${escHtml(fwdAria)}" title="${escHtml(fwdAria)}"${hasReplayFrames ? '' : ' disabled'}>5s»</button>
          </div>
          <span class="cs2-radar-replay-time dir-ltr tnum" data-fs-replay-time>${escHtml(`${formatReplayClock(elapsedSec)} / ${formatReplayClock(durationSec)}`)}</span>
          ${hzBadgeHtml}
          ${ghostBtnHtml}
        </div>
        ${criticalControlsHtml}
        <div class="cs2-radar-replay-speed-seg dir-ltr" role="group" aria-label="${escHtml(isFa ? 'سرعت پخش' : 'Playback speed')}">
          ${speedButtonsHtml}
        </div>
      </div>
      <div class="cs2-radar-replay-timeline-row${winProbData ? ' has-winprob' : ''}" dir="ltr">
        <div class="cs2-radar-replay-timeline${criticalMoments.length ? ' has-critical-moments' : ''}" dir="ltr">
          <div class="cs2-radar-replay-markers" aria-hidden="true">${burstBandsHtml}${markersHtml}</div>
          ${cmMarkersHtml ? `<div class="cs2-radar-replay-cm-markers" role="group" aria-label="${escHtml(tReplay('radarReplay.criticalLegendLabel', isFa ? 'لحظات حساس' : 'Critical moments'))}" data-active-cm-id="${activeCriticalMomentId ? escHtml(activeCriticalMomentId) : ''}">${cmMarkersHtml}</div>` : ''}
          <input type="range" class="cs2-radar-replay-scrubber" data-fs-replay-scrubber min="0" max="1000" step="1" value="${sliderVal}" aria-label="${escHtml(scrubAria)}"${hasReplayFrames ? '' : ' disabled'} />
        </div>
        ${winProbWrapHtml}
      </div>
      ${cmLegendStripHtml}
      ${emptyNoticeHtml}
    </div>`;
  }

  let activeFullscreenCloser = null;

  function closeRadarFullscreen() {
    if (typeof activeFullscreenCloser === 'function') {
      const fn = activeFullscreenCloser;
      activeFullscreenCloser = null;
      fn();
      return true;
    }
    const existing = typeof document !== 'undefined' ? document.getElementById('cs2-radar-fs-modal') : null;
    if (existing) {
      existing.remove();
      return true;
    }
    return false;
  }

  function openRadarFullscreen(dataset, viewState, callbacks = {}) {
    if (typeof document === 'undefined' || !dataset || !dataset.supported) return;
    closeRadarFullscreen();

    const isFa = (callbacks.locale || getLocale()) === 'fa';
    const L = defaultLabels();
    const counts = dataset.counts || { kills: 0, deaths: 0, bomb_plants: 0, utility: 0, total: 0 };
    const hasCoach = typeof callbacks.onAskCoach === 'function';
    const hasStratBoard = typeof callbacks.onOpenStratBoard === 'function';
    const hasSaveLineup = typeof callbacks.onSaveLineup === 'function';
    const hasBackToRoundReview = typeof callbacks.onBackToRoundReview === 'function';
    const backToRoundReviewLabel = callbacks.backToRoundReviewLabel
      || (isFa ? 'بازگشت به بررسی راندها' : 'Back to Round Review');
    const savedLineupKeys = new Set(Array.isArray(callbacks.savedLineupKeys) ? callbacks.savedLineupKeys.map((k) => String(k || '')) : []);
    const deepDoc = callbacks.deepDoc || callbacks.replayDoc || null;
    const overviewDoc = callbacks.overviewDoc || null;
    const externalReplayEngine = callbacks.replayEngine || null;

    let fsMode = callbacks.initialMode === 'replay' ? 'replay' : 'overview';
    let replayEngine = externalReplayEngine;
    let ownsReplayEngine = false;
    let currentReplayFrame = null;
    let dismissedPauseMomentId = null;
    let lastPauseCardKey = '';
    let lastAutoDeckMomentId = '';
    if (dataset.isMultiLevel && (callbacks.initialLevel === 'upper' || callbacks.initialLevel === 'lower')) {
      viewState.levelFilter = callbacks.initialLevel;
    }
    let isScrubbing = false;
    let scale = 1;
    let tx = 0;
    let ty = 0;
    let baseSize = 720;
    let selectedEvent = null;
    let eventStackPopover = null;
    const lineupSaveUi = {
      open: false,
      candidateIdx: 0,
      title: '',
      throwType: 'standing',
      saving: false,
      error: '',
    };
    const activePointers = new Map();
    let dragStart = null;
    let didDrag = false;
    let pinchStartDist = 0;
    let pinchStartScale = 1;
    const prevBodyOverflow = document.body.style.overflow;

    const getLineupCtx = () => {
      if (!hasSaveLineup || !selectedEvent || selectedEvent.type !== 'utility') {
        return { enabled: false, candidates: [] };
      }
      const candidates = collectSaveableUtilityThrows(selectedEvent.point);
      return {
        enabled: true,
        candidates,
        candidateIdx: lineupSaveUi.candidateIdx,
        formOpen: lineupSaveUi.open,
        title: lineupSaveUi.title,
        throwType: lineupSaveUi.throwType,
        saving: lineupSaveUi.saving,
        error: lineupSaveUi.error,
        savedKeys: savedLineupKeys,
        matchId: callbacks.matchId || '',
      };
    };

    const syncLineupUiForEvent = () => {
      lineupSaveUi.open = false;
      lineupSaveUi.candidateIdx = 0;
      lineupSaveUi.throwType = 'standing';
      lineupSaveUi.saving = false;
      lineupSaveUi.error = '';
      if (!hasSaveLineup || !selectedEvent || selectedEvent.type !== 'utility') {
        lineupSaveUi.title = '';
        return;
      }
      const cands = collectSaveableUtilityThrows(selectedEvent.point);
      if (cands.length > 0) {
        const draft = buildPersonalLineupDraftFromUtilityEvent(cands[0], dataset, { matchId: callbacks.matchId || '' });
        lineupSaveUi.title = draft ? (isFa ? draft.title_fa : draft.title_en) : '';
      } else {
        lineupSaveUi.title = '';
      }
    };

    const modal = document.createElement('div');
    modal.id = 'cs2-radar-fs-modal';
    modal.className = 'cs2-radar-fs';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', `${dataset.mapLabel || 'Map'} — ${L.title}`);
    modal.setAttribute('dir', isFa ? 'rtl' : 'ltr');

    const getRawRoundObj = (roundNumber) => {
      const list = Array.isArray(deepDoc?.rounds) ? deepDoc.rounds : [];
      return list.find((r) => Number(r?.round_number) === Number(roundNumber)) || null;
    };
    const fsQuant = deepDoc?.coordinate_system?.quantization_game_units || DEFAULT_REPLAY_QUANTIZATION;
    const fsMatchId = callbacks.matchId || dataset?.matchId || '';
    const fsFocusId = callbacks.focusPlayerId || viewState.focusPlayerId || null;

    const getOverviewRoundObj = (roundNumber) => {
      const list = Array.isArray(overviewDoc?.rounds) ? overviewDoc.rounds : [];
      return list.find((r) => Number(r?.round_number) === Number(roundNumber)) || null;
    };

    let autoPauseCriticalEnabled = loadReplayAutoPausePreference(true);
    let ghostEnabled = Boolean(callbacks.initialGhostEnabled);
    let cachedGhostRound = null;
    let cachedGhostData = null;

    const getGhostDataForRound = (roundNumber) => {
      const rn = roundNumber != null ? Number(roundNumber) : null;
      if (rn === cachedGhostRound && cachedGhostData) return cachedGhostData;
      const rawRound = rn != null ? getRawRoundObj(rn) : null;
      cachedGhostRound = rn;
      cachedGhostData = rawRound
        ? extractGhostPathData(deepDoc, rawRound, {
            mapName: dataset.mapKey || deepDoc?.coordinate_system?.map_name || '',
            quantization: deepDoc?.coordinate_system?.quantization_game_units || DEFAULT_REPLAY_QUANTIZATION,
            focusPlayerId: callbacks.focusPlayerId || viewState.focusPlayerId || null,
            overviewDoc,
          })
        : { available: false, reason: 'no_frames', pathD: '', points: [], sourceRoundNumber: null, side: null };
      return cachedGhostData;
    };

    const applyDeckFilterUi = (nextLevel) => {
      if (!dataset.isMultiLevel || (nextLevel !== 'upper' && nextLevel !== 'lower' && nextLevel !== 'all')) return false;
      if (viewState.levelFilter === nextLevel) return false;
      viewState.levelFilter = nextLevel;
      const levelBtns = modal.querySelectorAll ? modal.querySelectorAll('[data-fs-level]') : [];
      if (levelBtns && typeof levelBtns.forEach === 'function') {
        levelBtns.forEach((btn) => {
          const btnLvl = btn.getAttribute ? btn.getAttribute('data-fs-level') : '';
          if (btn.classList && typeof btn.classList.toggle === 'function') {
            btn.classList.toggle('active', btnLvl === nextLevel);
          }
        });
      }
      return true;
    };

    const syncAutoDeckForMoment = (moment, frame = null, force = false) => {
      if (!dataset.isMultiLevel || fsMode !== 'replay' || !moment) return false;
      const mId = String(moment.id || '');
      if (!force && mId && mId === lastAutoDeckMomentId) return false;
      const resolvedDeck = resolveReplayDeckForMoment(moment, frame, dataset);
      if (resolvedDeck === 'upper' || resolvedDeck === 'lower') {
        if (mId) lastAutoDeckMomentId = mId;
        return applyDeckFilterUi(resolvedDeck);
      }
      return false;
    };

    const syncReplayFrameDom = (frame) => {
      currentReplayFrame = frame;
      if (fsMode !== 'replay') return;
      if (frame?.playing) {
        lastAutoDeckMomentId = '';
      } else if (frame?.activeCriticalMoment) {
        syncAutoDeckForMoment(frame.activeCriticalMoment, frame, false);
      }
      const vp = modal.querySelector('#cs2-fs-viewport');
      const gData = getGhostDataForRound(frame?.roundNumber);
      if (vp) {
        vp.innerHTML = renderRadarSvgMarkup(dataset, viewState, {
          quality: 'hd',
          replayMode: true,
          replayFrame: frame,
          focusPlayerId: callbacks.focusPlayerId || viewState.focusPlayerId || null,
          ghostPathData: gData,
          showGhostPath: Boolean(ghostEnabled && gData.available),
        });
      }
      const progressVal = Math.max(0, Math.min(1, Number(frame?.progress) || 0));
      const scrubber = modal.querySelector('[data-fs-replay-scrubber]');
      if (scrubber && !isScrubbing) {
        scrubber.value = String(Math.round(progressVal * 1000));
      }
      const timeEl = modal.querySelector('[data-fs-replay-time]');
      if (timeEl) {
        timeEl.textContent = `${formatReplayClock(frame?.elapsedSec)} / ${formatReplayClock(frame?.durationSec)}`;
      }
      const hzEl = modal.querySelector('[data-fs-replay-hz]');
      if (hzEl) {
        const isBurst = Boolean(frame?.isCombatBurst);
        hzEl.classList.toggle('is-active', isBurst);
        hzEl.setAttribute('data-active', isBurst ? '1' : '0');
      }
      const wpValEl = modal.querySelector('[data-fs-replay-winprob]');
      if (wpValEl) {
        const wp = frame?.winProb || null;
        if (wp && wp.ctProbPct != null) {
          wpValEl.textContent = formatReplayWinProbBadgeText(wp);
          const isCt = wp.ctProbPct >= (wp.tProbPct != null ? wp.tProbPct : (100 - wp.ctProbPct));
          wpValEl.classList.toggle('is-ct', isCt);
          wpValEl.classList.toggle('is-t', !isCt);
        }
        const headX = String(Math.round(progressVal * 1000) / 10);
        const wpHead = modal.querySelector('[data-fs-replay-wp-head]');
        if (wpHead) {
          wpHead.setAttribute('x1', headX);
          wpHead.setAttribute('x2', headX);
        }
        const wpDot = modal.querySelector('[data-fs-replay-wp-dot]');
        if (wpDot && wp && wp.ctProbPct != null) {
          wpDot.setAttribute('cx', headX);
          wpDot.setAttribute('cy', String(Math.round((100 - wp.ctProbPct) * 10) / 10));
        }
      }
      const activeCmId = frame?.activeCriticalMoment?.id || null;
      const cmPins = modal.querySelectorAll('[data-fs-cm-id]');
      if (cmPins && cmPins.length) {
        const curTick = Number(frame?.tick);
        cmPins.forEach((pin) => {
          const pId = pin.getAttribute('data-fs-cm-id');
          const pinTick = Number(pin.getAttribute('data-fs-cm-tick'));
          const pinRatio = Number(pin.getAttribute('data-fs-cm-ratio'));
          const isActive = Boolean(activeCmId && pId === activeCmId);
          const isNear = (Number.isFinite(curTick) && Number.isFinite(pinTick) && pinTick > 0)
            ? Math.abs(curTick - pinTick) <= 96
            : (Number.isFinite(pinRatio) && Math.abs(progressVal - pinRatio) <= 0.02);
          pin.classList.toggle('is-active', isActive);
          pin.classList.toggle('is-near', isNear);
        });
      }
      const engMoments = replayEngine && typeof replayEngine.getCriticalMoments === 'function'
        ? replayEngine.getCriticalMoments()
        : [];
      const curTickNum = Number(frame?.tick);
      const hasFramesNow = Boolean(frame?.hasReplayFrames);
      const prevBtn = modal.querySelector('[data-fs-replay-action="prev-critical"]');
      if (prevBtn) {
        prevBtn.disabled = !hasFramesNow || !findAdjacentCriticalMoment(engMoments, curTickNum, 'prev', 8);
      }
      const nextBtn = modal.querySelector('[data-fs-replay-action="next-critical"]');
      if (nextBtn) {
        nextBtn.disabled = !hasFramesNow || !findAdjacentCriticalMoment(engMoments, curTickNum, 'next', 8);
      }
      const playBtn = modal.querySelector('[data-fs-replay-action="toggle-play"]');
      if (playBtn) {
        const isPlaying = Boolean(frame?.playing);
        playBtn.textContent = isPlaying ? '❚❚' : '▶';
        playBtn.classList.toggle('is-playing', isPlaying);
        playBtn.setAttribute('aria-pressed', isPlaying ? 'true' : 'false');
        playBtn.setAttribute('aria-label', isPlaying ? (isFa ? 'توقف' : 'Pause') : (isFa ? 'پخش' : 'Play'));
      }
      const focusBadgeEl = modal.querySelector('[data-fs-replay-focus]');
      if (focusBadgeEl) {
        const focusTargetId = callbacks.focusPlayerId || viewState.focusPlayerId || '';
        const focusInfo = focusTargetId
          ? resolveCanonicalReplayFocusPlayer(focusTargetId, {
              players: Array.isArray(frame?.players) ? frame.players : [],
              playerIndex: Array.isArray(deepDoc?.player_index) ? deepDoc.player_index : [],
              overviewDoc,
            })
          : null;
        if (focusInfo?.displayName) {
          const i18nRef = globalRef?.CS2I18n;
          const lblTpl = i18nRef && typeof i18nRef.t === 'function'
            ? i18nRef.t('radarReplay.focusedPlayerLabel', undefined, isFa ? 'تمرکز: {name}' : 'Focus: {name}')
            : (isFa ? 'تمرکز: {name}' : 'Focus: {name}');
          focusBadgeEl.textContent = formatLabelTpl(lblTpl, { name: focusInfo.displayName });
        }
      }
      if (frame?.playing && dismissedPauseMomentId) {
        dismissedPauseMomentId = null;
      }
      syncPauseCardDom(frame);
    };

    const syncPauseCardDom = (frame = currentReplayFrame) => {
      const host = modal.querySelector('#cs2-fs-cm-card-host');
      if (!host) return;
      if (fsMode !== 'replay' || frame?.playing) {
        if (lastPauseCardKey !== '') {
          lastPauseCardKey = '';
          host.innerHTML = '';
        }
        return;
      }
      const cm = frame?.activeCriticalMoment || null;
      const dismissed = Boolean(cm && dismissedPauseMomentId && dismissedPauseMomentId === cm.id);
      const nextKey = cm && !dismissed ? `${cm.id}:${isFa ? 'fa' : 'en'}:${hasCoach ? 1 : 0}:${hasStratBoard ? 1 : 0}` : '';
      if (nextKey === lastPauseCardKey) return;
      lastPauseCardKey = nextKey;
      host.innerHTML = cm && !dismissed
        ? renderReplayCriticalPauseCardHtml(cm, {
            isFa,
            roundNumber: frame?.roundNumber,
            elapsedSec: frame?.elapsedSec,
            overviewRound: getOverviewRoundObj(frame?.roundNumber),
            hasCoach,
            hasStratBoard,
            dismissed: false,
          })
        : '';
    };

    const ensureReplayEngine = () => {
      if (!replayEngine && deepDoc && Array.isArray(deepDoc.rounds) && deepDoc.rounds.length > 0) {
        replayEngine = createReplayEngine(deepDoc, {
          roundNumber: callbacks.initialRoundNumber != null ? callbacks.initialRoundNumber : null,
          tickRate: callbacks.tickRate || deepDoc?.coordinate_system?.tick_rate || DEFAULT_REPLAY_TICK_RATE,
          overviewDoc,
          focusPlayerId: callbacks.focusPlayerId || viewState.focusPlayerId || null,
          autoPauseCritical: autoPauseCriticalEnabled,
          onCriticalPause: (moment, pausedFrame) => {
            syncAutoDeckForMoment(moment, pausedFrame, true);
          },
          onFrame: (frame) => syncReplayFrameDom(frame),
        });
        ownsReplayEngine = true;
        if (callbacks.initialTick != null && Number.isFinite(Number(callbacks.initialTick))) {
          replayEngine.seekTick(Number(callbacks.initialTick));
        } else if (
          callbacks.initialCriticalMomentId &&
          typeof replayEngine.jumpToCriticalMomentById === 'function' &&
          replayEngine.jumpToCriticalMomentById(callbacks.initialCriticalMomentId)
        ) {
          // Landed directly on the referenced critical moment
        } else if (callbacks.initialSeconds != null && Number.isFinite(Number(callbacks.initialSeconds))) {
          replayEngine.seekSeconds(Number(callbacks.initialSeconds));
        }
      }
      if (replayEngine) {
        if (typeof replayEngine.setAutoPauseCritical === 'function') {
          replayEngine.setAutoPauseCritical(autoPauseCriticalEnabled);
        }
        currentReplayFrame = replayEngine.sampleFrame();
        if (currentReplayFrame?.activeCriticalMoment) {
          syncAutoDeckForMoment(currentReplayFrame.activeCriticalMoment, currentReplayFrame, false);
        }
      }
      return replayEngine;
    };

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

    const closeStackPopover = () => {
      eventStackPopover = null;
      const existing = modal.querySelector('.cs2-radar-stack-popover');
      if (existing) existing.remove();
    };

    const renderStackPopoverDom = () => {
      const stage = modal.querySelector('#cs2-fs-stage');
      if (!stage) return;
      const prev = stage.querySelector('.cs2-radar-stack-popover');
      if (prev) prev.remove();
      if (!eventStackPopover || !Array.isArray(eventStackPopover.items) || eventStackPopover.items.length < 2) return;
      const html = renderEventStackPopoverHtml(eventStackPopover, {
        isFa,
        L,
        selectedEvent,
        isMultiLevel: Boolean(dataset.isMultiLevel),
      });
      if (!html) return;
      stage.insertAdjacentHTML('beforeend', html);
      const pop = stage.querySelector('.cs2-radar-stack-popover');
      if (pop) {
        const sRect = stage.getBoundingClientRect();
        const pRect = pop.getBoundingClientRect();
        const maxL = Math.max(8, sRect.width - pRect.width - 8);
        const maxT = Math.max(8, sRect.height - pRect.height - 8);
        const clampedL = Math.max(8, Math.min(maxL, eventStackPopover.left));
        const clampedT = Math.max(8, Math.min(maxT, eventStackPopover.top));
        pop.style.left = `${Math.round(clampedL)}px`;
        pop.style.top = `${Math.round(clampedT)}px`;
      }
    };

    const zoomAt = (factor, clientX, clientY) => {
      closeStackPopover();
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

    const wireReplayControls = () => {
      const roundSel = modal.querySelector('[data-fs-replay-round]');
      if (roundSel) {
        roundSel.onchange = () => {
          const eng = ensureReplayEngine();
          if (!eng) return;
          dismissedPauseMomentId = null;
          lastPauseCardKey = '';
          lastAutoDeckMomentId = '';
          eng.loadRound(Number(roundSel.value));
          currentReplayFrame = eng.sampleFrame();
          renderFsChrome();
        };
      }
      const scrubber = modal.querySelector('[data-fs-replay-scrubber]');
      if (scrubber) {
        scrubber.onpointerdown = () => { isScrubbing = true; };
        scrubber.onpointerup = () => { isScrubbing = false; };
        scrubber.onpointercancel = () => { isScrubbing = false; };
        scrubber.oninput = () => {
          const eng = ensureReplayEngine();
          if (!eng) return;
          const ratio = Math.max(0, Math.min(1, Number(scrubber.value) / 1000));
          eng.seekProgress(ratio);
        };
        scrubber.onchange = () => {
          isScrubbing = false;
          const eng = ensureReplayEngine();
          if (!eng) return;
          const ratio = Math.max(0, Math.min(1, Number(scrubber.value) / 1000));
          eng.seekProgress(ratio);
        };
      }
    };

    const renderFsChrome = () => {
      const isReplay = fsMode === 'replay';
      const layers = {
        kills: viewState.layers?.kills !== false,
        deaths: viewState.layers?.deaths !== false,
        bomb_plants: viewState.layers?.bomb_plants !== false,
        utility: Boolean(viewState.layers?.utility),
      };
      const levelFilter = dataset.isMultiLevel && ['all', 'upper', 'lower'].includes(viewState.levelFilter)
        ? viewState.levelFilter
        : 'all';
      let replayBarHtml = '';
      if (isReplay) {
        const eng = ensureReplayEngine();
        const st = eng ? eng.getState() : null;
        const roundsList = eng ? eng.getRounds() : [];
        const rawRound = st ? getRawRoundObj(st.roundNumber) : null;
        const ovRound = st ? getOverviewRoundObj(st.roundNumber) : null;
        const markers = st && rawRound ? extractReplayTimelineMarkers(rawRound, st.startTick, st.endTick) : [];
        const burstInfo = st && rawRound
          ? extractReplayCombatBurstRanges(rawRound, st.startTick, st.endTick, {
              adaptiveHz: Boolean(deepDoc?.__replaySource?.adaptiveHz || deepDoc?.replay_asset?.adaptive_hz),
            })
          : { isAdaptive64Hz: false, ranges: [] };
        const winProbData = st
          ? extractReplayWinProbSparkline(rawRound, st.startTick, st.endTick, ovRound)
          : { available: false, points: [] };
        const gData = st ? getGhostDataForRound(st.roundNumber) : { available: false };
        const cmBundle = st
          ? extractReplayCriticalMomentsForRound(deepDoc, st.roundNumber, st.startTick, st.endTick, {
              overviewDoc,
              tickRate: st.tickRate,
              durationSec: st.durationSec,
              focusPlayerId: callbacks.focusPlayerId || viewState.focusPlayerId || null,
              isFa,
            })
          : { hasCriticalMomentsData: false, isLegacyFallback: true, totalMatchMoments: 0, moments: [] };
        const activeTickNow = currentReplayFrame?.tick ?? st?.currentTick ?? 0;
        replayBarHtml = renderReplayControllerBarHtml({
          isFa,
          rounds: roundsList,
          activeRoundNumber: st?.roundNumber ?? null,
          playing: Boolean(st?.playing),
          hasReplayFrames: Boolean(st?.hasReplayFrames),
          speed: st?.speed ?? 1,
          elapsedSec: currentReplayFrame?.elapsedSec ?? st?.elapsedSec ?? 0,
          durationSec: currentReplayFrame?.durationSec ?? st?.durationSec ?? 0,
          progress: currentReplayFrame?.progress ?? st?.progress ?? 0,
          markers,
          criticalMoments: cmBundle.moments,
          criticalMomentsMeta: {
            hasCriticalMomentsData: cmBundle.hasCriticalMomentsData,
            isLegacyFallback: cmBundle.isLegacyFallback,
            totalMatchMoments: cmBundle.totalMatchMoments,
          },
          autoPauseCritical: autoPauseCriticalEnabled,
          activeCriticalMoment: currentReplayFrame?.activeCriticalMoment || null,
          canPrevCritical: Boolean(findAdjacentCriticalMoment(cmBundle.moments, activeTickNow, 'prev', 8)),
          canNextCritical: Boolean(findAdjacentCriticalMoment(cmBundle.moments, activeTickNow, 'next', 8)),
          adaptiveHz: Boolean(currentReplayFrame?.adaptiveHz ?? burstInfo.isAdaptive64Hz),
          isCombatBurst: Boolean(currentReplayFrame?.isCombatBurst),
          burstRanges: burstInfo.ranges,
          winProbData,
          ghostPathData: gData,
          ghostEnabled: Boolean(ghostEnabled && gData.available),
        });
      }
      const sideHtml = isReplay ? '' : renderFsEventSidePanel(dataset, selectedEvent, viewState, {
        isFa,
        L,
        hasCoach,
        hasStratBoard,
        lineupCtx: getLineupCtx(),
      });
      const hintText = isReplay
        ? (isFa ? 'Space: پخش/توقف · چپ/راست: ±۵ ثانیه · اسکرول برای زوم' : 'Space: Play/Pause · Arrows: ±5s · Scroll to zoom')
        : (isFa ? 'بکشید · اسکرول برای زوم · کلیک روی دایره برای جزئیات' : 'Drag to pan · Scroll to zoom · Click a dot for details');

      const focusTargetForTitle = isReplay ? (callbacks.focusPlayerId || viewState.focusPlayerId || '') : '';
      const resolvedFocusInfo = focusTargetForTitle
        ? resolveCanonicalReplayFocusPlayer(focusTargetForTitle, {
            players: Array.isArray(currentReplayFrame?.players) ? currentReplayFrame.players : [],
            playerIndex: Array.isArray(deepDoc?.player_index) ? deepDoc.player_index : [],
            overviewDoc,
          })
        : null;
      const i18nFocusRef = globalRef?.CS2I18n;
      const focusBadgeHtml = isReplay && resolvedFocusInfo?.displayName
        ? (() => {
            const lblTpl = i18nFocusRef && typeof i18nFocusRef.t === 'function'
              ? i18nFocusRef.t('radarReplay.focusedPlayerLabel', undefined, isFa ? 'تمرکز: {name}' : 'Focus: {name}')
              : (isFa ? 'تمرکز: {name}' : 'Focus: {name}');
            const ariaTxt = i18nFocusRef && typeof i18nFocusRef.t === 'function'
              ? i18nFocusRef.t('radarReplay.focusedPlayerAria', undefined, isFa ? 'بازیکنِ در حال ردیابی در بازپخش ۲بعدی' : 'Focused player tracked in 2D replay')
              : (isFa ? 'بازیکنِ در حال ردیابی در بازپخش ۲بعدی' : 'Focused player tracked in 2D replay');
            return `<span class="cs2-radar-fs__focus" data-fs-replay-focus="1" data-focus-player-id="${escHtml(resolvedFocusInfo.resolvedPlayerId)}" aria-label="${escHtml(ariaTxt)}">${escHtml(formatLabelTpl(lblTpl, { name: resolvedFocusInfo.displayName }))}</span>`;
          })()
        : '';

      modal.innerHTML = `
        <div class="cs2-radar-fs__bar">
          <div class="cs2-radar-fs__title">
            <strong class="entity-name-ltr">${escHtml(dataset.mapLabel || 'Map')}</strong>
            ${focusBadgeHtml}
            <span class="cs2-radar-fs__hint">${escHtml(hintText)}</span>
          </div>
          <div class="cs2-radar-fs__controls">
            <div class="cs2-radar-seg cs2-radar-fs__mode-seg" role="group" aria-label="${escHtml(isFa ? 'حالت نمایش رادار' : 'Radar view mode')}">
              <button type="button" class="cs2-radar-seg-btn${!isReplay ? ' active' : ''}" data-fs-mode="overview" aria-pressed="${!isReplay ? 'true' : 'false'}">${escHtml(isFa ? '📊 نمای کلی' : '📊 Overview')}</button>
              <button type="button" class="cs2-radar-seg-btn${isReplay ? ' active' : ''}" data-fs-mode="replay" aria-pressed="${isReplay ? 'true' : 'false'}">${escHtml(isFa ? '🎬 پخش راند' : '🎬 Round Replay')}</button>
            </div>
            ${dataset.isMultiLevel ? `
              <div class="cs2-radar-seg" role="group">
                ${[['all', L.deckAll], ['upper', L.deckUpper], ['lower', L.deckLower]]
                  .map(([k, lbl]) => `<button type="button" class="cs2-radar-seg-btn ${levelFilter === k ? 'active' : ''}" data-fs-level="${k}">${escHtml(lbl)}</button>`)
                  .join('')}
              </div>` : ''}
            ${!isReplay ? (() => {
              const fsUtilSummary = computeVisibleUtilitySummary(dataset, levelFilter, viewState);
              const fsUtilBadge = fsUtilSummary.isFiltered
                ? `${fsUtilSummary.visible}/${fsUtilSummary.total}`
                : String(fsUtilSummary.total);
              return `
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
                <i class="cs2-glyph is-util" aria-hidden="true"></i><span>${escHtml(L.layerUtility)}</span><b class="tnum">${escHtml(fsUtilBadge)}</b>
              </button>`;
            })() : ''}
          </div>
          <div class="cs2-radar-fs__zoom">
            ${isReplay && hasBackToRoundReview ? `<button type="button" class="cs2-radar-fs__text-btn cs2-radar-fs__back-review-btn" data-fs-action="back-review">${escHtml(isFa ? '→ ' : '← ')}${escHtml(backToRoundReviewLabel)}</button>` : ''}
            <button type="button" class="cs2-radar-fs__icon-btn" data-fs-action="zoom-out" aria-label="${escHtml(isFa ? 'کوچک‌نمایی' : 'Zoom out')}">−</button>
            <span class="cs2-radar-fs__pct tnum" id="cs2-fs-pct">${Math.round(scale * 100)}%</span>
            <button type="button" class="cs2-radar-fs__icon-btn" data-fs-action="zoom-in" aria-label="${escHtml(isFa ? 'بزرگ‌نمایی' : 'Zoom in')}">+</button>
            <button type="button" class="cs2-radar-fs__text-btn" data-fs-action="reset">${escHtml(isFa ? 'بازنشانی' : 'Reset')}</button>
            <button type="button" class="cs2-radar-fs__close-btn" data-fs-action="close" aria-label="${escHtml(isFa ? 'بستن' : 'Close')}">✕</button>
          </div>
          ${!isReplay && layers.utility ? `<div class="cs2-radar-fs__subbar">${renderUtilitySubbarHtml(dataset, viewState, 'fsRadar', true)}</div>` : ''}
        </div>
        <div class="cs2-radar-fs__body${sideHtml ? ' has-side' : ''}${isReplay ? ' is-replay-mode' : ''}">
          <div class="cs2-radar-fs__stage" id="cs2-fs-stage">
            <div class="cs2-radar-fs__viewport" id="cs2-fs-viewport">
              ${isReplay
                ? (() => {
                    const gData = getGhostDataForRound(currentReplayFrame?.roundNumber);
                    return renderRadarSvgMarkup(dataset, viewState, {
                      quality: 'hd',
                      replayMode: true,
                      replayFrame: currentReplayFrame,
                      focusPlayerId: callbacks.focusPlayerId || viewState.focusPlayerId || null,
                      ghostPathData: gData,
                      showGhostPath: Boolean(ghostEnabled && gData.available),
                    });
                  })()
                : renderRadarSvgMarkup(dataset, viewState, { quality: 'hd', selectedEvent })}
            </div>
            ${isReplay ? '<div class="cs2-radar-cm-card-host" id="cs2-fs-cm-card-host"></div>' : ''}
          </div>
          ${sideHtml}
        </div>
        ${replayBarHtml}`;
      lastPauseCardKey = '';
      if (isReplay) syncPauseCardDom(currentReplayFrame);
      baseSize = computeBaseSize();
      applyTransform();
      wireStage();
      if (isReplay) wireReplayControls();
    };

    const onResize = () => {
      baseSize = computeBaseSize();
      applyTransform();
    };

    const hadModalOpen = document.documentElement?.classList?.contains('is-modal-open');
    const closeFs = (opts = {}) => {
      if (activeFullscreenCloser === closeFs) activeFullscreenCloser = null;
      if (replayEngine) {
        if (ownsReplayEngine) replayEngine.destroy();
        else replayEngine.pause();
      }
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
      document.body.style.overflow = prevBodyOverflow;
      if (!hadModalOpen) {
        document.documentElement?.classList?.remove('is-modal-open');
        document.body?.classList?.remove('is-modal-open');
      }
      modal.remove();
      if (!opts.skipOnChange && typeof callbacks.onChange === 'function') {
        callbacks.onChange({ ...viewState, layers: { ...viewState.layers } });
      }
    };
    activeFullscreenCloser = closeFs;

    const onKeyDown = (ev) => {
      const targetTag = String(ev.target?.tagName || '').toUpperCase();
      const inFormControl = targetTag === 'INPUT' || targetTag === 'SELECT' || targetTag === 'TEXTAREA' || Boolean(ev.target?.isContentEditable);
      if (ev.key === 'Escape') {
        ev.preventDefault();
        if (eventStackPopover) {
          closeStackPopover();
          return;
        }
        if (fsMode === 'replay' && !currentReplayFrame?.playing && currentReplayFrame?.activeCriticalMoment && dismissedPauseMomentId !== currentReplayFrame.activeCriticalMoment.id) {
          dismissedPauseMomentId = currentReplayFrame.activeCriticalMoment.id;
          syncPauseCardDom(currentReplayFrame);
          return;
        }
        if (lineupSaveUi.open) {
          lineupSaveUi.open = false;
          lineupSaveUi.error = '';
          updateFsSidePanelDom();
          return;
        }
        if (selectedEvent && fsMode !== 'replay') {
          selectedEvent = null;
          syncLineupUiForEvent();
          renderFsChrome();
        } else {
          closeFs();
        }
        return;
      }
      if (inFormControl) return;
      if (fsMode === 'replay' && (ev.code === 'Space' || ev.key === ' ')) {
        ev.preventDefault();
        const eng = ensureReplayEngine();
        if (eng) {
          dismissedPauseMomentId = null;
          eng.togglePlay();
          syncReplayFrameDom(eng.sampleFrame());
        }
        return;
      }
      if (fsMode === 'replay' && ev.key === 'ArrowLeft') {
        ev.preventDefault();
        const eng = ensureReplayEngine();
        if (eng) eng.stepSeconds(-5);
        return;
      }
      if (fsMode === 'replay' && ev.key === 'ArrowRight') {
        ev.preventDefault();
        const eng = ensureReplayEngine();
        if (eng) eng.stepSeconds(5);
        return;
      }
      if (fsMode === 'replay' && ev.key === '[') {
        ev.preventDefault();
        const eng = ensureReplayEngine();
        if (eng && typeof eng.jumpToPrevCriticalMoment === 'function') {
          dismissedPauseMomentId = null;
          lastAutoDeckMomentId = '';
          eng.jumpToPrevCriticalMoment();
          syncReplayFrameDom(eng.sampleFrame());
        }
        return;
      }
      if (fsMode === 'replay' && ev.key === ']') {
        ev.preventDefault();
        const eng = ensureReplayEngine();
        if (eng && typeof eng.jumpToNextCriticalMoment === 'function') {
          dismissedPauseMomentId = null;
          lastAutoDeckMomentId = '';
          eng.jumpToNextCriticalMoment();
          syncReplayFrameDom(eng.sampleFrame());
        }
        return;
      }
      if (ev.key === '+' || ev.key === '=') {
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
        if (ev.target?.closest?.('.cs2-radar-stack-popover') || ev.target?.closest?.('.cs2-radar-cm-card')) return;
        ev.preventDefault();
        const factor = ev.deltaY < 0 ? 1.18 : 1 / 1.18;
        zoomAt(factor, ev.clientX, ev.clientY);
      };

      stage.onpointerdown = (ev) => {
        if (ev.target?.closest?.('.cs2-radar-stack-popover') || ev.target?.closest?.('.cs2-radar-cm-card')) return;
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
          closeStackPopover();
          applyTransform();
        } else if (activePointers.size === 1 && dragStart) {
          const dx = ev.clientX - dragStart.x;
          const dy = ev.clientY - dragStart.y;
          if (!didDrag && Math.hypot(dx, dy) > 4) {
            didDrag = true;
            closeStackPopover();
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
        if (ev.target?.closest?.('.cs2-radar-stack-popover') || ev.target?.closest?.('.cs2-radar-cm-card')) return;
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
        if (ev.target?.closest?.('.cs2-radar-stack-popover') || ev.target?.closest?.('.cs2-radar-cm-card')) return;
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
          const overlaps = collectOverlappingRadarEvents(stage, ev.clientX, ev.clientY, ptEl, dataset);
          if (overlaps.length > 1) {
            const sRect = stage.getBoundingClientRect();
            const relX = Number.isFinite(ev.clientX) ? (ev.clientX - sRect.left + 12) : 16;
            const relY = Number.isFinite(ev.clientY) ? (ev.clientY - sRect.top + 12) : 16;
            eventStackPopover = {
              items: overlaps,
              left: Math.max(8, relX),
              top: Math.max(8, relY),
            };
            renderStackPopoverDom();
            return;
          }
          const pType = ptEl.dataset.ptType || '';
          const pIdx = Number(ptEl.dataset.ptIdx);
          const list = dataset.points?.[pType];
          if (Array.isArray(list) && Number.isInteger(pIdx) && list[pIdx]) {
            eventStackPopover = null;
            if (selectedEvent && selectedEvent.type === pType && selectedEvent.idx === pIdx) {
              selectedEvent = null;
            } else {
              selectedEvent = { type: pType, idx: pIdx, point: list[pIdx] };
              if (list[pIdx].area_callout) {
                viewState.selectedZone = list[pIdx].area_callout;
              }
              viewState.selectedEventType = pType;
            }
            syncLineupUiForEvent();
            renderFsChrome();
            return;
          }
        }
        if (eventStackPopover) {
          closeStackPopover();
          return;
        }
        const zoneEl =
          ev.target?.closest?.('.cs2-radar-zone') ||
          hitAtPoint?.closest?.('.cs2-radar-zone') ||
          null;
        if (zoneEl && zoneEl.dataset.zoneName) {
          const zName = zoneEl.dataset.zoneName;
          selectedEvent = null;
          syncLineupUiForEvent();
          viewState.selectedZone = viewState.selectedZone === zName ? '' : zName;
          viewState.selectedEventType = 'all';
          renderFsChrome();
        }
      };
    };

    const updateFsSidePanelDom = () => {
      if (fsMode === 'replay') return;
      const bodyEl = modal.querySelector('.cs2-radar-fs__body');
      if (!bodyEl) return;
      const prevSide = bodyEl.querySelector('.cs2-radar-fs__side');
      const nextHtml = renderFsEventSidePanel(dataset, selectedEvent, viewState, {
        isFa,
        L,
        hasCoach,
        hasStratBoard,
        lineupCtx: getLineupCtx(),
      });
      if (prevSide) prevSide.remove();
      if (nextHtml) {
        bodyEl.insertAdjacentHTML('beforeend', nextHtml);
        bodyEl.classList.add('has-side');
        const titleInput = bodyEl.querySelector('[data-fs-lineup-title]');
        if (titleInput && lineupSaveUi.open) {
          titleInput.focus();
          try {
            const len = titleInput.value.length;
            titleInput.setSelectionRange(len, len);
          } catch {}
        }
      } else {
        bodyEl.classList.remove('has-side');
      }
    };

    const confirmSavePersonalLineup = async () => {
      if (!hasSaveLineup || lineupSaveUi.saving || !selectedEvent || selectedEvent.type !== 'utility') return;
      const cands = collectSaveableUtilityThrows(selectedEvent.point);
      if (!cands.length) return;
      const cIdx = Math.max(0, Math.min(cands.length - 1, Number(lineupSaveUi.candidateIdx) || 0));
      const draft = buildPersonalLineupDraftFromUtilityEvent(cands[cIdx], dataset, {
        matchId: callbacks.matchId || '',
        customTitle: lineupSaveUi.title,
        throwType: lineupSaveUi.throwType,
      });
      if (!draft) return;
      lineupSaveUi.saving = true;
      lineupSaveUi.error = '';
      updateFsSidePanelDom();
      try {
        const res = await callbacks.onSaveLineup(draft, { dataset, selectedEvent });
        const savedKey = res?.lineup?.demoRef?.eventKey || draft.demoRef?.eventKey;
        if (savedKey) savedLineupKeys.add(String(savedKey));
        lineupSaveUi.saving = false;
        lineupSaveUi.open = false;
        lineupSaveUi.error = '';
        updateFsSidePanelDom();
      } catch (err) {
        lineupSaveUi.saving = false;
        lineupSaveUi.error = err?.message || (isFa ? 'ذخیره لاین‌آپ در گوگل درایو ناموفق بود.' : 'Failed to save lineup to Google Drive.');
        updateFsSidePanelDom();
      }
    };

    modal.oninput = (ev) => {
      const target = ev.target;
      if (target?.matches?.('[data-fs-lineup-title]')) {
        lineupSaveUi.title = String(target.value || '');
      }
    };

    modal.onchange = (ev) => {
      const target = ev.target;
      if (target?.matches?.('[data-fs-lineup-throw-type]')) {
        const val = String(target.value || 'standing').toLowerCase();
        lineupSaveUi.throwType = LINEUP_THROW_TYPES.includes(val) ? val : 'standing';
      } else if (target?.matches?.('[data-fs-lineup-throw-select]')) {
        const nextIdx = Number(target.value);
        const cands = selectedEvent?.type === 'utility' ? collectSaveableUtilityThrows(selectedEvent.point) : [];
        if (Number.isInteger(nextIdx) && nextIdx >= 0 && nextIdx < cands.length) {
          lineupSaveUi.candidateIdx = nextIdx;
          const draft = buildPersonalLineupDraftFromUtilityEvent(cands[nextIdx], dataset, { matchId: callbacks.matchId || '' });
          lineupSaveUi.title = draft ? (isFa ? draft.title_fa : draft.title_en) : '';
          lineupSaveUi.error = '';
          updateFsSidePanelDom();
        }
      }
    };

    modal.onkeydown = (ev) => {
      if (ev.key === 'Enter' && ev.target?.matches?.('[data-fs-lineup-title]')) {
        ev.preventDefault();
        void confirmSavePersonalLineup();
      }
    };

    modal.onclick = (ev) => {
      const target = ev.target;
      if (!target || !target.closest) return;

      const fsStackClose = target.closest('[data-fs-stack-close]');
      if (fsStackClose) {
        closeStackPopover();
        return;
      }
      const fsStackPick = target.closest('[data-fs-stack-idx]');
      if (fsStackPick && eventStackPopover && Array.isArray(eventStackPopover.items)) {
        const sIdx = Number(fsStackPick.getAttribute('data-fs-stack-idx'));
        const picked = Number.isInteger(sIdx) ? eventStackPopover.items[sIdx] : null;
        if (picked && picked.point) {
          eventStackPopover = null;
          selectedEvent = { type: picked.type, idx: picked.idx, point: picked.point };
          if (picked.point.area_callout) {
            viewState.selectedZone = picked.point.area_callout;
          }
          viewState.selectedEventType = picked.type;
          syncLineupUiForEvent();
          renderFsChrome();
        }
        return;
      }

      const fsModeBtn = target.closest('[data-fs-mode]');
      if (fsModeBtn) {
        const nextMode = fsModeBtn.getAttribute('data-fs-mode') === 'replay' ? 'replay' : 'overview';
        if (nextMode !== fsMode) {
          if (fsMode === 'replay' && replayEngine) replayEngine.pause();
          fsMode = nextMode;
          eventStackPopover = null;
          selectedEvent = null;
          syncLineupUiForEvent();
          renderFsChrome();
        }
        return;
      }
      const fsSpeedBtn = target.closest('[data-fs-replay-speed]');
      if (fsSpeedBtn) {
        const eng = ensureReplayEngine();
        const spd = Number(fsSpeedBtn.getAttribute('data-fs-replay-speed'));
        if (eng && Number.isFinite(spd) && spd > 0) {
          eng.setSpeed(spd);
          modal.querySelectorAll('[data-fs-replay-speed]').forEach((btn) => {
            const act = Math.abs(Number(btn.getAttribute('data-fs-replay-speed')) - spd) < 0.01;
            btn.classList.toggle('active', act);
            btn.setAttribute('aria-pressed', act ? 'true' : 'false');
          });
        }
        return;
      }
      const fsCmPin = target.closest('[data-fs-cm-id]');
      if (fsCmPin && !fsCmPin.disabled) {
        const eng = ensureReplayEngine();
        if (eng) {
          dismissedPauseMomentId = null;
          lastAutoDeckMomentId = '';
          const cmId = fsCmPin.getAttribute('data-fs-cm-id');
          if (cmId && typeof eng.jumpToCriticalMomentById === 'function' && eng.jumpToCriticalMomentById(cmId)) {
            syncReplayFrameDom(eng.sampleFrame());
          } else {
            const tickVal = Number(fsCmPin.getAttribute('data-fs-cm-tick'));
            const ratioVal = Number(fsCmPin.getAttribute('data-fs-cm-ratio'));
            const pinLevel = normalizeDeckLevelValue(fsCmPin.getAttribute('data-fs-cm-level'));
            if (pinLevel && dataset.isMultiLevel && fsMode === 'replay') {
              applyDeckFilterUi(pinLevel);
            }
            eng.pause();
            if (Number.isFinite(tickVal) && tickVal > 0) {
              eng.seekTick(tickVal);
            } else if (Number.isFinite(ratioVal)) {
              eng.seekProgress(ratioVal);
            }
            syncReplayFrameDom(eng.sampleFrame());
          }
        }
        return;
      }
      const fsReplayAct = target.closest('[data-fs-replay-action]');
      if (fsReplayAct && !fsReplayAct.disabled) {
        const eng = ensureReplayEngine();
        const rAct = fsReplayAct.getAttribute('data-fs-replay-action');
        if (rAct === 'dismiss-pause-card') {
          dismissedPauseMomentId = currentReplayFrame?.activeCriticalMoment?.id || '__dismissed';
          syncPauseCardDom(currentReplayFrame);
          return;
        }
        if (rAct === 'resume-from-card') {
          dismissedPauseMomentId = null;
          if (eng) {
            eng.play();
            syncReplayFrameDom(eng.sampleFrame());
          }
          return;
        }
        if (rAct === 'ask-critical-moment') {
          const activeCm = currentReplayFrame?.activeCriticalMoment || eng?.getActiveCriticalMoment?.() || null;
          if (activeCm && hasCoach) {
            const q = buildCriticalMomentCoachQuery(activeCm, dataset, currentReplayFrame, {
              locale: callbacks.locale || (isFa ? 'fa' : 'en'),
              matchId: callbacks.matchId || dataset?.matchId || '',
              focusPlayerId: callbacks.focusPlayerId || viewState.focusPlayerId || null,
              rawRound: getRawRoundObj(currentReplayFrame?.roundNumber),
              overviewRound: getOverviewRoundObj(currentReplayFrame?.roundNumber),
            });
            closeFs();
            if (q) callbacks.onAskCoach(q);
          }
          return;
        }
        if (rAct === 'open-critical-strat') {
          const activeCm = currentReplayFrame?.activeCriticalMoment || eng?.getActiveCriticalMoment?.() || null;
          if (activeCm && hasStratBoard) {
            const stratDraft = buildCriticalMomentStratDraft(activeCm, dataset, currentReplayFrame, {
              isFa,
              matchId: callbacks.matchId || dataset?.matchId || '',
              focusPlayerId: callbacks.focusPlayerId || viewState.focusPlayerId || null,
              overviewRound: getOverviewRoundObj(currentReplayFrame?.roundNumber),
              rawRound: getRawRoundObj(currentReplayFrame?.roundNumber),
            });
            closeFs();
            if (stratDraft) callbacks.onOpenStratBoard(stratDraft, activeCm, currentReplayFrame);
          }
          return;
        }
        if (rAct === 'toggle-auto-pause') {
          autoPauseCriticalEnabled = saveReplayAutoPausePreference(!autoPauseCriticalEnabled);
          if (eng && typeof eng.setAutoPauseCritical === 'function') {
            eng.setAutoPauseCritical(autoPauseCriticalEnabled);
          }
          const i18nRef = globalRef?.CS2I18n;
          const lbl = autoPauseCriticalEnabled
            ? (i18nRef && typeof i18nRef.t === 'function' ? i18nRef.t('radarReplay.autoPauseOn', undefined, isFa ? 'مکث خودکار: روشن' : 'Auto-pause: ON') : (isFa ? 'مکث خودکار: روشن' : 'Auto-pause: ON'))
            : (i18nRef && typeof i18nRef.t === 'function' ? i18nRef.t('radarReplay.autoPauseOff', undefined, isFa ? 'مکث خودکار: خاموش' : 'Auto-pause: OFF') : (isFa ? 'مکث خودکار: خاموش' : 'Auto-pause: OFF'));
          fsReplayAct.classList.toggle('is-active', autoPauseCriticalEnabled);
          fsReplayAct.setAttribute('aria-pressed', autoPauseCriticalEnabled ? 'true' : 'false');
          fsReplayAct.textContent = lbl;
          if (eng) syncReplayFrameDom(eng.sampleFrame());
          return;
        }
        if (eng) {
          if (rAct === 'toggle-play') {
            dismissedPauseMomentId = null;
            eng.togglePlay();
            syncReplayFrameDom(eng.sampleFrame());
          } else if (rAct === 'step-back') {
            dismissedPauseMomentId = null;
            eng.stepSeconds(-5);
          } else if (rAct === 'step-forward') {
            dismissedPauseMomentId = null;
            eng.stepSeconds(5);
          } else if (rAct === 'prev-critical' && typeof eng.jumpToPrevCriticalMoment === 'function') {
            dismissedPauseMomentId = null;
            lastAutoDeckMomentId = '';
            eng.jumpToPrevCriticalMoment();
            syncReplayFrameDom(eng.sampleFrame());
          } else if (rAct === 'next-critical' && typeof eng.jumpToNextCriticalMoment === 'function') {
            dismissedPauseMomentId = null;
            lastAutoDeckMomentId = '';
            eng.jumpToNextCriticalMoment();
            syncReplayFrameDom(eng.sampleFrame());
          } else if (rAct === 'toggle-ghost') {
            const gData = getGhostDataForRound(eng.getState().roundNumber);
            if (gData && gData.available) {
              ghostEnabled = !ghostEnabled;
              fsReplayAct.classList.toggle('is-active', ghostEnabled);
              fsReplayAct.setAttribute('aria-pressed', ghostEnabled ? 'true' : 'false');
              syncReplayFrameDom(eng.sampleFrame());
            }
          }
        }
        return;
      }
      const fsLayer = target.closest('[data-fs-layer]');
      if (fsLayer) {
        const lKey = fsLayer.getAttribute('data-fs-layer');
        if (lKey && Object.prototype.hasOwnProperty.call(viewState.layers, lKey)) {
          viewState.layers[lKey] = !viewState.layers[lKey];
          eventStackPopover = null;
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
          eventStackPopover = null;
          if (selectedEvent && selectedEvent.type === 'utility') selectedEvent = null;
          renderFsChrome();
        }
        return;
      }
      const fsUtilFail = target.closest('[data-fs-util-failed]');
      if (fsUtilFail) {
        viewState.utilityFailedOnly = !viewState.utilityFailedOnly;
        eventStackPopover = null;
        if (selectedEvent && selectedEvent.type === 'utility') selectedEvent = null;
        renderFsChrome();
        return;
      }
      const fsUtilTier = target.closest('[data-fs-util-tier]');
      if (fsUtilTier) {
        const tVal = fsUtilTier.getAttribute('data-fs-util-tier');
        if (tVal === 'all' || UTILITY_TIER_ORDER.includes(tVal)) {
          viewState.utilityTierFilter = tVal;
          eventStackPopover = null;
          if (selectedEvent && selectedEvent.type === 'utility') selectedEvent = null;
          renderFsChrome();
        }
        return;
      }
      const fsLevel = target.closest('[data-fs-level]');
      if (fsLevel) {
        const lvl = fsLevel.getAttribute('data-fs-level');
        if (['all', 'upper', 'lower'].includes(lvl)) {
          viewState.levelFilter = lvl;
          if (currentReplayFrame?.activeCriticalMoment?.id) {
            lastAutoDeckMomentId = String(currentReplayFrame.activeCriticalMoment.id);
          }
          eventStackPopover = null;
          selectedEvent = null;
          renderFsChrome();
        }
        return;
      }
      const fsAction = target.closest('[data-fs-action]');
      if (fsAction) {
        const act = fsAction.getAttribute('data-fs-action');
        if (act === 'close') closeFs();
        else if (act === 'back-review' && hasBackToRoundReview) {
          closeFs({ skipOnChange: true });
          callbacks.onBackToRoundReview();
        } else if (act === 'zoom-in') zoomAt(1.3);
        else if (act === 'zoom-out') zoomAt(1 / 1.3);
        else if (act === 'reset') {
          scale = 1;
          tx = 0;
          ty = 0;
          applyTransform();
        } else if (act === 'clear-event') {
          selectedEvent = null;
          syncLineupUiForEvent();
          renderFsChrome();
        } else if (act === 'clear-zone') {
          selectedEvent = null;
          syncLineupUiForEvent();
          viewState.selectedZone = '';
          viewState.selectedEventType = 'all';
          renderFsChrome();
        } else if (act === 'toggle-save-lineup' && selectedEvent && hasSaveLineup) {
          lineupSaveUi.open = !lineupSaveUi.open;
          lineupSaveUi.error = '';
          if (lineupSaveUi.open && !lineupSaveUi.title) {
            const cands = collectSaveableUtilityThrows(selectedEvent.point);
            const cIdx = Math.max(0, Math.min(cands.length - 1, Number(lineupSaveUi.candidateIdx) || 0));
            const draft = cands[cIdx] ? buildPersonalLineupDraftFromUtilityEvent(cands[cIdx], dataset, { matchId: callbacks.matchId || '' }) : null;
            lineupSaveUi.title = draft ? (isFa ? draft.title_fa : draft.title_en) : '';
          }
          updateFsSidePanelDom();
        } else if (act === 'cancel-save-lineup') {
          lineupSaveUi.open = false;
          lineupSaveUi.error = '';
          updateFsSidePanelDom();
        } else if (act === 'confirm-save-lineup') {
          void confirmSavePersonalLineup();
        } else if (act === 'open-event-strat' && selectedEvent && hasStratBoard) {
          const built = buildRadarEventStratDraft(selectedEvent, dataset, {
            isFa,
            matchId: fsMatchId,
            focusPlayerId: fsFocusId,
            rawRound: getRawRoundObj(selectedEvent.point?.round_number),
            quantization: fsQuant,
          });
          if (built && built.stratDraft) {
            closeFs();
            callbacks.onOpenStratBoard(built.stratDraft, built.eventMoment, null);
          }
        } else if (act === 'ask-positioning' && selectedEvent && hasCoach) {
          const query = buildPositioningCoachQuery(dataset, viewState, selectedEvent, {
            locale: callbacks.locale,
            rawRound: getRawRoundObj(selectedEvent.point?.round_number),
            quantization: fsQuant,
          });
          closeFs();
          if (query) callbacks.onAskCoach(query);
        } else if (act === 'ask-event' && selectedEvent && hasCoach) {
          const query = buildEventCoachQuery(dataset, viewState, selectedEvent, {
            locale: callbacks.locale,
            rawRound: getRawRoundObj(selectedEvent.point?.round_number),
            quantization: fsQuant,
          });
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
        if (act === 'open-replay') {
          openRadarFullscreen(dataset, viewState, { ...callbacks, initialMode: 'replay' });
          return;
        }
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
        if (act === 'set-util-tier') {
          const tVal = actionEl.dataset.utilTier;
          if (tVal === 'all' || UTILITY_TIER_ORDER.includes(tVal)) {
            viewState.utilityTierFilter = tVal;
            notify();
          }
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

  // =========================================================================
  // v4.0 Phase 3 — Animated 2D Round Replay Interpolation Engine (ReplayEngine)
  // =========================================================================
  const DEFAULT_REPLAY_TICK_RATE = 64;
  const REPLAY_SPEED_PRESETS = Object.freeze([0.5, 1, 2, 4]);
  const DEFAULT_REPLAY_QUANTIZATION = 0.25;
  const REPLAY_MAX_FRAME_DT_SEC = 0.25;

  function normalizeReplayAngleDeg(deg) {
    if (deg == null || deg === '') return null;
    const n = Number(deg);
    if (!Number.isFinite(n)) return null;
    let wrapped = ((n + 180) % 360 + 360) % 360 - 180;
    if (wrapped === -180) wrapped = 180;
    return wrapped === 0 ? 0 : wrapped;
  }

  function shortestAngleDelta(fromDeg, toDeg) {
    const a = normalizeReplayAngleDeg(fromDeg);
    const b = normalizeReplayAngleDeg(toDeg);
    if (a == null || b == null) return null;
    let diff = b - a;
    if (diff > 180) diff -= 360;
    else if (diff < -180) diff += 360;
    return diff === 0 ? 0 : diff;
  }

  function shortestAngleLerp(fromDeg, toDeg, t) {
    const a = normalizeReplayAngleDeg(fromDeg);
    const b = normalizeReplayAngleDeg(toDeg);
    if (a == null && b == null) return null;
    if (a == null) return b;
    if (b == null) return a;
    const clampedT = Math.max(0, Math.min(1, Number(t) || 0));
    if (clampedT <= 0) return a;
    if (clampedT >= 1) return b;
    const delta = shortestAngleDelta(a, b);
    const out = normalizeReplayAngleDeg(a + delta * clampedT);
    return out === 0 ? 0 : out;
  }

  function lerpReplayNumber(a, b, t) {
    const na = a == null || a === '' ? NaN : Number(a);
    const nb = b == null || b === '' ? NaN : Number(b);
    const aOk = Number.isFinite(na);
    const bOk = Number.isFinite(nb);
    if (!aOk && !bOk) return null;
    if (!aOk) return nb;
    if (!bOk) return na;
    const clampedT = Math.max(0, Math.min(1, Number(t) || 0));
    const val = na + (nb - na) * clampedT;
    return val === 0 ? 0 : val;
  }

  function binarySearchSnapshotBracket(rows, targetTick) {
    if (!Array.isArray(rows) || !rows.length) return null;
    const tk = Number(targetTick);
    const n = rows.length;
    const firstTick = Number(rows[0][0]);
    if (!Number.isFinite(tk) || tk <= firstTick) {
      return { prev: rows[0], next: rows[0], alpha: 0, exact: tk === firstTick, index: 0 };
    }
    const lastTick = Number(rows[n - 1][0]);
    if (tk >= lastTick) {
      return { prev: rows[n - 1], next: rows[n - 1], alpha: 0, exact: tk === lastTick, index: n - 1 };
    }

    let lo = 0;
    let hi = n - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const midTick = Number(rows[mid][0]);
      if (midTick === tk) {
        return { prev: rows[mid], next: rows[mid], alpha: 0, exact: true, index: mid };
      }
      if (midTick < tk) lo = mid + 1;
      else hi = mid - 1;
    }
    const prevIdx = Math.max(0, Math.min(n - 2, hi));
    const nextIdx = prevIdx + 1;
    const prev = rows[prevIdx];
    const next = rows[nextIdx];
    const prevTick = Number(prev[0]);
    const nextTick = Number(next[0]);
    const span = nextTick - prevTick;
    const alpha = span > 0 ? Math.max(0, Math.min(1, (tk - prevTick) / span)) : 0;
    return { prev, next, alpha, exact: false, index: prevIdx };
  }

  function decodeTrajectoryToPoints(trajectory) {
    if (!trajectory || trajectory.encoding !== 'delta_tick_and_position' || !Array.isArray(trajectory.origin) || trajectory.origin.length < 4) {
      return [];
    }
    const scale = Number.isFinite(Number(trajectory.scale_game_units)) && Number(trajectory.scale_game_units) > 0
      ? Number(trajectory.scale_game_units)
      : DEFAULT_REPLAY_QUANTIZATION;
    let tick = Math.round(Number(trajectory.origin[0]) || 0);
    let qx = Math.round(Number(trajectory.origin[1]) || 0);
    let qy = Math.round(Number(trajectory.origin[2]) || 0);
    let qz = Math.round(Number(trajectory.origin[3]) || 0);
    const out = [{
      tick,
      x: Math.round(qx * scale * 1000) / 1000,
      y: Math.round(qy * scale * 1000) / 1000,
      z: Math.round(qz * scale * 1000) / 1000,
    }];
    const deltas = Array.isArray(trajectory.deltas) ? trajectory.deltas : [];
    for (let i = 0; i < deltas.length; i++) {
      const d = deltas[i];
      if (!Array.isArray(d) || d.length < 4) continue;
      tick += Math.max(0, Math.round(Number(d[0]) || 0));
      qx += Math.round(Number(d[1]) || 0);
      qy += Math.round(Number(d[2]) || 0);
      qz += Math.round(Number(d[3]) || 0);
      out.push({
        tick,
        x: Math.round(qx * scale * 1000) / 1000,
        y: Math.round(qy * scale * 1000) / 1000,
        z: Math.round(qz * scale * 1000) / 1000,
      });
    }
    return out;
  }

  function interpolatePlayerSnapshot(rows, targetTick, quantization = DEFAULT_REPLAY_QUANTIZATION) {
    const bracket = binarySearchSnapshotBracket(rows, targetTick);
    if (!bracket) return null;
    const q = Number.isFinite(Number(quantization)) && Number(quantization) > 0
      ? Number(quantization)
      : DEFAULT_REPLAY_QUANTIZATION;
    const { prev, next, alpha, exact } = bracket;
    const prevAlive = typeof prev[8] === 'boolean' ? prev[8] : null;
    const nextAlive = typeof next[8] === 'boolean' ? next[8] : null;
    // Do not slide dead players or morph across alive->dead boundaries
    const holdPrev = exact || prev === next || prevAlive === false || (prevAlive === true && nextAlive === false);
    const t = holdPrev ? 0 : alpha;

    const toCoord = (val) => (val == null || !Number.isFinite(Number(val)) ? null : Number(val) * q);
    const toAngle = (val) => (val == null || !Number.isFinite(Number(val)) ? null : Number(val) / 10);

    const x = lerpReplayNumber(toCoord(prev[1]), toCoord(next[1]), t);
    const y = lerpReplayNumber(toCoord(prev[2]), toCoord(next[2]), t);
    const z = lerpReplayNumber(toCoord(prev[3]), toCoord(next[3]), t);
    const yaw = shortestAngleLerp(toAngle(prev[4]), toAngle(next[4]), t);
    const pitch = lerpReplayNumber(toAngle(prev[5]), toAngle(next[5]), t);

    return {
      tick: Number.isFinite(Number(targetTick)) ? Number(targetTick) : Number(prev[0]),
      sourceTick: Number(prev[0]),
      x: x == null ? null : Math.round(x * 100) / 100,
      y: y == null ? null : Math.round(y * 100) / 100,
      z: z == null ? null : Math.round(z * 100) / 100,
      yaw: yaw == null ? null : Math.round(yaw * 10) / 10,
      pitch: pitch == null ? null : Math.round(pitch * 10) / 10,
      health: prev[6] == null || !Number.isFinite(Number(prev[6])) ? null : Math.max(0, Math.round(Number(prev[6]))),
      armor: prev[7] == null || !Number.isFinite(Number(prev[7])) ? null : Math.max(0, Math.round(Number(prev[7]))),
      alive: prevAlive,
      activeWeapon: typeof prev[9] === 'string' && prev[9].trim() ? prev[9].trim() : null,
      money: prev[10] == null || !Number.isFinite(Number(prev[10])) ? null : Math.max(0, Math.round(Number(prev[10]))),
      equipmentValue: prev[11] == null || !Number.isFinite(Number(prev[11])) ? null : Math.max(0, Math.round(Number(prev[11]))),
      interpolated: !holdPrev && alpha > 0 && alpha < 1,
      alpha: t,
    };
  }

  // =========================================================================
  // MMR1 Binary Replay Decoder (v5.0 Action 3.2.1)
  // Native DecompressionStream('gzip') + anti-bomb guard + transparent fallback
  // + 100% legacy v4.0 snapshots_by_player compatibility + LRU cache (max 2)
  // =========================================================================
  const MMR1_MAGIC = 'MMR1';
  const MMR1_MAGIC_BYTES = Object.freeze([0x4d, 0x4d, 0x52, 0x31]);
  const MMR1_VERSION = 1;
  const MMR1_HEADER_BYTES = 32;
  const MMR1_MAX_PLAYERS = 16;
  const MMR1_MAX_DECOMPRESSED_BYTES = 64 * 1024 * 1024; // 64 MB anti-bomb ceiling
  const MMR1_FLAG_ADAPTIVE_HZ = 1 << 0;
  const MMR1_FLAG_HAS_WEAPON_ID = 1 << 1;
  const MMR1_FLAG_HAS_ECONOMY = 1 << 2;
  const MMR1_FLAG_HAS_ARMOR = 1 << 3;
  const REPLAY_CACHE_MAX_MATCHES = 2;

  const MMR1_P_DX = 1 << 0;
  const MMR1_P_DY = 1 << 1;
  const MMR1_P_DZ = 1 << 2;
  const MMR1_P_DYAW = 1 << 3;
  const MMR1_P_DPITCH = 1 << 4;
  const MMR1_P_HEALTH = 1 << 5;
  const MMR1_P_ARMOR = 1 << 6;
  const MMR1_P_WEAPON = 1 << 7;
  const MMR1_P_MONEY = 1 << 8;
  const MMR1_P_EQUIP = 1 << 9;
  const MMR1_P_NULL_MASK = 1 << 10;
  const MMR1_P_STATE = 1 << 11;

  const MMR1_N_X = 1 << 0;
  const MMR1_N_Y = 1 << 1;
  const MMR1_N_Z = 1 << 2;
  const MMR1_N_YAW = 1 << 3;
  const MMR1_N_PITCH = 1 << 4;
  const MMR1_N_HEALTH = 1 << 5;
  const MMR1_N_ARMOR = 1 << 6;
  const MMR1_N_WEAPON = 1 << 7;
  const MMR1_N_MONEY = 1 << 8;
  const MMR1_N_EQUIP = 1 << 9;
  const MMR1_ALL_NULL_MASK =
    MMR1_N_X | MMR1_N_Y | MMR1_N_Z | MMR1_N_YAW | MMR1_N_PITCH |
    MMR1_N_HEALTH | MMR1_N_ARMOR | MMR1_N_WEAPON | MMR1_N_MONEY | MMR1_N_EQUIP;

  const MMR1_S_ALIVE_NULL = 1 << 0;
  const MMR1_S_SCOPED = 1 << 1;
  const MMR1_S_DUCKED = 1 << 2;
  const MMR1_S_HAS_C4 = 1 << 3;

  const MMR1_SNAPSHOT_COLUMNS = Object.freeze([
    'tick', 'x_q', 'y_q', 'z_q', 'yaw_tenths', 'pitch_tenths',
    'health', 'armor', 'alive', 'active_weapon', 'money', 'equipment_value',
  ]);

  function toReplayUint8Array(input) {
    if (input instanceof Uint8Array) return input;
    if (ArrayBuffer.isView(input)) {
      return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    }
    if (input instanceof ArrayBuffer) {
      return new Uint8Array(input);
    }
    return null;
  }

  function hasMmr1Magic(bytes) {
    return Boolean(
      bytes &&
      bytes.byteLength >= 4 &&
      bytes[0] === MMR1_MAGIC_BYTES[0] &&
      bytes[1] === MMR1_MAGIC_BYTES[1] &&
      bytes[2] === MMR1_MAGIC_BYTES[2] &&
      bytes[3] === MMR1_MAGIC_BYTES[3]
    );
  }

  function createMmr1Reader(bytes, startOffset, endOffset) {
    let pos = startOffset;
    const end = endOffset;
    const requireBytes = (count) => {
      if (pos + count > end) {
        throw new RangeError(`MMR1 truncated stream: need ${count} byte(s) at offset ${pos}, end=${end}`);
      }
    };
    return {
      readU8() {
        requireBytes(1);
        return bytes[pos++];
      },
      readU16LE() {
        requireBytes(2);
        const v = bytes[pos] | (bytes[pos + 1] << 8);
        pos += 2;
        return v;
      },
      readUvarint() {
        let shift = 0;
        let result = 0;
        let bigResult = null;
        for (let i = 0; i < 10; i++) {
          requireBytes(1);
          const b = bytes[pos++];
          if (bigResult !== null) {
            bigResult |= BigInt(b & 0x7f) << BigInt(shift);
            if ((b & 0x80) === 0) {
              const asNum = Number(bigResult);
              if (!Number.isSafeInteger(asNum)) throw new RangeError('MMR1 uvarint exceeds safe integer range');
              return asNum;
            }
          } else if (shift >= 28) {
            bigResult = BigInt(result) | (BigInt(b & 0x7f) << BigInt(shift));
            if ((b & 0x80) === 0) {
              const asNum = Number(bigResult);
              if (!Number.isSafeInteger(asNum)) throw new RangeError('MMR1 uvarint exceeds safe integer range');
              return asNum;
            }
          } else {
            result |= (b & 0x7f) << shift;
            if ((b & 0x80) === 0) return result >>> 0;
          }
          shift += 7;
        }
        throw new RangeError('MMR1 malformed varint (>10 bytes)');
      },
      readZigzagVarint() {
        let shift = 0;
        let zz = 0n;
        for (let i = 0; i < 10; i++) {
          requireBytes(1);
          const b = bytes[pos++];
          zz |= BigInt(b & 0x7f) << BigInt(shift);
          if ((b & 0x80) === 0) {
            const decoded = (zz & 1n) === 0n ? (zz >> 1n) : -((zz >> 1n) + 1n);
            const asNum = Number(decoded);
            if (!Number.isSafeInteger(asNum)) throw new RangeError('MMR1 zigzag varint exceeds safe integer range');
            return asNum;
          }
          shift += 7;
        }
        throw new RangeError('MMR1 malformed zigzag varint (>10 bytes)');
      },
    };
  }

  function createMmr1EmptyPrevState() {
    return {
      x_q: null,
      y_q: null,
      z_q: null,
      yaw_tenths: null,
      pitch_tenths: null,
      health: null,
      armor: null,
      weapon_idx: 0,
      money: null,
      equipment_value: null,
      null_mask: MMR1_ALL_NULL_MASK,
      alive: null,
      scoped: false,
      ducked: false,
      has_c4: false,
    };
  }

  function packMmr1StateByte(row) {
    let s = 0;
    if (row.alive === null) s |= MMR1_S_ALIVE_NULL;
    if (row.scoped) s |= MMR1_S_SCOPED;
    if (row.ducked) s |= MMR1_S_DUCKED;
    if (row.has_c4) s |= MMR1_S_HAS_C4;
    return s;
  }

  function decodeMmr1Binary(inputBytes) {
    const bytes = toReplayUint8Array(inputBytes);
    if (!bytes || bytes.byteLength < MMR1_HEADER_BYTES) {
      throw new RangeError('MMR1 invalid input: buffer shorter than 32-byte header');
    }
    if (!hasMmr1Magic(bytes)) {
      throw new Error('MMR1 invalid magic header');
    }

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const version = view.getUint16(4, true);
    if (version !== MMR1_VERSION) {
      throw new Error(`MMR1 unsupported version: ${version}`);
    }
    const tickrate = view.getUint16(6, true);
    const roundCount = view.getUint16(8, true);
    const playerCount = view.getUint16(10, true);
    const flags = view.getUint32(12, true);
    const metadataLength = view.getUint32(16, true);

    if (playerCount > MMR1_MAX_PLAYERS) {
      throw new RangeError(`MMR1 invalid playerCount: ${playerCount}`);
    }
    const metaStart = MMR1_HEADER_BYTES;
    const metaEnd = metaStart + metadataLength;
    if (metaEnd > bytes.byteLength) {
      throw new RangeError(`MMR1 truncated metadata block: need ${metadataLength} byte(s)`);
    }

    const DecoderCtor = (typeof TextDecoder === 'function') ? TextDecoder : globalRef?.TextDecoder;
    if (typeof DecoderCtor !== 'function') {
      throw new Error('MMR1 TextDecoder unavailable in current runtime');
    }
    const textDecoder = new DecoderCtor('utf-8', { fatal: true });
    const metadata = JSON.parse(textDecoder.decode(bytes.subarray(metaStart, metaEnd)));
    const playerIds = Array.isArray(metadata?.playerIds) ? metadata.playerIds : [];
    const weaponDict = Array.isArray(metadata?.weaponDict) ? metadata.weaponDict : [];
    const roundMetaList = Array.isArray(metadata?.rounds) ? metadata.rounds : [];
    const quantization = Number.isFinite(Number(metadata?.q)) && Number(metadata.q) > 0
      ? Number(metadata.q)
      : DEFAULT_REPLAY_QUANTIZATION;

    if (playerIds.length !== playerCount) {
      throw new Error(`MMR1 header/metadata playerCount mismatch: ${playerCount} vs ${playerIds.length}`);
    }
    if (roundMetaList.length !== roundCount) {
      throw new Error(`MMR1 header/metadata roundCount mismatch: ${roundCount} vs ${roundMetaList.length}`);
    }

    const adaptiveHz = Boolean(flags & MMR1_FLAG_ADAPTIVE_HZ);
    const payloadBase = metaEnd;
    const decodedRounds = [];
    let totalFrames = 0;
    let totalPlayerSamples = 0;
    let totalCombatBurstFrames = 0;

    for (let rIdx = 0; rIdx < roundMetaList.length; rIdx++) {
      const rm = roundMetaList[rIdx];
      const startOffset = payloadBase + (Number(rm.byte_offset) || 0);
      const nextMeta = roundMetaList[rIdx + 1];
      const endOffset = nextMeta
        ? payloadBase + (Number(nextMeta.byte_offset) || 0)
        : bytes.byteLength;
      if (startOffset < payloadBase || startOffset > bytes.byteLength || endOffset < startOffset || endOffset > bytes.byteLength) {
        throw new RangeError(`MMR1 invalid round byte_offset for round ${rm?.round_number}`);
      }

      const reader = createMmr1Reader(bytes, startOffset, endOffset);
      const prevByPlayer = Array.from({ length: playerCount }, () => createMmr1EmptyPrevState());
      const rowsByPlayer = Array.from({ length: playerCount }, () => []);
      const frameCount = Math.max(0, Math.trunc(Number(rm.frame_count) || 0));
      let prevTick = 0;
      const combatTicks = new Set();

      for (let fIdx = 0; fIdx < frameCount; fIdx++) {
        const deltaTick = reader.readUvarint();
        const tick = fIdx === 0 ? deltaTick : (prevTick + deltaTick);
        if (adaptiveHz && fIdx > 0 && deltaTick === 1) {
          combatTicks.add(prevTick);
          combatTicks.add(tick);
        }
        prevTick = tick;

        const aliveBitmask = reader.readU16LE();
        const presentBitmask = reader.readU16LE();

        for (let pIdx = 0; pIdx < playerCount; pIdx++) {
          if ((presentBitmask & (1 << pIdx)) === 0) continue;
          const prev = prevByPlayer[pIdx];
          const flagsDelta = reader.readUvarint();

          const nullMask = (flagsDelta & MMR1_P_NULL_MASK) ? reader.readU16LE() : prev.null_mask;
          const stateByte = (flagsDelta & MMR1_P_STATE) ? reader.readU8() : packMmr1StateByte(prev);

          let x_q = (nullMask & MMR1_N_X) ? null : prev.x_q;
          let y_q = (nullMask & MMR1_N_Y) ? null : prev.y_q;
          let z_q = (nullMask & MMR1_N_Z) ? null : prev.z_q;
          let yaw_tenths = (nullMask & MMR1_N_YAW) ? null : prev.yaw_tenths;
          let pitch_tenths = (nullMask & MMR1_N_PITCH) ? null : prev.pitch_tenths;
          let health = (nullMask & MMR1_N_HEALTH) ? null : prev.health;
          let armor = (nullMask & MMR1_N_ARMOR) ? null : prev.armor;
          let weapon_idx = (nullMask & MMR1_N_WEAPON) ? 0 : prev.weapon_idx;
          let money = (nullMask & MMR1_N_MONEY) ? null : prev.money;
          let equipment_value = (nullMask & MMR1_N_EQUIP) ? null : prev.equipment_value;

          if (flagsDelta & MMR1_P_DX) {
            const dx = reader.readZigzagVarint();
            x_q = prev.x_q === null ? dx : (prev.x_q + dx);
          }
          if (flagsDelta & MMR1_P_DY) {
            const dy = reader.readZigzagVarint();
            y_q = prev.y_q === null ? dy : (prev.y_q + dy);
          }
          if (flagsDelta & MMR1_P_DZ) {
            const dz = reader.readZigzagVarint();
            z_q = prev.z_q === null ? dz : (prev.z_q + dz);
          }
          if (flagsDelta & MMR1_P_DYAW) {
            const dyaw = reader.readZigzagVarint();
            yaw_tenths = prev.yaw_tenths === null ? dyaw : (prev.yaw_tenths + dyaw);
          }
          if (flagsDelta & MMR1_P_DPITCH) {
            const dpitch = reader.readZigzagVarint();
            pitch_tenths = prev.pitch_tenths === null ? dpitch : (prev.pitch_tenths + dpitch);
          }
          if (flagsDelta & MMR1_P_HEALTH) health = reader.readZigzagVarint();
          if (flagsDelta & MMR1_P_ARMOR) armor = reader.readZigzagVarint();
          if (flagsDelta & MMR1_P_WEAPON) weapon_idx = reader.readUvarint();
          if (flagsDelta & MMR1_P_MONEY) money = reader.readZigzagVarint();
          if (flagsDelta & MMR1_P_EQUIP) equipment_value = reader.readZigzagVarint();

          const alive = (stateByte & MMR1_S_ALIVE_NULL) ? null : Boolean(aliveBitmask & (1 << pIdx));
          const activeWeapon = weapon_idx > 0 ? (weaponDict[weapon_idx - 1] ?? null) : null;

          rowsByPlayer[pIdx].push([
            tick, x_q, y_q, z_q, yaw_tenths, pitch_tenths,
            health, armor, alive, activeWeapon, money, equipment_value,
          ]);

          prev.x_q = x_q;
          prev.y_q = y_q;
          prev.z_q = z_q;
          prev.yaw_tenths = yaw_tenths;
          prev.pitch_tenths = pitch_tenths;
          prev.health = health;
          prev.armor = armor;
          prev.weapon_idx = weapon_idx;
          prev.money = money;
          prev.equipment_value = equipment_value;
          prev.null_mask = nullMask;
          prev.alive = alive;
          prev.scoped = Boolean(stateByte & MMR1_S_SCOPED);
          prev.ducked = Boolean(stateByte & MMR1_S_DUCKED);
          prev.has_c4 = Boolean(stateByte & MMR1_S_HAS_C4);

          totalPlayerSamples += 1;
        }
        totalFrames += 1;
      }

      const snapshots_by_player = [];
      for (let pIdx = 0; pIdx < playerCount; pIdx++) {
        if (!rowsByPlayer[pIdx].length) continue;
        snapshots_by_player.push({
          player_id: playerIds[pIdx],
          sampling: {
            base_interval_ticks: adaptiveHz ? 8 : 16,
            event_window_sampling: 'enabled',
            ...(adaptiveHz ? { adaptive_hz: true, combat_interval_ticks: 1 } : {}),
          },
          columns: [...MMR1_SNAPSHOT_COLUMNS],
          rows: rowsByPlayer[pIdx],
        });
      }

      const combatFrames = Number.isFinite(Number(rm.combat_frames))
        ? Math.max(0, Math.round(Number(rm.combat_frames)))
        : combatTicks.size;
      totalCombatBurstFrames += combatFrames;

      decodedRounds.push({
        round_number: rm.round_number,
        start_tick: rm.start_tick,
        end_tick: rm.end_tick,
        frame_count: frameCount,
        ...(combatFrames > 0 ? { combat_frames: combatFrames } : {}),
        snapshots_by_player,
      });
    }

    return {
      header: {
        magic: MMR1_MAGIC,
        version,
        tickrate,
        roundCount,
        playerCount,
        flags,
        adaptiveHz,
        hasWeaponId: Boolean(flags & MMR1_FLAG_HAS_WEAPON_ID),
        hasEconomy: Boolean(flags & MMR1_FLAG_HAS_ECONOMY),
        hasArmor: Boolean(flags & MMR1_FLAG_HAS_ARMOR),
        metadataLength,
      },
      quantization,
      metadata,
      rounds: decodedRounds,
      stats: {
        roundCount,
        playerCount,
        frameCount: totalFrames,
        playerSampleCount: totalPlayerSamples,
        combatBurstFrames: totalCombatBurstFrames,
      },
    };
  }

  function getDecompressionStreamCtor() {
    if (typeof DecompressionStream === 'function') return DecompressionStream;
    if (globalRef && typeof globalRef.DecompressionStream === 'function') return globalRef.DecompressionStream;
    return null;
  }

  function canDecompressReplayGzip() {
    return typeof getDecompressionStreamCtor() === 'function';
  }

  async function decompressReplayGzip(gzipInput, options = {}) {
    const opts = options && typeof options === 'object' ? options : {};
    const bytes = toReplayUint8Array(gzipInput);
    if (!bytes || !bytes.byteLength) {
      const err = new Error('MMR1 empty replay payload');
      err.code = 'MMR1_EMPTY_PAYLOAD';
      throw err;
    }
    // Allow direct pass-through of already-uncompressed MMR1 streams.
    if (hasMmr1Magic(bytes)) {
      return bytes;
    }
    const maxOutputLength = Math.max(
      MMR1_HEADER_BYTES,
      Math.min(256 * 1024 * 1024, Math.round(Number(opts.maxOutputLength) || MMR1_MAX_DECOMPRESSED_BYTES))
    );

    const DS = opts.decompressionStreamCtor !== undefined
      ? opts.decompressionStreamCtor
      : getDecompressionStreamCtor();

    if (typeof DS === 'function') {
      const ds = new DS('gzip');
      const writer = ds.writable.getWriter();
      const reader = ds.readable.getReader();
      const writePromise = writer.write(bytes).then(() => writer.close()).catch((writeErr) => {
        // Propagate cleanly when the stream terminates early or receives invalid gzip bytes.
        return Promise.reject(writeErr);
      });
      const chunks = [];
      let total = 0;
      try {
        while (true) {
          const step = await reader.read();
          if (step.done) break;
          const chunk = toReplayUint8Array(step.value);
          if (!chunk || !chunk.byteLength) continue;
          total += chunk.byteLength;
          if (total > maxOutputLength) {
            await reader.cancel('MMR1_DECOMPRESSED_TOO_LARGE').catch(() => {});
            const err = new RangeError(`MMR1 decompressed replay exceeds ${maxOutputLength} bytes limit`);
            err.code = 'MMR1_DECOMPRESSED_TOO_LARGE';
            throw err;
          }
          chunks.push(chunk);
        }
        await writePromise;
      } catch (err) {
        await writePromise.catch(() => {});
        if (err?.code === 'MMR1_DECOMPRESSED_TOO_LARGE') throw err;
        const wrap = new Error(`MMR1 gzip decompression failed: ${err?.message || err}`);
        wrap.code = 'MMR1_DECOMPRESSION_FAILED';
        throw wrap;
      }
      const out = new Uint8Array(total);
      let offset = 0;
      for (let i = 0; i < chunks.length; i++) {
        out.set(chunks[i], offset);
        offset += chunks[i].byteLength;
      }
      return out;
    }

    if (typeof opts.gunzipFn === 'function') {
      const raw = await opts.gunzipFn(bytes, { maxOutputLength });
      const out = toReplayUint8Array(raw);
      if (!out || !out.byteLength) {
        const err = new Error('MMR1 fallback gunzip returned empty payload');
        err.code = 'MMR1_DECOMPRESSION_FAILED';
        throw err;
      }
      if (out.byteLength > maxOutputLength) {
        const err = new RangeError(`MMR1 decompressed replay exceeds ${maxOutputLength} bytes limit`);
        err.code = 'MMR1_DECOMPRESSED_TOO_LARGE';
        throw err;
      }
      return out;
    }

    const err = new Error('DecompressionStream(gzip) is not supported in this browser.');
    err.code = 'MMR1_DECOMPRESSION_UNAVAILABLE';
    throw err;
  }

  async function decodeReplayFromGzip(gzipInput, options = {}) {
    const rawBytes = await decompressReplayGzip(gzipInput, options);
    return decodeMmr1Binary(rawBytes);
  }

  function createReplayLruCache(maxEntries = REPLAY_CACHE_MAX_MATCHES) {
    const limit = Math.max(1, Math.trunc(Number(maxEntries) || REPLAY_CACHE_MAX_MATCHES));
    const map = new Map();
    return {
      maxEntries: limit,
      get size() {
        return map.size;
      },
      has(key) {
        const k = String(key || '').trim();
        return Boolean(k && map.has(k));
      },
      get(key) {
        const k = String(key || '').trim();
        if (!k || !map.has(k)) return null;
        const val = map.get(k);
        // Refresh recency order (LRU -> MRU)
        map.delete(k);
        map.set(k, val);
        return val;
      },
      set(key, value) {
        const k = String(key || '').trim();
        if (!k || value == null) return value;
        if (map.has(k)) map.delete(k);
        map.set(k, value);
        while (map.size > limit) {
          const oldestKey = map.keys().next().value;
          map.delete(oldestKey);
        }
        return value;
      },
      delete(key) {
        const k = String(key || '').trim();
        return k ? map.delete(k) : false;
      },
      clear() {
        map.clear();
      },
      keys() {
        return Array.from(map.keys());
      },
      stats() {
        return {
          size: map.size,
          maxEntries: limit,
          keys: Array.from(map.keys()),
        };
      },
    };
  }

  const replayMatchCache = createReplayLruCache(REPLAY_CACHE_MAX_MATCHES);

  function getCachedReplayMatch(matchKey) {
    return replayMatchCache.get(matchKey);
  }

  function setCachedReplayMatch(matchKey, decodedReplay) {
    return replayMatchCache.set(matchKey, decodedReplay);
  }

  function clearReplayMatchCache() {
    replayMatchCache.clear();
  }

  function getReplayMatchCacheStats() {
    return replayMatchCache.stats();
  }

  function hasEmbeddedReplaySnapshots(deepDoc) {
    if (!deepDoc || !Array.isArray(deepDoc.rounds)) return false;
    for (let i = 0; i < deepDoc.rounds.length; i++) {
      const snaps = deepDoc.rounds[i]?.snapshots_by_player;
      if (!Array.isArray(snaps)) continue;
      for (let j = 0; j < snaps.length; j++) {
        if (Array.isArray(snaps[j]?.rows) && snaps[j].rows.length > 0) return true;
      }
    }
    return false;
  }

  function hydrateDeepDocWithReplay(deepDoc, decodedReplay) {
    if (!decodedReplay || !Array.isArray(decodedReplay.rounds)) return deepDoc || null;
    const replayByRound = new Map();
    for (let i = 0; i < decodedReplay.rounds.length; i++) {
      const rr = decodedReplay.rounds[i];
      if (!rr || rr.round_number == null) continue;
      replayByRound.set(Number(rr.round_number), rr);
    }

    const baseDoc = deepDoc && typeof deepDoc === 'object' ? deepDoc : {};
    const baseRounds = Array.isArray(baseDoc.rounds) ? baseDoc.rounds : [];
    const seenRoundNums = new Set();
    const mergedRounds = baseRounds.map((r) => {
      if (!r || typeof r !== 'object') return r;
      const rn = Number(r.round_number);
      const rr = Number.isFinite(rn) ? replayByRound.get(rn) : null;
      if (!rr) return r;
      seenRoundNums.add(rn);
      return {
        ...r,
        snapshots_by_player: rr.snapshots_by_player,
        ...(rr.combat_frames > 0 ? { combat_frames: rr.combat_frames } : {}),
      };
    });
    for (let i = 0; i < decodedReplay.rounds.length; i++) {
      const rr = decodedReplay.rounds[i];
      const rn = Number(rr?.round_number);
      if (Number.isFinite(rn) && !seenRoundNums.has(rn)) {
        mergedRounds.push({
          round_number: rr.round_number,
          boundaries: {
            live_start_tick: rr.start_tick,
            official_end_tick: rr.end_tick,
          },
          snapshots_by_player: rr.snapshots_by_player,
          ...(rr.combat_frames > 0 ? { combat_frames: rr.combat_frames } : {}),
        });
      }
    }

    const baseCoord = baseDoc.coordinate_system && typeof baseDoc.coordinate_system === 'object'
      ? baseDoc.coordinate_system
      : {};
    const coord = {
      ...baseCoord,
      quantization_game_units: Number.isFinite(Number(baseCoord.quantization_game_units)) && Number(baseCoord.quantization_game_units) > 0
        ? Number(baseCoord.quantization_game_units)
        : (decodedReplay.quantization || DEFAULT_REPLAY_QUANTIZATION),
      tick_rate: Number.isFinite(Number(baseCoord.tick_rate)) && Number(baseCoord.tick_rate) > 0
        ? Number(baseCoord.tick_rate)
        : (decodedReplay.header?.tickrate || DEFAULT_REPLAY_TICK_RATE),
    };

    const playerIndex = Array.isArray(baseDoc.player_index) && baseDoc.player_index.length > 0
      ? baseDoc.player_index
      : (Array.isArray(decodedReplay.metadata?.playerIds)
          ? decodedReplay.metadata.playerIds.map((pid) => ({ player_id: pid, display_name: pid, team_id: null }))
          : []);

    return {
      ...baseDoc,
      coordinate_system: coord,
      player_index: playerIndex,
      rounds: mergedRounds,
      __replaySource: {
        format: 'mmr1',
        version: decodedReplay.header?.version || MMR1_VERSION,
        adaptiveHz: Boolean(decodedReplay.header?.adaptiveHz),
        tickrate: decodedReplay.header?.tickrate || DEFAULT_REPLAY_TICK_RATE,
        roundCount: decodedReplay.stats?.roundCount || decodedReplay.rounds.length,
        frameCount: decodedReplay.stats?.frameCount || 0,
        combatBurstFrames: decodedReplay.stats?.combatBurstFrames || 0,
      },
    };
  }

  async function resolveReplaySource(options = {}) {
    const opts = options && typeof options === 'object' ? options : {};
    const matchKey = String(opts.matchKey || '').trim();
    const deepDoc = opts.deepDoc || null;
    const cache = opts.cache && typeof opts.cache.get === 'function' ? opts.cache : replayMatchCache;
    const embeddedAvailable = hasEmbeddedReplaySnapshots(deepDoc);
    const preferLegacyIfEmbedded = Boolean(opts.preferLegacyIfEmbedded);

    if (matchKey) {
      const cached = cache.get(matchKey);
      if (cached) {
        return {
          ok: true,
          source: 'mmr1-cache',
          cacheHit: true,
          fallbackReason: '',
          deepDoc: hydrateDeepDocWithReplay(deepDoc, cached),
          decodedReplay: cached,
          adaptiveHz: Boolean(cached.header?.adaptiveHz),
          roundCount: cached.stats?.roundCount || cached.rounds?.length || 0,
          frameCount: cached.stats?.frameCount || 0,
        };
      }
    }

    const canLoadBinary = Boolean(opts.replayBinary) || typeof opts.loadReplayBinary === 'function';
    if (canLoadBinary && (!preferLegacyIfEmbedded || !embeddedAvailable)) {
      try {
        const rawBinary = opts.replayBinary ? opts.replayBinary : await opts.loadReplayBinary();
        if (rawBinary) {
          const decoded = await decodeReplayFromGzip(rawBinary, {
            decompressionStreamCtor: opts.decompressionStreamCtor,
            gunzipFn: opts.gunzipFn,
            maxOutputLength: opts.maxOutputLength,
          });
          if (matchKey) cache.set(matchKey, decoded);
          return {
            ok: true,
            source: 'mmr1-binary',
            cacheHit: false,
            fallbackReason: '',
            deepDoc: hydrateDeepDocWithReplay(deepDoc, decoded),
            decodedReplay: decoded,
            adaptiveHz: Boolean(decoded.header?.adaptiveHz),
            roundCount: decoded.stats?.roundCount || decoded.rounds?.length || 0,
            frameCount: decoded.stats?.frameCount || 0,
          };
        }
      } catch (err) {
        const reason = String(err?.code || err?.message || 'MMR1_DECODE_ERROR');
        if (embeddedAvailable) {
          return {
            ok: true,
            source: 'legacy-json',
            cacheHit: false,
            fallbackReason: reason,
            deepDoc,
            decodedReplay: null,
            adaptiveHz: false,
            roundCount: Array.isArray(deepDoc?.rounds) ? deepDoc.rounds.length : 0,
            frameCount: 0,
          };
        }
        return {
          ok: false,
          source: 'unavailable',
          cacheHit: false,
          fallbackReason: reason,
          deepDoc,
          decodedReplay: null,
          adaptiveHz: false,
          roundCount: 0,
          frameCount: 0,
        };
      }
    }

    if (embeddedAvailable) {
      return {
        ok: true,
        source: 'legacy-json',
        cacheHit: false,
        fallbackReason: '',
        deepDoc,
        decodedReplay: null,
        adaptiveHz: false,
        roundCount: Array.isArray(deepDoc?.rounds) ? deepDoc.rounds.length : 0,
        frameCount: 0,
      };
    }

    return {
      ok: false,
      source: 'unavailable',
      cacheHit: false,
      fallbackReason: 'NO_REPLAY_DATA',
      deepDoc,
      decodedReplay: null,
      adaptiveHz: false,
      roundCount: 0,
      frameCount: 0,
    };
  }

  function createReplayEngine(deepDocOrRound, options = {}) {
    const opts = options && typeof options === 'object' ? options : {};
    const isFullDoc = Boolean(deepDocOrRound && Array.isArray(deepDocOrRound.rounds));
    const rounds = isFullDoc
      ? deepDocOrRound.rounds
      : (deepDocOrRound && typeof deepDocOrRound === 'object' ? [deepDocOrRound] : []);
    const mapName = String(
      opts.mapName ||
      (isFullDoc ? deepDocOrRound.coordinate_system?.map_name : '') ||
      ''
    );
    const quantization = Number.isFinite(Number(opts.quantization)) && Number(opts.quantization) > 0
      ? Number(opts.quantization)
      : (Number.isFinite(Number(isFullDoc ? deepDocOrRound.coordinate_system?.quantization_game_units : NaN)) &&
          Number(deepDocOrRound.coordinate_system.quantization_game_units) > 0
        ? Number(deepDocOrRound.coordinate_system.quantization_game_units)
        : DEFAULT_REPLAY_QUANTIZATION);
    const tickRate = Number.isFinite(Number(opts.tickRate)) && Number(opts.tickRate) > 0
      ? Number(opts.tickRate)
      : DEFAULT_REPLAY_TICK_RATE;

    const rafFn = typeof opts.requestAnimationFrameFn === 'function'
      ? opts.requestAnimationFrameFn
      : (typeof requestAnimationFrame === 'function' ? (cb) => requestAnimationFrame(cb) : null);
    const cafFn = typeof opts.cancelAnimationFrameFn === 'function'
      ? opts.cancelAnimationFrameFn
      : (typeof cancelAnimationFrame === 'function' ? (id) => cancelAnimationFrame(id) : null);
    const nowFn = typeof opts.nowFn === 'function'
      ? opts.nowFn
      : () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());

    const playerMetaById = new Map();
    if (isFullDoc && Array.isArray(deepDocOrRound.player_index)) {
      for (let i = 0; i < deepDocOrRound.player_index.length; i++) {
        const p = deepDocOrRound.player_index[i];
        if (!p || !p.player_id) continue;
        playerMetaById.set(String(p.player_id), {
          playerId: String(p.player_id),
          displayName: String(p.display_name || p.player_id),
          teamId: p.team_id ? String(p.team_id) : null,
        });
      }
    }

    let activeRound = null;
    let activeRoundNumber = null;
    let activePlayers = [];
    let activeUtility = [];
    let activeCombatBurst = { isAdaptive64Hz: false, ranges: [] };
    let activeWinProbData = { available: false, points: [] };
    let activeCriticalMoments = [];
    let autoPauseCritical = Boolean(opts.autoPauseCritical);
    let triggeredMomentIds = new Set();
    let activePausedMoment = null;
    const onCriticalPauseCb = typeof opts.onCriticalPause === 'function' ? opts.onCriticalPause : null;
    const overviewRoundsList = opts.overviewDoc && Array.isArray(opts.overviewDoc.rounds)
      ? opts.overviewDoc.rounds
      : [];
    const docAdaptiveHint = Boolean(
      isFullDoc && (
        deepDocOrRound.__replaySource?.adaptiveHz === true ||
        deepDocOrRound.replay_asset?.adaptive_hz === true
      )
    );
    let startTick = 0;
    let endTick = 0;
    let currentTick = 0;
    let speed = Number.isFinite(Number(opts.initialSpeed)) && Number(opts.initialSpeed) > 0
      ? Math.max(0.25, Math.min(8, Number(opts.initialSpeed)))
      : 1;
    let playing = false;
    let rafId = null;
    let lastTs = null;
    let destroyed = false;
    const onFrameCb = typeof opts.onFrame === 'function' ? opts.onFrame : null;

    function getRounds() {
      return rounds.map((r, idx) => {
        const snaps = Array.isArray(r?.snapshots_by_player) ? r.snapshots_by_player : [];
        const hasFrames = snaps.some((ps) => Array.isArray(ps?.rows) && ps.rows.length > 0);
        return {
          roundNumber: Number(r?.round_number || idx + 1),
          phase: String(r?.phase || 'regulation'),
          winnerSide: r?.outcome?.winner_side || null,
          hasReplayFrames: hasFrames,
        };
      });
    }

    function stopRaf() {
      if (rafId != null && cafFn) {
        cafFn(rafId);
      }
      rafId = null;
      lastTs = null;
    }

    function pause() {
      playing = false;
      stopRaf();
      return getState();
    }

    function loadRound(roundNumber) {
      pause();
      if (!rounds.length) {
        activeRound = null;
        activeRoundNumber = null;
        activePlayers = [];
        activeUtility = [];
        startTick = 0;
        endTick = 0;
        currentTick = 0;
        return getState();
      }
      let target = null;
      if (roundNumber != null) {
        const wanted = Number(roundNumber);
        target = rounds.find((r) => Number(r?.round_number) === wanted) || null;
      }
      if (!target) {
        target =
          rounds.find((r) => Array.isArray(r?.snapshots_by_player) && r.snapshots_by_player.some((ps) => Array.isArray(ps?.rows) && ps.rows.length > 0)) ||
          rounds.find((r) => r?.phase !== 'knife') ||
          rounds[0];
      }
      activeRound = target;
      activeRoundNumber = Number(target.round_number || 1);
      const sideByTeam = target.side_by_team && typeof target.side_by_team === 'object' ? target.side_by_team : {};

      const snaps = Array.isArray(target.snapshots_by_player) ? target.snapshots_by_player : [];
      activePlayers = snaps
        .filter((ps) => ps && ps.player_id && Array.isArray(ps.rows) && ps.rows.length > 0)
        .map((ps) => {
          const pid = String(ps.player_id);
          const meta = playerMetaById.get(pid) || { playerId: pid, displayName: pid, teamId: null };
          const sortedRows = ps.rows
            .filter((row) => Array.isArray(row) && row.length >= 12 && Number.isFinite(Number(row[0])))
            .slice()
            .sort((a, b) => Number(a[0]) - Number(b[0]));
          return {
            playerId: pid,
            displayName: meta.displayName,
            teamId: meta.teamId,
            side: meta.teamId ? (sideByTeam[meta.teamId] || null) : null,
            rows: sortedRows,
          };
        })
        .filter((p) => p.rows.length > 0);

      activeUtility = (Array.isArray(target.utility_throws) ? target.utility_throws : []).map((ut) => ({
        ...ut,
        points: Array.isArray(ut?.points) && ut.points.length
          ? ut.points
          : decodeTrajectoryToPoints(ut?.trajectory),
      }));

      let minT = Number.isFinite(Number(target.boundaries?.live_start_tick))
        ? Number(target.boundaries.live_start_tick)
        : Infinity;
      let maxT = Number.isFinite(Number(target.boundaries?.official_end_tick ?? target.boundaries?.end_tick))
        ? Number(target.boundaries.official_end_tick ?? target.boundaries.end_tick)
        : -Infinity;
      for (let i = 0; i < activePlayers.length; i++) {
        const rows = activePlayers[i].rows;
        const pMin = Number(rows[0][0]);
        const pMax = Number(rows[rows.length - 1][0]);
        if (pMin < minT) minT = pMin;
        if (pMax > maxT) maxT = pMax;
      }
      if (!Number.isFinite(minT)) minT = 0;
      if (!Number.isFinite(maxT) || maxT < minT) maxT = minT;
      startTick = minT;
      endTick = maxT;
      currentTick = startTick;
      activeCombatBurst = extractReplayCombatBurstRanges(target, startTick, endTick, { adaptiveHz: docAdaptiveHint });
      const matchedOvRound = overviewRoundsList.find((r) => Number(r?.round_number) === activeRoundNumber) || null;
      activeWinProbData = extractReplayWinProbSparkline(target, startTick, endTick, matchedOvRound);
      const cmBundle = extractReplayCriticalMomentsForRound(
        isFullDoc ? deepDocOrRound : null,
        activeRoundNumber,
        startTick,
        endTick,
        {
          overviewDoc: opts.overviewDoc || null,
          tickRate,
          focusPlayerId: opts.focusPlayerId || null,
          isFa: opts.locale === 'fa',
        }
      );
      activeCriticalMoments = cmBundle.moments;
      triggeredMomentIds = new Set();
      activePausedMoment = null;
      return getState();
    }

    function getState() {
      const span = Math.max(0, endTick - startTick);
      const elapsedTicks = Math.max(0, Math.min(span, currentTick - startTick));
      return {
        roundNumber: activeRoundNumber,
        currentTick: Math.round(currentTick * 100) / 100,
        startTick,
        endTick,
        tickRate,
        speed,
        playing,
        autoPauseCritical,
        activeCriticalMoment: activePausedMoment,
        criticalMomentsCount: activeCriticalMoments.length,
        durationSec: tickRate > 0 ? Math.round((span / tickRate) * 100) / 100 : 0,
        elapsedSec: tickRate > 0 ? Math.round((elapsedTicks / tickRate) * 100) / 100 : 0,
        progress: span > 0 ? Math.max(0, Math.min(1, elapsedTicks / span)) : 0,
        playerCount: activePlayers.length,
        hasReplayFrames: activePlayers.length > 0,
      };
    }

    function sampleFrame(tickOverride = null) {
      const tk = tickOverride != null && Number.isFinite(Number(tickOverride))
        ? Math.max(startTick, Math.min(endTick, Number(tickOverride)))
        : currentTick;
      const players = [];
      const roundEvents = Array.isArray(activeRound?.events) ? activeRound.events : [];
      const bombState = computeReplayBombState(roundEvents, tk, tickRate, mapName);
      let bombCarrierId = bombState.carrierId || null;
      const isBombLiveOnMap = bombState.status === 'planted' || bombState.status === 'defused' || bombState.status === 'exploded';

      for (let i = 0; i < activePlayers.length; i++) {
        const p = activePlayers[i];
        const interp = interpolatePlayerSnapshot(p.rows, tk, quantization);
        if (!interp) continue;
        const radarPos = mapName && interp.x != null && interp.y != null
          ? worldToRadarPoint(mapName, interp.x, interp.y, interp.z)
          : null;
        const holdsC4 = !isBombLiveOnMap && interp.alive === true && String(interp.activeWeapon || '').toLowerCase() === 'c4';
        const hasBomb = !isBombLiveOnMap && (holdsC4 || (interp.alive === true && bombCarrierId != null && String(bombCarrierId) === p.playerId));
        if (hasBomb && !bombCarrierId) bombCarrierId = p.playerId;
        players.push({
          playerId: p.playerId,
          displayName: p.displayName,
          teamId: p.teamId,
          side: p.side,
          ...interp,
          hasBomb,
          radarPos,
        });
      }
      const activeUtilityEffects = computeReplayActiveUtility(activeUtility, tk, tickRate, mapName, quantization);
      const tracers = computeReplayTracers(roundEvents, tk, tickRate, mapName, quantization);
      const killFeed = computeReplayKillFeed(roundEvents, tk, playerMetaById, REPLAY_EFFECT_TIMINGS.KILL_FEED_MAX_ITEMS);
      const span = Math.max(0, endTick - startTick);
      const elapsedTicks = Math.max(0, Math.min(span, tk - startTick));
      const progressVal = span > 0 ? Math.max(0, Math.min(1, elapsedTicks / span)) : 0;
      const isCombatBurst = isTickInCombatBurst(activeCombatBurst.ranges, tk);
      const winProb = activeWinProbData.available
        ? interpolateReplayWinProbAtRatio(activeWinProbData, progressVal)
        : null;
      return {
        roundNumber: activeRoundNumber,
        tick: Math.round(tk * 100) / 100,
        elapsedSec: tickRate > 0 ? Math.round((elapsedTicks / tickRate) * 100) / 100 : 0,
        durationSec: tickRate > 0 ? Math.round((span / tickRate) * 100) / 100 : 0,
        progress: progressVal,
        speed,
        playing,
        autoPauseCritical,
        activeCriticalMoment: activePausedMoment,
        criticalMomentsCount: activeCriticalMoments.length,
        hasReplayFrames: activePlayers.length > 0,
        adaptiveHz: Boolean(activeCombatBurst.isAdaptive64Hz),
        isCombatBurst,
        sampleHz: activeCombatBurst.isAdaptive64Hz && isCombatBurst ? 64 : null,
        winProb,
        bombCarrierId,
        bombState,
        players,
        utilityThrows: activeUtility,
        activeUtility: activeUtilityEffects,
        tracers,
        killFeed,
      };
    }

    function emitFrame() {
      if (onFrameCb && !destroyed) onFrameCb(sampleFrame());
    }

    function rearmMomentsAfterTick(tk) {
      for (let i = 0; i < activeCriticalMoments.length; i += 1) {
        const cm = activeCriticalMoments[i];
        if (cm.tick != null && cm.tick > tk + 1) {
          triggeredMomentIds.delete(cm.id);
        }
      }
    }

    function landOnCriticalMoment(moment) {
      if (!moment || moment.tick == null) return null;
      pause();
      currentTick = Math.max(startTick, Math.min(endTick, Number(moment.tick)));
      for (let i = 0; i < activeCriticalMoments.length; i += 1) {
        const cm = activeCriticalMoments[i];
        if (cm.tick != null && cm.tick <= currentTick + 1) {
          triggeredMomentIds.add(cm.id);
        } else {
          triggeredMomentIds.delete(cm.id);
        }
      }
      activePausedMoment = moment;
      emitFrame();
      return moment;
    }

    function tickLoop(ts) {
      if (!playing || destroyed) return;
      const now = Number.isFinite(Number(ts)) ? Number(ts) : nowFn();
      if (lastTs == null) {
        lastTs = now;
      } else {
        const rawDtSec = Math.max(0, (now - lastTs) / 1000);
        const dtSec = Math.min(REPLAY_MAX_FRAME_DT_SEC, rawDtSec);
        lastTs = now;
        const prevTick = currentTick;
        const nextTick = prevTick + dtSec * tickRate * speed;
        if (autoPauseCritical && activeCriticalMoments.length > 0) {
          let hitMoment = null;
          for (let i = 0; i < activeCriticalMoments.length; i += 1) {
            const cm = activeCriticalMoments[i];
            if (!cm || cm.tick == null || triggeredMomentIds.has(cm.id)) continue;
            if (cm.tick >= prevTick - 0.001 && cm.tick <= nextTick) {
              hitMoment = cm;
              break;
            }
          }
          if (hitMoment) {
            currentTick = Math.max(startTick, Math.min(endTick, Number(hitMoment.tick)));
            triggeredMomentIds.add(hitMoment.id);
            activePausedMoment = hitMoment;
            playing = false;
            stopRaf();
            const pausedFrame = sampleFrame();
            if (onCriticalPauseCb && !destroyed) onCriticalPauseCb(hitMoment, pausedFrame);
            if (onFrameCb && !destroyed) onFrameCb(pausedFrame);
            return;
          }
        }
        currentTick = nextTick;
        if (currentTick >= endTick) {
          currentTick = endTick;
          playing = false;
          stopRaf();
          emitFrame();
          return;
        }
      }
      emitFrame();
      if (playing && rafFn) {
        rafId = rafFn(tickLoop);
      }
    }

    function play() {
      if (destroyed || !activePlayers.length) return getState();
      if (currentTick >= endTick) {
        currentTick = startTick;
        triggeredMomentIds = new Set();
      }
      if (playing) return getState();
      activePausedMoment = null;
      playing = true;
      lastTs = nowFn();
      if (rafFn) {
        rafId = rafFn(tickLoop);
      }
      return getState();
    }

    function togglePlay() {
      return playing ? pause() : play();
    }

    function seekTick(tick) {
      if (!Number.isFinite(Number(tick))) return getState();
      currentTick = Math.max(startTick, Math.min(endTick, Number(tick)));
      activePausedMoment = null;
      rearmMomentsAfterTick(currentTick);
      emitFrame();
      return getState();
    }

    function seekProgress(ratio) {
      const r = Math.max(0, Math.min(1, Number(ratio) || 0));
      return seekTick(startTick + (endTick - startTick) * r);
    }

    function seekSeconds(sec) {
      const s = Number(sec);
      if (!Number.isFinite(s)) return getState();
      return seekTick(startTick + s * tickRate);
    }

    function stepTicks(delta) {
      return seekTick(currentTick + (Number(delta) || 0));
    }

    function stepSeconds(deltaSec) {
      return seekTick(currentTick + (Number(deltaSec) || 0) * tickRate);
    }

    function setSpeed(mult) {
      const n = Number(mult);
      if (Number.isFinite(n) && n > 0) {
        speed = Math.max(0.25, Math.min(8, n));
      }
      return speed;
    }

    function setAutoPauseCritical(enabled) {
      autoPauseCritical = Boolean(enabled);
      return autoPauseCritical;
    }

    function getAutoPauseCritical() {
      return autoPauseCritical;
    }

    function getCriticalMoments() {
      return activeCriticalMoments.slice();
    }

    function getActiveCriticalMoment() {
      return activePausedMoment;
    }

    function jumpToPrevCriticalMoment() {
      const prev = findAdjacentCriticalMoment(activeCriticalMoments, currentTick, 'prev', 8);
      return prev ? landOnCriticalMoment(prev) : null;
    }

    function jumpToNextCriticalMoment() {
      const next = findAdjacentCriticalMoment(activeCriticalMoments, currentTick, 'next', 8);
      return next ? landOnCriticalMoment(next) : null;
    }

    function jumpToCriticalMomentById(id) {
      const targetId = String(id || '').trim();
      if (!targetId) return null;
      const found = activeCriticalMoments.find((m) => m.id === targetId) || null;
      return found ? landOnCriticalMoment(found) : null;
    }

    function destroy() {
      destroyed = true;
      pause();
      activePlayers = [];
      activeUtility = [];
      activeCriticalMoments = [];
      activePausedMoment = null;
      triggeredMomentIds = new Set();
      activeRound = null;
    }

    loadRound(opts.roundNumber != null ? opts.roundNumber : null);

    return {
      getRounds,
      getState,
      loadRound,
      sampleFrame,
      play,
      pause,
      togglePlay,
      seekTick,
      seekProgress,
      seekSeconds,
      stepTicks,
      stepSeconds,
      setSpeed,
      setAutoPauseCritical,
      getAutoPauseCritical,
      getCriticalMoments,
      getActiveCriticalMoment,
      jumpToPrevCriticalMoment,
      jumpToNextCriticalMoment,
      jumpToCriticalMomentById,
      destroy,
    };
  }

  // =========================================================================
  // v4.0 Action 3.2.2 — Live 10-Player Replay Layer SVG Renderer
  // =========================================================================
  const REPLAY_TEAM_COLORS = Object.freeze({
    CT: Object.freeze({
      fill: '#38bdf8',
      stroke: '#e0f2fe',
      halo: 'rgba(7, 12, 17, 0.92)',
      fov: 'rgba(56, 189, 248, 0.24)',
      fovEdge: 'rgba(186, 230, 253, 0.52)',
      dead: '#38bdf8',
    }),
    T: Object.freeze({
      fill: '#f59e0b',
      stroke: '#fef3c7',
      halo: 'rgba(7, 12, 17, 0.92)',
      fov: 'rgba(245, 158, 11, 0.24)',
      fovEdge: 'rgba(253, 230, 138, 0.52)',
      dead: '#f59e0b',
    }),
    UNKNOWN: Object.freeze({
      fill: '#94a3b8',
      stroke: '#f1f5f9',
      halo: 'rgba(7, 12, 17, 0.92)',
      fov: 'rgba(148, 163, 184, 0.20)',
      fovEdge: 'rgba(226, 232, 240, 0.45)',
      dead: '#94a3b8',
    }),
  });

  const REPLAY_FOV_LENGTH_PX = 68;
  const REPLAY_FOV_HALF_ANGLE_DEG = 32;
  const REPLAY_PLAYER_RADIUS_PX = 13.5;
  const REPLAY_DIMMED_DECK_OPACITY = 0.26;

  const REPLAY_WEAPON_SHORT_MAP = Object.freeze({
    ak47: 'AK',
    m4a1: 'M4A4',
    m4a1_silencer: 'M4A1-S',
    awp: 'AWP',
    ssg08: 'SSG',
    aug: 'AUG',
    sg556: 'SG',
    famas: 'FAMAS',
    galilar: 'GALIL',
    fiveseven: '5-7',
    tec9: 'TEC9',
    cz75a: 'CZ',
    deagle: 'DEAG',
    revolver: 'R8',
    p250: 'P250',
    elite: 'DUAL',
    hkp2000: 'P2K',
    usp_silencer: 'USP-S',
    glock: 'GLK',
    mp9: 'MP9',
    mac10: 'MAC10',
    mp7: 'MP7',
    mp5sd: 'MP5',
    ump45: 'UMP',
    p90: 'P90',
    bizon: 'BIZON',
    xm1014: 'XM',
    nova: 'NOVA',
    mag7: 'MAG7',
    sawedoff: 'SAW',
    negev: 'NEGEV',
    m249: 'M249',
    taser: 'ZEUS',
    c4: 'C4',
    smokegrenade: 'SMK',
    flashbang: 'FLS',
    molotov: 'MOL',
    incgrenade: 'INC',
    hegrenade: 'HE',
    decoy: 'DEC',
  });

  function worldYawToRadarAngleRad(yawDeg) {
    if (yawDeg == null || yawDeg === '') return null;
    const n = Number(yawDeg);
    if (!Number.isFinite(n)) return null;
    // World +X = radar +X (right), World +Y = radar -Y (up) -> negate yaw
    const rad = (-n * Math.PI) / 180;
    return rad === 0 ? 0 : rad;
  }

  function formatReplayWeaponShort(weaponRaw) {
    if (weaponRaw == null) return '';
    const cleaned = String(weaponRaw).trim().toLowerCase().replace(/^weapon_/, '');
    if (!cleaned) return '';
    if (REPLAY_WEAPON_SHORT_MAP[cleaned]) return REPLAY_WEAPON_SHORT_MAP[cleaned];
    if (cleaned.includes('knife') || cleaned.includes('bayonet') || cleaned.includes('karambit')) return 'KNIFE';
    return cleaned.slice(0, 6).toUpperCase();
  }

  function resolveReplayPlayerLevelOpacity(playerLevel, levelFilter = 'all', isMultiLevel = false) {
    if (!isMultiLevel || (levelFilter !== 'upper' && levelFilter !== 'lower')) return 1;
    const normLevel = playerLevel === 'upper' || playerLevel === 'lower' ? playerLevel : null;
    if (!normLevel) return 0.85;
    return normLevel === levelFilter ? 1 : REPLAY_DIMMED_DECK_OPACITY;
  }

  function resolveReplayHpColor(hp) {
    const n = Number(hp);
    if (!Number.isFinite(n)) return '#94a3b8';
    if (n >= 60) return '#4ade80';
    if (n >= 30) return '#facc15';
    return '#f87171';
  }

  function buildReplayFovConePath(cx, cy, yawDeg, lengthPx = REPLAY_FOV_LENGTH_PX, halfAngleDeg = REPLAY_FOV_HALF_ANGLE_DEG) {
    const nx = toFinite(cx);
    const ny = toFinite(cy);
    const centerRad = worldYawToRadarAngleRad(yawDeg);
    if (nx === null || ny === null || centerRad === null) return '';
    const r = Math.max(18, Math.min(180, Number(lengthPx) || REPLAY_FOV_LENGTH_PX));
    const halfRad = (Math.max(8, Math.min(80, Number(halfAngleDeg) || REPLAY_FOV_HALF_ANGLE_DEG)) * Math.PI) / 180;
    const a1 = centerRad - halfRad;
    const a2 = centerRad + halfRad;
    const x1 = nx + Math.cos(a1) * r;
    const y1 = ny + Math.sin(a1) * r;
    const x2 = nx + Math.cos(a2) * r;
    const y2 = ny + Math.sin(a2) * r;
    return `M ${nx.toFixed(1)} ${ny.toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z`;
  }

  function resolveReplayPlayerShortLabel(player) {
    const raw = String(player?.displayName || player?.name || player?.playerId || '').trim();
    if (!raw) return '?';
    const cleaned = raw.replace(/^steam:/i, '');
    return cleaned.length > 10 ? `${cleaned.slice(0, 9)}…` : cleaned;
  }

  function resolveReplayPlayerBadgeChar(player, idx) {
    const raw = String(player?.displayName || player?.name || '').trim();
    if (raw) {
      const m = raw.match(/[A-Za-z0-9\u0600-\u06FF]/);
      if (m) return m[0].toUpperCase();
    }
    return String(((idx || 0) % 10) + 1);
  }

  function normalizeReplaySideKey(rawSide) {
    const s = String(rawSide || '').trim().toUpperCase();
    if (s === 'CT' || s === 'COUNTERTERRORIST' || s === 'COUNTER-TERRORIST') return 'CT';
    if (s === 'T' || s === 'TERRORIST') return 'T';
    return 'UNKNOWN';
  }

  function renderReplayPlayersSvg(frameOrPlayers, opts = {}) {
    const list = Array.isArray(frameOrPlayers)
      ? frameOrPlayers
      : (Array.isArray(frameOrPlayers?.players) ? frameOrPlayers.players : []);
    if (!list.length) return '';

    const options = opts && typeof opts === 'object' ? opts : {};
    const mapKey = options.mapKey ? normalizeMapKey(options.mapKey) : null;
    const isMultiLevel = Boolean(options.isMultiLevel ?? (mapKey && MAP_DISPLAY_INFO[mapKey]?.multiLevel));
    const levelFilter = isMultiLevel && (options.levelFilter === 'upper' || options.levelFilter === 'lower')
      ? options.levelFilter
      : 'all';
    const explicitBombCarrier = options.bombCarrierId != null
      ? String(options.bombCarrierId)
      : (!Array.isArray(frameOrPlayers) && frameOrPlayers?.bombCarrierId != null ? String(frameOrPlayers.bombCarrierId) : null);
    const focusPlayerId = options.focusPlayerId != null ? String(options.focusPlayerId) : null;
    const showFov = options.showFov !== false;
    const showHp = options.showHp !== false;
    const showWeapons = options.showWeapons !== false;
    const showNames = options.showNames !== false;
    const isFa = Boolean(options.isFa);

    const deadMarkup = [];
    const focusedDeadMarkup = [];
    const aliveMarkup = [];
    const focusedAliveMarkup = [];

    for (let i = 0; i < list.length; i += 1) {
      const p = list[i];
      if (!p || typeof p !== 'object') continue;
      let rx = toFinite(p.radarPos?.radar_x ?? p.radar_x);
      let ry = toFinite(p.radarPos?.radar_y ?? p.radar_y);
      let lvl = p.radarPos?.level || p.level || null;
      if ((rx === null || ry === null) && mapKey && p.x != null && p.y != null) {
        const mapped = worldToRadarPoint(mapKey, p.x, p.y, p.z ?? null);
        if (mapped) {
          rx = mapped.radar_x;
          ry = mapped.radar_y;
          if (!lvl && mapped.level) lvl = mapped.level;
        }
      }
      if (rx === null || ry === null) continue;
      rx = Math.max(0, Math.min(RADAR_CANVAS_SIZE, rx));
      ry = Math.max(0, Math.min(RADAR_CANVAS_SIZE, ry));

      const sideKey = normalizeReplaySideKey(p.side);
      const colors = REPLAY_TEAM_COLORS[sideKey] || REPLAY_TEAM_COLORS.UNKNOWN;
      const pid = String(p.playerId || p.player_id || `p${i}`);
      const shortName = resolveReplayPlayerShortLabel(p);
      const badgeChar = resolveReplayPlayerBadgeChar(p, i);
      const opacity = resolveReplayPlayerLevelOpacity(lvl, levelFilter, isMultiLevel);
      const isDimmed = opacity < 0.99;
      const isFocused = focusPlayerId != null && isReplayPlayerMatch(p, focusPlayerId, pid);
      const alive = p.alive !== false;
      const deckAttr = lvl === 'upper' || lvl === 'lower' ? ` data-replay-level="${lvl}"` : '';
      const opAttr = opacity < 1 ? ` opacity="${opacity.toFixed(2)}" data-replay-dimmed="${isDimmed ? '1' : '0'}"` : '';
      const focusAttr = isFocused ? ' data-replay-focused="1"' : '';

      if (!alive) {
        const deadTitle = `${shortName} (${sideKey}) — ${isFa ? 'کشته‌شده' : 'Eliminated'}${lvl ? ` · ${lvl}` : ''}`;
        const deadArm = 6.5;
        const deadFocusRingSvg = isFocused
          ? `<circle class="cs2-replay-focus-ring is-dead" cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="15.5" fill="none" stroke="#c8f36b" stroke-width="2.4" stroke-dasharray="5 3" style="pointer-events:none"></circle>`
          : '';
        const deadFocusNameSvg = isFocused && showNames
          ? `<text class="cs2-replay-player-name is-focused" x="${rx.toFixed(1)}" y="${(ry + 25).toFixed(1)}" text-anchor="middle" direction="ltr" unicode-bidi="isolate" font-size="9.5" font-weight="800" fill="#c8f36b" stroke="rgba(7, 12, 17, 0.94)" stroke-width="3" stroke-linejoin="round" paint-order="stroke fill" style="pointer-events:none">${escHtml(shortName)}</text>`
          : '';
        const deadCircleFill = isFocused ? 'rgba(180, 247, 30, 0.24)' : 'rgba(7, 12, 17, 0.56)';
        const deadStroke = isFocused ? '#b4f71e' : colors.dead;
        const deadSvg = `<g class="cs2-replay-player is-dead is-${sideKey.toLowerCase()}${isFocused ? ' is-focused' : ''}" data-replay-player-id="${escHtml(pid)}" data-replay-side="${sideKey}" data-replay-alive="0"${focusAttr} data-replay-opacity="${opacity.toFixed(2)}"${deckAttr}${opAttr} style="pointer-events:auto">
          <title>${escHtml(deadTitle)}</title>
          ${deadFocusRingSvg}
          <circle cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="10.5" fill="${deadCircleFill}" stroke="${deadStroke}" stroke-width="${isFocused ? '2' : '1.6'}" stroke-dasharray="3 2"></circle>
          <line x1="${(rx - deadArm).toFixed(1)}" y1="${(ry - deadArm).toFixed(1)}" x2="${(rx + deadArm).toFixed(1)}" y2="${(ry + deadArm).toFixed(1)}" stroke="${deadStroke}" stroke-width="3" stroke-linecap="round"></line>
          <line x1="${(rx + deadArm).toFixed(1)}" y1="${(ry - deadArm).toFixed(1)}" x2="${(rx - deadArm).toFixed(1)}" y2="${(ry + deadArm).toFixed(1)}" stroke="${deadStroke}" stroke-width="3" stroke-linecap="round"></line>
          ${deadFocusNameSvg}
        </g>`;
        if (isFocused) focusedDeadMarkup.push(deadSvg);
        else deadMarkup.push(deadSvg);
        continue;
      }

      const rawWeapon = p.activeWeapon ?? p.active_weapon ?? null;
      const weaponTag = showWeapons ? formatReplayWeaponShort(rawWeapon) : '';
      const hasBomb = Boolean(
        p.hasBomb === true ||
        p.carryingBomb === true ||
        String(rawWeapon || '').trim().toLowerCase().replace(/^weapon_/, '') === 'c4' ||
        (explicitBombCarrier != null && isReplayPlayerMatch(p, explicitBombCarrier, pid))
      );
      const hpRaw = p.health != null && Number.isFinite(Number(p.health))
        ? Math.max(0, Math.min(100, Math.round(Number(p.health))))
        : null;
      const fovPath = showFov ? buildReplayFovConePath(rx, ry, p.yaw, REPLAY_FOV_LENGTH_PX, REPLAY_FOV_HALF_ANGLE_DEG) : '';

      const titleParts = [`${shortName} (${sideKey})`];
      if (hpRaw !== null) titleParts.push(`${hpRaw} HP`);
      if (weaponTag) titleParts.push(weaponTag);
      if (hasBomb) titleParts.push('C4');
      if (lvl) titleParts.push(lvl);

      const fovSvg = fovPath
        ? `<path class="cs2-replay-fov" d="${fovPath}" fill="${colors.fov}" stroke="${colors.fovEdge}" stroke-width="1" style="pointer-events:none"></path>`
        : '';

      const focusRingSvg = isFocused
        ? `<circle class="cs2-replay-focus-ring" cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="${(REPLAY_PLAYER_RADIUS_PX + 5.5).toFixed(1)}" fill="none" stroke="#c8f36b" stroke-width="2.6" stroke-dasharray="5 3" style="pointer-events:none"></circle>`
        : '';

      // Mini HP bar below player dot (omitted when health is null per Zero-Hallucination rule)
      let hpBarSvg = '';
      if (showHp && hpRaw !== null) {
        const bw = 28;
        const bh = 4.2;
        const bx = rx - bw / 2;
        const by = ry + REPLAY_PLAYER_RADIUS_PX + 3.2;
        const fillW = Math.max(0, (hpRaw / 100) * (bw - 1.6));
        const hpColor = resolveReplayHpColor(hpRaw);
        hpBarSvg = `<g class="cs2-replay-hp-bar" style="pointer-events:none">
          <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw}" height="${bh}" rx="2" fill="rgba(7, 12, 17, 0.92)" stroke="rgba(226, 232, 240, 0.3)" stroke-width="0.7"></rect>
          <rect x="${(bx + 0.8).toFixed(1)}" y="${(by + 0.8).toFixed(1)}" width="${fillW.toFixed(1)}" height="${(bh - 1.6).toFixed(1)}" rx="1.2" fill="${hpColor}"></rect>
        </g>`;
      }

      // Bomb carrier C4 icon badge on top-right corner of player circle
      const bombBadgeSvg = hasBomb
        ? `<g class="cs2-replay-bomb-badge" transform="translate(${(rx + 10.5).toFixed(1)}, ${(ry - 10.5).toFixed(1)})" style="pointer-events:none">
            <rect x="-8" y="-6.5" width="16" height="13" rx="3" fill="#dc2626" stroke="#fef08a" stroke-width="1.4"></rect>
            <text x="0" y="3.2" text-anchor="middle" direction="ltr" font-size="7.5" font-weight="900" fill="#fef9c3">C4</text>
          </g>`
        : '';

      // Short weapon micro-badge (only when weapon is known)
      let weaponSvg = '';
      if (weaponTag) {
        const wy = ry - REPLAY_PLAYER_RADIUS_PX - 5;
        const wWidth = Math.max(24, weaponTag.length * 6.2 + 8);
        weaponSvg = `<g class="cs2-replay-weapon-badge" style="pointer-events:none">
          <rect x="${(rx - wWidth / 2).toFixed(1)}" y="${(wy - 9.5).toFixed(1)}" width="${wWidth.toFixed(1)}" height="12" rx="3" fill="rgba(7, 12, 17, 0.86)" stroke="rgba(148, 163, 184, 0.42)" stroke-width="0.8"></rect>
          <text x="${rx.toFixed(1)}" y="${(wy - 0.5).toFixed(1)}" text-anchor="middle" direction="ltr" unicode-bidi="isolate" font-size="8.2" font-weight="800" fill="#e2e8f0">${escHtml(weaponTag)}</text>
        </g>`;
      }

      const nameSvg = showNames
        ? `<text class="cs2-replay-player-name${isFocused ? ' is-focused' : ''}" x="${rx.toFixed(1)}" y="${(ry + REPLAY_PLAYER_RADIUS_PX + (showHp && hpRaw !== null ? 17.5 : 13)).toFixed(1)}" text-anchor="middle" direction="ltr" unicode-bidi="isolate" font-size="9.5" font-weight="${isFocused ? '800' : '700'}" fill="${isFocused ? '#c8f36b' : '#f8fafc'}" stroke="rgba(7, 12, 17, 0.94)" stroke-width="3" stroke-linejoin="round" paint-order="stroke fill" style="pointer-events:none">${escHtml(shortName)}</text>`
        : '';

      const playerRadius = isFocused ? REPLAY_PLAYER_RADIUS_PX + 1.0 : REPLAY_PLAYER_RADIUS_PX;
      const bodyFill = isFocused ? '#b4f71e' : colors.fill;
      const bodyStroke = isFocused ? '#ffffff' : colors.stroke;
      const bodyStrokeWidth = isFocused ? '2.6' : '2';
      const focusGlowSvg = isFocused
        ? `<circle class="cs2-replay-focus-glow" cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="${(playerRadius + 7.5).toFixed(1)}" fill="rgba(180, 247, 30, 0.24)" style="pointer-events:none"></circle>`
        : '';

      const aliveSvg = `<g class="cs2-replay-player is-alive is-${sideKey.toLowerCase()}${isFocused ? ' is-focused' : ''}" data-replay-player-id="${escHtml(pid)}" data-replay-side="${sideKey}" data-replay-alive="1"${focusAttr} data-replay-has-bomb="${hasBomb ? '1' : '0'}" data-replay-opacity="${opacity.toFixed(2)}"${deckAttr}${opAttr} style="pointer-events:auto">
        <title>${escHtml(titleParts.join(' · '))}</title>
        ${fovSvg}
        ${focusGlowSvg}
        ${focusRingSvg}
        <circle cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="${(playerRadius + 2.2).toFixed(1)}" fill="${colors.halo}"></circle>
        <circle cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="${playerRadius.toFixed(1)}" fill="${bodyFill}" stroke="${bodyStroke}" stroke-width="${bodyStrokeWidth}"></circle>
        <text x="${rx.toFixed(1)}" y="${(ry + 4).toFixed(1)}" text-anchor="middle" direction="ltr" unicode-bidi="isolate" font-size="11.5" font-weight="900" fill="#071019" style="pointer-events:none">${escHtml(badgeChar)}</text>
        ${bombBadgeSvg}
        ${hpBarSvg}
        ${weaponSvg}
        ${nameSvg}
      </g>`;
      if (isFocused) focusedAliveMarkup.push(aliveSvg);
      else aliveMarkup.push(aliveSvg);
    }

    return `${deadMarkup.join('')}${focusedDeadMarkup.join('')}${aliveMarkup.join('')}${focusedAliveMarkup.join('')}`;
  }

  // =========================================================================
  // v4.0 Action 3.2.3 — Live Utility Effects, Tracers, Kill Feed & 40s C4
  // =========================================================================
  const REPLAY_EFFECT_TIMINGS = Object.freeze({
    BOMB_TIMER_SEC: 40,
    SMOKE_DURATION_SEC: 18,
    SMOKE_FADE_SEC: 2,
    MOLOTOV_DURATION_SEC: 7,
    MOLOTOV_FADE_SEC: 1.2,
    FLASH_WAVE_SEC: 1.2,
    HE_WAVE_SEC: 0.9,
    TRACER_DURATION_SEC: 0.45,
    KILL_FEED_MAX_ITEMS: 4,
  });

  function resolveReplayEventRadarPos(mapKey, radarPos, worldPos, qUnits = DEFAULT_REPLAY_QUANTIZATION) {
    return readEventRadarPos(mapKey, radarPos, worldPos, qUnits);
  }

  function interpolateTrajectoryPointAtTick(points, currentTick) {
    if (!Array.isArray(points) || !points.length) return null;
    if (points.length === 1) return { current: points[0], trail: [points[0]] };
    const tk = Number(currentTick);
    if (!Number.isFinite(tk) || tk <= Number(points[0].tick)) {
      return { current: points[0], trail: [points[0]] };
    }
    const last = points[points.length - 1];
    if (tk >= Number(last.tick)) {
      return { current: last, trail: points.slice() };
    }
    const trail = [points[0]];
    for (let i = 1; i < points.length; i += 1) {
      const p0 = points[i - 1];
      const p1 = points[i];
      const t0 = Number(p0.tick);
      const t1 = Number(p1.tick);
      if (tk >= t1) {
        trail.push(p1);
        continue;
      }
      const span = t1 - t0;
      const alpha = span > 0 ? Math.max(0, Math.min(1, (tk - t0) / span)) : 0;
      const cur = {
        tick: tk,
        x: p0.x + (p1.x - p0.x) * alpha,
        y: p0.y + (p1.y - p0.y) * alpha,
        z: (p0.z != null && p1.z != null) ? (p0.z + (p1.z - p0.z) * alpha) : (p0.z ?? p1.z ?? null),
      };
      trail.push(cur);
      return { current: cur, trail };
    }
    return { current: last, trail };
  }

  function computeReplayActiveUtility(utilityThrows, currentTick, tickRate = DEFAULT_REPLAY_TICK_RATE, mapName = '', qUnits = DEFAULT_REPLAY_QUANTIZATION) {
    const list = Array.isArray(utilityThrows) ? utilityThrows : [];
    if (!list.length) return [];
    const tk = Number(currentTick);
    const rate = Number.isFinite(Number(tickRate)) && Number(tickRate) > 0 ? Number(tickRate) : DEFAULT_REPLAY_TICK_RATE;
    if (!Number.isFinite(tk)) return [];
    const mapKey = mapName ? normalizeMapKey(mapName) : null;

    const out = [];
    for (let i = 0; i < list.length; i += 1) {
      const ut = list[i];
      if (!ut || typeof ut !== 'object') continue;
      const subtype = normalizeUtilitySubtype(ut.utility_type || ut.grenade_type || ut.type);
      const pts = Array.isArray(ut.points) && ut.points.length
        ? ut.points
        : decodeTrajectoryToPoints(ut.trajectory);
      const throwTick = Number.isFinite(Number(ut.throw_tick))
        ? Number(ut.throw_tick)
        : (pts.length ? Number(pts[0].tick) : NaN);
      const detonateTick = Number.isFinite(Number(ut.detonate_tick))
        ? Number(ut.detonate_tick)
        : (pts.length > 1 ? Number(pts[pts.length - 1].tick) : NaN);

      const startPos = resolveReplayEventRadarPos(mapKey, ut.start_radar_position, ut.start_position || (pts[0] || null), qUnits);
      const endPos = resolveReplayEventRadarPos(mapKey, ut.end_radar_position, ut.end_position || (pts.length ? pts[pts.length - 1] : null), qUnits);

      // Phase 1: In-flight grenade along trajectory
      if (Number.isFinite(throwTick) && Number.isFinite(detonateTick) && detonateTick > throwTick && tk >= throwTick && tk < detonateTick) {
        let trailRadar = [];
        let headRadar = null;
        if (pts.length >= 2 && mapKey) {
          const interp = interpolateTrajectoryPointAtTick(pts, tk);
          if (interp) {
            for (let j = 0; j < interp.trail.length; j += 1) {
              const rp = worldToRadarPoint(mapKey, interp.trail[j].x, interp.trail[j].y, interp.trail[j].z);
              if (rp) trailRadar.push(rp);
            }
            headRadar = worldToRadarPoint(mapKey, interp.current.x, interp.current.y, interp.current.z);
          }
        } else if (startPos && endPos) {
          const alpha = Math.max(0, Math.min(1, (tk - throwTick) / (detonateTick - throwTick)));
          headRadar = {
            radar_x: startPos.radar_x + (endPos.radar_x - startPos.radar_x) * alpha,
            radar_y: startPos.radar_y + (endPos.radar_y - startPos.radar_y) * alpha,
            level: alpha < 0.5 ? startPos.level : endPos.level,
          };
          trailRadar = [startPos, headRadar];
        }
        if (headRadar) {
          out.push({
            throwId: ut.throw_id || `u${i}`,
            subtype,
            state: 'in_flight',
            progress: (tk - throwTick) / (detonateTick - throwTick),
            opacity: 1,
            radarPos: headRadar,
            trail: trailRadar,
            level: headRadar.level || null,
          });
        }
        continue;
      }

      // Phase 2: Post-detonation active area effects
      if (!Number.isFinite(detonateTick) || tk < detonateTick || !endPos) continue;
      const ageSec = (tk - detonateTick) / rate;

      if (subtype === 'smokegrenade') {
        const customDur = Number(ut.duration_sec);
        const durSec = Number.isFinite(customDur) && customDur >= 15 && customDur <= 22
          ? customDur
          : REPLAY_EFFECT_TIMINGS.SMOKE_DURATION_SEC;
        if (ageSec < durSec) {
          const remainingSec = durSec - ageSec;
          const fadeRatio = remainingSec < REPLAY_EFFECT_TIMINGS.SMOKE_FADE_SEC
            ? Math.max(0, remainingSec / REPLAY_EFFECT_TIMINGS.SMOKE_FADE_SEC)
            : 1;
          out.push({
            throwId: ut.throw_id || `u${i}`,
            subtype,
            state: 'active_smoke',
            ageSec: Math.round(ageSec * 100) / 100,
            remainingSec: Math.round(remainingSec * 100) / 100,
            durationSec: durSec,
            fadeRatio: Math.round(fadeRatio * 1000) / 1000,
            opacity: Math.round(fadeRatio * 0.72 * 1000) / 1000,
            radarPos: endPos,
            level: endPos.level || null,
          });
        }
      } else if (subtype === 'molotov_inc') {
        const customDur = Number(ut.duration_sec);
        const durSec = Number.isFinite(customDur) && customDur >= 5 && customDur <= 9
          ? customDur
          : REPLAY_EFFECT_TIMINGS.MOLOTOV_DURATION_SEC;
        if (ageSec < durSec) {
          const remainingSec = durSec - ageSec;
          const fadeRatio = remainingSec < REPLAY_EFFECT_TIMINGS.MOLOTOV_FADE_SEC
            ? Math.max(0, remainingSec / REPLAY_EFFECT_TIMINGS.MOLOTOV_FADE_SEC)
            : 1;
          const pulse = 0.84 + 0.16 * Math.sin(ageSec * 12);
          out.push({
            throwId: ut.throw_id || `u${i}`,
            subtype,
            state: 'active_fire',
            ageSec: Math.round(ageSec * 100) / 100,
            remainingSec: Math.round(remainingSec * 100) / 100,
            durationSec: durSec,
            fadeRatio: Math.round(fadeRatio * 1000) / 1000,
            opacity: Math.round(fadeRatio * pulse * 0.72 * 1000) / 1000,
            radarPos: endPos,
            level: endPos.level || null,
          });
        }
      } else if (subtype === 'flashbang') {
        const durSec = REPLAY_EFFECT_TIMINGS.FLASH_WAVE_SEC;
        if (ageSec < durSec) {
          const progress = Math.max(0, Math.min(1, ageSec / durSec));
          out.push({
            throwId: ut.throw_id || `u${i}`,
            subtype,
            state: 'flash_wave',
            ageSec: Math.round(ageSec * 100) / 100,
            remainingSec: Math.round((durSec - ageSec) * 100) / 100,
            progress: Math.round(progress * 1000) / 1000,
            opacity: Math.round((1 - progress) * 0.92 * 1000) / 1000,
            radarPos: endPos,
            level: endPos.level || null,
          });
        }
      } else if (subtype === 'hegrenade') {
        const durSec = REPLAY_EFFECT_TIMINGS.HE_WAVE_SEC;
        if (ageSec < durSec) {
          const progress = Math.max(0, Math.min(1, ageSec / durSec));
          out.push({
            throwId: ut.throw_id || `u${i}`,
            subtype,
            state: 'he_wave',
            ageSec: Math.round(ageSec * 100) / 100,
            remainingSec: Math.round((durSec - ageSec) * 100) / 100,
            progress: Math.round(progress * 1000) / 1000,
            opacity: Math.round((1 - progress) * 0.88 * 1000) / 1000,
            radarPos: endPos,
            level: endPos.level || null,
          });
        }
      }
    }
    return out;
  }

  function computeReplayTracers(events, currentTick, tickRate = DEFAULT_REPLAY_TICK_RATE, mapName = '', qUnits = DEFAULT_REPLAY_QUANTIZATION) {
    const list = Array.isArray(events) ? events : [];
    if (!list.length) return [];
    const tk = Number(currentTick);
    const rate = Number.isFinite(Number(tickRate)) && Number(tickRate) > 0 ? Number(tickRate) : DEFAULT_REPLAY_TICK_RATE;
    if (!Number.isFinite(tk)) return [];
    const mapKey = mapName ? normalizeMapKey(mapName) : null;
    const windowTicks = REPLAY_EFFECT_TIMINGS.TRACER_DURATION_SEC * rate;

    const out = [];
    for (let i = 0; i < list.length; i += 1) {
      const ev = list[i];
      if (!ev || typeof ev !== 'object') continue;
      const evType = String(ev.type || ev.event_type || '').toLowerCase();
      if (evType !== 'kill' && evType !== 'shot') continue;
      const evTick = Number(ev.tick);
      if (!Number.isFinite(evTick) || evTick > tk || tk - evTick > windowTicks) continue;
      const fromPos = resolveReplayEventRadarPos(mapKey, ev.radar_position, ev.position, qUnits);
      const toPos = resolveReplayEventRadarPos(mapKey, ev.target_radar_position, ev.target_position, qUnits);
      if (!fromPos || !toPos) continue;
      const ageSec = (tk - evTick) / rate;
      const opacity = Math.max(0, Math.min(1, 1 - ageSec / REPLAY_EFFECT_TIMINGS.TRACER_DURATION_SEC));
      out.push({
        tick: evTick,
        isKill: evType === 'kill',
        headshot: Boolean(ev.headshot || ev.is_headshot || ev.data?.headshot),
        side: normalizeReplaySideKey(ev.actor_side || ev.side),
        from: fromPos,
        to: toPos,
        opacity: Math.round(opacity * 1000) / 1000,
        level: fromPos.level || toPos.level || null,
      });
    }
    return out;
  }

  function computeReplayKillFeed(events, currentTick, playerMetaById = null, maxItems = REPLAY_EFFECT_TIMINGS.KILL_FEED_MAX_ITEMS) {
    const list = Array.isArray(events) ? events : [];
    const tk = Number(currentTick);
    if (!list.length || !Number.isFinite(tk)) return [];
    const cap = Math.max(1, Math.min(8, Number(maxItems) || REPLAY_EFFECT_TIMINGS.KILL_FEED_MAX_ITEMS));
    const lookupName = (id, fallback) => {
      if (fallback && String(fallback).trim()) return String(fallback).trim();
      if (id != null && playerMetaById && typeof playerMetaById.get === 'function') {
        const meta = playerMetaById.get(String(id));
        if (meta?.displayName) return String(meta.displayName);
      }
      return id != null ? String(id).replace(/^steam:/i, '') : '?';
    };

    const kills = [];
    for (let i = 0; i < list.length; i += 1) {
      const ev = list[i];
      if (!ev || String(ev.type || ev.event_type || '').toLowerCase() !== 'kill') continue;
      const evTick = Number(ev.tick);
      if (!Number.isFinite(evTick) || evTick > tk) continue;
      const killerId = ev.actor_id || ev.killer_id || ev.actor_player_id || null;
      const victimId = (Array.isArray(ev.target_ids) && ev.target_ids[0]) || ev.victim_id || ev.target_player_id || null;
      kills.push({
        tick: evTick,
        attackerName: lookupName(killerId, ev.actor_name || ev.killer_name),
        victimName: lookupName(victimId, ev.victim_name || ev.target_name),
        attackerSide: normalizeReplaySideKey(ev.actor_side || ev.side),
        victimSide: normalizeReplaySideKey(ev.target_side || ev.victim_side),
        weapon: formatReplayWeaponShort(ev.weapon_id || ev.weapon || ev.data?.weapon) || '',
        headshot: Boolean(ev.headshot || ev.is_headshot || ev.data?.headshot),
        isTrade: Boolean(ev.is_trade || ev.trade || ev.data?.is_trade),
      });
    }
    kills.sort((a, b) => b.tick - a.tick);
    return kills.slice(0, cap);
  }

  function computeReplayBombState(events, currentTick, tickRate = DEFAULT_REPLAY_TICK_RATE, mapName = '', qUnits = DEFAULT_REPLAY_QUANTIZATION) {
    const list = Array.isArray(events) ? events : [];
    const tk = Number(currentTick);
    const rate = Number.isFinite(Number(tickRate)) && Number(tickRate) > 0 ? Number(tickRate) : DEFAULT_REPLAY_TICK_RATE;
    const mapKey = mapName ? normalizeMapKey(mapName) : null;
    const state = {
      status: 'idle',
      carrierId: null,
      plantTick: null,
      remainingSec: null,
      durationSec: REPLAY_EFFECT_TIMINGS.BOMB_TIMER_SEC,
      progress: 0,
      bombsite: null,
      radarPos: null,
      urgent: false,
      critical: false,
    };
    if (!list.length || !Number.isFinite(tk)) return state;

    const bombEvents = [];
    for (let i = 0; i < list.length; i += 1) {
      const ev = list[i];
      if (!ev || String(ev.type || ev.event_type || '').toLowerCase() !== 'bomb') continue;
      const evTick = Number(ev.tick);
      if (Number.isFinite(evTick) && evTick > tk) continue;
      bombEvents.push({ ev, tick: Number.isFinite(evTick) ? evTick : 0 });
    }
    bombEvents.sort((a, b) => a.tick - b.tick);

    for (let i = 0; i < bombEvents.length; i += 1) {
      const { ev, tick: evTick } = bombEvents[i];
      const act = String(ev.data?.event || ev.bomb_action || ev.action || '').toLowerCase();
      if (act === 'pickup' || act === 'picked_up' || act === 'bomb_pickup') {
        state.status = 'carried';
        state.carrierId = ev.actor_id || ev.player_id || state.carrierId;
        state.radarPos = null;
      } else if (act === 'dropped' || act === 'drop' || act === 'bomb_dropped') {
        state.status = 'dropped';
        state.carrierId = null;
        state.radarPos = resolveReplayEventRadarPos(mapKey, ev.radar_position, ev.position, qUnits) || state.radarPos;
      } else if (act === 'planted' || act === 'plant' || act === 'bomb_planted') {
        state.status = 'planted';
        state.carrierId = null;
        state.plantTick = evTick;
        state.bombsite = ev.data?.bombsite || ev.bombsite || state.bombsite;
        state.radarPos = resolveReplayEventRadarPos(mapKey, ev.radar_position, ev.position, qUnits) || state.radarPos;
      } else if (act === 'defused' || act === 'defuse' || act === 'bomb_defused') {
        state.status = 'defused';
        state.carrierId = null;
        if (state.plantTick != null) {
          const elapsed = Math.max(0, (evTick - state.plantTick) / rate);
          state.remainingSec = Math.round(Math.max(0, REPLAY_EFFECT_TIMINGS.BOMB_TIMER_SEC - elapsed) * 10) / 10;
          state.progress = Math.min(1, elapsed / REPLAY_EFFECT_TIMINGS.BOMB_TIMER_SEC);
        }
      } else if (act === 'exploded' || act === 'explode' || act === 'detonated' || act === 'bomb_exploded') {
        state.status = 'exploded';
        state.carrierId = null;
        state.remainingSec = 0;
        state.progress = 1;
      }
    }

    if (state.status === 'planted' && state.plantTick != null) {
      const elapsedSec = Math.max(0, (tk - state.plantTick) / rate);
      const rem = Math.max(0, REPLAY_EFFECT_TIMINGS.BOMB_TIMER_SEC - elapsedSec);
      state.remainingSec = Math.round(rem * 10) / 10;
      state.progress = Math.round(Math.min(1, elapsedSec / REPLAY_EFFECT_TIMINGS.BOMB_TIMER_SEC) * 1000) / 1000;
      if (rem <= 0) {
        state.status = 'exploded';
        state.remainingSec = 0;
        state.progress = 1;
      } else {
        state.urgent = rem <= 10;
        state.critical = rem <= 5;
      }
    }
    return state;
  }

  function renderReplayEffectsSvg(frame, opts = {}) {
    if (!frame || typeof frame !== 'object') return '';
    const options = opts && typeof opts === 'object' ? opts : {};
    const mapKey = options.mapKey ? normalizeMapKey(options.mapKey) : null;
    const isMultiLevel = Boolean(options.isMultiLevel ?? (mapKey && MAP_DISPLAY_INFO[mapKey]?.multiLevel));
    const levelFilter = isMultiLevel && (options.levelFilter === 'upper' || options.levelFilter === 'lower')
      ? options.levelFilter
      : 'all';

    const parts = [];
    const utils = Array.isArray(frame.activeUtility) ? frame.activeUtility : [];
    for (let i = 0; i < utils.length; i += 1) {
      const u = utils[i];
      if (!u || !u.radarPos) continue;
      const rx = toFinite(u.radarPos.radar_x);
      const ry = toFinite(u.radarPos.radar_y);
      if (rx === null || ry === null) continue;
      const deckOp = resolveReplayPlayerLevelOpacity(u.level || u.radarPos.level, levelFilter, isMultiLevel);
      const effOp = Math.max(0, Math.min(1, (Number(u.opacity) || 1) * deckOp));

      if (u.state === 'active_smoke') {
        const smokeTitle = `${Math.ceil(u.remainingSec)}s remaining — active smoke cloud`;
        parts.push(`<g class="cs2-replay-smoke" data-replay-effect="smoke" data-remaining="${u.remainingSec}" opacity="${effOp.toFixed(2)}">
          <title>${escHtml(smokeTitle)}</title>
          <circle cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="46" fill="rgba(148, 163, 184, 0.72)" stroke="rgba(226, 232, 240, 0.85)" stroke-width="2.2"></circle>
          <circle cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="34" fill="rgba(203, 213, 225, 0.45)"></circle>
          <text x="${rx.toFixed(1)}" y="${(ry + 4).toFixed(1)}" text-anchor="middle" direction="ltr" font-size="11" font-weight="800" fill="#0f172a">${Math.ceil(u.remainingSec)}s</text>
        </g>`);
      } else if (u.state === 'active_fire') {
        parts.push(`<g class="cs2-replay-fire" data-replay-effect="molotov" data-remaining="${u.remainingSec}" opacity="${effOp.toFixed(2)}">
          <circle cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="40" fill="rgba(239, 68, 68, 0.36)" stroke="rgba(251, 146, 60, 0.92)" stroke-width="2.4" stroke-dasharray="6 3"></circle>
          <circle cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="26" fill="rgba(249, 115, 22, 0.48)"></circle>
          <circle cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="12" fill="rgba(253, 224, 71, 0.65)"></circle>
        </g>`);
      } else if (u.state === 'flash_wave') {
        const rad = 12 + (Number(u.progress) || 0) * 58;
        parts.push(`<g class="cs2-replay-flash" data-replay-effect="flash" opacity="${effOp.toFixed(2)}">
          <circle cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="${rad.toFixed(1)}" fill="rgba(254, 249, 195, 0.16)" stroke="#fef08a" stroke-width="3.2"></circle>
          <circle cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="${(rad * 0.48).toFixed(1)}" fill="rgba(255, 255, 255, 0.34)"></circle>
        </g>`);
      } else if (u.state === 'he_wave') {
        const rad = 10 + (Number(u.progress) || 0) * 38;
        parts.push(`<g class="cs2-replay-he" data-replay-effect="he" opacity="${effOp.toFixed(2)}">
          <circle cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="${rad.toFixed(1)}" fill="rgba(251, 146, 60, 0.22)" stroke="#f97316" stroke-width="2.8"></circle>
        </g>`);
      } else if (u.state === 'in_flight') {
        const st = UTILITY_SUBTYPE_STYLE[u.subtype] || UTILITY_SUBTYPE_STYLE.other;
        const ptsAttr = Array.isArray(u.trail) && u.trail.length >= 2
          ? u.trail.map((pt) => `${Number(pt.radar_x).toFixed(1)},${Number(pt.radar_y).toFixed(1)}`).join(' ')
          : '';
        const flightTitle = `${st.en || 'Utility'} — in flight (before detonation)`;
        parts.push(`<g class="cs2-replay-grenade-flight" data-replay-effect="in_flight" data-subtype="${escHtml(u.subtype)}" opacity="${deckOp.toFixed(2)}">
          <title>${escHtml(flightTitle)}</title>
          ${ptsAttr ? `<polyline points="${ptsAttr}" fill="none" stroke="${st.stroke}" stroke-width="2.5" stroke-dasharray="5 3" stroke-linecap="round"></polyline>` : ''}
          <circle cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="7.5" fill="rgba(7, 12, 17, 0.9)" stroke="${st.stroke}" stroke-width="2.2"></circle>
          <text x="${rx.toFixed(1)}" y="${(ry + 3).toFixed(1)}" text-anchor="middle" direction="ltr" font-size="8" font-weight="900" fill="${st.text}">${escHtml(st.short || 'U')}</text>
        </g>`);
      }
    }

    const tracers = Array.isArray(frame.tracers) ? frame.tracers : [];
    for (let i = 0; i < tracers.length; i += 1) {
      const tr = tracers[i];
      if (!tr || !tr.from || !tr.to) continue;
      const deckOp = resolveReplayPlayerLevelOpacity(tr.level, levelFilter, isMultiLevel);
      const op = Math.max(0, Math.min(1, (Number(tr.opacity) || 0) * deckOp));
      const stroke = tr.isKill ? '#ff6b72' : (tr.side === 'CT' ? '#7dd3fc' : '#fcd34d');
      parts.push(`<line class="cs2-replay-tracer${tr.isKill ? ' is-kill' : ''}" data-replay-tracer="${tr.isKill ? 'kill' : 'shot'}" x1="${tr.from.radar_x.toFixed(1)}" y1="${tr.from.radar_y.toFixed(1)}" x2="${tr.to.radar_x.toFixed(1)}" y2="${tr.to.radar_y.toFixed(1)}" stroke="${stroke}" stroke-width="${tr.isKill ? '3' : '1.8'}" stroke-linecap="round" opacity="${op.toFixed(2)}"></line>`);
    }

    const bs = frame.bombState;
    if (bs && bs.radarPos && (bs.status === 'planted' || bs.status === 'dropped' || bs.status === 'defused' || bs.status === 'exploded')) {
      const bx = bs.radarPos.radar_x;
      const by = bs.radarPos.radar_y;
      const color = bs.status === 'defused' ? '#4ade80' : (bs.status === 'dropped' ? '#facc15' : '#ef4444');
      parts.push(`<g class="cs2-replay-bomb-world is-${bs.status}" data-replay-bomb-status="${bs.status}">
        <circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="${bs.status === 'planted' ? '19' : '14'}" fill="rgba(239, 68, 68, 0.22)" stroke="${color}" stroke-width="2.4"></circle>
        <rect x="${(bx - 11).toFixed(1)}" y="${(by - 8).toFixed(1)}" width="22" height="16" rx="3" fill="#0f172a" stroke="${color}" stroke-width="1.8"></rect>
        <text x="${bx.toFixed(1)}" y="${(by + 3.5).toFixed(1)}" text-anchor="middle" direction="ltr" font-size="9" font-weight="900" fill="${color}">C4</text>
      </g>`);
    }

    return parts.join('');
  }

  function renderReplayHudOverlaySvg(frame, opts = {}) {
    if (!frame || typeof frame !== 'object') return '';
    const isFa = Boolean(opts.isFa);
    const parts = [];

    // 40s C4 Bomb Countdown Badge (top-center)
    const bs = frame.bombState;
    if (bs && (bs.status === 'planted' || bs.status === 'defused' || bs.status === 'exploded')) {
      let badgeLabel = '';
      let borderCol = '#ef4444';
      let textCol = '#fef2f2';
      let barW = 0;
      if (bs.status === 'planted' && bs.remainingSec != null) {
        badgeLabel = `C4 · ${bs.remainingSec.toFixed(1)}s`;
        borderCol = bs.critical ? '#ff4d4f' : (bs.urgent ? '#f59e0b' : '#ef4444');
        textCol = bs.critical ? '#fee2e2' : (bs.urgent ? '#fef3c7' : '#ffffff');
        barW = Math.max(0, Math.min(1, 1 - (Number(bs.progress) || 0))) * 144;
      } else if (bs.status === 'defused') {
        badgeLabel = isFa ? 'C4 · خنثی شد' : 'C4 · DEFUSED';
        borderCol = '#4ade80';
        textCol = '#dcfce7';
      } else {
        badgeLabel = isFa ? 'C4 · منفجر شد' : 'C4 · DETONATED';
        borderCol = '#ef4444';
        textCol = '#fecaca';
      }
      parts.push(`<g class="cs2-replay-bomb-timer is-${bs.status}" data-replay-bomb-timer="${escHtml(bs.status)}">
        <rect x="432" y="18" width="160" height="36" rx="10" fill="rgba(7, 12, 17, 0.90)" stroke="${borderCol}" stroke-width="2"></rect>
        <text x="512" y="39" text-anchor="middle" direction="ltr" unicode-bidi="isolate" font-size="14" font-weight="900" fill="${textCol}">${escHtml(badgeLabel)}</text>
        ${bs.status === 'planted' ? `<rect x="440" y="46" width="${barW.toFixed(1)}" height="3.5" rx="1.5" fill="${borderCol}"></rect>` : ''}
      </g>`);
    }

    // Mini Kill Feed (top-right)
    const feed = Array.isArray(frame.killFeed) ? frame.killFeed : [];
    if (feed.length > 0) {
      const rows = feed.map((k, idx) => {
        const y = 62 + idx * 24;
        const aCol = k.attackerSide === 'CT' ? '#7dd3fc' : (k.attackerSide === 'T' ? '#fcd34d' : '#e2e8f0');
        const vCol = k.victimSide === 'CT' ? '#7dd3fc' : (k.victimSide === 'T' ? '#fcd34d' : '#e2e8f0');
        const aName = String(k.attackerName || '?').slice(0, 10);
        const vName = String(k.victimName || '?').slice(0, 10);
        const mid = `${k.weapon || '×'}${k.headshot ? ' HS' : ''}`;
        return `<g class="cs2-replay-killfeed-row" data-replay-kf-row="${idx}">
          <rect x="756" y="${y}" width="250" height="20" rx="5" fill="rgba(7, 12, 17, 0.84)" stroke="rgba(148, 163, 184, 0.3)" stroke-width="1"></rect>
          <text x="881" y="${y + 13.5}" text-anchor="middle" direction="ltr" unicode-bidi="isolate" font-size="10.2" font-weight="800">
            <tspan fill="${aCol}">${escHtml(aName)}</tspan>
            <tspan fill="#cbd5e1"> [${escHtml(mid)}] </tspan>
            <tspan fill="${vCol}">${escHtml(vName)}</tspan>
          </text>
        </g>`;
      }).join('');
      parts.push(`<g class="cs2-replay-killfeed" data-replay-killfeed-count="${feed.length}">${rows}</g>`);
    }

    return parts.join('');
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
    isSuccessfulUtilityThrowForLineup,
    collectSaveableUtilityThrows,
    buildPersonalLineupDraftFromUtilityEvent,
    buildRadarCoachQuery,
    renderRadarSvgMarkup,
    renderRadarComponentHtml,
    openRadarFullscreen,
    closeRadarFullscreen,
    bindRadarInteractions,
    REPLAY_SPEED_PRESETS,
    DEFAULT_REPLAY_TICK_RATE,
    shortestAngleDelta,
    shortestAngleLerp,
    binarySearchSnapshotBracket,
    decodeTrajectoryToPoints,
    interpolatePlayerSnapshot,
    createReplayEngine,
    REPLAY_TEAM_COLORS,
    worldYawToRadarAngleRad,
    formatReplayWeaponShort,
    resolveReplayPlayerLevelOpacity,
    buildReplayFovConePath,
    stripSteamIdPrefix,
    isReplayPlayerMatch,
    resolveCanonicalReplayFocusPlayer,
    renderReplayPlayersSvg,
    REPLAY_EFFECT_TIMINGS,
    computeReplayActiveUtility,
    computeReplayTracers,
    computeReplayKillFeed,
    computeReplayBombState,
    renderReplayEffectsSvg,
    renderReplayHudOverlaySvg,
    formatReplayClock,
    formatReplayRoundLabel,
    extractReplayTimelineMarkers,
    REPLAY_CRITICAL_MOMENT_KINDS,
    REPLAY_CRITICAL_KIND_META,
    REPLAY_AUTO_PAUSE_STORAGE_KEY,
    resolveCriticalMomentsList,
    formatCriticalMomentSummary,
    resolveReplayDeckForMoment,
    extractReplayCriticalMomentsForRound,
    loadReplayAutoPausePreference,
    saveReplayAutoPausePreference,
    findAdjacentCriticalMoment,
    buildCriticalMomentPauseCardModel,
    buildCompactLiveSceneSnapshot,
    buildEventCoachQuery,
    buildPositioningCoachQuery,
    buildCriticalMomentCoachQuery,
    buildCriticalMomentStratDraft,
    buildRadarEventStratDraft,
    renderReplayCriticalPauseCardHtml,
    extractReplayCombatBurstRanges,
    isTickInCombatBurst,
    extractReplayWinProbSparkline,
    interpolateReplayWinProbAtRatio,
    renderReplayControllerBarHtml,
    extractGhostPathData,
    renderGhostPathOverlaySvg,
    MMR1_MAGIC,
    MMR1_VERSION,
    MMR1_HEADER_BYTES,
    MMR1_MAX_PLAYERS,
    MMR1_MAX_DECOMPRESSED_BYTES,
    MMR1_FLAG_ADAPTIVE_HZ,
    REPLAY_CACHE_MAX_MATCHES,
    decodeMmr1Binary,
    canDecompressReplayGzip,
    decompressReplayGzip,
    decodeReplayFromGzip,
    createReplayLruCache,
    getCachedReplayMatch,
    setCachedReplayMatch,
    clearReplayMatchCache,
    getReplayMatchCacheStats,
    hasEmbeddedReplaySnapshots,
    hydrateDeepDocWithReplay,
    resolveReplaySource,
  };
});
