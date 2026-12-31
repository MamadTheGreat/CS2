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
import { buildCoachSceneContext } from '../core/coach-scene-context.js';
import {
  collectCoachNavActionsFromMessages,
  collectCoachProposalActionsFromMessages,
  executeCoachNavAction,
  executeCoachProposalConfirmation,
  findProposalActionById,
  openCoachStratDiagramOnBoard,
  openCompareMatchById,
  patchChatProposalActionState,
  renderCoachNavActionCardsHtml,
  renderCoachProposalCardsHtml,
} from '../components/coach-actions.js';
import { renderQuotaBarHtml } from '../components/quota-bar.js';
import { addPracticeTodos } from '../components/todo-card.js';
import { mountTrendChart, TREND_METRIC_PRESETS } from '../components/trend-chart.js';

export const COACH_TREND_METRICS = Object.freeze([
  TREND_METRIC_PRESETS.matchRating,
  TREND_METRIC_PRESETS.adr,
  TREND_METRIC_PRESETS.kd,
  TREND_METRIC_PRESETS.hs,
  TREND_METRIC_PRESETS.aimRating,
  TREND_METRIC_PRESETS.ttdMs,
]);

function optFiniteCoach(val, min = 0, max = Infinity) {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

/**
 * Strictly isolates Trend Chart series by active Coach data source.
 * Never merges Personal matches and 5v5 Club matches into one series.
 */
export function buildCoachTrendData(localState = {}) {
  const effectiveSource = resolveEffectiveDataSource(localState.dataSource, {
    publicUser: Boolean(localState.publicUser),
    lobbyMember: Boolean(localState.lobbyMember),
  });
  if (effectiveSource === 'both') {
    return { source: 'both', items: [], isolated: true };
  }
  if (effectiveSource === 'group') {
    const groupSeries = Array.isArray(localState.trendSeriesBySource?.group)
      ? localState.trendSeriesBySource.group
      : [];
    return { source: 'group', items: groupSeries, isolated: true };
  }
  const srvPersonal = Array.isArray(localState.trendSeriesBySource?.personal)
    ? localState.trendSeriesBySource.personal
    : null;
  if (srvPersonal && srvPersonal.length > 0) {
    return { source: 'personal', items: srvPersonal, isolated: true };
  }
  const fallbackPersonal = (Array.isArray(localState.matches) ? localState.matches : []).map((m, idx) => {
    const st = m?.stats && typeof m.stats === 'object' ? m.stats : {};
    const kills = Math.max(0, Number(st.kills) || 0);
    const deaths = Math.max(0, Number(st.deaths) || 0);
    const adrVal = optFiniteCoach(st.adr, 0.01, 500);
    const kdVal = deaths > 0 ? Math.round((kills / deaths) * 100) / 100 : (kills > 0 ? kills : null);
    const hsVal = kills > 0 ? optFiniteCoach(st.hs, 0, 100) : null;
    const aimVal = optFiniteCoach(m?.aimMechanics?.aim_rating, 0, 100);
    const ttdVal = optFiniteCoach(m?.aimMechanics?.time_to_damage_ms, 1, 5000);
    const matchRatingVal = optFiniteCoach(m?.matchRating?.overall ?? m?.match_rating?.overall ?? m?.matchRating, 0, 5);
    const s1 = m?.team1Score;
    const s2 = m?.team2Score;
    return {
      id: String(m?.id || `cp_${idx}`),
      date: String(m?.date || m?.createdAt || ''),
      mapName: String(m?.mapName || ''),
      result: String(m?.result || '').toUpperCase(),
      score: Number.isFinite(Number(s1)) && Number.isFinite(Number(s2)) ? `${s1}:${s2}` : '',
      adr: adrVal === null ? null : Math.round(adrVal * 10) / 10,
      kd: kdVal,
      hs: hsVal === null ? null : Math.round(hsVal * 10) / 10,
      aimRating: aimVal === null ? null : Math.round(aimVal * 10) / 10,
      ttdMs: ttdVal === null ? null : Math.round(ttdVal),
      matchRating: matchRatingVal === null ? null : Math.round(matchRatingVal * 100) / 100,
    };
  });
  return { source: 'personal', items: fallbackPersonal, isolated: true };
}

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

const AIM_METRIC_META = Object.freeze({
  aim_rating: {
    en: 'Aim Rating',
    fa: 'امتیاز ایم',
    unit: '',
    decimals: 1,
    polarity: 'higher_better',
    info: {
      fa: {
        what: 'امتیاز ترکیبی مکانیک‌های شلیک شما بر اساس واکنش، توقف دقیق، پیش‌نشانه‌گیری و دقت دوئل‌ها.',
        formula: 'میانگین وزنی ۴ شاخص مکانیکی (TTD، Counter-Strafe، Crosshair Placement و دقت شلیک) در مقیاس ۰ تا ۱۰۰.',
        better: 'هرچه بیشتر باشد بهتر است (عدد بالاتر نشان‌دهندهٔ کنترل مکانیکی دقیق‌تر نسبت به هم‌رنک است).',
      },
      en: {
        what: 'Composite shooting mechanics score combining reaction speed, movement stop discipline, crosshair placement, and duel accuracy.',
        formula: 'Weighted blend of verified v4 aim telemetry (TTD, Counter-Strafe, Crosshair Placement, and accuracy) on a 0–100 scale.',
        better: 'Higher is better (tracks clean mechanical consistency against players at your target rank).',
      },
    },
  },
  time_to_damage_ms: {
    en: 'Time to Damage',
    fa: 'زمان تا اولین دمیج (TTD)',
    unit: 'ms',
    decimals: 0,
    polarity: 'lower_better',
    info: {
      fa: {
        what: 'میانگین زمانی که از لحظهٔ دیده‌شدن حریف تا وارد شدن اولین دمیج شما طول می‌کشد (به‌همراه زمان تا اولین شلیک — TTFS).',
        formula: 'اولویت با دادهٔ رسمی خط دید (spotted_by) است و در نبود آن دوئل‌های پشت اسموک، وال‌بنگ، فلش و اختلاف طبقه فیلتر می‌شوند. سطح اطمینان (بالا/متوسط/کم/ناموجود) صادقانه نمایش داده می‌شود.',
        better: 'هرچه کمتر باشد بهتر است (TTD و TTFS پایین‌تر یعنی واکنش سریع‌تر در دوئل‌های تمیز بدون مانع).',
      },
      en: {
        what: 'Average elapsed time from spotting an enemy to dealing your first point of damage (alongside Time to First Shot — TTFS).',
        formula: 'Prioritizes engine spotted_by visibility and occlusion-filters smoke, wallbang, blind, and vertical floor splits when absent. Reports honest High/Medium/Low/Unavailable confidence.',
        better: 'Lower is better (faster TTD & TTFS wins open peeks before opponents can adjust).',
      },
    },
  },
  counter_strafe_pct: {
    en: 'Counter-Strafe %',
    fa: 'دقت توقف (Counter-Strafe)',
    unit: '%',
    decimals: 1,
    polarity: 'higher_better',
    info: {
      fa: {
        what: 'درصد شلیک‌هایی که دقیقاً پس از توقف کامل (یا با سرعت بسیار کم) انجام شده‌اند تا پخش‌شدن تیر به حداقل برسد.',
        formula: '(تعداد شلیک‌های انجام‌شده در سرعت مجاز ÷ کل شلیک‌های سنجش‌شده با رایفل/پیستول) × ۱۰۰.',
        better: 'هرچه بیشتر باشد بهتر است (بالای ۸۰٪ یعنی تقریباً همیشه هنگام شلیک پایدار و دقیق هستید).',
      },
      en: {
        what: 'Percentage of eligible gunshots fired at near-zero movement speed for full weapon accuracy.',
        formula: '(Shots fired within accurate velocity threshold ÷ total evaluated shots) × 100.',
        better: 'Higher is better (80%+ reflects disciplined stopping before pulling the trigger).',
      },
    },
  },
  crosshair_placement_deg: {
    en: 'Crosshair Placement',
    fa: 'پیش‌نشانه‌گیری (زاویه)',
    unit: '°',
    decimals: 1,
    polarity: 'lower_better',
    info: {
      fa: {
        what: 'میانگین زاویهٔ انحراف کراس‌هیر شما نسبت به سر حریف درست پیش از شروع درگیری (بر حسب درجه).',
        formula: 'میانگین وزنی اختلاف زاویهٔ دید بازیکن تا موقعیت دشمن در لحظهٔ برخورد دوئل‌ها.',
        better: 'هرچه کمتر باشد بهتر است (زاویهٔ کمتر یعنی بدون نیاز به فلیک بزرگ، مستقیم روی هدف شلیک می‌کنید).',
      },
      en: {
        what: 'Average angular error between your crosshair and the enemy at engagement onset (in degrees).',
        formula: 'Duel-weighted mean angle offset between player view vector and target head/center when spotted.',
        better: 'Lower is better (tighter pre-aim cuts down large flicks and speeds up kills).',
      },
    },
  },
});

const AIM_METRIC_ORDER = Object.keys(AIM_METRIC_META);
const METRIC_ORDER = Object.keys(METRIC_META);

function getAnyMetricMeta(key) {
  return METRIC_META[key] || AIM_METRIC_META[key] || null;
}

function toFaDigitsLocal(str) {
  return String(str).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
}

function locFmtDigits(val, locale) {
  const s = locale === 'fa' ? toFaDigitsLocal(String(val ?? '')) : String(val ?? '');
  return s;
}

function locFmtNum(val, decimals, locale) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  const fixed = n.toFixed(Math.max(0, Number(decimals) || 0));
  return locale === 'fa' ? toFaDigitsLocal(fixed) : fixed;
}

function locFmtSignedDelta(val, decimals, suffix, locale) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n).toFixed(Math.max(0, Number(decimals) || 0));
  const sign = n > 1e-6 ? '+' : n < -1e-6 ? '−' : '';
  const body = `${sign}${abs}${suffix || ''}`;
  return locale === 'fa' ? toFaDigitsLocal(body) : body;
}

export function getMetricLabel(key, locale = getLocale()) {
  const meta = getAnyMetricMeta(key);
  if (!meta) return String(key || '');
  return locale === 'fa' ? meta.fa : meta.en;
}

export function isLowerBetterMetric(metric) {
  return metric?.polarity === 'lower_better' || getAnyMetricMeta(metric?.key)?.polarity === 'lower_better';
}

export function formatBenchmarkValue(metric, rawVal, locale = getLocale()) {
  if (rawVal === null || rawVal === undefined || !Number.isFinite(Number(rawVal))) return '—';
  const meta = getAnyMetricMeta(metric?.key) || { decimals: 1, unit: '' };
  const rawUnit = metric?.unit !== undefined ? metric.unit : meta.unit;
  const suffix = rawUnit === '%' || rawUnit === 'pct'
    ? '%'
    : rawUnit === 'ms'
      ? ' ms'
      : rawUnit === '°' || rawUnit === 'deg'
        ? '°'
        : '';
  return `${locFmtNum(rawVal, meta.decimals, locale)}${suffix}`;
}

export function computeMetricBarVisual(metric, locale = getLocale()) {
  if (!metric || metric.status === 'insufficient_data' || metric.playerValue == null) {
    return { pct: 0, fillClass: '', deltaClass: 'coach-delta--even', deltaText: '—' };
  }
  const lowerBetter = isLowerBetterMetric(metric);
  const val = Number(metric.playerValue);
  const cur = Number(metric.currentTierTarget ?? val);
  const next = Number(metric.nextTierTarget ?? cur);
  const deltaCur = Number(metric.deltaCurrent ?? val - cur);
  const meta = getAnyMetricMeta(metric.key) || { decimals: 1, unit: '' };
  const rawUnit = metric.unit !== undefined ? metric.unit : meta.unit;
  const suffix = rawUnit === '%' || rawUnit === 'pct'
    ? '%'
    : rawUnit === 'ms'
      ? ' ms'
      : rawUnit === '°' || rawUnit === 'deg'
        ? '°'
        : '';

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
    deltaText: locFmtSignedDelta(deltaCur, meta.decimals, suffix, locale),
    lowerBetter,
  };
}

function trAimCoach(locale, key, vars, fallback) {
  if (getLocale() === locale) {
    const resolved = t(key, vars || {}, '');
    if (resolved && resolved !== key) return resolved;
  }
  return fallback;
}

function insufficientReasonText(reason, isFa) {
  const loc = isFa ? 'fa' : 'en';
  switch (String(reason || '')) {
    case 'no_matches':
      return isFa ? 'هنوز بازی ثبت نشده' : 'No matches logged yet';
    case 'min_2_valid_demos':
      return isFa ? 'نیازمند حداقل ۲ دموی معتبر' : 'Needs ≥ 2 valid demos';
    case 'min_4_clutch_attempts':
      return isFa ? 'نیازمند حداقل ۴ کلاچ' : 'Needs ≥ 4 clutch attempts';
    case 'zero_deaths':
      return isFa ? 'مرگی ثبت نشده' : '0 deaths recorded';
    case 'no_aim_demo_metrics':
      return trAimCoach(loc, 'aimMechanics.reasonNoAimMetrics', null, isFa ? 'نیازمند تحلیل دموی جدید' : 'Requires newly analyzed demo');
    case 'metric_unavailable':
      return trAimCoach(loc, 'aimMechanics.reasonMetricUnavailable', null, isFa ? 'در این دمو ثبت نشده' : 'Not recorded in demo');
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

  const dualData = dataSource === 'both' ? (localState.dualData || null) : null;
  const dualPersonalMap = new Map(
    (Array.isArray(dualData?.personalRankBenchmark?.metrics) ? dualData.personalRankBenchmark.metrics : []).map((x) => [x.key, x])
  );
  const dualGroupMap = new Map(
    (Array.isArray(dualData?.groupRankBenchmark?.metrics) ? dualData.groupRankBenchmark.metrics : []).map((x) => [x.key, x])
  );

  const metricsHtml = orderedMetrics
    .map((m) => {
      const label = getMetricLabel(m.key, locale);
      const lowerBetter = isLowerBetterMetric(m);
      const infoAriaLabel = isFa ? `توضیح شاخص ${label}` : `About ${label}`;
      const vis = computeMetricBarVisual(m, locale);
      const isInsuff = m.status === 'insufficient_data' || m.playerValue == null;

      const pDual = dualPersonalMap.get(m.key);
      const gDual = dualGroupMap.get(m.key);
      const metricCompareHtml = (dataSource === 'both' && (pDual || gDual))
        ? `<div class="coach-metric-compare">
            <div class="coach-metric-compare__cell">
              <span>${esc(isFa ? 'شخصی' : 'Personal')}</span>
              <strong class="dir-ltr">${esc(pDual?.playerValue != null ? formatBenchmarkValue(pDual, pDual.playerValue, locale) : '—')}</strong>
            </div>
            <div class="coach-metric-compare__cell">
              <span>${esc(isFa ? 'کلاب ۵v۵' : '5v5 Club')}</span>
              <strong class="dir-ltr">${esc(gDual?.playerValue != null ? formatBenchmarkValue(gDual, gDual.playerValue, locale) : '—')}</strong>
            </div>
          </div>`
        : '';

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
                  <strong class="coach-metric-card__val">${esc(formatBenchmarkValue(m, m.playerValue, locale))}</strong>
                  <span class="coach-metric-card__delta ${vis.deltaClass}">${esc(vis.deltaText)}</span>
                </div>
                <div class="coach-bar" aria-label="${esc(label)}">
                  <div class="coach-bar__fill ${vis.fillClass}" style="width:${vis.pct}%"></div>
                </div>
                <div class="coach-metric-card__targets">
                  <span>${esc(isFa ? 'هم‌رنک' : 'Tier')}: ${esc(formatBenchmarkValue(m, m.currentTierTarget, locale))}</span>
                  <span>${esc(isFa ? 'بعدی' : 'Next')}: ${esc(formatBenchmarkValue(m, m.nextTierTarget, locale))}</span>
                </div>
                <span class="text-2xs text-secondary">${esc(statusBadgeText(m.status, isFa))}${m.preliminarySample ? ` · ${esc(isFa ? 'نمونه اولیه' : 'Preliminary')}` : ''}</span>`
          }
          ${metricCompareHtml}
        </article>`;
    })
    .join('');

  const aimBench = dataSource === 'both'
    ? (dualData?.personalRankBenchmark?.aimMechanics || bench?.aimMechanics || null)
    : (dataSource === 'personal' ? (bench?.aimMechanics || null) : null);
  const aimSectionHtml = (() => {
    if (dataSource === 'group') return '';
    const aimRawList = Array.isArray(aimBench?.metrics) ? aimBench.metrics : [];
    const aimByKey = new Map(aimRawList.map((m) => [m.key, m]));
    const orderedAim = AIM_METRIC_ORDER.map((k) => aimByKey.get(k) || {
      key: k,
      status: 'insufficient_data',
      insufficientReason: 'no_aim_demo_metrics',
    });
    const hasAimData = Boolean(aimBench?.hasData);
    const demosAimCount = Math.max(0, Number(aimBench?.demosWithAimMetrics ?? 0));
    const prelimTag = trAimCoach(locale, 'aimMechanics.coachPreliminary', null, isFa ? 'نمونهٔ اولیه' : 'Preliminary');
    const sampleNote = hasAimData
      ? `${trAimCoach(
          locale,
          'aimMechanics.coachDemosCount',
          { count: locFmtDigits(demosAimCount, locale) },
          isFa
            ? `${locFmtDigits(demosAimCount, locale)} دمو با تله‌متری ایم`
            : `${demosAimCount} demo${demosAimCount === 1 ? '' : 's'} with aim telemetry`
        )}${aimBench?.preliminarySample ? ` · ${prelimTag}` : ''}`
      : trAimCoach(locale, 'aimMechanics.coachNoTelemetry', null, isFa ? 'تله‌متری مکانیکی هنوز ثبت نشده' : 'No aim telemetry yet');
    const aimCardsHtml = orderedAim.map((m) => {
      const label = getMetricLabel(m.key, locale);
      const lowerBetter = isLowerBetterMetric(m);
      const infoAriaLabel = isFa ? `توضیح شاخص ${label}` : `About ${label}`;
      const vis = computeMetricBarVisual(m, locale);
      const isInsuff = m.status === 'insufficient_data' || m.playerValue == null;

      let ttdMetaHtml = '';
      if (m.key === 'time_to_damage_ms') {
        const rawConf = String(m.ttdConfidence || aimBench?.ttdConfidence || '').trim().toLowerCase();
        const ttdConf = ['high', 'medium', 'low', 'unavailable'].includes(rawConf) ? rawConf : null;
        const ttfsRaw = m.timeToFirstShotMs ?? aimBench?.timeToFirstShotMs ?? null;
        const ttfsNum = ttfsRaw !== null && ttfsRaw !== undefined && Number.isFinite(Number(ttfsRaw)) ? Number(ttfsRaw) : null;

        let confBadgeHtml = '';
        if (ttdConf) {
          const cap = ttdConf.charAt(0).toUpperCase() + ttdConf.slice(1);
          const lblFallback = {
            high: isFa ? 'اطمینان: بالا' : 'Confidence: High',
            medium: isFa ? 'اطمینان: متوسط' : 'Confidence: Medium',
            low: isFa ? 'اطمینان: کم' : 'Confidence: Low',
            unavailable: isFa ? 'اطمینان: ناموجود' : 'Confidence: Unavailable',
          };
          const tipFallback = {
            high: isFa
              ? 'دادهٔ رسمی خط دید (spotted_by) در اکثریت دوئل‌ها موجود است.'
              : 'Official spotted_by visibility covered most duels.',
            medium: isFa
              ? 'فیلتر هندسی بدون spotted_by روی حداقل ۸ دوئل تمیز.'
              : 'Occlusion-filtered geometry across 8+ clean duels.',
            low: isFa
              ? 'نمونهٔ محدود (۵ تا ۷ دوئل تمیز بدون spotted_by).'
              : 'Limited clean sample (5–7 duels without spotted_by).',
            unavailable: isFa
              ? 'کمتر از ۵ دوئل تمیز ثبت شد؛ برای جلوگیری از خطا، عدد TTD حذف شده است.'
              : 'Fewer than 5 clean duels recorded; TTD omitted to prevent inflation.',
          };
          const confLabel = trAimCoach(locale, `aimMechanics.ttdConfidence${cap}`, null, lblFallback[ttdConf]);
          let confTip = trAimCoach(locale, `aimMechanics.ttdConfidence${cap}Tip`, null, tipFallback[ttdConf]);
          const bd = m.ttdSourceBreakdown || aimBench?.ttdSourceBreakdown || null;
          if (bd && typeof bd === 'object') {
            const spottedN = locFmtDigits(Number(bd.spotted_by || 0), locale);
            const geomN = locFmtDigits(Number(bd.geometry_fallback || 0), locale);
            const filtN = locFmtDigits(
              Number(bd.filtered_smoke || 0) + Number(bd.filtered_wallbang || 0) + Number(bd.filtered_blind || 0) + Number(bd.filtered_z_band || 0),
              locale
            );
            const detail = trAimCoach(
              locale,
              'aimMechanics.ttdBreakdownDetail',
              { spotted: spottedN, geom: geomN, filtered: filtN },
              isFa
                ? `spotted_by: ${spottedN} · هندسی: ${geomN} · فیلترشده: ${filtN}`
                : `spotted_by: ${spottedN} · geometry: ${geomN} · filtered: ${filtN}`
            );
            confTip = `${confTip} (${detail})`;
          }
          confBadgeHtml = `<span class="coach-aim-confidence coach-aim-confidence--${esc(ttdConf)}" data-ttd-confidence="${esc(ttdConf)}" title="${esc(confTip)}" aria-label="${esc(confTip)}">${esc(confLabel)}</span>`;
        }

        let ttfsHtml = '';
        if (ttfsNum !== null) {
          const ttfsStr = locFmtNum(ttfsNum, 0, locale);
          const ttfsLabel = trAimCoach(
            locale,
            'aimMechanics.timeToFirstShotShort',
            { ms: ttfsStr },
            isFa ? `اولین شلیک: ${ttfsStr} ms` : `First shot: ${ttfsStr} ms`
          );
          ttfsHtml = `<span class="coach-aim-ttfs num" data-coach-ttfs>${esc(ttfsLabel)}</span>`;
        }

        if (confBadgeHtml || ttfsHtml) {
          ttdMetaHtml = `<div class="coach-aim-ttd-meta" data-coach-ttd-meta>${confBadgeHtml}${ttfsHtml}</div>`;
        }
      }

      return `
        <article class="coach-metric-card coach-aim-card" data-aim-metric-key="${esc(m.key)}" data-lower-better="${lowerBetter ? 'true' : 'false'}">
          <div class="coach-metric-card__top">
            <span class="coach-metric-card__label">${esc(label)}</span>
            <button type="button" class="coach-aim-info-btn" data-metric-info="${esc(m.key)}" aria-label="${esc(infoAriaLabel)}" title="${esc(infoAriaLabel)}">i</button>
          </div>
          ${
            isInsuff
              ? `
                <div class="coach-metric-card__val text-muted">—</div>
                ${ttdMetaHtml}
                <p class="text-xs text-muted">${esc(insufficientReasonText(m.insufficientReason, isFa))}</p>`
              : `
                <div class="coach-metric-card__value-row">
                  <strong class="coach-metric-card__val dir-ltr">${esc(formatBenchmarkValue(m, m.playerValue, locale))}</strong>
                  <span class="coach-metric-card__delta dir-ltr ${vis.deltaClass}">${esc(vis.deltaText)}</span>
                </div>
                <div class="coach-bar" aria-label="${esc(label)}">
                  <div class="coach-bar__fill ${vis.fillClass}" style="width:${vis.pct}%"></div>
                </div>
                <div class="coach-metric-card__targets">
                  <span>${esc(isFa ? 'هم‌رنک' : 'Tier')}: ${esc(formatBenchmarkValue(m, m.currentTierTarget, locale))}</span>
                  <span>${esc(isFa ? 'بعدی' : 'Next')}: ${esc(formatBenchmarkValue(m, m.nextTierTarget, locale))}</span>
                </div>
                ${ttdMetaHtml}
                <span class="text-2xs text-secondary">${esc(statusBadgeText(m.status, isFa))}${m.preliminarySample ? ` · ${esc(prelimTag)}` : ''}</span>`
          }
        </article>`;
    }).join('');

    const askWeakestAimBtn = hasAimData && aimBench?.weakestAimMetric
      ? `<button type="button" class="btn btn--outline btn--sm" data-coach-ask-metric="${esc(aimBench.weakestAimMetric)}">${esc(trAimCoach(locale, 'aimMechanics.coachDrillWeakest', null, isFa ? 'تمرین برای ضعیف‌ترین ایم' : 'Drill weakest aim metric'))}</button>`
      : '';
    const sectionTitle = trAimCoach(locale, 'aimMechanics.coachSectionTitle', null, isFa ? 'مکانیک‌های ایم (تحلیل دمو)' : 'Aim Mechanics Benchmarks');
    const personalOnlySuffix = dataSource === 'both'
      ? ` · ${trAimCoach(locale, 'aimMechanics.coachPersonalOnly', null, isFa ? 'فقط دموهای شخصی' : 'Personal demos only')}`
      : '';
    const emptyMsg = trAimCoach(
      locale,
      'aimMechanics.coachEmptyState',
      null,
      isFa
        ? 'برای مقایسهٔ Aim Rating، Time to Damage، Counter-Strafe و Crosshair Placement با هم‌رنک، حداقل یک دمو با داده‌های مکانیکی جدید تحلیل کنید. هیچ عددی حدس زده نمی‌شود.'
        : 'Analyze at least one demo with mechanical telemetry to compare Aim Rating, Time to Damage, Counter-Strafe %, and Crosshair Placement against your rank tier. No values are guessed.'
    );

    return `
      <section class="coach-aim-section stack stack--sm" data-coach-aim-section>
        <div class="coach-aim-section__head">
          <div class="stack stack--xs">
            <h2 class="text-sm">${esc(sectionTitle)}</h2>
            <p class="text-2xs text-muted">${esc(sampleNote)}${esc(personalOnlySuffix)}</p>
          </div>
          ${askWeakestAimBtn}
        </div>
        ${
          hasAimData
            ? `<div class="coach-aim-grid">${aimCardsHtml}</div>`
            : `<div class="coach-aim-empty" data-coach-aim-empty>
                <p class="text-xs text-secondary">${esc(emptyMsg)}</p>
                <div class="coach-aim-grid">${aimCardsHtml}</div>
              </div>`
        }
      </section>`;
  })();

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
          ? (() => {
              const drills = analysis.drillPlan;
              const selectedSet = new Set(Array.isArray(localState.selectedDrillIdx) ? localState.selectedDrillIdx : []);
              const savedSet = new Set(Array.isArray(localState.savedDrillIdx) ? localState.savedDrillIdx : []);
              const unsavedCount = drills.filter((_, idx) => !savedSet.has(idx)).length;
              const selectedUnsaved = drills.filter((_, idx) => selectedSet.has(idx) && !savedSet.has(idx));
              const allSelected = unsavedCount > 0 && selectedUnsaved.length === unsavedCount;
              return `
              <div class="coach-report-box coach-drills-box">
                <div class="coach-drills-head">
                  <div>
                    <h4 class="text-sm">${esc(isFa ? 'برنامه تمرینی پیشنهادی' : 'Targeted Drill Plan')}</h4>
                    <p class="text-2xs text-muted">${esc(
                      isFa
                        ? 'موارد دلخواه را تیک بزنید و به لیست تمرین (To-Do) داشبورد اضافه کنید.'
                        : 'Select drills to add directly to your dashboard Practice To-Do List.'
                    )}</p>
                  </div>
                  ${
                    unsavedCount > 1
                      ? `<button type="button" class="btn btn--ghost btn--sm" data-coach-action="toggle-all-drills"${localState.savingDrills ? ' disabled' : ''}>${esc(
                          allSelected
                            ? (isFa ? 'لغو انتخاب همه' : 'Clear all')
                            : (isFa ? 'انتخاب همه' : 'Select all')
                        )}</button>`
                      : ''
                  }
                </div>
                <div class="coach-drills-list" role="group" aria-label="${esc(isFa ? 'انتخاب تمرین‌ها برای لیست کارها' : 'Select drills for to-do list')}">
                  ${drills
                    .map((drillText, idx) => {
                      const isSaved = savedSet.has(idx);
                      const isSelected = selectedSet.has(idx) && !isSaved;
                      const cls = isSaved
                        ? 'coach-drill-item is-saved'
                        : isSelected
                          ? 'coach-drill-item is-selected'
                          : 'coach-drill-item';
                      return `
                        <label class="${cls}">
                          <input
                            type="checkbox"
                            class="coach-drill-item__check"
                            data-coach-drill-toggle="${idx}"
                            ${isSelected ? 'checked' : ''}
                            ${isSaved || localState.savingDrills ? 'disabled' : ''}
                          >
                          <span class="coach-drill-item__text">${esc(drillText)}</span>
                          ${isSaved ? `<span class="status-label status-label--ok">${esc(isFa ? 'اضافه شد' : 'Added')}</span>` : ''}
                        </label>`;
                    })
                    .join('')}
                </div>
                <div class="coach-drills-foot">
                  ${
                    savedSet.size > 0
                      ? `<a class="btn btn--ghost btn--sm" href="/dashboard" data-nav-link>${esc(isFa ? 'مشاهده در داشبورد' : 'View on Dashboard')}</a>`
                      : ''
                  }
                  ${
                    unsavedCount > 0
                      ? `<button type="button" class="btn btn--primary btn--sm" data-coach-action="save-drills-todo"${selectedUnsaved.length === 0 || localState.savingDrills ? ' disabled' : ''}>${esc(
                          localState.savingDrills
                            ? (isFa ? 'در حال افزودن...' : 'Adding...')
                            : isFa
                              ? `افزودن به To-Do (${fmtDigits(selectedUnsaved.length)})`
                              : `Add to To-Do (${selectedUnsaved.length})`
                        )}</button>`
                      : `<span class="text-xs text-muted">${esc(isFa ? 'همهٔ تمرین‌ها به لیست اضافه شدند.' : 'All drills added to your list.')}</span>`
                  }
                </div>
              </div>`;
            })()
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
      ${(() => {
        const rawSources = String(analysis.dataSourcesNote || '');
        const inlineTech = [];
        const cleanSources = rawSources
          .replace(/\[TECH_DETAILS\]([\s\S]*?)\[\/TECH_DETAILS\]/gi, (_, inner) => {
            const tr = String(inner || '').trim();
            if (tr) inlineTech.push(tr);
            return '';
          })
          .trim();
        const extraTech = String(analysis.technicalDetails || '').trim();
        const allTech = [extraTech, ...inlineTech].filter(Boolean).join('\n');
        return `${cleanSources ? `<p class="text-2xs text-muted">${esc(cleanSources)}</p>` : ''}${
          allTech
            ? `<details class="chat-tech-details coach-tech-details"><summary class="chat-tech-details__summary">${esc(isFa ? 'جزئیات فنی و ارجاعات دمو' : 'Technical details & demo refs')}</summary><div class="chat-tech-details__body dir-ltr">${esc(allTech).replace(/\n/g, '<br>')}</div></details>`
            : ''
        }`;
      })()}`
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

  const sampleMeta = localState.sampleMeta || null;
  const sourceLabelText = dataSource === 'group'
    ? (isFa ? 'کلاب ۵v۵' : '5v5 Club')
    : dataSource === 'both'
      ? (isFa ? 'مقایسه دوگانه' : 'Compare Both')
      : (isFa ? 'شخصی' : 'Personal');
  const sourceSampleText = (() => {
    if (localState.benchmarkLoading && !bench) {
      return isFa ? 'در حال بارگذاری...' : 'Loading...';
    }
    if (dataSource === 'group') {
      const g = Number(sampleMeta?.groupGames ?? 0);
      return isFa ? `${fmtDigits(g)} بازی کلاب` : `${g} club matches`;
    }
    if (dataSource === 'both') {
      const p = Number(sampleMeta?.personalGames ?? 0);
      const g = Number(sampleMeta?.groupGames ?? 0);
      return isFa
        ? `شخصی: ${fmtDigits(p)} · کلاب: ${fmtDigits(g)}`
        : `Personal: ${p} · Club: ${g}`;
    }
    const p = Number(sampleMeta?.personalGames ?? localState.matches?.length ?? 0);
    return isFa ? `${fmtDigits(p)} بازی شخصی` : `${p} personal matches`;
  })();

  const dualCompareHtml = (() => {
    if (dataSource !== 'both') return '';
    const cmp = dualData?.dualComparison || null;
    if (localState.benchmarkLoading && !cmp) {
      return `<section class="coach-dual-card">
        <div class="skeleton" style="height:110px;width:100%"></div>
      </section>`;
    }
    if (!cmp) return '';
    const gGames = Number(cmp.group_games ?? sampleMeta?.groupGames ?? 0);
    const pGames = Number(cmp.personal_games ?? sampleMeta?.personalGames ?? 0);
    const fmtDualCell = (val, unit) => {
      if (val == null || !Number.isFinite(Number(val))) return '—';
      const n = Number(val);
      if (unit === 'games') return fmtDigits(Math.round(n));
      if (unit === 'percent') return `${fmtNum(n, 1)}%`;
      if (unit === 'ratio') return fmtNum(n, 2);
      return fmtNum(n, 1);
    };
    const coreRows = cmp.core_comparison && typeof cmp.core_comparison === 'object'
      ? Object.values(cmp.core_comparison)
      : [];
    const sharedMaps = Array.isArray(cmp.shared_maps_comparison) ? cmp.shared_maps_comparison : [];

    return `<section class="coach-dual-card">
      <div class="coach-dual-head">
        <div class="stack stack--xs">
          <h2 class="text-sm">${esc(isFa ? 'مقایسه کنار هم: شخصی در برابر کلاب ۵v۵' : 'Side-by-Side: Personal vs 5v5 Club')}</h2>
          <p class="text-2xs text-muted">${esc(cmp.note || (isFa ? 'این دو کارنامه به‌صورت مجزا مقایسه می‌شوند و هیچ‌گاه با هم جمع نمی‌شوند.' : 'Both records are compared separately without ever merging or summing matches.'))}</p>
        </div>
        <div class="coach-dual-counts">
          <span class="coach-source-pill coach-source-pill--personal">${esc(isFa ? `شخصی: ${fmtDigits(pGames)} بازی` : `Personal: ${pGames}`)}</span>
          <span class="coach-source-pill coach-source-pill--group">${esc(isFa ? `کلاب ۵v۵: ${fmtDigits(gGames)} بازی` : `5v5 Club: ${gGames}`)}</span>
        </div>
      </div>
      ${
        cmp.status === 'insufficient_data' || !coreRows.length
          ? `<p class="text-xs text-muted">${esc(cmp.reason || (isFa ? 'برای مقایسه دوگانه، حداقل یک بازی در هر دو منبع لازم است.' : 'At least one match in each source is required for dual comparison.'))}</p>`
          : `<div class="coach-dual-table-wrap">
              <table class="coach-dual-table">
                <thead>
                  <tr>
                    <th>${esc(isFa ? 'شاخص' : 'Metric')}</th>
                    <th class="is-num">${esc(isFa ? 'شخصی (استیم)' : 'Personal')}</th>
                    <th class="is-num">${esc(isFa ? 'کلاب ۵v۵' : '5v5 Club')}</th>
                    <th class="is-num">${esc(isFa ? 'تفاوت (شخصی − کلاب)' : 'Delta (Personal − Club)')}</th>
                  </tr>
                </thead>
                <tbody>
                  ${coreRows.map((row) => {
                    const pVal = row.personal_value ?? row.personal_steam ?? null;
                    const gVal = row.group_value ?? row.group_5v5 ?? null;
                    const delta = row.delta_personal_minus_group;
                    const dec = row.unit === 'games' ? 0 : row.unit === 'ratio' ? 2 : 1;
                    const suffix = row.unit === 'percent' ? '%' : '';
                    const dCls = delta == null || Math.abs(Number(delta)) < 1e-4
                      ? 'coach-delta--even'
                      : Number(delta) > 0
                        ? 'coach-delta--pos'
                        : 'coach-delta--neg';
                    return `<tr>
                      <td>${esc(isFa ? (row.label_fa || row.label || row.key) : (row.label_en || row.label || row.key))}</td>
                      <td class="is-num">${esc(fmtDualCell(pVal, row.unit))}</td>
                      <td class="is-num">${esc(fmtDualCell(gVal, row.unit))}</td>
                      <td class="is-num ${dCls}">${esc(delta == null ? '—' : fmtSignedDelta(Number(delta), dec, suffix))}</td>
                    </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>
            ${
              sharedMaps.length
                ? `<div class="coach-dual-maps">
                    <span class="text-2xs text-muted">${esc(isFa ? 'مپ‌های مشترک' : 'Shared Maps')}</span>
                    ${sharedMaps.map((sm) => `<div class="coach-dual-map-row">
                      <strong class="entity-name-ltr">${esc(sm.map_name)}</strong>
                      <span class="text-xs text-secondary dir-ltr">P: ${esc(sm.personal_steam?.adr_avg ?? '—')} ADR · ${esc(sm.personal_steam?.kd ?? '—')} K/D (${esc(sm.personal_steam?.games ?? 0)})</span>
                      <span class="text-xs text-secondary dir-ltr">5v5: ${esc(sm.group_5v5?.adr_avg ?? '—')} ADR · ${esc(sm.group_5v5?.kd ?? '—')} K/D (${esc(sm.group_5v5?.games ?? 0)})</span>
                    </div>`).join('')}
                  </div>`
                : ''
            }`
      }
    </section>`;
  })();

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
          <div class="cluster" style="gap:8px;flex-wrap:wrap">
            <span class="text-2xs text-muted">${esc(isFa ? 'سطح هدف فعلی' : 'Target Rank Tier')}</span>
            <span class="coach-source-pill coach-source-pill--${esc(dataSource)}">${esc(sourceLabelText)} · ${esc(sourceSampleText)}</span>
          </div>
          <strong class="text-sm">${esc(currentTier)} → ${esc(nextTier)}</strong>
        </div>
        <div class="coach-tier-strip__pills">
          <span class="coach-pace-good">${esc(isFa ? 'بالاتر از رنک' : 'Above Tier')}: ${esc(fmtDigits(summary.metricsAboveCurrent ?? 0))}</span>
          <span class="coach-pace-warn">${esc(isFa ? 'بالاتر از بعدی' : 'Above Next')}: ${esc(fmtDigits(summary.metricsAboveNextTier ?? 0))}</span>
          <span class="coach-pace-bad">${esc(isFa ? 'زیر هدف' : 'Below Tier')}: ${esc(fmtDigits(summary.metricsBelowCurrent ?? 0))}</span>
        </div>
      </section>

      ${dualCompareHtml}

      <section class="coach-highlights">
        ${renderHighlight(strong, 'strong')}
        ${renderHighlight(gap, 'gap')}
      </section>

      <section class="stack stack--sm">
        <div class="cluster" style="justify-content:space-between">
          <h2 class="text-sm">${esc(isFa ? `معیار رنک ۹ شاخصی (${sourceLabelText})` : `9-Metric Rank Benchmarks (${sourceLabelText})`)}</h2>
          <a class="text-xs text-muted" href="/settings" data-nav-link>${esc(isFa ? 'تنظیم رنک و نقش' : 'Edit Rank & Role')}</a>
        </div>
        <div class="coach-metrics-grid">${metricsHtml}</div>
      </section>

      ${aimSectionHtml}

      ${
        dataSource === 'both'
          ? `<section class="coach-trend-both-note" data-coach-trend-source="both-isolated">
              <div class="stack stack--xs">
                <h2 class="text-sm">${esc(isFa ? 'نمودار روند تاریخی (ایزوله)' : 'Historical Trend Chart (Isolated)')}</h2>
                <p class="text-xs text-secondary">${esc(
                  isFa
                    ? 'برای جلوگیری از ترکیب داده‌های شخصی و کلاب ۵v۵، نمودار روند فقط برای یکی از دو حالت مجزا نمایش داده می‌شود.'
                    : 'To avoid mixing Personal and 5v5 Club matches, switch to either source to inspect its isolated trend chart.'
                )}</p>
              </div>
              <div class="cluster">
                <button type="button" class="btn btn--outline btn--sm" data-coach-source="personal">${esc(isFa ? 'مشاهده روند شخصی' : 'View Personal Trend')}</button>
                <button type="button" class="btn btn--outline btn--sm" data-coach-source="group">${esc(isFa ? 'مشاهده روند کلاب ۵v۵' : 'View 5v5 Club Trend')}</button>
              </div>
            </section>`
          : `<section class="coach-trend-section" data-coach-trend-source="${esc(dataSource)}">
              <div id="coach-trend-mount"></div>
            </section>`
      }

      <section class="coach-analysis-card">
        <div class="coach-analysis-head">
          <div>
            <div class="cluster" style="gap:8px;flex-wrap:wrap">
              <h2 class="text-sm">${esc(isFa ? 'گزارش عمیق مربی AI' : 'Deep AI Coach Analysis')}</h2>
              <span class="coach-source-pill coach-source-pill--${esc(dataSource)}">${esc(sourceLabelText)}</span>
            </div>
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
        ${
          localState.aiLoading
            ? `<div class="coach-analysis-loading">
                <div class="skeleton" style="height:120px;width:100%"></div>
                ${
                  localState.responseStyle === 'deep'
                    ? `<p class="text-xs text-muted">${esc(isFa ? 'تحلیل عمیق با بررسی کامل‌تر تاکتیکی انجام می‌شود و ممکن است ۳۰ تا ۶۰ ثانیه زمان ببرد...' : 'Deep tactical audit inspects more detail and may take 30–60 seconds...')}</p>`
                    : ''
                }
              </div>`
            : reportHtml
        }
      </section>

      ${(() => {
        const coachNavActions =
          typeof collectCoachNavActionsFromMessages === 'function'
            ? collectCoachNavActionsFromMessages(localState.chatMessages, {
                publicUser: localState.publicUser,
                maxCards: 6,
              })
            : [];
        const coachProposalActions =
          typeof collectCoachProposalActionsFromMessages === 'function'
            ? collectCoachProposalActionsFromMessages(localState.chatMessages, {
                publicUser: localState.publicUser,
                lobbyMember: Boolean(localState.lobbyMember && !localState.publicUser),
                maxCards: 6,
              })
            : [];
        const navCardsHtml =
          coachNavActions.length && typeof renderCoachNavActionCardsHtml === 'function'
            ? renderCoachNavActionCardsHtml(coachNavActions, {
                locale,
                matches: localState.matches,
                clubMatches: !localState.publicUser && localState.lobbyMember ? (getState().clubMatches || []) : [],
                publicUser: localState.publicUser,
                lobbyMember: Boolean(localState.lobbyMember && !localState.publicUser),
                variant: 'page',
              })
            : '';
        const proposalCardsHtml =
          coachProposalActions.length && typeof renderCoachProposalCardsHtml === 'function'
            ? renderCoachProposalCardsHtml(coachProposalActions, {
                locale,
                publicUser: localState.publicUser,
                lobbyMember: Boolean(localState.lobbyMember && !localState.publicUser),
                variant: 'page',
              })
            : '';
        if (!navCardsHtml && !proposalCardsHtml) return '';
        const deckTitle = t('chat.coachDeckTitle', {}, isFa ? 'اکشن‌های سریع مربی' : 'Quick Coach Actions');
        const deckDesc = t(
          'chat.coachDeckDesc',
          {},
          isFa
            ? 'پرش مستقیم به رادار ۲بعدی، شواهد اشتباهات و مقایسهٔ مسابقات بر اساس آخرین تحلیل مربی.'
            : 'Jump straight into 2D replay, mistake evidence, and match comparisons from recent coach replies.'
        );
        return `
          <section class="coach-actions-deck" data-coach-actions-deck>
            <div class="coach-actions-deck__head">
              <div>
                <h2 class="text-sm">${esc(deckTitle)}</h2>
                <p class="text-xs text-muted">${esc(deckDesc)}</p>
              </div>
            </div>
            ${proposalCardsHtml}
            ${navCardsHtml}
          </section>`;
      })()}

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
  let benchmarkSeq = 0;
  let trendCtrl = null;
  const snap0 = getState();
  const localState = {
    publicUser: isPublicUserSession(),
    lobbyMember: isLobbyMemberSession(),
    dataSource: resolveEffectiveDataSource('personal', {
      publicUser: isPublicUserSession(),
      lobbyMember: isLobbyMemberSession(),
    }),
    matches: Array.isArray(snap0.matches) ? snap0.matches : [],
    chatMessages: Array.isArray(snap0.chat?.messages) ? snap0.chat.messages : [],
    quota: snap0.quota || null,
    byok: snap0.byok || null,
    rankBenchmark: null,
    dualData: null,
    sampleMeta: null,
    benchmarkLoading: false,
    benchmarkBySource: { personal: null, group: null, both: null },
    trendSeriesBySource: { personal: null, group: null },
    trendWindow: 10,
    trendMetric: 'adr',
    dualBySource: { personal: null, group: null, both: null },
    sampleMetaBySource: { personal: null, group: null, both: null },
    analysisBySource: { personal: null, group: null, both: null },
    responseStyle: 'balanced',
    aiAnalysis: null,
    aiLoading: false,
    aiError: '',
    byokRecoveryPayload: null,
    selectedDrillIdx: [],
    savedDrillIdx: [],
    savingDrills: false,
  };

  const mountTrend = () => {
    const host = container.querySelector('#coach-trend-mount');
    if (!host) {
      if (trendCtrl) {
        trendCtrl.destroy();
        trendCtrl = null;
      }
      return;
    }
    if (trendCtrl) trendCtrl.destroy();
    const locale = getLocale();
    const isFa = locale === 'fa';
    const trendData = buildCoachTrendData(localState);
    if (trendData.source === 'both') {
      trendCtrl = null;
      return;
    }
    const isGroup = trendData.source === 'group';
    trendCtrl = mountTrendChart(host, trendData.items, {
      chartId: isGroup ? 'coachTrendGroup' : 'coachTrendPersonal',
      locale: isFa ? 'fa' : 'en',
      title: isGroup
        ? (isFa ? 'روند عملکرد (کلاب ۵v۵)' : 'Performance Trend (5v5 Club)')
        : (isFa ? 'روند عملکرد (شخصی)' : 'Performance Trend (Personal)'),
      subtitle: isGroup
        ? (isFa
          ? 'صرفاً از تاریخچهٔ مسابقات کلاب ۵v۵ — جدا از داده‌های شخصی'
          : 'Strictly scoped to 5v5 Club match history — isolated from personal demos')
        : (isFa
          ? 'صرفاً از مسابقات و دموهای شخصی شما'
          : 'Strictly scoped to your personal matches and analyzed demos'),
      metrics: COACH_TREND_METRICS,
      activeMetric: localState.trendMetric,
      windowSize: localState.trendWindow,
      onWindowChange: (w) => { localState.trendWindow = w; },
      onMetricChange: (m) => { localState.trendMetric = m; },
    });
  };

  const render = () => {
    if (disposed) return;
    const locale = getLocale();
    if (!isAuthenticated()) {
      if (trendCtrl) {
        trendCtrl.destroy();
        trendCtrl = null;
      }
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
    mountTrend();
  };

  const fetchBenchmark = async (targetSource = localState.dataSource) => {
    if (disposed || !isAuthenticated()) return;
    const effectiveSource = resolveEffectiveDataSource(targetSource, {
      publicUser: localState.publicUser,
      lobbyMember: localState.lobbyMember,
    });
    const seq = ++benchmarkSeq;
    localState.benchmarkLoading = true;
    render();
    try {
      const res = await post('/api/personal/rank-benchmark', {
        dataSource: effectiveSource,
        personalMatches: effectiveSource !== 'group' ? (localState.matches || []).slice(0, 120) : [],
        personalDriveToken: effectiveSource !== 'group' ? getDriveAccessToken() || '' : '',
        playerCalibration: getPlayerCalibrationPayload(),
        locale: getLocale(),
      });
      if (disposed) return;
      if (res?.rankBenchmark) {
        localState.benchmarkBySource[effectiveSource] = res.rankBenchmark;
      }
      if (res?.sampleMeta) {
        localState.sampleMetaBySource[effectiveSource] = res.sampleMeta;
      }
      if (effectiveSource === 'both') {
        localState.dualBySource.both = {
          dualComparison: res?.dualComparison || null,
          personalRankBenchmark: res?.personalRankBenchmark || null,
          groupRankBenchmark: res?.groupRankBenchmark || null,
        };
        if (Array.isArray(res?.personalTrendSeries)) {
          localState.trendSeriesBySource.personal = res.personalTrendSeries;
        }
        if (Array.isArray(res?.groupTrendSeries)) {
          localState.trendSeriesBySource.group = res.groupTrendSeries;
        }
      } else if (Array.isArray(res?.trendSeries)) {
        localState.trendSeriesBySource[effectiveSource] = res.trendSeries;
      }
      if (seq === benchmarkSeq && localState.dataSource === effectiveSource) {
        localState.rankBenchmark = localState.benchmarkBySource[effectiveSource] || null;
        localState.sampleMeta = localState.sampleMetaBySource[effectiveSource] || null;
        localState.dualData = effectiveSource === 'both' ? (localState.dualBySource.both || null) : null;
      }
    } catch {
      // Keep any cached data if fetch fails
    } finally {
      if (!disposed && seq === benchmarkSeq) {
        localState.benchmarkLoading = false;
        render();
      }
    }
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
        localState.analysisBySource[effectiveSource] = res;
        if (localState.dataSource === effectiveSource) {
          localState.aiAnalysis = res;
          localState.selectedDrillIdx = [];
          localState.savedDrillIdx = [];
          localState.savingDrills = false;
        }
        if (res.visualData?.rankBenchmark) {
          localState.benchmarkBySource[effectiveSource] = res.visualData.rankBenchmark;
          if (localState.dataSource === effectiveSource) {
            localState.rankBenchmark = res.visualData.rankBenchmark;
          }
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
          render();
        }
      } catch {}
    }
    await fetchBenchmark();
  };

  const onClick = async (ev) => {
    const target = ev.target;
    if (!target || !target.closest) return;

    const navActBtn = target.closest('[data-coach-nav-action-id]');
    if (navActBtn) {
      const actId = String(navActBtn.getAttribute('data-coach-nav-action-id') || '').trim();
      if (actId) {
        const recentActions = collectCoachNavActionsFromMessages(localState.chatMessages, {
          publicUser: localState.publicUser,
          maxCards: 12,
        });
        const foundAction = recentActions.find((a) => a.id === actId) || null;
        if (foundAction) {
          const lobbyMember = Boolean(localState.lobbyMember && !localState.publicUser);
          const fromMistakes =
            foundAction.toolName === 'open_radar_replay' &&
            getState()?.chat?.coachSceneContext?.source_page === 'match_mistakes';
          executeCoachNavAction(foundAction, {
            router: ctx?.router || (typeof window !== 'undefined' ? window.CS2Router : null),
            closeChatPanel: false,
            matches: localState.matches,
            clubMatches: lobbyMember ? (getState().clubMatches || []) : [],
            publicUser: localState.publicUser,
            lobbyMember,
            returnTab: fromMistakes ? 'mistakes' : '',
            locale: getLocale(),
          });
        }
      }
      return;
    }

    const cmpOpenBtn = target.closest('[data-coach-compare-open]');
    if (cmpOpenBtn) {
      const lobbyMember = Boolean(localState.lobbyMember && !localState.publicUser);
      const rawId = cmpOpenBtn.getAttribute('data-coach-compare-open') || '';
      openCompareMatchById(rawId, {
        router: ctx?.router || (typeof window !== 'undefined' ? window.CS2Router : null),
        closeChatPanel: false,
        matches: localState.matches,
        clubMatches: lobbyMember ? (getState().clubMatches || []) : [],
        publicUser: localState.publicUser,
        lobbyMember,
        locale: getLocale(),
      });
      return;
    }

    const propConfirmBtn = target.closest('[data-coach-proposal-confirm]');
    if (propConfirmBtn) {
      const actId = String(propConfirmBtn.getAttribute('data-coach-proposal-confirm') || '').trim();
      const rawMsgIdx = propConfirmBtn.getAttribute('data-coach-msg-idx');
      const hintMsgIdx = rawMsgIdx !== null && rawMsgIdx !== '' ? Number(rawMsgIdx) : -1;
      const lobbyMember = Boolean(localState.lobbyMember && !localState.publicUser);
      const found = findProposalActionById(localState.chatMessages, actId, {
        msgIdx: Number.isInteger(hintMsgIdx) ? hintMsgIdx : -1,
        publicUser: localState.publicUser,
        lobbyMember,
      });
      if (found) {
        const ui = found.uiState || {};
        if (ui.status === 'saving' || ui.status === 'saved' || ui.status === 'dismissed') return;
        const selectedTodoIdx =
          found.action.toolName === 'propose_practice_todos'
            ? (Array.isArray(ui.selectedIdx)
                ? ui.selectedIdx
                : found.action.args.items.map((_, i) => i))
            : null;
        await executeCoachProposalConfirmation(found.action, {
          msgIdx: found.msgIdx,
          publicUser: localState.publicUser,
          lobbyMember,
          selectedTodoIdx,
          locale: getLocale(),
        });
      }
      return;
    }

    const stratViewBtn = target.closest('[data-coach-strat-view]');
    if (stratViewBtn) {
      const actId = String(stratViewBtn.getAttribute('data-coach-strat-act') || '').trim();
      const viewMode = String(stratViewBtn.getAttribute('data-coach-strat-view') || '').trim().toLowerCase();
      const rawMsgIdx = stratViewBtn.getAttribute('data-coach-msg-idx');
      const hintMsgIdx = rawMsgIdx !== null && rawMsgIdx !== '' ? Number(rawMsgIdx) : -1;
      const lobbyMember = Boolean(localState.lobbyMember && !localState.publicUser);
      if (actId && ['overlay', 'before', 'after'].includes(viewMode)) {
        const found = findProposalActionById(localState.chatMessages, actId, {
          msgIdx: Number.isInteger(hintMsgIdx) ? hintMsgIdx : -1,
          publicUser: localState.publicUser,
          lobbyMember,
        });
        if (found) {
          patchChatProposalActionState(found.msgIdx, found.action.id, { compareMode: viewMode });
        }
      }
      return;
    }

    const propBoardBtn = target.closest('[data-coach-proposal-open-board]');
    if (propBoardBtn) {
      const actId = String(propBoardBtn.getAttribute('data-coach-proposal-open-board') || '').trim();
      const rawMsgIdx = propBoardBtn.getAttribute('data-coach-msg-idx');
      const hintMsgIdx = rawMsgIdx !== null && rawMsgIdx !== '' ? Number(rawMsgIdx) : -1;
      const lobbyMember = Boolean(localState.lobbyMember && !localState.publicUser);
      const found = findProposalActionById(localState.chatMessages, actId, {
        msgIdx: Number.isInteger(hintMsgIdx) ? hintMsgIdx : -1,
        publicUser: localState.publicUser,
        lobbyMember,
      });
      if (found) {
        openCoachStratDiagramOnBoard(found.action, {
          router: ctx?.router || (typeof window !== 'undefined' ? window.CS2Router : null),
          publicUser: localState.publicUser,
          lobbyMember,
          closeChatPanel: false,
          compareMode: found.uiState?.compareMode || '',
        });
      }
      return;
    }

    const propDismissBtn = target.closest('[data-coach-proposal-dismiss]');
    if (propDismissBtn) {
      const actId = String(propDismissBtn.getAttribute('data-coach-proposal-dismiss') || '').trim();
      const rawMsgIdx = propDismissBtn.getAttribute('data-coach-msg-idx');
      const hintMsgIdx = rawMsgIdx !== null && rawMsgIdx !== '' ? Number(rawMsgIdx) : -1;
      const lobbyMember = Boolean(localState.lobbyMember && !localState.publicUser);
      const found = findProposalActionById(localState.chatMessages, actId, {
        msgIdx: Number.isInteger(hintMsgIdx) ? hintMsgIdx : -1,
        publicUser: localState.publicUser,
        lobbyMember,
      });
      if (found && found.uiState?.status !== 'saved' && found.uiState?.status !== 'saving') {
        patchChatProposalActionState(found.msgIdx, found.action.id, { status: 'dismissed', error: '' });
      }
      return;
    }

    const srcBtn = target.closest('[data-coach-source]');
    if (srcBtn) {
      const nextSrc = resolveEffectiveDataSource(srcBtn.getAttribute('data-coach-source'), {
        publicUser: localState.publicUser,
        lobbyMember: localState.lobbyMember,
      });
      if (nextSrc === localState.dataSource) return;
      localState.dataSource = nextSrc;
      localState.rankBenchmark = localState.benchmarkBySource[nextSrc] || null;
      localState.sampleMeta = localState.sampleMetaBySource[nextSrc] || null;
      localState.dualData = nextSrc === 'both' ? (localState.dualBySource.both || null) : null;
      localState.aiAnalysis = localState.analysisBySource[nextSrc] || null;
      localState.aiError = '';
      localState.byokRecoveryPayload = null;
      localState.selectedDrillIdx = [];
      localState.savedDrillIdx = [];
      render();
      await fetchBenchmark(nextSrc);
      return;
    }

    const infoBtn = target.closest('[data-metric-info]');
    if (infoBtn) {
      const mk = infoBtn.getAttribute('data-metric-info') || '';
      const meta = getAnyMetricMeta(mk);
      if (meta) {
        const curLocale = getLocale() === 'fa' ? 'fa' : 'en';
        const isFaModal = curLocale === 'fa';
        const detail = meta.info?.[curLocale];
        if (detail) {
          showInfoModal({
            badge: AIM_METRIC_META[mk]
              ? trAimCoach(curLocale, 'aimMechanics.coachGuideBadge', null, isFaModal ? 'راهنمای مکانیک ایم' : 'Aim Mechanics Guide')
              : (isFaModal ? 'راهنمای شاخص رنک' : 'Rank Benchmark Guide'),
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
      const _coachActor = getActivePlayer();
      openChatWithPrompt({
        prompt,
        context: { dataSource: resolveEffectiveDataSource(localState.dataSource, localState), scope: { mode: 'all' } },
        coachSceneContext: buildCoachSceneContext({
          source_page: 'coach',
          focusPlayerId: _coachActor?.steamId64 ? `steam:${_coachActor.steamId64}` : (_coachActor?.steamId ? `steam:${_coachActor.steamId}` : null),
          locale: getLocale(),
        }),
      });
      return;
    }

    const starterBtn = target.closest('[data-coach-starter]');
    if (starterBtn) {
      const prompt = starterBtn.getAttribute('data-coach-starter') || '';
      const _coachActor = getActivePlayer();
      openChatWithPrompt({
        prompt,
        context: { dataSource: resolveEffectiveDataSource(localState.dataSource, localState), scope: { mode: 'all' } },
        coachSceneContext: buildCoachSceneContext({
          source_page: 'coach',
          focusPlayerId: _coachActor?.steamId64 ? `steam:${_coachActor.steamId64}` : (_coachActor?.steamId ? `steam:${_coachActor.steamId}` : null),
          locale: getLocale(),
        }),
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
      const _coachActor = getActivePlayer();
      openChatWithPrompt({
        prompt: '',
        context: { dataSource: resolveEffectiveDataSource(localState.dataSource, localState), scope: { mode: 'all' } },
        coachSceneContext: buildCoachSceneContext({
          source_page: 'coach',
          focusPlayerId: _coachActor?.steamId64 ? `steam:${_coachActor.steamId64}` : (_coachActor?.steamId ? `steam:${_coachActor.steamId}` : null),
          locale: getLocale(),
        }),
      });
    } else if (act === 'toggle-all-drills') {
      const drills = Array.isArray(localState.aiAnalysis?.analysis?.drillPlan)
        ? localState.aiAnalysis.analysis.drillPlan
        : [];
      const savedSet = new Set(localState.savedDrillIdx);
      const unsavedIdx = drills.map((_, idx) => idx).filter((idx) => !savedSet.has(idx));
      const selectedSet = new Set(localState.selectedDrillIdx);
      const allSelected = unsavedIdx.length > 0 && unsavedIdx.every((idx) => selectedSet.has(idx));
      localState.selectedDrillIdx = allSelected ? [] : unsavedIdx;
      render();
    } else if (act === 'save-drills-todo') {
      if (localState.savingDrills) return;
      const drills = Array.isArray(localState.aiAnalysis?.analysis?.drillPlan)
        ? localState.aiAnalysis.analysis.drillPlan
        : [];
      const savedSet = new Set(localState.savedDrillIdx);
      const targetIdx = (Array.isArray(localState.selectedDrillIdx) ? localState.selectedDrillIdx : [])
        .filter((idx) => idx >= 0 && idx < drills.length && !savedSet.has(idx));
      if (!targetIdx.length) return;
      localState.savingDrills = true;
      render();
      try {
        const res = await addPracticeTodos(
          targetIdx.map((idx) => ({ text: drills[idx], description: '' })),
          { source: 'ai_report' }
        );
        const nextSaved = new Set(localState.savedDrillIdx);
        targetIdx.forEach((idx) => nextSaved.add(idx));
        localState.savedDrillIdx = Array.from(nextSaved);
        localState.selectedDrillIdx = localState.selectedDrillIdx.filter((idx) => !nextSaved.has(idx));
        const isFaToast = getLocale() === 'fa';
        if (res.added.length) {
          toast(
            isFaToast
              ? `${fmtDigits(res.added.length)} تمرین به لیست To-Do داشبورد اضافه شد.`
              : `Added ${res.added.length} drill(s) to your Practice To-Do List.`,
            'ok'
          );
        } else {
          toast(
            isFaToast
              ? 'موارد انتخاب‌شده قبلاً در لیست تمرین وجود داشتند.'
              : 'Selected drills were already in your Practice To-Do List.',
            'info'
          );
        }
      } catch (err) {
        toast(err?.message || (getLocale() === 'fa' ? 'افزودن به لیست انجام نشد.' : 'Could not add drills.'), 'danger');
      } finally {
        localState.savingDrills = false;
        render();
      }
    }
  };

  const onChange = (ev) => {
    const target = ev.target;
    if (target?.matches?.('[data-coach-style]')) {
      localState.responseStyle = target.value || 'balanced';
      return;
    }
    if (target?.matches?.('[data-coach-todo-toggle]')) {
      const actId = String(target.getAttribute('data-coach-todo-toggle') || '').trim();
      const itemIdx = Number(target.getAttribute('data-coach-todo-idx'));
      const rawMsgIdx = target.getAttribute('data-coach-msg-idx');
      const hintMsgIdx = rawMsgIdx !== null && rawMsgIdx !== '' ? Number(rawMsgIdx) : -1;
      if (!actId || !Number.isInteger(itemIdx) || itemIdx < 0) return;
      const lobbyMember = Boolean(localState.lobbyMember && !localState.publicUser);
      const found = findProposalActionById(localState.chatMessages, actId, {
        msgIdx: Number.isInteger(hintMsgIdx) ? hintMsgIdx : -1,
        publicUser: localState.publicUser,
        lobbyMember,
      });
      if (!found || found.action.toolName !== 'propose_practice_todos') return;
      const ui = found.uiState || {};
      if (ui.status === 'saved' || ui.status === 'saving' || ui.status === 'dismissed') return;
      const total = found.action.args.items.length;
      const base = Array.isArray(ui.selectedIdx)
        ? ui.selectedIdx
        : found.action.args.items.map((_, i) => i);
      const next = new Set(base.filter((n) => Number.isInteger(n) && n >= 0 && n < total));
      if (target.checked) next.add(itemIdx);
      else next.delete(itemIdx);
      patchChatProposalActionState(found.msgIdx, found.action.id, {
        selectedIdx: [...next].sort((a, b) => a - b),
      });
      return;
    }
    if (target?.matches?.('[data-coach-drill-toggle]')) {
      const idx = Number(target.getAttribute('data-coach-drill-toggle'));
      if (!Number.isInteger(idx) || idx < 0) return;
      const next = new Set(Array.isArray(localState.selectedDrillIdx) ? localState.selectedDrillIdx : []);
      if (target.checked) next.add(idx);
      else next.delete(idx);
      localState.selectedDrillIdx = Array.from(next);
      render();
    }
  };

  container.addEventListener('click', onClick);
  container.addEventListener('change', onChange);

  const unsubStore = subscribe(() => {
    if (disposed) return;
    const snap = getState();
    localState.matches = Array.isArray(snap.matches) ? snap.matches : [];
    localState.chatMessages = Array.isArray(snap.chat?.messages) ? snap.chat.messages : [];
    localState.quota = snap.quota || null;
    localState.byok = snap.byok || null;
    localState.publicUser = isPublicUserSession();
    localState.lobbyMember = isLobbyMemberSession();
    render();
  }, ['matches', 'clubMatches', 'quota', 'byok', 'session', 'chat']);

  const unsubDrive = subscribeDriveState(() => {
    if (disposed) return;
    if (getDriveAccessToken() && !getDriveState().loading && localState.dataSource !== 'group') {
      void fetchBenchmark(localState.dataSource);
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
      if (trendCtrl) {
        trendCtrl.destroy();
        trendCtrl = null;
      }
    },
  };
}
