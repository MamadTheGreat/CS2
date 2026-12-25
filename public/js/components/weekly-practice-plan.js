/* MatchMind CS2 Personal Weekly Practice Plan Generator (/public/js/components/weekly-practice-plan.js)
 * v5.0 Phase 7 — Action 7.1.3:
 * Converts the top 3 recurring Mistake Finder codes + the weakest calibrated Aim Mechanics metric
 * into a 7-day (15-20 min/day) routine with an explicit confirmation card before saving to the
 * real dashboard To-Do List (with 15-second bulk Undo).
 *
 * Strictly personal-workspace only: zero club references, zero browser storage, strictly null-safe
 * when no mistake or calibrated aim telemetry exists, and zero writes before explicit user click.
 */
import { getActivePlayer } from '../core/auth.js';
import { getDriveAccessToken, readPersonalDemoFileJson } from '../core/drive.js';
import { getState } from '../core/state.js';
import { esc, fmtDigits, getLocale, t, toast } from '../core/ui.js';
import { findDemoFocusPlayer } from '../pages/matches/matches-data.js';
import {
  addPracticeTodos,
  notifyTodoBulkAdded,
  removePracticeTodosBatch,
} from './todo-card.js';

export const WEEKLY_PLAN_DAYS = 7;
export const WEEKLY_PLAN_MAX_MISTAKES = 3;
export const WEEKLY_PLAN_MAX_SCAN_DEMOS = 5;
export const WEEKLY_PLAN_UNDO_MS = 15000;

const MISTAKE_SEVERITY_WEIGHT = Object.freeze({
  high: 3,
  medium: 2,
  low: 1,
});

export const MISTAKE_DRILL_CATALOG = Object.freeze({
  CAUGHT_WITH_UTILITY: Object.freeze({
    category: 'positioning',
    durationMin: 15,
    titleFa: 'نگه‌داشتن سلاح اصلی و پرتاب ایمن یوتیلیتی',
    titleEn: 'Safe Utility Discipline & Weapon Timing',
    descFa: '۱۵ دقیقه تمرین روی یک مپ: تمام اسموک و فلش‌ها را فقط پشت کاور پرتاب کنید و قبل از پیک سلاح اصلی دستتان باشد.',
    descEn: '15 min drill: throw all smokes/flashes behind solid cover and switch back to primary before exposing angles.',
    labelFa: 'مرگ با نارنجک یا چاقو',
    labelEn: 'Caught with Utility',
  }),
  FATAL_TEAM_FLASH: Object.freeze({
    category: 'utility',
    durationMin: 15,
    titleFa: 'تمرین پاپ‌فلش و هماهنگی پیش از پرتاب',
    titleEn: 'Pop-Flash Lineups & Callout Timing',
    descFa: '۱۵ دقیقه مرور ۳ فلش ورودی در بخش لاین‌آپ و عادت به اعلام صوتی ۱ ثانیه پیش از پرتاب برای هم‌تیمی.',
    descEn: '15 min rehearsing 3 entry pop-flashes in Lineups; build the habit of calling flashes 1s before release.',
    labelFa: 'فلش مرگبار روی هم‌تیمی',
    labelEn: 'Fatal Team Flash',
  }),
  UNTRADED_EARLY_DEATH: Object.freeze({
    category: 'positioning',
    durationMin: 20,
    titleFa: 'فاصلهٔ ترید و کنترل آغاز راند',
    titleEn: 'Trade Spacing & Early-Round Survival',
    descFa: '۲۰ دقیقه مرور راندهای زیر ۲۰ ثانیه: از پیک تکی پرهیز کنید و در آغاز راند کنار هم‌تیمی برای ترید بمانید.',
    descEn: '20 min reviewing deaths under 20s: drop solo ego-peeks and hold tight trade distance with a teammate.',
    labelFa: 'مرگ زودهنگام بی‌تلافی',
    labelEn: 'Untraded Early Death',
  }),
  WASTED_UTILITY_CLUSTER: Object.freeze({
    category: 'utility',
    durationMin: 15,
    titleFa: 'بازبینی زاویهٔ مولوتف و نارنجک HE',
    titleEn: 'Molotov & HE Value Check',
    descFa: '۱۵ دقیقه تمرین زاویه‌های مولوتف و HE؛ پیش از پرتاب، مطمئن شوید اسموک فعال جلوی هدف نیست.',
    descEn: '15 min reviewing molotov/HE lineups; verify no active smoke cancels your molotov before throwing.',
    labelFa: 'هدررفت یوتیلیتی',
    labelEn: 'Wasted Utility Cluster',
  }),
  TEAM_DAMAGE_EXCESS: Object.freeze({
    category: 'discipline',
    durationMin: 15,
    titleFa: 'انضباط خط تیر و پرتاب در نقاط تنگ',
    titleEn: 'Trigger Discipline & Choke-Point Utility',
    descFa: '۱۵ دقیقه DM و مرور اسپری: پیش از HE یا مولوتف در فضاهای تنگ موقعیت هم‌تیمی‌ها را روی مینی‌مپ چک کنید.',
    descEn: '15 min DM + mini-map check: confirm teammate positions before firing or banking HE/molotov in chokes.',
    labelFa: 'آسیب بیش‌ازحد به هم‌تیمی',
    labelEn: 'Excessive Team Damage',
  }),
  EXPOSED_BOMB_PLANT: Object.freeze({
    category: 'objective',
    durationMin: 15,
    titleFa: 'پلنت امن با اسموک و پوشش کراس‌فایر',
    titleEn: 'Safe Bomb-Plant Setups',
    descFa: '۱۵ دقیقه مرور نقاط پلنت روی ۲ مپ اصلی: همیشه اسموک زاویهٔ باز یا پوشش هم‌تیمی را پیش از کاشت بمب آماده کنید.',
    descEn: '15 min checking plant spots on your 2 main maps: smoke open sightlines or call cover before planting.',
    labelFa: 'پلنت بدون کاور',
    labelEn: 'Exposed Bomb Plant',
  }),
  LATE_RETAKE_NO_TIME: Object.freeze({
    category: 'timing',
    durationMin: 15,
    titleFa: 'تصمیم‌گیری تایمر بمب و زمان‌بندی سیو',
    titleEn: 'Bomb Timer & Save Decision Drill',
    descFa: '۱۵ دقیقه مرور راندهای ریتیک: تایمر ۴۰ ثانیه‌ای و داشتن کیت (۵/۱۰ ثانیه) را بسنجید تا دیر وارد نشوید.',
    descEn: '15 min retake review: evaluate the 40s bomb timer and kit status (5s/10s) early to save lost rounds.',
    labelFa: 'ریتیک دیرهنگام بدون زمان',
    labelEn: 'Late Retake (No Time)',
  }),
  REPEATED_ZONE_DEATH: Object.freeze({
    category: 'positioning',
    durationMin: 20,
    titleFa: 'تنوع زاویه و ضدپیک در زون آسیب‌پذیر',
    titleEn: 'Angle Variation on Weak Zones',
    descFa: '۲۰ دقیقه بررسی زون‌های پرتکرار مرگ روی رادار: برای هر زون ۲ آف‌انگل جایگزین یا فلش حمایتی آماده کنید.',
    descEn: '20 min radar check of repeated death zones: prepare 2 off-angles or a support flash per zone.',
    labelFa: 'مرگ تکراری در یک زون',
    labelEn: 'Repeated Zone Deaths',
  }),
});

export const AIM_METRIC_DRILL_CATALOG = Object.freeze({
  counter_strafe_pct: Object.freeze({
    category: 'movement',
    durationMin: 15,
    titleFa: 'تمرین توقف کامل (Counter-Strafe)',
    titleEn: 'Counter-Strafe Accuracy Routine',
    descFa: '۱۵ دقیقه DM با هدف شلیک صرفاً در لحظهٔ توقف کامل (تغییر جهت A↔D) با رایفل قبل از اولویت سرعت.',
    descEn: '15 min rifle DM focusing strictly on shooting only at zero velocity (clean A↔D counter-strafes).',
    labelFa: 'دقت توقف (Counter-Strafe)',
    labelEn: 'Counter-Strafe %',
  }),
  crosshair_placement_deg: Object.freeze({
    category: 'aim',
    durationMin: 15,
    titleFa: 'تنظیم ارتفاع کراس‌هیر و پری‌ایم',
    titleEn: 'Pre-Aim & Head-Level Tracking',
    descFa: '۱۵ دقیقه مپ پری‌ایم/رفرنس: چرخیدن به دور گوشه‌ها با کراس‌هیر ثابت روی ارتفاع سر و حداقل اصلاح دستی.',
    descEn: '15 min pre-aim workshop: slice corners at head level to minimize micro-flick correction degrees.',
    labelFa: 'زاویهٔ کراس‌هیر',
    labelEn: 'Crosshair Placement',
  }),
  time_to_damage_ms: Object.freeze({
    category: 'aim',
    durationMin: 20,
    titleFa: 'کاهش زمان واکنش تا دمیج اول (TTD)',
    titleEn: 'First-Bullet Reaction & Tracking (TTD)',
    descFa: '۲۰ دقیقه Aim Botz و DM: ۵ دقیقه واکنش سریع و ۱۵ دقیقه دوئل با تمرکز روی اولین شلیک دقیق در مرکز هدف.',
    descEn: '20 min Aim Botz + DM: 5 min quick-burst reactions and 15 min duels focused on clean first-bullet hits.',
    labelFa: 'زمان تا دمیج اول (TTD)',
    labelEn: 'Time to Damage (TTD)',
  }),
  aim_rating: Object.freeze({
    category: 'aim',
    durationMin: 20,
    titleFa: 'گرم‌کردن جامع ایم و میکروفلیک',
    titleEn: 'Balanced Aim Rating Warmup',
    descFa: '۲۰ دقیقه روتین ترکیبی: ۷ دقیقه ترکینگ نرم، ۷ دقیقه میکروفلیک هدشات و ۶ دقیقه DM آزاد با رایفل.',
    descEn: '20 min balanced routine: 7 min smooth tracking, 7 min micro-flick headshots, 6 min rifle DM.',
    labelFa: 'امتیاز ایم (Aim Rating)',
    labelEn: 'Aim Rating',
  }),
});

const KNOWN_MISTAKE_CODES = new Set(Object.keys(MISTAKE_DRILL_CATALOG));
const KNOWN_AIM_KEYS = new Set(Object.keys(AIM_METRIC_DRILL_CATALOG));
const CALIBRATED_TTD_CONFIDENCES = new Set(['high', 'medium']);

function optFinite(val, min = -Infinity, max = Infinity) {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

function getEntryFromMapOrObj(container, key) {
  if (!container || !key) return null;
  if (container instanceof Map) return container.get(key) || null;
  return typeof container === 'object' ? container[key] || null : null;
}

function trPlan(locale, key, vars, fallback) {
  if (getLocale() === locale) {
    const out = t(key, vars || {}, '');
    if (out && out !== key) return out;
  }
  return fallback;
}

function addMistakeCount(buckets, code, count = 1, severity = 'medium') {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!KNOWN_MISTAKE_CODES.has(cleanCode)) return;
  const qty = Math.max(0, Math.round(Number(count) || 0));
  if (qty <= 0) return;
  const sevKey = String(severity || '').toLowerCase();
  const sevWeight = MISTAKE_SEVERITY_WEIGHT[sevKey] || 2;
  const cur = buckets.get(cleanCode) || {
    code: cleanCode,
    count: 0,
    highCount: 0,
    severityScore: 0,
  };
  cur.count += qty;
  if (sevKey === 'high') cur.highCount += qty;
  cur.severityScore += qty * sevWeight;
  buckets.set(cleanCode, cur);
}

/**
 * Deterministically aggregates the top 3 recurring Mistake Finder codes across
 * already-loaded personal match objects and optional Drive overview.json docs.
 * Strictly returns status: 'unavailable' with empty topMistakes when no real data exists.
 */
export function aggregatePersonalMistakes(matches = [], overviewsByMatchId = null, { focusPlayer = null } = {}) {
  const list = Array.isArray(matches) ? matches : [];
  const buckets = new Map();
  let scannedMatches = 0;

  for (const m of list) {
    if (!m || typeof m !== 'object') continue;
    const mid = String(m.id || m.matchId || '').trim();
    const ov = mid ? getEntryFromMapOrObj(overviewsByMatchId, mid) : null;
    let foundInMatch = false;

    // 1) Explicit mistake arrays on match or overview focus player
    const ovPlayer = ov ? findDemoFocusPlayer(ov, focusPlayer) : null;
    const rawArr = Array.isArray(m.mistakes)
      ? m.mistakes
      : Array.isArray(ovPlayer?.mistakes)
        ? ovPlayer.mistakes
        : Array.isArray(ov?.mistakes)
          ? ov.mistakes
          : null;

    if (rawArr && rawArr.length) {
      for (const item of rawArr) {
        if (!item || typeof item !== 'object') continue;
        addMistakeCount(buckets, item.code || item.mistake_code || item.type, 1, item.severity);
      }
      foundInMatch = true;
    }

    // 2) Fallback: summary objects (mistakesSummary / mistakeSummary)
    if (!foundInMatch) {
      const summaryObj = m.mistakesSummary || m.mistakeSummary || ovPlayer?.mistakes_summary || ov?.mistakes_summary || null;
      const byCode = summaryObj && typeof summaryObj === 'object'
        ? (summaryObj.by_code || summaryObj.byCode || null)
        : null;
      if (byCode && typeof byCode === 'object') {
        for (const [k, v] of Object.entries(byCode)) {
          const cnt = typeof v === 'object' && v !== null ? Number(v.count ?? v.total ?? 0) : Number(v || 0);
          const sev = typeof v === 'object' && v !== null ? v.severity : undefined;
          addMistakeCount(buckets, k, cnt, sev);
          if (cnt > 0) foundInMatch = true;
        }
      }
    }

    if (foundInMatch) scannedMatches += 1;
  }

  const ranked = [...buckets.values()].sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    if (b.severityScore !== a.severityScore) return b.severityScore - a.severityScore;
    return a.code.localeCompare(b.code);
  });

  const totalMistakes = ranked.reduce((acc, r) => acc + r.count, 0);
  if (!ranked.length || totalMistakes <= 0) {
    return {
      status: 'unavailable',
      topMistakes: [],
      totalMistakes: 0,
      scannedMatches,
    };
  }

  return {
    status: 'available',
    topMistakes: ranked.slice(0, WEEKLY_PLAN_MAX_MISTAKES),
    totalMistakes,
    scannedMatches,
  };
}

/**
 * Resolves the weakest calibrated Aim Mechanics metric using rank-benchmark output first,
 * falling back to aggregating demo-level aim_mechanics fields.
 * Strictly respects ttd_confidence: ignores 'low' / 'unavailable' TTD when choosing the target.
 */
export function resolveWeakestCalibratedAimMetric({
  bench = null,
  matches = [],
  overviewsByMatchId = null,
  focusPlayer = null,
} = {}) {
  const aimBench = bench && typeof bench === 'object' && bench.aimMechanics && typeof bench.aimMechanics === 'object'
    ? bench.aimMechanics
    : null;

  if (aimBench && Array.isArray(aimBench.metrics) && aimBench.metrics.length) {
    const rawConf = String(aimBench.ttdConfidence || aimBench.ttd_confidence || '').trim().toLowerCase();
    const ttdIsCalibrated = !rawConf || CALIBRATED_TTD_CONFIDENCES.has(rawConf);

    const eligible = aimBench.metrics.filter((m) => {
      if (!m || !KNOWN_AIM_KEYS.has(m.key)) return false;
      if (m.status === 'insufficient_data' || m.playerValue === null || m.playerValue === undefined) return false;
      if (m.key === 'time_to_damage_ms') {
        const mConf = String(m.ttdConfidence || rawConf || '').trim().toLowerCase();
        if (mConf && !CALIBRATED_TTD_CONFIDENCES.has(mConf)) return false;
      }
      return true;
    });

    if (eligible.length) {
      // Honor server weakestAimMetric only if it passed calibration filter
      const serverPick = String(aimBench.weakestAimMetric || '').trim();
      const serverRow = serverPick ? eligible.find((m) => m.key === serverPick) : null;
      if (serverRow) {
        return {
          status: 'available',
          key: serverRow.key,
          value: optFinite(serverRow.playerValue),
          target: optFinite(serverRow.nextTierTarget ?? serverRow.currentTierTarget),
          unit: String(serverRow.unit || ''),
          statusTag: String(serverRow.status || ''),
          ttdConfidence: serverRow.key === 'time_to_damage_ms' ? (rawConf || 'medium') : null,
          source: 'rank_benchmark',
        };
      }

      // Compute largest relative gap among calibrated metrics
      const ranked = [...eligible].map((m) => {
        const val = Number(m.playerValue);
        const target = optFinite(m.nextTierTarget ?? m.currentTierTarget);
        let gapRatio = 0;
        if (target !== null && target > 0) {
          gapRatio = m.polarity === 'lower_better'
            ? (val - target) / target
            : (target - val) / target;
        }
        const statusPenalty = m.status === 'below_tier' ? 1 : (m.status === 'at_tier' ? 0.25 : 0);
        return { row: m, score: statusPenalty + gapRatio };
      }).sort((a, b) => b.score - a.score);

      const best = ranked[0]?.row;
      if (best) {
        return {
          status: 'available',
          key: best.key,
          value: optFinite(best.playerValue),
          target: optFinite(best.nextTierTarget ?? best.currentTierTarget),
          unit: String(best.unit || ''),
          statusTag: String(best.status || ''),
          ttdConfidence: best.key === 'time_to_damage_ms' ? (rawConf || 'medium') : null,
          source: 'rank_benchmark',
        };
      }
    }

    if (!ttdIsCalibrated) {
      return {
        status: 'unavailable',
        key: null,
        value: null,
        target: null,
        unit: '',
        reason: 'ttd_low_confidence',
        ttdConfidence: rawConf || 'low',
        source: 'rank_benchmark',
      };
    }
  }

  // Fallback: aggregate directly from match objects / Drive overviews
  const list = Array.isArray(matches) ? matches : [];
  const sums = {
    aim_rating: { sum: 0, count: 0 },
    time_to_damage_ms: { sum: 0, count: 0 },
    counter_strafe_pct: { sum: 0, count: 0 },
    crosshair_placement_deg: { sum: 0, count: 0 },
  };
  let seenLowTtd = false;
  let lastLowConf = '';

  for (const m of list) {
    if (!m || typeof m !== 'object') continue;
    const mid = String(m.id || m.matchId || '').trim();
    const ov = mid ? getEntryFromMapOrObj(overviewsByMatchId, mid) : null;
    const ovPlayer = ov ? findDemoFocusPlayer(ov, focusPlayer) : null;
    const am = m.aimMechanics || m.aim_mechanics || ovPlayer?.aim_mechanics || null;
    if (!am || typeof am !== 'object') continue;

    const ar = optFinite(am.aim_rating ?? am.aimRating, 0, 100);
    if (ar !== null) {
      sums.aim_rating.sum += ar;
      sums.aim_rating.count += 1;
    }
    const cs = optFinite(am.counter_strafe_pct ?? am.counterStrafePct, 0, 100);
    if (cs !== null) {
      sums.counter_strafe_pct.sum += cs;
      sums.counter_strafe_pct.count += 1;
    }
    const ch = optFinite(am.crosshair_placement_deg ?? am.crosshairPlacementDeg, 0, 180);
    if (ch !== null) {
      sums.crosshair_placement_deg.sum += ch;
      sums.crosshair_placement_deg.count += 1;
    }
    const ttd = optFinite(am.time_to_damage_ms ?? am.timeToDamageMs, 1, 5000);
    const ttdConf = String(am.ttd_confidence ?? am.ttdConfidence ?? '').trim().toLowerCase();
    if (ttd !== null) {
      if (!ttdConf || CALIBRATED_TTD_CONFIDENCES.has(ttdConf)) {
        sums.time_to_damage_ms.sum += ttd;
        sums.time_to_damage_ms.count += 1;
      } else {
        seenLowTtd = true;
        lastLowConf = ttdConf;
      }
    }
  }

  // Neutral calibration reference points to pick the weakest available aim metric
  const refs = {
    counter_strafe_pct: { ref: 78, lowerBetter: false, unit: '%' },
    crosshair_placement_deg: { ref: 10.5, lowerBetter: true, unit: '°' },
    time_to_damage_ms: { ref: 390, lowerBetter: true, unit: ' ms' },
    aim_rating: { ref: 65, lowerBetter: false, unit: '' },
  };
  const candidates = [];
  for (const [key, entry] of Object.entries(sums)) {
    if (entry.count <= 0) continue;
    const avg = entry.sum / entry.count;
    const cfg = refs[key];
    const deficit = cfg.lowerBetter ? (avg - cfg.ref) / cfg.ref : (cfg.ref - avg) / cfg.ref;
    candidates.push({
      key,
      value: Math.round(avg * 10) / 10,
      target: cfg.ref,
      unit: cfg.unit,
      deficit,
    });
  }

  if (!candidates.length) {
    return {
      status: 'unavailable',
      key: null,
      value: null,
      target: null,
      unit: '',
      reason: seenLowTtd ? 'ttd_low_confidence' : 'no_aim_telemetry',
      ttdConfidence: seenLowTtd ? lastLowConf : null,
      source: 'matches_fallback',
    };
  }

  candidates.sort((a, b) => b.deficit - a.deficit);
  const pick = candidates[0];
  return {
    status: 'available',
    key: pick.key,
    value: pick.value,
    target: pick.target,
    unit: pick.unit,
    statusTag: pick.deficit > 0 ? 'below_tier' : 'at_tier',
    ttdConfidence: pick.key === 'time_to_damage_ms' ? 'medium' : null,
    source: 'matches_fallback',
  };
}

function makeMistakeDay(day, mEntry, isFa, { suffix = '' } = {}) {
  const def = MISTAKE_DRILL_CATALOG[mEntry.code];
  const dayLbl = isFa ? `روز ${fmtDigits(day)}` : `Day ${day}`;
  const titleBase = isFa ? def.titleFa : def.titleEn;
  const fullTitle = `${dayLbl}: ${titleBase}${suffix ? ` (${suffix})` : ''}`;
  const freqTxt = isFa
    ? `مستند به ${fmtDigits(mEntry.count)} بار تکرار`
    : `Based on ${mEntry.count} recorded occurrence(s)`;
  const durTxt = isFa ? `${fmtDigits(def.durationMin)} دقیقه` : `${def.durationMin} min`;
  return {
    day,
    focusType: 'mistake',
    code: mEntry.code,
    category: def.category,
    durationMin: def.durationMin,
    text: fullTitle.slice(0, 300),
    description: `${durTxt} · ${freqTxt} — ${isFa ? def.descFa : def.descEn}`.slice(0, 500),
    evidenceLabel: isFa ? `${def.labelFa} (${fmtDigits(mEntry.count)}×)` : `${def.labelEn} (${mEntry.count}×)`,
  };
}

function makeAimDay(day, aimInfo, isFa, { suffix = '' } = {}) {
  const def = AIM_METRIC_DRILL_CATALOG[aimInfo.key];
  const dayLbl = isFa ? `روز ${fmtDigits(day)}` : `Day ${day}`;
  const titleBase = isFa ? def.titleFa : def.titleEn;
  const fullTitle = `${dayLbl}: ${titleBase}${suffix ? ` (${suffix})` : ''}`;
  const durTxt = isFa ? `${fmtDigits(def.durationMin)} دقیقه` : `${def.durationMin} min`;
  const valStr = aimInfo.value !== null && aimInfo.value !== undefined
    ? `${isFa ? fmtDigits(aimInfo.value) : aimInfo.value}${aimInfo.unit || ''}`
    : '—';
  const metricTxt = isFa
    ? `${def.labelFa}: ${valStr}`
    : `${def.labelEn}: ${valStr}`;
  return {
    day,
    focusType: 'aim',
    code: aimInfo.key,
    category: def.category,
    durationMin: def.durationMin,
    text: fullTitle.slice(0, 300),
    description: `${durTxt} · ${metricTxt} — ${isFa ? def.descFa : def.descEn}`.slice(0, 500),
    evidenceLabel: metricTxt,
  };
}

/**
 * Pure deterministic builder for a 7-day (15-20 min/day) personal practice plan.
 * Strictly null-safe: returns status='insufficient_data' with empty days when neither
 * Mistake Finder occurrences nor calibrated Aim Mechanics telemetry are available.
 */
export function buildWeeklyPracticePlan({
  matches = [],
  bench = null,
  overviewsByMatchId = null,
  focusPlayer = null,
  locale = getLocale(),
} = {}) {
  const isFa = locale === 'fa';
  const mistakeAgg = aggregatePersonalMistakes(matches, overviewsByMatchId, { focusPlayer });
  const weakestAim = resolveWeakestCalibratedAimMetric({
    bench,
    matches,
    overviewsByMatchId,
    focusPlayer,
  });

  const hasMistakes = mistakeAgg.status === 'available' && mistakeAgg.topMistakes.length > 0;
  const hasAim = weakestAim.status === 'available' && Boolean(weakestAim.key);

  if (!hasMistakes && !hasAim) {
    return {
      workspace: 'personal',
      status: 'insufficient_data',
      topMistakes: [],
      weakestAim: null,
      aimUnavailableReason: weakestAim.reason || 'no_aim_telemetry',
      totalMistakes: 0,
      scannedMatches: mistakeAgg.scannedMatches,
      durationMinRange: null,
      days: [],
    };
  }

  const days = [];
  const top = mistakeAgg.topMistakes;

  if (hasMistakes && hasAim) {
    // Days 1-3: Top 3 (or cycling top 1-2) Mistake Finder issues
    for (let i = 0; i < 3; i++) {
      const mEntry = top[i % top.length];
      const suffix = i >= top.length ? (isFa ? 'مرور دوم' : 'Reinforce') : '';
      days.push(makeMistakeDay(i + 1, mEntry, isFa, { suffix }));
    }
    // Days 4-5: Weakest calibrated aim metric
    days.push(makeAimDay(4, weakestAim, isFa, { suffix: isFa ? 'دقت' : 'Accuracy' }));
    days.push(makeAimDay(5, weakestAim, isFa, { suffix: isFa ? 'ثبات' : 'Consistency' }));
    // Day 6: Combined live DM / positioning integration
    const topM = MISTAKE_DRILL_CATALOG[top[0].code];
    const aimDef = AIM_METRIC_DRILL_CATALOG[weakestAim.key];
    days.push({
      day: 6,
      focusType: 'combo',
      code: `${top[0].code}+${weakestAim.key}`,
      category: 'warmup',
      durationMin: 20,
      text: isFa
        ? `روز ۶: ترکیب ${topM.labelFa} و ${aimDef.labelFa}`
        : `Day 6: Combine ${topM.labelEn} + ${aimDef.labelEn}`,
      description: isFa
        ? '۲۰ دقیقه بازی آزمایشی: ۱۰ دقیقه گرم‌کردن ایم هدفمند و ۱۰ دقیقه تمرکز فعال روی رفع اشتباه اصلی در DM یا ریپلی.'
        : '20 min integration block: 10 min targeted aim warmup + 10 min focused DM/replay drill on your top mistake.',
      evidenceLabel: isFa ? 'ترکیب دو اولویت اول' : 'Combined Top Priorities',
    });
    // Day 7: Verification match check
    days.push({
      day: 7,
      focusType: 'review',
      code: 'WEEKLY_CHECK',
      category: 'vod_review',
      durationMin: 15,
      text: isFa
        ? 'روز ۷: بازبینی سریع و ارزیابی پیشرفت هفتگی'
        : 'Day 7: Quick Review & Weekly Check-in',
      description: isFa
        ? `۱۵ دقیقه پس از اولین مسابقه جدید: کاهش تکرار «${topM.labelFa}» و بهبود «${aimDef.labelFa}» را بررسی کنید.`
        : `15 min after your next match: verify fewer "${topM.labelEn}" rounds and check progress on ${aimDef.labelEn}.`,
      evidenceLabel: isFa ? 'ارزیابی پایانی' : 'Progress Check',
    });
  } else if (hasMistakes) {
    // Mistakes only (no calibrated aim telemetry) — stay strictly honest, never invent aim metrics
    for (let i = 0; i < 6; i++) {
      const mEntry = top[i % top.length];
      const suffix = i >= top.length ? (isFa ? 'تثبیت' : 'Reinforce') : '';
      days.push(makeMistakeDay(i + 1, mEntry, isFa, { suffix }));
    }
    const topM = MISTAKE_DRILL_CATALOG[top[0].code];
    days.push({
      day: 7,
      focusType: 'review',
      code: 'WEEKLY_CHECK',
      category: 'vod_review',
      durationMin: 15,
      text: isFa
        ? 'روز ۷: بررسی کاهش اشتباهات در مسابقه جدید'
        : 'Day 7: Check Mistake Reduction in Next Match',
      description: isFa
        ? `۱۵ دقیقه بازبینی دمو: تعداد تکرار «${topM.labelFa}» را با هفته قبل مقایسه کنید.`
        : `15 min demo check: compare "${topM.labelEn}" count against this week's baseline.`,
      evidenceLabel: isFa ? 'ارزیابی پایانی' : 'Progress Check',
    });
  } else {
    // Calibrated aim only (no Mistake Finder records available yet)
    const phasesFa = ['پایه', 'دقت', 'ریتم', 'فشار', 'کنترل', 'مسابقه'];
    const phasesEn = ['Base', 'Precision', 'Rhythm', 'Pressure', 'Control', 'Match Prep'];
    for (let i = 0; i < 6; i++) {
      days.push(makeAimDay(i + 1, weakestAim, isFa, { suffix: isFa ? phasesFa[i] : phasesEn[i] }));
    }
    const aimDef = AIM_METRIC_DRILL_CATALOG[weakestAim.key];
    days.push({
      day: 7,
      focusType: 'review',
      code: 'WEEKLY_CHECK',
      category: 'vod_review',
      durationMin: 15,
      text: isFa
        ? `روز ۷: ارزیابی ${aimDef.labelFa} در بازی واقعی`
        : `Day 7: Verify ${aimDef.labelEn} in Live Match`,
      description: isFa
        ? `۱۵ دقیقه بررسی روند بعد از آپلود دمو جدید: تغییر عدد ${aimDef.labelFa} را یادداشت کنید.`
        : `15 min post-match check after uploading a new demo: track change in ${aimDef.labelEn}.`,
      evidenceLabel: isFa ? 'ارزیابی پایانی' : 'Progress Check',
    });
  }

  return {
    workspace: 'personal',
    status: 'ready',
    topMistakes: top.map((m) => ({
      ...m,
      label: isFa ? MISTAKE_DRILL_CATALOG[m.code].labelFa : MISTAKE_DRILL_CATALOG[m.code].labelEn,
    })),
    weakestAim: hasAim
      ? {
          ...weakestAim,
          label: isFa ? AIM_METRIC_DRILL_CATALOG[weakestAim.key].labelFa : AIM_METRIC_DRILL_CATALOG[weakestAim.key].labelEn,
        }
      : null,
    aimUnavailableReason: hasAim ? null : (weakestAim.reason || 'no_aim_telemetry'),
    totalMistakes: mistakeAgg.totalMistakes,
    scannedMatches: mistakeAgg.scannedMatches,
    durationMinRange: '15–20',
    days,
  };
}

export function renderWeeklyPracticePlanHtml(state = {}, locale = getLocale()) {
  const isFa = locale === 'fa';
  const plan = state.plan || { status: 'insufficient_data', days: [], topMistakes: [], weakestAim: null };
  const expanded = Boolean(state.expanded);
  const busy = Boolean(state.busy);
  const scanning = Boolean(state.scanning);
  const hasDrive = Boolean(state.hasDrive);
  const hasDemoMatches = Boolean(state.hasDemoMatches);
  const selectedDays = state.selectedDays instanceof Set
    ? state.selectedDays
    : new Set(plan.days.map((d) => d.day));
  const undoState = state.undoState && state.undoState.expiresAt > Date.now() ? state.undoState : null;

  const title = trPlan(locale, 'weeklyPlan.title', null, isFa ? 'برنامهٔ تمرین هفتگی' : 'Weekly Practice Plan');
  const subtitle = trPlan(
    locale,
    'weeklyPlan.subtitle',
    null,
    isFa
      ? 'ساخت روتین ۷روزه (۱۵ تا ۲۰ دقیقه در روز) از روی ۳ اشتباه پرتکرار و ضعیف‌ترین متریک ایم کالیبره‌شده.'
      : 'Build a 7-day routine (15–20 min/day) from your top 3 recurring mistakes and weakest calibrated aim metric.'
  );

  const undoBannerHtml = undoState && Array.isArray(undoState.ids) && undoState.ids.length
    ? (() => {
        const secsLeft = Math.max(1, Math.ceil((undoState.expiresAt - Date.now()) / 1000));
        const undoMsg = trPlan(
          locale,
          'weeklyPlan.undoMsg',
          { count: isFa ? fmtDigits(undoState.ids.length) : String(undoState.ids.length) },
          isFa
            ? `${fmtDigits(undoState.ids.length)} تمرین هفتگی به لیست تمرین اضافه شد.`
            : `Added ${undoState.ids.length} weekly tasks to your To-Do List.`
        );
        const undoBtn = trPlan(
          locale,
          'weeklyPlan.undoBtn',
          { secs: isFa ? fmtDigits(secsLeft) : String(secsLeft) },
          isFa ? `بازگردانی همه (${fmtDigits(secsLeft)})` : `Undo All (${secsLeft}s)`
        );
        return `
          <div class="todo-undo-bar weekly-plan__undo" role="status" aria-live="polite" data-plan-undo-bar>
            <div class="todo-undo-bar__text">
              <span>${esc(undoMsg)}</span>
              <span class="text-2xs text-muted">${esc(trPlan(locale, 'weeklyPlan.undoHint', null, isFa ? 'امکان لغو دسته‌ای تا ۱۵ ثانیه' : 'Batch undo available for 15 seconds'))}</span>
            </div>
            <div class="todo-undo-bar__actions">
              <button type="button" class="btn btn--accent-outline btn--sm" data-plan-action="undo-batch">${esc(undoBtn)}</button>
              <button type="button" class="btn btn--ghost btn--sm todo-undo-bar__dismiss" data-plan-action="dismiss-undo" aria-label="${esc(isFa ? 'بستن' : 'Dismiss')}">✕</button>
            </div>
          </div>`;
      })()
    : '';

  const statusTag = plan.status === 'ready'
    ? trPlan(
        locale,
        'weeklyPlan.readyBadge',
        { days: isFa ? fmtDigits(WEEKLY_PLAN_DAYS) : String(WEEKLY_PLAN_DAYS) },
        isFa ? `آماده (${fmtDigits(WEEKLY_PLAN_DAYS)} روز)` : `${WEEKLY_PLAN_DAYS}-Day Ready`
      )
    : trPlan(locale, 'weeklyPlan.needDataBadge', null, isFa ? 'نیازمند دادهٔ دمو' : 'Needs Demo Data');

  const headerHtml = `
    <div class="weekly-plan__head">
      <div class="weekly-plan__head-info">
        <div class="cluster">
          <h3 class="card__title">${esc(title)}</h3>
          <span class="status-label ${plan.status === 'ready' ? 'status-label--ok' : ''}">${esc(statusTag)}</span>
        </div>
        <p class="card__desc">${esc(subtitle)}</p>
      </div>
      <div class="weekly-plan__head-actions">
        ${
          hasDemoMatches && hasDrive
            ? `<button type="button" class="btn btn--ghost btn--sm" data-plan-action="scan-demos"${scanning ? ' disabled' : ''}>${esc(
                scanning
                  ? trPlan(locale, 'weeklyPlan.scanningBtn', null, isFa ? 'در حال بررسی…' : 'Scanning…')
                  : trPlan(locale, 'weeklyPlan.scanBtn', null, isFa ? 'بررسی دموهای اخیر' : 'Scan Recent Demos')
              )}</button>`
            : ''
        }
        <button type="button" class="btn btn--outline btn--sm" data-plan-action="toggle-expand" aria-expanded="${expanded ? 'true' : 'false'}">${esc(
          expanded
            ? trPlan(locale, 'weeklyPlan.hideBtn', null, isFa ? 'جمع کردن' : 'Hide Plan')
            : trPlan(locale, 'weeklyPlan.openBtn', null, isFa ? 'مشاهده و تأیید برنامه' : 'Review 7-Day Plan')
        )}</button>
      </div>
    </div>`;

  if (!expanded) {
    return `
      <section class="card weekly-plan" aria-label="${esc(title)}" data-weekly-plan-status="${esc(plan.status)}">
        ${headerHtml}
        ${undoBannerHtml}
      </section>`;
  }

  if (plan.status !== 'ready') {
    const emptyMsg = plan.aimUnavailableReason === 'ttd_low_confidence'
      ? trPlan(
          locale,
          'weeklyPlan.emptyTtdLow',
          null,
          isFa
            ? 'اطمینان دادهٔ TTD فعلاً پایین است و خطای راندی ثبت‌شده‌ای وجود ندارد. پس از آپلود یا بررسی دموهای بیشتر، برنامهٔ دقیق ساخته می‌شود.'
            : 'TTD confidence is currently low and no round mistakes were recorded yet. Upload or scan more parsed demos to generate a grounded routine.'
        )
      : trPlan(
          locale,
          'weeklyPlan.emptyDesc',
          null,
          isFa
            ? 'برای ساخت برنامهٔ واقعی بدون آمار ساختگی، حداقل یک دموی پارس‌شده با داده‌های Mistake Finder یا مکانیک ایم لازم است.'
            : 'To avoid fabricated drills, at least one parsed demo with Mistake Finder or calibrated aim telemetry is required.'
        );
    return `
      <section class="card weekly-plan" aria-label="${esc(title)}" data-weekly-plan-status="insufficient_data">
        ${headerHtml}
        <div class="weekly-plan__empty">
          <p class="text-xs text-muted">${esc(emptyMsg)}</p>
          <a class="btn btn--primary btn--sm" href="/upload" data-nav-link>${esc(
            trPlan(locale, 'weeklyPlan.uploadCta', null, isFa ? 'آپلود دمو' : 'Upload Demo')
          )}</a>
        </div>
        ${undoBannerHtml}
      </section>`;
  }

  const mistakesSummaryHtml = plan.topMistakes.length
    ? plan.topMistakes
        .map(
          (m) => `<span class="weekly-plan__chip">${esc(m.label)} · <span class="dir-ltr">${esc(fmtDigits(m.count))}×</span></span>`
        )
        .join('')
    : `<span class="weekly-plan__chip is-muted">${esc(trPlan(locale, 'weeklyPlan.noMistakesChip', null, isFa ? 'خطای راندی: ناموجود (—)' : 'Mistakes: Unavailable (—)'))}</span>`;

  const aimSummaryHtml = plan.weakestAim
    ? `<span class="weekly-plan__chip is-aim">${esc(plan.weakestAim.label)} · <span class="dir-ltr">${esc(
        plan.weakestAim.value !== null ? `${fmtDigits(plan.weakestAim.value)}${plan.weakestAim.unit}` : '—'
      )}</span></span>`
    : `<span class="weekly-plan__chip is-muted">${esc(
        plan.aimUnavailableReason === 'ttd_low_confidence'
          ? trPlan(locale, 'weeklyPlan.aimLowConfChip', null, isFa ? 'ایم کالیبره‌شده: اطمینان پایین' : 'Calibrated Aim: Low confidence')
          : trPlan(locale, 'weeklyPlan.noAimChip', null, isFa ? 'ایم کالیبره‌شده: ناموجود (—)' : 'Calibrated Aim: Unavailable (—)')
      )}</span>`;

  const selectedCount = plan.days.filter((d) => selectedDays.has(d.day)).length;
  const daysHtml = plan.days
    .map((d) => {
      const checked = selectedDays.has(d.day);
      return `
        <li class="weekly-plan__day${checked ? ' is-selected' : ''}" data-plan-day="${esc(d.day)}">
          <label class="weekly-plan__day-label">
            <input type="checkbox" class="weekly-plan__check" data-plan-check="${esc(d.day)}"${checked ? ' checked' : ''}>
            <div class="weekly-plan__day-body">
              <div class="weekly-plan__day-top">
                <strong class="weekly-plan__day-title">${esc(d.text)}</strong>
                <span class="weekly-plan__day-meta dir-ltr">${esc(isFa ? `${fmtDigits(d.durationMin)}m` : `${d.durationMin}m`)}</span>
              </div>
              <p class="weekly-plan__day-desc">${esc(d.description)}</p>
            </div>
          </label>
        </li>`;
    })
    .join('');

  const confirmLabel = trPlan(
    locale,
    'weeklyPlan.confirmAddBtn',
    { count: isFa ? fmtDigits(selectedCount) : String(selectedCount) },
    isFa
      ? `تأیید و افزودن (${fmtDigits(selectedCount)} تمرین) به لیست تمرین`
      : `Confirm & Add (${selectedCount}) to To-Do List`
  );

  return `
    <section class="card weekly-plan" aria-label="${esc(title)}" data-weekly-plan-status="ready">
      ${headerHtml}
      <div class="weekly-plan__evidence">
        <div class="weekly-plan__evidence-group">
          <span class="weekly-plan__evidence-lbl">${esc(trPlan(locale, 'weeklyPlan.topMistakesLbl', null, isFa ? 'پرتکرارترین اشتباهات:' : 'Top Mistakes:'))}</span>
          <div class="weekly-plan__chips">${mistakesSummaryHtml}</div>
        </div>
        <div class="weekly-plan__evidence-group">
          <span class="weekly-plan__evidence-lbl">${esc(trPlan(locale, 'weeklyPlan.weakestAimLbl', null, isFa ? 'ضعیف‌ترین متریک ایم:' : 'Weakest Calibrated Aim:'))}</span>
          <div class="weekly-plan__chips">${aimSummaryHtml}</div>
        </div>
      </div>
      <ul class="weekly-plan__list">${daysHtml}</ul>
      <div class="weekly-plan__foot">
        <span class="text-2xs text-muted">${esc(
          trPlan(
            locale,
            'weeklyPlan.zeroAutoNote',
            null,
            isFa
              ? 'تا پیش از کلیک تأیید، هیچ موردی در لیست تمرین ثبت نمی‌شود.'
              : 'Nothing is saved to your To-Do List until you explicitly confirm.'
          )
        )}</span>
        <button type="button" class="btn btn--primary btn--sm" data-plan-action="confirm-add"${busy || selectedCount === 0 ? ' disabled' : ''}>${esc(confirmLabel)}</button>
      </div>
      ${undoBannerHtml}
    </section>`;
}

export function mountWeeklyPracticePlanCard(
  container,
  { getMatches = () => [], getBench = () => null } = {}
) {
  if (!container) return { refresh: () => {}, destroy: () => {} };

  let destroyed = false;
  let expanded = false;
  let busy = false;
  let scanning = false;
  let overviewsByMatchId = new Map();
  let selectedDays = new Set([1, 2, 3, 4, 5, 6, 7]);
  let undoState = null;
  let undoTickId = null;
  let undoTimeoutId = null;

  const clearUndoTimers = () => {
    if (undoTickId) {
      clearInterval(undoTickId);
      undoTickId = null;
    }
    if (undoTimeoutId) {
      clearTimeout(undoTimeoutId);
      undoTimeoutId = null;
    }
  };

  const clearUndo = (rerender = true) => {
    clearUndoTimers();
    undoState = null;
    if (rerender && !destroyed) render();
  };

  const scheduleUndo = (addedItems) => {
    const ids = (Array.isArray(addedItems) ? addedItems : []).map((it) => String(it?.id || '')).filter(Boolean);
    if (!ids.length) return;
    clearUndoTimers();
    undoState = { ids, expiresAt: Date.now() + WEEKLY_PLAN_UNDO_MS };
    undoTickId = setInterval(() => {
      if (!undoState || Date.now() >= undoState.expiresAt) {
        clearUndo(true);
        return;
      }
      if (!destroyed) render();
    }, 1000);
    undoTimeoutId = setTimeout(() => {
      clearUndo(true);
    }, WEEKLY_PLAN_UNDO_MS + 50);
  };

  const getCurrentPlan = () => {
    const matches = Array.isArray(getMatches()) ? getMatches() : [];
    const bench = getBench() || null;
    const active = getActivePlayer() || getState().session?.player || null;
    return buildWeeklyPracticePlan({
      matches,
      bench,
      overviewsByMatchId,
      focusPlayer: active,
      locale: getLocale(),
    });
  };

  const render = () => {
    if (destroyed) return;
    const matches = Array.isArray(getMatches()) ? getMatches() : [];
    const hasDemoMatches = matches.some((m) => Boolean(m?.demoArchive?.overviewFileId));
    const plan = getCurrentPlan();
    container.innerHTML = renderWeeklyPracticePlanHtml(
      {
        plan,
        expanded,
        busy,
        scanning,
        hasDrive: Boolean(getDriveAccessToken()),
        hasDemoMatches,
        selectedDays,
        undoState,
      },
      getLocale()
    );
  };

  const scanRecentDemos = async () => {
    const token = getDriveAccessToken();
    if (!token || scanning) return;
    const matches = (Array.isArray(getMatches()) ? getMatches() : [])
      .filter((m) => Boolean(m?.demoArchive?.overviewFileId))
      .slice(0, WEEKLY_PLAN_MAX_SCAN_DEMOS);
    if (!matches.length) return;

    scanning = true;
    render();
    try {
      for (const m of matches) {
        if (destroyed) return;
        const mid = String(m.id || '').trim();
        const fileId = String(m.demoArchive.overviewFileId || '').trim();
        if (!mid || !fileId || overviewsByMatchId.has(mid)) continue;
        try {
          const ov = await readPersonalDemoFileJson(fileId, token);
          if (ov && typeof ov === 'object') {
            overviewsByMatchId.set(mid, ov);
          }
        } catch {
          // Skip unreadable individual files gracefully
        }
      }
      expanded = true;
      toast(
        getLocale() === 'fa' ? 'دموهای اخیر برای برنامهٔ تمرین بررسی شدند.' : 'Recent demos scanned for your weekly plan.',
        'ok'
      );
    } finally {
      scanning = false;
      if (!destroyed) render();
    }
  };

  const onClick = async (ev) => {
    const btn = ev.target?.closest?.('[data-plan-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-plan-action');
    if (action === 'toggle-expand') {
      expanded = !expanded;
      render();
      return;
    }
    if (action === 'scan-demos') {
      await scanRecentDemos();
      return;
    }
    if (action === 'dismiss-undo') {
      clearUndo(true);
      return;
    }
    if (action === 'undo-batch') {
      const ids = undoState?.ids ? undoState.ids.slice() : [];
      if (!ids.length) return;
      btn.disabled = true;
      clearUndo(false);
      try {
        await removePracticeTodosBatch(ids);
        toast(
          getLocale() === 'fa' ? 'تمرین‌های هفتگی بازگردانی (حذف) شدند.' : 'Weekly plan tasks removed (undone).',
          'ok'
        );
      } catch (err) {
        toast(err?.message || (getLocale() === 'fa' ? 'بازگردانی انجام نشد.' : 'Could not undo batch.'), 'danger');
      }
      render();
      return;
    }
    if (action === 'confirm-add') {
      const plan = getCurrentPlan();
      if (plan.status !== 'ready' || busy) return;
      const chosen = plan.days.filter((d) => selectedDays.has(d.day));
      if (!chosen.length) return;
      busy = true;
      btn.disabled = true;
      try {
        const res = await addPracticeTodos(
          chosen.map((d) => ({ text: d.text, description: d.description })),
          { source: 'ai_report' }
        );
        const added = Array.isArray(res?.added) ? res.added : [];
        if (added.length) {
          scheduleUndo(added);
          notifyTodoBulkAdded(added);
          toast(
            getLocale() === 'fa'
              ? `${fmtDigits(added.length)} تمرین هفتگی به لیست تمرین اضافه شد. تا ۱۵ ثانیه امکان بازگردانی دارید.`
              : `Added ${added.length} weekly tasks. Undo is available for 15 seconds.`,
            'ok'
          );
        } else {
          toast(
            getLocale() === 'fa'
              ? 'این تمرین‌ها قبلاً در لیست تمرین وجود داشتند.'
              : 'These weekly tasks are already in your To-Do List.',
            'info'
          );
        }
      } catch (err) {
        toast(err?.message || (getLocale() === 'fa' ? 'خطا در افزودن تمرین‌ها.' : 'Could not add tasks.'), 'danger');
      } finally {
        busy = false;
        if (!destroyed) render();
      }
    }
  };

  const onChange = (ev) => {
    const chk = ev.target?.closest?.('[data-plan-check]');
    if (!chk) return;
    const day = Number(chk.getAttribute('data-plan-check'));
    if (!Number.isFinite(day)) return;
    if (chk.checked) selectedDays.add(day);
    else selectedDays.delete(day);
    render();
  };

  container.addEventListener('click', onClick);
  container.addEventListener('change', onChange);
  render();

  return {
    refresh: () => render(),
    destroy: () => {
      destroyed = true;
      clearUndoTimers();
      container.removeEventListener('click', onClick);
      container.removeEventListener('change', onChange);
    },
  };
}
