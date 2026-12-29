/* CS2 Coach Personal Map Analyzer & Multi-Match Radar Page Module (v2.0)
 * Route: /maps
 * Analyzes Premier / FACEIT / Competitive pools with First Pick / Priority Ban cards,
 * batch Drive CT/T side-split loading, 9-map Active Duty table (incl. vertigo.webp),
 * and multi-match CS2RadarMap wired to AI Coach chat.
 * Strictly isolated from friendly 5v5 lobby names/data. Drive tokens stay strictly in RAM.
 */
import { get, post } from '../core/api.js';
import {
  getActivePlayer,
  getPlayerCalibrationPayload,
  isAuthenticated,
  isLobbyMemberSession,
  isPublicUserSession,
  restoreSession,
  signInWithGoogle,
  syncClubMatches,
} from '../core/auth.js';
import {
  connectPersonalDrive,
  getDriveAccessToken,
  getDriveState,
  loadMatchesIndex,
  readPersonalDemoFileJson,
  subscribeDriveState,
} from '../core/drive.js';
import { getMergedMatches, getState, subscribe } from '../core/state.js';
import {
  esc,
  fmtDigits,
  fmtNum,
  fmtPct,
  getLocale,
  renderEmptyState,
  t,
  toast,
} from '../core/ui.js';
import { openChatWithPrompt, setChatRadarFocus } from '../components/chat-widget.js';
import { buildCoachSceneContext, mergeCoachSceneContexts } from '../core/coach-scene-context.js';
import {
  ACTIVE_DUTY_MAPS,
  getMapThumbnailUrl as getSharedMapThumbnailUrl,
  normalizeMapSlug,
} from '../core/maps-meta.js';

export { ACTIVE_DUTY_MAPS, normalizeMapSlug };

const OVERVIEW_CACHE = new Map();
const DEEP_CACHE = new Map();
let mapAdviceScriptPromise = null;
let radarScriptPromise = null;

export function getMapThumbnailUrl(mapName) {
  return getSharedMapThumbnailUrl(mapName, { activeDutyOnly: true });
}

function normalizeModeKey(rawMode) {
  const m = String(rawMode || '').trim().toLowerCase();
  if (['premier', 'faceit', 'competitive', 'club_5v5'].includes(m)) return m;
  if (m === 'club' || m === 'lobby' || m === '5v5') return 'club_5v5';
  return 'all';
}

function getMatchDemoCacheKey(match, kind = 'overview') {
  const da = match?.demoArchive || {};
  if (match?.isClubMatch && da.clubMatchId) {
    return `club:${String(da.clubMatchId)}:${kind}`;
  }
  if (kind === 'overview') return String(da.overviewFileId || '');
  if (kind === 'deep') return String(da.deepFileId || '');
  return '';
}

function canReadMatchDemo(match, driveTokenPresent = Boolean(getDriveAccessToken())) {
  const da = match?.demoArchive || {};
  if (!da.overviewFileId && !da.deepFileId) return false;
  if (match?.isClubMatch && da.isClubArchive && da.clubMatchId) {
    return isLobbyMemberSession() && !isPublicUserSession();
  }
  return Boolean(driveTokenPresent);
}

function roleLabel(role, isFa) {
  if (role === 'first_pick') return { text: isFa ? 'پیک اول' : 'First Pick', cls: 'maps-role--pick' };
  if (role === 'pick') return { text: isFa ? 'پیک مناسب' : 'Strong Pick', cls: 'maps-role--pick' };
  if (role === 'priority_ban') return { text: isFa ? 'بن اولویت‌دار' : 'Priority Ban', cls: 'maps-role--ban' };
  if (role === 'ban') return { text: isFa ? 'کاندیدای بن' : 'Ban Lean', cls: 'maps-role--ban' };
  if (role === 'unplayed') return { text: isFa ? 'بدون بازی' : 'Unplayed', cls: '' };
  return { text: isFa ? 'خنثی' : 'Neutral', cls: '' };
}

function confidenceLabel(conf, isFa) {
  if (conf === 'high') return isFa ? 'بالا' : 'High';
  if (conf === 'medium') return isFa ? 'متوسط' : 'Medium';
  if (conf === 'low') return isFa ? 'کم' : 'Low';
  return '—';
}

export function buildActiveNineMapRows(mapAdvice = null) {
  const ranked = Array.isArray(mapAdvice?.rankedMaps) ? mapAdvice.rankedMaps : [];
  const bySlug = new Map();
  ranked.forEach((row) => {
    bySlug.set(normalizeMapSlug(row.shortKey || row.mapKey || row.mapName), row);
  });

  return ACTIVE_DUTY_MAPS.map((meta) => {
    const found = bySlug.get(meta.slug);
    if (found) {
      return {
        ...found,
        mapKey: meta.key,
        slug: meta.slug,
        mapName: meta.label,
        thumbUrl: `/assets/maps/${meta.slug}.webp`,
        played: true,
      };
    }
    return {
      mapKey: meta.key,
      slug: meta.slug,
      mapName: meta.label,
      thumbUrl: `/assets/maps/${meta.slug}.webp`,
      played: false,
      games: 0,
      wins: 0,
      losses: 0,
      ties: 0,
      winRatePct: null,
      kd: null,
      adrAvg: null,
      hsPct: null,
      demosCount: 0,
      confidence: 'none',
      recommendationRole: 'unplayed',
      ctSplit: { available: false },
      tSplit: { available: false },
    };
  });
}

export function aggregateLocalSideSplitsByMap(matches = [], overviewByFileId = OVERVIEW_CACHE, playerHint = {}) {
  const out = {};
  const engine = typeof window !== 'undefined' ? window.CS2PersonalMapAdvice : null;
  if (!engine || typeof engine.extractMapSideSplitFromOverview !== 'function') return out;

  for (const m of matches || []) {
    const fileId = getMatchDemoCacheKey(m, 'overview');
    if (!fileId) continue;
    const ov = overviewByFileId.get(fileId);
    if (!ov) continue;
    const split = engine.extractMapSideSplitFromOverview(ov, {
      steamId: playerHint.steamId || m.steamId || '',
      playerName: m.steamPlayerName || playerHint.name || '',
      stats: m.stats || null,
    });
    if (!split) continue;
    const key = `de_${normalizeMapSlug(m.mapName)}`;
    if (!out[key]) {
      out[key] = {
        demosCount: 0,
        ctRounds: 0,
        ctWins: 0,
        ctKills: 0,
        ctDeaths: 0,
        ctDmg: 0,
        tRounds: 0,
        tWins: 0,
        tKills: 0,
        tDeaths: 0,
        tDmg: 0,
      };
    }
    const bucket = out[key];
    bucket.demosCount += 1;
    bucket.ctRounds += Number(split.ctRounds || 0);
    if (split.ctWins != null) bucket.ctWins += Number(split.ctWins || 0);
    bucket.ctKills += Number(split.ctKills || 0);
    bucket.ctDeaths += Number(split.ctDeaths || 0);
    bucket.ctDmg += Number(split.ctDmg || 0);
    bucket.tRounds += Number(split.tRounds || 0);
    if (split.tWins != null) bucket.tWins += Number(split.tWins || 0);
    bucket.tKills += Number(split.tKills || 0);
    bucket.tDeaths += Number(split.tDeaths || 0);
    bucket.tDmg += Number(split.tDmg || 0);
  }
  return out;
}

export function computeLocalMapAdviceFallback(matches = [], mode = 'all', locale = 'en') {
  const activeMode = normalizeModeKey(mode);
  const scoped = (Array.isArray(matches) ? matches : []).filter((m) => {
    if (!m) return false;
    if (activeMode === 'all') return true;
    return normalizeModeKey(m.mode) === activeMode;
  });

  const buckets = new Map();
  for (const m of scoped) {
    const slug = normalizeMapSlug(m.mapName);
    const meta = ACTIVE_DUTY_MAPS.find((x) => x.slug === slug);
    if (!meta) continue;
    if (!buckets.has(slug)) {
      buckets.set(slug, {
        mapKey: meta.key,
        shortKey: meta.slug,
        mapName: meta.label,
        games: 0,
        wins: 0,
        losses: 0,
        ties: 0,
        kills: 0,
        deaths: 0,
        adrSum: 0,
        demosCount: 0,
      });
    }
    const b = buckets.get(slug);
    b.games += 1;
    const r = String(m.result || '').toUpperCase();
    if (r === 'W') b.wins += 1;
    else if (r === 'L') b.losses += 1;
    else b.ties += 1;
    b.kills += Number(m.stats?.kills || 0);
    b.deaths += Number(m.stats?.deaths || 0);
    b.adrSum += Number(m.stats?.adr || 0);
    if (m?.demoArchive?.overviewFileId) b.demosCount += 1;
  }

  const rankedMaps = [...buckets.values()]
    .map((b) => {
      const decided = b.wins + b.losses;
      const winRatePct = decided > 0 ? (b.wins / decided) * 100 : null;
      const smoothed = decided > 0 ? ((b.wins + 1) / (decided + 2)) * 100 : 50;
      const kd = b.deaths > 0 ? b.kills / b.deaths : b.kills;
      const adrAvg = b.games > 0 ? b.adrSum / b.games : null;
      const confidence = b.games >= 6 ? 'high' : b.games >= 3 ? 'medium' : 'low';
      return {
        ...b,
        winRatePct,
        smoothedWinRatePct: smoothed,
        kd,
        adrAvg,
        confidence,
        pickScore: smoothed + (kd - 1) * 10,
        recommendationRole: 'neutral',
        ctSplit: { available: false },
        tSplit: { available: false },
      };
    })
    .sort((a, b) => b.pickScore - a.pickScore || b.games - a.games);

  const firstPick = rankedMaps[0]
    ? {
        ...rankedMaps[0],
        recommendationRole: 'first_pick',
        reason:
          locale === 'fa'
            ? `بر اساس ${fmtDigits(rankedMaps[0].games)} بازی در این مود، بالاترین امتیاز ترکیبی برد و K/D را دارد.`
            : `Highest combined smoothed win rate and K/D across ${rankedMaps[0].games} matches in this mode.`,
      }
    : null;
  if (rankedMaps[0]) rankedMaps[0].recommendationRole = 'first_pick';

  const priorityBan =
    rankedMaps.length >= 2
      ? {
          ...rankedMaps[rankedMaps.length - 1],
          recommendationRole: 'priority_ban',
          reason:
            locale === 'fa'
              ? `پایین‌ترین بازده در بین مپ‌های بازی‌شده (${fmtDigits(rankedMaps[rankedMaps.length - 1].games)} بازی).`
              : `Lowest performance score among your played maps (${rankedMaps[rankedMaps.length - 1].games} matches).`,
        }
      : null;
  if (priorityBan) rankedMaps[rankedMaps.length - 1].recommendationRole = 'priority_ban';

  return {
    mode: activeMode,
    totalMatches: scoped.length,
    mapsPlayedCount: rankedMaps.length,
    firstPick,
    priorityBan,
    rankedMaps,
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

function ensureMapAdviceScript() {
  const ref = { promise: mapAdviceScriptPromise };
  const p = loadScriptOnce('/personal-map-advice.js', 'data-cs2-map-advice-script', 'CS2PersonalMapAdvice', ref);
  mapAdviceScriptPromise = ref.promise;
  return p;
}

function ensureRadarScript() {
  const ref = { promise: radarScriptPromise };
  const p = loadScriptOnce('/radar-map.js', 'data-cs2-radar-script', 'CS2RadarMap', ref);
  radarScriptPromise = ref.promise;
  return p;
}

function formatSideCell(split) {
  if (!split || !split.available) return '—';
  const bits = [];
  if (split.winPct != null) bits.push(fmtPct(split.winPct, 0));
  if (split.adr != null) bits.push(`${fmtNum(split.adr, 0)} ADR`);
  return bits.length ? bits.join(' · ') : '—';
}

export function renderMapsPageHtml(localState, locale = getLocale()) {
  const isFa = locale === 'fa';
  const mode = normalizeModeKey(localState.mode);
  const advice = localState.mapAdvice || computeLocalMapAdviceFallback(localState.matches, mode, locale);
  const nineRows = buildActiveNineMapRows(advice);
  const selectedSlug = normalizeMapSlug(localState.selectedMapSlug);
  const firstPick = advice?.firstPick || null;
  const priorityBan = advice?.priorityBan || null;

  const hasClubMatches = (localState.matches || []).some((m) => Boolean(m?.isClubMatch));
  const modes = [
    ['all', isFa ? 'همه' : 'All'],
    ['premier', 'Premier'],
    ['faceit', 'FACEIT'],
    ['competitive', isFa ? 'رقابتی' : 'Competitive'],
    ...(localState.showClubFilter || hasClubMatches
      ? [['club_5v5', t('personal.modeClub', {}, isFa ? 'کلاب 5v5' : '5v5 Club')]]
      : []),
  ];

  const scopedMatches = (localState.matches || []).filter(
    (m) => mode === 'all' || normalizeModeKey(m?.mode) === mode
  );
  const demoMatchesInScope = scopedMatches.filter(
    (m) => m?.demoArchive?.overviewFileId || m?.demoArchive?.deepFileId
  );
  const readableDemoMatches = demoMatchesInScope.filter((m) =>
    canReadMatchDemo(m, localState.driveConnected)
  );
  const loadedDemosCount = readableDemoMatches.filter((m) => {
    const ovKey = getMatchDemoCacheKey(m, 'overview');
    const dpKey = getMatchDemoCacheKey(m, 'deep');
    return (!ovKey || OVERVIEW_CACHE.has(ovKey)) && (!dpKey || DEEP_CACHE.has(dpKey));
  }).length;
  const needsPersonalDriveBanner =
    !localState.driveConnected &&
    mode !== 'club_5v5' &&
    readableDemoMatches.length === 0;

  const driveBarHtml = needsPersonalDriveBanner
    ? `
      <div class="maps-drive-bar">
        <div class="maps-drive-bar__body">
          <strong class="text-sm">${esc(isFa ? 'برای آمار CT/T و رادار چندمسابقه‌ای درایو را وصل کنید' : 'Connect Google Drive for CT/T splits & multi-match radar')}</strong>
          <span class="text-xs text-secondary">${esc(isFa ? 'فایل‌های دمو مستقیماً از CS2 Data شما با توکن موقت RAM خوانده می‌شوند.' : 'Demo overviews are read from your own CS2 Data folder using a RAM-only token.')}</span>
        </div>
        <button type="button" class="btn btn--primary btn--sm" data-maps-action="connect-drive">${esc(isFa ? 'اتصال Drive' : 'Connect Drive')}</button>
      </div>`
    : readableDemoMatches.length > 0
      ? `
        <div class="maps-drive-bar">
          <div class="maps-drive-bar__body">
            <strong class="text-sm">${esc(isFa ? 'بارگذاری دسته‌ای CT/T و رادار چندمسابقه‌ای' : 'Batch load CT/T & multi-match radar')}</strong>
            <span class="text-xs text-secondary">${esc(
              isFa
                ? `${fmtDigits(loadedDemosCount)} از ${fmtDigits(readableDemoMatches.length)} دموی این مود در حافظه بارگذاری شده است.`
                : `${loadedDemosCount} of ${readableDemoMatches.length} demos in this mode are loaded in memory.`
            )}</span>
          </div>
          <div class="maps-drive-bar__actions">
            <button type="button" class="btn btn--accent-outline btn--sm" data-maps-action="load-drive-demos" ${localState.driveBatchLoading ? 'disabled' : ''}>
              ${esc(
                localState.driveBatchLoading
                  ? isFa
                    ? `در حال خواندن ${fmtDigits(localState.driveBatchDone)}/${fmtDigits(localState.driveBatchTotal)}...`
                    : `Loading ${localState.driveBatchDone}/${localState.driveBatchTotal}...`
                  : loadedDemosCount >= readableDemoMatches.length
                    ? isFa
                      ? 'به‌روزرسانی داده‌های دمو'
                      : 'Refresh Demo Data'
                    : isFa
                      ? 'بارگذاری دموها'
                      : 'Load Demos'
              )}
            </button>
          </div>
        </div>`
      : '';

  const renderVetoCard = (item, kind) => {
    const isPick = kind === 'pick';
    const cls = isPick ? 'maps-veto-card--pick' : 'maps-veto-card--ban';
    const kicker = isPick
      ? isFa
        ? 'پیشنهاد پیک اول'
        : 'FIRST PICK'
      : isFa
        ? 'پیشنهاد بن اولویت‌دار'
        : 'PRIORITY BAN';

    if (!item) {
      return `
        <article class="maps-veto-card ${cls}">
          <div class="maps-veto-card__body">
            <span class="maps-veto-card__kicker">${esc(kicker)}</span>
            <h2 class="maps-veto-card__name">${esc(isFa ? 'داده کافی نیست' : 'Not enough data yet')}</h2>
            <p class="maps-veto-card__reason">${esc(
              isPick
                ? isFa
                  ? 'حداقل ۱ بازی در این مود ثبت کنید.'
                  : 'Play or upload at least 1 match in this mode to unlock pick advice.'
                : isFa
                  ? 'برای تعیین بن اولویت‌دار حداقل ۲ مپ متفاوت نیاز است.'
                  : 'Play at least 2 different maps in this mode to unlock priority ban advice.'
            )}</p>
          </div>
        </article>`;
    }

    const slug = normalizeMapSlug(item.shortKey || item.mapKey || item.mapName);
    return `
      <article class="maps-veto-card ${cls}">
        <img class="maps-veto-card__img" src="${esc(getMapThumbnailUrl(slug))}" alt="" width="136" height="77">
        <div class="maps-veto-card__body">
          <span class="maps-veto-card__kicker">${esc(kicker)}</span>
          <h2 class="maps-veto-card__name dir-ltr">${esc(item.mapName)}</h2>
          <div class="maps-veto-card__stats">
            <span>${esc(isFa ? `${fmtDigits(item.games)} بازی` : `${item.games}G`)}</span>
            <span>WR ${esc(item.winRatePct == null ? '—' : fmtPct(item.winRatePct, 0))}</span>
            <span>K/D ${esc(item.kd == null ? '—' : fmtNum(item.kd, 2))}</span>
            <span>ADR ${esc(item.adrAvg == null ? '—' : fmtNum(item.adrAvg, 0))}</span>
          </div>
          ${item.reason ? `<p class="maps-veto-card__reason">${esc(item.reason)}</p>` : ''}
        </div>
      </article>`;
  };

  const tableRows = nineRows
    .map((row) => {
      const rl = roleLabel(row.recommendationRole, isFa);
      const isSelected = row.slug === selectedSlug;
      const confCls =
        row.confidence === 'high'
          ? 'maps-conf--high'
          : row.confidence === 'medium'
            ? 'maps-conf--medium'
            : '';
      return `
        <tr class="maps-row${isSelected ? ' is-selected' : ''}" data-select-map="${esc(row.slug)}" tabindex="0" role="button" aria-pressed="${isSelected ? 'true' : 'false'}">
          <td>
            <div class="maps-cell-map">
              <img class="maps-thumb" src="${esc(row.thumbUrl)}" alt="" width="56" height="32" loading="lazy">
              <div class="maps-name-wrap">
                <span class="maps-name dir-ltr">${esc(row.mapName)}</span>
                <span class="maps-role ${rl.cls}">${esc(rl.text)}</span>
              </div>
            </div>
          </td>
          <td class="col-num"><span class="dir-ltr">${esc(row.played ? fmtDigits(`${row.wins}-${row.losses}${row.ties ? `-${row.ties}` : ''}`) : '0')}</span></td>
          <td class="col-num">${esc(row.winRatePct == null ? '—' : fmtPct(row.winRatePct, 1))}</td>
          <td class="col-num">${esc(row.kd == null ? '—' : fmtNum(row.kd, 2))}</td>
          <td class="col-num">${esc(row.adrAvg == null ? '—' : fmtNum(row.adrAvg, 1))}</td>
          <td class="col-num maps-side-ct">${esc(formatSideCell(row.ctSplit))}</td>
          <td class="col-num maps-side-t">${esc(formatSideCell(row.tSplit))}</td>
          <td class="col-num"><span class="maps-conf ${confCls}">${esc(confidenceLabel(row.confidence, isFa))}</span></td>
        </tr>`;
    })
    .join('');

  const mobCards = nineRows
    .map((row) => {
      const rl = roleLabel(row.recommendationRole, isFa);
      const isSelected = row.slug === selectedSlug;
      return `
        <button type="button" class="maps-mob-card${isSelected ? ' is-selected' : ''}" data-select-map="${esc(row.slug)}">
          <div class="maps-mob-card__top">
            <div class="maps-cell-map">
              <img class="maps-thumb" src="${esc(row.thumbUrl)}" alt="" width="56" height="32" loading="lazy">
              <div class="maps-name-wrap">
                <span class="maps-name dir-ltr">${esc(row.mapName)}</span>
                <span class="maps-role ${rl.cls}">${esc(rl.text)}</span>
              </div>
            </div>
            <span class="font-mono text-xs text-secondary">${esc(row.played ? fmtDigits(`${row.games}G`) : '0G')}</span>
          </div>
          <div class="maps-mob-card__stats">
            <div><span>WR</span>${esc(row.winRatePct == null ? '—' : fmtPct(row.winRatePct, 0))}</div>
            <div><span>K/D</span>${esc(row.kd == null ? '—' : fmtNum(row.kd, 2))}</div>
            <div><span>ADR</span>${esc(row.adrAvg == null ? '—' : fmtNum(row.adrAvg, 0))}</div>
            <div><span>${esc(isFa ? 'اطمینان' : 'Conf')}</span>${esc(confidenceLabel(row.confidence, isFa))}</div>
          </div>
        </button>`;
    })
    .join('');

  const pickerTiles = nineRows
    .map((row) => {
      const isActive = row.slug === selectedSlug;
      return `
        <button type="button" class="maps-pick-tile${isActive ? ' is-active' : ''}" data-select-map="${esc(row.slug)}" aria-pressed="${isActive ? 'true' : 'false'}">
          <img class="maps-pick-tile__img" src="${esc(row.thumbUrl)}" alt="" width="96" height="54" loading="lazy">
          <span class="maps-pick-tile__label dir-ltr">${esc(row.mapName)}</span>
          <span class="maps-pick-tile__count">${esc(fmtDigits(row.demosCount || 0))} ${esc(isFa ? 'دمو' : 'demo')}</span>
        </button>`;
    })
    .join('');

  return `
    <div class="maps-page">
      <header class="maps-head">
        <div>
          <h1 class="maps-head__title">${esc(t('nav.maps', {}, isFa ? 'مپ‌ها' : 'Maps'))}</h1>
          <p class="maps-head__sub">${esc(
            isFa
              ? 'تحلیلگر شخصی مپ‌ها برای Premier و FACEIT: پیشنهاد پیک/بن، عملکرد CT/T و رادار چندمسابقه‌ای ۹ مپ رقابتی.'
              : 'Personal Premier & FACEIT map veto analyzer with First Pick / Priority Ban, CT/T splits, and multi-match 2D radar across all 9 Active Duty maps.'
          )}</p>
        </div>
        <div class="maps-mode-seg" role="group" aria-label="${esc(isFa ? 'انتخاب مود' : 'Select mode')}">
          ${modes
            .map(
              ([k, lbl]) =>
                `<button type="button" class="maps-mode-btn${mode === k ? ' is-active' : ''}" data-maps-mode="${k}">${esc(lbl)}</button>`
            )
            .join('')}
        </div>
      </header>

      ${driveBarHtml}

      <section class="maps-veto-grid" aria-label="${esc(isFa ? 'پیشنهاد پیک و بن' : 'Pick and Ban Recommendations')}">
        ${renderVetoCard(firstPick, 'pick')}
        ${renderVetoCard(priorityBan, 'ban')}
      </section>

      <section class="maps-table-card">
        <div class="maps-section-head">
          <h2 class="maps-section-head__title">${esc(isFa ? 'جدول ۹ مپ رقابتی Active Duty' : '9 Active Duty Maps Breakdown')}</h2>
          <span class="text-xs text-muted">${esc(isFa ? 'روی هر مپ کلیک کنید تا رادار چندمسابقه‌ای آن نمایش داده شود' : 'Click any map row to inspect its multi-match 2D radar below')}</span>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>${esc(isFa ? 'مپ' : 'Map')}</th>
                <th class="col-num">${esc(isFa ? 'رکورد' : 'W-L')}</th>
                <th class="col-num">WR%</th>
                <th class="col-num">K/D</th>
                <th class="col-num">ADR</th>
                <th class="col-num">CT</th>
                <th class="col-num">T</th>
                <th class="col-num">${esc(isFa ? 'اطمینان' : 'Conf.')}</th>
              </tr>
            </thead>
            <tbody>${tableRows}</tbody>
          </table>
        </div>
      </section>

      <div class="maps-mobile-list">${mobCards}</div>

      <section class="maps-radar-card" aria-label="${esc(isFa ? 'رادار چندمسابقه‌ای' : 'Multi-Match 2D Radar')}">
        <div class="maps-radar-head">
          <div>
            <h2 class="maps-section-head__title">${esc(isFa ? 'رادار چندمسابقه‌ای' : 'Multi-Match 2D Radar')}</h2>
            <p class="text-xs text-muted">${esc(isFa ? 'تجمع کیل‌ها، مرگ‌ها، پلنت‌ها و یوتیلیتی شما در تمام دموهای بارگذاری‌شده این مپ.' : 'Aggregated kills, deaths, bomb plants, and utility across your loaded demos on this map.')}</p>
          </div>
          <button type="button" class="btn btn--accent-outline btn--sm" data-maps-action="ask-zone-coach">${esc(isFa ? 'پرسش از مربی دربارهٔ زون' : 'Ask Coach About Zone')}</button>
        </div>
        <div class="maps-radar-picker" role="group" aria-label="${esc(isFa ? 'انتخاب مپ رادار' : 'Select radar map')}">
          ${pickerTiles}
        </div>
        <div id="maps-radar-host">${localState.radarLoading ? `<div class="skeleton" style="height:360px;width:100%"></div>` : ''}</div>
      </section>
    </div>`;
}

export async function mount(ctx) {
  const container = ctx?.container;
  if (!container) return { unmount: () => {} };

  let disposed = false;
  let lastRadarDataset = null;
  const radarViewState = {
    layers: { kills: true, deaths: true, bomb_plants: true, utility: false },
    levelFilter: 'all',
    selectedZone: '',
    hoveredZone: '',
    selectedEventType: 'all',
  };

  const localState = {
    mode: normalizeModeKey(ctx?.query?.mode || 'all'),
    selectedMapSlug: normalizeMapSlug(ctx?.query?.map || 'mirage'),
    matches: getMergedMatches(),
    showClubFilter: isLobbyMemberSession() && !isPublicUserSession(),
    driveConnected: Boolean(getDriveAccessToken() || getDriveState().connected),
    mapAdvice: null,
    adviceLoading: false,
    driveBatchLoading: false,
    driveBatchDone: 0,
    driveBatchTotal: 0,
    radarLoading: false,
  };

  const renderRadar = async () => {
    if (disposed) return;
    const host = container.querySelector('#maps-radar-host');
    if (!host) return;
    const locale = getLocale();
    const isFa = locale === 'fa';
    const mode = normalizeModeKey(localState.mode);
    const mapMatches = (localState.matches || []).filter((m) => {
      if (!m) return false;
      if (mode !== 'all' && normalizeModeKey(m.mode) !== mode) return false;
      return normalizeMapSlug(m.mapName) === localState.selectedMapSlug;
    });
    const demoMatches = mapMatches.filter((m) => m?.demoArchive?.overviewFileId || m?.demoArchive?.deepFileId);
    const hasReadableDemo = demoMatches.some((m) => canReadMatchDemo(m, localState.driveConnected));
    const entries = demoMatches
      .map((m) => {
        const ovKey = getMatchDemoCacheKey(m, 'overview');
        const dpKey = getMatchDemoCacheKey(m, 'deep');
        const ov = ovKey ? OVERVIEW_CACHE.get(ovKey) : null;
        const dp = dpKey ? DEEP_CACHE.get(dpKey) : null;
        if (!ov && !dp) return null;
        const fbSteamId = typeof window !== 'undefined' ? window.CS2Firebase?.getState?.()?.profile?.steamId64 || '' : '';
        return {
          overview: ov,
          deep: dp,
          mapName: `de_${localState.selectedMapSlug}`,
          focusSteamId: fbSteamId || getActivePlayer()?.steamId || m.steamId || '',
          focusPlayerName: m.steamPlayerName || getActivePlayer()?.name || '',
          focusStats: m.stats || null,
          focusScope: 'player',
        };
      })
      .filter(Boolean);

    if (!entries.length) {
      if (demoMatches.length && localState.driveBatchLoading) {
        host.innerHTML = `<div class="stack stack--sm" style="padding:24px;align-items:center;text-align:center">
          <div class="skeleton" style="height:260px;width:100%"></div>
          <p class="text-sm text-secondary">${esc(
            isFa
              ? `در حال خواندن فایل‌های دمو (${fmtDigits(localState.driveBatchDone)}/${fmtDigits(localState.driveBatchTotal)})...`
              : `Loading demo radar files (${localState.driveBatchDone}/${localState.driveBatchTotal})...`
          )}</p>
        </div>`;
        return;
      }
      host.innerHTML = renderEmptyState({
        title: isFa ? 'دمویی برای رادار این مپ بارگذاری نشده' : 'No demo radar data loaded for this map',
        description: demoMatches.length
          ? isFa
            ? hasReadableDemo
              ? 'دکمهٔ «بارگذاری دموها» را بزنید تا مختصات رادار این مپ نمایش داده شود.'
              : 'برای خواندن فایل‌های دمو شخصی و نمایش هیت‌مپ ۲بعدی، گوگل درایو را متصل کنید.'
            : hasReadableDemo
              ? 'Click "Load Demos" above to render your multi-match radar heatmap.'
              : 'Connect Google Drive to load your personal demo files and render your 2D radar heatmap.'
          : isFa
            ? 'یک فایل دمو روی این مپ آپلود کنید تا هیت‌مپ ۲بعدی فعال شود.'
            : 'Upload a demo replay on this map to unlock your multi-match 2D heatmap.',
        ctaLabel: demoMatches.length
          ? hasReadableDemo
            ? (isFa ? 'بارگذاری دموها' : 'Load Demos')
            : (isFa ? 'اتصال گوگل درایو' : 'Connect Google Drive')
          : isFa
            ? 'آپلود دمو'
            : 'Upload Demo',
        ctaAction: demoMatches.length ? (hasReadableDemo ? 'load-drive-demos' : 'connect-drive') : undefined,
        ctaHref: demoMatches.length ? undefined : '/upload',
      });
      return;
    }

    try {
      if (!window.CS2RadarMap) {
        host.innerHTML = `<div class="skeleton" style="height:360px;width:100%"></div>`;
        await ensureRadarScript();
      }
      if (disposed || !window.CS2RadarMap) return;
      const dataset = window.CS2RadarMap.aggregateMultiMatchRadarData(
        entries,
        `de_${localState.selectedMapSlug}`
      );
      lastRadarDataset = dataset;
      host.innerHTML = window.CS2RadarMap.renderRadarComponentHtml(dataset, radarViewState, {
        radarId: `multiMapRadar_${localState.selectedMapSlug}`,
        mode: 'multi',
      });
      window.CS2RadarMap.bindRadarInteractions(host, dataset, radarViewState, {
        mode: 'multi',
        locale,
        onChange: () => void renderRadar(),
        onAskCoach: (queryObj) => {
          if (!queryObj) return;
          setChatRadarFocus(queryObj.radarFocus);
          openChatWithPrompt({
            prompt: queryObj.prompt,
            radarFocus: queryObj.radarFocus,
            coachSceneContext: mergeCoachSceneContexts(
              buildCoachSceneContext({
                source_page: 'radar_overview',
                mapName: `de_${localState.selectedMapSlug}`,
                locale: getLocale(),
              }),
              queryObj.coachSceneContext || null
            ),
            context: {
              dataSource: localState.mode === 'club_5v5' ? 'group' : 'personal',
              scope: { mode: 'map', mapName: `de_${localState.selectedMapSlug}` },
            },
          });
        },
      });
    } catch (err) {
      host.innerHTML = `<p class="text-xs text-danger">${esc(err?.message || 'Failed to render multi-match radar.')}</p>`;
    }
  };

  const render = () => {
    if (disposed) return;
    const locale = getLocale();
    if (!isAuthenticated()) {
      const isFa = locale === 'fa';
      container.innerHTML = `
        <div class="maps-page">
          ${renderEmptyState({
            title: isFa ? 'برای مشاهدهٔ تحلیلگر مپ وارد شوید' : 'Sign in to open Map Analyzer',
            description: isFa
              ? 'پیشنهاد پیک/بن Premier و FACEIT و رادار چندمسابقه‌ای از تاریخچهٔ شخصی شما محاسبه می‌شود.'
              : 'Premier & FACEIT pick/ban advice and multi-match radars are computed from your own matches.',
            ctaLabel: isFa ? 'ورود با گوگل' : 'Sign in with Google',
            ctaAction: 'maps-sign-in',
          })}
        </div>`;
      return;
    }

    container.innerHTML = renderMapsPageHtml(localState, locale);
    void renderRadar();
  };

  const fetchMapAdvice = async () => {
    if (disposed || !isAuthenticated()) return;
    const locale = getLocale();
    const player = getActivePlayer() || {};
    const sideSplitsByMap = aggregateLocalSideSplitsByMap(localState.matches, OVERVIEW_CACHE, player);
    localState.adviceLoading = true;
    try {
      const res = await post('/api/personal/map-advice', {
        personalMatches: (localState.matches || []).slice(0, 120),
        mode: localState.mode,
        playerCalibration: getPlayerCalibrationPayload(),
        sideSplitsByMap: Object.keys(sideSplitsByMap).length ? sideSplitsByMap : undefined,
        locale,
      });
      if (!disposed && res?.mapAdvice) {
        localState.mapAdvice = res.mapAdvice;
        if (
          !ctx?.query?.map &&
          res.mapAdvice.firstPick &&
          !localState.userPickedMap
        ) {
          localState.selectedMapSlug = normalizeMapSlug(res.mapAdvice.firstPick.shortKey || res.mapAdvice.firstPick.mapName);
        }
      }
    } catch {
      if (!disposed) {
        localState.mapAdvice = computeLocalMapAdviceFallback(localState.matches, localState.mode, locale);
      }
    } finally {
      localState.adviceLoading = false;
      render();
    }
  };

  const readDemoDocForMatch = (match, kind) => {
    const cacheKey = getMatchDemoCacheKey(match, kind);
    if (!cacheKey) return Promise.resolve(null);
    const cache = kind === 'deep' ? DEEP_CACHE : OVERVIEW_CACHE;
    if (cache.has(cacheKey)) return Promise.resolve(cache.get(cacheKey));
    if (match?.isClubMatch && match?.demoArchive?.isClubArchive && match?.demoArchive?.clubMatchId) {
      return get(
        `/api/personal/club-matches/${encodeURIComponent(String(match.demoArchive.clubMatchId))}/demo/${encodeURIComponent(kind)}`
      )
        .then((res) => {
          const doc =
            res && typeof res === 'object' && !Array.isArray(res) && res.doc && !res.contract && !res.match
              ? res.doc
              : res;
          if (doc && typeof doc === 'object') cache.set(cacheKey, doc);
          return doc || null;
        })
        .catch(() => null);
    }
    const fileId = kind === 'deep' ? match?.demoArchive?.deepFileId : match?.demoArchive?.overviewFileId;
    if (!fileId || !getDriveAccessToken()) return Promise.resolve(null);
    return readPersonalDemoFileJson(fileId)
      .then((doc) => {
        if (doc && typeof doc === 'object') cache.set(cacheKey, doc);
        return doc || null;
      })
      .catch(() => null);
  };

  const loadDemosBatchFromDrive = async ({ silent = false } = {}) => {
    if (disposed || localState.driveBatchLoading) return;
    const driveReady = Boolean(getDriveAccessToken());
    const mode = normalizeModeKey(localState.mode);
    const targets = (localState.matches || []).filter((m) => {
      if (!canReadMatchDemo(m, driveReady)) return false;
      if (mode !== 'all' && normalizeModeKey(m.mode) !== mode) return false;
      const ovKey = getMatchDemoCacheKey(m, 'overview');
      const dpKey = getMatchDemoCacheKey(m, 'deep');
      return Boolean((ovKey && !OVERVIEW_CACHE.has(ovKey)) || (dpKey && !DEEP_CACHE.has(dpKey)));
    });
    if (!targets.length) {
      if (!silent) await fetchMapAdvice();
      return;
    }

    await ensureMapAdviceScript().catch(() => null);
    localState.driveBatchLoading = true;
    localState.driveBatchDone = 0;
    localState.driveBatchTotal = targets.length;
    render();

    const concurrency = 4;
    let idx = 0;
    const worker = async () => {
      while (idx < targets.length && !disposed) {
        const current = targets[idx++];
        const ovKey = getMatchDemoCacheKey(current, 'overview');
        const dpKey = getMatchDemoCacheKey(current, 'deep');
        await Promise.all([
          ovKey && !OVERVIEW_CACHE.has(ovKey) ? readDemoDocForMatch(current, 'overview') : Promise.resolve(),
          dpKey && !DEEP_CACHE.has(dpKey) ? readDemoDocForMatch(current, 'deep') : Promise.resolve(),
        ]);
        localState.driveBatchDone += 1;
        if (!disposed) render();
      }
    };

    try {
      await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, () => worker()));
      if (!silent) {
        toast(
          getLocale() === 'fa'
            ? 'داده‌های CT/T و رادار به‌روز شدند.'
            : 'CT/T splits and radar heatmaps updated.',
          'success'
        );
      }
    } finally {
      localState.driveBatchLoading = false;
      await fetchMapAdvice();
    }
  };

  const hasUncachedDemosForCurrentMode = () => {
    const driveReady = Boolean(getDriveAccessToken());
    const mode = normalizeModeKey(localState.mode);
    return (localState.matches || []).some((m) => {
      if (!canReadMatchDemo(m, driveReady)) return false;
      if (mode !== 'all' && normalizeModeKey(m.mode) !== mode) return false;
      const ovKey = getMatchDemoCacheKey(m, 'overview');
      const dpKey = getMatchDemoCacheKey(m, 'deep');
      return Boolean((ovKey && !OVERVIEW_CACHE.has(ovKey)) || (dpKey && !DEEP_CACHE.has(dpKey)));
    });
  };

  const hydrate = async () => {
    if (!isAuthenticated()) {
      await restoreSession().catch(() => {});
    }
    if (disposed) return;
    if (isAuthenticated() && isLobbyMemberSession() && !isPublicUserSession() && !(getState().clubMatches || []).length) {
      await syncClubMatches().catch(() => {});
    }
    if (disposed) return;
    localState.matches = getMergedMatches();
    localState.showClubFilter = isLobbyMemberSession() && !isPublicUserSession();
    localState.driveConnected = Boolean(getDriveAccessToken() || getDriveState().connected);
    render();

    // Always pull latest matches_index.json from Google Drive when Drive is connected
    if (isAuthenticated() && getDriveAccessToken()) {
      try {
        const res = await loadMatchesIndex({ createIfMissing: true, forceReload: true });
        if (!disposed && Array.isArray(res?.index?.matches)) {
          localState.matches = getMergedMatches();
          localState.driveConnected = true;
        }
      } catch {}
    }
    if (!disposed && isAuthenticated() && hasUncachedDemosForCurrentMode()) {
      await loadDemosBatchFromDrive({ silent: true });
      return;
    }
    await fetchMapAdvice();
  };

  const onClick = async (ev) => {
    const target = ev.target;
    if (!target || !target.closest) return;

    const modeBtn = target.closest('[data-maps-mode]');
    if (modeBtn) {
      const nextMode = normalizeModeKey(modeBtn.getAttribute('data-maps-mode'));
      if (nextMode !== localState.mode) {
        localState.mode = nextMode;
        radarViewState.selectedZone = '';
        await fetchMapAdvice();
      }
      return;
    }

    const selectEl = target.closest('[data-select-map]');
    if (selectEl) {
      const slug = normalizeMapSlug(selectEl.getAttribute('data-select-map'));
      localState.selectedMapSlug = slug;
      localState.userPickedMap = true;
      radarViewState.selectedZone = '';
      render();
      return;
    }

    const actBtn = target.closest('[data-maps-action], [data-action]');
    if (!actBtn) return;
    const act = actBtn.getAttribute('data-maps-action') || actBtn.getAttribute('data-action');

    if (act === 'maps-sign-in') {
      try {
        await signInWithGoogle();
        await hydrate();
      } catch (err) {
        toast(err?.message || 'Sign-in failed', 'danger');
      }
    } else if (act === 'connect-drive') {
      try {
        await connectPersonalDrive(false);
        localState.driveConnected = Boolean(getDriveAccessToken() || getDriveState().connected);
        const res = await loadMatchesIndex({ createIfMissing: true, forceReload: true });
      if (Array.isArray(res?.index?.matches)) localState.matches = getMergedMatches();
        render();
        if (hasUncachedDemosForCurrentMode()) {
          await loadDemosBatchFromDrive({ silent: true });
        } else {
          await fetchMapAdvice();
        }
      } catch (err) {
        toast(err?.message || 'Could not connect Drive', 'danger');
      }
    } else if (act === 'load-drive-demos') {
      await loadDemosBatchFromDrive({ silent: false });
    } else if (act === 'ask-zone-coach') {
      const zone = radarViewState.selectedZone || radarViewState.hoveredZone || '';
      const mapMeta = ACTIVE_DUTY_MAPS.find((x) => x.slug === localState.selectedMapSlug);
      const mapLabel = mapMeta?.label || localState.selectedMapSlug;
      const coachSource = localState.mode === 'club_5v5' ? 'group' : 'personal';
      if (window.CS2RadarMap && lastRadarDataset && zone) {
        const q = window.CS2RadarMap.buildRadarCoachQuery(lastRadarDataset, radarViewState, {
          zoneName: zone,
          eventFocus: radarViewState.selectedEventType || 'all',
          mode: 'multi',
          locale: getLocale(),
        });
        if (q) {
          setChatRadarFocus(q.radarFocus);
          openChatWithPrompt({
            prompt: q.prompt,
            radarFocus: q.radarFocus,
            coachSceneContext: mergeCoachSceneContexts(
              buildCoachSceneContext({
                source_page: 'radar_overview',
                mapName: `de_${localState.selectedMapSlug}`,
                locale: getLocale(),
              }),
              q.coachSceneContext || null
            ),
            context: { dataSource: coachSource, scope: { mode: 'map', mapName: `de_${localState.selectedMapSlug}` } },
          });
          return;
        }
      }
      const prompt =
        getLocale() === 'fa'
          ? `عملکرد من روی مپ ${mapLabel} (مود ${localState.mode}) را تحلیل کن و یک تغییر تاکتیکی عملی بده.`
          : `Analyze my performance on ${mapLabel} (${localState.mode} mode) and suggest one concrete tactical adjustment.`;
      openChatWithPrompt({
        prompt,
        coachSceneContext: buildCoachSceneContext({
          source_page: 'maps',
          mapName: `de_${localState.selectedMapSlug}`,
          locale: getLocale(),
        }),
        context: { dataSource: coachSource, scope: { mode: 'map', mapName: `de_${localState.selectedMapSlug}` } },
      });
    }
  };

  const onKeyDown = (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const row = ev.target?.closest?.('.maps-row[data-select-map]');
    if (row) {
      ev.preventDefault();
      localState.selectedMapSlug = normalizeMapSlug(row.getAttribute('data-select-map'));
      localState.userPickedMap = true;
      radarViewState.selectedZone = '';
      render();
    }
  };

  container.addEventListener('click', onClick);
  container.addEventListener('keydown', onKeyDown);

  const unsubStore = subscribe((_snap, keys = []) => {
    if (disposed) return;
    localState.matches = getMergedMatches();
    localState.showClubFilter = isLobbyMemberSession() && !isPublicUserSession();
    if (hasUncachedDemosForCurrentMode() && !localState.driveBatchLoading) {
      void loadDemosBatchFromDrive({ silent: true });
      return;
    }
    if (keys.includes('clubMatches') || keys.includes('matches')) {
      void fetchMapAdvice();
      return;
    }
    render();
  }, ['matches', 'clubMatches', 'session']);

  const unsubDrive = subscribeDriveState(() => {
    if (disposed) return;
    const wasConnected = localState.driveConnected;
    localState.driveConnected = Boolean(getDriveAccessToken() || getDriveState().connected);
    if (!wasConnected && localState.driveConnected && getDriveAccessToken() && hasUncachedDemosForCurrentMode() && !localState.driveBatchLoading) {
      void loadDemosBatchFromDrive({ silent: true });
      return;
    }
    render();
  });

  render();
  void hydrate();

  return {
    unmount: () => {
      disposed = true;
      container.removeEventListener('click', onClick);
      container.removeEventListener('keydown', onKeyDown);
      unsubStore();
      unsubDrive();
    },
  };
}
