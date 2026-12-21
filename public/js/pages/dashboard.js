/* MatchMind CS2 Personal Dashboard Page Module (v2.0)
 * Goal: "My status in 5 seconds" — clean, fast, zero heavy upload forms or crowded map tables.
 * Strictly isolated from friendly 5v5 lobby names, copy, and data.
 */
import { post } from '../core/api.js';
import {
  getActivePlayer,
  getPlayerCalibrationPayload,
  isAuthenticated,
  mustChangePassword,
  restoreSession,
  signInWithGoogle,
} from '../core/auth.js';
import {
  connectPersonalDrive,
  createNewDriveRootFolder,
  getDriveAccessToken,
  getDriveState,
  linkExistingDriveFolderWithPicker,
  loadMatchesIndex,
  subscribeDriveState,
  syncPersonalDriveHint,
} from '../core/drive.js';
import { getState, subscribe } from '../core/state.js';
import {
  esc,
  fmtDate,
  fmtDigits,
  fmtNum,
  fmtPct,
  fmtSignedDelta,
  getLocale,
  t,
  toast,
} from '../core/ui.js';
import { mountGoalCard } from '../components/goal-card.js';
import { maybeShowOnboarding } from '../components/onboarding-modal.js';
import { maybeStartWorkspaceTour } from '../components/workspace-tour.js';
import { openChatWithPrompt } from '../components/chat-widget.js';

const MAP_ASSET_SLUGS = {
  mirage: 'mirage',
  de_mirage: 'mirage',
  inferno: 'inferno',
  de_inferno: 'inferno',
  dust2: 'dust2',
  'dust ii': 'dust2',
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
};

const DASHBOARD_BENCH_CACHE = new Map();

function normalizeMapKey(rawName) {
  const cleaned = String(rawName || '').trim().toLowerCase();
  if (!cleaned) return 'unknown';
  const bare = cleaned.split('/').pop().replace(/^de_/, '').replace(/[^a-z0-9]/g, '');
  if (bare === 'dustii' || bare === 'dust2') return 'dust2';
  return MAP_ASSET_SLUGS[cleaned] || MAP_ASSET_SLUGS[bare] || bare || 'unknown';
}

export function getMapThumbnailUrl(mapName) {
  const key = normalizeMapKey(mapName);
  const valid = new Set([
    'mirage',
    'inferno',
    'dust2',
    'nuke',
    'ancient',
    'anubis',
    'overpass',
    'train',
    'vertigo',
    'cache',
  ]);
  return valid.has(key) ? `/assets/maps/${key}.webp` : '/assets/maps/mirage.webp';
}

function formatMapLabel(rawName) {
  const key = normalizeMapKey(rawName);
  const labels = {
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
  };
  if (labels[key]) return labels[key];
  const s = String(rawName || '').replace(/^de_/i, '').replace(/[_-]+/g, ' ').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : 'Unknown';
}

export function computeDashboardKpis(matches = []) {
  const list = Array.isArray(matches) ? matches : [];
  const total = list.length;
  if (!total) {
    return {
      total: 0,
      wins: 0,
      losses: 0,
      ties: 0,
      winRate: null,
      adrAvg: null,
      kd: null,
      hsPct: null,
      killsTotal: 0,
      deathsTotal: 0,
      mvpsTotal: 0,
      demoCount: 0,
    };
  }

  let wins = 0;
  let losses = 0;
  let ties = 0;
  let kills = 0;
  let deaths = 0;
  let adrSum = 0;
  let adrCount = 0;
  let hsSum = 0;
  let hsCount = 0;
  let mvps = 0;
  let demoCount = 0;

  for (const m of list) {
    const res = String(m?.result || '').toUpperCase();
    if (res === 'W') wins += 1;
    else if (res === 'L') losses += 1;
    else ties += 1;

    if (m?.demoArchive?.overviewFileId || m?.demoArchive?.folderId || m?.source === 'demo') {
      demoCount += 1;
    }

    const st = m?.stats && typeof m.stats === 'object' ? m.stats : {};
    const k = Math.max(0, Number(st.kills) || 0);
    const d = Math.max(0, Number(st.deaths) || 0);
    kills += k;
    deaths += d;
    mvps += Math.max(0, Number(st.mvp) || 0);

    const adr = Number(st.adr);
    if (Number.isFinite(adr) && adr > 0) {
      adrSum += adr;
      adrCount += 1;
    }

    const hs = Number(st.hs);
    if (Number.isFinite(hs) && hs >= 0 && k > 0) {
      hsSum += Math.min(100, hs);
      hsCount += 1;
    }
  }

  const decided = wins + losses;
  return {
    total,
    wins,
    losses,
    ties,
    winRate: decided > 0 ? Math.round((wins / decided) * 1000) / 10 : Math.round((wins / total) * 1000) / 10,
    adrAvg: adrCount > 0 ? Math.round((adrSum / adrCount) * 10) / 10 : null,
    kd: deaths > 0 ? Math.round((kills / deaths) * 100) / 100 : kills > 0 ? kills : 0,
    hsPct: hsCount > 0 ? Math.round((hsSum / hsCount) * 10) / 10 : null,
    killsTotal: kills,
    deathsTotal: deaths,
    mvpsTotal: mvps,
    demoCount,
  };
}

export function computeBestAndWorstMaps(matches = []) {
  const list = Array.isArray(matches) ? matches : [];
  if (!list.length) return { best: null, worst: null, mapsPlayed: 0 };

  const buckets = new Map();
  for (const m of list) {
    const key = normalizeMapKey(m?.mapName);
    if (!key || key === 'unknown') continue;
    let entry = buckets.get(key);
    if (!entry) {
      entry = {
        key,
        label: formatMapLabel(m?.mapName),
        thumb: getMapThumbnailUrl(m?.mapName),
        games: 0,
        wins: 0,
        losses: 0,
        ties: 0,
        kills: 0,
        deaths: 0,
        adrSum: 0,
        adrCount: 0,
        scoreSum: 0,
      };
      buckets.set(key, entry);
    }
    entry.games += 1;
    const res = String(m?.result || '').toUpperCase();
    if (res === 'W') entry.wins += 1;
    else if (res === 'L') entry.losses += 1;
    else entry.ties += 1;

    const st = m?.stats && typeof m.stats === 'object' ? m.stats : {};
    entry.kills += Math.max(0, Number(st.kills) || 0);
    entry.deaths += Math.max(0, Number(st.deaths) || 0);
    const adr = Number(st.adr);
    if (Number.isFinite(adr) && adr > 0) {
      entry.adrSum += adr;
      entry.adrCount += 1;
    }
    entry.scoreSum += Number(m?.score10) || 5;
  }

  const rows = [...buckets.values()].map((r) => {
    const decided = r.wins + r.losses;
    const winRate = decided > 0 ? Math.round((r.wins / decided) * 100) : Math.round((r.wins / r.games) * 100);
    const kd = r.deaths > 0 ? Math.round((r.kills / r.deaths) * 100) / 100 : r.kills;
    const adr = r.adrCount > 0 ? Math.round(r.adrSum / r.adrCount) : null;
    const avgScore = Math.round((r.scoreSum / r.games) * 10) / 10;
    // Slight sample damping so a single lucky game doesn't always beat a solid 5-game record
    const confidence = Math.min(1, r.games / 3);
    const rankScore = (winRate - 50) * 0.45 * confidence + (avgScore - 5) * 4 + (kd - 1) * 8;
    return { ...r, winRate, kd, adr, avgScore, rankScore };
  });

  if (!rows.length) return { best: null, worst: null, mapsPlayed: 0 };

  rows.sort((a, b) => {
    if (b.rankScore !== a.rankScore) return b.rankScore - a.rankScore;
    if (b.games !== a.games) return b.games - a.games;
    return b.winRate - a.winRate;
  });

  const best = rows[0] || null;
  const worst = rows.length >= 2 ? rows[rows.length - 1] : null;
  return { best, worst, mapsPlayed: rows.length };
}

function getMetricDeltaForKpi(bench, metricKey) {
  if (!bench || !Array.isArray(bench.metrics)) return null;
  const row = bench.metrics.find((m) => m.key === metricKey && m.status !== 'insufficient_data');
  if (!row || row.deltaCurrent === null || row.deltaCurrent === undefined || !Number.isFinite(Number(row.deltaCurrent))) {
    return null;
  }
  const delta = Number(row.deltaCurrent);
  const tierLabel = String(bench.currentTierLabel || '').trim();
  const unit = row.unit === '%' ? (getLocale() === 'fa' ? '٪' : '%') : '';
  const decimals = metricKey === 'kd_ratio' ? 2 : metricKey === 'adr' ? 1 : 0;
  const pos = row.polarity === 'lower_better' ? delta <= 0 : delta >= 0;
  const cls = delta === 0 ? 'dash-kpi__delta--even' : pos ? 'dash-kpi__delta--pos' : 'dash-kpi__delta--neg';
  return {
    cls,
    text: `${fmtSignedDelta(delta, decimals, unit)} ${tierLabel ? `vs ${tierLabel}` : ''}`.trim(),
  };
}

function getBenchMetricLabel(key) {
  return t(`coach.rbMetric_${key}`, {}, key);
}

function formatBenchMetricVal(val, unit, key) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  const decimals = key === 'kd_ratio' ? 2 : key === 'adr' ? 1 : 0;
  return unit === '%' ? fmtPct(val, decimals) : fmtNum(val, decimals);
}

function getCalibrationLabel(calibration) {
  if (!calibration) return '';
  const sys = calibration.rankSystem;
  const rank =
    sys === 'premier'
      ? `Premier ${calibration.rankLabel || ''}`.trim()
      : sys === 'faceit'
        ? `FACEIT ${calibration.rankLabel || ''}`.trim()
        : t('onboarding.rankUnranked', {}, 'Unranked');
  const role = calibration.mainRole ? t(`onboarding.role_${calibration.mainRole}`, {}, calibration.mainRole) : '';
  return [rank, role].filter(Boolean).join(' · ');
}

function getPaceInfo(overallPace) {
  if (overallPace === 'above_next_tier') {
    return { cls: 'status-label--ok', label: t('coach.rbPaceAboveNext', {}, 'Playing at Next-Tier Pace') };
  }
  if (overallPace === 'ready_for_next_tier') {
    return { cls: 'status-label--ok', label: t('coach.rbPaceReadyNext', {}, 'Ready for Promotion') };
  }
  if (overallPace === 'needs_work') {
    return { cls: 'status-label--warn', label: t('coach.rbPaceNeedsWork', {}, 'Behind Rank Benchmark') };
  }
  if (overallPace === 'on_pace') {
    return { cls: 'status-label--ct', label: t('coach.rbPaceOnPace', {}, 'On Pace for Your Rank') };
  }
  return { cls: '', label: t('coach.rbPaceInsufficient', {}, 'Need Match Data') };
}

function renderBenchSummaryCardHtml(bench, { loading = false, error = '' } = {}) {
  const isFa = getLocale() === 'fa';
  const title = t('coach.rbTitle', {}, isFa ? 'خلاصهٔ معیار هم‌رنک' : 'Rank Benchmark Summary');

  if (loading && !bench) {
    return `
      <section class="card dash-bench-card" aria-label="${esc(title)}" aria-busy="true">
        <div class="skeleton" style="height:20px;width:55%"></div>
        <div class="skeleton" style="height:68px;width:100%"></div>
        <div class="skeleton" style="height:32px;width:45%"></div>
      </section>`;
  }

  if (!bench) {
    return `
      <section class="card dash-bench-card" aria-label="${esc(title)}">
        <div class="dash-bench-card__head">
          <div>
            <h3 class="card__title">${esc(title)}</h3>
            <p class="card__desc">${esc(error || t('coach.rbReason_no_matches', {}, isFa ? 'برای مقایسه با هم‌رنک، دمو یا بازی ثبت کنید.' : 'Upload a match or .dem file to unlock rank comparisons.'))}</p>
          </div>
        </div>
        <div class="dash-bench-card__foot">
          <a class="btn btn--outline btn--sm" href="/coach" data-nav-link>${esc(isFa ? 'باز کردن مربی هوشمند' : 'Open AI Coach')}</a>
        </div>
      </section>`;
  }

  const pace = getPaceInfo(bench.summary?.overallPace);
  const strongestKey = bench.summary?.strongestVsRank || '';
  const gapKey = bench.summary?.biggestGapToNextTier || '';
  const strongestRow = strongestKey ? bench.metrics?.find((m) => m.key === strongestKey) : null;
  const gapRow = gapKey ? bench.metrics?.find((m) => m.key === gapKey) : null;

  const strongHtml = strongestRow
    ? `<div class="dash-bench-box dash-bench-box--strong">
        <span class="dash-bench-box__kicker">${esc(t('coach.rbStrongestLbl', {}, 'Strongest vs Rank'))}</span>
        <strong class="dash-bench-box__metric">${esc(getBenchMetricLabel(strongestRow.key))}</strong>
        <span class="dash-bench-box__vals dir-ltr">${esc(formatBenchMetricVal(strongestRow.playerValue, strongestRow.unit, strongestRow.key))} / ${esc(formatBenchMetricVal(strongestRow.currentTierTarget, strongestRow.unit, strongestRow.key))}</span>
      </div>`
    : `<div class="dash-bench-box">
        <span class="dash-bench-box__kicker">${esc(t('coach.rbStrongestLbl', {}, 'Strongest vs Rank'))}</span>
        <span class="text-xs text-muted">—</span>
      </div>`;

  const gapHtml = gapRow
    ? `<div class="dash-bench-box dash-bench-box--gap">
        <span class="dash-bench-box__kicker">${esc(t('coach.rbBiggestGapLbl', {}, 'Biggest Gap to Next Tier'))}</span>
        <strong class="dash-bench-box__metric">${esc(getBenchMetricLabel(gapRow.key))}</strong>
        <span class="dash-bench-box__vals dir-ltr">${esc(formatBenchMetricVal(gapRow.playerValue, gapRow.unit, gapRow.key))} → ${esc(formatBenchMetricVal(gapRow.nextTierTarget, gapRow.unit, gapRow.key))}</span>
      </div>`
    : `<div class="dash-bench-box">
        <span class="dash-bench-box__kicker">${esc(t('coach.rbBiggestGapLbl', {}, 'Biggest Gap to Next Tier'))}</span>
        <span class="text-xs text-muted">—</span>
      </div>`;

  const subText = t(
    'coach.rbSummaryCounts',
    {
      aboveNext: fmtDigits(bench.summary?.metricsAboveNextTier ?? 0),
      aboveCur: fmtDigits(bench.summary?.metricsAboveCurrent ?? 0),
      below: fmtDigits(bench.summary?.metricsBelowCurrent ?? 0),
    },
    `${bench.summary?.metricsAboveNextTier ?? 0} at next tier · ${bench.summary?.metricsAboveCurrent ?? 0} above · ${bench.summary?.metricsBelowCurrent ?? 0} behind`
  );

  return `
    <section class="card dash-bench-card" aria-label="${esc(title)}">
      <div class="dash-bench-card__head">
        <div>
          <h3 class="card__title">${esc(title)}</h3>
          <p class="card__desc">${esc(subText)}</p>
        </div>
        <span class="status-label ${pace.cls}">${esc(pace.label)}</span>
      </div>
      <div class="dash-bench-highlights">
        ${strongHtml}
        ${gapHtml}
      </div>
      <div class="dash-bench-card__foot">
        <a class="btn btn--outline btn--sm" href="/coach" data-nav-link>${esc(isFa ? 'باز کردن مربی هوشمند' : 'Open AI Coach')}</a>
        ${
          gapRow
            ? `<button type="button" class="btn btn--ghost btn--sm" data-dash-action="ask-gap">${esc(t('coach.rbAskCoachGapBtn', {}, 'Ask Coach'))}</button>`
            : ''
        }
      </div>
    </section>`;
}

function renderRecentMatchesHtml(matches = []) {
  const isFa = getLocale() === 'fa';
  const recent = matches.slice(0, 5);

  const rowsHtml = recent
    .map((m) => {
      const res = String(m?.result || '').toUpperCase();
      const resCls = res === 'W' ? 'dash-result--w' : res === 'L' ? 'dash-result--l' : 'dash-result--t';
      const resLabel =
        res === 'W'
          ? t('personal.resWin', {}, 'Win')
          : res === 'L'
            ? t('personal.resLoss', {}, 'Loss')
            : t('personal.resTie', {}, 'Draw');
      const mapLabel = formatMapLabel(m?.mapName);
      const mapThumb = getMapThumbnailUrl(m?.mapName);
      const s1 = fmtDigits(m?.team1Score ?? 0);
      const s2 = fmtDigits(m?.team2Score ?? 0);
      const st = m?.stats || {};
      const kda = `${fmtDigits(st.kills ?? 0)}/${fmtDigits(st.deaths ?? 0)}/${fmtDigits(st.assists ?? 0)}`;
      const adr = st.adr ? fmtNum(st.adr, 1) : '—';
      const hs = Number.isFinite(Number(st.hs)) ? fmtPct(st.hs, 0) : '—';
      const hasDemo = Boolean(m?.demoArchive?.overviewFileId || m?.demoArchive?.folderId || m?.source === 'demo');
      const dateTxt = fmtDate(m?.date || m?.createdAt, { month: 'short', day: 'numeric' });
      const href = `/matches/${encodeURIComponent(String(m?.id || ''))}`;
      const rowAria = t('personal.recentAria', { map: mapLabel, s1, s2 }, `Open ${mapLabel} ${s1}:${s2}`);

      return `
        <tr class="dash-match-row" data-match-href="${esc(href)}" tabindex="0" role="link" aria-label="${esc(rowAria)}">
          <td>
            <div class="dash-map-cell">
              <img class="dash-map-thumb" src="${esc(mapThumb)}" alt="" width="48" height="27" loading="lazy" decoding="async">
              <a class="dash-match-link dir-ltr" href="${esc(href)}" data-nav-link>${esc(mapLabel)}</a>
              ${hasDemo ? `<span class="status-label status-label--ct" title="Demo verified">DEM ✓</span>` : ''}
            </div>
          </td>
          <td><span class="dash-result ${resCls}">${esc(resLabel)}</span></td>
          <td class="col-num"><span class="dir-ltr">${esc(s1)}:${esc(s2)}</span></td>
          <td class="col-num"><span class="dir-ltr">${esc(kda)}</span></td>
          <td class="col-num"><span class="dir-ltr">${esc(adr)}</span></td>
          <td class="col-num"><span class="dir-ltr">${esc(hs)}</span></td>
          <td class="col-num text-muted">${esc(dateTxt)}</td>
        </tr>`;
    })
    .join('');

  return `
    <section aria-label="${esc(t('personal.recentTitle', {}, 'Recent 5 Matches'))}">
      <div class="dash-section-head">
        <div>
          <h2 class="dash-section-head__title">${esc(t('personal.recentTitle', {}, isFa ? '۵ بازی آخر شخصی' : 'Recent 5 Matches'))}</h2>
          <p class="text-xs text-muted">${esc(t('personal.recentSub', {}, isFa ? 'برای مشاهدهٔ جزئیات و رادار هر بازی روی آن کلیک کنید' : 'Click any match to inspect stats and 2D radar'))}</p>
        </div>
        <a class="btn btn--outline btn--sm" href="/matches" data-nav-link>${esc(isFa ? `مشاهدهٔ همه (${fmtDigits(matches.length)})` : `View All Matches (${matches.length})`)}</a>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>${esc(isFa ? 'مپ' : 'Map')}</th>
              <th>${esc(isFa ? 'نتیجه' : 'Result')}</th>
              <th class="col-num">${esc(isFa ? 'اسکور' : 'Score')}</th>
              <th class="col-num"><span class="dir-ltr">K/D/A</span></th>
              <th class="col-num"><span class="dir-ltr">ADR</span></th>
              <th class="col-num"><span class="dir-ltr">HS%</span></th>
              <th class="col-num">${esc(isFa ? 'تاریخ' : 'Date')}</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    </section>`;
}

function renderBestWorstMapsHtml(summary) {
  const isFa = getLocale() === 'fa';
  if (!summary?.best) return '';

  const renderCard = (item, kind) => {
    const isBest = kind === 'best';
    const kicker = isBest
      ? isFa ? 'بهترین مپ' : 'Best Map'
      : isFa ? 'نیازمند تمرین' : 'Needs Work';
    const gamesLbl = t('personal.mapAdvGames', { count: fmtDigits(item.games) }, `${item.games}G`);
    const wrTxt = fmtPct(item.winRate, 0);
    const kdTxt = fmtNum(item.kd, 2);
    const adrTxt = item.adr !== null ? fmtNum(item.adr, 0) : '—';

    return `
      <a class="dash-map-card dash-map-card--${isBest ? 'best' : 'worst'}" href="/maps" data-nav-link>
        <img class="dash-map-card__img" src="${esc(item.thumb)}" alt="${esc(item.label)}" width="112" height="63" loading="lazy" decoding="async">
        <div class="dash-map-card__body">
          <span class="dash-map-card__kicker">${esc(kicker)}</span>
          <strong class="dash-map-card__name dir-ltr">${esc(item.label)}</strong>
          <div class="dash-map-card__stats">
            <span class="dir-ltr">${esc(gamesLbl)}</span>
            <span class="meta-sep" aria-hidden="true">·</span>
            <span class="num dir-ltr">${esc(wrTxt)} WR</span>
            <span class="meta-sep" aria-hidden="true">·</span>
            <span class="num dir-ltr">${esc(kdTxt)} K/D</span>
            ${adrTxt !== '—' ? `<span class="meta-sep" aria-hidden="true">·</span><span class="num dir-ltr">${esc(adrTxt)} ADR</span>` : ''}
          </div>
        </div>
      </a>`;
  };

  return `
    <section aria-label="${esc(t('personal.mapsTitle', {}, 'Map Performance'))}">
      <div class="dash-section-head">
        <h2 class="dash-section-head__title">${esc(isFa ? 'بهترین و ضعیف‌ترین مپ' : 'Best & Weakest Map')}</h2>
        <a class="btn btn--outline btn--sm" href="/maps" data-nav-link>${esc(isFa ? 'تحلیلگر مپ‌ها' : 'Open Map Analyzer')}</a>
      </div>
      <div class="dash-maps-grid">
        ${renderCard(summary.best, 'best')}
        ${summary.worst ? renderCard(summary.worst, 'worst') : ''}
      </div>
    </section>`;
}

export function renderDashboardHtml({
  auth = false,
  needsPasswordChange = false,
  player = null,
  calibration = null,
  steamProfile = null,
  drive = null,
  matches = [],
  bench = null,
  benchLoading = false,
  benchError = '',
  syncing = false,
} = {}) {
  const isFa = getLocale() === 'fa';

  if (!auth) {
    return `
      <div class="container container--app dash">
        <section class="dash-empty">
          <img class="dash-empty__img" src="/assets/personal-empty.webp" alt="${esc(isFa ? 'فضای شخصی MatchMind CS2' : 'MatchMind CS2 personal workspace')}" width="168" height="168" decoding="async">
          <h1 class="dash-empty__title">${esc(t('personal.gateTitle', {}, isFa ? 'ورود به فضای شخصی MatchMind CS2' : 'Sign in to Your Personal Workspace'))}</h1>
          <p class="dash-empty__desc">${esc(t('personal.dashGateSub', {}, isFa ? 'برای مشاهدهٔ آمار شخصی، هدف بازی بعدی و تحلیل دموهای CS2 با گوگل وارد شوید.' : 'Sign in with Google to track your CS2 matches, rank benchmarks, and personal coaching insights.'))}</p>
          <div class="dash-empty__actions">
            <button type="button" class="btn btn--primary btn--lg" data-dash-action="google-signin">${esc(isFa ? 'ورود با Google' : 'Sign in with Google')}</button>
            <a class="btn btn--outline btn--lg" href="/sample">${esc(isFa ? 'مشاهدهٔ نمونهٔ زنده' : 'Explore Live Sample')}</a>
          </div>
        </section>
      </div>`;
  }

  if (needsPasswordChange) {
    return `
      <div class="container container--app dash">
        <section class="dash-notice dash-notice--warn">
          <div class="dash-notice__body">
            <h1 class="dash-notice__title">${esc(t('personal.gatePwTitle', {}, 'Change Temporary Password'))}</h1>
            <p class="dash-notice__desc">${esc(t('personal.gatePwDesc', {}, 'Please set your personal password in Settings before accessing your Google Drive workspace.'))}</p>
          </div>
          <div class="dash-notice__actions">
            <a class="btn btn--primary" href="/settings" data-nav-link>${esc(t('personal.gatePwBtn', {}, 'Open Settings'))}</a>
          </div>
        </section>
      </div>`;
  }

  const displayName = String(player?.name || player?.displayName || t('personal.playerFallback', {}, 'Player'));
  const hasDriveToken = Boolean(drive?.auth?.hasToken);
  const hasDriveHint = Boolean(drive?.auth?.hasSignedInUser);
  const isDriveLoading = Boolean(drive?.loading || drive?.auth?.silentRefreshing || syncing);
  const driveStatusCls = hasDriveToken ? 'is-connected' : isDriveLoading ? 'is-warn' : '';
  const driveStatusText = hasDriveToken
    ? t('personal.connectedWord', {}, 'Drive Connected')
    : isDriveLoading
      ? isFa ? 'در حال همگام‌سازی...' : 'Syncing Drive...'
      : isFa ? 'اتصال Drive' : 'Connect Drive';

  const calibText = getCalibrationLabel(calibration);
  const fbSteamId = String(
    steamProfile?.steamId64 ||
      (typeof window !== 'undefined' ? window.CS2Firebase?.getState?.()?.profile?.steamId64 : '') ||
      ''
  ).trim();
  const sp = steamProfile?.profile || null;
  let steamChipHtml = '';
  if (sp || fbSteamId) {
    const safeSteamAvatar = /^https:\/\//i.test(String(sp?.avatarUrl || '')) ? String(sp.avatarUrl) : '';
    const steamName = String(sp?.personaName || (fbSteamId ? `Steam · ${fbSteamId.slice(-4)}` : 'Steam')).trim();
    const cs2Hrs =
      sp?.cs2HoursTotal !== null && sp?.cs2HoursTotal !== undefined ? `${fmtDigits(sp.cs2HoursTotal)}h` : '';
    steamChipHtml = `
      <a class="dash-steam-chip" href="/settings?tab=profile" data-nav-link title="${esc(isFa ? 'پروفایل استیم متصل' : 'Linked Steam profile')}">
        ${safeSteamAvatar ? `<img class="dash-steam-chip__avatar" src="${esc(safeSteamAvatar)}" alt="" width="18" height="18" referrerpolicy="no-referrer">` : ''}
        <span class="dash-steam-chip__name dir-ltr">${esc(steamName)}</span>
        ${cs2Hrs ? `<span class="dash-steam-chip__hours dir-ltr">${esc(cs2Hrs)}</span>` : ''}
      </a>`;
  }
  const kpis = computeDashboardKpis(matches);
  const mapSummary = computeBestAndWorstMaps(matches);

  const heroHtml = `
    <header class="dash-hero">
      <div class="dash-hero__info">
        <h1 class="dash-hero__title">${esc(isFa ? `سلام، ${displayName}` : `Welcome back, ${displayName}`)}</h1>
        <div class="dash-hero__meta">
          ${calibText ? `<span class="dash-hero__rank">${esc(calibText)}</span><span class="meta-sep" aria-hidden="true">·</span>` : ''}
          ${steamChipHtml}
          <button type="button" class="dash-drive-btn ${driveStatusCls}" data-dash-action="${hasDriveToken ? 'sync' : 'connect-drive'}" title="${esc(t('personal.driveChipTitle', {}, 'Google Drive CS2 Data'))}">
            <span class="dash-drive-dot" aria-hidden="true"></span>
            <span class="dir-ltr">CS2 Data</span>
            <span>· ${esc(driveStatusText)}</span>
          </button>
        </div>
      </div>
      <div class="dash-hero__actions">
        ${hasDriveToken ? `<button type="button" class="btn btn--ghost btn--sm" data-dash-action="sync"${isDriveLoading ? ' disabled' : ''}>${esc(t('personal.syncBtn', {}, isFa ? 'همگام‌سازی' : 'Sync'))}</button>` : ''}
        <a class="btn btn--primary" href="/upload" data-nav-link>${esc(isFa ? 'آپلود دمو' : 'Upload Demo')}</a>
      </div>
    </header>`;

  const driveBannerHtml =
    !hasDriveToken && !matches.length
      ? `
      <section class="dash-notice dash-notice--ct">
        <div class="dash-notice__body">
          <h2 class="dash-notice__title">${esc(isFa ? 'اتصال پوشهٔ CS2 Data در Google Drive' : 'Connect Google Drive (CS2 Data)')}</h2>
          <p class="dash-notice__desc">${esc(
            hasDriveHint
              ? t('personal.gateDriveDescReturning', {}, 'Confirm Google Drive access with one click to load your saved matches from CS2 Data.')
              : t('personal.gateDriveDescNew', {}, 'Your personal matches and .dem archives are stored privately inside your Google Drive.')
          )}</p>
        </div>
        <div class="dash-notice__actions">
          <button type="button" class="btn btn--ct" data-dash-action="connect-drive"${drive?.auth?.connecting ? ' disabled' : ''}>${esc(
            hasDriveHint
              ? t('personal.gateDriveReconnect', {}, 'Reconnect Drive')
              : t('personal.gateDriveConnect', {}, 'Connect Google Drive')
          )}</button>
          <a class="btn btn--ghost btn--sm" href="/sample">${esc(isFa ? 'نمونهٔ زنده' : 'Live Sample')}</a>
        </div>
      </section>`
      : hasDriveToken && !matches.length && (drive?.needsFolderLink || drive?.rootFolderMissing)
        ? `
      <section class="dash-notice ${drive?.needsFolderLink ? 'dash-notice--warn' : 'dash-notice--ct'}">
        <div class="dash-notice__body">
          <h2 class="dash-notice__title">${esc(
            drive?.needsFolderLink
              ? isFa ? 'اتصال مجدد به پوشهٔ قبلی CS2 Data' : 'Reconnect Your Previous CS2 Data Folder'
              : isFa ? 'انتخاب یا ساخت پوشهٔ CS2 Data' : 'Link or Create CS2 Data Folder'
          )}</h2>
          <p class="dash-notice__desc">${esc(
            drive?.needsFolderLink
              ? isFa
                ? 'پوشهٔ قبلی شما در گوگل درایو با این نشست قابل مشاهده نیست. برای جلوگیری از ساخت پوشهٔ تکراری، پوشهٔ قبلی را مستقیماً از درایو انتخاب کنید.'
                : 'Your previously linked CS2 Data folder is not visible to this session under drive.file. Pick it directly to reconnect without creating a duplicate.'
              : isFa
                ? 'اگر از قبل پوشهٔ CS2 Data دارید آن را انتخاب کنید، وگرنه یک پوشهٔ جدید بسازید.'
                : 'Select an existing CS2 Data folder from Google Drive or create a fresh one.'
          )}</p>
        </div>
        <div class="dash-notice__actions">
          <button type="button" class="btn btn--primary" data-dash-action="pick-drive-folder">${esc(isFa ? 'انتخاب پوشهٔ قبلی (Picker)' : 'Pick Existing Folder')}</button>
          <button type="button" class="btn btn--outline" data-dash-action="create-drive-folder">${esc(isFa ? 'ساخت پوشهٔ جدید' : 'Create New Folder')}</button>
        </div>
      </section>`
        : '';

  if (kpis.total === 0) {
    return `
      <div class="container container--app dash">
        ${heroHtml}
        ${driveBannerHtml}
        <section class="dash-empty">
          <img class="dash-empty__img" src="/assets/personal-empty.webp" alt="${esc(isFa ? 'هنوز مسابقه‌ای ثبت نشده است' : 'No personal CS2 matches yet')}" width="168" height="168" loading="lazy" decoding="async">
          <h2 class="dash-empty__title">${esc(t('personal.profileEmptyTitle', {}, isFa ? 'هنوز مسابقه‌ای در فضای شخصی شما ثبت نشده' : 'No personal matches yet'))}</h2>
          <p class="dash-empty__desc">${esc(isFa ? 'اولین فایل .dem یا .dem.bz2 خود را آپلود کنید تا داشبورد، معیار هم‌رنک و تحلیل مپ‌ها فعال شوند.' : 'Upload your first .dem or .dem.bz2 replay to unlock KPIs, rank benchmarks, and map insights.')}</p>
          <div class="dash-empty__actions">
            <a class="btn btn--outline btn--lg" href="/upload" data-nav-link>${esc(isFa ? 'آپلود اولین فایل .dem' : 'Upload Your First .dem')}</a>
            <a class="btn btn--ghost btn--lg" href="/sample">${esc(isFa ? 'بررسی نمونهٔ زنده' : 'Explore Live Sample')}</a>
          </div>
        </section>
        <div id="dash-goal-mount"></div>
      </div>`;
  }

  const adrDelta = getMetricDeltaForKpi(bench, 'adr');
  const kdDelta = getMetricDeltaForKpi(bench, 'kd_ratio');
  const hsDelta = getMetricDeltaForKpi(bench, 'headshot_pct');

  const kpisHtml = `
    <section class="dash-kpis" aria-label="${esc(isFa ? 'شاخص‌های کلیدی عملکرد' : 'Key Performance Indicators')}">
      <article class="dash-kpi">
        <div class="dash-kpi__top">
          <span class="dash-kpi__label">ADR</span>
          ${adrDelta ? `<span class="dash-kpi__delta ${adrDelta.cls} dir-ltr">${esc(adrDelta.text)}</span>` : ''}
        </div>
        <div class="dash-kpi__value dir-ltr">${esc(kpis.adrAvg !== null ? fmtNum(kpis.adrAvg, 1) : '—')}</div>
        <div class="dash-kpi__sub">${esc(isFa ? `${fmtDigits(kpis.demoCount)} دمو تأییدشده` : `${kpis.demoCount} demo-backed`)}</div>
      </article>
      <article class="dash-kpi">
        <div class="dash-kpi__top">
          <span class="dash-kpi__label">K/D</span>
          ${kdDelta ? `<span class="dash-kpi__delta ${kdDelta.cls} dir-ltr">${esc(kdDelta.text)}</span>` : ''}
        </div>
        <div class="dash-kpi__value dir-ltr">${esc(kpis.kd !== null ? fmtNum(kpis.kd, 2) : '—')}</div>
        <div class="dash-kpi__sub dir-ltr">${esc(`${fmtDigits(kpis.killsTotal)}K / ${fmtDigits(kpis.deathsTotal)}D`)}</div>
      </article>
      <article class="dash-kpi">
        <div class="dash-kpi__top">
          <span class="dash-kpi__label">HS%</span>
          ${hsDelta ? `<span class="dash-kpi__delta ${hsDelta.cls} dir-ltr">${esc(hsDelta.text)}</span>` : ''}
        </div>
        <div class="dash-kpi__value dir-ltr">${esc(kpis.hsPct !== null ? fmtPct(kpis.hsPct, 1) : '—')}</div>
        <div class="dash-kpi__sub">${esc(t('personal.kpiHsSub', { mvp: fmtDigits(kpis.mvpsTotal) }, `${kpis.mvpsTotal} total MVPs`))}</div>
      </article>
      <article class="dash-kpi">
        <div class="dash-kpi__top">
          <span class="dash-kpi__label">${esc(t('personal.kpiWr', {}, 'Win Rate'))}</span>
        </div>
        <div class="dash-kpi__value dir-ltr">${esc(kpis.winRate !== null ? fmtPct(kpis.winRate, 1) : '—')}</div>
        <div class="dash-kpi__sub">${esc(t('personal.kpiTotalSub', { wins: fmtDigits(kpis.wins), losses: fmtDigits(kpis.losses) }, `${kpis.wins}W · ${kpis.losses}L`))}</div>
      </article>
    </section>`;

  const splitRowHtml = `
    <div class="dash-split">
      <div class="dash-split__goal" id="dash-goal-mount"></div>
      <div class="dash-split__bench">${renderBenchSummaryCardHtml(bench, { loading: benchLoading, error: benchError })}</div>
    </div>`;

  return `
    <div class="container container--app dash">
      ${heroHtml}
      ${driveBannerHtml}
      ${kpisHtml}
      ${splitRowHtml}
      ${renderRecentMatchesHtml(matches)}
      ${renderBestWorstMapsHtml(mapSummary)}
    </div>`;
}

export async function mount(ctx) {
  const container = ctx?.container;
  if (!container) return { unmount: () => {} };

  let destroyed = false;
  let goalCtrl = null;
  let currentBench = null;
  let benchLoading = false;
  let benchError = '';
  let syncing = false;
  let lastBenchKey = '';

  const buildGapPrompt = () => {
    if (!currentBench?.summary?.biggestGapToNextTier) return '';
    const gapRow = currentBench.metrics?.find((m) => m.key === currentBench.summary.biggestGapToNextTier);
    if (!gapRow) return '';
    return t(
      'coach.rbAskGapPrompt',
      {
        current: currentBench.currentTierLabel || currentBench.rankLabel || '',
        next: currentBench.nextTierLabel || '',
        metric: getBenchMetricLabel(gapRow.key),
        val: formatBenchMetricVal(gapRow.playerValue, gapRow.unit, gapRow.key),
        curTarget: formatBenchMetricVal(gapRow.currentTierTarget, gapRow.unit, gapRow.key),
        nextTarget: formatBenchMetricVal(gapRow.nextTierTarget, gapRow.unit, gapRow.key),
      },
      `My biggest rank benchmark gap is ${getBenchMetricLabel(gapRow.key)}. What should I focus on in my next 3 matches?`
    );
  };

  const loadRankBenchmark = async (matches, calibration) => {
    if (!matches.length || !isAuthenticated()) return;
    const pid = String(getActivePlayer()?.id || '');
    const cacheKey = `${pid}|${matches.length}|${calibration?.rankTierId || 'unranked'}|${calibration?.mainRole || 'flex'}|${getLocale()}`;
    if (cacheKey === lastBenchKey && currentBench) return;

    const cached = DASHBOARD_BENCH_CACHE.get(cacheKey);
    if (cached) {
      currentBench = cached;
      lastBenchKey = cacheKey;
      paint();
      return;
    }

    lastBenchKey = cacheKey;
    benchLoading = true;
    benchError = '';
    paint();

    try {
      const token = getDriveAccessToken();
      const res = await post('/api/personal/rank-benchmark', {
        personalMatches: matches.slice(0, 60),
        playerCalibration: calibration || undefined,
        personalDriveToken: token || undefined,
      });
      if (destroyed) return;
      if (res?.ok && res.rankBenchmark) {
        currentBench = res.rankBenchmark;
        DASHBOARD_BENCH_CACHE.set(cacheKey, res.rankBenchmark);
      }
    } catch (err) {
      if (destroyed) return;
      benchError = err?.message || t('coach.rbError', {}, 'Could not load rank benchmark.');
    } finally {
      if (!destroyed) {
        benchLoading = false;
        paint();
      }
    }
  };

  const mountGoal = (snap) => {
    const host = container.querySelector('#dash-goal-mount');
    if (!host) {
      if (goalCtrl) {
        goalCtrl.destroy();
        goalCtrl = null;
      }
      return;
    }
    if (goalCtrl) goalCtrl.destroy();
    goalCtrl = mountGoalCard(host, {
      goal: snap.goals?.active || null,
      loading: Boolean(snap.goals?.loading),
      publicOnly: true,
      playerName: String(snap.session?.player?.name || ''),
      onAskAi: (prompt) => openChatWithPrompt(prompt),
    });
  };

  const paint = () => {
    if (destroyed) return;
    const snap = getState();
    const auth = Boolean(snap.session?.token && snap.session?.player);
    const matches = Array.isArray(snap.matches) ? snap.matches : [];
    const calibration = auth ? getPlayerCalibrationPayload() : null;
    const drive = getDriveState();

    container.innerHTML = renderDashboardHtml({
      auth,
      needsPasswordChange: mustChangePassword(),
      player: snap.session?.player || null,
      calibration,
      steamProfile: snap.steamProfile || null,
      drive,
      matches,
      bench: currentBench,
      benchLoading,
      benchError,
      syncing,
    });

    if (auth && !mustChangePassword()) {
      mountGoal(snap);
    } else if (goalCtrl) {
      goalCtrl.destroy();
      goalCtrl = null;
    }
  };

  const handleSync = async () => {
    if (syncing || !isAuthenticated()) return;
    syncing = true;
    paint();
    try {
      await loadMatchesIndex({ forceReload: true, createIfMissing: false });
      toast(getLocale() === 'fa' ? 'داده‌های Drive همگام شد.' : 'Google Drive synced.', 'ok');
    } catch (err) {
      if (err?.code === 'DRIVE_AUTH_REQUIRED') {
        await connectPersonalDrive(false);
      } else {
        toast(err?.message || 'Sync failed', 'danger');
      }
    } finally {
      syncing = false;
      paint();
    }
  };

  const onClick = async (ev) => {
    const actionBtn = ev.target?.closest?.('[data-dash-action]');
    if (actionBtn) {
      const action = actionBtn.getAttribute('data-dash-action');
      if (action === 'google-signin') {
        actionBtn.disabled = true;
        try {
          await signInWithGoogle({ remember: true, locale: getLocale() });
          await syncPersonalDriveHint({ autoRefresh: true }).catch(() => false);
          if (getDriveAccessToken()) {
            await loadMatchesIndex({ forceReload: false, createIfMissing: false }).catch(() => {});
          }
          paint();
          const tourStarted = maybeStartWorkspaceTour({ router: ctx?.router });
          if (!tourStarted) maybeShowOnboarding();
        } catch (err) {
          toast(err?.message || t('entry.loginFailedErr', {}, 'Sign-in failed.'), 'danger');
        } finally {
          if (!destroyed) {
            actionBtn.disabled = false;
            paint();
          }
        }
        return;
      }
      if (action === 'connect-drive') {
        await connectPersonalDrive(false);
        return;
      }
      if (action === 'pick-drive-folder') {
        actionBtn.disabled = true;
        try {
          const res = await linkExistingDriveFolderWithPicker();
          if (res?.ok) {
            toast(
              getLocale() === 'fa'
                ? `پوشه متصل شد (${fmtDigits(res.matchesCount || 0)} مسابقه بارگذاری شد).`
                : `Folder linked (${res.matchesCount || 0} matches loaded).`,
              'ok'
            );
          }
        } catch (err) {
          toast(err?.message || (getLocale() === 'fa' ? 'اتصال پوشه ناموفق بود.' : 'Could not link folder.'), 'danger');
        } finally {
          if (!destroyed) {
            actionBtn.disabled = false;
            paint();
          }
        }
        return;
      }
      if (action === 'create-drive-folder') {
        actionBtn.disabled = true;
        try {
          await createNewDriveRootFolder({ allowReplaceSaved: true });
          toast(getLocale() === 'fa' ? 'پوشهٔ CS2 Data ساخته و متصل شد.' : 'CS2 Data folder created.', 'ok');
        } catch (err) {
          toast(err?.message || (getLocale() === 'fa' ? 'ساخت پوشه ناموفق بود.' : 'Could not create folder.'), 'danger');
        } finally {
          if (!destroyed) {
            actionBtn.disabled = false;
            paint();
          }
        }
        return;
      }
      if (action === 'sync') {
        await handleSync();
        return;
      }
      if (action === 'ask-gap') {
        const prompt = buildGapPrompt();
        if (prompt) openChatWithPrompt(prompt);
        return;
      }
    }

    const row = ev.target?.closest?.('[data-match-href]');
    if (row && !ev.target.closest('a')) {
      const href = row.getAttribute('data-match-href');
      if (href && ctx?.router?.navigate) {
        void ctx.router.navigate(href);
      }
    }
  };

  const onKeyDown = (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const row = ev.target?.closest?.('[data-match-href]');
    if (!row) return;
    ev.preventDefault();
    const href = row.getAttribute('data-match-href');
    if (href && ctx?.router?.navigate) {
      void ctx.router.navigate(href);
    }
  };

  container.addEventListener('click', onClick);
  container.addEventListener('keydown', onKeyDown);

  const unsubState = subscribe(
    (snap, keys) => {
      paint();
      if (keys.includes('matches') || keys.includes('session')) {
        const list = Array.isArray(snap.matches) ? snap.matches : [];
        if (list.length) {
          void loadRankBenchmark(list, getPlayerCalibrationPayload());
        } else {
          currentBench = null;
          lastBenchKey = '';
        }
      }
    },
    ['session', 'matches', 'steamProfile']
  );

  const unsubDrive = subscribeDriveState(() => {
    paint();
  });

  // Initial paint + non-blocking session/Drive hydration
  paint();

  if (!getState().ui?.authReady) {
    await restoreSession().catch(() => false);
  }
  if (destroyed) return { unmount: () => {} };

  if (isAuthenticated() && !mustChangePassword()) {
    await syncPersonalDriveHint({ autoRefresh: true }).catch(() => false);
    const matches = getState().matches || [];
    if (!matches.length && getDriveAccessToken()) {
      await loadMatchesIndex({ forceReload: false, createIfMissing: false }).catch(() => {});
    } else if (matches.length) {
      void loadRankBenchmark(matches, getPlayerCalibrationPayload());
    }
    paint();
    const tourStarted = maybeStartWorkspaceTour({ router: ctx?.router });
    if (!tourStarted) maybeShowOnboarding();
  } else {
    paint();
  }

  return {
    unmount: () => {
      destroyed = true;
      container.removeEventListener('click', onClick);
      container.removeEventListener('keydown', onKeyDown);
      unsubState();
      unsubDrive();
      if (goalCtrl) {
        goalCtrl.destroy();
        goalCtrl = null;
      }
    },
  };
}
