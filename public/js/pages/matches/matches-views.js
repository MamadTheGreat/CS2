/* MatchMind CS2 Personal Matches — Archive, Side Cards & 6-Tab Detail Views
 * Pure HTML rendering layer extracted from /public/js/pages/matches.js.
 */
import { getActivePlayer } from '../../core/auth.js';
import {
  esc,
  fmtDate,
  fmtDigits,
  fmtNum,
  fmtPct,
  getLocale,
  renderEmptyState,
  t,
} from '../../core/ui.js';
import {
  formatMapLabel,
  getMapThumbnailUrl,
  normalizeMapSlug,
} from '../../core/maps-meta.js';
import {
  DETAIL_TABS,
  buildLocalFallbackRecap,
  computeScoreboardRows,
  extractMatchDetailMetrics,
  filterAndSortMatches,
  formatTurningPointReason,
  hasDemoArchive,
  modeDisplayLabel,
  resultClass,
  resultText,
  sortScoreboardRows,
} from './matches-data.js';

export function renderArchiveHtml(localState, locale = getLocale()) {
  const isFa = locale === 'fa';
  const matches = Array.isArray(localState.matches) ? localState.matches : [];
  const filters = localState.filters || { map: 'all', mode: 'all', query: '', sort: 'newest' };
  const filtered = filterAndSortMatches(matches, filters);

  const uniqueMaps = [...new Set(matches.map((m) => normalizeMapSlug(m?.mapName)).filter(Boolean))].sort();
  const totalCount = filtered.length;
  const wins = filtered.filter((m) => String(m.result || '').toUpperCase() === 'W').length;
  const winPct = totalCount ? (wins / totalCount) * 100 : 0;
  const sumK = filtered.reduce((acc, m) => acc + Number(m.stats?.kills || 0), 0);
  const sumD = filtered.reduce((acc, m) => acc + Number(m.stats?.deaths || 0), 0);
  const avgKd = totalCount ? sumK / Math.max(1, sumD) : 0;
  const avgAdr = totalCount
    ? filtered.reduce((acc, m) => acc + Number(m.stats?.adr || 0), 0) / totalCount
    : 0;

  const modes = [
    ['all', isFa ? 'همه' : 'All'],
    ['premier', 'Premier'],
    ['faceit', 'FACEIT'],
    ['competitive', isFa ? 'رقابتی' : 'Competitive'],
  ];

  const driveNotice =
    !localState.driveConnected && !matches.length
      ? `
        <div class="match-banner">
          <div class="match-banner__body">
            <strong class="text-sm">${esc(isFa ? 'برای بارگذاری آرشیو مسابقات گوگل درایو را وصل کنید' : 'Connect Google Drive to load your personal match archive')}</strong>
            <span class="text-xs text-secondary">${esc(isFa ? 'توکن Google Drive فقط در حافظهٔ موقت (RAM) نگه داشته می‌شود و اطلاعات در CS2 Data شما می‌ماند.' : 'Your Drive token stays strictly in RAM and all matches live inside your own CS2 Data folder.')}</span>
          </div>
          <button type="button" class="btn btn--primary btn--sm" data-matches-action="connect-drive">${esc(isFa ? 'اتصال Drive' : 'Connect Drive')}</button>
        </div>`
      : '';

  const tableRows = filtered
    .map((m) => {
      const id = encodeURIComponent(String(m.id || ''));
      const mapLabel = formatMapLabel(m.mapName);
      const rc = resultClass(m.result);
      const k = Number(m.stats?.kills || 0);
      const d = Number(m.stats?.deaths || 0);
      const a = Number(m.stats?.assists || 0);
      const adr = Number(m.stats?.adr || 0);
      const hs = Number(m.stats?.hs || 0);
      const kd = k / Math.max(1, d);
      const demo = hasDemoArchive(m);
      const customTitle = String(m.title || '').trim();
      return `
        <tr class="matches-row" data-match-href="/matches/${id}" tabindex="0" role="link">
          <td>
            <div class="matches-map-cell">
              <img class="matches-map-thumb" src="${esc(getMapThumbnailUrl(m.mapName))}" alt="" width="52" height="29" loading="lazy">
              <div class="matches-map-meta">
                ${
                  customTitle
                    ? `<a class="matches-map-name" href="/matches/${id}" data-nav-link>${esc(customTitle)}</a>
                       <span class="matches-map-date"><span class="dir-ltr">${esc(mapLabel)}</span> · ${esc(m.date ? fmtDate(m.date) : '—')}</span>`
                    : `<a class="matches-map-name" href="/matches/${id}" data-nav-link><span class="dir-ltr">${esc(mapLabel)}</span></a>
                       <span class="matches-map-date">${esc(m.date ? fmtDate(m.date) : '—')}</span>`
                }
              </div>
            </div>
          </td>
          <td>${esc(modeDisplayLabel(m.mode, locale))}</td>
          <td><span class="matches-result-dot matches-result-dot--${rc}">${esc(resultText(m.result, locale))}</span></td>
          <td class="col-num"><span class="dir-ltr">${esc(fmtDigits(`${m.team1Score ?? 0}:${m.team2Score ?? 0}`))}</span></td>
          <td class="col-num"><span class="dir-ltr">${esc(fmtDigits(`${k}/${d}/${a}`))}</span></td>
          <td class="col-num">${esc(fmtNum(kd, 2))}</td>
          <td class="col-num">${esc(fmtNum(adr, 0))}</td>
          <td class="col-num">${esc(fmtPct(hs, 0))}</td>
          <td class="col-num"><span class="matches-demo-tag${demo ? '' : ' matches-demo-tag--none'}">${esc(demo ? 'DEMO' : '—')}</span></td>
        </tr>`;
    })
    .join('');

  const mobileCards = filtered
    .map((m) => {
      const id = encodeURIComponent(String(m.id || ''));
      const mapLabel = formatMapLabel(m.mapName);
      const rc = resultClass(m.result);
      const k = Number(m.stats?.kills || 0);
      const d = Number(m.stats?.deaths || 0);
      const a = Number(m.stats?.assists || 0);
      const adr = Number(m.stats?.adr || 0);
      const hs = Number(m.stats?.hs || 0);
      const kd = k / Math.max(1, d);
      const customTitle = String(m.title || '').trim();
      return `
        <a class="matches-mob-card" href="/matches/${id}" data-nav-link>
          <div class="matches-mob-card__top">
            <div class="matches-map-cell">
              <img class="matches-map-thumb" src="${esc(getMapThumbnailUrl(m.mapName))}" alt="" width="52" height="29" loading="lazy">
              <div class="matches-map-meta">
                <strong class="matches-map-name">${esc(customTitle || mapLabel)}</strong>
                <span class="matches-map-date">${customTitle ? `<span class="dir-ltr">${esc(mapLabel)}</span> · ` : ''}${esc(modeDisplayLabel(m.mode, locale))} · ${esc(m.date ? fmtDate(m.date) : '—')}</span>
              </div>
            </div>
            <span class="matches-result-dot matches-result-dot--${rc}"><span class="dir-ltr">${esc(fmtDigits(`${m.team1Score ?? 0}:${m.team2Score ?? 0}`))}</span></span>
          </div>
          <div class="matches-mob-card__stats">
            <div><span>K/D/A</span>${esc(fmtDigits(`${k}/${d}/${a}`))}</div>
            <div><span>K/D</span>${esc(fmtNum(kd, 2))}</div>
            <div><span>ADR</span>${esc(fmtNum(adr, 0))}</div>
            <div><span>HS%</span>${esc(fmtPct(hs, 0))}</div>
          </div>
        </a>`;
    })
    .join('');

  const emptyHtml = !matches.length
    ? renderEmptyState({
        title: isFa ? 'هنوز مسابقه‌ای ثبت نشده است' : 'No matches saved yet',
        description: isFa
          ? 'اولین فایل دمو (.dem یا .dem.bz2) را آپلود کنید تا رادار ۲بعدی، آمار CT/T و گزارش بازی فعال شوند.'
          : 'Upload your first .dem or .dem.bz2 replay to unlock the 2D radar, CT/T splits, and Discord match recaps.',
        ctaLabel: isFa ? 'آپلود دمو' : 'Upload Demo',
        ctaHref: '/upload',
        imgSrc: '/assets/personal-empty.webp',
      })
    : renderEmptyState({
        title: isFa ? 'مسابقه‌ای با این فیلتر پیدا نشد' : 'No matches match these filters',
        description: isFa
          ? 'فیلتر مپ، مود یا عبارت جستجو را تغییر دهید.'
          : 'Try clearing your map, mode, or search filter.',
        ctaLabel: isFa ? 'پاک‌کردن فیلترها' : 'Reset Filters',
        ctaAction: 'matches-reset-filters',
      });

  return `
    <div class="matches-page">
      <header class="matches-head">
        <div>
          <h1 class="matches-head__title">${esc(t('nav.matches', {}, isFa ? 'مسابقات' : 'Matches'))}</h1>
          <p class="matches-head__sub">${esc(isFa ? 'آرشیو شخصی بازی‌ها با فیلتر مپ و مود، تحلیل ۶ زیرتبی و رادار ۲بعدی.' : 'Your filterable personal match archive with 6-tab demo analysis and 2D radar.')}</p>
        </div>
        <div class="matches-head__actions">
          <a class="btn btn--primary btn--sm" href="/upload" data-nav-link>${esc(isFa ? 'آپلود دمو' : 'Upload Demo')}</a>
        </div>
      </header>

      ${driveNotice}

      <section class="matches-summary-strip" aria-label="${esc(isFa ? 'خلاصه مسابقات' : 'Archive summary')}">
        <div class="matches-stat-card">
          <span class="matches-stat-card__label">${esc(isFa ? 'تعداد بازی' : 'Matches')}</span>
          <strong class="matches-stat-card__value">${esc(fmtDigits(totalCount))}</strong>
        </div>
        <div class="matches-stat-card">
          <span class="matches-stat-card__label">${esc(isFa ? 'نرخ برد' : 'Win Rate')}</span>
          <strong class="matches-stat-card__value">${esc(totalCount ? fmtPct(winPct, 1) : '—')}</strong>
        </div>
        <div class="matches-stat-card">
          <span class="matches-stat-card__label">${esc(isFa ? 'میانگین K/D' : 'Avg K/D')}</span>
          <strong class="matches-stat-card__value">${esc(totalCount ? fmtNum(avgKd, 2) : '—')}</strong>
        </div>
        <div class="matches-stat-card">
          <span class="matches-stat-card__label">${esc(isFa ? 'میانگین ADR' : 'Avg ADR')}</span>
          <strong class="matches-stat-card__value">${esc(totalCount ? fmtNum(avgAdr, 1) : '—')}</strong>
        </div>
      </section>

      <section class="matches-filters" aria-label="${esc(isFa ? 'فیلتر مسابقات' : 'Match filters')}">
        <div class="matches-mode-seg" role="group" aria-label="${esc(isFa ? 'فیلتر مود' : 'Mode filter')}">
          ${modes
            .map(
              ([key, label]) =>
                `<button type="button" class="matches-mode-btn${filters.mode === key ? ' is-active' : ''}" data-filter-mode="${key}">${esc(label)}</button>`
            )
            .join('')}
        </div>
        <div class="matches-filter-controls">
          <select class="select" data-filter-map aria-label="${esc(isFa ? 'فیلتر مپ' : 'Map filter')}">
            <option value="all"${filters.map === 'all' ? ' selected' : ''}>${esc(isFa ? 'همهٔ مپ‌ها' : 'All Maps')}</option>
            ${uniqueMaps
              .map(
                (slug) =>
                  `<option value="${esc(slug)}"${filters.map === slug ? ' selected' : ''}>${esc(formatMapLabel(slug))}</option>`
              )
              .join('')}
          </select>
          <select class="select" data-filter-sort aria-label="${esc(isFa ? 'مرتب‌سازی' : 'Sort matches')}">
            <option value="newest"${filters.sort === 'newest' ? ' selected' : ''}>${esc(isFa ? 'جدیدترین' : 'Newest')}</option>
            <option value="oldest"${filters.sort === 'oldest' ? ' selected' : ''}>${esc(isFa ? 'قدیمی‌ترین' : 'Oldest')}</option>
            <option value="score"${filters.sort === 'score' ? ' selected' : ''}>${esc(isFa ? 'بالاترین نمره' : 'Best Score')}</option>
            <option value="adr"${filters.sort === 'adr' ? ' selected' : ''}>${esc(isFa ? 'بالاترین ADR' : 'Highest ADR')}</option>
            <option value="kd"${filters.sort === 'kd' ? ' selected' : ''}>${esc(isFa ? 'بالاترین K/D' : 'Highest K/D')}</option>
          </select>
          <input class="input matches-search" type="search" value="${esc(filters.query || '')}" data-filter-query placeholder="${esc(isFa ? 'جستجو مپ یا یادداشت...' : 'Search map or note...')}" aria-label="${esc(isFa ? 'جستجوی مسابقه' : 'Search matches')}">
        </div>
      </section>

      <div id="matches-history-box">
      ${
        filtered.length
          ? `
            <div class="matches-table-card">
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>${esc(isFa ? 'مپ' : 'Map')}</th>
                      <th>${esc(isFa ? 'مود' : 'Mode')}</th>
                      <th>${esc(isFa ? 'نتیجه' : 'Result')}</th>
                      <th class="col-num">${esc(isFa ? 'امتیاز' : 'Score')}</th>
                      <th class="col-num">K/D/A</th>
                      <th class="col-num">K/D</th>
                      <th class="col-num">ADR</th>
                      <th class="col-num">HS%</th>
                      <th class="col-num">Demo</th>
                    </tr>
                  </thead>
                  <tbody>${tableRows}</tbody>
                </table>
              </div>
            </div>
            <div class="matches-mobile-list">${mobileCards}</div>`
          : emptyHtml
      }
      </div>
    </div>`;
}

export function renderSideMetricCard(title, sideData, accentCls, isFa, variant = 'player') {
  if (!sideData) {
    return `
      <article class="match-side-card ${accentCls}">
        <div class="match-side-card__head">
          <h3 class="match-side-card__title">${esc(title)}</h3>
        </div>
        <p class="text-xs text-muted">${esc(isFa ? 'دادهٔ ساید در این فایل دمو موجود نیست.' : 'Side split data is unavailable for this match.')}</p>
      </article>`;
  }
  const roundsWon = sideData.rounds_won ?? sideData.roundsWon ?? 0;
  const roundsPlayed = sideData.rounds_played ?? sideData.rounds ?? 0;
  const winPct = sideData.win_pct ?? (roundsPlayed > 0 ? (roundsWon / roundsPlayed) * 100 : null);
  const isTeam = variant === 'team';
  const hasKD = sideData.kills != null || sideData.deaths != null;
  const teamKdRatio = hasKD
    ? (sideData.kd_ratio != null
      ? Number(sideData.kd_ratio)
      : Number(sideData.deaths ?? 0) > 0
        ? Number(sideData.kills ?? 0) / Number(sideData.deaths)
        : Number(sideData.kills ?? 0))
    : null;
  const isCtCard = String(accentCls || '').includes('--ct');
  const sideObjLabel = isCtCard ? (isFa ? 'ریتیک‌ها' : 'Retakes Won') : (isFa ? 'پست‌پلنت' : 'Post-Plant');
  const sideObjVal = isCtCard ? sideData.retakes_won : sideData.post_plant_rounds_won;
  return `
    <article class="match-side-card ${accentCls}">
      <div class="match-side-card__head">
        <h3 class="match-side-card__title">${esc(title)}</h3>
        <span class="font-mono text-sm">${esc(fmtDigits(`${roundsWon}/${roundsPlayed}`))}</span>
      </div>
      <div class="match-kv-grid">
        <div class="match-kv"><span>${esc(isFa ? 'نرخ برد' : 'Win %')}</span><b>${esc(winPct == null ? '—' : fmtPct(winPct, 1))}</b></div>
        ${
          isTeam
            ? `<div class="match-kv"><span>K / D</span><b>${esc(hasKD ? fmtDigits(`${sideData.kills ?? 0} / ${sideData.deaths ?? 0}`) : '—')}</b></div>
               <div class="match-kv"><span>K/D Ratio</span><b>${esc(teamKdRatio == null ? '—' : fmtNum(teamKdRatio, 2))}</b></div>
               <div class="match-kv"><span>${esc(isFa ? 'راند آغازین' : 'Opening Won')}</span><b>${esc(sideData.opening_rounds_won == null ? '—' : fmtDigits(sideData.opening_rounds_won))}</b></div>
               <div class="match-kv"><span>${esc(sideObjLabel)}</span><b>${esc(sideObjVal == null ? '—' : fmtDigits(sideObjVal))}</b></div>
               <div class="match-kv"><span>${esc(isFa ? 'دمیج یوتیلیتی' : 'Utility Damage')}</span><b>${esc(sideData.utility_damage == null ? '—' : fmtNum(sideData.utility_damage, 0))}</b></div>`
            : `<div class="match-kv"><span>K / D</span><b>${esc(fmtDigits(`${sideData.kills ?? 0} / ${sideData.deaths ?? 0}`))}</b></div>
               <div class="match-kv"><span>K/D Ratio</span><b>${esc(sideData.kd_ratio == null ? '—' : fmtNum(sideData.kd_ratio, 2))}</b></div>
               <div class="match-kv"><span>ADR</span><b>${esc(sideData.adr == null ? '—' : fmtNum(sideData.adr, 1))}</b></div>
               <div class="match-kv"><span>KAST</span><b>${esc(sideData.kast_pct == null ? '—' : fmtPct(sideData.kast_pct, 1))}</b></div>
               <div class="match-kv"><span>Opening</span><b>${esc(fmtDigits(`${sideData.opening_kills ?? 0} / ${sideData.opening_deaths ?? 0}`))}</b></div>`
        }
      </div>
    </article>`;
}

export function renderDetailTabBody(localState, match, metrics, locale) {
  const isFa = locale === 'fa';
  const tab = localState.activeTab || 'overview';
  const hasDemo = hasDemoArchive(match);

  if (tab === 'overview') {
    const tpByRound = new Map(metrics.turningPoints.map((tp) => [Number(tp.round_number), tp]));
    const roundsHtml = metrics.rounds.length
      ? `
        <section class="card stack stack--sm">
          <div class="cluster" style="justify-content:space-between;flex-wrap:wrap;gap:6px">
            <h2 class="text-sm">${esc(isFa ? 'روند راندها' : 'Round Timeline')}</h2>
            <span class="text-2xs text-muted">${esc(isFa ? 'آبی: CT · کهربایی: T · کادر سبز: نقطهٔ عطف (کلیک کنید)' : 'Sky: CT · Amber: T · Lime ring: Turning Point (click for details)')}</span>
          </div>
          <div class="match-rounds-strip">
            ${metrics.rounds
              .map((r) => {
                const rNum = Number(r.round_number);
                const side = String(r.winner_side || '').toLowerCase();
                const sideCls = side === 'ct' ? 'is-ct' : side === 't' ? 'is-t' : '';
                const tpObj = tpByRound.get(rNum) || (r.is_turning_point ? {
                  round_number: rNum,
                  winner_side: r.winner_side,
                  reason: r.turning_point_reason,
                  swing_score: r.turning_point_score,
                  bomb_plant_callout: r.bomb_plant_callout,
                } : null);
                if (tpObj) {
                  const reasonTip = formatTurningPointReason(tpObj.reason, locale);
                  return `<button type="button" class="match-rnd-cell ${sideCls} is-tp" data-tp-round="${rNum}" title="${esc(isFa ? `راند ${fmtDigits(rNum)} · ${reasonTip}` : `R${rNum} · ${reasonTip}`)}" aria-label="${esc(isFa ? `توضیح نقطه عطف راند ${fmtDigits(rNum)}` : `Turning point details for Round ${rNum}`)}">${esc(fmtDigits(rNum))}</button>`;
                }
                return `<div class="match-rnd-cell ${sideCls}" title="R${esc(r.round_number)} · ${esc(r.winner_side || '')}">${esc(fmtDigits(rNum))}</div>`;
              })
              .join('')}
          </div>
        </section>`
      : '';

    const sbSort = localState.sbSort || { key: 'score', dir: 'desc' };
    const sbData = computeScoreboardRows(metrics.scoreboard, metrics.focusPlayer, metrics.rounds?.length || 0);
    const sortedSb = sortScoreboardRows(sbData, sbSort);
    const sbCols = [
      { key: 'name', label: isFa ? 'بازیکن' : 'Player', isNum: false },
      { key: 'score', label: isFa ? 'نمره' : 'Score', isNum: true },
      { key: 'kills', label: 'K', isNum: true },
      { key: 'deaths', label: 'D', isNum: true },
      { key: 'assists', label: 'A', isNum: true },
      { key: 'adr', label: 'ADR', isNum: true },
      { key: 'hs', label: 'HS%', isNum: true },
    ];
    const sbRows = sortedSb.length
      ? `
        <section class="card stack stack--sm">
          <div class="sb-head-row">
            <h2 class="text-sm">${esc(isFa ? 'اسکوربورد کامل دمو' : 'Full Demo Scoreboard')}</h2>
            <span class="text-2xs text-muted">${esc(isFa ? 'برای مرتب‌سازی روی عنوان هر ستون کلیک کنید' : 'Click any column header to sort')}</span>
          </div>
          <div class="table-wrap">
            <table class="data-table data-table--sortable">
              <thead>
                <tr>
                  ${sbCols
                    .map((col) => {
                      const active = sbSort.key === col.key;
                      const ariaSort = active ? (sbSort.dir === 'asc' ? 'ascending' : 'descending') : 'none';
                      const arrow = active ? (sbSort.dir === 'asc' ? '↑' : '↓') : '⇅';
                      return `<th class="${col.isNum ? 'col-num' : ''}" aria-sort="${ariaSort}">
                        <button type="button" class="sb-sort-btn${active ? ' is-active' : ''}" data-sb-sort="${col.key}">
                          <span>${esc(col.label)}</span>
                          <span class="sb-sort-arrow" aria-hidden="true">${arrow}</span>
                        </button>
                      </th>`;
                    })
                    .join('')}
                </tr>
              </thead>
              <tbody>
                ${sortedSb
                  .map(
                    (row) => `<tr class="${row.isFocus ? 'match-row--focus' : ''}">
                      <td><strong class="dir-ltr">${esc(row.name)}</strong></td>
                      <td class="col-num"><span class="dir-ltr sb-score-val">${esc(fmtNum(row.score, 1))}</span></td>
                      <td class="col-num"><span class="dir-ltr">${esc(fmtDigits(row.kills))}</span></td>
                      <td class="col-num"><span class="dir-ltr">${esc(fmtDigits(row.deaths))}</span></td>
                      <td class="col-num"><span class="dir-ltr">${esc(fmtDigits(row.assists))}</span></td>
                      <td class="col-num"><span class="dir-ltr">${esc(fmtNum(row.adr, 1))}</span></td>
                      <td class="col-num"><span class="dir-ltr">${esc(fmtPct(row.hs, 0))}</span></td>
                    </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </section>`
      : '';

    return `
      <section class="match-kpi-grid">
        <div class="match-kpi">
          <span class="match-kpi__label">K / D / A</span>
          <strong class="match-kpi__val dir-ltr">${esc(fmtDigits(`${metrics.kills}/${metrics.deaths}/${metrics.assists}`))}</strong>
          <span class="match-kpi__sub">K/D ${esc(fmtNum(metrics.kd, 2))}</span>
        </div>
        <div class="match-kpi">
          <span class="match-kpi__label">ADR</span>
          <strong class="match-kpi__val">${esc(fmtNum(metrics.adr, 1))}</strong>
          <span class="match-kpi__sub">${esc(isFa ? 'میانگین دمیج راند' : 'Avg damage / round')}</span>
        </div>
        <div class="match-kpi">
          <span class="match-kpi__label">HS%</span>
          <strong class="match-kpi__val">${esc(fmtPct(metrics.hs, 0))}</strong>
          <span class="match-kpi__sub">${esc(isFa ? 'درصد هدشات' : 'Headshot ratio')}</span>
        </div>
        <div class="match-kpi">
          <span class="match-kpi__label">${esc(isFa ? 'نمرهٔ کل' : 'Impact Score')}</span>
          <strong class="match-kpi__val">${esc(fmtNum(metrics.score10, 2))}</strong>
          <span class="match-kpi__sub">${esc(fmtDigits(`MVP ${metrics.mvp} · EF ${metrics.ef} · UD ${metrics.ud}`))}</span>
        </div>
      </section>
      ${match.note ? `<section class="card"><p class="text-sm text-secondary">${esc(match.note)}</p></section>` : ''}
      ${roundsHtml}
      ${sbRows}
    `;
  }

  if (tab === 'sides') {
    if (!localState.overviewDoc && !hasDemo) {
      return renderEmptyState({
        title: isFa ? 'تحلیل CT/T فقط برای بازی‌های دارای دمو است' : 'CT/T splits require a parsed demo',
        description: isFa
          ? 'برای مشاهدهٔ آمار مجزای دفاع و حمله، فایل دمو را از صفحهٔ آپلود وارد کنید.'
          : 'Upload a .dem or .dem.bz2 file to unlock per-side CT/T performance splits.',
        ctaLabel: isFa ? 'آپلود دمو' : 'Upload Demo',
        ctaHref: '/upload',
      });
    }
    return `
      <div class="match-two-col">
        ${renderSideMetricCard(isFa ? 'عملکرد فردی — CT' : 'Player — CT Side', metrics.sideCt, 'match-side-card--ct', isFa)}
        ${renderSideMetricCard(isFa ? 'عملکرد فردی — T' : 'Player — T Side', metrics.sideT, 'match-side-card--t', isFa)}
      </div>
      ${
        metrics.teamCt || metrics.teamT
          ? `<div class="match-two-col">
              ${renderSideMetricCard(isFa ? 'نتیجه تیم — CT' : 'Team — CT Side', metrics.teamCt, 'match-side-card--ct', isFa, 'team')}
              ${renderSideMetricCard(isFa ? 'نتیجه تیم — T' : 'Team — T Side', metrics.teamT, 'match-side-card--t', isFa, 'team')}
            </div>`
          : ''
      }
    `;
  }

  if (tab === 'radar') {
    if (!localState.overviewDoc && !localState.deepDoc) {
      return renderEmptyState({
        title: isFa ? 'رادار ۲بعدی در دسترس نیست' : '2D Radar data unavailable',
        description: hasDemo
          ? isFa
            ? 'برای بارگذاری نقاط رادار از CS2 Data، ابتدا Google Drive را وصل کنید.'
            : 'Connect Google Drive to load your demo coordinates from CS2 Data.'
          : isFa
            ? 'این مسابقه فقط با اسکوربورد ثبت شده و مختصات رادار ندارد.'
            : 'This match is scoreboard-only and has no demo radar coordinates.',
        ctaLabel: hasDemo ? (isFa ? 'اتصال Drive' : 'Connect Drive') : isFa ? 'آپلود دمو' : 'Upload Demo',
        ctaAction: hasDemo ? 'connect-drive' : undefined,
        ctaHref: hasDemo ? undefined : '/upload',
      });
    }
    return `
      <section class="card stack stack--sm">
        <div class="cluster" style="justify-content:space-between;flex-wrap:wrap;gap:8px">
          <div>
            <h2 class="text-sm">${esc(isFa ? 'رادار تاکتیکی ۲بعدی' : '2D Tactical Radar')}</h2>
            <p class="text-xs text-muted">${esc(isFa ? 'روی هر زون کلیک کنید تا آمار و دکمهٔ Ask Coach About Zone فعال شود.' : 'Select any callout zone to inspect stats and ask the AI Coach about that zone.')}</p>
          </div>
          <button type="button" class="btn btn--accent-outline btn--sm" data-matches-action="ask-selected-zone">${esc(isFa ? 'پرسش از مربی دربارهٔ زون' : 'Ask Coach About Zone')}</button>
        </div>
        <div id="match-radar-host">${localState.radarLoading ? `<div class="skeleton" style="height:360px;width:100%"></div>` : ''}</div>
      </section>
    `;
  }

  if (tab === 'economy') {
    const econCats = metrics.teamEcon?.categories || {};
    const buyRows = [
      ['pistol', isFa ? 'راند پیستول' : 'Pistol'],
      ['eco', isFa ? 'اکو' : 'Eco'],
      ['force', isFa ? 'فورس' : 'Force Buy'],
      ['half_buy', isFa ? 'نیمه‌بای' : 'Half Buy'],
      ['full_buy', isFa ? 'فول‌بای' : 'Full Buy'],
    ]
      .map(([k, lbl]) => {
        const c = econCats[k] || {};
        return `<tr>
          <td><strong>${esc(lbl)}</strong></td>
          <td class="col-num">${esc(fmtDigits(c.rounds ?? 0))}</td>
          <td class="col-num">${esc(fmtDigits(c.wins ?? 0))}</td>
          <td class="col-num">${esc(c.win_pct == null ? '—' : fmtPct(c.win_pct, 1))}</td>
          <td class="col-num"><span class="dir-ltr">${esc(c.avg_equipment_value == null ? '—' : `$${Number(c.avg_equipment_value).toLocaleString()}`)}</span></td>
        </tr>`;
      })
      .join('');

    const c1 = metrics.clutches?.['1v1'] || {};
    const c2 = metrics.clutches?.['1v2'] || {};
    const c3 = metrics.clutches?.['1v3_plus'] || {};

    const tpHtml = metrics.turningPoints.length
      ? metrics.turningPoints
          .map(
            (tp) => {
              const rObj = (metrics.rounds || []).find((r) => Number(r.round_number) === Number(tp.round_number)) || null;
              const safePlantCallout = tp.bomb_plant_callout && typeof window !== 'undefined' && window.CS2RadarMap?.resolveBombPlantCallout
                ? (window.CS2RadarMap.resolveBombPlantCallout(match?.mapName || '', {
                    ...(tp.bomb_plant_radar_position || rObj?.bomb_plant_radar_position || {}),
                    area_callout: tp.bomb_plant_callout,
                  }) || tp.bomb_plant_callout)
                : tp.bomb_plant_callout;
              return `
              <div class="match-tp-item">
                <div class="match-tp-item__body">
                  <strong class="text-sm">${esc(isFa ? `راند ${fmtDigits(tp.round_number)}` : `Round ${tp.round_number}`)}${tp.winner_side ? ` · ${esc(tp.winner_side)}` : ''}${safePlantCallout ? ` · ${esc(safePlantCallout)}` : ''}</strong>
                  <span class="text-xs text-secondary">${esc(formatTurningPointReason(tp.reason, locale))}</span>
                </div>
                ${tp.swing_score != null ? `<span class="match-tp-item__meta">${esc(isFa ? 'تأثیر' : 'Swing')} ${esc(fmtNum(tp.swing_score, 1))}</span>` : ''}
              </div>`;
            }
          )
          .join('')
      : `<p class="text-xs text-muted">${esc(isFa ? 'نقطهٔ عطفی برای این مسابقه ثبت نشده است.' : 'No turning points recorded for this match.')}</p>`;

    return `
      <section class="card stack stack--sm">
        <h2 class="text-sm">${esc(isFa ? 'کلاچ‌ها' : 'Clutch Breakdown')}</h2>
        <div class="match-clutch-grid">
          <div class="match-kv"><span>1v1</span><b>${esc(fmtDigits(`${c1.wins ?? 0}/${c1.attempts ?? 0}`))}</b></div>
          <div class="match-kv"><span>1v2</span><b>${esc(fmtDigits(`${c2.wins ?? 0}/${c2.attempts ?? 0}`))}</b></div>
          <div class="match-kv"><span>1v3+</span><b>${esc(fmtDigits(`${c3.wins ?? 0}/${c3.attempts ?? 0}`))}</b></div>
        </div>
        ${
          metrics.clutches
            ? `<p class="text-xs text-secondary">${esc(isFa ? 'مجموع کلاچ‌ها:' : 'Total clutches:')} <strong class="font-mono">${esc(fmtDigits(`${metrics.clutches.wins ?? 0}/${metrics.clutches.attempts ?? 0}`))}</strong> (${esc(metrics.clutches.win_pct == null ? '—' : fmtPct(metrics.clutches.win_pct, 1))})</p>`
            : `<p class="text-xs text-muted">${esc(isFa ? 'آمار دقیق کلاچ برای این بازی موجود نیست.' : 'Detailed clutch stats are unavailable for this match.')}</p>`
        }
      </section>

      <section class="card stack stack--sm">
        <h2 class="text-sm">${esc(isFa ? 'اکونومی بر اساس نوع خرید' : 'Economy by Buy Type')}</h2>
        ${
          metrics.teamEcon
            ? `<div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>${esc(isFa ? 'نوع خرید' : 'Buy Type')}</th>
                      <th class="col-num">${esc(isFa ? 'راند' : 'Rounds')}</th>
                      <th class="col-num">${esc(isFa ? 'برد' : 'Wins')}</th>
                      <th class="col-num">${esc(isFa ? 'نرخ برد' : 'Win %')}</th>
                      <th class="col-num">${esc(isFa ? 'ارزش میانگین' : 'Avg Equip')}</th>
                    </tr>
                  </thead>
                  <tbody>${buyRows}</tbody>
                </table>
              </div>`
            : `<p class="text-xs text-muted">${esc(isFa ? 'دادهٔ اکونومی راندبه‌راند برای این مسابقه استخراج نشده است.' : 'Round-by-round economy data is not available for this match.')}</p>`
        }
      </section>

      <section class="card stack stack--sm">
        <h2 class="text-sm">${esc(isFa ? 'راندهای سرنوشت‌ساز' : 'Turning Points')}</h2>
        <div class="match-tp-list">${tpHtml}</div>
      </section>
    `;
  }

  if (tab === 'weapons') {
    const wepRows = metrics.weapons.length
      ? metrics.weapons
          .map(
            (w) => `<tr>
              <td><strong class="dir-ltr">${esc(w.display_name || w.weapon_id || '—')}</strong></td>
              <td class="col-num">${esc(fmtDigits(w.kills ?? 0))}</td>
              <td class="col-num">${esc(w.headshot_pct == null ? '—' : fmtPct(w.headshot_pct, 1))}</td>
              <td class="col-num">${esc(fmtDigits(w.damage_dealt ?? 0))}</td>
              <td class="col-num"><span class="dir-ltr" title="${esc(isFa ? `${w.hits ?? 0} اصابت از ${w.shots ?? 0} شلیک` : `${w.hits ?? 0} hits / ${w.shots ?? 0} shots`)}">${esc(w.shots == null ? '—' : fmtDigits(`${w.hits ?? 0} / ${w.shots}`))}</span></td>
              <td class="col-num">${esc(w.accuracy_proxy_pct == null ? '—' : fmtPct(w.accuracy_proxy_pct, 1))}</td>
            </tr>`
          )
          .join('')
      : '';

    const util = metrics.utility?.throws || {};
    const failedUtil = metrics.utility?.failed_throws || {};
    const smokeThrows = util.smokegrenade ?? util.smoke ?? util.smokes ?? 0;
    const flashThrows = util.flashbang ?? util.flash ?? util.flashes ?? 0;
    const molotovThrows = util.molotov_inc ?? util.molotov ?? util.incendiary ?? util.fire ?? 0;
    const heThrows = util.hegrenade ?? util.he ?? 0;
    const flashFailed = failedUtil.flashbang ?? 0;
    const molotovFailed = (failedUtil.molotov || 0) + (failedUtil.incgrenade || 0) + (failedUtil.molotov_inc || 0);
    const heFailed = failedUtil.hegrenade ?? 0;
    const fmtUtilCount = (total, failedCount) => {
      const base = fmtDigits(total);
      if (failedCount > 0) {
        return isFa
          ? `${base} (${fmtDigits(failedCount)} ناموفق)`
          : `${base} (${failedCount} failed)`;
      }
      return base;
    };
    const enemyFlashed = metrics.ef || metrics.utility?.enemy_blinds || metrics.utility?.effective_blinds || 0;
    const utilDamage = metrics.ud || metrics.utility?.total_utility_damage || 0;

    return `
      <section class="card stack stack--sm">
        <h2 class="text-sm">${esc(isFa ? 'تفکیک سلاح‌ها' : 'Weapons Breakdown')}</h2>
        ${
          wepRows
            ? `<div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>${esc(isFa ? 'سلاح' : 'Weapon')}</th>
                      <th class="col-num">${esc(isFa ? 'کیل' : 'Kills')}</th>
                      <th class="col-num">HS%</th>
                      <th class="col-num">${esc(isFa ? 'دمیج' : 'Damage')}</th>
                      <th class="col-num">${esc(isFa ? 'اصابت / شلیک' : 'Hits/Shots')}</th>
                      <th class="col-num">${esc(isFa ? 'دقت' : 'Accuracy')}</th>
                    </tr>
                  </thead>
                  <tbody>${wepRows}</tbody>
                </table>
              </div>`
            : `<p class="text-xs text-muted">${esc(isFa ? 'آمار تفکیکی سلاح در این دمو ثبت نشده است.' : 'Per-weapon stats are unavailable for this match.')}</p>`
        }
      </section>

      <section class="card stack stack--sm">
        <h2 class="text-sm">${esc(isFa ? 'یوتیلیتی' : 'Utility Summary')}</h2>
        <div class="match-kv-grid">
          <div class="match-kv"><span>${esc(isFa ? 'اسموک' : 'Smokes')}</span><b>${esc(fmtDigits(smokeThrows))}</b></div>
          <div class="match-kv"><span>${esc(isFa ? 'فلش' : 'Flashes')}</span><b>${esc(fmtUtilCount(flashThrows, flashFailed))}</b></div>
          <div class="match-kv"><span>${esc(isFa ? 'مولوتف/آتش' : 'Molotov / Incendiary')}</span><b>${esc(fmtUtilCount(molotovThrows, molotovFailed))}</b></div>
          <div class="match-kv"><span>${esc(isFa ? 'نارنجک HE' : 'HE Grenades')}</span><b>${esc(fmtUtilCount(heThrows, heFailed))}</b></div>
          <div class="match-kv"><span>${esc(isFa ? 'دشمن فلش‌شده' : 'Enemies Flashed')}</span><b>${esc(fmtDigits(enemyFlashed))}</b></div>
          <div class="match-kv"><span>${esc(isFa ? 'دمیج یوتیلیتی' : 'Utility Damage')}</span><b>${esc(fmtDigits(utilDamage))}</b></div>
        </div>
      </section>
    `;
  }

  // tab === 'recap'
  const recap = localState.recap || buildLocalFallbackRecap(match, locale);
  const tpList = Array.isArray(recap.turningPoints) ? recap.turningPoints : [];
  return `
    <section class="card stack stack--sm">
      <div class="cluster" style="justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div>
          <h2 class="text-sm">${esc(isFa ? 'کارت خلاصه بازی و خروجی دیسکورد' : 'Match Recap & Discord Copy')}</h2>
          <p class="text-xs text-muted">${esc(isFa ? 'این متن با فرمت Markdown فقط برای کپی و ارسال دستی در دیسکورد است (جایی منتشر نمی‌شود و سهمیه AI مصرف نمی‌کند).' : 'Ready-to-paste Discord Markdown template (private until you copy it — zero Gemini quota used).')}</p>
        </div>
        <div class="cluster">
          <button type="button" class="btn btn--outline btn--sm" data-matches-action="refresh-recap" ${localState.recapLoading ? 'disabled' : ''}>${esc(isFa ? 'به‌روزرسانی' : 'Refresh')}</button>
          <button type="button" class="btn btn--primary btn--sm" data-matches-action="copy-discord">${esc(isFa ? 'کپی برای دیسکورد' : 'Copy for Discord')}</button>
        </div>
      </div>
      ${localState.recapLoading ? `<div class="skeleton" style="height:120px;width:100%"></div>` : `<pre class="match-recap-pre dir-auto" data-recap-text>${esc(recap.discordText || '')}</pre>`}
      ${
        tpList.length
          ? `<div class="match-tp-list">
              ${tpList
                .map(
                  (tp) => `<div class="match-tp-item">
                    <div class="match-tp-item__body">
                      <strong class="text-xs">${esc(isFa ? `راند ${fmtDigits(tp.roundNumber)}` : `R${tp.roundNumber}`)}${tp.winnerSide ? ` · ${esc(tp.winnerSide)}` : ''}${tp.callout ? ` · ${esc(tp.callout)}` : ''}</strong>
                      <span class="text-xs text-secondary">${esc(formatTurningPointReason(tp.reason, locale))}</span>
                    </div>
                  </div>`
                )
                .join('')}
            </div>`
          : ''
      }
    </section>
  `;
}

export function renderDetailHtml(localState, locale = getLocale()) {
  const isFa = locale === 'fa';
  const match = localState.activeMatch;
  if (!match) {
    return renderEmptyState({
      title: isFa ? 'مسابقه پیدا نشد' : 'Match not found',
      description: isFa
        ? 'ممکن است این مسابقه حذف شده باشد یا نیاز به اتصال گوگل درایو داشته باشد.'
        : 'This match may have been deleted or Google Drive may need to be connected.',
      ctaLabel: isFa ? 'بازگشت به مسابقات' : 'Back to Matches',
      ctaHref: '/matches',
    });
  }

  const player = getActivePlayer();
  const metrics = extractMatchDetailMetrics(match, localState.overviewDoc, player);
  const mapLabel = formatMapLabel(match.mapName);
  const rc = resultClass(match.result);
  const hasDemo = hasDemoArchive(match);

  const tabLabels = {
    overview: isFa ? 'نمای کلی' : 'Overview',
    sides: 'CT / T',
    radar: isFa ? 'رادار ۲بعدی' : '2D Radar',
    economy: isFa ? 'اکونومی و کلاچ' : 'Economy & Clutches',
    weapons: isFa ? 'سلاح‌ها' : 'Weapons',
    recap: isFa ? 'خلاصه بازی' : 'Match Recap',
  };

  const driveBanner =
    hasDemo && !localState.driveConnected
      ? `
        <div class="match-banner">
          <div class="match-banner__body">
            <strong class="text-sm">${esc(isFa ? 'دادهٔ عمیق دمو روی گوگل درایو است' : 'Full demo telemetry lives in your Google Drive')}</strong>
            <span class="text-xs text-secondary">${esc(isFa ? 'برای مشاهدهٔ CT/T، رادار ۲بعدی، اکونومی و سلاح‌ها درایو را متصل کنید.' : 'Connect Google Drive to load CT/T splits, 2D radar coordinates, economy, and weapons.')}</span>
          </div>
          <button type="button" class="btn btn--primary btn--sm" data-matches-action="connect-drive">${esc(isFa ? 'اتصال Drive' : 'Connect Drive')}</button>
        </div>`
      : '';

  return `
    <div class="matches-page">
      <a class="match-back-link" href="/matches" data-nav-link>
        <span aria-hidden="true">${isFa ? '→' : '←'}</span>
        <span>${esc(isFa ? 'بازگشت به آرشیو مسابقات' : 'Back to Matches')}</span>
      </a>

      <section class="match-hero">
        <img class="match-hero__bg" src="${esc(getMapThumbnailUrl(match.mapName))}" alt="" width="960" height="540">
        <div class="match-hero__main">
          <div class="match-hero__title-row">
            ${
              match.title
                ? `<h1 class="match-hero__title">${esc(match.title)}</h1>`
                : `<h1 class="match-hero__title dir-ltr">${esc(mapLabel)}</h1>`
            }
            <span class="match-hero__score dir-ltr">${esc(fmtDigits(`${match.team1Score ?? 0}:${match.team2Score ?? 0}`))}</span>
            <span class="matches-result-dot matches-result-dot--${rc}">${esc(resultText(match.result, locale))}</span>
          </div>
          <div class="match-hero__meta">
            ${match.title ? `<span class="dir-ltr">${esc(mapLabel)}</span><span>·</span>` : ''}
            <span>${esc(modeDisplayLabel(match.mode, locale))}</span>
            <span>·</span>
            <span>${esc(match.date ? fmtDate(match.date) : '—')}</span>
            <span>·</span>
            <span class="matches-demo-tag${hasDemo ? '' : ' matches-demo-tag--none'}">${esc(hasDemo ? (isFa ? 'دمو کامل' : 'Demo Archive') : isFa ? 'اسکوربورد' : 'Scoreboard')}</span>
            ${localState.demoLoading ? `<span class="text-muted">${esc(isFa ? 'در حال خواندن دمو...' : 'Loading demo JSON...')}</span>` : ''}
          </div>
        </div>
        <div class="match-hero__actions">
          <button type="button" class="btn btn--accent-outline btn--sm" data-matches-action="ask-match-coach">${esc(isFa ? 'تحلیل با مربی AI' : 'Ask AI Coach')}</button>
          <button type="button" class="btn btn--outline btn--sm" data-matches-action="edit-match">${esc(isFa ? 'ویرایش' : 'Edit')}</button>
          <button type="button" class="btn btn--outline btn--sm" data-matches-action="delete-match">${esc(isFa ? 'حذف' : 'Delete')}</button>
        </div>
      </section>

      ${driveBanner}

      <nav class="match-tabs" role="tablist" aria-label="${esc(isFa ? 'بخش‌های جزئیات بازی' : 'Match detail tabs')}">
        ${DETAIL_TABS.map(
          (tabKey) => `
            <button
              type="button"
              class="match-tab${localState.activeTab === tabKey ? ' is-active' : ''}"
              role="tab"
              aria-selected="${localState.activeTab === tabKey ? 'true' : 'false'}"
              data-detail-tab="${tabKey}"
            >${esc(tabLabels[tabKey])}</button>`
        ).join('')}
      </nav>

      <div class="match-panel" role="tabpanel">
        ${renderDetailTabBody(localState, match, metrics, locale)}
      </div>
    </div>`;
}
