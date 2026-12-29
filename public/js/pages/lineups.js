/* MatchMind CS2 Grenade Lineups Library Page Module (/public/js/pages/lineups.js)
 * Route: /lineups
 * Browses curated 9-map utility lineups (/data/lineups/*.json) + personal saved lineups
 * from Google Drive (CS2 Data/lineups.json), filters by Map, Side (CT/T), Utility Type
 * (Smoke/Flash/Molotov/HE), Source (Curated Reference / Personal), renders stand -> land
 * throw trajectories on CS2RadarMap (including multi-level decks), and copies setpos/setang
 * CS2 console practice commands.
 * Strictly isolated from 5v5 club data/names. Drive tokens stay strictly in closure RAM.
 */
import { isAuthenticated, restoreSession, signInWithGoogle } from '../core/auth.js';
import {
  connectPersonalDrive,
  deleteDriveLineup,
  deleteDriveStrat,
  getDriveAccessToken,
  getDriveState,
  loadDriveLineups,
  loadDriveStrats,
  renameDriveStrat,
  subscribeDriveState,
  upsertDriveStrat,
} from '../core/drive.js';
import {
  ACTIVE_DUTY_MAPS,
  formatMapLabel,
  getMapThumbnailUrl,
  normalizeMapSlug,
} from '../core/maps-meta.js';
import { getState, subscribe } from '../core/state.js';
import { esc, fmtDigits, getLocale, renderEmptyState, t, toast } from '../core/ui.js';
import { consumePendingStratBoardDraft, mountStratBoard } from '../components/strat-board.js';
import { buildPracticeTodoFromStrat } from '../components/strat-board-state.js';
import { addPracticeTodos } from '../components/todo-card.js';

function trLineup(locale, key, fallback, vars = null) {
  try {
    if (typeof t === 'function' && typeof getLocale === 'function' && getLocale() === locale) {
      const out = t(key, vars || {}, fallback);
      if (out && out !== key) return out;
    }
  } catch {}
  return fallback;
}

export { ACTIVE_DUTY_MAPS, formatMapLabel, getMapThumbnailUrl, normalizeMapSlug };

const CURATED_MAP_CACHE = new Map();
let curatedIndexCache = null;
let curatedIndexPromise = null;
let radarScriptPromise = null;

const VALID_SIDES = new Set(['all', 'T', 'CT']);
const VALID_UTILITIES = new Set(['all', 'smoke', 'flash', 'molotov', 'he']);
const VALID_SOURCES = new Set(['all', 'curated', 'personal']);

const UTILITY_RAW_TYPE = Object.freeze({
  smoke: 'smokegrenade',
  flash: 'flashbang',
  molotov: 'molotov',
  he: 'hegrenade',
});

export function normalizeLineupMapFilter(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s || s === 'all') return 'all';
  const slug = normalizeMapSlug(s, { fallback: '' });
  return ACTIVE_DUTY_MAPS.some((m) => m.slug === slug) ? slug : 'mirage';
}

export function normalizeLineupSideFilter(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'T' || s === 'CT') return s;
  return 'all';
}

export function normalizeUtilityFilter(raw) {
  const u = String(raw || '').trim().toLowerCase();
  if (u === 'smokegrenade' || u === 'smoke') return 'smoke';
  if (u === 'flashbang' || u === 'flash') return 'flash';
  if (u === 'molotov' || u === 'incgrenade' || u === 'molly') return 'molotov';
  if (u === 'hegrenade' || u === 'he') return 'he';
  return VALID_UTILITIES.has(u) ? u : 'all';
}

export function normalizeSourceFilter(raw) {
  const s = String(raw || '').trim().toLowerCase();
  return VALID_SOURCES.has(s) ? s : 'all';
}

function clampRadarCoord(raw, fallback = 512) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1024, Math.round(n * 10) / 10));
}

function normalizeRadarPos(raw, fallback = { radar_x: 512, radar_y: 512, level: null }) {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const lvl = String(raw.level || '').trim().toLowerCase();
  return {
    radar_x: clampRadarCoord(raw.radar_x ?? raw.px ?? raw.x, fallback.radar_x),
    radar_y: clampRadarCoord(raw.radar_y ?? raw.py ?? raw.y, fallback.radar_y),
    level: lvl === 'upper' || lvl === 'lower' ? lvl : null,
  };
}

export function normalizeLineupRecord(raw = {}, sourceHint = 'curated') {
  const src = raw && typeof raw === 'object' ? raw : {};
  const slug = normalizeMapSlug(src.slug || src.map || src.mapName || 'mirage', { fallback: 'mirage' });
  const source = src.source === 'personal' || sourceHint === 'personal' ? 'personal' : 'curated';
  const side = String(src.side || 'T').trim().toUpperCase() === 'CT' ? 'CT' : 'T';
  const utilNorm = normalizeUtilityFilter(src.utility_type || src.utilityType || 'smoke');
  const utilityType = utilNorm === 'all' ? 'smoke' : utilNorm;
  const standPos = normalizeRadarPos(src.stand_radar_pos || src.standRadarPos);
  const landPos = normalizeRadarPos(src.land_radar_pos || src.landRadarPos, standPos);
  const titleBase = String(src.title || src.title_en || src.title_fa || '').trim();
  const titleFa = String(src.title_fa || titleBase).trim() || `${formatUtilityLabel(utilityType, true)} ${src.to_callout || ''}`.trim();
  const titleEn = String(src.title_en || titleBase).trim() || `${formatUtilityLabel(utilityType, false)} ${src.to_callout || ''}`.trim();

  return {
    id: String(src.id || `${slug}-${side.toLowerCase()}-${utilityType}`),
    source,
    slug,
    map: `de_${slug}`,
    side,
    utility_type: utilityType,
    title: titleBase || titleEn || titleFa,
    title_fa: titleFa,
    title_en: titleEn,
    from_callout: String(src.from_callout || src.fromCallout || '').trim(),
    to_callout: String(src.to_callout || src.toCallout || '').trim(),
    stand_radar_pos: standPos,
    land_radar_pos: landPos,
    stand_world_pos: src.stand_world_pos && typeof src.stand_world_pos === 'object' ? src.stand_world_pos : null,
    land_world_pos: src.land_world_pos && typeof src.land_world_pos === 'object' ? src.land_world_pos : null,
    throw_type: String(src.throw_type || src.throwType || 'standing').trim().toLowerCase() || 'standing',
    tickrate_note: String(src.tickrate_note || src.tickrateNote || 'CS2 Subtick').trim() || 'CS2 Subtick',
    practice_cmd: String(src.practice_cmd || src.practiceCmd || '').trim(),
    aim_cue_fa: String(src.aim_cue_fa || src.aim_cue || '').trim(),
    aim_cue_en: String(src.aim_cue_en || src.aim_cue || '').trim(),
    notes: String(src.notes || '').trim(),
    demoRef: src.demoRef && typeof src.demoRef === 'object' ? src.demoRef : null,
    createdAt: src.createdAt || null,
    updatedAt: src.updatedAt || null,
  };
}

export function formatUtilityLabel(utilityType, isFa = false) {
  const loc = isFa ? 'fa' : 'en';
  const u = normalizeUtilityFilter(utilityType);
  if (u === 'smoke') return trLineup(loc, 'lineups.utilSmoke', isFa ? 'اسموک' : 'Smoke');
  if (u === 'flash') return trLineup(loc, 'lineups.utilFlash', isFa ? 'فلش' : 'Flash');
  if (u === 'molotov') return trLineup(loc, 'lineups.utilMolotov', isFa ? 'مولوتف' : 'Molotov');
  if (u === 'he') return trLineup(loc, 'lineups.utilHe', isFa ? 'نارنجک HE' : 'HE Grenade');
  return trLineup(loc, 'lineups.all', isFa ? 'همه' : 'All');
}

export function formatThrowTypeLabel(throwType, isFa = false) {
  const loc = isFa ? 'fa' : 'en';
  const tRaw = String(throwType || '').trim().toLowerCase();
  if (tRaw === 'jumpthrow') return trLineup(loc, 'lineups.throwJumpthrow', isFa ? 'جامپ‌ترو (Jumpthrow)' : 'Jumpthrow');
  if (tRaw === 'w_jumpthrow') return trLineup(loc, 'lineups.throwWJumpthrow', isFa ? 'جامپ‌ترو با W (W+Jumpthrow)' : 'W+Jumpthrow');
  if (tRaw === 'running') return trLineup(loc, 'lineups.throwRunning', isFa ? 'در حال دویدن (Running)' : 'Running Throw');
  if (tRaw === 'crouch') return trLineup(loc, 'lineups.throwCrouch', isFa ? 'نشسته (Crouch)' : 'Crouch Throw');
  return trLineup(loc, 'lineups.throwStanding', isFa ? 'ایستاده (Standing)' : 'Standing Throw');
}

export function getLineupLocalizedTitle(lineup, isFa = false) {
  if (!lineup || typeof lineup !== 'object') return '';
  return isFa
    ? String(lineup.title_fa || lineup.title || lineup.title_en || '').trim()
    : String(lineup.title_en || lineup.title || lineup.title_fa || '').trim();
}

export function getLineupLocalizedCue(lineup, isFa = false) {
  if (!lineup || typeof lineup !== 'object') return '';
  return isFa
    ? String(lineup.aim_cue_fa || lineup.notes || lineup.aim_cue_en || '').trim()
    : String(lineup.aim_cue_en || lineup.notes || lineup.aim_cue_fa || '').trim();
}

export function filterLineups(items = [], filters = {}) {
  const mapFilter = normalizeLineupMapFilter(filters.map ?? filters.mapSlug ?? 'all');
  const sideFilter = normalizeLineupSideFilter(filters.side);
  const utilityFilter = normalizeUtilityFilter(filters.utilityType ?? filters.utility_type);
  const sourceFilter = normalizeSourceFilter(filters.source);
  const query = String(filters.query || '').trim().toLowerCase();

  return (Array.isArray(items) ? items : [])
    .map((item) => normalizeLineupRecord(item, item?.source === 'personal' ? 'personal' : 'curated'))
    .filter((lp) => {
      if (mapFilter !== 'all' && lp.slug !== mapFilter) return false;
      if (sideFilter !== 'all' && lp.side !== sideFilter) return false;
      if (utilityFilter !== 'all' && lp.utility_type !== utilityFilter) return false;
      if (sourceFilter !== 'all' && lp.source !== sourceFilter) return false;
      if (query) {
        const hay = [
          lp.title,
          lp.title_fa,
          lp.title_en,
          lp.from_callout,
          lp.to_callout,
          lp.slug,
          lp.throw_type,
          lp.notes,
          lp.aim_cue_fa,
          lp.aim_cue_en,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
}

export function estimateWorldMetersFromLineup(lineup, radarApi = null, mapKey = '') {
  const sw = lineup?.stand_world_pos;
  const lw = lineup?.land_world_pos;
  if (sw && lw && Number.isFinite(Number(sw.x)) && Number.isFinite(Number(lw.x))) {
    const dx = Number(lw.x) - Number(sw.x);
    const dy = Number(lw.y) - Number(sw.y);
    const dz = Number(lw.z || 0) - Number(sw.z || 0);
    const dist = Math.hypot(dx, dy, dz) * 0.0254;
    return Number.isFinite(dist) && dist > 0.2 ? Math.round(dist * 10) / 10 : null;
  }
  const stand = lineup?.stand_radar_pos;
  const land = lineup?.land_radar_pos;
  if (!stand || !land) return null;
  const pxDist = Math.hypot(Number(land.radar_x) - Number(stand.radar_x), Number(land.radar_y) - Number(stand.radar_y));
  if (!Number.isFinite(pxDist) || pxDist < 2) return null;
  const resolvedKey = mapKey || `de_${normalizeMapSlug(lineup.slug || lineup.map)}`;
  const metaScale = Number(radarApi?.MAP_RADAR_META?.[resolvedKey]?.scale);
  const scale = Number.isFinite(metaScale) && metaScale > 0 ? metaScale : 4.4;
  const meters = pxDist * scale * 0.0254;
  return Number.isFinite(meters) ? Math.round(meters * 10) / 10 : null;
}

export function lineupToRadarPoint(lineup, radarApi = null) {
  const norm = normalizeLineupRecord(lineup, lineup?.source || 'curated');
  const rawUtil = UTILITY_RAW_TYPE[norm.utility_type] || 'smokegrenade';
  const distanceM = estimateWorldMetersFromLineup(norm, radarApi, norm.map);
  return {
    radar_x: norm.land_radar_pos.radar_x,
    radar_y: norm.land_radar_pos.radar_y,
    level: norm.land_radar_pos.level || norm.stand_radar_pos.level || null,
    origin_x: norm.stand_radar_pos.radar_x,
    origin_y: norm.stand_radar_pos.radar_y,
    origin_level: norm.stand_radar_pos.level || null,
    origin_callout: norm.from_callout || '',
    start_area_callout: norm.from_callout || '',
    area_callout: norm.to_callout || '',
    utility_type: rawUtil,
    utility_subtype: rawUtil,
    side: norm.side,
    count: 1,
    failed: false,
    failed_count: 0,
    round_number: norm.demoRef?.roundNumber ?? null,
    tick: norm.demoRef?.tick ?? null,
    enemies_blinded: norm.demoRef?.enemiesBlinded ?? null,
    damage: norm.demoRef?.damage ?? null,
    distance_m: distanceM,
    lineup_id: norm.id,
    lineup_source: norm.source,
    title_fa: norm.title_fa,
    title_en: norm.title_en,
  };
}

export function buildLineupsRadarDataset(mapSlug, mapLineups = [], radarApi = null) {
  const slug = normalizeMapSlug(mapSlug || 'mirage', { fallback: 'mirage' });
  const mapKey = `de_${slug}`;
  const metaEntry = ACTIVE_DUTY_MAPS.find((m) => m.slug === slug);
  const scaffold =
    radarApi && typeof radarApi.extractMatchRadarPoints === 'function'
      ? radarApi.extractMatchRadarPoints({ mapName: mapKey })
      : {
          supported: true,
          mapKey,
          mapCode: slug.toUpperCase(),
          mapLabel: metaEntry?.label || formatMapLabel(slug),
          isMultiLevel: ['nuke', 'vertigo', 'train'].includes(slug),
          zonesSummary: {},
          points: { kills: [], deaths: [], bomb_plants: [], utility: [] },
          counts: { kills: 0, deaths: 0, bomb_plants: 0, utility: 0, total: 0 },
        };

  const utilityPoints = (Array.isArray(mapLineups) ? mapLineups : []).map((lp) =>
    lineupToRadarPoint(lp, radarApi)
  );
  const indexById = new Map();
  utilityPoints.forEach((pt, idx) => {
    if (pt.lineup_id) indexById.set(pt.lineup_id, idx);
  });

  const zonesSummary = { ...(scaffold.zonesSummary || {}) };
  for (const pt of utilityPoints) {
    const zName = pt.area_callout;
    if (!zName) continue;
    if (!zonesSummary[zName]) {
      zonesSummary[zName] = { kills: 0, deaths: 0, bomb_plants: 0, utility: 0, total: 0 };
    }
    zonesSummary[zName] = {
      ...zonesSummary[zName],
      utility: (zonesSummary[zName].utility || 0) + 1,
      total: (zonesSummary[zName].total || 0) + 1,
    };
  }

  return {
    dataset: {
      ...scaffold,
      supported: true,
      mapKey,
      mapLabel: scaffold.mapLabel || metaEntry?.label || formatMapLabel(slug),
      zonesSummary,
      points: {
        kills: [],
        deaths: [],
        bomb_plants: [],
        utility: utilityPoints,
      },
      counts: {
        kills: 0,
        deaths: 0,
        bomb_plants: 0,
        utility: utilityPoints.length,
        total: utilityPoints.length,
      },
    },
    indexById,
  };
}

function loadScriptOnce(src, attr, globalKey, ref) {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  if (window[globalKey]) return Promise.resolve(window[globalKey]);
  if (ref.promise) return ref.promise;
  ref.promise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[${attr}]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(window[globalKey] || null), { once: true });
      existing.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.defer = true;
    script.setAttribute(attr, '1');
    script.onload = () => resolve(window[globalKey] || null);
    script.onerror = () => {
      ref.promise = null;
      reject(new Error(`Failed to load ${src}`));
    };
    document.head.appendChild(script);
  });
  return ref.promise;
}

function ensureRadarScript() {
  const ref = { promise: radarScriptPromise };
  const p = loadScriptOnce('/radar-map.js', 'data-cs2-radar-script', 'CS2RadarMap', ref);
  radarScriptPromise = ref.promise;
  return p;
}

async function fetchCuratedIndex() {
  if (curatedIndexCache) return curatedIndexCache;
  if (curatedIndexPromise) return curatedIndexPromise;
  curatedIndexPromise = (async () => {
    const res = await fetch('/data/lineups/index.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    curatedIndexCache = data;
    return data;
  })();
  try {
    return await curatedIndexPromise;
  } finally {
    curatedIndexPromise = null;
  }
}

async function fetchCuratedForSlug(slug) {
  const clean = normalizeMapSlug(slug || 'mirage');
  if (CURATED_MAP_CACHE.has(clean)) return CURATED_MAP_CACHE.get(clean);
  const res = await fetch(`/data/lineups/${encodeURIComponent(clean)}.json`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const rows = (Array.isArray(data?.lineups) ? data.lineups : []).map((row) =>
    normalizeLineupRecord(row, 'curated')
  );
  CURATED_MAP_CACHE.set(clean, rows);
  return rows;
}

async function fetchCuratedForFilter(mapFilter) {
  await fetchCuratedIndex().catch(() => null);
  if (mapFilter === 'all') {
    const allLists = await Promise.all(
      ACTIVE_DUTY_MAPS.map((m) => fetchCuratedForSlug(m.slug).catch(() => []))
    );
    return allLists.flat();
  }
  return fetchCuratedForSlug(mapFilter);
}

async function copyTextWithFallback(text) {
  const clean = String(text || '').trim();
  if (!clean || typeof document === 'undefined') return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(clean);
      return true;
    } catch {}
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = clean;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return Boolean(ok);
  } catch {
    return false;
  }
}

function getAllLoadedCuratedItems() {
  const list = [];
  for (const rows of CURATED_MAP_CACHE.values()) {
    list.push(...rows);
  }
  return list;
}

export function renderLineupsPageHtml(localState, locale = getLocale()) {
  const isFa = locale === 'fa';
  const activeTab = localState.activeTab === 'library' ? 'library' : 'board';
  const mapFilter = normalizeLineupMapFilter(localState.mapFilter);
  const sideFilter = normalizeLineupSideFilter(localState.sideFilter);
  const utilityFilter = normalizeUtilityFilter(localState.utilityFilter);
  const sourceFilter = normalizeSourceFilter(localState.sourceFilter);
  const query = String(localState.query || '');

  const personalItems = Array.isArray(localState.personalItems)
    ? localState.personalItems.map((it) => normalizeLineupRecord(it, 'personal'))
    : [];
  const curatedItems = Array.isArray(localState.curatedItems)
    ? localState.curatedItems.map((it) => normalizeLineupRecord(it, 'curated'))
    : [];

  const combined = [...personalItems, ...curatedItems];
  const filtered = filterLineups(combined, {
    map: mapFilter,
    side: sideFilter,
    utilityType: utilityFilter,
    source: sourceFilter,
    query,
  });

  const selectedLineup =
    filtered.find((it) => it.id === localState.selectedId) || filtered[0] || null;
  const activeRadarSlug = selectedLineup
    ? selectedLineup.slug
    : mapFilter === 'all'
      ? 'mirage'
      : mapFilter;
  const activeMapMeta = ACTIVE_DUTY_MAPS.find((m) => m.slug === activeRadarSlug) || ACTIVE_DUTY_MAPS[0];
  const isMultiLevelMap = ['nuke', 'vertigo', 'train'].includes(activeRadarSlug);
  const activeLevel = isMultiLevelMap
    ? ['all', 'upper', 'lower'].includes(localState.levelFilter)
      ? localState.levelFilter
      : selectedLineup?.land_radar_pos?.level || 'all'
    : 'all';

  const sideOptions = [
    ['all', trLineup(locale, 'lineups.all', isFa ? 'همه' : 'All')],
    ['T', 'T'],
    ['CT', 'CT'],
  ];
  const utilOptions = [
    ['all', trLineup(locale, 'lineups.all', isFa ? 'همه' : 'All')],
    ['smoke', formatUtilityLabel('smoke', isFa)],
    ['flash', formatUtilityLabel('flash', isFa)],
    ['molotov', formatUtilityLabel('molotov', isFa)],
    ['he', 'HE'],
  ];
  const sourceOptions = [
    ['all', trLineup(locale, 'lineups.allSources', isFa ? 'همه منابع' : 'All Sources')],
    ['curated', trLineup(locale, 'lineups.sourceCurated', isFa ? 'مرجع مپ' : 'Reference')],
    ['personal', trLineup(locale, 'lineups.sourcePersonal', isFa ? 'شخصی (Drive)' : 'Personal (Drive)')],
  ];

  const syncBarHtml = !localState.authenticated
    ? `
      <div class="lineups-sync-banner">
        <div class="lineups-sync-banner__copy">
          <strong>${esc(trLineup(locale, 'lineups.refReadyTitle', isFa ? 'کتابخانهٔ مرجع آماده است — برای لاین‌آپ‌های شخصی وارد شوید' : 'Reference library ready — sign in for personal lineups'))}</strong>
          <span>${esc(trLineup(locale, 'lineups.refReadyDesc', isFa ? 'تمامی ۵۴ لاین‌آپ مرجع ۹ مپ فعال هستند. برای ذخیره و همگام‌سازی لاین‌آپ‌های شخصی روی Google Drive وارد حساب شوید.' : 'All 54 curated reference lineups across 9 maps work offline or signed out. Sign in to sync personal lineups from Google Drive.'))}</span>
        </div>
        <button type="button" class="btn btn--primary btn--sm" data-lineups-action="sign-in">${esc(trLineup(locale, 'lineups.signInGoogle', isFa ? 'ورود با گوگل' : 'Sign in with Google'))}</button>
      </div>`
    : !localState.driveConnected
      ? `
        <div class="lineups-sync-banner">
          <div class="lineups-sync-banner__copy">
            <strong>${esc(trLineup(locale, 'lineups.syncDriveTitle', isFa ? 'همگام‌سازی لاین‌آپ‌های شخصی با Google Drive' : 'Sync Personal Lineups with Google Drive'))}</strong>
            <span>${esc(trLineup(locale, 'lineups.syncDriveDesc', isFa ? 'لاین‌آپ‌های شخصی شما در پوشهٔ CS2 Data (فایل lineups.json) ذخیره و از داخل رادار دمو اضافه می‌شوند.' : 'Personal lineups saved from demo radar events are stored in your CS2 Data/lineups.json file.'))}</span>
          </div>
          <button type="button" class="btn btn--accent-outline btn--sm" data-lineups-action="connect-drive">${esc(trLineup(locale, 'lineups.connectDrive', isFa ? 'اتصال Google Drive' : 'Connect Google Drive'))}</button>
        </div>`
      : '';

  const mapChipsHtml = [
    `<button type="button" class="lineups-map-chip${mapFilter === 'all' ? ' is-active' : ''}" data-lineups-map="all" aria-pressed="${mapFilter === 'all' ? 'true' : 'false'}">${esc(trLineup(locale, 'lineups.allMaps', isFa ? 'همهٔ مپ‌ها' : 'All Maps'))}</button>`,
    ...ACTIVE_DUTY_MAPS.map((m) => {
      const active = mapFilter === m.slug;
      const personalCount = personalItems.filter((it) => it.slug === m.slug).length;
      const countBadge = personalCount > 0 ? `<span class="lineups-map-chip__badge">${esc(fmtDigits(personalCount))}</span>` : '';
      return `<button type="button" class="lineups-map-chip${active ? ' is-active' : ''}" data-lineups-map="${esc(m.slug)}" aria-pressed="${active ? 'true' : 'false'}">
        <img class="lineups-map-chip__thumb" src="${esc(getMapThumbnailUrl(m.slug))}" alt="" width="34" height="20" loading="lazy">
        <span class="dir-ltr">${esc(m.label)}</span>
        ${countBadge}
      </button>`;
    }),
  ].join('');

  const hasActiveFilters =
    mapFilter !== 'mirage' ||
    sideFilter !== 'all' ||
    utilityFilter !== 'all' ||
    sourceFilter !== 'all' ||
    Boolean(query.trim());

  const cardsHtml = filtered.length
    ? filtered
        .map((lp) => {
          const isSel = selectedLineup && lp.id === selectedLineup.id;
          const isPersonal = lp.source === 'personal';
          const isConfirming = isPersonal && localState.confirmDeleteId === lp.id;
          const title = getLineupLocalizedTitle(lp, isFa);
          const routeText =
            lp.from_callout && lp.to_callout
              ? `${lp.from_callout} → ${lp.to_callout}`
              : lp.to_callout || lp.from_callout || formatMapLabel(lp.slug);
          const utilLabel = formatUtilityLabel(lp.utility_type, isFa);
          const throwShort = formatThrowTypeLabel(lp.throw_type, isFa);

          return `
            <article class="lineup-card${isSel ? ' is-selected' : ''}" data-select-lineup="${esc(lp.id)}" tabindex="0" role="button" aria-pressed="${isSel ? 'true' : 'false'}">
              <div class="lineup-card__top">
                <div class="lineup-card__badges">
                  <span class="lineup-badge lineup-badge--util is-${esc(lp.utility_type)}">${esc(utilLabel)}</span>
                  <span class="lineup-badge lineup-badge--side is-${esc(lp.side.toLowerCase())}">${esc(lp.side)}</span>
                  <span class="lineup-badge lineup-badge--source ${isPersonal ? 'is-personal' : 'is-curated'}">${esc(
                    isPersonal
                      ? trLineup(locale, 'lineups.badgePersonal', isFa ? 'شخصی' : 'Personal')
                      : trLineup(locale, 'lineups.badgeRef', isFa ? 'مرجع' : 'Ref')
                  )}</span>
                </div>
                ${mapFilter === 'all' ? `<span class="lineup-card__map dir-ltr">${esc(formatMapLabel(lp.slug))}</span>` : ''}
              </div>
              <h3 class="lineup-card__title">${esc(title)}</h3>
              <div class="lineup-card__route">
                <span class="dir-ltr">${esc(routeText)}</span>
                <span class="lineup-card__throw">${esc(throwShort)}</span>
              </div>
              ${
                isPersonal
                  ? `<div class="lineup-card__actions">
                      ${
                        isConfirming
                          ? `<button type="button" class="btn btn--danger btn--sm" data-confirm-delete-lineup="${esc(lp.id)}">${esc(trLineup(locale, 'lineups.confirmDeleteBtn', isFa ? 'حذف قطعی' : 'Confirm Delete'))}</button>
                             <button type="button" class="btn btn--ghost btn--sm" data-cancel-delete-lineup>${esc(trLineup(locale, 'lineups.cancelBtn', isFa ? 'انصراف' : 'Cancel'))}</button>`
                          : `<button type="button" class="btn btn--ghost btn--sm lineup-card__del-btn" data-delete-lineup="${esc(lp.id)}" aria-label="${esc(trLineup(locale, 'lineups.deletePersonalLineupAria', isFa ? 'حذف لاین‌آپ شخصی' : 'Delete personal lineup'))}">${esc(trLineup(locale, 'lineups.deleteBtn', isFa ? 'حذف' : 'Delete'))}</button>`
                      }
                    </div>`
                  : ''
              }
            </article>`;
        })
        .join('')
    : renderEmptyState({
        title: trLineup(locale, 'lineups.emptyTitle', isFa ? 'لاین‌آپی با این فیلترها پیدا نشد' : 'No lineups match these filters'),
        description:
          sourceFilter === 'personal' && !localState.driveConnected
            ? trLineup(
                locale,
                'lineups.emptyPersonalDesc',
                isFa
                  ? 'برای مشاهدهٔ لاین‌آپ‌های شخصی ذخیره‌شده، گوگل درایو را متصل کنید یا از رادار دمو یک پرتاب موفق ذخیره کنید.'
                  : 'Connect Google Drive to load your saved personal lineups, or star a successful throw in any match radar.'
              )
            : trLineup(
                locale,
                'lineups.emptyFilterDesc',
                isFa
                  ? 'فیلتر مپ، ساید، نوع یوتیلیتی یا عبارت جستجو را تغییر دهید.'
                  : 'Try broadening your map, side, utility type, or callout search filters.'
              ),
        ctaLabel: trLineup(locale, 'lineups.resetFilters', isFa ? 'بازنشانی فیلترها' : 'Reset Filters'),
        ctaAction: 'reset-filters',
      });

  const detailHtml = selectedLineup
    ? (() => {
        const title = getLineupLocalizedTitle(selectedLineup, isFa);
        const aimCue = getLineupLocalizedCue(selectedLineup, isFa);
        const cmd = String(selectedLineup.practice_cmd || '').trim();
        const isCopied = localState.copiedId === selectedLineup.id;
        const standLvl = selectedLineup.stand_radar_pos?.level;
        const landLvl = selectedLineup.land_radar_pos?.level;
        const throwWord = trLineup(locale, 'lineups.floorThrow', isFa ? 'مبدأ' : 'Throw');
        const landWord = trLineup(locale, 'lineups.floorLand', isFa ? 'فرود' : 'Land');
        const levelMetaText =
          standLvl || landLvl
            ? `${standLvl ? `${throwWord}: ${standLvl}` : ''}${standLvl && landLvl ? ' · ' : ''}${landLvl ? `${landWord}: ${landLvl}` : ''}`
            : '';

        return `
          <div class="lineup-detail">
            <div class="lineup-detail__head">
              <div>
                <div class="lineup-detail__meta">
                  <span class="lineup-badge lineup-badge--util is-${esc(selectedLineup.utility_type)}">${esc(formatUtilityLabel(selectedLineup.utility_type, isFa))}</span>
                  <span class="lineup-badge lineup-badge--side is-${esc(selectedLineup.side.toLowerCase())}">${esc(selectedLineup.side)}</span>
                  <span class="lineup-badge lineup-badge--source ${selectedLineup.source === 'personal' ? 'is-personal' : 'is-curated'}">${esc(
                    selectedLineup.source === 'personal'
                      ? trLineup(locale, 'lineups.badgePersonalArchive', isFa ? 'ذخیره‌شده از دمو / شخصی' : 'Personal Archive')
                      : trLineup(locale, 'lineups.badgeCalibratedRef', isFa ? 'مرجع کالیبره‌شده' : 'Calibrated Reference')
                  )}</span>
                </div>
                <h2 class="lineup-detail__title">${esc(title)}</h2>
              </div>
              <span class="lineup-detail__tick">${esc(selectedLineup.tickrate_note || 'CS2 Subtick')}</span>
            </div>

            <div class="lineup-detail__specs">
              <div class="lineup-spec">
                <span class="lineup-spec__label">${esc(trLineup(locale, 'lineups.specTrajectory', isFa ? 'مسیر پرتاب' : 'Trajectory'))}</span>
                <strong class="lineup-spec__val dir-ltr">${esc(`${selectedLineup.from_callout || '—'} → ${selectedLineup.to_callout || '—'}`)}</strong>
              </div>
              <div class="lineup-spec">
                <span class="lineup-spec__label">${esc(trLineup(locale, 'lineups.specThrowStyle', isFa ? 'نحوهٔ پرتاب' : 'Throw Style'))}</span>
                <strong class="lineup-spec__val">${esc(formatThrowTypeLabel(selectedLineup.throw_type, isFa))}</strong>
              </div>
              ${
                levelMetaText
                  ? `<div class="lineup-spec">
                      <span class="lineup-spec__label">${esc(trLineup(locale, 'lineups.specFloor', isFa ? 'طبقه / سطح' : 'Floor / Deck'))}</span>
                      <strong class="lineup-spec__val dir-ltr">${esc(levelMetaText)}</strong>
                    </div>`
                  : ''
              }
            </div>

            ${
              aimCue
                ? `<div class="lineup-detail__cue">
                    <span class="lineup-spec__label">${esc(trLineup(locale, 'lineups.specAimCue', isFa ? 'نقطهٔ نشانه و راهنمای پرتاب' : 'Aim Cue & Setup'))}</span>
                    <p>${esc(aimCue)}</p>
                  </div>`
                : ''
            }

            ${
              selectedLineup.notes && selectedLineup.notes !== aimCue
                ? `<div class="lineup-detail__cue">
                    <span class="lineup-spec__label">${esc(trLineup(locale, 'lineups.specNotes', isFa ? 'یادداشت شخصی' : 'Notes'))}</span>
                    <p>${esc(selectedLineup.notes)}</p>
                  </div>`
                : ''
            }

            <div class="lineup-practice-box">
              <div class="lineup-practice-box__top">
                <span class="lineup-spec__label">${esc(trLineup(locale, 'lineups.specConsoleCmd', isFa ? 'دستور تمرین کنسول CS2 (Practice Server)' : 'CS2 Practice Console Command'))}</span>
                ${
                  cmd
                    ? `<button type="button" class="btn btn--primary btn--sm" data-copy-cmd="${esc(selectedLineup.id)}">
                        ${esc(
                          isCopied
                            ? trLineup(locale, 'lineups.copiedCmd', isFa ? 'کپی شد ✓' : 'Copied ✓')
                            : trLineup(locale, 'lineups.copyCmd', isFa ? 'کپی دستور تمرین' : 'Copy Practice Cmd')
                        )}
                      </button>`
                    : ''
                }
              </div>
              <code class="lineup-practice-cmd dir-ltr">${esc(
                cmd || trLineup(locale, 'lineups.noCmdRecorded', isFa ? 'دستور setpos برای این مورد ثبت نشده است.' : 'No setpos command recorded for this lineup.')
              )}</code>
            </div>
          </div>`;
      })()
    : '';

  const personalStrats = Array.isArray(localState.personalStrats) ? localState.personalStrats : [];
  const activeTodoIdSet = new Set(Array.isArray(localState.activeTodoIds) ? localState.activeTodoIds : []);
  const stratMapFilter = String(localState.stratMapFilter || 'all').toLowerCase();
  const stratSearchQ = String(localState.stratSearch || '').trim().toLowerCase();
  const availableStratMaps = Array.from(
    new Set(personalStrats.map((st) => String(st.slug || '').trim().toLowerCase()).filter(Boolean))
  ).sort();
  const filteredPersonalStrats = personalStrats.filter((st) => {
    const slug = String(st.slug || '').trim().toLowerCase();
    if (stratMapFilter !== 'all' && slug !== stratMapFilter) return false;
    if (!stratSearchQ) return true;
    const hay = `${st.title || ''} ${slug} ${formatMapLabel(slug)} ${st.notes || ''} ${st.side || ''}`.toLowerCase();
    return hay.includes(stratSearchQ);
  });
  const personalStratsPanelHtml =
    activeTab !== 'board'
      ? ''
      : !localState.authenticated
        ? `
          <section class="sb-personal-panel" aria-label="${esc(trLineup(locale, 'lineups.boardDriveAria', isFa ? 'ذخیرهٔ استراتژی‌های شخصی در گوگل درایو' : 'Personal Drive Strategy Storage'))}">
            <div class="lineups-sync-banner">
              <div class="lineups-sync-banner__copy">
                <strong>${esc(trLineup(locale, 'lineups.boardAuthTitle', isFa ? 'ذخیرهٔ استراتژی‌های شخصی روی Google Drive (CS2 Data/strats.json)' : 'Save Personal Strategies to Google Drive (CS2 Data/strats.json)'))}</strong>
                <span>${esc(trLineup(locale, 'lineups.boardAuthDesc', isFa ? 'تختهٔ تاکتیک هم‌اکنون با خروجی PNG و JSON آماده است؛ برای ذخیرهٔ ابری در پوشهٔ شخصی گوگل درایو وارد حساب شوید.' : 'The strat board works offline right now with PNG & JSON export. Sign in to sync personal strategies in your private CS2 Data/strats.json.'))}</span>
              </div>
              <button type="button" class="btn btn--primary btn--sm" data-lineups-action="sign-in">${esc(trLineup(locale, 'lineups.signInGoogle', isFa ? 'ورود با گوگل' : 'Sign in with Google'))}</button>
            </div>
          </section>`
        : !localState.driveConnected
          ? `
            <section class="sb-personal-panel" aria-label="${esc(trLineup(locale, 'lineups.boardDriveAria', isFa ? 'ذخیرهٔ استراتژی‌های شخصی در گوگل درایو' : 'Personal Drive Strategy Storage'))}">
              <div class="lineups-sync-banner">
                <div class="lineups-sync-banner__copy">
                  <strong>${esc(trLineup(locale, 'lineups.boardConnectTitle', isFa ? 'اتصال پوشهٔ CS2 Data برای آرشیو استراتژی‌های شخصی' : 'Connect CS2 Data Folder for Personal Strategies'))}</strong>
                  <span>${esc(trLineup(locale, 'lineups.boardConnectDesc', isFa ? 'تاکتیک‌های شخصی شما منحصراً در فایل strats.json داخل Google Drive خودتان نگهداری می‌شوند.' : 'Your personal strats stay completely private inside your CS2 Data/strats.json file on Google Drive.'))}</span>
                </div>
                <button type="button" class="btn btn--accent-outline btn--sm" data-lineups-action="connect-drive">${esc(trLineup(locale, 'lineups.connectDrive', isFa ? 'اتصال Google Drive' : 'Connect Google Drive'))}</button>
              </div>
            </section>`
          : `
            <section class="sb-personal-panel sb-personal-card" aria-label="${esc(trLineup(locale, 'lineups.personalStratsAria', isFa ? 'آرشیو شخصی strats.json روی Google Drive' : 'Personal Google Drive Strats (strats.json)'))}">
              <div class="sb-personal-card__head">
                <div class="sb-personal-card__title-wrap">
                  <strong class="sb-personal-card__title">${esc(trLineup(locale, 'lineups.personalStratsTitle', isFa ? 'استراتژی‌های شخصی من (CS2 Data/strats.json)' : 'My Personal Strats (CS2 Data/strats.json)'))}</strong>
                  <span class="text-xs text-muted">${esc(
                    trLineup(
                      locale,
                      'lineups.personalStratsCount',
                      isFa
                        ? `${fmtDigits(personalStrats.length)} تاکتیک ذخیره‌شده در فضای خصوصی شما`
                        : `${personalStrats.length} saved personal strat${personalStrats.length === 1 ? '' : 's'} in private Drive`,
                      { count: isFa ? fmtDigits(personalStrats.length) : personalStrats.length }
                    )
                  )}</span>
                </div>
                <div class="sb-personal-card__actions">
                  <button type="button" class="btn btn--primary btn--sm" data-board-action="save-personal" ${localState.savingStrat || localState.refreshingStrats ? 'disabled' : ''}>${esc(
                    localState.savingStrat
                      ? trLineup(locale, 'lineups.saving', isFa ? 'در حال ذخیره...' : 'Saving...')
                      : localState.activeBoardStratId
                        ? trLineup(locale, 'lineups.updateInDrive', isFa ? 'ذخیرهٔ تغییرات در درایو' : 'Update in Drive')
                        : trLineup(locale, 'lineups.saveToDrive', isFa ? 'ذخیره در Google Drive' : 'Save to Drive')
                  )}</button>
                  ${
                    localState.activeBoardStratId
                      ? `<button type="button" class="btn btn--accent-outline btn--sm" data-board-action="save-as-new" ${localState.savingStrat || localState.refreshingStrats ? 'disabled' : ''}>${esc(trLineup(locale, 'lineups.saveAsNew', isFa ? 'ذخیره با شناسهٔ جدید' : 'Save as New'))}</button>`
                      : ''
                  }
                  <button type="button" class="btn btn--accent-outline btn--sm" data-board-action="convert-to-todo" ${localState.savingStrat || localState.refreshingStrats || localState.convertingTodo ? 'disabled' : ''}>${esc(
                    localState.convertingTodo
                      ? trLineup(locale, 'lineups.convertingTodoBtn', isFa ? 'در حال افزودن...' : 'Adding...')
                      : trLineup(locale, 'lineups.convertToTodoBtn', isFa ? 'تبدیل به تمرین To-Do' : 'Convert to To-Do')
                  )}</button>
                  <button type="button" class="btn btn--ghost btn--sm" data-board-action="refresh-strats" ${localState.refreshingStrats || localState.savingStrat || localState.convertingTodo ? 'disabled' : ''}>${esc(
                    localState.refreshingStrats
                      ? trLineup(locale, 'lineups.refreshingStratsBtn', isFa ? 'در حال بروزرسانی...' : 'Refreshing...')
                      : trLineup(locale, 'lineups.refreshStratsBtn', isFa ? 'بروزرسانی' : 'Refresh')
                  )}</button>
                  <button type="button" class="btn btn--ghost btn--sm" data-board-action="new-board">${esc(trLineup(locale, 'lineups.newBoard', isFa ? 'تختهٔ جدید' : 'New Board'))}</button>
                </div>
              </div>
              ${
                personalStrats.length
                  ? `<div class="sb-saved-filter-bar">
                      <input
                        type="search"
                        class="sb-saved-filter-search"
                        data-board-strat-search
                        value="${esc(localState.stratSearch || '')}"
                        placeholder="${esc(trLineup(locale, 'lineups.stratSearchPlaceholder', isFa ? 'جستجو در طرح‌های ذخیره‌شده...' : 'Search saved strats...'))}"
                        aria-label="${esc(trLineup(locale, 'lineups.stratSearchAria', isFa ? 'جستجو در استراتژی‌های شخصی' : 'Search personal strategies'))}"
                      />
                      ${
                        availableStratMaps.length > 1
                          ? `<select class="sb-saved-filter-select" data-board-strat-map-filter aria-label="${esc(trLineup(locale, 'lineups.stratMapFilterAria', isFa ? 'فیلتر بر اساس نقشه' : 'Filter saved strats by map'))}">
                              <option value="all"${stratMapFilter === 'all' ? ' selected' : ''}>${esc(trLineup(locale, 'lineups.stratMapFilterAll', isFa ? 'همهٔ نقشه‌ها' : 'All Maps'))}</option>
                              ${availableStratMaps
                                .map(
                                  (slug) =>
                                    `<option value="${esc(slug)}"${stratMapFilter === slug ? ' selected' : ''}>${esc(formatMapLabel(slug))}</option>`
                                )
                                .join('')}
                            </select>`
                          : ''
                      }
                    </div>
                    ${
                      filteredPersonalStrats.length
                        ? `<div class="sb-saved-list" role="list">
                            ${filteredPersonalStrats
                              .map((st) => {
                                const isActive = st.id === localState.activeBoardStratId;
                                const isConfDel = localState.confirmDeleteStratId === st.id;
                                const isRenaming = localState.renamingStratId === st.id;
                                const sTitle = String(st.title || '').trim() || `${formatMapLabel(st.slug)} (${st.side || 'T'})`;
                                const itemCnt = Array.isArray(st.items)
                                  ? st.items.length
                                  : Array.isArray(st.layers?.suggested)
                                    ? st.layers.suggested.length
                                    : 0;
                                const beforeCnt = Array.isArray(st.beforeItems)
                                  ? st.beforeItems.length
                                  : Array.isArray(st.layers?.actual)
                                    ? st.layers.actual.length
                                    : 0;
                                const extraLayerCnt =
                                  (Array.isArray(st.utilityItems) ? st.utilityItems.length : Array.isArray(st.layers?.utility) ? st.layers.utility.length : 0) +
                                  (Array.isArray(st.sightlineItems) ? st.sightlineItems.length : Array.isArray(st.layers?.sightlines) ? st.layers.sightlines.length : 0) +
                                  (Array.isArray(st.timingItems) ? st.timingItems.length : Array.isArray(st.layers?.timing) ? st.layers.timing.length : 0);
                                const v2Badge = beforeCnt > 0
                                  ? trLineup(locale, 'lineups.badgeBeforeAfter', isFa ? 'قبل/بعد' : 'Before/After')
                                  : extraLayerCnt > 0
                                    ? trLineup(locale, 'lineups.badgeV2Layers', isFa ? 'چندلایه' : 'Multi-layer')
                                    : '';
                                const hasActiveTodo = Boolean(st.linked_todo_id && activeTodoIdSet.has(String(st.linked_todo_id)));
                                if (isRenaming) {
                                  return `
                                    <div class="sb-saved-pill is-renaming${isActive ? ' is-active' : ''}" role="listitem">
                                      <form class="sb-saved-pill__rename-form" data-board-rename-form="${esc(st.id)}">
                                        <span class="lineup-badge lineup-badge--side is-${esc(String(st.side || 'T').toLowerCase())}">${esc(st.side || 'T')}</span>
                                        <input
                                          type="text"
                                          class="sb-saved-pill__rename-input"
                                          data-board-rename-input
                                          maxlength="100"
                                          value="${esc(localState.renameStratValue)}"
                                          aria-label="${esc(trLineup(locale, 'lineups.renameInputAria', isFa ? 'نام جدید استراتژی' : 'New strategy title'))}"
                                          required
                                        />
                                        <button type="submit" class="btn btn--primary btn--sm" ${localState.savingStrat ? 'disabled' : ''}>${esc(trLineup(locale, 'lineups.renameSaveBtn', isFa ? 'ثبت' : 'Save'))}</button>
                                        <button type="button" class="btn btn--ghost btn--sm" data-board-cancel-rename>${esc(trLineup(locale, 'lineups.cancelBtn', isFa ? 'انصراف' : 'Cancel'))}</button>
                                      </form>
                                    </div>`;
                                }
                                return `
                                  <div class="sb-saved-pill${isActive ? ' is-active' : ''}" role="listitem">
                                    <button type="button" class="sb-saved-pill__main" data-board-load-strat="${esc(st.id)}">
                                      <span class="lineup-badge lineup-badge--side is-${esc(String(st.side || 'T').toLowerCase())}">${esc(st.side || 'T')}</span>
                                      <span class="sb-saved-pill__name">${esc(sTitle)}</span>
                                      ${v2Badge ? `<span class="sb-saved-pill__badge">${esc(v2Badge)}</span>` : ''}
                                      ${hasActiveTodo ? `<span class="sb-saved-pill__badge sb-saved-pill__badge--todo">${esc(trLineup(locale, 'lineups.badgeTodoLinked', isFa ? 'To-Do فعال' : 'To-Do active'))}</span>` : ''}
                                      <span class="sb-saved-pill__meta dir-ltr">${esc(formatMapLabel(st.slug))} · ${esc(fmtDigits(itemCnt))}</span>
                                    </button>
                                    <div class="sb-saved-pill__actions">
                                      ${
                                        isConfDel
                                          ? `<button type="button" class="btn btn--danger btn--sm" data-board-confirm-del="${esc(st.id)}">${esc(trLineup(locale, 'lineups.confirmDeleteBtn', isFa ? 'حذف قطعی' : 'Confirm'))}</button>
                                             <button type="button" class="btn btn--ghost btn--sm" data-board-cancel-del>${esc(trLineup(locale, 'lineups.cancelBtn', isFa ? 'انصراف' : 'Cancel'))}</button>`
                                          : `<button type="button" class="sb-saved-pill__edit" data-board-rename-strat="${esc(st.id)}" aria-label="${esc(trLineup(locale, 'lineups.renamePersonalStratAria', isFa ? 'تغییر نام استراتژی شخصی' : 'Rename personal strat'))}" title="${esc(trLineup(locale, 'lineups.renameBtn', isFa ? 'تغییر نام' : 'Rename'))}">✎</button>
                                             <button type="button" class="sb-saved-pill__del" data-board-del-strat="${esc(st.id)}" aria-label="${esc(trLineup(locale, 'lineups.deletePersonalStratAria', isFa ? 'حذف استراتژی شخصی' : 'Delete personal strat'))}" title="${esc(trLineup(locale, 'lineups.deleteBtn', isFa ? 'حذف' : 'Delete'))}">×</button>`
                                      }
                                    </div>
                                  </div>`;
                              })
                              .join('')}
                          </div>`
                        : `<p class="text-xs text-muted" style="margin:0;">${esc(trLineup(locale, 'lineups.noFilteredStratsHint', isFa ? 'طرحی با فیلتر یا جستجوی فعلی پیدا نشد.' : 'No saved strategies match your current filter or search.'))}</p>`
                    }`
                  : `<p class="text-xs text-muted" style="margin:0;">${esc(trLineup(locale, 'lineups.noPersonalStratsHint', isFa ? 'هنوز استراتژی شخصی در Google Drive ذخیره نشده است. روی نقشه رسم کنید و دکمهٔ «ذخیره در Google Drive» را بزنید.' : 'No personal strats saved yet. Draw on the board and click "Save to Drive".'))}</p>`
              }
            </section>`;

  const bodyContentHtml =
    activeTab === 'board'
      ? `${personalStratsPanelHtml}
         <section class="lineups-strat-host" id="lineups-strat-board-host" aria-label="${esc(trLineup(locale, 'lineups.boardSectionAria', isFa ? 'تختهٔ تاکتیک' : 'Tactical Strat Board'))}"></section>`
      : `${syncBarHtml}

      <section class="lineups-filters-card" aria-label="${esc(trLineup(locale, 'lineups.filtersAria', isFa ? 'فیلترهای لاین‌آپ' : 'Lineup filters'))}">`;

  return `
    <div class="lineups-page">
      <header class="lineups-head">
        <div>
          <h1 class="lineups-head__title">${esc(
            activeTab === 'board'
              ? trLineup(locale, 'lineups.pageTitleBoard', isFa ? 'تختهٔ تاکتیک تیمی' : 'Tactical Strat Board')
              : trLineup(locale, 'lineups.pageTitleLibrary', isFa ? 'کتابخانهٔ لاین‌آپ یوتیلیتی' : 'Grenade Lineups Library')
          )}</h1>
          <p class="lineups-head__sub">${esc(
            activeTab === 'board'
              ? trLineup(
                  locale,
                  'lineups.pageSubBoard',
                  isFa
                    ? 'طراحی مسیر حمله و دفاع، قرار دادن مهره‌های T1..T5 / CT1..CT5 و یوتیلیتی روی نقشه با خروجی فوری PNG و JSON.'
                    : 'Draw execute paths, place T1..T5 / CT1..CT5 player tokens and utility markers on calibrated maps, and export PNG or JSON.'
                )
              : trLineup(
                  locale,
                  'lineups.pageSubLibrary',
                  isFa
                    ? 'اسموک، فلش، مولوتف و HE مرجع روی ۹ مپ رقابتی به همراه لاین‌آپ‌های شخصی ذخیره‌شده از دموها؛ نمایش مسیر پرتاب روی رادار ۲بعدی و کپی دستور تمرین.'
                    : 'Calibrated smokes, flashes, molotovs, and HEs across 9 Active Duty maps plus your personal demo lineups — with 2D throw trajectories and one-click console commands.'
                )
          )}</p>
        </div>
        <div class="lineups-head__summary">
          <div class="lineups-tabs" role="tablist" aria-label="${esc(trLineup(locale, 'lineups.tabListAria', isFa ? 'نمای صفحه تخته تاکتیک' : 'Strat board view mode'))}">
            <button type="button" role="tab" class="lineups-tab-btn${activeTab === 'board' ? ' is-active' : ''}" data-lineups-tab="board" aria-selected="${activeTab === 'board' ? 'true' : 'false'}">${esc(trLineup(locale, 'lineups.tabBoard', isFa ? 'تختهٔ تاکتیک' : 'Strat Board'))}</button>
            <button type="button" role="tab" class="lineups-tab-btn${activeTab === 'library' ? ' is-active' : ''}" data-lineups-tab="library" aria-selected="${activeTab === 'library' ? 'true' : 'false'}">${esc(trLineup(locale, 'lineups.tabLibrary', isFa ? 'کتابخانهٔ لاین‌آپ' : 'Lineup Library'))}</button>
          </div>
          ${
            activeTab === 'library'
              ? `<span class="lineups-count-pill">${esc(
                  trLineup(
                    locale,
                    'lineups.shownCount',
                    isFa
                      ? `${fmtDigits(filtered.length)} لاین‌آپ نمایش‌داده‌شده`
                      : `${filtered.length} lineup${filtered.length === 1 ? '' : 's'} shown`,
                    { count: isFa ? fmtDigits(filtered.length) : filtered.length }
                  )
                )}</span>`
              : ''
          }
        </div>
      </header>

      ${
        activeTab === 'board'
          ? bodyContentHtml
          : `${bodyContentHtml}
        <div class="lineups-map-strip" role="group" aria-label="${esc(trLineup(locale, 'lineups.mapGroupAria', isFa ? 'فیلتر مپ' : 'Filter by map'))}">
          ${mapChipsHtml}
        </div>

        <div class="lineups-controls-row">
          <div class="lineups-seg-group">
            <span class="lineups-ctrl-label">${esc(trLineup(locale, 'lineups.sideLabel', isFa ? 'ساید' : 'Side'))}</span>
            <div class="lineups-seg" role="group" aria-label="${esc(trLineup(locale, 'lineups.sideGroupAria', isFa ? 'فیلتر ساید' : 'Filter by side'))}">
              ${sideOptions
                .map(
                  ([val, lbl]) =>
                    `<button type="button" class="lineups-seg__btn${sideFilter === val ? ' is-active' : ''}${val === 'CT' ? ' is-ct' : val === 'T' ? ' is-t' : ''}" data-lineups-side="${val}" aria-pressed="${sideFilter === val ? 'true' : 'false'}">${esc(lbl)}</button>`
                )
                .join('')}
            </div>
          </div>

          <div class="lineups-seg-group">
            <span class="lineups-ctrl-label">${esc(trLineup(locale, 'lineups.utilLabel', isFa ? 'یوتیلیتی' : 'Utility'))}</span>
            <div class="lineups-seg" role="group" aria-label="${esc(trLineup(locale, 'lineups.utilGroupAria', isFa ? 'فیلتر نوع یوتیلیتی' : 'Filter by utility'))}">
              ${utilOptions
                .map(
                  ([val, lbl]) =>
                    `<button type="button" class="lineups-seg__btn${utilityFilter === val ? ' is-active' : ''}" data-lineups-utility="${val}" aria-pressed="${utilityFilter === val ? 'true' : 'false'}">${esc(lbl)}</button>`
                )
                .join('')}
            </div>
          </div>

          <div class="lineups-seg-group">
            <span class="lineups-ctrl-label">${esc(trLineup(locale, 'lineups.sourceLabel', isFa ? 'منبع' : 'Source'))}</span>
            <div class="lineups-seg" role="group" aria-label="${esc(trLineup(locale, 'lineups.sourceGroupAria', isFa ? 'فیلتر منبع' : 'Filter by source'))}">
              ${sourceOptions
                .map(
                  ([val, lbl]) =>
                    `<button type="button" class="lineups-seg__btn${sourceFilter === val ? ' is-active' : ''}" data-lineups-source="${val}" aria-pressed="${sourceFilter === val ? 'true' : 'false'}">${esc(lbl)}</button>`
                )
                .join('')}
            </div>
          </div>

          <div class="lineups-search-wrap">
            <label class="sr-only" for="lineups-search-input">${esc(trLineup(locale, 'lineups.searchLabel', isFa ? 'جستجوی کال‌اوت یا نام لاین‌آپ' : 'Search callouts or lineup name'))}</label>
            <input
              id="lineups-search-input"
              type="search"
              class="lineups-search-input"
              data-lineups-search
              value="${esc(query)}"
              placeholder="${esc(trLineup(locale, 'lineups.searchPlaceholder', isFa ? 'جستجوی کال‌اوت (مثلاً Window، B Site...)' : 'Search callout or lineup (e.g. Window, A Site...)'))}"
            />
            ${
              hasActiveFilters
                ? `<button type="button" class="btn btn--ghost btn--sm" data-lineups-action="reset-filters">${esc(trLineup(locale, 'lineups.resetShort', isFa ? 'پاک‌سازی' : 'Reset'))}</button>`
                : ''
            }
          </div>
        </div>
      </section>

      <div class="lineups-workspace">
        <section class="lineups-list-panel" aria-label="${esc(trLineup(locale, 'lineups.listAria', isFa ? 'فهرست لاین‌آپ‌ها' : 'Lineups list'))}">
          ${
            localState.loadingCurated && !filtered.length
              ? `<div class="stack stack--sm"><div class="skeleton" style="height:88px"></div><div class="skeleton" style="height:88px"></div><div class="skeleton" style="height:88px"></div></div>`
              : `<div class="lineups-cards-list">${cardsHtml}</div>`
          }
        </section>

        <section class="lineups-stage-panel" aria-label="${esc(trLineup(locale, 'lineups.radarSectionAria', isFa ? 'رادار مسیر پرتاب و جزئیات' : 'Throw trajectory radar and details'))}">
          <div class="lineups-radar-card">
            <div class="lineups-radar-card__head">
              <div class="lineups-radar-card__title-group">
                <h2 class="lineups-radar-card__title dir-ltr">${esc(activeMapMeta.label)}</h2>
                <span class="text-xs text-muted">${esc(
                  selectedLineup
                    ? trLineup(
                        locale,
                        'lineups.hintPinsLegend',
                        isFa
                          ? 'دایرهٔ پررنگ: محل ایستادن (Throw) · آیکون نارنجک: محل فرود'
                          : 'Ring pin: Stand / Throw origin · Grenade icon: Landing spot'
                      )
                    : trLineup(
                        locale,
                        'lineups.hintSelectLineup',
                        isFa
                          ? 'روی هر نقطهٔ یوتیلیتی روی رادار یا کارت کلیک کنید'
                          : 'Select any lineup card or grenade marker on the radar'
                      )
                )}</span>
              </div>
              <div class="lineups-radar-card__tools">
                ${
                  isMultiLevelMap
                    ? `<div class="lineups-level-seg" role="group" aria-label="${esc(trLineup(locale, 'lineups.floorGroupAria', isFa ? 'انتخاب طبقه مپ' : 'Select map floor'))}">
                        <button type="button" class="lineups-level-btn${activeLevel === 'all' ? ' is-active' : ''}" data-lineups-level="all">${esc(trLineup(locale, 'lineups.floorAll', isFa ? 'هر دو' : 'All'))}</button>
                        <button type="button" class="lineups-level-btn${activeLevel === 'upper' ? ' is-active' : ''}" data-lineups-level="upper">${esc(trLineup(locale, 'lineups.floorUpper', isFa ? 'بالا' : 'Upper'))}</button>
                        <button type="button" class="lineups-level-btn${activeLevel === 'lower' ? ' is-active' : ''}" data-lineups-level="lower">${esc(trLineup(locale, 'lineups.floorLower', isFa ? 'پایین' : 'Lower'))}</button>
                      </div>`
                    : ''
                }
                <button type="button" class="btn btn--ghost btn--sm" data-lineups-action="open-fullscreen">${esc(trLineup(locale, 'lineups.fullscreen', isFa ? 'تمام‌صفحه' : 'Fullscreen'))}</button>
              </div>
            </div>

            <div id="lineups-radar-canvas" class="lineups-radar-canvas-host" data-active-map="${esc(activeRadarSlug)}">
              <div class="skeleton" style="aspect-ratio:1/1;width:100%"></div>
            </div>

            <div class="lineups-radar-legend">
              <span class="lineups-leg-item"><i class="lineups-leg-dot is-smoke"></i>${esc(formatUtilityLabel('smoke', isFa))}</span>
              <span class="lineups-leg-item"><i class="lineups-leg-dot is-flash"></i>${esc(formatUtilityLabel('flash', isFa))}</span>
              <span class="lineups-leg-item"><i class="lineups-leg-dot is-molotov"></i>${esc(formatUtilityLabel('molotov', isFa))}</span>
              <span class="lineups-leg-item"><i class="lineups-leg-dot is-he"></i>${esc(formatUtilityLabel('he', isFa))}</span>
            </div>
          </div>

          ${detailHtml}
        </section>
      </div>`
      }
    </div>`;
}

export async function mount(ctx) {
  const container = ctx?.container;
  if (!container) return { unmount: () => {} };

  let disposed = false;
  let lastRadarDataset = null;
  let lastRadarViewState = null;
  let lastSelectedEvent = null;
  let mapLineupsOnRadar = [];
  let copyTimer = null;
  let stratBoardCtrl = null;
  const pendingPersonalDraft =
    typeof consumePendingStratBoardDraft === 'function'
      ? consumePendingStratBoardDraft('personal')
      : null;
  let savedBoardDoc = pendingPersonalDraft || null;

  const initialMap = normalizeLineupMapFilter(
    pendingPersonalDraft?.slug || ctx?.query?.map || 'mirage'
  );

  const rawDeepLinkStratId = String(ctx?.query?.stratId || '').trim();
  let pendingDeepLinkStratId = /^[A-Za-z0-9_-]{4,80}$/.test(rawDeepLinkStratId) ? rawDeepLinkStratId : '';

  const localState = {
    activeTab: pendingPersonalDraft || pendingDeepLinkStratId ? 'board' : (ctx?.query?.tab === 'library' ? 'library' : 'board'),
    mapFilter: initialMap,
    sideFilter: normalizeLineupSideFilter(ctx?.query?.side || 'all'),
    utilityFilter: normalizeUtilityFilter(ctx?.query?.utility || 'all'),
    sourceFilter: normalizeSourceFilter(ctx?.query?.source || 'all'),
    query: String(ctx?.query?.q || ''),
    selectedId: String(ctx?.query?.id || ''),
    levelFilter: null,
    curatedItems: [],
    personalItems: Array.isArray(getState().lineups?.items) ? getState().lineups.items : [],
    personalStrats: Array.isArray(getState().strats?.items) ? getState().strats.items : [],
    activeTodoIds: Array.isArray(getState().todos?.items)
      ? getState().todos.items.map((it) => String(it?.id || '')).filter(Boolean)
      : [],
    activeBoardStratId: '',
    confirmDeleteStratId: '',
    renamingStratId: '',
    renameStratValue: '',
    stratSearch: '',
    stratMapFilter: 'all',
    refreshingStrats: false,
    convertingTodo: false,
    savingStrat: false,
    loadingCurated: true,
    authenticated: isAuthenticated(),
    driveConnected: Boolean(getDriveAccessToken() || getDriveState().connected),
    confirmDeleteId: '',
    copiedId: '',
  };
  let skipBoardCaptureOnce = false;

  const tryApplyDeepLinkStrat = ({ warnIfMissing = false } = {}) => {
    if (!pendingDeepLinkStratId) return false;
    const found = localState.personalStrats.find((it) => String(it.id) === pendingDeepLinkStratId);
    if (found) {
      pendingDeepLinkStratId = '';
      savedBoardDoc = JSON.parse(JSON.stringify(found));
      skipBoardCaptureOnce = true;
      localState.activeTab = 'board';
      localState.activeBoardStratId = found.id;
      localState.mapFilter = normalizeLineupMapFilter(found.slug || localState.mapFilter);
      return true;
    }
    if (warnIfMissing) {
      const loc = getLocale();
      pendingDeepLinkStratId = '';
      toast(
        trLineup(
          loc,
          'lineups.toastStratLinkNotFound',
          loc === 'fa'
            ? 'طرح لینک‌شده در آرشیو Drive پیدا نشد؛ ممکن است حذف شده باشد.'
            : 'Linked strategy was not found in your Drive archive.'
        ),
        'info'
      );
    }
    return false;
  };

  const getFilteredList = () =>
    filterLineups([...localState.personalItems, ...localState.curatedItems], {
      map: localState.mapFilter,
      side: localState.sideFilter,
      utilityType: localState.utilityFilter,
      source: localState.sourceFilter,
      query: localState.query,
    });

  const renderRadarCanvas = async () => {
    if (disposed) return;
    const host = container.querySelector('#lineups-radar-canvas');
    if (!host) return;
    const filtered = getFilteredList();
    const selectedLineup = filtered.find((it) => it.id === localState.selectedId) || filtered[0] || null;
    const activeSlug = selectedLineup
      ? selectedLineup.slug
      : localState.mapFilter === 'all'
        ? 'mirage'
        : localState.mapFilter;

    mapLineupsOnRadar = filtered.filter((it) => it.slug === activeSlug);

    try {
      const radarApi = window.CS2RadarMap || (await ensureRadarScript());
      if (disposed || !radarApi) return;

      const { dataset, indexById } = buildLineupsRadarDataset(activeSlug, mapLineupsOnRadar, radarApi);
      const selectedIdx = selectedLineup && indexById.has(selectedLineup.id) ? indexById.get(selectedLineup.id) : null;
      const selectedEvent =
        selectedIdx !== null
          ? { type: 'utility', idx: selectedIdx, point: dataset.points.utility[selectedIdx] }
          : null;

      const levelFilter = dataset.isMultiLevel
        ? ['all', 'upper', 'lower'].includes(localState.levelFilter)
          ? localState.levelFilter
          : selectedLineup?.land_radar_pos?.level || 'all'
        : 'all';

      const viewState = {
        layers: { kills: false, deaths: false, bomb_plants: false, utility: true },
        levelFilter,
        selectedZone: selectedLineup?.to_callout || '',
        hoveredZone: '',
        selectedEventType: 'utility',
        utilityFilter: {
          subtypes: { smokegrenade: true, flashbang: true, molotov: true, hegrenade: true, decoy: true, other: true },
          failedOnly: false,
        },
      };

      lastRadarDataset = dataset;
      lastRadarViewState = viewState;
      lastSelectedEvent = selectedEvent;

      const svgHtml = radarApi.renderRadarSvgMarkup(dataset, viewState, {
        quality: 'hd',
        selectedEvent,
      });
      host.innerHTML = `<div class="cs2-radar-canvas-box is-expandable">${svgHtml}</div>`;
    } catch (err) {
      host.innerHTML = `<p class="text-xs text-danger">${esc(err?.message || 'Failed to render lineup radar.')}</p>`;
    }
  };

  const render = () => {
    if (disposed) return;
    if (stratBoardCtrl) {
      if (!skipBoardCaptureOnce) {
        savedBoardDoc = stratBoardCtrl.getDocument();
      }
      skipBoardCaptureOnce = false;
      stratBoardCtrl.unmount();
      stratBoardCtrl = null;
    } else {
      skipBoardCaptureOnce = false;
    }

    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    const preserveSelector = activeEl?.matches?.('[data-lineups-search]')
      ? '[data-lineups-search]'
      : activeEl?.matches?.('[data-board-strat-search]')
        ? '[data-board-strat-search]'
        : activeEl?.matches?.('[data-board-rename-input]')
          ? '[data-board-rename-input]'
          : '';
    const selStart = preserveSelector ? activeEl.selectionStart : null;
    const selEnd = preserveSelector ? activeEl.selectionEnd : null;

    container.innerHTML = renderLineupsPageHtml(localState, getLocale());

    if (preserveSelector) {
      const nextInput = container.querySelector(preserveSelector);
      if (nextInput && typeof nextInput.focus === 'function') {
        nextInput.focus();
        if (selStart !== null && typeof nextInput.setSelectionRange === 'function') {
          try {
            nextInput.setSelectionRange(selStart, selEnd);
          } catch {}
        }
      }
    }

    if (localState.activeTab === 'board') {
      const boardHost = container.querySelector('#lineups-strat-board-host');
      if (boardHost) {
        stratBoardCtrl = mountStratBoard(boardHost, {
          mapSlug: localState.mapFilter === 'all' ? 'mirage' : localState.mapFilter,
          initialDoc: savedBoardDoc,
          onChange: (nextDoc) => {
            savedBoardDoc = nextDoc;
          },
        });
      }
      return;
    }

    void renderRadarCanvas();
  };

  const ensureCuratedLoaded = async (mapFilter) => {
    localState.loadingCurated = true;
    try {
      await fetchCuratedForFilter(mapFilter);
      if (disposed) return;
      localState.curatedItems = getAllLoadedCuratedItems();
    } catch {
      if (!disposed) {
        const loc = getLocale();
        toast(trLineup(loc, 'lineups.toastCuratedLoadErr', loc === 'fa' ? 'بارگذاری برخی لاین‌آپ‌های مرجع ناموفق بود.' : 'Could not load curated lineup data.'), 'warn');
      }
    } finally {
      localState.loadingCurated = false;
      if (!disposed) render();
    }
  };

  const hydrate = async () => {
    if (!isAuthenticated()) {
      await restoreSession().catch(() => {});
    }
    if (disposed) return;
    localState.authenticated = isAuthenticated();
    localState.driveConnected = Boolean(getDriveAccessToken() || getDriveState().connected);
    localState.personalItems = Array.isArray(getState().lineups?.items) ? getState().lineups.items : [];
    localState.personalStrats = Array.isArray(getState().strats?.items) ? getState().strats.items : [];
    localState.activeTodoIds = Array.isArray(getState().todos?.items)
      ? getState().todos.items.map((it) => String(it?.id || '')).filter(Boolean)
      : [];
    tryApplyDeepLinkStrat({ warnIfMissing: false });

    await ensureCuratedLoaded(localState.mapFilter);

    if (!disposed && isAuthenticated() && getDriveAccessToken()) {
      await Promise.all([
        loadDriveLineups().catch(() => null),
        loadDriveStrats().catch(() => null),
      ]);
      if (!disposed) {
        localState.personalItems = Array.isArray(getState().lineups?.items) ? getState().lineups.items : [];
        localState.personalStrats = Array.isArray(getState().strats?.items) ? getState().strats.items : [];
        localState.driveConnected = Boolean(getDriveAccessToken() || getDriveState().connected);
        tryApplyDeepLinkStrat({ warnIfMissing: true });
        render();
      }
    }
  };

  const onClick = async (ev) => {
    const target = ev.target;
    if (!target || !target.closest) return;

    const boardLoadBtn = target.closest('[data-board-load-strat]');
    if (boardLoadBtn) {
      const sid = boardLoadBtn.getAttribute('data-board-load-strat') || '';
      const found = localState.personalStrats.find((it) => String(it.id) === sid);
      if (found) {
        savedBoardDoc = JSON.parse(JSON.stringify(found));
        skipBoardCaptureOnce = true;
        localState.activeBoardStratId = found.id;
        localState.confirmDeleteStratId = '';
        localState.renamingStratId = '';
        localState.renameStratValue = '';
        render();
      }
      return;
    }

    const boardRenameBtn = target.closest('[data-board-rename-strat]');
    if (boardRenameBtn) {
      const sid = boardRenameBtn.getAttribute('data-board-rename-strat') || '';
      const found = localState.personalStrats.find((it) => String(it.id) === sid);
      if (found) {
        localState.renamingStratId = found.id;
        localState.renameStratValue = String(found.title || '').trim() || `${formatMapLabel(found.slug)} (${found.side || 'T'})`;
        localState.confirmDeleteStratId = '';
        render();
        const inp = container.querySelector('[data-board-rename-input]');
        if (inp && typeof inp.focus === 'function') {
          inp.focus();
          if (typeof inp.select === 'function') inp.select();
        }
      }
      return;
    }

    if (target.closest('[data-board-cancel-rename]')) {
      localState.renamingStratId = '';
      localState.renameStratValue = '';
      render();
      return;
    }

    const boardConfirmDel = target.closest('[data-board-confirm-del]');
    if (boardConfirmDel) {
      const delSid = boardConfirmDel.getAttribute('data-board-confirm-del') || '';
      localState.confirmDeleteStratId = '';
      const loc = getLocale();
      try {
        await deleteDriveStrat(delSid, { interactiveAuth: true });
        localState.personalStrats = Array.isArray(getState().strats?.items) ? getState().strats.items : [];
        if (localState.activeBoardStratId === delSid) localState.activeBoardStratId = '';
        if (localState.renamingStratId === delSid) {
          localState.renamingStratId = '';
          localState.renameStratValue = '';
        }
        toast(trLineup(loc, 'lineups.toastStratDeleted', loc === 'fa' ? 'استراتژی شخصی از Google Drive حذف شد.' : 'Personal strat deleted from Google Drive.'), 'ok');
      } catch (err) {
        toast(err?.message || trLineup(loc, 'lineups.toastDeleteErr', loc === 'fa' ? 'حذف ناموفق بود.' : 'Delete failed.'), 'danger');
      }
      render();
      return;
    }

    if (target.closest('[data-board-cancel-del]')) {
      localState.confirmDeleteStratId = '';
      render();
      return;
    }

    const boardDelBtn = target.closest('[data-board-del-strat]');
    if (boardDelBtn) {
      localState.confirmDeleteStratId = boardDelBtn.getAttribute('data-board-del-strat') || '';
      localState.renamingStratId = '';
      localState.renameStratValue = '';
      render();
      return;
    }

    const boardActionBtn = target.closest('[data-board-action]');
    if (boardActionBtn) {
      const bAct = boardActionBtn.getAttribute('data-board-action');
      if (bAct === 'new-board') {
        localState.activeBoardStratId = '';
        localState.confirmDeleteStratId = '';
        localState.renamingStratId = '';
        localState.renameStratValue = '';
        savedBoardDoc = {
          slug: localState.mapFilter === 'all' ? 'mirage' : localState.mapFilter,
          side: 'T',
          level: 'upper',
          title: '',
          items: [],
          notes: '',
        };
        skipBoardCaptureOnce = true;
        render();
      } else if (bAct === 'convert-to-todo') {
        const currentDoc = stratBoardCtrl ? stratBoardCtrl.getDocument() : savedBoardDoc;
        const loc = getLocale();
        const todoEntry = buildPracticeTodoFromStrat(currentDoc || {}, {
          locale: loc,
          stratId: localState.activeBoardStratId || '',
        });
        if (!todoEntry) {
          toast(
            trLineup(
              loc,
              'lineups.toastTodoEmptyStrat',
              loc === 'fa'
                ? 'ابتدا عنوانی بنویسید یا المانی روی تخته قرار دهید.'
                : 'Add a title or at least one item on the board first.'
            ),
            'warn'
          );
          return;
        }
        localState.convertingTodo = true;
        render();
        try {
          const res = await addPracticeTodos([todoEntry], { source: 'manual' });
          localState.activeTodoIds = Array.isArray(getState().todos?.items)
            ? getState().todos.items.map((it) => String(it?.id || '')).filter(Boolean)
            : [];
          const addedItem = Array.isArray(res?.added) && res.added.length ? res.added[0] : null;
          if (!addedItem) {
            toast(
              trLineup(
                loc,
                'lineups.toastTodoDuplicate',
                loc === 'fa'
                  ? 'این تاکتیک از قبل در لیست To-Do شما وجود دارد.'
                  : 'This strategy is already in your Practice To-Do list.'
              ),
              'info'
            );
            return;
          }
          if (localState.activeBoardStratId && getDriveAccessToken()) {
            const linkedRes = await upsertDriveStrat(
              {
                ...(currentDoc || {}),
                id: localState.activeBoardStratId,
                linked_todo_id: addedItem.id,
              },
              { interactiveAuth: false }
            ).catch(() => null);
            if (linkedRes?.strats) {
              localState.personalStrats = linkedRes.strats;
            }
            if (linkedRes?.strat) {
              savedBoardDoc = JSON.parse(JSON.stringify(linkedRes.strat));
              skipBoardCaptureOnce = true;
            }
          }
          toast(
            trLineup(
              loc,
              'lineups.toastTodoCreated',
              loc === 'fa'
                ? 'تمرین این تاکتیک به لیست To-Do داشبورد اضافه شد.'
                : 'Strategy added to your dashboard Practice To-Do list.'
            ),
            'ok'
          );
        } catch (err) {
          toast(
            err?.message || trLineup(loc, 'lineups.toastTodoErr', loc === 'fa' ? 'افزودن به لیست To-Do ناموفق بود.' : 'Could not add strategy to To-Do list.'),
            'danger'
          );
        } finally {
          localState.convertingTodo = false;
          if (!disposed) render();
        }
      } else if (bAct === 'refresh-strats') {
        localState.refreshingStrats = true;
        render();
        const loc = getLocale();
        try {
          const loaded = await loadDriveStrats({ forceReload: true, resolveToken: true });
          localState.personalStrats = Array.isArray(loaded)
            ? loaded
            : Array.isArray(getState().strats?.items)
              ? getState().strats.items
              : [];
          toast(
            trLineup(
              loc,
              'lineups.toastStratsRefreshed',
              loc === 'fa'
                ? 'فهرست استراتژی‌های شخصی از Google Drive بروزرسانی شد.'
                : 'Personal strategies refreshed from Google Drive.'
            ),
            'ok'
          );
        } catch (err) {
          toast(err?.message || trLineup(loc, 'lineups.toastDriveConnectErr', loc === 'fa' ? 'اتصال Drive ناموفق بود.' : 'Drive connect failed.'), 'danger');
        } finally {
          localState.refreshingStrats = false;
          if (!disposed) render();
        }
      } else if (bAct === 'save-personal' || bAct === 'save-as-new') {
        if (!stratBoardCtrl) return;
        const currentDoc = stratBoardCtrl.getDocument();
        localState.savingStrat = true;
        render();
        const loc = getLocale();
        try {
          const payload = {
            ...currentDoc,
            id: bAct === 'save-as-new' ? '' : (localState.activeBoardStratId || ''),
          };
          const savedRes = await upsertDriveStrat(payload, { interactiveAuth: true });
          localState.personalStrats = Array.isArray(savedRes?.strats) ? savedRes.strats : [];
          if (savedRes?.strat?.id) {
            localState.activeBoardStratId = savedRes.strat.id;
            savedBoardDoc = JSON.parse(JSON.stringify(savedRes.strat));
            skipBoardCaptureOnce = true;
          }
          toast(
            trLineup(
              loc,
              'lineups.toastStratSaved',
              loc === 'fa'
                ? 'استراتژی شخصی با موفقیت در CS2 Data/strats.json ذخیره شد.'
                : 'Personal strat saved to CS2 Data/strats.json.'
            ),
            'ok'
          );
        } catch (err) {
          toast(err?.message || trLineup(loc, 'lineups.toastDriveSaveErr', loc === 'fa' ? 'ذخیره در Google Drive ناموفق بود.' : 'Drive save failed.'), 'danger');
        } finally {
          localState.savingStrat = false;
          if (!disposed) render();
        }
      }
      return;
    }

    const tabBtn = target.closest('[data-lineups-tab]');
    if (tabBtn) {
      const nextTab = tabBtn.getAttribute('data-lineups-tab') === 'board' ? 'board' : 'library';
      if (nextTab !== localState.activeTab) {
        localState.activeTab = nextTab;
        render();
      }
      return;
    }

    const delConfirmBtn = target.closest('[data-confirm-delete-lineup]');
    if (delConfirmBtn) {
      ev.stopPropagation();
      const delId = delConfirmBtn.getAttribute('data-confirm-delete-lineup');
      localState.confirmDeleteId = '';
      const loc = getLocale();
      try {
        await deleteDriveLineup(delId, { interactiveAuth: true });
        localState.personalItems = Array.isArray(getState().lineups?.items) ? getState().lineups.items : [];
        if (localState.selectedId === delId) localState.selectedId = '';
        toast(trLineup(loc, 'lineups.toastLineupDeleted', loc === 'fa' ? 'لاین‌آپ شخصی حذف شد.' : 'Personal lineup deleted.'), 'ok');
      } catch (err) {
        toast(err?.message || trLineup(loc, 'lineups.toastDeleteErr', loc === 'fa' ? 'حذف ناموفق بود.' : 'Delete failed.'), 'danger');
      }
      render();
      return;
    }

    if (target.closest('[data-cancel-delete-lineup]')) {
      ev.stopPropagation();
      localState.confirmDeleteId = '';
      render();
      return;
    }

    const delBtn = target.closest('[data-delete-lineup]');
    if (delBtn) {
      ev.stopPropagation();
      localState.confirmDeleteId = delBtn.getAttribute('data-delete-lineup') || '';
      render();
      return;
    }

    const copyBtn = target.closest('[data-copy-cmd]');
    if (copyBtn) {
      const lineupId = copyBtn.getAttribute('data-copy-cmd');
      const filtered = getFilteredList();
      const found = filtered.find((it) => it.id === lineupId) || filtered[0];
      if (found?.practice_cmd) {
        const ok = await copyTextWithFallback(found.practice_cmd);
        const loc = getLocale();
        if (ok) {
          localState.copiedId = found.id;
          clearTimeout(copyTimer);
          copyTimer = setTimeout(() => {
            if (!disposed) {
              localState.copiedId = '';
              render();
            }
          }, 2200);
          toast(
            trLineup(
              loc,
              'lineups.toastCmdCopied',
              loc === 'fa'
                ? 'دستور تمرین در کلیپ‌بورد کپی شد.'
                : 'Practice console command copied.'
            ),
            'ok'
          );
          render();
        } else {
          toast(
            trLineup(
              loc,
              'lineups.toastCmdBlocked',
              loc === 'fa'
                ? 'دسترسی به کلیپ‌بورد مسدود شد.'
                : 'Clipboard copy was blocked.'
            ),
            'warn'
          );
        }
      }
      return;
    }

    const mapBtn = target.closest('[data-lineups-map]');
    if (mapBtn) {
      const nextMap = normalizeLineupMapFilter(mapBtn.getAttribute('data-lineups-map'));
      if (nextMap !== localState.mapFilter) {
        localState.mapFilter = nextMap;
        localState.selectedId = '';
        localState.levelFilter = null;
        localState.confirmDeleteId = '';
        if (nextMap === 'all' || !CURATED_MAP_CACHE.has(nextMap)) {
          await ensureCuratedLoaded(nextMap);
        } else {
          render();
        }
      }
      return;
    }

    const sideBtn = target.closest('[data-lineups-side]');
    if (sideBtn) {
      localState.sideFilter = normalizeLineupSideFilter(sideBtn.getAttribute('data-lineups-side'));
      localState.confirmDeleteId = '';
      render();
      return;
    }

    const utilBtn = target.closest('[data-lineups-utility]');
    if (utilBtn) {
      localState.utilityFilter = normalizeUtilityFilter(utilBtn.getAttribute('data-lineups-utility'));
      localState.confirmDeleteId = '';
      render();
      return;
    }

    const sourceBtn = target.closest('[data-lineups-source]');
    if (sourceBtn) {
      localState.sourceFilter = normalizeSourceFilter(sourceBtn.getAttribute('data-lineups-source'));
      localState.confirmDeleteId = '';
      render();
      return;
    }

    const levelBtn = target.closest('[data-lineups-level]');
    if (levelBtn) {
      const lvl = levelBtn.getAttribute('data-lineups-level');
      localState.levelFilter = ['all', 'upper', 'lower'].includes(lvl) ? lvl : 'all';
      render();
      return;
    }

    const cardEl = target.closest('[data-select-lineup]');
    if (cardEl) {
      const nextId = cardEl.getAttribute('data-select-lineup') || '';
      if (nextId && nextId !== localState.selectedId) {
        localState.selectedId = nextId;
        localState.levelFilter = null;
        localState.confirmDeleteId = '';
        render();
      }
      return;
    }

    const ptEl = target.closest('#lineups-radar-canvas [data-pt-type="utility"][data-pt-idx]');
    if (ptEl) {
      const idx = Number(ptEl.getAttribute('data-pt-idx'));
      const hit = Number.isInteger(idx) && mapLineupsOnRadar[idx] ? mapLineupsOnRadar[idx] : null;
      if (hit && hit.id !== localState.selectedId) {
        localState.selectedId = hit.id;
        localState.levelFilter = null;
        localState.confirmDeleteId = '';
        render();
      }
      return;
    }

    const actEl = target.closest('[data-lineups-action], [data-action]');
    if (!actEl) return;
    const act = actEl.getAttribute('data-lineups-action') || actEl.getAttribute('data-action');

    if (act === 'reset-filters') {
      localState.mapFilter = 'mirage';
      localState.sideFilter = 'all';
      localState.utilityFilter = 'all';
      localState.sourceFilter = 'all';
      localState.query = '';
      localState.selectedId = '';
      localState.levelFilter = null;
      localState.confirmDeleteId = '';
      await ensureCuratedLoaded('mirage');
    } else if (act === 'sign-in') {
      try {
        await signInWithGoogle({ locale: getLocale() });
        await hydrate();
      } catch (err) {
        toast(err?.message || 'Google sign-in failed', 'danger');
      }
    } else if (act === 'connect-drive') {
      const loc = getLocale();
      try {
        await connectPersonalDrive(false);
        localState.driveConnected = Boolean(getDriveAccessToken() || getDriveState().connected);
        await Promise.all([
          loadDriveLineups({ forceReload: true }).catch(() => null),
          loadDriveStrats({ forceReload: true }).catch(() => null),
        ]);
        localState.personalItems = Array.isArray(getState().lineups?.items) ? getState().lineups.items : [];
        localState.personalStrats = Array.isArray(getState().strats?.items) ? getState().strats.items : [];
        render();
      } catch (err) {
        toast(err?.message || trLineup(loc, 'lineups.toastDriveConnectErr', loc === 'fa' ? 'اتصال Drive ناموفق بود.' : 'Drive connect failed.'), 'danger');
      }
    } else if (act === 'open-fullscreen') {
      if (window.CS2RadarMap?.openRadarFullscreen && lastRadarDataset) {
        window.CS2RadarMap.openRadarFullscreen(lastRadarDataset, lastRadarViewState || {}, {
          locale: getLocale(),
          selectedEvent: lastSelectedEvent,
        });
      }
    }
  };

  const onInput = (ev) => {
    const renameInp = ev.target?.closest?.('[data-board-rename-input]');
    if (renameInp) {
      localState.renameStratValue = renameInp.value || '';
      return;
    }
    const stratSearchInp = ev.target?.closest?.('[data-board-strat-search]');
    if (stratSearchInp) {
      localState.stratSearch = stratSearchInp.value || '';
      localState.confirmDeleteStratId = '';
      render();
      return;
    }
    const inp = ev.target?.closest?.('[data-lineups-search]');
    if (!inp) return;
    localState.query = inp.value || '';
    localState.confirmDeleteId = '';
    render();
  };

  const onChange = (ev) => {
    const mapSel = ev.target?.closest?.('[data-board-strat-map-filter]');
    if (!mapSel) return;
    localState.stratMapFilter = String(mapSel.value || 'all').toLowerCase();
    localState.confirmDeleteStratId = '';
    render();
  };

  const onSubmit = async (ev) => {
    const form = ev.target?.closest?.('[data-board-rename-form]');
    if (!form) return;
    ev.preventDefault();
    const sid = form.getAttribute('data-board-rename-form') || '';
    const loc = getLocale();
    const trimmed = String(localState.renameStratValue || '').replace(/[<>]/g, '').trim().slice(0, 100);
    if (!trimmed) {
      toast(
        trLineup(
          loc,
          'lineups.toastStratTitleEmpty',
          loc === 'fa' ? 'عنوان استراتژی نمی‌تواند خالی باشد.' : 'Strategy title cannot be empty.'
        ),
        'warn'
      );
      return;
    }
    localState.savingStrat = true;
    render();
    try {
      const savedRes = await renameDriveStrat(sid, trimmed, { interactiveAuth: true });
      localState.personalStrats = Array.isArray(savedRes?.strats) ? savedRes.strats : [];
      if (localState.activeBoardStratId === sid && savedRes?.strat?.title) {
        const baseDoc = stratBoardCtrl ? stratBoardCtrl.getDocument() : (savedBoardDoc || savedRes.strat);
        savedBoardDoc = { ...baseDoc, title: savedRes.strat.title };
        skipBoardCaptureOnce = true;
      }
      localState.renamingStratId = '';
      localState.renameStratValue = '';
      toast(
        trLineup(
          loc,
          'lineups.toastStratRenamed',
          loc === 'fa' ? 'نام استراتژی شخصی در Google Drive بروزرسانی شد.' : 'Personal strat renamed in Google Drive.'
        ),
        'ok'
      );
    } catch (err) {
      toast(
        err?.message || trLineup(loc, 'lineups.toastStratRenameErr', loc === 'fa' ? 'تغییر نام ناموفق بود.' : 'Rename failed.'),
        'danger'
      );
    } finally {
      localState.savingStrat = false;
      if (!disposed) render();
    }
  };

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape' && localState.renamingStratId) {
      ev.preventDefault();
      localState.renamingStratId = '';
      localState.renameStratValue = '';
      render();
      return;
    }
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const card = ev.target?.closest?.('.lineup-card[data-select-lineup]');
    if (card) {
      ev.preventDefault();
      const nextId = card.getAttribute('data-select-lineup') || '';
      if (nextId) {
        localState.selectedId = nextId;
        localState.levelFilter = null;
        localState.confirmDeleteId = '';
        render();
      }
    }
  };

  container.addEventListener('click', onClick);
  container.addEventListener('input', onInput);
  container.addEventListener('change', onChange);
  container.addEventListener('submit', onSubmit);
  container.addEventListener('keydown', onKeyDown);

  const unsubStore = subscribe(() => {
    if (disposed) return;
    localState.authenticated = isAuthenticated();
    localState.personalItems = Array.isArray(getState().lineups?.items) ? getState().lineups.items : [];
    localState.personalStrats = Array.isArray(getState().strats?.items) ? getState().strats.items : [];
    localState.activeTodoIds = Array.isArray(getState().todos?.items)
      ? getState().todos.items.map((it) => String(it?.id || '')).filter(Boolean)
      : [];
    render();
  }, ['lineups', 'strats', 'todos', 'session']);

  const unsubDrive = subscribeDriveState(() => {
    if (disposed) return;
    const wasConnected = localState.driveConnected;
    localState.driveConnected = Boolean(getDriveAccessToken() || getDriveState().connected);
    if (!wasConnected && localState.driveConnected && getDriveAccessToken()) {
      void Promise.all([
        loadDriveLineups().catch(() => null),
        loadDriveStrats().catch(() => null),
      ])
        .then(() => {
          if (disposed) return;
          localState.personalItems = Array.isArray(getState().lineups?.items) ? getState().lineups.items : [];
          localState.personalStrats = Array.isArray(getState().strats?.items) ? getState().strats.items : [];
          render();
        })
        .catch(() => {});
      return;
    }
    render();
  });

  render();
  void hydrate();

  return {
    unmount: () => {
      disposed = true;
      clearTimeout(copyTimer);
      if (stratBoardCtrl) {
        stratBoardCtrl.unmount();
        stratBoardCtrl = null;
      }
      container.removeEventListener('click', onClick);
      container.removeEventListener('input', onInput);
      container.removeEventListener('change', onChange);
      container.removeEventListener('submit', onSubmit);
      container.removeEventListener('keydown', onKeyDown);
      unsubStore();
      unsubDrive();
    },
  };
}
