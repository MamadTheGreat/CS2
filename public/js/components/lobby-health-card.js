/* MatchMind CS2 — Lobby Health (VAC / Game Ban Tracker) Component & Scanner
 * Action 6.1.3: Computes accurate per-match & team-separated ban statistics across
 * demo-backed personal matches, sharing an in-memory snapshot between /dashboard and /matches.
 * Zero browser storage: Drive tokens, overviews, and ban records stay strictly in RAM.
 */
import { rpc } from '../core/api.js';
import { getActivePlayer, isAuthenticated } from '../core/auth.js';
import {
  connectPersonalDrive,
  getDriveAccessToken,
  readPersonalDemoFileJson,
} from '../core/drive.js';
import {
  esc,
  fmtDigits,
  fmtNum,
  getLocale,
  t,
  toast,
  toPersianDigits,
} from '../core/ui.js';
import {
  computeScoreboardRows,
  extractMatchScoreboardSteamIds,
  findDemoFocusPlayer,
} from '../pages/matches/matches-data.js';

const OVERVIEW_RAM_CACHE = new Map();
const BAN_RECORD_RAM_CACHE = new Map();
const BAN_RECORD_TTL_MS = 10 * 60_000;
const BATCH_MAX = 100;
const DRIVE_CONCURRENCY = 3;

const SNAPSHOT_LISTENERS = new Set();
let LAST_SNAPSHOT = createEmptySnapshot();
let activeScanPromise = null;

function createEmptySnapshot() {
  return {
    status: 'idle', // idle | loading | ready | unavailable | error | no_demos | drive_disconnected
    progress: { done: 0, total: 0 },
    totalMatches: 0,
    demoMatches: 0,
    scannedMatches: 0,
    matchesWithBans: 0,
    matchesWithEnemyBan: 0,
    matchesWithTeammateBan: 0,
    matchesWithOtherBan: 0,
    cleanMatches: 0,
    affectedPct: null,
    uniqueBannedTotal: 0,
    uniqueBannedEnemies: 0,
    uniqueBannedTeammates: 0,
    uniqueBannedOthers: 0,
    teammateBanAppearances: 0,
    enemyBanAppearances: 0,
    otherBanAppearances: 0,
    bannedMatchIds: [],
    byMatchId: {},
    updatedAt: 0,
    message: '',
  };
}

function isPlayerFlagged(rec) {
  if (!rec || typeof rec !== 'object') return false;
  return Boolean(
    rec.vacBanned ||
      Number(rec.numberOfVacBans || 0) > 0 ||
      Number(rec.numberOfGameBans || 0) > 0
  );
}

function locNumStr(value, locale) {
  const s = fmtDigits(value);
  return locale === 'fa' ? toPersianDigits(s) : s;
}

function trHealth(locale, key, vars, fallback) {
  if (getLocale() === locale) {
    const resolved = t(`lobbyHealth.${key}`, vars || {}, '');
    if (resolved && !resolved.startsWith('lobbyHealth.')) return resolved;
  }
  return fallback;
}

function notifySnapshotListeners() {
  for (const fn of SNAPSHOT_LISTENERS) {
    try {
      fn(LAST_SNAPSHOT);
    } catch {}
  }
}

export function getCachedLobbyHealthSnapshot() {
  return LAST_SNAPSHOT;
}

export function subscribeLobbyHealth(fn) {
  if (typeof fn !== 'function') return () => {};
  SNAPSHOT_LISTENERS.add(fn);
  return () => {
    SNAPSHOT_LISTENERS.delete(fn);
  };
}

export function resetLobbyHealthCacheForTest() {
  OVERVIEW_RAM_CACHE.clear();
  BAN_RECORD_RAM_CACHE.clear();
  LAST_SNAPSHOT = createEmptySnapshot();
  activeScanPromise = null;
}

/**
 * Pure aggregation helper — computes exact per-match and unique-player ban health stats.
 * Safe against duplicate rows, missing teams, missing SteamIDs, and legacy matches without demos.
 */
export function computeLobbyHealthSummary(
  matches = [],
  overviewsByMatchId = {},
  bansById = {},
  focusPlayer = null
) {
  const list = Array.isArray(matches) ? matches : [];
  const totalMatches = list.length;
  let demoMatches = 0;
  let scannedMatches = 0;
  let matchesWithBans = 0;
  let matchesWithEnemyBan = 0;
  let matchesWithTeammateBan = 0;
  let matchesWithOtherBan = 0;
  let teammateBanAppearances = 0;
  let enemyBanAppearances = 0;
  let otherBanAppearances = 0;

  const uniqueEnemies = new Set();
  const uniqueTeammates = new Set();
  const uniqueOthers = new Set();
  const uniqueAll = new Set();
  const bannedMatchIds = [];
  const byMatchId = {};

  const getOverview = (mid) => {
    if (!overviewsByMatchId) return null;
    if (overviewsByMatchId instanceof Map) return overviewsByMatchId.get(mid) || null;
    return overviewsByMatchId[mid] || null;
  };

  for (const m of list) {
    if (!m || typeof m !== 'object') continue;
    const mid = String(m.id || '').trim();
    const hasOverviewFile = Boolean(m?.demoArchive?.overviewFileId);
    const overview = mid ? getOverview(mid) : null;
    if (hasOverviewFile || overview) demoMatches += 1;
    if (!overview || !Array.isArray(overview.players) || !overview.players.length) continue;

    scannedMatches += 1;
    const focus = findDemoFocusPlayer(overview, m, focusPlayer);
    const rows = computeScoreboardRows(overview.players, focus, 0);

    const seenInMatch = new Set();
    let matchTeammates = 0;
    let matchEnemies = 0;
    let matchOthers = 0;
    let matchVac = 0;
    let matchGame = 0;

    for (const row of rows) {
      const sid = row?.steamId64 || '';
      if (!sid || seenInMatch.has(sid)) continue;
      seenInMatch.add(sid);
      // Do not count the focus player against their own lobby health breakdown
      if (row.relation === 'self') continue;
      const rec = bansById && typeof bansById === 'object' ? bansById[sid] : null;
      if (!isPlayerFlagged(rec)) continue;

      const hasVac = Boolean(rec.vacBanned || Number(rec.numberOfVacBans || 0) > 0);
      const hasGame = Number(rec.numberOfGameBans || 0) > 0;
      if (hasVac) matchVac += 1;
      if (hasGame) matchGame += 1;
      uniqueAll.add(sid);

      if (row.relation === 'teammate') {
        matchTeammates += 1;
        teammateBanAppearances += 1;
        uniqueTeammates.add(sid);
      } else if (row.relation === 'enemy') {
        matchEnemies += 1;
        enemyBanAppearances += 1;
        uniqueEnemies.add(sid);
      } else {
        matchOthers += 1;
        otherBanAppearances += 1;
        uniqueOthers.add(sid);
      }
    }

    const matchTotal = matchTeammates + matchEnemies + matchOthers;
    const hasBan = matchTotal > 0;
    if (mid) {
      byMatchId[mid] = {
        total: matchTotal,
        teammates: matchTeammates,
        enemies: matchEnemies,
        others: matchOthers,
        vacCount: matchVac,
        gameCount: matchGame,
        hasBan,
      };
    }

    if (hasBan) {
      matchesWithBans += 1;
      if (mid) bannedMatchIds.push(mid);
      if (matchEnemies > 0) matchesWithEnemyBan += 1;
      if (matchTeammates > 0) matchesWithTeammateBan += 1;
      if (matchOthers > 0) matchesWithOtherBan += 1;
    }
  }

  const cleanMatches = Math.max(0, scannedMatches - matchesWithBans);
  const affectedPct =
    scannedMatches > 0 ? Math.round((matchesWithBans / scannedMatches) * 1000) / 10 : null;

  return {
    totalMatches,
    demoMatches,
    scannedMatches,
    matchesWithBans,
    matchesWithEnemyBan,
    matchesWithTeammateBan,
    matchesWithOtherBan,
    cleanMatches,
    affectedPct,
    uniqueBannedTotal: uniqueAll.size,
    uniqueBannedEnemies: uniqueEnemies.size,
    uniqueBannedTeammates: uniqueTeammates.size,
    uniqueBannedOthers: uniqueOthers.size,
    teammateBanAppearances,
    enemyBanAppearances,
    otherBanAppearances,
    bannedMatchIds,
    byMatchId,
  };
}

/**
 * Seeds the in-memory caches from a single opened match detail view so
 * navigating back to /matches or /dashboard immediately reflects scanned bans.
 */
export function recordMatchBanResult(matchId, overviewDoc, bansById, matches = [], focusPlayer = null) {
  const mid = String(matchId || '').trim();
  if (!mid || !overviewDoc || typeof overviewDoc !== 'object') return;
  const target = Array.isArray(matches) ? matches.find((m) => String(m?.id || '') === mid) : null;
  const fileId = String(target?.demoArchive?.overviewFileId || '').trim();
  if (fileId) OVERVIEW_RAM_CACHE.set(fileId, overviewDoc);

  const now = Date.now();
  if (bansById && typeof bansById === 'object') {
    for (const [sid, rec] of Object.entries(bansById)) {
      if (rec && typeof rec === 'object') {
        BAN_RECORD_RAM_CACHE.set(sid, { record: rec, expiresAt: now + BAN_RECORD_TTL_MS });
      }
    }
  }

  if (LAST_SNAPSHOT.status === 'ready') {
    const overviews = {};
    const cachedBans = {};
    for (const m of Array.isArray(matches) ? matches : []) {
      const mId = String(m?.id || '').trim();
      const fId = String(m?.demoArchive?.overviewFileId || '').trim();
      if (mId && fId && OVERVIEW_RAM_CACHE.has(fId)) {
        overviews[mId] = OVERVIEW_RAM_CACHE.get(fId);
      }
    }
    for (const [sid, entry] of BAN_RECORD_RAM_CACHE.entries()) {
      if (now < entry.expiresAt) cachedBans[sid] = entry.record;
    }
    const summary = computeLobbyHealthSummary(matches, overviews, cachedBans, focusPlayer);
    LAST_SNAPSHOT = {
      ...LAST_SNAPSHOT,
      ...summary,
      updatedAt: now,
    };
    notifySnapshotListeners();
  }
}

export async function scanLobbyHealthForMatches(
  matches = [],
  { force = false, focusPlayer = null, onProgress = null } = {}
) {
  if (activeScanPromise && !force) return activeScanPromise;

  const list = Array.isArray(matches) ? matches : [];
  const demoList = list.filter((m) => Boolean(m?.demoArchive?.overviewFileId));
  if (!demoList.length) {
    LAST_SNAPSHOT = {
      ...createEmptySnapshot(),
      status: 'no_demos',
      totalMatches: list.length,
      demoMatches: 0,
      updatedAt: Date.now(),
    };
    notifySnapshotListeners();
    return LAST_SNAPSHOT;
  }

  if (!getDriveAccessToken()) {
    LAST_SNAPSHOT = {
      ...createEmptySnapshot(),
      status: 'drive_disconnected',
      totalMatches: list.length,
      demoMatches: demoList.length,
      updatedAt: Date.now(),
    };
    notifySnapshotListeners();
    return LAST_SNAPSHOT;
  }

  const run = (async () => {
    LAST_SNAPSHOT = {
      ...LAST_SNAPSHOT,
      status: 'loading',
      totalMatches: list.length,
      demoMatches: demoList.length,
      progress: { done: 0, total: demoList.length },
      message: '',
    };
    notifySnapshotListeners();
    if (typeof onProgress === 'function') onProgress(LAST_SNAPSHOT);

    const overviewsByMatchId = {};
    let done = 0;

    // 1) Read overview.json docs from Drive with bounded concurrency (RAM cached)
    const queue = demoList.slice();
    const workers = Array.from({ length: Math.min(DRIVE_CONCURRENCY, queue.length) }, async () => {
      while (queue.length) {
        const m = queue.shift();
        const mid = String(m?.id || '').trim();
        const fid = String(m?.demoArchive?.overviewFileId || '').trim();
        try {
          let doc = fid ? OVERVIEW_RAM_CACHE.get(fid) || null : null;
          if (!doc && fid) {
            doc = await readPersonalDemoFileJson(fid);
            if (doc && typeof doc === 'object') {
              OVERVIEW_RAM_CACHE.set(fid, doc);
            }
          }
          if (mid && doc && typeof doc === 'object') {
            overviewsByMatchId[mid] = doc;
          }
        } catch {}
        done += 1;
        LAST_SNAPSHOT = {
          ...LAST_SNAPSHOT,
          progress: { done, total: demoList.length },
        };
        if (typeof onProgress === 'function') onProgress(LAST_SNAPSHOT);
      }
    });
    await Promise.all(workers);

    // 2) Gather unique SteamID64s across all loaded overviews
    const allSteamIdsSet = new Set();
    for (const ov of Object.values(overviewsByMatchId)) {
      for (const sid of extractMatchScoreboardSteamIds(ov)) {
        allSteamIdsSet.add(sid);
      }
    }
    const allSteamIds = [...allSteamIdsSet];
    const now = Date.now();
    const bansById = {};
    const toFetch = [];
    for (const sid of allSteamIds) {
      const hit = BAN_RECORD_RAM_CACHE.get(sid);
      if (!force && hit && now < hit.expiresAt) {
        bansById[sid] = hit.record;
      } else {
        toFetch.push(sid);
      }
    }

    // 3) Query POST /api/steam/player-bans in chunks of <= 100
    let apiUnavailable = false;
    let apiError = false;
    let errMsg = '';
    for (let i = 0; i < toFetch.length; i += BATCH_MAX) {
      const chunk = toFetch.slice(i, i + BATCH_MAX);
      try {
        const res = await rpc('steamPlayerBans', { steamIds: chunk, force: Boolean(force) });
        if (res?.bans && typeof res.bans === 'object') {
          const ts = Date.now();
          for (const [sid, rec] of Object.entries(res.bans)) {
            if (!rec || typeof rec !== 'object') continue;
            BAN_RECORD_RAM_CACHE.set(sid, { record: rec, expiresAt: ts + BAN_RECORD_TTL_MS });
            bansById[sid] = rec;
          }
        }
        if (res?.available === false && res?.code === 'steam_api_key_missing') {
          apiUnavailable = true;
          errMsg = String(res.message || '');
          break;
        }
        if (!res?.ok) {
          apiError = true;
          errMsg = String(res?.error || res?.message || '');
        }
      } catch (err) {
        apiError = true;
        errMsg = String(err?.message || '');
      }
    }

    if (apiUnavailable && Object.keys(bansById).length === 0) {
      LAST_SNAPSHOT = {
        ...createEmptySnapshot(),
        status: 'unavailable',
        totalMatches: list.length,
        demoMatches: demoList.length,
        scannedMatches: 0,
        message: errMsg,
        updatedAt: Date.now(),
      };
      notifySnapshotListeners();
      return LAST_SNAPSHOT;
    }

    if (apiError && Object.keys(bansById).length === 0 && toFetch.length > 0) {
      LAST_SNAPSHOT = {
        ...createEmptySnapshot(),
        status: 'error',
        totalMatches: list.length,
        demoMatches: demoList.length,
        scannedMatches: 0,
        message: errMsg,
        updatedAt: Date.now(),
      };
      notifySnapshotListeners();
      return LAST_SNAPSHOT;
    }

    const summary = computeLobbyHealthSummary(list, overviewsByMatchId, bansById, focusPlayer);
    LAST_SNAPSHOT = {
      ...createEmptySnapshot(),
      status: 'ready',
      ...summary,
      progress: { done: demoList.length, total: demoList.length },
      updatedAt: Date.now(),
      message: '',
    };
    notifySnapshotListeners();
    return LAST_SNAPSHOT;
  })();

  activeScanPromise = run;
  try {
    return await run;
  } finally {
    if (activeScanPromise === run) activeScanPromise = null;
  }
}

export function renderLobbyHealthCardHtml(
  snapshot = LAST_SNAPSHOT,
  {
    variant = 'archive', // 'archive' | 'dashboard'
    locale = getLocale(),
    matches = [],
    driveConnected = true,
    onlyBanned = false,
  } = {}
) {
  const isFa = locale === 'fa';
  const s = snapshot || createEmptySnapshot();
  const demoCount = Array.isArray(matches) && matches.length
    ? matches.filter((m) => Boolean(m?.demoArchive?.overviewFileId)).length
    : Number(s.demoMatches || 0);
  const title = trHealth(locale, 'title', null, isFa ? 'سلامت مسابقات (بن‌های ثبت‌شده)' : 'Lobby Health (Recorded Bans)');
  const sub = trHealth(
    locale,
    'subtitle',
    null,
    isFa ? 'بررسی وضعیت VAC و Game Ban در دموهای شخصی شما' : 'Track VAC & Game bans across your personal demo lobbies'
  );

  if (demoCount === 0 && s.status !== 'ready') {
    return `
      <section class="lobby-health lobby-health--${esc(variant)}" data-lobby-health-state="no_demos" dir="${isFa ? 'rtl' : 'ltr'}" aria-label="${esc(title)}">
        <div class="lobby-health__head">
          <div class="lobby-health__titles">
            <h3 class="lobby-health__title">${esc(title)}</h3>
            <p class="lobby-health__sub">${esc(trHealth(locale, 'noDemosDesc', null, isFa ? 'برای بررسی سلامت مسابقات حداقل یک فایل دمو (.dem) آپلود کنید.' : 'Upload at least one .dem replay to check lobby health and bans.'))}</p>
          </div>
        </div>
      </section>`;
  }

  if (s.status === 'loading') {
    const doneTxt = locNumStr(s.progress?.done ?? 0, locale);
    const totalTxt = locNumStr(s.progress?.total ?? demoCount, locale);
    const pct = s.progress?.total > 0 ? Math.min(100, Math.round((s.progress.done / s.progress.total) * 100)) : 20;
    return `
      <section class="lobby-health lobby-health--${esc(variant)}" data-lobby-health-state="loading" dir="${isFa ? 'rtl' : 'ltr'}" aria-busy="true" aria-label="${esc(title)}">
        <div class="lobby-health__head">
          <div class="lobby-health__titles">
            <h3 class="lobby-health__title">${esc(title)}</h3>
            <p class="lobby-health__sub">${esc(trHealth(locale, 'scanning', { done: doneTxt, total: totalTxt }, isFa ? `در حال اسکن دموها (${doneTxt} از ${totalTxt})...` : `Scanning demos (${doneTxt} of ${totalTxt})...`))}</p>
          </div>
        </div>
        <div class="lobby-health__progress" aria-hidden="true">
          <span class="lobby-health__progress-fill" style="width:${esc(String(pct))}%"></span>
        </div>
      </section>`;
  }

  if (s.status === 'unavailable') {
    return `
      <section class="lobby-health lobby-health--${esc(variant)}" data-lobby-health-state="unavailable" dir="${isFa ? 'rtl' : 'ltr'}" aria-label="${esc(title)}">
        <div class="lobby-health__head">
          <div class="lobby-health__titles">
            <h3 class="lobby-health__title">${esc(title)}</h3>
            <p class="lobby-health__sub">${esc(trHealth(locale, 'unavailableDesc', null, isFa ? 'بررسی بن‌ها در دسترس نیست (کلید Steam API روی سرور تنظیم نشده است).' : 'Ban checks are unavailable right now (Steam API key is not configured on the server).'))}</p>
          </div>
          <span class="lobby-health__badge is-muted">${esc(trHealth(locale, 'unavailableBadge', null, isFa ? 'غیرفعال' : 'Unavailable'))}</span>
        </div>
      </section>`;
  }

  if (s.status === 'drive_disconnected' || (!driveConnected && s.status !== 'ready')) {
    return `
      <section class="lobby-health lobby-health--${esc(variant)}" data-lobby-health-state="drive_disconnected" dir="${isFa ? 'rtl' : 'ltr'}" aria-label="${esc(title)}">
        <div class="lobby-health__head">
          <div class="lobby-health__titles">
            <h3 class="lobby-health__title">${esc(title)}</h3>
            <p class="lobby-health__sub">${esc(trHealth(locale, 'driveDesc', null, isFa ? 'برای خواندن اسکوربورد دموها و بررسی بن‌ها، Google Drive را وصل کنید.' : 'Connect Google Drive to scan demo scoreboards for VAC and Game bans.'))}</p>
          </div>
          <div class="lobby-health__actions">
            <button type="button" class="btn btn--outline btn--sm" data-lobby-health-action="connect-drive">${esc(trHealth(locale, 'connectDrive', null, isFa ? 'اتصال Drive' : 'Connect Drive'))}</button>
          </div>
        </div>
      </section>`;
  }

  if (s.status === 'error') {
    return `
      <section class="lobby-health lobby-health--${esc(variant)}" data-lobby-health-state="error" dir="${isFa ? 'rtl' : 'ltr'}" aria-label="${esc(title)}">
        <div class="lobby-health__head">
          <div class="lobby-health__titles">
            <h3 class="lobby-health__title">${esc(title)}</h3>
            <p class="lobby-health__sub">${esc(trHealth(locale, 'errorDesc', null, isFa ? 'بررسی وضعیت بن‌ها فعلاً ناموفق بود. دوباره تلاش کنید.' : 'Could not fetch ban statuses right now. Please try again.'))}</p>
          </div>
          <div class="lobby-health__actions">
            <button type="button" class="btn btn--outline btn--sm" data-lobby-health-action="scan">${esc(trHealth(locale, 'retryBtn', null, isFa ? 'تلاش مجدد' : 'Retry'))}</button>
          </div>
        </div>
      </section>`;
  }

  if (s.status !== 'ready') {
    const countTxt = locNumStr(demoCount, locale);
    return `
      <section class="lobby-health lobby-health--${esc(variant)}" data-lobby-health-state="idle" dir="${isFa ? 'rtl' : 'ltr'}" aria-label="${esc(title)}">
        <div class="lobby-health__head">
          <div class="lobby-health__titles">
            <h3 class="lobby-health__title">${esc(title)}</h3>
            <p class="lobby-health__sub">${esc(trHealth(locale, 'idleDesc', { count: countTxt }, isFa ? `${countTxt} دموی آمادهٔ بررسی — برای یافتن بازی‌های دارای بازیکن بن‌شده اسکن کنید.` : `${countTxt} demo(s) ready — scan to flag matches with VAC or Game banned players.`))}</p>
          </div>
          <div class="lobby-health__actions">
            <button type="button" class="btn btn--primary btn--sm" data-lobby-health-action="scan">${esc(trHealth(locale, 'scanBtn', null, isFa ? 'بررسی سلامت مسابقات' : 'Scan Lobby Health'))}</button>
          </div>
        </div>
      </section>`;
  }

  // Ready state
  const bannedCount = Number(s.matchesWithBans || 0);
  const scannedCount = Number(s.scannedMatches || 0);
  const enemyMatches = Number(s.matchesWithEnemyBan || 0);
  const teammateMatches = Number(s.matchesWithTeammateBan || 0);
  const cleanCount = Number(s.cleanMatches || 0);
  const uniqEnemy = Number(s.uniqueBannedEnemies || 0);
  const uniqMate = Number(s.uniqueBannedTeammates || 0);

  const bannedTxt = locNumStr(bannedCount, locale);
  const scannedTxt = locNumStr(scannedCount, locale);
  const pctTxt =
    s.affectedPct !== null && Number.isFinite(Number(s.affectedPct))
      ? (isFa ? `${toPersianDigits(Number(s.affectedPct).toFixed(1))}٪` : `${fmtNum(s.affectedPct, 1)}%`)
      : '—';

  const headline =
    bannedCount > 0
      ? trHealth(
          locale,
          'headlineFlagged',
          { banned: bannedTxt, scanned: scannedTxt },
          isFa
            ? `${bannedTxt} بازی از ${scannedTxt} بازی دارای حداقل ۱ بازیکن بن‌شده`
            : `${bannedTxt} of ${scannedTxt} matches had at least 1 banned player`
        )
      : trHealth(
          locale,
          'headlineClean',
          { scanned: scannedTxt },
          isFa
            ? `همهٔ ${scannedTxt} بازی بررسی‌شده بدون بازیکن بن‌شده بودند`
            : `All ${scannedTxt} scanned matches are clean of VAC / Game bans`
        );

  const enemySub = trHealth(
    locale,
    uniqEnemy === 1 ? 'emptyUniqueOne' : 'emptyUniqueMany',
    { count: locNumStr(uniqEnemy, locale) },
    isFa ? `${locNumStr(uniqEnemy, locale)} بازیکن یکتا` : `${uniqEnemy} unique player${uniqEnemy === 1 ? '' : 's'}`
  );
  const mateSub = trHealth(
    locale,
    uniqMate === 1 ? 'emptyUniqueOne' : 'emptyUniqueMany',
    { count: locNumStr(uniqMate, locale) },
    isFa ? `${locNumStr(uniqMate, locale)} بازیکن یکتا` : `${uniqMate} unique player${uniqMate === 1 ? '' : 's'}`
  );
  const pctSub = trHealth(locale, 'pctOfMatches', { pct: pctTxt }, isFa ? `${pctTxt} مسابقات` : `${pctTxt} of lobbies`);

  const actionHtml =
    variant === 'dashboard'
      ? bannedCount > 0
        ? `<a class="btn btn--outline btn--sm" href="/matches?bannedOnly=1" data-nav-link>${esc(trHealth(locale, 'viewFlaggedBtn', null, isFa ? 'مشاهدهٔ بازی‌های دارای بن' : 'View Flagged Matches'))}</a>`
        : ''
      : bannedCount > 0
        ? `<button type="button" class="btn ${onlyBanned ? 'btn--primary' : 'btn--outline'} btn--sm" data-lobby-health-action="toggle-filter" aria-pressed="${onlyBanned ? 'true' : 'false'}">${esc(onlyBanned ? trHealth(locale, 'clearFilterBtn', null, isFa ? 'نمایش همهٔ بازی‌ها' : 'Show All Matches') : trHealth(locale, 'filterFlaggedBtn', { count: bannedTxt }, isFa ? `فقط بازی‌های دارای بن (${bannedTxt})` : `Flagged Only (${bannedTxt})`))}</button>`
        : '';

  return `
    <section class="lobby-health lobby-health--${esc(variant)} ${bannedCount > 0 ? 'is-flagged' : 'is-clean'}" data-lobby-health-state="ready" dir="${isFa ? 'rtl' : 'ltr'}" aria-label="${esc(title)}">
      <div class="lobby-health__head">
        <div class="lobby-health__titles">
          <div class="lobby-health__title-row">
            <h3 class="lobby-health__title">${esc(title)}</h3>
            <span class="lobby-health__badge ${bannedCount > 0 ? 'is-flagged' : 'is-clean'}">${esc(bannedCount > 0 ? pctSub : trHealth(locale, 'cleanBadge', null, isFa ? 'پاک' : 'Clean'))}</span>
          </div>
          <p class="lobby-health__headline">${esc(headline)}</p>
        </div>
        <div class="lobby-health__actions">
          ${actionHtml}
          <button type="button" class="btn btn--ghost btn--xs" data-lobby-health-action="rescan">${esc(trHealth(locale, 'rescanBtn', null, isFa ? 'بروزرسانی' : 'Refresh'))}</button>
        </div>
      </div>

      <div class="lobby-health__grid">
        <div class="lobby-health__stat ${bannedCount > 0 ? 'is-flagged' : 'is-clean'}">
          <span class="lobby-health__stat-label">${esc(trHealth(locale, 'statAffected', null, isFa ? 'بازی‌های دارای بن' : 'Flagged Matches'))}</span>
          <strong class="lobby-health__stat-val dir-ltr">${esc(`${bannedTxt} / ${scannedTxt}`)}</strong>
          <span class="lobby-health__stat-sub">${esc(sub)}</span>
        </div>
        <div class="lobby-health__stat is-enemy">
          <span class="lobby-health__stat-label">${esc(trHealth(locale, 'statEnemy', null, isFa ? 'بازی با حریف بن‌شده' : 'Opponent Bans'))}</span>
          <strong class="lobby-health__stat-val">${esc(locNumStr(enemyMatches, locale))}</strong>
          <span class="lobby-health__stat-sub">${esc(enemySub)}</span>
        </div>
        <div class="lobby-health__stat is-teammate">
          <span class="lobby-health__stat-label">${esc(trHealth(locale, 'statTeammate', null, isFa ? 'بازی با هم‌تیمی بن‌شده' : 'Teammate Bans'))}</span>
          <strong class="lobby-health__stat-val">${esc(locNumStr(teammateMatches, locale))}</strong>
          <span class="lobby-health__stat-sub">${esc(mateSub)}</span>
        </div>
        <div class="lobby-health__stat is-clean">
          <span class="lobby-health__stat-label">${esc(trHealth(locale, 'statClean', null, isFa ? 'بازی‌های پاک' : 'Clean Matches'))}</span>
          <strong class="lobby-health__stat-val">${esc(locNumStr(cleanCount, locale))}</strong>
          <span class="lobby-health__stat-sub">${esc(trHealth(locale, 'ramNote', null, isFa ? 'کش فقط در RAM' : 'RAM-only cache'))}</span>
        </div>
      </div>
    </section>`;
}

export function mountLobbyHealthCard(
  host,
  {
    variant = 'archive',
    matches = [],
    onlyBanned = false,
    onToggleBannedFilter = null,
    onSnapshotChange = null,
  } = {}
) {
  if (!host) return { destroy: () => {}, refresh: () => {} };
  let disposed = false;

  const paint = () => {
    if (disposed) return;
    host.innerHTML = renderLobbyHealthCardHtml(LAST_SNAPSHOT, {
      variant,
      locale: getLocale(),
      matches,
      driveConnected: Boolean(getDriveAccessToken()),
      onlyBanned,
    });
  };

  const unsub = subscribeLobbyHealth((snap) => {
    if (disposed) return;
    paint();
    if (typeof onSnapshotChange === 'function') onSnapshotChange(snap);
  });

  const onClick = async (ev) => {
    const btn = ev.target?.closest?.('[data-lobby-health-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-lobby-health-action');
    if (action === 'connect-drive') {
      try {
        await connectPersonalDrive(false);
        paint();
        if (getDriveAccessToken() && isAuthenticated()) {
          await scanLobbyHealthForMatches(matches, { focusPlayer: getActivePlayer() });
        }
      } catch (err) {
        toast(err?.message || trHealth(getLocale(), 'connectDriveErr', null, 'Could not connect Google Drive.'), 'danger');
      }
      return;
    }
    if (action === 'scan' || action === 'rescan') {
      if (!isAuthenticated()) return;
      await scanLobbyHealthForMatches(matches, {
        force: action === 'rescan',
        focusPlayer: getActivePlayer(),
      });
      return;
    }
    if (action === 'toggle-filter' && typeof onToggleBannedFilter === 'function') {
      onToggleBannedFilter(!onlyBanned);
    }
  };

  host.addEventListener('click', onClick);
  paint();

  return {
    refresh: paint,
    destroy: () => {
      disposed = true;
      host.removeEventListener('click', onClick);
      unsub();
    },
  };
}
