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

  const MAP_CALLOUT_ZONES = Object.freeze({
    de_mirage: Object.freeze([
      { name: 'Palace', x: [-250, 350], y: [-2480, -1950] },
      { name: 'A Site', x: [-860, -120], y: [-2150, -1550] },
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
      { name: 'A Site', x: [1720, 2460], y: [180, 920] },
      { name: 'Pit', x: [2220, 2720], y: [-120, 480] },
      { name: 'Apartments', x: [1300, 2320], y: [-520, 180] },
      { name: 'Library', x: [1650, 2240], y: [920, 1480] },
      { name: 'Arch', x: [1080, 1650], y: [1020, 1680] },
      { name: 'CT Spawn', x: [1480, 2480], y: [1480, 2480] },
      { name: 'Coffins', x: [420, 920], y: [2920, 3380] },
      { name: 'B Site', x: [180, 980], y: [2220, 3160] },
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
      { name: 'Heaven', x: [840, 1260], y: [-1120, -620], z: [-320, 240], z_required: true },
      { name: 'Hut', x: [120, 520], y: [-1020, -620], z: [-495, 60], z_required: true },
      { name: 'Squeaky', x: [100, 520], y: [-1440, -1020], z: [-495, 60], z_required: true },
      { name: 'A Site', x: [260, 960], y: [-1360, -660], z: [-495, 160], z_required: true },
      { name: 'Lobby', x: [-440, 180], y: [-1480, -740], z: [-495, 120], z_required: true },
      { name: 'Ramp', x: [420, 1180], y: [-620, 180], z: [-640, 160] },
      { name: 'B Site', x: [220, 1020], y: [-1380, -620], z: [-920, -496], z_required: true },
      { name: 'Control Room', x: [-220, 220], y: [-1180, -740], z: [-920, -496], z_required: true },
      { name: 'Secret', x: [980, 1660], y: [-1760, -1060], z: [-920, -420], z_required: true },
      { name: 'Yard', x: [360, 1380], y: [-2380, -1380], z: [-495, 120] },
      { name: 'Outside', x: [-420, 1480], y: [-2460, -1480], z: [-495, 220] },
      { name: 'CT Spawn', x: [1880, 2860], y: [-880, 180] },
      { name: 'T Spawn', x: [-2260, -1240], y: [-1520, -480] },
    ]),
    de_ancient: Object.freeze([
      { name: 'A Site', x: [-940, -160], y: [820, 1580] },
      { name: 'A Main', x: [-1360, -520], y: [-40, 820] },
      { name: 'Donut', x: [-180, 380], y: [460, 1180] },
      { name: 'Temple', x: [-560, 260], y: [1580, 2060] },
      { name: 'CT Spawn', x: [-560, 480], y: [1480, 2120] },
      { name: 'B Site', x: [680, 1460], y: [260, 1080] },
      { name: 'Cave', x: [460, 940], y: [-480, 360] },
      { name: 'B Ramp', x: [680, 1460], y: [-720, 260] },
      { name: 'House', x: [120, 740], y: [740, 1380] },
      { name: 'Elbow', x: [-620, 140], y: [-460, 220] },
      { name: 'Mid', x: [-140, 560], y: [-380, 560] },
      { name: 'T Spawn', x: [-780, 420], y: [-2280, -1280] },
    ]),
    de_anubis: Object.freeze([
      { name: 'A Site', x: [680, 1460], y: [180, 1080] },
      { name: 'A Main', x: [620, 1380], y: [-760, 180] },
      { name: 'Connector', x: [120, 720], y: [-220, 460] },
      { name: 'Palace', x: [-240, 320], y: [1120, 1820] },
      { name: 'CT Spawn', x: [-760, 360], y: [1480, 2340] },
      { name: 'B Site', x: [-1680, -820], y: [360, 1180] },
      { name: 'B Main', x: [-1560, -840], y: [-680, 360] },
      { name: 'Canal', x: [-760, 140], y: [-260, 480] },
      { name: 'Bridge', x: [-340, 260], y: [-760, -180] },
      { name: 'Mid', x: [-480, 340], y: [-220, 980] },
      { name: 'Ruins', x: [-1120, -480], y: [-1280, -560] },
      { name: 'T Spawn', x: [-680, 560], y: [-2380, -1380] },
    ]),
    de_overpass: Object.freeze([
      { name: 'A Site', x: [-2680, -1960], y: [340, 1080], z: [140, 620] },
      { name: 'Bathrooms', x: [-3120, -2380], y: [-480, 340], z: [140, 620] },
      { name: 'Long A', x: [-4240, -3120], y: [-420, 680], z: [120, 620] },
      { name: 'Bank', x: [-2840, -2060], y: [1080, 1620], z: [140, 620] },
      { name: 'CT Spawn', x: [-2320, -1580], y: [880, 1520], z: [120, 620] },
      { name: 'B Site', x: [-1180, -360], y: [-680, 220], z: [-180, 260] },
      { name: 'Monster', x: [-980, -320], y: [-1560, -680], z: [-180, 220] },
      { name: 'Water', x: [-1760, -980], y: [-1240, -480], z: [-180, 160] },
      { name: 'Connector', x: [-2520, -1840], y: [-980, -260], z: [-120, 320] },
      { name: 'Fountain', x: [-2720, -1880], y: [-1560, -980], z: [40, 480] },
      { name: 'Playground', x: [-3380, -2560], y: [-1780, -980], z: [60, 480] },
      { name: 'T Spawn', x: [-2020, -1080], y: [-2780, -1880] },
    ]),
    de_train: Object.freeze([
      { name: 'A Site', x: [-60, 860], y: [-620, 280], z: [-260, 180] },
      { name: 'Ivy', x: [680, 1480], y: [220, 1080], z: [-240, 180] },
      { name: 'A Main', x: [-860, -60], y: [-240, 360], z: [-260, 180] },
      { name: 'Popdog', x: [-680, -180], y: [-1280, -560], z: [-280, 180] },
      { name: 'Connector', x: [-180, 540], y: [-1180, -580], z: [-260, 180] },
      { name: 'B Site', x: [-220, 820], y: [-1820, -1060], z: [-280, 180] },
      { name: 'B Upper', x: [-920, -220], y: [-1680, -1120], z: [-50, 260], z_required: true },
      { name: 'B Lower', x: [-920, -220], y: [-1680, -1120], z: [-320, -51], z_required: true },
      { name: 'CT Spawn', x: [1060, 1820], y: [-1240, -360] },
      { name: 'T Spawn', x: [-1980, -1140], y: [460, 1480] },
    ]),
    de_vertigo: Object.freeze([
      { name: 'A Site', x: [-1120, -220], y: [-680, 240], z: [11700, 12100], z_required: true },
      { name: 'A Ramp', x: [-1480, -680], y: [-1280, -680], z: [11520, 12020], z_required: true },
      { name: 'B Site', x: [-2420, -1580], y: [-480, 420], z: [11700, 12100], z_required: true },
      { name: 'Mid', x: [-1640, -960], y: [-420, 380], z: [11700, 12100], z_required: true },
      { name: 'CT Spawn', x: [-1820, -980], y: [420, 1080], z: [11700, 12100], z_required: true },
      { name: 'Lower Mid', x: [-1680, -820], y: [-780, 240], z: [11280, 11699], z_required: true },
      { name: 'Lower B Stairs', x: [-2420, -1580], y: [-640, 180], z: [11280, 11699], z_required: true },
      { name: 'T Spawn', x: [-1880, -960], y: [-1640, -820], z: [11280, 11699], z_required: true },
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

  function worldToRadarPixel(mapName, x, y) {
    const norm = normalizeMapKey(mapName);
    if (!norm) return null;
    const nx = toFinite(x);
    const ny = toFinite(y);
    if (nx === null || ny === null) return null;
    const meta = MAP_RADAR_META[norm];
    const px = (nx - meta.pos_x) / meta.scale;
    const py = (meta.pos_y - ny) / meta.scale;
    if (px < 0 || px > RADAR_CANVAS_SIZE || py < 0 || py > RADAR_CANVAS_SIZE) return null;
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
    const rects = resolveZoneRectsForMap(mapName, 'all');
    const target = String(areaCallout || '').trim().toLowerCase();
    if (!target) return null;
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

  function pushPoint(bucket, mapKey, pt) {
    if (!pt) return;
    const rx = clampCoord(pt.radar_x);
    const ry = clampCoord(pt.radar_y);
    if (rx === null || ry === null) return;
    const callout = resolvePointCalloutName(mapKey, { radar_x: rx, radar_y: ry, level: pt.level, area_callout: pt.area_callout });
    bucket.push({
      radar_x: rx,
      radar_y: ry,
      count: Math.max(1, Math.round(Number(pt.count) || 1)),
      level: pt.level === 'upper' || pt.level === 'lower' ? pt.level : null,
      area_callout: callout || null,
      round_number: toFinite(pt.round_number),
      weapon: pt.weapon ? String(pt.weapon) : null,
      side: pt.side ? String(pt.side) : null,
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
        for (const ev of events) {
          if (!ev || typeof ev !== 'object') continue;
          const evType = String(ev.type || ev.event_type || '').toLowerCase();
          if (evType === 'kill') {
            const killerPid = ev.actor_id || ev.killer_id || ev.actor_player_id || null;
            const victimPid = (Array.isArray(ev.target_ids) && ev.target_ids[0]) || ev.victim_id || ev.target_player_id || null;
            const killPos = readEventRadarPos(mapKey, ev.radar_position, ev.position, qUnits);
            const deathPos = readEventRadarPos(mapKey, ev.target_radar_position, ev.target_position, qUnits) || killPos;
            const wpName = ev.weapon_id || ev.weapon || null;
            if (!hasPlayerFilter || (killerPid && String(killerPid) === focusPid)) {
              if (killPos) {
                pushPoint(points.kills, mapKey, {
                  ...killPos,
                  count: 1,
                  area_callout: ev.area_callout || null,
                  round_number: rNum,
                  weapon: wpName,
                });
              }
            }
            if (!hasPlayerFilter || (victimPid && String(victimPid) === focusPid)) {
              if (deathPos) {
                pushPoint(points.deaths, mapKey, {
                  ...deathPos,
                  count: 1,
                  area_callout: ev.target_area_callout || ev.area_callout || null,
                  round_number: rNum,
                  weapon: wpName,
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
                    round_number: rNum,
                  });
                }
              }
            }
          } else if (evType === 'smoke' || evType === 'fire' || evType === 'utility') {
            const uPid = ev.actor_id || ev.player_id || ev.actor_player_id || null;
            if (!hasPlayerFilter || !uPid || String(uPid) === focusPid) {
              const pos = readEventRadarPos(mapKey, ev.radar_position, ev.position, qUnits);
              if (pos) {
                pushPoint(points.utility, mapKey, {
                  ...pos,
                  count: 1,
                  area_callout: ev.area_callout || null,
                  round_number: rNum,
                });
              }
            }
          }
        }
        const throws = Array.isArray(r.utility_throws) ? r.utility_throws : [];
        for (const th of throws) {
          if (!th || typeof th !== 'object') continue;
          const thPid = th.player_id || null;
          if (hasPlayerFilter && (!thPid || String(thPid) !== focusPid)) continue;
          const pos = readEventRadarPos(mapKey, th.end_radar_position || th.start_radar_position, th.end_position || th.start_position, qUnits);
          if (pos) {
            pushPoint(points.utility, mapKey, {
              ...pos,
              count: 1,
              area_callout: th.end_area_callout || th.start_area_callout || null,
              round_number: rNum,
            });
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
            });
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
        (pRadar.bomb_plants || []).forEach((pt) => pushPoint(points.bomb_plants, mapKey, pt));
        (pRadar.utility || []).forEach((pt) => pushPoint(points.utility, mapKey, pt));
        dataSource = 'overview_player';
      } else if (mRadar && (focusScope === 'match' || !focusPlayer)) {
        (mRadar.kills || []).forEach((pt) => pushPoint(points.kills, mapKey, pt));
        (mRadar.deaths || []).forEach((pt) => pushPoint(points.deaths, mapKey, pt));
        (mRadar.bomb_plants || []).forEach((pt) => pushPoint(points.bomb_plants, mapKey, pt));
        (mRadar.utility || []).forEach((pt) => pushPoint(points.utility, mapKey, pt));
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
            });
          } else if (r.bomb_plant_callout && mapKey) {
            const center = resolveCalloutCenterPixel(mapKey, r.bomb_plant_callout);
            if (center) {
              pushPoint(points.bomb_plants, mapKey, {
                ...center,
                count: 1,
                area_callout: r.bomb_plant_callout,
                round_number: r.round_number,
              });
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

  function quantizePointList(mapKey, list, maxCap = 64) {
    const bins = new Map();
    for (const pt of list || []) {
      const rx = clampCoord(pt?.radar_x);
      const ry = clampCoord(pt?.radar_y);
      if (rx === null || ry === null) continue;
      const w = Math.max(1, Math.round(Number(pt?.count) || 1));
      const gx = Math.min(Math.floor(RADAR_CANVAS_SIZE / RADAR_GRID_SIZE) - 1, Math.max(0, Math.floor(rx / RADAR_GRID_SIZE)));
      const gy = Math.min(Math.floor(RADAR_CANVAS_SIZE / RADAR_GRID_SIZE) - 1, Math.max(0, Math.floor(ry / RADAR_GRID_SIZE)));
      const lvl = pt.level === 'upper' || pt.level === 'lower' ? pt.level : '';
      const key = `${gx}:${gy}:${lvl}`;
      let cell = bins.get(key);
      if (!cell) {
        cell = { xSum: 0, ySum: 0, count: 0, level: lvl || null, callouts: new Map() };
        bins.set(key, cell);
      }
      cell.xSum += rx * w;
      cell.ySum += ry * w;
      cell.count += w;
      const cName = pt.area_callout || resolvePointCalloutName(mapKey, { radar_x: rx, radar_y: ry, level: lvl || null });
      if (cName) cell.callouts.set(cName, (cell.callouts.get(cName) || 0) + w);
    }
    return [...bins.values()]
      .map((cell) => {
        const topCallout = [...cell.callouts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
        return {
          radar_x: clampCoord(cell.xSum / cell.count),
          radar_y: clampCoord(cell.ySum / cell.count),
          count: cell.count,
          level: cell.level,
          area_callout: topCallout,
        };
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, maxCap);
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
        zonesSummary[name] = { name, kills: 0, deaths: 0, bomb_plants: 0, utility: 0, total: 0 };
      }
      return zonesSummary[name];
    };
    if (mapKey) {
      (MAP_CALLOUT_ZONES[mapKey] || []).forEach((z) => ensureZone(z.name));
    }

    const tally = (arr, field) => {
      let sum = 0;
      for (const pt of arr || []) {
        const c = Math.max(1, Math.round(Number(pt.count) || 1));
        sum += c;
        const cname = pt.area_callout || resolvePointCalloutName(mapKey, pt);
        if (cname) {
          const z = ensureZone(cname);
          z[field] += c;
          z.total += c;
        }
      }
      return sum;
    };

    const counts = {
      kills: tally(points.kills, 'kills'),
      deaths: tally(points.deaths, 'deaths'),
      bomb_plants: tally(points.bomb_plants, 'bomb_plants'),
      utility: tally(points.utility, 'utility'),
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
        kills: quantizePointList(mapKey, mergedKills, 72),
        deaths: quantizePointList(mapKey, mergedDeaths, 72),
        bomb_plants: quantizePointList(mapKey, mergedPlants, 36),
        utility: quantizePointList(mapKey, mergedUtility, 64),
      },
      dataSource: loadedMatches > 0 ? 'multi_match' : 'none',
      focusScope: 'player',
      canSwitchScope: false,
      matchCount: loadedMatches || list.length,
    });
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

  function renderRadarMarkersSvg(points, type, levelFilter, activeZone) {
    const filtered = (points || []).filter((pt) => {
      if (levelFilter === 'upper' && pt.level === 'lower') return false;
      if (levelFilter === 'lower' && pt.level === 'upper') return false;
      return true;
    });

    return filtered.map((pt, idx) => {
      const x = Number(pt.radar_x);
      const y = Number(pt.radar_y);
      const w = Math.max(1, Number(pt.count) || 1);
      const rBase = type === 'bomb_plants' ? 14 : type === 'utility' ? 11 : 12;
      const radius = Math.min(28, rBase + Math.sqrt(w - 1) * 4.5);
      const callout = pt.area_callout || '';
      const dimmed = activeZone && callout && activeZone !== callout;
      const opacity = dimmed ? '0.28' : '0.94';
      const titleParts = [
        type === 'kills' ? 'Kill' : type === 'deaths' ? 'Death' : type === 'bomb_plants' ? 'Bomb Plant' : 'Utility',
        callout ? `@ ${callout}` : '',
        pt.level ? `(${pt.level})` : '',
        w > 1 ? `×${w}` : '',
        pt.round_number ? `R${pt.round_number}` : '',
      ].filter(Boolean).join(' ');

      if (type === 'kills') {
        return `<g class="cs2-rm-pt is-kill" data-callout="${escHtml(callout)}" data-pt-type="kills" data-pt-idx="${idx}" opacity="${opacity}">
          <title>${escHtml(titleParts)}</title>
          <circle cx="${x}" cy="${y}" r="${(radius + 6).toFixed(1)}" fill="rgba(200,243,107,0.16)"></circle>
          <circle cx="${x}" cy="${y}" r="${radius.toFixed(1)}" fill="rgba(200,243,107,0.88)" stroke="#091007" stroke-width="2.5"></circle>
          ${w > 1 ? `<text x="${x}" y="${y + 4}" text-anchor="middle" font-size="11" font-weight="900" fill="#091007">${w}</text>` : ''}
        </g>`;
      }
      if (type === 'deaths') {
        const arm = Math.max(6, radius * 0.62);
        return `<g class="cs2-rm-pt is-death" data-callout="${escHtml(callout)}" data-pt-type="deaths" data-pt-idx="${idx}" opacity="${opacity}">
          <title>${escHtml(titleParts)}</title>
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
        return `<g class="cs2-rm-pt is-plant" data-callout="${escHtml(callout)}" data-pt-type="bomb_plants" data-pt-idx="${idx}" opacity="${opacity}">
          <title>${escHtml(titleParts)}</title>
          <polygon points="${pts}" fill="rgba(251,191,36,0.92)" stroke="#1b1203" stroke-width="2.6"></polygon>
          ${w > 1 ? `<text x="${x}" y="${y + 4}" text-anchor="middle" font-size="10.5" font-weight="900" fill="#1b1203">${w}</text>` : ''}
        </g>`;
      }
      // utility
      return `<g class="cs2-rm-pt is-utility" data-callout="${escHtml(callout)}" data-pt-type="utility" data-pt-idx="${idx}" opacity="${opacity}">
        <title>${escHtml(titleParts)}</title>
        <circle cx="${x}" cy="${y}" r="${radius.toFixed(1)}" fill="rgba(56,189,248,0.22)" stroke="#38bdf8" stroke-width="2.6" stroke-dasharray="4 2"></circle>
        ${w > 1 ? `<text x="${x}" y="${y + 3.5}" text-anchor="middle" font-size="10" font-weight="800" fill="#bae6fd">${w}</text>` : ''}
      </g>`;
    }).join('');
  }

  function renderRadarSvgMarkup(dataset, viewState = {}) {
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
    const activeZone = String(viewState.selectedZone || viewState.hoveredZone || '').trim();
    const zones = resolveZoneRectsForMap(dataset.mapKey, levelFilter);
    const zSummary = dataset.zonesSummary || {};

    const gridLines = [];
    for (let g = 128; g < RADAR_CANVAS_SIZE; g += 128) {
      gridLines.push(`<line x1="${g}" y1="0" x2="${g}" y2="1024" stroke="rgba(148,163,184,0.08)" stroke-width="1"></line>`);
      gridLines.push(`<line x1="0" y1="${g}" x2="1024" y2="${g}" stroke="rgba(148,163,184,0.08)" stroke-width="1"></line>`);
    }

    const zoneNodes = zones.map((z) => {
      const zs = zSummary[z.name] || { kills: 0, deaths: 0, bomb_plants: 0, utility: 0, total: 0 };
      const isSelected = activeZone && activeZone === z.name;
      const heatAlpha = zs.total > 0 ? Math.min(0.32, 0.08 + zs.total * 0.03) : 0;
      const baseFill = isSelected
        ? 'rgba(200, 243, 107, 0.20)'
        : z.isSite
          ? 'rgba(251, 191, 36, 0.09)'
          : z.isSpawn
            ? 'rgba(56, 189, 248, 0.07)'
            : heatAlpha > 0
              ? `rgba(200, 243, 107, ${heatAlpha.toFixed(2)})`
              : 'rgba(148, 163, 184, 0.045)';
      const strokeCol = isSelected
        ? '#c8f36b'
        : z.isSite
          ? 'rgba(251, 191, 36, 0.58)'
          : zs.total > 0
            ? 'rgba(148, 193, 122, 0.44)'
            : 'rgba(148, 163, 184, 0.25)';
      const strokeWidth = isSelected ? 3.2 : z.isSite ? 2.2 : 1.4;
      const fontSize = z.rw < 95 ? 14 : z.rw < 135 ? 16 : 18;
      const labelY = Math.min(1002, Math.max(22, z.cy + 5));
      const siteTag = z.name === 'A Site' ? 'A' : z.name === 'B Site' ? 'B' : '';
      return `<g class="cs2-radar-zone ${isSelected ? 'is-selected' : ''}" data-zone-name="${escHtml(z.name)}" tabindex="0" role="button" aria-label="${escHtml(z.name)}">
        <title>${escHtml(`${z.name} — K:${zs.kills} D:${zs.deaths} P:${zs.bomb_plants}`)}</title>
        <rect x="${z.rx}" y="${z.ry}" width="${z.rw}" height="${z.rh}" rx="12" fill="${baseFill}" stroke="${strokeCol}" stroke-width="${strokeWidth}" ${z.deck === 'lower' ? 'stroke-dasharray="8 4"' : ''}></rect>
        ${siteTag ? `<circle cx="${z.cx}" cy="${z.cy}" r="26" fill="rgba(251,191,36,0.12)" stroke="rgba(251,191,36,0.52)" stroke-width="2"></circle>` : ''}
        <text x="${z.cx}" y="${labelY}" text-anchor="middle" font-size="${fontSize}" font-weight="${isSelected || z.isSite ? '800' : '600'}" fill="${isSelected ? '#ecfccb' : z.isSite ? '#fde68a' : '#b6c5d3'}" style="pointer-events:none;user-select:none">${escHtml(formatRadarLabelShort(z.name))}</text>
      </g>`;
    }).join('');

    const utilitySvg = layers.utility ? renderRadarMarkersSvg(dataset.points.utility, 'utility', levelFilter, activeZone) : '';
    const plantsSvg = layers.bomb_plants ? renderRadarMarkersSvg(dataset.points.bomb_plants, 'bomb_plants', levelFilter, activeZone) : '';
    const deathsSvg = layers.deaths ? renderRadarMarkersSvg(dataset.points.deaths, 'deaths', levelFilter, activeZone) : '';
    const killsSvg = layers.kills ? renderRadarMarkersSvg(dataset.points.kills, 'kills', levelFilter, activeZone) : '';

    return `<svg class="cs2-radar-svg" dir="ltr" viewBox="0 0 1024 1024" role="img" aria-label="${escHtml(`${L.svgAria}: ${dataset.mapLabel}`)}">
      <defs>
        <radialGradient id="cs2RadarBgGrad" cx="50%" cy="50%" r="70%">
          <stop offset="0%" stop-color="#131f2a"></stop>
          <stop offset="100%" stop-color="#070c11"></stop>
        </radialGradient>
      </defs>
      <rect x="0" y="0" width="1024" height="1024" rx="28" fill="url(#cs2RadarBgGrad)"></rect>
      <g class="cs2-radar-grid" aria-hidden="true">${gridLines.join('')}</g>
      <rect x="14" y="14" width="996" height="996" rx="22" fill="none" stroke="rgba(148,163,184,0.18)" stroke-width="2"></rect>
      <text x="38" y="54" font-size="22" font-weight="900" fill="rgba(200,243,107,0.45)" style="letter-spacing:2px;pointer-events:none">${escHtml(dataset.mapCode)}</text>
      ${dataset.isMultiLevel ? `<text x="986" y="54" text-anchor="end" font-size="16" font-weight="700" fill="rgba(148,163,184,0.58)" style="pointer-events:none">${escHtml(levelFilter.toUpperCase())}</text>` : ''}
      <g class="cs2-radar-zones">${zoneNodes}</g>
      <g class="cs2-radar-layer-utility">${utilitySvg}</g>
      <g class="cs2-radar-layer-bomb">${plantsSvg}</g>
      <g class="cs2-radar-layer-deaths">${deathsSvg}</g>
      <g class="cs2-radar-layer-kills">${killsSvg}</g>
    </svg>`;
  }

  function renderZoneInspectorHtml(dataset, viewState = {}, radarId = '') {
    const L = defaultLabels();
    const activeZone = String(viewState.selectedZone || viewState.hoveredZone || '').trim();
    const zSummary = dataset?.zonesSummary || {};
    const allZones = Object.values(zSummary);
    const activeStats = activeZone && zSummary[activeZone] ? zSummary[activeZone] : null;

    const topActiveZones = allZones
      .filter((z) => z.total > 0)
      .sort((a, b) => b.total - a.total || (b.kills + b.deaths) - (a.kills + a.deaths))
      .slice(0, 6);

    const shownZones = topActiveZones.length
      ? topActiveZones
      : allZones.slice(0, 6);

    const kdInZone = activeStats
      ? (activeStats.deaths > 0 ? (activeStats.kills / activeStats.deaths).toFixed(2) : (activeStats.kills > 0 ? `${activeStats.kills}.00` : '—'))
      : '—';

    return `<aside class="cs2-radar-inspector" aria-label="${escHtml(L.calloutTitle)}">
      <div class="cs2-radar-inspector-head">
        <b>${escHtml(L.calloutTitle)}</b>
        ${viewState.selectedZone ? `<button type="button" class="cs2-radar-clear-btn" data-radar-action="clear-zone" data-radar-id="${escHtml(radarId)}">${escHtml(L.clearZoneBtn)}</button>` : ''}
      </div>
      ${activeStats ? `<div class="cs2-radar-zone-detail">
        <div class="cs2-radar-zone-name-row">
          <strong class="entity-name-ltr">${escHtml(activeStats.name)}</strong>
          <span class="tnum">${escHtml(L.kdLabel)}: <b>${escHtml(kdInZone)}</b></span>
        </div>
        <div class="cs2-radar-zone-metrics tnum">
          <div class="cs2-radar-metric is-kill"><span>${escHtml(L.layerKills)}</span><b>${activeStats.kills}</b></div>
          <div class="cs2-radar-metric is-death"><span>${escHtml(L.layerDeaths)}</span><b>${activeStats.deaths}</b></div>
          <div class="cs2-radar-metric is-plant"><span>${escHtml(L.layerPlants)}</span><b>${activeStats.bomb_plants}</b></div>
          <div class="cs2-radar-metric is-util"><span>${escHtml(L.layerUtility)}</span><b>${activeStats.utility}</b></div>
        </div>
        <div class="cs2-radar-coach-actions">
          <button type="button" class="cs2-radar-coach-btn" data-radar-action="ask-zone" data-zone-name="${escHtml(activeStats.name)}" data-event-focus="${escHtml(viewState.selectedEventType || 'all')}" data-radar-id="${escHtml(radarId)}">${escHtml(formatLabelTpl(L.askZoneBtn, { zone: activeStats.name }))}</button>
          ${activeStats.deaths > 0 && viewState.layers?.deaths !== false ? `<button type="button" class="cs2-radar-coach-btn is-death-focus" data-radar-action="ask-zone" data-zone-name="${escHtml(activeStats.name)}" data-event-focus="deaths" data-radar-id="${escHtml(radarId)}">${escHtml(formatLabelTpl(L.askZoneDeathsBtn, { zone: activeStats.name, n: activeStats.deaths }))}</button>` : ''}
        </div>
      </div>` : `<p class="cs2-radar-hint">${escHtml(L.calloutEmptyHint)}</p>`}
      <div class="cs2-radar-zones-block">
        <div class="cs2-radar-subhead">${escHtml(L.topZonesTitle)}</div>
        <div class="cs2-radar-zone-list">
          ${shownZones.map((z) => `<div class="cs2-radar-zone-item">
            <button type="button" class="cs2-radar-zone-row ${activeZone === z.name ? 'active' : ''}" data-radar-action="pick-zone" data-zone-name="${escHtml(z.name)}" data-radar-id="${escHtml(radarId)}">
              <span class="entity-name-ltr cs2-rz-name">${escHtml(z.name)}</span>
              <span class="cs2-rz-counts tnum">K ${z.kills} · D ${z.deaths}${z.bomb_plants ? ` · P ${z.bomb_plants}` : ''}</span>
            </button>
            <button type="button" class="cs2-radar-zone-ask" data-radar-action="ask-zone" data-zone-name="${escHtml(z.name)}" data-event-focus="${z.deaths > z.kills && z.deaths > 0 ? 'deaths' : 'all'}" data-radar-id="${escHtml(radarId)}" aria-label="${escHtml(formatLabelTpl(L.askZoneRowAria, { zone: z.name }))}">${escHtml(L.askZoneRowBtn)}</button>
          </div>`).join('')}
        </div>
      </div>
      <div class="cs2-radar-legend" aria-label="${escHtml(L.legendTitle)}">
        <span class="cs2-leg-item"><i class="cs2-glyph is-kill" aria-hidden="true"></i>${escHtml(L.layerKills)}</span>
        <span class="cs2-leg-item"><i class="cs2-glyph is-death" aria-hidden="true">×</i>${escHtml(L.layerDeaths)}</span>
        <span class="cs2-leg-item"><i class="cs2-glyph is-plant" aria-hidden="true"></i>${escHtml(L.layerPlants)}</span>
        <span class="cs2-leg-item"><i class="cs2-glyph is-util" aria-hidden="true"></i>${escHtml(L.layerUtility)}</span>
      </div>
    </aside>`;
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
    const counts = dataset?.counts || { kills: 0, deaths: 0, bomb_plants: 0, utility: 0, total: 0 };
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

      <div class="cs2-radar-grid-layout">
        <div class="cs2-radar-canvas-box">
          ${renderRadarSvgMarkup(dataset, viewState)}
          ${activeLayersCount === 0 && dataset?.supported ? `<div class="cs2-radar-zero-note">${escHtml(L.noEvents)}</div>` : ''}
        </div>
        ${renderZoneInspectorHtml(dataset, viewState, radarId)}
      </div>
    </div>`;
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
        if (act === 'toggle-layer') {
          const lKey = actionEl.dataset.layer;
          if (lKey && Object.prototype.hasOwnProperty.call(viewState.layers, lKey)) {
            viewState.layers[lKey] = !viewState.layers[lKey];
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

      const ptEl = e.target.closest('.cs2-rm-pt');
      if (ptEl && ptEl.dataset.callout) {
        const cName = ptEl.dataset.callout;
        const ptType = ptEl.dataset.ptType || 'all';
        const sameFocus = viewState.selectedZone === cName && (viewState.selectedEventType || 'all') === ptType;
        viewState.selectedZone = sameFocus ? '' : cName;
        viewState.selectedEventType = sameFocus ? 'all' : ptType;
        notify();
        return;
      }

      const zoneEl = e.target.closest('.cs2-radar-zone');
      if (zoneEl && zoneEl.dataset.zoneName) {
        const zName = zoneEl.dataset.zoneName;
        viewState.selectedZone = viewState.selectedZone === zName ? '' : zName;
        viewState.selectedEventType = 'all';
        notify();
      }
    };

    hostEl.ondblclick = (e) => {
      if (typeof callbacks.onAskCoach !== 'function') return;
      const ptEl = e.target.closest('.cs2-rm-pt');
      const zoneEl = e.target.closest('.cs2-radar-zone');
      const zName = (ptEl && ptEl.dataset.callout) || (zoneEl && zoneEl.dataset.zoneName) || '';
      if (!zName) return;
      const evFocus = (ptEl && ptEl.dataset.ptType) || 'all';
      viewState.selectedZone = zName;
      viewState.selectedEventType = evFocus;
      notify();
      const query = buildRadarCoachQuery(dataset, viewState, {
        zoneName: zName,
        eventFocus: evFocus,
        mode: callbacks.mode,
        locale: callbacks.locale,
      });
      if (query) callbacks.onAskCoach(query);
    };

    hostEl.onkeydown = (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const zoneEl = e.target.closest('.cs2-radar-zone');
      if (zoneEl && zoneEl.dataset.zoneName) {
        e.preventDefault();
        const zName = zoneEl.dataset.zoneName;
        viewState.selectedZone = viewState.selectedZone === zName ? '' : zName;
        viewState.selectedEventType = 'all';
        notify();
      }
    };

    let hoverTimer = null;
    hostEl.onmouseover = (e) => {
      if (viewState.selectedZone) return;
      const zoneEl = e.target.closest('.cs2-radar-zone');
      const ptEl = e.target.closest('.cs2-rm-pt');
      const zName = (zoneEl && zoneEl.dataset.zoneName) || (ptEl && ptEl.dataset.callout) || '';
      if (zName === (viewState.hoveredZone || '')) return;
      clearTimeout(hoverTimer);
      hoverTimer = setTimeout(() => {
        if (!viewState.selectedZone && viewState.hoveredZone !== zName) {
          viewState.hoveredZone = zName;
          notify();
        }
      }, 35);
    };

    hostEl.onmouseleave = () => {
      clearTimeout(hoverTimer);
      if (!viewState.selectedZone && viewState.hoveredZone) {
        viewState.hoveredZone = '';
        notify();
      }
    };
  }

  return {
    RADAR_CANVAS_SIZE,
    RADAR_GRID_SIZE,
    MAP_RADAR_META,
    MAP_CALLOUT_ZONES,
    MAP_DISPLAY_INFO,
    SUPPORTED_RADAR_MAPS,
    normalizeMapKey,
    getSupportedRadarMaps,
    worldToRadarPixel,
    worldToRadarPoint,
    resolveAreaCallout,
    resolveZoneRectsForMap,
    resolveCalloutCenterPixel,
    extractMatchRadarPoints,
    aggregateMultiMatchRadarData,
    buildRadarCoachQuery,
    renderRadarSvgMarkup,
    renderRadarComponentHtml,
    bindRadarInteractions,
  };
});
