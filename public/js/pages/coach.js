/* CS2 Coach Standalone AI Coach & 9-Metric Rank Benchmark Page Module (v2.0)
 * Route: /coach
 * Features: 2 highlight cards (Strength / Biggest Gap), 9-metric Rank Benchmark bars with
 * exact lower_better polarity, Deep AI Analysis (POST /api/ai/player-analysis) with BYOK
 * recovery fallback, and persistent AI chat launcher.
 * Strictly isolates public_user (fb_*) from friendly 5v5 lobby names/options.
 * Preserves optional dual data-source switcher for community_member sessions.
 */
import { post } from '../core/api.js';
import {
  ensureByokRestoredFromVault,
  getActivePlayer,
  getPlayerCalibrationPayload,
  isAuthenticated,
  isLobbyMemberSession,
  isPublicUserSession,
  isVerifiedFirebaseSession,
  restoreSession,
  signInWithGoogle,
} from '../core/auth.js';
import {
  getDriveAccessToken,
  getDriveState,
  loadMatchesIndex,
  subscribeDriveState,
} from '../core/drive.js';
import { getState, setByokRecovery, setQuota, subscribe } from '../core/state.js';
import {
  esc,
  fmtDigits,
  fmtNum,
  fmtSignedDelta,
  getLocale,
  renderEmptyState,
  showInfoModal,
  t,
  toast,
} from '../core/ui.js';
import { openChatWithPrompt, renderByokRecoveryCardHtml } from '../components/chat-widget.js';
import { renderQuotaBarHtml } from '../components/quota-bar.js';

const METRIC_META = Object.freeze({
  adr: {
    en: 'ADR',
    fa: 'میانگین دمیج (ADR)',
    unit: '',
    decimals: 1,
    polarity: 'higher_better',
    info: {
      fa: {
        what: 'میانگین دمیجی که در هر راند به بازیکنان حریف وارد می‌کنید.',
        formula: 'مجموع کل دمیج بازی ÷ تعداد کل راندهای بازی‌شده.',
        better: 'هرچه بیشتر باشد بهتر است (معمولاً ۸۰ به بالا نشانهٔ اثرگذاری مداوم در هر راند است).',
      },
      en: {
        what: 'Average damage dealt to opponents in each round.',
        formula: 'Total match damage ÷ total rounds played.',
        better: 'Higher is better (80+ shows consistent round-by-round firepower and impact).',
      },
    },
  },
  kd_ratio: {
    en: 'K/D Ratio',
    fa: 'نسبت K/D',
    unit: '',
    decimals: 2,
    polarity: 'higher_better',
    info: {
      fa: {
        what: 'نسبت تعداد کیل‌های شما به تعداد مرگ‌هایتان در بازی‌ها.',
        formula: 'مجموع کیل‌ها ÷ مجموع مرگ‌ها.',
        better: 'هرچه بیشتر باشد بهتر است (عدد بالای ۱.۰۰ یعنی در دوئل‌ها بیشتر برنده می‌شوید تا بازنده).',
      },
      en: {
        what: 'Ratio of your total kills to your total deaths.',
        formula: 'Total kills ÷ total deaths across tracked matches.',
        better: 'Higher is better (above 1.00 means you win more duels than you lose).',
      },
    },
  },
  headshot_pct: {
    en: 'Headshot %',
    fa: 'درصد هدشات',
    unit: '%',
    decimals: 0,
    polarity: 'higher_better',
    info: {
      fa: {
        what: 'درصدی از کیل‌های شما که با شلیک به سر حریف ثبت شده است.',
        formula: '(تعداد کیل‌های هدشات ÷ کل کیل‌ها) × ۱۰۰.',
        better: 'هرچه بیشتر باشد بهتر است (نشانهٔ Crosshair Placement دقیق؛ البته برای نقش AWP طبیعتاً پایین‌تر است).',
      },
      en: {
        what: 'Percentage of your kills finished with a headshot.',
        formula: '(Headshot kills ÷ total kills) × 100.',
        better: 'Higher is better (shows crisp crosshair placement; AWPers naturally sit lower).',
      },
    },
  },
  utility_dmg_per_game: {
    en: 'Utility DMG / Game',
    fa: 'دمیج یوتیلیتی',
    unit: '',
    decimals: 1,
    polarity: 'higher_better',
    info: {
      fa: {
        what: 'میانگین دمیجی که در هر بازی با نارنجک HE و مولوتوف وارد می‌کنید.',
        formula: 'مجموع دمیج یوتیلیتی ÷ تعداد بازی‌های ثبت‌شده.',
        better: 'هرچه بیشتر باشد بهتر است (کم کردن جان حریف قبل از درگیری، بردن دوئل را بسیار آسان‌تر می‌کند).',
      },
      en: {
        what: 'Average damage dealt per match with HE grenades and Molotovs/Incendiaries.',
        formula: 'Total utility damage ÷ matches played.',
        better: 'Higher is better (chipping enemy HP before gunfights creates easier duels and site control).',
      },
    },
  },
  kast_pct: {
    en: 'KAST %',
    fa: 'درصد KAST',
    unit: '%',
    decimals: 1,
    polarity: 'higher_better',
    info: {
      fa: {
        what: 'درصد راندهایی که در آن حداقل یکی از ۴ نقش مؤثر را داشته‌اید: کیل (K)، اسیست (A)، زنده ماندن (S) یا تلافی شدن مرگ توسط هم‌تیمی (T).',
        formula: '(تعداد راندهای دارای کیل، اسیست، بقا یا ترید ÷ کل راندها) × ۱۰۰.',
        better: 'هرچه بیشتر باشد بهتر است (۷۰٪ به بالا یعنی بازیکن باثباتی هستید و به‌ندرت بی‌ثمر حذف می‌شوید).',
      },
      en: {
        what: 'Share of rounds where you contributed via a Kill, Assist, Survival, or having your death Traded.',
        formula: '(Rounds with K, A, S, or T ÷ total rounds) × 100.',
        better: 'Higher is better (70%+ means steady round-to-round impact with very few wasted rounds).',
      },
    },
  },
  opening_duel_win_pct: {
    en: 'Opening Duel Win %',
    fa: 'برد دوئل اول',
    unit: '%',
    decimals: 1,
    polarity: 'higher_better',
    info: {
      fa: {
        what: 'نرخ موفقیت شما در اولین درگیری (First Kill / First Death) هر راند.',
        formula: '(تعداد کیل‌های اول ÷ مجموع کل درگیری‌های اول) × ۱۰۰.',
        better: 'هرچه بیشتر باشد بهتر است (بالای ۵۰٪ یعنی بیشتر اوقات راند را با برتری ۵ به ۴ برای تیم باز می‌کنید).',
      },
      en: {
        what: 'Win rate in the opening kill duel of a round (first kill vs. first death).',
        formula: '(Opening kills ÷ (opening kills + opening deaths)) × 100.',
        better: 'Higher is better (above 50% gives your team an early 5v4 man advantage).',
      },
    },
  },
  early_death_pct: {
    en: 'Early Death (<20s) %',
    fa: 'مرگ زودهنگام (<20s)',
    unit: '%',
    decimals: 1,
    polarity: 'lower_better',
    info: {
      fa: {
        what: 'درصدی از مرگ‌های شما که در ۲۰ ثانیهٔ ابتدایی راند (بلافاصله پس از پایان Freeze Time) رخ می‌دهد.',
        formula: '(تعداد مرگ‌های زیر ۲۰ ثانیه ÷ کل مرگ‌ها) × ۱۰۰.',
        better: 'هرچه کمتر باشد بهتر است (حذف نشدن در ثانیه‌های آغازین، مانع از عقب افتادن ۴ به ۵ تیم می‌شود).',
      },
      en: {
        what: 'Share of your deaths occurring within the first 20 seconds after freeze time ends.',
        formula: '(Deaths under 20s ÷ total deaths) × 100.',
        better: 'Lower is better (staying alive early avoids handing opponents an instant 5v4 lead).',
      },
    },
  },
  untraded_death_pct: {
    en: 'Untraded Death %',
    fa: 'مرگ بی‌تلافی',
    unit: '%',
    decimals: 1,
    polarity: 'lower_better',
    info: {
      fa: {
        what: 'درصدی از مرگ‌های شما که هم‌تیمی‌هایتان نتوانسته‌اند بلافاصله قاتل شما را بزنند (بدون ترید مانده است).',
        formula: '(تعداد مرگ‌های بی‌تلافی ÷ کل مرگ‌ها) × ۱۰۰.',
        better: 'هرچه کمتر باشد بهتر است (فاصلهٔ استاندارد با هم‌تیمی باعث می‌شود حتی در صورت مرگ، تیم فوراً جبران کند).',
      },
      en: {
        what: 'Share of your deaths where teammates did not quickly trade-kill your opponent.',
        formula: '(Untraded deaths ÷ total deaths) × 100.',
        better: 'Lower is better (playing with proper teammate spacing turns deaths into instant trades).',
      },
    },
  },
  clutch_win_pct: {
    en: 'Clutch Win %',
    fa: 'برد کلاچ',
    unit: '%',
    decimals: 1,
    polarity: 'higher_better',
    info: {
      fa: {
        what: 'درصد برد شما در موقعیت‌های 1vX (وقتی تنها بازیکن زندهٔ تیم در برابر یک یا چند حریف هستید).',
        formula: '(تعداد کلاچ‌های برده‌شده ÷ کل موقعیت‌های کلاچ) × ۱۰۰.',
        better: 'هرچه بیشتر باشد بهتر است (نشانهٔ حفظ آرامش، مدیریت زمان و تبدیل درگیری به دوئل‌های تک‌به‌تک است).',
      },
      en: {
        what: 'Win percentage in 1vX situations when you are the last player alive against one or more enemies.',
        formula: '(Clutches won ÷ clutch attempts) × 100.',
        better: 'Higher is better (reflects calm decision-making, timing, and isolating 1v1 duels under pressure).',
      },
    },
  },
});

const METRIC_ORDER = Object.keys(METRIC_META);

export function getMetricLabel(key, locale = getLocale()) {
  const meta = METRIC_META[key];
  if (!meta) return String(key || '');
  return locale === 'fa' ? meta.fa : meta.en;
}

export function isLowerBetterMetric(metric) {
  return metric?.polarity === 'lower_better' || METRIC_META[metric?.key]?.polarity === 'lower_better';
}

export function formatBenchmarkValue(metric, rawVal) {
  if (rawVal === null || rawVal === undefined || !Number.isFinite(Number(rawVal))) return '—';
  const meta = METRIC_META[metric?.key] || { decimals: 1, unit: '' };
  const unit = metric?.unit !== undefined ? metric.unit : meta.unit;
  return `${fmtNum(rawVal, meta.decimals)}${unit === '%' ? '%' : ''}`;
}

export function computeMetricBarVisual(metric) {
  if (!metric || metric.status === 'insufficient_data' || metric.playerValue == null) {
    return { pct: 0, fillClass: '', deltaClass: 'coach-delta--even', deltaText: '—' };
  }
  const lowerBetter = isLowerBetterMetric(metric);
  const val = Number(metric.playerValue);
  const cur = Number(metric.currentTierTarget ?? val);
  const next = Number(metric.nextTierTarget ?? cur);
  const deltaCur = Number(metric.deltaCurrent ?? val - cur);
  const meta = METRIC_META[metric.key] || { decimals: 1, unit: '' };
  const unit = metric.unit !== undefined ? metric.unit : meta.unit;

  const isAdvantage = lowerBetter ? deltaCur < 0 : deltaCur > 0;
  const isBehind = lowerBetter ? deltaCur > 0 : deltaCur < 0;

  let fillClass = '';
  let deltaClass = 'coach-delta--even';
  if (metric.status === 'above_next_tier' || metric.status === 'above_tier') {
    fillClass = 'coach-bar__fill--good';
    deltaClass = 'coach-delta--pos';
  } else if (metric.status === 'below_tier') {
    fillClass = 'coach-bar__fill--bad';
    deltaClass = 'coach-delta--neg';
  } else if (isAdvantage) {
    fillClass = 'coach-bar__fill--good';
    deltaClass = 'coach-delta--pos';
  } else if (isBehind) {
    fillClass = 'coach-bar__fill--warn';
    deltaClass = 'coach-delta--neg';
  }

  let pct = 50;
  if (lowerBetter) {
    // Lower values produce higher filled bar toward next tier ceiling
    const ceiling = Math.max(cur * 1.45, next * 1.6, 1);
    const floor = Math.max(0, Math.min(next * 0.65, cur * 0.5));
    const ratio = (ceiling - val) / Math.max(1e-4, ceiling - floor);
    pct = Math.max(8, Math.min(100, Math.round(ratio * 100)));
  } else {
    const floor = Math.max(0, Math.min(cur * 0.55, val * 0.7));
    const ceiling = Math.max(next * 1.15, cur * 1.25, 1);
    const ratio = (val - floor) / Math.max(1e-4, ceiling - floor);
    pct = Math.max(8, Math.min(100, Math.round(ratio * 100)));
  }

  return {
    pct,
    fillClass,
    deltaClass,
    deltaText: fmtSignedDelta(deltaCur, meta.decimals, unit === '%' ? '%' : ''),
    lowerBetter,
  };
}

function insufficientReasonText(reason, isFa) {
  switch (String(reason || '')) {
    case 'no_matches':
      return isFa ? 'هنوز بازی ثبت نشده' : 'No matches logged yet';
    case 'min_2_valid_demos':
      return isFa ? 'نیازمند حداقل ۲ دموی معتبر' : 'Needs ≥ 2 valid demos';
    case 'min_4_clutch_attempts':
      return isFa ? 'نیازمند حداقل ۴ کلاچ' : 'Needs ≥ 4 clutch attempts';
    case 'zero_deaths':
      return isFa ? 'مرگی ثبت نشده' : '0 deaths recorded';
    default:
      return isFa ? 'دادهٔ کافی موجود نیست' : 'Insufficient data';
  }
}

function statusBadgeText(status, isFa) {
  switch (String(status || '')) {
    case 'above_next_tier':
      return isFa ? 'بالاتر از رنک بعدی' : 'Above Next Tier';
    case 'above_tier':
      return isFa ? 'بالاتر از هم‌رنک' : 'Above Current Tier';
    case 'at_tier':
      return isFa ? 'هم‌تراز رنک' : 'On Pace';
    case 'below_tier':
      return isFa ? 'پایین‌تر از هم‌رنک' : 'Below Tier';
    default:
      return isFa ? 'ناقص' : 'Pending Data';
  }
}

export function resolveEffectiveDataSource(requested, { publicUser = false, lobbyMember = false } = {}) {
  if (publicUser || !lobbyMember) return 'personal';
  if (['personal', 'group', 'both'].includes(requested)) return requested;
  return 'personal';
}

export function renderCoachPageHtml(localState, locale = getLocale()) {
  const isFa = locale === 'fa';
  const publicUser = Boolean(localState.publicUser);
  const lobbyMember = Boolean(localState.lobbyMember);
  const dataSource = resolveEffectiveDataSource(localState.dataSource, { publicUser, lobbyMember });
  const bench = localState.rankBenchmark;
  const metricsRaw = Array.isArray(bench?.metrics) ? bench.metrics : [];
  const byKey = new Map(metricsRaw.map((m) => [m.key, m]));
  const orderedMetrics = METRIC_ORDER.map((k) => byKey.get(k) || { key: k, status: 'insufficient_data', insufficientReason: 'no_matches' });

  const summary = bench?.summary || {};
  const strong = summary.strongestVsRank || null;
  const gap = summary.biggestGapToNextTier || null;
  const currentTier = bench?.currentTierLabel || (isFa ? 'بدون رنک' : 'Unranked');
  const nextTier = bench?.nextTierLabel || (isFa ? 'سطح بعدی' : 'Next Tier');

  const dualSwitcherHtml =
    !publicUser && lobbyMember
      ? `
        <div class="coach-seg" role="group" aria-label="${esc(isFa ? 'منبع داده مربی' : 'Coach data source')}">
          <button type="button" class="coach-seg__btn${dataSource === 'personal' ? ' is-active' : ''}" data-coach-source="personal">${esc(isFa ? 'شخصی' : 'Personal')}</button>
          <button type="button" class="coach-seg__btn${dataSource === 'group' ? ' is-active' : ''}" data-coach-source="group">${esc(isFa ? 'کلاب ۵v۵' : '5v5 Club')}</button>
          <button type="button" class="coach-seg__btn${dataSource === 'both' ? ' is-active' : ''}" data-coach-source="both">${esc(isFa ? 'مقایسه دوگانه' : 'Compare Both')}</button>
        </div>`
      : '';

  const quotaHtml = renderQuotaBarHtml(localState.quota, localState.byok, {
    kind: 'aiAnalyses',
    mode: 'inline',
    showSettingsLink: true,
  });

  const renderHighlight = (item, kind) => {
    const isStrong = kind === 'strong';
    const cls = isStrong ? 'coach-hl-card--strong' : 'coach-hl-card--gap';
    const kicker = isStrong
      ? isFa
        ? 'قوی‌ترین شاخص نسبت به هم‌رنک'
        : 'STRONGEST VS RANK'
      : isFa
        ? 'بزرگ‌ترین شکاف تا رنک بعدی'
        : 'BIGGEST GAP TO NEXT TIER';
    if (!item) {
      return `
        <article class="coach-hl-card ${cls}">
          <span class="coach-hl-card__kicker">${esc(kicker)}</span>
          <h2 class="coach-hl-card__title">${esc(isFa ? 'منتظر دادهٔ بیشتر' : 'Waiting for more match data')}</h2>
          <p class="text-xs text-muted">${esc(isFa ? 'حداقل چند بازی یا دمو ثبت کنید تا نقاط قوت و ضعف مشخص شوند.' : 'Log a few matches or upload demos to highlight your top edge and priority gap.')}</p>
        </article>`;
    }
    const lbl = getMetricLabel(item.key, locale);
    const valStr = formatBenchmarkValue(item, item.playerValue);
    const targetVal = isStrong ? item.currentTierTarget : item.nextTierTarget;
    const targetStr = formatBenchmarkValue(item, targetVal);
    return `
      <article class="coach-hl-card ${cls}">
        <span class="coach-hl-card__kicker">${esc(kicker)}</span>
        <h2 class="coach-hl-card__title">${esc(lbl)}</h2>
        <div class="coach-hl-card__vals">${esc(valStr)} ${isFa ? 'در برابر هدف' : 'vs target'} ${esc(targetStr)}</div>
        <div class="cluster">
          <button type="button" class="btn btn--outline btn--sm" data-coach-ask-metric="${esc(item.key)}">${esc(isFa ? 'پرسش از مربی' : 'Ask Coach')}</button>
        </div>
      </article>`;
  };

  const metricsHtml = orderedMetrics
    .map((m) => {
      const label = getMetricLabel(m.key, locale);
      const lowerBetter = isLowerBetterMetric(m);
      const infoAriaLabel = isFa ? `توضیح شاخص ${label}` : `About ${label}`;
      const vis = computeMetricBarVisual(m);
      const isInsuff = m.status === 'insufficient_data' || m.playerValue == null;

      return `
        <article class="coach-metric-card" data-metric-key="${esc(m.key)}" data-lower-better="${lowerBetter ? 'true' : 'false'}">
          <div class="coach-metric-card__top">
            <span class="coach-metric-card__label">${esc(label)}</span>
            <button type="button" class="coach-metric-info-btn" data-metric-info="${esc(m.key)}" aria-label="${esc(infoAriaLabel)}" title="${esc(infoAriaLabel)}">i</button>
          </div>
          ${
            isInsuff
              ? `
                <div class="coach-metric-card__val text-muted">—</div>
                <p class="text-xs text-muted">${esc(insufficientReasonText(m.insufficientReason, isFa))}</p>`
              : `
                <div class="coach-metric-card__value-row">
                  <strong class="coach-metric-card__val">${esc(formatBenchmarkValue(m, m.playerValue))}</strong>
                  <span class="coach-metric-card__delta ${vis.deltaClass}">${esc(vis.deltaText)}</span>
                </div>
                <div class="coach-bar" aria-label="${esc(label)}">
                  <div class="coach-bar__fill ${vis.fillClass}" style="width:${vis.pct}%"></div>
                </div>
                <div class="coach-metric-card__targets">
                  <span>${esc(isFa ? 'هم‌رنک' : 'Tier')}: ${esc(formatBenchmarkValue(m, m.currentTierTarget))}</span>
                  <span>${esc(isFa ? 'بعدی' : 'Next')}: ${esc(formatBenchmarkValue(m, m.nextTierTarget))}</span>
                </div>
                <span class="text-2xs text-secondary">${esc(statusBadgeText(m.status, isFa))}${m.preliminarySample ? ` · ${esc(isFa ? 'نمونه اولیه' : 'Preliminary')}` : ''}</span>`
          }
        </article>`;
    })
    .join('');

  const analysis = localState.aiAnalysis?.analysis || null;
  const recoveryHtml = localState.byokRecoveryPayload
    ? renderByokRecoveryCardHtml(localState.byokRecoveryPayload, { canRetry: true })
    : localState.aiError
      ? `<div class="card card--surface-2 text-xs text-danger" role="alert">${esc(localState.aiError)}</div>`
      : '';

  const reportStyle = String(localState.aiAnalysis?.responseStyle || localState.responseStyle || 'balanced').toLowerCase();
  const reportStyleLabel = reportStyle === 'concise'
    ? (isFa ? 'خلاصه' : 'Concise')
    : reportStyle === 'deep'
      ? (isFa ? 'عمیق' : 'Deep')
      : (isFa ? 'متعادل' : 'Balanced');
  const reportStyleCls = reportStyle === 'deep'
    ? 'coach-depth-badge coach-depth-badge--deep'
    : reportStyle === 'concise'
      ? 'coach-depth-badge coach-depth-badge--concise'
      : 'coach-depth-badge';

  const reportHtml = analysis
    ? `
      <div class="coach-analysis-hero">
        <div class="stack stack--sm">
          <div class="cluster">
            <span class="${reportStyleCls}">${esc(isFa ? `سطح تحلیل: ${reportStyleLabel}` : `Depth: ${reportStyleLabel}`)}</span>
            <span class="text-2xs text-muted">${esc(analysis.primaryRole || '')}${analysis.secondaryRole ? ` · ${esc(analysis.secondaryRole)}` : ''}</span>
          </div>
          <h3 class="text-sm">${esc(analysis.playstyleTitle || (isFa ? 'پروفایل تاکتیکی' : 'Tactical Profile'))}</h3>
          <p class="text-sm text-secondary coach-analysis-summary">${esc(analysis.roleSummary || '')}</p>
        </div>
        <div class="stack stack--sm coach-fit-wrap">
          <span class="coach-fit-score">${esc(fmtDigits(analysis.roleFitScore ?? 0))}</span>
          <span class="text-2xs text-muted">${esc(isFa ? 'امتیاز تناسب نقش' : 'Role Fit')}</span>
        </div>
      </div>
      ${
        (analysis.statisticalBenchmarks || []).length
          ? `<div class="coach-report-box coach-report-box--bench">
              <h4 class="text-sm">${esc(isFa ? 'مقایسه‌های آماری کلیدی' : 'Key Statistical Benchmarks')}</h4>
              <ul class="coach-report-list">${analysis.statisticalBenchmarks.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
            </div>`
          : ''
      }
      <div class="coach-report-grid">
        <div class="coach-report-box coach-report-box--strong">
          <h4 class="text-sm">${esc(isFa ? 'نقاط قوت' : 'Strengths')}</h4>
          <ul class="coach-report-list">${(analysis.strengths || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        </div>
        <div class="coach-report-box coach-report-box--improve">
          <h4 class="text-sm">${esc(isFa ? 'اولویت‌های بهبود' : 'Key Improvements')}</h4>
          <ul class="coach-report-list">${(analysis.improvements || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        </div>
      </div>
      ${
        (analysis.tacticalBreakdown || []).length
          ? `<div class="coach-report-box coach-report-box--tactical">
              <h4 class="text-sm">${esc(isFa ? 'تحلیل تاکتیکی عمیق (سایدها، یوتیلیتی و مپ)' : 'Deep Tactical Breakdown (Sides, Utility & Zones)')}</h4>
              <ul class="coach-report-list">${analysis.tacticalBreakdown.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
            </div>`
          : ''
      }
      ${
        (analysis.drillPlan || []).length
          ? `<div class="coach-report-box">
              <h4 class="text-sm">${esc(isFa ? 'برنامه تمرینی پیشنهادی' : 'Targeted Drill Plan')}</h4>
              <ul class="coach-report-list">${analysis.drillPlan.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
            </div>`
          : ''
      }
      ${
        (analysis.threeMatchRoadmap || []).length
          ? `<div class="coach-report-box coach-report-box--roadmap">
              <h4 class="text-sm">${esc(isFa ? 'نقشهٔ راه ۳ بازی آینده' : 'Next 3-Match Execution Roadmap')}</h4>
              <ol class="coach-roadmap-list">${analysis.threeMatchRoadmap.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
            </div>`
          : ''
      }
      ${
        analysis.bestMapNote || analysis.teamSynergyNote
          ? `<div class="coach-report-grid">
              ${analysis.bestMapNote ? `<div class="coach-report-box"><h4 class="text-sm">${esc(isFa ? 'استراتژی مپ و پیک/بن' : 'Map Pool & Veto Strategy')}</h4><p class="text-sm text-secondary">${esc(analysis.bestMapNote)}</p></div>` : ''}
              ${analysis.teamSynergyNote ? `<div class="coach-report-box"><h4 class="text-sm">${esc(isFa ? 'هماهنگی و سبک بازی تیمی' : 'Synergy & Queue Habits')}</h4><p class="text-sm text-secondary">${esc(analysis.teamSynergyNote)}</p></div>` : ''}
            </div>`
          : ''
      }
      ${analysis.dataSourcesNote ? `<p class="text-2xs text-muted">${esc(analysis.dataSourcesNote)}</p>` : ''}`
    : '';

  const starters = isFa
    ? [
        'بر اساس ۹ شاخص هم‌رنک، اول روی کدام ضعف تمرکز کنم؟',
        'یک برنامه تمرینی ۲۰ دقیقه‌ای قبل از مچ بعدی بساز',
        'چطور درصد مرگ زودهنگام (<20s) را کاهش دهم؟',
        'یک هدف مشخص و قابل اندازه‌گیری برای بازی بعدی پیشنهاد بده',
      ]
    : [
        'Based on my 9 rank benchmarks, what is my #1 priority fix?',
        'Build a 20-minute pre-match warmup drill for my role',
        'How can I cut down my early deaths (<20s)?',
        'Suggest one measurable goal for my next match',
      ];

  return `
    <div class="coach-page">
      <header class="coach-head">
        <div>
          <h1 class="coach-head__title">${esc(t('nav.coach', {}, isFa ? 'مربی هوشمند' : 'AI Coach'))}</h1>
          <p class="coach-head__sub">${esc(
            isFa
              ? 'مقایسهٔ ۹ شاخص کلیدی شما با هدف‌های هم‌رنک، تحلیل عمیق هوشمند و گفتگوی مداوم با مربی.'
              : 'Your 9-metric rank benchmark breakdown, deep AI tactical report, and interactive coaching chat.'
          )}</p>
        </div>
        ${dualSwitcherHtml}
      </header>

      ${quotaHtml}

      <section class="coach-tier-strip">
        <div class="coach-tier-strip__meta">
          <span class="text-2xs text-muted">${esc(isFa ? 'سطح هدف فعلی' : 'Target Rank Tier')}</span>
          <strong class="text-sm">${esc(currentTier)} → ${esc(nextTier)}</strong>
        </div>
        <div class="coach-tier-strip__pills">
          <span class="coach-pace-good">${esc(isFa ? 'بالاتر از رنک' : 'Above Tier')}: ${esc(fmtDigits(summary.metricsAboveCurrent ?? 0))}</span>
          <span class="coach-pace-warn">${esc(isFa ? 'بالاتر از بعدی' : 'Above Next')}: ${esc(fmtDigits(summary.metricsAboveNextTier ?? 0))}</span>
          <span class="coach-pace-bad">${esc(isFa ? 'زیر هدف' : 'Below Tier')}: ${esc(fmtDigits(summary.metricsBelowCurrent ?? 0))}</span>
        </div>
      </section>

      <section class="coach-highlights">
        ${renderHighlight(strong, 'strong')}
        ${renderHighlight(gap, 'gap')}
      </section>

      <section class="stack stack--sm">
        <div class="cluster" style="justify-content:space-between">
          <h2 class="text-sm">${esc(isFa ? 'معیار رنک ۹ شاخصی' : '9-Metric Rank Benchmarks')}</h2>
          <a class="text-xs text-muted" href="/settings" data-nav-link>${esc(isFa ? 'تنظیم رنک و نقش' : 'Edit Rank & Role')}</a>
        </div>
        <div class="coach-metrics-grid">${metricsHtml}</div>
      </section>

      <section class="coach-analysis-card">
        <div class="coach-analysis-head">
          <div>
            <h2 class="text-sm">${esc(isFa ? 'گزارش عمیق مربی AI' : 'Deep AI Coach Analysis')}</h2>
            <p class="text-xs text-muted">${esc(isFa ? 'تحلیل کامل نقش، نقاط قوت، ضعف‌های اولویت‌دار و برنامهٔ تمرینی اختصاصی.' : 'Full playstyle diagnosis, prioritized weaknesses, and custom drill plan.')}</p>
          </div>
          <div class="coach-analysis-controls">
            <select class="select" data-coach-style aria-label="${esc(isFa ? 'سبک گزارش' : 'Report style')}">
              <option value="concise"${localState.responseStyle === 'concise' ? ' selected' : ''}>${esc(isFa ? 'خلاصه' : 'Concise')}</option>
              <option value="balanced"${localState.responseStyle === 'balanced' ? ' selected' : ''}>${esc(isFa ? 'متعادل' : 'Balanced')}</option>
              <option value="deep"${localState.responseStyle === 'deep' ? ' selected' : ''}>${esc(isFa ? 'عمیق' : 'Deep')}</option>
            </select>
            <button type="button" class="btn btn--primary btn--sm" data-coach-action="run-analysis" ${localState.aiLoading ? 'disabled' : ''}>
              ${esc(localState.aiLoading ? (isFa ? 'در حال تحلیل...' : 'Analyzing...') : isFa ? 'تولید گزارش مربی' : 'Generate Coach Report')}
            </button>
          </div>
        </div>
        ${recoveryHtml}
        ${localState.aiLoading ? `<div class="skeleton" style="height:140px;width:100%"></div>` : reportHtml}
      </section>

      <section class="coach-starters-card">
        <div class="cluster" style="justify-content:space-between;flex-wrap:wrap;gap:8px">
          <div>
            <h2 class="text-sm">${esc(isFa ? 'شروع سریع گفتگو با مربی' : 'Ask AI Coach')}</h2>
            <p class="text-xs text-muted">${esc(isFa ? 'روی هر پیشنهاد بزنید تا پنجره چت شناور با کانتکست همین صفحه باز شود.' : 'Tap any starter to open the persistent AI Coach chat with your current context.')}</p>
          </div>
          <button type="button" class="btn btn--accent-outline btn--sm" data-coach-action="open-chat">${esc(isFa ? 'باز کردن چت' : 'Open Chat')}</button>
        </div>
        <div class="coach-starters-grid">
          ${starters
            .map(
              (s) =>
                `<button type="button" class="coach-starter-btn" data-coach-starter="${esc(s)}">${esc(s)}</button>`
            )
            .join('')}
        </div>
      </section>
    </div>`;
}

export async function mount(ctx) {
  const container = ctx?.container;
  if (!container) return { unmount: () => {} };

  let disposed = false;
  const snap0 = getState();
  const localState = {
    publicUser: isPublicUserSession(),
    lobbyMember: isLobbyMemberSession(),
    dataSource: resolveEffectiveDataSource('personal', {
      publicUser: isPublicUserSession(),
      lobbyMember: isLobbyMemberSession(),
    }),
    matches: Array.isArray(snap0.matches) ? snap0.matches : [],
    quota: snap0.quota || null,
    byok: snap0.byok || null,
    rankBenchmark: null,
    responseStyle: 'balanced',
    aiAnalysis: null,
    aiLoading: false,
    aiError: '',
    byokRecoveryPayload: null,
  };

  const render = () => {
    if (disposed) return;
    const locale = getLocale();
    if (!isAuthenticated()) {
      const isFa = locale === 'fa';
      container.innerHTML = `
        <div class="coach-page">
          ${renderEmptyState({
            title: isFa ? 'برای دسترسی به مربی هوشمند وارد شوید' : 'Sign in to open AI Coach',
            description: isFa
              ? 'معیار رنک ۹ شاخصی و گزارش عمیق مربی برای حساب شخصی شما محاسبه می‌شوند.'
              : 'Your 9-metric rank benchmarks and deep AI analysis are scoped strictly to your account.',
            ctaLabel: isFa ? 'ورود با گوگل' : 'Sign in with Google',
            ctaAction: 'coach-sign-in',
          })}
        </div>`;
      return;
    }
    container.innerHTML = renderCoachPageHtml(localState, locale);
  };

  const fetchBenchmark = async () => {
    if (disposed || !isAuthenticated()) return;
    try {
      const res = await post('/api/personal/rank-benchmark', {
        personalMatches: (localState.matches || []).slice(0, 120),
        personalDriveToken: getDriveAccessToken() || '',
        playerCalibration: getPlayerCalibrationPayload(),
        locale: getLocale(),
      });
      if (!disposed && res?.rankBenchmark) {
        localState.rankBenchmark = res.rankBenchmark;
        render();
      }
    } catch {}
  };

  const runDeepAnalysis = async ({ useSiteQuotaOnce = false } = {}, _retryAfterRestore = false) => {
    if (disposed || !isAuthenticated() || (localState.aiLoading && !_retryAfterRestore)) return;
    const player = getActivePlayer();
    if (!player?.id) return;
    const effectiveSource = resolveEffectiveDataSource(localState.dataSource, {
      publicUser: localState.publicUser,
      lobbyMember: localState.lobbyMember,
    });

    localState.aiLoading = true;
    localState.aiError = '';
    localState.byokRecoveryPayload = null;
    setByokRecovery(null);
    render();

    if (
      !useSiteQuotaOnce &&
      !_retryAfterRestore &&
      !getState().byok?.enabled &&
      isVerifiedFirebaseSession() &&
      typeof window !== 'undefined' &&
      window.CS2Firebase?.getState?.()?.byokVault?.ct
    ) {
      await ensureByokRestoredFromVault();
      if (disposed) return;
    }

    let retryingRestore = false;
    try {
      const res = await post('/api/ai/player-analysis', {
        playerId: player.id,
        dataSource: effectiveSource,
        responseStyle: localState.responseStyle,
        useSiteQuotaOnce: Boolean(useSiteQuotaOnce),
        personalMatches: effectiveSource !== 'group' ? (localState.matches || []).slice(0, 80) : [],
        personalDriveToken: effectiveSource !== 'group' ? getDriveAccessToken() || '' : '',
        playerCalibration: getPlayerCalibrationPayload(),
        locale: getLocale(),
      });
      if (disposed) return;
      if (res?.quota) setQuota(res.quota);
      if (res?.analysis) {
        localState.aiAnalysis = res;
        if (res.visualData?.rankBenchmark) {
          localState.rankBenchmark = res.visualData.rankBenchmark;
        }
      }
    } catch (err) {
      if (disposed) return;
      if (
        err?.code === 'DAILY_QUOTA_EXCEEDED' &&
        !useSiteQuotaOnce &&
        !_retryAfterRestore &&
        isVerifiedFirebaseSession() &&
        typeof window !== 'undefined' &&
        window.CS2Firebase?.getState?.()?.byokVault?.ct
      ) {
        const restored = await ensureByokRestoredFromVault({ force: true });
        if (restored && !disposed) {
          retryingRestore = true;
          return runDeepAnalysis({ useSiteQuotaOnce: false }, true);
        }
      }
      if (err?.quota) setQuota(err.quota);
      if (err?.byokError) {
        const recPayload = {
          byokError: true,
          code: err.code || '',
          message: err.message || '',
          byokRecovery: err.byokRecovery || null,
        };
        localState.byokRecoveryPayload = recPayload;
        setByokRecovery(recPayload);
      } else {
        localState.aiError = err?.message || 'Could not generate AI Coach analysis.';
      }
    } finally {
      if (!retryingRestore) {
        localState.aiLoading = false;
        render();
      }
    }
  };

  const hydrate = async () => {
    if (!isAuthenticated()) {
      await restoreSession().catch(() => {});
    }
    if (disposed) return;
    const snap = getState();
    localState.publicUser = isPublicUserSession();
    localState.lobbyMember = isLobbyMemberSession();
    localState.dataSource = resolveEffectiveDataSource(localState.dataSource, {
      publicUser: localState.publicUser,
      lobbyMember: localState.lobbyMember,
    });
    localState.matches = Array.isArray(snap.matches) ? snap.matches : [];
    localState.quota = snap.quota || null;
    localState.byok = snap.byok || null;
    render();

    if (isAuthenticated() && !localState.matches.length && getDriveAccessToken()) {
      try {
        const res = await loadMatchesIndex({ createIfMissing: true });
        if (!disposed && Array.isArray(res?.index?.matches)) {
          localState.matches = res.index.matches;
        }
      } catch {}
    }
    await fetchBenchmark();
  };

  const onClick = async (ev) => {
    const target = ev.target;
    if (!target || !target.closest) return;

    const srcBtn = target.closest('[data-coach-source]');
    if (srcBtn) {
      const nextSrc = resolveEffectiveDataSource(srcBtn.getAttribute('data-coach-source'), {
        publicUser: localState.publicUser,
        lobbyMember: localState.lobbyMember,
      });
      localState.dataSource = nextSrc;
      render();
      return;
    }

    const infoBtn = target.closest('[data-metric-info]');
    if (infoBtn) {
      const mk = infoBtn.getAttribute('data-metric-info') || '';
      const meta = METRIC_META[mk];
      if (meta) {
        const curLocale = getLocale() === 'fa' ? 'fa' : 'en';
        const isFaModal = curLocale === 'fa';
        const detail = meta.info?.[curLocale];
        if (detail) {
          showInfoModal({
            badge: isFaModal ? 'راهنمای شاخص رنک' : 'Rank Benchmark Guide',
            title: getMetricLabel(mk, curLocale),
            sections: [
              { label: isFaModal ? 'این شاخص چیست؟' : 'What is it?', text: detail.what },
              { label: isFaModal ? 'نحوهٔ محاسبه' : 'How it is calculated', text: detail.formula },
              { label: isFaModal ? 'چطور باشد بهتر است؟' : 'What is better?', text: detail.better },
            ],
          });
        }
      }
      return;
    }

    const askMetricBtn = target.closest('[data-coach-ask-metric]');
    if (askMetricBtn) {
      const mk = askMetricBtn.getAttribute('data-coach-ask-metric') || '';
      const lbl = getMetricLabel(mk, getLocale());
      const prompt =
        getLocale() === 'fa'
          ? `شاخص «${lbl}» من را نسبت به هم‌رنک تحلیل کن و یک تمرین عملی برای بهتر شدنش بده.`
          : `Analyze my "${lbl}" benchmark against my current and next rank tier, and give one focused drill.`;
      openChatWithPrompt({
        prompt,
        context: { dataSource: resolveEffectiveDataSource(localState.dataSource, localState), scope: { mode: 'all' } },
      });
      return;
    }

    const starterBtn = target.closest('[data-coach-starter]');
    if (starterBtn) {
      const prompt = starterBtn.getAttribute('data-coach-starter') || '';
      openChatWithPrompt({
        prompt,
        context: { dataSource: resolveEffectiveDataSource(localState.dataSource, localState), scope: { mode: 'all' } },
      });
      return;
    }

    const retryByokBtn = target.closest('[data-chat-action="retry-site-quota"]');
    if (retryByokBtn) {
      await runDeepAnalysis({ useSiteQuotaOnce: true });
      return;
    }

    const actBtn = target.closest('[data-coach-action], [data-action]');
    if (!actBtn) return;
    const act = actBtn.getAttribute('data-coach-action') || actBtn.getAttribute('data-action');
    if (act === 'coach-sign-in') {
      try {
        await signInWithGoogle();
        await hydrate();
      } catch (err) {
        toast(err?.message || 'Sign-in failed', 'danger');
      }
    } else if (act === 'run-analysis') {
      await runDeepAnalysis({ useSiteQuotaOnce: false });
    } else if (act === 'open-chat') {
      openChatWithPrompt({
        prompt: '',
        context: { dataSource: resolveEffectiveDataSource(localState.dataSource, localState), scope: { mode: 'all' } },
      });
    }
  };

  const onChange = (ev) => {
    const target = ev.target;
    if (target?.matches?.('[data-coach-style]')) {
      localState.responseStyle = target.value || 'balanced';
    }
  };

  container.addEventListener('click', onClick);
  container.addEventListener('change', onChange);

  const unsubStore = subscribe(() => {
    if (disposed) return;
    const snap = getState();
    localState.matches = Array.isArray(snap.matches) ? snap.matches : [];
    localState.quota = snap.quota || null;
    localState.byok = snap.byok || null;
    localState.publicUser = isPublicUserSession();
    localState.lobbyMember = isLobbyMemberSession();
    render();
  }, ['matches', 'quota', 'byok', 'session']);

  const unsubDrive = subscribeDriveState(() => {
    if (disposed) return;
    if (getDriveAccessToken() && !getDriveState().loading) {
      void fetchBenchmark();
    }
  });

  render();
  void hydrate();

  return {
    unmount: () => {
      disposed = true;
      container.removeEventListener('click', onClick);
      container.removeEventListener('change', onChange);
      unsubStore();
      unsubDrive();
    },
  };
}
