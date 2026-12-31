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
  toPersianDigits,
} from '../../core/ui.js';
import {
  formatMapLabel,
  getMapThumbnailUrl,
  normalizeMapSlug,
} from '../../core/maps-meta.js';
import {
  DETAIL_TABS,
  MISTAKE_SEVERITIES,
  UTILITY_MODEL_C_TIERS,
  VERDICT_POLARITIES,
  VERDICT_SCOPES,
  buildLegacyReuploadBannerModel,
  buildLocalFallbackRecap,
  computeScoreboardRows,
  extractMatchDetailMetrics,
  extractMatchMistakesState,
  extractUtilityModelCSummary,
  filterAndSortMatches,
  filterMistakesBySeverity,
  filterVerdicts,
  formatRoundOutcomeReason,
  formatTurningPointReason,
  formatUtilityModelCReasonTag,
  formatUtilityModelCTier,
  getMistakeContextualCopy,
  getMistakeCopyFallback,
  getMistakeStableId,
  hasDemoArchive,
  modeDisplayLabel,
  resolveVerdictViewerScope,
  resultClass,
  resultText,
  sortFrequentTeammates,
  sortScoreboardRows,
} from './matches-data.js';
import { renderAuditTabHtml } from './matches-audit.js';
import { renderHitboxSvgHtml } from '../../components/hitbox-svg.js';
import { renderSwingChartHtml } from '../../components/swing-chart.js';
import { renderPersonalOpponentScoutingHtml } from '../../components/opponent-scouting.js';

function locDigits(val, locale) {
  const s = fmtDigits(val);
  return locale === 'fa' ? toPersianDigits(s) : s;
}

function locNum(val, decimals, locale) {
  const num = Number(val);
  if (!Number.isFinite(num)) return '—';
  const raw = decimals > 0 ? num.toFixed(decimals) : String(Math.round(num));
  return locale === 'fa' ? toPersianDigits(raw) : raw;
}

function locPct(val, decimals, locale) {
  const num = Number(val);
  if (!Number.isFinite(num)) return '—';
  const s = locNum(num, decimals, locale);
  return locale === 'fa' ? `${s}٪` : `${s}%`;
}

function getAimRatingTier(rating, isFa) {
  if (rating === null || !Number.isFinite(Number(rating))) {
    return { cls: 'is-muted', label: isFa ? 'نمونه ناکافی' : 'Insufficient sample' };
  }
  const r = Number(rating);
  if (r >= 78) return { cls: 'is-elite', label: isFa ? 'سطح بسیار بالا' : 'Sharp / Elite' };
  if (r >= 60) return { cls: 'is-solid', label: isFa ? 'پایدار و خوب' : 'Solid' };
  if (r >= 42) return { cls: 'is-mid', label: isFa ? 'نیازمند تثبیت' : 'Developing' };
  return { cls: 'is-low', label: isFa ? 'اولویت تمرین' : 'Needs focus' };
}

function trAim(locale, key, vars, fallback) {
  if (getLocale() === locale) {
    const resolved = t(key, vars || {}, '');
    if (resolved && resolved !== key) return resolved;
  }
  return fallback;
}

function trHealthUi(locale, key, vars, fallback) {
  if (getLocale() === locale) {
    const full = `lobbyHealth.${key}`;
    const resolved = t(full, vars || {}, '');
    if (resolved && resolved !== full) return resolved;
  }
  return fallback;
}

function trTeammates(locale, key, vars, fallback) {
  if (getLocale() === locale) {
    const full = `frequentTeammates.${key}`;
    const resolved = t(full, vars || {}, '');
    if (resolved && resolved !== full) return resolved;
  }
  return fallback;
}

function trFlash(locale, key, vars, fallback) {
  if (getLocale() === locale) {
    const resolved = t(key, vars || {}, '');
    if (resolved && resolved !== key) return resolved;
  }
  return fallback;
}

function trMistake(locale, key, vars, fallback) {
  if (getLocale() === locale) {
    const resolved = t(key, vars || {}, '');
    if (resolved && resolved !== key) return resolved;
  }
  return fallback;
}

function trMatchRating(locale, key, vars, fallback) {
  if (getLocale() === locale) {
    const full = `matchRating.${key}`;
    const resolved = t(full, vars || {}, '');
    if (resolved && resolved !== full) return resolved;
  }
  return fallback;
}

function getMatchRatingTier(overall, isFa) {
  if (overall === null || !Number.isFinite(Number(overall))) {
    return {
      cls: 'is-muted',
      label: trMatchRating(isFa ? 'fa' : 'en', 'tierUnavailable', null, isFa ? 'دادهٔ کافی ثبت نشده' : 'Unavailable'),
    };
  }
  const r = Number(overall);
  if (r >= 1.3) {
    return { cls: 'is-elite', label: trMatchRating(isFa ? 'fa' : 'en', 'tierElite', null, isFa ? 'عملکرد درخشان' : 'Elite Impact') };
  }
  if (r >= 1.1) {
    return { cls: 'is-above', label: trMatchRating(isFa ? 'fa' : 'en', 'tierAbove', null, isFa ? 'بالاتر از میانگین' : 'Above Average') };
  }
  if (r >= 0.92) {
    return { cls: 'is-solid', label: trMatchRating(isFa ? 'fa' : 'en', 'tierBaseline', null, isFa ? 'استاندارد رنک' : 'Solid Baseline') };
  }
  if (r >= 0.75) {
    return { cls: 'is-below', label: trMatchRating(isFa ? 'fa' : 'en', 'tierBelow', null, isFa ? 'کمتر از میانگین' : 'Below Average') };
  }
  return { cls: 'is-low', label: trMatchRating(isFa ? 'fa' : 'en', 'tierLow', null, isFa ? 'بازی دشوار' : 'Tough Match') };
}

function ratingBarPct(val) {
  if (val === null || !Number.isFinite(Number(val))) return 0;
  // Center 1.00 exactly at 50% on [0.40 .. 1.60] visual range
  const norm = ((Number(val) - 0.4) / 1.2) * 100;
  return Math.max(4, Math.min(100, Math.round(norm * 10) / 10));
}

function formatSignedSwingNum(val, locale, decimals = 1) {
  const n = Number(val);
  if (val === null || val === undefined || !Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  if (abs < 0.05) return locPct(0, decimals, locale);
  const sign = n > 0 ? '+' : '−';
  return `${sign}${locPct(abs, decimals, locale)}`;
}

export function renderMatchRatingCardHtml(
  metrics = null,
  {
    locale = getLocale(),
    hasDemo = false,
    hasOverview = false,
    demoLoading = false,
    driveConnected = false,
    match = null,
  } = {}
) {
  const isFa = locale === 'fa';
  const title = trMatchRating(locale, 'cardTitle', null, isFa ? 'MatchMind Rating' : 'MatchMind Rating');
  const subtitle = trMatchRating(
    locale,
    'cardSub',
    null,
    isFa ? 'ریتینگ تک‌عددی ۱.۰۰-محور با ۵ ستون کلیدی و مقایسهٔ دفاع/حمله' : '1.00-centered 5-pillar rating with CT/T side splits'
  );

  if (demoLoading && !hasOverview) {
    return `
      <section class="card stack stack--sm match-rating-card" data-match-rating-state="loading" aria-busy="true" aria-label="${esc(title)}">
        <div class="match-rating-head">
          <div class="match-rating-titles">
            <h2 class="text-sm">${esc(title)}</h2>
            <p class="text-xs text-muted">${esc(isFa ? 'در حال محاسبهٔ جزئیات دمو...' : 'Loading match rating breakdown...')}</p>
          </div>
        </div>
        <div class="skeleton" style="height:128px;width:100%"></div>
      </section>`;
  }

  const mr = metrics?.matchRating || null;
  if (!hasDemo && !hasOverview && !mr) {
    return `
      <section class="card stack stack--sm match-rating-card" data-match-rating-state="scoreboard-only" aria-label="${esc(title)}">
        <div class="match-rating-head">
          <div class="match-rating-titles">
            <h2 class="text-sm">${esc(title)}</h2>
            <p class="text-xs text-muted">${esc(subtitle)}</p>
          </div>
        </div>
        <div class="match-rating-note">
          <p class="text-xs text-secondary">${esc(
            isFa
              ? 'این مسابقه فقط به‌صورت اسکوربورد ثبت شده است؛ محاسبهٔ MatchMind Rating و مقایسهٔ CT/T نیازمند فایل دمو (.dem) است.'
              : 'Scoreboard-only match — MatchMind Rating, 5-pillar decomposition, and CT/T split comparison require a parsed .dem replay.'
          )}</p>
          <a class="btn btn--outline btn--sm" href="/upload" data-nav-link>${esc(isFa ? 'آپلود دمو' : 'Upload Demo')}</a>
        </div>
      </section>`;
  }

  if (hasDemo && !hasOverview && !driveConnected && !mr) {
    return `
      <section class="card stack stack--sm match-rating-card" data-match-rating-state="drive-disconnected" aria-label="${esc(title)}">
        <div class="match-rating-head">
          <div class="match-rating-titles">
            <h2 class="text-sm">${esc(title)}</h2>
            <p class="text-xs text-muted">${esc(subtitle)}</p>
          </div>
        </div>
        <div class="match-rating-note">
          <p class="text-xs text-secondary">${esc(
            isFa
              ? 'برای مشاهدهٔ MatchMind Rating ۵ ستونی، مقایسهٔ CT/T و نمودار Swing درایو را متصل کنید.'
              : 'Connect Google Drive to load your 5-pillar MatchMind Rating, CT/T splits, and Round Swing telemetry.'
          )}</p>
          <button type="button" class="btn btn--primary btn--sm" data-matches-action="connect-drive">${esc(isFa ? 'اتصال Drive' : 'Connect Drive')}</button>
        </div>
      </section>`;
  }

  const isUnavailable = !mr || mr.confidence === 'unavailable' || mr.overall === null;
  if (isUnavailable) {
    const desc = mr?.limitation
      ? mr.limitation
      : isFa
        ? 'این دمو پیش از افزوده‌شدن موتور MatchMind Rating v5.0 پردازش شده است یا راند کافی ندارد؛ عدد ریتینگ بدون جایگزینی با صفر، خالی نگه داشته شد.'
        : 'Legacy demo or insufficient non-knife rounds — MatchMind Rating stays blank rather than estimating with placeholder zeros.';
    return `
      <section class="card stack stack--sm match-rating-card" data-match-rating-state="unavailable" aria-label="${esc(title)}">
        <div class="match-rating-head">
          <div class="match-rating-titles">
            <h2 class="text-sm">${esc(title)}</h2>
            <p class="text-xs text-muted">${esc(subtitle)}</p>
          </div>
          <span class="match-rating-conf is-unavailable">${esc(trMatchRating(locale, 'confUnavailable', null, isFa ? 'ناموجود' : 'Unavailable'))}</span>
        </div>
        <div class="match-rating-note">
          <p class="text-xs text-secondary">${esc(desc)}</p>
        </div>
      </section>`;
  }

  const overall = mr.overall;
  const tier = getMatchRatingTier(overall, isFa);
  const conf = ['high', 'medium', 'low'].includes(mr.confidence) ? mr.confidence : 'medium';
  const confLabel = conf === 'high'
    ? trMatchRating(locale, 'confHigh', null, isFa ? 'اطمینان بالا' : 'High confidence')
    : conf === 'low'
      ? trMatchRating(locale, 'confLow', null, isFa ? 'اطمینان کم' : 'Low confidence')
      : trMatchRating(locale, 'confMedium', null, isFa ? 'اطمینان متوسط' : 'Medium confidence');
  const baselineLabel = trMatchRating(locale, 'baselineLabel', null, isFa ? 'مبنای ۱.۰۰' : '1.00 avg');

  const comp = mr.components || {};
  const pillars = [
    {
      key: 'impact',
      weight: 28,
      label: trMatchRating(locale, 'pillarImpact', null, isFa ? 'تأثیرگذاری (Impact)' : 'Impact'),
      hint: trMatchRating(locale, 'pillarImpactHint', null, isFa ? 'اوپنینگ، مالتی‌کیل، کلاچ و نوسان برد' : 'Openings, multi-kills, clutches & win-prob swing'),
      val: comp.impact ?? null,
    },
    {
      key: 'damage',
      weight: 24,
      label: trMatchRating(locale, 'pillarDamage', null, isFa ? 'دمیج (ADR)' : 'Damage'),
      hint: trMatchRating(locale, 'pillarDamageHint', null, isFa ? 'میانگین دمیج راند متناسب با اکونومی' : 'Economy-adjusted round damage output'),
      val: comp.damage ?? null,
    },
    {
      key: 'kast_survival',
      weight: 20,
      label: trMatchRating(locale, 'pillarKast', null, isFa ? 'KAST و بقا' : 'KAST & Survival'),
      hint: trMatchRating(locale, 'pillarKastHint', null, isFa ? 'مشارکت مفید راندی و نرخ زنده ماندن' : 'Kill/Assist/Survive/Trade consistency'),
      val: comp.kast_survival ?? null,
    },
    {
      key: 'kills',
      weight: 18,
      label: trMatchRating(locale, 'pillarKills', null, isFa ? 'کیل راندی (KPR)' : 'Kills'),
      hint: trMatchRating(locale, 'pillarKillsHint', null, isFa ? 'نرخ کیل به راند' : 'Frags per non-knife round'),
      val: comp.kills ?? null,
    },
    {
      key: 'support',
      weight: 10,
      label: trMatchRating(locale, 'pillarSupport', null, isFa ? 'پشتیبانی (Support)' : 'Support'),
      hint: trMatchRating(locale, 'pillarSupportHint', null, isFa ? 'اسیست، فلش‌اسیست، ترید و دمیج یوتیلیتی' : 'Assists, flash assists, trade kills & utility damage'),
      val: comp.support ?? null,
    },
  ];

  const ctVal = mr.ct_rating ?? null;
  const tVal = mr.t_rating ?? null;
  const ctRounds = metrics?.sideCt?.rounds_played ?? null;
  const tRounds = metrics?.sideT?.rounds_played ?? null;
  const sideDelta = ctVal !== null && tVal !== null ? Math.round((ctVal - tVal) * 100) / 100 : null;
  const sideEdgeLabel = sideDelta === null
    ? ''
    : Math.abs(sideDelta) < 0.04
      ? (isFa ? 'تعادل CT و T' : 'Balanced CT & T sides')
      : sideDelta > 0
        ? (isFa ? `برتری +${locNum(sideDelta, 2, locale)} در CT` : `+${locNum(sideDelta, 2, locale)} stronger on CT`)
        : (isFa ? `برتری +${locNum(Math.abs(sideDelta), 2, locale)} در T` : `+${locNum(Math.abs(sideDelta), 2, locale)} stronger on T`);

  const swingAvg = mr.win_prob_swing_avg ?? null;
  const swingTot = mr.win_prob_swing_total ?? null;
  const roundsAnalyzed = mr.rounds_analyzed ?? null;

  const metaParts = [];
  if (roundsAnalyzed !== null) {
    metaParts.push(isFa ? `${locDigits(roundsAnalyzed, locale)} راند` : `${roundsAnalyzed} rounds`);
  }
  if (swingAvg !== null) {
    metaParts.push(`${isFa ? 'میانگین Swing' : 'Avg Swing'}: ${formatSignedSwingNum(swingAvg, locale, 1)}`);
  }
  if (swingTot !== null) {
    metaParts.push(`${isFa ? 'خالص Swing' : 'Net Swing'}: ${formatSignedSwingNum(swingTot, locale, 1)}`);
  }

  return `
    <section class="card stack stack--md match-rating-card" data-match-rating-state="available" data-match-id="${esc(String(match?.id || ''))}" aria-label="${esc(title)}">
      <div class="match-rating-head">
        <div class="match-rating-titles">
          <div class="match-rating-title-line">
            <h2 class="text-sm">${esc(title)}</h2>
            <span class="match-rating-tier ${esc(tier.cls)}">${esc(tier.label)}</span>
          </div>
          <p class="text-xs text-muted">${esc(subtitle)}</p>
        </div>
        <div class="match-rating-meta-right">
          <span class="match-rating-conf is-${esc(conf)}"${mr.limitation ? ` title="${esc(mr.limitation)}"` : ''}>${esc(confLabel)}</span>
          ${metaParts.length ? `<span class="match-rating-meta-stats num">${esc(metaParts.join(' · '))}</span>` : ''}
        </div>
      </div>

      <div class="match-rating-top">
        <div class="match-rating-hero ${esc(tier.cls)}">
          <div class="match-rating-hero__score-row">
            <strong class="match-rating-hero__val dir-ltr num" data-match-rating-overall>${esc(locNum(overall, 2, locale))}</strong>
            <span class="match-rating-hero__base num">${esc(baselineLabel)}</span>
          </div>
          <div class="match-rating-scale dir-ltr" aria-hidden="true">
            <div class="match-rating-scale__track">
              <span class="match-rating-scale__fill" style="width:${ratingBarPct(overall)}%"></span>
              <span class="match-rating-scale__mid" title="1.00"></span>
            </div>
            <div class="match-rating-scale__labels num">
              <span>0.40</span>
              <span>1.00</span>
              <span>1.60+</span>
            </div>
          </div>
        </div>

        <div class="match-rating-sides" aria-label="${esc(isFa ? 'مقایسه ریتینگ CT و T' : 'CT vs T Rating comparison')}">
          <div class="match-rating-sides__head">
            <span class="match-rating-sides__title">${esc(isFa ? 'مقایسهٔ CT در برابر T' : 'CT vs T Side Split')}</span>
            ${sideEdgeLabel ? `<span class="match-rating-sides__delta num">${esc(sideEdgeLabel)}</span>` : ''}
          </div>
          <div class="match-rating-sides__grid">
            <div class="match-rating-side match-rating-side--ct">
              <div class="match-rating-side__top">
                <span class="match-rating-side__name dir-ltr">CT</span>
                ${ctRounds !== null ? `<span class="match-rating-side__rounds num">${esc(isFa ? `${locDigits(ctRounds, locale)} راند` : `${ctRounds}R`)}</span>` : ''}
              </div>
              <strong class="match-rating-side__val dir-ltr num" data-match-rating-ct>${esc(ctVal === null ? '—' : locNum(ctVal, 2, locale))}</strong>
              <div class="match-rating-side__bar dir-ltr" aria-hidden="true">
                <span class="match-rating-side__fill is-ct" style="width:${ratingBarPct(ctVal)}%"></span>
                <span class="match-rating-side__mid"></span>
              </div>
            </div>
            <div class="match-rating-side match-rating-side--t">
              <div class="match-rating-side__top">
                <span class="match-rating-side__name dir-ltr">T</span>
                ${tRounds !== null ? `<span class="match-rating-side__rounds num">${esc(isFa ? `${locDigits(tRounds, locale)} راند` : `${tRounds}R`)}</span>` : ''}
              </div>
              <strong class="match-rating-side__val dir-ltr num" data-match-rating-t>${esc(tVal === null ? '—' : locNum(tVal, 2, locale))}</strong>
              <div class="match-rating-side__bar dir-ltr" aria-hidden="true">
                <span class="match-rating-side__fill is-t" style="width:${ratingBarPct(tVal)}%"></span>
                <span class="match-rating-side__mid"></span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="match-rating-pillars" role="list" aria-label="${esc(isFa ? '۵ ستون امتیاز MatchMind' : 'MatchMind 5 rating pillars')}">
        ${pillars
          .map((p) => {
            const pTier = getMatchRatingTier(p.val, isFa);
            const valText = p.val === null ? '—' : locNum(p.val, 2, locale);
            const weightText = isFa ? `${locDigits(p.weight, locale)}٪` : `${p.weight}%`;
            return `
              <div class="match-rating-pillar ${esc(pTier.cls)}" role="listitem" data-rating-pillar="${esc(p.key)}" title="${esc(p.hint)}">
                <div class="match-rating-pillar__top">
                  <span class="match-rating-pillar__label">${esc(p.label)}</span>
                  <span class="match-rating-pillar__weight num">${esc(weightText)}</span>
                </div>
                <strong class="match-rating-pillar__val dir-ltr num">${esc(valText)}</strong>
                <div class="match-rating-pillar__track dir-ltr" aria-hidden="true">
                  <span class="match-rating-pillar__fill" style="width:${ratingBarPct(p.val)}%"></span>
                  <span class="match-rating-pillar__mid"></span>
                </div>
              </div>`;
          })
          .join('')}
      </div>
      ${mr.limitation ? `<p class="text-2xs text-muted match-rating-limit">${esc(mr.limitation)}</p>` : ''}
    </section>`;
}

export function renderMistakesSectionHtml(
  mistakesState = null,
  _match = null,
  {
    locale = getLocale(),
    severityFilter = 'all',
    polarityFilter = 'all',
    scopeFilter = 'all',
    includeUncertain = false,
    highlightedMistake = null,
    addedIds = null,
    savingId = '',
    hasDemo = false,
    hasOverviewOrDeep = false,
    demoLoading = false,
    mistakesLoading = false,
    driveConnected = true,
    viewerPlayerId = null,
  } = {}
) {
  const isFa = locale === 'fa';
  const activeSev = MISTAKE_SEVERITIES.includes(String(severityFilter)) ? String(severityFilter) : 'all';
  const activePolarity = VERDICT_POLARITIES.includes(String(polarityFilter)) ? String(polarityFilter) : 'all';
  const activeScope = VERDICT_SCOPES.includes(String(scopeFilter)) ? String(scopeFilter) : 'all';
  const showUncertain = Boolean(includeUncertain);
  const addedSet = addedIds instanceof Set ? addedIds : new Set(Array.isArray(addedIds) ? addedIds : []);
  const fmtCount = (n) => (n == null || !Number.isFinite(Number(n)) ? '—' : isFa ? toPersianDigits(String(Math.round(Number(n)))) : String(Math.round(Number(n))));

  const title = trMistake(locale, 'mistakes.title', null, isFa ? 'بررسی تاکتیکی راندها' : 'Round Tactical Review');
  const subtitle = trMistake(
    locale,
    'mistakes.subtitle',
    null,
    isFa
      ? 'تشخیص قطعی اشتباهات فردی/تیمی و پلی‌های تأثیرگذار کلیدی از رویدادهای واقعی دمو'
      : 'Deterministic detection of individual/team mistakes and key impact plays from real demo events'
  );

  if ((demoLoading || mistakesLoading) && (!mistakesState || mistakesState.status === 'unavailable')) {
    return `
      <section class="card stack stack--sm match-mistakes-card" data-mistakes-state="loading" aria-busy="true" dir="${isFa ? 'rtl' : 'ltr'}">
        <div class="match-mistakes-head">
          <div>
            <h2 class="text-sm">${esc(title)}</h2>
            <p class="text-xs text-muted">${esc(trMistake(locale, 'mistakes.loading', null, isFa ? 'در حال تحلیل رویدادهای دمو برای یافتن اشتباهات...' : 'Scanning round events for mistakes...'))}</p>
          </div>
        </div>
        <div class="skeleton" style="height:84px;width:100%"></div>
        <div class="skeleton" style="height:120px;width:100%"></div>
      </section>`;
  }

  if (!hasDemo && !hasOverviewOrDeep && (!mistakesState || mistakesState.status === 'unavailable')) {
    return `
      <section class="card stack stack--sm match-mistakes-card" data-mistakes-state="scoreboard-only" dir="${isFa ? 'rtl' : 'ltr'}">
        ${renderEmptyState({
          title: trMistake(locale, 'mistakes.scoreboardOnlyTitle', null, isFa ? 'تحلیل اشتباهات نیازمند فایل دمو است' : 'Mistake analysis requires a parsed demo'),
          description: trMistake(
            locale,
            'mistakes.scoreboardOnlyDesc',
            null,
            isFa
              ? 'این مسابقه فقط با اسکوربورد ثبت شده و رویدادهای راندبه‌راند برای تشخیص اشتباه ندارد.'
              : 'This match is scoreboard-only and lacks round-by-round events for mistake detection.'
          ),
          ctaLabel: trMistake(locale, 'mistakes.uploadCta', null, isFa ? 'آپلود دمو' : 'Upload Demo'),
          ctaHref: '/upload',
        })}
      </section>`;
  }

  if (hasDemo && !hasOverviewOrDeep && !driveConnected) {
    return `
      <section class="card stack stack--sm match-mistakes-card" data-mistakes-state="drive-disconnected" dir="${isFa ? 'rtl' : 'ltr'}">
        ${renderEmptyState({
          title: trMistake(locale, 'mistakes.driveDisconnectedTitle', null, isFa ? 'برای بررسی تاکتیکی راندها، Google Drive را وصل کنید' : 'Connect Google Drive to review match rounds'),
          description: trMistake(
            locale,
            'mistakes.driveDisconnectedDesc',
            null,
            isFa
              ? 'دادهٔ عمیق راندها (deep.json) در پوشهٔ شخصی CS2 Data ذخیره شده است.'
              : 'Full round telemetry (deep.json) is stored inside your personal CS2 Data folder.'
          ),
          ctaLabel: trMistake(locale, 'mistakes.connectDriveCta', null, isFa ? 'اتصال Drive' : 'Connect Drive'),
          ctaAction: 'connect-drive',
        })}
      </section>`;
  }

  const renderLegacyBanner = () => {
    const model = buildLegacyReuploadBannerModel(mistakesState);
    if (!model) return '';
    const signalLabelMap = {
      death_snapshots: trMistake(locale, 'mistakes.legacySignalDeath', null, isFa ? 'اسنپ‌شات لحظهٔ مرگ' : 'Death snapshots'),
      throw_snapshots: trMistake(locale, 'mistakes.legacySignalThrow', null, isFa ? 'اسنپ‌شات لحظهٔ پرتاب' : 'Throw snapshots'),
      model_c_v2: trMistake(locale, 'mistakes.legacySignalModelCV2', null, 'Model C v2'),
    };
    const missingText = model.missingSignals
      .map((code) => signalLabelMap[code] || code)
      .filter(Boolean)
      .join(isFa ? '، ' : ', ');
    const bannerTitle = trMistake(
      locale,
      'mistakes.legacyBannerTitle',
      null,
      isFa ? 'تحلیل بازمحاسبه‌شده روی دموی نسخهٔ قبلی (v5/v6)' : 'Recomputed analysis from a legacy demo (v5/v6)'
    );
    const recomputedText = trMistake(
      locale,
      'mistakes.legacyBannerRecomputed',
      null,
      isFa
        ? 'این تحلیل با بازمحاسبهٔ حداقلی روی داده‌های موجود انجام شده است (سیگنال‌های ترید، برتری عددی 5v4، اکو، فروپاشی جمعی و کلاچ فعال‌اند).'
        : 'This view uses deterministic minimal recomputation on existing data (trades, 5v4 man advantage, eco rounds, multi-death collapses, and clutches are active).'
    );
    const reuploadHint = trMistake(
      locale,
      'mistakes.legacyBannerReuploadHint',
      null,
      isFa
        ? 'برای دریافت تشخیص‌های لحظه‌ای کامل نسل هفتم (سلاح در دست هنگام مرگ، وضعیت دقیق یوتیلیتی و Model C v2)، می‌توانید فایل دمو را یک‌بار دیگر در صفحهٔ آپلود پردازش کنید.'
        : 'To unlock full v7 snapshot diagnostics (active weapon on death, exact utility state, and Model C v2), re-process this demo once on the Upload page.'
    );
    const missingPrefix = trMistake(
      locale,
      'mistakes.legacyBannerMissingPrefix',
      null,
      isFa ? 'سیگنال‌های نیازمند آپلود مجدد:' : 'Signals unlocked by re-upload:'
    );
    const ctaLabel = trMistake(
      locale,
      'mistakes.legacyBannerUploadCta',
      null,
      isFa ? 'آپلود مجدد دمو' : 'Re-upload Demo'
    );
    return `
      <aside class="match-verdicts-legacy-banner" role="note" data-verdicts-legacy-banner data-legacy-reason="${esc(model.reasonCode)}">
        <div class="match-verdicts-legacy-banner__body">
          <h3 class="match-verdicts-legacy-banner__title">${esc(bannerTitle)}</h3>
          <p class="match-verdicts-legacy-banner__text">${esc(recomputedText)}</p>
          <p class="match-verdicts-legacy-banner__text">${esc(reuploadHint)}</p>
          ${missingText ? `<p class="match-verdicts-legacy-banner__missing"><span>${esc(missingPrefix)}</span> ${esc(missingText)}</p>` : ''}
        </div>
        ${model.showUploadCta && !_match?.isClubMatch
          ? `<a class="btn btn--outline btn--sm match-verdicts-legacy-cta" href="${esc(model.uploadHref)}" data-nav-link>${esc(ctaLabel)}</a>`
          : ''}
      </aside>`;
  };
  const legacyBannerHtml = renderLegacyBanner();

  if (!mistakesState || mistakesState.status === 'unavailable') {
    return `
      <section class="card stack stack--sm match-mistakes-card" data-mistakes-state="unavailable" dir="${isFa ? 'rtl' : 'ltr'}">
        <div class="match-mistakes-head">
          <div>
            <h2 class="text-sm">${esc(title)}</h2>
            <p class="text-xs text-muted">${esc(subtitle)}</p>
          </div>
        </div>
        ${legacyBannerHtml}
        ${renderEmptyState({
          title: trMistake(locale, 'mistakes.unavailableTitle', null, isFa ? 'دادهٔ کافی برای تشخیص اشتباهات ثبت نشده است' : 'Insufficient telemetry for mistake detection'),
          description: mistakesState?.limitation
            ? String(mistakesState.limitation)
            : trMistake(
                locale,
                'mistakes.unavailableDesc',
                null,
                isFa
                  ? 'این دمو فاقد جریان رویدادهای راندبه‌راند موردنیاز برای اجرای موتور قطعی است.'
                  : 'This demo does not include the round event streams required by the deterministic engine.'
              ),
        })}
      </section>`;
  }

  const allMistakes = Array.isArray(mistakesState.mistakes) ? mistakesState.mistakes : [];
  const allVerdicts = Array.isArray(mistakesState.verdicts) && mistakesState.verdicts.length
    ? mistakesState.verdicts
    : allMistakes;
  const hasExplicitConfidence = Boolean(mistakesState.hasExplicitConfidence);
  const sum = mistakesState.summary || {};
  const scopeLabel =
    mistakesState.scope === 'match'
      ? trMistake(locale, 'mistakes.scopeMatch', null, isFa ? 'نمای کل بازی (شناسهٔ بازیکن در دمو تطبیق نیافت)' : 'Full match view (player ID could not be matched in demo)')
      : trMistake(locale, 'mistakes.scopePlayer', null, isFa ? 'تمرکز: عملکرد فردی شما' : 'Scope: Your personal gameplay');

  const sevLabels = {
    all: trMistake(locale, 'mistakes.filterAll', null, isFa ? 'همه' : 'All'),
    high: trMistake(locale, 'mistakes.filterHigh', null, isFa ? 'زیاد' : 'High'),
    medium: trMistake(locale, 'mistakes.filterMedium', null, isFa ? 'متوسط' : 'Medium'),
    low: trMistake(locale, 'mistakes.filterLow', null, isFa ? 'کم' : 'Low'),
  };
  const polarityLabels = {
    all: trMistake(locale, 'mistakes.polarityAll', null, isFa ? 'همه' : 'All'),
    mistake: trMistake(locale, 'mistakes.polarityMistake', null, isFa ? 'اشتباهات' : 'Mistakes'),
    good_play: trMistake(locale, 'mistakes.polarityGoodPlay', null, isFa ? 'پلی‌های تأثیرگذار' : 'Impact Plays'),
  };
  const scopeFilterLabels = {
    all: trMistake(locale, 'mistakes.scopeAll', null, isFa ? 'همه' : 'All'),
    player: trMistake(locale, 'mistakes.scopePlayerChip', null, isFa ? 'فردی' : 'Individual'),
    team: trMistake(locale, 'mistakes.scopeTeamChip', null, isFa ? 'تیمی' : 'Team'),
  };
  const sevBadgeLabels = {
    high: trMistake(locale, 'mistakes.severity.high', null, isFa ? 'زیاد' : 'High'),
    medium: trMistake(locale, 'mistakes.severity.medium', null, isFa ? 'متوسط' : 'Medium'),
    low: trMistake(locale, 'mistakes.severity.low', null, isFa ? 'کم' : 'Low'),
  };
  const confLabels = {
    high: trMistake(locale, 'mistakes.confidenceHigh', null, isFa ? 'اطمینان: بالا' : 'Confidence: High'),
    medium: trMistake(locale, 'mistakes.confidenceMedium', null, isFa ? 'اطمینان: متوسط' : 'Confidence: Medium'),
    low: trMistake(locale, 'mistakes.confidenceLow', null, isFa ? 'اطمینان: پایین' : 'Confidence: Low'),
  };
  const catFallback = {
    positioning: isFa ? 'پوزیشن‌گیری' : 'Positioning',
    utility: isFa ? 'یوتیلیتی' : 'Utility',
    discipline: isFa ? 'انضباط تیمی' : 'Team Discipline',
    objective: isFa ? 'آبجکتیو / بمب' : 'Objective / Bomb',
    timing: isFa ? 'تایمینگ' : 'Timing',
  };

  const byConf = sum.by_confidence || { high: 0, medium: 0, low: 0, unknown: 0 };
  const highConfCount = hasExplicitConfidence ? (byConf.high || 0) : allVerdicts.length;
  const uncertainCount = hasExplicitConfidence ? ((byConf.medium || 0) + (byConf.low || 0)) : 0;

  const countsByFilter = {
    all: sum.total ?? allMistakes.length,
    high: sum.high ?? 0,
    medium: sum.medium ?? 0,
    low: sum.low ?? 0,
  };
  const viewerScopes = viewerPlayerId
    ? allVerdicts.map((v) => resolveVerdictViewerScope(v, viewerPlayerId))
    : null;
  const individualMistakeCount = viewerScopes
    ? allVerdicts.filter((v, i) => v.polarity !== 'good_play' && viewerScopes[i].effectiveScope !== 'team').length
    : (sum.individual_mistakes ?? allMistakes.filter((m) => m.scope !== 'team').length);
  const teamMistakeCount = viewerScopes
    ? allVerdicts.filter((v, i) => v.polarity !== 'good_play' && viewerScopes[i].effectiveScope === 'team').length
    : (sum.team_mistakes ?? allMistakes.filter((m) => m.scope === 'team').length);
  const goodPlaysCount = sum.good_plays_total ?? allVerdicts.filter((v) => v.polarity === 'good_play').length;

  const countsByPolarity = {
    all: sum.by_polarity ? (sum.by_polarity.mistake + sum.by_polarity.good_play) : allVerdicts.length,
    mistake: sum.by_polarity ? sum.by_polarity.mistake : allMistakes.length,
    good_play: goodPlaysCount,
  };
  const countsByScope = {
    all: allVerdicts.length,
    player: viewerScopes
      ? viewerScopes.filter((s) => s.effectiveScope !== 'team').length
      : (sum.by_scope ? sum.by_scope.player : allVerdicts.filter((v) => v.scope !== 'team').length),
    team: viewerScopes
      ? viewerScopes.filter((s) => s.effectiveScope === 'team').length
      : (sum.by_scope ? sum.by_scope.team : allVerdicts.filter((v) => v.scope === 'team').length),
  };

  const limitedBanner = (() => {
    if (mistakesState.status !== 'limited') return '';
    const baseMsg = trMistake(
      locale,
      'mistakes.limitedNote',
      null,
      isFa
        ? 'پوشش جزئی قوانین در این دمو — برخی جریان‌های داده برای بررسی کامل موجود نبودند.'
        : 'Partial rule coverage — some demo streams were unavailable in this file.'
    );
    const limMatch = String(mistakesState.limitation || '').match(/unavailable inputs for:\s*(.+?)\.?$/i);
    const missingCodes = limMatch
      ? limMatch[1].split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    const missingLabels = missingCodes.map((code) => {
      const fb = getMistakeCopyFallback(code, locale);
      return trMistake(locale, `mistakes.codes.${code}.title`, null, fb.title || code);
    });
    const detailText = missingLabels.length
      ? (isFa
          ? ` (قوانین بدون داده: ${missingLabels.join('، ')})`
          : ` (Skipped rules: ${missingLabels.join(', ')})`)
      : '';
    return `<div class="match-mistakes-note" data-mistakes-limited>${esc(`${baseMsg}${detailText}`)}</div>`;
  })();

  if (allVerdicts.length === 0) {
    return `
      <section class="card stack stack--sm match-mistakes-card" data-mistakes-state="clean" dir="${isFa ? 'rtl' : 'ltr'}">
        <div class="match-mistakes-head">
          <div>
            <h2 class="text-sm">${esc(title)}</h2>
            <p class="text-xs text-muted">${esc(subtitle)}</p>
          </div>
          <span class="match-mistakes-scope">${esc(scopeLabel)}</span>
        </div>
        ${legacyBannerHtml}
        ${limitedBanner}
        ${renderEmptyState({
          title: trMistake(locale, 'mistakes.cleanTitle', null, isFa ? 'اشتباه قابل‌توجهی در این بازی ثبت نشد' : 'No significant mistakes detected'),
          description: trMistake(
            locale,
            'mistakes.cleanDesc',
            null,
            isFa
              ? 'تمام قوانین فعال بررسی شدند و الگوی اشتباه بحرانی یا پرتکرار شناسایی نشد.'
              : 'All active rules were evaluated and no critical or repeated mistake patterns were triggered.'
          ),
        })}
      </section>`;
  }

  const indexedAll = allVerdicts.map((m, origIdx) => ({ m, mid: getMistakeStableId(m, origIdx) }));
  const filteredSet = new Set(
    filterVerdicts(allVerdicts, {
      polarity: activePolarity,
      scope: activeScope,
      severity: activeSev,
      includeUncertain: showUncertain,
      hasExplicitConfidence,
      viewerPlayerId,
    })
  );
  const filteredEntries = indexedAll.filter(({ m }) => filteredSet.has(m));

  // Count how many items match polarity/scope/severity but are hidden due to high-only confidence filter
  const hiddenByConfidence = hasExplicitConfidence && !showUncertain
    ? filterVerdicts(allVerdicts, {
        polarity: activePolarity,
        scope: activeScope,
        severity: activeSev,
        includeUncertain: true,
        hasExplicitConfidence,
        viewerPlayerId,
      }).length - filteredEntries.length
    : 0;

  const cardsHtml = filteredEntries.length
    ? filteredEntries
        .map(({ m, mid }) => {
          const isGood = m.polarity === 'good_play';
          const viewerScope = resolveVerdictViewerScope(m, viewerPlayerId);
          const isTeam = viewerScope.effectiveScope === 'team';
          const isTeammateAction = viewerScope.isTeammateAction;
          const sev = m.severity === 'high' || m.severity === 'low' ? m.severity : 'medium';
          const cardVariant = isGood ? 'good_play' : sev;
          const ctxCopy = getMistakeContextualCopy(m, locale);
          const titleKey = ctxCopy.variantKey
            ? `mistakes.codes.${m.code}.variants.${ctxCopy.variantKey}.title`
            : `mistakes.codes.${m.code}.title`;
          const tipKey = ctxCopy.variantKey
            ? `mistakes.codes.${m.code}.variants.${ctxCopy.variantKey}.suggestion`
            : `mistakes.codes.${m.code}.suggestion`;
          const summaryFallback = (isFa ? m.summary_fa : m.summary_en) || ctxCopy.title;
          const tipFallback = (isFa ? m.drill_hint_fa : m.drill_hint_en) || ctxCopy.suggestion;
          const itemTitle = trMistake(locale, titleKey, null, summaryFallback);
          const itemTip = trMistake(locale, tipKey, null, tipFallback);
          const catLabel = trMistake(locale, `mistakes.category.${m.category}`, null, catFallback[m.category] || m.category || '');
          const roundText =
            m.round_number != null
              ? trMistake(
                  locale,
                  'mistakes.roundLabel',
                  { round: isFa ? toPersianDigits(String(m.round_number)) : String(m.round_number) },
                  isFa ? `راند ${toPersianDigits(String(m.round_number))}` : `Round ${m.round_number}`
                )
              : trMistake(locale, 'mistakes.matchLevelLabel', null, isFa ? 'الگوی کل بازی' : 'Match Pattern');
          const calloutText = m.area_callout || trMistake(locale, 'mistakes.calloutUnknown', null, isFa ? 'نامشخص' : 'Unknown');
          const deckVal = m.level === 'upper' || m.level === 'lower' ? m.level : null;
          const deckLabel = deckVal === 'upper'
            ? trMistake(locale, 'mistakes.deckUpper', null, isFa ? 'طبقه بالا' : 'Upper Deck')
            : deckVal === 'lower'
              ? trMistake(locale, 'mistakes.deckLower', null, isFa ? 'طبقه پایین' : 'Lower Deck')
              : '';
          const confVal = m.confidence === 'high' || m.confidence === 'medium' || m.confidence === 'low' ? m.confidence : null;
          const scopeChipLabel = isTeam
            ? trMistake(locale, 'mistakes.badgeTeam', null, isFa ? 'تیمی' : 'Team')
            : trMistake(locale, 'mistakes.badgeIndividual', null, isFa ? 'فردی' : 'Individual');
          const primaryBadgeLabel = isGood
            ? trMistake(locale, 'mistakes.badgeGoodPlay', null, isFa ? 'پلی تأثیرگذار کلیدی' : 'Key Impact Play')
            : sevBadgeLabels[sev];
          const isAdded = addedSet.has(mid);
          const isSaving = savingId === mid;
          const todoLabel = isSaving
            ? trMistake(locale, 'mistakes.btnAddingTodo', null, isFa ? 'در حال افزودن...' : 'Adding...')
            : isAdded
              ? trMistake(locale, 'mistakes.btnAddedTodo', null, isFa ? 'به To-Do اضافه شد' : 'Added to To-Do')
              : trMistake(locale, 'mistakes.btnAddTodo', null, isFa ? 'افزودن به To-Do تمرین' : 'Add to Practice To-Do');
          const askLabel = isGood
            ? trMistake(locale, 'mistakes.btnAskCoachGood', null, isFa ? 'تحلیل این پلی تأثیرگذار با مربی' : 'Analyze this impact play with Coach')
            : trMistake(locale, 'mistakes.btnAskCoach', null, isFa ? 'پرسش از مربی دربارهٔ این اشتباه' : 'Ask Coach about this mistake');
          const radarLabel = trMistake(locale, 'mistakes.btnOpenRadar', null, isFa ? 'مشاهده در رادار ۲بعدی' : 'View on 2D Radar');
          const hlCode = String(highlightedMistake?.code || '').trim().toUpperCase();
          const hlRound = highlightedMistake?.roundNumber != null ? Number(highlightedMistake.roundNumber) : null;
          const isHighlighted = Boolean(
            (hlCode || hlRound !== null) &&
              (!hlCode || String(m.code || '').trim().toUpperCase() === hlCode) &&
              (hlRound === null || Number(m.round_number) === hlRound)
          );
          const highlightBadgeLabel = trMistake(
            locale,
            'chat.actionMistakeHighlightBadge',
            null,
            isFa ? 'پیشنهاد مربی' : 'Coach Focus'
          );
          const canJumpRadar = m.round_number != null && Number(m.round_number) > 0;
          const actorBadgeHtml = m.player_name && (!isTeam || isTeammateAction)
            ? `<span class="match-verdict-player${isTeammateAction ? ' is-teammate' : ''} dir-ltr">${esc(isTeammateAction ? `${isFa ? 'هم‌تیمی: ' : 'Teammate: '}${m.player_name}` : m.player_name)}</span>`
            : '';

          return `
            <article class="match-mistake-card match-mistake-card--${cardVariant}${isHighlighted ? ' is-highlighted' : ''}" data-mistake-card data-mistake-id="${esc(mid)}" data-mistake-code="${esc(m.code)}" data-mistake-severity="${sev}" data-verdict-polarity="${esc(m.polarity || 'mistake')}" data-verdict-scope="${esc(viewerScope.effectiveScope)}" data-verdict-raw-scope="${esc(viewerScope.rawScope)}"${confVal ? ` data-verdict-confidence="${esc(confVal)}"` : ''} data-mistake-round="${esc(m.round_number ?? '')}"${isHighlighted ? ' data-mistake-highlighted="1"' : ''}>
              <div class="match-mistake-card__top">
                <div class="match-mistake-card__badges">
                  <span class="match-mistake-sev match-mistake-sev--${cardVariant}">${esc(primaryBadgeLabel)}</span>
                  <span class="match-verdict-scope match-verdict-scope--${isTeam ? 'team' : 'player'}">${esc(scopeChipLabel)}</span>
                  ${confVal ? `<span class="match-verdict-conf match-verdict-conf--${confVal}">${esc(confLabels[confVal])}</span>` : ''}
                  ${catLabel ? `<span class="match-mistake-cat">${esc(catLabel)}</span>` : ''}
                  ${actorBadgeHtml}
                  ${deckLabel ? `<span class="match-verdict-deck">${esc(deckLabel)}</span>` : ''}
                  ${isHighlighted ? `<span class="match-mistake-focus-badge" data-mistake-focus-badge>${esc(highlightBadgeLabel)}</span>` : ''}
                </div>
                <span class="match-mistake-meta">${esc(roundText)} · <span class="dir-ltr">${esc(calloutText)}</span></span>
              </div>
              <h3 class="match-mistake-card__title">${esc(itemTitle)}</h3>
              ${m.detail ? `<p class="match-mistake-card__detail dir-auto">${esc(m.detail)}</p>` : ''}
              ${itemTip ? `<p class="match-mistake-card__tip">${esc(itemTip)}</p>` : ''}
              <div class="match-mistake-card__actions">
                ${canJumpRadar ? `<button type="button" class="btn btn--outline btn--sm" data-mistake-radar="${esc(mid)}">${esc(radarLabel)}</button>` : ''}
                ${!isGood ? `<button
                  type="button"
                  class="btn btn--outline btn--sm match-mistake-todo-btn${isAdded ? ' is-added' : ''}"
                  data-mistake-todo="${esc(mid)}"
                  ${isAdded || isSaving ? 'disabled' : ''}
                >${esc(todoLabel)}</button>` : ''}
                <button
                  type="button"
                  class="btn btn--outline btn--sm match-mistake-strat-btn"
                  data-mistake-strat="${esc(mid)}"
                >${esc(trMistake(locale, 'mistakes.btnOpenStrat', null, isFa ? 'باز کردن روی تخته تاکتیک' : 'Open on Strat Board'))}</button>
                <button
                  type="button"
                  class="btn btn--accent-outline btn--sm"
                  data-mistake-ask="${esc(mid)}"
                >${esc(askLabel)}</button>
              </div>
            </article>`;
        })
        .join('')
    : hiddenByConfidence > 0
      ? `<div class="match-verdicts-empty" data-mistakes-filter-empty>
          <p class="text-xs text-muted">${esc(
            trMistake(
              locale,
              'mistakes.uncertainEmptyHint',
              { hidden: fmtCount(hiddenByConfidence) },
              isFa
                ? `در فیلتر فعلی موردی با اطمینان بالا نیست (${fmtCount(hiddenByConfidence)} مورد متوسط/پایین پنهان است).`
                : `No high-confidence items match these filters (${fmtCount(hiddenByConfidence)} medium/low hidden).`
            )
          )}</p>
          <button type="button" class="btn btn--outline btn--sm" data-verdict-uncertain-toggle="1">${esc(trMistake(locale, 'mistakes.btnShowUncertain', null, isFa ? 'نمایش موارد متوسط و پایین' : 'Show medium & low items'))}</button>
        </div>`
      : `<p class="text-xs text-muted" data-mistakes-filter-empty>${esc(
          trMistake(locale, 'mistakes.filterEmpty', null, isFa ? 'در سطح شدت انتخاب‌شده اشتباهی وجود ندارد.' : 'No mistakes match the selected severity filter.')
        )}</p>`;

  const confidenceCounterText = showUncertain
    ? trMistake(
        locale,
        'mistakes.uncertainCounterShown',
        { total: fmtCount(allVerdicts.length), high: fmtCount(highConfCount), hidden: fmtCount(uncertainCount) },
        isFa
          ? `نمایش همهٔ ${fmtCount(allVerdicts.length)} مورد (${fmtCount(highConfCount)} مطمئن · ${fmtCount(uncertainCount)} متوسط/پایین)`
          : `Showing all ${fmtCount(allVerdicts.length)} items (${fmtCount(highConfCount)} high · ${fmtCount(uncertainCount)} medium/low)`
      )
    : trMistake(
        locale,
        'mistakes.uncertainCounterHidden',
        { high: fmtCount(highConfCount), hidden: fmtCount(uncertainCount) },
        isFa
          ? `${fmtCount(highConfCount)} مورد مطمئن · ${fmtCount(uncertainCount)} مورد با اطمینان متوسط/پایین پنهان است`
          : `${fmtCount(highConfCount)} high-confidence · ${fmtCount(uncertainCount)} medium/low hidden`
      );

  const confidenceBarHtml = hasExplicitConfidence
    ? `
      <div class="match-verdicts-confidence-bar" data-verdicts-confidence-bar>
        <button
          type="button"
          class="match-verdicts-toggle${showUncertain ? ' is-active' : ''}"
          data-verdict-uncertain-toggle
          aria-pressed="${showUncertain ? 'true' : 'false'}"
        >
          <span class="match-verdicts-toggle__dot" aria-hidden="true"></span>
          <span>${esc(trMistake(locale, 'mistakes.uncertainToggle', null, isFa ? 'نمایش موارد با اطمینان متوسط و پایین' : 'Show medium & low confidence items'))}</span>
        </button>
        <span class="match-verdicts-confidence-count" data-verdicts-confidence-count>${esc(confidenceCounterText)}</span>
      </div>`
    : '';

  return `
    <section class="card stack stack--sm match-mistakes-card" data-mistakes-state="${esc(mistakesState.status)}" dir="${isFa ? 'rtl' : 'ltr'}">
      <div class="match-mistakes-head">
        <div>
          <h2 class="text-sm">${esc(title)}</h2>
          <p class="text-xs text-muted">${esc(subtitle)}</p>
        </div>
        <span class="match-mistakes-scope">${esc(scopeLabel)}</span>
      </div>

      <div class="match-mistakes-summary">
        <div class="match-mistakes-stat match-mistakes-stat--high">
          <span>${esc(trMistake(locale, 'mistakes.summaryIndividual', null, isFa ? 'اشتباهات فردی' : 'Individual Mistakes'))}</span>
          <b>${esc(fmtCount(individualMistakeCount))}</b>
        </div>
        <div class="match-mistakes-stat match-mistakes-stat--team">
          <span>${esc(trMistake(locale, 'mistakes.summaryTeam', null, isFa ? 'اشتباهات تیمی' : 'Team Mistakes'))}</span>
          <b>${esc(fmtCount(teamMistakeCount))}</b>
        </div>
        <div class="match-mistakes-stat match-mistakes-stat--good">
          <span>${esc(trMistake(locale, 'mistakes.summaryGoodPlays', null, isFa ? 'پلی‌های تأثیرگذار کلیدی' : 'Key Impact Plays'))}</span>
          <b>${esc(fmtCount(goodPlaysCount))}</b>
        </div>
        <div class="match-mistakes-stat match-mistakes-stat--conf">
          <span>${esc(trMistake(locale, 'mistakes.summaryHighConf', null, isFa ? 'مطمئن (High)' : 'High Confidence'))}</span>
          <b>${esc(fmtCount(highConfCount))}</b>
        </div>
      </div>

      ${legacyBannerHtml}
      ${limitedBanner}
      ${confidenceBarHtml}

      <div class="match-verdicts-filters-wrap">
        <div class="match-verdicts-filter-row">
          <div class="match-mistakes-filters" role="group" aria-label="${esc(isFa ? 'تفکیک نوع حکم' : 'Verdict polarity')}">
            ${VERDICT_POLARITIES.map((pol) => {
              const isActive = activePolarity === pol;
              return `<button
                type="button"
                class="match-mistake-filter match-mistake-filter--${pol}${isActive ? ' is-active' : ''}"
                data-verdict-polarity="${pol}"
                aria-pressed="${isActive ? 'true' : 'false'}"
              >${esc(polarityLabels[pol])} (${esc(fmtCount(countsByPolarity[pol]))})</button>`;
            }).join('')}
          </div>
          <div class="match-mistakes-filters" role="group" aria-label="${esc(isFa ? 'تفکیک فردی و تیمی' : 'Verdict scope')}">
            ${VERDICT_SCOPES.map((sc) => {
              const isActive = activeScope === sc;
              return `<button
                type="button"
                class="match-mistake-filter match-mistake-filter--scope-${sc}${isActive ? ' is-active' : ''}"
                data-verdict-scope="${sc}"
                aria-pressed="${isActive ? 'true' : 'false'}"
              >${esc(scopeFilterLabels[sc])} (${esc(fmtCount(countsByScope[sc]))})</button>`;
            }).join('')}
          </div>
        </div>
        <div class="match-mistakes-filters" role="group" aria-label="${esc(title)}">
          ${MISTAKE_SEVERITIES.map((sev) => {
            const isActive = activeSev === sev;
            return `<button
              type="button"
              class="match-mistake-filter match-mistake-filter--${sev}${isActive ? ' is-active' : ''}"
              data-mistake-severity="${sev}"
              aria-pressed="${isActive ? 'true' : 'false'}"
            >${esc(sevLabels[sev])} (${esc(fmtCount(countsByFilter[sev]))})</button>`;
          }).join('')}
        </div>
      </div>

      <div class="match-mistakes-list">
        ${cardsHtml}
      </div>
    </section>
  `;
}

function formatFlashSec(val, locale, isFa) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  const fixed = Number(val).toFixed(2).replace(/\.?0+$/, '');
  const digits = isFa ? toPersianDigits(fixed) : fixed;
  const unit = trFlash(locale, 'flashMetrics.unitSec', null, isFa ? 'ثانیه' : 's');
  return isFa ? `${digits} ${unit}` : `${digits}${unit}`;
}

export function renderFlashDurationCardsHtml(utility = null, flashMetrics = null, { locale = getLocale() } = {}) {
  const isFa = locale === 'fa';
  const fm = flashMetrics || utility?.flash_metrics || null;
  const title = trFlash(locale, 'flashMetrics.title', null, isFa ? 'مدت زمان تأثیر فلش' : 'Flash Blind Duration');
  const subtitle = trFlash(
    locale,
    'flashMetrics.subtitle',
    null,
    isFa ? 'تفکیک دقیق ثانیه‌های کورشدن دشمن، هم‌تیمی و خود در این بازی' : 'Exact seconds spent blinding enemies, teammates, and yourself'
  );

  if (!fm) {
    const unavailable = trFlash(
      locale,
      'flashMetrics.unavailable',
      null,
      isFa
        ? 'مدت دقیق کورشدن فلش در این بازی ثبت نشده است (در دموهای جدید محاسبه می‌شود).'
        : 'Detailed flash blind duration is unavailable for this match (calculated in newly parsed demos).'
    );
    return `
      <div class="match-flash-panel match-flash-panel--empty" data-match-flash-duration data-flash-duration-unavailable="1">
        <div class="match-flash-panel__head">
          <strong class="text-xs">${esc(title)}</strong>
          <span class="text-xs text-muted">${esc(unavailable)}</span>
        </div>
      </div>
    `;
  }

  const fmtCount = (n) => (n !== null && n !== undefined && Number.isFinite(Number(n)) ? (isFa ? toPersianDigits(String(Math.round(Number(n)))) : String(Math.round(Number(n)))) : null);
  const enTotal = fm.enemy_blind_duration_total_sec;
  const avgFlash = fm.enemy_blind_avg_sec_per_flash;
  const tmTotal = fm.team_blind_duration_total_sec;
  const sfTotal = fm.self_blind_duration_total_sec;
  const enCount = fmtCount(fm.enemy_blind_count);
  const effCount = fmtCount(fm.effective_flash_count);
  const tmCount = fmtCount(fm.team_blind_count);
  const sfCount = fmtCount(fm.self_blind_count);

  const labelEn = trFlash(locale, 'flashMetrics.enemyBlindTotal', null, isFa ? 'کورشدن دشمن' : 'Enemy Blind');
  const labelAvg = trFlash(locale, 'flashMetrics.avgPerFlash', null, isFa ? 'میانگین هر فلش' : 'Avg / Flash');
  const labelTeam = trFlash(locale, 'flashMetrics.teamBlindTotal', null, isFa ? 'کورشدن هم‌تیمی' : 'Team Blind');
  const labelSelf = trFlash(locale, 'flashMetrics.selfBlindTotal', null, isFa ? 'کورشدن خودی' : 'Self Blind');

  const enSub = enCount ? trFlash(locale, 'flashMetrics.blindEvents', { count: enCount }, isFa ? `${enCount} مورد` : `${enCount} blind(s)`) : '—';
  const avgSub = effCount
    ? trFlash(locale, 'flashMetrics.effectiveFlashes', { count: effCount }, isFa ? `${effCount} فلش مؤثر` : `${effCount} effective flash(es)`)
    : avgFlash === null
      ? trFlash(locale, 'flashMetrics.zeroFlashesHint', null, isFa ? 'بدون پرتاب فلش' : 'No flashes thrown')
      : '—';
  const tmSub = tmCount ? trFlash(locale, 'flashMetrics.blindEvents', { count: tmCount }, isFa ? `${tmCount} مورد` : `${tmCount} blind(s)`) : '—';
  const sfSub = sfCount ? trFlash(locale, 'flashMetrics.blindEvents', { count: sfCount }, isFa ? `${sfCount} مورد` : `${sfCount} blind(s)`) : '—';

  const best = fm.best_flash_throw;
  let bestHtml = '';
  if (best && Number(best.enemy_blind_duration_sec) > 0) {
    const bRound = best.round_number != null ? (isFa ? toPersianDigits(String(best.round_number)) : String(best.round_number)) : '—';
    const bCallout = best.area_callout || trFlash(locale, 'flashMetrics.calloutUnknown', null, isFa ? 'نامشخص' : 'Unknown');
    const bEnemies = best.enemies_blinded != null ? (isFa ? toPersianDigits(String(best.enemies_blinded)) : String(best.enemies_blinded)) : '0';
    const bSec = isFa ? toPersianDigits(Number(best.enemy_blind_duration_sec).toFixed(2).replace(/\.?0+$/, '')) : Number(best.enemy_blind_duration_sec).toFixed(2).replace(/\.?0+$/, '');
    const bestTitle = trFlash(locale, 'flashMetrics.bestFlashTitle', null, isFa ? 'بهترین فلش بازی' : 'Best Flash Throw');
    const bestMeta = trFlash(
      locale,
      'flashMetrics.bestFlashMeta',
      { round: bRound, callout: bCallout, enemies: bEnemies, sec: bSec },
      isFa
        ? `راند ${bRound} · ${bCallout} · ${bEnemies} دشمن (${bSec} ثانیه)`
        : `R${bRound} · ${bCallout} · ${bEnemies} enemy (${bSec}s)`
    );
    const teamWarn = best.teammates_blinded > 0
      ? trFlash(
          locale,
          'flashMetrics.bestFlashTeamNote',
          { count: isFa ? toPersianDigits(String(best.teammates_blinded)) : String(best.teammates_blinded) },
          isFa ? `${toPersianDigits(String(best.teammates_blinded))} هم‌تیمی` : `${best.teammates_blinded} team`
        )
      : '';
    bestHtml = `
      <div class="match-best-flash" data-best-flash-throw>
        <div class="match-best-flash__body">
          <span class="match-best-flash__label">${esc(bestTitle)}</span>
          <strong class="match-best-flash__meta">${esc(bestMeta)}</strong>
        </div>
        ${teamWarn ? `<span class="match-best-flash__warn">${esc(teamWarn)}</span>` : ''}
      </div>
    `;
  }

  const isZeroThrown = fm.status === 'zero_thrown';
  const isZeroEnemyBlinds = fm.status === 'zero_enemy_blinds';
  const headerSub = isZeroThrown
    ? trFlash(
        locale,
        'flashMetrics.zeroFlashesNote',
        null,
        isFa
          ? 'در این بازی فلشی پرتاب نکرده‌اید (آمار صفر واقعی است).'
          : 'No flashes were thrown in this match (actual zero stat).'
      )
    : isZeroEnemyBlinds
      ? trFlash(
          locale,
          'flashMetrics.zeroEnemyBlindsNote',
          null,
          isFa
            ? 'هیچ دشمنی در این بازی کور نشده است (آمار صفر واقعی؛ تفکیک هم‌تیمی/خودی در دموهای جدید ثبت می‌شود).'
            : 'No enemies were blinded in this match (actual zero; team/self breakdown is captured in newly parsed demos).'
        )
      : subtitle;

  return `
    <div class="match-flash-panel${isZeroThrown || isZeroEnemyBlinds ? ' match-flash-panel--zero' : ''}" data-match-flash-duration${isZeroThrown ? ' data-flash-duration-zero="1"' : ''}${isZeroEnemyBlinds ? ' data-flash-duration-zero-enemy="1"' : ''} dir="${isFa ? 'rtl' : 'ltr'}">
      <div class="match-flash-panel__head">
        <strong class="text-xs">${esc(title)}</strong>
        <span class="text-xs text-muted">${esc(headerSub)}</span>
      </div>
      <div class="match-flash-grid">
        <div class="match-flash-tile match-flash-tile--enemy" data-flash-card="enemy">
          <span class="match-flash-tile__label">${esc(labelEn)}</span>
          <b class="match-flash-tile__value num">${esc(formatFlashSec(enTotal, locale, isFa))}</b>
          <span class="match-flash-tile__sub">${esc(enSub)}</span>
        </div>
        <div class="match-flash-tile match-flash-tile--avg" data-flash-card="avg">
          <span class="match-flash-tile__label">${esc(labelAvg)}</span>
          <b class="match-flash-tile__value num">${esc(formatFlashSec(avgFlash, locale, isFa))}</b>
          <span class="match-flash-tile__sub">${esc(avgSub)}</span>
        </div>
        <div class="match-flash-tile match-flash-tile--team ${Number(tmTotal) > 0 ? 'has-warning' : ''}" data-flash-card="team">
          <span class="match-flash-tile__label">${esc(labelTeam)}</span>
          <b class="match-flash-tile__value num">${esc(formatFlashSec(tmTotal, locale, isFa))}</b>
          <span class="match-flash-tile__sub">${esc(tmSub)}</span>
        </div>
        <div class="match-flash-tile match-flash-tile--self ${Number(sfTotal) > 0 ? 'has-warning' : ''}" data-flash-card="self">
          <span class="match-flash-tile__label">${esc(labelSelf)}</span>
          <b class="match-flash-tile__value num">${esc(formatFlashSec(sfTotal, locale, isFa))}</b>
          <span class="match-flash-tile__sub">${esc(sfSub)}</span>
        </div>
      </div>
      ${bestHtml}
    </div>
  `;
}

export function renderUtilityModelCSummaryHtml(utility = null, modelCSummary = null, { locale = getLocale() } = {}) {
  const isFa = locale === 'fa';
  const summary = modelCSummary || extractUtilityModelCSummary(utility);
  const title = trFlash(
    locale,
    'utilityModelC.sectionTitle',
    null,
    isFa ? 'ارزیابی تاکتیکی یوتیلیتی (Model C)' : 'Tactical Utility Effectiveness (Model C)'
  );

  if (!summary || !summary.totalEvaluated) {
    const emptyText = trFlash(
      locale,
      'utilityModelC.legacyUnavailable',
      null,
      isFa
        ? 'تحلیل رده‌بندی Model C در این دمو ثبت نشده است (نیازمند استخراج با نسخهٔ جدید).'
        : 'Model C utility classification is unavailable for this demo (re-extract with the latest pipeline).'
    );
    return `
      <div class="match-model-c match-model-c--empty" data-match-model-c data-model-c-unavailable="1" dir="${isFa ? 'rtl' : 'ltr'}">
        <div class="match-model-c__head">
          <strong class="text-xs">${esc(title)}</strong>
          <span class="text-xs text-muted">${esc(emptyText)}</span>
        </div>
      </div>
    `;
  }

  const total = summary.totalEvaluated;
  const scored = summary.scoredCount;
  const avgLabel = trFlash(locale, 'utilityModelC.avgScoreLabel', null, isFa ? 'میانگین امتیاز یوتیلیتی' : 'Avg Utility Score');
  const scoredText = trFlash(
    locale,
    'utilityModelC.scoredRatio',
    {
      scored: isFa ? toPersianDigits(String(scored)) : String(scored),
      total: isFa ? toPersianDigits(String(total)) : String(total),
    },
    isFa ? `${toPersianDigits(String(scored))} از ${toPersianDigits(String(total))} پرتاب امتیازدار` : `${scored} / ${total} scored throws`
  );
  const avgValueText =
    summary.avgUtilityScore !== null && Number.isFinite(summary.avgUtilityScore)
      ? `${locNum(summary.avgUtilityScore, 1, locale)} / ${isFa ? toPersianDigits('100') : '100'}`
      : '—';
  const noScoreHint =
    summary.avgUtilityScore === null
      ? trFlash(locale, 'utilityModelC.noScoreNote', null, isFa ? 'بدون امتیاز عددی (شواهد کافی ثبت نشده است)' : 'No numeric score (insufficient evidence)')
      : '';

  const tierHints = {
    direct_impact: trFlash(
      locale,
      'utilityModelC.tierHint_direct_impact',
      null,
      isFa ? 'آسیب معنادار، کورشدن مؤثر دشمن، کیل/اسیست فلش یا شکستن اسموک' : 'Significant damage, full enemy blind, flash kill/assist, or HE smoke break'
    ),
    tactical_denial: trFlash(
      locale,
      'utilityModelC.tierHint_tactical_denial',
      null,
      isFa ? 'بستن گلوگاه یا خط دید، تأخیر راش، توقف یا عقب‌نشینی حریف' : 'Blocked choke or sightline, delayed push, halted or forced enemy retreat'
    ),
    neutral_insufficient: trFlash(
      locale,
      'utilityModelC.tierHint_neutral_insufficient',
      null,
      isFa ? 'شواهد پوزیشنی ناکافی یا پرتاب پیشگیرانه بدون امتیاز عددی' : 'Insufficient positional evidence or preventive throw with null score'
    ),
    wasted_failed: trFlash(
      locale,
      'utilityModelC.tierHint_wasted_failed',
      null,
      isFa ? 'انفجار در هوا، فلش هم‌تیمی/خودی یا پرتاب در ناحیهٔ خالی' : 'Popped mid-air, team/self flash only, or thrown into an empty area'
    ),
  };

  const segmentsHtml = UTILITY_MODEL_C_TIERS.map((tier) => {
    const count = summary.tierCounts[tier] || 0;
    if (count <= 0) return '';
    const pct = (count / total) * 100;
    const lbl = formatUtilityModelCTier(tier, locale, t);
    return `<span class="match-model-c__seg is-tier-${esc(tier)}" style="width:${pct.toFixed(1)}%" title="${esc(`${lbl}: ${count} (${pct.toFixed(0)}%)`)}"></span>`;
  }).join('');

  const cardsHtml = UTILITY_MODEL_C_TIERS.map((tier) => {
    const count = summary.tierCounts[tier] || 0;
    const pct = total > 0 ? Math.round((count / total) * 100) : 0;
    const lbl = formatUtilityModelCTier(tier, locale, t);
    const hint = tierHints[tier] || '';
    const pctText = isFa ? `${toPersianDigits(String(pct))}٪` : `${pct}%`;
    return `
      <div class="match-model-c__tile is-tier-${esc(tier)}" data-model-c-tier="${esc(tier)}" title="${esc(hint)}">
        <span class="match-model-c__tile-label">
          <i class="match-model-c__dot is-tier-${esc(tier)}" aria-hidden="true"></i>
          ${esc(lbl)}
        </span>
        <b class="match-model-c__tile-value num">${esc(isFa ? toPersianDigits(String(count)) : String(count))}</b>
        <span class="match-model-c__tile-sub">${esc(pctText)}</span>
      </div>
    `;
  }).join('');

  return `
    <div class="match-model-c" data-match-model-c dir="${isFa ? 'rtl' : 'ltr'}">
      <div class="match-model-c__head">
        <div>
          <strong class="text-xs">${esc(title)}</strong>
          <div class="text-xs text-muted">${esc(scoredText)}${noScoreHint ? ` · ${esc(noScoreHint)}` : ''}</div>
        </div>
        <div class="match-model-c__avg" title="${esc(avgLabel)}">
          <span class="text-xs text-muted">${esc(avgLabel)}</span>
          <b class="num dir-ltr">${esc(avgValueText)}</b>
        </div>
      </div>
      <div class="match-model-c__bar" role="presentation">${segmentsHtml}</div>
      <div class="match-model-c__grid">${cardsHtml}</div>
    </div>
  `;
}

export { formatUtilityModelCReasonTag };

/**
 * Renders the "Aim Mechanics & Hitbox" section for Match Detail views.
 * Strictly honors Zero-Hallucination null-safety for legacy and scoreboard-only matches.
 */
export function renderAimMechanicsSectionHtml(
  metrics = {},
  {
    locale = getLocale(),
    hasDemo = false,
    hasOverview = false,
    demoLoading = false,
    driveConnected = true,
  } = {}
) {
  const isFa = locale === 'fa';
  const title = trAim(locale, 'aimMechanics.title', null, isFa ? 'مکانیک تیراندازی و Hitbox' : 'Aim Mechanics & Hitbox');
  const subtitle = trAim(
    locale,
    'aimMechanics.subtitle',
    null,
    isFa
      ? 'دقت پیش‌نشانه، زمان واکنش (TTD)، توقف پیش از شلیک، کنترل اسپری و محل اصابت گلوله'
      : 'Crosshair placement, time to damage, counter-strafing, spray control, and bullet hitbox breakdown'
  );

  if (demoLoading && !hasOverview) {
    return `
      <section class="card stack stack--sm match-aim-card" data-aim-state="loading" aria-busy="true" aria-label="${esc(title)}">
        <div class="match-aim-head">
          <div>
            <h2 class="text-sm">${esc(title)}</h2>
            <p class="text-xs text-muted">${esc(isFa ? 'در حال بارگذاری جزئیات مکانیکی دمو...' : 'Loading demo aim telemetry...')}</p>
          </div>
        </div>
        <div class="skeleton" style="height:120px;width:100%"></div>
        <div class="skeleton" style="height:240px;width:100%"></div>
      </section>`;
  }

  if (!hasDemo && !hasOverview) {
    return `
      <section class="card stack stack--sm match-aim-card" data-aim-state="scoreboard-only" aria-label="${esc(title)}">
        <div class="match-aim-head">
          <div>
            <h2 class="text-sm">${esc(title)}</h2>
            <p class="text-xs text-muted">${esc(subtitle)}</p>
          </div>
        </div>
        <div class="match-aim-legacy-note">
          <div class="match-aim-legacy-note__body">
            <strong>${esc(isFa ? 'این مسابقه فقط به‌صورت اسکوربورد ثبت شده است' : 'Scoreboard-only match')}</strong>
            <p class="text-xs text-secondary">${esc(
              isFa
                ? 'محاسبهٔ متریک‌های مکانیکی ایم (TTD، Counter-Strafe، Crosshair Placement، Spray) و نمای بدن Hitbox نیازمند فایل دمو (.dem) است.'
                : 'Aim Rating, TTD, Counter-Strafe%, Crosshair Placement, Spray Control, and interactive Hitbox analytics require a parsed .dem replay.'
            )}</p>
          </div>
          <a class="btn btn--outline btn--sm" href="/upload" data-nav-link>${esc(isFa ? 'آپلود دمو' : 'Upload Demo')}</a>
        </div>
      </section>`;
  }

  if (hasDemo && !hasOverview && !driveConnected) {
    return `
      <section class="card stack stack--sm match-aim-card" data-aim-state="drive-disconnected" aria-label="${esc(title)}">
        <div class="match-aim-head">
          <div>
            <h2 class="text-sm">${esc(title)}</h2>
            <p class="text-xs text-muted">${esc(subtitle)}</p>
          </div>
        </div>
        <div class="match-aim-legacy-note">
          <div class="match-aim-legacy-note__body">
            <strong>${esc(isFa ? 'برای مشاهدهٔ مکانیک تیراندازی و Hitbox درایو را وصل کنید' : 'Connect Google Drive to view Aim Mechanics & Hitbox')}</strong>
            <p class="text-xs text-secondary">${esc(
              isFa
                ? 'فایل خلاصهٔ دمو در پوشهٔ شخصی CS2 Data ذخیره شده است و پس از اتصال نمایش داده می‌شود.'
                : 'Your parsed demo overview sits inside your personal CS2 Data Drive folder.'
            )}</p>
          </div>
          <button type="button" class="btn btn--primary btn--sm" data-matches-action="connect-drive">${esc(isFa ? 'اتصال Drive' : 'Connect Drive')}</button>
        </div>
      </section>`;
  }

  const am = metrics?.aimMechanics || null;
  const hg = metrics?.hitgroupBreakdown || am?.hitgroups || null;

  const hasAnyAimValue = Boolean(
    am &&
      (am.aim_rating !== null ||
        am.time_to_damage_ms !== null ||
        am.counter_strafe_pct !== null ||
        am.crosshair_placement_deg !== null ||
        am.spray_control_score !== null ||
        am.first_shot_accuracy_pct !== null ||
        am.spotted_accuracy_pct !== null)
  );
  const hitboxMarkup = renderHitboxSvgHtml(hg, { locale, showHeader: true, aimMechanics: am });
  const hasHitboxData = hitboxMarkup.includes('data-hitbox-available="1"');

  if (!hasAnyAimValue && !hasHitboxData) {
    return `
      <section class="card stack stack--md match-aim-card" data-aim-state="legacy-unavailable" aria-label="${esc(title)}">
        <div class="match-aim-head">
          <div>
            <h2 class="text-sm">${esc(title)}</h2>
            <p class="text-xs text-muted">${esc(subtitle)}</p>
          </div>
        </div>
        <div class="match-aim-legacy-note">
          <div class="match-aim-legacy-note__body">
            <strong>${esc(isFa ? 'متریک‌های مکانیکی برای این دمو ثبت نشده است' : 'Legacy demo — mechanical telemetry unavailable')}</strong>
            <p class="text-xs text-secondary">${esc(
              isFa
                ? 'این دمو پیش از افزودن استخراجگر مکانیکی نسخهٔ ۴ پردازش شده است و فاقد داده‌های تیک سرعت و محل اصابت است. این آمار برای دموهای جدید به‌صورت خودکار ثبت می‌شود.'
                : 'This match was parsed before tick-level aim mechanics were tracked, so sample-insufficient fields are kept blank rather than estimated. Newly uploaded demos include full Aim & Hitbox analytics.'
            )}</p>
          </div>
        </div>
        ${hitboxMarkup}
      </section>`;
  }

  const rating = am?.aim_rating ?? null;
  const tier = getAimRatingTier(rating, isFa);
  const ratingPctWidth = rating === null ? 0 : Math.max(0, Math.min(100, Number(rating)));

  const fmtSampleDuels = (n) =>
    n != null && n > 0
      ? (isFa ? `بر اساس ${locDigits(n, locale)} دوئل` : `Across ${n} duels`)
      : (isFa ? 'دادهٔ کافی ثبت نشده' : 'Insufficient duel sample');

  const resolveTtdConfidenceBadge = () => {
    const level = ['high', 'medium', 'low', 'unavailable'].includes(String(am?.ttd_confidence || '').toLowerCase())
      ? String(am.ttd_confidence).toLowerCase()
      : null;
    if (!level) return null;
    const capLevel = level.charAt(0).toUpperCase() + level.slice(1);
    const labelMap = {
      high: isFa ? 'اطمینان: بالا' : 'Confidence: High',
      medium: isFa ? 'اطمینان: متوسط' : 'Confidence: Medium',
      low: isFa ? 'اطمینان: کم' : 'Confidence: Low',
      unavailable: isFa ? 'اطمینان: ناموجود' : 'Confidence: Unavailable',
    };
    const tipMap = {
      high: isFa
        ? 'دادهٔ رسمی خط دید (spotted_by) در اکثریت دوئل‌ها موجود است و زمان واکنش دقت بالایی دارد.'
        : 'Official engine visibility (spotted_by) covered most duels for high-precision TTD.',
      medium: isFa
        ? 'محاسبه‌شده با فیلتر هندسی بدون spotted_by (حذف اسموک، وال‌بنگ، فلش و اختلاف طبقه) روی حداقل ۸ دوئل تمیز.'
        : 'Occlusion-filtered geometry fallback (excluding smoke, wallbang, blind, and vertical floor splits) across 8+ clean duels.',
      low: isFa
        ? 'نمونهٔ محدود (۵ تا ۷ دوئل تمیز بدون دادهٔ رسمی خط دید) — با احتیاط تفسیر کنید.'
        : 'Limited clean sample (5–7 occlusion-filtered duels without spotted_by) — interpret with caution.',
      unavailable: isFa
        ? 'تعداد دوئل تمیز کمتر از ۵ بوده است؛ برای جلوگیری از خطا، عدد TTD ثبت نشده است.'
        : 'Fewer than 5 unoccluded duels recorded; TTD is kept blank instead of estimating.',
    };
    const label = trAim(locale, `aimMechanics.ttdConfidence${capLevel}`, null, labelMap[level]);
    let tooltip = trAim(locale, `aimMechanics.ttdConfidence${capLevel}Tip`, null, tipMap[level]);
    const bd = am?.ttd_source_breakdown && typeof am.ttd_source_breakdown === 'object' ? am.ttd_source_breakdown : null;
    if (bd) {
      const spottedN = locDigits(Number(bd.spotted_by || 0), locale);
      const geomN = locDigits(Number(bd.geometry_fallback || 0), locale);
      const filteredN = locDigits(
        Number(bd.filtered_smoke || 0) +
          Number(bd.filtered_wallbang || 0) +
          Number(bd.filtered_blind || 0) +
          Number(bd.filtered_z_band || 0),
        locale
      );
      const detail = trAim(
        locale,
        'aimMechanics.ttdBreakdownDetail',
        { spotted: spottedN, geom: geomN, filtered: filteredN },
        isFa
          ? `spotted_by: ${spottedN} · هندسی: ${geomN} · فیلترشده: ${filteredN}`
          : `spotted_by: ${spottedN} · geometry: ${geomN} · filtered: ${filteredN}`
      );
      tooltip = `${tooltip} (${detail})`;
    }
    return { level, label, tooltip };
  };

  const ttdConfBadge = resolveTtdConfidenceBadge();
  const ttfsVal = am?.time_to_first_shot_ms != null && Number.isFinite(Number(am.time_to_first_shot_ms))
    ? Number(am.time_to_first_shot_ms)
    : null;
  const ttfsSub = ttfsVal !== null
    ? trAim(
        locale,
        'aimMechanics.timeToFirstShotShort',
        { ms: locNum(ttfsVal, 0, locale) },
        isFa ? `اولین شلیک: ${locNum(ttfsVal, 0, locale)} ms` : `First shot: ${locNum(ttfsVal, 0, locale)} ms`
      )
    : '';

  const metricCards = [
    {
      key: 'aim_rating',
      label: isFa ? 'Aim Rating' : 'Aim Rating',
      val: rating === null ? '—' : locNum(rating, 1, locale),
      unit: rating === null ? '' : (isFa ? `/ ${toPersianDigits('100')}` : '/ 100'),
      sub: rating === null ? (isFa ? 'کمتر از ۳ شاخص معتبر' : 'Needs 3+ valid metrics') : tier.label,
      cls: tier.cls,
      isRating: true,
    },
    {
      key: 'time_to_damage_ms',
      label: isFa ? 'زمان تا آسیب (TTD)' : 'Time to Damage (TTD)',
      val: am?.time_to_damage_ms == null ? '—' : locNum(am.time_to_damage_ms, 0, locale),
      unit: am?.time_to_damage_ms == null ? '' : 'ms',
      sub:
        am?.time_to_damage_ms == null
          ? (ttdConfBadge?.level === 'unavailable'
              ? (isFa ? 'کمتر از ۵ دوئل تمیز بدون مانع' : '< 5 clean unoccluded duels')
              : (isFa ? 'نمونه دوئل ناکافی' : 'Insufficient duel sample'))
          : `${fmtSampleDuels(am.sample_ttd_duels ?? am.sample_duels)} · ${isFa ? 'کمتر بهتر' : 'Lower is faster'}`,
      secondarySub: ttfsSub,
      badge: ttdConfBadge,
      cls: '',
    },
    {
      key: 'counter_strafe_pct',
      label: isFa ? 'Counter-Strafe%' : 'Counter-Strafe%',
      val: am?.counter_strafe_pct == null ? '—' : locPct(am.counter_strafe_pct, 1, locale),
      unit: '',
      sub:
        am?.counter_strafe_pct == null
          ? (isFa ? 'حداقل ۱۵ شلیک معتبر لازم است' : 'Requires 15+ ballistic shots')
          : (am?.counter_strafe_shots > 0
              ? (isFa ? `از ${locDigits(am.counter_strafe_shots, locale)} شلیک بالستیک` : `Across ${am.counter_strafe_shots} ballistic shots`)
              : (isFa ? 'نسبت توقف دقیق هنگام شلیک' : 'Clean movement stops on fire')),
      cls: '',
    },
    {
      key: 'crosshair_placement_deg',
      label: isFa ? 'Crosshair Placement' : 'Crosshair Placement',
      val: am?.crosshair_placement_deg == null ? '—' : locNum(am.crosshair_placement_deg, 1, locale),
      unit: am?.crosshair_placement_deg == null ? '' : '°',
      sub:
        am?.crosshair_placement_deg == null
          ? (isFa ? 'نمونه زاویه ناکافی' : 'Insufficient angle sample')
          : `${fmtSampleDuels(am.crosshair_offset_samples > 0 ? am.crosshair_offset_samples : am.sample_duels)} · ${isFa ? 'زاویه کمتر بهتر' : 'Tighter angle is better'}`,
      cls: '',
    },
    {
      key: 'spray_control_score',
      label: isFa ? 'کنترل اسپری (Spray)' : 'Spray Control',
      val: am?.spray_control_score == null ? '—' : locNum(am.spray_control_score, 1, locale),
      unit: am?.spray_control_score == null ? '' : (isFa ? `/ ${toPersianDigits('100')}` : '/ 100'),
      sub:
        am?.spray_control_score == null
          ? (isFa ? 'حداقل ۳ رگبار پیوسته لازم است' : 'Requires 3+ spray bursts')
          : (am?.spray_bursts > 0
              ? (isFa ? `بر اساس ${locDigits(am.spray_bursts, locale)} رگبار (۴+ تیر)` : `Across ${am.spray_bursts} spray bursts`)
              : (isFa ? 'تداوم اصابت در رگبار' : 'Sustained burst hit consistency')),
      cls: '',
    },
    {
      key: 'first_shot_accuracy_pct',
      label: isFa ? 'دقت تیر اول (First-Shot Acc)' : 'First-Shot Acc',
      val: am?.first_shot_accuracy_pct == null ? '—' : locPct(am.first_shot_accuracy_pct, 1, locale),
      unit: '',
      sub:
        am?.first_shot_accuracy_pct == null
          ? (isFa ? 'نمونه تیر اول ناکافی' : 'Requires 8+ opening bursts')
          : (am?.first_shot_attempts > 0
              ? (isFa ? `از ${locDigits(am.first_shot_attempts, locale)} شروع دوئل` : `Across ${am.first_shot_attempts} opening shots`)
              : (isFa ? 'اصابت تیر نخست پس از مکث' : 'First-bullet hit rate')),
      cls: '',
    },
  ];

  const metaBits = [];
  if (am?.spotted_accuracy_pct != null) {
    metaBits.push(
      isFa
        ? `دقت روی هدف دیده‌شده: ${locPct(am.spotted_accuracy_pct, 1, locale)}`
        : `Spotted Accuracy: ${locPct(am.spotted_accuracy_pct, 1, locale)}`
    );
  }
  if (am?.sample_duels != null && am.sample_duels > 0) {
    metaBits.push(isFa ? `${locDigits(am.sample_duels, locale)} دوئل بررسی‌شده` : `${am.sample_duels} duels analyzed`);
  }

  return `
    <section class="card stack stack--md match-aim-card" data-aim-state="available" aria-label="${esc(title)}">
      <div class="match-aim-head">
        <div>
          <h2 class="text-sm">${esc(title)}</h2>
          <p class="text-xs text-muted">${esc(subtitle)}</p>
        </div>
        ${
          metaBits.length
            ? `<div class="meta-row num">${metaBits
                .map((b) => `<span>${esc(b)}</span>`)
                .join('<span aria-hidden="true">·</span>')}</div>`
            : ''
        }
      </div>

      <div class="match-aim-grid">
        ${metricCards
          .map(
            (card) => `
          <article class="match-aim-tile${card.isRating ? ' match-aim-tile--rating' : ''}${card.cls ? ` ${esc(card.cls)}` : ''}${card.val === '—' ? ' is-null' : ''}" data-aim-metric="${esc(card.key)}">
            <div class="match-aim-tile__head-row">
              <span class="match-aim-tile__label">${esc(card.label)}</span>
              <span class="cs2-swing__title-row">
                ${
                  card.badge
                    ? `<span class="match-aim-confidence match-aim-confidence--${esc(card.badge.level)}" data-ttd-confidence="${esc(card.badge.level)}" title="${esc(card.badge.tooltip)}" aria-label="${esc(card.badge.tooltip)}">${esc(card.badge.label)}</span>`
                    : ''
                }
                <button type="button" class="cs2-info-btn cs2-info-btn--sm" data-aim-info-btn="${esc(card.key)}" aria-label="${esc(isFa ? `توضیح ${card.label}` : `About ${card.label}`)}" title="${esc(isFa ? `توضیح ${card.label}` : `About ${card.label}`)}">i</button>
              </span>
            </div>
            <div class="match-aim-tile__val-row">
              <strong class="match-aim-tile__val num dir-ltr">${esc(card.val)}</strong>
              ${card.unit ? `<span class="match-aim-tile__unit num dir-ltr">${esc(card.unit)}</span>` : ''}
            </div>
            ${
              card.isRating
                ? `<div class="match-aim-rating-track" aria-hidden="true"><span class="match-aim-rating-fill" style="width:${esc(String(ratingPctWidth))}%"></span></div>`
                : ''
            }
            ${
              card.secondarySub
                ? `<span class="match-aim-tile__secondary num" data-aim-ttfs>${esc(card.secondarySub)}</span>`
                : ''
            }
            <span class="match-aim-tile__sub">${esc(card.sub)}</span>
          </article>`
          )
          .join('')}
      </div>

      ${hitboxMarkup}
    </section>`;
}

function formatSignedPctDelta(val, locale) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) {
    return { text: '—', cls: 'is-muted' };
  }
  const n = Number(val);
  const absStr = locNum(Math.abs(n), 1, locale);
  const pct = locale === 'fa' ? `${absStr}٪` : `${absStr}%`;
  if (n > 0.05) return { text: `+${pct}`, cls: 'is-pos' };
  if (n < -0.05) return { text: `-${pct}`, cls: 'is-neg' };
  return { text: locale === 'fa' ? `۰.۰٪` : '0.0%', cls: 'is-flat' };
}

export function renderFrequentTeammatesSectionHtml(tmState = null, locale = getLocale()) {
  const isFa = locale === 'fa';
  const state = tmState && typeof tmState === 'object' ? tmState : {};
  const status = String(state.status || 'idle');
  const minGames = Number(state.minGames) === 3 ? 3 : 2;
  const sortKey = String(state.sort || 'games');
  const matrix = state.matrix && typeof state.matrix === 'object' ? state.matrix : null;
  const rawList = Array.isArray(matrix?.teammates) ? matrix.teammates : [];
  const filteredByMin = rawList.filter((t) => Number(t?.games_together || 0) >= minGames);
  const sorted = sortFrequentTeammates(filteredByMin, sortKey);
  const progress = state.progress && typeof state.progress === 'object' ? state.progress : { done: 0, total: 0 };
  const scanned = Number(matrix?.scannedMatches || 0);
  const deepMatches = Number(matrix?.deepMatches || 0);
  const overallWr = matrix?.overallWinRatePct;

  const title = trTeammates(locale, 'title', null, isFa ? 'هم‌تیمی‌های مکرر و هم‌افزایی' : 'Frequent Teammates & Synergy');
  const subtitle = trTeammates(
    locale,
    'subtitle',
    null,
    isFa
      ? 'محاسبهٔ کاملاً شخصی روی اسکوربورد و رویدادهای دموهای CS2 Data شما (خود شما و حریف‌ها حذف می‌شوند).'
      : 'Computed purely on your personal CS2 Data demos (self and opponents excluded).'
  );

  const toolbarHtml = `
    <div class="tm-toolbar">
      <div class="tm-seg" role="group" aria-label="${esc(trTeammates(locale, 'minGamesAria', null, isFa ? 'حداقل بازی مشترک' : 'Minimum shared games'))}">
        <button type="button" class="tm-seg__btn${minGames === 2 ? ' is-active' : ''}" data-teammates-min-games="2" aria-pressed="${minGames === 2 ? 'true' : 'false'}">${esc(trTeammates(locale, 'min2', null, isFa ? '۲+ بازی' : '2+ games'))}</button>
        <button type="button" class="tm-seg__btn${minGames === 3 ? ' is-active' : ''}" data-teammates-min-games="3" aria-pressed="${minGames === 3 ? 'true' : 'false'}">${esc(trTeammates(locale, 'min3', null, isFa ? '۳+ بازی' : '3+ games'))}</button>
      </div>
      <div class="tm-toolbar__actions">
        <select class="select" data-teammates-sort aria-label="${esc(trTeammates(locale, 'sortAria', null, isFa ? 'مرتب‌سازی هم‌تیمی‌ها' : 'Sort teammates'))}">
          <option value="games"${sortKey === 'games' ? ' selected' : ''}>${esc(trTeammates(locale, 'sortGames', null, isFa ? 'بیشترین بازی مشترک' : 'Most Games Together'))}</option>
          <option value="winrate"${sortKey === 'winrate' ? ' selected' : ''}>${esc(trTeammates(locale, 'sortWinrate', null, isFa ? 'بالاترین نرخ برد' : 'Highest Win Rate'))}</option>
          <option value="delta"${sortKey === 'delta' ? ' selected' : ''}>${esc(trTeammates(locale, 'sortDelta', null, isFa ? 'بهترین دلتای برد' : 'Best Win-Rate Delta'))}</option>
          <option value="adr"${sortKey === 'adr' ? ' selected' : ''}>${esc(trTeammates(locale, 'sortAdr', null, isFa ? 'بالاترین ADR' : 'Highest Avg ADR'))}</option>
          <option value="trades"${sortKey === 'trades' ? ' selected' : ''}>${esc(trTeammates(locale, 'sortTrades', null, isFa ? 'بهترین نرخ ترید' : 'Best Trade Rate'))}</option>
        </select>
        <button type="button" class="btn btn--outline btn--sm" data-teammates-action="scan"${status === 'loading' ? ' disabled' : ''}>${esc(status === 'loading' ? trTeammates(locale, 'scanningBtn', null, isFa ? 'در حال بررسی…' : 'Scanning…') : trTeammates(locale, 'scanBtn', null, isFa ? 'به‌روزرسانی از Drive' : 'Scan Demos'))}</button>
        ${sorted.length ? `<button type="button" class="btn btn--primary btn--sm" data-teammates-action="ask-coach">${esc(trTeammates(locale, 'askCoachBtn', null, isFa ? 'تحلیل با مربی' : 'Ask Coach'))}</button>` : ''}
      </div>
    </div>`;

  const headHtml = `
    <div class="tm-head">
      <div>
        <h2 class="tm-head__title">${esc(title)}</h2>
        <p class="tm-head__sub">${esc(subtitle)}</p>
      </div>
      ${
        status === 'ready'
          ? `<div class="tm-meta num">
              <span>${esc(trTeammates(locale, 'metaScanned', { count: locDigits(scanned, locale) }, isFa ? `${locDigits(scanned, locale)} دمو بررسی‌شده` : `${scanned} demos scanned`))}</span>
              <span aria-hidden="true">·</span>
              <span>${esc(trTeammates(locale, 'metaDeep', { count: locDigits(deepMatches, locale) }, isFa ? `${locDigits(deepMatches, locale)} با رویداد deep` : `${deepMatches} with deep events`))}</span>
              ${overallWr !== null && overallWr !== undefined ? `<span aria-hidden="true">·</span><span>${esc(trTeammates(locale, 'metaOverallWr', { val: locPct(overallWr, 1, locale) }, isFa ? `نرخ برد کل: ${locPct(overallWr, 1, locale)}` : `Overall WR: ${locPct(overallWr, 1, locale)}`))}</span>` : ''}
            </div>`
          : ''
      }
    </div>`;

  if (status === 'loading') {
    const doneStr = locDigits(progress.done || 0, locale);
    const totalStr = locDigits(progress.total || 0, locale);
    return `
      <section class="tm-section" data-teammates-state="loading" aria-busy="true" dir="${isFa ? 'rtl' : 'ltr'}">
        ${headHtml}
        ${toolbarHtml}
        <p class="tm-progress num">${esc(
          progress.total > 0
            ? trTeammates(locale, 'progressReading', { done: doneStr, total: totalStr }, isFa ? `در حال خواندن دموها: ${doneStr} از ${totalStr}…` : `Reading demo scoreboards & events: ${doneStr} of ${totalStr}…`)
            : trTeammates(locale, 'progressPreparing', null, isFa ? 'در حال آماده‌سازی بررسی هم‌تیمی‌ها…' : 'Preparing teammate scan…')
        )}</p>
        <div class="tm-skeleton">
          <div class="skeleton" style="height:40px;width:100%"></div>
          <div class="skeleton" style="height:40px;width:100%"></div>
          <div class="skeleton" style="height:40px;width:100%"></div>
        </div>
      </section>`;
  }

  if (status === 'drive_disconnected') {
    return `
      <section class="tm-section" data-teammates-state="drive_disconnected" dir="${isFa ? 'rtl' : 'ltr'}">
        ${headHtml}
        ${renderEmptyState({
          title: trTeammates(locale, 'driveTitle', null, isFa ? 'برای ساخت ماتریس هم‌تیمی‌ها Google Drive را وصل کنید' : 'Connect Google Drive to build your teammates matrix'),
          description: trTeammates(
            locale,
            'driveDesc',
            null,
            isFa
              ? 'اطلاعات اسکوربورد و رویدادهای ترید/فلش داخل پوشهٔ شخصی CS2 Data شما نگهداری می‌شود و فقط در حافظهٔ موقت خوانده می‌شود.'
              : 'Scoreboards and trade/flash telemetry live in your personal CS2 Data Drive folder and are processed strictly in RAM.'
          ),
          ctaLabel: trTeammates(locale, 'connectDrive', null, isFa ? 'اتصال Drive' : 'Connect Drive'),
          ctaAction: 'connect-drive',
        })}
      </section>`;
  }

  if (status === 'no_demos') {
    return `
      <section class="tm-section" data-teammates-state="no_demos" dir="${isFa ? 'rtl' : 'ltr'}">
        ${headHtml}
        ${renderEmptyState({
          title: trTeammates(locale, 'noDemosTitle', null, isFa ? 'هنوز دموی پردازش‌شده‌ای برای مقایسه وجود ندارد' : 'No parsed demos available yet'),
          description: trTeammates(
            locale,
            'noDemosDesc',
            null,
            isFa
              ? 'برای تشخیص هم‌تیمی‌های مشترک، حداقل ۲ فایل دمو (.dem یا .dem.bz2) آپلود یا همگام‌سازی کنید.'
              : 'Upload or sync at least 2 parsed demos to identify recurring teammates and synergy metrics.'
          ),
          ctaLabel: trTeammates(locale, 'uploadDemo', null, isFa ? 'آپلود دمو' : 'Upload Demo'),
          ctaHref: '/upload',
        })}
      </section>`;
  }

  if (status === 'error') {
    return `
      <section class="tm-section" data-teammates-state="error" dir="${isFa ? 'rtl' : 'ltr'}">
        ${headHtml}
        ${toolbarHtml}
        ${renderEmptyState({
          title: trTeammates(locale, 'errorTitle', null, isFa ? 'خواندن هم‌تیمی‌ها کامل نشد' : 'Could not scan teammates right now'),
          description: state.message
            ? String(state.message)
            : trTeammates(locale, 'errorDesc', null, isFa ? 'اتصال Google Drive را بررسی کنید و دوباره امتحان کنید.' : 'Check your Google Drive connection and try scanning again.'),
          ctaLabel: trTeammates(locale, 'retryBtn', null, isFa ? 'تلاش مجدد' : 'Retry Scan'),
          ctaAction: 'teammates-scan',
        })}
      </section>`;
  }

  if (status === 'idle') {
    return `
      <section class="tm-section" data-teammates-state="idle" dir="${isFa ? 'rtl' : 'ltr'}">
        ${headHtml}
        ${toolbarHtml}
        ${renderEmptyState({
          title: trTeammates(locale, 'idleTitle', null, isFa ? 'آمادهٔ بررسی هم‌تیمی‌های مشترک شما' : 'Ready to analyze your recurring teammates'),
          description: trTeammates(
            locale,
            'idleDesc',
            null,
            isFa
              ? 'با یک کلیک، اسکوربورد و رویدادهای دموهای شخصی شما خوانده می‌شود تا نرخ برد مشترک، دلتای برد، ترید متقابل و هم‌تیمی‌فلش نمایش داده شود.'
              : 'Run a quick RAM-only scan across your personal demos to compare shared win rates, ADR/K/D, mutual trades, and team flashes.'
          ),
          ctaLabel: trTeammates(locale, 'idleCta', null, isFa ? 'شروع بررسی هم‌تیمی‌ها' : 'Scan Teammates'),
          ctaAction: 'teammates-scan',
        })}
      </section>`;
  }

  if (!sorted.length) {
    return `
      <section class="tm-section" data-teammates-state="empty" dir="${isFa ? 'rtl' : 'ltr'}">
        ${headHtml}
        ${toolbarHtml}
        ${renderEmptyState({
          title: trTeammates(
            locale,
            'emptyTitle',
            { min: locDigits(minGames, locale) },
            isFa
              ? `هم‌تیمی با حداقل ${locDigits(minGames, locale)} بازی مشترک پیدا نشد`
              : `No teammates with ${minGames}+ shared demos found`
          ),
          description:
            minGames > 2
              ? trTeammates(locale, 'emptyDescLower', null, isFa ? 'حداقل بازی مشترک را به ۲+ تغییر دهید یا دموهای بیشتری اضافه کنید.' : 'Lower the filter to 2+ games or add more parsed demos.')
              : trTeammates(locale, 'emptyDescUpload', null, isFa ? 'با آپلود دموهای بیشتر از بازی‌های مشترک، جدول هم‌تیمی‌های مکرر پر می‌شود.' : 'Upload more parsed demos played with the same teammates to populate this matrix.'),
          ctaLabel: minGames > 2 ? trTeammates(locale, 'showMin2', null, isFa ? 'نمایش ۲+ بازی' : 'Show 2+ games') : trTeammates(locale, 'uploadDemo', null, isFa ? 'آپلود دمو' : 'Upload Demo'),
          ...(minGames > 2 ? { ctaAction: 'teammates-min-2' } : { ctaHref: '/upload' }),
        })}
      </section>`;
  }

  const fmtTradeCell = (tm) => {
    if (tm.deep_games_together <= 0 || tm.trades_for_you === null) {
      return `<span class="tm-null">—</span>`;
    }
    const forYou = locDigits(tm.trades_for_you, locale);
    const byYou = locDigits(tm.trades_by_you ?? 0, locale);
    const rate = tm.trade_rate_for_you_pct !== null ? locPct(tm.trade_rate_for_you_pct, 0, locale) : '—';
    return `<div class="tm-cell-stack num">
      <strong>${esc(`${forYou} / ${byYou}`)}</strong>
      <span class="tm-cell-sub">${esc(trTeammates(locale, 'tradedYou', { rate }, isFa ? `ترید برای شما: ${rate}` : `Traded you: ${rate}`))}</span>
    </div>`;
  };

  const fmtFlashCell = (tm) => {
    if (tm.deep_games_together <= 0 || tm.teammate_flashes_against_you === null) {
      return `<span class="tm-null">—</span>`;
    }
    const cnt = locDigits(tm.teammate_flashes_against_you, locale);
    const dur = tm.teammate_flash_duration_sec !== null ? `${locNum(tm.teammate_flash_duration_sec, 1, locale)}s` : '0.0s';
    const warn = Number(tm.teammate_flashes_against_you) >= 3 || Number(tm.teammate_flash_duration_sec) >= 4;
    return `<div class="tm-cell-stack num${warn ? ' is-warn' : ''}">
      <strong>${esc(cnt)}</strong>
      <span class="tm-cell-sub dir-ltr">${esc(dur)}</span>
    </div>`;
  };

  const playerFallback = trTeammates(locale, 'playerFallback', null, isFa ? 'بازیکن' : 'Player');
  const vsWithoutLabel = trTeammates(locale, 'vsWithout', null, isFa ? 'بدون او' : 'vs without');

  const desktopRows = sorted
    .map((tm) => {
      const delta = formatSignedPctDelta(tm.solo_win_rate_delta, locale);
      const recordVars = {
        w: locDigits(tm.wins_together, locale),
        l: locDigits(tm.losses_together, locale),
        t: locDigits(tm.ties_together, locale),
      };
      const recordStr = tm.ties_together > 0
        ? trTeammates(locale, 'recordWLT', recordVars, isFa ? `${recordVars.w} برد / ${recordVars.l} باخت / ${recordVars.t} تساوی` : `${tm.wins_together}W · ${tm.losses_together}L · ${tm.ties_together}T`)
        : trTeammates(locale, 'recordWL', recordVars, isFa ? `${recordVars.w} برد / ${recordVars.l} باخت` : `${tm.wins_together}W · ${tm.losses_together}L`);
      const idTail = tm.steamId64 ? `…${String(tm.steamId64).slice(-4)}` : '';
      const mateAdr = tm.avg_adr_together !== null ? locNum(tm.avg_adr_together, 1, locale) : '—';
      const mateKd = tm.avg_kd_together !== null ? locNum(tm.avg_kd_together, 2, locale) : '—';
      const yourAdr = tm.your_avg_adr_together !== null ? locNum(tm.your_avg_adr_together, 1, locale) : '—';
      const yourKd = tm.your_avg_kd_together !== null ? locNum(tm.your_avg_kd_together, 2, locale) : '—';
      return `
        <tr class="tm-row" data-teammate-key="${esc(tm.key || '')}">
          <td>
            <div class="tm-name-cell">
              <strong class="tm-name dir-auto">${esc(tm.name || playerFallback)}</strong>
              ${idTail ? `<span class="tm-id num dir-ltr">${esc(idTail)}</span>` : ''}
            </div>
          </td>
          <td class="col-num">
            <div class="tm-cell-stack num">
              <strong>${esc(locDigits(tm.games_together, locale))}</strong>
              <span class="tm-cell-sub">${esc(recordStr)}</span>
            </div>
          </td>
          <td class="col-num">
            <div class="tm-cell-stack num">
              <strong>${esc(tm.win_rate_together_pct !== null ? locPct(tm.win_rate_together_pct, 1, locale) : '—')}</strong>
              <span class="tm-delta ${delta.cls} dir-ltr">${esc(delta.text)} ${esc(vsWithoutLabel)}</span>
            </div>
          </td>
          <td class="col-num">
            <div class="tm-cell-stack num">
              <strong>${esc(mateAdr)} <span class="tm-sep">/</span> ${esc(mateKd)}</strong>
              <span class="tm-cell-sub">${esc(trTeammates(locale, 'youPrefix', { adr: yourAdr, kd: yourKd }, isFa ? `شما: ${yourAdr} / ${yourKd}` : `You: ${yourAdr} / ${yourKd}`))}</span>
            </div>
          </td>
          <td class="col-num">${fmtTradeCell(tm)}</td>
          <td class="col-num">${fmtFlashCell(tm)}</td>
        </tr>`;
    })
    .join('');

  const mobileCards = sorted
    .map((tm) => {
      const delta = formatSignedPctDelta(tm.solo_win_rate_delta, locale);
      const mateAdr = tm.avg_adr_together !== null ? locNum(tm.avg_adr_together, 1, locale) : '—';
      const mateKd = tm.avg_kd_together !== null ? locNum(tm.avg_kd_together, 2, locale) : '—';
      const tradeVal =
        tm.deep_games_together > 0 && tm.trades_for_you !== null
          ? `${locDigits(tm.trades_for_you, locale)}/${locDigits(tm.trades_by_you ?? 0, locale)}`
          : '—';
      const flashVal =
        tm.deep_games_together > 0 && tm.teammate_flashes_against_you !== null
          ? `${locDigits(tm.teammate_flashes_against_you, locale)} (${tm.teammate_flash_duration_sec !== null ? `${locNum(tm.teammate_flash_duration_sec, 1, locale)}s` : '0.0s'})`
          : '—';
      return `
        <article class="tm-card" data-teammate-key="${esc(tm.key || '')}">
          <div class="tm-card__top">
            <strong class="tm-name dir-auto">${esc(tm.name || playerFallback)}</strong>
            <span class="tm-card__games num">${esc(trTeammates(locale, 'mobileGames', { count: locDigits(tm.games_together, locale) }, isFa ? `${locDigits(tm.games_together, locale)} بازی` : `${tm.games_together} games`))}</span>
          </div>
          <div class="tm-card__grid num">
            <div>
              <span>${esc(trTeammates(locale, 'mobileWinDelta', null, isFa ? 'نرخ برد / دلتا' : 'Win Rate / Delta'))}</span>
              <strong>${esc(tm.win_rate_together_pct !== null ? locPct(tm.win_rate_together_pct, 1, locale) : '—')} · <span class="tm-delta ${delta.cls} dir-ltr">${esc(delta.text)}</span></strong>
            </div>
            <div>
              <span>${esc(trTeammates(locale, 'mobileTheirAdrKd', null, isFa ? 'ADR / K/D او' : 'Their ADR / K/D'))}</span>
              <strong>${esc(mateAdr)} / ${esc(mateKd)}</strong>
            </div>
            <div>
              <span>${esc(trTeammates(locale, 'mobileTrades', null, isFa ? 'ترید (برای شما / شما)' : 'Trades (You / Them)'))}</span>
              <strong>${esc(tradeVal)}</strong>
            </div>
            <div>
              <span>${esc(trTeammates(locale, 'colFlashes', null, isFa ? 'هم‌تیمی‌فلش' : 'Team Flashes'))}</span>
              <strong class="dir-ltr">${esc(flashVal)}</strong>
            </div>
          </div>
        </article>`;
    })
    .join('');

  const deepNote =
    deepMatches < scanned
      ? `<p class="tm-footnote">${esc(
          trTeammates(
            locale,
            'deepFootnote',
            null,
            isFa
              ? 'در بازی‌هایی که فایل deep.json موجود نیست، ستون‌های ترید و هم‌تیمی‌فلش با «—» نمایش داده می‌شوند تا با صفر اشتباه نشوند.'
              : 'Matches without deep.json round events show “—” for trades and team flashes instead of zero.'
          )
        )}</p>`
      : '';

  return `
    <section class="tm-section" data-teammates-state="ready" dir="${isFa ? 'rtl' : 'ltr'}" aria-label="${esc(title)}">
      ${headHtml}
      ${toolbarHtml}
      <div class="tm-table-card">
        <div class="table-wrap">
          <table class="data-table tm-table">
            <thead>
              <tr>
                <th>${esc(trTeammates(locale, 'colTeammate', null, isFa ? 'هم‌تیمی' : 'Teammate'))}</th>
                <th class="col-num">${esc(trTeammates(locale, 'colGames', null, isFa ? 'بازی مشترک' : 'Games'))}</th>
                <th class="col-num">${esc(trTeammates(locale, 'colWinRate', null, isFa ? 'نرخ برد (دلتا)' : 'Win Rate (Delta)'))}</th>
                <th class="col-num">${esc(trTeammates(locale, 'colAdrKd', null, isFa ? 'ADR / K/D مشترک' : 'Avg ADR / K/D'))}</th>
                <th class="col-num">${esc(trTeammates(locale, 'colTrades', null, isFa ? 'ترید (برای شما / شما)' : 'Trades (For You / By You)'))}</th>
                <th class="col-num">${esc(trTeammates(locale, 'colFlashes', null, isFa ? 'هم‌تیمی‌فلش' : 'Team Flashes'))}</th>
              </tr>
            </thead>
            <tbody>${desktopRows}</tbody>
          </table>
        </div>
      </div>
      <div class="tm-mobile-list">${mobileCards}</div>
      ${deepNote}
    </section>`;
}

export function renderArchiveHtml(localState, locale = getLocale()) {
  const isFa = locale === 'fa';
  const matches = Array.isArray(localState.matches) ? localState.matches : [];
  const archiveView = localState.archiveView === 'teammates' || localState.archiveView === 'scouting'
    ? localState.archiveView
    : 'matches';
  const filters = localState.filters || { map: 'all', mode: 'all', query: '', sort: 'newest', onlyBanned: false };
  const lobbyHealth = localState.lobbyHealth && typeof localState.lobbyHealth === 'object' ? localState.lobbyHealth : null;
  const healthReady = lobbyHealth?.status === 'ready';
  const bannedMatchIds = Array.isArray(lobbyHealth?.bannedMatchIds) ? lobbyHealth.bannedMatchIds : [];
  const banByMatchId = lobbyHealth?.byMatchId && typeof lobbyHealth.byMatchId === 'object' ? lobbyHealth.byMatchId : {};
  const bannedMatchCount = bannedMatchIds.length;
  const filtered = filterAndSortMatches(matches, {
    ...filters,
    bannedMatchIds,
  });

  const renderMatchBanChip = (matchIdRaw) => {
    const info = banByMatchId[String(matchIdRaw || '').trim()];
    if (!info || !info.hasBan) return '';
    const parts = [];
    if (info.enemies > 0) parts.push(trHealthUi(locale, 'chipOpp', { count: locDigits(info.enemies, locale) }, isFa ? `${locDigits(info.enemies, locale)} حریف` : `${info.enemies} opp`));
    if (info.teammates > 0) parts.push(trHealthUi(locale, 'chipMate', { count: locDigits(info.teammates, locale) }, isFa ? `${locDigits(info.teammates, locale)} هم‌تیمی` : `${info.teammates} mate`));
    if (info.others > 0) parts.push(trHealthUi(locale, 'chipBan', { count: locDigits(info.others, locale) }, isFa ? `${locDigits(info.others, locale)} بن` : `${info.others} ban`));
    const label = parts.length ? parts.join(' · ') : (isFa ? 'بن' : 'BAN');
    const title = trHealthUi(locale, 'chipTitle', { label }, isFa ? `بازیکن دارای بن VAC/Game: ${label}` : `VAC/Game banned player(s): ${label}`);
    return `<span class="matches-ban-chip" title="${esc(title)}">${esc(trHealthUi(locale, 'chipPrefix', { label }, isFa ? `بن · ${label}` : `BAN · ${label}`))}</span>`;
  };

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

  const hasClubMatches = matches.some((m) => Boolean(m?.isClubMatch));
  const modes = [
    ['all', isFa ? 'همه' : 'All'],
    ['premier', 'Premier'],
    ['faceit', 'FACEIT'],
    ['competitive', isFa ? 'رقابتی' : 'Competitive'],
    ...(localState.showClubFilter || hasClubMatches ? [['club_5v5', t('personal.modeClub', {}, isFa ? 'کلاب 5v5' : '5v5 Club')]] : []),
  ];

  const renderClubBadge = (m) => (
    m?.isClubMatch
      ? `<span class="matches-club-badge" data-club-badge>${esc(t('personal.clubBadge', {}, isFa ? 'کلاب 5v5' : '5v5 Club'))}</span>`
      : ''
  );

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
      const adr = m.stats?.adr != null && m.stats?.adr !== '' && Number.isFinite(Number(m.stats.adr)) ? Number(m.stats.adr) : null;
      const hs = k > 0 && m.stats?.hs != null && m.stats?.hs !== '' && Number.isFinite(Number(m.stats.hs)) ? Number(m.stats.hs) : null;
      const kd = k / Math.max(1, d);
      const demo = hasDemoArchive(m);
      const customTitle = String(m.title || '').trim();
      const banChip = renderMatchBanChip(m.id);
      const clubBadge = renderClubBadge(m);
      return `
        <tr class="matches-row${banChip ? ' matches-row--flagged' : ''}${m?.isClubMatch ? ' matches-row--club' : ''}" data-match-href="/matches/${id}" tabindex="0" role="link">
          <td>
            <div class="matches-map-cell">
              <img class="matches-map-thumb" src="${esc(getMapThumbnailUrl(m.mapName))}" alt="" width="52" height="29" loading="lazy">
              <div class="matches-map-meta">
                ${
                  customTitle
                    ? `<a class="matches-map-name" href="/matches/${id}" data-nav-link>${esc(customTitle)}${clubBadge ? ` ${clubBadge}` : ''}</a>
                       <span class="matches-map-date"><span class="dir-ltr">${esc(mapLabel)}</span> · ${esc(m.date ? fmtDate(m.date) : '—')}${banChip ? ` ${banChip}` : ''}</span>`
                    : `<a class="matches-map-name" href="/matches/${id}" data-nav-link><span class="dir-ltr">${esc(mapLabel)}</span>${clubBadge ? ` ${clubBadge}` : ''}${banChip ? ` ${banChip}` : ''}</a>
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
      const adr = m.stats?.adr != null && m.stats?.adr !== '' && Number.isFinite(Number(m.stats.adr)) ? Number(m.stats.adr) : null;
      const hs = k > 0 && m.stats?.hs != null && m.stats?.hs !== '' && Number.isFinite(Number(m.stats.hs)) ? Number(m.stats.hs) : null;
      const kd = k / Math.max(1, d);
      const customTitle = String(m.title || '').trim();
      const banChip = renderMatchBanChip(m.id);
      const clubBadge = renderClubBadge(m);
      return `
        <a class="matches-mob-card${banChip ? ' matches-mob-card--flagged' : ''}${m?.isClubMatch ? ' matches-mob-card--club' : ''}" href="/matches/${id}" data-nav-link>
          <div class="matches-mob-card__top">
            <div class="matches-map-cell">
              <img class="matches-map-thumb" src="${esc(getMapThumbnailUrl(m.mapName))}" alt="" width="52" height="29" loading="lazy">
              <div class="matches-map-meta">
                <strong class="matches-map-name">${esc(customTitle || mapLabel)}${clubBadge ? ` ${clubBadge}` : ''}${banChip ? ` ${banChip}` : ''}</strong>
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
        title: filters.onlyBanned
          ? trHealthUi(locale, 'emptyFlaggedTitle', null, isFa ? 'بازی دارای بن با این فیلتر پیدا نشد' : 'No flagged matches found')
          : (isFa ? 'مسابقه‌ای با این فیلتر پیدا نشد' : 'No matches match these filters'),
        description: filters.onlyBanned && !healthReady
          ? trHealthUi(locale, 'emptyFlaggedNeedScan', null, isFa ? 'برای شناسایی بازی‌های دارای بن، ابتدا «بررسی سلامت مسابقات» را اجرا کنید.' : 'Run “Scan Lobby Health” first to detect matches with banned players.')
          : (isFa ? 'فیلتر مپ، مود یا عبارت جستجو را تغییر دهید.' : 'Try clearing your map, mode, or search filter.'),
        ctaLabel: isFa ? 'پاک‌کردن فیلترها' : 'Reset Filters',
        ctaAction: 'matches-reset-filters',
      });

  const bannedToggleLabel = healthReady
    ? trHealthUi(locale, 'filterOnlyCount', { count: locDigits(bannedMatchCount, locale) }, isFa ? `فقط دارای بن (${locDigits(bannedMatchCount, locale)})` : `Flagged Only (${bannedMatchCount})`)
    : trHealthUi(locale, 'filterOnlyLabel', null, isFa ? 'فقط بازی‌های دارای بن' : 'Flagged Only');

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

      <div id="matches-auto-sync-mount"></div>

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

      <div id="matches-lobby-health-mount"></div>

      <nav class="matches-view-tabs" role="tablist" aria-label="${esc(trTeammates(locale, 'viewTabsAria', null, isFa ? 'نمای صفحهٔ مسابقات' : 'Matches view'))}">
        <button type="button" role="tab" class="matches-view-tab${archiveView === 'matches' ? ' is-active' : ''}" data-archive-view="matches" aria-selected="${archiveView === 'matches' ? 'true' : 'false'}">${esc(trTeammates(locale, 'tabMatches', null, isFa ? 'آرشیو بازی‌ها' : 'Match Archive'))}</button>
        <button type="button" role="tab" class="matches-view-tab${archiveView === 'teammates' ? ' is-active' : ''}" data-archive-view="teammates" aria-selected="${archiveView === 'teammates' ? 'true' : 'false'}">${esc(trTeammates(locale, 'tabTeammates', null, isFa ? 'هم‌تیمی‌های مکرر' : 'Frequent Teammates'))}</button>
        <button type="button" role="tab" class="matches-view-tab${archiveView === 'scouting' ? ' is-active' : ''}" data-archive-view="scouting" aria-selected="${archiveView === 'scouting' ? 'true' : 'false'}">${esc((() => {
          if (getLocale() === locale) {
            const resolved = t('opponentScouting.tabScouting', {}, '');
            if (resolved && resolved !== 'opponentScouting.tabScouting') return resolved;
          }
          return isFa ? 'تحلیل حریفان' : 'Opponents';
        })())}</button>
      </nav>

      ${
        archiveView === 'teammates'
          ? renderFrequentTeammatesSectionHtml(localState.teammates, locale)
          : archiveView === 'scouting'
            ? renderPersonalOpponentScoutingHtml(localState.scouting, locale)
            : `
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
          <button type="button" class="btn ${filters.onlyBanned ? 'btn--primary' : 'btn--outline'} btn--sm matches-banned-toggle" data-filter-banned aria-pressed="${filters.onlyBanned ? 'true' : 'false'}">${esc(bannedToggleLabel)}</button>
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
      </div>`
      }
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
               <div class="match-kv"><span>Opening</span><b>${esc(sideData.opening_kills == null && sideData.opening_deaths == null ? '—' : fmtDigits(`${sideData.opening_kills ?? 0} / ${sideData.opening_deaths ?? 0}`))}</b></div>`
        }
      </div>
    </article>`;
}

/**
 * Renders explicit VAC Ban / Game Ban badge next to a demo scoreboard player name,
 * including days since last ban and distinct teammate vs opponent styling.
 */
export function renderPlayerBanBadgeHtml(banRecord, { relation = 'unknown', locale = getLocale() } = {}) {
  if (!banRecord || typeof banRecord !== 'object') return '';
  const vacCount = Math.max(0, Math.floor(Number(banRecord.numberOfVacBans) || 0));
  const gameCount = Math.max(0, Math.floor(Number(banRecord.numberOfGameBans) || 0));
  const hasVac = Boolean(banRecord.vacBanned || vacCount > 0);
  const hasGame = gameCount > 0;
  if (!hasVac && !hasGame) return '';

  const isFa = locale === 'fa';
  const daysRaw = Math.floor(Number(banRecord.daysSinceLastBan));
  const hasDays = Number.isFinite(daysRaw) && daysRaw >= 0;
  const relKey = relation === 'teammate' ? 'teammate' : relation === 'enemy' ? 'enemy' : relation === 'self' ? 'self' : 'unknown';
  const relLabel =
    relKey === 'teammate'
      ? trHealthUi(locale, 'relTeammate', null, isFa ? 'هم‌تیمی' : 'Teammate')
      : relKey === 'enemy'
        ? trHealthUi(locale, 'relOpponent', null, isFa ? 'حریف' : 'Opponent')
        : relKey === 'self'
          ? trHealthUi(locale, 'relSelf', null, isFa ? 'شما' : 'You')
          : '';

  const daysText = hasDays
    ? daysRaw === 0
      ? trHealthUi(locale, 'today', null, isFa ? 'امروز' : 'today')
      : trHealthUi(locale, 'daysAgo', { days: locDigits(daysRaw, locale) }, isFa ? `${locDigits(daysRaw, locale)} روز پیش` : `${daysRaw}d ago`)
    : '';

  const kindText = hasVac && hasGame ? 'VAC + Game Ban' : hasVac ? 'VAC Ban' : 'Game Ban';
  const kindCls = hasVac ? 'sb-ban-badge--vac' : 'sb-ban-badge--game';
  const relCls = relKey === 'teammate' ? 'is-teammate' : relKey === 'enemy' ? 'is-enemy' : relKey === 'self' ? 'is-self' : '';

  const tipParts = [kindText];
  if (relLabel) tipParts.push(relLabel);
  if (daysText) tipParts.push(trHealthUi(locale, 'lastBanTip', { when: daysText }, isFa ? `آخرین بن: ${daysText}` : `Last ban: ${daysText}`));
  if (vacCount > 1) tipParts.push(trHealthUi(locale, 'vacBansCount', { count: locDigits(vacCount, locale) }, isFa ? `${locDigits(vacCount, locale)} بن VAC` : `${vacCount} VAC bans`));
  if (gameCount > 1) tipParts.push(trHealthUi(locale, 'gameBansCount', { count: locDigits(gameCount, locale) }, isFa ? `${locDigits(gameCount, locale)} بن بازی` : `${gameCount} Game bans`));
  const titleAttr = tipParts.join(' · ');

  return `<span class="sb-ban-badge ${kindCls} ${relCls}" title="${esc(titleAttr)}" aria-label="${esc(titleAttr)}" data-ban-relation="${esc(relKey)}">
    <span class="sb-ban-badge__kind dir-ltr">${esc(kindText)}</span>
    ${daysText ? `<span class="sb-ban-badge__days">${esc(daysText)}</span>` : ''}
    ${relLabel ? `<span class="sb-ban-badge__rel">${esc(relLabel)}</span>` : ''}
  </span>`;
}

function renderScoreboardBanSummaryHtml(sortedSb = [], playerBans = null, locale = getLocale()) {
  if (!playerBans || typeof playerBans !== 'object') return '';
  const isFa = locale === 'fa';
  const status = String(playerBans.status || 'idle');
  if (status === 'loading') {
    return `<span class="sb-ban-status is-loading">${esc(trHealthUi(locale, 'checkingStatus', null, isFa ? 'در حال بررسی وضعیت بن‌ها...' : 'Checking ban status...'))}</span>`;
  }
  if (status === 'unavailable') {
    return `<span class="sb-ban-status is-muted">${esc(trHealthUi(locale, 'sbUnavailable', null, isFa ? 'بررسی بن در دسترس نیست (کلید Steam API تنظیم نشده)' : 'Ban check unavailable (Steam API key not configured)'))}</span>`;
  }
  if (status === 'error') {
    return `<span class="sb-ban-status is-muted">${esc(trHealthUi(locale, 'sbError', null, isFa ? 'دریافت وضعیت بن فعلاً ممکن نشد' : 'Could not fetch ban status'))}</span>`;
  }
  if (status !== 'ready') return '';

  const byId = playerBans.byId && typeof playerBans.byId === 'object' ? playerBans.byId : {};
  let teammateBans = 0;
  let enemyBans = 0;
  let otherBans = 0;
  for (const row of sortedSb) {
    const rec = row?.steamId64 ? byId[row.steamId64] : null;
    if (!rec || !(rec.vacBanned || Number(rec.numberOfGameBans || 0) > 0)) continue;
    if (row.relation === 'teammate' || row.relation === 'self') teammateBans += 1;
    else if (row.relation === 'enemy') enemyBans += 1;
    else otherBans += 1;
  }
  const total = teammateBans + enemyBans + otherBans;
  if (total === 0) {
    return `<span class="sb-ban-status is-clean">${esc(trHealthUi(locale, 'sbClean', null, isFa ? 'بدون بن VAC / Game' : 'No VAC / Game bans'))}</span>`;
  }
  const parts = [];
  if (teammateBans > 0) parts.push(`${locDigits(teammateBans, locale)} ${trHealthUi(locale, 'relTeammate', null, isFa ? 'هم‌تیمی' : (teammateBans > 1 ? 'teammates' : 'teammate'))}`);
  if (enemyBans > 0) parts.push(`${locDigits(enemyBans, locale)} ${trHealthUi(locale, 'relOpponent', null, isFa ? 'حریف' : (enemyBans > 1 ? 'opponents' : 'opponent'))}`);
  if (otherBans > 0) parts.push(`${locDigits(otherBans, locale)} ${trHealthUi(locale, 'relPlayer', null, isFa ? 'بازیکن' : (otherBans > 1 ? 'players' : 'player'))}`);
  return `<span class="sb-ban-status is-flagged">${esc(trHealthUi(locale, 'sbFlagged', { parts: parts.join(' · ') }, isFa ? `بن ثبت‌شده: ${parts.join(' · ')}` : `Flagged: ${parts.join(' · ')}`))}</span>`;
}

export function renderDetailTabBody(localState, match, metrics, locale) {
  const isFa = locale === 'fa';
  const tab = localState.activeTab || 'overview';
  const hasDemo = hasDemoArchive(match);

  if (tab === 'overview') {
    const tpByRound = new Map(metrics.turningPoints.map((tp) => [Number(tp.round_number), tp]));
    const outcomeCounts = new Map();
    for (const r of metrics.rounds) {
      const rsn = String(r?.round_outcome_reason || '').trim().toLowerCase();
      if (!rsn || !formatRoundOutcomeReason(rsn, locale, t)) continue;
      outcomeCounts.set(rsn, (outcomeCounts.get(rsn) || 0) + 1);
    }
    const outcomeSummaryHtml = outcomeCounts.size
      ? `
        <div class="match-outcome-reasons" role="list" aria-label="${esc(t('roundOutcome.summaryLabel') !== 'roundOutcome.summaryLabel' ? t('roundOutcome.summaryLabel') : (isFa ? 'دلایل تاکتیکی نتیجه راندها' : 'Tactical Round Outcome Drivers'))}">
          <span class="match-outcome-reasons__label text-2xs text-muted">${esc(t('roundOutcome.summaryLabel') !== 'roundOutcome.summaryLabel' ? t('roundOutcome.summaryLabel') : (isFa ? 'دلایل تاکتیکی نتیجه راندها' : 'Tactical Round Outcome Drivers'))}:</span>
          ${[...outcomeCounts.entries()]
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
            .map(([rsn, count]) => `<span class="match-outcome-chip is-${esc(rsn)}" role="listitem"><span>${esc(formatRoundOutcomeReason(rsn, locale, t))}</span><strong class="font-mono">${esc(fmtDigits(count))}</strong></span>`)
            .join('')}
        </div>`
      : '';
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
                const outcomeLabel = formatRoundOutcomeReason(r?.round_outcome_reason, locale, t);
                const outcomeSuffix = outcomeLabel ? ` · ${outcomeLabel}` : '';
                const tpObj = tpByRound.get(rNum) || (r.is_turning_point ? {
                  round_number: rNum,
                  winner_side: r.winner_side,
                  reason: r.turning_point_reason,
                  swing_score: r.turning_point_score,
                  bomb_plant_callout: r.bomb_plant_callout,
                } : null);
                if (tpObj) {
                  const reasonTip = formatTurningPointReason(tpObj.reason, locale);
                  return `<button type="button" class="match-rnd-cell ${sideCls} is-tp" data-tp-round="${rNum}" title="${esc(isFa ? `راند ${fmtDigits(rNum)} · ${reasonTip}${outcomeSuffix}` : `R${rNum} · ${reasonTip}${outcomeSuffix}`)}" aria-label="${esc(isFa ? `توضیح نقطه عطف راند ${fmtDigits(rNum)}` : `Turning point details for Round ${rNum}`)}">${esc(fmtDigits(rNum))}</button>`;
                }
                return `<div class="match-rnd-cell ${sideCls}" title="${esc(`R${r.round_number} · ${r.winner_side || ''}${outcomeSuffix}`)}">${esc(fmtDigits(rNum))}</div>`;
              })
              .join('')}
          </div>
          ${outcomeSummaryHtml}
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
    const banById = localState.playerBans?.byId && typeof localState.playerBans.byId === 'object'
      ? localState.playerBans.byId
      : {};
    const sbBanSummaryHtml = renderScoreboardBanSummaryHtml(sortedSb, localState.playerBans, locale);
    const sbRows = sortedSb.length
      ? `
        <section class="card stack stack--sm">
          <div class="sb-head-row">
            <div class="sb-head-title-wrap">
              <h2 class="text-sm">${esc(isFa ? 'اسکوربورد کامل دمو' : 'Full Demo Scoreboard')}</h2>
              ${sbBanSummaryHtml}
            </div>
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
                  .map((row) => {
                    const banRec = row.steamId64 ? banById[row.steamId64] || null : null;
                    const banBadgeHtml = renderPlayerBanBadgeHtml(banRec, { relation: row.relation, locale });
                    return `<tr class="${row.isFocus ? 'match-row--focus' : ''}${banBadgeHtml ? ` match-row--banned is-${esc(row.relation)}` : ''}">
                      <td>
                        <div class="sb-player-cell">
                          <strong class="dir-ltr">${esc(row.name)}</strong>
                          ${banBadgeHtml}
                        </div>
                      </td>
                      <td class="col-num"><span class="dir-ltr sb-score-val">${esc(fmtNum(row.score, 1))}</span></td>
                      <td class="col-num"><span class="dir-ltr">${esc(fmtDigits(row.kills))}</span></td>
                      <td class="col-num"><span class="dir-ltr">${esc(fmtDigits(row.deaths))}</span></td>
                      <td class="col-num"><span class="dir-ltr">${esc(fmtDigits(row.assists))}</span></td>
                      <td class="col-num"><span class="dir-ltr">${esc(fmtNum(row.adr, 1))}</span></td>
                      <td class="col-num"><span class="dir-ltr">${esc(fmtPct(row.hs, 0))}</span></td>
                    </tr>`;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        </section>`
      : '';

    const matchRatingHtml = renderMatchRatingCardHtml(metrics, {
      locale,
      hasDemo,
      hasOverview: Boolean(localState.overviewDoc),
      demoLoading: Boolean(localState.demoLoading),
      driveConnected: Boolean(localState.driveConnected || match?.isClubMatch),
      match,
    });

    const swingSectionHtml = (() => {
      if (localState.demoLoading && !localState.overviewDoc && !localState.deepDoc) {
        return `
          <section class="card stack stack--sm match-swing-wrap" data-swing-state="loading" aria-busy="true">
            <div class="skeleton" style="height:240px;width:100%"></div>
          </section>`;
      }
      if (!localState.overviewDoc && !localState.deepDoc) return '';
      const cleanMatchId = String(match.id || 'm').replace(/[^a-zA-Z0-9_-]/g, '');
      const swingInput = {
        overviewDoc: localState.overviewDoc,
        deepDoc: localState.deepDoc,
        rounds: localState.overviewDoc?.rounds || localState.deepDoc?.rounds || [],
        focusTeamId: metrics.focusTeamId || '',
        focusPlayerId: metrics.focusPlayerId || '',
        focusPlayer: metrics.focusPlayer || null,
      };
      return `
        <section class="card match-swing-wrap" id="match-swing-chart-host">
          ${renderSwingChartHtml(swingInput, {
            locale,
            chartId: `matchSwing_${cleanMatchId}`,
            mode: localState.swingMode || 'team',
            activeRoundNumber: localState.swingActiveRound ?? null,
          })}
        </section>`;
    })();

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
          <span class="match-kpi__sub">${esc(fmtDigits(`MVP ${metrics.mvp == null ? '—' : metrics.mvp} · EF ${metrics.ef == null ? '—' : metrics.ef} · UD ${metrics.ud == null ? '—' : metrics.ud}`))}</span>
        </div>
      </section>
      ${matchRatingHtml}
      ${swingSectionHtml}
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
      if (localState.demoLoading) {
        return `<section class="card stack stack--sm"><div class="skeleton" style="height:360px;width:100%"></div></section>`;
      }
      const needsPersonalDrive = hasDemo && !match?.isClubMatch;
      return renderEmptyState({
        title: isFa ? 'رادار ۲بعدی در دسترس نیست' : '2D Radar data unavailable',
        description: needsPersonalDrive
          ? isFa
            ? 'برای بارگذاری نقاط رادار از CS2 Data، ابتدا Google Drive را وصل کنید.'
            : 'Connect Google Drive to load your demo coordinates from CS2 Data.'
          : hasDemo && match?.isClubMatch
            ? isFa
              ? 'فایل رادار این مسابقهٔ کلاب ۵v۵ در دسترس نیست.'
              : 'Demo radar coordinates are unavailable for this 5v5 Club match.'
            : isFa
              ? 'این مسابقه فقط با اسکوربورد ثبت شده و مختصات رادار ندارد.'
              : 'This match is scoreboard-only and has no demo radar coordinates.',
        ctaLabel: needsPersonalDrive ? (isFa ? 'اتصال Drive' : 'Connect Drive') : hasDemo ? undefined : (isFa ? 'آپلود دمو' : 'Upload Demo'),
        ctaAction: needsPersonalDrive ? 'connect-drive' : undefined,
        ctaHref: needsPersonalDrive || hasDemo ? undefined : '/upload',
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
    const econView = localState.econView === 'player' ? 'player' : 'team';
    const buildBuyRowsHtml = (catsObj, showSpend = false) =>
      [
        ['pistol', isFa ? 'راند پیستول' : 'Pistol'],
        ['eco', isFa ? 'اکو' : 'Eco'],
        ['force', isFa ? 'فورس' : 'Force Buy'],
        ['half_buy', isFa ? 'نیمه‌بای' : 'Half Buy'],
        ['full_buy', isFa ? 'فول‌بای' : 'Full Buy'],
      ]
        .map(([k, lbl]) => {
          const c = catsObj?.[k] || {};
          return `<tr>
            <td><strong>${esc(lbl)}</strong></td>
            <td class="col-num">${esc(c.rounds == null ? '—' : fmtDigits(c.rounds))}</td>
            <td class="col-num">${esc(c.wins == null ? '—' : fmtDigits(c.wins))}</td>
            <td class="col-num">${esc(c.win_pct == null ? '—' : fmtPct(c.win_pct, 1))}</td>
            <td class="col-num"><span class="dir-ltr">${esc(c.avg_equipment_value == null ? '—' : `$${Number(c.avg_equipment_value).toLocaleString()}`)}</span></td>
            ${showSpend ? `<td class="col-num"><span class="dir-ltr">${esc(c.avg_spend == null ? '—' : `$${Number(c.avg_spend).toLocaleString()}`)}</span></td>` : ''}
          </tr>`;
        })
        .join('');
    const econCats = metrics.teamEcon?.categories || {};
    const buyRows = buildBuyRowsHtml(econCats, false);
    const playerEconCats = metrics.playerEcon?.categories || null;
    const playerBuyRows = playerEconCats ? buildBuyRowsHtml(playerEconCats, true) : '';
    const isHybridEcon = metrics.econRuleVersion === 'hybrid-v2';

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

    const fmtClutchCell = (b) => (b && b.attempts != null ? fmtDigits(`${b.wins ?? 0}/${b.attempts}`) : '—');
    const clutchOutcomeMeta = metrics.clutches && (metrics.clutches.saves != null || metrics.clutches.losses != null)
      ? ` · ${esc(isFa ? 'برد' : 'Won')}: ${esc(fmtDigits(metrics.clutches.wins ?? 0))} · ${esc(isFa ? 'سیو' : 'Saved')}: ${esc(fmtDigits(metrics.clutches.saves ?? 0))} · ${esc(isFa ? 'باخت' : 'Lost')}: ${esc(fmtDigits(metrics.clutches.losses ?? 0))}`
      : '';

    return `
      <section class="card stack stack--sm">
        <h2 class="text-sm">${esc(isFa ? 'کلاچ‌ها' : 'Clutch Breakdown')}</h2>
        <div class="match-clutch-grid">
          <div class="match-kv"><span>1v1</span><b>${esc(fmtClutchCell(c1))}</b></div>
          <div class="match-kv"><span>1v2</span><b>${esc(fmtClutchCell(c2))}</b></div>
          <div class="match-kv"><span>1v3+</span><b>${esc(fmtClutchCell(c3))}</b></div>
        </div>
        ${
          metrics.clutches && metrics.clutches.attempts != null
            ? `<p class="text-xs text-secondary">${esc(isFa ? 'مجموع کلاچ‌ها:' : 'Total clutches:')} <strong class="font-mono">${esc(fmtClutchCell(metrics.clutches))}</strong> (${esc(metrics.clutches.win_pct == null ? '—' : fmtPct(metrics.clutches.win_pct, 1))})${clutchOutcomeMeta}</p>`
            : `<p class="text-xs text-muted">${esc(isFa ? 'آمار دقیق کلاچ برای این بازی موجود نیست.' : 'Detailed clutch stats are unavailable for this match.')}</p>`
        }
      </section>

      <section class="card stack stack--sm">
        <div class="match-section-head" style="gap:8px;flex-wrap:wrap">
          <div class="cluster" style="gap:6px;align-items:center">
            <h2 class="text-sm">${esc(isFa ? 'اکونومی بر اساس نوع خرید' : 'Economy by Buy Type')}</h2>
            <button type="button" class="cs2-info-btn cs2-info-btn--sm" data-econ-info-btn aria-label="${esc(isFa ? 'توضیح قانون ترکیبی تشخیص نوع خرید' : 'Explain hybrid buy-type rule')}" title="${esc(isFa ? 'توضیح فرمول و آستانه‌های ترکیبی' : 'How buy types are classified')}">i</button>
          </div>
          <div class="cluster" style="gap:6px;align-items:center;flex-wrap:wrap">
            <div class="seg-group" role="tablist" aria-label="${esc(isFa ? 'نمای اکونومی' : 'Economy view')}">
              <button type="button" class="btn btn--xs ${econView === 'team' ? 'btn--primary' : 'btn--ghost'}" data-econ-view="team" role="tab" aria-selected="${econView === 'team'}">${esc(isFa ? 'تیمی' : 'Team')}</button>
              <button type="button" class="btn btn--xs ${econView === 'player' ? 'btn--primary' : 'btn--ghost'}" data-econ-view="player" role="tab" aria-selected="${econView === 'player'}">${esc(isFa ? 'فردی' : 'Individual')}</button>
            </div>
          </div>
        </div>
        ${
          econView === 'player'
            ? (metrics.playerEcon
                ? `<div class="match-clutch-grid">
                    <div class="match-kv"><span>${esc(isFa ? 'اکو فردی (تیم خرید کرده)' : 'Solo Eco')}</span><b>${esc(fmtDigits(metrics.playerEcon.solo_eco_rounds ?? 0))}</b></div>
                    <div class="match-kv"><span>${esc(isFa ? 'اکو عمدی (با پول کافی)' : 'Deliberate Eco')}</span><b>${esc(fmtDigits(metrics.playerEcon.deliberate_eco_rounds ?? 0))}</b></div>
                    <div class="match-kv"><span>${esc(isFa ? 'سیو سلاح راند قبل' : 'Saved Weapon')}</span><b>${esc(fmtDigits(metrics.playerEcon.saved_weapon_rounds ?? 0))}</b></div>
                    <div class="match-kv"><span>${esc(isFa ? 'خرید تکی در اکو تیم' : 'Hero Buy')}</span><b>${esc(fmtDigits(metrics.playerEcon.hero_buy_rounds ?? 0))}</b></div>
                  </div>
                  <div class="table-wrap">
                    <table class="data-table">
                      <thead>
                        <tr>
                          <th>${esc(isFa ? 'نوع خرید فردی' : 'Individual Buy Type')}</th>
                          <th class="col-num">${esc(isFa ? 'راند' : 'Rounds')}</th>
                          <th class="col-num">${esc(isFa ? 'برد' : 'Wins')}</th>
                          <th class="col-num">${esc(isFa ? 'نرخ برد' : 'Win %')}</th>
                          <th class="col-num">${esc(isFa ? 'ارزش تجهیزات' : 'Avg Equip')}</th>
                          <th class="col-num">${esc(isFa ? 'میانگین خرید' : 'Avg Spend')}</th>
                        </tr>
                      </thead>
                      <tbody>${playerBuyRows}</tbody>
                    </table>
                  </div>
                  ${metrics.playerEcon.avg_spend != null ? `<p class="text-xs text-muted">${esc(isFa ? 'میانگین خرج جدید شما در هر راند:' : 'Your average new spend per round:')} <strong class="dir-ltr font-mono">$${esc(Number(metrics.playerEcon.avg_spend).toLocaleString())}</strong></p>` : ''}`
                : `<p class="text-xs text-muted">${esc(isFa ? 'تفکیک خرید فردی (خرج دقیق و موجودی هر بازیکن) برای دموهای قدیمی ثبت نشده است. برای مشاهدهٔ نمای فردی و تشخیص دقیق اکو عمدی/سیو، دمو را دوباره پردازش کنید.' : 'Per-player buy breakdown (spend & balance) is unavailable for legacy extracted demos. Re-process the demo with the updated extractor to unlock individual eco/save tracking.')}</p>`)
            : (metrics.teamEcon
                ? `<span class="text-xs text-muted">${esc(isHybridEcon ? (isFa ? 'قاعدهٔ ترکیبی v2 (ارزش تجهیزات + خرج خرید + اکثریت تیم)' : 'Hybrid v2 rule (equipment value + actual buy spend + team majority)') : (isFa ? 'دادهٔ قدیمی: بر اساس میانگین تجهیزات تیم (آستانهٔ اکو < $2,000)' : 'Legacy mode: team avg equipment (Eco < $2,000/player)'))}</span>
                  <div class="table-wrap">
                    <table class="data-table">
                      <thead>
                        <tr>
                          <th>${esc(isFa ? 'نوع خرید تیمی' : 'Team Buy Type')}</th>
                          <th class="col-num">${esc(isFa ? 'راند' : 'Rounds')}</th>
                          <th class="col-num">${esc(isFa ? 'برد' : 'Wins')}</th>
                          <th class="col-num">${esc(isFa ? 'نرخ برد' : 'Win %')}</th>
                          <th class="col-num">${esc(isFa ? 'ارزش میانگین' : 'Avg Equip')}</th>
                        </tr>
                      </thead>
                      <tbody>${buyRows}</tbody>
                    </table>
                  </div>
                  ${
                    isHybridEcon && (metrics.teamEcon.zero_spend_eco_rounds != null || metrics.teamEcon.saved_buy_rounds != null)
                      ? `<p class="text-xs text-secondary">${esc(isFa ? `اکو بدون خرید تیمی: ${fmtDigits(metrics.teamEcon.zero_spend_eco_rounds ?? 0)} راند · راند با سلاح‌های سیوشده: ${fmtDigits(metrics.teamEcon.saved_buy_rounds ?? 0)} راند` : `Zero-spend team ecos: ${metrics.teamEcon.zero_spend_eco_rounds ?? 0} · Saved-weapon buy rounds: ${metrics.teamEcon.saved_buy_rounds ?? 0}`)}</p>`
                      : ''
                  }
                  ${
                    metrics.oppEcon?.categories
                      ? (() => {
                          const oc = metrics.oppEcon.categories;
                          const fmtPair = (key, lbl) => {
                            const row = oc[key];
                            if (!row || row.rounds == null) return `${lbl}: —`;
                            const r = Number(row.rounds);
                            const wTxt = row.wins == null ? '—' : fmtDigits(row.wins);
                            const avg = row.avg_equipment_value != null ? ` ($${Number(row.avg_equipment_value).toLocaleString()})` : '';
                            return `${lbl}: ${fmtDigits(r)}${r > 0 ? ` (${wTxt} ${isFa ? 'برد' : 'W'})${avg}` : ''}`;
                          };
                          const summaryText = [
                            fmtPair('pistol', isFa ? 'پیستول' : 'Pistol'),
                            fmtPair('eco', isFa ? 'اکو' : 'Eco'),
                            fmtPair('force', isFa ? 'فورس' : 'Force'),
                            fmtPair('half_buy', isFa ? 'نیمه‌بای' : 'Half'),
                            fmtPair('full_buy', isFa ? 'فول‌بای' : 'Full'),
                          ].join(' · ');
                          return `<p class="text-xs text-secondary">${esc(isFa ? 'تیم حریف — ' : 'Opponent — ')}<span class="dir-ltr">${esc(summaryText)}</span></p>`;
                        })()
                      : ''
                  }`
                : `<p class="text-xs text-muted">${esc(isFa ? 'دادهٔ اکونومی راندبه‌راند برای این مسابقه استخراج نشده است.' : 'Round-by-round economy data is not available for this match.')}</p>`)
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
    const smokeThrows = util.smokegrenade ?? util.smoke ?? util.smokes ?? null;
    const flashThrows = util.flashbang ?? util.flash ?? util.flashes ?? null;
    const molotovThrows = util.molotov_inc ?? util.molotov ?? util.incendiary ?? util.fire ?? null;
    const heThrows = util.hegrenade ?? util.he ?? null;
    const flashFailed = failedUtil.flashbang ?? 0;
    const molotovFailed = (failedUtil.molotov || 0) + (failedUtil.incgrenade || 0) + (failedUtil.molotov_inc || 0);
    const heFailed = failedUtil.hegrenade ?? 0;
    const fmtUtilCount = (total, failedCount = 0) => {
      if (total === null || total === undefined) return '—';
      const base = fmtDigits(total);
      if (failedCount > 0) {
        return isFa
          ? `${base} (${fmtDigits(failedCount)} ناموفق)`
          : `${base} (${failedCount} failed)`;
      }
      return base;
    };
    const enemyFlashed =
      metrics.ef != null && Number(metrics.ef) > 0
        ? Number(metrics.ef)
        : (metrics.utility?.enemy_blinds ?? metrics.utility?.effective_blinds ?? metrics.ef ?? null);
    const utilDamage =
      metrics.ud != null && Number(metrics.ud) > 0
        ? Number(metrics.ud)
        : (metrics.utility?.total_utility_damage ?? metrics.ud ?? null);

    const aimMechanicsHtml = renderAimMechanicsSectionHtml(metrics, {
      locale,
      hasDemo,
      hasOverview: Boolean(localState.overviewDoc),
      demoLoading: Boolean(localState.demoLoading),
      driveConnected: Boolean(localState.driveConnected || match?.isClubMatch),
    });

    return `
      ${aimMechanicsHtml}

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
          <div class="match-kv"><span>${esc(isFa ? 'اسموک' : 'Smokes')}</span><b>${esc(fmtUtilCount(smokeThrows))}</b></div>
          <div class="match-kv"><span>${esc(isFa ? 'فلش' : 'Flashes')}</span><b>${esc(fmtUtilCount(flashThrows, flashFailed))}</b></div>
          <div class="match-kv"><span>${esc(isFa ? 'مولوتف/آتش' : 'Molotov / Incendiary')}</span><b>${esc(fmtUtilCount(molotovThrows, molotovFailed))}</b></div>
          <div class="match-kv"><span>${esc(isFa ? 'نارنجک HE' : 'HE Grenades')}</span><b>${esc(fmtUtilCount(heThrows, heFailed))}</b></div>
          <div class="match-kv"><span>${esc(isFa ? 'دشمن فلش‌شده' : 'Enemies Flashed')}</span><b>${esc(fmtNum(enemyFlashed, 0))}</b></div>
          <div class="match-kv"><span>${esc(isFa ? 'دمیج یوتیلیتی' : 'Utility Damage')}</span><b>${esc(fmtNum(utilDamage, 0))}</b></div>
        </div>
        ${renderFlashDurationCardsHtml(metrics.utility, metrics.flashMetrics, { locale })}
        ${renderUtilityModelCSummaryHtml(metrics.utility, metrics.utilityModelC, { locale })}
      </section>
    `;
  }

  if (tab === 'mistakes') {
    const mistakesState = extractMatchMistakesState(
      localState.mistakesResult,
      metrics.focusPlayer,
      localState.overviewDoc,
      localState.deepDoc
    );
    return renderMistakesSectionHtml(mistakesState, match, {
      locale,
      severityFilter: localState.mistakeSeverity || 'all',
      polarityFilter: localState.verdictPolarity || 'all',
      scopeFilter: localState.verdictScope || 'all',
      includeUncertain: Boolean(localState.mistakeIncludeUncertain),
      highlightedMistake: localState.highlightedMistake || null,
      addedIds: localState.addedMistakeIds || null,
      savingId: localState.savingMistakeId || '',
      hasDemo,
      hasOverviewOrDeep: Boolean(localState.overviewDoc || localState.deepDoc),
      demoLoading: Boolean(localState.demoLoading),
      mistakesLoading: Boolean(localState.mistakesLoading),
      driveConnected: Boolean(localState.driveConnected || match?.isClubMatch),
      viewerPlayerId: metrics.focusPlayer?.player_id || match?.steamId || null,
    });
  }

  if (tab === 'audit') {
    return renderAuditTabHtml(localState, match, metrics, locale);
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
    if (localState.hydrating) {
      return `
        <div class="matches-page stack stack--md">
          <div class="skeleton" style="height:88px;width:100%;border-radius:12px"></div>
          <div class="skeleton" style="height:320px;width:100%;border-radius:12px"></div>
        </div>`;
    }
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
    weapons: trAim(locale, 'aimMechanics.tabLabel', null, isFa ? 'سلاح‌ها و ایم' : 'Weapons & Aim'),
    mistakes: trMistake(locale, 'mistakes.tabLabel', null, isFa ? 'بررسی راندها' : 'Round Review'),
    recap: isFa ? 'خلاصه بازی' : 'Match Recap',
    audit: t('audit.tabLabel', {}, isFa ? 'بازرسی رویدادهای بازی' : 'Event Audit'),
  };

  const driveBanner =
    hasDemo && !localState.driveConnected && !match.isClubMatch
      ? `
        <div class="match-banner">
          <div class="match-banner__body">
            <strong class="text-sm">${esc(isFa ? 'دادهٔ عمیق دمو روی گوگل درایو است' : 'Full demo telemetry lives in your Google Drive')}</strong>
            <span class="text-xs text-secondary">${esc(isFa ? 'برای مشاهدهٔ CT/T، رادار ۲بعدی، اکونومی و سلاح‌ها درایو را متصل کنید.' : 'Connect Google Drive to load CT/T splits, 2D radar coordinates, economy, and weapons.')}</span>
          </div>
          <button type="button" class="btn btn--primary btn--sm" data-matches-action="connect-drive">${esc(isFa ? 'اتصال Drive' : 'Connect Drive')}</button>
        </div>`
      : '';

  const clubBadgeHtml = match.isClubMatch
    ? `<span class="matches-club-badge" data-club-badge>${esc(t('personal.clubBadge', {}, isFa ? 'کلاب 5v5' : '5v5 Club'))}</span>`
    : '';
  const formatClubTeamLocal = (raw) => {
    const s = String(raw || '').trim();
    const low = s.toLowerCase();
    if (low.includes('bahare') || s.includes('بهاره')) return isFa ? 'بهاره' : 'Bahare';
    if (low.includes('fartang') || s.includes('فرتنگ')) return isFa ? 'فرتنگ' : 'Fartang';
    if (s.includes('/')) {
      const parts = s.split('/').map((p) => p.trim()).filter(Boolean);
      if (parts.length === 2) {
        const faPart = parts.find((p) => /[\u0600-\u06FF]/.test(p));
        const enPart = parts.find((p) => !/[\u0600-\u06FF]/.test(p));
        if (isFa && faPart) return faPart;
        if (!isFa && enPart) return enPart;
      }
    }
    return s;
  };
  const clubTeamsMeta = match.isClubMatch && match.clubTeam1Name && match.clubTeam2Name
    ? `<span>·</span><span>${esc(formatClubTeamLocal(match.clubTeam1Name))} vs ${esc(formatClubTeamLocal(match.clubTeam2Name))}</span>`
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
            ${clubBadgeHtml}
          </div>
          <div class="match-hero__meta">
            ${match.title ? `<span class="dir-ltr">${esc(mapLabel)}</span><span>·</span>` : ''}
            <span>${esc(modeDisplayLabel(match.mode, locale))}</span>
            ${clubTeamsMeta}
            <span>·</span>
            <span>${esc(match.date ? fmtDate(match.date) : '—')}</span>
            <span>·</span>
            <span class="matches-demo-tag${hasDemo ? '' : ' matches-demo-tag--none'}">${esc(hasDemo ? (isFa ? 'دمو کامل' : 'Demo Archive') : isFa ? 'اسکوربورد' : 'Scoreboard')}</span>
            ${localState.demoLoading ? `<span class="text-muted">${esc(isFa ? 'در حال خواندن دمو...' : 'Loading demo JSON...')}</span>` : ''}
          </div>
        </div>
        <div class="match-hero__actions">
          <button type="button" class="btn btn--outline btn--sm" data-matches-action="export-match-jpeg">${esc(t('shareCard.exportMatchBtn', {}, isFa ? 'خروجی JPEG' : 'Export JPEG'))}</button>
          <button type="button" class="btn btn--accent-outline btn--sm" data-matches-action="ask-match-coach">${esc(isFa ? 'تحلیل با مربی AI' : 'Ask AI Coach')}</button>
          ${
            match.isClubMatch
              ? ''
              : `<button type="button" class="btn btn--outline btn--sm" data-matches-action="edit-match">${esc(isFa ? 'ویرایش' : 'Edit')}</button>
                 <button type="button" class="btn btn--outline btn--sm" data-matches-action="delete-match">${esc(isFa ? 'حذف' : 'Delete')}</button>`
          }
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
